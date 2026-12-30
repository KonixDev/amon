/**
 * El Worker de la partida propia: `hosting.wasm` con reloj, mensajes y guardado en IndexedDB (`guardado.ts`).
 * Lo maneja `salas.ts` desde la página.
 */
import {
  FORMAT_VERSION,
  LEASE_MS,
  LEASE_RENEW_MS,
  PartySaver,
  PartyStoreError,
  decodeRowPacket,
  encodeRows,
  openPartyDb,
  randomHex,
} from './guardado.ts'
import type { PartyDb, PartyLease, PartyRecord, PartyStoreErrorCode } from './guardado.ts'
import { Blobs, commonHost } from './host.ts'
import { Module, importsFor } from './modulo.ts'
import { TEXTOS } from './textos.ts'

export interface PartyRules {
  name?: string
  seed: number
  size: number
  players: number
  pvp?: boolean
}

export type ToParty =
  | {
      type: 'start'
      module: WebAssembly.Module
      rules: PartyRules
      /** Si falta, corre sin guardar en IndexedDB (modo prueba `?sala=&anfitrion=`). */
      room?: string
      /** Secreto de la sala en hex (64 caracteres), para crear la fila en `parties` si es nueva. */
      secret?: string
      /** Clave del anfitrión (32 bytes): su identidad queda como único administrador. */
      owner?: Uint8Array<ArrayBuffer>
      /** Versión de generación del mundo para una partida nueva. */
      worldgen?: number
    }
  | { type: 'open' | 'close'; conn: number }
  | { type: 'data'; conn: number; data: Uint8Array<ArrayBuffer> }
  /** Lo que una conexión tiene sin salir. */
  | { type: 'backlog'; conn: number; bytes: number }
  | { type: 'save' }
  | { type: 'stop' }
  | { type: 'stats' }

export interface PartyStats {
  steps: number
  avgMs: number
  p95Ms: number
  p99Ms: number
  maxMs: number
  lateP95Ms: number
  lateMaxMs: number
  lost: number
  memoryMb: number
  startMs: number
}

export interface PartyReadyInfo {
  room: string
  secret: string
  name: string
  seed: number
  size: number
  pvp: boolean
}

export type FromParty =
  | { type: 'ready'; room?: string; party?: PartyReadyInfo }
  | { type: 'out'; packet: Uint8Array<ArrayBuffer> }
  | { type: 'greeted'; conn: number }
  | { type: 'saveStatus'; ok: boolean; detail?: string }
  | { type: 'leaseLost' }
  | { type: 'stopped'; saved: boolean }
  | { type: 'failed'; detail: string; code?: PartyStoreErrorCode }
  | { type: 'stats'; stats: PartyStats }

const STEP_MS = 1000 / 30
const KEPT = 3600
const OUT_SENDS = 1
const OUT_ROWS = 2
const OUT_GREETED = 3
const OUT_ERROR = 4

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const nothing = new Uint8Array(0)
const say = (message: FromParty, transfer: Transferable[] = []): void => { self.postMessage(message, { transfer }) }

let module: Module | null = null
let db: PartyDb | null = null
let saver: PartySaver | null = null
let activeRoom: string | null = null
let activeLease: PartyLease | null = null
let loopTimer: ReturnType<typeof setTimeout> | null = null
let stopping = false
let startMs = 0
const waiting: ToParty[] = []
const work: number[] = []
const late: number[] = []
let steps = 0
let lost = 0
let expected = 0

function cancelLoop(): void {
  if (loopTimer !== null) {
    clearTimeout(loopTimer)
    loopTimer = null
  }
}

async function releaseStorage(): Promise<void> {
  saver?.stopLeaseRenewal()
  if (db && activeRoom && activeLease) {
    try {
      await db.releaseLease(activeRoom, activeLease.id, Date.now())
    } catch {
      // Ya no podemos escribir en la base.
    }
  }
  db?.close()
  db = null
  saver = null
  activeRoom = null
  activeLease = null
}

async function stopParty(): Promise<void> {
  if (stopping) return
  stopping = true
  cancelLoop()
  const app = module
  if (app && app.alive && app.handle !== 0n) app.send('amon_hosting_stop')
  const saved = saver ? await saver.flushNow() : true
  await releaseStorage()
  say({ type: 'stopped', saved })
}

function deliver(to: Module, message: ToParty): void {
  if (stopping) return
  if (message.type === 'data') to.send('amon_hosting_event', 1, message.conn, message.data, performance.now())
  else if (message.type === 'open') to.send('amon_hosting_event', 0, message.conn, nothing, performance.now())
  else if (message.type === 'close') to.send('amon_hosting_event', 2, message.conn, nothing, performance.now())
  else if (message.type === 'backlog') to.send('amon_hosting_backlog', message.conn, message.bytes)
  else if (message.type === 'save') to.send('amon_hosting_save')
  else if (message.type === 'stop') void stopParty()
  else if (message.type === 'stats') say({ type: 'stats', stats: stats() })
}

const keep = (list: number[], value: number, at: number): void => { list[at % KEPT] = value }

/** Desde la pregunta anterior. */
function stats(): PartyStats {
  const sorted = Float64Array.from(work).sort()
  const delays = Float64Array.from(late).sort()
  const at = (list: Float64Array, part: number): number => list[Math.min(list.length - 1, Math.floor(list.length * part))] ?? 0
  const found: PartyStats = {
    steps,
    avgMs: sorted.reduce((sum, ms) => sum + ms, 0) / Math.max(sorted.length, 1),
    p95Ms: at(sorted, 0.95),
    p99Ms: at(sorted, 0.99),
    maxMs: at(sorted, 1),
    lateP95Ms: at(delays, 0.95),
    lateMaxMs: at(delays, 1),
    lost,
    memoryMb: (module?.memory.buffer.byteLength ?? 0) / 1048576,
    startMs,
  }
  work.length = late.length = steps = lost = 0
  return found
}

function loop(app: Module): void {
  if (stopping || !app.alive || app.handle === 0n) return
  const begin = performance.now()
  app.send('amon_hosting_step', begin)
  const end = performance.now()
  keep(work, end - begin, steps)
  keep(late, Math.max(begin - expected, 0), steps)
  if (begin - expected > STEP_MS * 5) lost += Math.floor((begin - expected) / STEP_MS) - 5
  steps++
  const left = Number(app.call('amon_hosting_left', app.handle, end) ?? STEP_MS)
  expected = end + left
  if (!stopping && app.alive) loopTimer = setTimeout(() => { loop(app) }, left)
}

async function start(message: Extract<ToParty, { type: 'start' }>): Promise<void> {
  const begin = performance.now()
  stopping = false
  let rules: Required<PartyRules> = {
    name: message.rules.name ?? 'Partida',
    seed: message.rules.seed,
    size: message.rules.size,
    players: message.rules.players,
    pvp: message.rules.pvp ?? true,
  }
  let loadedInfo: PartyReadyInfo | undefined
  let rowBytes: Uint8Array<ArrayBuffer> = new Uint8Array(0)

  if (message.room !== undefined) {
    const opened = await openPartyDb()
    db = opened
    const lease: PartyLease = { id: randomHex(16), at: Date.now() }
    const nowEpoch = Date.now()
    const create: PartyRecord | undefined = message.secret !== undefined
      ? {
          room: message.room,
          secret: message.secret,
          name: rules.name,
          seed: rules.seed,
          size: rules.size,
          pvp: rules.pvp,
          worldgen: message.worldgen ?? 5,
          format: FORMAT_VERSION,
          created: nowEpoch,
          played: nowEpoch,
          lease,
        }
      : undefined
    const loaded = await opened.claimAndLoad(message.room, lease, nowEpoch, LEASE_MS, create)
    activeRoom = message.room
    activeLease = lease
    rules = {
      name: loaded.party.name,
      seed: loaded.party.seed,
      size: loaded.party.size,
      players: message.rules.players,
      pvp: loaded.party.pvp,
    }
    loadedInfo = {
      room: loaded.party.room,
      secret: loaded.party.secret,
      name: loaded.party.name,
      seed: loaded.party.seed,
      size: loaded.party.size,
      pvp: loaded.party.pvp,
    }
    rowBytes = encodeRows(loaded.rows)
    saver = new PartySaver(opened, message.room, lease, {
      onStatus: (ok, detail) => { say(detail !== undefined ? { type: 'saveStatus', ok, detail } : { type: 'saveStatus', ok }) },
      onLeaseLost: () => {
        stopping = true
        cancelLoop()
        db?.close()
        db = null
        saver = null
        activeRoom = null
        activeLease = null
        say({ type: 'leaseLost' })
      },
    })
    saver.startLeaseRenewal(LEASE_RENEW_MS)
  }

  const blobs = new Blobs()
  const current = (): Module => {
    if (!module) throw new Error('el módulo todavía no está')
    return module
  }
  let initError: string | null = null
  let ready = false

  const reply = {
    web_reply: (pointer: number, size: number) => {
      const packet = current().copy(pointer, size)
      if (packet.length === 0) return
      const kind = packet[0]
      if (kind === OUT_SENDS) {
        say({ type: 'out', packet }, [packet.buffer])
      } else if (kind === OUT_ROWS) {
        if (saver) saver.enqueue(decodeRowPacket(packet, 1))
      } else if (kind === OUT_GREETED && packet.length >= 5) {
        const conn = new DataView(packet.buffer, packet.byteOffset + 1, 4).getUint32(0, true)
        say({ type: 'greeted', conn })
      } else if (kind === OUT_ERROR) {
        const detail = decoder.decode(packet.subarray(1))
        if (!ready) initError = detail
        else say({ type: 'failed', detail })
      }
    },
  }

  const imports = importsFor(message.module, { ...commonHost(current, blobs), ...reply }, (name) => {
    throw new Error(`${name} no existe en la partida`)
  })
  const app = new Module(await WebAssembly.instantiate(message.module, imports), (detail) => {
    cancelLoop()
    void releaseStorage()
    say({ type: 'failed', detail })
  })
  module = app

  const salt = new Uint8Array(32)
  crypto.getRandomValues(salt)
  const rulesBytes = encoder.encode(JSON.stringify(rules))
  app.start('amon_hosting_init', rulesBytes, message.owner ?? nothing, rowBytes, salt, performance.now())
  if (!app.alive || app.handle === 0n) {
    await releaseStorage()
    if (app.alive) say({ type: 'failed', detail: initError ?? TEXTOS.partyOpenFailed })
    return
  }

  ready = true
  startMs = performance.now() - begin
  for (const queued of waiting.splice(0)) deliver(app, queued)
  expected = performance.now()
  say(
    activeRoom !== null
      ? { type: 'ready', room: activeRoom, ...(loadedInfo !== undefined ? { party: loadedInfo } : {}) }
      : { type: 'ready' },
  )
  loop(app)
}

self.onmessage = ({ data: message }: MessageEvent<ToParty>) => {
  if (message.type === 'start') {
    start(message).catch(async (error: unknown) => {
      await releaseStorage()
      const detail = error instanceof Error ? error.message : String(error)
      if (error instanceof PartyStoreError) say({ type: 'failed', detail, code: error.code })
      else say({ type: 'failed', detail })
    })
  } else if (message.type === 'stop' && !module) {
    void stopParty()
  } else if (module) {
    deliver(module, message)
  } else {
    waiting.push(message)
  }
}

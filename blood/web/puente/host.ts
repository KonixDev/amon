/** Lo que declara `web/host.blood`, función por función. Un puntero llega como i32: `Module.bytes/copy/text` lo acomodan. */
import {
  LEASE_MS,
  MAX_IMPORT_BYTES,
  PartyStoreError,
  deleteParty,
  exportParty,
  importParty,
  listParties,
  openPartyDb,
  randomHex,
  roomOfSecret,
} from './guardado.ts'
import type { DomView } from './dom.ts'
import type { Photo } from './foto.ts'
import type { GlImage, GlReader } from './gl.ts'
import type { Import, Module } from './modulo.ts'
import type { PartyReadyInfo, PartyStats } from './partida.ts'
import { gpuSpeed } from './placa.ts'
import type { Pace } from './ritmo.ts'
import {
  DEFAULT_ICE,
  MAX_PLAYERS,
  Party,
  PUBLIC_TIMEOUT_MS,
  SOCKET_FAIL,
  cleanPublicText,
  isValidRoomCode,
  joinRoom,
  localKindOf,
  parseJsonObject,
  parsePublicList,
  parseSignalInfo,
  partyPageBase,
  signalUrls,
  stayAwake,
} from './salas.ts'
import type { AwakeHandle, ParsedSignalInfo, Plug, PlugEvents } from './salas.ts'
import type { Audio } from './sonido.ts'
import { TEXTOS } from './textos.ts'

/** ArrayBuffers que quedan de este lado, por número. 0 = ninguno. */
export class Blobs {
  private readonly items = new Map<number, ArrayBuffer>()
  private last = 0
  add(buffer: ArrayBuffer): number {
    this.items.set(++this.last, buffer)
    return this.last
  }
  get(id: number): ArrayBuffer | undefined { return this.items.get(id) }
  /** Lo saca: quien lo pide se lo queda. */
  take(id: number): ArrayBuffer | null {
    const found = this.items.get(id) ?? null
    this.items.delete(id)
    return found
  }
}

/** Lo que va y viene entre el hilo principal y un Worker. */
export type ToWorker = { type: 'start'; module: WebAssembly.Module } | { type: 'message'; data: Uint8Array<ArrayBuffer>; blob: ArrayBuffer | null }
export type FromWorker = { type: 'message'; data: Uint8Array<ArrayBuffer>; blob: ArrayBuffer | null } | { type: 'failed'; detail: string }

const LEVELS = ['info', 'info', 'warn', 'error'] as const
/** `getRandomValues` no acepta más de una vez. */
const RANDOM_MAX = 65_536

/** Lo que sirve igual en la página y en un Worker. */
export function commonHost(module: () => Module, blobs: Blobs) {
  return {
    web_now: () => performance.now(),
    web_log: (level: number, pointer: number, size: number) => { console[LEVELS[level] ?? 'error'](module().text(pointer, size)) },
    web_random_bytes: (pointer: number, size: number) => {
      const out = module().bytes().subarray(pointer >>> 0, (pointer >>> 0) + (size >>> 0))
      for (let at = 0; at < out.length; at += RANDOM_MAX) crypto.getRandomValues(out.subarray(at, at + RANDOM_MAX))
    },
    web_blob_new: (size: number) => blobs.add(new ArrayBuffer(size >>> 0)),
    web_blob_len: (id: number) => blobs.get(id)?.byteLength ?? 0,
    web_blob_free: (id: number) => { blobs.take(id) },
    web_blob_read: (id: number, offset: number, pointer: number, size: number) => {
      const blob = blobs.get(id)
      if (blob) module().bytes().set(new Uint8Array(blob, offset >>> 0, size >>> 0), pointer >>> 0)
    },
    web_blob_write: (id: number, offset: number, pointer: number, size: number) => {
      const blob = blobs.get(id)
      const from = pointer >>> 0
      if (blob) new Uint8Array(blob).set(module().bytes().subarray(from, from + (size >>> 0)), offset >>> 0)
    },
  } satisfies Record<string, Import>
}

/** Solo en un Worker. */
export function workerHost(module: () => Module, blobs: Blobs) {
  return {
    web_reply: (pointer: number, size: number, blob: number) => {
      const data = module().copy(pointer, size)
      const buffer = blobs.take(blob)
      const message: FromWorker = { type: 'message', data, blob: buffer }
      self.postMessage(message, { transfer: buffer ? [data.buffer, buffer] : [data.buffer] })
    },
  } satisfies Record<string, Import>
}

/** El programa de escritorio (`client/src/net/desktop.ts`). En el navegador no existe. */
export interface DesktopBridge {
  status(): Promise<unknown>
  host(game: unknown): Promise<unknown>
  stop(): Promise<void>
}
export const desktop = (globalThis as { amonDesktop?: DesktopBridge }).amonDesktop ?? null

const DESKTOP_HOST = 1
const DESKTOP_STOP = 2

const PARTY_LIST = 0
const PARTY_OPEN = 1
const PARTY_CLOSE = 2
const PARTY_DELETE = 3
const PARTY_EXPORT = 4
const PARTY_IMPORT = 5
const PARTY_INFO = 6
const PARTY_COPY = 7
const PARTY_PUBLIC_LIST = 8
const PARTY_PUBLIC = 9

const PARTY_EVENT_LINK = 1
const PARTY_EVENT_CRASHED = 2
const PARTY_EVENT_SAVE_FAILED = 3
const PARTY_EVENT_SAVE_OK = 4
const PARTY_EVENT_PLAYERS = 5
const PARTY_EVENT_PUBLIC = 6

const ROOM_SOCKET_PREFIX = 'amon-room:'
const TOKEN_PREFIX = 'amon.token.sala:'
const HEX64_RE = /^[0-9a-f]{64}$/
const WORLD_SIZES = new Set([2048, 4096, 8192])
const SIGNAL_INFO_TIMEOUT_MS = 4_000
const SIGNAL_CACHE_MS = 30_000

const encoder = new TextEncoder()

export interface PartyDebug {
  stats(): Promise<PartyStats | null>
  sentBytes(): number
  awakeState(): string
}

export interface Page {
  canvas: HTMLCanvasElement
  dom: DomView
  audio: Audio
  images: Map<number, GlImage>
  pace: Pace
  /** `worker.wasm` ya compilado, o que no se pudo. */
  worker: Promise<WebAssembly.Module>
  /** Compila `hosting.wasm` a demanda (solo al abrir una partida). */
  compileHosting: () => Promise<WebAssembly.Module>
  /** Sin WebGL2 no se puede jugar. */
  hasGl: boolean
  /** Lector de framebuffers de WebGL2 para volcar retratos a láminas 2D. */
  glReader?: GlReader
  /** Modo foto: captura y grabación. */
  photo: Photo
  failed: (detail: string) => void
  /** Manejado por un script (`?prueba=1`): no bloquea el cierre de la pestaña. */
  scripted?: boolean
  /** Solo para `?prueba=1`: recibe el acceso de medición a la partida abierta. */
  onPartyDebug?: (debug: PartyDebug) => void
}

/** Sin permiso, o en modo privado, no hay dónde guardar: se juega igual. */
function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Chrome rechaza el pedido si recién se soltó: no es un error. */
function lock(canvas: HTMLCanvasElement): void {
  try {
    const result: unknown = canvas.requestPointerLock()
    if (result instanceof Promise) result.catch(() => {})
  } catch {
    // Sin permiso para tomar el mouse: se vuelve a intentar con el próximo clic.
  }
}

/** Un archivo del juego, con su dirección relativa a la página. */
export async function download(url: string): Promise<ArrayBuffer> {
  const response = await fetch(new URL(url, document.baseURI))
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.arrayBuffer()
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!HEX64_RE.test(hex)) return null
  const out = new Uint8Array(32)
  for (let i = 0; i < 32; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function ownerTokenForRoom(room: string, explicitHex?: string): Uint8Array<ArrayBuffer> {
  if (explicitHex !== undefined) {
    const parsed = hexToBytes(explicitHex)
    if (parsed) return parsed
  }
  const key = `${TOKEN_PREFIX}${room}`
  const store = storage()
  try {
    const saved = store?.getItem(key) ?? null
    if (saved) {
      const parsed = hexToBytes(saved)
      if (parsed) return parsed
    }
  } catch {
    // Sin acceso a localStorage.
  }
  const freshHex = randomHex(32)
  try {
    store?.setItem(key, freshHex)
  } catch {
    // Modo privado: dura lo que dure la pestaña.
  }
  return hexToBytes(freshHex)!
}

function randomSeed(): number {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return buf[0]!
}

function readSignalMeta(): { info: string; public: string; wsRoom: (room: string) => string } {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="amon-signal"]')
  return signalUrls(meta?.content, location.href)
}

function pickJsonFile(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    let settled = false
    const finish = (value: string | null): void => {
      if (settled) return
      settled = true
      resolve(value)
    }
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) { finish(null); return }
      if (file.size > MAX_IMPORT_BYTES) {
        if (!settled) {
          settled = true
          reject(new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport))
        }
        return
      }
      file.text().then(finish, () => { finish(null) })
    }
    input.addEventListener('cancel', () => { finish(null) })
    input.click()
  })
}

function downloadJsonFile(name: string, text: string): void {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 10_000)
}

/** Copia al portapapeles sin `navigator.clipboard` (anda también en `http://192.168.x.x`). */
function copyTextSync(text: string): boolean {
  if (text.length === 0) return false
  try {
    const field = document.querySelector<HTMLInputElement>('input[name="party-link"]')
    if (field && field.value === text) {
      field.focus()
      field.select()
      field.setSelectionRange(0, field.value.length)
      if (document.execCommand('copy')) return true
    }
  } catch {
    // Se intenta con un campo temporal abajo.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.left = '-9999px'
    area.style.opacity = '0'
    document.body.append(area)
    area.focus()
    area.select()
    area.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

function jsonBuffer(value: unknown): ArrayBuffer {
  return encoder.encode(JSON.stringify(value)).buffer
}

function partyErrorPayload(error: unknown): { ok: false; error: string; detail: string } {
  if (error instanceof PartyStoreError) return { ok: false, error: error.code, detail: error.message }
  return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
}

/** Solo en la página. */
export function pageHost(
  module: () => Module,
  blobs: Blobs,
  { canvas, dom, audio, images, pace, worker, compileHosting, hasGl, glReader, photo, failed, scripted = false, onPartyDebug }: Page,
) {
  const sockets = new Map<number, WebSocket>()
  const plugs = new Map<number, Plug>()
  const glScratch = new Map<number, { raw: Uint8Array; rows: Uint8Array[]; image: ImageData; width: number; height: number }>()
  let workers: Worker[] = []
  let lastImage = 0
  let hostingPromise: Promise<WebAssembly.Module> | null = null
  let activeParty: Party | null = null
  let activePublicAllowed = false
  let activeAwake: AwakeHandle | null = null
  let detachPartyListeners: (() => void) | null = null
  let cachedSignal: { at: number; info: ParsedSignalInfo } | null = null
  let unloadGuarded = false

  const onBeforeUnload = (e: BeforeUnloadEvent): void => {
    activeParty?.save()
    e.preventDefault()
    e.returnValue = ''
  }

  const syncUnloadGuard = (): void => {
    const need = !scripted && (activeParty !== null || plugs.size > 0 || sockets.size > 0)
    if (need === unloadGuarded) return
    unloadGuarded = need
    if (need) window.addEventListener('beforeunload', onBeforeUnload)
    else window.removeEventListener('beforeunload', onBeforeUnload)
  }

  const notifyParty = (kind: number, text: string): void => {
    module().send('amon_party', kind, encoder.encode(text))
  }

  const releaseAwake = (): void => {
    activeAwake?.close()
    activeAwake = null
  }

  const clearPartyHooks = (): void => {
    detachPartyListeners?.()
    detachPartyListeners = null
  }

  const probeSignalInfo = async (): Promise<ParsedSignalInfo | null> => {
    if (cachedSignal && Date.now() - cachedSignal.at < SIGNAL_CACHE_MS) return cachedSignal.info
    const urls = readSignalMeta()
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, SIGNAL_INFO_TIMEOUT_MS)
    try {
      const response = await fetch(urls.info, { signal: controller.signal, cache: 'no-store' })
      if (!response.ok) return null
      const parsed = parseSignalInfo(await response.json())
      if (!parsed) return null
      cachedSignal = { at: Date.now(), info: parsed }
      return parsed
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  const fetchSignalInfo = async (): Promise<ParsedSignalInfo> => {
    return (await probeSignalInfo()) ?? { signal: 1, page: null, ice: [...DEFAULT_ICE] }
  }

  const ensureHosting = (): Promise<WebAssembly.Module> => {
    if (!hostingPromise) {
      hostingPromise = compileHosting().catch((error: unknown) => {
        hostingPromise = null
        throw error
      })
    }
    return hostingPromise
  }

  onPartyDebug?.({
    stats: () => activeParty ? activeParty.stats() : Promise.resolve(null),
    sentBytes: () => activeParty?.sentBytes ?? 0,
    awakeState: () => activeAwake?.state ?? 'no',
  })

  const fetched = (id: number, load: Promise<ArrayBuffer>): void => {
    load.then(
      (buffer) => { module().send('amon_fetched', id, 1, blobs.add(buffer), buffer.byteLength) },
      () => { module().send('amon_fetched', id, 0, 0, 0) },
    )
  }
  const askDesktop = async (action: number, args: string): Promise<ArrayBuffer> => {
    if (!desktop) throw new Error('no es el programa de escritorio')
    const answer = action === DESKTOP_STOP ? await desktop.stop() : action === DESKTOP_HOST ? await desktop.host(JSON.parse(args)) : await desktop.status()
    return new TextEncoder().encode(JSON.stringify(answer ?? null)).buffer
  }

  const openParty = async (rawArgs: string, awake: AwakeHandle | null): Promise<ArrayBuffer> => {
    const releaseIfUnused = (): void => {
      if (awake && activeAwake === awake) releaseAwake()
      else awake?.close()
    }
    if (activeParty) {
      releaseIfUnused()
      return jsonBuffer({ ok: false, error: 'already_open', detail: TEXTOS.partyLeased })
    }
    const parsed = rawArgs.trim() === '' ? {} : parseJsonObject(rawArgs)
    if (!parsed) {
      releaseIfUnused()
      return jsonBuffer({ ok: false, error: 'invalid', detail: '' })
    }

    const reqRoom = parsed['room']
    const reqSecret = parsed['secret']
    const reqName = parsed['name']
    const reqSeed = parsed['seed']
    const reqSize = parsed['size']
    const reqPlayers = parsed['players']
    const reqPvp = parsed['pvp']
    const reqOwner = parsed['owner']
    const reqPublic = parsed['public'] === true

    let room: string
    let secret: string | undefined
    if (typeof reqRoom === 'string' && reqRoom.length > 0) {
      if (!isValidRoomCode(reqRoom)) {
        releaseIfUnused()
        return jsonBuffer({ ok: false, error: 'invalid', detail: '' })
      }
      room = reqRoom
      if (typeof reqSecret === 'string' && reqSecret.length > 0) {
        if (!HEX64_RE.test(reqSecret) || roomOfSecret(reqSecret) !== room) {
          releaseIfUnused()
          return jsonBuffer({ ok: false, error: 'invalid', detail: '' })
        }
        secret = reqSecret
      }
    } else {
      secret = typeof reqSecret === 'string' && HEX64_RE.test(reqSecret) ? reqSecret : randomHex(32)
      room = roomOfSecret(secret)
    }

    const name = typeof reqName === 'string' && reqName.trim().length > 0 ? reqName.trim().slice(0, 64) : 'Partida'
    const seed = typeof reqSeed === 'number' && Number.isInteger(reqSeed) && reqSeed >= 0 && reqSeed <= 0xffffffff ? reqSeed : randomSeed()
    const size = typeof reqSize === 'number' && WORLD_SIZES.has(reqSize) ? reqSize : 2048
    const players = typeof reqPlayers === 'number' && Number.isInteger(reqPlayers) && reqPlayers >= 1
      ? Math.min(reqPlayers, MAX_PLAYERS)
      : MAX_PLAYERS
    const pvp = typeof reqPvp === 'boolean' ? reqPvp : true
    const owner = ownerTokenForRoom(room, typeof reqOwner === 'string' ? reqOwner : undefined)
    const ownerName = cleanPublicText(parsed['ownerName']) ?? name

    try {
      const [hostingModule, probed] = await Promise.all([ensureHosting(), probeSignalInfo()])
      const sigInfo: ParsedSignalInfo = probed ?? { signal: 1, page: null, ice: [...DEFAULT_ICE] }
      const urls = readSignalMeta()

      let settled = false
      let resolveReady!: (info: PartyReadyInfo | undefined) => void
      let rejectReady!: (error: Error) => void
      const readyPromise = new Promise<PartyReadyInfo | undefined>((resolve, reject) => {
        resolveReady = resolve
        rejectReady = reject
      })

      let created!: Party
      created = new Party({
        module: hostingModule,
        rules: { name, seed, size, players, pvp },
        room,
        ...(secret !== undefined ? { secret } : {}),
        owner,
        ownerName,
        public: false,
        onReady: (info) => {
          if (!settled) {
            settled = true
            resolveReady(info)
          }
        },
        onPlayers: (count, max) => {
          if (activeParty === created) notifyParty(PARTY_EVENT_PLAYERS, JSON.stringify({ count, max }))
        },
        onSaveStatus: (ok, detail) => {
          if (activeParty !== created) return
          if (ok) notifyParty(PARTY_EVENT_SAVE_OK, '')
          else notifyParty(PARTY_EVENT_SAVE_FAILED, detail ?? '')
        },
        onLeaseLost: () => {
          if (!settled) {
            settled = true
            rejectReady(new PartyStoreError('lease_lost', TEXTOS.partyLeaseLost))
            return
          }
          if (activeParty === created) {
            activeParty = null
            activePublicAllowed = false
            clearPartyHooks()
            syncUnloadGuard()
            releaseAwake()
            notifyParty(PARTY_EVENT_CRASHED, JSON.stringify({ code: 'lease_lost', detail: '' }))
          }
        },
        onFailed: (detail, code) => {
          if (!settled) {
            settled = true
            rejectReady(code ? new PartyStoreError(code, detail) : new Error(detail))
            return
          }
          if (activeParty === created) {
            activeParty = null
            activePublicAllowed = false
            clearPartyHooks()
            syncUnloadGuard()
            releaseAwake()
            notifyParty(PARTY_EVENT_CRASHED, JSON.stringify({ code: 'failed', detail }))
          }
        },
      })

      const info = await readyPromise
      activeParty = created
      activeAwake = awake
      syncUnloadGuard()

      const finalRoom = info?.room ?? room
      const finalSecret = info?.secret ?? secret
      const finalName = info?.name ?? name
      const finalSeed = info?.seed ?? seed
      const finalSize = info?.size ?? size
      const finalPvp = info?.pvp ?? pvp
      const base = partyPageBase(sigInfo.page, location.href)
      const local = localKindOf(base)
      const publicAllowed = local === '' && probed !== null
      activePublicAllowed = publicAllowed
      const startPublic = reqPublic && publicAllowed
      const shareLink = `${base}/?sala=${finalRoom}`

      const onVisibility = (): void => { if (document.hidden && activeParty === created) created.save() }
      const onPageHide = (): void => { if (activeParty === created) created.save() }
      const onPointerDown = (): void => { activeAwake?.resume() }
      document.addEventListener('visibilitychange', onVisibility)
      window.addEventListener('pagehide', onPageHide)
      window.addEventListener('pointerdown', onPointerDown, { capture: true })
      detachPartyListeners = () => {
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('pagehide', onPageHide)
        window.removeEventListener('pointerdown', onPointerDown, { capture: true })
      }

      if (finalSecret) {
        created.publish(urls.wsRoom(finalRoom), finalSecret, {
          ice: sigInfo.ice,
          onState: (state) => {
            if (activeParty === created) {
              notifyParty(PARTY_EVENT_LINK, JSON.stringify({ state, page: sigInfo.page, link: shareLink, local }))
            }
          },
          onPublic: (on, ok, code) => {
            if (activeParty === created) {
              notifyParty(PARTY_EVENT_PUBLIC, JSON.stringify({ on, ok, ...(code !== undefined ? { code } : {}) }))
            }
          },
        })
        if (startPublic) created.setPublic(true)
      }

      return jsonBuffer({
        ok: true,
        room: finalRoom,
        name: finalName,
        seed: finalSeed,
        size: finalSize,
        pvp: finalPvp,
        players: created.maxPlayers,
        page: sigInfo.page,
        link: shareLink,
        local,
        public: startPublic,
      })
    } catch (error) {
      releaseIfUnused()
      return jsonBuffer(partyErrorPayload(error))
    }
  }

  const askParty = async (action: number, rawArgs: string, awake: AwakeHandle | null): Promise<ArrayBuffer> => {
    if (action === PARTY_INFO) {
      const info = await probeSignalInfo()
      if (!info) return jsonBuffer({ ok: false })
      const base = partyPageBase(info.page, location.href)
      return jsonBuffer({ ok: true, signal: 1, page: base, local: localKindOf(base) })
    }
    if (action === PARTY_PUBLIC_LIST) {
      const urls = readSignalMeta()
      const controller = new AbortController()
      const timer = setTimeout(() => { controller.abort() }, PUBLIC_TIMEOUT_MS)
      try {
        const response = await fetch(urls.public, { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) return jsonBuffer({ ok: false, error: 'service' })
        let raw: unknown
        try {
          raw = await response.json()
        } catch {
          return jsonBuffer({ ok: false, error: 'invalid' })
        }
        const rooms = parsePublicList(raw)
        if (!rooms) return jsonBuffer({ ok: false, error: 'invalid' })
        return jsonBuffer({ ok: true, rooms })
      } catch {
        return jsonBuffer({ ok: false, error: 'service' })
      } finally {
        clearTimeout(timer)
      }
    }
    if (action === PARTY_PUBLIC) {
      const parsed = parseJsonObject(rawArgs)
      if (!parsed || typeof parsed['on'] !== 'boolean') return jsonBuffer({ ok: false, error: 'invalid' })
      const on = parsed['on']
      if (!activeParty) return jsonBuffer({ ok: false, error: 'not_open' })
      if (on && !activePublicAllowed) return jsonBuffer({ ok: false, error: 'local' })
      activeParty.setPublic(on)
      return jsonBuffer({ ok: true, on })
    }
    if (action === PARTY_OPEN) return openParty(rawArgs, awake)
    if (action === PARTY_CLOSE) {
      const current = activeParty
      activeParty = null
      activePublicAllowed = false
      clearPartyHooks()
      syncUnloadGuard()
      releaseAwake()
      const saved = current ? await current.stop() : true
      return jsonBuffer({ ok: true, saved })
    }
    if (action === PARTY_LIST) {
      const db = await openPartyDb()
      try {
        const now = Date.now()
        const all = await listParties(db)
        return jsonBuffer({
          ok: true,
          parties: all.map((p) => ({
            room: p.room,
            name: p.name,
            seed: p.seed,
            size: p.size,
            pvp: p.pvp,
            worldgen: p.worldgen,
            format: p.format,
            created: p.created,
            played: p.played,
            leased: p.lease !== null && now - p.lease.at < LEASE_MS,
          })),
        })
      } catch (error) {
        return jsonBuffer(partyErrorPayload(error))
      } finally {
        db.close()
      }
    }
    if (action === PARTY_DELETE) {
      const parsed = parseJsonObject(rawArgs)
      const room = parsed?.['room']
      if (typeof room !== 'string' || !isValidRoomCode(room)) {
        return jsonBuffer({ ok: false, error: 'invalid', detail: '' })
      }
      if (activeParty?.room === room) {
        return jsonBuffer({ ok: false, error: 'leased', detail: TEXTOS.partyLeased })
      }
      const db = await openPartyDb()
      try {
        await deleteParty(db, room)
        return jsonBuffer({ ok: true, room })
      } catch (error) {
        return jsonBuffer(partyErrorPayload(error))
      } finally {
        db.close()
      }
    }
    if (action === PARTY_EXPORT) {
      const parsed = parseJsonObject(rawArgs)
      const room = parsed?.['room']
      if (typeof room !== 'string' || !isValidRoomCode(room)) {
        return jsonBuffer({ ok: false, error: 'invalid', detail: '' })
      }
      const db = await openPartyDb()
      try {
        const payload = await exportParty(db, room)
        downloadJsonFile(`amon-${room}.json`, payload)
        return jsonBuffer({ ok: true, room })
      } catch (error) {
        return jsonBuffer(partyErrorPayload(error))
      } finally {
        db.close()
      }
    }
    if (action === PARTY_IMPORT) {
      const parsed = rawArgs.trim() === '' ? null : parseJsonObject(rawArgs)
      const direct = typeof parsed?.['json'] === 'string' ? parsed['json'] : null
      let raw: string | null
      try {
        raw = direct ?? await pickJsonFile()
      } catch (error) {
        return jsonBuffer(partyErrorPayload(error))
      }
      if (raw === null) return jsonBuffer({ ok: false, error: 'cancelled', detail: '' })
      const db = await openPartyDb()
      try {
        const imported = await importParty(db, raw)
        return jsonBuffer({
          ok: true,
          party: {
            room: imported.room,
            name: imported.name,
            seed: imported.seed,
            size: imported.size,
            pvp: imported.pvp,
            worldgen: imported.worldgen,
            created: imported.created,
            played: imported.played,
          },
        })
      } catch (error) {
        return jsonBuffer(partyErrorPayload(error))
      } finally {
        db.close()
      }
    }
    return jsonBuffer({ ok: false, error: 'invalid', detail: '' })
  }

  const decode = async (blob: ArrayBuffer | undefined, offset: number, size: number, side: number, flip: boolean): Promise<ImageBitmap> => {
    if (!blob) throw new Error('no hay de dónde leer la imagen')
    const source = new Blob([new Uint8Array(blob, offset, size)])
    const options: ImageBitmapOptions = { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }
    const whole = await createImageBitmap(source, options)
    const longest = Math.max(whole.width, whole.height)
    if (side === 0 || longest <= side) return whole
    const fit = (length: number): number => Math.max(Math.round((length * side) / longest), 1)
    const small = await createImageBitmap(source, { ...options, resizeWidth: fit(whole.width), resizeHeight: fit(whole.height), resizeQuality: 'high' })
    whole.close()
    return small
  }

  return {
    web_page_flags: () => (desktop ? 1 : 0) | (location.protocol === 'https:' ? 2 : 0)
      | (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 4 : 0) | (hasGl ? 0 : 8),
    web_desktop: (id: number, action: number, pointer: number, size: number) => { fetched(id, askDesktop(action, module().text(pointer, size))) },
    web_party: (id: number, action: number, pointer: number, size: number) => {
      const argsText = module().text(pointer, size)
      if (action === PARTY_COPY) {
        const ok = copyTextSync(argsText)
        fetched(id, Promise.resolve(jsonBuffer({ ok })))
        return
      }
      // Se prende el sonido de -100 dB acá, adentro del clic de la persona, antes de cualquier await.
      let awake: AwakeHandle | null = null
      if (action === PARTY_OPEN && !activeParty) {
        const parsed = argsText.trim() === '' ? null : parseJsonObject(argsText)
        if (parsed?.['awake'] !== false) awake = stayAwake()
      }
      fetched(id, askParty(action, argsText, awake))
    },
    web_fetch: (id: number, pointer: number, size: number) => { fetched(id, download(module().text(pointer, size))) },
    web_image_decode: (id: number, blob: number, offset: number, bytes: number, size: number, flip: number) => {
      decode(blobs.get(blob), offset >>> 0, bytes >>> 0, size, flip !== 0).then(
        (image) => {
          images.set(++lastImage, image)
          module().send('amon_image', id, lastImage, image.width, image.height)
        },
        () => { module().send('amon_image', id, 0, 0, 0) },
      )
    },
    web_image_free: (id: number) => {
      const image = images.get(id)
      if (image instanceof ImageBitmap) image.close()
      images.delete(id)
    },

    web_workers_start: (count: number) => {
      for (const old of workers) old.terminate()
      workers = []
      try {
        for (let i = 0; i < count; i++) {
          const made = new Worker(new URL('worker.js', document.baseURI), { type: 'module' })
          made.onmessage = ({ data: message }: MessageEvent<FromWorker>) => {
            if (message.type === 'failed') failed(message.detail)
            else module().send('amon_worker_message', i, message.data, message.blob ? blobs.add(message.blob) : 0)
          }
          made.onerror = (event) => { failed(`worker: ${event.message}`) }
          workers.push(made)
          const start = (compiled: WebAssembly.Module): void => {
            const message: ToWorker = { type: 'start', module: compiled }
            made.postMessage(message)
          }
          worker.then(start, () => { failed('worker.wasm') })
        }
      } catch (error) {
        console.error(error)
      }
      return workers.length
    },
    web_worker_post: (index: number, pointer: number, size: number, blob: number) => {
      const data = module().copy(pointer, size)
      const buffer = blobs.take(blob)
      const message: ToWorker = { type: 'message', data, blob: buffer }
      workers[index]?.postMessage(message, { transfer: buffer ? [data.buffer, buffer] : [data.buffer] })
    },

    web_socket_open: (id: number, pointer: number, size: number) => {
      const closed = (): void => {
        sockets.delete(id)
        plugs.delete(id)
        syncUnloadGuard()
        module().send('amon_socket_close', id)
      }
      try {
        const url = module().text(pointer, size)
        if (url.startsWith(ROOM_SOCKET_PREFIX)) {
          const room = url.slice(ROOM_SOCKET_PREFIX.length)
          if (!isValidRoomCode(room)) {
            module().send('amon_socket_failed', id, SOCKET_FAIL.NO_ROOM)
            closed()
            return
          }
          let wrapper: Plug | null = null
          let inner: Plug | null = null
          let cancelled = false
          const own = (): boolean => !cancelled && wrapper !== null && plugs.get(id) === wrapper
          const events: PlugEvents = {
            open: () => { if (own()) module().send('amon_socket_open', id) },
            message: (data) => { if (own()) module().send('amon_socket_message', id, data) },
            failed: (reason) => { if (own()) module().send('amon_socket_failed', id, reason) },
            closed: () => {
              if (own()) {
                plugs.delete(id)
                syncUnloadGuard()
                module().send('amon_socket_close', id)
              }
            },
          }
          wrapper = {
            send: (data) => inner ? inner.send(data) : false,
            close: () => {
              cancelled = true
              inner?.close()
              inner = null
            },
          }
          plugs.set(id, wrapper)
          syncUnloadGuard()
          if (activeParty && activeParty.room === room) {
            inner = activeParty.join(events)
            return
          }
          const urls = readSignalMeta()
          void fetchSignalInfo().then((sigInfo) => {
            if (!own()) return
            inner = joinRoom(urls.wsRoom(room), events, { ice: sigInfo.ice })
          })
          return
        }
        const socket = new WebSocket(url)
        socket.binaryType = 'arraybuffer'
        const current = (): boolean => sockets.get(id) === socket
        socket.onopen = () => { if (current()) module().send('amon_socket_open', id) }
        socket.onmessage = ({ data }: MessageEvent<unknown>) => {
          if (current() && data instanceof ArrayBuffer) module().send('amon_socket_message', id, new Uint8Array(data))
        }
        socket.onclose = () => { if (current()) closed() }
        sockets.set(id, socket)
        syncUnloadGuard()
      } catch {
        // Una dirección que no sirve: es lo mismo que no poder conectar.
        closed()
      }
    },
    web_socket_send: (id: number, pointer: number, size: number) => {
      const plug = plugs.get(id)
      if (plug) return plug.send(module().copy(pointer, size)) ? 1 : 0
      const socket = sockets.get(id)
      if (socket?.readyState !== WebSocket.OPEN) return 0
      socket.send(module().copy(pointer, size))
      return 1
    },
    web_socket_close: (id: number) => {
      plugs.get(id)?.close()
      plugs.delete(id)
      const socket = sockets.get(id)
      sockets.delete(id)
      syncUnloadGuard()
      socket?.close()
    },

    web_storage_get: (keyPointer: number, keySize: number, pointer: number, size: number) => {
      try {
        const value = storage()?.getItem(module().text(keyPointer, keySize)) ?? null
        if (value === null) return -1
        const encoded = new TextEncoder().encode(value)
        module().bytes().set(encoded.subarray(0, size >>> 0), pointer >>> 0)
        return encoded.length
      } catch {
        return -1
      }
    },
    web_storage_set: (keyPointer: number, keySize: number, pointer: number, size: number) => {
      const store = storage()
      if (!store) return 0
      try {
        store.setItem(module().text(keyPointer, keySize), module().text(pointer, size))
        return 1
      } catch {
        return 0
      }
    },

    web_pointer_lock: (on: number) => {
      if (on !== 0) lock(canvas)
      else if (document.pointerLockElement) document.exitPointerLock()
    },
    web_timer: (id: number, ms: number) => { setTimeout(() => { module().send('amon_timer', id) }, ms) },
    web_reload_page: () => { location.reload() },
    web_open_page: (pointer: number, size: number) => { location.search = module().text(pointer, size) },
    web_page_hidden: () => document.hidden,
    web_frame_pace: (free: number) => { pace.free = free !== 0 },
    web_save_file: (namePointer: number, nameSize: number, pointer: number, size: number) => {
      const link = document.createElement('a')
      const url = URL.createObjectURL(new Blob([module().copy(pointer, size)], { type: 'application/json' }))
      link.href = url
      link.download = module().text(namePointer, nameSize)
      link.click()
      setTimeout(() => { URL.revokeObjectURL(url) }, 10_000)
    },

    web_sound_new: (pointer: number, count: number, rate: number) => {
      const samples = module().copy(pointer, (count >>> 0) * 4)
      return audio.add(new Float32Array(samples.buffer), rate >>> 0)
    },
    web_sound_load: (pointer: number, size: number, count: number, step: number) =>
      audio.load(download(module().text(pointer, size)), count >>> 0, step),
    web_sound_play: (sound: number, volume: number, rate: number, x: number, y: number, z: number) => { audio.play(sound, volume, rate, x, y, z) },

    web_sound_volume: (effects: number, ambience: number) => { audio.setVolume(effects, ambience) },
    web_sound_bed: (pointer: number, size: number) => audio.beds.add(module().text(pointer, size)),
    web_sound_bed_level: (bed: number, level: number) => { audio.beds.level(bed, level) },
    web_sound_shelter: (cover: number) => { audio.beds.shelter(cover) },
    web_gpu_name: (pointer: number, size: number) => {
      const gl = hasGl ? canvas.getContext('webgl2') : null
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      const name: unknown = gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null
      const encoded = new TextEncoder().encode(typeof name === 'string' ? name : '').subarray(0, size >>> 0)
      module().bytes().set(encoded, pointer >>> 0)
      return encoded.length
    },
    web_gpu_speed: () => gpuSpeed(),

    web_picture_open: (id: number, width: number, height: number) => {
      const picture = dom.picture(id)
      picture.width = width
      picture.height = height
    },
    web_picture_put: (id: number, x: number, y: number, width: number, height: number, blob: number) => {
      const pixels = blobs.take(blob)
      // Lo que falta queda transparente: abajo está la lámina más gruesa.
      if (!pixels || pixels.byteLength !== width * height * 4) return
      dom.picture(id).getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), x, y)
    },
    web_picture_from_gl: (id: number, framebuffer: number, width: number, height: number) => {
      const w = width >>> 0
      const h = height >>> 0
      if (!glReader || w === 0 || h === 0) return 0
      const picture = dom.picture(id)
      const ctx = picture.getContext('2d')
      if (!ctx) return 0
      let slot = glScratch.get(id)
      if (!slot || slot.width !== w || slot.height !== h) {
        const raw = new Uint8Array(w * h * 4)
        const rowBytes = w * 4
        const rows: Uint8Array[] = []
        for (let y = 0; y < h; y++) rows.push(raw.subarray(y * rowBytes, (y + 1) * rowBytes))
        slot = { raw, rows, image: ctx.createImageData(w, h), width: w, height: h }
        glScratch.set(id, slot)
      }
      if (!glReader.readFramebuffer(framebuffer >>> 0, w, h, slot.raw)) return 0
      if (picture.width !== w) picture.width = w
      if (picture.height !== h) picture.height = h
      // WebGL tiene y = 0 abajo y el canvas 2D arriba: se copian las filas al revés, reutilizando vistas.
      const rowBytes = w * 4
      const { rows, image } = slot
      for (let y = 0; y < h; y++) image.data.set(rows[h - 1 - y]!, y * rowBytes)
      ctx.putImageData(image, 0, 0)
      return 1
    },

    web_dom_apply: (pointer: number, size: number) => {
      const from = pointer >>> 0
      dom.apply(module().bytes().subarray(from, from + (size >>> 0)))
    },
    web_photo_capture: (width: number, height: number) => photo.capture(width >>> 0, height >>> 0),
    web_photo_record: (on: number, width: number, height: number) => photo.record(on !== 0, width >>> 0, height >>> 0),
  } satisfies Record<string, Import>
}

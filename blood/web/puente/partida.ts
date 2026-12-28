/** El Worker de la partida propia: `hosting.wasm` con reloj y mensajes. Lo maneja `salas.ts` desde la página. */
import { Blobs, commonHost } from './host.ts'
import { Module, importsFor } from './modulo.ts'

export interface PartyRules { seed: number; size: number; players: number }
export type ToParty =
  | { type: 'start'; module: WebAssembly.Module; rules: PartyRules }
  | { type: 'open' | 'close'; conn: number }
  | { type: 'data'; conn: number; data: Uint8Array<ArrayBuffer> }
  /** Lo que una conexión tiene sin salir. */
  | { type: 'backlog'; conn: number; bytes: number }
  | { type: 'stats' }
export interface PartyStats { steps: number; avgMs: number; p95Ms: number; p99Ms: number; maxMs: number; lateP95Ms: number; lateMaxMs: number; lost: number; memoryMb: number; startMs: number }
export type FromParty = { type: 'ready' } | { type: 'out'; packet: Uint8Array<ArrayBuffer> } | { type: 'failed'; detail: string } | { type: 'stats'; stats: PartyStats }

const STEP_MS = 1000 / 30
const KEPT = 3600
const say = (message: FromParty, transfer: Transferable[] = []): void => { self.postMessage(message, { transfer }) }

let module: Module | null = null
let startMs = 0
const waiting: ToParty[] = []
const work: number[] = []
const late: number[] = []
let steps = 0
let lost = 0
let expected = 0

const nothing = new Uint8Array(0)
function deliver(to: Module, message: ToParty): void {
  if (message.type === 'data') to.send('amon_hosting_event', 1, message.conn, message.data, performance.now())
  else if (message.type === 'open') to.send('amon_hosting_event', 0, message.conn, nothing, performance.now())
  else if (message.type === 'close') to.send('amon_hosting_event', 2, message.conn, nothing, performance.now())
  else if (message.type === 'backlog') to.send('amon_hosting_backlog', message.conn, message.bytes)
  else if (message.type === 'stats') say({ type: 'stats', stats: stats() })
}

const keep = (list: number[], value: number, at: number): void => { list[at % KEPT] = value }
/** Desde la pregunta anterior. */
function stats(): PartyStats {
  const sorted = Float64Array.from(work).sort()
  const delays = Float64Array.from(late).sort()
  const at = (list: Float64Array, part: number): number => list[Math.min(list.length - 1, Math.floor(list.length * part))] ?? 0
  const found = {
    steps, avgMs: sorted.reduce((sum, ms) => sum + ms, 0) / Math.max(sorted.length, 1), p95Ms: at(sorted, 0.95), p99Ms: at(sorted, 0.99), maxMs: at(sorted, 1),
    lateP95Ms: at(delays, 0.95), lateMaxMs: at(delays, 1), lost, memoryMb: (module?.memory.buffer.byteLength ?? 0) / 1048576, startMs,
  }
  work.length = late.length = steps = lost = 0
  return found
}

function loop(app: Module): void {
  if (!app.alive) return
  const begin = performance.now()
  app.send('amon_hosting_step', begin)
  const end = performance.now()
  keep(work, end - begin, steps)
  keep(late, Math.max(begin - expected, 0), steps)
  if (begin - expected > STEP_MS * 5) lost += Math.floor((begin - expected) / STEP_MS) - 5
  steps++
  const left = Number(app.call('amon_hosting_left', app.handle, end))
  expected = end + left
  setTimeout(() => { loop(app) }, left)
}

async function start(compiled: WebAssembly.Module, rules: PartyRules): Promise<void> {
  const begin = performance.now()
  const blobs = new Blobs()
  const current = (): Module => {
    if (!module) throw new Error('el módulo todavía no está')
    return module
  }
  const reply = {
    web_reply: (pointer: number, size: number) => {
      const packet = current().copy(pointer, size)
      say({ type: 'out', packet }, [packet.buffer])
    },
  }
  const imports = importsFor(compiled, { ...commonHost(current, blobs), ...reply }, (name) => { throw new Error(`${name} no existe en la partida`) })
  const app = new Module(await WebAssembly.instantiate(compiled, imports), (detail) => { say({ type: 'failed', detail }) })
  module = app
  app.start('amon_hosting_init', rules.seed, rules.size, rules.players, performance.now())
  startMs = performance.now() - begin
  for (const message of waiting.splice(0)) deliver(app, message)
  expected = performance.now()
  say({ type: 'ready' })
  loop(app)
}

self.onmessage = ({ data: message }: MessageEvent<ToParty>) => {
  if (message.type === 'start') start(message.module, message.rules).catch((error: unknown) => { say({ type: 'failed', detail: error instanceof Error ? error.message : String(error) }) })
  else if (module) deliver(module, message)
  else waiting.push(message)
}

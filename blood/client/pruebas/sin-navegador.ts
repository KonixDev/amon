/**
 * Juega con `client.wasm` en Bun, sin navegador, contra el servidor TypeScript: dos jugadores entran, caminan sin
 * correcciones, talan, construyen, disparan, se reconectan, se matan y reaparecen.
 *
 *   bun blood/client/pruebas/sin-navegador.ts [client.wasm]      sin ruta usa blood/dist/client/client.wasm
 *
 * WebGL es el de mentira de `web/puente` sin contexto: cada `gl_*` contesta 0. Sirve con un `client.wasm` compilado con
 * dobles de `world` y `entities`; con los de verdad hacen falta también los Workers.
 */
import { Database } from 'bun:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Blobs, commonHost } from '../../web/puente/host.ts'
import { Module, importsFor } from '../../web/puente/modulo.ts'
import type { Import } from '../../web/puente/modulo.ts'

const ROOT = join(import.meta.dir, '../../..')
const FILE = process.argv[2] ?? join(ROOT, 'blood/dist/client/client.wasm')
const compiled = new WebAssembly.Module(readFileSync(FILE))
const [FORWARD, RUN] = [1, 32]

let failed = 0
function check(what: string, ok: boolean, detail: unknown = ''): void {
  if (!ok) failed++
  console.log(`${ok ? 'ok   ' : 'FALLA'} ${what}${ok && detail === '' ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}

interface Place { x: number; y: number; z: number }
interface State extends Place {
  screen: string; id: number; hp: number; dead: boolean; retry: number; item: number; yaw: number
  inventory: { item: number; count: number; extra: number }[]
  players: (Place & { id: number; name: string })[]
  pieces: { id: number; piece: number; pos: Place }[]
  build: { piece: number; code: number; transform: Place | null } | null
  resources: { resourceId: number; hp: number }[]
  chat: { from: string; text: string }[]
  lastDeath: { killerName: string; item: number } | null
  projectiles: number
}
interface NetState { received: number; sent: number; rtt: number; online: boolean; pending: number; lastError: number; corrections: number }

/** Una página de mentira. */
class Player {
  readonly storage: Map<string, string>
  readonly module: Module
  crashed = ''
  drawn = 0
  sounds = 0
  private readonly sockets = new Map<number, WebSocket>()
  private readonly loop: ReturnType<typeof setInterval>

  constructor(name: string, served: string) {
    this.storage = new Map([['amon.name', name]])
    let module: Module | null = null
    const current = (): Module => {
      if (!module) throw new Error('el módulo todavía no está')
      return module
    }
    const blobs = new Blobs()
    const page: Record<string, Import> = {
      web_page_flags: () => 0,
      web_storage_get: (keyPointer: number, keySize: number, pointer: number, size: number) => {
        const value = this.storage.get(current().text(keyPointer, keySize))
        if (value === undefined) return -1
        const encoded = new TextEncoder().encode(value)
        current().bytes().set(encoded.subarray(0, size), pointer)
        return encoded.length
      },
      web_storage_set: (keyPointer: number, keySize: number, pointer: number, size: number) => {
        this.storage.set(current().text(keyPointer, keySize), current().text(pointer, size))
        return 1
      },
      web_timer: (id: number, ms: number) => { setTimeout(() => { this.module.send('amon_timer', id) }, ms) },
      web_fetch: (id: number) => { setTimeout(() => { this.module.send('amon_fetched', id, 0, 0, 0) }, 1) },
      web_socket_open: (id: number, pointer: number, size: number) => {
        const socket = new WebSocket(current().text(pointer, size))
        socket.binaryType = 'arraybuffer'
        const mine = (): boolean => this.sockets.get(id) === socket
        socket.onopen = () => { if (mine()) this.module.send('amon_socket_open', id) }
        socket.onmessage = ({ data }: MessageEvent<unknown>) => { if (mine() && data instanceof ArrayBuffer) this.module.send('amon_socket_message', id, new Uint8Array(data)) }
        socket.onclose = () => {
          if (!mine()) return
          this.sockets.delete(id)
          this.module.send('amon_socket_close', id)
        }
        this.sockets.set(id, socket)
      },
      web_socket_send: (id: number, pointer: number, size: number) => {
        const socket = this.sockets.get(id)
        if (socket?.readyState !== WebSocket.OPEN) return 0
        socket.send(current().copy(pointer, size))
        return 1
      },
      web_socket_close: (id: number) => {
        const socket = this.sockets.get(id)
        this.sockets.delete(id)
        socket?.close()
      },
      web_sound_new: (_pointer: number, count: number) => (count > 0 ? ++this.sounds : 0),
      web_sound_load: (_pointer: number, _size: number, count: number) => {
        this.sounds += count
        return this.sounds - count + 1
      },
      web_sound_volume: () => {},
      web_sound_bed: () => 0,
      web_sound_bed_level: () => {},
      web_sound_shelter: () => {},
      web_gpu_name: () => 0,
      web_gpu_speed: () => 0,
      web_dom_apply: () => { this.drawn++ },
    }
    const imports = importsFor(compiled, { ...commonHost(current, blobs), ...page }, () => {})
    module = new Module(new WebAssembly.Instance(compiled, imports), (detail) => { this.crashed = detail })
    this.module = module
    const encoder = new TextEncoder()
    this.module.start('amon_init', encoder.encode('?prueba=1&calidad=low'), encoder.encode(served), 1280, 720, 1)
    this.loop = setInterval(() => { this.module.send('amon_frame', performance.now()) }, 16)
  }

  /** El botón «Entrar» (`Act.JOIN`). */
  join(): void { this.module.send('amon_ui_event', 5 << 16, 4, new Uint8Array(0), 0, 0) }
  ask<T>(name: string, ...args: unknown[]): T { return this.module.query(name, args) as T }
  do(name: string, ...args: unknown[]): void { this.module.query(name, args) }
  state(): State | undefined { return this.ask<State | undefined>('state') }
  get now(): State {
    const state = this.state()
    if (!state) throw new Error(`sin partida ${this.crashed}`)
    return state
  }
  async until(what: string, done: (s: State) => boolean, ms = 8000): Promise<boolean> {
    for (const start = performance.now(); performance.now() - start < ms;) {
      const state = this.state()
      if (state && done(state)) return true
      if (this.crashed) break
      await Bun.sleep(30)
    }
    check(what, false, this.crashed || 'no pasó a tiempo')
    return false
  }
  lookAt(to: Place): void {
    const { x, y, z } = this.now
    const flat = Math.hypot(to.x - x, to.z - z)
    this.do('look', Math.atan2(x - to.x, z - to.z), Math.atan2(to.y - y - 1.65, flat))
  }
  /** Se corta el cable: el módulo se entera por `amon_socket_close`. */
  cut(): void { for (const socket of this.sockets.values()) socket.close() }
  stop(): void {
    clearInterval(this.loop)
    for (const socket of this.sockets.values()) socket.close()
    this.sockets.clear()
  }
}

const data = mkdtempSync(join(tmpdir(), 'amon-cliente-'))
const probe = Bun.serve({ port: 0, fetch: () => new Response('') })
const port = probe.port
await probe.stop(true)
function serve(): Bun.Subprocess {
  return Bun.spawn(['bun', join(ROOT, 'server/src/main.ts'), '--port', String(port), '--data', data, '--kit', 'prueba', '--size', '2048', '--seed', '7'], {
    env: { ...process.env, AMON_NO_CLIENT: '1' }, stdout: 'ignore', stderr: 'inherit',
  })
}
async function ready(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await fetch(`http://127.0.0.1:${port}/info`).then((r) => r.ok, () => false)) return
    await Bun.sleep(100)
  }
  throw new Error('el servidor no levantó')
}

let server = serve()
const players: Player[] = []
try {
  await ready()
  const ana = new Player('Ana', `127.0.0.1:${port}`)
  const beto = new Player('Beto', `127.0.0.1:${port}`)
  players.push(ana, beto)
  await Bun.sleep(100)
  check('antes de entrar no contesta nada', ana.state() === undefined && ana.drawn > 0)
  ana.join()
  beto.join()
  const inside = (s: State): boolean => s.screen === 'game' && s.inventory.some((slot) => slot.item !== 0)
  check('entran', await ana.until('entra Ana', inside) && await beto.until('entra Beto', inside), ana.crashed)
  const token = ana.storage.get(`amon.token.127.0.0.1:${port}`) ?? ''
  check('la identidad queda guardada con la clave y el formato de siempre', /^[0-9a-f]{64}$/.test(token), [...ana.storage.keys()].join(' '))
  check('hay marcas de carga', typeof ana.ask<{ playable: number }>('marks').playable === 'number')

  // Caminar diez segundos, girando.
  await Bun.sleep(700)
  const from = ana.now
  const before = ana.ask<NetState>('net')
  let metres = 0
  let last: Place = from
  for (let i = 0; i < 20; i++) {
    ana.do('look', from.yaw + Math.sin(i / 3) * 0.5, 0)
    ana.do('press', FORWARD | (i % 6 < 3 ? RUN : 0), 520)
    await Bun.sleep(500)
    const s = ana.now
    metres += Math.hypot(s.x - last.x, s.z - last.z)
    last = s
  }
  await Bun.sleep(300)
  const net = ana.ask<NetState>('net')
  check('camina 10 s sin correcciones', net.corrections === before.corrections && metres > 15, `${metres.toFixed(1)} m, ${net.corrections - before.corrections} correcciones, última ${net.lastError.toFixed(4)}`)
  check('la red se mide', net.online && net.rtt >= 0 && net.sent > 1000 && net.received > 1000)

  // Talar: el árbol en pie más cercano.
  const tree = (): (Place & { resourceId: number; kind: number }) | undefined => {
    const { x, z } = ana.now
    return ana.ask<(Place & { resourceId: number; kind: number })[]>('props', 120).filter((p) => p.kind < 4).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]
  }
  const target = tree()
  if (target) {
    for (const start = performance.now(); performance.now() - start < 40_000;) {
      const { x, z } = ana.now
      if (Math.hypot(target.x - x, target.z - z) < 1.5) break
      ana.do('look', Math.atan2(x - target.x, z - target.z), 0)
      ana.do('press', FORWARD | RUN | (Math.random() < 0.03 ? 16 : 0), 120)
      await Bun.sleep(80)
    }
    ana.do('press', 0, 0)
    ana.do('select', 1)
    const wood = (s: State): number => s.inventory.reduce((n, slot) => n + (slot.item === 9 ? slot.count : 0), 0)
    const had = wood(ana.now)
    ana.lookAt({ x: target.x, y: ana.now.y + 1.3, z: target.z })
    ana.do('click')
    const got = await ana.until('tala', (s) => wood(s) > had, 6000)
    ana.do('release')
    check('tala', got, `${wood(ana.now) - had} de madera`)
  } else check('tala', false, 'no hay árboles cerca')

  // Construir: un cimiento donde entre, girando si hace falta.
  ana.do('select', 2)
  ana.do('piece', 1)
  let placed = false
  for (let i = 0; i < 24 && !placed; i++) {
    ana.do('look', (i * Math.PI) / 6, i < 12 ? -0.45 : -0.65)
    await Bun.sleep(120)
    if (ana.now.build?.code !== 0) continue
    const count = ana.now.pieces.length
    ana.do('place')
    placed = await ana.until('construye', (s) => s.pieces.length > count, 2000)
  }
  check('construye un cimiento', placed, ana.now.build)

  // Disparar.
  ana.do('select', 4)
  await Bun.sleep(700)
  ana.do('look', ana.now.yaw, 0.3)
  ana.do('click')
  ana.do('release')
  check('dispara y gasta una bala', await ana.until('dispara', (s) => s.inventory[4]?.extra === 11, 2000))

  ana.do('chat', 'hola')
  check('el chat llega al otro', await beto.until('chat', (s) => s.chat.some((line) => line.from === 'Ana' && line.text === 'hola'), 3000))

  // Un corte de red: vuelve sola y sigue teniendo lo construido a la vista.
  ana.cut()
  check('avisa que se cortó', await ana.until('corte', (s) => s.retry > 0, 3000))
  check('vuelve sola', await ana.until('vuelve', (s) => s.retry === 0 && s.pieces.length > 0, 8000) && ana.ask<NetState>('net').online)

  // Reinicio del servidor, que avisa: vuelven a la entrada, y al entrar de nuevo están lado a lado.
  const spot = ana.now
  server.kill('SIGINT')
  await server.exited
  await Bun.sleep(300)
  check('si el servidor se cierra vuelven a la entrada', ana.state() === undefined && beto.state() === undefined)
  const db = new Database(join(data, 'world.sqlite'))
  db.run('UPDATE players SET x = ?, y = ?, z = ? WHERE name = ?', [spot.x + 2, spot.y + 1.5, spot.z, 'Beto'])
  db.close()
  server = serve()
  await ready()
  ana.join()
  beto.join()
  const back = (s: State): boolean => s.screen === 'game' && s.players.length > 0
  const met = await ana.until('vuelve Ana', back, 15_000) && await beto.until('vuelve Beto', back, 15_000)
  check('entran de nuevo, con el mismo personaje, y se ven', met && ana.now.id === spot.id && ana.now.players[0]?.name === 'Beto', ana.state()?.players)
  await Bun.sleep(1200)
  ana.do('select', 4)
  await Bun.sleep(700)
  for (let i = 0; i < 40 && !beto.now.dead; i++) {
    const seen = ana.now.players[0]
    if (seen) ana.lookAt({ x: seen.x, y: seen.y + 1.1, z: seen.z })
    ana.do('click')
    ana.do('release')
    await Bun.sleep(170)
  }
  check('muere', beto.now.dead && beto.now.lastDeath?.killerName === 'Ana', beto.now.lastDeath)
  await Bun.sleep(300)
  for (let i = 0; i < 30 && beto.now.dead; i++) {
    beto.do('respawn')
    await Bun.sleep(400)
  }
  check('reaparece', !beto.now.dead && beto.now.hp > 0, `vida ${beto.now.hp}`)
  check('ninguno se frenó', ana.crashed === '' && beto.crashed === '', `${ana.crashed}${beto.crashed}`)
} catch (error) {
  check('la prueba termina', false, error instanceof Error ? error.stack ?? error.message : String(error))
} finally {
  for (const player of players) player.stop()
  server.kill()
  await server.exited
  rmSync(data, { recursive: true, force: true })
}
console.log(failed === 0 ? 'todo bien' : `${failed} fallas`)
process.exit(failed === 0 ? 0 : 1)

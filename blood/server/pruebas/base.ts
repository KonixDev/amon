/**
 * Prueba la base del servidor de Blood entera, con el binario de verdad y contra el servidor de TypeScript:
 *   AISLADO="…" bun blood/server/pruebas/base.ts            compila y prueba
 *   SERVIDOR=/ruta PARTIDA=/ruta bun …/base.ts              con binarios ya hechos
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import type { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContainer, createInventory } from '../../../shared/src/game/index.ts'
import type { Inventory } from '../../../shared/src/game/index.ts'
import { ItemId, PieceKind, Tier, decodeServer } from '../../../shared/src/protocol/index.ts'
import { loadConfig } from '../../../server/src/config.ts'
import { Store } from '../../../server/src/store.ts'
import type { Changes, PieceExtra } from '../../../server/src/store.ts'
import { SavedGame } from '../../../tools/partida.ts'
import { PropKind, WORLDGEN_VERSION } from '../../mundo/index.ts'

const tmp = mkdtempSync(join(tmpdir(), 'amon-base-'))
const children = new Set<Bun.Subprocess>()
let failed = 0

function check(what: string, ok: boolean, detail: unknown = ''): void {
  if (!ok) failed++
  console.log(`${ok ? 'ok   ' : 'FALLA'} ${what}${ok ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}
function same(what: string, got: string, want: string): void {
  const a = got.split('\n')
  const b = want.split('\n')
  const at = b.findIndex((line, i) => line !== a[i])
  check(what, got === want, `renglón ${at}\n  vino:   ${a[at]}\n  tenía:  ${b[at]}`)
}

function build(entry: string, name: string): string {
  const out = join(tmp, name)
  const { exitCode, stderr, stdout } = Bun.spawnSync([join(import.meta.dir, '../../scripts/blood.sh'), 'build', entry, '-o', out])
  if (exitCode !== 0) throw new Error(`no compila ${entry}\n${stdout}${stderr}`)
  return out
}
const SERVER = process.env['SERVIDOR'] ?? build('amon.server.main', 'servidor-bin')
const PARTIDA = process.env['PARTIDA'] ?? build('amon.server.pruebas.main', 'partida-bin')

const PARAMS = { seed: 7, size: 2048 } as const
const partida = (order: string, dir: string, seed: number = PARAMS.seed): { code: number | null; out: string; err: string } => {
  const { exitCode, stdout, stderr } = Bun.spawnSync([PARTIDA, order, dir, String(seed), String(PARAMS.size)])
  return { code: exitCode, out: String(stdout), err: String(stderr) }
}

// ───────────────────────────── la partida, con los dos servidores ─────────────────────────────

const pack = (list: Inventory): string =>
  JSON.stringify(list.flatMap((s, i) => (s.item === ItemId.None ? [] : [[i, s.item, s.count, s.extra]])))
const EXTRA_KEYS: readonly (keyof PieceExtra)[] = [
  'litAt', 'ranMs', 'refillAt', 'spot', 'damagedAt', 'authorized', 'upkeepAt', 'owed', 'unpaid', 'code', 'remembered', 'readyAt',
  'detonateAt', 'attachedTo', 'decayAt', 'decay',
]

/** Lo mismo que escribe `partida leer`. */
function dump(dir: string): string {
  const store = new SavedGame(dir, PARAMS, WORLDGEN_VERSION)
  const lines: (string | number | boolean)[][] = []
  const world = store.loadWorld()
  if (world) lines.push(['mundo', world.nextId, world.worldMs, world.dayTime])
  for (const identity of IDENTITIES) {
    const p = store.findPlayer(identity)
    if (p) {
      lines.push(['jugador', p.id, p.identity, p.name, p.x, p.y, p.z, p.yaw, p.hp, p.dead, p.selected, pack(p.inventory), JSON.stringify(p.blueprints)])
    }
  }
  for (const p of store.loadPieces()) {
    lines.push([
      'pieza', p.id, p.piece, p.tier, p.pos.x, p.pos.y, p.pos.z, p.yaw, p.hp, p.owner, p.state, p.placedAt,
      p.items ? `${p.items.length} ${pack(p.items)}` : 'null', JSON.stringify(p.extra, [...EXTRA_KEYS, ...Object.values(ItemId).map(String)]),
    ])
  }
  for (const b of store.loadBags()) lines.push(['bolsa', b.id, b.name, b.x, b.y, b.z, b.expiresAt, `${b.inventory.length} ${pack(b.inventory)}`])
  for (const r of store.loadResources()) lines.push(['recurso', r.resourceId, r.kind, r.x, r.z, r.remaining, r.respawnAt])
  for (const identity of [...BANNED, 'feedfacefeedface'].sort()) if (store.isBanned(identity)) lines.push(['expulsado', identity])
  store.close()
  return `${lines.map((l) => l.join('\t')).join('\n')}\n`
}

const IDENTITIES = Array.from({ length: 40 }, (_, i) => i.toString(16).padStart(64, 'a'))
const BANNED = ['00ff'.repeat(16), '0123456789abcdef']

function sample(): Changes {
  let state = 12345
  const random = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  const fill = (list: Inventory): Inventory =>
    list.map((slot, i) => (i % 3 === 0 ? { item: ItemId.Wood, count: 1 + (i % 7), extra: i % 2 } : slot))
  const extras: PieceExtra[] = [
    {}, { litAt: 1234.5, ranMs: 0 }, { refillAt: 1e21, spot: 3 }, { damagedAt: 0.1, authorized: [1, 4294967295], upkeepAt: 1e-7, owed: { [ItemId.Wood]: 0.30000000000000004, [ItemId.Stone]: 2 }, unpaid: [ItemId.Wood] },
    { code: '0042', remembered: [] }, { readyAt: 5 }, { detonateAt: 6, attachedTo: 0 }, { decayAt: 7, decay: 0.25, owed: {}, unpaid: [] },
  ]
  const kinds = Object.values(PieceKind)
  return {
    world: { nextId: 5000, worldMs: 987654.321, dayTime: 0.8333333333333334 },
    players: IDENTITIES.map((identity, i) => ({
      id: i + 1, identity, name: ['Ana', 'Beto «el» ñandú', "O'Higgins \"x\"", '😀 \\ \t'][i % 4], x: random() * 4096 - 2048, y: -random(), z: 1 / (i + 1), yaw: random() * 6.283185307179586, hp: i, dead: i % 5 === 0, selected: i % 6,
      inventory: fill(createInventory()), blueprints: i % 2 ? [ItemId.Bow, ItemId.Pistol9mm] : [],
    })),
    pieces: Array.from({ length: 600 }, (_, i) => {
      const piece = kinds[i % kinds.length]
      const empty = createContainer(piece)
      return {
        id: 100 + i * 3, piece, tier: Object.values(Tier)[i % 4], pos: { x: Math.fround(random() * 100), y: random() * 1e-9, z: -random() * 1e9 }, yaw: random(), hp: i, owner: i % 50, state: i % 3,
        placedAt: i * 1000.5, items: empty && fill(empty), extra: extras[i % extras.length],
      }
    }),
    removedPieces: [],
    bags: [{ id: 4000, name: 'Ana', x: 1, y: 2.5, z: -3, expiresAt: 1.2e6, inventory: fill(createInventory()) }, { id: 4001, name: 'Caja', x: 0, y: 0, z: 0, expiresAt: 0, inventory: fill(createInventory(48)) }],
    removedBags: [],
    resources: Array.from({ length: 300 }, (_, i) => ({ resourceId: 4294967295 - i, kind: Object.values(PropKind)[i % 11], x: random(), z: -random(), remaining: i, respawnAt: i / 7 })).reverse(),
    removedResources: [],
  }
}

function integrity(what: string, file: string): void {
  const db = new Database(file, { readwrite: true })
  const rows = db.query<{ integrity_check: string }, []>('PRAGMA integrity_check').all()
  check(`${what}: integrity_check`, rows.length === 1 && rows[0].integrity_check === 'ok', rows)
  db.close()
}

function saves(): void {
  const dir = join(tmp, 'partida')
  const store = new SavedGame(dir, PARAMS, WORLDGEN_VERSION)
  store.save(sample())
  for (const identity of BANNED) store.ban(identity, 'Malo')
  check('con la partida abierta en Bun, Blood no entra', partida('leer', dir).err.includes('Otro servidor'), partida('leer', dir))
  store.close()

  const before = dump(dir)
  same('lo que guardó Bun, leído por Blood', partida('leer', dir).out, before)
  const other = partida('leer', dir, 8)
  check('otra semilla: avisa y no abre', other.code === 1 && other.err.includes('semilla 7'), other)
  const changed = partida('cambiar', dir)
  check('Blood cambia y guarda', changed.code === 0 && changed.out !== before, changed.err)
  integrity('después de Blood', join(dir, 'world.sqlite'))
  same('lo que guardó Blood, leído por Bun', dump(dir), changed.out)
  const again = new SavedGame(dir, PARAMS, WORLDGEN_VERSION)
  again.save({ ...sample(), pieces: [], players: [], bags: [], resources: [], removedPieces: [900] })
  again.close()
  same('y otra vez Blood, después de guardar Bun', partida('leer', dir).out, dump(dir))

  const copy = join(tmp, 'copia')
  mkdirSync(copy)
  const [name] = readdirSync(join(dir, 'backups'))
  writeFileSync(join(copy, 'world.sqlite'), readFileSync(join(dir, 'backups', name)))
  integrity('la copia', join(copy, 'world.sqlite'))
  same('la copia, abierta por Bun', dump(copy), changed.out)

  const schema = (file: string): string => {
    const db = new Database(file, { readwrite: true })
    const rows = db.query<{ name: string; sql: string | null }, []>('SELECT name, sql FROM sqlite_schema ORDER BY name').all()
    db.close()
    return rows.map((r) => `${r.name} ${r.sql?.replace(/\s+/g, ' ')}`).join('\n')
  }
  const fresh = join(tmp, 'nueva')
  check('Blood crea una partida', partida('leer', fresh).code === 0)
  same('las tablas que crea Blood son las de Bun', schema(join(fresh, 'world.sqlite')), schema(join(dir, 'world.sqlite')))
  const seeded = new SavedGame(fresh, PARAMS, WORLDGEN_VERSION)
  seeded.save(sample())
  seeded.close()
  same('una partida que creó Blood, usada por Bun', partida('leer', fresh).out, dump(fresh))
  console.log(`     guardar 5000 piezas: ${partida('medir', dir).out.trim().replaceAll('\n', ', ')}`)
}

/** Lo que quedó en el WAL de un proceso que se murió de golpe. */
async function killed(): Promise<void> {
  const dir = join(tmp, 'cortada')
  const script = `
    import { Store } from ${JSON.stringify(join(import.meta.dir, '../../../server/src/store.ts'))}
    const s = new Store(${JSON.stringify(dir)}, ${JSON.stringify(PARAMS)})
    s.save({ world: { nextId: 77, worldMs: 1, dayTime: 0 }, players: [], pieces: [], removedPieces: [], bags: [], removedBags: [], resources: [], removedResources: [] })
    process.kill(process.pid, 'SIGKILL')`
  await Bun.spawn([process.execPath, '-e', script], { stdout: 'ignore', stderr: 'inherit' }).exited
  check('Bun se murió con el WAL sin pasar', readdirSync(dir).includes('world.sqlite-wal'), readdirSync(dir))
  check('y Blood lee lo que había guardado', partida('leer', dir).out === 'mundo\t77\t1\t0\n', partida('leer', dir))

  const proc = Bun.spawn([PARTIDA, 'tener', dir, '7', '2048'], { stdin: 'pipe', stdout: 'pipe' })
  children.add(proc)
  await proc.stdout.getReader().read()
  let error = ''
  try { new Store(dir, PARAMS).close() } catch (e) { error = String(e) }
  check('con la partida abierta en Blood, Bun no entra', error.includes('Otro servidor'), error)
  proc.kill(9)
  await proc.exited
  children.delete(proc)
  check('Blood se murió y Bun la abre', dump(dir) === 'mundo\t77\t1\t0\n')
}

// ───────────────────────────── el servidor ─────────────────────────────

class Running {
  output = ''
  errors = ''
  private wake = (): void => {}
  constructor(readonly proc: Bun.Subprocess<'pipe', 'pipe', 'pipe'>, readonly dir: string) {
    children.add(proc)
    void this.drain(proc.stdout, (text) => { this.output += text })
    void this.drain(proc.stderr, (text) => { this.errors += text })
  }
  private async drain(stream: ReadableStream<Uint8Array>, add: (text: string) => void): Promise<void> {
    const decoder = new TextDecoder()
    for await (const chunk of stream) { add(decoder.decode(chunk, { stream: true })); this.wake() }
  }
  async said(pattern: RegExp): Promise<string> {
    const limit = Date.now() + 5000
    while (Date.now() < limit) {
      const found = pattern.exec(this.output)
      if (found) return found[1] ?? found[0]
      await Promise.race([new Promise<void>((resolve) => { this.wake = resolve }), Bun.sleep(100)])
    }
    throw new Error(`no dijo ${pattern}: ${this.output}${this.errors}`)
  }
  type(line: string): void { this.proc.stdin.write(`${line}\n`); this.proc.stdin.flush() }
  async exit(): Promise<number> {
    const code = await Promise.race([this.proc.exited, Bun.sleep(5000).then(() => -1)])
    children.delete(this.proc)
    return code
  }
}

const site = join(tmp, 'client')
const big = Buffer.alloc(20 * 1024 * 1024, 0).map((_, i) => (i * 7 + (i >> 9)) & 255)
function buildSite(): void {
  mkdirSync(join(site, 'assets'), { recursive: true })
  writeFileSync(join(site, 'index.html'), '<h1>hola</h1>')
  writeFileSync(join(site, 'assets/app.js'), 'let a = 1')
  writeFileSync(join(site, 'assets/client.wasm'), 'wasm')
  writeFileSync(join(site, 'assets/pino.glb'), big)
  writeFileSync(join(site, 'assets/pasto.webp'), 'webp')
  writeFileSync(join(site, 'vacio.txt'), '')
  writeFileSync(join(tmp, 'secreto.txt'), 'secreto')
  symlinkSync('../secreto.txt', join(site, 'enlace.txt'))
  symlinkSync('..', join(site, 'arriba'))
}

async function launch(args: string[] = [], env: Record<string, string> = {}, files = 1000): Promise<Running & { port: number }> {
  const dir = mkdtempSync(join(tmp, 'datos-'))
  const proc = Bun.spawn(['sh', '-c', `ulimit -n ${files}; exec "$0" "$@"`, SERVER, '--data', dir, '--port', '0', '--seed', '7', '--size', '2048', ...args], {
    stdin: 'pipe', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, AMON_CLIENT: site, ...env },
  })
  const running = new Running(proc, dir)
  const port = Number(await running.said(/localhost:(\d+)/))
  return Object.assign(running, { port })
}

/** Conexión a mano: lo que se escribe y todo lo que vuelve, hasta que se corta o pasa `ms`. */
async function raw(port: number, parts: readonly (string | Uint8Array)[], ms = 400): Promise<{ bytes: Buffer; ended: boolean }> {
  const socket: Socket = connect(port, '127.0.0.1')
  const got: Buffer[] = []
  let ended = false
  socket.on('data', (b: Buffer) => got.push(b))
  socket.on('error', () => { ended = true })
  const closed = new Promise<void>((resolve) => { socket.on('end', () => { ended = true; resolve() }); socket.on('close', () => { ended = true; resolve() }) })
  await new Promise<void>((resolve) => { socket.on('connect', resolve) })
  for (const part of parts) { socket.write(part); await Bun.sleep(5) }
  await Promise.race([closed, Bun.sleep(ms)])
  socket.destroy()
  return { bytes: Buffer.concat(got), ended }
}

const UPGRADE = 'GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n'
function frame(first: number, payload: Uint8Array): Uint8Array {
  const head = payload.length < 126 ? [first, 128 | payload.length] : [first, 254, payload.length >> 8, payload.length & 255]
  return Uint8Array.from([...head, 1, 2, 3, 4, ...payload.map((b, i) => b ^ [1, 2, 3, 4][i & 3])])
}

async function http(s: { port: number }): Promise<void> {
  const url = `http://127.0.0.1:${s.port}`
  const info = await fetch(`${url}/info`)
  const body = await info.json() as Record<string, unknown>
  check('/info', body['game'] === 'AMON' && body['seed'] === 7 && body['size'] === 2048 && body['password'] === false && info.headers.get('access-control-allow-origin') === '*', body)
  check('/info tiene las claves de siempre', Object.keys(body).join() === 'game,version,protocol,worldgen,name,players,maxPlayers,seed,size,password,pvp,step', body)
  for (const [path, type, cache] of [
    ['/', 'text/html;charset=utf-8', 'no-cache'], ['/assets/app.js?v=1', 'text/javascript;charset=utf-8', 'immutable'], ['/assets/client.wasm', 'application/wasm', 'immutable'],
    ['/assets/pasto.webp', 'image/webp', 'immutable'], ['/assets/pino.glb', 'model/gltf-binary', 'immutable'], ['/vacio.txt', 'text/plain;charset=utf-8', 'no-cache'],
  ]) {
    const r = await fetch(url + path)
    const data = Buffer.from(await r.arrayBuffer())
    const head = await fetch(url + path, { method: 'HEAD' })
    check(`${path}`, r.status === 200 && r.headers.get('content-type') === type && r.headers.get('cache-control')!.includes(cache) && r.headers.get('x-content-type-options') === 'nosniff'
      && Number(head.headers.get('content-length')) === data.length && (!path.endsWith('glb') || data.equals(big)), [...r.headers])
  }
  check('POST: 405', (await fetch(url, { method: 'POST', body: 'x' })).status === 405)
  for (const path of ['/../secreto.txt', '/%2e%2e/secreto.txt', '/..%2fsecreto.txt', '/assets/../../secreto.txt', '/enlace.txt', '/arriba/secreto.txt', '/..%5csecreto.txt', '/\\..\\secreto.txt', '/%00', '/index.html%00.js', '/assets', '/assets/', '//etc/hosts', '/%ff', '/nada.js']) {
    const { bytes } = await raw(s.port, [`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`])
    check(`GET ${path}: no sale`, bytes.toString().startsWith('HTTP/1.1 404') && !bytes.includes('secreto'), bytes.toString())
  }
  const many = await raw(s.port, ['GET /assets/app.js HTTP/1.1\r\nHost: x\r\n\r\n'.repeat(30) + 'GET /info HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'])
  check('31 pedidos juntos por una conexión', many.bytes.toString().split('let a = 1').length === 31 && many.ended && many.bytes.toString().endsWith('}}'))
  const cut = await raw(s.port, ['GET /in', 'fo HTTP/1.1\r', '\nHost: x\r\nConnec', 'tion: close\r\n\r', '\n'])
  check('un pedido en pedazos', cut.bytes.toString().startsWith('HTTP/1.1 200') && cut.ended)
  for (const bad of ['BASURA\r\n\r\n', 'GET / HTTP/1.1\r\n\r\n', `GET / HTTP/1.1\r\nHost: x\r\nA: ${'a'.repeat(17000)}`, '\x16\x03\x01\x02\x00\r\n\r\n']) {
    const { bytes, ended } = await raw(s.port, [bad])
    check(`mal pedido ${JSON.stringify(bad.slice(0, 20))}: 400 y corte`, bytes.toString().startsWith('HTTP/1.1 400') && ended, bytes.toString().slice(0, 100))
  }
}

async function sockets(s: { port: number }): Promise<void> {
  const ws = new WebSocket(`ws://127.0.0.1:${s.port}/cualquiera`)
  ws.binaryType = 'arraybuffer'
  const reply = new Promise<{ message: unknown; code: number }>((resolve) => {
    let message: unknown = null
    ws.onmessage = ({ data }) => { message = decodeServer(new Uint8Array(data as ArrayBuffer)) }
    ws.onclose = ({ code }) => resolve({ message, code })
  })
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  ws.send(new Uint8Array([1, 2, 3]))
  const { message, code } = await reply
  check('WebSocket de Bun: saludo, mensaje, Reject y cierre 1000', (message as { type?: string } | null)?.type === 'Reject' && code === 1000, { message, code })

  const closeOf = (bytes: Buffer): number => { const at = bytes.indexOf('\r\n\r\n') + 4; return bytes[at] === 0x88 ? bytes.readUInt16BE(at + 2) : 0 }
  for (const [what, data, want] of [
    ['sin máscara', Uint8Array.from([130, 1, 7]), 1002], ['de 4097 bytes', frame(130, new Uint8Array(4097)), 1009], ['que dice 2^63', Uint8Array.from([130, 255, 128, 0, 0, 0, 0, 0, 0, 0]), 1009],
    ['continuación sola', frame(128, new Uint8Array(1)), 1002], ['ping partido', frame(9, new Uint8Array(1)), 1002], ['bits de más', frame(194, new Uint8Array(1)), 1002], ['cierre 3999', frame(136, Uint8Array.from([15, 159])), 3999],
  ] as const) {
    const { bytes, ended } = await raw(s.port, [UPGRADE, data])
    check(`trama ${what}: cierre ${want}`, closeOf(bytes) === want && ended, bytes.toString('latin1'))
  }
  const ping = await raw(s.port, [UPGRADE + Buffer.from(frame(137, Uint8Array.from([5, 6]))).toString('latin1')].map((t) => Buffer.from(t, 'latin1')), 200)
  check('ping pegado al saludo: pong', ping.bytes.includes(Buffer.from([138, 2, 5, 6])) && !ping.ended)
  const v = await raw(s.port, [UPGRADE.replace('Version: 13', 'Version: 8')])
  check('otra versión de WebSocket: 400', v.bytes.toString().startsWith('HTTP/1.1 400'))
}

async function crowd(s: { port: number; proc: Bun.Subprocess }): Promise<void> {
  const url = `http://127.0.0.1:${s.port}`
  const fds = (): number => Number(String(Bun.spawnSync(['sh', '-c', `lsof -p ${s.proc.pid} | wc -l`]).stdout))
  const before = fds()
  // 200 a la vez: 28 WebSocket callados, 60 que no terminan de pedir, 60 que bajan 20 MB sin leer y 52 que piden bien.
  const idle = Array.from({ length: 28 }, () => new WebSocket(`ws://127.0.0.1:${s.port}/ws`))
  const half = Array.from({ length: 120 }, (_, i) => {
    const socket = connect(s.port, '127.0.0.1')
    socket.on('error', () => {})
    socket.write(i % 2 ? 'GET /assets/pino.glb HTTP/1.1\r\nHo' : 'GET /assets/pino.glb HTTP/1.1\r\nHost: x\r\n\r\n')
    socket.pause()
    return socket
  })
  await Bun.sleep(300)
  const start = performance.now()
  const bodies = await Promise.all(Array.from({ length: 52 }, async (_, i) => (await fetch(i % 2 ? `${url}/assets/app.js` : `${url}/info`, { headers: { connection: 'close' } })).status))
  const took = performance.now() - start
  check('200 conexiones a la vez: las que piden bien, reciben', bodies.every((status) => status === 200) && took < 1000, { took, bodies })
  check('y los WebSocket siguen abiertos', idle.every((ws) => ws.readyState === WebSocket.OPEN))
  const t = performance.now()
  const file = Buffer.from(await (await fetch(`${url}/assets/pino.glb`, { headers: { connection: 'close' } })).arrayBuffer())
  check('un archivo de 20 MB sale entero', file.equals(big))
  console.log(`     52 pedidos en ${took.toFixed(0)} ms, 20 MB en ${(performance.now() - t).toFixed(0)} ms`)
  for (const ws of idle) ws.close()
  for (const socket of half) socket.destroy()
  const limit = Date.now() + 4000
  while (fds() > before && Date.now() < limit) await Bun.sleep(100)
  check('no quedan descriptores perdidos', fds() <= before, { before, after: fds() })
}

/** Sin descriptores para todos: se hace lugar, y la partida se sigue guardando. */
async function starved(): Promise<void> {
  const s = await launch([], {}, 64)
  const half = Array.from({ length: 200 }, () => {
    const socket = connect(s.port, '127.0.0.1')
    socket.on('error', () => {})
    socket.write('GET /')
    return socket
  })
  await Bun.sleep(300)
  check('con 64 descriptores y 200 a medio pedir, contesta', (await fetch(`http://127.0.0.1:${s.port}/assets/app.js`)).status === 200)
  s.type('save')
  await s.said(/Partida guardada/)
  const cpu = (): number => Number(String(Bun.spawnSync(['ps', '-o', '%cpu=', '-p', String(s.proc.pid)]).stdout))
  await Bun.sleep(500)
  check('y no se queda dando vueltas', cpu() < 20, cpu())
  for (const socket of half) socket.destroy()
  s.type('stop')
  check('y cierra bien', await s.exit() === 0 && s.errors === '', s.errors)
}

async function processes(): Promise<void> {
  const a = await launch(['--name', 'Mi «isla»', '--day-length=30'])
  const file = join(a.dir, 'server.json')
  const mine = readFileSync(file, 'utf8')
  const theirs = loadConfig(['--data', a.dir], {}, 'nada').config
  check('server.json de Blood, abierto por TypeScript', theirs.name === 'Mi «isla»' && theirs.dayLength === 30 && theirs.seed === 7, theirs)
  same('server.json byte por byte', mine, `${JSON.stringify(theirs, null, 2)}\n`)

  const busy = Bun.spawnSync([SERVER, '--data', join(tmp, 'ocupado'), '--port', String(a.port), '--seed', '1', '--size', '2048'])
  check('puerto ocupado: sale con 3 y lo dice', busy.exitCode === 3 && String(busy.stderr).trim().endsWith('o «port» en server.json).') && String(busy.stderr).includes(String(a.port)), busy.exitCode + String(busy.stderr))
  const taken = Bun.spawnSync([SERVER, '--data', a.dir, '--port', '0'])
  check('partida ocupada: sale con 1 y lo dice', taken.exitCode === 1 && String(taken.stderr).includes('Otro servidor'), taken.exitCode + String(taken.stderr))
  const flag = Bun.spawnSync([SERVER, '--nada'])
  check('bandera mala: sale con 1', flag.exitCode === 1 && String(flag.stderr).includes('--nada'))

  // Un paso cada 1/30 s, sin correrse, también con gente pidiendo.
  const from = performance.now()
  while (performance.now() - from < 2000) await fetch(`http://127.0.0.1:${a.port}/info`)
  const { step } = await (await fetch(`http://127.0.0.1:${a.port}/info`)).json() as { step: { skipped: number } }
  check('ningún paso perdido con gente pidiendo', step.skipped === 0, step)
  a.type('nada')
  await a.said(/No conozco ese comando/)

  const ws = new WebSocket(`ws://127.0.0.1:${a.port}/ws`)
  ws.binaryType = 'arraybuffer'
  let last = ''
  ws.onmessage = ({ data }) => { last = JSON.stringify(decodeServer(new Uint8Array(data as ArrayBuffer))) }
  await new Promise((resolve) => { ws.onopen = resolve })
  const closed = new Promise<number>((resolve) => { ws.onclose = ({ code }) => resolve(code) })
  await Bun.sleep(100)
  a.proc.kill('SIGTERM')
  const code = await a.exit()
  check('SIGTERM: avisa, guarda y sale con 0', code === 0 && last.includes('cerrando') && await closed === 1000 && a.errors === '', { code, last, errors: a.errors })
  check('lo que guardó lo abre Bun', dump(a.dir).startsWith('mundo\t'))

  for (const [what, act, env] of [
    ['stop', (r: Running) => r.type('stop'), {}], ['SIGINT', (r: Running) => { r.proc.kill('SIGINT') }, {}],
    ['AMON_CHILD=1 y se corta la entrada', (r: Running) => { r.proc.stdin.end() }, { AMON_CHILD: '1' }],
  ] as const) {
    const r = await launch([], env)
    const t = performance.now()
    act(r)
    const exit = await r.exit()
    check(`${what}: sale con 0`, exit === 0 && performance.now() - t < 1500, { exit, errors: r.errors })
  }
  const alone = await launch()
  alone.proc.stdin.end()
  await Bun.sleep(200)
  check('sin AMON_CHILD, sigue aunque se corte la entrada', alone.proc.exitCode === null && (await fetch(`http://127.0.0.1:${alone.port}/info`)).ok)
  alone.proc.kill(9)
  await alone.exit()
}

try {
  saves()
  await killed()
  buildSite()
  const s = await launch()
  await http(s)
  await sockets(s)
  await crowd(s)
  s.type('stop')
  check('después de todo, cierra bien', await s.exit() === 0 && s.errors === '', s.errors)
  await starved()
  await processes()
} catch (error) {
  failed++
  console.log(error)
} finally {
  for (const child of children) child.kill(9)
  rmSync(tmp, { recursive: true, force: true })
}
console.log(failed === 0 ? 'todo bien' : `${failed} fallas`)
process.exit(failed === 0 ? 0 : 1)

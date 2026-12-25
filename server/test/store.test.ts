import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROTOCOL_VERSION, WORLDGEN_VERSION } from '@amon/shared/config'
import { addItem } from '@amon/shared/game'
import { EntityKind, ItemId, PieceKind, Tier, decodeServer, encodeClient } from '@amon/shared/protocol'
import type { ClientMessage, ServerMessage } from '@amon/shared/protocol'
import { loadConfig } from '../src/config.ts'
import { Store } from '../src/store.ts'
import { FLAT, Harness, SEED, SIZE, token } from './harness.ts'

const PARAMS = { seed: SEED, size: SIZE }
const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'amon-'))
  dirs.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

describe('partida guardada', () => {
  test('jugador, pieza, bolsa, recurso y hora vuelven iguales', () => {
    const dir = tempDir()
    const store = new Store(dir, PARAMS)
    const h = new Harness({}, store)
    const a = h.join('Ana', 1, 4, 2)
    const b = h.join('Beto', 2, 4, -6)
    a.player.inventory = addItem(a.player.inventory, ItemId.Wood, 777).inventory
    a.player.hp = 42
    const piece = { id: h.game.core.newId(), piece: PieceKind.Wall, tier: Tier.Wood, pos: { x: FLAT.x, y: 1, z: FLAT.z }, yaw: 1, hp: 99, owner: a.player.id, state: 0 }
    const wall = h.game.core.addPiece(piece)
    h.game.core.dirtyPieces.change(piece.id)
    b.player.hp = 1
    a.select(4)
    a.fireAt(b.player.state.x, b.player.state.y + 1.1, b.player.state.z)
    h.run(200)
    expect(b.player.dead).toBe(true)
    h.game.command('time 20')
    const saved = { id: a.player.id, inventory: a.player.inventory, x: a.player.state.x }
    const bag = [...h.game.core.entities.values()].find((e) => e.kind === EntityKind.Bag)
    expect(h.game.shutdown()).toBe(true)
    store.close()

    const reopened = new Store(dir, PARAMS)
    const again = new Harness({}, reopened)
    const { core } = again.game
    expect(core.pieces.get(piece.id)).toEqual(wall)
    expect([...core.entities.values()]).toEqual([bag!])
    const back = again.hello('Ana', 1)
    expect(back.last('Welcome')).toMatchObject({ playerId: saved.id })
    expect(back.last('Welcome').dayTime).toBeCloseTo(20 / 24, 3)
    expect(back.player.inventory).toEqual(saved.inventory)
    expect(back.player.hp).toBe(42)
    expect(back.player.state.x).toBe(saved.x)
    // El que salió muerto vuelve vivo, en la costa y con el equipo inicial; nadie comparte número.
    const dead = again.hello('Beto', 2)
    expect(dead.player.hp).toBe(100)
    expect(core.newId()).toBeGreaterThan(Math.max(piece.id, bag!.id, dead.player.id))
    reopened.close()
  })

  test('lo expulsado sigue expulsado', () => {
    const store = new Store(null, PARAMS)
    const h = new Harness({}, store)
    h.join('Ana', 1)
    h.game.command('ban Ana')
    expect(h.hello('Otra', 1).closed).toBe(true)
    expect(h.hello('Otra', 2).closed).toBe(false)
    store.close()
  })

  test('otra semilla u otro tamaño: avisa y no abre', () => {
    const dir = tempDir()
    new Store(dir, PARAMS).close()
    expect(() => new Store(dir, { seed: 8, size: SIZE })).toThrow('semilla 7')
    expect(() => new Store(dir, { seed: SEED, size: 4096 })).toThrow('2048 m')
    new Store(dir, PARAMS).close()
  })

  test('dos servidores no abren la misma partida', () => {
    const dir = tempDir()
    const store = new Store(dir, PARAMS)
    expect(() => new Store(dir, PARAMS)).toThrow('Otro servidor')
    store.close()
  })

  test('quedan las 5 copias más nuevas y se pueden abrir', () => {
    const dir = tempDir()
    const store = new Store(dir, PARAMS)
    for (let hour = 0; hour < 7; hour++) store.backup(new Date(Date.UTC(2026, 0, 1, hour)))
    store.close()
    const copies = readdirSync(join(dir, 'backups')).sort()
    expect(copies.length).toBe(5)
    expect(copies[0]).toBe('world-20260101-020000.sqlite')
    const other = tempDir()
    writeFileSync(join(other, 'world.sqlite'), readFileSync(join(dir, 'backups', copies[4])))
    const restored = new Store(other, PARAMS)
    restored.close()
  })

  test('si no se puede guardar, no se cae y lo sucio queda para después', () => {
    const store = new Store(null, PARAMS)
    const h = new Harness({}, store)
    h.join('Ana', 1)
    h.game.core.dirtyPieces.remove(5)
    store.close()
    expect(h.game.save()).toBe(false)
    expect(h.game.core.dirtyPieces.removed.has(5)).toBe(true)
  })
})

describe('server.json', () => {
  test('se crea con valores por defecto; las banderas ganan y quedan', () => {
    const dir = tempDir()
    const first = loadConfig(['--data', dir, '--seed=7', '--size', '2048', '--name', 'Mi isla'], {}, 'nada')
    expect(first.config).toMatchObject({ seed: 7, size: 2048, name: 'Mi isla', port: 28900, maxPlayers: 50, pvp: true })
    expect(loadConfig([], { AMON_DATA: dir }, 'nada').config).toEqual(first.config)
    expect(loadConfig(['--data', dir, '--port', '31000'], {}, 'nada').config.port).toBe(31000)
    expect(JSON.parse(readFileSync(join(dir, 'server.json'), 'utf8')).port).toBe(28900)
  })

  test.each([
    ['{', 'JSON'], ['[]', 'objeto'], ['{}', 'seed'], ['{"seed":1,"size":3000}', '«size»'],
    ['{"seed":1,"port":"x"}', '«port»'], ['{"seed":1,"pvp":1}', '«pvp»'], ['{"seed":1,"admins":["Ana"]}', '«admins»'], ['{"seed":1,"kit":"todo"}', '«kit»'],
  ])('%s: error claro', (text, message) => {
    const dir = tempDir()
    writeFileSync(join(dir, 'server.json'), text)
    expect(() => loadConfig(['--data', dir], {}, 'nada')).toThrow(message)
  })

  test('upkeep: prendido si nadie dice nada, se guarda y tiene que ser true o false', () => {
    const dir = tempDir()
    expect(loadConfig(['--data', dir], {}, 'nada').config.upkeep).toBe(true)
    const file = join(dir, 'server.json')
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(saved['upkeep']).toBe(true)
    writeFileSync(file, JSON.stringify({ ...saved, upkeep: false }))
    expect(loadConfig(['--data', dir], {}, 'nada').config.upkeep).toBe(false)
    writeFileSync(file, JSON.stringify({ ...saved, upkeep: 'no' }))
    expect(() => loadConfig(['--data', dir], {}, 'nada')).toThrow('«upkeep»')
  })

  test('equipo inicial: normal si nadie dice nada; --kit y AMON_KIT lo cambian y queda', () => {
    const dir = tempDir()
    expect(loadConfig(['--data', tempDir()], {}, 'nada').config.kit).toBe('normal')
    expect(loadConfig(['--data', tempDir()], { AMON_KIT: 'prueba' }, 'nada').config.kit).toBe('prueba')
    expect(loadConfig(['--data', dir, '--kit', 'prueba'], { AMON_KIT: 'normal' }, 'nada').config.kit).toBe('prueba')
    expect(loadConfig(['--data', dir], {}, 'nada').config.kit).toBe('prueba')
    // Una partida de la etapa 1 no lo tiene escrito.
    writeFileSync(join(dir, 'server.json'), '{"seed":1}')
    expect(loadConfig(['--data', dir], {}, 'nada').config.kit).toBe('normal')
  })

  test('banderas mal puestas', () => {
    expect(() => loadConfig(['--data', tempDir(), '--kit', 'todo'], {}, 'x')).toThrow('--kit')
    expect(() => loadConfig(['--nada'], {}, 'x')).toThrow('--nada')
    expect(() => loadConfig(['--port'], {}, 'x')).toThrow('Falta')
  })
})

/** Servidor real en otro proceso, en un puerto que elige el sistema. */
async function launch(dir: string) {
  const proc = Bun.spawn(
    [process.execPath, join(import.meta.dir, '../src/main.ts'), '--data', dir, '--port', '0', '--seed', '7', '--size', '2048'],
    { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit', env: { ...process.env, AMON_NO_CLIENT: '1' } },
  )
  const reader = proc.stdout.getReader()
  const decoder = new TextDecoder()
  let output = ''
  const waitFor = async (pattern: RegExp): Promise<string> => {
    while (true) {
      const found = pattern.exec(output)
      if (found) {
        output = output.slice(found.index + found[0].length)
        return found[1] ?? found[0]
      }
      const { done, value } = await reader.read()
      if (done) throw new Error(`el servidor terminó sin decir ${pattern}`)
      output += decoder.decode(value)
    }
  }
  const port = Number(await waitFor(/localhost:(\d+)/))
  return { proc, port, waitFor, type: (line: string) => { proc.stdin.write(`${line}\n`); proc.stdin.flush() } }
}

async function dial(port: number, tokenByte: number) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`)
  ws.binaryType = 'arraybuffer'
  const inbox: ServerMessage[] = []
  let wake = (): void => {}
  ws.onmessage = ({ data }) => {
    const message = decodeServer(new Uint8Array(data as ArrayBuffer))
    if (message) inbox.push(message)
    wake()
  }
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  const send = (message: ClientMessage): void => { ws.send(encodeClient(message)) }
  const next = async <T extends ServerMessage['type']>(
    type: T, ok: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true,
  ): Promise<Extract<ServerMessage, { type: T }>> => {
    const limit = performance.now() + 5000
    while (true) {
      const found = inbox.find((m): m is Extract<ServerMessage, { type: T }> =>
        m.type === type && ok(m as Extract<ServerMessage, { type: T }>))
      if (found) return found
      const arrived = await Promise.race([
        new Promise<true>((resolve) => { wake = () => resolve(true) }), Bun.sleep(5000).then(() => false),
      ])
      const answers = inbox.filter((m) => m.type === 'ActionResult' || m.type === 'Reject')
      if (!arrived || performance.now() > limit) throw new Error(`no llegó ${type}; respuestas: ${JSON.stringify(answers)}`)
    }
  }
  send({
    type: 'Hello', protocol: PROTOCOL_VERSION, worldgen: WORLDGEN_VERSION, name: 'Ana', token: token(tokenByte), password: '',
  })
  return { ws, send, next }
}

test('proceso real: guardar, matar con kill -9 y reabrir con la construcción en su lugar', async () => {
  const dir = tempDir()
  // Ana ya estuvo: aparece en el llano, donde se puede construir seguro.
  const seedStore = new Store(dir, PARAMS)
  const seeded = new Harness({}, seedStore)
  seeded.join('Ana', 1)
  seeded.game.shutdown()
  seedStore.close()
  const first = await launch(dir)
  let second: Awaited<ReturnType<typeof launch>> | null = null
  try {
    const c = await dial(first.port, 1)
    const { pos, time } = await c.next('Welcome')
    // Un segundo de juego: los sectores de alrededor ya están.
    await c.next('Snapshot', (m) => m.time > time + 1000)
    first.type('give Ana Wood 200')
    await first.waitFor(/recibió/)
    c.send({ type: 'SelectSlot', slot: 2 })
    c.send({
      type: 'Build', piece: PieceKind.Foundation, targetId: 0, socket: 0, yaw: 0, pos: { ...pos, z: pos.z - 4 },
    })
    const [base] = (await c.next('BuildAdd', (m) => m.pieces[0].piece === PieceKind.Foundation)).pieces
    c.send({ type: 'Build', piece: PieceKind.Wall, targetId: base.id, socket: 0, yaw: 0, pos: base.pos })
    const [wall] = (await c.next('BuildAdd', (m) => m.pieces[0].piece === PieceKind.Wall)).pieces
    first.type('save')
    await first.waitFor(/Partida guardada/)
    first.proc.kill(9)
    await first.proc.exited

    second = await launch(dir)
    const info = await (await fetch(`http://localhost:${second.port}/info`)).json() as { step: object; players: number }
    expect(info.step).toHaveProperty('p95Ms')
    const back = await dial(second.port, 1)
    const { pieces } = await back.next('BuildAdd')
    expect(pieces).toContainEqual(base)
    expect(pieces).toContainEqual(wall)
    // Cierre ordenado: guarda, avisa y sale con 0.
    second.type('stop')
    expect((await back.next('Reject')).detail).toContain('cerrando')
    expect(await second.proc.exited).toBe(0)
  } finally {
    first.proc.kill(9)
    second?.proc.kill(9)
  }
}, 30_000)

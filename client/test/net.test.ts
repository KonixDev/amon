import { afterEach, expect, test } from 'bun:test'
import { PROTOCOL_VERSION, WORLDGEN_VERSION } from '@amon/shared/config'
import { RejectCode, decodeClient, encodeServer } from '@amon/shared/protocol'
import type { ServerMessage } from '@amon/shared/protocol'
import { parseHost } from '../src/net/address.ts'
import { ServerClock, unwrapTime } from '../src/net/clock.ts'
import { Connection } from '../src/net/connection.ts'
import type { ConnectionEvents } from '../src/net/connection.ts'
import { storedName, tokenFor } from '../src/net/token.ts'

test('reloj: con ida y vuelta de 150 ms y colas al azar queda a menos de 15 ms', () => {
  const clock = new ServerClock()
  const real = 1_000_000
  let queue = 0
  clock.seed(real + 0 - 75, 0)
  let previous = -Infinity
  for (let i = 0; i < 40; i++) {
    const sentAt = i * 500
    queue = (queue * 7 + 31) % 120
    const reaches = sentAt + 75 + (i % 3 === 0 ? 0 : queue)
    const back = reaches + 75
    clock.pong(sentAt, real + reaches, back)
    for (let t = back; t < back + 200; t += 16) {
      const now = clock.now(t)
      expect(now).toBeGreaterThan(previous)
      previous = now
    }
  }
  expect(Math.abs(clock.now(20_000) - (real + 20_000))).toBeLessThan(15)
  expect(clock.rtt).toBe(150)
})

test('reloj: ignora un Pong imposible', () => {
  const clock = new ServerClock()
  clock.seed(500, 0)
  clock.pong(900, 99_999, 100)
  clock.pong(Number.NaN, 99_999, 100)
  expect(clock.now(100)).toBe(600)
})

test('reloj: a los 49,7 días la hora de 32 bits da la vuelta y el tiempo sigue para adelante', () => {
  const lap = 2 ** 32
  expect(unwrapTime(lap - 20, 30)).toBe(lap + 30)
  expect(unwrapTime(lap + 30, lap - 20)).toBe(lap - 20)
  expect(unwrapTime(3 * lap + 5, 55)).toBe(3 * lap + 55)
  // Con el servidor prendido hace más de 24,8 días la resta pasa de 2^31.
  expect(unwrapTime(3e9, 3e9 + 50)).toBe(3e9 + 50)

  const clock = new ServerClock()
  clock.seed(lap - 1000, 0)
  let previous = -Infinity
  for (let sentAt = 0; sentAt < 5000; sentAt += 500) {
    clock.pong(sentAt, (lap - 1000 + sentAt + 20) % lap, sentAt + 40)
    const now = clock.now(sentAt + 40)
    expect(now).toBeGreaterThan(previous)
    expect(Math.abs(now - (lap - 1000 + sentAt + 40))).toBeLessThan(25)
    previous = now
  }
})

test('token: distinto por servidor, estable y tolerante a un guardado roto', () => {
  const data = new Map<string, string>()
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
  const a = tokenFor('a:1', store)
  expect(tokenFor('a:1', store)).toEqual(a)
  expect(tokenFor('b:1', store)).not.toEqual(a)
  data.set('amon.token.a:1', 'basura')
  expect(tokenFor('a:1', store)).toHaveLength(32)
  expect(tokenFor('x', null)).toHaveLength(32)
})

test('dirección: puerto por defecto y nada raro', () => {
  expect(parseHost(' 192.168.0.5 ')).toBe('192.168.0.5:28900')
  expect(parseHost('http://juego.local:3000/')).toBe('juego.local:3000')
  expect(parseHost('mundo.com:80')).toBe('mundo.com:80')
  for (const bad of ['', 'a b', 'x/../y', 'user@host', 'a:99999']) expect(parseHost(bad)).toBeNull()
})

const welcome: ServerMessage = {
  type: 'Welcome', protocol: PROTOCOL_VERSION, worldgen: WORLDGEN_VERSION, playerId: 7, seed: 1, size: 4096, time: 5000,
  dayTime: 0.5, dayLengthSec: 1800, serverName: 'Prueba', pos: { x: 1, y: 2, z: 3 }, yaw: 0,
}
let stop: (() => void) | null = null
afterEach(() => { stop?.() })

/** Servidor WebSocket mínimo: contesta el saludo con `answer`. */
function fake(answer: (ws: Bun.ServerWebSocket<undefined>, times: number) => void) {
  let hellos = 0
  const server = Bun.serve({
    port: 0,
    fetch: (request, s) => (s.upgrade(request) ? undefined : new Response('', { status: 400 })),
    websocket: {
      message(ws, data) {
        const m = typeof data === 'string' ? null : decodeClient(new Uint8Array(data))
        if (m?.type === 'Hello') answer(ws, ++hellos)
        if (m?.type === 'Ping') ws.send(encodeServer({ type: 'Pong', clientTime: m.clientTime, time: 6000 }))
      },
    },
  })
  return { url: `ws://localhost:${server.port}/ws`, stop: () => { void server.stop(true) } }
}
const credentials = { name: 'Ana', password: '', token: new Uint8Array(32) }
function record(): { log: string[]; events: ConnectionEvents; until(text: string): Promise<void> } {
  const log: string[] = []
  return {
    log,
    events: {
      welcome: (m) => { log.push(`welcome ${m.playerId}`) }, message: (m) => { log.push(m.type) },
      rejected: (code) => { log.push(`rejected ${code}`) }, retrying: (n) => { log.push(`retrying ${n}`) }, failed: () => { log.push('failed') },
    },
    async until(text) {
      for (let i = 0; i < 400 && !log.includes(text); i++) await Bun.sleep(10)
      expect(log).toContain(text)
    },
  }
}

test('conexión: entra, se corta y vuelve a entrar sola', async () => {
  const server = fake((ws, times) => {
    ws.send(encodeServer(welcome))
    ws.send(encodeServer({ type: 'DayTime', dayTime: 0.2 }))
    if (times === 1) setTimeout(() => { ws.close() }, 30)
  })
  const { log, events, until } = record()
  const connection = new Connection(server.url, credentials, events)
  stop = () => { connection.close(); server.stop() }
  connection.connect()
  await until('retrying 1')
  for (let i = 0; i < 200 && log.filter((l) => l === 'welcome 7').length < 2; i++) await Bun.sleep(10)
  expect(log.slice(0, 4)).toEqual(['welcome 7', 'DayTime', 'retrying 1', 'welcome 7'])
  expect(connection.online).toBe(true)
  expect(connection.sent).toBeGreaterThan(0)
  expect(connection.received).toBeGreaterThan(0)
})

test('conexión: un rechazo o un servidor que no está no se reintentan', async () => {
  const server = fake((ws) => { ws.send(encodeServer({ type: 'Reject', code: RejectCode.Password, detail: '' })) })
  const a = record()
  const rejected = new Connection(server.url, credentials, a.events)
  rejected.connect()
  await a.until(`rejected ${RejectCode.Password}`)
  server.stop()
  await Bun.sleep(50)
  expect(a.log).toEqual([`rejected ${RejectCode.Password}`])
  const b = record()
  const nobody = new Connection('ws://localhost:9/ws', credentials, b.events)
  stop = () => { nobody.close() }
  nobody.connect()
  await b.until('failed')
  expect(b.log).toEqual(['failed'])
})

test('nombre guardado: el que no entra en el saludo se recorta sin partir un par sustituto', () => {
  const stored = (value: string | null): string => storedName({ getItem: () => value, setItem: () => undefined }, 'amon.name')
  expect(stored('a'.repeat(40))).toBe('a'.repeat(24))
  expect(stored(`${'a'.repeat(23)}😀`)).toBe('a'.repeat(23))
  expect(stored(`${'a'.repeat(22)}😀bb`)).toBe(`${'a'.repeat(22)}😀`)
  expect(stored('Ana 😀')).toBe('Ana 😀')
  expect(stored(null)).toBe('')
  expect(storedName(null, 'amon.name')).toBe('')
})

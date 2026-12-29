import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_ICE,
  GUEST_TIMEOUT_MS,
  IDLE_TIMEOUT_MS,
  MAX_GUEST_BYTES,
  MAX_GUEST_MESSAGES,
  MAX_HOST_MESSAGE_BYTES,
  MAX_JOINS_PER_SEC,
  MAX_WAITING_GUESTS,
  Rooms,
  isValidRoom,
  roomOfSecret,
} from './rooms.ts'
import type { Line } from './rooms.ts'
import { resolveClientFile, startServer } from './serve.ts'
import worker, { RoomObject } from './worker.ts'

class FakeLine implements Line {
  readonly sent: unknown[] = []
  closed = false
  closeCode: number | undefined

  send(text: string): void {
    this.sent.push(JSON.parse(text))
  }
  close(code?: number): void {
    this.closed = true
    this.closeCode = code
  }
}

/** Casos fijos de código de sala: deben coincidir exactamente con Blood (`blood/ui/address_tests.blood`) y `guardado.test.ts`. */
export const ROOM_CODE_VECTORS: readonly [string, string][] = [
  ['00'.repeat(32), 'mzuhvlpymk6xo3ep'],
  ['0123456789abcdef'.repeat(4), 'jccp3kx6ur6ct7vh'],
  ['ff'.repeat(32), 'v6lbg5qpojrv7pnu'],
  ['a5'.repeat(32), '7sfwiaa4l7oq6l2a'],
]

test('código de sala: base32 sin relleno de SHA-256 con casos fijos y rechazos', () => {
  const base32 = 'abcdefghijklmnopqrstuvwxyz234567'
  for (const [secret, expected] of ROOM_CODE_VECTORS) {
    const room = roomOfSecret(secret)
    expect(room).toBe(expected)
    expect(isValidRoom(room!)).toBe(true)
    // Doble comprobación contra SHA-256 de node:crypto.
    const digest = createHash('sha256').update(Buffer.from(secret, 'hex')).digest()
    let bits = 0
    let count = 0
    let ref = ''
    for (let i = 0; i < 10; i++) {
      bits = (bits << 8) | digest[i]!
      count += 8
      while (count >= 5) {
        count -= 5
        ref += base32[(bits >>> count) & 31]!
      }
    }
    expect(room).toBe(ref)
  }
  expect(roomOfSecret('00'.repeat(31))).toBeNull()
  expect(roomOfSecret('00'.repeat(33))).toBeNull()
  expect(roomOfSecret('GG'.repeat(32))).toBeNull()
  expect(roomOfSecret('AA'.repeat(32))).toBeNull()
})

test('presentación: secreto falso se rechaza y no pisa al anfitrión legítimo', () => {
  const secret = '0123456789abcdef'.repeat(4)
  const room = roomOfSecret(secret)!
  const rooms = new Rooms()

  const fake = new FakeLine()
  rooms.heard(room, fake, JSON.stringify({ t: 'host', secret: 'ff'.repeat(32) }))
  expect(fake.closed).toBe(true)
  expect(fake.sent).toEqual([])
  expect(rooms.hasHost(room)).toBe(false)

  const host = new FakeLine()
  rooms.heard(room, host, JSON.stringify({ t: 'host', secret }))
  expect(host.closed).toBe(false)
  expect(host.sent).toEqual([{ t: 'ready' }])
  expect(rooms.hasHost(room)).toBe(true)

  // Un intruso con secreto falso tampoco desplaza al anfitrión activo.
  const intruder = new FakeLine()
  rooms.heard(room, intruder, JSON.stringify({ t: 'host', secret: '00'.repeat(32) }))
  expect(intruder.closed).toBe(true)
  expect(host.closed).toBe(false)
  expect(host.sent).toEqual([{ t: 'ready' }])
})

test('presentación: sala vacía devuelve no-room y cierra', () => {
  const room = roomOfSecret('0123456789abcdef'.repeat(4))!
  const rooms = new Rooms()
  const guest = new FakeLine()
  rooms.heard(room, guest, JSON.stringify({ t: 'join' }))
  expect(guest.sent).toEqual([{ t: 'error', code: 'no-room' }])
  expect(guest.closed).toBe(true)
})

test('presentación: sala llena (16 esperando) y tope de entradas por segundo (5/s)', () => {
  let now = 10_000
  const secret = '11'.repeat(32)
  const room = roomOfSecret(secret)!
  const rooms = new Rooms(() => now)
  const host = new FakeLine()
  rooms.heard(room, host, JSON.stringify({ t: 'host', secret }))

  // 5 entradas en el mismo segundo pasan; la sexta da busy.
  const guests: FakeLine[] = []
  for (let i = 0; i < MAX_JOINS_PER_SEC; i++) {
    const g = new FakeLine()
    rooms.heard(room, g, JSON.stringify({ t: 'join' }))
    expect(g.closed).toBe(false)
    guests.push(g)
  }
  const throttled = new FakeLine()
  rooms.heard(room, throttled, JSON.stringify({ t: 'join' }))
  expect(throttled.sent).toEqual([{ t: 'error', code: 'busy' }])
  expect(throttled.closed).toBe(true)

  // Avanzando el reloj de a 1,1 s llegamos al tope de 16 esperando.
  while (guests.length < MAX_WAITING_GUESTS) {
    now += 1_100
    for (let i = 0; i < MAX_JOINS_PER_SEC && guests.length < MAX_WAITING_GUESTS; i++) {
      const g = new FakeLine()
      rooms.heard(room, g, JSON.stringify({ t: 'join' }))
      expect(g.closed).toBe(false)
      guests.push(g)
    }
  }
  expect(rooms.guestCount(room)).toBe(MAX_WAITING_GUESTS)

  // El 17° recibe full.
  now += 1_100
  const extra = new FakeLine()
  rooms.heard(room, extra, JSON.stringify({ t: 'join' }))
  expect(extra.sent).toEqual([{ t: 'error', code: 'full' }])
  expect(extra.closed).toBe(true)

  // Pasados 60 s los que no terminaron se vencen y avisan gone al anfitrión.
  now += GUEST_TIMEOUT_MS + 1
  rooms.sweep()
  expect(rooms.guestCount(room)).toBe(0)
  for (const g of guests) expect(g.closed).toBe(true)
  const goneEvents = host.sent.filter((m) => (m as { t?: string }).t === 'gone')
  expect(goneEvents.length).toBe(MAX_WAITING_GUESTS)
})

test('presentación: inundación por tamaño (16 KB) y cantidad (64 mensajes), más drop y gone', () => {
  const secret = '22'.repeat(32)
  const room = roomOfSecret(secret)!
  const rooms = new Rooms()
  const host = new FakeLine()
  rooms.heard(room, host, JSON.stringify({ t: 'host', secret }))

  // Amigo 1: pasa 64 mensajes en total (1 join + 63 data) y en el 65° se corta con gone.
  const g1 = new FakeLine()
  rooms.heard(room, g1, JSON.stringify({ t: 'join' }))
  for (let i = 0; i < MAX_GUEST_MESSAGES - 1; i++) {
    rooms.heard(room, g1, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'a' } } }))
  }
  expect(g1.closed).toBe(false)
  rooms.heard(room, g1, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'b' } } }))
  expect(g1.closed).toBe(true)
  expect(host.sent.at(-1)).toEqual({ t: 'gone', id: 1 })

  // Amigo 2: pasa el tope acumulado de 16 KB.
  const g2 = new FakeLine()
  rooms.heard(room, g2, JSON.stringify({ t: 'join' }))
  const chunk = JSON.stringify({ t: 'data', data: { candidate: { candidate: 'x'.repeat(6000) } } })
  rooms.heard(room, g2, chunk)
  rooms.heard(room, g2, chunk)
  expect(g2.closed).toBe(false)
  rooms.heard(room, g2, chunk)
  expect(g2.closed).toBe(true)
  expect(host.sent.at(-1)).toEqual({ t: 'gone', id: 2 })

  // Amigo 3: un solo mensaje > 16 KB se corta.
  const g3 = new FakeLine()
  rooms.heard(room, g3, JSON.stringify({ t: 'join' }))
  rooms.heard(room, g3, 'x'.repeat(MAX_GUEST_BYTES + 1))
  expect(g3.closed).toBe(true)
  expect(host.sent.at(-1)).toEqual({ t: 'gone', id: 3 })

  // Amigo 4: el anfitrión manda to y luego drop.
  const g4 = new FakeLine()
  rooms.heard(room, g4, JSON.stringify({ t: 'join' }))
  rooms.heard(room, host, JSON.stringify({ t: 'to', id: 4, data: { description: { type: 'answer', sdp: 'v=0' } } }))
  expect(g4.sent).toEqual([{ t: 'data', data: { description: { type: 'answer', sdp: 'v=0' } } }])
  rooms.heard(room, host, JSON.stringify({ t: 'drop', id: 4 }))
  expect(g4.closed).toBe(true)
  expect(rooms.guestCount(room)).toBe(0)

  // JSON roto nunca tira excepción.
  const broken = new FakeLine()
  expect(() => rooms.heard(room, broken, '{no-json')).not.toThrow()
  expect(broken.closed).toBe(true)
})

test('presentación: segundo anfitrión con el mismo secreto toma la sala y avisa taken al anterior', () => {
  const secret = '33'.repeat(32)
  const room = roomOfSecret(secret)!
  const rooms = new Rooms()
  const host1 = new FakeLine()
  const host2 = new FakeLine()
  const guest = new FakeLine()

  rooms.heard(room, host1, JSON.stringify({ t: 'host', secret }))
  rooms.heard(room, guest, JSON.stringify({ t: 'join' }))
  expect(rooms.guestCount(room)).toBe(1)

  rooms.heard(room, host2, JSON.stringify({ t: 'host', secret }))
  expect(host1.sent).toEqual([{ t: 'ready' }, { t: 'taken' }])
  expect(host1.closed).toBe(true)
  expect(guest.closed).toBe(true)
  expect(host2.sent).toEqual([{ t: 'ready' }])
  expect(host2.closed).toBe(false)
})

test('serve.ts: /signal/info, archivos solo dentro de --client y rechazo de escapes/symlinks', async () => {
  const base = mkdtempSync(join(tmpdir(), 'amon-signal-test-'))
  const clientDir = join(base, 'client')
  const outside = join(base, 'secreto.txt')
  writeFileSync(outside, 'no-leer')
  mkdirSync(clientDir, { recursive: true })
  writeFileSync(join(clientDir, 'index.html'), '<h1>AMON</h1>')
  symlinkSync(outside, join(clientDir, 'escape.txt'))
  const clientReal = realpathSync(clientDir)

  expect(resolveClientFile(clientReal, '/index.html')).not.toBeNull()
  expect(resolveClientFile(clientReal, '/../secreto.txt')).toBeNull()
  expect(resolveClientFile(clientReal, '/%2e%2e/secreto.txt')).toBeNull()
  expect(resolveClientFile(clientReal, '/escape.txt')).toBeNull()

  const started = startServer({ client: clientDir, port: 0, page: 'https://juego.ejemplo' })
  try {
    const url = `http://127.0.0.1:${started.port}`
    const info = await fetch(`${url}/signal/info`)
    expect(info.status).toBe(200)
    expect(await info.json()).toEqual({ signal: 1, page: 'https://juego.ejemplo', ice: [...DEFAULT_ICE] })

    const index = await fetch(`${url}/`)
    expect(index.status).toBe(200)
    expect(await index.text()).toBe('<h1>AMON</h1>')

    expect((await fetch(`${url}/escape.txt`)).status).toBe(404)
    expect((await fetch(`${url}/../secreto.txt`)).status).toBe(404)
    expect((await fetch(`${url}/signal/invalida`)).status).toBe(404)
  } finally {
    await started.stop(true)
    rmSync(base, { recursive: true, force: true })
  }
})

test('worker.ts: /signal/info y ruteo por sala a Durable Object', async () => {
  const seen: string[] = []
  const env = {
    PAGE: 'https://amon.pages.dev',
    ICE: 'stun:uno.ejemplo:3478, stun:dos.ejemplo:3478',
    ROOMS: {
      idFromName: (name: string) => { seen.push(name); return name },
      get: (id: unknown) => ({
        fetch: async () => new Response(`do:${String(id)}`, { status: 200 }),
      }),
    },
  }
  const infoRes = await worker.fetch(new Request('https://sig.ejemplo/signal/info'), env)
  expect(infoRes.status).toBe(200)
  expect(await infoRes.json()).toEqual({
    signal: 1,
    page: 'https://amon.pages.dev',
    ice: ['stun:uno.ejemplo:3478', 'stun:dos.ejemplo:3478'],
  })

  const badRes = await worker.fetch(new Request('https://sig.ejemplo/signal/no-vale'), env)
  expect(badRes.status).toBe(404)

  const room = ROOM_CODE_VECTORS[0]![1]
  const okRes = await worker.fetch(new Request(`https://sig.ejemplo/signal/${room}`), env)
  expect(okRes.status).toBe(200)
  expect(await okRes.text()).toBe(`do:${room}`)
  expect(seen).toEqual([room])
})

test('presentación: rechazo en onHost/onTo/onDrop limpia estado al instante y sockets ociosos vencen en sweep', () => {
  let now = 1_000
  const secret = '99'.repeat(32)
  const room = roomOfSecret(secret)!
  const rooms = new Rooms(() => now)

  // Socket ocioso que nunca manda host ni join vence al pasar IDLE_TIMEOUT_MS.
  const idle = new FakeLine()
  rooms.opened(room, idle)
  expect(rooms.idleCount).toBe(1)
  now += IDLE_TIMEOUT_MS - 1
  rooms.sweep()
  expect(idle.closed).toBe(false)
  expect(rooms.idleCount).toBe(1)
  now += 1
  rooms.sweep()
  expect(idle.closed).toBe(true)
  expect(rooms.idleCount).toBe(0)

  // Un amigo que manda to/drop/host queda removido al instante (no procesa tramas pipelined después).
  const host = new FakeLine()
  rooms.opened(room, host)
  rooms.heard(room, host, JSON.stringify({ t: 'host', secret }))
  expect(rooms.idleCount).toBe(0)

  const g1 = new FakeLine()
  rooms.opened(room, g1)
  rooms.heard(room, g1, JSON.stringify({ t: 'join' }))
  rooms.heard(room, g1, JSON.stringify({ t: 'to', id: 1, data: {} }))
  expect(g1.closed).toBe(true)
  expect(rooms.guestCount(room)).toBe(0)
  expect(host.sent.at(-1)).toEqual({ t: 'gone', id: 1 })
  // Trama pipelined después del rechazo: no llega al anfitrión.
  const sentBefore = host.sent.length
  rooms.heard(room, g1, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'late' } } }))
  expect(host.sent.length).toBe(sentBefore)

  // Amigo 2 que manda drop también es removido al instante.
  const g2 = new FakeLine()
  rooms.heard(room, g2, JSON.stringify({ t: 'join' }))
  rooms.heard(room, g2, JSON.stringify({ t: 'drop', id: 1 }))
  expect(g2.closed).toBe(true)
  expect(rooms.guestCount(room)).toBe(0)
  expect(host.sent.at(-1)).toEqual({ t: 'gone', id: 2 })

  // Anfitrión que manda to/drop/host inválido es removido junto con sus amigos pendientes.
  const g3 = new FakeLine()
  rooms.heard(room, g3, JSON.stringify({ t: 'join' }))
  rooms.heard(room, host, JSON.stringify({ t: 'to', id: 0, data: {} }))
  expect(host.closed).toBe(true)
  expect(rooms.hasHost(room)).toBe(false)
  expect(g3.closed).toBe(true)

  // Anfitrión que manda host con secreto malo sobre su sala también queda removido.
  const host2 = new FakeLine()
  rooms.heard(room, host2, JSON.stringify({ t: 'host', secret }))
  const g4 = new FakeLine()
  rooms.heard(room, g4, JSON.stringify({ t: 'join' }))
  rooms.heard(room, host2, JSON.stringify({ t: 'host', secret: '00'.repeat(32) }))
  expect(host2.closed).toBe(true)
  expect(rooms.hasHost(room)).toBe(false)
  expect(g4.closed).toBe(true)

  // Mensaje que excede MAX_HOST_MESSAGE_BYTES se rechaza antes de procesar.
  const huge = new FakeLine()
  rooms.heard(room, huge, 'a'.repeat(MAX_HOST_MESSAGE_BYTES + 1))
  expect(huge.closed).toBe(true)
})

test('RoomObject: cierre iniciado por el servidor limpia connections/timer, ignora tramas posteriores y vence sockets ociosos', () => {
  class FakeCfWs {
    accepted = false
    closed = false
    closeCalls = 0
    readonly sent: string[] = []
    private listeners: Record<string, ((ev: { data: unknown }) => void)[]> = {}

    accept(): void { this.accepted = true }
    send(msg: string): void { this.sent.push(msg) }
    close(): void { this.closed = true; this.closeCalls++ }
    addEventListener(type: string, fn: (ev: { data: unknown }) => void): void {
      (this.listeners[type] ??= []).push(fn)
    }
    emit(type: string, data?: unknown): void {
      for (const fn of this.listeners[type] ?? []) fn({ data })
    }
  }

  let lastServerWs: FakeCfWs | null = null
  class FakeWebSocketPair {
    0: FakeCfWs
    1: FakeCfWs
    constructor() {
      this[0] = new FakeCfWs()
      this[1] = new FakeCfWs()
      lastServerWs = this[1]
    }
  }

  const timers = new Map<number, { fn: () => void; cleared: boolean }>()
  let nextTimerId = 1
  const prevPair = (globalThis as { WebSocketPair?: unknown }).WebSocketPair
  const prevSetInterval = globalThis.setInterval
  const prevClearInterval = globalThis.clearInterval
  const prevNow = Date.now
  let fakeNow = 50_000

  ;(globalThis as { WebSocketPair?: unknown }).WebSocketPair = FakeWebSocketPair
  ;(globalThis as { setInterval: unknown }).setInterval = (fn: () => void) => {
    const id = nextTimerId++
    timers.set(id, { fn, cleared: false })
    return id
  }
  ;(globalThis as { clearInterval: unknown }).clearInterval = (id: number) => {
    const entry = timers.get(id)
    if (entry) entry.cleared = true
  }
  Date.now = () => fakeNow

  try {
    const obj = new RoomObject()
    const room = ROOM_CODE_VECTORS[0]![1]
    const req = (): Request => new Request(`https://sig.ejemplo/signal/${room}`, { headers: { upgrade: 'websocket' } })

    // 1. Cierre iniciado por el servidor (join en sala vacía) SIN que el peer devuelva 'close':
    // debe limpiar connections y cancelar el setInterval de inmediato, e ignorar tramas pipelined.
    obj.fetch(req())
    const ws1 = lastServerWs!
    expect(ws1.accepted).toBe(true)
    expect(timers.size).toBe(1)
    expect(timers.get(1)!.cleared).toBe(false)

    ws1.emit('message', JSON.stringify({ t: 'join' }))
    expect(ws1.closed).toBe(true)
    expect(timers.get(1)!.cleared).toBe(true)

    // Trama pipelined después del cierre del servidor: no debe enviar ni reabrir nada.
    const sentAfterClose = ws1.sent.length
    ws1.emit('message', JSON.stringify({ t: 'host', secret: ROOM_CODE_VECTORS[0]![0] }))
    expect(ws1.sent.length).toBe(sentAfterClose)
    // Si más tarde llega el evento 'close' del peer, no vuelve a cerrar ni corrompe el conteo.
    ws1.emit('close')
    expect(ws1.closeCalls).toBe(1)

    // 2. Socket ocioso que nunca envía host ni join: el sweep lo cierra tras IDLE_TIMEOUT_MS y limpia el timer.
    obj.fetch(req())
    const ws2 = lastServerWs!
    expect(timers.size).toBe(2)
    expect(timers.get(2)!.cleared).toBe(false)

    fakeNow += IDLE_TIMEOUT_MS + 1
    timers.get(2)!.fn()
    expect(ws2.closed).toBe(true)
    expect(timers.get(2)!.cleared).toBe(true)
  } finally {
    ;(globalThis as { WebSocketPair?: unknown }).WebSocketPair = prevPair
    globalThis.setInterval = prevSetInterval
    globalThis.clearInterval = prevClearInterval
    Date.now = prevNow
  }
})

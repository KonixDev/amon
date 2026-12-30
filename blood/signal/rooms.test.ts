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
  MAX_PUBLIC_ROOMS,
  MAX_WAITING_GUESTS,
  PUBLIC_TTL_MS,
  PublicDirectory,
  Rooms,
  cleanPublicText,
  isValidRoom,
  publicInfo,
  roomOfSecret,
  validatePublicFields,
} from './rooms.ts'
import type { Line, PublicFields } from './rooms.ts'
import { resolveClientFile, startServer } from './serve.ts'
import worker, { DirectoryObject, RoomObject } from './worker.ts'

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

function publicFakeFields(extra: Partial<PublicFields> = {}): PublicFields {
  return { name: 'Partida de Ana', owner: 'Ana', size: 2048, pvp: true, players: 1, max: 8, ...extra }
}

function roomFromNumber(value: number): string {
  return roomOfSecret(value.toString(16).padStart(64, '0'))!
}

test('directorio público: saneo, largo máximo, validación estricta y secreto ignorado', () => {
  expect(cleanPublicText('  hola\u0000\n\tmundo  ')).toBe('hola mundo')
  expect(cleanPublicText('a'.repeat(40))).toBe('a'.repeat(24))
  expect(cleanPublicText('ñandú 🐦'.repeat(10))).toBe(Array.from('ñandú 🐦'.repeat(10)).slice(0, 24).join(''))
  expect(cleanPublicText('   \u0007 ')).toBeNull()
  expect(cleanPublicText(123)).toBeNull()

  const valid = validatePublicFields({
    name: '  Partida   de\u0007 Ana ', owner: ' Ana ', size: 4096, pvp: false, players: 2, max: 8,
    secret: '00'.repeat(32),
  })
  expect(valid).toEqual({ name: 'Partida de Ana', owner: 'Ana', size: 4096, pvp: false, players: 2, max: 8 })
  expect(JSON.stringify(valid)).not.toContain('secret')

  for (const bad of [
    null, [], 'texto',
    { ...publicFakeFields(), name: '   ' },
    { ...publicFakeFields(), owner: '\u0000\u0007' },
    { ...publicFakeFields(), name: 5 },
    { ...publicFakeFields(), size: 8192 },
    { ...publicFakeFields(), pvp: 'true' },
    { ...publicFakeFields(), max: 0 },
    { ...publicFakeFields(), max: 9 },
    { ...publicFakeFields(), players: 0 },
    { ...publicFakeFields(), players: 3, max: 2 },
    { ...publicFakeFields(), players: 1.5 },
  ]) {
    expect(validatePublicFields(bad)).toBeNull()
  }
})

test('directorio público: alta, baja, TTL, orden, tope y sin secreto', () => {
  let now = 10_000
  const directory = new PublicDirectory(() => now)
  const secretA = '77'.repeat(32)
  const a = roomOfSecret(secretA)!
  const b = roomFromNumber(2)
  const c = roomFromNumber(3)

  expect(directory.publish('no-es-sala', publicFakeFields(), now)).toEqual({ ok: false, code: 'invalid' })
  expect(directory.publish(a, publicFakeFields({ name: '  ' }), now)).toEqual({ ok: false, code: 'invalid' })
  expect(directory.publish('abcdefghijklmnop', publicFakeFields({ name: 'Primera' }), now)).toEqual({ ok: true })

  expect(directory.list(now)).toEqual([
    { id: 'abcdefghijklmnop', name: 'Primera', owner: 'Ana', size: 2048, pvp: true, players: 1, max: 8 },
  ])
  expect(JSON.stringify(directory.list(now))).not.toContain(secretA)

  // Actualizar la misma sala suma jugadores y renueva el vencimiento.
  now += 20_000
  expect(directory.publish('abcdefghijklmnop', publicFakeFields({ name: 'Primera', players: 4 }), now)).toEqual({ ok: true })
  expect(directory.list(now).map((r) => r.players)).toEqual([4])
  // A los 39 s del último latido sigue; a los 40 s vence.
  now += PUBLIC_TTL_MS - 1_000
  expect(directory.list(now).length).toBe(1)
  now += 1_000
  expect(directory.list(now)).toEqual([])
  expect(directory.has('abcdefghijklmnop', now)).toBe(false)

  // Orden: más jugadores primero y, a igualdad, por código de sala.
  now = 100_000
  const ordered = directory.list(now)
  expect(ordered.length).toBe(0)
  directory.publish(c, publicFakeFields({ players: 2 }), now)
  directory.publish(b, publicFakeFields({ players: 5 }), now)
  directory.publish(a, publicFakeFields({ players: 2 }), now)
  const list = directory.list(now)
  expect(list.map((r) => r.id)).toEqual([b, ...([a, c].sort())])
  expect(list.map((r) => r.players)).toEqual([5, 2, 2])

  directory.remove(b)
  expect(directory.list(now).some((r) => r.id === b)).toBe(false)
  expect(publicInfo(directory, now)).toEqual({ signal: 1, rooms: directory.list(now) })

  // Tope: 150 salas; las existentes se actualizan y la nueva que sobra recibe full.
  const full = new PublicDirectory(() => now)
  for (let i = 0; i < MAX_PUBLIC_ROOMS; i++) {
    expect(full.publish(roomFromNumber(1_000 + i), publicFakeFields(), now)).toEqual({ ok: true })
  }
  expect(full.size).toBe(MAX_PUBLIC_ROOMS)
  expect(full.publish(roomFromNumber(9_999), publicFakeFields(), now)).toEqual({ ok: false, code: 'full' })
  const existing = roomFromNumber(1_000)
  expect(full.publish(existing, publicFakeFields({ players: 5 }), now)).toEqual({ ok: true })
  expect(full.list(now).find((r) => r.id === existing)?.players).toBe(5)
})

test('presentación: el anfitrión publica, actualiza, da de baja, y sale al cortarse o ser tomada', () => {
  let now = 50_000
  const directory = new PublicDirectory(() => now)
  const rooms = new Rooms(() => now, directory)
  const secret = '88'.repeat(32)
  const room = roomOfSecret(secret)!
  const host = new FakeLine()
  rooms.heard(room, host, JSON.stringify({ t: 'host', secret }))
  expect(host.sent).toEqual([{ t: 'ready' }])

  const publicMsg = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({ t: 'public', secret, name: 'Partida de Ana', owner: 'Ana', size: 2048, pvp: true, players: 1, max: 8, ...extra })

  rooms.heard(room, host, publicMsg())
  expect(host.sent.at(-1)).toEqual({ t: 'listed', ok: true, on: true })
  expect(directory.list(now).map((r) => r.id)).toEqual([room])
  rooms.heard(room, host, publicMsg({ players: 3 }))
  expect(host.sent.at(-1)).toEqual({ t: 'listed', ok: true, on: true })
  expect(directory.list(now)[0]?.players).toBe(3)

  // Un intruso con secreto falso no puede publicar ni dar de baja, y no toca la sala del anfitrión.
  const intruder = new FakeLine()
  rooms.heard(room, intruder, JSON.stringify({ t: 'public', secret: 'ff'.repeat(32), name: 'Falsa', owner: 'Mala', size: 2048, pvp: true, players: 1, max: 8 }))
  expect(intruder.closed).toBe(true)
  const dropIntruder = new FakeLine()
  rooms.heard(room, dropIntruder, JSON.stringify({ t: 'unpublic', secret: 'ff'.repeat(32) }))
  expect(dropIntruder.closed).toBe(true)
  expect(host.closed).toBe(false)
  expect(directory.list(now)[0]?.name).toBe('Partida de Ana')

  // Un amigo conectado no puede publicar ni dar de baja; se lo corta y la sala sigue publicada.
  const guest = new FakeLine()
  rooms.heard(room, guest, JSON.stringify({ t: 'join' }))
  rooms.heard(room, guest, publicMsg())
  expect(guest.closed).toBe(true)
  expect(host.sent.at(-1)).toEqual({ t: 'gone', id: 1 })
  expect(directory.list(now).length).toBe(1)

  rooms.heard(room, host, JSON.stringify({ t: 'unpublic', secret }))
  expect(host.sent.at(-1)).toEqual({ t: 'listed', ok: true, on: false })
  expect(directory.list(now)).toEqual([])
  expect(host.closed).toBe(false)

  // Cortar al anfitrión da de baja.
  rooms.heard(room, host, publicMsg())
  expect(directory.list(now).length).toBe(1)
  rooms.left(room, host)
  expect(directory.list(now)).toEqual([])

  // Tomar la sala con el mismo secreto da de baja la lista del anterior.
  const host1 = new FakeLine()
  const host2 = new FakeLine()
  rooms.heard(room, host1, JSON.stringify({ t: 'host', secret }))
  rooms.heard(room, host1, publicMsg())
  expect(directory.list(now).length).toBe(1)
  rooms.heard(room, host2, JSON.stringify({ t: 'host', secret }))
  expect(host1.closed).toBe(true)
  expect(host2.sent).toEqual([{ t: 'ready' }])
  expect(directory.list(now)).toEqual([])

  // Nombre inválido: se rechaza el mensaje y el anfitrión que lo manda se corta.
  rooms.heard(room, host2, publicMsg({ name: '\u0000\u0007  ' }))
  expect(host2.closed).toBe(true)
  expect(directory.list(now)).toEqual([])
})

test('serve.ts: /signal/public con CORS, no-store, métodos y alta/baja por WebSocket', async () => {
  const started = startServer({ port: 0 })
  const base = `http://127.0.0.1:${started.port}`
  const secret = '99'.repeat(32)
  const room = roomOfSecret(secret)!
  try {
    const empty = await fetch(`${base}/signal/public`)
    expect(empty.status).toBe(200)
    expect(empty.headers.get('cache-control')).toBe('no-store')
    expect(empty.headers.get('access-control-allow-origin')).toBe('*')
    expect(await empty.json()).toEqual({ signal: 1, rooms: [] })

    const preflight = await fetch(`${base}/signal/public`, { method: 'OPTIONS' })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*')
    expect(preflight.headers.get('access-control-allow-methods')).toContain('GET')
    expect((await fetch(`${base}/signal/public`, { method: 'POST' })).status).toBe(405)
    const head = await fetch(`${base}/signal/public`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')

    const ws = new WebSocket(`ws://127.0.0.1:${started.port}/signal/${room}`)
    try {
      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => { ws.send(JSON.stringify({ t: 'host', secret })) }
        ws.onmessage = ({ data }) => {
          const message = JSON.parse(String(data)) as { t?: string }
          if (message.t === 'ready') {
            ws.send(JSON.stringify({ t: 'public', secret, name: 'Partida de Ana', owner: 'Ana', size: 4096, pvp: false, players: 2, max: 8 }))
          } else if (message.t === 'listed') resolve()
        }
        ws.onerror = () => { reject(new Error('ws')) }
      })
      const listed = await (await fetch(`${base}/signal/public`)).json()
      expect(listed).toEqual({
        signal: 1,
        rooms: [{ id: room, name: 'Partida de Ana', owner: 'Ana', size: 4096, pvp: false, players: 2, max: 8 }],
      })
      expect(JSON.stringify(listed)).not.toContain(secret)

      await new Promise<void>((resolve) => {
        ws.onmessage = ({ data }) => {
          const message = JSON.parse(String(data)) as { t?: string; on?: boolean }
          if (message.t === 'listed' && message.on === false) resolve()
        }
        ws.send(JSON.stringify({ t: 'unpublic', secret }))
      })
      expect(await (await fetch(`${base}/signal/public`)).json()).toEqual({ signal: 1, rooms: [] })
    } finally {
      ws.close()
    }
  } finally {
    await started.stop(true)
  }
})

test('worker.ts: /signal/info, /signal/public al DO del directorio y ruteo por sala', async () => {
  const seen: string[] = []
  const seenPublic: string[] = []
  const baseEnv = {
    PAGE: 'https://amon.pages.dev',
    ICE: 'stun:uno.ejemplo:3478, stun:dos.ejemplo:3478',
    ROOMS: {
      idFromName: (name: string) => { seen.push(name); return name },
      get: (id: unknown) => ({
        fetch: async () => new Response(`do:${String(id)}`, { status: 200 }),
      }),
    },
  }
  const env = {
    ...baseEnv,
    PUBLIC: {
      idFromName: (name: string) => { seenPublic.push(name); return name },
      get: (id: unknown) => ({
        fetch: async () => new Response(`public:${String(id)}`, { status: 200 }),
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
  expect((await worker.fetch(new Request('https://sig.ejemplo/signal/public'), env)).status).toBe(200)
  expect(seenPublic).toEqual(['public'])
  expect((await worker.fetch(new Request('https://sig.ejemplo/signal/public'), baseEnv)).status).toBe(200)

  const room = ROOM_CODE_VECTORS[0]![1]
  const okRes = await worker.fetch(new Request(`https://sig.ejemplo/signal/${room}`), env)
  expect(okRes.status).toBe(200)
  expect(await okRes.text()).toBe(`do:${room}`)
  expect(seen).toEqual([room])

  // El DO del directorio valida en el borde y contesta la lista a GET/HEAD sin cache.
  const directory = new DirectoryObject()
  const at = Date.now()
  const publish = await directory.fetch(new Request('https://dir.internal/internal/publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: room, at, fields: publicFakeFields({ size: 4096, players: 2 }) }),
  }))
  expect(publish.status).toBe(200)
  expect(await publish.json()).toEqual({ ok: true })
  const list = await directory.fetch(new Request('https://dir.internal/signal/public'))
  expect(list.status).toBe(200)
  expect(list.headers.get('cache-control')).toBe('no-store')
  expect(list.headers.get('access-control-allow-origin')).toBe('*')
  expect(await list.json()).toEqual({
    signal: 1,
    rooms: [{ id: room, name: 'Partida de Ana', owner: 'Ana', size: 4096, pvp: true, players: 2, max: 8 }],
  })
  expect((await directory.fetch(new Request('https://dir.internal/internal/publish', { method: 'POST', body: 'no-json' }))).status).toBe(400)
  expect((await directory.fetch(new Request('https://dir.internal/internal/publish', {
    method: 'POST', body: JSON.stringify({ id: 'corta', at, fields: publicFakeFields() }),
  }))).status).toBe(400)
  const remove = await directory.fetch(new Request('https://dir.internal/internal/remove', {
    method: 'POST', body: JSON.stringify({ id: room }),
  }))
  expect(await remove.json()).toEqual({ ok: true })
  expect(await (await directory.fetch(new Request('https://dir.internal/signal/public'))).json()).toEqual({ signal: 1, rooms: [] })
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

test('Rooms: connectionState, roomMeta, nextDeadline y restore preservan estado y sanean datos inválidos', () => {
  let now = 20_000
  const secret = '44'.repeat(32)
  const room = roomOfSecret(secret)!
  const rooms = new Rooms(() => now)

  const idle = new FakeLine()
  const host = new FakeLine()
  const g1 = new FakeLine()
  rooms.opened(room, idle)
  expect(rooms.connectionState(room, idle)).toEqual({ kind: 'idle', at: 20_000 })
  expect(rooms.nextDeadline(room, now)).toBe(20_000 + IDLE_TIMEOUT_MS)

  now = 21_000
  rooms.opened(room, host)
  rooms.heard(room, host, JSON.stringify({ t: 'host', secret }))
  expect(rooms.connectionState(room, host)).toEqual({ kind: 'host' })
  expect(rooms.roomMeta(room)).toEqual({ last: 0, joinTimes: [] })

  now = 22_000
  rooms.opened(room, g1)
  rooms.heard(room, g1, JSON.stringify({ t: 'join' }))
  rooms.heard(room, g1, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'c1' } } }))
  const g1State = rooms.connectionState(room, g1)
  expect(g1State).not.toBeNull()
  expect(g1State?.kind).toBe('guest')
  if (g1State?.kind === 'guest') {
    expect(g1State.id).toBe(1)
    expect(g1State.joinedAt).toBe(22_000)
    expect(g1State.messages).toBe(2)
    expect(g1State.bytes).toBeGreaterThan(0)
  }
  expect(rooms.roomMeta(room)).toEqual({ last: 1, joinTimes: [22_000] })
  // El vencimiento más cercano es el del socket ocioso (20_000 + 15_000 = 35_000 < 22_000 + 60_000).
  expect(rooms.nextDeadline(room, now)).toBe(20_000 + IDLE_TIMEOUT_MS)

  // Restaurar en otra instancia con datos válidos + inválidos que deben ignorarse sin romper.
  const restored = new Rooms(() => now)
  const rIdle = new FakeLine()
  const rHost = new FakeLine()
  const rGuest = new FakeLine()
  const badGuest = new FakeLine()
  const badIdle = new FakeLine()
  restored.restore(
    room,
    [
      { line: rIdle, state: { kind: 'idle', at: 20_000 } },
      { line: rHost, state: { kind: 'host' } },
      { line: rGuest, state: g1State! },
      { line: badGuest, state: { kind: 'guest', id: 0, joinedAt: 22_000, bytes: 10, messages: 1 } },
      { line: badIdle, state: { kind: 'idle', at: Number.NaN } },
    ],
    { last: 0, joinTimes: [1_000, 22_000, Number.NaN] },
  )
  expect(restored.hasHost(room)).toBe(true)
  expect(restored.idleCount).toBe(1)
  expect(restored.guestCount(room)).toBe(1)
  expect(restored.connectionState(room, badGuest)).toBeNull()
  expect(restored.connectionState(room, badIdle)).toBeNull()
  // last sube al menos al id máximo restaurado y joinTimes viejo se descarta.
  expect(restored.roomMeta(room)).toEqual({ last: 1, joinTimes: [22_000] })
  // El siguiente invitado recibe id 2 (no repite 1).
  const g2 = new FakeLine()
  restored.heard(room, g2, JSON.stringify({ t: 'join' }))
  const g2State = restored.connectionState(room, g2)
  expect(g2State?.kind).toBe('guest')
  if (g2State?.kind === 'guest') expect(g2State.id).toBe(2)

  // Sin pendientes ni ociosos (solo anfitrión), nextDeadline devuelve null.
  restored.left(room, rIdle)
  restored.left(room, rGuest)
  restored.left(room, g2)
  expect(restored.nextDeadline(room, now)).toBeNull()
})

class FakeHibernatingWs {
  acceptCalls = 0
  addEventListenerCalls = 0
  closed = false
  closeCalls = 0
  lastCloseCode: number | undefined
  lastCloseReason: string | undefined
  readonly sent: string[] = []
  private attachment: unknown = null

  accept(): void { this.acceptCalls++ }
  addEventListener(): void { this.addEventListenerCalls++ }
  send(msg: string): void { this.sent.push(msg) }
  close(code?: number, reason?: string): void {
    this.closed = true
    this.closeCalls++
    this.lastCloseCode = code
    this.lastCloseReason = reason
  }
  serializeAttachment(value: unknown): void {
    this.attachment = value === undefined ? null : structuredClone(value)
  }
  deserializeAttachment(): unknown {
    return this.attachment === null ? null : structuredClone(this.attachment)
  }
}

class FakeDoState {
  private sockets: FakeHibernatingWs[] = []
  alarm: number | null = null
  setAlarmCalls = 0
  deleteAlarmCalls = 0

  readonly storage = {
    getAlarm: async (): Promise<number | null> => this.alarm,
    setAlarm: async (scheduledTime: number | Date): Promise<void> => {
      this.setAlarmCalls++
      this.alarm = scheduledTime instanceof Date ? scheduledTime.getTime() : scheduledTime
    },
    deleteAlarm: async (): Promise<void> => {
      this.deleteAlarmCalls++
      this.alarm = null
    },
  }

  acceptWebSocket(ws: FakeHibernatingWs): void {
    this.sockets.push(ws)
  }

  getWebSockets(): FakeHibernatingWs[] {
    return [...this.sockets]
  }

  removeSocket(ws: FakeHibernatingWs): void {
    this.sockets = this.sockets.filter((s) => s !== ws)
  }

  async fireAlarm(obj: RoomObject): Promise<void> {
    this.alarm = null
    await obj.alarm()
  }
}

function withHibernationGlobals<T>(
  run: (ctx: {
    getLastServerWs: () => FakeHibernatingWs
    setNow: (ms: number) => void
    advanceNow: (delta: number) => void
    timerCalls: () => number
  }) => Promise<T>,
): Promise<T> {
  let lastServerWs: FakeHibernatingWs | null = null
  class FakeWebSocketPair {
    0: FakeHibernatingWs
    1: FakeHibernatingWs
    constructor() {
      this[0] = new FakeHibernatingWs()
      this[1] = new FakeHibernatingWs()
      lastServerWs = this[1]
    }
  }

  const prevPair = (globalThis as { WebSocketPair?: unknown }).WebSocketPair
  const prevSetInterval = globalThis.setInterval
  const prevSetTimeout = globalThis.setTimeout
  const prevNow = Date.now
  let fakeNow = 50_000
  let timersCreated = 0

  ;(globalThis as { WebSocketPair?: unknown }).WebSocketPair = FakeWebSocketPair
  ;(globalThis as { setInterval: unknown }).setInterval = () => {
    timersCreated++
    throw new Error('RoomObject no debe usar setInterval')
  }
  ;(globalThis as { setTimeout: unknown }).setTimeout = () => {
    timersCreated++
    throw new Error('RoomObject no debe usar setTimeout')
  }
  Date.now = () => fakeNow

  return run({
    getLastServerWs: () => lastServerWs!,
    setNow: (ms: number) => { fakeNow = ms },
    advanceNow: (delta: number) => { fakeNow += delta },
    timerCalls: () => timersCreated,
  }).finally(() => {
    ;(globalThis as { WebSocketPair?: unknown }).WebSocketPair = prevPair
    globalThis.setInterval = prevSetInterval
    globalThis.setTimeout = prevSetTimeout
    Date.now = prevNow
  })
}

test('RoomObject (hibernación): sin accept/addEventListener/timers, cierre de servidor, vencimientos por alarma y sala ociosa sin alarma', async () => {
  await withHibernationGlobals(async ({ getLastServerWs, advanceNow, timerCalls }) => {
    const state = new FakeDoState()
    const obj = new RoomObject(state)
    const secret = ROOM_CODE_VECTORS[0]![0]
    const room = ROOM_CODE_VECTORS[0]![1]
    const req = (): Request => new Request(`https://sig.ejemplo/signal/${room}`, { headers: { upgrade: 'websocket' } })

    // 1. Cierre iniciado por el servidor (join en sala vacía):
    // acepta vía state.acceptWebSocket (no ws.accept ni addEventListener), limpia attachment y borra alarma.
    await obj.fetch(req())
    const ws1 = getLastServerWs()
    expect(ws1.acceptCalls).toBe(0)
    expect(ws1.addEventListenerCalls).toBe(0)
    expect(state.alarm).toBe(50_000 + IDLE_TIMEOUT_MS)

    await obj.webSocketMessage(ws1, JSON.stringify({ t: 'join' }))
    expect(ws1.closed).toBe(true)
    expect(ws1.deserializeAttachment()).toBeNull()
    expect(state.alarm).toBeNull()

    // Trama pipelined después del cierre del servidor: no envía ni reabre nada.
    const sentAfterClose = ws1.sent.length
    await obj.webSocketMessage(ws1, JSON.stringify({ t: 'host', secret }))
    expect(ws1.sent.length).toBe(sentAfterClose)
    // webSocketClose tardío del peer no vuelve a cerrar ni dispara left dos veces.
    await obj.webSocketClose(ws1, 1000, '', true)
    expect(ws1.closeCalls).toBe(1)
    state.removeSocket(ws1)

    // 2. Socket ocioso: vence exactamente al dispararse alarm() a IDLE_TIMEOUT_MS y no deja alarma.
    await obj.fetch(req())
    const wsIdle = getLastServerWs()
    expect(state.alarm).toBe(50_000 + IDLE_TIMEOUT_MS)
    advanceNow(IDLE_TIMEOUT_MS)
    await state.fireAlarm(obj)
    expect(wsIdle.closed).toBe(true)
    expect(wsIdle.deserializeAttachment()).toBeNull()
    expect(state.alarm).toBeNull()
    state.removeSocket(wsIdle)

    // 3. Solo anfitrión conectado: no debe quedar ninguna alarma (permite hibernar sin costo).
    await obj.fetch(req())
    const wsHost = getLastServerWs()
    expect(state.alarm).toBe(65_000 + IDLE_TIMEOUT_MS)
    await obj.webSocketMessage(wsHost, JSON.stringify({ t: 'host', secret }))
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'ready' })
    expect(state.alarm).toBeNull()

    // 4. Invitado que no completa vence a GUEST_TIMEOUT_MS vía alarma, avisa gone y limpia la alarma.
    await obj.fetch(req())
    const wsGuest = getLastServerWs()
    expect(state.alarm).toBe(65_000 + IDLE_TIMEOUT_MS)
    await obj.webSocketMessage(wsGuest, JSON.stringify({ t: 'join' }))
    expect(state.alarm).toBe(65_000 + GUEST_TIMEOUT_MS)
    advanceNow(GUEST_TIMEOUT_MS)
    await state.fireAlarm(obj)
    expect(wsGuest.closed).toBe(true)
    expect(wsGuest.deserializeAttachment()).toBeNull()
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'gone', id: 1 })
    expect(state.alarm).toBeNull()
    state.removeSocket(wsGuest)

    // 5. Trama binaria en webSocketMessage: sale de la sala y cierra con 1003 'text-only'.
    await obj.fetch(req())
    const wsBin = getLastServerWs()
    await obj.webSocketMessage(wsBin, JSON.stringify({ t: 'join' }))
    await obj.webSocketMessage(wsBin, new ArrayBuffer(4))
    expect(wsBin.closed).toBe(true)
    expect(wsBin.lastCloseCode).toBe(1003)
    expect(wsBin.lastCloseReason).toBe('text-only')
    expect(wsBin.deserializeAttachment()).toBeNull()
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'gone', id: 2 })
    expect(state.alarm).toBeNull()
    state.removeSocket(wsBin)

    // 6. Cierre desde el cliente con código inválido/reservado (1006) completa handshake con ws.close().
    await obj.fetch(req())
    const wsAbnormal = getLastServerWs()
    await obj.webSocketMessage(wsAbnormal, JSON.stringify({ t: 'join' }))
    await obj.webSocketClose(wsAbnormal, 1006, 'abnormal', false)
    expect(wsAbnormal.closed).toBe(true)
    expect(wsAbnormal.lastCloseCode).toBeUndefined()
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'gone', id: 3 })
    expect(state.alarm).toBeNull()
    state.removeSocket(wsAbnormal)

    // 7. webSocketError limpia igual que un cierre.
    await obj.fetch(req())
    const wsErr = getLastServerWs()
    await obj.webSocketMessage(wsErr, JSON.stringify({ t: 'join' }))
    await obj.webSocketError(wsErr, new Error('reset'))
    expect(wsErr.closed).toBe(true)
    expect(wsErr.deserializeAttachment()).toBeNull()
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'gone', id: 4 })
    expect(state.alarm).toBeNull()
    state.removeSocket(wsErr)

    expect(timerCalls()).toBe(0)
  })
})

test('RoomObject (hibernación): reconstruye estado tras descartar instancia, conserva ids/contadores, publica y limpia directorio', async () => {
  await withHibernationGlobals(async ({ getLastServerWs, advanceNow, timerCalls }) => {
    const state = new FakeDoState()
    const directory = new DirectoryObject()
    const env = {
      ROOMS: {
        idFromName: (name: string) => name,
        get: () => ({ fetch: async () => new Response('', { status: 404 }) }),
      },
      PUBLIC: {
        idFromName: (name: string) => name,
        get: () => ({ fetch: (request: Request) => directory.fetch(request) }),
      },
    }
    const secret = ROOM_CODE_VECTORS[1]![0]
    const room = ROOM_CODE_VECTORS[1]![1]
    const req = (): Request => new Request(`https://sig.ejemplo/signal/${room}`, { headers: { upgrade: 'websocket' } })
    const pubMsg = (players = 1): string =>
      JSON.stringify({ t: 'public', secret, name: 'Partida Sur', owner: 'Ana', size: 2048, pvp: true, players, max: 8 })

    // Instancia 1: anfitrión abre sala, publica, entra invitado 1 y manda un primer data.
    const obj1 = new RoomObject(state, env)
    await obj1.fetch(req())
    const wsHost = getLastServerWs()
    await obj1.webSocketMessage(wsHost, JSON.stringify({ t: 'host', secret }))
    await obj1.webSocketMessage(wsHost, pubMsg(1))
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'listed', ok: true, on: true })
    expect((await (await directory.fetch(new Request('https://dir.internal/signal/public'))).json()).rooms.length).toBe(1)

    await obj1.fetch(req())
    const wsGuest1 = getLastServerWs()
    await obj1.webSocketMessage(wsGuest1, JSON.stringify({ t: 'join' }))
    await obj1.webSocketMessage(wsGuest1, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'a1' } } }))
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'from', id: 1, data: { candidate: { candidate: 'a1' } } })
    const g1Before = wsGuest1.deserializeAttachment() as { kind: string; id: number; bytes: number; messages: number }
    expect(g1Before.kind).toBe('guest')
    expect(g1Before.id).toBe(1)
    expect(g1Before.messages).toBe(2)

    // Un socket cerrado desde el servidor (tombstone null) que todavía estuviera en getWebSockets()
    // durante el handshake de cierre NO debe revivir tras hibernar.
    await obj1.fetch(req())
    const wsTombstone = getLastServerWs()
    await obj1.webSocketMessage(wsTombstone, JSON.stringify({ t: 'drop', id: 1 }))
    expect(wsTombstone.closed).toBe(true)
    expect(wsTombstone.deserializeAttachment()).toBeNull()

    // Hibernación simulada #1: descartar obj1 y crear obj2 con el mismo state y env.
    advanceNow(5_000)
    const obj2 = new RoomObject(state, env)

    // El socket tombstoned sigue muerto y no procesa mensajes tras despertar.
    const hostSentBefore = wsHost.sent.length
    await obj2.webSocketMessage(wsTombstone, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'ghost' } } }))
    expect(wsHost.sent.length).toBe(hostSentBefore)
    await obj2.webSocketClose(wsTombstone, 1000, '', true)
    expect(wsTombstone.closeCalls).toBe(1)
    state.removeSocket(wsTombstone)

    // Invitado 1 sigue pudiendo mandar data al anfitrión con su id 1 y conserva contadores.
    await obj2.webSocketMessage(wsGuest1, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'a2' } } }))
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'from', id: 1, data: { candidate: { candidate: 'a2' } } })
    const g1After = wsGuest1.deserializeAttachment() as { kind: string; id: number; bytes: number; messages: number }
    expect(g1After.messages).toBe(3)
    expect(g1After.bytes).toBeGreaterThan(g1Before.bytes)

    // Invitado 2 entra tras hibernar y recibe id 2 (no repite id 1).
    await obj2.fetch(req())
    const wsGuest2 = getLastServerWs()
    await obj2.webSocketMessage(wsGuest2, JSON.stringify({ t: 'join' }))
    await obj2.webSocketMessage(wsGuest2, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'b1' } } }))
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'from', id: 2, data: { candidate: { candidate: 'b1' } } })

    // Cerrar invitado 1 (cierre de cliente válido 1000) completa handshake y avisa gone con id 1.
    await obj2.webSocketClose(wsGuest1, 1000, 'done', true)
    expect(wsGuest1.lastCloseCode).toBe(1000)
    expect(wsGuest1.lastCloseReason).toBe('done')
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'gone', id: 1 })
    state.removeSocket(wsGuest1)

    // Cerrar invitado 2 deja solo al anfitrión → sin alarma.
    await obj2.webSocketClose(wsGuest2, 1000, 'done', true)
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'gone', id: 2 })
    expect(state.alarm).toBeNull()
    state.removeSocket(wsGuest2)

    // Hibernación simulada #2 (solo anfitrión conectado, sin invitados): conserva last=2.
    advanceNow(10_000)
    const obj3 = new RoomObject(state, env)

    // public y unpublic del anfitrión funcionan tras despertar.
    await obj3.webSocketMessage(wsHost, pubMsg(3))
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'listed', ok: true, on: true })
    expect((await (await directory.fetch(new Request('https://dir.internal/signal/public'))).json()).rooms[0]?.players).toBe(3)
    await obj3.webSocketMessage(wsHost, JSON.stringify({ t: 'unpublic', secret }))
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'listed', ok: true, on: false })
    expect((await (await directory.fetch(new Request('https://dir.internal/signal/public'))).json()).rooms).toEqual([])

    // Invitado 3 entra después de hibernar solo con el anfitrión → recibe id 3 (no 1).
    await obj3.fetch(req())
    const wsGuest3 = getLastServerWs()
    await obj3.webSocketMessage(wsGuest3, JSON.stringify({ t: 'join' }))
    await obj3.webSocketMessage(wsGuest3, JSON.stringify({ t: 'data', data: { candidate: { candidate: 'c1' } } }))
    expect(JSON.parse(wsHost.sent.at(-1)!)).toEqual({ t: 'from', id: 3, data: { candidate: { candidate: 'c1' } } })

    // Volver a publicar, hibernar (#3) y cortar al anfitrión → debe avisar remove al DirectoryObject y cerrar invitados.
    await obj3.webSocketMessage(wsHost, pubMsg(2))
    expect((await (await directory.fetch(new Request('https://dir.internal/signal/public'))).json()).rooms.length).toBe(1)

    const obj4 = new RoomObject(state, env)
    await obj4.webSocketClose(wsHost, 1000, 'bye', true)
    expect(wsHost.closed).toBe(true)
    expect(wsGuest3.closed).toBe(true)
    expect(wsGuest3.deserializeAttachment()).toBeNull()
    expect(state.alarm).toBeNull()
    expect((await (await directory.fetch(new Request('https://dir.internal/signal/public'))).json()).rooms).toEqual([])

    expect(timerCalls()).toBe(0)
  })
})

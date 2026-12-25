import { describe, expect, test } from 'bun:test'
import { MAX_MESSAGE_BYTES } from '../src/config.ts'
import {
  ActionCode, ActionKind, CLIENT_MESSAGES, ChatKind, EntityKind, HitZone, INVENTORY_SLOTS, ImpactKind,
  ItemId, PieceKind, RejectCode, SERVER_MESSAGES, Tier, decodeClient, decodeServer, encodeClient, encodeServer,
} from '../src/protocol/index.ts'
import type { ClientMessage, ServerMessage } from '../src/protocol/index.ts'

const pos = { x: 1.5, y: -2.25, z: 1024.125 }
const dir = { x: 0, y: 0.6, z: -0.8 }
const token = Uint8Array.from({ length: 32 }, (_, i) => i * 7)

const CLIENT: ClientMessage[] = [
  { type: 'Hello', protocol: 1, worldgen: 1, name: 'Ñandú 🐧', token, password: 'clave' },
  { type: 'Input', seq: 4294967295, buttons: 255, yaw: -1.5, pitch: 0.5 },
  { type: 'Fire', shotId: 9, origin: pos, dir, time: 123456 },
  { type: 'Swing', yaw: 1, pitch: -1.5, time: 5 },
  { type: 'Reload' },
  { type: 'SelectSlot', slot: 5 },
  { type: 'MoveItem', from: 0, to: 29, count: 500 },
  { type: 'Build', piece: PieceKind.Wall, targetId: 77, socket: 4, pos, yaw: 3 },
  { type: 'Interact', entityId: 12 },
  { type: 'Chat', text: '¿Quién anda? <b>'.padEnd(200, 'ñ') },
  { type: 'Respawn' },
  { type: 'Ping', clientTime: 1234.56789 },
  { type: 'UseItem', slot: 3 },
]
const SERVER: ServerMessage[] = [
  { type: 'Welcome', protocol: 1, worldgen: 1, playerId: 3, seed: 4294967295, size: 8192, time: 1, dayTime: 0.5, dayLengthSec: 3600, serverName: 'Isla', pos, yaw: 0 },
  { type: 'Reject', code: RejectCode.Full, detail: 'No hay lugar' },
  {
    type: 'Snapshot', time: 100, ackSeq: 7,
    self: { pos, vel: { x: 0, y: -9.5, z: 0 }, flags: 1, hp: 100, hunger: 250, thirst: 250 },
    players: [
      { id: 1, x: -2048, y: 12.34, z: 2047.99, yaw: 0, pitch: 0, flags: 63, item: ItemId.Bow },
      { id: 2, x: 0, y: 0, z: 0, yaw: Math.PI, pitch: -Math.PI / 2, flags: 0, item: ItemId.None },
    ],
  },
  { type: 'EntityEnter', id: 4, kind: EntityKind.Projectile, name: '', pos, vel: pos, item: ItemId.Arrow },
  { type: 'EntityLeave', id: 4 },
  { type: 'BuildAdd', pieces: [{ id: 1, piece: PieceKind.Foundation, tier: Tier.Wood, pos, yaw: 0.25, hp: 250, owner: 3 }] },
  { type: 'BuildUpdate', id: 1, hp: 10, tier: Tier.Wood },
  { type: 'BuildRemove', id: 1 },
  { type: 'ResourceState', resources: [{ resourceId: (4095 << 10) | 1023, hp: 0 }, { resourceId: 0, hp: 255 }] },
  { type: 'Inventory', slots: Array.from({ length: INVENTORY_SLOTS }, (_, i) => ({ item: i === 0 ? ItemId.Wood : ItemId.None, count: i, extra: 0 })), selected: 2 },
  { type: 'ShotFx', shooterId: 1, item: ItemId.Pistol9mm, origin: pos, dir },
  { type: 'ImpactFx', kind: ImpactKind.Flesh, pos },
  { type: 'HitConfirm', zone: HitZone.Head, damage: 90, killed: true },
  { type: 'Hurt', damage: 12, fromYaw: -3 },
  { type: 'Death', killerId: 2, killerName: 'Otro', item: ItemId.Bow, distance: 41.5 },
  { type: 'KillFeed', killer: 'A', victim: 'B', item: ItemId.Rock },
  { type: 'ChatMsg', from: 'A', text: 'hola', kind: ChatKind.Player },
  { type: 'ActionResult', action: ActionKind.Build, code: ActionCode.NoResources },
  { type: 'Pong', clientTime: 0.1, time: 8 },
  { type: 'Gathered', item: ItemId.Wood, count: 12 },
  { type: 'DayTime', dayTime: 0.75 },
]

/** Un f32 o un ángulo cuantizado no vuelve idéntico: se compara con tolerancia chica. */
function close(a: unknown, b: unknown, path: string): void {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Math.abs(a - b) > 1e-4) throw new Error(`${path}: ${a} ≠ ${b}`)
  } else if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort())
    const other = new Map(Object.entries(b))
    for (const [k, v] of Object.entries(a)) close(v, other.get(k), `${path}.${k}`)
  } else expect(b).toBe(a)
}

/** Vista a una copia con los bytes desde `at` pisados. */
function patched(bytes: Uint8Array, at: number, write: (view: DataView) => void): Uint8Array {
  const copy = bytes.slice()
  write(new DataView(copy.buffer, at))
  return copy
}

describe('ida y vuelta', () => {
  test('la muestra cubre todos los mensajes y los ids son los del contrato', () => {
    expect(CLIENT.map((m) => m.type).sort()).toEqual(Object.keys(CLIENT_MESSAGES).sort() as ClientMessage['type'][])
    expect(SERVER.map((m) => m.type).sort()).toEqual(Object.keys(SERVER_MESSAGES).sort() as ServerMessage['type'][])
    expect(Object.values(CLIENT_MESSAGES).map((m) => m.id)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1))
    expect(Object.values(SERVER_MESSAGES).map((m) => m.id)).toEqual(Array.from({ length: 21 }, (_, i) => i + 64))
  })
  test.each(CLIENT)('cliente: $type', (message) => {
    const bytes = encodeClient(message)
    const back = decodeClient(bytes)
    close(message, back, message.type)
    expect(encodeClient(back!)).toEqual(bytes)
  })
  test.each(SERVER)('servidor: $type', (message) => {
    const bytes = encodeServer(message)
    const back = decodeServer(bytes)
    close(message, back, message.type)
    expect(encodeServer(back!)).toEqual(bytes)
  })
  test('un snapshot de 20 jugadores ocupa menos de 600 bytes', () => {
    const base = SERVER[2]!
    if (base.type !== 'Snapshot') throw new Error('muestra cambiada')
    const players = Array.from({ length: 20 }, () => base.players[0]!)
    expect(encodeServer({ ...base, players }).length).toBeLessThan(600)
  })
})

describe('entrada hostil', () => {
  const samples = [...CLIENT.map(encodeClient), ...SERVER.map(encodeServer)]

  test('20.000 buffers al azar, truncados o alterados: nunca lanza', () => {
    let state = 12345
    const random = (n: number): number => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0
      return Math.floor((state / 4294967296) * n)
    }
    let rejected = 0
    for (let i = 0; i < 20_000; i++) {
      let bytes: Uint8Array
      if (i % 2 === 0) {
        bytes = Uint8Array.from({ length: random(80) }, () => random(256))
        if (bytes.length > 0) bytes[0] = random(2) ? 1 + random(13) : 64 + random(21)
      } else {
        const source = samples[random(samples.length)]!
        bytes = source.slice(0, random(3) === 0 ? random(source.length) : source.length)
        for (let k = random(4); k > 0 && bytes.length > 0; k--) bytes[random(bytes.length)] = random(256)
      }
      const results = [decodeClient(bytes), decodeServer(bytes)]
      for (const r of results) if (r === null) rejected++
    }
    expect(rejected).toBeGreaterThan(20_000)
  })

  test('todo mensaje truncado o con bytes de más se rechaza', () => {
    for (const [messages, encode, decode] of [
      [CLIENT.map(encodeClient), encodeClient, decodeClient], [SERVER.map(encodeServer), encodeServer, decodeServer],
    ] as const) {
      expect(encode).toBeFunction()
      for (const bytes of messages) {
        for (let n = 0; n < bytes.length; n++) expect(decode(bytes.subarray(0, n))).toBeNull()
        expect(decode(new Uint8Array([...bytes, 0]))).toBeNull()
      }
    }
  })

  test('NaN, infinito y direcciones no unitarias', () => {
    const input = encodeClient(CLIENT[1]!)
    const fire = encodeClient(CLIENT[2]!)
    const ping = encodeClient(CLIENT[11]!)
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(decodeClient(patched(input, 7, (v) => v.setFloat32(0, bad, true)))).toBeNull()
      expect(decodeClient(patched(input, 11, (v) => v.setFloat32(0, bad, true)))).toBeNull()
      expect(decodeClient(patched(fire, 5, (v) => v.setFloat32(0, bad, true)))).toBeNull()
      expect(decodeClient(patched(ping, 1, (v) => v.setFloat64(0, bad, true)))).toBeNull()
    }
    expect(decodeClient(patched(fire, 17, (v) => v.setFloat32(0, 5, true)))).toBeNull()
  })

  test('largos excedidos, UTF-8 roto y enumerados o casillas desconocidos', () => {
    const chat = (length: number, body: Uint8Array): Uint8Array =>
      new Uint8Array([10, length & 255, length >> 8, ...body])
    const text = (n: number): Uint8Array => new TextEncoder().encode('a'.repeat(n))
    expect(decodeClient(chat(200, text(200)))).not.toBeNull()
    expect(decodeClient(chat(201, text(201)))).toBeNull()
    expect(decodeClient(chat(65535, text(200)))).toBeNull()
    expect(decodeClient(chat(2, new Uint8Array([0xc3, 0x28])))).toBeNull()
    expect(decodeClient(new Uint8Array([6, 30]))).toBeNull()
    expect(decodeClient(new Uint8Array([99]))).toBeNull()
    expect(decodeClient(new Uint8Array([64]))).toBeNull()
    expect(decodeServer(new Uint8Array([83, 200, 1, 0]))).toBeNull()
    expect(decodeServer(new Uint8Array([76, 1, 1, 2]))).toBeNull()
    expect(decodeServer(new Uint8Array([72, 255, 255]))).toBeNull()
    expect(decodeServer(patched(encodeServer(SERVER[0]!), 13, (v) => v.setUint16(0, 5000, true)))).toBeNull()
    expect(decodeClient(new Uint8Array(MAX_MESSAGE_BYTES + 1).fill(10))).toBeNull()
  })

  test('lo decodificado no comparte memoria con el mensaje recibido', () => {
    const hello = encodeClient(CLIENT[0]!)
    // `Buffer.slice` es una vista, no una copia como en Uint8Array.
    for (const received of [Buffer.from(hello), hello.slice()]) {
      const message = decodeClient(received)
      if (message?.type !== 'Hello') throw new Error('no decodificó')
      received.fill(0xff)
      expect([...message.token]).toEqual([...token])
      expect(message.name).toBe('Ñandú 🐧')
    }
  })

  test('encode avisa si el valor no entra', () => {
    expect(() => encodeClient({ type: 'Chat', text: 'a'.repeat(201) })).toThrow(RangeError)
    expect(() => encodeClient({ type: 'SelectSlot', slot: 30 })).toThrow(RangeError)
    expect(() => encodeClient({ type: 'Input', seq: 1, buttons: 0, yaw: NaN, pitch: 0 })).toThrow(RangeError)
    expect(() => encodeServer({ type: 'BuildRemove', id: -1 })).toThrow(RangeError)
  })
})

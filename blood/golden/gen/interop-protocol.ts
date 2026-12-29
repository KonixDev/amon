/**
 * Casos de `amon.protocol` y `amon.config` sacados del TypeScript: qué bytes da cada mensaje, qué mensaje da
 * cada búfer (`-` = lo rechaza) y cuánto vale cada constante. Semilla fija: dos corridas dan el mismo archivo.
 *
 *   bun blood/golden/gen/interop-protocol.ts
 */
import * as config from '../../../shared/src/config.ts'
import * as protocol from '../../../shared/src/protocol/index.ts'
import type { ClientMessage, ServerMessage, Vec3 } from '../../../shared/src/protocol/index.ts'

const {
  ActionCode, ActionKind, ChatKind, ClaimState, EntityKind, HitZone, ImpactKind, ItemId, PieceKind, RejectCode, Side,
  Tier, UseAction, decodeClient, decodeServer, encodeClient, encodeServer,
} = protocol

let state = 20260805
function random(n: number): number {
  state = (Math.imul(state, 1103515245) + 12345) >>> 0
  return Math.floor((state / 4294967296) * n)
}
const real = (low: number, high: number): number => low + ((random(65536) * 65536 + random(65536)) / 4294967296) * (high - low)
function pick<T>(values: readonly T[]): T {
  return values[random(values.length)]!
}

// Formato de golden.blood.
function hex(bytes: Uint8Array): string {
  let out = ''
  for (const b of bytes) out += b.toString(16).padStart(2, '0')
  return out
}
function float(v: number): string {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setFloat64(0, v)
  return `x${hex(bytes)}`
}
const text = (v: string): string => `s${hex(new TextEncoder().encode(v))}`

/** Un tipo de campo: cómo se escribe en el caso, un valor común y uno raro (puede entrar o no: lo dice TypeScript). */
interface Kind<T> { token(v: T): string; usual(): T; odd(): T }
/** Cualquiera, sin saber de qué tipo es su valor. */
interface AnyKind { token(v: never): string; usual(): unknown; odd(): unknown }
type Fields = Readonly<Record<string, AnyKind>>

const int = (usual: () => number, odd: () => number): Kind<number> => ({ token: String, usual, odd })
const upTo = (max: number): Kind<number> => int(() => random(max + 1), () => pick([0, 1, max - 1, max]))
const u8 = upTo(255)
const u16 = upTo(65535)
const u32 = upTo(4294967295)
const one = (values: readonly number[], max = 255): Kind<number> => int(() => pick(values), () => random(max + 1))
const enumerated = (values: Readonly<Record<string, number>>): Kind<number> => one(Object.values(values))
const below = (max: number): Kind<number> => int(() => random(max), () => pick([max - 1, max, 255]))
const bits = (mask: number, max: number): Kind<number> => int(() => random(mask + 1), () => pick([mask, mask + 1, max]))
const bool: Kind<boolean> = { token: (v) => (v ? '1' : '0'), usual: () => random(2) === 1, odd: () => true }

const NOT_FINITE = [NaN, Infinity, -Infinity]
const float32: Kind<number> = {
  token: float,
  usual: () => real(-4096, 4096),
  odd: () => pick([...NOT_FINITE, -0, 1e-320, 1e-40, 3.4028235e38, 3.4028235677973366e38, -1e39, 16777217, 0.1]),
}
const f64: Kind<number> = { token: float, usual: () => real(0, 1e9), odd: () => pick([...NOT_FINITE, -0, 5e-324, 1.7976931348623157e308, -0.1]) }
const pitch: Kind<number> = { token: float, usual: () => real(-1.57, 1.57), odd: () => pick([NaN, 1.5708, -1.5708, 1.57080001, -1.6, Math.PI / 2]) }
const dayTime: Kind<number> = { token: float, usual: () => real(0, 1), odd: () => pick([NaN, 0, -0, 1, 1.0000001, -1e-9, 1e-50]) }
const centimetres: Kind<number> = {
  token: float,
  usual: () => real(-4096, 4096),
  odd: () => pick([
    ...NOT_FINITE, 0.005, -0.005, 0.015, 1.005, -1.005, 0.0049999999999999994, 1.115, -0.0, 21474836.47, 21474836.474, 21474836.475,
    -21474836.48, -21474836.484, -21474836.486, random(400000) / 200, -random(400000) / 200,
  ]),
}
const yaw16: Kind<number> = {
  token: float,
  usual: () => real(-7, 7),
  odd: () => pick([
    ...NOT_FINITE, -0, Math.PI * 2, -Math.PI * 2, 6.283185, -1e-9, 1e6, -1e6, 4.4e11, 4.5e15, -1e18, 1e300, 1.7976931348623157e308,
    ((random(65536) + 0.5) / 65536) * Math.PI * 2, -((random(65536) + 0.5) / 65536) * Math.PI * 2, 0.49999999999999994 / 65536 * Math.PI * 2,
  ]),
}
const pitch16: Kind<number> = {
  token: float,
  usual: () => real(-1.57, 1.57),
  odd: () => pick([
    ...NOT_FINITE, Math.PI / 2, -Math.PI / 2, Math.PI / 2 + 9e-7, -Math.PI / 2 - 9e-7, Math.PI / 2 + 1.1e-6, -0, -1e-5,
    ((random(65535) - 32767.5) / 32767) * (Math.PI / 2),
  ]),
}
const threeFloats = (v: Vec3): string => `${float(v.x)} ${float(v.y)} ${float(v.z)}`
const vec3: Kind<Vec3> = {
  token: threeFloats,
  usual: () => ({ x: real(-4096, 4096), y: real(-50, 300), z: real(-4096, 4096) }),
  odd: () => ({ x: float32.odd(), y: 0, z: pick([0, float32.odd()]) }),
}
const unit3: Kind<Vec3> = {
  token: threeFloats,
  usual() {
    const angle = real(0, 6.28)
    const y = real(-1, 1)
    const flat = Math.sqrt(1 - y * y)
    return { x: Math.fround(Math.cos(angle) * flat), y: Math.fround(y), z: Math.fround(Math.sin(angle) * flat) }
  },
  odd: () => ({ x: 0, y: pick([0, NaN, 1.0004, 1.0006, 0.9996, 0.9994, Infinity, -1]), z: pick([0, 0, 0.6]) }),
}
const PIECES = ['a', 'b', 'Z', ' ', '<', 'ñ', 'Ñ', '¿', '€', '漢', '\u{feff}', '\0', '🐧', '\u{10ffff}', '\u{ffff}'] as const
const str = (max: number): Kind<string> => {
  const upToLength = (length: number): string => {
    const plain = random(2) === 0
    let out = ''
    while (out.length < length) out += plain ? 'x' : pick(PIECES)
    return out
  }
  return { token: text, usual: () => upToLength(random(Math.min(max, 16))), odd: () => upToLength(pick([0, max - 1, max, max + 1])) }
}
const bytes = (size: number): Kind<Uint8Array> => {
  const some = (length: number): Uint8Array => Uint8Array.from({ length }, () => random(256))
  return { token: (v) => `b${hex(v)}`, usual: () => some(size), odd: () => some(pick([0, size - 1, size + 1])) }
}

function tokens(fields: Fields, value: unknown): string {
  const of = value as Record<string, never>
  return Object.entries(fields).map(([key, kind]) => kind.token(of[key]!)).join(' ')
}
/** Todos los campos comunes, y con `odd` uno al azar raro. */
function fill(fields: Fields, odd: boolean): Record<string, unknown> {
  const names = Object.keys(fields)
  const strange = odd ? pick(names) : ''
  return Object.fromEntries(names.map((name) => [name, name === strange ? fields[name]!.odd() : fields[name]!.usual()]))
}
const list = (fields: Fields, lengths: readonly number[], oddLengths: readonly number[]): Kind<object[]> => {
  const some = (length: number, odd: boolean): object[] => {
    const strange = odd ? random(length) : -1
    return Array.from({ length }, (_, i) => fill(fields, i === strange))
  }
  return {
    token: (v) => [v.length, ...v.map((item) => tokens(fields, item))].join(' '),
    usual: () => some(pick(lengths), false),
    odd: () => (oddLengths.length > 0 && random(8) === 0 ? some(pick(oddLengths), false) : some(pick(lengths.filter((n) => n > 0)), true)),
  }
}

const item = enumerated(ItemId)
const piece = enumerated(PieceKind)
const tier = enumerated(Tier)
const side = enumerated(Side)
const slot = below(protocol.INVENTORY_SLOTS)
const flags = bits(protocol.PLAYER_FLAGS_MASK, 255)
const pieceState = bits(protocol.PIECE_STATE_MASK, 255)
const containerSlot = below(protocol.MAX_CONTAINER_SLOTS)
const anySlot = int(() => pick([containerSlot.usual(), protocol.ANY_SLOT]), () => pick([47, 48, 254, 255]))
const self: Fields = { pos: vec3, vel: vec3, flags, hp: u8, hunger: u8, thirst: u8 }
const inventorySlot: Fields = { item, count: u16, extra: u16 }
const itemOnly: Kind<number[]> = {
  token: (v) => [v.length, ...v].join(' '),
  usual: () => Array.from({ length: random(20) }, () => item.usual()),
  odd: () => (random(4) === 0 ? Array.from({ length: pick([255, 256]) }, () => 1) : [1, 48, 3]),
}

/** Los campos en el orden de `messages.ts`, que es también el de `messages.blood`. */
const CLIENT: Readonly<Record<ClientMessage['type'], Fields>> = {
  Hello: { protocol: u16, worldgen: u16, name: str(protocol.MAX_NAME), token: bytes(32), password: str(protocol.MAX_PASSWORD) },
  Input: { seq: u32, buttons: bits(protocol.BUTTONS_MASK, 65535), yaw: float32, pitch },
  Fire: { shotId: u32, origin: vec3, dir: unit3, time: u32 },
  Swing: { yaw: float32, pitch, time: u32 },
  Reload: {},
  SelectSlot: { slot },
  MoveItem: { from: slot, to: slot, count: u16 },
  Build: { piece, targetId: u32, socket: u8, pos: vec3, yaw: float32 },
  Interact: { entityId: u32 },
  Chat: { text: str(protocol.MAX_CHAT) },
  Respawn: {},
  Ping: { clientTime: f64 },
  UseItem: { slot },
  Craft: { item, count: int(() => 1 + random(protocol.MAX_CRAFT_COUNT), () => pick([0, 1, 20, 21])) },
  CancelCraft: { index: below(protocol.MAX_CRAFT_JOBS) },
  Upgrade: { pieceId: u32, tier },
  Repair: { pieceId: u32 },
  Demolish: { pieceId: u32 },
  Use: { pieceId: u32, action: enumerated(UseAction), code: str(protocol.CODE_LENGTH) },
  CloseContainer: {},
  Transfer: { fromSide: side, from: containerSlot, toSide: side, to: anySlot, count: u16 },
  Learn: { item },
  DropItem: { slot, count: u16 },
  RespawnAt: { pieceId: u32 },
}
const SERVER: Readonly<Record<ServerMessage['type'], Fields>> = {
  Welcome: {
    protocol: u16, worldgen: u16, playerId: u32, seed: u32, size: one(config.WORLD_SIZES, 65535), time: u32, dayTime,
    dayLengthSec: u32, serverName: str(64), pos: vec3, yaw: float32,
  },
  Reject: { code: enumerated(RejectCode), detail: str(200) },
  Snapshot: {
    time: u32, ackSeq: u32, self: { token: (v) => tokens(self, v), usual: () => fill(self, false), odd: () => fill(self, true) },
    players: list({ id: u32, x: centimetres, y: centimetres, z: centimetres, yaw: yaw16, pitch: pitch16, flags, item }, [0, 1, 1, 2], []),
  },
  EntityEnter: { id: u32, kind: enumerated(EntityKind), name: str(protocol.MAX_NAME), pos: vec3, vel: vec3, item },
  EntityLeave: { id: u32 },
  BuildAdd: {
    pieces: list({ id: u32, piece, tier, pos: vec3, yaw: float32, hp: u16, owner: u32, state: pieceState }, [0, 1, 2], []),
  },
  BuildUpdate: { id: u32, hp: u16, tier, state: pieceState },
  BuildRemove: { id: u32 },
  ResourceState: { resources: list({ resourceId: u32, hp: u8 }, [0, 1, 5, 9], []) },
  Inventory: { slots: list(inventorySlot, [protocol.INVENTORY_SLOTS], [0, 29, 31]), selected: slot },
  ShotFx: { shooterId: u32, item, origin: vec3, dir: unit3 },
  ImpactFx: { kind: enumerated(ImpactKind), pos: vec3 },
  HitConfirm: { zone: enumerated(HitZone), damage: u8, killed: bool },
  Hurt: { damage: u8, fromYaw: float32 },
  Death: { killerId: u32, killerName: str(protocol.MAX_NAME), item, distance: float32 },
  KillFeed: { killer: str(protocol.MAX_NAME), victim: str(protocol.MAX_NAME), item },
  ChatMsg: { from: str(protocol.MAX_NAME), text: str(protocol.MAX_CHAT), kind: enumerated(ChatKind) },
  ActionResult: { action: enumerated(ActionKind), code: enumerated(ActionCode) },
  Pong: { clientTime: f64, time: u32 },
  Gathered: { item, count: u16 },
  DayTime: { dayTime },
  Container: { pieceId: u32, piece, on: bool, slots: list(inventorySlot, [0, 1, 6], [48, 49]) },
  ContainerClosed: {},
  CraftQueue: { jobs: list({ item, count: u8, leftMs: u32, totalMs: u32 }, [0, 1, 3], [8, 9]) },
  Blueprints: { items: itemOnly },
  Claim: { state: enumerated(ClaimState), upkeepSec: u32 },
  Beds: { beds: list({ pieceId: u32, pos: vec3, readyInMs: u32 }, [0, 1, 3], [8, 9]) },
}

const ENCODE_CASES = 60
const DECODE_CASES = 40
const BROKEN_CASES = 110

/** Los rotos: cortado, con bytes de más, pisado al azar o pisado con lo que más duele. */
function broken(source: Uint8Array): Uint8Array {
  const way = random(5)
  if (way === 0) return source.slice(0, random(source.length))
  if (way === 1) return new Uint8Array([...source, ...Array.from({ length: 1 + random(3) }, () => random(256))])
  const out = source.slice()
  if (out.length === 1) return new Uint8Array([source[0]!, random(256), random(256)])
  const at = 1 + random(out.length - 1)
  if (way === 2) out[at] = random(256)
  else {
    // NaN e infinito en f32 y f64, el mayor u16, UTF-8 que no cierra, sustitutos y formas largas.
    const poison = pick([[0, 0, 0xc0, 0x7f], [0, 0, 0x80, 0xff], [0xf0, 0x7f], [0xff, 0xff], [0xc3, 0x28], [0xed, 0xa0, 0x80], [0xc0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0x80]])
    out.set(poison.slice(0, out.length - at), at)
  }
  return out
}

const lines = new Set<string>()

function channel<M extends { type: string }>(
  side: 'client' | 'server', table: Readonly<Record<string, Fields>>, schema: Readonly<Record<string, { id: number }>>,
  encode: (m: M) => Uint8Array, decode: (data: Uint8Array) => M | null,
): void {
  const spell = (m: M): string => `${schema[m.type]!.id} ${tokens(table[m.type]!, m)}`.trim()
  const tryEncode = (m: M): Uint8Array | null => {
    try {
      return encode(m)
    } catch (error) {
      if (error instanceof RangeError) return null
      throw error
    }
  }
  const decodeCase = (data: Uint8Array): void => {
    const message = decode(data)
    // El test de Blood vuelve a codificar lo leído y espera estos mismos bytes: acá tiene que valer también.
    if (message && hex(encode(message)) !== hex(data)) throw new Error(`${message.type} no vuelve igual: ${hex(data)}`)
    lines.add(`decode_${side} b${hex(data)} = ${message ? spell(message) : '-'}`)
  }
  for (const [type, fields] of Object.entries(table)) {
    if (!schema[type]) throw new Error(`${type} no está en messages.ts`)
    const build = (odd: boolean): M => ({ type, ...fill(fields, odd) }) as unknown as M
    const empty = Object.keys(fields).length === 0
    for (let i = 0; i < (empty ? 1 : ENCODE_CASES); i++) {
      const message = build(i % 2 === 1)
      const data = tryEncode(message)
      lines.add(`encode_${side} ${spell(message)} = ${data ? `b${hex(data)}` : '-'}`)
    }
    for (let i = 0; i < (empty ? 1 : DECODE_CASES); i++) {
      const data = tryEncode(build(i % 2 === 1))
      if (data) decodeCase(data)
    }
    for (let i = 0; i < BROKEN_CASES; i++) decodeCase(broken(encode(build(false))))
  }
  if (Object.keys(table).length !== Object.keys(schema).length) throw new Error(`faltan mensajes de ${side}`)
  for (let id = 0; id < 256; id++) decodeCase(new Uint8Array([id]))
  decodeCase(new Uint8Array(0))
}
channel<ClientMessage>('client', CLIENT, protocol.CLIENT_MESSAGES, encodeClient, decodeClient)
channel<ServerMessage>('server', SERVER, protocol.SERVER_MESSAGES, encodeServer, decodeServer)

/** `StoneHatchet` → `STONE_HATCHET`, `Pistol9mm` → `PISTOL_9MM`, `Workbench1` → `WORKBENCH1`. */
const constant = (name: string): string =>
  name.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/([a-z])(\d+mm|\d{2,})/g, '$1_$2').toUpperCase()

function constants(namespace: string, module: object): string[] {
  const out: string[] = []
  const add = (name: string, value: string): void => { out.push(`${namespace}.${name} = ${value}`) }
  for (const [name, value] of Object.entries(module)) {
    if (typeof value === 'number') add(name, String(value))
    else if (typeof value === 'string') add(name, text(value))
    else if (Array.isArray(value)) add(name, [value.length, ...value].join(' '))
    else if (typeof value === 'object' && !name.endsWith('_MESSAGES')) {
      for (const [key, number] of Object.entries(value as object)) add(`${name}.${constant(key)}`, String(number))
    }
  }
  return out.sort()
}

const all = [
  '# Lo escribe golden/gen/interop-protocol.ts: no se edita a mano.',
  ...constants('amon.config', config), ...constants('amon.protocol', protocol), ...lines,
]
const output = `${all.join('\n')}\n`
await Bun.write(new URL('../casos/interop-protocol.txt', import.meta.url), output)
console.log(`${all.length - 1} casos, ${(output.length / 1024).toFixed(0)} KB`)

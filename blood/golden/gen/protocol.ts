/** Casos de `amon.protocol`: qué bytes da cada mensaje y qué mensaje da cada búfer, sobre todo los rotos. */
import {
  ActionCode, ActionKind, ChatKind, ClaimState, EntityKind, HitZone, ImpactKind, ItemId, PieceKind, RejectCode, Side,
  Tier, UseAction, decodeClient, decodeServer, encodeClient, encodeServer,
} from '../../../shared/src/protocol/index.ts'
import type { ClientMessage, ServerMessage, Vec3 } from '../../../shared/src/protocol/index.ts'
import { Cases, Rand, b, bytes, f, list, n, none, s } from './formato.ts'

const rand = new Rand(64021)

/** Un campo: cómo se escribe en el caso, valores que entran y valores que no (o que están justo en el límite). */
interface Kind<T> { write(v: T): string; good(): T; edge: readonly T[] }
interface AnyKind { write(v: never): string; good(): unknown; edge: readonly unknown[] }
const kind = <T>(write: (v: T) => string, good: () => T, edge: readonly T[]): Kind<T> => ({ write, good, edge })
type Fields = readonly (readonly [string, AnyKind])[]

const F32_MAX = 3.4028234663852886e38
const u8 = kind(n, () => rand.int(0, 255), [0, 255])
const u16 = kind(n, () => rand.int(0, 65535), [0, 1, 256, 65535])
const u32 = kind(n, () => rand.int(0, 4294967295), [0, 1, 65536, 2147483648, 4294967295])
const real = kind(f, () => rand.pick([rand.between(-4096, 4096), Math.fround(rand.between(-7, 7)), rand.int(-50, 50)]), [
  0, -0, 0.1, F32_MAX, -F32_MAX, 3.4028235677973362e38, 3.4028235677973366e38, 1e39, 1e-46, -1e-45, Infinity, -Infinity, NaN,
])
const f64 = kind(f, () => rand.between(0, 1e9), [0, -0, 1e308, 5e-324, Infinity, -Infinity, NaN])
const bool = kind(b, () => rand.chance(0.5), [true, false])
const vec3 = kind((v: Vec3) => [f(v.x), f(v.y), f(v.z)].join(' '), () => ({ x: real.good(), y: real.good(), z: real.good() }), [
  { x: NaN, y: 0, z: 0 }, { x: 0, y: Infinity, z: 0 }, { x: 0, y: 0, z: 1e39 }, { x: -0, y: 0.3, z: -F32_MAX },
])
function unitVector(length = 1): Vec3 {
  const [x, y, z] = [rand.between(-1, 1), rand.between(-1, 1), rand.between(-1, 1)]
  const k = length / Math.sqrt(x * x + y * y + z * z)
  return { x: x * k, y: y * k, z: z * k }
}
const unit3 = kind(vec3.write, () => unitVector(), [
  { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }, { x: NaN, y: 0, z: 1 }, { x: 1, y: 1, z: 0 },
  ...[1.00049, 1.0005, 0.99951, 0.9994, 1.0001].map((v) => ({ x: v, y: 0, z: 0 })), unitVector(1.0004), unitVector(1.0006),
])
/** Un enumerado: los que existen entran; los números de al lado, no. */
function oneOf(values: Readonly<Record<string, number>>): Kind<number> {
  const all = Object.values(values)
  const near = [...new Set(all.flatMap((v) => [v - 1, v, v + 1]))].filter((v) => v >= 0 && v <= 255)
  return kind(n, () => rand.pick(all), [...near, 128, 255])
}
const item = oneOf(ItemId)
const below = (limit: number, extra: readonly number[] = []): Kind<number> => kind(n, () => rand.int(0, limit - 1), [0, limit - 1, limit, 255, ...extra])
const slot = below(30)
const flags = kind(n, () => rand.int(0, 63), [0, 63, 64, 128, 255])
const pitch = kind(f, () => rand.between(-1.57, 1.57), [0, 1.5708, 1.57080001, 1.5708001, 1.5707, -1.5708, -1.6, 1.57079, NaN, -Infinity])
const day = kind(f, () => rand.next(), [0, 1, -0, -1e-9, 1.0000000001, 1.1, 0.5, NaN])
const ABC = ['a', 'Z', '9', ' ', 'ñ', 'á', '€', '日', '😀', '\u{10ffff}', '\0', '\ufeff', '\u0301', '"', '<']
/** Texto de `units` unidades UTF-16 justas. */
function textOf(units: number, from: readonly string[] = ABC): string {
  let out = ''
  while (out.length < units) {
    const next = rand.pick(from)
    if (out.length + next.length <= units) out += next
    else if (from.every((c) => c.length > 1)) break
  }
  return out
}
const text = (max: number): Kind<string> => kind(s, () => textOf(rand.int(0, max)), [
  '', 'a'.repeat(max), 'a'.repeat(max + 1), '€'.repeat(max), '€'.repeat(max + 1), textOf(max, ['😀']), `${textOf(max, ['😀'])}😀`,
  '\ufeffhola'.slice(0, max), 'ñ'.repeat(max), `${'€'.repeat(max - 1)}😀`,
])
const token = kind(bytes, () => Uint8Array.from({ length: 32 }, () => rand.int(0, 255)), [0, 31, 33].map((length) => new Uint8Array(length).fill(7)))
// Lo que se cuantiza: medios centímetros, vueltas enteras y el signo.
const centimetres = kind(f, () => rand.between(-4096, 4096), [
  0, -0, 0.005, -0.005, 0.015, -0.015, 0.0049, 1.005, -1.005, 21474836.47, 21474836.474, 21474836.48, -21474836.48, -21474836.484, -21474836.49, NaN, Infinity,
])
const TAU = Math.PI * 2
const yaw16 = kind(f, () => rand.between(-7, 7), [
  0, -0, Math.PI, -Math.PI, TAU, -TAU, TAU / 131072, -TAU / 131072, (TAU * 65535.5) / 65536, (TAU * 65535.4) / 65536, 100, -100, 1e6, -1e6, 1e10, -1e10,
  1e15, -1e15, 1e20, F32_MAX, NaN, Infinity,
])
const pitch16 = kind(f, () => rand.between(-1.57, 1.57), [
  0, -0, Math.PI / 2, -Math.PI / 2, Math.PI / 2 + 9e-7, -Math.PI / 2 - 9e-7, Math.PI / 2 + 2e-6, -1.6, Math.PI / 65534, -Math.PI / 65534, NaN,
])

function object(fields: Fields): Kind<Record<string, unknown>> {
  const good = (): Record<string, unknown> => Object.fromEntries(fields.map(([key, k]) => [key, k.good()]))
  return {
    write: (v) => fields.map(([key, k]) => k.write(v[key] as never)).join(' '),
    good,
    // De a uno: el resto del mensaje es bueno.
    get edge() { return fields.flatMap(([key, k]) => k.edge.map((bad) => ({ ...good(), [key]: bad }))) },
  }
}
function listOf<T>(of: Kind<T>, max: number, sizes: readonly number[] = [0, 1, max, max + 1]): Kind<T[]> {
  const many = (length: number): T[] => Array.from({ length }, () => of.good())
  return {
    write: (v) => list(v, of.write), good: () => many(rand.int(0, Math.min(max, 4))),
    get edge() { return [...sizes.map(many), ...of.edge.map((bad) => [of.good(), bad])] },
  }
}

const inventorySlot = object([['item', item], ['count', u16], ['extra', u16]])
const inventory: Kind<Record<string, unknown>[]> = {
  write: (v) => list(v, inventorySlot.write), good: () => Array.from({ length: 30 }, () => inventorySlot.good()),
  get edge() { return [0, 29, 31].map((length) => Array.from({ length }, () => inventorySlot.good())) },
}
const player = object([
  ['id', u32], ['x', centimetres], ['y', centimetres], ['z', centimetres], ['yaw', yaw16], ['pitch', pitch16], ['flags', flags], ['item', item],
])
const self = object([['pos', vec3], ['vel', vec3], ['flags', flags], ['hp', u8], ['hunger', u8], ['thirst', u8]])
const piece = object([
  ['id', u32], ['piece', oneOf(PieceKind)], ['tier', oneOf(Tier)], ['pos', vec3], ['yaw', real], ['hp', u16], ['owner', u32],
  ['state', below(16)],
])

const CLIENT: Readonly<Record<string, Fields>> = {
  Hello: [['protocol', u16], ['worldgen', u16], ['name', text(24)], ['token', token], ['password', text(64)]],
  Input: [['seq', u32], ['buttons', kind(n, () => rand.int(0, 255), [0, 255, 256, 65535, 511])], ['yaw', real], ['pitch', pitch]],
  Fire: [['shotId', u32], ['origin', vec3], ['dir', unit3], ['time', u32]],
  Swing: [['yaw', real], ['pitch', pitch], ['time', u32]],
  Reload: [],
  SelectSlot: [['slot', slot]],
  MoveItem: [['from', slot], ['to', slot], ['count', u16]],
  Build: [['piece', oneOf(PieceKind)], ['targetId', u32], ['socket', u8], ['pos', vec3], ['yaw', real]],
  Interact: [['entityId', u32]],
  Chat: [['text', text(200)]],
  Respawn: [],
  Ping: [['clientTime', f64]],
  UseItem: [['slot', slot]],
  Craft: [['item', item], ['count', kind(n, () => rand.int(1, 20), [0, 1, 20, 21, 255])]],
  CancelCraft: [['index', below(8)]],
  Upgrade: [['pieceId', u32], ['tier', oneOf(Tier)]],
  Repair: [['pieceId', u32]],
  Demolish: [['pieceId', u32]],
  Use: [['pieceId', u32], ['action', oneOf(UseAction)], ['code', text(4)]],
  CloseContainer: [],
  Transfer: [['fromSide', oneOf(Side)], ['from', below(48)], ['toSide', oneOf(Side)], ['to', below(48, [254])], ['count', u16]],
  Learn: [['item', item]],
  DropItem: [['slot', slot], ['count', u16]],
  RespawnAt: [['pieceId', u32]],
}
const SERVER: Readonly<Record<string, Fields>> = {
  Welcome: [
    ['protocol', u16], ['worldgen', u16], ['playerId', u32], ['seed', u32], ['size', kind(n, () => rand.pick([2048, 4096, 8192]), [0, 1024, 2048, 2049, 8192, 16384, 65535])],
    ['time', u32], ['dayTime', day], ['dayLengthSec', u32], ['serverName', text(64)], ['pos', vec3], ['yaw', real],
  ],
  Reject: [['code', oneOf(RejectCode)], ['detail', text(200)]],
  Snapshot: [['time', u32], ['ackSeq', u32], ['self', self], ['players', listOf(player, 250)]],
  EntityEnter: [['id', u32], ['kind', oneOf(EntityKind)], ['name', text(24)], ['pos', vec3], ['vel', vec3], ['item', item]],
  EntityLeave: [['id', u32]],
  BuildAdd: [['pieces', listOf(piece, 1024, [0, 1, 200])]],
  BuildUpdate: [['id', u32], ['hp', u16], ['tier', oneOf(Tier)], ['state', below(16)]],
  BuildRemove: [['id', u32]],
  ResourceState: [['resources', listOf(object([['resourceId', u32], ['hp', u8]]), 1024)]],
  Inventory: [['slots', inventory], ['selected', slot]],
  ShotFx: [['shooterId', u32], ['item', item], ['origin', vec3], ['dir', unit3]],
  ImpactFx: [['kind', oneOf(ImpactKind)], ['pos', vec3]],
  HitConfirm: [['zone', oneOf(HitZone)], ['damage', u8], ['killed', bool]],
  Hurt: [['damage', u8], ['fromYaw', real]],
  Death: [['killerId', u32], ['killerName', text(24)], ['item', item], ['distance', real]],
  KillFeed: [['killer', text(24)], ['victim', text(24)], ['item', item]],
  ChatMsg: [['from', text(24)], ['text', text(200)], ['kind', oneOf(ChatKind)]],
  ActionResult: [['action', oneOf(ActionKind)], ['code', oneOf(ActionCode)]],
  Pong: [['clientTime', f64], ['time', u32]],
  Gathered: [['item', item], ['count', u16]],
  DayTime: [['dayTime', day]],
  Container: [['pieceId', u32], ['piece', oneOf(PieceKind)], ['on', bool], ['slots', listOf(inventorySlot, 48)]],
  ContainerClosed: [],
  CraftQueue: [['jobs', listOf(object([['item', item], ['count', u8], ['leftMs', u32], ['totalMs', u32]]), 8)]],
  Blueprints: [['items', listOf(item, 255)]],
  Claim: [['state', oneOf(ClaimState)], ['upkeepSec', u32]],
  Beds: [['beds', listOf(object([['pieceId', u32], ['pos', vec3], ['readyInMs', u32]]), 8)]],
}

/** Textos con UTF-8 roto, o que decodificado no entra. */
const BAD_UTF8 = ['80', 'c080', 'c3', 'e282', 'eda080', 'edbfbf', 'f4908080', 'f8888080', 'ff', 'e08080', 'f0808080', '61c328', 'f09f9880', 'efbbbf61', 'c2']
  .map((v) => Uint8Array.fromHex(v))

export function build(): Cases {
  const cases = new Cases('protocol', [
    'Un mensaje es: id y sus campos en el orden de messages.blood. encode_*: 1 y los bytes, o 0 si algún valor no entra. decode_*: el mensaje, o - si se rechaza.',
  ])

  function channel<M extends ClientMessage | ServerMessage>(
    who: string, table: Readonly<Record<string, Fields>>, firstId: number, encode: (m: M) => Uint8Array<ArrayBuffer>, decode: (d: Uint8Array) => M | null,
  ): void {
    const names = Object.keys(table)
    const codecs = names.map((name) => object(table[name]!))
    const write = (m: Readonly<Record<string, unknown>>): string => {
      const i = names.indexOf(m['type'] as string)
      return [n(firstId + i), codecs[i]!.write(m as Record<string, unknown>)].filter((v) => v !== '').join(' ')
    }
    const decoded = (data: Uint8Array): void => {
      const m = decode(data)
      cases.add(`decode_${who}`, [bytes(data)], [m === null ? none : write(m as unknown as Record<string, unknown>)])
    }
    /** Codifica, guarda el caso y devuelve los bytes, o `null` si TypeScript lanza. */
    const encoded = (type: string, value: Record<string, unknown>): Uint8Array<ArrayBuffer> | null => {
      const m = { type, ...value }
      let data: Uint8Array<ArrayBuffer> | null = null
      try { data = encode(m as unknown as M) } catch (error) { if (!(error instanceof RangeError)) throw error }
      cases.add(`encode_${who}`, [write(m)], data ? ['1', bytes(data)] : ['0'])
      return data
    }

    names.forEach((type, i) => {
      const codec = codecs[i]!
      const big = (data: Uint8Array): boolean => data.length > 600
      for (let k = 0; k < 6; k++) {
        const value = codec.good()
        const data = encoded(type, value)
        if (!data) throw new Error(`${type}: el mensaje bueno no entró`)
        decoded(data)
        if (who === 'client' && k < 2) cases.add('ClientMessage.id', [write({ type, ...value })], [n(data[0]!)])
        if (k > 0) continue
        // Cortado en cada lugar, con un byte de más y con bytes cambiados.
        for (let cut = 0; cut < data.length; cut += data.length > 90 ? rand.int(1, Math.ceil(data.length / 30)) : 1) decoded(data.slice(0, cut))
        decoded(Uint8Array.from([...data, 0]))
      }
      // Un valor que `encode` no deja salir puede llegar igual por red: cada byte, justo en los topes y al lado.
      const short = encode({ type, ...codec.good() } as unknown as M)
      if (short.length <= 14) {
        for (let at = 1; at < short.length; at++) for (const value of [0, 1, 7, 8, 16, 20, 21, 29, 30, 47, 48, 64, 128, 254, 255]) decoded(short.with(at, value))
      }
      for (const value of codec.edge) {
        const data = encoded(type, value)
        if (data) decoded(data)
      }
      for (let k = 0; k < 45; k++) {
        const data = encode({ type, ...codec.good() } as unknown as M)
        if (big(data) || data.length < 2) continue
        for (let j = rand.int(1, 2); j > 0; j--) data[rand.int(1, data.length - 1)] = rand.pick([0, 1, 127, 128, 254, 255, rand.int(0, 255)])
        decoded(data)
      }
    })
    for (const id of [0, firstId - 1, firstId + names.length, 63, 200, 255]) if (id >= 0) decoded(Uint8Array.of(id, 0, 0, 0, 0))
    decoded(new Uint8Array(0))
    for (let k = 0; k < 60; k++) decoded(Uint8Array.from({ length: rand.int(1, 40) }, (_, i) => (i === 0 ? firstId + rand.int(0, names.length - 1) : rand.int(0, 255))))
  }
  channel<ClientMessage>('client', CLIENT, 1, encodeClient, decodeClient)
  channel<ServerMessage>('server', SERVER, 64, encodeServer, decodeServer)

  const raw = (id: number, size: number, data: Uint8Array, rest: readonly number[] = []): Uint8Array => Uint8Array.from([id, size & 255, size >> 8, ...data, ...rest])
  const chat = (data: Uint8Array): void => {
    const m = decodeClient(data)
    cases.add('decode_client', [bytes(data)], [m?.type === 'Chat' ? `10 ${s(m.text)}` : none])
  }
  for (const bad of BAD_UTF8) {
    chat(raw(10, bad.length, bad))
    chat(raw(10, bad.length + 2, Uint8Array.from([97, ...bad, 98])))
    // El largo miente: de más y de menos.
    chat(raw(10, bad.length + 1, bad))
    chat(raw(10, bad.length - 1, bad))
  }
  // Una dirección que por red llega justo adentro o justo afuera de la tolerancia.
  for (const [type, id, before, after] of [['client', 3, 16, 4], ['server', 74, 17, 0]] as const) for (const x of [1.00049, 1.0005, 1.00051, 0.99951, 0.9995, 0.99949]) {
    const data = new Uint8Array(1 + before + 12 + after)
    data[0] = id
    new DataView(data.buffer).setFloat32(1 + before, x, true)
    const m = type === 'client' ? decodeClient(data) : decodeServer(data)
    const dir = [f(Math.fround(x)), f(0), f(0)]
    const zero = [f(0), f(0), f(0)]
    cases.add(`decode_${type}`, [bytes(data)], m === null ? [none] : type === 'client' ? ['3 0', ...zero, ...dir, '0'] : ['74 0 0', ...zero, ...dir])
  }
  // En el tope justo de bytes y de unidades.
  for (const units of [199, 200, 201]) chat(raw(10, units * 3, new Uint8Array(units * 3).map((_, i) => [0xe2, 0x82, 0xac][i % 3]!)))
  for (const size of [600, 601, 65535]) chat(raw(10, size, new Uint8Array(size === 65535 ? 0 : size).fill(97)))
  // Un mensaje de cliente no pasa de 4096 bytes; las listas no pasan de su tope aunque el largo diga otra cosa.
  chat(new Uint8Array(4096).fill(10))
  chat(new Uint8Array(4097).fill(10))
  for (const [id, max] of [[69, 1024], [72, 1024], [87, 8], [88, 255], [90, 8]] as const) {
    for (const count of [1, max + 1, 65535]) {
      const data = raw(id, count, new Uint8Array(0))
      if (decodeServer(data) !== null) throw new Error('una lista sin sus elementos no puede entrar')
      cases.add('decode_server', [bytes(data)], [none])
    }
  }

  for (const v of ['', 'a', 'ñandú', '€', '日本', '😀', '😀a😀', '\u{10ffff}', '\u{ffff}', '\u{10000}', '\0', '\ufeff', 'e\u0301', ...Array.from({ length: 40 }, () => textOf(rand.int(1, 40)))]) {
    cases.add('utf16_len', [s(v)], [n(v.length)])
  }
  return cases
}

/**
 * Desgaste pintado sobre los mapas de un arma, según su forma: el uso gasta los filos que sobresalen y ensucia lo hundido.
 * Se recorre la malla en el espacio de la textura; el ruido sale del punto en metros, así no se cortan las costuras.
 */
import { join } from 'node:path'
import sharp from 'sharp'
import type { Skinned } from './convert.ts'

export interface Texel {
  /** Metros, en los ejes del arma. */
  x: number
  y: number
  z: number
  /** 1 sobre un filo que sobresale, 0 lejos. */
  edge: number
  /** De 0 a 1: cuánta luz llega según el autor. */
  open: number
}
/** Color, rugosidad y metal, de 0 a 1. La oclusión queda como está. */
export interface Paint { color: [number, number, number]; rough: number; metal: number }
export type Painter = (at: Texel, was: Paint) => Paint

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const mix = (a: number, b: number, k: number): number => a + (b - a) * k
export const clamp = (x: number): number => Math.min(1, Math.max(0, x))
export const step = (from: number, to: number, x: number): number => { const k = clamp((x - from) / (to - from)); return k * k * (3 - 2 * k) }
export const blend = (a: Paint['color'], b: readonly [number, number, number], k: number): Paint['color'] => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)]

/** Ruido de 0 a 1 con manchas del tamaño de una unidad. */
export function noise(x: number, y: number, z: number): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z)
  const u = step(0, 1, x - X), v = step(0, 1, y - Y), w = step(0, 1, z - Z)
  const row = (dy: number, dz: number): number => mix(hash(X, Y + dy, Z + dz), hash(X + 1, Y + dy, Z + dz), u)
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w)
}
export const rough = (x: number, y: number, z: number): number => noise(x, y, z) * 0.55 + noise(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.3 + noise(x * 4.3, y * 4.3 + 3, z * 4.3) * 0.15

/** Hasta dónde llega el roce desde un filo. */
const REACH = 0.0028
/** Desde qué ángulo entre dos caras cuenta como filo. */
const SHARP = Math.cos(28 / 57.2958)

/** Qué lados de cada triángulo son filos que sobresalen. */
function ridges({ position, index }: Skinned): Uint8Array {
  const ids = new Map<string, number>(), id = new Int32Array(position.length / 3)
  for (let i = 0; i < id.length; i++) {
    const key = `${Math.round((position[i * 3] ?? 0) * 2e4)},${Math.round((position[i * 3 + 1] ?? 0) * 2e4)},${Math.round((position[i * 3 + 2] ?? 0) * 2e4)}`
    id[i] = ids.get(key) ?? (ids.set(key, ids.size), ids.size - 1)
  }
  const P = (i: number, k: number): number => position[(index[i] ?? 0) * 3 + k] ?? 0
  const count = index.length / 3, normal = new Float64Array(index.length), center = new Float64Array(index.length)
  const sides = new Map<string, number>(), out = new Uint8Array(index.length)
  for (let t = 0; t < count; t++) {
    const a = [0, 1, 2].map((k) => P(t * 3 + 1, k) - P(t * 3, k)), b = [0, 1, 2].map((k) => P(t * 3 + 2, k) - P(t * 3, k))
    const n = [0, 1, 2].map((k) => (a[(k + 1) % 3] ?? 0) * (b[(k + 2) % 3] ?? 0) - (a[(k + 2) % 3] ?? 0) * (b[(k + 1) % 3] ?? 0))
    const size = Math.hypot(...n) || 1
    for (let k = 0; k < 3; k++) { normal[t * 3 + k] = (n[k] ?? 0) / size; center[t * 3 + k] = (P(t * 3, k) + P(t * 3 + 1, k) + P(t * 3 + 2, k)) / 3 }
    for (let k = 0; k < 3; k++) {
      const p = id[index[t * 3 + k] ?? 0] ?? 0, q = id[index[t * 3 + (k + 1) % 3] ?? 0] ?? 0, key = p < q ? `${p},${q}` : `${q},${p}`
      const other = sides.get(key)
      if (other === undefined) { sides.set(key, t * 3 + k); continue }
      const o = Math.floor(other / 3)
      let facing = 0, over = 0
      for (let j = 0; j < 3; j++) { facing += (normal[t * 3 + j] ?? 0) * (normal[o * 3 + j] ?? 0); over += ((center[o * 3 + j] ?? 0) - (center[t * 3 + j] ?? 0)) * (normal[t * 3 + j] ?? 0) }
      if (facing < SHARP && over < 0) { out[t * 3 + k] = 1; out[other] = 1 }
    }
  }
  return out
}

/** Reescribe `gun.color.png` y `gun.orm.png` de `dir`. `of` dice con qué se pinta cada parte de la textura (de 0 a 1). */
export async function wearDown(mesh: Skinned, dir: string, of: (u: number, v: number) => Painter | null): Promise<void> {
  const read = async (kind: string): Promise<{ data: Buffer; size: number }> => {
    const { data, info } = await sharp(join(dir, `gun.${kind}.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    return { data, size: info.width }
  }
  const [color, orm] = await Promise.all([read('color'), read('orm')]), size = color.size
  if (orm.size !== size) throw new Error('Mapas de distinto tamaño')
  const source = { color: Buffer.from(color.data), orm: Buffer.from(orm.data) }
  const ridge = ridges(mesh), done = new Uint8Array(size * size)
  for (let t = 0; t < mesh.index.length; t += 3) {
    const v = [0, 1, 2].map((k) => {
      const i = mesh.index[t + k] ?? 0
      return { u: (mesh.uv[i * 2] ?? 0) * size - 0.5, v: (mesh.uv[i * 2 + 1] ?? 0) * size - 0.5, x: mesh.position[i * 3] ?? 0, y: mesh.position[i * 3 + 1] ?? 0, z: mesh.position[i * 3 + 2] ?? 0 }
    })
    const [a, b, c] = v
    if (!a || !b || !c) continue
    const area = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v)
    if (Math.abs(area) < 1e-9) continue
    const painter = of((a.u + b.u + c.u) / 3 / size, (a.v + b.v + c.v) / 3 / size)
    if (!painter) continue
    // Alto del triángulo sobre cada lado, en metros: la coordenada baricéntrica por el alto es la distancia al lado.
    const side = (p: typeof a, q: typeof a): number => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
    const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)], half = (ab + bc + ca) / 2
    const twice = 2 * Math.sqrt(Math.max(0, half * (half - ab) * (half - bc) * (half - ca)))
    const high = [twice / (bc || 1), twice / (ca || 1), twice / (ab || 1)]
    const sharp3 = [ridge[t + 1], ridge[t + 2], ridge[t]]
    // Un texel de más por lado, para que el filtrado no traiga lo de afuera.
    const slack = 1.5 * Math.max(Math.hypot(b.u - a.u, b.v - a.v), Math.hypot(c.u - b.u, c.v - b.v), Math.hypot(a.u - c.u, a.v - c.v)) / Math.abs(area)
    const from = (k: 'u' | 'v'): number => Math.max(0, Math.floor(Math.min(a[k], b[k], c[k]) - 1)), to = (k: 'u' | 'v'): number => Math.min(size - 1, Math.ceil(Math.max(a[k], b[k], c[k]) + 1))
    for (let row = from('v'); row <= to('v'); row++) for (let col = from('u'); col <= to('u'); col++) {
      const kb = ((col - a.u) * (c.v - a.v) - (c.u - a.u) * (row - a.v)) / area, kc = ((b.u - a.u) * (row - a.v) - (col - a.u) * (b.v - a.v)) / area, ka = 1 - kb - kc
      const least = Math.min(ka, kb, kc), at = row * size + col
      if (least < -slack || (least < 0 ? (done[at] ?? 0) > 0 : (done[at] ?? 0) > 1)) continue
      done[at] = least < 0 ? 1 : 2
      const k = [ka, kb, kc]
      let near = REACH
      for (let i = 0; i < 3; i++) if (sharp3[i]) near = Math.min(near, Math.max(0, k[i] ?? 0) * (high[i] ?? 0))
      const o = at * 3, byte = (from: Buffer, i: number): number => (from[i] ?? 0) / 255
      // `was` se lee siempre del original: un texel del borde puede pasar dos veces.
      const was: Paint = { color: [byte(source.color, o), byte(source.color, o + 1), byte(source.color, o + 2)], rough: byte(source.orm, o + 1), metal: byte(source.orm, o + 2) }
      const now = painter({ x: a.x * ka + b.x * kb + c.x * kc, y: a.y * ka + b.y * kb + c.y * kc, z: a.z * ka + b.z * kb + c.z * kc, edge: 1 - near / REACH, open: byte(source.orm, o) }, was)
      for (let i = 0; i < 3; i++) color.data[o + i] = Math.round(clamp(now.color[i] ?? 0) * 255)
      orm.data[o + 1] = Math.round(clamp(now.rough) * 255)
      orm.data[o + 2] = Math.round(clamp(now.metal) * 255)
    }
  }
  const write = (kind: string, data: Buffer): Promise<unknown> => sharp(data, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 3 }).toFile(join(dir, `gun.${kind}.png`))
  await Promise.all([write('color', color.data), write('orm', orm.data)])
}

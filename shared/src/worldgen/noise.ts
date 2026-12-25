/** Ruido y azar deterministas: solo sumas, productos y enteros de 32 bits. */

const C = 0.9238795325112867
const S = 0.3826834323650898
const D = 0.7071067811865476
/** 16 rumbos unitarios, cada 22,5°. DIR_X[k] = cos(k · 22,5°), DIR_Z[k] = sin(k · 22,5°). */
export const DIR_X = new Float64Array([1, C, D, S, 0, -S, -D, -C, -1, -C, -D, -S, 0, S, D, C])
export const DIR_Z = new Float64Array([0, S, D, C, 1, C, D, S, 0, -S, -D, -C, -1, -C, -D, -S])
export const TAU = 6.283185307179586

export function hash32(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 15) ^ b, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 13) ^ c, 0x27d4eb2f)
  h = Math.imul(h ^ (h >>> 16), 0x165667b1)
  return (h ^ (h >>> 15)) >>> 0
}

export interface Rng {
  /** [0, 1) */
  next(): number
}

export function createRng(seed: number): Rng {
  let s = seed >>> 0
  return {
    next() {
      s = (s + 0x6d2b79f5) >>> 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
  }
}

export function buildPerm(seed: number): Uint8Array {
  const rng = createRng(hash32(seed, 0x5eed, 1))
  const p = new Uint8Array(512)
  for (let i = 0; i < 256; i++) p[i] = i
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1))
    const t = p[i]
    p[i] = p[j]
    p[j] = t
  }
  for (let i = 0; i < 256; i++) p[256 + i] = p[i]
  return p
}

/** Ruido de gradiente, aproximadamente en [-1, 1]. `salt` separa capas. */
export function noise(perm: Uint8Array, x: number, z: number, salt: number): number {
  const xf = Math.floor(x)
  const zf = Math.floor(z)
  const fx = x - xf
  const fz = z - zf
  const xi = (xf + salt * 37) & 255
  const zi = (zf + salt * 91) & 255
  const a = perm[xi] + zi
  const b = perm[xi + 1] + zi
  const g00 = perm[a & 255] & 15
  const g01 = perm[(a + 1) & 255] & 15
  const g10 = perm[b & 255] & 15
  const g11 = perm[(b + 1) & 255] & 15
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10)
  const n00 = DIR_X[g00] * fx + DIR_Z[g00] * fz
  const n10 = DIR_X[g10] * (fx - 1) + DIR_Z[g10] * fz
  const n01 = DIR_X[g01] * fx + DIR_Z[g01] * (fz - 1)
  const n11 = DIR_X[g11] * (fx - 1) + DIR_Z[g11] * (fz - 1)
  const l0 = n00 + (n10 - n00) * u
  const l1 = n01 + (n11 - n01) * u
  return (l0 + (l1 - l0) * v) * 1.5
}

export function fbm(perm: Uint8Array, x: number, z: number, octaves: number, salt: number): number {
  let sum = 0
  let amp = 0.5333333333333333
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(perm, x, z, salt + i)
    x = x * 2.03 + 11.7
    z = z * 2.03 - 5.3
    amp *= 0.5
  }
  return sum
}

/** Crestas afiladas y laderas largas, en [0, 1]. */
export function ridged(perm: Uint8Array, x: number, z: number, octaves: number, salt: number): number {
  let sum = 0
  let amp = 0.55
  let prev = 1
  for (let i = 0; i < octaves; i++) {
    let r = 1 - Math.abs(noise(perm, x, z, salt + i))
    if (r < 0) r = 0
    r *= r
    sum += r * amp * prev
    prev = r
    x = x * 2.07 - 3.1
    z = z * 2.07 + 8.9
    amp *= 0.5
  }
  return sum > 1 ? 1 : sum
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1)
  return t * t * (3 - 2 * t)
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

import { clamp, noise, ridged, smoothstep } from './noise.ts'
import type { BucketIndex, Terrain, WorldGlobals } from './types.ts'

/** Lado de la celda gruesa, en metros. */
export const CELL = 16
/** Lado del cubo de los índices espaciales, en metros. */
export const BUCKET = 64
/** Ancho del talud a cada lado del río y del camino. */
export const RIVER_BANK = 18
export const ROAD_BANK = 13
/** Cuánto sube la cornisa de un acantilado pleno. */
const CLIFF_RISE = 21

/** Radio hasta el que un sitio deforma el terreno. */
export function siteOuterRadius(radius: number): number {
  return radius * 1.8 + 30
}

export function sampleGrid(grid: Float32Array, n: number, x: number, z: number): number {
  const half = (n - 1) * CELL * 0.5
  const gx = clamp((x + half) / CELL, 0, n - 1)
  const gz = clamp((z + half) / CELL, 0, n - 1)
  const ix = Math.min(Math.floor(gx), n - 2)
  const iz = Math.min(Math.floor(gz), n - 2)
  const fx = gx - ix
  const fz = gz - iz
  const i = iz * n + ix
  const a = grid[i] + (grid[i + 1] - grid[i]) * fx
  const b = grid[i + n] + (grid[i + n + 1] - grid[i + n]) * fx
  return a + (b - a) * fz
}

/** B-spline cúbica: segunda derivada continua, sin aristas de grilla ni rebotes. */
function sampleSmooth(grid: Float32Array, n: number, x: number, z: number): number {
  const half = (n - 1) * CELL * 0.5
  const gx = clamp((x + half) / CELL, 0, n - 1)
  const gz = clamp((z + half) / CELL, 0, n - 1)
  const ix = Math.min(Math.floor(gx), n - 2)
  const iz = Math.min(Math.floor(gz), n - 2)
  const u = gx - ix
  const v = gz - iz
  const iu = 1 - u
  const iv = 1 - v
  const u0 = iu * iu * iu
  const u1 = 3 * u * u * u - 6 * u * u + 4
  const u2 = 3 * iu * iu * iu - 6 * iu * iu + 4
  const u3 = u * u * u
  const x0 = ix > 0 ? ix - 1 : 0
  const x3 = ix < n - 2 ? ix + 2 : n - 1
  const r1 = iz * n
  const r2 = r1 + n
  const r0 = iz > 0 ? r1 - n : r1
  const r3 = iz < n - 2 ? r2 + n : r2
  const a = grid[r0 + x0] * u0 + grid[r0 + ix] * u1 + grid[r0 + ix + 1] * u2 + grid[r0 + x3] * u3
  const b = grid[r1 + x0] * u0 + grid[r1 + ix] * u1 + grid[r1 + ix + 1] * u2 + grid[r1 + x3] * u3
  const c = grid[r2 + x0] * u0 + grid[r2 + ix] * u1 + grid[r2 + ix + 1] * u2 + grid[r2 + x3] * u3
  const d = grid[r3 + x0] * u0 + grid[r3 + ix] * u1 + grid[r3 + ix + 1] * u2 + grid[r3 + x3] * u3
  return (
    (a * iv * iv * iv +
      b * (3 * v * v * v - 6 * v * v + 4) +
      c * (3 * iv * iv * iv - 6 * iv * iv + 4) +
      d * v * v * v) / 36
  )
}

/** Altura natural: sin ríos, caminos ni sitios. */
export function naturalHeight(t: Terrain, x: number, z: number): number {
  const base = sampleSmooth(t.height, t.n, x, z)
  const p = t.perm
  // El relieve fino se apaga en la orilla para que la línea de costa no se rompa en charcos.
  const inland = smoothstep(1.5, 14, base < 0 ? -base * 0.7 : base)
  let detail = noise(p, x * 0.083, z * 0.083, 60) * 0.16
  if (inland > 0) {
    const rough = sampleGrid(t.rough, t.n, x, z)
    detail += inland * noise(p, x * 0.021, z * 0.021, 61) * (1.3 + rough * 2.5)
    if (rough > 0.02) {
      detail += inland * rough * (ridged(p, x * 0.0083, z * 0.0083, 4, 62) - 0.42) * 34
    }
  }
  const h = base + detail
  const cliff = sampleSmooth(t.cliff, t.n, x, z)
  if (cliff <= 0 || base < -3) return h
  // La cornisa sube de golpe a pocos metros del agua, con el borde mordido por el ruido.
  const d = sampleSmooth(t.coast, t.n, x, z) + noise(p, x * 0.037, z * 0.037, 63) * 7
  return h + CLIFF_RISE * cliff * smoothstep(7, 24, d)
}

/** Resultado de `sampleFeatures`. Se reutiliza: leerlo antes de la próxima llamada. */
export const feature = {
  riverWeight: 0,
  /** 1 en el cauce, 0 fuera. */
  riverCore: 0,
  riverBed: 0,
  riverLevel: 0,
  roadWeight: 0,
  roadHeight: 0,
  /** Metros hasta el borde de la calzada (negativo adentro). */
  roadEdge: 1e9,
  siteWeight: 0,
  siteHeight: 0,
  /** Metros hasta el borde del sitio (negativo adentro). */
  siteEdge: 1e9,
}

export function bucketOf(size: number, x: number, z: number): number {
  const nb = size / BUCKET
  const bx = clamp(Math.floor((x + size * 0.5) / BUCKET), 0, nb - 1)
  const bz = clamp(Math.floor((z + size * 0.5) / BUCKET), 0, nb - 1)
  return bz * nb + bx
}

export function sampleFeatures(g: WorldGlobals, x: number, z: number): void {
  const f = feature
  const b = bucketOf((g.n - 1) * CELL, x, z)
  sampleRivers(g.rivers, g.riverIndex, b, x, z)
  sampleRoads(g.roads, g.roadIndex, b, x, z)
  f.siteWeight = 0
  f.siteHeight = 0
  f.siteEdge = 1e9
  const { start, items } = g.siteIndex
  let sum = 0
  for (let k = start[b]; k < start[b + 1]; k++) {
    const o = items[k] * 5
    const dx = x - g.sites[o]
    const dz = z - g.sites[o + 2]
    const r = g.sites[o + 3]
    const edge = Math.sqrt(dx * dx + dz * dz) - r
    if (edge < f.siteEdge) f.siteEdge = edge
    const w = 1 - smoothstep(2, siteOuterRadius(r) - r, edge)
    if (w <= 0) continue
    if (w > f.siteWeight) f.siteWeight = w
    const k2 = w * w * w
    sum += k2
    f.siteHeight += k2 * g.sites[o + 1]
  }
  if (sum > 0) f.siteHeight /= sum
}

function sampleRivers(seg: Float32Array, index: BucketIndex, b: number, x: number, z: number): void {
  const f = feature
  f.riverWeight = 0
  f.riverCore = 0
  f.riverBed = 0
  f.riverLevel = 0
  let sum = 0
  for (let k = index.start[b]; k < index.start[b + 1]; k++) {
    const o = index.items[k] * 8
    const ax = seg[o]
    const az = seg[o + 1]
    const dx = seg[o + 4] - ax
    const dz = seg[o + 5] - az
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
    const ex = x - ax - dx * t
    const ez = z - az - dz * t
    const half = seg[o + 3] + (seg[o + 7] - seg[o + 3]) * t
    const d2 = ex * ex + ez * ez
    const reach = half + RIVER_BANK
    if (d2 >= reach * reach) continue
    const d = Math.sqrt(d2)
    const w = 1 - smoothstep(half, reach, d)
    const level = seg[o + 2] + (seg[o + 6] - seg[o + 2]) * t
    const q = d < half ? 1 - d2 / (half * half) : 0
    const k2 = w / (0.5 + d2)
    sum += k2
    f.riverLevel += k2 * level
    f.riverBed += k2 * (level - (0.3 + half * 0.14) * q)
    if (w > f.riverWeight) f.riverWeight = w
    const core = 1 - smoothstep(half, half + 3, d)
    if (core > f.riverCore) f.riverCore = core
  }
  if (sum > 0) {
    f.riverLevel /= sum
    f.riverBed /= sum
  }
}

function sampleRoads(seg: Float32Array, index: BucketIndex, b: number, x: number, z: number): void {
  const f = feature
  f.roadWeight = 0
  f.roadHeight = 0
  f.roadEdge = 1e9
  let sum = 0
  for (let k = index.start[b]; k < index.start[b + 1]; k++) {
    const o = index.items[k] * 8
    const ax = seg[o]
    const az = seg[o + 1]
    const dx = seg[o + 4] - ax
    const dz = seg[o + 5] - az
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
    const ex = x - ax - dx * t
    const ez = z - az - dz * t
    const half = seg[o + 3]
    const d2 = ex * ex + ez * ez
    const reach = half + ROAD_BANK
    if (d2 >= reach * reach) continue
    const edge = Math.sqrt(d2) - half
    if (edge < f.roadEdge) f.roadEdge = edge
    const w = 1 - smoothstep(1, ROAD_BANK, edge)
    const k2 = w / (0.5 + d2)
    sum += k2
    f.roadHeight += k2 * (seg[o + 2] + (seg[o + 6] - seg[o + 2]) * t)
    if (w > f.roadWeight) f.roadWeight = w
  }
  if (sum > 0) f.roadHeight /= sum
}

/** Altura final. Deja en `feature` lo que encontró en ese punto. */
export function surfaceHeight(g: WorldGlobals, x: number, z: number): number {
  let h = naturalHeight(g, x, z)
  sampleFeatures(g, x, z)
  const f = feature
  if (f.riverWeight > 0) h += (f.riverBed - h) * f.riverWeight
  if (f.siteWeight > 0) h += (f.siteHeight - h) * f.siteWeight
  // El camino va al final: adentro del sitio ya tiene su misma altura y en el talud manda él.
  if (f.roadWeight > 0) h += (f.roadHeight - h) * f.roadWeight
  return h
}

/** Bosque 0–1 según humedad, altura y claros. `h` es la altura del punto. */
export function forestDensity(g: WorldGlobals, x: number, z: number, h: number): number {
  if (h < 2.5) return 0
  const moisture = sampleGrid(g.moisture, g.n, x, z)
  const patch = noise(g.perm, x * 0.0061, z * 0.0061, 70) * 0.3 + noise(g.perm, x * 0.017, z * 0.017, 71) * 0.16
  const clearing = smoothstep(0.42, 0.62, noise(g.perm, x * 0.0113, z * 0.0113, 72))
  const wooded = smoothstep(0.4, 0.62, moisture + patch)
  const altitude = smoothstep(2.5, 9, h) * (1 - smoothstep(95, 150, h))
  return wooded * altitude * (1 - clearing)
}

/** Reparte rectángulos en cubos de 64 m, en orden estable. */
export function buildIndex(
  size: number,
  count: number,
  bounds: (i: number, out: Float64Array) => void,
): BucketIndex {
  const nb = size / BUCKET
  const half = size * 0.5
  const box = new Float64Array(4)
  const start = new Uint32Array(nb * nb + 1)
  const range = (v: number): number => clamp(Math.floor((v + half) / BUCKET), 0, nb - 1)
  const visit = (cb: (bucket: number, i: number) => void): void => {
    for (let i = 0; i < count; i++) {
      bounds(i, box)
      const x1 = range(box[2])
      const z1 = range(box[3])
      for (let bz = range(box[1]); bz <= z1; bz++) {
        for (let bx = range(box[0]); bx <= x1; bx++) cb(bz * nb + bx, i)
      }
    }
  }
  visit((b) => { start[b + 1]++ })
  for (let b = 0; b < nb * nb; b++) start[b + 1] += start[b]
  const items = new Uint32Array(start[nb * nb])
  const cursor = start.slice()
  visit((b, i) => { items[cursor[b]++] = i })
  return { start, items }
}

export function segmentIndex(size: number, seg: Float32Array, bank: number): BucketIndex {
  return buildIndex(size, seg.length / 8, (i, out) => {
    const o = i * 8
    const reach = Math.max(seg[o + 3], seg[o + 7]) + bank + 1
    out[0] = Math.min(seg[o], seg[o + 4]) - reach
    out[1] = Math.min(seg[o + 1], seg[o + 5]) - reach
    out[2] = Math.max(seg[o], seg[o + 4]) + reach
    out[3] = Math.max(seg[o + 1], seg[o + 5]) + reach
  })
}

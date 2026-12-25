import { MinHeap } from './heap.ts'
import {
  DIR_X, DIR_Z, buildPerm, createRng, fbm, hash32, lerp, noise, ridged, smoothstep,
} from './noise.ts'
import { CELL } from './sample.ts'
import type { Terrain, WorldParams } from './types.ts'

const DIAG = 1.4142135623730951
/** Vecinos en orden fijo: 4 rectos y 4 diagonales. */
export const NX = [1, -1, 0, 0, 1, -1, 1, -1]
export const NZ = [0, 0, 1, -1, 1, 1, -1, -1]
export const ND = [1, 1, 1, 1, DIAG, DIAG, DIAG, DIAG]

export interface Relief extends Terrain {
  /** Celda hacia la que drena cada celda de tierra; -1 en el mar. */
  receiver: Int32Array
  /** Celdas de tierra ordenadas de aguas abajo a aguas arriba. */
  order: Int32Array
  /** Celdas que drenan por acá, contada la propia. */
  flow: Float32Array
}

interface Blob { x: number; z: number; ca: number; sa: number; rx: number; rz: number }

/** Una isla principal alargada y varias menores alrededor. Coordenadas en fracción del lado. */
function placeIslands(seed: number): Blob[] {
  const rng = createRng(hash32(seed, 11, 0))
  const range = (a: number, b: number): number => a + (b - a) * rng.next()
  const blob = (x: number, z: number, rx: number, rz: number): Blob => {
    const k = Math.floor(rng.next() * 16)
    return { x, z, ca: DIR_X[k], sa: DIR_Z[k], rx, rz }
  }
  const main = blob(range(-0.07, 0.07), range(-0.07, 0.07), range(0.31, 0.36), range(0.22, 0.27))
  const blobs = [main]
  const wanted = 6 + Math.floor(rng.next() * 4)
  for (let tries = 0; tries < 200 && blobs.length < wanted + 1; tries++) {
    const r = range(0.045, 0.125)
    const x = range(-0.45 + r, 0.45 - r)
    const z = range(-0.45 + r, 0.45 - r)
    if (blobValue(main, x, z) > -0.28) continue
    let free = true
    for (let i = 1; i < blobs.length; i++) {
      const o = blobs[i]
      const dx = o.x - x
      const dz = o.z - z
      const gap = o.rx + r + 0.015
      if (dx * dx + dz * dz < gap * gap) free = false
    }
    if (free) blobs.push(blob(x, z, r, r * range(0.6, 1)))
  }
  return blobs
}

function blobValue(b: Blob, x: number, z: number): number {
  const dx = x - b.x
  const dz = z - b.z
  const u = (dx * b.ca + dz * b.sa) / b.rx
  const v = (dz * b.ca - dx * b.sa) / b.rz
  // Cerca de una distancia real también en las islas chicas.
  return (1 - Math.sqrt(u * u + v * v)) * (0.5 + 2 * Math.min(b.rx, b.rz))
}

/** Continente: > 0 tierra, < 0 mar, con el porcentaje de tierra elegido por la semilla. */
function buildField(params: WorldParams, perm: Uint8Array, n: number): Float32Array {
  const blobs = placeIslands(params.seed)
  const field = new Float32Array(n * n)
  let lo = 1e9
  let hi = -1e9
  for (let iz = 0; iz < n; iz++) {
    const v = iz / (n - 1) - 0.5
    for (let ix = 0; ix < n; ix++) {
      const u = ix / (n - 1) - 0.5
      const wx = u + fbm(perm, u * 4.3, v * 4.3, 4, 1) * 0.1
      const wz = v + fbm(perm, u * 4.3 + 40, v * 4.3 - 17, 4, 5) * 0.1
      let best = -1e9
      let second = -1e9
      for (const b of blobs) {
        const value = blobValue(b, wx, wz)
        if (value > best) {
          second = best
          best = value
        } else if (value > second) second = value
      }
      // Estrecho donde dos islas pesan igual: así las menores no se pegan a la principal.
      best -= (1 - smoothstep(0.02, 0.2, best - second)) * 0.9
      best += fbm(perm, u * 11 + 3.7, v * 11 + 9.1, 4, 9) * 0.2
      // Borde redondeado y deformado: el mar rodea todo sin que la costa quede recta.
      const eu = u + (wx - u) * 0.9
      const ev = v + (wz - v) * 0.9
      const edge = Math.sqrt(Math.sqrt(eu * eu * eu * eu + ev * ev * ev * ev))
      best -= smoothstep(0.36, 0.47, edge) * 1.6
      best -= smoothstep(0.46, 0.49, Math.max(Math.abs(u), Math.abs(v))) * 3
      field[iz * n + ix] = best
      if (best < lo) lo = best
      if (best > hi) hi = best
    }
  }
  const land = 0.425 + (hash32(params.seed, 12, 0) / 4294967296) * 0.07
  const bins = 8192
  const histogram = new Uint32Array(bins)
  const k = (bins - 1) / (hi - lo)
  for (let i = 0; i < field.length; i++) histogram[Math.floor((field[i] - lo) * k)]++
  let need = Math.floor(field.length * land)
  let bin = bins - 1
  while (bin > 0 && need > 0) need -= histogram[bin--]
  const threshold = lo + (bin + 1) / k
  for (let i = 0; i < field.length; i++) field[i] -= threshold
  return field
}

/** Distancia con signo a la línea de costa, por barridos, con cruce subcelda. */
function signedDistance(field: Float32Array, n: number): Float32Array {
  const dist = new Float32Array(n * n).fill(1e9)
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix
      const a = field[i]
      for (let k = 0; k < 4; k++) {
        const x = ix + NX[k]
        const z = iz + NZ[k]
        if (x < 0 || z < 0 || x >= n || z >= n) continue
        const b = field[z * n + x]
        if (a > 0 === b > 0) continue
        const d = (CELL * Math.abs(a)) / (Math.abs(a) + Math.abs(b) + 1e-9)
        if (d < dist[i]) dist[i] = d
      }
    }
  }
  chamfer(dist, n)
  for (let i = 0; i < dist.length; i++) if (field[i] <= 0) dist[i] = -dist[i]
  return dist
}

/** Propaga distancias mínimas en metros sobre la grilla (dos barridos). */
export function chamfer(dist: Float32Array, n: number): void {
  const s = CELL
  const d = CELL * DIAG
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix
      let v = dist[i]
      if (ix > 0) v = Math.min(v, dist[i - 1] + s)
      if (iz > 0) {
        v = Math.min(v, dist[i - n] + s)
        if (ix > 0) v = Math.min(v, dist[i - n - 1] + d)
        if (ix < n - 1) v = Math.min(v, dist[i - n + 1] + d)
      }
      dist[i] = v
    }
  }
  for (let iz = n - 1; iz >= 0; iz--) {
    for (let ix = n - 1; ix >= 0; ix--) {
      const i = iz * n + ix
      let v = dist[i]
      if (ix < n - 1) v = Math.min(v, dist[i + 1] + s)
      if (iz < n - 1) {
        v = Math.min(v, dist[i + n] + s)
        if (ix < n - 1) v = Math.min(v, dist[i + n + 1] + d)
        if (ix > 0) v = Math.min(v, dist[i + n - 1] + d)
      }
      dist[i] = v
    }
  }
}

export function buildRelief(params: WorldParams): Relief {
  const n = params.size / CELL + 1
  const cells = n * n
  const perm = buildPerm(params.seed)
  const field = buildField(params, perm, n)
  const coast = signedDistance(field, n)
  const height = new Float32Array(cells)
  const cliff = new Float32Array(cells)
  const rough = new Float32Array(cells)
  // En mapas chicos las montañas entran más cerca de la costa; en los grandes, más lejos y más altas.
  const spread = params.size === 2048 ? 0.55 : params.size === 4096 ? 1 : 1.35

  for (let iz = 0; iz < n; iz++) {
    const z = (iz - (n - 1) * 0.5) * CELL
    for (let ix = 0; ix < n; ix++) {
      const x = (ix - (n - 1) * 0.5) * CELL
      const i = iz * n + ix
      const d = coast[i]
      const k = smoothstep(-0.2, 0.32, noise(perm, x * 0.0017, z * 0.0017, 20) + noise(perm, x * 0.0061, z * 0.0061, 21) * 0.25)
      cliff[i] = k
      if (d <= 0) {
        const shelf = -d * lerp(0.045, 0.16, k)
        height[i] = -(shelf < 45 ? shelf : 45)
        continue
      }
      const shore = lerp(0.05 * Math.min(d, 90), 0.24 * Math.min(d, 42), k)
      const hills = smoothstep(35, 300 * spread, d) * (16 + 26 * fbm(perm, x * 0.0021, z * 0.0021, 3, 22))
      const wx = x + fbm(perm, x * 0.0014, z * 0.0014, 2, 25) * 260
      const wz = z + fbm(perm, x * 0.0014 + 9, z * 0.0014 + 4, 2, 27) * 260
      const range = smoothstep(-0.28, 0.32, noise(perm, x * 0.00072 + 0.4, z * 0.00072 + 0.7, 30))
      const mountain = smoothstep(110 * spread, 780 * spread, d) * range
      const crest = ridged(perm, wx * 0.00115, wz * 0.00115, 4, 31)
      height[i] = shore + Math.max(hills, 0) + mountain * (30 + 250 * crest) * (0.75 + 0.25 * spread)
      // Irregularidad chica: sin esto el agua correría derecho por los llanos.
      height[i] += smoothstep(20, 90, d) * (noise(perm, x * 0.0131, z * 0.0131, 36) * 5 + noise(perm, x * 0.031, z * 0.031, 37) * 2.5)
      rough[i] = mountain * smoothstep(0.1, 0.6, crest)
    }
  }

  const relief: Relief = {
    n, height, cliff, rough, perm, coast,
    receiver: new Int32Array(cells),
    order: new Int32Array(0),
    flow: new Float32Array(cells),
  }
  const heap = new MinHeap(4096)
  drain(relief, heap)
  erode(relief, 0.022)
  drain(relief, heap)
  erode(relief, 0.014)
  for (let pass = 0; pass < 5; pass++) settle(relief)
  drain(relief, heap)
  return relief
}

/**
 * Rellena pozos desde el mar hacia adentro (Barnes) y deja para cada celda por dónde drena.
 * Después de esto `height` no tiene mínimos locales en tierra: todo río llega al mar.
 */
function drain(r: Relief, heap: MinHeap): void {
  const { n, height, coast, receiver, flow } = r
  const cells = n * n
  const done = new Uint8Array(cells)
  const order = new Int32Array(cells)
  const fill = new Float64Array(cells)
  let count = 0
  heap.clear()
  for (let i = 0; i < cells; i++) {
    receiver[i] = -1
    flow[i] = 0
    if (coast[i] <= 0) done[i] = 1
  }
  for (let iz = 1; iz < n - 1; iz++) {
    for (let ix = 1; ix < n - 1; ix++) {
      const i = iz * n + ix
      if (done[i] !== 1) continue
      for (let k = 0; k < 8; k++) {
        const j = i + NZ[k] * n + NX[k]
        if (done[j] !== 0) continue
        done[j] = 2
        fill[j] = Math.max(height[j], 0.05)
        heap.push(fill[j], j)
      }
    }
  }
  while (heap.size > 0) {
    const i = heap.pop()
    order[count++] = i
    let best = -1
    let steepest = -1e9
    for (let k = 0; k < 8; k++) {
      const j = i + NZ[k] * n + NX[k]
      if (done[j] === 0) {
        done[j] = 2
        fill[j] = Math.max(height[j], fill[i] + 0.004 + (hash32(j, 43, 0) & 255) * 0.0004)
        heap.push(fill[j], j)
      } else if (fill[j] < fill[i]) {
        const s = (fill[i] - fill[j]) / ND[k]
        if (s > steepest) {
          steepest = s
          best = j
        }
      }
    }
    receiver[i] = best
  }
  r.order = order.slice(0, count)
  for (let k = count - 1; k >= 0; k--) {
    const i = order[k]
    height[i] = fill[i]
    flow[i] += 1
    if (receiver[i] >= 0) flow[receiver[i]] += flow[i]
  }
}

/** Derrumbe: redondea los escalones que deja el agua al seguir la grilla. Las cumbres casi no cambian. */
function settle(r: Relief): void {
  const { n, height, rough, coast } = r
  const before = height.slice()
  for (let i = n; i < before.length - n; i++) {
    if (coast[i] <= 0) continue
    const cross = before[i - 1] + before[i + 1] + before[i - n] + before[i + n]
    const corners = before[i - n - 1] + before[i - n + 1] + before[i + n - 1] + before[i + n + 1]
    const mean = (cross * 2 + corners) / 12
    height[i] += (mean - height[i]) * (0.9 - 0.78 * rough[i])
  }
}

/** Erosión fluvial implícita: cada celda baja hacia su desagüe según cuánta agua junta. */
function erode(r: Relief, strength: number): void {
  const { n, height, receiver, order, flow } = r
  for (let k = 0; k < order.length; k++) {
    const i = order[k]
    const j = receiver[i]
    const straight = j === i + 1 || j === i - 1 || j === i + n || j === i - n
    const f = (strength * Math.sqrt(flow[i]) * CELL) / (straight ? 1 : DIAG)
    const base = Math.max(height[j], 0)
    height[i] = Math.max((height[i] + f * base) / (1 + f), 0.05)
  }
}

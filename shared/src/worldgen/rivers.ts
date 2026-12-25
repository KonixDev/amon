import { hash32, smoothstep } from './noise.ts'
import { chamfer } from './relief.ts'
import type { Relief } from './relief.ts'
import { CELL, naturalHeight } from './sample.ts'

/** Celdas de cuenca (16 × 16 m) a partir de las cuales el agua forma un río visible. */
const RIVER_FLOW = 260

export interface Rivers {
  segments: Float32Array
  /** Metros hasta el río más cercano, en la grilla gruesa. */
  distance: Float32Array
}

/** Sigue el flujo acumulado aguas abajo y lo convierte en tramos suaves que siempre descienden. */
export function buildRivers(r: Relief, seed: number): Rivers {
  const { n, receiver, order, flow } = r
  const cells = n * n
  const mask = new Uint8Array(cells)
  const nodeOf = new Int32Array(cells).fill(-1)
  const nodes: number[] = []
  // De aguas arriba a aguas abajo: así cada nodo aparece antes que su desagüe.
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k]
    if (flow[i] < RIVER_FLOW) continue
    mask[i] = 1
    if (nodeOf[i] < 0) nodeOf[i] = nodes.push(i) - 1
    const j = receiver[i]
    if (j >= 0 && r.coast[j] <= 0 && nodeOf[j] < 0) nodeOf[j] = nodes.push(j) - 1
  }
  const count = nodes.length
  // Los acantilados se abren en valle alrededor de cada río.
  const distance = new Float32Array(cells)
  for (let i = 0; i < cells; i++) distance[i] = mask[i] === 1 ? 0 : 1e9
  chamfer(distance, n)
  for (let i = 0; i < cells; i++) r.cliff[i] *= smoothstep(24, 130, distance[i])

  const px = new Float64Array(count)
  const pz = new Float64Array(count)
  const next = new Int32Array(count).fill(-1)
  const prev = new Int32Array(count).fill(-1)
  const half = (n - 1) * CELL * 0.5
  for (let a = 0; a < count; a++) {
    const i = nodes[a]
    const h = hash32(seed, i, 41)
    px[a] = (i % n) * CELL - half + ((h & 1023) / 1023 - 0.5) * 13
    pz[a] = Math.floor(i / n) * CELL - half + (((h >>> 10) & 1023) / 1023 - 0.5) * 13
    if (r.coast[i] > 0) next[a] = nodeOf[receiver[i]]
  }
  for (let a = 0; a < count; a++) {
    const b = next[a]
    if (b >= 0 && (prev[b] < 0 || flow[nodes[a]] > flow[nodes[prev[b]]])) prev[b] = a
  }
  const qx = new Float64Array(count)
  const qz = new Float64Array(count)
  for (let pass = 0; pass < 4; pass++) {
    for (let a = 0; a < count; a++) {
      const b = next[a]
      const c = prev[a]
      const smooth = b >= 0 && c >= 0
      qx[a] = smooth ? px[a] * 0.5 + (px[b] + px[c]) * 0.25 : px[a]
      qz[a] = smooth ? pz[a] * 0.5 + (pz[b] + pz[c]) * 0.25 : pz[a]
    }
    px.set(qx)
    pz.set(qz)
  }
  const level = new Float64Array(count)
  for (let a = 0; a < count; a++) {
    level[a] = next[a] < 0 ? 0 : Math.max(naturalHeight(r, px[a], pz[a]) - 0.7, 0.05)
  }
  // Los nodos con más agua están aguas abajo: ordenados por `order` invertido, alcanza una pasada.
  for (let k = order.length - 1; k >= 0; k--) {
    const a = nodeOf[order[k]]
    if (a < 0 || next[a] < 0) continue
    level[next[a]] = Math.min(level[next[a]], level[a])
  }
  const width = (a: number): number => Math.min(1.1 + Math.sqrt(flow[nodes[a]]) * 0.055, 8)
  const out: number[] = []
  for (let a = 0; a < count; a++) {
    const b = next[a]
    if (b < 0) continue
    const dx = px[b] - px[a]
    const dz = pz[b] - pz[a]
    if (dx * dx + dz * dz < 0.01) continue
    out.push(px[a], pz[a], level[a], width(a), px[b], pz[b], level[b], Math.max(width(b), width(a)))
  }
  return { segments: new Float32Array(out), distance }
}

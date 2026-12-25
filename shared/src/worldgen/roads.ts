import { MinHeap } from './heap.ts'
import { ND, NX, NZ } from './relief.ts'
import type { Relief } from './relief.ts'
import { CELL, sampleGrid } from './sample.ts'

const HALF_WIDTH = 3
const MAX_GRADE = 0.16

/** Une los sitios de cada isla con caminos que esquivan pendientes, agua y mar. */
export function buildRoads(
  r: Relief, ground: Float32Array, island: Int32Array, riverDist: Float32Array, sites: Float32Array,
): Float32Array {
  const { n } = r
  const half = (n - 1) * CELL * 0.5
  const count = sites.length / 5
  const cellOf = new Int32Array(count)
  for (let s = 0; s < count; s++) {
    cellOf[s] = Math.floor((sites[s * 5 + 2] + half) / CELL + 0.5) * n + Math.floor((sites[s * 5] + half) / CELL + 0.5)
  }

  const nodeOf = new Int32Array(n * n).fill(-1)
  const nodes: number[] = []
  const edges: number[] = []
  const links: number[][] = []
  const nodeAt = (i: number): number => {
    if (nodeOf[i] < 0) {
      nodeOf[i] = nodes.push(i) - 1
      links.push([])
    }
    return nodeOf[i]
  }

  const g = new Float64Array(n * n)
  const stamp = new Int32Array(n * n)
  const from = new Int32Array(n * n)
  const heap = new MinHeap(4096)
  let run = 0

  const connect = (a: number, b: number): void => {
    run++
    heap.clear()
    const tx = b % n
    const tz = Math.floor(b / n)
    g[a] = 0
    stamp[a] = run
    from[a] = -1
    heap.push(0, a)
    while (heap.size > 0) {
      const i = heap.pop()
      if (i === b) break
      const ix = i % n
      const iz = Math.floor(i / n)
      for (let k = 0; k < 8; k++) {
        const x = ix + NX[k]
        const z = iz + NZ[k]
        if (x < 1 || z < 1 || x >= n - 1 || z >= n - 1) continue
        const j = z * n + x
        if (ground[j] < 1.6 || r.coast[j] < 14) continue
        const run16 = ND[k] * CELL
        const grade = Math.abs(ground[j] - ground[i]) / run16
        const steep = grade / 0.09
        let cost = ND[k] * (1 + steep * steep * 4)
        if (riverDist[j] < 20) cost += ND[k] * 5
        if (nodeOf[j] >= 0) cost *= 0.35
        const total = g[i] + cost
        if (stamp[j] === run && g[j] <= total) continue
        stamp[j] = run
        g[j] = total
        from[j] = i
        const dx = x - tx
        const dz = z - tz
        heap.push(total + Math.sqrt(dx * dx + dz * dz) * 0.7, j)
      }
    }
    if (stamp[b] !== run) return
    for (let i = b; from[i] >= 0; i = from[i]) {
      const p = nodeAt(i)
      const q = nodeAt(from[i])
      if (links[p].includes(q)) continue
      links[p].push(q)
      links[q].push(p)
      edges.push(p, q)
    }
  }

  // Árbol mínimo (Prim) por isla, por distancia en línea recta.
  const joined = new Uint8Array(count)
  for (let s = 0; s < count; s++) {
    if (joined[s] === 1) continue
    joined[s] = 1
    const group = [s]
    for (;;) {
      let best = 1e18
      let a = -1
      let b = -1
      for (const p of group) {
        for (let q = 0; q < count; q++) {
          if (joined[q] === 1 || island[cellOf[q]] !== island[cellOf[p]]) continue
          const dx = sites[p * 5] - sites[q * 5]
          const dz = sites[p * 5 + 2] - sites[q * 5 + 2]
          const d = dx * dx + dz * dz
          if (d < best) {
            best = d
            a = p
            b = q
          }
        }
      }
      if (b < 0) break
      joined[b] = 1
      group.push(b)
      connect(cellOf[a], cellOf[b])
    }
  }

  // Suaviza la traza y después el perfil. Los sitios quedan fijos.
  const total = nodes.length
  const px = new Float64Array(total)
  const pz = new Float64Array(total)
  const py = new Float64Array(total)
  const fixed = new Uint8Array(total)
  for (let a = 0; a < total; a++) {
    px[a] = (nodes[a] % n) * CELL - half
    pz[a] = Math.floor(nodes[a] / n) * CELL - half
  }
  for (let s = 0; s < count; s++) if (nodeOf[cellOf[s]] >= 0) fixed[nodeOf[cellOf[s]]] = 1
  relax(px, links, fixed, 5)
  relax(pz, links, fixed, 5)
  for (let a = 0; a < total; a++) {
    py[a] = Math.max(sampleGrid(ground, n, px[a], pz[a]), 1.8)
    for (let s = 0; s < count; s++) {
      const dx = px[a] - sites[s * 5]
      const dz = pz[a] - sites[s * 5 + 2]
      // Un tramo de margen: así ninguno empieza a subir o bajar adentro del sitio.
      const reach = sites[s * 5 + 3] + CELL * 1.5
      if (dx * dx + dz * dz < reach * reach) {
        py[a] = sites[s * 5 + 1]
        fixed[a] = 1
      }
    }
  }
  relax(py, links, fixed, 6)
  for (let pass = 0; pass < 400; pass++) {
    let moved = false
    for (let e = 0; e < edges.length; e += 2) {
      const a = edges[e]
      const b = edges[e + 1]
      const dx = px[a] - px[b]
      const dz = pz[a] - pz[b]
      const max = Math.sqrt(dx * dx + dz * dz) * MAX_GRADE
      const dy = py[a] - py[b]
      const over = Math.abs(dy) - max
      if (over <= 0.01 || (fixed[a] === 1 && fixed[b] === 1)) continue
      moved = true
      const fix = dy > 0 ? over : -over
      if (fixed[a] === 1) py[b] += fix
      else if (fixed[b] === 1) py[a] -= fix
      else {
        py[a] -= fix * 0.5
        py[b] += fix * 0.5
      }
    }
    if (!moved) break
  }

  const out: number[] = []
  for (let e = 0; e < edges.length; e += 2) {
    const a = edges[e]
    const b = edges[e + 1]
    const dx = px[a] - px[b]
    const dz = pz[a] - pz[b]
    if (dx * dx + dz * dz < 0.01) continue
    out.push(px[a], pz[a], py[a], HALF_WIDTH, px[b], pz[b], py[b], HALF_WIDTH)
  }
  return new Float32Array(out)
}

function relax(v: Float64Array, links: number[][], fixed: Uint8Array, passes: number): void {
  const next = new Float64Array(v.length)
  for (let pass = 0; pass < passes; pass++) {
    for (let a = 0; a < v.length; a++) {
      const l = links[a]
      if (fixed[a] === 1 || l.length < 2) {
        next[a] = v[a]
        continue
      }
      let sum = 0
      for (const b of l) sum += v[b]
      next[a] = v[a] * 0.4 + (sum / l.length) * 0.6
    }
    v.set(next)
  }
}

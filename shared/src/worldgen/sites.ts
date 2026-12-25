import { DIR_X, DIR_Z, hash32, smoothstep } from './noise.ts'
import type { Relief } from './relief.ts'
import { CELL, siteOuterRadius } from './sample.ts'
import { SITE_KINDS } from './types.ts'
import type { SiteKind } from './types.ts'

const RADIUS: Record<SiteKind, number> = {
  Lighthouse: 22, FuelStop: 26, RailStation: 42, MeatPlant: 55, Quarry: 58, RadarBase: 65,
}
/** Los grandes y exigentes eligen primero. */
const PICK_ORDER: readonly SiteKind[] = [
  'RadarBase', 'Quarry', 'MeatPlant', 'RailStation', 'FuelStop', 'Lighthouse',
]
/** Un sitio de cada tipo por cuadrante de 2 × 2 km. */
const QUADRANT = 2048

interface Spot { rel: number; mean: number }

/** Desnivel relativo y altura media de un disco. */
function measure(ground: Float32Array, n: number, ix: number, iz: number, radius: number): Spot {
  let lo = ground[iz * n + ix]
  let hi = lo
  let sum = lo
  for (let ring = 1; ring <= 2; ring++) {
    const r = (radius * ring * 0.55) / CELL
    for (let k = 0; k < 16; k += 2) {
      const x = Math.min(Math.max(Math.floor(ix + DIR_X[k] * r + 0.5), 0), n - 1)
      const z = Math.min(Math.max(Math.floor(iz + DIR_Z[k] * r + 0.5), 0), n - 1)
      const h = ground[z * n + x]
      if (h < lo) lo = h
      if (h > hi) hi = h
      sum += h
    }
  }
  return { rel: (hi - lo) / radius, mean: sum / 17 }
}

/** Menor es mejor. `d` = metros a la costa. */
function score(kind: SiteKind, s: Spot, d: number, cliff: number): number {
  switch (kind) {
    case 'Lighthouse': return s.rel * 1.5 + Math.abs(d - 55) / 40 - cliff - s.mean / 40
    case 'FuelStop': return s.rel * 7 + s.mean / 60 + (d < 90 ? 1 : 0)
    case 'RailStation': return s.rel * 7 + s.mean / 50 + (d < 110 ? 1 : 0)
    case 'MeatPlant': return s.rel * 6 + Math.abs(d - 120) / 80 + cliff + s.mean / 40
    case 'Quarry': return s.rel * 2 + Math.abs(s.mean - 55) / 30
    case 'RadarBase': return s.rel * 3 - s.mean / 45
  }
}

/**
 * Elige los lugares planos para monumentos. `ground` es la altura final gruesa;
 * se aplana ahí mismo para que los caminos ya vean cada sitio terminado.
 */
export function placeSites(
  r: Relief, ground: Float32Array, riverDist: Float32Array, seed: number, size: number,
): Float32Array {
  const { n, coast, cliff } = r
  const half = size * 0.5
  const out: number[] = []
  const perSide = size / QUADRANT
  const span = QUADRANT / CELL

  const search = (kind: SiteKind, x0: number, z0: number, side: number, gap: number, wet: boolean): number => {
    const radius = RADIUS[kind]
    let best = -1
    let bestScore = 1e9
    for (let iz = z0 + 1; iz < z0 + side; iz += 3) {
      for (let ix = x0 + 1; ix < x0 + side; ix += 3) {
        const i = iz * n + ix
        const d = coast[i]
        if (d < radius + 12 || ground[i] < 2) continue
        if (!wet && riverDist[i] < radius + 34) continue
        const x = ix * CELL - half
        const z = iz * CELL - half
        let free = true
        for (let o = 0; o < out.length && free; o += 5) {
          const dx = out[o] - x
          const dz = out[o + 2] - z
          const min = siteOuterRadius(radius) + siteOuterRadius(out[o + 3]) + gap
          if (dx * dx + dz * dz < min * min) free = false
        }
        if (!free) continue
        const value = score(kind, measure(ground, n, ix, iz, radius), d, cliff[i]) +
          (hash32(seed, i, 51) / 4294967296) * 0.35
        if (value < bestScore) {
          bestScore = value
          best = i
        }
      }
    }
    return best
  }

  for (const kind of PICK_ORDER) {
    for (let q = 0; q < perSide * perSide; q++) {
      const x0 = (q % perSide) * span
      const z0 = Math.floor(q / perSide) * span
      let i = search(kind, x0, z0, span, 60, false)
      // Cuadrante casi todo mar: va al mejor lugar libre del resto del mapa.
      if (i < 0) i = search(kind, 0, 0, n - 1, 60, false)
      if (i < 0) i = search(kind, 0, 0, n - 1, 0, true)
      if (i < 0) continue
      const ix = i % n
      const iz = Math.floor(i / n)
      const y = Math.max(measure(ground, n, ix, iz, RADIUS[kind]).mean, 3)
      out.push(ix * CELL - half, y, iz * CELL - half, RADIUS[kind], SITE_KINDS.indexOf(kind))
      flatten(ground, n, ix, iz, y, RADIUS[kind])
    }
  }
  return new Float32Array(out)
}

function flatten(ground: Float32Array, n: number, ix: number, iz: number, y: number, radius: number): void {
  const outer = siteOuterRadius(radius)
  const reach = Math.floor(outer / CELL) + 1
  for (let z = Math.max(iz - reach, 0); z <= Math.min(iz + reach, n - 1); z++) {
    for (let x = Math.max(ix - reach, 0); x <= Math.min(ix + reach, n - 1); x++) {
      const dx = (x - ix) * CELL
      const dz = (z - iz) * CELL
      const w = 1 - smoothstep(radius + 2, outer, Math.sqrt(dx * dx + dz * dz))
      ground[z * n + x] += (y - ground[z * n + x]) * w
    }
  }
}

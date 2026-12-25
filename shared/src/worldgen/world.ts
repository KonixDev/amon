import { WORLD_SIZES } from '../config.ts'
import { fbm, hash32, smoothstep, TAU, DIR_X, DIR_Z } from './noise.ts'
import { NX, NZ, buildRelief } from './relief.ts'
import type { Relief } from './relief.ts'
import { buildRivers } from './rivers.ts'
import { buildRoads } from './roads.ts'
import {
  CELL, RIVER_BANK, ROAD_BANK, buildIndex, feature, naturalHeight, sampleFeatures,
  segmentIndex, siteOuterRadius, surfaceHeight,
} from './sample.ts'
import { placeSites } from './sites.ts'
import { SITE_KINDS } from './types.ts'
import type { Site, Spawn, World, WorldGlobals, WorldParams } from './types.ts'

/** Fase global: se corre una vez por mundo. */
export function createWorld(params: WorldParams): World {
  checkParams(params)
  const relief = buildRelief(params)
  const { n } = relief
  const cells = n * n
  const rivers = buildRivers(relief, params.seed)

  const riverDist = rivers.distance

  const half = params.size * 0.5
  const ground = new Float32Array(cells)
  const moisture = new Float32Array(cells)
  for (let iz = 0; iz < n; iz++) {
    const z = iz * CELL - half
    for (let ix = 0; ix < n; ix++) {
      const x = ix * CELL - half
      const i = iz * n + ix
      if (relief.coast[i] < -40) {
        ground[i] = relief.height[i]
        continue
      }
      ground[i] = naturalHeight(relief, x, z)
      const wet = 0.47 + fbm(relief.perm, x * 0.0016, z * 0.0016, 3, 50) * 0.62
      moisture[i] = Math.min(Math.max(wet + 0.2 * (1 - smoothstep(0, 160, riverDist[i])), 0), 1)
    }
  }

  const island = labelIslands(relief)
  const sites = placeSites(relief, ground, riverDist, params.seed, params.size)
  const roads = buildRoads(relief, ground, island.label, riverDist, sites)

  const globals: WorldGlobals = {
    n,
    height: relief.height,
    coast: relief.coast,
    cliff: relief.cliff,
    rough: relief.rough,
    perm: relief.perm,
    moisture,
    rivers: rivers.segments,
    riverIndex: segmentIndex(params.size, rivers.segments, RIVER_BANK),
    roads,
    roadIndex: segmentIndex(params.size, roads, ROAD_BANK),
    sites,
    siteIndex: buildIndex(params.size, sites.length / 5, (i, out) => {
      const o = i * 5
      const reach = siteOuterRadius(sites[o + 3]) + 1
      out[0] = sites[o] - reach
      out[1] = sites[o + 2] - reach
      out[2] = sites[o] + reach
      out[3] = sites[o + 2] + reach
    }),
    spawns: new Float32Array(0),
  }
  globals.spawns = collectSpawns(globals, relief, island, params.size)
  return { params: { seed: params.seed, size: params.size }, globals }
}

/** Arma el mundo con datos ya calculados (para Workers). No recalcula nada. */
export function worldFromGlobals(params: WorldParams, globals: WorldGlobals): World {
  checkParams(params)
  return { params: { seed: params.seed, size: params.size }, globals }
}

function checkParams(p: WorldParams): void {
  if (p.seed >>> 0 !== p.seed) throw new RangeError('seed tiene que ser uint32')
  if (!WORLD_SIZES.includes(p.size)) throw new RangeError('tamaño de mundo desconocido')
}

/** Altura del terreno en metros. Negativa bajo el mar. */
export function heightAt(world: World, x: number, z: number): number {
  return surfaceHeight(world.globals, x, z)
}

/** Superficie del agua en ese punto: 0 en el mar, el nivel del río en su cauce, `null` en seco. */
export function waterLevelAt(world: World, x: number, z: number): number | null {
  const h = surfaceHeight(world.globals, x, z)
  if (feature.riverCore > 0 && feature.riverLevel > 0 && h < feature.riverLevel) return feature.riverLevel
  return h < 0 ? 0 : null
}

export function sitesOf(world: World): Site[] {
  const s = world.globals.sites
  const out: Site[] = []
  for (let o = 0; o < s.length; o += 5) {
    out.push({ kind: SITE_KINDS[s[o + 4]], x: s[o], y: s[o + 1], z: s[o + 2], radius: s[o + 3] })
  }
  return out
}

interface Islands { label: Int32Array; area: number[] }

function labelIslands(r: Relief): Islands {
  const { n, coast } = r
  const label = new Int32Array(n * n).fill(-1)
  const stack = new Int32Array(n * n)
  const area: number[] = []
  for (let s = 0; s < label.length; s++) {
    if (coast[s] <= 0 || label[s] >= 0) continue
    const id = area.length
    let top = 0
    let cells = 0
    stack[top++] = s
    label[s] = id
    while (top > 0) {
      const i = stack[--top]
      cells++
      for (let k = 0; k < 4; k++) {
        const x = (i % n) + NX[k]
        const z = Math.floor(i / n) + NZ[k]
        if (x < 0 || z < 0 || x >= n || z >= n) continue
        const j = z * n + x
        if (coast[j] <= 0 || label[j] >= 0) continue
        label[j] = id
        stack[top++] = j
      }
    }
    area.push(cells)
  }
  return { label, area }
}

/** Playas de la isla principal con salida caminable hacia adentro. */
function collectSpawns(g: WorldGlobals, r: Relief, islands: Islands, size: number): Float32Array {
  const { n } = g
  let main = 0
  for (let k = 1; k < islands.area.length; k++) if (islands.area[k] > islands.area[main]) main = k
  const half = size * 0.5
  const out: number[] = []
  for (const strict of [true, false]) {
    for (let iz = 2; iz < n - 2; iz++) {
      for (let ix = 2; ix < n - 2; ix++) {
        const i = iz * n + ix
        const d = r.coast[i]
        if (islands.label[i] !== main || d < 14 || d > 48) continue
        const x = ix * CELL - half
        const z = iz * CELL - half
        const facing = walkableInland(g, x, z, strict ? 0.45 : 0.8)
        if (facing >= 0) out.push(x, z, facing)
      }
    }
    if (out.length >= 60) break
  }
  return new Float32Array(out)
}

/** Rumbo (0–15) hacia adentro si el punto es costa seca y se puede salir caminando; si no, -1. */
function walkableInland(g: WorldGlobals, x: number, z: number, maxGrade: number): number {
  const h = surfaceHeight(g, x, z)
  if (h < 0.7 || h > 5 || feature.riverWeight > 0 || feature.siteWeight > 0) return -1
  let best = -1
  let bestHeight = h
  for (let k = 0; k < 16; k += 2) {
    const near = surfaceHeight(g, x + DIR_X[k] * 3, z + DIR_Z[k] * 3)
    if (Math.abs(near - h) > 3 * maxGrade) return -1
    let prev = near
    let ok = true
    for (let s = 2; s <= 12 && ok; s++) {
      const next = surfaceHeight(g, x + DIR_X[k] * s * 4, z + DIR_Z[k] * s * 4)
      if (next < 0.4 || Math.abs(next - prev) > 4 * maxGrade) ok = false
      prev = next
    }
    if (ok && prev > bestHeight) {
      bestHeight = prev
      best = k
    }
  }
  return best
}

/** Lugar de aparición número `n`: siempre el mismo para el mismo mundo, repartidos por la costa. */
export function findSpawn(world: World, n: number): Spawn {
  const { spawns } = world.globals
  const count = spawns.length / 3
  if (count === 0) throw new Error('el mundo no tiene costas caminables')
  const o = (hash32(world.params.seed, n | 0, 81) % count) * 3
  const x = spawns[o]
  const z = spawns[o + 1]
  // Adelante es (-sin yaw, -cos yaw): para mirar al rumbo k·22,5° (x = cos, z = sin), yaw = -90° - k·22,5°.
  const yaw = -TAU * 0.25 - (spawns[o + 2] * TAU) / 16
  sampleFeatures(world.globals, x, z)
  return { x, y: surfaceHeight(world.globals, x, z), z, yaw: yaw < -TAU * 0.5 ? yaw + TAU : yaw }
}

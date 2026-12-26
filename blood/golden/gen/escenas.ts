/**
 * Mundos de prueba que comparten `sim.ts` y `game.ts`. Van en renglones `escena …` del archivo y cada caso los
 * nombra por número: así el terreno y los choques no se repiten en cada uno.
 */
import { createWorld, generateSector, groundFromHeights } from '../../../shared/src/worldgen/index.ts'
import type { Collider, CollisionWorld } from '../../../shared/src/sim/index.ts'
import { b, f, list, n } from './formato.ts'

export type Ground =
  /** a + bx·x + bz·z */
  | { kind: 'plane'; a: number; bx: number; bz: number }
  /** `low` si x < at; si no, `high`. */
  | { kind: 'step'; at: number; low: number; high: number }
  /** Malla de `side` × `side` vértices a 1 m desde (x0, z0), como la de un sector; afuera no hay sector. */
  | { kind: 'mesh'; x0: number; z0: number; side: number; heights: readonly number[] }

export interface Terrain {
  size: number
  ground: Ground
  /** Desde esta x no hay sector. */
  loadedTo: number
  /** Agua a `level` donde x < `to`. */
  water: { level: number; to: number } | null
}
export interface Scene extends Terrain { id: number; colliders: readonly Collider[]; world: CollisionWorld }

function groundAt(t: Terrain, x: number, z: number): number | null {
  if (x >= t.loadedTo) return null
  const g = t.ground
  if (g.kind === 'plane') return g.a + g.bx * x + g.bz * z
  if (g.kind === 'step') return x < g.at ? g.low : g.high
  const lx = x - g.x0
  const lz = z - g.z0
  const last = g.side - 1
  if (!(lx >= 0 && lz >= 0 && lx <= last && lz <= last)) return null
  const ix = Math.min(Math.floor(lx), last - 1)
  const iz = Math.min(Math.floor(lz), last - 1)
  const fx = lx - ix
  const fz = lz - iz
  const at = (dx: number, dz: number): number => g.heights[(iz + dz) * g.side + ix + dx]!
  if (fx + fz <= 1) return at(0, 0) + (at(1, 0) - at(0, 0)) * fx + (at(0, 1) - at(0, 0)) * fz
  return at(1, 1) + (at(0, 1) - at(1, 1)) * (1 - fx) + (at(1, 0) - at(1, 1)) * (1 - fz)
}

export function worldOf(t: Terrain, colliders: readonly Collider[]): CollisionWorld {
  return {
    size: t.size, ground: (x, z) => groundAt(t, x, z), water: (x) => (t.water && x < t.water.to ? t.water.level : null),
    forEachCollider(_x0, _z0, _x1, _z1, cb) { for (const c of colliders) cb(c) },
  }
}
export const scene = (id: number, t: Terrain, colliders: readonly Collider[]): Scene => ({ ...t, id, colliders, world: worldOf(t, colliders) })

export const plane = (a = 0, bx = 0, bz = 0): Ground => ({ kind: 'plane', a, bx, bz })
export const terrain = (ground: Ground = plane(), more: Partial<Terrain> = {}): Terrain =>
  ({ size: 2048, ground, loadedTo: Infinity, water: null, ...more })

/** Un pedazo de un sector de verdad, corrido para que el medio quede en el origen. `rank` 0 = el más empinado. */
export function realGround(rank: number, side: number): Ground {
  const world = createWorld({ seed: 1, size: 4096 })
  const patches: { drop: number; heights: number[] }[] = []
  for (let i = 0; i < 160; i++) {
    const { heights } = generateSector(world, (i * 13) % 64, (i * 29) % 64)
    const part = Array.from({ length: side * side }, (_, k) => heights[(20 + Math.floor(k / side)) * 65 + 20 + (k % side)]!)
    if (part.every((h) => h > 1)) patches.push({ drop: Math.max(...part) - Math.min(...part), heights: part })
  }
  patches.sort((p, q) => q.drop - p.drop)
  const { heights } = patches[rank]!
  const middle = groundFromHeights(new Float32Array(65 * 65).fill(heights[(side * side - 1) / 2]!), 1, 1)
  return { kind: 'mesh', x0: -(side - 1) / 2, z0: -(side - 1) / 2, side, heights: heights.map((h) => Math.fround(h - middle)) }
}

/** `0 x y z radio alto id` · `1 x y z yaw hx hy hz id atravesable` · `2 x y z yaw inner hy id`. */
export function writeCollider(c: Collider, num: (v: number) => string = f): string {
  const at = [num(c.x), num(c.y), num(c.z)]
  if (c.kind === 'cylinder') return ['0', ...at, num(c.radius), num(c.height), n(c.id)].join(' ')
  if (c.kind === 'prism') return ['2', ...at, num(c.yaw), num(c.inner), num(c.hy), n(c.id)].join(' ')
  return ['1', ...at, num(c.yaw), num(c.hx), num(c.hy), num(c.hz), n(c.id), b(c.passable === true)].join(' ')
}

export const TERRAIN_NOTES = [
  'Terreno: lado del mundo, suelo, x desde donde no hay sector, y - o el agua (nivel y hasta qué x).',
  'Suelo: 0 a bx bz = a + bx x + bz z | 1 at low high = escalón en x | 2 x0 z0 lado y las alturas f32 = malla de 1 m con la diagonal del juego.',
  'Collider: 0 x y z radio alto id | 1 x y z yaw hx hy hz id atravesable | 2 x y z yaw inner hy id.',
]
export function writeTerrain(t: Terrain): string {
  const g = t.ground
  const ground = g.kind === 'plane' ? ['0', f(g.a), f(g.bx), f(g.bz)]
    : g.kind === 'step' ? ['1', f(g.at), f(g.low), f(g.high)]
      : ['2', f(g.x0), f(g.z0), n(g.side), ...g.heights.map(f)]
  return [f(t.size), ...ground, f(t.loadedTo), t.water ? `${f(t.water.level)} ${f(t.water.to)}` : '-'].join(' ')
}
export const writeColliders = (colliders: readonly Collider[]): string => list(colliders, (c) => writeCollider(c))

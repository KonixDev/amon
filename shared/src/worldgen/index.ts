/** Generación determinista del mundo. Reglas en docs/CONTRATOS.md §4. */
export * from './types.ts'
export { createWorld, worldFromGlobals, heightAt, waterLevelAt, sitesOf, findSpawn } from './world.ts'
export { generateSector, generateTile, groundFromHeights } from './sector.ts'
export { hashSector } from './hash.ts'
import { forestDensity } from './sample.ts'
import type { World } from './types.ts'

/** Bosque 0–1 en un punto; `h` es su altura. Sirve para el mapa y el relieve lejano. */
export function forestAt(world: World, x: number, z: number, h: number): number {
  return forestDensity(world.globals, x, z, h)
}

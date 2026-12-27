/**
 * El mundo contra el que corre una herramienta que sirve para los dos juegos: si el servidor (`AMON_SERVIDOR`) o el cliente
 * (`AMON_CLIENT`) es el de Blood, el de `blood/mundo`; si no, el del TypeScript. Las que son siempre de Blood importan
 * `blood/mundo` directo.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { SiteKind } from '../blood/mundo/index.ts'
import type * as Shared from '../shared/src/worldgen/index.ts'

const client = process.env['AMON_CLIENT']
/** El cliente de Blood se reconoce por su módulo: el de TypeScript no tiene. */
export const isBlood = Boolean(process.env['AMON_SERVIDOR']) || (client !== undefined && existsSync(join(client, 'worker.wasm')))

type Source = Pick<typeof Shared, 'createWorld' | 'heightAt' | 'waterLevelAt' | 'forestAt' | 'findSpawn' | 'generateSector' | 'generateTile' | 'groundFromHeights'>
  & { sitesOf: (world: Shared.World) => { kind: SiteKind; x: number; y: number; z: number; radius: number }[] }
  & { WORLDGEN_VERSION: number }
const source: Source = isBlood
  ? await import('../blood/mundo/index.ts')
  : { ...await import('../shared/src/worldgen/index.ts'), WORLDGEN_VERSION: (await import('../shared/src/config.ts')).WORLDGEN_VERSION }

export const { createWorld, heightAt, waterLevelAt, forestAt, sitesOf, findSpawn, generateSector, generateTile, groundFromHeights, WORLDGEN_VERSION } = source
/** Los números son los mismos en los dos. */
export { PropKind } from '../shared/src/worldgen/types.ts'
export type { World, WorldParams } from '../shared/src/worldgen/types.ts'

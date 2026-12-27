/** Lo suelto del campo, que se repite por miles: rocas grandes, tambores, chatarra, autos, postes y botes. La forma y la pintura salen de `blender/wild.py`. */
import { join } from 'node:path'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { type PackOptions, packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { modelGltf } from './polyhaven.ts'
import { rawMaterial } from './trees.ts'

interface Recipe {
  /** Escaneos de Poly Haven, y a qué tamaño de textura. */
  scans: readonly string[]
  /** Texturas que se proyectan sobre lo hecho por código. */
  tiles: readonly string[]
  /** LOD0, LOD1 y LOD2. */
  limits: readonly number[]
}

const RUSTY = ['green_metal_rust', 'rust_coarse_01', 'rusty_metal_04'] as const

export const WILD: Readonly<Record<string, Recipe>> = {
  boulder: { scans: ['namaqualand_boulder_03', 'namaqualand_boulder_04'], tiles: [], limits: [5000, 1200, 250] },
  crag: { scans: ['boulder_01', 'namaqualand_boulder_03'], tiles: [], limits: [5000, 1200, 250] },
  slab: { scans: ['namaqualand_boulder_03', 'namaqualand_boulder_04'], tiles: [], limits: [3000, 700, 160] },
  barrel: { scans: [], tiles: RUSTY, limits: [1200, 350, 80] },
  junk: { scans: ['old_tyre'], tiles: [...RUSTY, 'rough_wood'], limits: [4000, 1000, 250] },
  car: { scans: [], tiles: [...RUSTY, 'rough_wood'], limits: [9000, 2200, 450] },
  van: { scans: [], tiles: [...RUSTY, 'rough_wood'], limits: [9000, 2200, 450] },
  pole: { scans: [], tiles: ['rough_wood', 'rust_coarse_01', 'rusty_metal_04'], limits: [1200, 350, 60] },
  boat: { scans: [], tiles: ['rough_wood', 'wood_peeling_paint_weathered', 'rust_coarse_01', 'rusty_metal_04'], limits: [3500, 900, 200] },
}
const WILD_ROCKS: readonly string[] = ['boulder', 'crag', 'slab']

/** La piedra a 2048 pesa: se aprieta más que lo demás (la aguja, toda grietas, todavía más), y la rugosidad, que casi no cambia, va a la mitad. */
const ROCK_QUALITY: Readonly<Record<string, readonly [color: number, normal: number]>> = { boulder: [62, 54], crag: [48, 34], slab: [62, 54] }
function rockMaps(name: string): NonNullable<PackOptions['maps']> {
  const [color, normal] = ROCK_QUALITY[name] ?? [62, 54]
  return { color: { size: 2048, quality: color }, normal: { size: 2048, quality: normal }, orm: { size: 1024, quality: 75 } }
}

/** `AMON_ASSETS_SOLO=car,van` rehace solo esos. */
const ONLY = process.env['AMON_ASSETS_SOLO']?.split(',')

export async function buildWild(): Promise<void> {
  const raw = ensureDir(rawDir('wild'))
  const jobs = Object.entries(WILD).filter(([name]) => ONLY?.includes(name) ?? true)
  const used = (pick: (recipe: Recipe) => readonly string[]): string[] => [...new Set(jobs.flatMap(([, recipe]) => pick(recipe)))]
  await Promise.all([
    ...jobs.flatMap(([name, { scans }]) => scans.map((id) => modelGltf(id, WILD_ROCKS.includes(name) ? '2k' : '1k'))),
    ...used((recipe) => recipe.tiles).map((id) => rawMaterial(id, raw, `tile_${id}`)),
  ])
  await Promise.all(jobs.map(([name, { limits }]) => runBlender('wild.py', [SOURCE_DIR, raw, name, limits.join(',')])))
  // De a uno: empaquetar mezclado con Blender hace caer a Bun cada tanto.
  for (const [name] of jobs) {
    const target = join(ASSETS_DIR, 'models/wild', `${name}.glb`)
    await packModel(join(raw, `${name}.glb`), target, { textureSize: { [name]: 1024 }, ...(WILD_ROCKS.includes(name) ? { maps: rockMaps(name) } : {}) })
  }
}

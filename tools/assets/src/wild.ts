/** Lo suelto del campo, que se repite por miles: rocas grandes, tambores, chatarra, autos, postes y botes. La forma y la pintura salen de `blender/wild.py`. */
import { join } from 'node:path'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { CLIFFS, shapeCliffs, writeCliffBoxes } from './cliffs.ts'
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
  // Acantilados: formas de GeoloJS (`cliffs.ts`).
  cliff_blocks: { scans: [], tiles: ['marble_cliff_02'], limits: [6000, 1500, 320] },
  cliff_beds: { scans: [], tiles: ['marble_cliff_02'], limits: [5000, 1300, 280] },
  cliff_slate: { scans: [], tiles: ['marble_cliff_02'], limits: [5000, 1300, 280] },
  cliff_alcove: { scans: [], tiles: ['marble_cliff_02'], limits: [5000, 1300, 280] },
  cliff_pillar: { scans: [], tiles: ['marble_cliff_02'], limits: [4500, 1100, 240] },
  fallen_block: { scans: [], tiles: ['marble_cliff_02'], limits: [1600, 450, 120] },
  rubble: { scans: [], tiles: ['marble_cliff_02'], limits: [3200, 900, 240] },
  sea_arch: { scans: [], tiles: ['marble_cliff_02'], limits: [7000, 1800, 420] },
}
const WILD_ROCKS: readonly string[] = ['boulder', 'crag', 'slab']
/** La pared y el suelo del pie son la misma roca: la textura es la del terreno (`terrain.ts`). */
const CLIFF_ROCK = 'marble_cliff_02'

/** La piedra a 2048 pesa: se aprieta más que lo demás (la aguja, toda grietas, todavía más), y la rugosidad, que casi no cambia, va a la mitad. */
const ROCK_QUALITY: Readonly<Record<string, readonly [color: number, normal: number]>> = { boulder: [62, 54], crag: [48, 34], slab: [62, 54], cliff_blocks: [34, 22], cliff_beds: [34, 22], cliff_slate: [34, 22], sea_arch: [36, 26] }
/** Piezas de acantilado chicas o que se ven poco: la mitad de lámina. */
const SMALL_ROCKS: readonly string[] = ['cliff_alcove', 'cliff_pillar', 'fallen_block', 'rubble']
function rockMaps(name: string): NonNullable<PackOptions['maps']> {
  if (SMALL_ROCKS.includes(name)) return { color: { size: 1024, quality: 72 }, normal: { size: 1024, quality: 66 }, orm: { size: 512, quality: 75 } }
  const [color, normal] = ROCK_QUALITY[name] ?? [62, 54]
  return { color: { size: 2048, quality: color }, normal: { size: 2048, quality: normal }, orm: { size: 1024, quality: 75 } }
}

/** `AMON_ASSETS_SOLO=car,van` rehace solo esos; con `AMON_ASSETS_PASO=empaquetar`, sin volver a abrir Blender (para ajustar pesos). */
const PACK_ONLY = process.env['AMON_ASSETS_PASO'] === 'empaquetar'
const ONLY = process.env['AMON_ASSETS_SOLO']?.split(',')

async function modelWild(jobs: readonly [string, Recipe][], raw: string): Promise<void> {
  const used = (pick: (recipe: Recipe) => readonly string[]): string[] => [...new Set(jobs.flatMap(([, recipe]) => pick(recipe)))]
  await Promise.all([
    ...jobs.flatMap(([name, { scans }]) => scans.map((id) => modelGltf(id, WILD_ROCKS.includes(name) ? '2k' : '1k'))),
    ...used((recipe) => recipe.tiles).map((id) => rawMaterial(id, raw, `tile_${id}`, 0, id === CLIFF_ROCK ? 2048 : 1024)),
    shapeCliffs(jobs.map(([name]) => name).filter((name) => CLIFFS.includes(name)), raw),
  ])
  await Promise.all(jobs.map(([name, { limits }]) => runBlender('wild.py', [SOURCE_DIR, raw, name, limits.join(',')])))
}

export async function buildWild(): Promise<void> {
  const raw = ensureDir(rawDir('wild'))
  const jobs = Object.entries(WILD).filter(([name]) => ONLY?.includes(name) ?? true)
  if (!PACK_ONLY) await modelWild(jobs, raw)
  if (jobs.some(([name]) => CLIFFS.includes(name))) await writeCliffBoxes(raw)
  // De a uno: empaquetar mezclado con Blender hace caer a Bun cada tanto.
  for (const [name] of jobs) {
    const target = join(ASSETS_DIR, 'models/wild', `${name}.glb`)
    await packModel(join(raw, `${name}.glb`), target, { textureSize: { [name]: 1024 }, ...(WILD_ROCKS.includes(name) || CLIFFS.includes(name) ? { maps: rockMaps(name) } : {}) })
  }
}

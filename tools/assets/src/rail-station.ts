import { join } from 'node:path'
import { runBlender, rawDir } from './blender.ts'
import { type ModelInfo, gltfIO, inspectModel, packModel } from './glb.ts'
import { ASSETS_DIR, CACHE_DIR } from './paths.ts'
import { modelGltf } from './polyhaven.ts'

/** Lo escaneado que acompaña a la estación; el resto es geometría por código (`blender/sites/rail_station.py`). */
export const RAIL_STATION_SOURCES = [
  'Barrel_01', 'Barrel_02', 'barrel_03', 'wooden_crate_01', 'wooden_crate_02', 'Lantern_01', 'vintage_suitcase', 'drawer_cabinet',
  'utility_box_01', 'painted_wooden_chair_01', 'WoodenTable_01', 'wooden_bookshelf_worn', 'old_tyre', 'hand_truck',
] as const

export const RAIL_STATION_MODEL = 'models/sites/rail_station.glb'
const LIMITS = { LOD0: 430_000, LOD1: 80_000 } as const
const CHUNK_LIMIT = 60_000

/**
 * Deja el crudo listo para `packModel`: medidas a 1/2048 (comprimen a menos de la mitad) y cada material con su seña,
 * porque sin textura son todos iguales y `dedup` los juntaría en uno solo.
 */
async function prepare(raw: string): Promise<string> {
  const io = await gltfIO()
  const doc = await io.read(raw)
  for (const material of doc.getRoot().listMaterials()) material.setExtras({ surface: material.getName() })
  const rounded = new Set<unknown>()
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      for (const semantic of ['POSITION', 'TEXCOORD_0']) {
        const accessor = primitive.getAttribute(semantic)
        const values = accessor?.getArray()
        if (!accessor || !values || rounded.has(accessor)) continue
        accessor.setArray(values.map((value) => Math.round(value * 2048) / 2048))
        rounded.add(accessor)
      }
    }
  }
  const ready = raw.replace(/\.glb$/, '.ready.glb')
  await io.write(ready, doc)
  return ready
}

/** Comprime el `.glb` crudo y controla los topes por trozo y por nivel. */
export async function packRailStation(raw: string): Promise<ModelInfo> {
  const target = join(ASSETS_DIR, RAIL_STATION_MODEL)
  const small = Object.fromEntries([...RAIL_STATION_SOURCES, 'Lantern_01_brass', 'vintage_suitcase_01', 'vintage_suitcase_02', 'leaf_weed'].map((name) => [name, 512]))
  // El relieve y el brillo de lo escaneado van a 256: son cosas chicas, y así la playa entera entra en 9 MB.
  await packModel(await prepare(raw), target, { textureSize: small, steps: { position: 1024, uv: 512, normal: 63 }, maps: { normal: { size: 256, quality: 82 }, orm: { size: 256, quality: 78 } } })
  const info = await inspectModel(target)
  for (const [level, limit] of Object.entries(LIMITS)) {
    const chunks = info.lods.filter((lod) => lod.name.endsWith(level))
    const total = chunks.reduce((sum, chunk) => sum + chunk.triangles, 0)
    if (total === 0 || total > limit) throw new Error(`${level}: ${total} triángulos, tope ${limit}`)
    const big = chunks.find((chunk) => chunk.triangles > CHUNK_LIMIT)
    if (big) throw new Error(`${big.name}: ${big.triangles} triángulos, tope ${CHUNK_LIMIT}`)
  }
  const missing = ['corrugated_rust', 'corrugated_grey', 'planks_weathered', 'timber_dark', 'metal_rust', 'glass_dirty', 'lamp_glow'].filter((name) => !info.materials.includes(name))
  if (missing.length) throw new Error(`Faltan materiales: ${missing.join(', ')}`)
  return info
}

export async function buildRailStation(): Promise<ModelInfo> {
  const out = rawDir('rail_station')
  await Promise.all(RAIL_STATION_SOURCES.map((id) => modelGltf(id)))
  await runBlender('sites/rail_station.py', [join(CACHE_DIR, 'polyhaven'), out, join(ASSETS_DIR, '..', 'blood', 'sites', 'rail_station.blood')])
  return packRailStation(join(out, 'rail_station.glb'))
}

if (import.meta.main) {
  const raw = process.argv[2]
  const info = await (raw ? packRailStation(raw) : buildRailStation())
  console.log(JSON.stringify(info, null, 1))
}

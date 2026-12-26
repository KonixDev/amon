import { join } from 'node:path'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { modelGltf } from './polyhaven.ts'

const ROCKS = ['rock_small', 'rock_medium', 'rock_large', 'stone_node', 'metal_node', 'sulfur_node'] as const
/** Un juego de piedras con liquen: de cada una sale un objeto (`ROCKS` en `rocks.py`). */
const SCAN = 'rock_moss_set_02'

export async function buildRocks(): Promise<void> {
  const raw = ensureDir(rawDir('rocks'))
  await modelGltf(SCAN, '2k')
  await Promise.all(ROCKS.map(async (name) => {
    await runBlender('rocks.py', [SOURCE_DIR, raw, name])
    await packModel(join(raw, `${name}.glb`), join(ASSETS_DIR, 'models/rocks', `${name}.glb`), { textureSize: { [name]: 2048 } })
  }))
}

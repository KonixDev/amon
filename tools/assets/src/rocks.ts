import { join } from 'node:path'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { modelGltf } from './polyhaven.ts'

const ROCKS = ['rock_small', 'rock_medium', 'rock_large', 'stone_node', 'metal_node', 'sulfur_node'] as const
const SCANS = ['boulder_01', ...[2, 3, 4, 5, 6].map((n) => `namaqualand_boulder_0${n}`)]

export async function buildRocks(): Promise<void> {
  const raw = ensureDir(rawDir('rocks'))
  await Promise.all(SCANS.map((id) => modelGltf(id)))
  await Promise.all(ROCKS.map(async (name) => {
    await runBlender('rocks.py', [SOURCE_DIR, raw, name])
    await packModel(join(raw, `${name}.glb`), join(ASSETS_DIR, 'models/rocks', `${name}.glb`))
  }))
}

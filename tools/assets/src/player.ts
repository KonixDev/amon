import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { prepareMaterials } from './gear.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { animationLibrary } from './quaternius.ts'

const CLOTHES = {
  jacket: { source: 'rough_linen', saturation: 0.35, brightness: 0.4, hue: 215 },
  trousers: { source: 'denim_fabric_03', saturation: 0.25, brightness: 0.6 },
  leather: { source: 'fabric_leather_02', saturation: 0.25, brightness: 0.3 },
  knit: { source: 'knitted_fleece', saturation: 0.6, brightness: 0.7 },
} as const

export async function buildPlayer(): Promise<void> {
  const raw = ensureDir(rawDir('player'))
  const [source] = await Promise.all([animationLibrary(), prepareMaterials(CLOTHES, raw)])
  await runBlender('player.py', [source, raw])
  await packModel(join(raw, 'player.glb'), join(ASSETS_DIR, 'models/player/player.glb'), {
    textureSize: { jacket: 512, trousers: 512, leather: 512, knit: 512 },
  })
}

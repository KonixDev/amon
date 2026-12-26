import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { prepareMaterials } from './gear.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { animationLibrary } from './quaternius.ts'
import { rocketbox } from './rocketbox.ts'

/** Lo que se le suma al cuerpo: gorro, cuello y manta de lana; mochila y correas de lona. */
const CLOTHES = {
  knit: { source: 'knitted_fleece', saturation: 0.5, brightness: 0.95 },
  canvas: { source: 'hessian_230', saturation: 0.55, brightness: 0.62 },
} as const

export async function buildPlayer(): Promise<void> {
  const raw = ensureDir(rawDir('player'))
  const [clips, person] = await Promise.all([animationLibrary(), rocketbox('Professions', 'Gardener_Male_01', 'm106'), prepareMaterials(CLOTHES, raw)])
  await runBlender('player.py', [clips, raw, person])
  await packModel(join(raw, 'player.glb'), join(ASSETS_DIR, 'models/player/player.glb'), {
    textureSize: { body: 2048, leather: 2048, head: 1024, knit: 512, canvas: 512 },
    dyed: ['body', 'leather'],
  })
}

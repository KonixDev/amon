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

let raw: Promise<string> | undefined

/** Arma el cuerpo crudo (una vez por corrida) y devuelve su carpeta: `player.glb`, `body.blend` y los mapas. */
export function rawPlayer(): Promise<string> {
  raw ??= (async () => {
    const dir = ensureDir(rawDir('player'))
    const [clips, person] = await Promise.all([animationLibrary(), rocketbox('Professions', 'Gardener_Male_01', 'm106'), prepareMaterials(CLOTHES, dir)])
    await runBlender('player.py', [clips, dir, person])
    return dir
  })()
  return raw
}

export async function buildPlayer(): Promise<void> {
  await packModel(join(await rawPlayer(), 'player.glb'), join(ASSETS_DIR, 'models/player/player.glb'), {
    textureSize: { body: 2048, leather: 2048, head: 1024, knit: 512, canvas: 512 },
    dyed: ['body', 'leather'],
  })
}

/** La ropa que se ponen los jugadores: `blender/clothes.py` la junta, a medida de los cuerpos de `player.ts`. */
import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { type Look, prepareMaterials } from './gear.ts'
import { packModel } from './glb.ts'
import { rawOutfit } from './guards.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { PEOPLE, rawPerson } from './player.ts'

/** Telas y chapa de lo que se arma por código: sombreros y chaleco. */
export const CLOTHES: Readonly<Record<string, Look>> = {
  sherpa: { source: 'knitted_fleece', saturation: 0.75, brightness: 1.25 },
  wool: { source: 'knitted_fleece', saturation: 1.1, brightness: 0.72, hue: 165 },
  straw: { source: 'hessian_230', saturation: 1.5, brightness: 1.35, hue: 6 },
  band: { source: 'brown_leather', saturation: 0.5, brightness: 0.45 },
  plate: { source: 'rusty_metal_04', saturation: 0.55, brightness: 0.8, metal: 0.55 },
  strap: { source: 'brown_leather', saturation: 0.7, brightness: 0.55 },
  /** Lo de abajo de las chapas. */
  canvas: { source: 'hessian_230', saturation: 0.6, brightness: 0.6 },
}
/** Las que salen de un modelo de grab3d, con su textura propia (`coat_cloth`…). */
export const CUT_GARMENTS = ['coat', 'pants', 'boots'] as const
export const GARMENTS = ['wool_hat', 'straw_hat', 'coat', 'metal_vest', 'pants', 'boots'] as const
const SIZES = { sherpa: 512, wool: 512, straw: 512, band: 256, plate: 512, strap: 256, canvas: 512, coat_cloth: 1024, pants_cloth: 1024, boots_cloth: 512 }

export const clothesIconPath = (name: string): string => join(rawDir('items'), `icon_${name}.packed.glb`)

export async function buildClothes(): Promise<void> {
  const raw = ensureDir(rawDir('clothes'))
  ensureDir(rawDir('items'))
  await Promise.all([prepareMaterials(CLOTHES, raw), ...PEOPLE.map(rawPerson), ...CUT_GARMENTS.map(rawOutfit)])
  await runBlender('clothes.py', [raw, rawDir(''), ...PEOPLE])
  await packClothes()
}

/** Empaqueta lo que dejó Blender: la ropa puesta, la miniatura para la mano y el modelo del ícono. */
export async function packClothes(): Promise<void> {
  const raw = rawDir('clothes')
  const maps = { orm: { size: 256, quality: 80 } }
  const options = { textureSize: SIZES, keepNames: true, maps, steps: { position: 4096, uv: 4096, normal: 512 } }
  await packModel(join(raw, 'clothes.glb'), join(ASSETS_DIR, 'models/player/clothes.glb'), options)
  const small = { ...options, hideFar: true, textureSize: Object.fromEntries(Object.keys(SIZES).map((name) => [name, 256])), maps: { orm: { size: 128, quality: 80 } } }
  for (const name of GARMENTS) await packModel(join(raw, `mini_${name}.glb`), join(ASSETS_DIR, `models/weapons/${name}.glb`), small)
  for (const name of GARMENTS) await packModel(join(raw, `icon_${name}.glb`), clothesIconPath(name), options)
}

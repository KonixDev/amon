/** La ropa que se ponen los jugadores (etapa 3): `blender/clothes.py` la arma sobre el cuerpo ya terminado. */
import { join } from 'node:path'
import { Document } from '@gltf-transform/core'
import { rawDir, runBlender } from './blender.ts'
import { type Look, prepareMaterials } from './gear.ts'
import { gltfIO, packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'

export const CLOTHES: Readonly<Record<string, Look>> = {
  /** Gabardina encerada, color yerba tostada. */
  coat: { source: 'denim_fabric', saturation: 0.95, brightness: 0.95, hue: -178 },
  sherpa: { source: 'knitted_fleece', saturation: 0.75, brightness: 1.25 },
  wool: { source: 'knitted_fleece', saturation: 1.1, brightness: 0.72, hue: 165 },
  straw: { source: 'hessian_230', saturation: 1.5, brightness: 1.35, hue: 6 },
  band: { source: 'brown_leather', saturation: 0.5, brightness: 0.45 },
  quilt: { source: 'denim_fabric', saturation: 0.18, brightness: 0.72 },
  patch: { source: 'brown_leather', saturation: 0.6, brightness: 0.75 },
  boot: { source: 'brown_leather', saturation: 0.95, brightness: 0.85 },
  sole: { source: 'brown_leather', saturation: 0.1, brightness: 0.2 },
  plate: { source: 'rusty_metal_04', saturation: 0.55, brightness: 0.8, metal: 0.55 },
  strap: { source: 'brown_leather', saturation: 0.7, brightness: 0.55 },
}
export const GARMENTS = ['wool_hat', 'straw_hat', 'coat', 'metal_vest', 'pants', 'boots'] as const
const SIZES = { coat: 512, sherpa: 512, wool: 512, straw: 512, band: 256, quilt: 512, patch: 256, boot: 512, sole: 128, plate: 512, strap: 256 }

/** El cuerpo sin comprimir ni pintar: Blender no lee Meshopt. */
async function plainBody(target: string): Promise<void> {
  const io = await gltfIO()
  const doc: Document = await io.read(join(ASSETS_DIR, 'models/player/player.glb'))
  for (const material of doc.getRoot().listMaterials()) material.setBaseColorTexture(null).setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null)
  for (const texture of doc.getRoot().listTextures()) texture.dispose()
  for (const extension of doc.getRoot().listExtensionsUsed()) extension.dispose()
  await io.write(target, doc)
}

export const clothesIconPath = (name: string): string => join(rawDir('items'), `icon_${name}.packed.glb`)

export async function buildClothes(): Promise<void> {
  const raw = ensureDir(rawDir('clothes'))
  ensureDir(rawDir('items'))
  const body = join(raw, 'body.glb')
  await Promise.all([plainBody(body), prepareMaterials(CLOTHES, raw)])
  await runBlender('clothes.py', [raw, raw, body])
  const options = { textureSize: SIZES, keepNames: true, steps: { position: 4096, uv: 2048, normal: 512 } }
  await packModel(join(raw, 'clothes.glb'), join(ASSETS_DIR, 'models/player/clothes.glb'), options)
  const small = { ...options, hideFar: true, textureSize: Object.fromEntries(Object.keys(CLOTHES).map((name) => [name, 256])) }
  for (const name of GARMENTS) await packModel(join(raw, `mini_${name}.glb`), join(ASSETS_DIR, `models/weapons/${name}.glb`), small)
  for (const name of GARMENTS) await packModel(join(raw, `icon_${name}.glb`), clothesIconPath(name), options)
}

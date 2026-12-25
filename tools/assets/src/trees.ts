import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { textureMap } from './polyhaven.ts'

const SPECIES = ['pine_a', 'pine_b', 'pine_c', 'dead_tree', 'bush'] as const
const FOLIAGE = ['needles_spruce', 'needles_pine', 'leaves_bush'] as const

/** Une oclusión y rugosidad de una textura suelta en el mapa que espera glTF. */
export async function packOrm(id: string, target: string, metal = 0): Promise<void> {
  const [ao, rough] = await Promise.all([textureMap(id, 'AO'), textureMap(id, 'Rough')])
  const plane = (path: string): Promise<Buffer> =>
    sharp(path).resize(1024, 1024, { fit: 'fill' }).toColourspace('b-w').extractChannel(0).raw().toBuffer()
  const [r, g] = await Promise.all([plane(ao), plane(rough)])
  const pixels = Buffer.alloc(1024 * 1024 * 3, metal)
  for (let i = 0; i < 1024 * 1024; i++) {
    pixels[i * 3] = r[i] ?? 255
    pixels[i * 3 + 1] = g[i] ?? 255
  }
  await sharp(pixels, { raw: { width: 1024, height: 1024, channels: 3 } }).png().toFile(target)
}

/** Deja una textura de Poly Haven lista como material `name` dentro de la carpeta cruda. */
export async function rawMaterial(id: string, dir: string, name: string, metal = 0): Promise<void> {
  ensureDir(dir)
  copyFileSync(await textureMap(id, 'Diffuse'), join(dir, `${name}.color.jpg`))
  copyFileSync(await textureMap(id, 'nor_gl'), join(dir, `${name}.normal.jpg`))
  await packOrm(id, join(dir, `${name}.orm.png`), metal)
}

export async function buildTrees(): Promise<void> {
  const raw = ensureDir(rawDir('trees'))
  const out = ensureDir(join(ASSETS_DIR, 'models/trees'))
  await rawMaterial('pine_bark', raw, 'bark')
  await rawMaterial('pine_bark', raw, 'bark_dead')
  await sharp(join(raw, 'bark.color.jpg'))
    .modulate({ saturation: 0.55, brightness: 0.85 })
    .png()
    .toFile(join(raw, 'bark.color.png'))
  // Madera muerta: gris y lavada por el viento.
  await sharp(join(raw, 'bark.color.jpg'))
    .modulate({ saturation: 0.25, brightness: 1.0 })
    .png()
    .toFile(join(raw, 'bark_dead.color.png'))
  await Promise.all(FOLIAGE.map((name) => runBlender('trees.py', [SOURCE_DIR, raw, name])))
  await Promise.all(SPECIES.map(async (name) => {
    await runBlender('trees.py', [SOURCE_DIR, raw, name])
    await packModel(join(raw, `${name}.glb`), join(out, `${name}.glb`), {
      cutout: FOLIAGE,
      textureSize: { bark: 512, bark_dead: 512 },
    })
    for (const [suffix, quality] of [['', 86], ['_normal', 84]] as const) {
      await sharp(join(raw, `${name}_impostor${suffix}.png`))
        .webp({ quality, alphaQuality: 90, effort: 5, smartSubsample: true })
        .toFile(join(out, `${name}_impostor${suffix}.webp`))
    }
  }))
}

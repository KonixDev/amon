import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { modelGltf, textureMap } from './polyhaven.ts'

const SPECIES = ['pine_a', 'pine_b', 'pine_c', 'dead_tree', 'bush'] as const
/** Renovales escaneados de los que salen las ramitas (`SCANS` en `trees.py`). */
const SCANS = ['fir_sapling', 'pine_sapling_small'] as const
/** Lado de la corteza: el tronco se mira de cerca. */
const BARK = 2048
/** Lo que hay tirado en el bosque, sin choque, y el escaneo de cada uno (`PIECES` en `floor.py`). */
const FLOOR = { fallen_log: 'dead_tree_trunk_02', stump: 'tree_stump_01' } as const
const FOLIAGE = ['needles_spruce', 'needles_pine', 'leaves_bush'] as const

/** Une oclusión y rugosidad de una textura suelta en el mapa que espera glTF. */
export async function packOrm(id: string, target: string, metal = 0, side = 1024): Promise<void> {
  const [ao, rough] = await Promise.all([textureMap(id, 'AO', side > 1024 ? '2k' : '1k'), textureMap(id, 'Rough', side > 1024 ? '2k' : '1k')])
  const plane = (path: string): Promise<Buffer> =>
    sharp(path).resize(side, side, { fit: 'fill' }).toColourspace('b-w').extractChannel(0).raw().toBuffer()
  const [r, g] = await Promise.all([plane(ao), plane(rough)])
  const pixels = Buffer.alloc(side * side * 3, metal)
  for (let i = 0; i < side * side; i++) {
    pixels[i * 3] = r[i] ?? 255
    pixels[i * 3 + 1] = g[i] ?? 255
  }
  await sharp(pixels, { raw: { width: side, height: side, channels: 3 } }).png().toFile(target)
}

/** Deja una textura de Poly Haven lista como material `name` dentro de la carpeta cruda. */
export async function rawMaterial(id: string, dir: string, name: string, metal = 0, side = 1024): Promise<void> {
  ensureDir(dir)
  const size = side > 1024 ? '2k' : '1k'
  copyFileSync(await textureMap(id, 'Diffuse', size), join(dir, `${name}.color.jpg`))
  copyFileSync(await textureMap(id, 'nor_gl', size), join(dir, `${name}.normal.jpg`))
  await packOrm(id, join(dir, `${name}.orm.png`), metal, side)
}

export async function buildTrees(): Promise<void> {
  const raw = ensureDir(rawDir('trees'))
  const out = ensureDir(join(ASSETS_DIR, 'models/trees'))
  await Promise.all(SCANS.map((id) => modelGltf(id, '2k')))
  await rawMaterial('pine_bark', raw, 'bark', 0, BARK)
  await rawMaterial('pine_bark', raw, 'bark_dead', 0, BARK)
  // Corteza húmeda y apagada: el escaneo tira a naranja.
  await sharp(join(raw, 'bark.color.jpg'))
    .modulate({ saturation: 0.34, brightness: 0.74 })
    .png()
    .toFile(join(raw, 'bark.color.png'))
  // Madera muerta: gris y lavada por el viento.
  await sharp(join(raw, 'bark.color.jpg'))
    .modulate({ saturation: 0.14, brightness: 0.88 })
    .png()
    .toFile(join(raw, 'bark_dead.color.png'))
  await Promise.all(FOLIAGE.map((name) => runBlender('trees.py', [SOURCE_DIR, raw, name])))
  await Promise.all(SPECIES.map(async (name) => {
    await runBlender('trees.py', [SOURCE_DIR, raw, name])
    await packModel(join(raw, `${name}.glb`), join(out, `${name}.glb`), {
      cutout: FOLIAGE,
      textureSize: { bark: BARK, bark_dead: BARK, needles_spruce: 2048, needles_pine: 2048 },
    })
    for (const [suffix, quality] of [['', 86], ['_normal', 84]] as const) {
      await sharp(join(raw, `${name}_impostor${suffix}.png`))
        .webp({ quality, alphaQuality: 90, effort: 5, smartSubsample: true })
        .toFile(join(out, `${name}_impostor${suffix}.webp`))
    }
  }))
  await Promise.all(Object.entries(FLOOR).map(async ([name, scan]) => {
    await modelGltf(scan, '2k')
    await runBlender('floor.py', [SOURCE_DIR, raw, name])
    await packModel(join(raw, `${name}.glb`), join(out, `${name}.glb`), { textureSize: { [name]: 2048 } })
  }))
}

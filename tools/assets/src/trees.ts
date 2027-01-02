import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, CACHE_DIR, ensureDir } from './paths.ts'
import { download, modelGltf, textureMap } from './polyhaven.ts'
import { shadeFile } from './trim.ts'
import { ARBOLES, originalOf, sourceOf } from './variantes.ts'

const SPECIES = ['pine_a', 'pine_b', 'pine_c', 'dead_tree', 'bush', 'birch', 'broadleaf', 'acacia', 'cactus', 'dry_shrub', 'dead_tree_1'] as const
type Species = (typeof SPECIES)[number]
/** Renovales escaneados de los que salen las ramitas (`SCANS` en `trees.py`). */
const SCANS = ['fir_sapling', 'pine_sapling_small'] as const
/** Hojas y corteza clara de ambientCG (CC0): `LEAF_SETS` y `birch_bark` en `trees.py`. */
const AMBIENTCG = ['LeafSet007', 'LeafSet024', 'Bark009'] as const
/** Lado de la corteza: el tronco se mira de cerca. */
const BARK = 2048
/** Cuánto se aprieta su relieve: con la calidad de fábrica, el de los tres pinos y el árbol seco pesaba más que todos los animales. */
const BARK_RELIEF = 54
/** El arbusto apenas muestra madera, y los de hoja ancha van más chicos para no pesar. */
const BARK_SIZE: Readonly<Partial<Record<Species, number>>> = { bush: 512, birch: 1024, broadleaf: 768, acacia: 1024, dry_shrub: 512, dead_tree_1: 1024 }
/** Lo que hay tirado en el bosque, sin choque, y el escaneo de cada uno (`PIECES` en `floor.py`). */
const FLOOR = { fallen_log: 'dead_tree_trunk_02', stump: 'tree_stump_01' } as const
/** La lámina del tronco, comprimida como la de los peñascos (`wild.ts`): con la calidad de fábrica pesaba más que tres autos. */
const LOG_MAPS = { color: { size: 2048, quality: 62 }, normal: { size: 2048, quality: 54 }, orm: { size: 1024, quality: 75 } } as const
const FOLIAGE = ['needles_spruce', 'needles_pine', 'leaves_bush', 'leaves_birch', 'leaves_broad', 'leaves_acacia', 'leaves_dry'] as const
/** Lo que se dibuja antes que el árbol, y para cuáles. */
const DRAWN: Readonly<Record<(typeof FOLIAGE)[number] | 'bark_birch' | 'cactus_skin', readonly Species[]>> = {
  needles_spruce: ['pine_a'],
  needles_pine: ['pine_b', 'pine_c'],
  leaves_bush: ['bush'],
  leaves_birch: ['birch'],
  leaves_broad: ['broadleaf'],
  leaves_acacia: ['acacia'],
  leaves_dry: ['dry_shrub'],
  bark_birch: ['birch'],
  cactus_skin: ['cactus'],
}

/** Baja un material de ambientCG y deja sus mapas de 1K en `ambientcg/<id>/`. */
export async function ambientMaps(id: string): Promise<void> {
  const dir = ensureDir(join(CACHE_DIR, 'ambientcg', id))
  const zip = await download(`https://ambientcg.com/get?file=${id}_1K-JPG.zip`, join(dir, `${id}.zip`))
  const unzip = Bun.spawnSync(['unzip', '-qoj', zip, `${id}_1K-JPG_*.jpg`, '-d', dir])
  if (unzip.exitCode !== 0) throw new Error(`No se pudo abrir ${id} de ambientCG`)
}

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

/** `AMON_TREES=birch,bush` rehace solo esas especies. */
export async function buildTrees(): Promise<void> {
  const raw = ensureDir(rawDir('trees'))
  const out = ensureDir(join(ASSETS_DIR, 'models/trees'))
  const only = process.env.AMON_TREES?.split(',')
  const species = SPECIES.filter((name) => only?.includes(name) ?? true)
  await Promise.all([...SCANS.map((id) => modelGltf(id, '2k')), ...AMBIENTCG.map(ambientMaps)])
  await Promise.all([...new Set(ARBOLES.map(originalOf))].map((entry) => sourceOf(entry, { make: {} })))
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
  // Corteza de copa ancha: gris parda.
  await rawMaterial('bark_brown_02', raw, 'bark_broad')
  await sharp(join(raw, 'bark_broad.color.jpg'))
    .modulate({ saturation: 0.5, brightness: 1.05 })
    .png()
    .toFile(join(raw, 'bark_broad.color.png'))
  // Algarrobo: corteza rajada, parda y seca.
  await rawMaterial('bark_willow_02', raw, 'bark_acacia')
  await sharp(join(raw, 'bark_acacia.color.jpg'))
    .modulate({ saturation: 0.7, brightness: 0.72 })
    .png()
    .toFile(join(raw, 'bark_acacia.color.png'))
  // De acá sale la piel del cardón (`cactus_skin` en `trees.py`).
  await rawMaterial('fever_tree_bark', raw, 'skin')
  const drawn = Object.entries(DRAWN).filter(([, users]) => users.some((name) => species.includes(name)))
  await Promise.all(drawn.map(([name]) => runBlender('trees.py', [SOURCE_DIR, raw, name])))
  await Promise.all(species.map(async (name) => {
    await runBlender('trees.py', [SOURCE_DIR, raw, name])
    const bark = BARK_SIZE[name] ?? BARK
    await packModel(join(raw, `${name}.glb`), join(out, `${name}.glb`), {
      cutout: FOLIAGE,
      textureSize: { bark, bark_dead: bark, bark_birch: bark, bark_broad: bark, bark_acacia: bark, needles_spruce: 2048, needles_pine: 2048, leaves_birch: 2048, leaves_broad: 2048 },
      relief: { bark: BARK_RELIEF, bark_dead: BARK_RELIEF },
    })
    await shadeFile(join(out, `${name}.glb`))
    for (const [suffix, quality] of [['', 86], ['_normal', 84]] as const) {
      await sharp(join(raw, `${name}_impostor${suffix}.png`))
        .webp({ quality, alphaQuality: 90, effort: 5, smartSubsample: true })
        .toFile(join(out, `${name}_impostor${suffix}.webp`))
    }
  }))
  if (only) return
  await Promise.all(Object.entries(FLOOR).map(async ([name, scan]) => {
    await modelGltf(scan, '2k')
    await runBlender('floor.py', [SOURCE_DIR, raw, name])
    await packModel(join(raw, `${name}.glb`), join(out, `${name}.glb`), name === 'fallen_log' ? { maps: LOG_MAPS } : { textureSize: { [name]: 2048 } })
  }))
}

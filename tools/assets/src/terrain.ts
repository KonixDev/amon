import { join } from 'node:path'
import sharp from 'sharp'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { textureMap } from './polyhaven.ts'

export const TERRAIN_SIZE = 1024
/** Las grandes se piden solo con texturas en alta o ultra. */
export const TERRAIN_LARGE = 2048

interface TerrainMaterial {
  source: string
  /** Metros que cubre una repetición (medida del escaneo). */
  meters: number
  saturation: number
  /** Color medio lineal con el que queda el archivo: así cambiar de escaneo no cambia la paleta. */
  average: readonly [number, number, number]
}

/** El orden es el de MATERIALS en shared: es la capa dentro de la texture array. */
export const TERRAIN: Readonly<Record<string, TerrainMaterial>> = {
  // Isla fría y mojada: pasto corto con musgo, barro con piedritas, agujas de pino, ripio, roca con liquen y canto rodado.
  grass: { source: 'sparse_grass', meters: 2, saturation: 0.7, average: [0.124, 0.12, 0.05] },
  dryGrass: { source: 'withered_grass', meters: 2, saturation: 0.7, average: [0.224, 0.19, 0.118] },
  dirt: { source: 'forest_ground_06', meters: 2.1, saturation: 0.7, average: [0.116, 0.1, 0.08] },
  forestFloor: { source: 'forest_leaves_04', meters: 1.8, saturation: 0.6, average: [0.105, 0.093, 0.058] },
  gravel: { source: 'forest_ground_04', meters: 3.15, saturation: 0.6, average: [0.122, 0.114, 0.1] },
  rock: { source: 'mossy_rock', meters: 3, saturation: 0.5, average: [0.168, 0.163, 0.146] },
  sand: { source: 'coast_sand_03', meters: 3, saturation: 0.6, average: [0.155, 0.152, 0.134] },
  snow: { source: 'snow_02', meters: 2, saturation: 0.6, average: [0.634, 0.667, 0.705] },
}

const linear = (v: number): number => (v / 255) ** 2.2

/** Los tres canales llevados al color medio pedido. */
async function paint(path: string, size: number, material: TerrainMaterial): Promise<Buffer> {
  const pixels = await sharp(path).resize(size, size, { fit: 'fill' }).removeAlpha().toColourspace('srgb')
    .modulate({ saturation: material.saturation }).raw({ depth: 'uchar' }).toBuffer()
  // Dos vueltas: lo que se corta en el blanco corre un poco el promedio.
  for (let round = 0; round < 2; round++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let i = c; i < pixels.length; i += 3) sum += linear(pixels[i] ?? 0)
      const gain = ((material.average[c] ?? 0) / (sum / (pixels.length / 3))) ** (1 / 2.2)
      for (let i = c; i < pixels.length; i += 3) pixels[i] = Math.min(255, Math.round((pixels[i] ?? 0) * gain))
    }
  }
  return pixels
}

async function channel(path: string, size: number, normalise: boolean): Promise<Buffer> {
  const base = sharp(path).resize(size, size, { fit: 'fill' })
  const image = normalise ? base.normalise({ lower: 0.5, upper: 99.5 }) : base
  const plane = await image.toColourspace('b-w').extractChannel(0).raw({ depth: 'uchar' }).toBuffer()
  if (plane.length !== size * size) throw new Error(`Canal inesperado en ${path}`)
  return plane
}

function joined(planes: readonly Buffer[]): Buffer {
  const pixels = Buffer.alloc((planes[0]?.length ?? 0) * 3)
  planes.forEach((plane, offset) => { for (let i = 0; i < plane.length; i++) pixels[i * 3 + offset] = plane[i] ?? 0 })
  return pixels
}

const save = (pixels: Buffer, size: number, quality: number, path: string): Promise<unknown> =>
  sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).webp({ quality, effort: 5, smartSubsample: true }).toFile(path)

export async function buildTerrain(): Promise<void> {
  const out = ensureDir(join(ASSETS_DIR, 'terrain'))
  for (const [name, material] of Object.entries(TERRAIN)) {
    const [color, normal, ao, rough, height] = await Promise.all([
      textureMap(material.source, 'Diffuse', '2k'),
      textureMap(material.source, 'nor_gl', '2k'),
      textureMap(material.source, 'AO', '1k'),
      textureMap(material.source, 'Rough', '1k'),
      textureMap(material.source, 'Displacement', '2k', 'png'),
    ])
    const small = TERRAIN_SIZE
    await save(await paint(color, small, material), small, 82, join(out, `${name}_color.webp`))
    await sharp(normal).resize(small, small, { fit: 'fill' }).removeAlpha()
      .webp({ quality: 86, effort: 5, smartSubsample: true }).toFile(join(out, `${name}_normal.webp`))
    const planes = await Promise.all([channel(ao, small, false), channel(rough, small, false), channel(height, small, true)])
    await save(joined(planes), small, 84, join(out, `${name}_orm.webp`))
    // Las grandes van en dos archivos que suben derecho a la placa: color, y normal (RG) con altura (B).
    const large = TERRAIN_LARGE
    await save(await paint(color, large, material), large, name === 'snow' ? 60 : 74, join(out, `${name}_color_2k.webp`))
    const bump = await sharp(normal).resize(large, large, { fit: 'fill' }).removeAlpha().raw({ depth: 'uchar' }).toBuffer()
    const tall = await channel(height, large, true)
    for (let i = 0; i < tall.length; i++) bump[i * 3 + 2] = tall[i] ?? 0
    await save(bump, large, name === 'snow' ? 60 : 76, join(out, `${name}_detail_2k.webp`))
    console.log(`terreno: ${name}`)
  }
}

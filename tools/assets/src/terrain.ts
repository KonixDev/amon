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
  /** Con grietas grandes hechas acá. */
  cracks?: boolean
}

/** El orden es el de MATERIALS en shared: es la capa dentro de la texture array. Lo que sigue a esas ocho es solo del dibujo. */
export const TERRAIN: Readonly<Record<string, TerrainMaterial>> = {
  // Isla en otoño: pasto oliva con dorado, pasto seco anaranjado, tierra cálida, musgo con agujas, camino claro y roca gris.
  grass: { source: 'leafy_grass', meters: 2, saturation: 0.8, average: [0.134, 0.13, 0.043] },
  dryGrass: { source: 'withered_grass', meters: 2, saturation: 0.9, average: [0.226, 0.173, 0.08] },
  dirt: { source: 'dry_ground_rocks', meters: 3.2, saturation: 0.75, average: [0.185, 0.138, 0.086] },
  forestFloor: { source: 'forest_leaves_02', meters: 3, saturation: 0.85, average: [0.142, 0.116, 0.05] },
  gravel: { source: 'rocky_trail', meters: 3.6, saturation: 0.7, average: [0.212, 0.176, 0.128], cracks: true },
  rock: { source: 'marble_cliff_02', meters: 4.6, saturation: 0.16, average: [0.172, 0.17, 0.166] },
  sand: { source: 'coast_sand_03', meters: 3, saturation: 0.7, average: [0.29, 0.243, 0.183] },
  snow: { source: 'snow_02', meters: 2, saturation: 0.6, average: [0.634, 0.667, 0.705] },
  // Canto rodado: la franja junto al agua y el borde del camino.
  pebbles: { source: 'ganges_river_pebbles', meters: 2.2, saturation: 0.75, average: [0.215, 0.206, 0.188] },
}

/** Placas de barro seco de casi un metro: 0 en el fondo de la grieta y 1 en la placa. Se repite sin costura. */
function crackMap(size: number): Float32Array {
  const CELLS = 4
  const random = (x: number, y: number, salt: number): number => {
    const h = Math.imul(((x % CELLS) + CELLS) % CELLS + 1, 374761393) ^ Math.imul(((y % CELLS) + CELLS) % CELLS + 1, 668265263) ^ Math.imul(salt, 1274126177)
    const k = Math.imul(h ^ (h >>> 13), 1103515245)
    return ((k ^ (k >>> 16)) >>> 0) / 4294967296
  }
  const wave = (x: number, y: number, phase: number): number =>
    Math.sin((x * 3 + y * 2) * 2 * Math.PI + phase) * 0.12 + Math.sin((x * 7 - y * 9) * 2 * Math.PI + phase * 2) * 0.045 + Math.sin((x * 19 + y * 16) * 2 * Math.PI) * 0.014
  const out = new Float32Array(size * size)
  for (let row = 0; row < size; row++) for (let column = 0; column < size; column++) {
    const u = column / size, v = row / size
    const x = u * CELLS + wave(u, v, 0), y = v * CELLS + wave(v, u, 1.7)
    const ix = Math.floor(x), iy = Math.floor(y)
    let near = 9, second = 9, width = 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy
      const d = Math.hypot(cx + 0.1 + 0.8 * random(cx, cy, 1) - x, cy + 0.1 + 0.8 * random(cx, cy, 2) - y)
      if (d < near) { second = near; near = d; width = random(cx, cy, 3) } else if (d < second) second = d
    }
    // Unas grietas se abren y otras apenas se marcan.
    const t = Math.min(Math.max((second - near) / (0.012 + 0.05 * width * width), 0), 1)
    out[row * size + column] = t * t * (3 - 2 * t)
  }
  return out
}

/** Las grietas sobre el color, la oclusión y la altura: oscuras y hondas. */
function cut(pixels: Buffer, channels: number, cracks: Float32Array, floor: number): Buffer {
  for (let i = 0; i < pixels.length; i++) pixels[i] = Math.round((pixels[i] ?? 0) * (floor + (1 - floor) * (cracks[Math.floor(i / channels)] ?? 1)))
  return pixels
}

/** Los bordes de las placas, sumados al mapa de normales. */
function bend(pixels: Buffer, size: number, cracks: Float32Array): Buffer {
  const at = (x: number, y: number): number => cracks[((y + size) % size) * size + ((x + size) % size)] ?? 1
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 3, k = 60 * size / 1024
    pixels[i] = Math.min(255, Math.max(0, (pixels[i] ?? 0) - (at(x + 1, y) - at(x - 1, y)) * k))
    pixels[i + 1] = Math.min(255, Math.max(0, (pixels[i + 1] ?? 0) + (at(x, y + 1) - at(x, y - 1)) * k))
  }
  return pixels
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
    const small = TERRAIN_SIZE, large = TERRAIN_LARGE
    const cracked = material.cracks ? new Map([small, large].map((size) => [size, crackMap(size)])) : undefined
    const painted = async (size: number): Promise<Buffer> => {
      const pixels = await paint(color, size, material)
      const cracks = cracked?.get(size)
      return cracks ? cut(pixels, 3, cracks, 0.5) : pixels
    }
    const bumped = async (size: number): Promise<Buffer> => {
      const pixels = await sharp(normal).resize(size, size, { fit: 'fill' }).removeAlpha().raw({ depth: 'uchar' }).toBuffer()
      const cracks = cracked?.get(size)
      return cracks ? bend(pixels, size, cracks) : pixels
    }
    const tall = async (size: number): Promise<Buffer> => {
      const pixels = await channel(height, size, true)
      const cracks = cracked?.get(size)
      return cracks ? cut(pixels, 1, cracks, 0.1) : pixels
    }
    await save(await painted(small), small, 82, join(out, `${name}_color.webp`))
    await save(await bumped(small), small, 86, join(out, `${name}_normal.webp`))
    await save(joined(await Promise.all([channel(ao, small, false), channel(rough, small, false), tall(small)])), small, 84, join(out, `${name}_orm.webp`))
    // Las grandes van en dos archivos que suben derecho a la placa: color, y normal (RG) con altura (B).
    await save(await painted(large), large, name === 'snow' ? 60 : 70, join(out, `${name}_color_2k.webp`))
    const bump = await bumped(large)
    const high = await tall(large)
    for (let i = 0; i < high.length; i++) bump[i * 3 + 2] = high[i] ?? 0
    await save(bump, large, name === 'snow' ? 56 : 66, join(out, `${name}_detail_2k.webp`))
    console.log(`terreno: ${name}`)
  }
}

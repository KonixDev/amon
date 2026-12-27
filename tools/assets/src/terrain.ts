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
  cracks?: Cracks
  /** Con matas bajas de otro escaneo por encima. */
  mat?: Mat
}

/** Matas rastreras: hojita de otro escaneo, a manchones, y liquen claro en los huecos. */
interface Mat {
  source: string
  /** Cuántas veces entra ese escaneo en la repetición: así una hoja de árbol queda del tamaño de una de brezo. */
  tiles: number
  saturation: number
  /** Color medio lineal de las matas, y el del suelo que se ve entre ellas. */
  average: readonly [number, number, number]
  under: readonly [number, number, number]
  /** Color del liquen, en sRGB. */
  lichen: readonly [number, number, number]
}

interface Cracks {
  /** Placas por lado de la repetición, y qué dibujo sale. */
  cells: number
  salt: number
  /** Lo que queda de color y de altura en el fondo de la grieta, y cuánto se marca el borde en las normales. */
  color: number
  height: number
  bend: number
  /** Ancho, de 0 a 1. */
  width: number
}

/** El orden es el de MATERIALS en shared: es la capa dentro de la texture array. Lo que sigue a esas ocho es solo del dibujo. */
export const TERRAIN: Readonly<Record<string, TerrainMaterial>> = {
  // Isla en otoño: pasto oliva con dorado, pasto seco anaranjado, tierra cálida, musgo con agujas, camino claro y roca gris.
  grass: { source: 'leafy_grass', meters: 2, saturation: 0.8, average: [0.134, 0.13, 0.043] },
  dryGrass: { source: 'withered_grass', meters: 2, saturation: 0.9, average: [0.226, 0.173, 0.08] },
  dirt: { source: 'dry_ground_rocks', meters: 3.2, saturation: 0.75, average: [0.185, 0.138, 0.086] },
  forestFloor: { source: 'forest_leaves_02', meters: 3, saturation: 0.85, average: [0.142, 0.116, 0.05] },
  gravel: { source: 'rocky_trail', meters: 3.6, saturation: 0.7, average: [0.212, 0.176, 0.128], cracks: { cells: 4, salt: 0, color: 0.5, height: 0.1, bend: 60, width: 1 } },
  rock: { source: 'marble_cliff_02', meters: 4.6, saturation: 0.16, average: [0.172, 0.17, 0.166] },
  sand: { source: 'coast_sand_03', meters: 3, saturation: 0.7, average: [0.29, 0.243, 0.183] },
  snow: { source: 'snow_02', meters: 2, saturation: 0.6, average: [0.634, 0.667, 0.705] },
  // Canto rodado: la franja junto al agua y el borde del camino.
  pebbles: { source: 'ganges_river_pebbles', meters: 2.2, saturation: 0.75, average: [0.215, 0.206, 0.188] },
  // Tundra: brezal bajo y oxidado, con musgo y liquen entre las matas.
  heath: {
    source: 'sparse_grass', meters: 2.4, saturation: 0.7, average: [0.3, 0.135, 0.035],
    mat: { source: 'forest_leaves_03', tiles: 4, saturation: 1, average: [0.33, 0.125, 0.03], under: [0.225, 0.12, 0.035], lichen: [214, 196, 150] },
  },
  // Árido: tierra arenosa clara con piedritas, apenas agrietada.
  desert: { source: 'gravelly_sand', meters: 2.5, saturation: 0.75, average: [0.4, 0.29, 0.185], cracks: { cells: 5, salt: 11, color: 0.7, height: 0.4, bend: 26, width: 0.45 } },
}

/** Placas de barro seco de medio metro a uno: 0 en el fondo de la grieta y 1 en la placa. Se repite sin costura. */
function crackMap(size: number, { cells: CELLS, salt: base, width: wide }: Cracks): Float32Array {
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
      const d = Math.hypot(cx + 0.1 + 0.8 * random(cx, cy, base + 1) - x, cy + 0.1 + 0.8 * random(cx, cy, base + 2) - y)
      if (d < near) { second = near; near = d; width = random(cx, cy, base + 3) } else if (d < second) second = d
    }
    // Unas grietas se abren y otras apenas se marcan.
    const t = Math.min(Math.max((second - near) / ((0.012 + 0.05 * width * width) * wide), 0), 1)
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
function bend(pixels: Buffer, size: number, cracks: Float32Array, strength: number): Buffer {
  const at = (x: number, y: number): number => cracks[((y + size) % size) * size + ((x + size) % size)] ?? 1
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 3, k = strength * size / 1024
    pixels[i] = Math.min(255, Math.max(0, (pixels[i] ?? 0) - (at(x + 1, y) - at(x - 1, y)) * k))
    pixels[i + 1] = Math.min(255, Math.max(0, (pixels[i + 1] ?? 0) + (at(x, y + 1) - at(x, y - 1)) * k))
  }
  return pixels
}

/** Ruido suave de 0 a 1 que se repite sin costura cada `cells` celdas. */
function speckle(u: number, v: number, cells: number, salt: number): number {
  const corner = (x: number, y: number): number => {
    const h = Math.imul(x % cells + 1, 374761393) ^ Math.imul(y % cells + 1, 668265263) ^ Math.imul(salt, 1274126177)
    const k = Math.imul(h ^ (h >>> 13), 1103515245)
    return ((k ^ (k >>> 16)) >>> 0) / 4294967296
  }
  const x = u * cells, y = v * cells, ix = Math.floor(x), iy = Math.floor(y)
  const fx = (x - ix) ** 2 * (3 - 2 * (x - ix)), fy = (y - iy) ** 2 * (3 - 2 * (y - iy))
  return (corner(ix, iy) * (1 - fx) + corner(ix + 1, iy) * fx) * (1 - fy) + (corner(ix, iy + 1) * (1 - fx) + corner(ix + 1, iy + 1) * fx) * fy
}

const step = (from: number, to: number, x: number): number => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1)
  return t * t * (3 - 2 * t)
}

/** Cuánto hay de mata y cuánto de liquen en cada punto. `leaves` es la altura de las hojas: el borde del manchón las sigue. */
function cover(size: number, leaves: Buffer): { mat: Float32Array; lichen: Float32Array } {
  const mat = new Float32Array(size * size), lichen = new Float32Array(size * size)
  for (let i = 0; i < mat.length; i++) {
    const u = (i % size) / size, v = Math.floor(i / size) / size
    const patch = speckle(u, v, 13, 1) * 0.40 + speckle(u, v, 27, 2) * 0.34 + speckle(u, v, 61, 3) * 0.26
    mat[i] = step(0.33, 0.47, patch + ((leaves[i] ?? 0) / 255 - 0.5) * 0.42)
    // Girado con pasos enteros: se sigue repitiendo sin costura, pero la grilla del ruido no queda a escuadra.
    const p = (u + 2 * v) % 1, q = (v - 2 * u + 2) % 1
    const crust = speckle(p, q, 8, 7) * 0.34 + speckle(p, q, 37, 8) * 0.26 + speckle(p, q, 139, 9) * 0.40
    lichen[i] = step(0.50, 0.72, crust) * (1 - (mat[i] ?? 0))
  }
  return { mat, lichen }
}

/** Una mata no es del color de la de al lado: unas tiran a carmín, otras a dorado y otras a oliva. */
function motley(pixels: Buffer, size: number): Buffer {
  const TONES = [[1.05, 0.88, 0.92], [1.02, 1.03, 0.98], [0.91, 1.05, 1.02]] as const
  for (let i = 0; i < size * size; i++) {
    const u = (i % size) / size, v = Math.floor(i / size) / size
    const at = step(0.28, 0.74, speckle(u, v, 11, 21) * 0.6 + speckle(u, v, 33, 22) * 0.4) * 2
    const from = TONES[Math.min(1, Math.floor(at))] ?? TONES[0], to = TONES[Math.min(1, Math.floor(at)) + 1] ?? TONES[2]
    const k = at - Math.min(1, Math.floor(at))
    for (let c = 0; c < 3; c++) pixels[i * 3 + c] = Math.min(255, (pixels[i * 3 + c] ?? 0) * ((from[c] ?? 1) * (1 - k) + (to[c] ?? 1) * k))
  }
  return pixels
}

/** Repite una imagen de un canal o de tres `tiles` veces por lado. `size` tiene que ser múltiplo. */
function repeat(tile: Buffer, size: number, tiles: number, channels: number): Buffer {
  const side = size / tiles, out = Buffer.alloc(size * size * channels)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < channels; c++) {
    out[(y * size + x) * channels + c] = tile[((y % side) * side + (x % side)) * channels + c] ?? 0
  }
  return out
}

/** `over` encima de `under` según `weight`. */
function blend(under: Buffer, over: Buffer, weight: Float32Array, channels: number): Buffer {
  for (let i = 0; i < under.length; i++) {
    const w = weight[Math.floor(i / channels)] ?? 0
    under[i] = Math.round((under[i] ?? 0) * (1 - w) + (over[i] ?? 0) * w)
  }
  return under
}

const linear = (v: number): number => (v / 255) ** 2.2

/** Los tres canales llevados al color medio pedido (`level`). */
async function paint(path: string, size: number, { saturation, average }: Pick<TerrainMaterial, 'saturation' | 'average'>): Promise<Buffer> {
  const pixels = await sharp(path).resize(size, size, { fit: 'fill' }).removeAlpha().toColourspace('srgb')
    .modulate({ saturation }).raw({ depth: 'uchar' }).toBuffer()
  return level(pixels, average)
}

function level(pixels: Buffer, average: readonly [number, number, number]): Buffer {
  // Dos vueltas: lo que se corta en el blanco corre un poco el promedio.
  for (let round = 0; round < 2; round++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let i = c; i < pixels.length; i += 3) sum += linear(pixels[i] ?? 0)
      const gain = ((average[c] ?? 0) / (sum / (pixels.length / 3))) ** (1 / 2.2)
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

type Maps = Readonly<Record<'color' | 'normal' | 'ao' | 'rough' | 'height', string>>

async function scanMaps(source: string): Promise<Maps> {
  const [color, normal, ao, rough, height] = await Promise.all([
    textureMap(source, 'Diffuse', '2k'),
    textureMap(source, 'nor_gl', '2k'),
    textureMap(source, 'AO', '1k'),
    textureMap(source, 'Rough', '1k'),
    textureMap(source, 'Displacement', '2k', 'png'),
  ])
  return { color, normal, ao, rough, height }
}

const bumps = (path: string, size: number): Promise<Buffer> =>
  sharp(path).resize(size, size, { fit: 'fill' }).removeAlpha().raw({ depth: 'uchar' }).toBuffer()

interface Planes { color: Buffer; normal: Buffer; ao: Buffer; rough: Buffer; height: Buffer }

/** El suelo con sus matas: las cinco cosas que se dibujan, ya mezcladas. */
async function matted(base: Maps, over: Maps, size: number, material: TerrainMaterial, mat: Mat): Promise<Planes> {
  const side = size / mat.tiles
  const [color, normal, ao, rough, height] = await Promise.all([
    paint(base.color, size, { saturation: material.saturation, average: mat.under }),
    bumps(base.normal, size), channel(base.ao, size, false), channel(base.rough, size, false), channel(base.height, size, true),
  ])
  const [leafColor, leafNormal, leafAo, leafRough, leafHeight] = (await Promise.all([
    paint(over.color, side, mat), bumps(over.normal, side), channel(over.ao, side, false), channel(over.rough, side, false), channel(over.height, side, true),
  ])).map((tile, i) => repeat(tile, size, mat.tiles, i < 2 ? 3 : 1)) as [Buffer, Buffer, Buffer, Buffer, Buffer]
  const { mat: weight, lichen } = cover(size, leafHeight)
  // El liquen deja ver el dibujo de abajo.
  const crust = Buffer.alloc(color.length)
  for (let i = 0; i < crust.length; i++) crust[i] = Math.min(255, (mat.lichen[i % 3] ?? 0) * (0.62 + 0.55 * (height[Math.floor(i / 3)] ?? 0) / 255))
  // Las matas, por encima del suelo.
  for (let i = 0; i < height.length; i++) {
    height[i] = Math.round((height[i] ?? 0) * 0.42)
    leafHeight[i] = Math.round(96 + (leafHeight[i] ?? 0) * 0.62)
  }
  blend(color, crust, lichen.map((w) => w * 0.75), 3)
  return {
    color: level(blend(color, motley(leafColor, size), weight, 3), material.average),
    normal: blend(normal, leafNormal, weight, 3),
    ao: blend(ao, leafAo, weight, 1),
    rough: blend(rough, leafRough, weight, 1),
    height: blend(height, leafHeight, weight, 1),
  }
}

/** Las tres imágenes chicas y las dos grandes de una capa. */
async function write(out: string, name: string, planes: (size: number) => Promise<Planes>): Promise<void> {
  const small = await planes(TERRAIN_SIZE)
  await save(small.color, TERRAIN_SIZE, 82, join(out, `${name}_color.webp`))
  await save(small.normal, TERRAIN_SIZE, 86, join(out, `${name}_normal.webp`))
  await save(joined([small.ao, small.rough, small.height]), TERRAIN_SIZE, 84, join(out, `${name}_orm.webp`))
  // Las grandes van en dos archivos que suben derecho a la placa: color, y normal (RG) con altura (B).
  const large = await planes(TERRAIN_LARGE)
  await save(large.color, TERRAIN_LARGE, name === 'snow' ? 60 : 70, join(out, `${name}_color_2k.webp`))
  for (let i = 0; i < large.height.length; i++) large.normal[i * 3 + 2] = large.height[i] ?? 0
  await save(large.normal, TERRAIN_LARGE, name === 'snow' ? 56 : 66, join(out, `${name}_detail_2k.webp`))
}

/** `AMON_TERRAIN=heath,desert` rehace solo esos suelos. */
export async function buildTerrain(): Promise<void> {
  const out = ensureDir(join(ASSETS_DIR, 'terrain'))
  const only = process.env.AMON_TERRAIN?.split(',')
  for (const [name, material] of Object.entries(TERRAIN)) {
    if (only && !only.includes(name)) continue
    const { mat, cracks: style } = material
    const base = await scanMaps(material.source)
    const over = mat ? await scanMaps(mat.source) : undefined
    await write(out, name, async (size) => {
      if (mat && over) return matted(base, over, size, material, mat)
      const [color, normal, ao, rough, height] = await Promise.all([
        paint(base.color, size, material), bumps(base.normal, size),
        channel(base.ao, size, false), channel(base.rough, size, false), channel(base.height, size, true),
      ])
      if (!style) return { color, normal, ao, rough, height }
      const cracks = crackMap(size, style)
      return { color: cut(color, 3, cracks, style.color), normal: bend(normal, size, cracks, style.bend), ao, rough, height: cut(height, 1, cracks, style.height) }
    })
    console.log(`terreno: ${name}`)
  }
}

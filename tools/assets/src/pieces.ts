import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp, { type OutputInfo, type Sharp } from 'sharp'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { textureMap } from './polyhaven.ts'
import { packOrm } from './trees.ts'

export const TIERS = ['twig', 'wood', 'stone', 'metal'] as const
export const STRUCTURE = [
  'foundation', 'wall', 'foundation_tri', 'half_wall', 'door_frame', 'window_frame', 'floor', 'floor_tri', 'roof', 'stairs',
] as const

/** Las 42 piezas, `<pieza>_<nivel>`. */
export const PIECES: readonly string[] = [
  ...TIERS.flatMap((tier) => STRUCTURE.map((piece) => `${piece}_${tier}`)), 'door_wood', 'door_metal',
]
export const MAX_PIECES_BYTES = 12 * 1024 * 1024

const OUT = join(ASSETS_DIR, 'models', 'build')
const TEXTURES = join(OUT, 'textures')
const MAPS = ['color', 'normal', 'orm'] as const

interface Scan { source: string; size: number; saturation: number; brightness: number }
/** Material (el nombre va también en el .glb) y el escaneo CC0 del que sale. */
const SCANS: Readonly<Record<string, Scan>> = {
  twig: { source: 'bark_brown_02', size: 1024, saturation: 0.85, brightness: 1.2 },
  rope: { source: 'hessian_230', size: 256, saturation: 1.0, brightness: 1.45 },
  planks: { source: 'rough_wood', size: 1024, saturation: 1.3, brightness: 1.2 },
  stone: { source: 'rock_boulder_dry', size: 1024, saturation: 0.55, brightness: 1.15 },
}
const STEEL = 'rusty_metal_sheet', RUST = 'rust_coarse_01'
export const PIECE_MATERIALS: readonly string[] = [...Object.keys(SCANS), 'plate']

const quality = { color: 82, normal: 86, orm: 78 } as const
const save = (image: Sharp, name: string, map: (typeof MAPS)[number]): Promise<OutputInfo> =>
  image.removeAlpha().webp({ quality: quality[map], effort: 6, smartSubsample: true }).toFile(join(TEXTURES, `${name}_${map}.webp`))

async function scanned(name: string, { source, size, saturation, brightness }: Scan, raw: string): Promise<void> {
  const orm = join(raw, `${name}.orm.png`)
  await packOrm(source, orm)
  const [color, normal] = await Promise.all([textureMap(source, 'Diffuse'), textureMap(source, 'nor_gl')])
  await Promise.all([
    save(sharp(color).resize(size, size).modulate({ saturation, brightness }), name, 'color'),
    save(sharp(normal).resize(size, size), name, 'normal'),
    save(sharp(orm).resize(size, size), name, 'orm'),
  ])
}

const SIZE = 1024
const clamp = (x: number): number => Math.min(1, Math.max(0, x))
const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }

/** Ruido de valores con 4 octavas, siempre igual. */
function fbm(x: number, y: number): number {
  const cell = (i: number, j: number): number => {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  let sum = 0, weight = 0.5
  for (let octave = 0; octave < 4; octave++) {
    const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j)
    sum += weight * ((cell(i, j) * (1 - u) + cell(i + 1, j) * u) * (1 - v) + (cell(i, j + 1) * (1 - u) + cell(i + 1, j + 1) * u) * v)
    x *= 2.03; y *= 2.03; weight /= 2
  }
  return sum / 0.9375
}

/** Una chapa entera de 1 m: acero y óxido escaneados, mezclados por cercanía a los bordes y a los remaches. */
async function bakePlate(): Promise<void> {
  const pixels = async (id: string, map: 'Diffuse' | 'nor_gl', look?: { saturation: number; brightness: number }): Promise<Buffer> => {
    const image = sharp(await textureMap(id, map)).resize(SIZE, SIZE)
    return (look ? image.modulate(look) : image).removeAlpha().raw().toBuffer()
  }
  const [steel, rust, steelNormal, rustNormal] = await Promise.all([
    pixels(STEEL, 'Diffuse', { saturation: 0.3, brightness: 1.25 }), pixels(RUST, 'Diffuse', { saturation: 1.05, brightness: 0.9 }),
    pixels(STEEL, 'nor_gl'), pixels(RUST, 'nor_gl'),
  ])
  const INSET = 0.045, SPACING = 0.125, RADIUS = 0.0125
  const height = new Float32Array(SIZE * SIZE), rusty = new Float32Array(SIZE * SIZE), shade = new Float32Array(SIZE * SIZE)
  for (let row = 0; row < SIZE; row++) for (let column = 0; column < SIZE; column++) {
    const x = (column + 0.5) / SIZE, y = (row + 0.5) / SIZE, at = row * SIZE + column
    const edge = Math.min(x, y, 1 - x, 1 - y)
    const near = (t: number): number => (Math.floor(t / SPACING) + 0.5) * SPACING
    const side = (t: number): number => (t < 0.5 ? INSET : 1 - INSET)
    const rivet = Math.min(Math.hypot(x - side(x), y - near(y)), Math.hypot(x - near(x), y - side(y)))
    const grain = fbm(x * 7 + 3, y * 7 + 11), fine = fbm(x * 38, y * 38 + 5)
    // Chorreado: baja desde los remaches de arriba y se corta a distinta altura.
    const drop = fbm(near(x) * 57, 4) * 0.55, below = y - INSET
    const streak = below > 0 && below < drop ? Math.exp(-(((x - near(x)) / 0.011) ** 2)) * (1 - below / drop) : 0
    const amount = Math.exp(-edge / 0.026) * 0.95 + Math.exp(-Math.max(0, rivet - RADIUS) / 0.011) * 0.5 + streak * 0.42 + (grain - 0.5) * 1.15 + (fine - 0.5) * 0.7
    rusty[at] = smooth(0.24, 0.62, amount)
    const dome = clamp(1 - (rivet / RADIUS) ** 2)
    height[at] = Math.sqrt(dome) * 0.0065 - smooth(0.006, 0, edge) * 0.004 + (rusty[at] ?? 0) * fine * 0.0012
    shade[at] = 1 - 0.5 * Math.exp(-(((rivet - RADIUS * 1.15) / 0.0035) ** 2)) - 0.45 * smooth(0.009, 0, edge)
  }
  const color = Buffer.alloc(SIZE * SIZE * 3), normal = Buffer.alloc(SIZE * SIZE * 3), orm = Buffer.alloc(SIZE * SIZE * 3)
  const h = (column: number, row: number): number => height[Math.min(SIZE - 1, Math.max(0, row)) * SIZE + Math.min(SIZE - 1, Math.max(0, column))] ?? 0
  for (let at = 0; at < SIZE * SIZE; at++) {
    const column = at % SIZE, row = Math.floor(at / SIZE), k = rusty[at] ?? 0, dark = shade[at] ?? 1
    const mix = (a: Buffer, b: Buffer, c: number): number => (a[at * 3 + c] ?? 0) * (1 - k) + (b[at * 3 + c] ?? 0) * k
    for (let c = 0; c < 3; c++) color[at * 3 + c] = mix(steel, rust, c) * (0.55 + 0.45 * dark)
    const nx = mix(steelNormal, rustNormal, 0) / 127.5 - 1 - (h(column + 1, row) - h(column - 1, row)) * SIZE / 2
    const ny = mix(steelNormal, rustNormal, 1) / 127.5 - 1 + (h(column, row + 1) - h(column, row - 1)) * SIZE / 2
    const nz = mix(steelNormal, rustNormal, 2) / 127.5 - 1, length = Math.hypot(nx, ny, nz) || 1
    normal[at * 3] = (nx / length + 1) * 127.5
    normal[at * 3 + 1] = (ny / length + 1) * 127.5
    normal[at * 3 + 2] = (nz / length + 1) * 127.5
    orm[at * 3] = dark * 255
    orm[at * 3 + 1] = (0.5 + 0.42 * k) * 255
    // El juego no tiene reflejos del entorno: un metal pleno se vería negro.
    orm[at * 3 + 2] = 0.25 * (1 - k) * 255
  }
  const image = (data: Buffer): Sharp => sharp(data, { raw: { width: SIZE, height: SIZE, channels: 3 } })
  await Promise.all([save(image(color), 'plate', 'color'), save(image(normal), 'plate', 'normal'), save(image(orm), 'plate', 'orm')])
}

interface Json {
  images?: unknown[]; textures?: unknown[]; samplers?: unknown[]
  materials?: Array<Record<string, unknown> & { name: string }>
  nodes?: Array<Record<string, unknown> & { name?: string }>
}

/** Engancha las texturas compartidas por ruta: ningún .glb las lleva adentro. */
async function linkTextures(path: string): Promise<void> {
  const file = Buffer.from(await Bun.file(path).arrayBuffer())
  const length = file.readUInt32LE(12)
  const json = JSON.parse(file.toString('utf8', 20, 20 + length)) as Json
  json.images = []
  json.textures = []
  json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]
  for (const material of json.materials ?? []) {
    const [color, normal, orm] = MAPS.map((map) => {
      const index = json.images?.push({ name: `${material.name}_${map}`, uri: `textures/${material.name}_${map}.webp`, mimeType: 'image/webp' }) ?? 1
      json.textures?.push({ sampler: 0, extensions: { EXT_texture_webp: { source: index - 1 } } })
      return { index: index - 1 }
    })
    material.pbrMetallicRoughness = { baseColorTexture: color, metallicRoughnessTexture: orm }
    material.normalTexture = normal
    material.occlusionTexture = orm
    delete material.doubleSided
  }
  // Quien dibuje la escena entera ve solo LOD0; para usar los otros se toma su geometría, como en árboles y rocas.
  for (const node of json.nodes ?? []) if (node.name === 'LOD1' || node.name === 'LOD2') node.scale = [0, 0, 0]
  const text = Buffer.from(JSON.stringify(json))
  const chunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const rest = file.subarray(20 + length)
  const head = Buffer.from(file.subarray(0, 20))
  head.writeUInt32LE(20 + chunk.length + rest.length, 8)
  head.writeUInt32LE(chunk.length, 12)
  await Bun.write(path, Buffer.concat([head, chunk, rest]))
}

export async function buildPieces(): Promise<void> {
  const raw = ensureDir(rawDir('pieces')), maps = ensureDir(rawDir('pieces_maps'))
  mkdirSync(TEXTURES, { recursive: true })
  await Promise.all([
    bakePlate(),
    ...Object.entries(SCANS).map(([name, scan]) => scanned(name, scan, maps)),
    ...TIERS.map(async (tier) => {
      await runBlender('pieces.py', [SOURCE_DIR, raw, tier])
      for (const piece of PIECES.filter((name) => name.endsWith(`_${tier}`))) {
        const target = join(OUT, `${piece}.glb`)
        await packModel(join(raw, `${piece}.glb`), target)
        await linkTextures(target)
      }
    }),
  ])
}

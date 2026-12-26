import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { BAKES, MAPS } from './pieces-bake.ts'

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
export const PIECE_MATERIALS: readonly string[] = Object.keys(BAKES)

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

/** Con `AMON_PIEZAS=texturas` o `AMON_PIEZAS=modelos` rehace solo una mitad, para ajustar más rápido. */
export async function buildPieces(): Promise<void> {
  const raw = ensureDir(rawDir('pieces')), half = process.env['AMON_PIEZAS']
  mkdirSync(TEXTURES, { recursive: true })
  await Promise.all([
    ...(half === 'modelos' ? [] : Object.values(BAKES).map((bake) => bake(TEXTURES))),
    ...(half === 'texturas' ? [] : TIERS.map(async (tier) => {
      await runBlender('pieces.py', [SOURCE_DIR, raw, tier])
      for (const piece of PIECES.filter((name) => name.endsWith(`_${tier}`))) {
        const target = join(OUT, `${piece}.glb`)
        // Sin texturas adentro, los dos materiales son iguales salvo el nombre: hay que pedir que no los junte.
        await packModel(join(raw, `${piece}.glb`), target, { keepNames: true })
        await linkTextures(target)
      }
    })),
  ])
}

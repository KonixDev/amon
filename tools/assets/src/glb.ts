import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type Document, NodeIO, type Primitive } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, getBounds, prune, quantize, reorder, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'
import { ensureDir } from './paths.ts'

let shared: NodeIO | undefined

export async function gltfIO(): Promise<NodeIO> {
  if (shared) return shared
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready])
  shared = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  })
  return shared
}

type MapKind = 'color' | 'normal' | 'orm'
const MAP_KINDS: readonly MapKind[] = ['color', 'normal', 'orm']

/** Un rectángulo del color que se tapa con lo que hay al lado, a la misma altura. En píxeles sobre 1024. */
export interface Patch { x: number; y: number; width: number; height: number; fromX: number }

export interface PackOptions {
  /** Leyendas pintadas que se tapan, por material. */
  patches?: Readonly<Record<string, readonly Patch[]>>
  /** Lado máximo de textura por material (por defecto 1024). */
  textureSize?: Record<string, number>
  /** Materiales con recorte de alfa y doble cara. */
  cutout?: readonly string[]
  /** `LOD1` y `LOD2` con escala 0, como las piezas: quien dibuja la escena entera ve solo `LOD0`. */
  hideFar?: boolean
}

function findMap(dir: string, material: string, kind: MapKind): string | undefined {
  return ['png', 'jpg', 'webp']
    .map((extension) => join(dir, `${material}.${kind}.${extension}`))
    .find((path) => existsSync(path))
}

export async function coverPatches(source: string | Uint8Array, patches: readonly Patch[]): Promise<Buffer> {
  const image = await sharp(source).resize(1024, 1024, { fit: 'inside' }).removeAlpha().png().toBuffer()
  const covers = await Promise.all(patches.map(async ({ x, y, width, height, fromX }) =>
    ({ input: await sharp(image).extract({ left: fromX, top: y, width, height }).toBuffer(), left: x, top: y })))
  return sharp(image).composite(covers).png().toBuffer()
}

/** Blender exporta solo geometría y nombres de material; los mapas se enganchan acá por nombre. */
async function attachTextures(doc: Document, dir: string, options: PackOptions): Promise<void> {
  doc.createExtension(EXTTextureWebP).setRequired(true)
  for (const material of doc.getRoot().listMaterials()) {
    const name = material.getName()
    const size = options.textureSize?.[name] ?? 1024
    const cutout = options.cutout?.includes(name) ?? false
    for (const kind of MAP_KINDS) {
      const path = findMap(dir, name, kind)
      if (!path) continue
      const patches = kind === 'color' ? options.patches?.[name] : undefined
      const image = sharp(patches ? await coverPatches(path, patches) : path).resize(size, size, { fit: 'inside', withoutEnlargement: true })
      const data = await (kind === 'color' && cutout ? image : image.removeAlpha())
        .webp({ quality: kind === 'normal' ? 88 : 82, alphaQuality: 90, effort: 5, smartSubsample: true })
        .toBuffer()
      const texture = doc.createTexture(`${name}_${kind}`).setMimeType('image/webp').setImage(new Uint8Array(data))
      if (kind === 'color') material.setBaseColorTexture(texture).setBaseColorFactor([1, 1, 1, 1])
      if (kind === 'normal') material.setNormalTexture(texture)
      if (kind === 'orm') {
        material.setOcclusionTexture(texture).setMetallicRoughnessTexture(texture)
        material.setMetallicFactor(1).setRoughnessFactor(1)
      }
    }
    if (cutout) material.setRoughnessFactor(0.92).setMetallicFactor(0)
    if (cutout) material.setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true)
    else material.setAlphaMode('OPAQUE').setDoubleSided(false)
  }
}

/** Convierte el .glb crudo de Blender en el que usa el juego. Deja al lado una copia sin comprimir para las láminas. */
export async function packModel(raw: string, target: string, options: PackOptions = {}): Promise<void> {
  const io = await gltfIO()
  const doc = await io.read(raw)
  await attachTextures(doc, dirname(raw), options)
  await doc.transform(dedup(), prune({ keepAttributes: true, keepLeaves: true }), weld())
  await io.write(raw.replace(/\.glb$/, '.view.glb'), doc)
  if (options.hideFar) for (const node of doc.getRoot().listNodes()) if (/^LOD[12]$/.test(node.getName())) node.setScale([0, 0, 0])
  // Las posiciones quedan en metros y en coma flotante: así la geometría se puede instanciar sin la matriz del nodo.
  await doc.transform(
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(NORMAL|TANGENT|TEXCOORD|COLOR|WEIGHTS)/ }),
  )
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  ensureDir(dirname(target))
  await io.write(target, doc)
}

export interface ModelInfo {
  bytes: number
  lods: Array<{ name: string; triangles: number }>
  materials: string[]
  clips: string[]
  box: { min: number[]; max: number[] }
  height: number
}

const round = (value: number): number => Math.round(value * 1000) / 1000

function triangles(primitive: Primitive): number {
  return (primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0) / 3
}

/** Lee el archivo final, no lo que Blender dice haber exportado. */
export async function inspectModel(path: string): Promise<ModelInfo> {
  const doc = await (await gltfIO()).read(path)
  const root = doc.getRoot()
  const scene = root.listScenes()[0]
  if (!scene) throw new Error(`Sin escena: ${path}`)
  const box = getBounds(scene)
  return {
    bytes: statSync(path).size,
    lods: root
      .listMeshes()
      .map((mesh) => ({
        name: mesh.getName(),
        triangles: mesh.listPrimitives().reduce((sum, primitive) => sum + triangles(primitive), 0),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    materials: root.listMaterials().map((material) => material.getName()),
    clips: root.listAnimations().map((clip) => clip.getName()),
    box: { min: box.min.map(round), max: box.max.map(round) },
    height: round(box.max[1] - box.min[1]),
  }
}

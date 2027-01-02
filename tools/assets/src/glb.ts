import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type Accessor, type Document, NodeIO, type Primitive, type Texture } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, getBounds, prune, quantize, reorder, resample, weld } from '@gltf-transform/functions'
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
  /** Materiales que se mezclan con lo de atrás por su alfa, a doble cara: tejidos que de lejos tienen que esfumarse, no cortarse. */
  blended?: readonly string[]
  /** `LOD1` y `LOD2` (y `LID1` y `LID2`) con escala 0, como las piezas: quien dibuja la escena entera ve solo `LOD0`. */
  hideFar?: boolean
  /** Materiales que usan los mapas de otro: partes de una misma piel, que el juego muestra o esconde por separado. */
  sameAs?: Readonly<Record<string, string>>
  /** Los materiales sin textura que solo cambian de nombre siguen separados: el juego los viste por ese nombre. */
  keepNames?: boolean
  /** Materiales que usan el azul del ORM para otra cosa (qué se tiñe): su metal es cero. */
  dyed?: readonly string[]
  /**
   * Pasos por unidad a los que se redondea lo que Blender deja con todos sus decimales: 1024 en `position` es 1 mm. No se
   * ve, comprime mucho mejor y junta los vértices que diferían en la última cifra.
   */
  steps?: Readonly<{ position: number; uv: number; normal: number }>
  /** Saca las claves que se adivinan con las de al lado: en un clip largo son casi todas. */
  resample?: boolean
  /** Lado y calidad por mapa, cuando no alcanza con `textureSize`. */
  maps?: Readonly<Partial<Record<MapKind, { size: number; quality: number }>>>
  /** Calidad del relieve de algún material, si no es la de todos. */
  relief?: Readonly<Record<string, number>>
  /** Los huesos solo giran, salvo este, que además se corre: los demás canales no dicen nada y pesan. */
  mover?: string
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
  const made = new Map<string, Texture>()
  for (const material of doc.getRoot().listMaterials()) {
    const name = options.sameAs?.[material.getName()] ?? material.getName()
    const size = options.textureSize?.[name] ?? 1024
    const blended = options.blended?.includes(name) ?? false
    const cutout = blended || (options.cutout?.includes(name) ?? false)
    for (const kind of MAP_KINDS) {
      const path = findMap(dir, name, kind)
      if (!path) continue
      const ready = made.get(path)
      const patches = kind === 'color' ? options.patches?.[name] : undefined
      const own = options.maps?.[kind]
      const image = sharp(patches ? await coverPatches(path, patches) : path).resize(own?.size ?? size, own?.size ?? size, { fit: 'inside', withoutEnlargement: true })
      const texture = ready ?? doc.createTexture(`${name}_${kind}`).setMimeType('image/webp')
      made.set(path, texture)
      if (!ready) texture.setImage(new Uint8Array(await (kind === 'color' && cutout ? image : image.removeAlpha())
        .webp({ quality: own?.quality ?? (kind === 'normal' ? options.relief?.[name] ?? 88 : 82), alphaQuality: 90, effort: 5, smartSubsample: true })
        .toBuffer()))
      if (kind === 'color') material.setBaseColorTexture(texture).setBaseColorFactor([1, 1, 1, 1])
      if (kind === 'normal') material.setNormalTexture(texture)
      if (kind === 'orm') {
        material.setOcclusionTexture(texture).setMetallicRoughnessTexture(texture)
        material.setMetallicFactor(1).setRoughnessFactor(1)
      }
    }
    if (options.dyed?.includes(name)) material.setMetallicFactor(0)
    if (cutout) material.setRoughnessFactor(0.92).setMetallicFactor(0)
    if (cutout) material.setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true)
    else material.setAlphaMode('OPAQUE').setDoubleSided(false)
    if (blended) material.setAlphaMode('BLEND')
  }
}

function keepTurns(doc: Document, mover: string): void {
  for (const clip of doc.getRoot().listAnimations()) {
    for (const channel of clip.listChannels()) {
      const path = channel.getTargetPath()
      if (path === 'rotation' || (path === 'translation' && channel.getTargetNode()?.getName() === mover)) continue
      channel.getSampler()?.dispose()
      channel.dispose()
    }
  }
}

function roundAttributes(doc: Document, steps: NonNullable<PackOptions['steps']>): void {
  const done = new Set<Accessor>()
  for (const primitive of doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
    for (const [semantic, perUnit] of [['POSITION', steps.position], ['TEXCOORD_0', steps.uv], ['NORMAL', steps.normal]] as const) {
      const attribute = primitive.getAttribute(semantic)
      const values = attribute?.getArray()
      if (!attribute || !values || done.has(attribute)) continue
      done.add(attribute)
      attribute.setArray(Float32Array.from(values, (value) => Math.round(value * perUnit) / perUnit))
    }
  }
}

/** Convierte el .glb crudo de Blender en el que usa el juego. Deja al lado una copia sin comprimir para las láminas. */
export async function packModel(raw: string, target: string, options: PackOptions = {}): Promise<void> {
  const io = await gltfIO()
  const doc = await io.read(raw)
  await attachTextures(doc, dirname(raw), options)
  // Si el material no nombra el color de vértice, Blender pone uno blanco adelante y el de verdad queda segundo.
  for (const primitive of doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
    const painted = primitive.getAttribute('COLOR_1')
    if (painted) primitive.setAttribute('COLOR_0', painted).setAttribute('COLOR_1', null)
  }
  if (options.steps) roundAttributes(doc, options.steps)
  if (options.mover !== undefined) keepTurns(doc, options.mover)
  if (options.resample) await doc.transform(resample({ tolerance: 2e-3 }))
  await doc.transform(dedup({ keepUniqueNames: options.keepNames ?? false }), prune({ keepAttributes: true, keepLeaves: true }), weld())
  await io.write(raw.replace(/\.glb$/, '.view.glb'), doc)
  if (options.hideFar) for (const node of doc.getRoot().listNodes()) if (/^(LOD|LID)[12]$/.test(node.getName())) node.setScale([0, 0, 0])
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

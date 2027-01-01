/**
 * Convierte un modelo de afuera (GLB de Objaverse o glTF de Poly Haven) al formato del juego: tres niveles LOD0..2 con un
 * solo material, texturas WebP y Meshopt. La forma no se toca: se elige qué va, se lo gira, y una sola escala lo lleva a
 * su medida real. Dos caminos:
 *
 * - **Directo:** el original ya trae una lámina ordenada. `meshoptimizer` simplifica mirando también la UV y la normal.
 * - **Horneado** (`bake`): un escaneo crudo, con la lámina en miles de recortes, o un original de varios materiales.
 *   Se reduce solo la forma, y `blender/scan.py` le hace una lámina propia y le pinta el color y el relieve del original.
 */
import { dirname, join } from 'node:path'
import { Document, Logger, NodeIO, type Material, type Node, type Texture } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, type PBRSpecularGlossiness } from '@gltf-transform/extensions'
import { prune, quantize, reorder } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { Matrix3, Matrix4, Vector3 } from 'three'
import { rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ensureDir } from './paths.ts'

type Axis = 'x' | 'y' | 'z'
type Point = readonly [number, number, number]

export interface Box { min: Point; max: Point }

/** Qué parte del original va. Todo en los ejes y las medidas del original. */
export interface Pick {
  /** Solo estos nodos. */
  nodes?: readonly string[]
  /** Nodos o materiales que no van. */
  skip?: readonly string[]
  /** Solo las piezas sueltas con el centro en esta caja: para sacar un objeto de un conjunto que vino en una sola malla. */
  within?: Box
}

export interface ExternalOptions {
  /** La medida real: cuántos metros tiene el objeto en ese eje, ya girado y recortado. Es la única escala. */
  size: { axis: Axis; meters: number }
  /** Giros en grados, en orden, hasta dejar el frente hacia -Z y el techo hacia +Y. No hay forma de espejar. */
  turn?: readonly (readonly [Axis, number])[]
  pick?: Pick
  /** Ya girado, en las medidas del original: las caras con el centro afuera se tiran (el piso de un escaneo). */
  trim?: Box
  /** Ya girado, en las medidas del original: lo que pasa de este alto se aplasta. Un escaneo hecho desde el suelo inventa el techo que no vio. */
  flat?: number
  /** Metros que quedan bajo tierra. */
  sink?: number
  /** Topes de triángulos de LOD0, LOD1 y LOD2. */
  limits: readonly number[]
  /** Lado máximo de textura, por defecto 1024. */
  textureSize?: number
  /** Calidad WebP del color, por defecto 76. */
  quality?: number
  /** Cuán áspero es, si el original no lo dice. Sin su mapa, nada es metal. */
  rough?: number
  /** Camino horneado. `reach`: a cuántos metros de la malla liviana se busca el original; `tint`: multiplica el color. */
  bake?: { reach: number; tint?: Point }
}

interface Chunk {
  material: Material
  position: Float32Array<ArrayBuffer>
  normal: Float32Array<ArrayBuffer>
  uv: Float32Array<ArrayBuffer>
  index: Uint32Array<ArrayBuffer>
}

/** Al relieve se le nota menos la compresión que al color, y pesa más. */
const RELIEF = 12
const QUIET = new Logger(Logger.Verbosity.WARN)

let shared: NodeIO | undefined
async function io(): Promise<NodeIO> {
  if (shared) return shared
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
  shared = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
  return shared
}

/** Algunos originales viejos guardan la pintura en `KHR_materials_pbrSpecularGlossiness`: se la pasa a donde la busca todo lo demás. */
function modernPaint(doc: Document): void {
  for (const material of doc.getRoot().listMaterials()) {
    const old = material.getExtension<PBRSpecularGlossiness>('KHR_materials_pbrSpecularGlossiness')
    if (!old) continue
    material.setBaseColorTexture(old.getDiffuseTexture()).setBaseColorFactor(old.getDiffuseFactor()).setMetallicRoughnessTexture(null).setExtension(old.extensionName, null)
  }
}

const AXES = ['x', 'y', 'z'] as const
const inside = ({ min, max }: Box, p: ArrayLike<number>, at = 0): boolean => AXES.every((_, k) => p[at + k]! >= min[k]! && p[at + k]! <= max[k]!)

/** Las mallas elegidas, cada una con las matrices de sus nodos ya aplicadas. */
function collect(doc: Document, pick: Pick): Chunk[] {
  const chunks: Chunk[] = []
  const wanted = new Set(pick.nodes)
  const skip = new Set(pick.skip)
  const visit = (node: Node, parent: Matrix4, taken: boolean): void => {
    if (skip.has(node.getName())) return
    const world = parent.clone().multiply(new Matrix4().fromArray(node.getMatrix()))
    const mine = taken || wanted.delete(node.getName())
    for (const primitive of mine ? node.getMesh()?.listPrimitives() ?? [] : []) {
      const [from, lit, uv, material] = [primitive.getAttribute('POSITION'), primitive.getAttribute('NORMAL'), primitive.getAttribute('TEXCOORD_0'), primitive.getMaterial()]
      // 4 = triángulos: los puntos y las líneas no son superficie.
      if (primitive.getMode() !== 4 || !from || (material && skip.has(material.getName()))) continue
      if (!material?.getBaseColorTexture() || !uv) throw new Error(`El material «${material?.getName() ?? 'sin nombre'}» de «${node.getName()}» no tiene textura de color`)
      if (!lit) throw new Error(`«${node.getName()}» no tiene normales`)
      const count = from.getCount()
      const chunk: Chunk = {
        material, position: new Float32Array(count * 3), normal: new Float32Array(count * 3), uv: new Float32Array(count * 2),
        index: Uint32Array.from(primitive.getIndices()?.getArray() ?? Array.from({ length: count }, (_, i) => i)),
      }
      const turn = new Matrix3().getNormalMatrix(world)
      const at = new Vector3()
      for (let i = 0; i < count; i++) {
        at.fromArray(from.getElement(i, [])).applyMatrix4(world).toArray(chunk.position, i * 3)
        at.fromArray(lit.getElement(i, [])).applyMatrix3(turn).normalize().toArray(chunk.normal, i * 3)
        chunk.uv.set(uv.getElement(i, []), i * 2)
      }
      // Un nodo espejado da vuelta sus caras: se las deja mirando para afuera.
      if (world.determinant() < 0) for (let t = 0; t < chunk.index.length; t += 3) chunk.index.subarray(t + 1, t + 3).reverse()
      chunks.push(chunk)
    }
    for (const child of node.listChildren()) visit(child, world, mine)
  }
  for (const node of doc.getRoot().listScenes()[0]?.listChildren() ?? []) visit(node, new Matrix4(), !pick.nodes)
  if (wanted.size > 0) throw new Error(`El original no tiene: ${[...wanted].join(', ')}`)
  return chunks
}

/** Un número por lugar: los puntos repetidos de una costura comparten el suyo. */
function places(position: Float32Array): Uint32Array {
  const seen = new Map<string, number>()
  return Uint32Array.from({ length: position.length / 3 }, (_, i) => {
    const key = `${position[i * 3]},${position[i * 3 + 1]},${position[i * 3 + 2]}`
    const at = seen.get(key) ?? i
    seen.set(key, at)
    return at
  })
}

const keepFaces = (chunk: Chunk, keep: (face: number) => boolean): Chunk => ({ ...chunk, index: chunk.index.filter((_, i) => keep(i - i % 3)) })

/** Las piezas sueltas (caras que se tocan) cuya caja tiene el centro en `within`. */
function piecesIn(chunk: Chunk, within: Box): Chunk {
  const { position, index } = chunk
  const at = places(position)
  const head = Uint32Array.from(at)
  const root = (i: number): number => {
    while (head[i] !== i) i = head[i] = head[head[i]!]!
    return i
  }
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) head[root(at[index[t + k]!]!)] = root(at[index[t]!]!)
  const boxes = new Map<number, { min: number[]; max: number[] }>()
  for (const i of index) {
    const id = root(at[i]!)
    const box = boxes.get(id) ?? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
    boxes.set(id, box)
    for (let k = 0; k < 3; k++) {
      box.min[k] = Math.min(box.min[k]!, position[i * 3 + k]!)
      box.max[k] = Math.max(box.max[k]!, position[i * 3 + k]!)
    }
  }
  const taken = new Set([...boxes].filter(([, { min, max }]) => inside(within, min.map((v, k) => (v + max[k]!) / 2))).map(([id]) => id))
  return keepFaces(chunk, (t) => taken.has(root(at[index[t]!]!)))
}

/** Gira, recorta, y con una sola escala deja el objeto en metros, centrado y apoyado en el piso. */
function stand(chunks: readonly Chunk[], { size, turn = [], trim, flat = Infinity, sink = 0 }: ExternalOptions): Chunk[] {
  const spin = new Matrix4()
  for (const [axis, degrees] of turn) spin.premultiply(new Matrix4().makeRotationAxis(new Vector3(+(axis === 'x'), +(axis === 'y'), +(axis === 'z')), degrees * Math.PI / 180))
  const at = new Vector3()
  for (const { position, normal } of chunks) for (let i = 0; i < position.length; i += 3) {
    at.fromArray(normal, i).applyMatrix4(spin).toArray(normal, i)
    at.fromArray(position, i).applyMatrix4(spin)
    if (at.y > flat) at.y = flat + (at.y - flat) * 0.06
    at.toArray(position, i)
  }
  const kept = trim ? chunks.map((chunk) => keepFaces(chunk, (t) => inside(trim, [0, 1, 2].map((k) => [0, 1, 2].reduce((sum, v) => sum + chunk.position[chunk.index[t + v]! * 3 + k]! / 3, 0))))) : [...chunks]
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (const { position, index } of kept) for (const i of index) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k]!, position[i * 3 + k]!)
    max[k] = Math.max(max[k]!, position[i * 3 + k]!)
  }
  const along = AXES.indexOf(size.axis)
  const scale = size.meters / (max[along]! - min[along]!)
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Sin geometría: no quedó nada de lo elegido')
  const origin = [(min[0]! + max[0]!) / 2, min[1]! + sink / scale, (min[2]! + max[2]!) / 2]
  for (const { position } of kept) for (let i = 0; i < position.length; i++) position[i] = (position[i]! - origin[i % 3]!) * scale
  return kept.filter(({ index }) => index.length > 0)
}

/** Junta los pedazos de un mismo material y deja una sola vez cada punto igual en lugar, normal y UV. Los que difieren en algo son una costura, y siguen separados. */
function seamless(chunks: readonly Chunk[]): Chunk {
  const seen = new Map<string, number>()
  const [position, normal, uv]: [number[], number[], number[]] = [[], [], []]
  const index: number[] = []
  const round = (v: number, steps: number): number => Math.round(v * steps) / steps
  for (const chunk of chunks) for (const i of chunk.index) {
    const p = [0, 1, 2].map((k) => round(chunk.position[i * 3 + k]!, 1e4))
    const n = [0, 1, 2].map((k) => round(chunk.normal[i * 3 + k]!, 256))
    const t = [0, 1].map((k) => round(chunk.uv[i * 2 + k]!, 8192))
    const key = `${p.join()};${n.join()};${t.join()}`
    let at = seen.get(key)
    if (at === undefined) {
      at = position.length / 3
      seen.set(key, at)
      position.push(...p)
      normal.push(...n)
      uv.push(...t)
    }
    index.push(at)
  }
  return { material: chunks[0]!.material, position: new Float32Array(position), normal: new Float32Array(normal), uv: new Float32Array(uv), index: new Uint32Array(index) }
}

/** Cuánto pesa torcer la normal y correr la UV, contra mover la superficie. */
const WEIGHTS = [0.35, 0.35, 0.35, 1, 1]

/** Baja a `limit` triángulos sin inventar puntos: los que quedan conservan su UV y su normal. */
function simplify(chunk: Chunk, limit: number): Chunk {
  if (chunk.index.length / 3 <= limit) return chunk
  const count = chunk.position.length / 3
  const attributes = new Float32Array(count * 5)
  for (let i = 0; i < count; i++) attributes.set([...chunk.normal.subarray(i * 3, i * 3 + 3), ...chunk.uv.subarray(i * 2, i * 2 + 2)], i * 5)
  // Sin pegar costuras (`Permissive`): eso es lo que derrite la textura. Si así no alcanza, falla.
  const [index] = MeshoptSimplifier.simplifyWithAttributes(chunk.index, chunk.position, 3, attributes, 5, WEIGHTS, null, Math.floor(limit) * 3, 1)
  if (index.length > 0 && index.length / 3 <= limit) return { ...chunk, index: Uint32Array.from(index) }
  throw new Error(`«${chunk.material.getName()}» no baja de ${index.length / 3} a ${limit} triángulos sin romper la lámina: hay que hornearlo (\`bake\`)`)
}

async function webp(source: Texture, side: number, quality: number): Promise<Uint8Array> {
  return new Uint8Array(await sharp(source.getImage()!).resize(side, side, { fit: 'inside', withoutEnlargement: true }).removeAlpha().webp({ quality, effort: 5, smartSubsample: true }).toBuffer())
}

function addMesh(doc: Document, name: string, chunks: readonly Chunk[], dress: (source: Material) => Material): void {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()
  const scene = doc.getRoot().listScenes()[0] ?? doc.createScene('Scene')
  const mesh = doc.createMesh(name)
  for (const chunk of chunks) mesh.addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(chunk.position).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(chunk.normal).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(chunk.uv).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(chunk.index).setBuffer(buffer))
    .setMaterial(dress(chunk.material)))
  scene.addChild(doc.createNode(name).setMesh(mesh))
}

/** Las mallas de los tres niveles mirando solo la forma: la lámina se rehace después, así que las costuras no cuentan. */
function shapes(chunks: readonly Chunk[], limits: readonly number[]): Chunk[] {
  const plain = chunks.map((chunk) => ({ ...chunk, normal: new Float32Array(chunk.normal.length), uv: new Float32Array(chunk.uv.length), position: chunk.position.map((v) => Math.round(v * 2000) / 2000) }))
  let level = seamless(plain)
  return [0, 1, 2].map((i) => {
    const limit = limits[i] ?? limits.at(-1)!
    if (level.index.length / 3 > limit) {
      const [index] = MeshoptSimplifier.simplify(level.index, level.position, 3, Math.floor(limit) * 3, 1, ['Prune'])
      if (index.length === 0) throw new Error(`La forma no llega a ${limit} triángulos`)
      level = { ...level, index: Uint32Array.from(index) }
    }
    return level
  })
}

/** Lo elegido, en metros y con sus mapas, para que `blender/scan.py` lo hornee. */
async function bakeExternal(chunks: readonly Chunk[], target: string, name: string, options: ExternalOptions, { reach, tint = [1, 1, 1] }: NonNullable<ExternalOptions['bake']>): Promise<void> {
  const raw = ensureDir(rawDir(`externo-${name}`))
  const doc = new Document()
  const copies = new Map<Material, Material>()
  for (const { material } of chunks) {
    if (copies.has(material)) continue
    const copy = doc.createMaterial(`m${copies.size}`).setBaseColorFactor(material.getBaseColorFactor()).setRoughnessFactor(options.rough ?? 0.85).setMetallicFactor(0)
    const put = async (kind: string, source: Texture | null, set: (texture: Texture) => void): Promise<void> => {
      if (source) set(doc.createTexture(`${copy.getName()}_${kind}`).setMimeType('image/png').setImage(new Uint8Array(await sharp(source.getImage()!).removeAlpha().png({ compressionLevel: 1 }).toBuffer())))
    }
    await put('color', material.getBaseColorTexture(), (texture) => copy.setBaseColorTexture(texture))
    await put('normal', material.getNormalTexture(), (texture) => copy.setNormalTexture(texture))
    await put('orm', material.getMetallicRoughnessTexture(), (texture) => copy.setMetallicRoughnessTexture(texture).setMetallicFactor(1).setRoughnessFactor(1))
    copies.set(material, copy)
  }
  addMesh(doc, 'original', chunks, (material) => copies.get(material)!)
  const bare = doc.createMaterial(name)
  for (const [i, level] of shapes(chunks, options.limits).entries()) addMesh(doc, `LOD${i}`, [level], () => bare)
  const source = join(raw, 'original.glb')
  await new NodeIO().write(source, doc)
  const side = options.textureSize ?? 1024
  await runBlender('scan.py', [source, raw, name, String(side), String(reach), tint.join(',')])
  const quality = options.quality ?? 76
  await packModel(join(raw, `${name}.glb`), target, { maps: { color: { size: side, quality }, normal: { size: side, quality: quality - RELIEF }, orm: { size: side / 2, quality: 75 } } })
}

/** Convierte `source` en `target`. Falla si algo de lo elegido no tiene pintura o si los topes lo romperían. */
export async function packExterno(source: string, target: string, options: ExternalOptions): Promise<void> {
  const pick = options.pick ?? {}
  const original = await (await io()).read(source)
  modernPaint(original)
  const all = collect(original, pick)
  const chunks = stand(pick.within ? all.map((chunk) => piecesIn(chunk, pick.within!)) : all, options)
  const name = target.split('/').pop()!.replace(/\.glb$/, '')
  if (options.bake) return bakeExternal(chunks, target, name, options, options.bake)
  const materials = new Set(chunks.map(({ material }) => material))
  if (materials.size > 1) throw new Error(`${name}: ${materials.size} materiales; el juego dibuja uno por modelo, hay que hornearlo (\`bake\`)`)

  const whole = seamless(chunks)
  const from = whole.material
  const [side, quality] = [options.textureSize ?? 1024, options.quality ?? 76]
  const out = new Document().setLogger(QUIET)
  out.createExtension(EXTTextureWebP).setRequired(true)
  const [red = 1, green = 1, blue = 1] = from.getBaseColorFactor()
  const [color, normal, orm] = [from.getBaseColorTexture()!, from.getNormalTexture(), from.getMetallicRoughnessTexture()]
  const texture = async (kind: string, map: Texture, size = side, q = quality): Promise<Texture> => out.createTexture(`${name}_${kind}`).setMimeType('image/webp').setImage(await webp(map, size, q))
  const material = out.createMaterial(name).setDoubleSided(from.getDoubleSided()).setBaseColorFactor([red, green, blue, 1]).setBaseColorTexture(await texture('color', color))
    .setMetallicFactor(orm ? from.getMetallicFactor() : 0).setRoughnessFactor(orm ? from.getRoughnessFactor() : options.rough ?? 0.85)
  if (normal) material.setNormalTexture(await texture('normal', normal, side, quality - RELIEF))
  // Muchos originales dejan el rojo del ORM sin usar: la sombra de contacto se toma solo si la declaran.
  if (orm) {
    const packed = await texture('orm', orm, side / 2, 75)
    material.setMetallicRoughnessTexture(packed)
    if (from.getOcclusionTexture() === orm) material.setOcclusionTexture(packed)
  }
  let level = whole
  for (let i = 0; i < 3; i++) {
    level = simplify(level, options.limits[i] ?? options.limits.at(-1)!)
    addMesh(out, `LOD${i}`, [level], () => material)
  }
  await out.transform(prune({ keepAttributes: true, keepSolidTextures: true }), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ pattern: /^(NORMAL|TEXCOORD)/ }))
  out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  ensureDir(dirname(target))
  await (await io()).write(target, out)
}

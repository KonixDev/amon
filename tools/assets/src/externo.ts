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
import { type Patch, coverPatches, packModel } from './glb.ts'
import { ensureDir } from './paths.ts'
import { textureMap } from './polyhaven.ts'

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

/** Cuánto toma una piedra de la del mundo. El resto es del original: forma, grietas y manchas. */
export interface StoneLook {
  /** Gris medio, lineal; por defecto, el de los peñascos de siempre. */
  grey?: number
  /** Qué parte de su propio color conserva, de 0 a 1. */
  keep?: number
  /** Cuánto se le nota la veta del terreno: repone el detalle fino que la foto no alcanza. */
  grain?: number
  /** Cuánto se separa lo claro de lo oscuro: 1, como en la foto. */
  contrast?: number
  /** Brillo medio final, lineal, para que dos piezas de una misma pared salgan iguales. */
  level?: number
  /** Desde qué ángulo un pliegue se sombrea partido. */
  crease?: number
}

export interface ExternalOptions {
  /** La medida real: cuántos metros tiene el objeto en ese eje, ya girado y recortado. Es la única escala. */
  size: { axis: Axis; meters: number }
  /** Giros en grados, en orden, hasta dejar el frente hacia -Z y el techo hacia +Y. No hay forma de espejar. */
  turn?: readonly (readonly [Axis, number])[]
  /** En vez de giros: qué direcciones del original van a +Y y a -Z. Para lo que vino de costado en un ángulo cualquiera. */
  aim?: { up: Point; front: Point }
  /**
   * Algo que se lleva en la mano: el origen va en el medio del mango, a estos metros del extremo de abajo (`y`) o de atrás (`z`).
   * El medio se mide ahí mismo, en la malla: un mango curvo queda en la palma igual.
   */
  grip?: { axis: 'y' | 'z'; at: number }
  /** Se cuelga de una pared: a cuántos metros del origen va el dorso (+Z). El juego separa la pieza medio fondo de su caja, y algo más fino quedaría flotando. */
  back?: number
  /** Cada material conserva su lámina y se dibuja aparte, como los objetos de la mano de siempre. */
  several?: boolean
  pick?: Pick
  /** Ya girado, en las medidas del original: las caras con el centro afuera se tiran (el piso de un escaneo). */
  trim?: Box
  /** Ya girado, en las medidas del original: lo que pasa de este alto se aplasta. Un escaneo hecho desde el suelo inventa el techo que no vio. */
  flat?: number
  /** Centrado por la superficie que asoma y no por su caja: para algo más ancho de un lado. */
  even?: boolean
  /** Metros que quedan bajo tierra. */
  sink?: number
  /** El escaneo no tiene fondo: metros que baja, derecho, el borde de abajo, para que en una ladera no quede a la vista el hueco. */
  skirt?: number
  /** Le falta un lado entero, hasta arriba: `skirt` cuelga de todo el borde y llega hasta el suelo. */
  open?: boolean
  /**
   * Un acantilado, que es un escaneo de una sola cara: el frente (-Z) queda como está, las puntas y el borde de arriba se doblan
   * hacia la ladera, y de todo el borde sale una pared hacia atrás, con el dorso tapado. `deep`: metros de fondo en total.
   */
  facade?: { deep: number; bend?: number }
  /**
   * Solo con `bake`: antes de bajarla, la malla se rehace desde el volumen que encierra, con esta fineza en metros. Un escaneo recortado
   * y doblado trae pliegues, caras cruzadas y un borde dentado, y bajado así queda en astillas; rehecho, es una sola piel cerrada.
   */
  remesh?: number
  /** Topes de triángulos de LOD0, LOD1 y LOD2. */
  limits: readonly number[]
  /** Pedazos de la lámina que se tapan con lo de al lado, en el color, el relieve y el brillo. Sobre 1024. */
  patches?: readonly Patch[]
  /** Lado máximo de textura, por defecto 1024. */
  textureSize?: number
  /** Calidad WebP del color, por defecto 76. */
  quality?: number
  /** Cuán áspero es, si el original no lo dice. Sin su mapa, nada es metal. */
  rough?: number
  /** Camino horneado. `reach`: a cuántos metros de la malla liviana se busca el original; `tint`: multiplica el color; `stone`: es una piedra, y va con las del mundo. */
  bake?: { reach: number; tint?: Point; stone?: StoneLook }
}

interface Chunk {
  material: Material
  position: Float32Array<ArrayBuffer>
  normal: Float32Array<ArrayBuffer>
  uv: Float32Array<ArrayBuffer>
  index: Uint32Array<ArrayBuffer>
}

/** Al relieve se le nota menos la compresión que al color, y pesa más. En la piedra, todavía menos: es puro grano. */
const RELIEF = 12
const STONE_RELIEF = 16
/** Medio milímetro: no se ve y comprime mejor. */
const STEPS = { position: 2048, uv: 4096, normal: 127 } as const
/** Con `AMON_ASSETS_PASO=empaquetar`, sin volver a abrir Blender (para ajustar pesos), como `wild.ts`. */
const PACK_ONLY = process.env['AMON_ASSETS_PASO'] === 'empaquetar'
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
function stand(chunks: readonly Chunk[], { size, even = false, turn = [], aim, grip, back, trim, flat = Infinity, sink = 0, skirt = 0, facade: wall }: ExternalOptions): Chunk[] {
  const spin = new Matrix4()
  for (const [axis, degrees] of turn) spin.premultiply(new Matrix4().makeRotationAxis(new Vector3(+(axis === 'x'), +(axis === 'y'), +(axis === 'z')), degrees * Math.PI / 180))
  if (aim) {
    const back = new Vector3(...aim.front).normalize().negate()
    const up = new Vector3(...aim.up).addScaledVector(back, -new Vector3(...aim.up).dot(back)).normalize()
    spin.makeBasis(up.clone().cross(back), up, back).transpose()
  }
  const at = new Vector3()
  for (const { position, normal } of chunks) for (let i = 0; i < position.length; i += 3) {
    at.fromArray(normal, i).applyMatrix4(spin).toArray(normal, i)
    at.fromArray(position, i).applyMatrix4(spin)
    if (at.y > flat) at.y = flat + (at.y - flat) * 0.06
    at.toArray(position, i)
  }
  const cut = trim ? chunks.map((chunk) => keepFaces(chunk, (t) => inside(trim, [0, 1, 2].map((k) => [0, 1, 2].reduce((sum, v) => sum + chunk.position[chunk.index[t + v]! * 3 + k]! / 3, 0))))) : [...chunks]
  const kept = trim || skirt > 0 || wall ? swept(cut) : cut
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (const { position, index } of kept) for (const i of index) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k]!, position[i * 3 + k]!)
    max[k] = Math.max(max[k]!, position[i * 3 + k]!)
  }
  const along = AXES.indexOf(size.axis)
  const scale = size.meters / (max[along]! - min[along]!)
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Sin geometría: no quedó nada de lo elegido')
  let middle = [(min[0]! + max[0]!) / 2, (min[2]! + max[2]!) / 2]
  if (even) {
    const sum = [0, 0, 0]
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
    for (const { position, index } of kept) for (let t = 0; t < index.length; t += 3) {
      for (const [k, v] of [a, b, c].entries()) v.fromArray(position, index[t + k]! * 3)
      if ((a.y + b.y + c.y) / 3 < min[1]! + sink / scale) continue
      const [x, z] = [(a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3], area = b.sub(a).cross(c.sub(a)).length()
      sum[0]! += x * area; sum[1]! += z * area; sum[2]! += area
    }
    middle = [sum[0]! / sum[2]!, sum[1]! / sum[2]!]
  }
  const origin = [middle[0]!, min[1]! + sink / scale, middle[1]!]
  if (back !== undefined) origin[2] = max[2]! - back / scale
  if (grip) {
    const k = AXES.indexOf(grip.axis), height = grip.axis === 'y' ? min[1]! + grip.at / scale : max[2]! - grip.at / scale
    const sides = [0, 1, 2].filter((n) => n !== k), cut = crossing(kept, k, height)
    origin[k] = height
    for (const n of sides) origin[n] = (cut.min[n]! + cut.max[n]!) / 2
  }
  for (const { position } of kept) for (let i = 0; i < position.length; i++) position[i] = (position[i]! - origin[i % 3]!) * scale
  return kept.filter(({ index }) => index.length > 0)
}

/** La caja de lo que corta el plano `k = at`: el grueso del mango en ese lugar. */
function crossing(chunks: readonly Chunk[], k: number, at: number): { min: number[]; max: number[] } {
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (const { position, index } of chunks) for (let t = 0; t < index.length; t += 3) for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
    const [a, b] = [index[t + i]! * 3, index[t + j]! * 3], [from, to] = [position[a + k]!, position[b + k]!]
    if ((from - at) * (to - at) > 0 || from === to) continue
    for (const n of [0, 1, 2]) {
      const v = position[a + n]! + (position[b + n]! - position[a + n]!) * (at - from) / (to - from)
      min[n] = Math.min(min[n]!, v); max[n] = Math.max(max[n]!, v)
    }
  }
  if (!Number.isFinite(min[0]!)) throw new Error('A la altura de la mano no hay mango')
  return { min, max }
}

/** Una pieza suelta con menos caras que esta parte de la más grande es una miga. */
const CRUMB = 0.06

/** Lo que queda de un escaneo recortado, sin las migas ni los restos de suelo que tenía alrededor. */
function swept(chunks: readonly Chunk[]): Chunk[] {
  const names = new Map<string, number>()
  const head: number[] = []
  const root = (i: number): number => {
    while (head[i] !== i) i = head[i] = head[head[i]!]!
    return i
  }
  const at = chunks.map(({ position }) => Uint32Array.from({ length: position.length / 3 }, (_, i) => {
    const key = [0, 1, 2].map((k) => Math.round(position[i * 3 + k]! * 1e4)).join()
    const known = names.get(key) ?? head.push(head.length) - 1
    names.set(key, known)
    return known
  }))
  chunks.forEach(({ index }, c) => { for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) head[root(at[c]![index[t + k]!]!)] = root(at[c]![index[t]!]!) })
  const faces = new Map<number, number>()
  chunks.forEach(({ index }, c) => { for (let t = 0; t < index.length; t += 3) { const id = root(at[c]![index[t]!]!); faces.set(id, (faces.get(id) ?? 0) + 1) } })
  const least = Math.max(...faces.values()) * CRUMB
  return chunks.map((chunk, c) => keepFaces(chunk, (t) => faces.get(root(at[c]![chunk.index[t]!]!))! >= least))
}

/** Cuántas caras comparte cada arista (`times`; 1 es un borde suelto) y entre qué alturas van. */
function rims(chunks: readonly Chunk[]): { times: Map<string, number>; name: (c: Chunk, i: number) => string; edge: (a: string, b: string) => string; low: number; high: number } {
  const [name, edge] = [(c: Chunk, i: number): string => [0, 1, 2].map((k) => Math.round(c.position[i * 3 + k]! * 1e4)).join(), (a: string, b: string): string => (a < b ? `${a};${b}` : `${b};${a}`)]
  const times = new Map<string, number>()
  let [low, high] = [Infinity, -Infinity]
  for (const chunk of chunks) for (let t = 0; t < chunk.index.length; t += 3) {
    const at = [0, 1, 2].map((k) => name(chunk, chunk.index[t + k]!))
    for (let k = 0; k < 3; k++) {
      const key = edge(at[k]!, at[(k + 1) % 3]!), y = chunk.position[chunk.index[t + k]! * 3 + 1]!
      times.set(key, (times.get(key) ?? 0) + 1)
      low = Math.min(low, y); high = Math.max(high, y)
    }
  }
  return { times, name, edge, low, high }
}

/** Parte del alto desde la que un borde suelto ya no es el fondo, sino un agujero del escaneo. */
const SKIRT_TOP = 0.4

/** Hasta cuántos metros del marco se estira un borde dentado para que quede derecho. */
const STRAIGHT = 0.6

/** El borde de un recorte queda dentado, y cerrado hacia atrás sale lleno de pliegues: se lo lleva al marco recto de la cara. */
function square(chunks: readonly Chunk[]): void {
  const { times, name, edge } = rims(chunks)
  const loose = new Set<string>()
  const [min, max] = [[Infinity, Infinity], [-Infinity, -Infinity]] as [number[], number[]]
  for (const chunk of chunks) for (let t = 0; t < chunk.index.length; t += 3) for (let k = 0; k < 3; k++) {
    const [a, b] = [name(chunk, chunk.index[t + k]!), name(chunk, chunk.index[t + (k + 1) % 3]!)]
    if (times.get(edge(a, b)) === 1) { loose.add(a); loose.add(b) }
    for (const axis of [0, 1]) {
      const v = chunk.position[chunk.index[t + k]! * 3 + axis]!
      min[axis] = Math.min(min[axis]!, v); max[axis] = Math.max(max[axis]!, v)
    }
  }
  for (const chunk of chunks) {
    const moved = Array.from({ length: chunk.position.length / 3 }, (_, i) => loose.has(name(chunk, i)))
    for (const [i, yes] of moved.entries()) {
      if (!yes) continue
      const sides = [0, 1].flatMap((axis) => [min[axis]!, max[axis]!].map((to) => ({ axis, to, far: Math.abs(chunk.position[i * 3 + axis]! - to) }))).sort((a, b) => a.far - b.far)
      // En una esquina, a los dos lados.
      for (const { axis, to, far } of sides.slice(0, 2)) if (far < (axis === sides[0]!.axis && to === sides[0]!.to ? STRAIGHT : STRAIGHT / 4)) chunk.position[i * 3 + axis] = to
    }
  }
}

/** Dobla las puntas y la cima de una fachada hacia atrás, cada vez más cerca del borde: el canto queda adentro de la ladera. */
function curl(chunks: readonly Chunk[], deep: number, bend: number): void {
  let [x0, x1, top, bottom] = [Infinity, -Infinity, -Infinity, Infinity]
  for (const { position, index } of chunks) for (const i of index) {
    x0 = Math.min(x0, position[i * 3]!); x1 = Math.max(x1, position[i * 3]!)
    bottom = Math.min(bottom, position[i * 3 + 1]!); top = Math.max(top, position[i * 3 + 1]!)
  }
  const ease = (v: number): number => { const t = Math.min(Math.max(v, 0), 1); return t * t * (3 - 2 * t) }
  for (const { position } of chunks) for (let i = 0; i < position.length; i += 3) {
    const [x, y] = [position[i]!, position[i + 1]!]
    const side = ease((Math.abs(x - (x0 + x1) / 2) / ((x1 - x0) / 2) - 0.56) / 0.44), over = ease(((y - bottom) / (top - bottom) - 0.74) / 0.26)
    position[i + 2] = position[i + 2]! + Math.max(side, over * 0.7) * bend * deep
    position[i + 1] = y - (y - bottom) * side * 0.16
  }
}

/** Cuánto queda del ancho y del alto en el dorso de una fachada: baja y se angosta, y del lado de la loma no asoma una caja. */
const BEHIND = [0.84, 0.58] as const

/** Le cuelga al borde de abajo una pared de `depth` metros, pintada como el borde; con `open`, a todo el borde y hasta el suelo; con `back`, a todo el borde y hacia atrás, hasta `z = back`. */
function hem(chunks: readonly Chunk[], depth: number, { back, open = false }: { back?: number; open?: boolean } = {}): Chunk[] {
  const { times, name, edge, low, high } = rims(chunks)
  const top = open || back !== undefined ? Infinity : low + (high - low) * SKIRT_TOP
  return chunks.map((chunk) => {
    const [position, normal, uv, index] = [[...chunk.position], [...chunk.normal], [...chunk.uv], [...chunk.index]]
    for (let t = 0; t < chunk.index.length; t += 3) for (let k = 0; k < 3; k++) {
      const [a, b] = [chunk.index[t + k]!, chunk.index[t + (k + 1) % 3]!]
      if (times.get(edge(name(chunk, a), name(chunk, b))) !== 1 || Math.max(chunk.position[a * 3 + 1]!, chunk.position[b * 3 + 1]!) > top) continue
      const [dx, dy, dz] = [0, 1, 2].map((n) => chunk.position[b * 3 + n]! - chunk.position[a * 3 + n]!) as [number, number, number]
      // Recorrido al revés que la cara de la que cuelga, mira para el mismo lado que ella.
      const out = back === undefined ? [-dz, 0, dx] : [-dy, dx, 0], length = Math.hypot(...out)
      if (length < 1e-6) continue
      const at = position.length / 3
      for (const [i, far] of [[a, 0], [b, 0], [a, 1], [b, 1]] as const) {
        const z = chunk.position[i * 3 + 2]!
        const y = chunk.position[i * 3 + 1]!
        if (back !== undefined && far) position.push(chunk.position[i * 3]! * BEHIND[0], low + (y - low) * BEHIND[1], Math.max(back, z))
        else position.push(chunk.position[i * 3]!, far ? (open ? low : y) - depth : y, z)
        normal.push(out[0]! / length, out[1]! / length, out[2]! / length)
        uv.push(chunk.uv[i * 2]!, chunk.uv[i * 2 + 1]!)
      }
      index.push(at + 1, at, at + 2, at + 1, at + 2, at + 3)
      if (back === undefined) continue
      // El dorso, plano: del lado de atrás nunca se ve a través.
      const middle = position.length / 3
      position.push(0, low + (high - low) * BEHIND[1] / 2, back)
      normal.push(0, 0, 1)
      uv.push(0, 0)
      index.push(at + 3, at + 2, middle)
    }
    return { material: chunk.material, position: new Float32Array(position), normal: new Float32Array(normal), uv: new Float32Array(uv), index: new Uint32Array(index) }
  })
}

/** Qué parte de la cara queda por delante del frente, y cuánto asoma de lo que se pasa: si mandara la punta más salida, el resto de la pared quedaría adentro de la ladera. */
const AHEAD = 0.2
const POKE = 0.35

/** El frente queda a medio fondo del origen, como las piezas de siempre (`cliff_size`). */
function facade(chunks: readonly Chunk[], { deep, bend = 0.45 }: NonNullable<ExternalOptions['facade']>): Chunk[] {
  square(chunks)
  const face = chunks.flatMap(({ position, index }) => Array.from(index, (i) => position[i * 3 + 2]!)).sort((a, b) => a - b)
  const front = face[Math.floor(face.length * AHEAD)]!
  let out = 0
  for (const { position } of chunks) for (let i = 2; i < position.length; i += 3) {
    const z = position[i]! - front
    position[i] = z < 0 ? z * POKE : z
    out = Math.min(out, position[i]!)
  }
  curl(chunks, deep, bend)
  for (const { position } of chunks) for (let i = 2; i < position.length; i += 3) position[i] = Math.min(position[i]! - out - deep / 2, deep / 2)
  return hem(chunks, 0, { back: deep / 2 })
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

async function webp(source: Texture, side: number, quality: number, patches: readonly Patch[] = []): Promise<Uint8Array> {
  const image = source.getImage()!
  return new Uint8Array(await sharp(patches.length > 0 ? await coverPatches(image, patches) : image).resize(side, side, { fit: 'inside', withoutEnlargement: true }).removeAlpha().webp({ quality, effort: 5, smartSubsample: true }).toBuffer())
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

/** Triángulos con los que una malla que se va a rehacer (`remesh`) llega a Blender. */
const WHOLE = 160_000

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

/** Lo elegido, en metros y con sus mapas, para que `blender/scan.py` lo hornee. `seen`: lo que trae pintura del original; lo demás de `chunks` va con la veta del mundo sola. */
async function bakeExternal(chunks: readonly Chunk[], seen: readonly Chunk[], target: string, name: string, options: ExternalOptions, { reach, tint = [1, 1, 1], stone }: NonNullable<ExternalOptions['bake']>): Promise<void> {
  const raw = ensureDir(rawDir(`externo-${name}`))
  const [side, quality] = [options.textureSize ?? 1024, options.quality ?? 76]
  const pack = (): Promise<void> => packModel(join(raw, `${name}.glb`), target, {
    ...(stone ? { steps: STEPS } : {}),
    maps: { color: { size: side, quality }, normal: { size: side, quality: quality - (stone ? STONE_RELIEF : RELIEF) }, orm: { size: side / 2, quality: stone ? 60 : 75 } },
  })
  if (PACK_ONLY) return pack()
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
  addMesh(doc, 'original', seen, (material) => copies.get(material)!)
  const bare = doc.createMaterial(name)
  // Lo que se rehace va entero, y los topes los pone `scan.py`.
  for (const [i, level] of shapes(chunks, options.remesh ? [WHOLE] : options.limits).entries()) addMesh(doc, `LOD${i}`, [level], () => bare)
  const source = join(raw, 'original.glb')
  await new NodeIO().write(source, doc)
  await runBlender('scan.py', [source, raw, name, String(side), String(reach), tint.join(','), JSON.stringify(stone ? { grey: 0.225, keep: 0.3, grain: 0.6, contrast: 1.25, crease: 50, ...stone, tile: await textureMap('marble_cliff_02', 'Diffuse', '2k') } : null), JSON.stringify(options.remesh ? { voxel: options.remesh, limits: options.limits } : null)])
  await pack()
}

/** Convierte `source` en `target`. Falla si algo de lo elegido no tiene pintura o si los topes lo romperían. */
export async function packExterno(source: string, target: string, options: ExternalOptions): Promise<void> {
  const pick = options.pick ?? {}
  const original = await (await io()).read(source)
  modernPaint(original)
  const all = collect(original, pick)
  const placed = stand(pick.within ? all.map((chunk) => piecesIn(chunk, pick.within!)) : all, options)
  const chunks = options.facade ? facade(placed, options.facade) : options.skirt ? hem(placed, options.skirt, { open: options.open ?? false }) : placed
  const name = target.split('/').pop()!.replace(/\.glb$/, '')
  if (options.bake) return bakeExternal(chunks, options.facade || options.open ? placed : chunks, target, name, options, options.bake)
  const materials = [...new Set(chunks.map(({ material }) => material))]
  if (materials.length > 1 && !options.several) throw new Error(`${name}: ${materials.length} materiales; el juego dibuja uno por modelo, hay que hornearlo (\`bake\`)`)

  const [side, quality] = [options.textureSize ?? 1024, options.quality ?? 76]
  const out = new Document().setLogger(QUIET)
  out.createExtension(EXTTextureWebP).setRequired(true)
  /** El material del original con sus mapas achicados. */
  const dress = async (from: Material, called: string): Promise<Material> => {
    const [red = 1, green = 1, blue = 1] = from.getBaseColorFactor()
    const [color, normal, orm] = [from.getBaseColorTexture()!, from.getNormalTexture(), from.getMetallicRoughnessTexture()]
    const texture = async (kind: string, map: Texture, size = side, q = quality): Promise<Texture> => out.createTexture(`${called}_${kind}`).setMimeType('image/webp').setImage(await webp(map, size, q, options.patches))
    const material = out.createMaterial(called).setDoubleSided(from.getDoubleSided()).setBaseColorFactor([red, green, blue, 1]).setBaseColorTexture(await texture('color', color))
      .setMetallicFactor(orm ? from.getMetallicFactor() : 0).setRoughnessFactor(orm ? from.getRoughnessFactor() : options.rough ?? 0.85)
    if (normal) material.setNormalTexture(await texture('normal', normal, side, quality - RELIEF))
    // Muchos originales dejan el rojo del ORM sin usar: la sombra de contacto se toma solo si la declaran.
    if (orm) {
      const packed = await texture('orm', orm, side / 2, 75)
      material.setMetallicRoughnessTexture(packed)
      if (from.getOcclusionTexture() === orm) material.setOcclusionTexture(packed)
    }
    return material
  }
  const dressed = new Map<Material, Material>()
  for (const [i, from] of materials.entries()) dressed.set(from, await dress(from, materials.length > 1 ? `${name}_${i + 1}` : name))
  let level = materials.map((from) => seamless(chunks.filter(({ material }) => material === from)))
  for (let i = 0; i < 3; i++) {
    const limit = options.limits[i] ?? options.limits.at(-1)!, total = level.reduce((sum, { index }) => sum + index.length / 3, 0)
    // A cada material le toca del tope lo que pesa en el total.
    if (total > limit) level = level.map((chunk) => simplify(chunk, Math.floor(limit * chunk.index.length / 3 / total)))
    addMesh(out, `LOD${i}`, level, (from) => dressed.get(from)!)
  }
  await out.transform(prune({ keepAttributes: true, keepSolidTextures: true }), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ pattern: /^(NORMAL|TEXCOORD)/ }))
  out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  ensureDir(dirname(target))
  await (await io()).write(target, out)
}

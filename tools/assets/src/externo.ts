/**
 * Convierte un modelo de afuera (GLB de Objaverse o glTF de Poly Haven) al formato del juego: tres niveles LOD0..2,
 * una malla por nivel, texturas WebP recortadas, geometría normalizada a la caja del choque y Meshopt.
 *
 * No usa Blender: lee el documento con glTF-Transform, aplana los nodos, une lo que comparte material, simplifica con
 * meshoptimizer y escribe el `.glb` final.
 */
import { Document, NodeIO, type Texture } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, flatten, prune, quantize, reorder } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { Matrix3, Matrix4, Vector3 } from 'three'
import { ensureDir } from './paths.ts'
import { dirname } from 'node:path'

export interface Box {
  min: readonly [number, number, number]
  max: readonly [number, number, number]
}

export interface ExternalOptions {
  /** Caja final en metros: la del choque o la del modelo reemplazado. */
  box: Box
  /** Límite de triángulos por nivel, LOD0, LOD1 y LOD2. */
  limits: readonly number[]
  /** De qué eje de origen sale cada eje del juego. `x`, `y`, `z`, o con `-` para darlo vuelta. */
  map?: readonly [string, string, string]
  /** Giro alrededor de Y, en grados, antes de mapear los ejes. */
  yaw?: number
  /** Lado máximo de textura, por defecto 512. */
  textureSize?: number
  /** Calidad WebP del color, por defecto 78. */
  quality?: number
  /** Tope de materiales: los primitivos que comparten material se unen. */
  maxMaterials?: number
  /** Exponente < 1 que hincha la forma hacia las esquinas de la caja sin cambiar sus extremos (1 = sin tocar). */
  bulge?: number
  /** Elipsoide interno, en fracción de la media caja (0 = sin núcleo): rellena concavidades para que el choque siga dentro. */
  core?: number
  /** Conserva el alfa de los materiales no opacos como recorte de follaje (máscara y doble cara). */
  cutout?: boolean
  /** Escribe `COLOR_0` con el vaivén por altura, fase 0,5 y oclusión llena, como los árboles del juego. */
  sway?: boolean
  /** Renombra los materiales a `arbol_0`, `arbol_1`… para no disparar reglas de los árboles armados. */
  renameMaterials?: boolean
  /** Espesor interior hacia +Z en el LOD0: duplica la malla corrida para que el choque de acantilados tenga volumen. */
  thickness?: number
}

let shared: NodeIO | undefined
async function io(): Promise<NodeIO> {
  if (shared) return shared
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
  shared = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  })
  return shared
}

interface Chunk {
  material: MaterialData
  position: Float32Array<ArrayBuffer>
  normal: Float32Array<ArrayBuffer>
  uv: Float32Array<ArrayBuffer>
  index: Uint32Array<ArrayBuffer>
}

interface MaterialData {
  name: string
  color: [number, number, number, number]
  metal: number
  rough: number
  emissive: [number, number, number]
  alphaMode: string
  alphaCutoff: number
  doubleSided: boolean
  maps: Partial<Record<'color' | 'normal' | 'orm' | 'emissive', Texture>>
}

function mapMatrix(world: Matrix4, map: readonly [string, string, string]): Matrix4 {
  const swap = new Matrix4()
  // Cada fila del juego elige un eje del origen, con signo. La transformación original se conserva adentro.
  const axes = map.map((axis) => {
    const neg = axis.startsWith('-')
    const name = neg ? axis.slice(1) : axis
    const v = name === 'x' ? new Vector3(1, 0, 0) : name === 'y' ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1)
    if (neg) v.negate()
    return v
  })
  swap.set(
    axes[0]!.x, axes[0]!.y, axes[0]!.z, 0,
    axes[1]!.x, axes[1]!.y, axes[1]!.z, 0,
    axes[2]!.x, axes[2]!.y, axes[2]!.z, 0,
    0, 0, 0, 1,
  )
  return swap.multiply(world)
}

function readMaterial(source: import('@gltf-transform/core').Material): MaterialData {
  const c = source.getBaseColorFactor()
  const e = source.getEmissiveFactor()
  return {
    name: source.getName() || 'material',
    color: [c[0] ?? 1, c[1] ?? 1, c[2] ?? 1, c[3] ?? 1],
    metal: source.getMetallicFactor(),
    rough: source.getRoughnessFactor(),
    emissive: [e[0] ?? 0, e[1] ?? 0, e[2] ?? 0],
    alphaMode: source.getAlphaMode(),
    alphaCutoff: source.getAlphaCutoff(),
    doubleSided: source.getDoubleSided(),
    maps: {
      ...(source.getBaseColorTexture() ? { color: source.getBaseColorTexture()! } : {}),
      ...(source.getNormalTexture() ? { normal: source.getNormalTexture()! } : {}),
      ...(source.getMetallicRoughnessTexture() ? { orm: source.getMetallicRoughnessTexture()! } : {}),
      ...(source.getEmissiveTexture() ? { emissive: source.getEmissiveTexture()! } : {}),
    },
  }
}

/** Recorre la escena, aplana matrices y junta la geometría por material. */
function collect(doc: Document, yawDeg: number): Record<string, { material: MaterialData; position: number[]; normal: number[]; uv: number[]; index: number[] }> {
  const root = doc.getRoot()
  const byMaterial = new Map<string, { material: MaterialData; position: number[]; normal: number[]; uv: number[]; index: number[] }>()
  const yaw = new Matrix4().makeRotationY((yawDeg * Math.PI) / 180)
  const visit = (node: import('@gltf-transform/core').Node, parent: Matrix4): void => {
    const local = new Matrix4().fromArray(node.getMatrix())
    const world = parent.clone().multiply(local)
    const mesh = node.getMesh()
    if (mesh) {
      for (const primitive of mesh.listPrimitives()) {
        // 4 = TRIANGLES en glTF: se saltean puntos, líneas y tiras, que no son superficie del modelo.
        if (primitive.getMode() !== 4) continue
        const pos = primitive.getAttribute('POSITION')
        if (!pos) continue
        const nor = primitive.getAttribute('NORMAL')
        const uv = primitive.getAttribute('TEXCOORD_0')
        const material = readMaterial(primitive.getMaterial() ?? root.listMaterials()[0] ?? doc.createMaterial())
        const key = material.name
        const cur = byMaterial.get(key) ?? { material, position: [], normal: [], uv: [], index: [] }
        byMaterial.set(key, cur)
        const base = cur.position.length / 3
        const count = pos.getCount()
        const p: number[] = []
        const n: number[] = []
        const u: number[] = []
        const at = new Vector3()
        const normalMatrix = new Matrix3().getNormalMatrix(yaw).multiply(new Matrix3().getNormalMatrix(world))
        for (let i = 0; i < count; i++) {
          at.fromArray(pos.getElement(i, [])).applyMatrix4(world).applyMatrix4(yaw)
          p.push(at.x, at.y, at.z)
          if (nor) {
            at.fromArray(nor.getElement(i, []))
          } else {
            at.set(0, 1, 0)
          }
          at.applyMatrix3(normalMatrix).normalize()
          n.push(at.x, at.y, at.z)
          if (uv) {
            const pair = uv.getElement(i, [])
            u.push(pair[0] ?? 0, pair[1] ?? 0)
          } else {
            u.push(0, 0)
          }
        }
        const indices = primitive.getIndices()?.getArray()
        const mirror = world.determinant() < 0
        if (indices) {
          for (let i = 0; i < indices.length; i++) cur.index.push(base + (indices[i] ?? 0))
          if (mirror) for (let i = 0; i + 2 < indices.length; i += 3) {
            const at = cur.index.length - indices.length + i
            const swap = cur.index[at + 1]!
            cur.index[at + 1] = cur.index[at + 2]!
            cur.index[at + 2] = swap
          }
        } else {
          for (let i = 0; i < count; i += 3) {
            cur.index.push(base + i, base + (mirror ? i + 2 : i + 1), base + (mirror ? i + 1 : i + 2))
            if (i + 2 >= count) break
          }
        }
        for (let i = 0; i < p.length; i++) cur.position.push(p[i]!)
        for (let i = 0; i < n.length; i++) cur.normal.push(n[i]!)
        for (let i = 0; i < u.length; i++) cur.uv.push(u[i]!)
      }
    }
    for (const child of node.listChildren()) visit(child, world)
  }
  for (const scene of root.listScenes()) {
    const identity = new Matrix4()
    for (const child of scene.listChildren()) visit(child, identity)
  }
  return Object.fromEntries(byMaterial)
}

/** Pasa la geometría del origen a la caja final después de mapear los ejes. */
function refit(chunk: { position: number[]; normal: number[] }, matrix: Matrix4, box: Box): void {
  const p = chunk.position
  const n = chunk.normal
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const at = new Vector3()
  const m3 = new Matrix3().getNormalMatrix(matrix)
  for (let i = 0; i < p.length; i += 3) {
    at.set(p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0).applyMatrix4(matrix)
    p[i] = at.x
    p[i + 1] = at.y
    p[i + 2] = at.z
    for (let k = 0; k < 3; k++) {
      const v = at.getComponent(k)
      if (v < min[k]!) min[k] = v
      if (v > max[k]!) max[k] = v
    }
    at.set(n[i] ?? 0, n[i + 1] ?? 0, n[i + 2] ?? 0).applyMatrix3(m3).normalize()
    n[i] = at.x
    n[i + 1] = at.y
    n[i + 2] = at.z
  }
  const scale = [0, 1, 2].map((k) => {
    const span = max[k]! - min[k]!
    return span > 1e-9 ? (box.max[k]! - box.min[k]!) / span : 0
  })
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = p[i + k] ?? 0
      p[i + k] = (v - min[k]!) * scale[k]! + box.min[k]!
    }
  }
}

function smoothNormals(chunk: Chunk): void {
  const acc: Float32Array<ArrayBuffer> = new Float32Array(chunk.position.length)
  for (let t = 0; t < chunk.index.length; t += 3) {
    const [a, b, c] = [chunk.index[t]!, chunk.index[t + 1]!, chunk.index[t + 2]!]
    const ax = chunk.position[a * 3] ?? 0, ay = chunk.position[a * 3 + 1] ?? 0, az = chunk.position[a * 3 + 2] ?? 0
    const bx = chunk.position[b * 3] ?? 0, by = chunk.position[b * 3 + 1] ?? 0, bz = chunk.position[b * 3 + 2] ?? 0
    const cx = chunk.position[c * 3] ?? 0, cy = chunk.position[c * 3 + 1] ?? 0, cz = chunk.position[c * 3 + 2] ?? 0
    const ux = bx - ax, uy = by - ay, uz = bz - az
    const vx = cx - ax, vy = cy - ay, vz = cz - az
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    for (const k of [a, b, c]) {
      acc[k * 3] = (acc[k * 3] ?? 0) + nx
      acc[k * 3 + 1] = (acc[k * 3 + 1] ?? 0) + ny
      acc[k * 3 + 2] = (acc[k * 3 + 2] ?? 0) + nz
    }
  }
  for (let i = 0; i < acc.length; i += 3) {
    const nx = acc[i] ?? 0, ny = acc[i + 1] ?? 0, nz = acc[i + 2] ?? 0
    const len = Math.hypot(nx, ny, nz)
    if (len > 1e-9) {
      chunk.normal[i] = nx / len
      chunk.normal[i + 1] = ny / len
      chunk.normal[i + 2] = nz / len
    }
  }
}

function simplify(chunk: Chunk, targetTris: number): Chunk {
  const tris = chunk.index.length / 3
  if (tris <= targetTris) return chunk
  // Los scans traen el mismo punto repetido en cada costura: se suelda por posición para que la simplificación avance.
  const cell = 1e-4
  const verts = chunk.position.length / 3
  const map = new Map<string, number>()
  const remap = new Uint32Array(verts)
  const pos: number[] = []
  const rep: number[] = []
  for (let i = 0; i < verts; i++) {
    const x = chunk.position[i * 3] ?? 0
    const y = chunk.position[i * 3 + 1] ?? 0
    const z = chunk.position[i * 3 + 2] ?? 0
    const key = `${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`
    let id = map.get(key)
    if (id === undefined) {
      id = pos.length / 3
      map.set(key, id)
      pos.push(x, y, z)
      rep.push(i)
    }
    remap[i] = id
  }
  const weldedIndex: Uint32Array<ArrayBuffer> = new Uint32Array(chunk.index.length)
  for (let i = 0; i < chunk.index.length; i++) weldedIndex[i] = remap[chunk.index[i] ?? 0] ?? 0
  const target = Math.max(3, Math.floor(targetTris) * 3)
  const weldedPositions: Float32Array<ArrayBuffer> = new Float32Array(pos)
  let [indices] = MeshoptSimplifier.simplify(weldedIndex, weldedPositions, 3, target, 1.0, [])
  const sloppy = MeshoptSimplifier as unknown as {
    simplifySloppy(indices: Uint32Array<ArrayBuffer>, positions: Float32Array<ArrayBuffer>, stride: number, lock: null, target: number, error: number): [Uint32Array<ArrayBuffer>, number]
  }
  if (indices.length > target) [indices] = sloppy.simplifySloppy(weldedIndex, weldedPositions, 3, null, target, 100.0)
  // Normales suaves sobre la malla simplificada; la UV sale del primer vértice de cada punto.
  const counts = pos.length / 3
  const acc = new Float32Array(counts * 3)
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!]
    const ax = pos[a * 3] ?? 0, ay = pos[a * 3 + 1] ?? 0, az = pos[a * 3 + 2] ?? 0
    const bx = pos[b * 3] ?? 0, by = pos[b * 3 + 1] ?? 0, bz = pos[b * 3 + 2] ?? 0
    const cx = pos[c * 3] ?? 0, cy = pos[c * 3 + 1] ?? 0, cz = pos[c * 3 + 2] ?? 0
    const ux = bx - ax, uy = by - ay, uz = bz - az
    const vx = cx - ax, vy = cy - ay, vz = cz - az
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    for (const k of [a, b, c]) {
      acc[k * 3] = (acc[k * 3] ?? 0) + nx
      acc[k * 3 + 1] = (acc[k * 3 + 1] ?? 0) + ny
      acc[k * 3 + 2] = (acc[k * 3 + 2] ?? 0) + nz
    }
  }
  const used = new Map<number, number>()
  const outPos: number[] = []
  const outNor: number[] = []
  const outUv: number[] = []
  const outIdx = new Uint32Array(indices.length)
  for (let i = 0; i < indices.length; i++) {
    const old = indices[i]!
    let next = used.get(old)
    if (next === undefined) {
      next = outPos.length / 3
      used.set(old, next)
      outPos.push(pos[old * 3] ?? 0, pos[old * 3 + 1] ?? 0, pos[old * 3 + 2] ?? 0)
      const nx = acc[old * 3] ?? 0, ny = acc[old * 3 + 1] ?? 0, nz = acc[old * 3 + 2] ?? 0
      const len = Math.hypot(nx, ny, nz)
      const r = rep[old] ?? 0
      if (len > 1e-9) outNor.push(nx / len, ny / len, nz / len)
      else outNor.push(chunk.normal[r * 3] ?? 0, chunk.normal[r * 3 + 1] ?? 1, chunk.normal[r * 3 + 2] ?? 0)
      outUv.push(chunk.uv[r * 2] ?? 0, chunk.uv[r * 2 + 1] ?? 0)
    }
    outIdx[i] = next
  }
  return {
    material: chunk.material,
    position: new Float32Array(outPos),
    normal: new Float32Array(outNor),
    uv: new Float32Array(outUv),
    index: outIdx,
  }
}

async function textureBytes(source: Texture, side: number, quality: number, keepAlpha = false): Promise<Uint8Array> {
  const image = source.getImage()
  if (!image) throw new Error('Textura sin imagen')
  const resized = sharp(image).resize(side, side, { fit: 'inside', withoutEnlargement: true })
  const png = await (keepAlpha ? resized.ensureAlpha() : resized.removeAlpha()).webp({ quality, effort: 5, smartSubsample: true, alphaQuality: 88 }).toBuffer()
  return new Uint8Array(png)
}

async function writeMaterial(doc: Document, made: Map<Texture, Texture>, data: MaterialData, side: number, quality: number, cutout: boolean): Promise<import('@gltf-transform/core').Material> {
  // Los originales de props son opacos aunque su archivo diga BLEND: el alfa se recorta y no debe ordenar dibujos.
  // En los árboles, el follaje conserva el recorte alfa (`MASK`) y la doble cara.
  const foliage = cutout && data.alphaMode !== 'OPAQUE'
  const material = doc.createMaterial(data.name).setBaseColorFactor(data.color).setMetallicFactor(data.metal).setRoughnessFactor(data.rough).setEmissiveFactor(data.emissive).setAlphaMode(foliage ? 'MASK' : 'OPAQUE').setAlphaCutoff(0.4).setDoubleSided(foliage ? true : data.doubleSided)
  for (const [slot, original] of Object.entries(data.maps) as Array<[keyof MaterialData['maps'], Texture | undefined]>) {
    if (!original) continue
    let copy = made.get(original)
    if (!copy) {
      copy = doc.createTexture(original.getName() || slot).setMimeType('image/webp').setImage(await textureBytes(original, side, slot === 'normal' ? Math.min(88, quality + 8) : quality, foliage && slot === 'color'))
      made.set(original, copy)
    }
    if (slot === 'color') material.setBaseColorTexture(copy)
    if (slot === 'normal') material.setNormalTexture(copy)
    if (slot === 'orm') material.setMetallicRoughnessTexture(copy).setOcclusionTexture(copy)
    if (slot === 'emissive') material.setEmissiveTexture(copy)
  }
  return material
}

/** Convierte `source` en `target` con la caja y los topes pedidos. */
export async function packExterno(source: string, target: string, options: ExternalOptions): Promise<void> {
  const reader = await io()
  const doc = await reader.read(source)
  for (const a of doc.getRoot().listAnimations()) a.dispose()
  for (const s of doc.getRoot().listSkins()) s.dispose()
  for (const c of doc.getRoot().listCameras()) c.dispose()
  await doc.transform(flatten())
  const raw = collect(doc, options.yaw ?? 0)
  const chunks = Object.values(raw)
  if (chunks.length === 0) throw new Error(`Sin geometría: ${source}`)
  if (options.maxMaterials !== undefined && chunks.length > options.maxMaterials) {
    throw new Error(`${source}: ${chunks.length} materiales, tope ${options.maxMaterials}`)
  }
  const mapped = mapMatrix(new Matrix4(), options.map ?? ['x', 'y', 'z'])
  // La matriz de `map` reemplaza a la identidad; el giro ya se aplicó en `collect`.
  for (const chunk of chunks) refit(chunk, mapped, options.box)

  const flip = mapped.determinant() < 0
  const renamed = new Map<MaterialData, string>()
  if (options.renameMaterials) for (const chunk of chunks) {
    if (!renamed.has(chunk.material)) renamed.set(chunk.material, `arbol_${renamed.size}`)
    chunk.material.name = renamed.get(chunk.material)!
  }
  const baseChunks: Chunk[] = chunks.map((chunk) => {
    const index = Uint32Array.from(chunk.index)
    if (flip) for (let i = 0; i + 2 < index.length; i += 3) {
      const a = index[i + 1]!
      index[i + 1] = index[i + 2]!
      index[i + 2] = a
    }
    return {
      material: chunk.material,
      position: new Float32Array(chunk.position),
      normal: new Float32Array(chunk.normal),
      uv: new Float32Array(chunk.uv),
      index,
    }
  })
  if (options.core && options.core > 0 && baseChunks[0]) {
    const first = baseChunks[0]
    const middle = [0, 1, 2].map((k) => (options.box.min[k]! + options.box.max[k]!) / 2)
    const radii = [0, 1, 2].map((k) => ((options.box.max[k]! - options.box.min[k]!) / 2) * options.core!)
    // UV: el del vértice más cerca del centro, un color de la misma roca.
    let best = 0
    let least = Infinity
    for (let i = 0; i < first.position.length / 3; i++) {
      const d = Math.hypot(first.position[i * 3]! - middle[0]!, first.position[i * 3 + 1]! - middle[1]!, first.position[i * 3 + 2]! - middle[2]!)
      if (d < least) { least = d; best = i }
    }
    const u = first.uv[best * 2] ?? 0.5
    const v = first.uv[best * 2 + 1] ?? 0.5
    const position = Array.from(first.position)
    const normal = Array.from(first.normal)
    const uv = Array.from(first.uv)
    const index = Array.from(first.index)
    const base = position.length / 3
    const rows = 12
    const cols = 20
    for (let r = 0; r <= rows; r++) {
      const theta = (r / rows) * Math.PI
      for (let c = 0; c <= cols; c++) {
        const phi = (c / cols) * Math.PI * 2
        const nx = Math.sin(theta) * Math.cos(phi)
        const ny = Math.cos(theta)
        const nz = Math.sin(theta) * Math.sin(phi)
        position.push(middle[0]! + nx * radii[0]!, middle[1]! + ny * radii[1]!, middle[2]! + nz * radii[2]!)
        normal.push(nx / radii[0]!, ny / radii[1]!, nz / radii[2]!)
        uv.push(u, v)
      }
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = base + r * (cols + 1) + c
      const b = a + cols + 1
      index.push(a, b, a + 1, a + 1, b, b + 1)
    }
    first.position = new Float32Array(position)
    first.normal = new Float32Array(normal)
    first.uv = new Float32Array(uv)
    first.index = Uint32Array.from(index)
  }
  const totalTris = baseChunks.reduce((sum, chunk) => sum + chunk.index.length / 3, 0)

  const out = new Document()
  const buffer = out.createBuffer()
  const scene = out.createScene()
  const madeTextures = new Map<Texture, Texture>()
  const materials = new Map<string, import('@gltf-transform/core').Material>()
  for (const chunk of baseChunks) {
    if (materials.has(chunk.material.name)) continue
    materials.set(chunk.material.name, await writeMaterial(out, madeTextures, chunk.material, options.textureSize ?? 512, options.quality ?? 78, options.cutout ?? false))
  }
  out.createExtension(EXTTextureWebP).setRequired(true)

  const limits = options.limits
  for (let level = 0; level < 3; level++) {
    const rawLimit = limits[level] ?? limits[limits.length - 1] ?? totalTris
    const thick = level === 0 ? (options.thickness ?? 0) : 0
    const limit = thick > 0 ? Math.max(1, Math.floor(rawLimit / 2)) : rawLimit
    const mesh = out.createMesh(`LOD${level}`)
    let ratio = totalTris > limit ? (limit * 0.98) / totalTris : 1
    let parts: Chunk[] = []
    for (let attempt = 0; attempt < 8; attempt++) {
      parts = []
      for (const chunk of baseChunks) {
        const chunkTris = chunk.index.length / 3
        const targetTris = ratio < 1 ? Math.max(1, Math.floor(chunkTris * ratio)) : chunkTris
        const simple = simplify(chunk, targetTris)
        if (simple.index.length === 0) continue
        parts.push(simple)
      }
      const got = parts.reduce((sum, part) => sum + part.index.length / 3, 0)
      if (got <= limit) break
      ratio *= Math.min(0.95, ((limit * 0.97) / got))
    }
    // La simplificación puede perder las puntas de la caja: se vuelve a ajustar cada nivel a la caja pedida.
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const part of parts) {
      for (let i = 0; i < part.position.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const v = part.position[i + k] ?? 0
          if (v < lo[k]!) lo[k] = v
          if (v > hi[k]!) hi[k] = v
        }
      }
    }
    const span = [0, 1, 2].map((k) => hi[k]! - lo[k]!)
    const middle = [0, 1, 2].map((k) => (options.box.min[k]! + options.box.max[k]!) / 2)
    const half = [0, 1, 2].map((k) => (options.box.max[k]! - options.box.min[k]!) / 2)
    const bulge = options.bulge ?? 1
    for (const part of parts) {
      for (let i = 0; i < part.position.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          if (span[k]! < 1e-9) continue
          const v = part.position[i + k] ?? 0
          let out = ((v - lo[k]!) / span[k]!) * (options.box.max[k]! - options.box.min[k]!) + options.box.min[k]!
          if (bulge < 1 && half[k]! > 1e-9) {
            const unit = (out - middle[k]!) / half[k]!
            out = middle[k]! + Math.sign(unit) * Math.pow(Math.abs(unit), bulge) * half[k]!
          }
          part.position[i + k] = out
        }
      }
      if (bulge < 1) smoothNormals(part)
      if (thick > 0) {
        // Copia corrida hacia +Z con las caras dadas vuelta: cierra el volumen para `fitBoxes` sin cambiar el frente.
        // Antes se comprime la profundidad para que la copia entre en la caja del choque.
        const zMin = options.box.min[2]!
        const zMax = options.box.max[2]!
        const spanZ = zMax - zMin
        if (spanZ > thick) {
          const factor = (spanZ - thick) / spanZ
          for (let i = 2; i < part.position.length; i += 3) part.position[i] = zMin + (((part.position[i] ?? zMin) - zMin) * factor)
        }
        const count = part.position.length / 3
        const pos: Float32Array<ArrayBuffer> = new Float32Array(count * 6)
        const nor: Float32Array<ArrayBuffer> = new Float32Array(count * 6)
        const uv: Float32Array<ArrayBuffer> = new Float32Array(count * 4)
        for (let i = 0; i < count; i++) {
          for (let k = 0; k < 3; k++) {
            pos[i * 3 + k] = part.position[i * 3 + k] ?? 0
            pos[(count + i) * 3 + k] = part.position[i * 3 + k] ?? 0
            nor[i * 3 + k] = part.normal[i * 3 + k] ?? 0
            nor[(count + i) * 3 + k] = -(part.normal[i * 3 + k] ?? 0)
          }
          pos[(count + i) * 3 + 2] = (pos[(count + i) * 3 + 2] ?? 0) + thick
          uv[i * 2] = part.uv[i * 2] ?? 0
          uv[i * 2 + 1] = part.uv[i * 2 + 1] ?? 0
          uv[(count + i) * 2] = part.uv[i * 2] ?? 0
          uv[(count + i) * 2 + 1] = part.uv[i * 2 + 1] ?? 0
        }
        const idx: Uint32Array<ArrayBuffer> = new Uint32Array(part.index.length * 2)
        for (let i = 0; i < part.index.length; i += 3) {
          const [a, b, c] = [part.index[i]!, part.index[i + 1]!, part.index[i + 2]!]
          idx[i] = a
          idx[i + 1] = b
          idx[i + 2] = c
          const at = part.index.length + i
          idx[at] = a + count
          idx[at + 1] = c + count
          idx[at + 2] = b + count
        }
        part.position = pos
        part.normal = nor
        part.uv = uv
        part.index = idx
      }
      const material = materials.get(part.material.name)!
      const primitive = out.createPrimitive()
        .setAttribute('POSITION', out.createAccessor().setType('VEC3').setArray(part.position).setBuffer(buffer))
        .setAttribute('NORMAL', out.createAccessor().setType('VEC3').setArray(part.normal).setBuffer(buffer))
        .setAttribute('TEXCOORD_0', out.createAccessor().setType('VEC2').setArray(part.uv).setBuffer(buffer))
        .setIndices(out.createAccessor().setType('SCALAR').setArray(part.index).setBuffer(buffer))
        .setMaterial(material)
      if (options.sway) {
        const count = part.position.length / 3
        const colors: Float32Array<ArrayBuffer> = new Float32Array(count * 4)
        const low = options.box.min[1]!
        const span = Math.max(1e-6, options.box.max[1]! - low)
        for (let i = 0; i < count; i++) {
          const up = Math.min(1, Math.max(0, ((part.position[i * 3 + 1] ?? low) - low) / span))
          colors[i * 4] = up
          colors[i * 4 + 1] = 0.5
          colors[i * 4 + 2] = 1
          colors[i * 4 + 3] = 1
        }
        primitive.setAttribute('COLOR_0', out.createAccessor().setType('VEC4').setArray(colors).setBuffer(buffer))
      }
      mesh.addPrimitive(primitive)
    }
    const node = out.createNode(`LOD${level}`).setMesh(mesh)
    scene.addChild(node)
  }
  out.getRoot().listScenes()[0]?.setName('Scene')
  await out.transform(prune({ keepAttributes: true, keepLeaves: true }), dedup({ keepUniqueNames: true }))
  await out.transform(
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(NORMAL|TANGENT|TEXCOORD|COLOR|WEIGHTS)/ }),
  )
  out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  ensureDir(dirname(target))
  await (await io()).write(target, out)
}

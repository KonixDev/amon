/** Lotes: todas las copias de todas las formas que comparten material salen en una sola llamada por pasada. */
import { BatchedMesh, BufferAttribute, BufferGeometry, Color, MeshBasicMaterial } from 'three'
import type { Material, Matrix4 } from 'three'

/** `BatchedMesh` exige los mismos atributos en todas: posición, normal, uv y color. `tint` va al color de vértice. */
export function plain(source: BufferGeometry, tint: Color | null = null): BufferGeometry {
  const position = source.getAttribute('position')
  const { count } = position
  const normal = source.getAttribute('normal')
  const uv = source.getAttribute('uv')
  const color = source.getAttribute('color')
  const points = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const colors = new Uint16Array(count * 4)
  const unit = (v: number): number => Math.round(Math.min(Math.max(v, 0), 1) * 65535)
  for (let i = 0; i < count; i++) {
    points.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3)
    if (normal) normals.set([normal.getX(i), normal.getY(i), normal.getZ(i)], i * 3)
    if (uv) uvs.set([uv.getX(i), uv.getY(i)], i * 2)
    if (tint) colors.set([unit(tint.r), unit(tint.g), unit(tint.b), 65535], i * 4)
    else if (color) colors.set([unit(color.getX(i)), unit(color.getY(i)), unit(color.getZ(i)), 65535], i * 4)
    else colors.fill(65535, i * 4, i * 4 + 4)
  }
  const index = source.getIndex()
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(points, 3))
  out.setAttribute('normal', new BufferAttribute(normals, 3))
  out.setAttribute('uv', new BufferAttribute(uvs, 2))
  out.setAttribute('color', new BufferAttribute(colors, 4, true))
  out.setIndex(new BufferAttribute(Uint32Array.from({ length: index?.count ?? count }, (_, i) => index?.getX(i) ?? i), 1))
  return out
}

/** Una sola geometría con todas; para la sombra (`bare`) alcanza la posición. */
export function joined(list: readonly BufferGeometry[], bare = false): BufferGeometry {
  const total = list.reduce((sum, g) => sum + g.getAttribute('position').count, 0)
  const out = new BufferGeometry()
  const kinds = bare ? ['position'] as const : ['position', 'normal', 'uv', 'color'] as const
  for (const name of kinds) {
    const size = name === 'uv' ? 2 : name === 'color' ? 4 : 3
    const array = name === 'color' ? new Uint16Array(total * size) : new Float32Array(total * size)
    let at = 0
    for (const g of list) {
      const attribute = g.getAttribute(name)
      array.set(attribute.array, at)
      at += attribute.count * size
    }
    out.setAttribute(name, new BufferAttribute(array, size, name === 'color'))
  }
  const triangles = new Uint32Array(list.reduce((sum, g) => sum + (g.getIndex()?.count ?? 0), 0))
  let at = 0
  let base = 0
  for (const g of list) {
    const index = g.getIndex()
    for (let i = 0; index && i < index.count; i++) triangles[at++] = index.getX(i) + base
    base += g.getAttribute('position').count
  }
  out.setIndex(new BufferAttribute(triangles, 1))
  return out
}

/** Solo proyecta sombra: en la pasada de la cámara no dibuja nada. */
function shadowOnly(mesh: BatchedMesh): void {
  mesh.onBeforeRender = () => { (mesh as unknown as { _multiDrawCount: number })._multiDrawCount = 0 }
}

const FIRST_INSTANCES = 32

export class Batch {
  mesh: BatchedMesh | null = null
  private count = 0

  /** `material` `null` = lote de sombra. */
  constructor(readonly material: Material | null, private readonly attach: (mesh: BatchedMesh) => void) {}

  get instances(): number { return this.count }

  geometry(source: BufferGeometry): number {
    const vertices = source.getAttribute('position').count
    const indices = source.getIndex()?.count ?? 0
    if (!this.mesh) {
      // Lugar para una familia entera: agrandar obliga a subir todo de nuevo.
      const [v, i] = [Math.max(vertices * 4, 4096), Math.max(indices * 4, 12288)]
      const made = new BatchedMesh(FIRST_INSTANCES, v, i, this.material ?? new MeshBasicMaterial({ colorWrite: false, depthWrite: false }))
      if (this.material === null) shadowOnly(made)
      made.castShadow = this.material === null
      made.receiveShadow = this.material !== null
      // El recorte es por copia; la caja del lote entero no se actualiza sola.
      made.frustumCulled = false
      made.matrixAutoUpdate = false
      made.visible = false
      this.mesh = made
      this.attach(made)
    }
    const mesh = this.mesh
    if (mesh.unusedVertexCount < vertices || mesh.unusedIndexCount < indices) {
      const used = mesh.geometry.getAttribute('position').count
      const usedIndices = mesh.geometry.getIndex()?.count ?? 0
      mesh.setGeometrySize(used * 2 + vertices, usedIndices * 2 + indices)
    }
    return mesh.addGeometry(source)
  }

  add(geometry: number, matrix: Matrix4): number {
    const { mesh } = this
    if (!mesh) throw new Error('lote sin geometrías')
    if (this.count >= mesh.maxInstanceCount) mesh.setInstanceCount(mesh.maxInstanceCount * 2)
    const id = mesh.addInstance(geometry)
    mesh.setMatrixAt(id, matrix)
    this.count++
    mesh.visible = true
    return id
  }

  move(id: number, matrix: Matrix4): void { this.mesh?.setMatrixAt(id, matrix) }

  /** `null` la esconde. */
  show(id: number, geometry: number | null): void {
    if (geometry !== null) this.mesh?.setGeometryIdAt(id, geometry)
    this.mesh?.setVisibleAt(id, geometry !== null)
  }

  remove(id: number): void {
    if (!this.mesh) return
    this.mesh.deleteInstance(id)
    this.count--
    this.mesh.visible = this.count > 0
  }

  dispose(): void {
    if (!this.mesh) return
    if (this.material === null && !Array.isArray(this.mesh.material)) this.mesh.material.dispose()
    this.mesh.dispose()
    this.mesh = null
    this.count = 0
  }
}

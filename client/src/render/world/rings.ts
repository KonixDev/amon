/** Qué baldosas de terreno hacen falta y cuáles se ven. No sabe nada de Three.js ni de Workers. */

export interface RingLevel {
  /** Lado de la baldosa y metros por vértice. */
  size: number
  step: number
  /** Se parte en el nivel siguiente si está más cerca que esto (0 = nunca). */
  split: number
}

/** De grueso a fino: resto a 16 m, –1 km a 4 m, –384 m a 2 m, 0–128 m a 1 m. */
export const ringLevels = (scale: number): RingLevel[] => [
  { size: 1024, step: 16, split: 1000 * scale },
  { size: 256, step: 4, split: 384 * scale },
  { size: 128, step: 2, split: 128 },
  { size: 64, step: 1, split: 0 },
]
/** Para volver al nivel grueso hay que alejarse un poco más: evita que parpadee en el límite. */
const HYSTERESIS = 1.12

export class TileNode<T> {
  children: TileNode<T>[] | null = null
  split = false
  /** Malla lista para dibujar, o `null`. */
  mesh: T | null = null
  /** Marca de la última pasada en la que hizo falta. */
  used = -1
  constructor(readonly x: number, readonly z: number, readonly level: number) {}
}

export interface RingResult<T> {
  visible: TileNode<T>[]
  /** Baldosas que faltan. */
  missing: TileNode<T>[]
}

export const squareDistance = (x: number, z: number, size: number, px: number, pz: number): number => {
  const dx = Math.max(x - px, 0, px - x - size)
  const dz = Math.max(z - pz, 0, pz - z - size)
  return Math.sqrt(dx * dx + dz * dz)
}

export class TileTree<T> {
  readonly roots: TileNode<T>[] = []
  private pass = 0
  private readonly live = new Set<TileNode<T>>()

  constructor(worldSize: number, readonly levels: readonly RingLevel[], private readonly release: (mesh: T) => void) {
    const size = levels[0]!.size
    for (let z = -worldSize / 2; z < worldSize / 2; z += size) {
      for (let x = -worldSize / 2; x < worldSize / 2; x += size) this.roots.push(new TileNode<T>(x, z, 0))
    }
  }

  update(px: number, pz: number): RingResult<T> {
    this.pass++
    const result: RingResult<T> = { visible: [], missing: [] }
    for (const root of this.roots) {
      this.want(root, px, pz, result)
      this.show(root, result)
    }
    for (const node of this.live) {
      if (node.used === this.pass || node.mesh === null) continue
      this.release(node.mesh)
      node.mesh = null
      this.live.delete(node)
    }
    for (const root of this.roots) this.prune(root)
    return result
  }

  /** La malla de `node` ya está en la GPU. Si mientras tanto dejó de hacer falta, la próxima pasada la suelta. */
  attach(node: TileNode<T>, mesh: T): void {
    node.mesh = mesh
    this.live.add(node)
  }

  private want(node: TileNode<T>, px: number, pz: number, result: RingResult<T>): void {
    const level = this.levels[node.level]!
    const distance = squareDistance(node.x, node.z, level.size, px, pz)
    node.split = distance < level.split * (node.split ? HYSTERESIS : 1)
    if (node.split) {
      const child = this.levels[node.level + 1]!
      if (!node.children) {
        node.children = []
        for (let z = 0; z < level.size; z += child.size) {
          for (let x = 0; x < level.size; x += child.size) {
            node.children.push(new TileNode<T>(node.x + x, node.z + z, node.level + 1))
          }
        }
      }
      for (const c of node.children) this.want(c, px, pz, result)
    }
    // La raíz siempre está: es la isla que se ve antes que nada.
    if (!node.split || node.level === 0) {
      node.used = this.pass
      if (node.mesh === null) result.missing.push(node)
    }
  }

  private covers(node: TileNode<T>): boolean {
    if (node.mesh !== null && !node.split) return true
    if (node.children?.every((c) => this.covers(c))) return true
    return node.mesh !== null
  }

  /** Dibuja lo pedido si está entero; si no, lo que haya que tape el mismo cuadrado. */
  private show(node: TileNode<T>, result: RingResult<T>): void {
    const below = node.children?.every((c) => this.covers(c)) ?? false
    if (node.children && below && (node.split || node.mesh === null)) {
      for (const c of node.children) this.show(c, result)
    } else if (node.mesh !== null) {
      node.used = this.pass
      result.visible.push(node)
    }
  }

  /** Olvida las ramas sin mallas. Devuelve si ésta quedó vacía. */
  private prune(node: TileNode<T>): boolean {
    if (node.children) {
      let empty = true
      for (const c of node.children) if (!this.prune(c)) empty = false
      if (empty && !node.split) node.children = null
    }
    return node.mesh === null && node.children === null
  }
}

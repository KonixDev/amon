/** El mundo que ve un jugador simulado: sectores generados acá, más lo que avisó el servidor. */
import { SECTOR_SIZE } from '@amon/shared/config'
import { Structures, pieceColliders } from '@amon/shared/game'
import type { PieceCollider } from '@amon/shared/game'
import type { BuildPiece } from '@amon/shared/protocol'
import { propColliderAt } from '@amon/shared/sim'
import type { Collider, CollisionWorld, CylinderCollider } from '@amon/shared/sim'
import { PropKind, createWorld, forestAt, generateSector, groundFromHeights, heightAt, waterLevelAt } from '@amon/shared/worldgen'
import type { World, WorldParams } from '@amon/shared/worldgen'

interface Sector {
  heights: Float32Array
  colliders: CylinderCollider[]
  /** Colliders de lo que da madera. */
  trees: CylinderCollider[]
}

/** Más que cualquier roca escalada y que la media diagonal de una pieza. */
const REACH = 4

/** Lo que no cambia nunca: lo comparten todos los bots del proceso. */
export class SharedWorld {
  readonly world: World
  readonly size: number
  private readonly perSide: number
  private readonly sectors = new Map<number, Sector>()

  constructor(params: WorldParams) {
    this.world = createWorld(params)
    this.size = params.size
    this.perSide = params.size / SECTOR_SIZE
  }

  /** Sector de una coordenada en una dimensión, o -1 si queda fuera del mundo. */
  private cell(v: number): number {
    const i = Math.floor((v + this.size / 2) / SECTOR_SIZE)
    if (i === this.perSide && v === this.size / 2) return i - 1
    return i < 0 || i >= this.perSide ? -1 : i
  }

  private sector(sx: number, sz: number): Sector {
    const index = sz * this.perSide + sx
    const known = this.sectors.get(index)
    if (known) return known
    const { heights, props } = generateSector(this.world, sx, sz)
    const made: Sector = { heights, colliders: [], trees: [] }
    for (let i = 0; i < props.count; i++) {
      const c = propColliderAt(props, i, index * 1024 + i)
      if (!c) continue
      made.colliders.push(c)
      if (props.kind[i] <= PropKind.DeadTree) made.trees.push(c)
    }
    this.sectors.set(index, made)
    return made
  }

  ground(x: number, z: number): number | null {
    const sx = this.cell(x)
    const sz = this.cell(z)
    if (sx < 0 || sz < 0) return null
    const half = this.size / 2
    return groundFromHeights(this.sector(sx, sz).heights, x + half - sx * SECTOR_SIZE, z + half - sz * SECTOR_SIZE)
  }

  forEachSector(minX: number, minZ: number, maxX: number, maxZ: number, cb: (sector: Sector) => void): void {
    const edge = this.size / 2
    const clamp = (v: number): number => this.cell(Math.max(-edge, Math.min(edge, v)))
    for (let sz = clamp(minZ); sz <= clamp(maxZ); sz++) {
      for (let sx = clamp(minX); sx <= clamp(maxX); sx++) cb(this.sector(sx, sz))
    }
  }
}

export class BotWorld implements CollisionWorld {
  readonly size: number
  readonly pieces = new Map<number, BuildPiece>()
  readonly structures = new Structures()
  private readonly shapes = new Map<number, readonly PieceCollider[]>()
  private readonly depleted = new Set<number>()
  private readonly shared: SharedWorld

  constructor(shared: SharedWorld) {
    this.shared = shared
    this.size = shared.size
  }

  ground(x: number, z: number): number | null {
    return this.shared.ground(x, z)
  }

  water(x: number, z: number): number | null {
    return waterLevelAt(this.shared.world, x, z)
  }

  /** Metros de agua sobre el fondo; 0 en seco. */
  depth(x: number, z: number): number {
    const level = this.water(x, z)
    return level === null ? 0 : Math.max(0, level - (this.ground(x, z) ?? level))
  }

  forEachCollider(minX: number, minZ: number, maxX: number, maxZ: number, cb: (c: Collider) => void): void {
    const near = (c: Collider): boolean =>
      c.x >= minX - REACH && c.x <= maxX + REACH && c.z >= minZ - REACH && c.z <= maxZ + REACH
    for (const shapes of this.shapes.values()) for (const shape of shapes) if (near(shape)) cb(shape)
    this.shared.forEachSector(minX - REACH, minZ - REACH, maxX + REACH, maxZ + REACH, ({ colliders }) => {
      for (const c of colliders) if (near(c) && !this.depleted.has(c.id)) cb(c)
    })
  }

  /** El árbol en pie más cercano que acepte `accept`. */
  nearestTree(x: number, z: number, radius: number, accept: (tree: CylinderCollider) => boolean): CylinderCollider | null {
    let best: CylinderCollider | null = null
    let nearest = radius
    this.shared.forEachSector(x - radius, z - radius, x + radius, z + radius, ({ trees }) => {
      for (const tree of trees) {
        const distance = Math.hypot(tree.x - x, tree.z - z)
        if (distance >= nearest || this.depleted.has(tree.id) || !accept(tree)) continue
        nearest = distance
        best = tree
      }
    })
    return best
  }

  /** Hacia dónde hay más bosque, mirando de a 40 m hasta 320, sin generar sectores. `null` si es todo pelado. */
  forestNear(x: number, z: number): { x: number; z: number } | null {
    const { world } = this.shared
    const edge = this.size / 2 - 32
    let best: { x: number; z: number } | null = null
    let most = 0
    for (let distance = 40; distance <= 320; distance += 40) {
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8
        const at = { x: x + Math.cos(angle) * distance, z: z + Math.sin(angle) * distance }
        if (Math.abs(at.x) > edge || Math.abs(at.z) > edge || this.water(at.x, at.z) !== null) continue
        // Más lejos vale menos: alcanza con el primer monte razonable.
        const worth = forestAt(world, at.x, at.z, heightAt(world, at.x, at.z)) / (100 + distance)
        if (worth <= most) continue
        most = worth
        best = at
      }
    }
    return best
  }

  isDepleted(resourceId: number): boolean {
    return this.depleted.has(resourceId)
  }

  setResource(resourceId: number, hp: number): void {
    if (hp === 0) this.depleted.add(resourceId)
    else this.depleted.delete(resourceId)
  }

  forEachPiece(x: number, z: number, reach: number, cb: (piece: BuildPiece) => void): void {
    for (const piece of this.pieces.values()) {
      if (Math.abs(piece.pos.x - x) <= reach && Math.abs(piece.pos.z - z) <= reach) cb(piece)
    }
  }

  addPiece(piece: BuildPiece): void {
    this.pieces.set(piece.id, piece)
    this.shapes.set(piece.id, pieceColliders(piece))
    this.structures.add(piece)
  }

  removePiece(id: number): void {
    this.pieces.delete(id)
    this.shapes.delete(id)
    this.structures.remove([id])
  }
}

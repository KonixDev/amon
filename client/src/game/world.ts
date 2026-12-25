/** Mundo de choque del cliente: terreno y árboles que presta el dibujo, más las piezas que mandó el servidor. */
import type { BuildPiece } from '@amon/shared/protocol'
import { PIECE_REACH, Structures, pieceColliders } from '@amon/shared/game'
import type { PieceCollider } from '@amon/shared/game'
import { propCollider } from '@amon/shared/sim'
import type { Collider, CollisionWorld, CylinderCollider } from '@amon/shared/sim'
import { waterLevelAt } from '@amon/shared/worldgen'
import type { GameRenderer } from '../render/api.ts'

/** Lo más ancho que puede ser un tronco o una roca: su centro puede quedar afuera del rectángulo pedido. */
const PROP_REACH = 4
const CELL = 8

interface Built { piece: BuildPiece; shapes: readonly PieceCollider[]; cell: number }

export type WorldView = Pick<GameRenderer, 'ground' | 'propsNear' | 'world'>

export class ClientWorld implements CollisionWorld {
  size = 4096
  private readonly pieces = new Map<number, Built>()
  private readonly cells = new Map<number, Built[]>()
  /** Qué sostiene a cada pieza de las que se ven. */
  structures = new Structures()
  private readonly cylinder: CylinderCollider = { kind: 'cylinder', x: 0, y: 0, z: 0, radius: 0, height: 0, id: 0 }

  constructor(private readonly view: () => WorldView | null) {}

  ground(x: number, z: number): number | null { return this.view()?.ground(x, z) ?? null }

  water(x: number, z: number): number | null {
    const world = this.view()?.world
    return world ? waterLevelAt(world, x, z) : null
  }

  forEachCollider(minX: number, minZ: number, maxX: number, maxZ: number, cb: (c: Collider) => void): void {
    const { cylinder } = this
    this.view()?.propsNear(minX - PROP_REACH, minZ - PROP_REACH, maxX + PROP_REACH, maxZ + PROP_REACH, (prop) => {
      // Mismas cuentas que `propColliderAt`, sin armar un objeto por árbol.
      const shape = propCollider(prop.kind, prop.scale)
      if (!shape) return
      if (prop.x + shape.radius < minX || prop.x - shape.radius > maxX || prop.z + shape.radius < minZ || prop.z - shape.radius > maxZ) return
      cylinder.x = prop.x
      cylinder.y = prop.y - shape.radius
      cylinder.z = prop.z
      cylinder.radius = shape.radius
      cylinder.height = shape.height + shape.radius
      cylinder.id = prop.resourceId
      cb(cylinder)
    })
    this.near(minX, minZ, maxX, maxZ, (built) => { for (const shape of built.shapes) cb(shape) })
  }

  forEachPiece(x: number, z: number, reach: number, cb: (piece: BuildPiece) => void): void {
    this.near(x - reach, z - reach, x + reach, z + reach, (built) => { cb(built.piece) })
  }

  piece(id: number): BuildPiece | null { return this.pieces.get(id)?.piece ?? null }
  allPieces(): BuildPiece[] { return Array.from(this.pieces.values(), (built) => built.piece) }

  /** También con una que ya estaba, cuando le cambian la vida, el nivel o el estado. */
  addPiece(piece: BuildPiece): void {
    this.detach(piece.id)
    this.structures.add(piece)
    const built: Built = { piece, shapes: pieceColliders(piece), cell: this.key(this.index(piece.pos.x), this.index(piece.pos.z)) }
    this.pieces.set(piece.id, built)
    const cell = this.cells.get(built.cell)
    if (cell) cell.push(built)
    else this.cells.set(built.cell, [built])
  }

  /** Solo ella: lo que cae con ella lo avisa el servidor. */
  removePiece(id: number): void {
    this.detach(id)
    this.structures.remove([id])
  }

  private detach(id: number): void {
    const built = this.pieces.get(id)
    if (!built) return
    this.pieces.delete(id)
    const rest = (this.cells.get(built.cell) ?? []).filter((other) => other !== built)
    if (rest.length > 0) this.cells.set(built.cell, rest)
    else this.cells.delete(built.cell)
  }

  clearPieces(): void {
    this.pieces.clear()
    this.cells.clear()
    this.structures = new Structures()
  }

  private index(v: number): number { return Math.floor((v + 8192) / CELL) }
  private key(ix: number, iz: number): number { return iz * 4096 + ix }

  private near(minX: number, minZ: number, maxX: number, maxZ: number, cb: (built: Built) => void): void {
    if (this.pieces.size === 0) return
    for (let iz = this.index(minZ - PIECE_REACH); iz <= this.index(maxZ + PIECE_REACH); iz++) {
      for (let ix = this.index(minX - PIECE_REACH); ix <= this.index(maxX + PIECE_REACH); ix++) {
        for (const built of this.cells.get(this.key(ix, iz)) ?? []) cb(built)
      }
    }
  }
}

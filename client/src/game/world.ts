/** Mundo de choque del cliente: terreno y árboles que presta el dibujo, más las piezas que mandó el servidor. */
import type { BuildPiece } from '@amon/shared/protocol'
import { placedCollider } from '@amon/shared/game'
import { propCollider } from '@amon/shared/sim'
import type { BoxCollider, Collider, CollisionWorld, CylinderCollider } from '@amon/shared/sim'
import { waterLevelAt } from '@amon/shared/worldgen'
import type { GameRenderer } from '../render/api.ts'

/** Lo más ancho que puede ser un tronco o una roca: su centro puede quedar afuera del rectángulo pedido. */
const PROP_REACH = 4
/** Media diagonal de la pieza más grande. */
const PIECE_REACH = 2.2
const CELL = 8

interface Built { piece: BuildPiece; box: BoxCollider; cell: number }

export type WorldView = Pick<GameRenderer, 'ground' | 'propsNear' | 'world'>

export class ClientWorld implements CollisionWorld {
  size = 4096
  private readonly pieces = new Map<number, Built>()
  private readonly cells = new Map<number, Built[]>()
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
    this.near(minX, minZ, maxX, maxZ, (built) => { cb(built.box) })
  }

  forEachPiece(x: number, z: number, reach: number, cb: (piece: BuildPiece) => void): void {
    this.near(x - reach, z - reach, x + reach, z + reach, (built) => { cb(built.piece) })
  }

  piece(id: number): BuildPiece | null { return this.pieces.get(id)?.piece ?? null }
  allPieces(): BuildPiece[] { return Array.from(this.pieces.values(), (built) => built.piece) }

  addPiece(piece: BuildPiece): void {
    this.removePiece(piece.id)
    const built: Built = { piece, box: placedCollider(piece), cell: this.key(this.index(piece.pos.x), this.index(piece.pos.z)) }
    this.pieces.set(piece.id, built)
    const cell = this.cells.get(built.cell)
    if (cell) cell.push(built)
    else this.cells.set(built.cell, [built])
  }

  removePiece(id: number): void {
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

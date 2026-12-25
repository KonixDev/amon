import { addItem, createInventory, pieceColliders, validatePlacement, Structures } from '../src/game/index.ts'
import type { Inventory, Occupant, Placement, PlacedPiece, PlacementContext, PlacementRequest } from '../src/game/index.ts'
import { ActionCode, ItemId } from '../src/protocol/index.ts'
import type { PieceKind } from '../src/protocol/index.ts'
import type { Collider } from '../src/sim/index.ts'
import { makeWorld } from './sim-world.ts'

export const wood = (count: number): Inventory => addItem(createInventory(), ItemId.Wood, count).inventory

/** Obra de prueba: valida, guarda la pieza y suma su collider, como el servidor. */
export class Site {
  readonly colliders: Collider[] = []
  readonly pieces = new Map<number, PlacedPiece>()
  structures = new Structures()
  readonly players: Occupant[] = []
  inventory: Inventory = addItem(createInventory(), ItemId.Wood, 1000).inventory
  builder = { x: 0, y: 0, z: 0 }
  /** Quien construye está donde haga falta: para no mover al jugador en cada paso. */
  near = false
  private lastId = 0
  readonly world

  constructor(
    ground: (x: number, z: number) => number | null = () => 0,
    water: (x: number, z: number) => number | null = () => null,
  ) {
    this.world = makeWorld(ground, this.colliders, water)
  }

  check(piece: PieceKind, targetId: number, socket: number, x = 0, z = 0, yaw = 0, y = 0): Placement {
    const pos = { x, y, z }
    const target = this.pieces.get(targetId)
    const req: PlacementRequest = { piece, targetId, socket, pos, yaw }
    const ctx: PlacementContext = {
      world: this.world, builder: this.near ? target?.pos ?? pos : this.builder, inventory: this.inventory, structures: this.structures,
      forEachPiece: (x0, z0, reach, cb) => {
        for (const p of this.pieces.values()) if (Math.abs(p.pos.x - x0) <= reach && Math.abs(p.pos.z - z0) <= reach) cb(p)
      },
      piece: (id) => this.pieces.get(id) ?? null,
      forEachPlayer: (cb) => { for (const p of this.players) cb(p) },
    }
    return validatePlacement(req, ctx)
  }

  code(...args: Parameters<Site['check']>): ActionCode {
    const r = this.check(...args)
    return r.ok ? ActionCode.Ok : r.code
  }

  build(...args: Parameters<Site['check']>): number {
    const r = this.check(...args)
    if (!r.ok) throw new Error(`rechazado con ${r.code}`)
    const { x, y, z, yaw } = r.transform
    return this.put({ id: ++this.lastId, piece: args[0], pos: { x, y, z }, yaw })
  }

  /** Sin validar. */
  put(piece: PlacedPiece): number {
    this.pieces.set(piece.id, piece)
    this.colliders.push(...pieceColliders(piece))
    this.structures.add(piece)
    return piece.id
  }

  /** Saca una pieza y lo que cae con ella, que devuelve ordenado. */
  remove(id: number): number[] {
    const fallen = this.structures.remove([id])
    this.structures.remove(fallen)
    for (const gone of [id, ...fallen]) this.pieces.delete(gone)
    const left = this.colliders.filter((c) => c.kind === 'cylinder' || this.pieces.has(c.id))
    this.colliders.splice(0, this.colliders.length, ...left)
    return fallen.sort((a, b) => a - b)
  }

  at(id: number) {
    const p = this.pieces.get(id)
    if (!p) throw new Error('no existe')
    return p
  }
}

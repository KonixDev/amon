/** Estado del mundo y formas de avisarlo. Las reglas (combate, recursos, construcción) trabajan sobre esto. */
import { RADIUS_BUILDINGS, RADIUS_ENTITIES } from '@amon/shared/config'
import { Structures, createContainer } from '@amon/shared/game'
import type { Inventory, KitName } from '@amon/shared/game'
import { ChatKind, EntityKind, PieceKind, PieceState, encodeServer } from '@amon/shared/protocol'
import type { BuildPiece, ServerMessage } from '@amon/shared/protocol'
import type { World } from '@amon/shared/worldgen'
import type { SavedPiece, SavedResource } from '../store.ts'
import { leaveBag } from './bags.ts'
import { itemOf, positionOf, velocityOf } from './entities.ts'
import type { Entity, Player, Projectile } from './entities.ts'
import { Grid } from './grid.ts'
import type { Session } from './session.ts'
import { Terrain } from './terrain.ts'

/** Lo que cambió desde el último guardado. */
export class Dirty {
  readonly changed = new Set<number>()
  readonly removed = new Set<number>()

  change(id: number): void {
    this.changed.add(id)
    this.removed.delete(id)
  }

  remove(id: number): void {
    this.changed.delete(id)
    this.removed.add(id)
  }

  clear(): void {
    this.changed.clear()
    this.removed.clear()
  }
}

export interface Rules {
  maxPlayers: number
  pvp: boolean
  gatherRate: number
  /** Con qué se entra y se reaparece. */
  kit: KitName
}

/** Lo que gasta o transforma algo mientras está encendido. El farol no: alumbra y nada más. */
const MACHINES: readonly PieceKind[] = [PieceKind.Campfire, PieceKind.Furnace, PieceKind.Recycler]

export class Core {
  readonly terrain: Terrain
  readonly rules: Rules
  readonly random: () => number
  /** ms desde que arrancó este servidor: es el `time` del protocolo. */
  time = 0
  /** ms que el mundo lleva andando entre todas las sesiones: vencimientos que sobreviven a un reinicio. */
  worldMs = 0
  nextId = 1
  private nextProjectile = 0

  readonly sessions = new Set<Session>()
  /** Jugadores en el mundo (conectados), por id. */
  readonly players = new Map<number, Player>()
  readonly entities = new Map<number, Entity>()
  readonly entityGrid = new Grid<Entity>(128)
  readonly projectiles = new Set<Projectile>()
  readonly pieces = new Map<number, SavedPiece>()
  readonly pieceGrid = new Grid<SavedPiece>(64)
  /** Máquinas encendidas: las únicas que se miran en cada paso. */
  readonly lit = new Set<SavedPiece>()
  /** Cajas de chatarra del mundo. */
  readonly crates = new Set<SavedPiece>()
  /** Qué sostiene a cada pieza. */
  readonly structures = new Structures()
  readonly resources = new Map<number, SavedResource>()
  readonly resourceGrid = new Grid<SavedResource>(64)

  readonly dirtyPieces = new Dirty()
  readonly dirtyBags = new Dirty()
  readonly dirtyResources = new Dirty()

  constructor(world: World, rules: Rules, random: () => number) {
    this.terrain = new Terrain(world, rules.maxPlayers)
    this.rules = rules
    this.random = random
  }

  newId(): number {
    return this.nextId++
  }

  /** Los proyectiles no se guardan: usan la mitad de arriba, que nunca choca con lo guardado. */
  newProjectileId(): number {
    this.nextProjectile = (this.nextProjectile + 1) & 0x7fffffff
    return (0x80000000 | this.nextProjectile) >>> 0
  }

  send(player: Player, message: ServerMessage): void {
    if (player.session) this.sendTo(player.session, message)
  }

  sendTo(session: Session, message: ServerMessage): void {
    if (!session.closed) session.conn.send(encodeServer(message))
  }

  broadcast(message: ServerMessage): void {
    const bytes = encodeServer(message)
    for (const player of this.players.values()) player.session?.conn.send(bytes)
  }

  /** Efectos: solo a quien está en el radio de entidades. */
  broadcastNear(x: number, z: number, message: ServerMessage): void {
    const bytes = encodeServer(message)
    for (const player of this.players.values()) {
      if (within(player, x, z, RADIUS_ENTITIES)) player.session?.conn.send(bytes)
    }
  }

  say(text: string): void {
    this.broadcast({ type: 'ChatMsg', from: '', text: text.slice(0, 200), kind: ChatKind.System })
  }

  setInventory(player: Player, inventory: Inventory): void {
    if (inventory === player.inventory) return
    player.inventory = inventory
    player.stale.add('Inventory')
  }

  /** Suma la entidad y se la muestra ya mismo a quien esté cerca. */
  addEntity(entity: Entity): void {
    this.entities.set(entity.id, entity)
    if (entity.kind === EntityKind.Player) this.players.set(entity.id, entity)
    if (entity.kind === EntityKind.Projectile) this.projectiles.add(entity)
    const { x, z } = positionOf(entity)
    this.entityGrid.place(entity.id, entity, x, z)
    for (const player of this.players.values()) {
      if (player.session && player !== entity && within(player, x, z, RADIUS_ENTITIES)) this.show(player.session, entity)
    }
  }

  removeEntity(entity: Entity): void {
    this.hide(entity)
    this.entities.delete(entity.id)
    this.entityGrid.remove(entity.id)
    if (entity.kind === EntityKind.Player) this.players.delete(entity.id)
    if (entity.kind === EntityKind.Projectile) this.projectiles.delete(entity)
  }

  show(session: Session, entity: Entity): void {
    if (session.entities.has(entity.id)) return
    session.entities.set(entity.id, entity)
    const { x, y, z } = positionOf(entity)
    this.sendTo(session, {
      type: 'EntityEnter', id: entity.id, kind: entity.kind, item: itemOf(entity),
      name: entity.kind === EntityKind.Projectile ? '' : entity.name, pos: { x, y, z }, vel: velocityOf(entity),
    })
  }

  /** Se la saca a todos los que la veían. */
  hide(entity: Entity): void {
    for (const session of this.sessions) {
      if (session.entities.delete(entity.id)) this.sendTo(session, { type: 'EntityLeave', id: entity.id })
    }
  }

  /** Lo que no venga se completa como recién puesta y vacía. */
  addPiece(placed: BuildPiece & Partial<SavedPiece>): SavedPiece {
    const piece: SavedPiece = { placedAt: this.worldMs, items: createContainer(placed.piece), extra: {}, ...placed }
    this.pieces.set(piece.id, piece)
    this.pieceGrid.place(piece.id, piece, piece.pos.x, piece.pos.z)
    this.terrain.addPiece(piece)
    this.structures.add(piece)
    for (const player of this.players.values()) {
      if (!player.session || !within(player, piece.pos.x, piece.pos.z, RADIUS_BUILDINGS)) continue
      player.session.pieces.add(piece.id)
      this.send(player, { type: 'BuildAdd', pieces: [piece] })
    }
    if (piece.piece === PieceKind.ScrapCrate) this.crates.add(piece)
    this.watch(piece)
    this.tellBeds(piece)
    return piece
  }

  private watch(piece: SavedPiece): void {
    if ((piece.state & PieceState.On) !== 0 && MACHINES.includes(piece.piece)) this.lit.add(piece)
    else this.lit.delete(piece)
  }

  private tellBeds({ piece, owner }: SavedPiece): void {
    if (piece === PieceKind.SleepingBag) this.players.get(owner)?.stale.add('Beds')
  }

  /** Cambió la vida, el nivel o el estado. */
  updatePiece(piece: SavedPiece): void {
    this.watch(piece)
    const { id, hp, tier, state } = piece
    if (piece.piece === PieceKind.Door) this.terrain.addPiece(piece)
    this.dirtyPieces.change(id)
    this.tellPiece(id, { type: 'BuildUpdate', id, hp, tier, state })
    this.refreshContainer(id)
  }

  /** Cambió lo que hay adentro. */
  setItems(piece: SavedPiece, items: Inventory): void {
    if (items === piece.items) return
    piece.items = items
    this.dirtyPieces.change(piece.id)
    this.refreshContainer(piece.id)
  }

  /** A todos los que lo tengan abierto, una vez por paso. */
  private refreshContainer(id: number): void {
    for (const player of this.players.values()) if (player.open === id) player.stale.add('Container')
  }

  closeContainer(player: Player): void {
    if (player.open === null) return
    player.open = null
    player.stale.delete('Container')
    this.send(player, { type: 'ContainerClosed' })
  }

  /** Saca una pieza y todo lo que se sostenía en ella. Lo que tenían adentro queda en bolsas. */
  removePiece(id: number): void {
    const fallen = this.structures.remove([id])
    this.structures.remove(fallen)
    const gone = [id, ...fallen].flatMap((other) => this.pieces.get(other) ?? [])
    for (const piece of gone) this.dropPiece(piece)
    // Recién con todo afuera se sabe hasta dónde cae cada bolsa.
    for (const { items, pos } of gone) if (items) leaveBag(this, pos, '', items)
  }

  private dropPiece(piece: SavedPiece): void {
    const { id } = piece
    this.lit.delete(piece)
    this.crates.delete(piece)
    for (const player of this.players.values()) if (player.open === id) this.closeContainer(player)
    this.pieces.delete(id)
    this.pieceGrid.remove(id)
    this.terrain.removePiece(id)
    this.dirtyPieces.remove(id)
    this.tellPiece(id, { type: 'BuildRemove', id })
    for (const session of this.sessions) session.pieces.delete(id)
    this.tellBeds(piece)
  }

  private tellPiece(id: number, message: ServerMessage): void {
    for (const session of this.sessions) if (session.pieces.has(id)) this.sendTo(session, message)
  }
}

export function within(player: Player, x: number, z: number, radius: number): boolean {
  const dx = player.state.x - x
  const dz = player.state.z - z
  return dx * dx + dz * dz <= radius * radius
}

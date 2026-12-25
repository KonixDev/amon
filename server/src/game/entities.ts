/** Lo que vive en el mundo y se mueve o aparece: jugadores, bolsas y proyectiles. */
import { createFireState } from '@amon/shared/game'
import type { CraftQueue, FireState, Inventory, RangedDef } from '@amon/shared/game'
import { EntityKind, ItemId } from '@amon/shared/protocol'
import type { ClaimState } from '@amon/shared/protocol'
import { createPlayerState } from '@amon/shared/sim'
import type { PlayerPose, PlayerState, ProjectileState } from '@amon/shared/sim'
import type { SavedBag } from '../store.ts'
import type { Session } from './session.ts'

/** Pasos que se recuerdan: alcanza para rebobinar 200 ms con un paso de cada lado. */
const HISTORY = 9

/** Dónde estuvo un jugador en los últimos pasos. */
export class History {
  private readonly times = new Float64Array(HISTORY)
  private readonly poses: PlayerPose[] = Array.from({ length: HISTORY }, () => ({ x: 0, y: 0, z: 0, crouching: false }))
  private count = 0
  private next = 0

  push(time: number, { x, y, z, crouching }: PlayerPose): void {
    this.times[this.next] = time
    Object.assign(this.poses[this.next], { x, y, z, crouching })
    this.next = (this.next + 1) % HISTORY
    this.count = Math.min(HISTORY, this.count + 1)
  }

  /** Reapareció en otro lado: entre las dos posiciones no hay recorrido. */
  clear(): void {
    this.count = 0
  }

  /** Pose en `time`, interpolada; antes de lo que se recuerda, la más vieja. `false` si no hay nada. */
  sample(time: number, out: PlayerPose): boolean {
    if (this.count === 0) return false
    let after = -1
    for (let i = 1; i <= this.count; i++) {
      const at = (this.next - i + HISTORY) % HISTORY
      const pose = this.poses[at]
      if (this.times[at] <= time) {
        const t = after < 0 ? 0 : (time - this.times[at]) / (this.times[after] - this.times[at])
        const to = after < 0 ? pose : this.poses[after]
        out.x = pose.x + (to.x - pose.x) * t
        out.y = pose.y + (to.y - pose.y) * t
        out.z = pose.z + (to.z - pose.z) * t
        out.crouching = t < 0.5 ? pose.crouching : to.crouching
        return true
      }
      after = at
    }
    Object.assign(out, this.poses[after])
    return true
  }
}

/** Lo que se le manda a un jugador recién cuando cambia, en este orden, al final del paso. */
export type Notice = 'Inventory' | 'Blueprints' | 'CraftQueue' | 'Beds' | 'Claim' | 'Container'

export interface Player {
  readonly kind: typeof EntityKind.Player
  readonly id: number
  readonly identity: string
  name: string
  /** `null` = desconectado: no está en el mundo, solo falta guardarlo. */
  session: Session | null
  state: PlayerState
  yaw: number
  pitch: number
  buttons: number
  hp: number
  dead: boolean
  inventory: Inventory
  fire: FireState
  history: History
  /** Cuándo termina de curarse, y con qué. */
  healAt: number | null
  healItem: ItemId
  /** Hora de la última entrada: sin entradas, el cuerpo igual cae. */
  lastInputAt: number
  /** Lo que ya sabe fabricar, sin lo de fábrica. */
  learned: readonly ItemId[]
  craft: CraftQueue
  /** Contenedor abierto: id de la pieza. */
  open: number | null
  /** Último `Claim` enviado: evita mandarlo mientras lo que descuenta el cliente coincida. */
  claimState: ClaimState | null
  claimUpkeepSec: number
  claimSentAt: number
  /** Bolsa virtual en SQLite para el sobrante de cola al guardar: se borra cuando no hace falta. */
  overflowBagId: number | null
  /** Lo que cambió y todavía no se le mandó. */
  readonly stale: Set<Notice>
}

export interface Bag extends SavedBag {
  readonly kind: typeof EntityKind.Bag
  /** Jugador que la dejó tirando (`DropItem` / sobrante); muerte y cajas rotas no lo tienen. */
  droppedBy?: number
}

export interface Projectile {
  readonly kind: typeof EntityKind.Projectile
  readonly id: number
  readonly shooter: Player
  readonly def: Readonly<RangedDef>
  readonly origin: { x: number; y: number; z: number }
  flight: ProjectileState
}

export type Entity = Player | Bag | Projectile

export function createPlayer(
  id: number, identity: string, name: string, at: { x: number; y: number; z: number; yaw: number },
  inventory: Inventory, selected: number, now: number,
): Player {
  return {
    kind: EntityKind.Player, id, identity, name, session: null,
    state: createPlayerState(at.x, at.y, at.z), yaw: at.yaw, pitch: 0, buttons: 0, hp: 100, dead: false,
    inventory, fire: createFireState(inventory, selected, now), history: new History(), healAt: null,
    healItem: ItemId.None, lastInputAt: now, learned: [], craft: [], open: null,
    claimState: null, claimUpkeepSec: 0, claimSentAt: 0, overflowBagId: null, stale: new Set(),
  }
}

export function positionOf(entity: Entity): { x: number; y: number; z: number } {
  if (entity.kind === EntityKind.Player) return entity.state
  return entity.kind === EntityKind.Projectile ? entity.flight : entity
}

const STILL = { x: 0, y: 0, z: 0 }

export function velocityOf(entity: Entity): { x: number; y: number; z: number } {
  if (entity.kind === EntityKind.Bag) return STILL
  const { vx, vy, vz } = entity.kind === EntityKind.Player ? entity.state : entity.flight
  return { x: vx, y: vy, z: vz }
}

export function itemOf(entity: Entity): ItemId {
  if (entity.kind === EntityKind.Bag) return ItemId.None
  return entity.kind === EntityKind.Player ? entity.fire.item : entity.def.item
}

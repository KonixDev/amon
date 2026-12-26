/** Lo que el juego le pide a la capa de entidades. Sin tipos de Three.js: esto lo importa `game/`. */
import type { ImpactKind, ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import type { EntityLayer } from '../api.ts'

export interface PlayerView {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  /** `PlayerFlag`. */
  flags: number
  item: ItemId
}

/** Todo se puede llamar antes de `init`: se dibuja cuando están los modelos. */
export interface GameEntities extends EntityLayer {
  setPlayer(id: number, name: string, view: PlayerView): void
  /** Golpe o disparo de otro jugador. */
  playerUsed(id: number, shot: boolean): void
  removePlayer(id: number): void
  setBag(id: number, x: number, y: number, z: number): void
  removeBag(id: number): void
  /** Otra vez con el mismo `id` la actualiza. `state` son los bits de `PieceState`. */
  setPiece(id: number, piece: PieceKind, x: number, y: number, z: number, yaw: number, tier?: Tier, state?: number): void
  removePiece(id: number): void
  /** Flecha o bala en el aire, con su velocidad. */
  setProjectile(id: number, item: ItemId, x: number, y: number, z: number, vx: number, vy: number, vz: number): void
  removeProjectile(id: number): void
  /** Vista previa de construcción; `null` la esconde. */
  setGhost(ghost: { piece: PieceKind; x: number; y: number; z: number; yaw: number; ok: boolean } | null): void
  /** Arma en la mano propia. */
  setHeld(item: ItemId, visible: boolean): void
  setMotion(speed: number, grounded: boolean, aiming: boolean, turnX: number, turnY: number): void
  swing(): void
  shoot(): void
  reload(seconds: number): void
  impact(kind: ImpactKind, x: number, y: number, z: number): void
  /** Luces que titilan sobre los explosivos puestos (cupo fijo, sin luces nuevas). */
  setFuseLights(lights: readonly { x: number; y: number; z: number; lit: boolean }[]): void
  /** Al reconectar: se borra todo y el servidor lo manda de nuevo. */
  clear(): void
  /** Lo que se está dibujando ahora. */
  counts(): { players: number; pieces: number; bags: number; projectiles: number }
}

export async function createEntities(): Promise<GameEntities> {
  const { Entities } = await import('./layer.ts')
  return new Entities()
}

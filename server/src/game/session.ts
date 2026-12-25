/** Una conexión: su cola de mensajes, sus cupos y lo que ya sabe del mundo. */
import { INPUT_HZ } from '@amon/shared/config'
import type { ActionCode, ClientMessage } from '@amon/shared/protocol'
import type { Entity, Player } from './entities.ts'
import { Bucket } from './limits.ts'

/** Lo único que el juego sabe de un socket. */
export interface Connection {
  send(bytes: Uint8Array<ArrayBuffer>): void
  close(): void
  /** Lo que todavía no salió: si crece, el cliente no está leyendo. */
  bufferedBytes(): number
}

/** Ritmo y ráfaga por tipo. `Input` es el cupo de CONTRATOS §6: lo que sobra se descarta. */
const LIMITS: Readonly<Record<ClientMessage['type'], readonly [rate: number, burst: number]>> = {
  Hello: [1, 1], Input: [INPUT_HZ, 6], Fire: [12, 12], Swing: [5, 5], Reload: [5, 5], SelectSlot: [15, 15],
  MoveItem: [20, 30], Build: [6, 10], Interact: [6, 6], Chat: [1, 4], Respawn: [2, 2], Ping: [5, 10], UseItem: [5, 5],
  Craft: [5, 10], CancelCraft: [5, 10], Upgrade: [6, 10], Repair: [4, 4], Demolish: [4, 4], Use: [5, 8],
  CloseContainer: [5, 5], Transfer: [20, 30], Learn: [2, 4], DropItem: [5, 10], RespawnAt: [2, 2],
}
/** Total de mensajes de cualquier tipo: pasado esto, afuera. */
const FLOOD_RATE = 200
const FLOOD_BURST = 400
/** Mensajes que no se entienden antes de cortar. */
export const MAX_BROKEN = 10

export interface Queued {
  message: ClientMessage
  /** Hora del servidor en que llegó: la cadencia se mide con esto, no con el paso. */
  at: number
  /** Ya rechazada al llegar (ritmo o `shotId`): se contesta en orden sin ejecutar `act()`. */
  rejected?: ActionCode
}

export class Session {
  readonly conn: Connection
  readonly openedAt: number
  player: Player | null = null
  closed = false
  queue: Queued[] = []
  broken = 0
  /** El `shotId` que tiene que traer el próximo `Fire`. */
  nextShot = 1
  /** Última entrada recibida, aplicada o descartada. */
  lastSeq = 0
  /** Desde cuándo no drena. */
  cloggedSince: number | null = null
  readonly entities = new Map<number, Entity>()
  readonly pieces = new Set<number>()
  /** Último estado que se le mandó de cada recurso cambiado. */
  readonly resources = new Map<number, { hp: number; x: number; z: number }>()
  /** Le toca recibir construcciones y recursos: al entrar y si su turno cayó mientras estaba tapada. */
  sceneryDue = true
  private readonly flood: Bucket
  private readonly buckets = new Map<ClientMessage['type'], Bucket>()

  constructor(conn: Connection, now: number) {
    this.conn = conn
    this.openedAt = now
    this.flood = new Bucket(FLOOD_RATE, FLOOD_BURST, now)
  }

  /** `false` = está inundando. */
  allowMessage(now: number): boolean {
    return this.flood.take(now)
  }

  allow(type: ClientMessage['type'], now: number): boolean {
    let bucket = this.buckets.get(type)
    if (!bucket) {
      const [rate, burst] = LIMITS[type]
      this.buckets.set(type, (bucket = new Bucket(rate, burst, now)))
    }
    return bucket.take(now)
  }
}

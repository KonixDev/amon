/** Predicción del jugador propio: aplica cada entrada ya, y la repite sobre lo que confirma el servidor. */
import { INPUT_HZ } from '@amon/shared/config'
import type { SelfState } from '@amon/shared/protocol'
import { createPlayerState, eyeHeight, restorePlayer, stepPlayer } from '@amon/shared/sim'
import type { CollisionWorld, PlayerInput, PlayerState } from '@amon/shared/sim'

export const STEP = 1 / INPUT_HZ
/** Más lejos que esto no es un error de cálculo: es una reaparición o un empujón. Va directo. */
export const SNAP_DISTANCE = 3
/** En cuánto se borra el 63 % de una diferencia. */
const SMOOTH_SEC = 0.09
/** Entradas guardadas: dos segundos. Con más atraso ya no vale la pena adivinar. */
const MAX_PENDING = 60

export interface NumberedInput extends PlayerInput { seq: number }

export class Predictor {
  readonly state: PlayerState = createPlayerState(0, 0, 0)
  private readonly pending: NumberedInput[] = []
  private seq = 0
  private lastAck = 0
  /** Posición del paso anterior: el dibujo interpola entre las dos. */
  private px = 0
  private py = 0
  private pz = 0
  /** Lo que falta borrar de la última corrección. */
  private ex = 0
  private ey = 0
  private ez = 0
  private eyes = eyeHeight({ crouching: false })
  /** Metros de la última corrección y de la peor: para medir. */
  lastError = 0
  corrections = 0

  /** Entrada nueva o reconexión: la numeración arranca de cero. */
  reset(x: number, y: number, z: number): void {
    Object.assign(this.state, createPlayerState(x, y, z))
    this.pending.length = 0
    this.seq = 0
    this.lastAck = 0
    this.settle()
  }

  get unconfirmed(): number { return this.pending.length }

  /** Un paso. Devuelve la entrada para mandar, o `null` si falta el sector: se espera y no se manda nada. */
  step(input: PlayerInput, world: CollisionWorld): NumberedInput | null {
    const { state } = this
    if (world.ground(state.x, state.z) === null) return null
    const sent: NumberedInput = {
      seq: ++this.seq, buttons: input.buttons, yaw: Math.fround(input.yaw), pitch: Math.fround(input.pitch),
    }
    this.pending.push(sent)
    if (this.pending.length > MAX_PENDING) this.pending.shift()
    this.px = state.x
    this.py = state.y
    this.pz = state.z
    stepPlayer(state, sent, STEP, world)
    return sent
  }

  /** Estado confirmado hasta `ackSeq`: se vuelve ahí y se repite lo que falta confirmar. */
  reconcile(self: SelfState, ackSeq: number, world: CollisionWorld): void {
    if (ackSeq < this.lastAck) return
    this.lastAck = ackSeq
    while (this.pending.length > 0 && this.pending[0].seq <= ackSeq) this.pending.shift()
    const { state } = this
    const { x, y, z } = state
    restorePlayer(state, self)
    // Sin suelo no se repite nada: se queda en lo que dijo el servidor.
    for (const input of this.pending) stepPlayer(state, input, STEP, world)
    const dx = state.x - x
    const dy = state.y - y
    const dz = state.z - z
    const distance = Math.hypot(dx, dy, dz)
    this.lastError = distance
    if (distance < 1e-4) return
    this.corrections++
    if (distance > SNAP_DISTANCE) {
      this.settle()
      return
    }
    // El dibujo sigue donde estaba y la diferencia se va borrando.
    this.px += dx
    this.py += dy
    this.pz += dz
    this.ex -= dx
    this.ey -= dy
    this.ez -= dz
    if (Math.hypot(this.ex, this.ey, this.ez) > SNAP_DISTANCE) this.settle()
  }

  /** Muerto: manda el servidor, sin adivinar. */
  follow(self: SelfState, ackSeq: number): void {
    this.lastAck = Math.max(this.lastAck, ackSeq)
    this.pending.length = 0
    restorePlayer(this.state, self)
    this.settle()
  }

  /** Pies y ojos para dibujar; `alpha` (0–1) es cuánto pasó del paso siguiente. */
  view(alpha: number, dtSec: number, out: { x: number; y: number; z: number; eyes: number }): void {
    const keep = Math.exp(-dtSec / SMOOTH_SEC)
    this.ex *= keep
    this.ey *= keep
    this.ez *= keep
    const { state } = this
    out.x = this.px + (state.x - this.px) * alpha + this.ex
    out.y = this.py + (state.y - this.py) * alpha + this.ey
    out.z = this.pz + (state.z - this.pz) * alpha + this.ez
    this.eyes += (eyeHeight(state) - this.eyes) * (1 - Math.exp(-dtSec / 0.06))
    out.eyes = this.eyes
  }

  private settle(): void {
    this.px = this.state.x
    this.py = this.state.y
    this.pz = this.state.z
    this.ex = 0
    this.ey = 0
    this.ez = 0
  }
}

/** Los demás jugadores se dibujan un poco en el pasado, entre dos estados conocidos. */
import { ItemId } from '@amon/shared/protocol'
import type { PlayerSnapshot } from '@amon/shared/protocol'

/** Sin estados nuevos se sigue de largo hasta acá; después se queda quieto. */
export const MAX_EXTRAPOLATION_MS = 100
/** Entre dos estados seguidos nadie recorre esto: reapareció. */
const TELEPORT = 5
const KEEP_MS = 1000

export interface Pose {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  flags: number
  item: ItemId
}

interface Sample extends Pose { time: number }

export function createPose(): Pose {
  return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0, item: ItemId.None }
}

const TURN = Math.PI * 2
/** Por el camino corto. */
export function lerpAngle(a: number, b: number, t: number): number {
  const d = b - a
  return a + (d - Math.round(d / TURN) * TURN) * t
}

export class PoseBuffer {
  private readonly samples: Sample[] = []

  push(time: number, p: Omit<PlayerSnapshot, 'id'>): void {
    const last = this.samples.at(-1)
    if (last && time <= last.time) return
    this.samples.push({ time, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, flags: p.flags, item: p.item })
    while (this.samples.length > 2 && this.samples[1].time < time - KEEP_MS) this.samples.shift()
  }

  get newest(): number { return this.samples.at(-1)?.time ?? -Infinity }

  /** Pose en `time` (hora del servidor). `false` si todavía no llegó ninguna. */
  sample(time: number, out: Pose): boolean {
    const { samples } = this
    if (samples.length === 0) return false
    let i = samples.length - 1
    while (i > 0 && samples[i].time > time) i--
    const a = samples[i]
    const b = samples[i + 1]
    if (b && time > a.time) {
      const jumped = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > TELEPORT
      blend(jumped ? b : a, b, jumped ? 0 : (time - a.time) / (b.time - a.time), out)
      return true
    }
    const before = samples[i - 1]
    if (b || !before || time <= a.time) {
      blend(a, a, 0, out)
      return true
    }
    // Más nuevo que lo último que se sabe: misma velocidad, por un ratito.
    const ahead = Math.min(time - a.time, MAX_EXTRAPOLATION_MS)
    blend(a, a, 0, out)
    if (Math.hypot(a.x - before.x, a.y - before.y, a.z - before.z) > TELEPORT) return true
    const k = ahead / (a.time - before.time)
    out.x += (a.x - before.x) * k
    out.y += (a.y - before.y) * k
    out.z += (a.z - before.z) * k
    return true
  }
}

function blend(a: Sample, b: Sample, t: number, out: Pose): void {
  out.x = a.x + (b.x - a.x) * t
  out.y = a.y + (b.y - a.y) * t
  out.z = a.z + (b.z - a.z) * t
  out.yaw = lerpAngle(a.yaw, b.yaw, t)
  out.pitch = a.pitch + (b.pitch - a.pitch) * t
  // Lo que no se mezcla cambia en la mitad del tramo.
  const from = t < 0.5 ? a : b
  out.flags = from.flags
  out.item = from.item
}

/** Mechas de explosivos puestos: luz que titila y pitido que se acelera según `EXPLOSIVES[..].fuseMs`. */
import { EXPLOSIVES, PIECES } from '@amon/shared/game'
import type { PieceKind } from '@amon/shared/protocol'

export interface FuseLight {
  x: number
  y: number
  z: number
  lit: boolean
}

export interface FuseEntry {
  id: number
  piece: PieceKind
  pos: { x: number; y: number; z: number }
  yaw: number
  fuseMs: number
  /** `null` cuando el explosivo ya estaba puesto al entrar: titila parejo, sin número. */
  startedAt: number | null
  lastBeepAt: number
  nextBeepAt: number
}

const STEADY_INTERVAL_MS = 500
const START_INTERVAL_MS = 700
const END_INTERVAL_MS = 90

/** Cadencia del pitido/destello según cuánto pasó de la mecha (0 → 1). */
export function fuseIntervalMs(progress: number): number {
  const clamped = Math.min(Math.max(progress, 0), 1)
  return Math.round(END_INTERVAL_MS + (START_INTERVAL_MS - END_INTERVAL_MS) * Math.pow(1 - clamped, 1.5))
}

/** Estado de una mecha en `now`: intervalo actual, si la luz está prendida y cuánto falta (`null` si no se sabe). */
export function fuseState(startedAt: number | null, fuseMs: number, now: number): {
  intervalMs: number
  remainingMs: number | null
  lit: boolean
} {
  if (startedAt === null) {
    return {
      intervalMs: STEADY_INTERVAL_MS,
      remainingMs: null,
      lit: (Math.floor(Math.max(0, now) / (STEADY_INTERVAL_MS / 2)) % 2) === 0,
    }
  }
  const elapsed = Math.max(0, now - startedAt)
  const remainingMs = Math.max(0, fuseMs - elapsed)
  const intervalMs = fuseIntervalMs(fuseMs > 0 ? elapsed / fuseMs : 1)
  const lit = (elapsed % intervalMs) < Math.min(90, intervalMs * 0.45)
  return { intervalMs, remainingMs, lit }
}

/** Sigue todos los explosivos vivos del cliente y emite pitidos y puntos de luz. */
export class FuseTracker {
  private readonly fuses = new Map<number, FuseEntry>()
  private readonly lights: FuseLight[] = []

  get size(): number { return this.fuses.size }
  get(id: number): FuseEntry | undefined { return this.fuses.get(id) }

  add(id: number, piece: PieceKind, pos: { x: number; y: number; z: number }, yaw: number, now: number, knownStart: boolean): void {
    const def = EXPLOSIVES[piece]
    if (!def) return
    const interval = knownStart ? START_INTERVAL_MS : STEADY_INTERVAL_MS
    this.fuses.set(id, {
      id,
      piece,
      pos: { x: pos.x, y: pos.y, z: pos.z },
      yaw,
      fuseMs: def.fuseMs,
      startedAt: knownStart ? now : null,
      lastBeepAt: now,
      nextBeepAt: now + interval,
    })
  }

  remove(id: number): void { this.fuses.delete(id) }
  clear(): void { this.fuses.clear() }

  /** Avanza las mechas en `now`, avisa cada pitido y devuelve las luces de este cuadro. */
  step(now: number, onBeep: (pos: { x: number; y: number; z: number }) => void): readonly FuseLight[] {
    this.lights.length = 0
    for (const fuse of this.fuses.values()) {
      const interval = fuse.startedAt === null
        ? STEADY_INTERVAL_MS
        : fuseIntervalMs(fuse.fuseMs > 0 ? (now - fuse.startedAt) / fuse.fuseMs : 1)
      if (now >= fuse.nextBeepAt) {
        fuse.lastBeepAt = now
        fuse.nextBeepAt = now + interval
        onBeep(fuse.pos)
      }
      const lit = fuse.startedAt === null
        ? (Math.floor(Math.max(0, now) / (STEADY_INTERVAL_MS / 2)) % 2) === 0
        : now - fuse.lastBeepAt < Math.min(90, interval * 0.45)
      const def = PIECES[fuse.piece]
      const out = def.hz * 2 + 0.04
      this.lights.push({
        x: fuse.pos.x - Math.sin(fuse.yaw) * out,
        y: fuse.pos.y + def.centerY + 0.03,
        z: fuse.pos.z - Math.cos(fuse.yaw) * out,
        lit,
      })
    }
    return this.lights
  }
}

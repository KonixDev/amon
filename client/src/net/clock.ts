/** Hora del servidor estimada con Ping/Pong. Tiempos en ms; la hora local la pasa quien llama. */

/**
 * La hora viaja en u32 y da la vuelta a los 49,7 días de servidor. Devuelve la que está más cerca de
 * `near`, que ya viene sin vuelta: puede pasar de 2^32.
 */
export function unwrapTime(near: number, wire: number): number {
  const base = Math.round(near)
  return base + ((wire - base) | 0)
}

const SAMPLES = 12
/** Si la estimación se fue más que esto, se salta; si no, se acerca de a poco para no torcer el movimiento. */
const JUMP_MS = 250
/** Cuánto se corrige por ms transcurrido. */
const SLEW = 0.05

interface Sample { offset: number; rtt: number }

export class ServerClock {
  private samples: Sample[] = []
  private offset: number | null = null
  private target = 0
  private last = 0
  /** Mejor ida y vuelta de la ventana. */
  rtt = 0

  /** Hora del `Welcome`: sirve hasta el primer Pong (atrasa lo que tardó en llegar). */
  seed(serverTime: number, now: number): void {
    this.samples = []
    this.offset = serverTime - now
    this.target = this.offset
    this.last = now
    this.rtt = 0
  }

  pong(clientTime: number, serverTime: number, now: number): void {
    const rtt = now - clientTime
    // Un Pong que no es nuestro o que viene del futuro no dice nada.
    if (!(rtt >= 0 && rtt < 10_000)) return
    const time = this.offset === null ? serverTime : unwrapTime(now + this.offset, serverTime)
    this.samples.push({ offset: time + rtt / 2 - now, rtt })
    if (this.samples.length > SAMPLES) this.samples.shift()
    // El viaje más corto es el que menos cola hizo: su mitad es la mejor estimación de la ida.
    let best = this.samples[0]
    for (const sample of this.samples) if (sample.rtt <= best.rtt) best = sample
    this.rtt = best.rtt
    this.target = best.offset
    this.advance(now)
    if (this.offset === null || Math.abs(this.target - this.offset) > JUMP_MS) this.offset = this.target
  }

  /** Hora del servidor ahora. Nunca vuelve para atrás salvo en un salto grande. */
  now(now: number): number {
    this.advance(now)
    return now + (this.offset ?? 0)
  }

  private advance(now: number): void {
    const elapsed = Math.max(now - this.last, 0)
    this.last = Math.max(this.last, now)
    if (this.offset === null) return
    const step = elapsed * SLEW
    this.offset += Math.min(Math.max(this.target - this.offset, -step), step)
  }
}

/** Duración de los últimos pasos (30 s a 30 Hz) y cuántos se saltearon en esa ventana. */
const SAMPLES = 900
/** Marca de paso salteado dentro del anillo: no entra en los tiempos. */
const SKIPPED = -1

export interface StepStats {
  avgMs: number
  p95Ms: number
  maxMs: number
  skipped: number
}

export class StepTimer {
  private readonly samples = new Float64Array(SAMPLES)
  private count = 0

  add(ms: number): void {
    this.samples[this.count++ % SAMPLES] = Math.max(0, ms)
  }

  /** Registra pasos salteados dentro de la misma ventana de 30 s, acotando el trabajo a `SAMPLES`. */
  skip(steps: number): void {
    if (steps <= 0) return
    if (steps >= SAMPLES) {
      this.samples.fill(SKIPPED)
      this.count = SAMPLES
      return
    }
    for (let i = 0; i < steps; i++) this.samples[this.count++ % SAMPLES] = SKIPPED
  }

  /** De los últimos 30 segundos. */
  read(): StepStats {
    const total = Math.min(this.count, SAMPLES)
    const times: number[] = []
    let skipped = 0
    for (let i = 0; i < total; i++) {
      const ms = this.samples[i]
      if (ms === SKIPPED) skipped++
      else times.push(ms)
    }
    if (times.length === 0) return { avgMs: 0, p95Ms: 0, maxMs: 0, skipped }
    times.sort((a, b) => a - b)
    const round = (ms: number): number => Math.round(ms * 1000) / 1000
    return {
      avgMs: round(times.reduce((sum, ms) => sum + ms, 0) / times.length),
      p95Ms: round(times[Math.floor((times.length - 1) * 0.95)]),
      maxMs: round(times[times.length - 1]),
      skipped,
    }
  }
}

/** Duración de los últimos pasos. */
const SAMPLES = 900

export interface StepStats {
  avgMs: number
  p95Ms: number
  maxMs: number
}

export class StepTimer {
  private readonly samples = new Float64Array(SAMPLES)
  private count = 0

  add(ms: number): void {
    this.samples[this.count++ % SAMPLES] = ms
  }

  /** De los últimos 30 segundos. */
  read(): StepStats {
    const used = this.samples.slice(0, Math.min(this.count, SAMPLES)).sort()
    if (used.length === 0) return { avgMs: 0, p95Ms: 0, maxMs: 0 }
    const round = (ms: number): number => Math.round(ms * 1000) / 1000
    return {
      avgMs: round(used.reduce((sum, ms) => sum + ms, 0) / used.length),
      p95Ms: round(used[Math.floor((used.length - 1) * 0.95)]),
      maxMs: round(used[used.length - 1]),
    }
  }
}

/** Cupo por tiempo: `rate` por segundo con una ráfaga de hasta `burst`. */
export class Bucket {
  private tokens: number
  private last: number
  private readonly rate: number
  private readonly burst: number

  constructor(rate: number, burst: number, now: number) {
    this.rate = rate
    this.burst = burst
    this.tokens = burst
    this.last = now
  }

  take(now: number): boolean {
    if (now > this.last) {
      this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) * this.rate) / 1000)
      this.last = now
    }
    // El vaivén de la suma en coma flotante no le puede costar una entrada a quien va justo a ritmo.
    if (this.tokens < 1 - 1e-6) return false
    this.tokens -= 1
    return true
  }
}

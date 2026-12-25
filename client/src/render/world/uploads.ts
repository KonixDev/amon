/** Subidas a la GPU con presupuesto por cuadro. Cada subida viene partida en pasos. */

export const UPLOAD_BUDGET_MS = 3
/** Margen para no pasarse con el paso que está por empezar. */
const RESERVE_MS = 0.6

interface Item { priority: number; steps: (() => void)[]; next: number }

export class Uploads {
  private readonly queue: Item[] = []
  lastMs = 0
  peakMs = 0

  /** Sale primero el de menor `priority`. */
  add(priority: number, steps: (() => void)[]): void {
    let at = this.queue.length
    // Lo empezado se termina: no se le cuela nadie.
    while (at > 0 && this.queue[at - 1]!.priority > priority && this.queue[at - 1]!.next === 0) at--
    this.queue.splice(at, 0, { priority, steps, next: 0 })
  }

  get size(): number { return this.queue.length }

  run(budgetMs = UPLOAD_BUDGET_MS, now: () => number = () => performance.now()): void {
    const start = now()
    let ran = false
    while (this.queue.length > 0) {
      // Siempre avanza al menos un paso, aunque la máquina sea lenta.
      if (ran && now() - start > budgetMs - RESERVE_MS) break
      const item = this.queue[0]!
      item.steps[item.next++]!()
      if (item.next === item.steps.length) this.queue.shift()
      ran = true
    }
    this.lastMs = now() - start
    if (this.lastMs > this.peakMs) this.peakMs = this.lastMs
  }

  resetPeak(): void { this.peakMs = 0 }
}

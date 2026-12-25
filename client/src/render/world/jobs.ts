/** Cola con prioridad delante de los Workers. Lo que deja de hacer falta se cancela antes de salir. */

export interface WorkerPort<Req> { post(message: Req, transfer: Transferable[]): void }

export interface Job<Req> {
  key: string
  /** Metros a la cámara, ya corregidos por dirección: sale primero el menor. */
  priority: number
  make(id: number): { message: Req; transfer: Transferable[] }
}

/** Pocos trabajos adentro de cada Worker: lo recién pedido no espera atrás de lo viejo. */
const PER_WORKER = 2
/** Un trabajo que falla esta cantidad de veces no se vuelve a pedir. */
export const MAX_ATTEMPTS = 3

export class JobQueue<Req> {
  private readonly pending = new Map<string, Job<Req>>()
  private readonly flying = new Map<number, { key: string; worker: number }>()
  private readonly flyingKeys = new Set<string>()
  /** Trabajos por Worker; `Infinity` = caído. */
  private readonly load: number[]
  private readonly failures = new Map<string, number>()
  private nextId = 1
  cancelled = 0

  constructor(private readonly workers: readonly WorkerPort<Req>[]) {
    this.load = workers.map(() => 0)
  }

  /** Reemplaza todo lo pendiente por la lista nueva; lo que ya está adentro de un Worker sigue. */
  replace(jobs: readonly Job<Req>[]): void {
    const wanted = new Set(jobs.map((j) => j.key))
    for (const key of this.pending.keys()) {
      if (wanted.has(key)) continue
      this.pending.delete(key)
      this.cancelled++
    }
    for (const job of jobs) {
      if (!this.flyingKeys.has(job.key) && (this.failures.get(job.key) ?? 0) < MAX_ATTEMPTS) this.pending.set(job.key, job)
    }
    this.pump()
  }

  /** Devuelve la clave del trabajo terminado. */
  finish(id: number): string | null {
    const key = this.land(id)
    if (key !== null) this.failures.delete(key)
    this.pump()
    return key
  }

  /** El trabajo falló: queda libre para pedirlo de nuevo, hasta `MAX_ATTEMPTS`. */
  fail(id: number): string | null {
    const key = this.land(id)
    if (key !== null) this.failures.set(key, (this.failures.get(key) ?? 0) + 1)
    this.pump()
    return key
  }

  /** El Worker se cayó: no recibe más nada y lo que tenía adentro queda libre. */
  retire(worker: number): void {
    for (const [id, job] of [...this.flying]) if (job.worker === worker) this.land(id)
    this.load[worker] = Infinity
    this.pump()
  }

  /** Ya no va a llegar nada más: no quedan Workers, o lo único que falta agotó sus intentos. */
  get stuck(): boolean {
    if (this.load.every((n) => n === Infinity)) return true
    return this.size === 0 && [...this.failures.values()].some((n) => n >= MAX_ATTEMPTS)
  }

  private land(id: number): string | null {
    const job = this.flying.get(id)
    if (!job) return null
    this.flying.delete(id)
    this.flyingKeys.delete(job.key)
    this.load[job.worker]!--
    return job.key
  }

  get size(): number { return this.pending.size + this.flying.size }

  private pump(): void {
    while (this.pending.size > 0) {
      let worker = 0
      for (let i = 1; i < this.load.length; i++) if (this.load[i]! < this.load[worker]!) worker = i
      if (this.load[worker]! >= PER_WORKER) return
      let best: Job<Req> | null = null
      for (const job of this.pending.values()) if (!best || job.priority < best.priority) best = job
      if (!best) return
      const id = this.nextId++
      this.pending.delete(best.key)
      this.flying.set(id, { key: best.key, worker })
      this.flyingKeys.add(best.key)
      this.load[worker]!++
      const { message, transfer } = best.make(id)
      this.workers[worker]!.post(message, transfer)
    }
  }
}

/**
 * ¿Hay que cortar la carga? Solo si no alcanza para jugar y ya no queda nada por llegar: un trabajo no
 * esencial (pasto, profundidad del mar) que agotó sus intentos no puede frenar la entrada.
 */
export function loadFailed(ready: boolean, idle: boolean, stuck: boolean): boolean {
  return !ready && idle && stuck
}

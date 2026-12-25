/** Memoria y CPU de otro proceso, preguntándole al sistema. Lo que no se puede saber es `null`. */

export interface ProcessSample {
  rssMb: number
  /** CPU gastada desde que arrancó, en segundos. */
  cpuSec: number
}

/** `[[dd-]hh:]mm:ss[.cc]`, como lo escribe `ps`. */
export function parseCpuTime(text: string): number | null {
  const match = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(text.trim())
  if (!match) return null
  const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0))
  return ((days * 24 + hours) * 60 + minutes) * 60 + seconds
}

export function parsePs(output: string): ProcessSample | null {
  const [rss, time] = output.trim().split(/\s+/)
  const cpuSec = parseCpuTime(time ?? '')
  const kb = Number(rss)
  return cpuSec === null || !(kb > 0) ? null : { rssMb: kb / 1024, cpuSec }
}

export function parseGetProcess(output: string): ProcessSample | null {
  try {
    const { WorkingSet64: bytes, CPU: cpuSec } = JSON.parse(output) as { WorkingSet64?: unknown; CPU?: unknown }
    return typeof bytes === 'number' && typeof cpuSec === 'number' ? { rssMb: bytes / 1024 / 1024, cpuSec } : null
  } catch {
    return null
  }
}

export async function sampleProcess(pid: number): Promise<ProcessSample | null> {
  const windows = process.platform === 'win32'
  const command = windows
    ? ['powershell', '-NoProfile', '-Command', `Get-Process -Id ${pid} | Select-Object WorkingSet64,CPU | ConvertTo-Json -Compress`]
    : ['ps', '-o', 'rss=,time=', '-p', String(pid)]
  try {
    // Sin esto `ps` puede escribir los decimales con coma.
    const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore', env: { ...process.env, LC_ALL: 'C' } })
    const output = await new Response(child.stdout).text()
    if ((await child.exited) !== 0) return null
    return windows ? parseGetProcess(output) : parsePs(output)
  } catch {
    return null
  }
}

export interface ProcessReport {
  /** Memoria al final y la mayor que se vio. */
  rssMb: number | null
  maxRssMb: number | null
  /** 100 = un núcleo entero, promedio de la corrida. */
  cpuPercent: number | null
}

/** Mira un proceso cada tanto entre `start` y `stop`. */
export class ProcessWatch {
  private readonly pid: number
  private readonly sample: (pid: number) => Promise<ProcessSample | null>
  private first: { at: number; sample: ProcessSample } | null = null
  private last: { at: number; sample: ProcessSample } | null = null
  private maxRss = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private inFlight: Promise<void> | null = null
  private stopped = false

  constructor(pid: number, sample: (pid: number) => Promise<ProcessSample | null> = sampleProcess) {
    this.pid = pid
    this.sample = sample
  }

  private async measure(): Promise<void> {
    const at = performance.now()
    const sample = await this.sample(this.pid)
    this.last = sample && { at, sample }
    if (!sample) return
    this.first ??= { at, sample }
    this.maxRss = Math.max(this.maxRss, sample.rssMb)
  }

  private look(): Promise<void> {
    const task = this.measure()
    this.inFlight = task
    return task.finally(() => {
      if (this.inFlight === task) this.inFlight = null
    })
  }

  private schedule(everyMs: number): void {
    if (this.stopped) return
    this.timer = setTimeout(() => {
      this.timer = null
      if (this.stopped) return
      const next = (): void => this.schedule(everyMs)
      void this.look().then(next, next)
    }, everyMs)
  }

  async start(everyMs = 5000): Promise<void> {
    this.stopped = false
    await this.look()
    this.schedule(everyMs)
  }

  async stop(): Promise<ProcessReport> {
    this.stopped = true
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.inFlight) await this.inFlight
    await this.look()
    const { first, last } = this
    if (!first || !last) return { rssMb: null, maxRssMb: null, cpuPercent: null }
    const seconds = (last.at - first.at) / 1000
    return {
      rssMb: Math.round(last.sample.rssMb), maxRssMb: Math.round(this.maxRss),
      cpuPercent: seconds > 0 ? Math.round(((last.sample.cpuSec - first.sample.cpuSec) / seconds) * 1000) / 10 : null,
    }
  }
}

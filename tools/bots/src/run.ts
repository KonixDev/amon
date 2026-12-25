/** Conecta los bots, los deja jugar y arma el informe. Lo usan el comando y los tests. */
import { WORLD_SIZES } from '@amon/shared/config'
import type { WorldParams } from '@amon/shared/worldgen'
import { createBehavior } from './behaviors.ts'
import type { Mode } from './behaviors.ts'
import { Bot } from './bot.ts'
import { mergeResults, percentile, round } from './metrics.ts'
import type { Results, Tally } from './metrics.ts'
import { ProcessWatch } from './process.ts'
import type { ProcessReport } from './process.ts'
import { SharedWorld } from './world.ts'

/** Entran de a uno: el servidor admite 32 conexiones sin saludar y así no entran todas en el mismo paso. */
const JOIN_EVERY_MS = 50

export interface RunOptions {
  /** `ws://host:puerto/ws` */
  url: string
  /** Un modo por bot. */
  modes: readonly Mode[]
  seconds: number
  password?: string
  /** Identidad de cada bot; sin esto son jugadores nuevos. */
  tokens?: readonly Uint8Array[]
  /** Semilla de las decisiones. */
  seed?: number
  /** Proceso del servidor, para medirlo. */
  pid?: number
  /** Se mira 10 veces por segundo: `true` termina antes. */
  until?: (bots: readonly Bot[]) => boolean
}

export interface BotReport {
  name: string
  mode: string
  entered: boolean
  seconds: number
  upBytesPerSec: number
  downBytesPerSec: number
  corrections: number
  worstCorrectionM: number
  latencyMs: { median: number | null; p95: number | null }
  accepted: number
  rejected: Tally
  /** Acciones que se mandaron y no tuvieron respuesta antes de terminar. */
  unanswered: number
  results: Results
  dropped: string | null
  lateSteps: number
  unreadable: number
  walkedM: number
  wood: number
  pieces: number
  kills: number
  deaths: number
  respawns: number
  bagsSeen: number
}

/** De `GET /info`. Cada número es `null` si el servidor no lo informa. */
export interface ServerReport {
  players: number | null
  seed: number | null
  size: number | null
  avgMs: number | null
  p95Ms: number | null
  maxMs: number | null
  skipped: number | null
}

export interface Report {
  url: string
  seconds: number
  bots: BotReport[]
  total: Omit<BotReport, 'name' | 'mode' | 'entered' | 'dropped' | 'seconds'> & { players: number; entered: number; disconnections: number }
  /** `null` si `/info` no contestó. */
  server: ServerReport | null
  /** `null` si no se pasó `pid`. */
  process: ProcessReport | null
}

export async function readInfo(url: string): Promise<ServerReport | null> {
  try {
    const info = new URL('/info', url.replace(/^ws/, 'http'))
    const response = await fetch(info, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) return null
    const body: unknown = await response.json()
    const field = (from: unknown, key: string): unknown =>
      typeof from === 'object' && from !== null ? (from as Record<string, unknown>)[key] : undefined
    const number = (from: unknown, key: string): number | null => {
      const value = field(from, key)
      return typeof value === 'number' && Number.isFinite(value) ? value : null
    }
    const step = field(body, 'step')
    return {
      players: number(body, 'players'), seed: number(body, 'seed'), size: number(body, 'size'),
      avgMs: number(step, 'avgMs'), p95Ms: number(step, 'p95Ms'), maxMs: number(step, 'maxMs'), skipped: number(step, 'skipped'),
    }
  } catch {
    return null
  }
}

function resultsOf(results: Results): { accepted: number; rejected: Tally; answered: number } {
  const rejected: Tally = {}
  let accepted = 0
  let answered = 0
  for (const codes of Object.values(results)) {
    for (const [code, count] of Object.entries(codes)) {
      answered += count
      if (code === 'Ok') accepted += count
      else rejected[code] = (rejected[code] ?? 0) + count
    }
  }
  return { accepted, rejected, answered }
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

function reportOf(bot: Bot, now: number): BotReport {
  const { metrics: m } = bot
  const seconds = bot.enteredAt === null ? 0 : ((bot.leftAt ?? now) - bot.enteredAt) / 1000
  const perSecond = (bytes: number): number => (seconds > 0 ? Math.round(bytes / seconds) : 0)
  const { accepted, rejected, answered } = resultsOf(m.results)
  return {
    name: bot.name, mode: bot.mode, entered: bot.enteredAt !== null, seconds: round(seconds, 1),
    upBytesPerSec: perSecond(m.bytesUp), downBytesPerSec: perSecond(m.bytesDown),
    corrections: m.corrections, worstCorrectionM: round(m.worstCorrection, 4),
    latencyMs: { median: percentile(m.rtts, 0.5), p95: percentile(m.rtts, 0.95) },
    accepted, rejected, unanswered: sum(Object.values(m.sent)) - answered, results: m.results,
    dropped: bot.dropped, lateSteps: m.lateSteps, unreadable: m.unreadable, walkedM: Math.round(m.walked),
    wood: m.wood, pieces: m.pieces, kills: m.kills, deaths: m.deaths, respawns: m.respawns, bagsSeen: m.bagsSeen,
  }
}

export async function runBots(options: RunOptions): Promise<Report> {
  const { url, modes, seconds, seed = 1 } = options
  const worlds = new Map<string, SharedWorld>()
  const worldFor = (params: WorldParams): SharedWorld => {
    const key = `${params.seed}/${params.size}`
    const world = worlds.get(key) ?? new SharedWorld(params)
    worlds.set(key, world)
    return world
  }
  // El mundo se calcula antes de conectar: con los bots adentro frenaría a todos.
  const before = await readInfo(url)
  const size = WORLD_SIZES.find((s) => s === before?.size)
  if (before?.seed != null && size !== undefined) worldFor({ seed: before.seed, size })

  const watch = options.pid === undefined ? null : new ProcessWatch(options.pid)
  await watch?.start()
  const bots: Bot[] = modes.map((mode, i) => new Bot({
    name: `Bot ${i + 1}`, mode, url, password: options.password ?? '',
    token: options.tokens?.[i] ?? crypto.getRandomValues(new Uint8Array(32)),
    seed: Math.imul(seed, 7919) + i, behavior: createBehavior(mode, () => bots), worldFor,
  }))
  try {
    for (const bot of bots) {
      bot.connect()
      await Bun.sleep(JOIN_EVERY_MS)
    }
    const end = performance.now() + seconds * 1000
    while (performance.now() < end && !options.until?.(bots)) {
      await Bun.sleep(Math.min(100, Math.max(0, end - performance.now())))
    }
    const now = performance.now()
    const reports = bots.map((bot) => reportOf(bot, now))
    const processReport = await watch?.stop() ?? null
    const server = await readInfo(url)
    return { url, seconds: round((now - end) / 1000 + seconds, 1), bots: reports, total: totalOf(bots, reports), server, process: processReport }
  } finally {
    for (const bot of bots) bot.leave()
  }
}

function totalOf(bots: readonly Bot[], reports: readonly BotReport[]): Report['total'] {
  const add = (key: 'upBytesPerSec' | 'downBytesPerSec' | 'corrections' | 'accepted' | 'unanswered' | 'lateSteps' |
    'unreadable' | 'walkedM' | 'wood' | 'pieces' | 'kills' | 'deaths' | 'respawns' | 'bagsSeen'): number =>
    sum(reports.map((r) => r[key]))
  const rtts = bots.flatMap((bot) => bot.metrics.rtts)
  const results = mergeResults(reports.map((r) => r.results))
  return {
    players: reports.length, entered: reports.filter((r) => r.entered).length,
    disconnections: reports.filter((r) => r.dropped !== null).length,
    upBytesPerSec: add('upBytesPerSec'), downBytesPerSec: add('downBytesPerSec'),
    corrections: add('corrections'), worstCorrectionM: Math.max(0, ...reports.map((r) => r.worstCorrectionM)),
    latencyMs: { median: percentile(rtts, 0.5), p95: percentile(rtts, 0.95) },
    accepted: add('accepted'), rejected: resultsOf(results).rejected, unanswered: add('unanswered'), results,
    lateSteps: add('lateSteps'), unreadable: add('unreadable'), walkedM: add('walkedM'), wood: add('wood'),
    pieces: add('pieces'), kills: add('kills'), deaths: add('deaths'), respawns: add('respawns'), bagsSeen: add('bagsSeen'),
  }
}

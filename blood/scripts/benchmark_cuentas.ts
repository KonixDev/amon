/** Las cuentas de `benchmark.ts`: juntar vueltas, comparar versiones y decir si la diferencia es real o ruido. */

export interface LegReport {
  frames: number; seconds: number; fps: number; low1: number; low01: number; ms: number; p50: number; p95: number; p99: number; worst: number
  cpu: number; cpu95: number; gpu: number | null; gpu95: number | null; hitches: number; calls: number; triangles: number
  /** Solo lo de la cámara: los mapas de sombra se rehacen por tiempo y cambian con los cuadros por segundo. */
  seenCalls: number; seenTriangles: number; pending: number
}
export interface LegRun extends LegReport { leg: string; pass: number; waited: number; late: boolean; hidden: boolean }
/** Lo que contesta `window.__amon.bench()` al terminar. */
export interface Bench {
  done: boolean; failed: boolean; conditions: string; version: number; game: string; quality: string; width: number; height: number; drawnWidth: number; drawnHeight: number; card: string
  score: number; low1: number; late: boolean; hidden: boolean; load: { playable: number | null }; runs: LegRun[]
}
/** Momento, ms, procesador, placa (−1 = no se sabe), dibujos, triángulos y pedazos de mundo esperando turno. */
export type Frame = [number, number, number, number, number, number, number]
/** `session` = de qué corrida del script salió: solo las de una misma se volaron alternadas. */
export interface Pass { bench: Bench; agent: string; at: string; frames: Frame[][]; session?: string }
export interface Result { name: string; passes: Pass[] }

const REPORT = ['frames', 'seconds', 'fps', 'low1', 'low01', 'ms', 'p50', 'p95', 'p99', 'worst', 'cpu', 'cpu95', 'hitches', 'calls', 'triangles', 'seenCalls', 'seenTriangles', 'pending'] as const
const [MOST_RUNS, MOST_FRAMES] = [400, 200_000]
type Fields = Record<string, unknown>
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e12
const isText = (v: unknown): v is string => typeof v === 'string' && v.length < 1000
const isRun = (v: unknown): v is LegRun => isObject(v) && isText(v['leg']) && REPORT.every((k) => isNumber(v[k])) && ['gpu', 'gpu95'].every((k) => v[k] === null || isNumber(v[k])) &&
  ['late', 'hidden'].every((k) => typeof v[k] === 'boolean') && isNumber(v['waited']) && isNumber(v['pass'])

/** Lo que mandó una página, revisado campo por campo: con `--red` puede venir de cualquiera. `null` = no sirve. */
export function passFrom(v: unknown): Pass | null {
  if (!isObject(v) || !isText(v['agent']) || !isText(v['at']) || !isObject(v['bench']) || !Array.isArray(v['frames'])) return null
  const { bench: b, frames } = v
  if (b['done'] !== true || b['failed'] !== false || !['conditions', 'game', 'quality', 'card'].every((k) => isText(b[k]))) return null
  if (!['version', 'width', 'height', 'drawnWidth', 'drawnHeight', 'score', 'low1'].every((k) => isNumber(b[k])) || !['late', 'hidden'].every((k) => typeof b[k] === 'boolean')) return null
  if (!isObject(b['load']) || !Array.isArray(b['runs']) || b['runs'].length === 0 || b['runs'].length > MOST_RUNS || !b['runs'].every(isRun) || frames.length !== b['runs'].length) return null
  if (!frames.every((list) => Array.isArray(list) && list.length < MOST_FRAMES && list.every((f) => Array.isArray(f) && f.length === 7 && f.every(isNumber)))) return null
  return v as unknown as Pass
}

export function median(list: readonly number[]): number {
  if (list.length === 0) return NaN
  const sorted = [...list].sort((a, b) => a - b)
  const half = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2
}
const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / list.length
/** Lo que se separan las vueltas entre sí, en partes del valor del medio. */
export const spread = (list: readonly number[]): number => list.length < 2 ? 0 : (Math.max(...list) - Math.min(...list)) / median(list)

/** `aparte` = no se volaron alternadas: la diferencia puede ser de la máquina. */
export type Verdict = 'mejor' | 'peor' | 'igual' | '?' | 'aparte'
export interface Change {
  before: number
  after: number
  /** Parte que cambió: −0,1 = 10 % menos. */
  part: number
  /** Lo mínimo que se distingue del ruido con estas vueltas: un cambio más chico que esto puede ser casualidad. */
  least: number
  verdict: Verdict
}

/** Rondas con las que se puede decir algo. */
export const ENOUGH = 3

/** Cuántos errores estándar hacen falta, según con cuántos datos se estimó el ruido: t de Student a dos puntas. */
const T_ONE = [NaN, 12.7, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23]
/** Más exigente (0,5 %): con doce tramos y varias medidas, uno de cada veinte sale por azar en cada comparación. */
const T_MANY = [NaN, 127, 14.1, 7.45, 5.6, 4.77, 4.32, 4.03, 3.83, 3.69, 3.58]
const student = (table: readonly number[], free: number, far: number): number => free <= 10 ? table[Math.max(free, 1)]! : table[10]! + (far - table[10]!) * (1 - 10 / free)

/** El cambio de cada ronda, en logaritmo: la vuelta `i` de una versión contra la `i` de la otra, que se volaron seguidas. */
const rounds = (before: readonly number[], after: readonly number[]): number[] => Array.from({ length: Math.min(before.length, after.length) }, (_, i) => Math.log(after[i]! / before[i]!)).filter(Number.isFinite)
const variance = (list: readonly number[]): number => list.length < 2 ? 0 : list.reduce((sum, v) => sum + (v - mean(list)) ** 2, 0) / (list.length - 1)

/**
 * ¿Cambió de verdad? Se comparan rondas de vueltas seguidas, así lo que la máquina esté haciendo les pesa a las dos. El ruido de cada
 * medida es el que se ve entre rondas, juntando todas las que miden lo mismo (los doce tramos): con tres o cuatro vueltas, una sola no
 * alcanza para estimarlo. `less` = cuanto menos, mejor. `floor` = lo que tiene que cambiar por lo menos.
 */
export function changes(pairs: readonly (readonly [readonly number[], readonly number[]])[], less: boolean, floor: number): Change[] {
  const each = pairs.map(([before, after]) => rounds(before, after))
  const spreads = each.map(variance)
  const free = each.reduce((sum, d) => sum + Math.max(d.length - 1, 0), 0)
  const pooled = free > 0 ? each.reduce((sum, d, i) => sum + spreads[i]! * Math.max(d.length - 1, 0), 0) / free : 0
  return pairs.map(([before, after], i) => {
    const d = each[i]!
    const part = d.length > 0 ? Math.exp(mean(d)) - 1 : NaN
    const t = pairs.length > 1 ? student(T_MANY, free, 2.81) : student(T_ONE, free, 1.96)
    const least = Math.max(t * Math.sqrt(Math.max(pooled, spreads[i]!) / Math.max(d.length, 1)), floor)
    const verdict = d.length < ENOUGH ? '?' : Math.abs(part) <= least ? 'igual' : (part < 0) === less ? 'mejor' : 'peor'
    return { before: median(before), after: median(after), part, least, verdict }
  })
}

/** Las vueltas que sirven: las que terminaron de cargar y se vieron enteras. */
export const useful = (result: Result): Pass[] => result.passes.filter(({ bench }) => !bench.late && !bench.hidden)

/** Por qué dos resultados no se pueden comparar; `null` = se puede. */
export function mismatch(a: Result, b: Result): string | null {
  const empty = [a, b].find((r) => useful(r).length === 0)
  if (empty) return `${empty.name} no tiene ninguna vuelta que sirva`
  const all = [a, b].flatMap((r) => useful(r).map(({ bench }) => bench))
  const [conditions, cards] = [new Set(all.map((x) => x.conditions)), new Set(all.map((x) => x.card))]
  if (conditions.size > 1) return `se midieron en condiciones distintas:\n  ${[...conditions].join('\n  ')}`
  if (cards.size > 1) return `se midieron en placas distintas: ${[...cards].join(' y ')}`
  if (paired(a, b)[0].passes.length === 0) return 'no quedó ninguna ronda en la que sirvan las dos'
  return null
}

export const legNames = (result: Result): string[] => [...new Set(result.passes.flatMap(({ bench }) => bench.runs.map((r) => r.leg)))]
/** Un número de un tramo, vuelta por vuelta. */
export const values = (result: Result, leg: string, of: (r: LegRun) => number | null): number[] =>
  useful(result).flatMap(({ bench }) => bench.runs.filter((r) => r.leg === leg).flatMap((r) => { const v = of(r); return v === null ? [] : [v] }))

export interface LegChange { leg: string; ms: Change; p99: Change; cpu: Change; gpu: Change | null; triangles: number; calls: number }
export interface Comparison {
  score: Change
  low1: Change
  legs: LegChange[]
  /** Se volaron en la misma corrida, alternadas. Si no, no hay veredicto. */
  together: boolean
  /** Una dibuja a otra resolución por dentro: más rápido, pero no la misma imagen. */
  resized: string | null
}

/** Pisos: por debajo de esto no se dice nada, aunque el ruido sea menor. */
export const FLOORS = { score: 0.01, low1: 0.03, ms: 0.015, p99: 0.04, cpu: 0.04 } as const

/** Las rondas en las que alguna de las dos vueltas no sirve se descartan enteras. */
function paired(a: Result, b: Result): [Result, Result] {
  const good = (r: Result, i: number): boolean => { const p = r.passes[i]; return p !== undefined && !p.bench.late && !p.bench.hidden }
  const keep = Array.from({ length: Math.min(a.passes.length, b.passes.length) }, (_, i) => i).filter((i) => good(a, i) && good(b, i))
  return [{ ...a, passes: keep.map((i) => a.passes[i]!) }, { ...b, passes: keep.map((i) => b.passes[i]!) }]
}

export function compare(first: Result, second: Result): Comparison {
  const [a, b] = paired(first, second)
  const legs = legNames(a)
  const together = a.passes.every((p, i) => p.session === b.passes[i]!.session)
  const fair = (list: Change[]): Change[] => together ? list : list.map((c) => ({ ...c, verdict: 'aparte' }))
  const both = (of: (r: LegRun) => number | null, floor: number): Change[] => fair(changes(legs.map((leg) => [values(a, leg, of), values(b, leg, of)] as const), true, floor))
  const whole = (of: (x: Bench) => number, floor: number): Change => fair(changes([[a.passes.map(({ bench }) => of(bench)), b.passes.map(({ bench }) => of(bench))]], false, floor))[0]!
  const [ms, p99, cpu, triangles, calls] = [both((r) => r.ms, FLOORS.ms), both((r) => r.p99, FLOORS.p99), both((r) => r.cpu, FLOORS.cpu), both((r) => r.seenTriangles, 0), both((r) => r.seenCalls, 0)]
  const gpu = [a, b].every((r) => legs.every((leg) => values(r, leg, (v) => v.gpu).length === r.passes.length)) ? both((r) => r.gpu, FLOORS.ms) : null
  const size = ({ passes: [p] }: Result): string => `${p?.bench.drawnWidth}×${p?.bench.drawnHeight}`
  return {
    together, resized: size(a) === size(b) ? null : `${size(a)} → ${size(b)}`,
    score: whole((x) => x.score, FLOORS.score), low1: whole((x) => x.low1, FLOORS.low1),
    legs: legs.map((leg, i) => ({ leg, ms: ms[i]!, p99: p99[i]!, cpu: cpu[i]!, gpu: gpu?.[i] ?? null, triangles: triangles[i]!.part, calls: calls[i]!.part })),
  }
}

/** Un pedazo de una vuelta: esos tramos, de una versión, en una carga de la página. */
export interface Stint { name: string; round: number; legs: readonly string[] }

/** Tramos por carga de la página cuando se comparan versiones. */
const BLOCK = 3

/**
 * En qué orden se vuela. El ruido grande no es de cada cuadro: es de la máquina, que por ratos anda 2 o 3 % más lenta, y de cada carga de
 * la página. Por eso la ruta se parte en bloques y las versiones se alternan en cada uno, una vez empieza una y otra vez la otra: lo que
 * se compara se midió con medio minuto de diferencia. Con una sola versión se vuela de corrido.
 */
export function plan(names: readonly string[], legs: readonly string[], rounds: number): Stint[] {
  const size = names.length > 1 ? BLOCK : legs.length
  const blocks = Array.from({ length: Math.ceil(legs.length / size) }, (_, i) => legs.slice(i * size, (i + 1) * size))
  return Array.from({ length: rounds }, (_, round) => blocks.flatMap((block, i) => ((round + i) % 2 === 0 ? names : [...names].reverse()).map((name) => ({ name, round, legs: block })))).flat()
}

/** La media geométrica: la misma cuenta que `even_mean` del juego. */
const even = (list: readonly number[]): number => Math.exp(mean(list.map(Math.log)))

/** Los bloques de una vuelta, en una sola. */
export function join(parts: readonly Pass[]): Pass {
  const [first] = parts
  if (!first || parts.length === 1) return first!
  const runs = parts.flatMap(({ bench }) => bench.runs)
  const own = `-${first.bench.runs.map((r) => r.leg).join('-')}`
  const base = (p: Pass): string => p.bench.conditions.slice(0, p.bench.conditions.length - `-${p.bench.runs.map((r) => r.leg).join('-')}`.length)
  // Si algo más que los tramos cambió en el medio, que se note al comparar.
  const mixed = parts.some((p) => base(p) !== base(first)) || !first.bench.conditions.endsWith(own)
  return {
    ...first, frames: parts.flatMap((p) => p.frames),
    bench: {
      ...first.bench, runs, conditions: mixed ? parts.map((p) => p.bench.conditions).join('+') : `${base(first)}-${runs.map((r) => r.leg).join('-')}`,
      score: Math.round(even(runs.map((r) => r.fps)) * 10), low1: even(runs.map((r) => r.low1)), late: parts.some((p) => p.bench.late), hidden: parts.some((p) => p.bench.hidden),
    },
  }
}

/** A quién le toca. Cada turno tiene un código al azar que sirve una sola vez: otra pestaña o una recarga no cuentan dos veces. */
export class Turns<T> {
  private at = 0
  private busy = false
  private code: string
  constructor(private readonly queue: readonly T[], private readonly random: () => string = () => crypto.randomUUID()) { this.code = random() }
  get done(): number { return this.at }
  get count(): number { return this.queue.length }
  get next(): { item: T; code: string } | null { const item = this.queue[this.at]; return item === undefined ? null : { item, code: this.code } }
  /** Reserva el turno mientras llega y se revisa lo medido. Después va `finish` o `release`. */
  take(code: string): T | null {
    const next = this.next
    if (this.busy || !next || code !== next.code) return null
    this.busy = true
    return next.item
  }
  release(): void { this.busy = false }
  finish(): void {
    this.at++
    this.code = this.random()
    this.busy = false
  }
}

/** El tiempo de cuadro a lo largo de un tramo: el del medio de cada ventanita de `step` segundos, entre todas las vueltas. */
export function curve(result: Result, leg: string, step: number): [number, number][] {
  const slots = new Map<number, number[]>()
  for (const { bench, frames } of useful(result)) bench.runs.forEach((run, i) => {
    if (run.leg !== leg) return
    for (const [at, ms] of frames[i] ?? []) { const k = Math.floor(at / step); slots.set(k, [...slots.get(k) ?? [], ms]) }
  })
  return [...slots].sort((x, y) => x[0] - y[0]).map(([k, list]) => [(k + 0.5) * step, median(list)])
}

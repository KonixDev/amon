/** Cuentas de cada bot y su resumen. */
import { ActionCode, ActionKind } from '@amon/shared/protocol'

export type Tally = Record<string, number>

/** `{ Swing: { Ok: 12, TooFast: 1 } }` */
export type Results = Record<string, Tally>

const nameOf = (table: Readonly<Record<string, number>>, value: number): string =>
  Object.keys(table).find((key) => table[key] === value) ?? String(value)
export const actionName = (action: number): string => nameOf(ActionKind, action)
export const codeName = (code: number): string => nameOf(ActionCode, code)

/** Percentil `p` (0–1) sin interpolar; `null` si no hay muestras. */
export function percentile(samples: readonly number[], p: number): number | null {
  if (samples.length === 0) return null
  const sorted = [...samples].sort((a, b) => a - b)
  return round(sorted[Math.ceil(p * sorted.length) - 1] ?? sorted[0])
}

export function round(value: number, digits = 2): number {
  const k = 10 ** digits
  return Math.round(value * k) / k
}

export function addTo(tally: Tally, key: string, count = 1): void {
  tally[key] = (tally[key] ?? 0) + count
}

export function mergeResults(all: readonly Results[]): Results {
  const out: Results = {}
  for (const results of all) {
    for (const [action, codes] of Object.entries(results)) {
      const into = (out[action] ??= {})
      for (const [code, count] of Object.entries(codes)) addTo(into, code, count)
    }
  }
  return out
}

/** Lo que un bot anota mientras juega. */
export class Metrics {
  bytesUp = 0
  bytesDown = 0
  /** Diferencias entre lo predicho y lo que dijo el servidor (más de 0,1 mm), y la peor en metros. */
  corrections = 0
  worstCorrection = 0
  readonly rtts: number[] = []
  /** Acciones mandadas, por tipo. */
  readonly sent: Tally = {}
  /**
   * Respuestas por tipo y código. No se emparejan con el pedido: el servidor puede contestar un
   * rechazo por ritmo antes que acciones que llegaron primero.
   */
  readonly results: Results = {}
  /** Pasos que este proceso no llegó a dar a tiempo: si no es ~0, el que no da abasto es el bot. */
  lateSteps = 0
  /** Mensajes del servidor que no se pudieron leer. */
  unreadable = 0
  walked = 0
  wood = 0
  pieces = 0
  kills = 0
  deaths = 0
  respawns = 0
  bagsSeen = 0
}

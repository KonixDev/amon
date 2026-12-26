/** Qué tandas corren y cuáles no, según lo pedido y el entorno. */
export const LANES = [['juego', 'mundo'], ['teclado', 'puerta', 'armas'], ['fabricar', 'base', 'sitio']] as const

/** Lo que solo pasa contra el servidor Blood: el TypeScript no tiene edificios. */
const BLOOD_ONLY: readonly string[] = ['sitio']
const HOW = 'AMON_SERVIDOR=<binario> AMON_CLIENT=<blood/dist/client>'

export type RunPlan =
  | { error: string; code: number }
  | { lanes: string[][]; skipped: string[]; notes: string[] }

export function planRun(asked: readonly string[], env: Readonly<Record<string, string | undefined>>): RunPlan {
  const all: string[] = LANES.flat()
  const unknown = asked.find((name) => !all.includes(name))
  if (unknown !== undefined) return { error: `No conozco «${unknown}». Hay: ${all.join(', ')}`, code: 2 }
  const missing = env['AMON_SERVIDOR'] ? [] : BLOOD_ONLY
  const refused = asked.find((name) => missing.includes(name))
  if (refused !== undefined) return { error: `${refused}: necesita el servidor Blood. Corrida: ${HOW} bun run e2e ${refused}`, code: 2 }
  const skipped = asked.length === 0 ? [...missing] : []
  const lanes = LANES.map((lane) => lane.filter((name) => (asked.length === 0 || asked.includes(name)) && !skipped.includes(name)))
  return { lanes, skipped, notes: skipped.map((name) => `${name}: salteada, necesita el servidor Blood (${HOW})`) }
}

export function summary(failed: readonly string[], skipped: readonly string[], seconds: number): string {
  const result = failed.length === 0 ? `TODO BIEN (${seconds} s)` : `FALLÓ: ${failed.join(', ')}`
  return skipped.length === 0 ? result : `${result} · sin correr: ${skipped.join(', ')}`
}

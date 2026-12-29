/** Qué tandas corren y cuáles no, según lo pedido y el entorno. */
export const LANES = [['juego', 'mundo', 'sala'], ['teclado', 'puerta', 'armas'], ['fabricar', 'base', 'sitio']] as const

/** Lo que solo pasa contra el servidor Blood: el TypeScript no tiene edificios. */
const BLOOD_SERVER_ONLY: readonly string[] = ['sitio']
/** Lo que necesita el cliente armado de Blood (`hosting.wasm`). */
const BLOOD_CLIENT_ONLY: readonly string[] = ['sala']
const HOW = 'AMON_SERVIDOR=<binario> AMON_CLIENT=<blood/dist/client>'
const HOW_CLIENT = 'AMON_CLIENT=<blood/dist/client>'

export type RunPlan =
  | { error: string; code: number }
  | { lanes: string[][]; skipped: string[]; notes: string[] }

export function planRun(asked: readonly string[], env: Readonly<Record<string, string | undefined>>): RunPlan {
  const all: string[] = LANES.flat()
  const unknown = asked.find((name) => !all.includes(name))
  if (unknown !== undefined) return { error: `No conozco «${unknown}». Hay: ${all.join(', ')}`, code: 2 }
  const missingServer = env['AMON_SERVIDOR'] ? [] : BLOOD_SERVER_ONLY
  const missingClient = env['AMON_CLIENT'] ? [] : BLOOD_CLIENT_ONLY
  const missing = [...missingServer, ...missingClient]
  const refusedServer = asked.find((name) => missingServer.includes(name))
  if (refusedServer !== undefined) return { error: `${refusedServer}: necesita el servidor Blood. Corrida: ${HOW} bun run e2e ${refusedServer}`, code: 2 }
  const refusedClient = asked.find((name) => missingClient.includes(name))
  if (refusedClient !== undefined) return { error: `${refusedClient}: necesita el cliente Blood. Corrida: ${HOW_CLIENT} bun run e2e ${refusedClient}`, code: 2 }
  const skipped = asked.length === 0 ? [...missing] : []
  const lanes = LANES.map((lane) => lane.filter((name) => (asked.length === 0 || asked.includes(name)) && !skipped.includes(name)))
  const notes = [
    ...(asked.length === 0 ? missingServer.map((name) => `${name}: salteada, necesita el servidor Blood (${HOW})`) : []),
    ...(asked.length === 0 ? missingClient.map((name) => `${name}: salteada, necesita el cliente Blood (${HOW_CLIENT})`) : []),
  ]
  return { lanes, skipped, notes }
}

export function summary(failed: readonly string[], skipped: readonly string[], seconds: number): string {
  const result = failed.length === 0 ? `TODO BIEN (${seconds} s)` : `FALLÓ: ${failed.join(', ')}`
  return skipped.length === 0 ? result : `${result} · sin correr: ${skipped.join(', ')}`
}

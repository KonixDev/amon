import { parseArgs } from 'node:util'
import { MODES, modeFor } from './behaviors.ts'
import type { Mode } from './behaviors.ts'
import type { Tally } from './metrics.ts'
import { runBots } from './run.ts'
import type { Report } from './run.ts'

const USAGE = `bun run bots --url ws://127.0.0.1:28900/ws [--count 20] [--seconds 60] [--mode mixto|${MODES.join('|')}]
             [--json salida.json] [--pid <pid del servidor>] [--password clave] [--seed 1]`

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`)
  process.exit(1)
}

function whole(text: string, flag: string, max: number): number {
  const value = Number(text)
  if (!Number.isInteger(value) || value < 1 || value > max) fail(`--${flag} tiene que ser un entero entre 1 y ${max}`)
  return value
}

function readArgs() {
  try {
    return parseArgs({
      args: process.argv.slice(2),
      options: {
        url: { type: 'string', default: 'ws://127.0.0.1:28900/ws' }, count: { type: 'string', default: '20' },
        seconds: { type: 'string', default: '60' }, mode: { type: 'string', default: 'mixto' }, json: { type: 'string' },
        pid: { type: 'string' }, password: { type: 'string', default: '' }, seed: { type: 'string', default: '1' },
      },
    }).values
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
}

const list = (tally: Tally): string => Object.entries(tally).map(([key, count]) => `${key} ${count}`).join(', ') || '–'
const show = (value: number | null, unit = ''): string => (value === null ? 'sin dato' : `${value}${unit}`)

function print({ bots, total, server, process: usage, seconds }: Report): void {
  console.table(Object.fromEntries(bots.map((b) => [b.name, {
    modo: b.mode, 'sube B/s': b.upBytesPerSec, 'baja B/s': b.downBytesPerSec, correcciones: b.corrections,
    'ping med': b.latencyMs.median, 'ping p95': b.latencyMs.p95, aceptadas: b.accepted, rechazadas: list(b.rejected),
    metros: b.walkedM, madera: b.wood, piezas: b.pieces, bajas: b.kills, muertes: b.deaths,
    conexión: b.dropped ?? (b.entered ? 'bien' : 'no entró'),
  }])))
  console.log(`${total.entered} de ${total.players} jugadores en ${seconds} s · ${total.disconnections} desconexiones`)
  console.log(`Red: suben ${total.upBytesPerSec} B/s y bajan ${total.downBytesPerSec} B/s entre todos`)
  console.log(`Latencia: mediana ${show(total.latencyMs.median, ' ms')}, p95 ${show(total.latencyMs.p95, ' ms')}`)
  console.log(`Correcciones: ${total.corrections} (la peor, ${total.worstCorrectionM} m)`)
  console.log(`Acciones: ${total.accepted} aceptadas, ${total.unanswered} sin contestar al terminar`)
  for (const [action, codes] of Object.entries(total.results)) console.log(`  ${action}: ${list(codes)}`)
  console.log(`Juego: ${total.wood} de madera, ${total.pieces} piezas, ${total.deaths} muertes, ${total.respawns} reapariciones`)
  console.log(server
    ? `Servidor, paso: promedio ${show(server.avgMs, ' ms')}, p95 ${show(server.p95Ms, ' ms')}, máximo ${show(server.maxMs, ' ms')}, perdidos ${show(server.skipped)}`
    : 'Servidor: /info no contestó')
  if (usage) {
    console.log(`Proceso: ${show(usage.rssMb, ' MB')} (máximo ${show(usage.maxRssMb, ' MB')}), CPU ${show(usage.cpuPercent, ' % de un núcleo')}`)
  }
  if (total.lateSteps > 0) console.log(`Ojo: los bots llegaron tarde a ${total.lateSteps} pasos; esta máquina no les da abasto.`)
}

const args = readArgs()
if (!/^wss?:\/\//.test(args.url) || !URL.canParse(args.url)) fail('--url tiene que empezar con ws:// o wss://')
const mode = [...MODES, 'mixto' as const].find((m) => m === args.mode) ?? fail(`No conozco el modo «${args.mode}»`)
const count = whole(args.count, 'count', 250)
const modes: Mode[] = Array.from({ length: count }, (_, i) => modeFor(mode, i))

// Con Ctrl+C se corta antes y se informa lo que hubo.
let stop = false
process.once('SIGINT', () => { stop = true })

const report = await runBots({
  url: args.url, modes, seconds: whole(args.seconds, 'seconds', 86_400), password: args.password,
  seed: whole(args.seed, 'seed', 0x7fffffff), until: () => stop,
  ...(args.pid === undefined ? {} : { pid: whole(args.pid, 'pid', 0x7fffffff) }),
})
print(report)
if (args.json !== undefined) await Bun.write(args.json, `${JSON.stringify(report, null, 2)}\n`)
process.exit(report.total.entered === count && report.total.disconnections === 0 ? 0 : 1)

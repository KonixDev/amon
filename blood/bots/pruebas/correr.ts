/**
 * Compila los bots de Blood y los corre contra un servidor Blood de verdad:
 *   bun blood/bots/pruebas/correr.ts [--servidor <binario>]     sin `--servidor`, compila el servidor
 *   … --comparar [segundos]     bots de TypeScript y de Blood, uno después del otro, contra el mismo servidor
 * `AMON_BOTS` y `AMON_BOTS_CASO`: binarios ya hechos. `AISLADO=bots` compila en una copia aparte.
 */
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ActionCode, ActionKind, PlayerFlag, RejectCode, decodeClient, encodeServer } from '../../../shared/src/protocol/index.ts'
import type { ServerMessage } from '../../../shared/src/protocol/index.ts'
import type { Report } from '../../../tools/bots/src/run.ts'
import { PROTOCOL_VERSION, WORLDGEN_VERSION, createWorld, findSpawn, heightAt } from '../../mundo/index.ts'
import type { Place } from '../../../tools/bots/test/server.ts'

const ROOT = join(import.meta.dir, '../../..')
const tmp = mkdtempSync(join(tmpdir(), 'amon-bots-blood-'))
const children = new Set<Bun.Subprocess>()
let failed = 0

function check(what: string, ok: boolean, detail: unknown = ''): void {
  if (!ok) failed++
  console.log(`${ok ? 'ok   ' : 'FALLA'} ${what}${ok ? '' : `: ${JSON.stringify(detail)}`}`)
}

function build(entry: string, name: string): string {
  const out = join(tmp, name)
  const { exitCode, stderr, stdout } = Bun.spawnSync([join(ROOT, 'blood/scripts/blood.sh'), 'build', entry, '-o', out])
  if (exitCode !== 0) throw new Error(`no compila ${entry}\n${stdout}${stderr}`)
  return out
}

const option = (name: string): string | undefined => {
  const at = process.argv.indexOf(name)
  return at < 0 ? undefined : process.argv[at + 1] ?? ''
}
const SERVER = option('--servidor') ?? build('amon.server.main', 'servidor')
// Así saben contra qué servidor corren los que sirven para los dos: `tools/mundo.ts`.
process.env['AMON_SERVIDOR'] = SERVER
const { startServer } = await import('../../../tools/bots/test/server.ts')
const compare = option('--comparar')

interface Running { url: string; pid: number; stop(): Promise<void> }

async function openServer(): Promise<Running> {
  const dir = mkdtempSync(join(tmp, 'partida-'))
  const file = join(dir, 'server.log')
  const log = openSync(file, 'w')
  // La entrada queda abierta: con la consola cerrada el servidor podría darse por terminado.
  const child = Bun.spawn([SERVER, '--port', '0', '--data', dir, '--kit', 'prueba', '--seed', '7', '--size', '4096'], {
    cwd: ROOT, env: { ...process.env, AMON_NO_CLIENT: '1' }, stdin: 'pipe', stdout: log, stderr: log,
  })
  closeSync(log)
  children.add(child)
  const stop = async (): Promise<void> => {
    child.kill()
    await child.exited
    children.delete(child)
  }
  for (let tries = 0; tries < 400 && child.exitCode === null; tries++) {
    const port = /http:\/\/localhost:(\d+)/.exec(readFileSync(file, 'utf8'))?.[1]
    if (port) return { url: `ws://127.0.0.1:${port}/ws`, pid: child.pid, stop }
    await Bun.sleep(50)
  }
  await stop()
  throw new Error(`el servidor no arrancó:\n${readFileSync(file, 'utf8')}`)
}

interface Run { report: Report; text: string; code: number; ownCpu: number; ownMb: number }

/** Corre un programa de bots y mide cuánto gasta él mismo. */
async function play(command: string[], server: Running, count: number, seconds: number): Promise<Run> {
  const json = join(tmp, `informe-${Math.random()}.json`)
  const child = Bun.spawn([...command, '--url', server.url, '--count', String(count), '--seconds', String(seconds), '--pid', String(server.pid), '--json', json], { cwd: ROOT, stdout: 'pipe', stderr: 'inherit' })
  children.add(child)
  const start = performance.now()
  const text = await new Response(child.stdout).text()
  const code = await child.exited
  children.delete(child)
  const usage = child.resourceUsage()
  const report = JSON.parse(readFileSync(json, 'utf8')) as Report
  const ownCpu = Number(usage?.cpuTime.total ?? 0) / 1e4 / ((performance.now() - start) / 1000)
  return { report, text, code, ownCpu, ownMb: (usage?.maxRSS ?? 0) / 1024 / 1024 }
}

function judge(name: string, { report, code, ownCpu, ownMb }: Run, count: number): void {
  const { total } = report
  console.log(`${name}: ${total.accepted} aceptadas · ping ${total.latencyMs.median}/${total.latencyMs.p95} ms · ${total.wood} de madera · ${total.pieces} piezas · ${total.walkedM} m · los bots gastan ${ownCpu.toFixed(1)} % de un núcleo y ${ownMb.toFixed(0)} MB`)
  check(`${name}: entran todos`, total.entered === count, total.entered)
  check(`${name}: 0 cortes`, total.disconnections === 0, report.bots.map((b) => b.dropped))
  check(`${name}: 0 correcciones`, total.corrections === 0, [total.corrections, total.worstCorrectionM])
  check(`${name}: acciones aceptadas`, total.accepted > 0)
  check(`${name}: se lee todo`, total.unreadable === 0, total.unreadable)
  check(`${name}: sin pasos atrasados`, total.lateSteps === 0, total.lateSteps)
  check(`${name}: /info y proceso medidos`, report.server?.avgMs != null && report.process?.rssMb != null && report.process.cpuPercent !== null, [report.server, report.process])
  check(`${name}: sale con 0`, code === 0, code)
}

const BOTS = process.env['AMON_BOTS'] ?? build('amon.bots.main', 'bots')

async function matches(): Promise<void> {
  for (const [count, seconds] of [[5, 20], [20, 40]] as const) {
    const server = await openServer()
    judge(`${count} jugadores, ${seconds} s`, await play([BOTS], server, count, seconds), count)
    await server.stop()
  }
}

/** Los dos casos de `tools/bots/test/bots.test.ts` que necesitan un servidor. */
async function cases(): Promise<void> {
  const caso = process.env['AMON_BOTS_CASO'] ?? build('amon.bots.pruebas.main', 'caso')
  const run = async (order: string, url: string): Promise<Report> => {
    const child = Bun.spawn([caso, order, url], { stdout: 'pipe', stderr: 'inherit' })
    return JSON.parse(await new Response(child.stdout).text()) as Report
  }
  const world = createWorld({ seed: 7, size: 2048 })
  const place = (n: number, ahead: number): Place => {
    const { x, z, yaw } = findSpawn(world, n)
    const at = { x: x - Math.sin(yaw) * ahead, z: z - Math.cos(yaw) * ahead }
    return { ...at, y: heightAt(world, at.x, at.z), yaw }
  }
  const server = await startServer(7, 2048, [place(49, 0), place(49, 8), place(52, 0), place(52, 4)])
  const played = await run('jugar', server.url).finally(() => server.stop())
  const [fighter, still, builder, walker] = played.bots
  check('cuatro juegan: entran y nadie se corta', played.total.entered === 4 && played.total.disconnections === 0 && played.total.unreadable === 0, played.total)
  check('cuatro juegan: el que construye junta y construye', builder.wood >= 70 && builder.pieces > 0, builder)
  check('cuatro juegan: el que pelea mata y ve la bolsa', fighter.kills > 0 && fighter.bagsSeen > 0, fighter)
  check('cuatro juegan: el quieto muere y reaparece', still.deaths > 0 && still.respawns > 0, still)
  check('cuatro juegan: el que camina no se corrige', walker.walkedM > 20 && walker.corrections === 0 && walker.latencyMs.median !== null && walker.upBytesPerSec > 0, walker)
  check('cuatro juegan: /info', played.server?.seed === 7 && played.server.size === 2048, played.server)

  // Un servidor que no lo deja moverse, contesta golpes que nadie dio y después lo echa.
  const { yaw, ...pos } = findSpawn(world, 49)
  let inputs = 0
  const send = (ws: Bun.ServerWebSocket<unknown>, message: ServerMessage): void => { ws.sendBinary(encodeServer(message)) }
  const fake = Bun.serve({
    port: 0,
    fetch: (request, self) => (self.upgrade(request) ? undefined : new Response('', { status: 404 })),
    websocket: {
      message(ws, data) {
        const message = typeof data === 'string' ? null : decodeClient(data)
        if (message?.type === 'Hello') {
          send(ws, {
            type: 'Welcome', protocol: PROTOCOL_VERSION, worldgen: WORLDGEN_VERSION, playerId: 1, seed: 7, size: 2048, time: 0, dayTime: 0.5,
            dayLengthSec: 60, serverName: 'falso', pos, yaw,
          })
        }
        if (message?.type !== 'Input') return
        send(ws, {
          type: 'Snapshot', time: ++inputs, ackSeq: message.seq, players: [],
          self: { pos, vel: { x: 0, y: 0, z: 0 }, flags: PlayerFlag.Grounded, hp: 100, hunger: 250, thirst: 250 },
        })
        if (inputs === 5) for (const code of [ActionCode.TooFast, ActionCode.Ok]) send(ws, { type: 'ActionResult', action: ActionKind.Swing, code })
        if (inputs === 20) {
          send(ws, { type: 'Reject', code: RejectCode.Kicked, detail: 'chau' })
          ws.close()
        }
      },
    },
  })
  const { total, bots, server: info } = await run('cortes', `ws://127.0.0.1:${fake.port}/ws`)
  await fake.stop(true)
  check('servidor falso: cuenta el corte y las respuestas', total.entered === 1 && total.disconnections === 1 && total.accepted === 1 && total.rejected['TooFast'] === 1, total)
  check('servidor falso: dice por qué', bots[0].dropped?.includes('chau') === true, bots[0].dropped)
  check('servidor falso: cuenta correcciones', total.corrections > 5 && total.worstCorrectionM > 0.01, total)
  check('servidor falso: sin /info no hay dato', info === null, info)
}

/**
 * Los dos programas de bots contra el mismo servidor, recién abierto para cada uno: si no, el segundo encuentra todo
 * construido y el servidor ya caliente. Ida y vuelta, para que lo que le pase a la máquina no caiga siempre sobre el mismo.
 */
async function cross(seconds: number): Promise<void> {
  const programs = [['TypeScript', [process.execPath, 'tools/bots/src/main.ts']], ['Blood', [BOTS]]] as const
  for (const [name, command] of [...programs, ...programs.toReversed()]) {
    const server = await openServer()
    const run = await play([...command], server, 20, seconds)
    await server.stop()
    console.log(`\n═══ bots de ${name} ═══\n${run.text}`)
    judge(name, run, 20)
  }
}

try {
  if (compare !== undefined) {
    await cross(Number(compare) || 40)
  } else {
    await matches()
    await cases()
  }
} finally {
  for (const child of children) child.kill()
  rmSync(tmp, { recursive: true, force: true })
}
console.log(failed === 0 ? '\nTodo bien' : `\n${failed} fallas`)
process.exit(failed === 0 ? 0 : 1)

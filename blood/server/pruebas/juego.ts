/**
 * El servidor de Blood de verdad, con jugadores simulados de TypeScript que arrancan juntos (están en una partida
 * que escribe el servidor de TypeScript), así se pelean siempre:
 *   AISLADO="…" bun blood/server/pruebas/juego.ts        compila, levanta en un puerto libre y juega 20 s
 *   SERVIDOR=/ruta JUGADORES=20 SEGUNDOS=30 bun …        con un binario ya hecho y otra cantidad
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStarterInventory } from '../../../shared/src/game/index.ts'
import { modeFor } from '../../../tools/bots/src/behaviors.ts'
import { SavedGame } from '../../../tools/partida.ts'
import { WORLDGEN_VERSION, createWorld, heightAt } from '../../mundo/index.ts'

const ROOT = join(import.meta.dir, '../../..')
const COUNT = Number(process.env['JUGADORES'] ?? '5')
const SECONDS = Number(process.env['SEGUNDOS'] ?? '20')
const PARAMS = { seed: 33718, size: 2048 } as const
const tmp = mkdtempSync(join(tmpdir(), 'amon-juego-'))
let failed = 0

function check(what: string, ok: boolean, detail: unknown = ''): void {
  if (!ok) failed++
  console.log(`${ok ? 'ok   ' : 'FALLA'} ${what}${ok ? '' : `: ${JSON.stringify(detail)}`}`)
}

function build(): string {
  const out = join(tmp, 'servidor')
  const { exitCode, stderr, stdout } = Bun.spawnSync([join(ROOT, 'blood/scripts/blood.sh'), 'build', 'amon.server.main', '-o', out])
  if (exitCode !== 0) throw new Error(`no compila\n${stdout}${stderr}`)
  return out
}

function freePort(): Promise<number> {
  const { promise, resolve } = Promise.withResolvers<number>()
  const probe = createServer()
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo
    probe.close(() => { resolve(port) })
  })
  return promise
}

/** El llano sin sitio de `blood/server/game/core/flat_tests.blood`: los sitios tienen edificio y ahí no se ven entre todos. */
const FLAT = { x: -257, z: 278 } as const

/** Todos en ronda en el llano, con el equipo de prueba. */
function together(dir: string, tokens: readonly Uint8Array[]): void {
  mkdirSync(dir)
  const world = createWorld(PARAMS)
  const store = new SavedGame(dir, PARAMS, WORLDGEN_VERSION)
  store.save({
    world: { nextId: 1000, worldMs: 0, dayTime: 0.4 }, pieces: [], removedPieces: [], bags: [], removedBags: [], resources: [], removedResources: [],
    players: tokens.map((token, i) => {
      const angle = (i / tokens.length) * Math.PI * 2
      const [x, z] = [FLAT.x + Math.cos(angle) * 10, FLAT.z + Math.sin(angle) * 10]
      return {
        id: i + 1, identity: createHash('sha256').update(token).digest('hex'), name: `Bot ${i + 1}`, x, y: heightAt(world, x, z), z,
        yaw: 0, hp: 100, dead: false, selected: 0, inventory: createStarterInventory('prueba'),
      }
    }),
  })
  store.close()
}

const binary = process.env['SERVIDOR'] ?? build()
// Así saben los bots que el mundo es el de Blood: `tools/mundo.ts`.
process.env['AMON_SERVIDOR'] = binary
const { runBots } = await import('../../../tools/bots/src/run.ts')
const port = await freePort()
const data = join(tmp, 'datos')
const tokens = Array.from({ length: COUNT }, (_, i) => new Uint8Array(32).fill(i + 1))
together(data, tokens)
const server = Bun.spawn(
  [binary, '--port', String(port), '--data', data, '--seed', String(PARAMS.seed), '--size', String(PARAMS.size), '--kit', 'prueba'],
  { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
)
const said = new Response(server.stdout).text()
const complained = new Response(server.stderr).text()
try {
  const url = `http://127.0.0.1:${port}/info`
  let info: Response | null = null
  for (let i = 0; i < 100 && !info; i++) {
    await Bun.sleep(100)
    info = await fetch(url).catch(() => null)
  }
  check('arranca y contesta /info', info?.ok === true)

  const modes = tokens.map((_, i) => modeFor('mixto', i))
  const { total, bots: each, server: steps, process: usage } = await runBots({ url: `ws://127.0.0.1:${port}/ws`, modes, seconds: SECONDS, tokens, pid: server.pid })
  console.log(`     paso ${JSON.stringify(steps)} · proceso ${JSON.stringify(usage)}\n     resultados ${JSON.stringify(total.results)}`)
  console.log(`     ${total.wood} de madera, ${total.pieces} piezas, ${total.deaths} muertes, ${total.respawns} reapariciones, ${total.downBytesPerSec} B/s de bajada`)
  check('entraron todos', total.entered === COUNT, total.entered)
  check('sin cortes', total.disconnections === 0, total.disconnections)
  check('sin correcciones', total.corrections === 0, [total.corrections, total.worstCorrectionM])
  check('se movieron', each.every((b) => b.mode === 'quieto' || b.walkedM > 5), each.map((b) => b.walkedM))
  check('juntaron madera', total.wood > 0, total.wood)
  check('dispararon', (total.results['Fire']?.['Ok'] ?? 0) > 0, total.results)
  check('alguien murió y reapareció', total.deaths > 0 && total.respawns > 0, [total.deaths, total.respawns])
  check('el paso entra en su tiempo', steps !== null && (steps.avgMs ?? 99) < 1.5 && steps.skipped === 0, steps)
  check('sigue en pie', server.exitCode === null, server.exitCode)
  server.stdin.write('stop\n')
  await server.stdin.end()
  check('cierra guardando', (await server.exited) === 0, server.exitCode)
} finally {
  if (server.exitCode === null) server.kill()
  const [out, err] = await Promise.all([said, complained])
  if (failed > 0) console.log(`${out.slice(-2000)}\n${err.slice(-2000)}`)
  else if (err !== '') console.log(err.slice(-2000))
  rmSync(tmp, { recursive: true, force: true })
}
process.exit(failed > 0 ? 1 : 0)

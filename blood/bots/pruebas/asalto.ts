/**
 * Mide las peleas contra los guardias de un sitio: un servidor nuevo por pelea, en un puerto libre.
 *   bun blood/bots/pruebas/asalto.ts                             5 veces uno solo de frente y 5 veces tres en equipo, en el radar
 *   … --sitio quarry --repeticiones 10 --armas smg|rifle|mixto   otro lugar, más veces, otras armas
 *   … --equipo 3 --solos 1                                       cuántos van en cada modo (0 = no correr ese modo)
 *   … --segundos 420 --espera 20 --hora 23:00 --semilla 7        tope por pelea, lo que se le da al puesto para armarse, de noche
 *   … --a-la-vez 3                                               peleas en paralelo; con la máquina cargada, 1
 *   … --json salida.json                                         todos los informes
 * `AMON_SERVIDOR` y `AMON_BOTS`: binarios ya hechos. `AISLADO` compila en una copia aparte.
 */
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '../../..')
const tmp = mkdtempSync(join(tmpdir(), 'amon-asalto-'))
const children = new Set<Bun.Subprocess>()

const option = (name: string, other: string): string => {
  const at = process.argv.indexOf(`--${name}`)
  return at < 0 ? other : process.argv[at + 1] ?? other
}
const site = option('sitio', 'radar_base')
const weapon = option('armas', 'mixto')
const repeats = Number(option('repeticiones', '5'))
const team = Number(option('equipo', '3'))
const alone = Number(option('solos', '1'))
const seconds = Number(option('segundos', '420'))
const wait = Number(option('espera', '20'))
const seed = Number(option('semilla', '7'))
const lanes = Number(option('a-la-vez', '1'))
const hour = option('hora', '')
const json = option('json', '')

function build(entry: string, name: string): string {
  const out = join(tmp, name)
  const { exitCode, stderr, stdout } = Bun.spawnSync([join(ROOT, 'blood/scripts/blood.sh'), 'build', entry, '-o', out])
  if (exitCode !== 0) throw new Error(`no compila ${entry}\n${stdout}${stderr}`)
  return out
}

/** `--fixed 1` les da a los bots estas identidades: el servidor los conoce como administradores. */
const admins = Array.from({ length: 8 }, (_, i) => new Bun.CryptoHasher('sha256').update(new Uint8Array(32).fill(i + 1)).digest('hex'))

interface Raid { site: string; players: number; guards: number; left: number; killed: number; deaths: number; seconds: number; winner: 'equipo' | 'guardias' | 'nadie'; ammo: number }
interface Fight { mode: string; raid: Raid; server: { avgMs: number | null; p95Ms: number | null; maxMs: number | null; skipped: number | null } | null; lateSteps: number }

async function fight(server: string, bots: string, mode: string, count: number, run: number): Promise<Fight> {
  const dir = mkdtempSync(join(tmp, 'partida-'))
  writeFileSync(join(dir, 'server.json'), JSON.stringify({ seed, size: 2048, kit: 'normal', dayLength: 1440, admins }))
  const file = join(dir, 'server.log')
  const log = openSync(file, 'w')
  const child = Bun.spawn([server, '--port', '0', '--data', dir], { cwd: ROOT, env: { ...process.env, AMON_NO_CLIENT: '1' }, stdin: 'pipe', stdout: log, stderr: log })
  closeSync(log)
  children.add(child)
  try {
    let port = ''
    for (let tries = 0; tries < 400 && port === ''; tries++) {
      if (child.exitCode !== null) break
      port = /http:\/\/localhost:(\d+)/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
      if (port === '') await Bun.sleep(50)
    }
    if (port === '') throw new Error(`el servidor no arrancó:\n${readFileSync(file, 'utf8')}`)
    if (hour !== '') child.stdin.write(`time ${hour}\n`)
    const report = join(dir, 'informe.json')
    const player = Bun.spawn([bots, '--url', `ws://127.0.0.1:${port}/ws`, '--count', String(count), '--mode', mode, '--seconds', String(seconds + wait + 30), '--fixed', '1',
      '--site', site, '--weapon', weapon, '--wait', String(wait), '--seed', String(run + 1), '--pid', String(child.pid), '--json', report], { cwd: ROOT, stdout: 'pipe', stderr: 'inherit' })
    children.add(player)
    const text = await new Response(player.stdout).text()
    await player.exited
    children.delete(player)
    const got = JSON.parse(readFileSync(report, 'utf8')) as { raid?: Raid; server: Fight['server']; total: { lateSteps: number } }
    if (!got.raid) throw new Error(`el informe no trae el asalto:\n${text}`)
    return { mode, raid: got.raid, server: got.server, lateSteps: got.total.lateSteps }
  } finally {
    child.kill()
    await child.exited
    children.delete(child)
  }
}

const cell = (value: unknown, width: number): string => String(value).padEnd(width)
function table(title: string, fights: Fight[]): void {
  console.log(`\n${title}`)
  console.log(['pelea', 'ganó', 'guardias', 'caídos', 'muertes', 'segundos', 'balas', 'paso p95', 'paso máx'].map((c) => cell(c, 10)).join(''))
  fights.forEach(({ raid, server }, i) => {
    console.log([i + 1, raid.winner, raid.guards, raid.killed, raid.deaths, raid.seconds, raid.ammo, server?.p95Ms ?? '–', server?.maxMs ?? '–'].map((c) => cell(c, 10)).join(''))
  })
  const mean = (of: (f: Fight) => number): string => (fights.reduce((sum, f) => sum + of(f), 0) / fights.length).toFixed(1)
  const won = fights.filter((f) => f.raid.winner === 'equipo').length
  const lost = fights.filter((f) => f.raid.winner === 'guardias').length
  console.log(`gana el equipo ${won} de ${fights.length}, los guardias ${lost} · caídos ${mean((f) => f.raid.killed)} · muertes ${mean((f) => f.raid.deaths)} · ${mean((f) => f.raid.seconds)} s`)
  if (fights.some((f) => f.lateSteps > 30)) console.log('Ojo: los bots llegaron tarde a varios pasos; la máquina no da abasto y el resultado los perjudica.')
}

try {
  mkdirSync(tmp, { recursive: true })
  const server = process.env['AMON_SERVIDOR'] ?? build('amon.server.main', 'amon-server')
  const bots = process.env['AMON_BOTS'] ?? build('amon.bots.main', 'amon-bots')
  const all: Fight[] = []
  for (const [mode, count, title] of [['radar-solo', alone, `${alone} de frente`], ['radar-grupo', team, `${team} en equipo`]] as const) {
    if (count === 0) continue
    const fights: Fight[] = []
    let next = 0
    await Promise.all(Array.from({ length: Math.min(lanes, repeats) }, async () => {
      while (next < repeats) {
        const run = next++
        fights[run] = await fight(server, bots, mode, count, run)
      }
    }))
    table(`${site}: ${title}, ${weapon}`, fights)
    all.push(...fights)
  }
  if (json !== '') writeFileSync(json, `${JSON.stringify(all, null, 2)}\n`)
} finally {
  for (const child of children) child.kill()
  rmSync(tmp, { recursive: true, force: true })
}

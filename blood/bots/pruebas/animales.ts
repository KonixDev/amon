/**
 * Cuánto cuesta el servidor con animales y guardias despiertos: 20 jugadores simulados de verdad (red incluida), 60
 * animales a su alrededor, y el p95 del paso que informa el propio servidor. Los jugadores van repartidos entre los sitios
 * con guardias y no mueren, así los puestos no se vuelven a dormir. Tarda alrededor de un minuto.
 *
 *   bun blood/bots/pruebas/animales.ts --servidor <binario> --bots <binario> [--animales 60] [--jugadores 20] [--segundos 40] [--sin] [--sin-guardias]
 *
 * `--sin` corre lo mismo sin poner animales a mano y `--sin-guardias`, con los puestos vacíos, para comparar. Sale con 1 si el p95 pasa los 8 ms del contrato.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const LIMIT_MS = 8
const option = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(`--${name}`)
  return at < 0 ? fallback : (process.argv[at + 1] ?? fallback)
}
const server = option('servidor', '')
const bots = option('bots', '')
if (!server || !bots) throw new Error('Faltan --servidor y --bots (blood/scripts/blood.sh build amon.server.main|amon.bots.main -o …)')
const players = Number(option('jugadores', '20'))
const animals = Number(option('animales', '60'))
const seconds = Number(option('segundos', '40'))
const bare = process.argv.includes('--sin')
const guarded = !process.argv.includes('--sin-guardias')
/** De los que más guardias tienen a los que menos. */
const POSTS = ['radar_base', 'meat_plant', 'quarry', 'rail_station', 'checkpoint'] as const

const dir = mkdtempSync(join(tmpdir(), 'amon-animales-'))
const game = Bun.spawn([resolve(server), '--port', '0', '--data', dir, '--kit', 'prueba', '--seed', '7', '--size', '4096', ...(guarded ? [] : ['--guards', 'false'])], {
  env: { ...process.env, AMON_NO_CLIENT: '1' }, stdin: 'pipe', stdout: 'pipe', stderr: 'inherit',
})
const lines: string[] = []
void (async () => {
  let rest = ''
  for await (const chunk of game.stdout.pipeThrough(new TextDecoderStream())) {
    const parts = (rest + chunk).split('\n')
    rest = parts.pop() ?? ''
    lines.push(...parts)
  }
})()
const say = (line: string): void => { game.stdin.write(`${line}\n`); void game.stdin.flush() }
const until = async (what: string, find: () => string | undefined): Promise<string> => {
  for (let i = 0; i < 200; i++) {
    const got = find()
    if (got) return got
    await Bun.sleep(100)
  }
  throw new Error(`No llegó: ${what}\n${lines.join('\n')}`)
}

/** `ps` da `[[dd-]hh:]mm:ss.cc`. */
function cpuSeconds(): number {
  const text = Bun.spawnSync(['ps', '-o', 'time=', '-p', String(game.pid)]).stdout.toString().trim()
  return text.split(/[-:]/).reduce((total, part) => total * 60 + Number(part), 0)
}

interface Info { step: { avgMs: number; p95Ms: number; maxMs: number; skipped: number }; players: number }
let failed = false
try {
  const port = await until('el puerto', () => lines.map((l) => /http:\/\/localhost:(\d+)/.exec(l)?.[1]).find(Boolean))
  const info = async (): Promise<Info> => (await (await fetch(`http://127.0.0.1:${port}/info`)).json()) as Info
  const crew = Bun.spawn([resolve(bots), '--url', `ws://127.0.0.1:${port}/ws`, '--count', String(players), '--seconds', String(seconds + 50), '--mode', 'mixto'], { stdout: 'pipe', stderr: 'inherit' })
  await Bun.sleep(5000)
  // De noche, que es cuando más piensan los lobos; y repartidos entre varios jugadores.
  say('time 23')
  say('players')
  const ids = [...(await until('la lista de jugadores', () => lines.find((l) => /#\d+ /.test(l) && l.includes(', ')))).matchAll(/#(\d+) /g)].map((m) => m[1])
  // El que cae reaparece en la playa, y su puesto se duerme: se los hace invencibles y se reparten entre los puestos.
  ids.forEach((id, i) => {
    say(`god #${id}`)
    say(`tp #${id} ${POSTS[i % POSTS.length]} ${40 + 6 * Math.floor(i / POSTS.length)}`)
  })
  await Bun.sleep(1500)
  if (!bare) {
    const kinds = ['lobo', 'jabali', 'ciervo', 'lobo', 'oso', 'cierva']
    const each = 6
    for (let n = 0; n * each < animals; n++) say(`animal ${kinds[n % kinds.length]} ${Math.min(each, animals - n * each)} #${ids[(n * 2) % ids.length]}`)
  }
  await Bun.sleep(1000)
  // Los puestos se llenan recién cuando su sector está cargado: se espera a que estén en pie.
  for (let k = 0; guarded && k < 40; k++) {
    const seen = lines.length
    say('guards')
    const report = await until('la cuenta de guardias', () => lines.slice(seen).find((l) => l.includes('Guardias:')))
    if (Number(/(\d+) despiertos/.exec(report)?.[1] ?? 0) >= 20) break
    await Bun.sleep(1000)
  }
  // El tiempo de procesador no depende de qué más corra en la máquina; el p95, sí.
  const before = cpuSeconds()
  const from = performance.now()
  const awake: number[] = [], beasts: number[] = []
  for (let k = 0; k < 8; k++) {
    await Bun.sleep(((seconds - 1) * 1000) / 8)
    const seen = lines.length
    say('guards')
    say('animals')
    const report = guarded ? await until('la cuenta de guardias', () => lines.slice(seen).find((l) => l.includes('Guardias:'))) : ''
    const herd = await until('la cuenta de animales', () => lines.slice(seen).find((l) => l.includes('Animales:')))
    beasts.push(Number(/(\d+) despiertos/.exec(herd)?.[1] ?? 0))
    awake.push(Number(/(\d+) despiertos/.exec(report)?.[1] ?? 0))
  }
  const perStep = ((cpuSeconds() - before) * 1000) / (((performance.now() - from) / 1000) * 30)
  const { step } = await info()
  for (const line of lines.filter((l) => l.includes('Aparecieron'))) console.log(line)
  if (guarded) console.log(`Guardias despiertos a lo largo de la prueba: ${awake.join(', ')}`)
  console.log(`Animales despiertos a lo largo de la prueba: ${beasts.join(', ')}`)
  console.log(`Paso del servidor con ${players} jugadores y ${bare ? 'solo la población normal' : `${animals} animales puestos`}: promedio ${step.avgMs} ms, p95 ${step.p95Ms} ms, máximo ${step.maxMs} ms, perdidos ${step.skipped}`)
  console.log(`Procesador por paso (red incluida): ${perStep.toFixed(2)} ms · carga de la máquina: ${loadavg()[0]!.toFixed(1)}`)
  const asleep = guarded && Math.min(...awake) < 15
  if (asleep) console.log('FALLA: hubo menos de 15 guardias despiertos; así no se mide nada')
  const few = !bare && Math.min(...beasts) < animals * 0.8
  if (few) console.log(`FALLA: hubo menos de ${animals * 0.8} animales despiertos`)
  failed = asleep || few || step.p95Ms > LIMIT_MS
  console.log(step.p95Ms > LIMIT_MS ? `FALLA: el p95 pasa los ${LIMIT_MS} ms` : `ok: p95 bajo ${LIMIT_MS} ms`)
  crew.kill()
  await crew.exited
} finally {
  game.kill()
  await game.exited
  rmSync(dir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)

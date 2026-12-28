/**
 * La prueba de rendimiento, para comparar versiones: vuela la misma ruta varias veces, alternando, y dice qué cambió de verdad y qué es ruido.
 * Qué mide y por qué se repite igual está en `blood/world/bench.blood`; la ruta, en `bench_route.blood`.
 *
 *   bun blood/scripts/benchmark.ts                                                    # una vuelta de blood/dist/client, unos dos minutos
 *   bun blood/scripts/benchmark.ts antes=/tmp/antes ahora=blood/dist/client           # cuatro vueltas de cada una, un cuarto de hora
 *   bun blood/scripts/benchmark.ts --ver antes,ahora                                  # lo ya medido, que queda en --salida
 *
 *   --tramos bosque,noche   solo esos: para iterar un cambio en segundos          --vueltas 4
 *   --calidad high          low, medium, high o ultra                             --pantalla 1920x1080
 *   --ajustes 2:0,4:0       opciones cambiadas sobre la calidad, por número (`Opt` en `ui/options.blood`): cuánto cuesta cada efecto
 *   --salida /tmp/amon-benchmark   los `.json`, con cada cuadro, y `informe.html`
 *   --red [puerto]          no abre Chrome acá: espera a que otra máquina de la red abra el enlace, y ahí corre sola
 *   --fotos <carpeta>       en vez de medir, tres capturas de cada tramo, siempre del mismo momento
 *   --tapada                con la pantalla de la otra máquina apagada el navegador da la ventana por tapada: que cargue y valga
 *                           igual. Los tramos no esperan al monitor (en la GTX 1080 Ti dieron lo mismo de las dos formas)
 *   --espera 20             segundos sin hacer nada antes de cada vuelta, si la máquina se calienta
 *
 * En una Mac la placa no dice cuánto trabajó: ahí mandan los ms por cuadro, que son del más lento de los dos.
 */
import { mkdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { staticPath } from '../../server/src/http.ts'
import { Turns, compare, join as joined, legNames, median, mismatch, passFrom, plan, spread, useful, values } from './benchmark_cuentas.ts'
import type { Bench, Change, Pass, Result } from './benchmark_cuentas.ts'
import { report } from './benchmark_informe.ts'

const args = process.argv.slice(2)
const has = (name: string): boolean => args.includes(`--${name}`)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  const value = at < 0 ? undefined : args[at + 1]
  return value === undefined || value.startsWith('--') ? fallback : value
}
const out = resolve(option('salida', '/tmp/amon-benchmark'))
mkdirSync(out, { recursive: true })

const one = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',')
const percent = (part: number): string => `${part >= 0 ? '+' : '−'}${one(Math.abs(part) * 100)} %`
const WORDS = { mejor: 'MEJOR', peor: 'PEOR', igual: 'igual', '?': 'faltan vueltas', aparte: '' } as const
/** `(±x)` = lo mínimo que se distingue del ruido con estas vueltas. */
const said = (c: Change): string => `${percent(c.part)} (±${one(c.least * 100)}) ${WORDS[c.verdict]}`

function showOne(result: Result): void {
  const good = useful(result)
  const first = good[0]?.bench ?? result.passes[0]?.bench
  if (!first) return
  console.log(`\n${result.name} · ${first.card} · calidad ${first.quality} · ${first.width}×${first.height}${first.drawnWidth === first.width ? '' : ` (se dibuja a ${first.drawnWidth}×${first.drawnHeight})`} · ${good.length} de ${result.passes.length} vueltas sirven`)
  if (good.length === 0) return
  const scores = good.map(({ bench }) => bench.score)
  console.log(`puntaje ${one(median(scores), 0)}${scores.length > 1 ? ` (entre vueltas ±${one(spread(scores) * 50)} %)` : ''} · 1 % más lento: ${one(median(good.map(({ bench }) => bench.low1)), 0)} cuadros por segundo`)
  console.log(`${'tramo'.padEnd(10)} ${['fps', 'ms', '±%', 'p95', 'p99', 'peor', 'tirones', 'proc', 'placa', 'dibujos', 'M triáng', 'en cola'].map((t) => t.padStart(9)).join('')}`)
  for (const leg of legNames(result)) {
    const at = (of: Parameters<typeof values>[2]): number => median(values(result, leg, of))
    const gpu = at((r) => r.gpu)
    const cells = [one(at((r) => r.fps)), one(at((r) => r.ms), 2), one(spread(values(result, leg, (r) => r.ms)) * 50), one(at((r) => r.p95)), one(at((r) => r.p99)), one(at((r) => r.worst)), one(at((r) => r.hitches), 0),
      one(at((r) => r.cpu), 2), Number.isNaN(gpu) ? '—' : one(gpu, 2), one(at((r) => r.calls), 0), one(at((r) => r.triangles) / 1e6, 2), one(at((r) => r.pending), 0)]
    console.log(`${leg.padEnd(10)} ${cells.map((t) => t.padStart(9)).join('')}`)
  }
}

async function finish(results: readonly Result[]): Promise<void> {
  for (const r of results) showOne(r)
  const [a, b] = results
  if (a && b) {
    const why = mismatch(a, b)
    if (why) console.log(`\nNo se pueden comparar: ${why}`)
    else {
      const c = compare(a, b)
      if (!c.together) console.log('\nNo se volaron en la misma corrida: la máquina puede haber estado más lenta un día que otro, así que van los números sin veredicto. Para saberlo, medir las dos juntas.')
      if (c.resized) console.log(`\nOjo, no dibujan lo mismo: por dentro van a otra resolución (${c.resized}).`)
      console.log(`\n${a.name} → ${b.name}: puntaje ${one(c.score.before, 0)} → ${one(c.score.after, 0)} (${said(c.score)}) · 1 % más lento ${said(c.low1)}`)
      console.log(`${'tramo'.padEnd(10)} ${'ms por cuadro'.padEnd(42)} ${'p99'.padEnd(26)} ${'procesador'.padEnd(26)} placa`)
      for (const l of c.legs) {
        console.log(`${l.leg.padEnd(10)} ${`${one(l.ms.before, 2)} → ${one(l.ms.after, 2)}  ${said(l.ms)}`.padEnd(42)} ${said(l.p99).padEnd(26)} ${said(l.cpu).padEnd(26)} ${l.gpu ? said(l.gpu) : '—'}`)
        // La cámara es la misma: si cambió lo que se dibuja, además de más rápido puede verse distinto.
        if (Math.abs(l.triangles) > 0.02 || Math.abs(l.calls) > 0.02) console.log(`${' '.repeat(11)}ojo, no dibuja lo mismo: triángulos ${percent(l.triangles)}, dibujos ${percent(l.calls)}`)
      }
    }
  }
  const page = join(out, 'informe.html')
  await Bun.write(page, report(results))
  console.log(`\n${page}`)
}

if (has('ver')) {
  const names = option('ver', 'ahora').split(',')
  await finish(await Promise.all(names.map(async (name) => await Bun.file(name.endsWith('.json') ? resolve(name) : join(out, `${name}.json`)).json() as Result)))
  process.exit(0)
}

const versions = new Map(args.filter((a) => /^[\w-]+=/.test(a)).map((a) => [a.slice(0, a.indexOf('=')), resolve(a.slice(a.indexOf('=') + 1))]))
if (versions.size === 0) versions.set('ahora', join(import.meta.dir, '../dist/client'))
for (const [name, folder] of versions) if (!await Bun.file(join(folder, 'client.wasm')).exists()) throw new Error(`${name}: en ${folder} no hay un cliente armado (bun blood/scripts/build.ts)`)
const passes = Math.max(1, Math.floor(Number(option('vueltas', versions.size > 1 ? '4' : '1')) || 1))
/** De esta corrida: ver `Pass.session`. */
const session = crypto.randomUUID()
const pause = Math.min(Math.max(Number(option('espera', '0')) || 0, 0), 600) * 1000
const network = has('red')

const LEGS = [...(await Bun.file(join(import.meta.dir, '../world/bench_route.blood')).text()).matchAll(/Leg \{ name: "(\w+)"/g)].map((m) => m[1]!)
const asked = option('tramos', '').split(',').filter(Boolean)
const unknown = asked.filter((name) => !LEGS.includes(name))
if (unknown.length > 0) throw new Error(`no hay tramo ${unknown.join(', ')}. Hay: ${LEGS.join(', ')}`)
/** Sin codificar: el juego lee la dirección tal cual. */
function plain(name: string, value: string, shape: RegExp): string {
  if (!shape.test(value)) throw new Error(`--${name}: no se entiende «${value}»`)
  return `&${name}=${value}`
}
const legs = asked.length > 0 ? LEGS.filter((name) => asked.includes(name)) : LEGS
const query = ['benchmark=1', plain('calidad', option('calidad', 'high'), /^(?:low|medium|high|ultra)$/), plain('pantalla', option('pantalla', '1920x1080'), /^\d+x\d+$/), has('ajustes') ? plain('ajustes', option('ajustes', ''), /^\d+:[\d.]+(?:,\d+:[\d.]+)*$/) : ''].join('')

const shots = has('fotos')
const turn = new Turns(plan([...versions.keys()], legs, passes))
/** Los bloques de la vuelta en curso, por versión. */
const parts = new Map<string, Pass[]>()
const results = new Map([...versions.keys()].map((name): [string, Result] => [name, { name, passes: [] }]))
const { promise: finished, resolve: allDone, reject: broken } = Promise.withResolvers<undefined>()

/** Corre en la página, al lado del juego: no le pregunta nada mientras vuela, solo mira si ya está la hoja de resultados o si algo falló. */
const WATCH = `<script>(async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  const send = async (body) => {
    // Si se corta la red, insiste dos minutos.
    for (let i = 0; i < 24; i++) {
      try { return await fetch('/__salida/' + new URLSearchParams(location.search).get('turno'), { method: 'POST', body: JSON.stringify(body) }) } catch { await wait(5000) }
    }
    return { ok: false }
  }
  const began = performance.now()
  while (!document.querySelector('.bench-sheet')) {
    await wait(500)
    const broken = document.querySelector('.death') ?? document.querySelector('p.bench-label')
    const waited = performance.now() - began
    if (broken) return send({ error: broken.innerText })
    if (window.__amon && !window.__amon.bench) return send({ error: 'este cliente es de antes de que existiera la prueba de rendimiento' })
    if (waited > ${15 * 60_000}) return send({ error: 'no terminó en quince minutos: ' + document.body.innerText.slice(0, 200) })
  }
  const bench = window.__amon.bench()
  const answer = await send({ bench, agent: navigator.userAgent, at: new Date().toISOString(), frames: bench.runs.map((_, i) => window.__amon.frames(i)) })
  if (answer.ok) location.href = '/'
})()</script>`

/** Va antes que el juego. Con la ventana tapada el navegador frena `requestAnimationFrame` y la carga no termina: acá los cuadros salen solos. */
const AWAKE = has('tapada') ? `<script>
Object.defineProperty(document, 'hidden', { get: () => false })
{
  const channel = new MessageChannel()
  let waiting = []
  let due = 0
  channel.port1.onmessage = () => {
    if (performance.now() < due) return channel.port2.postMessage(0)
    due = performance.now() + 8
    const now = waiting
    waiting = []
    for (const run of now) run(performance.now())
  }
  window.requestAnimationFrame = (run) => { if (waiting.push(run) === 1) channel.port2.postMessage(0); return 0 }
}
</script>` : ''

const LARGEST = 64 * 1024 * 1024
const page = (text: string): Response => new Response(`<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>AMON</title><body style="font:20px system-ui;background:#111;color:#eee;padding:3em">${text}`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })

/** Una vuelta que llega. El turno se reserva antes de leerla: dos envíos a la vez no cuentan dos veces. */
async function receive(request: Request, code: string): Promise<Response> {
  const stint = turn.take(code)
  const result = stint ? results.get(stint.name) : undefined
  if (!stint || !result) return new Response('no se esperaba', { status: 409 })
  const sent: unknown = await request.json().catch(() => null)
  const pass = passFrom(sent)
  const { name } = stint
  // Tienen que ser los tramos que se pidieron, en ese orden.
  if (!pass || pass.bench.runs.map((r) => r.leg).join() !== stint.legs.join()) {
    // Con el código bueno, es la página de verdad la que no anduvo: seguir esperando no lo arregla.
    const said = typeof sent === 'object' && sent !== null && 'error' in sent ? String(sent.error).slice(0, 500) : pass ? `voló ${pass.bench.runs.map((r) => r.leg).join(', ')} y se le pidió ${stint.legs.join(', ')}: su ruta es otra` : 'lo que mandó no se entiende: puede ser un cliente armado con otra versión de la prueba'
    broken(new Error(`${name}: ${said}`))
    return new Response('no se entiende', { status: 400 })
  }
  const blocks = [...parts.get(name) ?? [], pass]
  parts.set(name, blocks)
  if (blocks.flatMap(({ bench }) => bench.runs).length === legs.length) {
    result.passes.push({ ...joined(blocks), session })
    parts.delete(name)
    await Bun.write(join(out, `${name}.json`), JSON.stringify(result))
  }
  turn.finish()
  const { bench } = pass
  console.log(`${turn.done}/${turn.count} · vuelta ${stint.round + 1} · ${name} · ${stint.legs.length === LEGS.length ? 'todos' : stint.legs.join(', ')}: puntaje ${bench.score} · 1 % más lento ${one(bench.low1, 0)}${bench.late ? ' · NO SIRVE: arrancó sin terminar de cargar' : ''}${bench.hidden ? ' · NO SIRVE: la ventana estuvo tapada' : ''}`)
  if (!turn.next) setTimeout(() => { allDone(undefined) }, 300)
  return new Response('ok')
}

const server = Bun.serve({
  port: network ? Number(option('red', '28960')) : 0, hostname: network ? '0.0.0.0' : '127.0.0.1', maxRequestBodySize: LARGEST, idleTimeout: 120,
  async fetch(request) {
    const url = new URL(request.url)
    const code = /^\/__salida\/([\w-]+)$/.exec(url.pathname)?.[1]
    if (code !== undefined && request.method === 'POST') return receive(request, code)
    if (url.pathname === '/') {
      const { next } = turn
      if (!next) return page('Listo: ya se puede cerrar. Los resultados están en la otra máquina.')
      const target = `/${next.item.name}/?${query}&tramos=${next.item.legs.join()}&turno=${next.code}`
      return pause > 0 && turn.done > 0 ? page(`Descansando antes de la próxima…<script>setTimeout(() => { location.href = ${JSON.stringify(target)} }, ${pause})</script>`) : Response.redirect(target, 302)
    }
    const [, name = '', rest = ''] = /^\/([\w-]+)(\/.*)$/.exec(url.pathname) ?? []
    const folder = versions.get(name)
    const path = folder ? staticPath(folder, rest) : null
    const file = path === null ? null : Bun.file(path)
    if (!file || !await file.exists()) return new Response('No existe', { status: 404 })
    if (rest !== '/') return new Response(file, { headers: { 'cache-control': 'no-cache' } })
    return new Response((await file.text()).replace('<div id="app">', () => `${AWAKE}<div id="app">`).replace('</body>', () => `${shots ? '' : WATCH}</body>`), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
  },
})

if (network) {
  const here = Object.values(networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address ?? 'localhost'
  console.log(`En la otra máquina, abrir y dejar a la vista: http://${here}:${server.port}/`)
  await finished
} else {
  const flags = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows']
  if (process.platform === 'darwin') flags.push('--use-angle=metal')
  const browser = await chromium.launch({ channel: 'chrome', args: flags })
  try {
    const tab = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
    tab.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(`  [${m.type()}] ${m.text().slice(0, 1500)}`) })
    tab.on('pageerror', (e) => { broken(e) })
    tab.on('crash', () => { broken(new Error('se cerró la página')) })
    if (shots) await photograph(tab, resolve(option('fotos', '/tmp/amon-benchmark/fotos')), `http://127.0.0.1:${server.port}`)
    else {
      await tab.goto(`http://127.0.0.1:${server.port}/`)
      await finished
    }
  } finally {
    await browser.close()
  }
}
await server.stop(true)
if (!shots) await finish([...results.values()])
process.exit(0)

async function photograph(tab: import('playwright').Page, folder: string, origin: string): Promise<void> {
  interface Handle { bench(): (Bench & { legs: { name: string; lasts: number }[]; leg: string }) | null; show(leg: number, seconds: number): void; rest(): boolean }
  type Host = { __amon?: Handle }
  mkdirSync(folder, { recursive: true })
  // El cartel no sale en la foto.
  for (const name of versions.keys()) {
    await tab.goto(`${origin}/${name}/?${query}&tramos=${legs.join()}`)
    await tab.waitForFunction(() => ((window as unknown as Host).__amon?.bench()?.load?.playable ?? null) !== null, undefined, { timeout: 90_000 })
    const flown = await tab.evaluate(() => (window as unknown as Required<Host>).__amon.bench()!.legs)
    for (const [i, leg] of flown.entries()) for (const [k, part] of [0.1, 0.5, 0.9].entries()) {
      await tab.evaluate(([at, t]) => { (window as unknown as Required<Host>).__amon.show(at!, t!) }, [i, leg.lasts * part])
      await tab.waitForTimeout(150)
      await tab.waitForFunction(() => (window as unknown as Required<Host>).__amon.rest(), undefined, { timeout: 30_000, polling: 100 }).catch(() => { console.log(`  ${leg.name}: sin terminar de cargar`) })
      await tab.waitForTimeout(300)
      await tab.screenshot({ path: join(folder, `${name}-${String(i + 1).padStart(2, '0')}-${leg.name}-${k + 1}.jpg`), type: 'jpeg', quality: 88 })
    }
    console.log(`${name}: ${flown.length * 3} capturas en ${folder}`)
  }
}

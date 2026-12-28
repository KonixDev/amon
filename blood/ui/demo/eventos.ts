/**
 * Los tres eventos en dos Chrome de verdad contra un servidor Blood, con el reloj de las esperas apurado: el avión y la caja,
 * la señal de humo con un reinicio del servidor en el medio, y la caja con traba con sus dos oleadas de guardias (Ana, invencible).
 * Deja capturas de cada cosa.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/eventos.ts <carpeta> [avion,senal,caja]
 *
 * Cada parte es una partida aparte y corren de a una. Ana está al lado de lo que pasa; Beto mira de lejos.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createWorld, findSpawn, forestAt, generateSector, heightAt, sitesOf } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, look, lookAt, openChrome, scenario, select, stateOf, submitEntry, use, waitForGame, walkTo } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-eventos')
const parts = (process.argv[3] ?? 'avion,senal,caja').split(',')
mkdirSync(folder, { recursive: true })
const SEED = 7, SIZE = 4096
/** Las esperas, tantas veces más rápido. El avión y la caída van a su ritmo. */
const SPEED = 20
const PLANE = 6, CHUTE = 7, COMING = 1, COUNTING = 4
const LOCKED_CRATE = 76, SUPPLY_DROP = 77, SMOKE = 78, SIGNAL = 56

interface Events {
  flights: { kind: number; x: number; y: number; z: number; t: number }[]
  marks: { kind: number; phase: number; x: number; z: number; left: number }[]
  pieces: { id: number; piece: number; state: number; x: number; y: number; z: number }[]
  news: boolean
}
const eventsOf = (page: Page): Promise<Events> => page.evaluate(() => (window as unknown as { __amon: { events: () => Events } }).__amon.events())
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
const newsOf = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('.events .news')?.textContent ?? '')
const barOf = (page: Page): Promise<string> => page.evaluate(() => [...document.querySelectorAll('.events .event')].map((e) => e.textContent).join(' | '))
interface Guard { id: number; x: number; y: number; z: number; rank: number }
const HEAVY = 3
const guardsOf = async (page: Page): Promise<Guard[]> => ((await stateOf(page)).players as unknown as Guard[]).filter((p) => p.rank > 0)
const chatOf = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('.chat')?.textContent ?? '')
const press = async (page: Page, key: string): Promise<void> => { await page.keyboard.press(key); await page.waitForTimeout(250) }

const world = createWorld({ seed: SEED, size: SIZE })
const h = (x: number, z: number): number => heightAt(world, x, z)
const beach = findSpawn(world, 3)
/** El claro más grande a menos de 130 m de una playa: sin un árbol que tape el cielo. */
let ana = { x: beach.x, z: beach.z, clear: 0 }
{
  const props: [number, number][] = []
  const at = (v: number): number => Math.floor((v + SIZE / 2) / 64)
  for (let sx = at(beach.x) - 3; sx <= at(beach.x) + 3; sx++) for (let sz = at(beach.z) - 3; sz <= at(beach.z) + 3; sz++) {
    if (sx < 0 || sz < 0 || sx >= SIZE / 64 || sz >= SIZE / 64) continue
    const p = generateSector(world, sx, sz).props
    for (let i = 0; i < p.count; i++) props.push([p.x[i]!, p.z[i]!])
  }
  for (let x = beach.x - 130; x <= beach.x + 130; x += 10) for (let z = beach.z - 130; z <= beach.z + 130; z += 10) {
    if (h(x, z) < 2.5 || sitesOf(world).some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 40)) continue
    const clear = Math.min(...props.map(([px, pz]) => Math.hypot(px - x, pz - z)))
    if (clear > ana.clear) ana = { x, z, clear }
  }
}
/** Un claro alto entre 350 y 600 m, sin árboles hacia Ana: de ahí se ve todo. */
let beto = { x: ana.x + 400, z: ana.z, score: -99 }
for (let a = 0; a < 64; a++) for (let r = 350; r <= 600; r += 50) {
  const [ux, uz] = [Math.cos(a / 64 * Math.PI * 2), Math.sin(a / 64 * Math.PI * 2)]
  const [x, z] = [ana.x + ux * r, ana.z + uz * r]
  if (Math.abs(x) > 1900 || Math.abs(z) > 1900 || h(x, z) < 2) continue
  let trees = 0
  for (let d = 0; d <= 80; d += 10) trees += forestAt(world, x - ux * d, z - uz * d, h(x - ux * d, z - uz * d))
  const score = Math.min(h(x, z), 60) / 20 - trees * 3
  if (score > beto.score) beto = { x, z, score }
}
const stand = (p: { x: number; z: number }, yaw = 0) => ({ x: p.x, y: h(p.x, p.z) + 0.3, z: p.z, yaw })

async function party(server: InstanceType<typeof TestServer>, spots: { x: number; y: number; z: number; yaw: number }[]): Promise<Page[]> {
  server.seedPlayers([{ name: 'Ana', at: spots[0]! }, { name: 'Beto', at: spots[1]! }])
  writeFileSync(join(server.dir, 'server.json'), JSON.stringify({ seed: SEED, size: SIZE, eventSpeed: SPEED, events: false, guards: false }))
  await server.start()
  return openBoth(server)
}
const openBoth = (server: InstanceType<typeof TestServer>): Promise<Page[]> => Promise.all(['Ana', 'Beto'].map(async (name, i) => {
  const page = await openChrome(name, `localhost:${server.port}`, i + 1, { width: 1440, height: 900 })
  await enter(page, server, name)
  return page
}))
async function enter(page: Page, server: InstanceType<typeof TestServer>, name: string): Promise<void> {
  await page.goto(`http://localhost:${server.port}/?prueba=1&calidad=medium`)
  await page.waitForSelector('.entry')
  await submitEntry(page, name)
  await waitForGame(page, name, 60_000)
}
/** Sigue con la mirada algo del cielo. */
async function watch(page: Page, kind: number, up = 0): Promise<void> {
  const f = (await eventsOf(page)).flights.find((v) => v.kind === kind)
  if (f) await lookAt(page, f.x, f.y + up, f.z)
}
const crateOf = async (page: Page, piece: number) => (await eventsOf(page)).pieces.find((p) => p.piece === piece)
/** Se para al lado y la mira. */
async function goTo(page: Page, crate: { x: number; y: number; z: number }): Promise<number> {
  const away = await walkTo(page, crate.x, crate.z, 2.3, 40_000)
  await lookAt(page, crate.x, crate.y + 0.6, crate.z)
  await page.waitForTimeout(300)
  return away
}
async function lootOne(page: Page, who: string): Promise<void> {
  await page.keyboard.press('KeyE')
  await eventually(`${who} la abre`, () => stateOf(page), (s) => s.panel === 'inventory', 4000, (s) => s.panel)
  await page.waitForTimeout(400)
  await shot(page, `${who}-botin`)
  await page.keyboard.press('Tab')
}

async function plane(server: InstanceType<typeof TestServer>): Promise<void> {
  const [a, b] = await party(server, [stand(ana, beach.yaw), stand(beto)]) as [Page, Page]
  server.command('event drop Ana')
  for (const [page, who] of [[a, 'Ana'], [b, 'Beto']] as const) {
    await eventually(`${who} ve venir el avión`, () => eventsOf(page), (e) => e.flights.some((f) => f.kind === PLANE) && e.marks[0]?.phase === COMING, 15_000)
    // Al lado de alguien no se avisa cuál es el lugar: solo la zona.
    check(`${who} se entera de la zona`, /avión/.test(await newsOf(page)), await newsOf(page))
  }
  const far = await eventually('el avión llega cerca', () => eventsOf(a), (e) => { const f = e.flights.find((v) => v.kind === PLANE); return !f || Math.hypot(f.x - ana.x, f.z - ana.z) < 420 }, 60_000)
  check('sigue en vuelo', far.flights.length > 0)
  await watch(a, PLANE)
  await a.waitForTimeout(250)
  await watch(a, PLANE)
  await shot(a, '1-avion')
  await press(a, 'KeyG')
  await a.waitForTimeout(800)
  await shot(a, '2-mapa')
  await press(a, 'KeyG')
  await eventually('cae el paracaídas', () => eventsOf(a), (e) => e.flights.some((f) => f.kind === CHUTE), 40_000)
  await a.waitForTimeout(2500)
  await watch(a, CHUTE, 4)
  await a.waitForTimeout(200)
  await shot(a, '3-paracaidas-arriba')
  await eventually('Beto también lo ve, a medio kilómetro', () => eventsOf(b), (e) => e.flights.some((f) => f.kind === CHUTE && f.t > 0.35), 40_000)
  await watch(b, CHUTE, 4)
  await b.waitForTimeout(300)
  await shot(b, '4-paracaidas-de-lejos')
  await eventually('está por llegar', () => eventsOf(a), (e) => (e.flights.find((f) => f.kind === CHUTE)?.t ?? 1) > 0.9, 60_000)
  await watch(a, CHUTE, 5)
  await a.waitForTimeout(150)
  await shot(a, '5-paracaidas-abajo')
  await eventually('la caja queda en el suelo, trabada', () => crateOf(a, SUPPLY_DROP), (c) => c?.state === 12, 20_000)
  const crate = (await crateOf(a, SUPPLY_DROP))!
  await lookAt(a, crate.x, crate.y + 2, crate.z)
  await a.waitForTimeout(700)
  await shot(a, '6-tela-cayendo')
  const away = await goTo(a, crate)
  await shot(a, '7-caja')
  check('Ana llegó caminando', away < 3, away)
  await eventually('se destraba sola', () => crateOf(a, SUPPLY_DROP), (c) => c?.state === 0, 20_000)
  await lookAt(a, crate.x, crate.y + 0.6, crate.z)
  await a.waitForTimeout(300)
  await lootOne(a, 'Ana')
  await a.setViewportSize({ width: 390, height: 844 })
  await a.waitForTimeout(500)
  await shot(a, '8-angosto')
}

async function signal(server: InstanceType<typeof TestServer>): Promise<void> {
  const [a, b] = await party(server, [stand(ana, beach.yaw), stand({ x: ana.x + 6, z: ana.z + 4 }, beach.yaw)]) as [Page, Page]
  server.command('give Ana Signal')
  const slot = (await eventually('Ana recibe la señal', () => stateOf(a), (s) => s.inventory.some((i) => i.item === SIGNAL))).inventory.findIndex((i) => i.item === SIGNAL)
  await a.evaluate(([from]) => { (window as unknown as { __amon: { test: { move: (f: number, t: number, c: number) => void } } }).__amon.test.move(from!, 5, 1) }, [slot])
  await a.waitForTimeout(400)
  await select(a, 5)
  await look(a, beach.yaw, 0.35)
  // El modelo se pide recién al sacarla.
  await a.waitForTimeout(3500)
  await shot(a, '10-senal-en-la-mano')
  await use(a)
  const smoke = await eventually('la señal echa humo y los dos la ven', () => crateOf(b, SMOKE), (p) => p !== undefined, 8000)
  await a.waitForTimeout(6000)
  await lookAt(a, smoke!.x, smoke!.y + 7, smoke!.z)
  await a.waitForTimeout(300)
  await shot(a, '11-humo')
  await eventually('viene el avión, sin marca en el mapa', () => eventsOf(a), (e) => e.flights.some((f) => f.kind === PLANE) && e.marks.length === 0, 10_000)
  await eventually('baja la caja', () => eventsOf(a), (e) => (e.flights.find((f) => f.kind === CHUTE)?.t ?? 0) > 0.1, 90_000)
  const before = (await eventsOf(a)).flights.find((f) => f.kind === CHUTE)!
  // El servidor se cierra y se vuelve a abrir con la caja en el aire.
  check('cierra bien', await server.stop('SIGTERM') === 0)
  await server.start()
  // Cerrar bien los saca del juego: vuelven a entrar.
  await Promise.all([enter(a, server, 'Ana'), enter(b, server, 'Beto')])
  const after = await eventually('la caja sigue cayendo desde donde iba', () => eventsOf(a), (e) => e.flights.some((f) => f.kind === CHUTE), 8000)
  const now = after.flights.find((f) => f.kind === CHUTE)
  check('no volvió a empezar', now !== undefined && now.t > before.t - 0.1 && Math.hypot(now.x - before.x, now.z - before.z) < 60, { antes: before.t, ahora: now?.t })
  await eventually('el humo también sigue', () => crateOf(a, SMOKE), (p) => p !== undefined)
  await eventually('llega al suelo cerca de la señal', () => crateOf(a, SUPPLY_DROP), (c) => c !== undefined && Math.hypot(c.x - smoke!.x, c.z - smoke!.z) < 40, 60_000, (c) => c)
  await a.waitForTimeout(800)
  await lookAt(a, smoke!.x, smoke!.y + 5, smoke!.z)
  await a.waitForTimeout(300)
  await shot(a, '12-humo-y-caja')
}

/** El servidor de las pruebas va sin guardias si no se los pide. */
const GUARDS = { env: { AMON_GUARDS: 'true' } }
async function locked(server: InstanceType<typeof TestServer>): Promise<void> {
  // Primero se pone la caja, para saber en cuál base quedó; con el servidor cerrado se los lleva hasta ahí.
  server.seedPlayers([{ name: 'Ana', at: stand(ana) }, { name: 'Beto', at: stand(beto) }])
  writeFileSync(join(server.dir, 'server.json'), JSON.stringify({ seed: SEED, size: SIZE, eventSpeed: SPEED / 2, events: false }))
  await server.start(GUARDS)
  server.command('event crate')
  await Bun.sleep(600)
  await server.stop('SIGTERM')
  // La herramienta de TypeScript no conoce esta pieza: se la lee directo.
  const db = new Database(join(server.dir, 'world.sqlite'))
  const crate = db.query<{ x: number; y: number; z: number }, [number]>('SELECT x, y, z FROM pieces WHERE piece = ?').get(LOCKED_CRATE)
  db.close()
  if (!crate) throw new Error('no se guardó la caja con traba')
  const site = sitesOf(world).reduce((best, s) => (Math.hypot(s.x - crate.x, s.z - crate.z) < Math.hypot(best.x - crate.x, best.z - crate.z) ? s : best))
  const out = Math.hypot(crate.x - site.x, crate.z - site.z)
  const [ux, uz] = [(crate.x - site.x) / out, (crate.z - site.z) / out]
  const at = { x: crate.x + ux * 5, y: crate.y + 0.3, z: crate.z + uz * 5, yaw: Math.atan2(ux, uz) }
  server.moveSaved(1, at)
  server.moveSaved(2, stand(beto))
  await server.start(GUARDS)
  const [a, b] = await openBoth(server) as [Page, Page]
  server.command('god Ana')
  const piece = (await eventually('Ana ve la caja', () => crateOf(a, LOCKED_CRATE), (c) => c?.state === 4, 8000))!
  await goTo(a, piece)
  await eventually('la E ofrece activarla', () => stateOf(a), (s) => (s.target as { tap?: string } | null)?.tap === 'activate', 4000, (s) => s.target)
  await shot(a, '20-caja-sin-activar')
  await a.keyboard.press('KeyE')
  for (const [page, who] of [[a, 'Ana'], [b, 'Beto']] as const) {
    await eventually(`${who} se entera de que la activaron`, () => eventsOf(page), (e) => e.marks[0]?.phase === COUNTING && e.marks[0].left > 30_000, 4000, (e) => e.marks)
    check(`${who} lee el aviso`, /refuerzos/.test(await newsOf(page)), await newsOf(page))
  }
  await shot(a, '21-caja-contando')
  await press(b, 'KeyG')
  await b.waitForTimeout(1500)
  await shot(b, '22-mapa-con-la-caja')
  await press(b, 'KeyG')
  // La cuenta dura 90 s: la primera oleada sale a los 18 y la segunda, a los 54.
  const staff = (await guardsOf(a)).map((g) => g.id)
  const fresh = async (page: Page): Promise<Guard[]> => (await guardsOf(page)).filter((g) => !staff.includes(g.id))
  await eventually('llega la primera oleada', () => chatOf(a), (t) => /Llegaron refuerzos/.test(t), 40_000, (t) => t)
  await a.waitForTimeout(5000)
  const first = await fresh(a)
  check('Ana ve soldados nuevos cerca de la caja', first.length > 0, first)
  if (first[0]) await lookAt(a, first[0].x, first[0].y + 1.2, first[0].z)
  await a.waitForTimeout(400)
  await shot(a, '23-primera-oleada')
  await eventually('llega la segunda, con pesados', () => chatOf(a), (t) => /segunda oleada/.test(t), 60_000, (t) => t)
  await eventually('Ana ve a los pesados', () => fresh(a), (all) => all.some((g) => g.rank === HEAVY), 25_000, (all) => all.map((g) => g.rank))
  await a.waitForTimeout(3000)
  const heavy = (await fresh(a)).find((g) => g.rank === HEAVY)
  if (heavy) await lookAt(a, heavy.x, heavy.y + 1.2, heavy.z)
  await a.waitForTimeout(400)
  await shot(a, '24-segunda-oleada')
  // Se guarda, y a mitad de la cuenta se corta la luz.
  await eventually('la cuenta corre', () => eventsOf(b), (e) => (e.marks[0]?.left ?? 0) < 25_000, 30_000)
  server.command('save')
  await Bun.sleep(500)
  const left = (await eventsOf(b)).marks[0]!.left
  await server.stop('SIGKILL')
  await server.start(GUARDS)
  for (const [page, who] of [[a, 'Ana'], [b, 'Beto']] as const) await waitForGame(page, who, 40_000)
  server.command('god Ana')
  await eventually('después de un corte sigue contando', () => eventsOf(b), (e) => e.marks[0]?.phase === COUNTING && e.marks[0].left < left + 1500, 6000, (e) => ({ antes: left, marcas: e.marks }))
  check('la barra de arriba lo muestra', /Caja con traba/.test(await barOf(b)), await barOf(b))
  await eventually('se abre', () => crateOf(a, LOCKED_CRATE), (c) => c?.state === 0, 60_000, (c) => c)
  await goTo(a, piece)
  await lootOne(a, 'Ana-traba')
}

const all: Record<string, (server: InstanceType<typeof TestServer>) => Promise<void>> = { avion: plane, senal: signal, caja: locked }
const servers = parts.map(() => new TestServer(SEED, SIZE))
await scenario('eventos', servers, async () => {
  for (const [i, part] of parts.entries()) {
    console.log(`— ${part}`)
    await all[part]!(servers[i]!)
    await servers[i]!.stop('SIGTERM')
  }
})

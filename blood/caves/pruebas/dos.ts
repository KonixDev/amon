/**
 * Dos navegadores recorren una cueva grande contra un servidor Blood: entran juntos, pasan por cada sala con antorcha, se ven,
 * pican una veta, abren una caja, prueban tapar la boca y salen por la otra. Deja capturas. Con `manada` van derecho al
 * fondo, apagan las antorchas y esperan a los lobos: menos de un minuto.
 *
 *   AMON_SERVIDOR=<binario> AMON_CLIENT=<dist/client> bun blood/caves/pruebas/dos.ts <carpeta> [semilla] [manada]
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { TestServer, check, countOf, lookAt, named, openChrome, scenario, select, stateOf, submitEntry, use, waitForGame, walkTo } = await import('../../../tools/e2e/src/lib.ts')
const { openFly, withClient } = await import('../../../tools/medir/src/correr.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-cuevas-dos')
const seed = Number(process.argv[3] ?? 7)
const pack = process.argv[4] === 'manada'
mkdirSync(folder, { recursive: true })

interface Point { x: number; y: number; z: number }
interface Mouth extends Point { inX: number; inZ: number }
interface Room extends Point { radius: number; role: number }
interface Trail { from: number; to: number; drop: boolean; points: number[] }
interface Den { kind: number; x: number; z: number; ready: boolean; mouths: Mouth[]; rooms: Room[]; trails: Trail[] }
interface Beast extends Point { id: number; kind: number; dead: boolean }
interface Prop extends Point { resourceId: number; kind: number }
interface Handle {
  caves(): Den[]
  look(x: number, y: number, z: number, yaw: number, pitch: number): void
  player(): Point & { dead: boolean }
  test: { props(reach: number): Prop[]; open(id: number): void; place(...args: unknown[]): void }
}
const ask = <T>(page: Page, read: (h: Handle) => T): Promise<T> => page.evaluate(`(${read.toString()})(window.__amon)`) as Promise<T>
const ROLES = ['sala', 'agua', 'campamento', 'fondo', 'salto', 'rincon']
const DEEP = 3

// La forma de la cueva la dice el juego, volando.
const den = await withClient(async (browser, origin) => {
  const page = await openFly(browser, origin, { semilla: String(seed), mapa: '4096', calidad: 'low', limpio: '1' })
  const all = await ask(page, (h) => h.caves())
  const number = all.findIndex((d) => d.kind === 7)
  if (number < 0) throw new Error('este mundo no tiene cueva grande')
  await page.evaluate(([x, z]) => { (window as unknown as { __amon: Handle }).__amon.look(x!, 250, z!, 0, -1.2) }, [all[number]!.x, all[number]!.z])
  await page.waitForFunction((i) => (window as unknown as { __amon: Handle }).__amon.caves()[i]?.ready, number, { timeout: 30_000 })
  return (await ask(page, (h) => h.caves()))[number]!
})

const mouth = den.mouths[0]!
const inventory = createInventory(30)
inventory[0] = { item: ItemId.Torch, count: 1, extra: 0 }
inventory[1] = { item: ItemId.MetalPickaxe, count: 1, extra: 0 }
inventory[2] = { item: ItemId.BuildingPlan, count: 1, extra: 0 }
inventory[6] = { item: ItemId.Wood, count: 1000, extra: 0 }

/** De la sala `from` a la `to` por su galería. `OUTSIDE` = la boca. */
const OUTSIDE = 9999
function way(from: number, to: number): number[] {
  const seen = new Map<number, number[]>([[from, []]])
  const queue = [from]
  for (let at = 0; at < queue.length; at++) {
    const here = queue[at]!
    if (here === to) break
    for (const t of den.trails) {
      if (t.from === OUTSIDE || (t.from !== here && t.to !== here)) continue
      const next = t.from === here ? t.to : t.from
      if (seen.has(next)) continue
      if (t.drop && t.to === here) continue
      const points: number[] = []
      for (let i = 0; i < t.points.length; i += 2) points.push(t.points[i]!, t.points[i + 1]!)
      if (t.to === here) {
        const back: number[] = []
        for (let i = points.length - 2; i >= 0; i -= 2) back.push(points[i]!, points[i + 1]!)
        points.splice(0, points.length, ...back)
      }
      seen.set(next, [...seen.get(here)!, ...points])
      queue.push(next)
    }
  }
  return seen.get(to) ?? []
}
/** Sigue el camino de a un punto por medio. Con la máquina ocupada puede atrasarse: retoma desde donde quedó, hasta tres veces. */
async function follow(page: Page, points: number[]): Promise<number> {
  let left = 0
  let from = 0
  for (let again = 0; again < 4; again++) {
    for (let i = from; i < points.length; i += 2) {
      if (i % 4 === 2 && i + 2 < points.length) continue
      left = await walkTo(page, points[i]!, points[i + 1]!, 1.1, 5000)
    }
    if (left < 2.5) break
    const p = await ask(page, (h) => h.player())
    const away = (i: number): number => Math.hypot(points[i]! - p.x, points[i + 1]! - p.z)
    from = 0
    for (let i = 0; i < points.length; i += 2) if (away(i) < away(from)) from = i
  }
  return left
}

const server = new TestServer(seed, 4096)
await scenario('cuevas', [server], async () => {
  const at = (back: number, side: number) => ({ x: mouth.x - mouth.inX * back - mouth.inZ * side, y: mouth.y + 3, z: mouth.z - mouth.inZ * back + mouth.inX * side, yaw: Math.atan2(-mouth.inX, -mouth.inZ) })
  server.seedPlayers([{ name: 'Ana', at: at(8, 0.8), inventory }, { name: 'Beto', at: at(9.5, -0.8), inventory }])
  await server.start()
  const host = `localhost:${server.port}`
  const ana = await openChrome('Ana', host, 1, { width: 1440, height: 900 })
  await ana.goto(`http://${host}/?prueba=1`)
  await submitEntry(ana, 'Ana')
  await waitForGame(ana, 'Ana', 60_000)
  const beto = await openChrome('Beto', host, 2, { width: 1440, height: 900 })
  await beto.goto(`http://${host}/?prueba=1`)
  await submitEntry(beto, 'Beto')
  await waitForGame(beto, 'Beto', 60_000)
  const picture = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
  for (const page of [ana, beto]) {
    await page.waitForFunction(([x, z]) => (window as unknown as { __amon: Handle }).__amon.caves().some((d) => d.ready && d.mouths.some((m) => Math.hypot(m.x - x!, m.z - z!) < 1)), [mouth.x, mouth.z], { timeout: 30_000 })
    await select(page, 0)
    await page.evaluate(() => { (window as unknown as { __amon: { test: { rightClick(): void } } }).__amon.test.rightClick() })
  }
  await picture(beto, '0-afuera')

  const entry = den.trails.find((t) => t.from === OUTSIDE)!
  if (pack) {
    const deep = den.rooms.findIndex((r) => r.role === DEEP)
    const room = den.rooms[deep]!
    const wolves = async (page: Page): Promise<Beast[]> => ((await stateOf(page)) as unknown as { animals: Beast[] }).animals.filter((b) => !b.dead && b.kind === 4 && Math.hypot(b.x - mouth.x, b.z - mouth.z) < 120)
    const path = [...entry.points, ...way(entry.to, deep)]
    await Promise.all([follow(ana, path), beto.waitForTimeout(1200).then(() => follow(beto, path.slice(0, -8)))])
    const all = await wolves(beto)
    console.log(all.map((b) => ({ y: b.y, away: Math.hypot(b.x - room.x, b.z - room.z) })), room)
    check('en el fondo hay una manada', all.length >= 3, all)
    // Ana guarda la antorcha: sin fuego, atacan. Beto alumbra de lejos.
    await select(ana, 1)
    let hurt = false
    for (let i = 0; i < 40 && !hurt; i++) {
      const p = await ask(beto, (h) => h.player())
      const near = (await wolves(beto)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]
      if (near) await lookAt(beto, near.x, near.y + 0.6, near.z)
      if (near && i % 5 === 0) await picture(beto, `5-manada-${i}`)
      hurt = (await stateOf(ana)).hp < 100
      await beto.waitForTimeout(700)
    }
    check('sin antorcha, atacan', hurt)
    // El mapa las nombra.
    await beto.keyboard.press('KeyG')
    await beto.waitForTimeout(2500)
    check('el mapa las nombra', (await beto.evaluate(() => document.body.innerText)).toLowerCase().includes('cueva'))
    await picture(beto, '6-mapa')
    return
  }

  // Tapar la boca, no.
  const wood = countOf(await stateOf(ana), ItemId.Wood)
  await select(ana, 2)
  await walkTo(ana, mouth.x - mouth.inX * 3, mouth.z - mouth.inZ * 3, 0.8, 5000)
  await lookAt(ana, mouth.x + mouth.inX, mouth.y - 0.3, mouth.z + mouth.inZ)
  await ana.waitForTimeout(500)
  await picture(ana, '1-tapar-la-boca')
  await use(ana)
  await ana.waitForTimeout(800)
  const said = await ana.evaluate(() => document.body.innerText)
  check('la boca no se puede tapar, y lo dice', countOf(await stateOf(ana), ItemId.Wood) === wood && said.includes('en el medio'), said.slice(0, 300))
  await select(ana, 0)

  for (const [page, name] of [[beto, 'Beto'], [ana, 'Ana']] as const) check(`${name} entra hasta la primera sala`, await follow(page, entry.points) < 2.5)
  let here = entry.to
  const near = async (room: Room, page: Page, name: string): Promise<void> => {
    const p = await ask(page, (h) => h.player())
    check(`${name} está en la sala, sobre su piso`, Math.hypot(p.x - room.x, p.z - room.z) < room.radius + 2 && Math.abs(p.y - room.y) < 2.2, { p, room })
  }
  const order = den.rooms.map((_, i) => i).filter((i) => i !== here).sort((a, b) => Number(den.rooms[a]!.role === DEEP) - Number(den.rooms[b]!.role === DEEP))
  for (const next of order) {
    const path = way(here, next)
    check(`hay camino a ${ROLES[den.rooms[next]!.role]}`, path.length > 0)
    // Ana va adelante; Beto la sigue y la mira.
    await Promise.all([follow(ana, path), beto.waitForTimeout(1500).then(() => follow(beto, path.slice(0, -4)))])
    await near(den.rooms[next]!, ana, 'Ana')
    await near(den.rooms[next]!, beto, 'Beto')
    const p = await ask(ana, (h) => h.player())
    await lookAt(beto, p.x, p.y + 1.2, p.z)
    await beto.waitForTimeout(500)
    const seen = named(await stateOf(beto), 'Ana')
    check('Beto ve a Ana donde está', seen !== undefined && Math.hypot(seen.x - p.x, seen.y - p.y, seen.z - p.z) < 1.5, { seen, p })
    await picture(beto, `2-${ROLES[den.rooms[next]!.role]}-${next}`)
    here = next
  }

  // Una veta: se pica igual que afuera.
  const room = den.rooms[here]!
  const props = await ask(ana, (h) => h.test.props(14))
  const vein = props.filter((v) => (v.kind === 8 || v.kind === 9 || v.kind === 7) && Math.abs(v.y - room.y) < 1.5).sort((a, b) => Math.hypot(a.x - room.x, a.z - room.z) - Math.hypot(b.x - room.x, b.z - room.z))[0]
  check('en el fondo hay una veta', vein !== undefined)
  if (vein) {
    await walkTo(ana, vein.x, vein.z, 1.9, 6000)
    await select(ana, 1)
    await lookAt(ana, vein.x, vein.y + 0.5, vein.z)
    const ore = (s: Awaited<ReturnType<typeof stateOf>>): number => countOf(s, ItemId.Stone) + countOf(s, ItemId.MetalOre) + countOf(s, ItemId.Sulfur)
    for (let i = 0; i < 4; i++) { await use(ana); await ana.waitForTimeout(1100) }
    const got = ore(await stateOf(ana))
    check('la veta da mineral', got > 0, got)
    await picture(ana, '3-veta')
    await select(ana, 0)
  }

  // Afuera por la otra boca.
  const exit = den.trails.filter((t) => t.from === OUTSIDE)[1]
  if (exit) {
    const back = [...way(here, exit.to)]
    for (let i = exit.points.length - 2; i >= 0; i -= 2) back.push(exit.points[i]!, exit.points[i + 1]!)
    check('Ana sale por la otra boca', await follow(ana, back) < 2.5)
    const out = await ask(ana, (h) => h.player())
    const second = den.mouths[1]!
    check('y queda parada afuera', Math.abs(out.y - second.y) < 3.5 && !out.dead, { out, second })
    await picture(ana, '4-la-otra-boca')
  }
})

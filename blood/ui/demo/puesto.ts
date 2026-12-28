/**
 * El puesto, los encargos y la cantera con dos Chrome de verdad contra un servidor Blood: caminar hasta el mostrador, comprar,
 * cumplir un encargo, pelear donde no se puede y prender la pala. También manda a mano lo que el servidor tiene que rechazar.
 *
 *   AMON_SERVIDOR=<binario> AMON_CLIENT=<blood/dist/client> bun blood/ui/demo/puesto.ts <carpeta> [semilla:tamaño] [puesto|cantera|caza]
 *
 * `caza` es con un solo Chrome: compra comida, asa en el fogón, toma el encargo de cazar y lo cumple contra lobos de verdad.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { TestServer, press, check, eventually, lookAt, openChrome, scenario, select, stateOf, submitEntry, use, waitForGame, walkTo, countOf } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-puesto')
const [seed = 7, size = 4096] = (process.argv[3] ?? '7:4096').split(':').map(Number)
const only = process.argv[4]
mkdirSync(folder, { recursive: true })
const FUEL = 80
const ROAST_MEAT = 75, CAN = 60, HOT_CAN = 61
const [QUARRY, POST] = [4, 8]
interface Site { kind: number; x: number; y: number; z: number; yaw: number; radius: number }
interface Post {
  inside: boolean; markedMs: number; near: number; pits: number; sites: Site[]
  shop: { vendor: number; kind: number; jobs: number[] } | null
  job: { def: number; count: number; placed: boolean; x: number; z: number } | null
  vendors: { id: number; kind: number; x: number; z: number }[]
}
type Handle = { __amon: { post: () => Post; player: () => { x: number; y: number; z: number }; test: Record<string, (...args: number[]) => void>; stats: () => { fps: number } } }
const post = (page: Page): Promise<Post> => page.evaluate(() => (window as unknown as Handle).__amon.post())
const placeOf = (page: Page) => page.evaluate(() => (window as unknown as Handle).__amon.player())
const beastsOf = (page: Page): Promise<Beast[]> => page.evaluate(() => (window as unknown as { __amon: { test: { state: () => { animals: Beast[] } } } }).__amon.test.state().animals)
const send = (page: Page, name: string, ...args: number[]): Promise<void> => page.evaluate(([n, a]) => { (window as unknown as Handle).__amon.test[n as string]!(...a as number[]) }, [name, args] as const)
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
/** Un punto del lugar, en sus ejes (-z = el frente), llevado al mundo. */
const at = (s: Site, x: number, z: number): { x: number; z: number } => ({ x: s.x + x * Math.cos(s.yaw) + z * Math.sin(s.yaw), z: s.z + z * Math.cos(s.yaw) - x * Math.sin(s.yaw) })
const stack = (item: number, count: number) => ({ item, count, extra: 0 }) as never

async function enter(page: Page, port: number, name: string): Promise<void> {
  await page.goto(`http://localhost:${port}/?prueba=1${name === 'Sonda' || process.env['AMON_CALIDAD'] === 'low' ? '&calidad=low' : ''}`)
  await page.waitForSelector('.entry')
  await submitEntry(page, name)
  await waitForGame(page, name, 60_000)
}

const scout = new TestServer(seed, size as 4096)
const server = new TestServer(seed, size as 4096)
await scenario('puesto', [scout, server], async () => {
  // Dónde están las cosas lo sabe el juego: se le pregunta a una partida que se tira.
  await scout.start()
  const probe = await openChrome('Sonda', `localhost:${scout.port}`, 9, { width: 320, height: 200 })
  await enter(probe, scout.port, 'Sonda')
  const { sites } = await eventually('hay un puesto y una cantera en el mundo', () => post(probe), (p) => p.sites.some((s) => s.kind === POST) && p.sites.some((s) => s.kind === QUARRY), 20_000)
  await probe.close()
  await scout.stop('SIGKILL')
  const home = sites.find((s) => s.kind === POST)!
  const pit = sites.find((s) => s.kind === QUARRY)!
  const atPit = only === 'cantera'

  const purse = createInventory(30)
  const goods = createInventory(30)
  const kit = [[ItemId.Pistol9mm, 1], [ItemId.Scrap, 200]] as const
  kit.forEach(([item, count], i) => { purse[i] = { ...stack(item, count) as object, extra: item === ItemId.Pistol9mm ? 12 : 0 } as never })
  const carried = [[ItemId.Wood, 1000], [ItemId.Wood, 1000], [ItemId.Stone, 1000], [ItemId.Stone, 1000], [ItemId.Cloth, 200], [ItemId.Metal, 300]] as const
  carried.forEach(([item, count], i) => { goods[i + 6] = stack(item, count) })
  purse[2] = stack(FUEL as never, 2)
  // El objeto 80 no existe para la partida vieja que arma la prueba: se reparte por la consola.
  purse[2] = stack(0, 0)
  const gate = atPit ? at(pit, 12, 5.5) : at(home, -1.5, -(home.radius + 22))
  const side = atPit ? at(pit, 0, -(pit.radius + 110)) : at(home, 1.5, -(home.radius + 22))
  server.seedPlayers([
    { name: 'Ana', at: { ...gate, y: (atPit ? pit : home).y + 1.5, yaw: atPit ? pit.yaw + Math.PI : home.yaw + Math.PI }, inventory: purse },
    { name: 'Beto', at: { ...side, y: (atPit ? pit : home).y + 40, yaw: (atPit ? pit : home).yaw + Math.PI }, inventory: goods },
  ])
  await server.start()
  if (only === 'caza') return hunting(home)
  const host = `localhost:${server.port}`
  const [ana, beto] = await Promise.all([openChrome('Ana', host, 1, { width: 1440, height: 900 }), openChrome('Beto', host, 2, { width: 1440, height: 900 })])
  await Promise.all([enter(ana, server.port, 'Ana'), enter(beto, server.port, 'Beto')])
  if (atPit) return quarry(ana, beto, pit)
  await trade(ana, beto, home)
})

async function goTo(page: Page, s: Site, kind: number): Promise<{ id: number; x: number; z: number }> {
  // Por el portón y el medio del patio, como cualquiera.
  for (const [x, z] of [[0, -38], [0, -21], [0, -8]] as const) {
    const p = at(s, x, z)
    await walkTo(page, p.x, p.z, 1.5, 30_000)
    if (z === -38 && kind === 0) { await lookAt(page, s.x, s.y + 3, s.z); await page.waitForTimeout(300); await shot(page, '1-frente') }
  }
  const vendor = (await eventually(`se ve a quien atiende (${kind})`, () => post(page), (p) => p.vendors.some((v) => v.kind === kind), 10_000)).vendors.find((v) => v.kind === kind)!
  const front = kind === 4 ? at(s, -17.0, -5) : at(s, [-14.4, -4.8, 4.8, 14.4][kind]!, 12.4)
  const side = kind === 4 ? at(s, -10, -5) : at(s, [-14.4, -4.8, 4.8, 14.4][kind]!, 7)
  await walkTo(page, side.x, side.z, 1, 20_000)
  await walkTo(page, front.x, front.z, 0.4, 8000)
  await lookAt(page, vendor.x, s.y + 1.6, vendor.z)
  await eventually(`se le puede hablar (${kind})`, () => post(page), (p) => p.near === vendor.id, 5000)
  return vendor
}

async function trade(ana: Page, beto: Page, home: Site): Promise<void> {
  await shot(ana, '1-porton')
  const early = (await post(ana)).vendors.find((v) => v.kind === 0)
  if (early) {
    const before = countOf(await stateOf(ana), ItemId.Scrap)
    await send(ana, 'trade', early.id, 0, 1)
    await ana.waitForTimeout(500)
    check('trampa: comprar de lejos no cobra ni entrega', countOf(await stateOf(ana), ItemId.Scrap) === before && countOf(await stateOf(ana), ItemId.Bandage) === 0)
  }
  const [shopkeeper, clerk] = await Promise.all([goTo(ana, home, 0), goTo(beto, home, 4)])
  check('los dos están en la zona sin pelea', (await post(ana)).inside && (await post(beto)).inside)
  await shot(ana, '2-botica')
  await shot(beto, '2-encargos')

  // Ana compra con la interfaz.
  await ana.keyboard.press('KeyE')
  await ana.waitForSelector('.shop .offers li')
  await ana.waitForTimeout(300)
  await shot(ana, '3-mostrador')
  await ana.click('.offers li:first-child button.main')
  await eventually('comprar entrega 3 vendas por 10', () => stateOf(ana), (s) => countOf(s, ItemId.Bandage) === 3 && countOf(s, ItemId.Scrap) === 190, 3000)
  await send(ana, 'trade', shopkeeper.id, 17, 1)
  for (let i = 0; i < 4; i++) await send(ana, 'trade', shopkeeper.id, 2, 10)
  await ana.waitForTimeout(600)
  check('trampa: sin plata, o lo de otro mostrador, no cambia nada', countOf(await stateOf(ana), ItemId.Scrap) === 190, countOf(await stateOf(ana), ItemId.Scrap))
  await ana.keyboard.press('Escape')

  // Beto toma un encargo de traer lo que ya lleva, y lo cobra una sola vez.
  await beto.keyboard.press('KeyE')
  await beto.waitForSelector('.shop.jobs .job')
  await beto.waitForTimeout(300)
  await shot(beto, '3-cartelera')
  await beto.click('.job button.main')
  await eventually('tomó el encargo', () => post(beto), (p) => p.job !== null, 3000)
  await beto.waitForTimeout(300)
  await shot(beto, '4-encargo-tomado')
  await beto.click('.job.own button.main')
  await eventually('lo cobró', () => post(beto), (p) => p.job === null, 3000)
  const paid = countOf(await stateOf(beto), ItemId.Scrap)
  check('le pagaron chatarra', paid >= 45, paid)
  for (let i = 0; i < 3; i++) await send(beto, 'finishJob', clerk.id)
  await beto.waitForTimeout(500)
  check('trampa: cobrar de nuevo no paga', countOf(await stateOf(beto), ItemId.Scrap) === paid)
  // Uno de recuperar: marca el mapa y la brújula.
  await beto.waitForTimeout(1500)
  await beto.click('.job:nth-of-type(2) button.main')
  const job = (await eventually('tomó uno con lugar', () => post(beto), (p) => p.job?.placed === true, 3000)).job
  await beto.keyboard.press('Escape')
  await beto.waitForTimeout(300)
  await shot(beto, '5-hud-encargo')
  await beto.keyboard.press('KeyG')
  await beto.waitForTimeout(2500)
  await shot(beto, '6-mapa')
  await beto.keyboard.press('KeyG')
  check('el paquete quedó lejos del puesto', job !== null && Math.hypot(job.x - home.x, job.z - home.z) > 100, job)

  // Pelear.
  const mid = at(home, 0, -6)
  await Promise.all([walkTo(ana, mid.x, mid.z, 1, 25_000), (async () => { const p = at(home, -6, -6); await walkTo(beto, p.x, p.z, 1, 25_000) })()])
  await select(ana, 0)
  const prey = await placeOf(beto)
  await lookAt(ana, prey.x, prey.y + 1.2, prey.z)
  await ana.waitForTimeout(300)
  await use(ana)
  await eventually('el que tira queda marcado', () => post(ana), (p) => p.markedMs > 0, 3000)
  await shot(ana, '7-marcado')
  await eventually('las defensas lo matan', () => stateOf(ana), (s) => s.hp === 0, 15_000)
  await ana.waitForTimeout(700)
  await shot(ana, '8-muerto')
  check('a Beto no le pasó nada', (await stateOf(beto)).hp === 100)
  const patio = at(home, -3, 6)
  await lookAt(beto, patio.x, home.y + 1.6, patio.z)
  await beto.waitForTimeout(500)
  await shot(beto, '9-patio')
}

async function quarry(ana: Page, beto: Page, pit: Site): Promise<void> {
  server.command('give Ana FuelCan 2')
  await eventually('Ana tiene combustible', () => stateOf(ana), (s) => countOf(s, FUEL as never) === 2, 5000)
  const engine = (await stateOf(ana)).pieces.find((p) => (p.piece as number) === 85)!
  const hopper = (await stateOf(ana)).pieces.find((p) => (p.piece as number) === 86)!
  const front = { x: engine.pos.x - Math.sin(engine.yaw) * 1.7, z: engine.pos.z - Math.cos(engine.yaw) * 1.7 }
  await walkTo(ana, front.x, front.z, 0.5, 15_000)
  await lookAt(ana, engine.pos.x, engine.pos.y + 0.8, engine.pos.z)
  await ana.waitForTimeout(500)
  await shot(ana, 'c1-motor')
  await ana.keyboard.press('KeyE')
  await ana.waitForSelector('.container')
  const can = (await stateOf(ana)).inventory.findIndex((s) => (s.item as number) === FUEL)
  await ana.waitForTimeout(300)
  await shot(ana, 'c2-sin-combustible')
  check('sin combustible no arranca', await ana.locator('.power button').isDisabled())
  await ana.click(`[data-slot="${can}"]`, { modifiers: ['Shift'] })
  await ana.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.power button')!.disabled, undefined, { timeout: 4000 })
  await ana.click('.power button')
  await eventually('la pala arranca y la ven los dos', async () => [await post(ana), await post(beto)] as const, ([a, b]) => a.pits === 1 && b.pits === 1, 4000)
  await ana.waitForTimeout(400)
  await shot(ana, 'c3-andando')
  await ana.keyboard.press('Escape')
  await lookAt(beto, pit.x, pit.y + 38, pit.z)
  await beto.waitForTimeout(18_000)
  await shot(beto, 'c4-humo-de-lejos')
  const back = at(pit, 6, -6)
  await walkTo(ana, back.x, back.z, 1.5, 10_000)
  await lookAt(ana, engine.pos.x, engine.pos.y + 6, engine.pos.z)
  await ana.waitForTimeout(500)
  await shot(ana, 'c5-de-cerca')
  const mouth = { x: hopper.pos.x - Math.sin(hopper.yaw) * 2, z: hopper.pos.z - Math.cos(hopper.yaw) * 2 }
  const round = at(pit, 9, 21)
  await walkTo(ana, round.x, round.z, 1.5, 15_000)
  await walkTo(ana, mouth.x, mouth.z, 0.7, 10_000)
  await lookAt(ana, hopper.pos.x, hopper.pos.y + 0.7, hopper.pos.z)
  await ana.waitForTimeout(400)
  await ana.keyboard.press('KeyE')
  await ana.waitForSelector('.container', { timeout: 5000 })
  await ana.waitForTimeout(300)
  await shot(ana, 'c6-tolva')
  await ana.click('[data-box="0"]', { modifiers: ['Shift'] })
  await eventually('se lleva la piedra de la tolva', () => stateOf(ana), (s) => countOf(s, ItemId.Stone) >= 60, 3000, (s) => countOf(s, ItemId.Stone))
  console.log('cuadros por segundo', await ana.evaluate(() => (window as unknown as Handle).__amon.stats().fps))
}

interface Beast { id: number; kind: number; x: number; y: number; z: number; dead: boolean }

async function hunting(home: Site): Promise<void> {
  const ana = await openChrome('Ana', `localhost:${server.port}`, 1, { width: 1440, height: 900 })
  await enter(ana, server.port, 'Ana')
  server.command('time 11')
  for (const what of ['RawMeat 3', 'BoltRifle 1', 'Ammo762 60']) server.command(`give Ana ${what}`)
  const has = async (item: number): Promise<number> => countOf(await stateOf(ana), item as never)
  await goTo(ana, home, 0)
  await ana.waitForTimeout(400)
  await shot(ana, 'h1-botica')
  await ana.keyboard.press('KeyE')
  await ana.waitForSelector('.shop .offers li')
  check('la botica ofrece ocho cosas', await ana.locator('.offers li').count() === 8)
  await ana.click('.offers li:nth-child(5) button.main')
  await eventually('compra dos latas', () => has(CAN), (n) => n === 2, 3000)
  await ana.waitForTimeout(300)
  await shot(ana, 'h2-comida')
  await ana.keyboard.press('Escape')

  const fire = (await stateOf(ana)).pieces.find((p) => (p.piece as number) === 89 && Math.hypot(p.pos.x - home.x, p.pos.z - home.z) < 40)!
  const by = at(home, 0, 0.6)
  await walkTo(ana, at(home, -6, 5).x, at(home, -6, 5).z, 1.5, 15_000)
  await walkTo(ana, by.x, by.z, 0.5, 15_000)
  await lookAt(ana, fire.pos.x, fire.pos.y + 0.3, fire.pos.z)
  await ana.waitForTimeout(400)
  await shot(ana, 'h3-fogon')
  await ana.keyboard.press('KeyE')
  await eventually('asa en el fogón, sin madera', async () => [await has(ROAST_MEAT), await has(HOT_CAN)] as const, ([meat, can]) => meat >= 1 && can >= 1, 12_000)
  await shot(ana, 'h4-asado')

  const clerk = await goTo(ana, home, 4)
  await ana.waitForTimeout(400)
  await shot(ana, 'h5-encargos')
  await ana.keyboard.press('KeyE')
  await ana.waitForSelector('.shop.jobs .job')
  await ana.waitForTimeout(300)
  await shot(ana, 'h6-cartelera')
  check('la cartelera tiene cuatro', await ana.locator('.shop.jobs .job').count() === 4)
  await ana.click('.job:nth-of-type(3) button.main')
  const job = (await eventually('tomó el de cazar', () => post(ana), (p) => p.job !== null, 3000)).job!
  await ana.keyboard.press('Escape')
  if (job.def !== 10) { console.log('en esta semilla toca otro encargo de cazar:', job.def); return }

  const out = at(home, 0, -(home.radius + 60))
  server.command(`tp Ana ${out.x.toFixed(1)} ${out.z.toFixed(1)}`)
  await ana.waitForTimeout(2500)
  server.command('god Ana')
  await select(ana, (await stateOf(ana)).inventory.findIndex((s) => (s.item as number) === ItemId.BoltRifle))
  const killed = async (): Promise<number> => (await post(ana)).job?.count ?? 0
  for (let round = 0; round < 9 && await killed() < 3; round++) {
    const old = new Set((await beastsOf(ana)).map((b) => b.id))
    server.command('animal lobo 1 Ana')
    const { id } = (await eventually('aparece un lobo', () => beastsOf(ana), (list) => list.some((b) => b.kind === 4 && !old.has(b.id)), 5000)).find((b) => b.kind === 4 && !old.has(b.id))!
    const seen = async (): Promise<Beast | undefined> => (await beastsOf(ana)).find((b) => b.id === id)
    // Recién puesto, a 14 m y casi quieto: tres tiros adelantándose a lo que corre. Si se va, otro.
    for (let k = 0; k < 3; k++) {
      const aimed = press(ana, 128, 900)
      await ana.waitForTimeout(k === 0 ? 250 : 400)
      const one = await seen()
      const from = performance.now()
      await ana.waitForTimeout(90)
      const two = await seen()
      if (!one || !two || two.dead) { await aimed; break }
      const me = await placeOf(ana)
      const lead = (Math.hypot(two.x - me.x, two.z - me.z) / 700 + 0.03) / ((performance.now() - from) / 1000)
      await lookAt(ana, two.x + (two.x - one.x) * lead, two.y + 0.6, two.z + (two.z - one.z) * lead)
      await use(ana)
      await aimed
      await ana.waitForTimeout(800)
    }
    if (round === 0) await shot(ana, 'h7-cazando')
  }
  const done = (await post(ana)).job
  check('los tres lobos cuentan', done?.count === 3, done)
  await shot(ana, 'h8-cumplido')

  // Con lobos encima se mete en la zona: ninguno pasa.
  server.command('animal lobo 4 Ana')
  await ana.waitForTimeout(1500)
  const gate = at(home, 0, -(home.radius - 6))
  await walkTo(ana, gate.x, gate.z, 2, 30_000)
  let nearest = Infinity
  for (let k = 0; k < 40; k++) {
    for (const b of await beastsOf(ana)) if (!b.dead) nearest = Math.min(nearest, Math.hypot(b.x - home.x, b.z - home.z))
    await ana.waitForTimeout(250)
  }
  check('ningún animal entra a la zona', nearest > home.radius + 13, nearest)
  await lookAt(ana, out.x, home.y + 1, out.z)
  await ana.waitForTimeout(300)
  await shot(ana, 'h9-desde-el-porton')
  const before = await has(ItemId.Scrap)
  await goTo(ana, home, 4)
  await send(ana, 'finishJob', clerk.id)
  await eventually('cobra el encargo', () => post(ana), (p) => p.job === null, 3000)
  for (let k = 0; k < 3; k++) await send(ana, 'finishJob', clerk.id)
  await ana.waitForTimeout(500)
  check('paga 110 una sola vez', await has(ItemId.Scrap) === before + 110, await has(ItemId.Scrap) - before)
}

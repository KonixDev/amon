/**
 * Los animales en Chrome de verdad, contra un servidor Blood. Una partida por corrida, de menos de un minuto; se pueden
 * correr de a dos o tres a la vez:
 *   con, sin              de noche y quieto contra cinco lobos, con la antorcha en la mano y sin ella
 *   ciervo, jabali, oso   de día: foto de cerca, a tiros y, si cae, se junta el cuerpo con el hacha
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/animales.ts <carpeta> <con|sin|ciervo|jabali|oso>
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { createWorld, heightAt, waterLevelAt, forestAt, sitesOf } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, lookAt, openChrome, press, scenario, select, stateOf, use, walkTo, waitForGame, submitEntry } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-animales')
const mode = process.argv[3] ?? 'ciervo'
mkdirSync(folder, { recursive: true })

interface Beast { id: number; kind: number; x: number; y: number; z: number; act: number; dead: boolean }
const beastsOf = async (page: Page): Promise<Beast[]> => ((await stateOf(page)) as unknown as { animals: Beast[] }).animals
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
/** m/s de la bala del rifle. */
const BULLET = 700
const RAW_MEAT = 72, LEATHER = 73

/** Un claro llano, seco y tierra adentro, lejos de los lugares. */
const world = createWorld({ seed: 7, size: 2048 })
function clearing(): { x: number; y: number; z: number } {
  let best = { score: -Infinity, x: 0, y: 0, z: 0 }
  for (let x = -700; x <= 700; x += 50) for (let z = -700; z <= 700; z += 50) {
    const h = heightAt(world, x, z)
    let score = -forestAt(world, x, z, h) * 6
    for (const [dx, dz] of [[30, 0], [-30, 0], [0, 30], [0, -30], [15, 15], [-15, -15]] as const) {
      const at = heightAt(world, x + dx, z + dz)
      score -= Math.abs(at - h)
      if (at < 3 || waterLevelAt(world, x + dx, z + dz) !== null) score = -Infinity
    }
    if (sitesOf(world).some((s) => Math.hypot(s.x - x, s.z - z) < 160)) score = -Infinity
    if (score > best.score) best = { score, x, y: h, z }
  }
  return best
}
const spot = clearing()
const at = { x: spot.x, y: spot.y + 0.2, z: spot.z, yaw: 0 }
console.log('claro', spot)

function kit(): ReturnType<typeof createInventory> {
  const bag = createInventory(30)
  bag[0] = { item: ItemId.Torch, count: 1, extra: 0 }
  bag[1] = { item: ItemId.StoneHatchet, count: 1, extra: 0 }
  bag[2] = { item: ItemId.BoltRifle, count: 1, extra: 5 }
  bag[8] = { item: ItemId.Ammo762, count: 40, extra: 0 }
  return bag
}
const server = new TestServer(7, 2048)

async function enter(): Promise<Page> {
  server.seedPlayers([{ name: 'Ana', at, inventory: kit() }])
  await server.start()
  const page = await openChrome('Ana', `localhost:${server.port}`, 1, { width: 1440, height: 900 })
  await page.goto(`http://localhost:${server.port}/?prueba=1`)
  await submitEntry(page, 'Ana')
  await waitForGame(page, 'Ana', 60_000)
  return page
}

/** Un minuto quieto y a oscuras contra cinco lobos. */
async function siege(torch: boolean): Promise<{ lost: number; near: number; died: boolean }> {
  const page = await enter()
  const label = torch ? 'con-antorcha' : 'sin-antorcha'
  server.command('time 0')
  await select(page, torch ? 0 : 1)
  // Con solo tenerla en la mano no alcanza: hay que prenderla.
  if (torch) await page.evaluate(() => { (window as unknown as { __amon: { test: { rightClick(): void } } }).__amon.test.rightClick() })
  await page.waitForTimeout(600)
  server.command('animal lobo 5')
  await eventually(`${label}: llegan los cinco lobos`, () => beastsOf(page), (all) => all.filter((b) => b.kind === 4).length >= 5, 8000)
  let hp = 100, lost = 0, near = Infinity, died = false
  const until = Date.now() + 45_000
  for (let k = 0; Date.now() < until && !died; k++) {
    const state = await stateOf(page)
    if (state.hp < hp) lost += hp - state.hp
    hp = state.hp
    died = hp <= 0
    const wolves = (await beastsOf(page)).filter((b) => b.kind === 4 && !b.dead)
    const close = wolves.toSorted((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0]
    if (close) {
      near = Math.min(near, Math.hypot(close.x - at.x, close.z - at.z))
      if (k % 8 === 0) await lookAt(page, close.x, close.y + 0.6, close.z)
    }
    if (k === 24 || k === 60) await shot(page, `${label}-${k}`)
    await page.waitForTimeout(250)
  }
  await shot(page, `${label}-fin`)
  return { lost, near, died }
}

/** Le tira adelantándose a lo que corre; la bala tarda. Devuelve si murió. */
async function hunt(page: Page, id: number, shots: number): Promise<boolean> {
  const find = async (): Promise<Beast | undefined> => (await beastsOf(page)).find((q) => q.id === id)
  for (let k = 0; k < shots; k++) {
    // Apuntando con la mira: desde la cadera la bala se abre.
    const aimed = press(page, 128, 900)
    await page.waitForTimeout(400)
    const a = await find()
    const from = performance.now()
    await page.waitForTimeout(90)
    const b = await find()
    if (!a || !b) return false
    if (b.dead) return true
    const lapse = (performance.now() - from) / 1000
    const me = await page.evaluate(() => (window as unknown as { __amon: { player: () => { x: number; z: number } } }).__amon.player())
    const away = Math.hypot(b.x - me.x, b.z - me.z)
    // Lo dibujado va 100 ms atrás, y eso lo rebobina el servidor: se adelanta solo el vuelo.
    const lead = away / BULLET + 0.03
    await lookAt(page, b.x + (b.x - a.x) / lapse * lead, b.y + 0.75, b.z + (b.z - a.z) / lapse * lead)
    await use(page)
    await aimed
    await page.waitForTimeout(k % 5 === 4 ? 3600 : 700)
  }
  return (await find())?.dead ?? false
}

/** Pone uno, le saca la foto y devuelve su número. */
async function call(page: Page, name: string, kind: number): Promise<number> {
  const before = new Set((await beastsOf(page)).map((b) => b.id))
  server.command(`animal ${name}`)
  const all = await eventually(`${name}: aparece`, () => beastsOf(page), (list) => list.some((b) => b.kind === kind && !before.has(b.id)), 8000)
  const one = all.find((b) => b.kind === kind && !before.has(b.id))!
  await lookAt(page, one.x, one.y + 0.6, one.z)
  await page.waitForTimeout(250)
  await shot(page, `dia-${name}`)
  return one.id
}

/** Junta el cuerpo a hachazos. */
async function harvest(page: Page, id: number): Promise<void> {
  const body = (await beastsOf(page)).find((q) => q.id === id)!
  await walkTo(page, body.x, body.z, 1.5, 20_000)
  await select(page, 1)
  for (let k = 0; k < 20; k++) {
    await lookAt(page, body.x, body.y + 0.2, body.z)
    if (k === 1) await shot(page, 'dia-juntando')
    await use(page)
    await page.waitForTimeout(950)
    if (!(await beastsOf(page)).some((q) => q.id === id)) break
  }
  const state = await stateOf(page)
  const has = (item: number): number => state.inventory.reduce((sum, s) => sum + (s.item === item ? s.count : 0), 0)
  check('del cuerpo sale carne y cuero', has(RAW_MEAT) > 0 && has(LEATHER) > 0, { carne: has(RAW_MEAT), cuero: has(LEATHER) })
  check('terminado de juntar, desaparece', !(await beastsOf(page)).some((q) => q.id === id))
}

await scenario(`animales ${mode}`, [server], async () => {
  if (mode === 'con' || mode === 'sin') {
    const got = await siege(mode === 'con')
    console.log(mode, got)
    if (mode === 'con') check('con antorcha casi no lo lastiman', !got.died && got.lost <= 20, got)
    else check('sin antorcha lo matan o casi', got.died || got.lost >= 60, got)
    return
  }
  const page = await enter()
  server.command('time 11')
  await select(page, 2)
  const kind = { ciervo: 1, jabali: 3, oso: 5 }[mode]!
  const id = await call(page, mode, kind)
  const dead = await hunt(page, id, 10)
  await shot(page, `dia-${mode}-tiros`)
  const { hp } = await stateOf(page)
  if (mode === 'oso') check('el oso cae a tiros o te mata: nadie sale gratis', dead || hp <= 0, { dead, hp })
  else check(`${mode}: se lo puede matar a tiros`, dead, { hp })
  if (dead && hp > 0) await harvest(page, id)
})

/**
 * Las páginas en una partida de verdad, a mano: abrir el inventario, pasar a fabricar, al mapa y al equipo con la barra y con las
 * teclas, fabricar con la F, tirar y vestirse desde la ficha, filtrar la mochila y el mapa, y que irse cierre la caja. Deja capturas.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/paginas.ts <carpeta> [ancho]x[alto]
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createWorld, heightAt, sitesOf } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, look, openChrome, scenario, select, use } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-paginas')
const [width = 1440, height = 900] = (process.argv[3] ?? '1440x900').split('x').map(Number)
mkdirSync(folder, { recursive: true })
const SEED = 7
const SIZE = 2048
/** `ItemId`. */
const Item = { Hatchet: 2, Plan: 3, Bow: 4, Arrow: 6, Bandage: 8, Wood: 9, Stone: 10, Cloth: 13, Torch: 18, Scrap: 30, Metal: 31, SmallBox: 35, Coat: 68 } as const

interface View {
  panel: string; crafting: boolean; worn: number[]
  container: { pieceId: number } | null; build: { code: number } | null; target: { id: number } | null
  queue: { item: number; count: number }[]; inventory: { item: number; count: number }[]
}
const viewOf = (page: Page): Promise<View> => page.evaluate(() => (window as unknown as { __amon: { test: { state: () => unknown } } }).__amon.test.state() as View)
const have = (v: View, item: number): number => v.inventory.reduce((sum, s) => sum + (s.item === item ? s.count : 0), 0)
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}-${width}.jpg`), type: 'jpeg', quality: 88 })
const tab = (page: Page, name: string): Promise<void> => page.locator('.topbar button', { hasText: name }).click()
const at = (page: Page, panel: string, crafting = false): Promise<unknown> => eventually(`está en ${panel}${crafting ? ', fabricar' : ''}`, () => viewOf(page), (v) => v.panel === panel && v.crafting === crafting, 2000, (v) => [v.panel, v.crafting])
/** Lo que no entra en su caja o se sale de la pantalla. */
const cut = (page: Page): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#app *')].filter((e) => {
  // El marco dorado sale un poco del botón principal: no es un corte.
  if (e.matches('[type=submit], .menu .main') || e.closest('.compass, .compass-team, .atlas-view, .recipes, .preload') || getComputedStyle(e).display === 'inline') return false
  const r = e.getBoundingClientRect()
  return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || (e.children.length === 0 && e.scrollWidth > e.clientWidth + 1))
}).map((e) => `${e.tagName}.${e.className} «${(e.textContent ?? '').slice(0, 30)}»`))
async function whole(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(250)
  await shot(page, name)
  const bad = await cut(page)
  check(`${name}: nada cortado a ${width}×${height}`, bad.length === 0, bad.slice(0, 5))
}

const server = new TestServer(SEED, SIZE)
await scenario('páginas', [server], async () => {
  const world = createWorld({ seed: SEED, size: SIZE })
  // Un llano lejos de los lugares: ahí se puede apoyar la caja.
  const places = sitesOf(world)
  const flat = (x: number, z: number): boolean => places.every((s) => Math.hypot(s.x - x, s.z - z) > s.radius + 20) && heightAt(world, x, z) > 4 && [[4, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dz]) => Math.abs(heightAt(world, x + dx!, z + dz!) - heightAt(world, x, z)) < 0.25)
  let spot = { x: 0, z: 0 }
  for (let r = 0; r < 900 && !flat(spot.x, spot.z); r += 3) spot = { x: Math.cos(r) * r, z: Math.sin(r) * r }
  const inventory = Array.from({ length: 30 }, () => ({ item: 0, count: 0, extra: 0 }))
  const kit = [[0, Item.SmallBox, 1], [1, Item.Bow, 1], [2, Item.Hatchet, 1], [3, Item.Bandage, 3], [4, Item.Torch, 1], [5, Item.Plan, 1], [6, Item.Wood, 640], [7, Item.Stone, 220], [8, Item.Cloth, 95], [9, Item.Scrap, 60], [10, Item.Metal, 95], [11, Item.Arrow, 24]] as const
  for (const [slot, item, count] of kit) inventory[slot] = { item, count, extra: 0 }
  server.seedPlayers([{ name: 'Ana', at: { ...spot, y: heightAt(world, spot.x, spot.z) + 0.2, yaw: 0.6 }, inventory }])
  await server.start()
  const page = await openChrome('Ana', `localhost:${server.port}`, 1, { width, height })
  await page.goto(`http://localhost:${server.port}/?prueba=1`)
  await page.waitForSelector('.entry')
  await page.fill('input[name=name]', 'Ana')
  await whole(page, '1-menu')
  await page.click('button[type=submit]')
  await page.waitForSelector('.belt', { timeout: 60_000 })
  await page.waitForTimeout(2500)
  await whole(page, '2-hud')

  await page.keyboard.press('Tab')
  await at(page, 'inventory')
  await page.click('[data-slot="6"]')
  check('la ficha dice qué es', (await page.textContent('.item-info') ?? '').includes('Madera'))
  await whole(page, '3-inventario')
  await page.locator('.filters button', { hasText: 'Comida' }).click()
  check('el filtro apaga lo que no es', await page.locator('.inventory .dim').count() === 6)
  await page.locator('.filters button', { hasText: 'Todo' }).click()
  await page.locator('.item-do button', { hasText: 'Tirar la mitad' }).click()
  await eventually('tira la mitad', () => viewOf(page), (v) => have(v, Item.Wood) === 320, 3000, (v) => have(v, Item.Wood))

  // Soltar en el cartel de la barra rápida, o apenas arriba, es errarle a la casilla: no se tira.
  const from = await page.locator('[data-slot="7"]').boundingBox()
  const label = await page.locator('.quick-bar h3').boundingBox()
  if (!from || !label) throw new Error('no se ve la barra rápida')
  for (const y of [label.y + label.height / 2, label.y - 12]) {
    await page.mouse.move(from.x + 20, from.y + 20)
    await page.mouse.down()
    await page.mouse.move(label.x + 40, y, { steps: 5 })
    await page.mouse.up()
  }
  await page.waitForTimeout(500)
  check('soltar entre la mochila y la barra rápida no tira nada', have(await viewOf(page), Item.Stone) === 220)

  await tab(page, 'Fabricación')
  await at(page, 'inventory', true)
  await page.locator('.crafting nav button', { hasText: 'Ropa' }).click()
  await page.locator('.recipes li button', { hasText: 'Campera' }).click()
  await page.keyboard.press('KeyF')
  await eventually('la F fabrica', () => viewOf(page), (v) => have(v, Item.Cloth) === 45, 3000, (v) => have(v, Item.Cloth))
  await page.locator('.crafting nav button', { hasText: 'Todo' }).click()
  await page.locator('.recipes li button', { hasText: 'Flecha' }).click()
  await page.locator('.amount button').last().click()
  check('la cantidad sube de a una', await page.textContent('.amount b') === '2')
  await whole(page, '4-fabricar')
  await page.fill('.crafting input', 'frf')
  check('escribiendo en el buscador la F es una letra', have(await viewOf(page), Item.Cloth) === 45 && await page.inputValue('.crafting input') === 'frf')
  await page.keyboard.press('Escape')
  await at(page, 'none')

  await page.keyboard.press('KeyG')
  await at(page, 'map')
  await eventually('el mapa se pinta', () => page.evaluate(() => document.querySelector('.atlas-here p')?.textContent ?? ''), (t) => t === '', 40_000, (t) => t)
  await whole(page, '5-mapa')
  const sites = await page.locator('.atlas-site').count()
  await page.locator('.layer-0').click()
  check('se tapan los lugares', sites > 0 && await page.locator('.atlas-site').count() === 0, sites)
  await page.locator('.layer-0').click()
  await page.click('.atlas-center')
  await whole(page, '6-mapa-cerca')
  await page.keyboard.press('KeyU')
  await at(page, 'team')
  await whole(page, '7-equipo')
  await page.keyboard.press('Tab')
  await at(page, 'inventory')
  await eventually('la campera está lista', () => viewOf(page), (v) => have(v, Item.Coat) === 1, 16_000)
  await page.click(`[data-slot="${(await viewOf(page)).inventory.findIndex((s) => s.item === Item.Coat)}"]`)
  await page.keyboard.press('KeyF')
  await eventually('la F se la pone', () => viewOf(page), (v) => v.worn[1] === Item.Coat, 3000, (v) => v.worn)
  await page.keyboard.press('Tab')
  await at(page, 'none')

  // Una caja: fabricar no la cierra; irse al mapa, sí.
  await look(page, 0.6, -0.55)
  await select(page, 0)
  await eventually('se puede poner la caja', () => viewOf(page), (v) => v.build?.code === 0, 3000, (v) => v.build)
  await use(page)
  await eventually('mira la caja', () => viewOf(page), (v) => v.target !== null, 3000)
  await page.keyboard.press('KeyE')
  await eventually('la abre', () => viewOf(page), (v) => v.container !== null, 3000)
  await page.locator('[data-slot="7"]').click({ modifiers: ['Shift'] })
  await eventually('Shift y clic guarda', () => viewOf(page), (v) => have(v, Item.Stone) === 0, 3000)
  await whole(page, '8-caja')
  await tab(page, 'Fabricación')
  await at(page, 'inventory', true)
  check('fabricando la caja sigue abierta', (await viewOf(page)).container !== null)
  await tab(page, 'Mapa')
  await at(page, 'map')
  check('en el mapa ya no', (await viewOf(page)).container === null)
  await page.keyboard.press('KeyG')
  await at(page, 'none')
})

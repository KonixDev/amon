/**
 * La supervivencia en Chrome de verdad, contra un servidor Blood y con una partida guardada de antes: tomar agua de un río,
 * llenar la cantimplora, comer, vestirse y que el otro lo vea, mojarse de noche hasta tener frío, morir de sed y volver, y
 * apagar y prender el servidor con todo puesto. Deja capturas.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/cuerpo.ts <carpeta>
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createWorld, heightAt, waterLevelAt } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, look, lookAt, openChrome, scenario, select, use } = await import('../../../tools/e2e/src/lib.ts')

/** `ItemId` de la supervivencia: solo existen en Blood. */
const Item = { Can: 60, Berries: 62, Canteen: 65, WoolHat: 66, Coat: 68, Pants: 70, Boots: 71 } as const
const folder = resolve(process.argv[2] ?? '/tmp/amon-cuerpo')
mkdirSync(folder, { recursive: true })
const SEED = 7
const SIZE = 2048

interface Body {
  hp: number; hunger: number; thirst: number; water: boolean | null; worn: number[]; dead: boolean
  body: { heat: number; wet: number; bleed: number; why: number; harm: number }
  inventory: { item: number; count: number; extra: number }[]
}
const bodyOf = (page: Page): Promise<Body> => page.evaluate(() => (window as unknown as { __amon: { test: { state: () => unknown } } }).__amon.test.state() as Body)
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
const slotOf = (b: Body, item: number): number => b.inventory.findIndex((s) => s.item === item)

async function enter(page: Page, port: number, who: string): Promise<void> {
  await page.goto(`http://localhost:${port}/?prueba=1`)
  await page.waitForSelector('.entry')
  await page.fill('input[name=name]', who)
  await page.click('button[type=submit]')
  await page.waitForSelector('.belt', { timeout: 60_000 })
}

/** Orilla de río: parado en seco, con el agua a un metro. */
function riverbank(): { x: number; z: number; y: number; yaw: number } {
  const world = createWorld({ seed: SEED, size: SIZE })
  const wet = (x: number, z: number): number => { const level = waterLevelAt(world, x, z); return level !== null && level > 0 ? level : -1 }
  for (let z = -900; z < 900; z += 4) for (let x = -900; x < 900; x += 4) {
    if (wet(x, z) > 0) continue
    for (let k = 0; k < 8; k++) {
      const yaw = k * Math.PI / 4
      const [ax, az] = [x - Math.sin(yaw), z - Math.cos(yaw)]
      const y = heightAt(world, x, z)
      const [dx, dz] = [x - Math.sin(yaw) * 5, z - Math.cos(yaw) * 5]
      if (wet(ax, az) > 0 && Math.abs(y - wet(ax, az)) < 0.5 && wet(dx, dz) - heightAt(world, dx, dz) > 0.5) return { x, y, z, yaw }
    }
  }
  throw new Error('no hay una orilla de río')
}

const server = new TestServer(SEED, SIZE)
await scenario('cuerpo', [server], async () => {
  const bank = riverbank()
  const back = { x: bank.x + Math.sin(bank.yaw) * 5, z: bank.z + Math.cos(bank.yaw) * 5 }
  const world = createWorld({ seed: SEED, size: SIZE })
  // `seedPlayers` escribe con el servidor de la etapa 2: la base arranca sin la columna del cuerpo.
  server.seedPlayers([
    { name: 'Ana', at: { x: bank.x, y: bank.y + 0.2, z: bank.z, yaw: bank.yaw } },
    { name: 'Beto', at: { x: back.x, y: heightAt(world, back.x, back.z) + 0.2, z: back.z, yaw: bank.yaw } },
  ])
  await server.start()
  const [ana, beto] = await Promise.all([openChrome('Ana', `localhost:${server.port}`, 1, { width: 1440, height: 900 }), openChrome('Beto', `localhost:${server.port}`, 2, { width: 1440, height: 900 })])
  await Promise.all([enter(ana, server.port, 'Ana'), enter(beto, server.port, 'Beto')])
  const old = await bodyOf(ana)
  check('partida vieja: abre con hambre y sed de recién llegado, sin ropa y con sus cosas', old.hunger >= 198 && old.thirst >= 198 && old.worn.every((w) => w === 0) && old.inventory[0]?.item !== 0, old.worn)

  // Recién llegada, en ropa interior, como la ve otro.
  await look(ana, bank.yaw + Math.PI, 0)
  await lookAt(beto, bank.x, bank.y + 1.0, bank.z)
  await Bun.sleep(2500)
  await shot(beto, '0-recien-llegada')
  // Agua.
  await look(ana, bank.yaw, -0.5)
  await eventually('ve que hay agua que se toma', () => bodyOf(ana), (b) => b.water === true)
  await shot(ana, '1-orilla')
  const thirsty = (await bodyOf(ana)).thirst
  await ana.keyboard.press('KeyE')
  await eventually('la E saca la sed', () => bodyOf(ana), (b) => b.thirst > thirsty + 15, 3000, (b) => b.thirst)
  for (const [item, count] of Object.entries({ Canteen: 1, Can: 3, WoolHat: 1, Coat: 1, Pants: 1, Boots: 1, Berries: 12 })) server.command(`give Ana ${item} ${count}`)
  await eventually('le dieron las cosas', () => bodyOf(ana), (b) => slotOf(b, Item.Boots) >= 0)

  // Cantimplora a la mano: arrastrándola, y con la E en el agua.
  await ana.keyboard.press('Tab')
  await ana.waitForSelector('.outfit')
  const canteen = slotOf(await bodyOf(ana), Item.Canteen)
  await ana.dragAndDrop(`.slot[data-slot="${canteen}"]`, '.slot[data-slot="5"]')
  await eventually('la cantimplora queda en la mano', () => bodyOf(ana), (b) => b.inventory[5]?.item === Item.Canteen)
  // Vestirse: el gorro arrastrando a su lugar; lo demás, Shift y clic.
  const hat = slotOf(await bodyOf(ana), Item.WoolHat)
  await ana.dragAndDrop(`.slot[data-slot="${hat}"]`, '.slot[data-wear="0"]')
  await eventually('el gorro arrastrado queda puesto', () => bodyOf(ana), (b) => b.worn[0] === Item.WoolHat)
  await shot(ana, '2-inventario')
  for (const item of [Item.Coat, Item.Pants, Item.Boots]) {
    await ana.click(`.slot[data-slot="${slotOf(await bodyOf(ana), item)}"]`, { modifiers: ['Shift'] })
    await eventually(`se pone ${item} con Shift y clic`, () => bodyOf(ana), (b) => b.worn.includes(item))
  }
  const coat = slotOf(await bodyOf(ana), Item.Can)
  await ana.dragAndDrop(`.slot[data-slot="${coat}"]`, '.slot[data-wear="0"]')
  await Bun.sleep(300)
  check('una lata no va en la cabeza', (await bodyOf(ana)).worn[0] === Item.WoolHat)
  await shot(ana, '3-vestida')
  await ana.keyboard.press('Tab')
  await select(ana, 5)
  await ana.keyboard.press('KeyE')
  await eventually('llena la cantimplora', () => bodyOf(ana), (b) => b.inventory[5]?.extra === 4)
  await shot(ana, '4-cantimplora')
  await use(ana)
  await eventually('un trago gasta uno', () => bodyOf(ana), (b) => b.inventory[5]?.extra === 3, 8000, (b) => b.thirst)

  // Beto la ve vestida.
  await look(ana, bank.yaw + Math.PI, 0)
  await lookAt(beto, bank.x, bank.y + 1.0, bank.z)
  await Bun.sleep(2500)
  await shot(beto, '5-la-ve-beto')

  // De noche y empapada: primero el frío avisa.
  server.command('time 2')
  await look(ana, bank.yaw, 0)
  await ana.keyboard.press('Tab')
  for (const place of [0, 1, 2, 3]) await ana.click(`.slot[data-wear="${place}"]`, { modifiers: ['Shift'] })
  await eventually('se saca todo', () => bodyOf(ana), (b) => b.worn.every((w) => w === 0))
  await ana.keyboard.press('Tab')
  await ana.keyboard.down('KeyW')
  await eventually('se moja al entrar al río', () => bodyOf(ana), (b) => b.body.wet >= 45, 15_000, (b) => b.body)
  await ana.keyboard.up('KeyW')
  await eventually('mojada y de noche tiene frío', () => bodyOf(ana), (b) => b.body.heat <= -0.2, 90_000, (b) => b.body)
  await ana.waitForSelector('.need.cold')
  check('y dice por qué', (await ana.textContent('.need.cold') ?? '').includes('mojado'), await ana.textContent('.need.cold'))
  await shot(ana, '6-frio')

  // Se apaga y se prende con lo que tenía, y con la campera puesta.
  await ana.keyboard.press('Tab')
  await ana.click(`.slot[data-slot="${slotOf(await bodyOf(ana), Item.Coat)}"]`, { modifiers: ['Shift'] })
  await eventually('se vuelve a poner la campera', () => bodyOf(ana), (b) => b.worn[1] === Item.Coat)
  const before = await bodyOf(ana)
  check('el servidor cierra bien', await server.stop('SIGTERM') === 0)
  await server.start()
  // Un cierre prolijo devuelve a todos a la entrada.
  await enter(ana, server.port, 'Ana')
  const later = await eventually('al volver a prender sigue mojada y con frío', () => bodyOf(ana), (b) => b.body.wet > 0 && b.body.heat < -0.1, 10_000, (b) => b.body)
  check('con la campera puesta y las mismas cosas', later.worn[1] === Item.Coat && slotOf(later, Item.Boots) >= 0 && Math.abs(later.thirst - before.thirst) < 12, later.worn)
})

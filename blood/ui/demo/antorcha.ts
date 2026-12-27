/**
 * La antorcha en dos Chrome, contra un servidor Blood: Ana la prende y la apaga con el clic derecho de verdad, Beto lo ve,
 * se guarda, se la saca, se mete al agua y no prende. Deja capturas de noche y de día.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/antorcha.ts <carpeta>
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { createWorld, forestAt, heightAt, sitesOf, waterLevelAt } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, lookAt, named, openChrome, scenario, select, stateOf, submitEntry, waitForGame, walkTo } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-antorcha')
mkdirSync(folder, { recursive: true })
const LIT = 128
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })

/** Una orilla llana con agua honda cerca: se camina desde seco hasta no hacer pie. */
const world = createWorld({ seed: 7, size: 2048 })
function shore(): { x: number; y: number; z: number; toX: number; toZ: number } {
  for (let x = -800; x <= 800; x += 16) for (let z = -800; z <= 800; z += 16) {
    const h = heightAt(world, x, z)
    if (h < 0.8 || h > 5 || waterLevelAt(world, x, z) !== null || forestAt(world, x, z, h) > 0.3 || sitesOf(world).some((s) => Math.hypot(s.x - x, s.z - z) < 150)) continue
    for (let a = 0; a < 8; a++) {
      const [dx, dz] = [Math.cos(a * Math.PI / 4), Math.sin(a * Math.PI / 4)]
      const end = (waterLevelAt(world, x + dx * 38, z + dz * 38) ?? -99) - heightAt(world, x + dx * 38, z + dz * 38)
      const back = heightAt(world, x - dx * 8, z - dz * 8)
      if (end > 2.2 && Math.abs(back - h) < 3) return { x, y: h, z, toX: x + dx * 38, toZ: z + dz * 38 }
    }
  }
  throw new Error('no hay una orilla así')
}
const spot = shore()
const inventory = createInventory(30)
inventory[0] = { item: ItemId.Torch, count: 1, extra: 0 }
inventory[1] = { item: ItemId.Rock, count: 1, extra: 0 }

/** El clic derecho del mouse, con el juego ya dueño de él. */
async function rightClick(page: Page): Promise<void> {
  await page.bringToFront()
  await page.mouse.down({ button: 'right' })
  await page.waitForTimeout(60)
  await page.mouse.up({ button: 'right' })
}
const own = async (page: Page): Promise<boolean> => ((await stateOf(page)) as unknown as { torch: boolean }).torch
const words = (page: Page): Promise<string> => page.evaluate(() => document.body.innerText)

const server = new TestServer(7, 2048)
await scenario('antorcha', [server], async () => {
  const at = (side: number): { x: number; y: number; z: number; yaw: number } => ({ x: spot.x + side, y: spot.y + 0.4, z: spot.z, yaw: 0 })
  server.seedPlayers([{ name: 'Ana', at: at(0), inventory }, { name: 'Beto', at: at(3.5), inventory }])
  await server.start()
  server.command('time 23:30')
  const host = `localhost:${server.port}`
  // Beto obedece órdenes y es quien mira; Ana juega con el mouse y el teclado.
  const [ana, beto] = await Promise.all([openChrome('Ana', host, 1, { width: 1440, height: 900 }), openChrome('Beto', host, 2, { width: 1440, height: 900 })])
  const enter = async (page: Page, name: string, query: string): Promise<void> => {
    await page.goto(`http://${host}/${query}`)
    await submitEntry(page, name)
  }
  await Promise.all([enter(beto, 'Beto', '?prueba=1').then(() => waitForGame(beto, 'Beto', 60_000)), enter(ana, 'Ana', '').then(() => ana.waitForSelector('.pause', { timeout: 60_000 }))])
  await select(beto, 0)
  const seen = async (): Promise<boolean> => (((named(await stateOf(beto), 'Ana') as unknown as { flags: number } | undefined)?.flags ?? 0) & LIT) !== 0
  const says = async (text: string): Promise<boolean> => (await words(ana)).includes(text)
  const a = named(await stateOf(beto), 'Ana')!
  await lookAt(beto, a.x, a.y + 1.2, a.z)

  await ana.bringToFront()
  await ana.mouse.click(1000, 300)
  await ana.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 })
  await ana.waitForSelector('.pause', { state: 'detached', timeout: 5000 })
  await ana.waitForTimeout(600)
  check('sale apagada y el cartel dice con qué se prende', !await seen() && await says('Prender la antorcha'))
  await shot(ana, '1-apagada')
  await rightClick(ana)
  await eventually('clic derecho: Beto la ve prendida', seen, (lit) => lit, 4000)
  await eventually('y el cartel pasa a apagar', () => says('Apagar la antorcha'), (ok) => ok, 4000)
  await ana.waitForTimeout(700)
  await shot(ana, '2-prendida')
  await shot(beto, '3-la-de-ana-vista-por-beto')
  await ana.keyboard.press('Digit2')
  await eventually('guardada, Beto no la ve', seen, (lit) => !lit, 4000)
  await ana.keyboard.press('Digit1')
  await eventually('al sacarla sigue prendida', seen, (lit) => lit, 4000)
  server.command('time 12:00')
  await ana.waitForTimeout(2500)
  await shot(ana, '4-de-dia')
  await shot(beto, '5-de-dia-vista-por-beto')
  await rightClick(ana)
  await eventually('clic derecho: se apaga', seen, (lit) => !lit, 4000)
  await eventually('y el cartel vuelve a prender', () => says('Prender la antorcha'), (ok) => ok, 4000)

  // El agua, con órdenes: hay que llegar caminando hasta no hacer pie.
  await enter(ana, 'Ana', '?prueba=1')
  await waitForGame(ana, 'Ana', 60_000)
  await select(ana, 0)
  const click = (): Promise<void> => ana.evaluate(() => { (window as unknown as { __amon: { test: { rightClick(): void } } }).__amon.test.rightClick() })
  await click()
  await eventually('se prende antes de entrar al agua', () => own(ana), (lit) => lit, 4000)
  await walkTo(ana, spot.toX, spot.toZ, 2, 14_000)
  await eventually('nadando se apaga', () => own(ana), (lit) => !lit, 3000)
  await click()
  await eventually('en el agua no prende y dice por qué', () => says('En el agua no prende'), (ok) => ok, 4000)
  check('y sigue apagada', !await own(ana) && !await seen())
  await shot(ana, '6-en-el-agua')
})

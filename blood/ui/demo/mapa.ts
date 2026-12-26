/**
 * El mapa en Chrome de verdad, contra un servidor Blood: abrirlo caminando, acercar, arrastrar, marcar, centrar, cerrar con
 * Escape, morir y volver a entrar. Mide cuánto tarda en estar listo y en abrirse, y deja capturas.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/mapa.ts <carpeta> [semilla:tamaño,semilla:tamaño…]
 *
 * Varios mundos corren a la vez, en calidad baja y sin exigir tiempos: la placa de video es una sola. Con uno solo se mide.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory, createStarterInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { createWorld, findSpawn, heightAt } = await import('../../../shared/src/worldgen/index.ts')
const { TestServer, check: checkAll, eventually, lookAt, look, openChrome, scenario, select, stateOf, use, walkTo } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-mapa')
const worlds = (process.argv[3] ?? '7:4096,1234:2048,94113867:8192').split(',').map((w) => w.split(':').map(Number) as [number, 2048 | 4096 | 8192])
mkdirSync(folder, { recursive: true })
const alone = worlds.length === 1

interface MapInfo {
  open: boolean; cell: string; ready: number; ms: number | null; x: number; z: number; scale: number
  left: number; top: number; width: number; height: number; follow: boolean; pictures: number; notes: string
}
interface Handle { map: () => MapInfo; player: () => { x: number; z: number; dead: boolean }; marks: { enter: number; playable: number | null }; stats: () => { fps: number } }
const mapOf = (page: Page): Promise<MapInfo> => page.evaluate(() => (window as unknown as { __amon: Handle }).__amon.map())
const playerOf = (page: Page) => page.evaluate(() => (window as unknown as { __amon: Handle }).__amon.player())
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
const locked = (page: Page): Promise<boolean> => page.evaluate(() => document.pointerLockElement !== null)

/** Cuadros de `ms` milisegundos: el promedio, el peor y cuántos pasaron de 34. */
const frames = (page: Page, ms: number): Promise<{ fps: number; worst: number; slow: number }> => page.evaluate((limit) => new Promise((done) => {
  const gaps: number[] = []
  const start = performance.now()
  let last = start
  const next = (): void => {
    const now = performance.now()
    gaps.push(now - last)
    last = now
    if (now - start < limit) requestAnimationFrame(next)
    else done({ fps: Math.round(gaps.length / (now - start) * 1000), worst: Math.round(Math.max(...gaps)), slow: gaps.filter((g) => g > 34).length })
  }
  requestAnimationFrame(next)
}), ms)

/** Aprieta la tecla adentro de la página y espera a que el mapa esté pintado: milisegundos. */
const openTime = (page: Page): Promise<number> => page.evaluate(() => new Promise((done) => {
  requestAnimationFrame(() => {
    const start = performance.now()
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG' }))
    requestAnimationFrame(() => { const channel = new MessageChannel(); channel.port1.onmessage = () => { done(performance.now() - start) }; channel.port2.postMessage(0) })
  })
}))

/** Huella de la lámina entera más gruesa. */
const print = (page: Page): Promise<string> => page.evaluate(() => {
  const canvas = document.querySelector<HTMLCanvasElement>('.atlas-picture canvas')!
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  let h = 0
  for (let i = 0; i < data.length; i += 4) h = Math.imul(h ^ data[i]! ^ data[i + 1]! << 8 ^ data[i + 2]! << 16, 0x01000193)
  return (h >>> 0).toString(16)
})

async function enter(page: Page, port: number, who = 'Ana', scripted = false): Promise<void> {
  await page.goto(`http://localhost:${port}/?${alone ? '' : 'calidad=low&'}${scripted ? 'prueba=1' : ''}`)
  await page.waitForSelector('.entry')
  await page.fill('input[name=name]', who)
  await page.click('button[type=submit]')
  await page.waitForSelector(scripted ? '.belt' : '.pause', { timeout: 60_000 })
}
const play = async (page: Page): Promise<void> => {
  await page.mouse.click(1000, 450)
  await page.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 })
}

const servers = worlds.map(([seed, size]) => new TestServer(seed, size))
await scenario('mapa', servers, async () => {
  const prints: string[] = []
  await Promise.all(worlds.map(async ([seed, size], n) => {
    const server = servers[n]!
    const check = (what: string, ok: boolean, extra?: unknown): void => { checkAll(`${seed}: ${what}`, ok, extra) }
    const name = (what: string): string => `${seed}-${size / 1024}km-${what}`
    // Las dos en una playa, a seis metros; Ana con una bolsa de dormir en la tercera casilla.
    const world = createWorld({ seed, size })
    const spawn = findSpawn(world, 0)
    const beside = { x: spawn.x + Math.cos(spawn.yaw) * 6, z: spawn.z - Math.sin(spawn.yaw) * 6 }
    const bag = createInventory(30)
    bag[2] = { item: ItemId.SleepingBag, count: 1, extra: 0 }
    server.seedPlayers([
      { name: 'Ana', at: { x: spawn.x, y: spawn.y + 0.2, z: spawn.z, yaw: spawn.yaw }, hp: 15, inventory: bag },
      { name: 'Beto', at: { ...beside, y: heightAt(world, beside.x, beside.z) + 0.2, yaw: spawn.yaw }, inventory: createStarterInventory('prueba') },
    ])
    await server.start()
    const page = await openChrome('Ana', `localhost:${server.port}`, 1, { width: 1440, height: 900 })
    await enter(page, server.port, 'Ana', true)
    await select(page, 2)
    await look(page, spawn.yaw, -0.6)
    await page.waitForTimeout(400)
    await use(page)
    await eventually(`${seed}: puso la bolsa de dormir`, () => stateOf(page), (st) => st.inventory[2]?.item !== ItemId.SleepingBag)
    await enter(page, server.port)
    await play(page)
    const early = await frames(page, 2000)
    const ready = await eventually(`${seed}: el mapa está listo a los pocos segundos`, () => mapOf(page), (m) => m.ready === 1, 20_000)
    const calm = await frames(page, 2000)
    console.log(`${seed}: listo a los ${Math.round(ready.ms ?? -1)} ms de poder jugar · calculando ${JSON.stringify(early)} · después ${JSON.stringify(calm)}`)
    await shot(page, name('0-hud'))

    // Abrirlo caminando: los pies siguen.
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(400)
    const from = await playerOf(page)
    const took = await openTime(page)
    check('abrirlo no traba', took < 50 || !alone, `${took.toFixed(1)} ms`)
    await page.waitForTimeout(1200)
    const to = await playerOf(page)
    check('se sigue caminando con el mapa abierto', Math.hypot(to.x - from.x, to.z - from.z) > 2, Math.hypot(to.x - from.x, to.z - from.z))
    check('suelta el mouse', !await locked(page))
    await shot(page, name('1-abierto'))
    prints[n] = await print(page)
    await page.keyboard.press('KeyG')
    await page.waitForTimeout(500)
    const after = await playerOf(page)
    check('la G lo cierra, vuelve a tomar el mouse y se sigue caminando', !(await mapOf(page)).open && await locked(page) && Math.hypot(after.x - to.x, after.z - to.z) > 0.8)
    await page.keyboard.up('KeyW')

    // Acercar hacia el cursor.
    await page.keyboard.press('KeyG')
    await page.waitForSelector('.atlas')
    let m = await mapOf(page)
    const spot = { x: 900, y: 380 }
    const under = (i: MapInfo): [number, number] => [i.x + (spot.x - i.left - i.width / 2) / i.scale, i.z + (spot.y - i.top - i.height / 2) / i.scale]
    await page.mouse.move(spot.x, spot.y)
    const point = under(m)
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120)
    await page.waitForTimeout(150)
    m = await mapOf(page)
    check('la rueda acerca hacia el cursor', Math.hypot(under(m)[0] - point[0], under(m)[1] - point[1]) < 40 && m.scale > ready.scale, m.scale)
    await page.waitForTimeout(1500)
    await shot(page, name('2-acercado'))
    const zoomed = await frames(page, 700)

    // Arrastrar.
    const { x: dragX } = m
    await page.mouse.down()
    await page.mouse.move(spot.x - 200, spot.y + 60, { steps: 12 })
    const drag = await frames(page, 300)
    await page.mouse.up()
    m = await mapOf(page)
    check('arrastrar mueve', Math.abs(m.x - dragX - 200 / m.scale) < 2, { x: m.x - dragX, quieto: zoomed, arrastrando: drag })

    // Marcas: hasta cinco, y el clic derecho encima saca.
    for (let i = 0; i < 6; i++) await page.mouse.click(500 + i * 90, 300 + (i % 2) * 130, { button: 'right' })
    check('entran cinco marcas y la sexta avisa', (await mapOf(page)).notes.match(/m /g)?.length === 5 && await page.locator('.atlas-here p', { hasText: '5 marcas' }).count() === 1)
    await page.mouse.click(500, 300, { button: 'right' })
    check('el clic derecho encima saca', (await mapOf(page)).notes.match(/m /g)?.length === 4)
    await shot(page, name('3-marcas'))

    // Centrar.
    await page.click('.atlas-center')
    await page.waitForTimeout(1500)
    m = await mapOf(page)
    const me = await playerOf(page)
    check('centra en el personaje', m.follow && Math.hypot(m.x - me.x, m.z - me.z) < 2 && await page.locator('.atlas-me i').isVisible(), [m.x - me.x, m.z - me.z])
    await shot(page, name('4-centrado'))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)
    check('Escape cierra y se sigue jugando', !(await mapOf(page)).open && await locked(page))
    await shot(page, name('5-brujula'))

    // Morir: queda anotado, también al recargar la página.
    const where = await playerOf(page)
    const beto = await openChrome('Beto', `localhost:${server.port}`, 2, { width: 640, height: 400 })
    await enter(beto, server.port, 'Beto', true)
    // De cerca: que no los tape una loma.
    const away = await walkTo(beto, where.x, where.z, 1.3, 10_000)
    await select(beto, 4)
    for (let i = 0; i < 30 && !(await playerOf(page)).dead; i++) {
      const at = await page.evaluate(() => (window as unknown as { __amon: { player: () => { x: number; y: number; z: number } } }).__amon.player())
      await lookAt(beto, at.x, at.y + 1.1, at.z)
      await use(beto)
      await beto.waitForTimeout(350)
    }
    check('Beto la mató', (await playerOf(page)).dead, { away, balas: (await stateOf(beto)).inventory[4] })
    await shot(beto, name('beto'))
    await beto.close()
    await page.bringToFront()
    await page.waitForSelector('.death', { timeout: 8000 })
    await page.locator('.death button').first().click()
    await page.waitForSelector('.death', { state: 'detached' })
    await page.waitForTimeout(800)
    await enter(page, server.port)
    await play(page)
    await eventually(`${seed}: el mapa vuelve a estar`, () => mapOf(page), (i) => i.ready === 1, 20_000)
    await page.keyboard.press('KeyG')
    await page.waitForTimeout(500)
    m = await mapOf(page)
    const died = /d (\S+) (\S+)/.exec(m.notes)
    check('la última muerte y las marcas siguen al volver a entrar', died !== null && Math.hypot(Number(died[1]) - where.x, Number(died[2]) - where.z) < 3 && m.notes.match(/m /g)?.length === 4, m.notes)
    await shot(page, name('6-despues-de-morir'))
    if (n === 0) {
      check('la misma semilla da el mismo mapa', await print(page) === prints[n])
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(400)
      await shot(page, name('7-angosto'))
    }
    await page.close()
    await server.stop('SIGTERM')
  }))
  checkAll('cada semilla da otro mapa', new Set(prints).size === worlds.length, prints)
})

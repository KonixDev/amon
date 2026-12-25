/**
 * Teclado y mouse de verdad con mala red (75 ms por lado y llegada a ráfagas), inventario arrastrando, morir y
 * volver a tomar el mouse, y un servidor que vuelve con otro mundo.
 */
import { join } from 'node:path'
import type { Page } from 'playwright'
import { Button, ItemId } from '@amon/shared/protocol'
import { createWorld, heightAt } from '@amon/shared/worldgen'
import {
  TestServer, check, closeAll, eventually, lookAt, named, openChrome, press, scenario, select, shot, stateOf, submitEntry, use, waitForGame,
} from './lib.ts'
import type { Amon } from './lib.ts'
import { findPlace } from './lugar.ts'

const SEED = 7
const SIZE = 2048
const LAG_MS = 75
const BURST_MS = 100

const world = createWorld({ seed: SEED, size: SIZE })
const server = new TestServer(SEED, SIZE)
const place = findPlace(world)
const { away } = place
const at = (forward: number, side: number) => {
  const x = place.x + away.x * forward - away.z * side
  const z = place.z + away.z * forward + away.x * side
  return { x, y: heightAt(world, x, z) + 0.3, z }
}

/** Reenvía al servidor con demora. Una cola por lado: como en un WebSocket de verdad, nada se adelanta. */
const slow = Bun.serve<{ up: WebSocket; queue: Uint8Array[] }>({
  port: 0,
  async fetch(request, s) {
    if (request.headers.get('upgrade')) {
      const up = new WebSocket(`ws://localhost:${server.port}/ws`)
      up.binaryType = 'arraybuffer'
      return s.upgrade(request, { data: { up, queue: [] } }) ? undefined : new Response('', { status: 400 })
    }
    return fetch(`http://localhost:${server.port}${new URL(request.url).pathname}`)
  },
  websocket: {
    open(ws) {
      const { up, queue } = ws.data
      up.onmessage = (event) => {
        queue.push(new Uint8Array(event.data as ArrayBuffer))
        const now = Date.now()
        setTimeout(() => {
          const next = queue.shift()
          if (next) ws.send(next)
        }, Math.ceil((now + LAG_MS) / BURST_MS) * BURST_MS - now)
      }
    },
    message(ws, data) {
      const copy = new Uint8Array(data as Buffer)
      // El saludo puede llegar antes de que abra el otro lado: espera su turno.
      const { up } = ws.data
      const send = (): void => { if (up.readyState === WebSocket.OPEN) up.send(copy) }
      setTimeout(() => {
        if (up.readyState === WebSocket.CONNECTING) up.addEventListener('open', send)
        else send()
      }, LAG_MS)
    },
    close(ws) { ws.data.up.close() },
  },
})

const playerOf = (page: Page) => page.evaluate(() => {
  const { __amon: amon } = window as unknown as Amon
  return { ...amon.player()!, net: amon.net()! }
})

async function keyboard(page: Page): Promise<void> {
  await page.waitForSelector('.pause', { timeout: 40_000 })
  await shot(page, '30-pausa')
  await page.click('.pause')
  await page.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 })
  await Bun.sleep(1200)
  const start = await playerOf(page)
  await page.keyboard.down('KeyW')
  await page.keyboard.down('ShiftLeft')
  await page.mouse.move(700, 380)
  await page.mouse.move(780, 380)
  await Bun.sleep(1500)
  const run = await playerOf(page)
  await page.evaluate(() => { window.dispatchEvent(new Event('blur')) })
  await Bun.sleep(600)
  const stopped = await playerOf(page)
  await Bun.sleep(300)
  const end = await playerOf(page)
  check('teclado: corre', Math.hypot(run.x - start.x, run.z - start.z) > 3, Math.hypot(run.x - start.x, run.z - start.z))
  check('teclado: el mouse gira', run.yaw !== start.yaw)
  check('perder el foco frena', Math.hypot(end.x - stopped.x, end.z - stopped.z) < 0.01)
  check('150 ms y ráfagas: predicción exacta', end.net.rtt >= 2 * LAG_MS - 10 && end.net.lastError < 0.01, end.net)
  await page.keyboard.press('KeyT')
  await page.keyboard.type('hola a todos')
  await page.keyboard.press('Enter')
  await eventually('chat', () => page.evaluate(() => document.querySelector('.chat')?.textContent ?? ''), (text) => text.includes('hola a todos'), 3000)
}

async function inventory(page: Page): Promise<void> {
  await page.keyboard.press('Tab')
  await Bun.sleep(200)
  await shot(page, '31-inventario')
  const from = await page.locator('[data-slot="6"]').boundingBox()
  const to = await page.locator('[data-slot="20"]').boundingBox()
  if (!from || !to) throw new Error('no se ve el inventario')
  await page.mouse.move(from.x + 20, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(to.x + 20, to.y + 20, { steps: 4 })
  await page.mouse.up()
  await eventually('arrastrar mueve', () => stateOf(page), (s) => s.inventory[20]!.item === ItemId.Arrow && s.inventory[6]!.item === ItemId.None, 2000)
  await page.keyboard.press('Tab')
}

await scenario('teclado', [server], async () => {
  // Caro va al costado, de espaldas y con poca vida: después le toca morir.
  server.seedPlayers([
    { name: 'Ana', at: { ...at(0, 0), yaw: Math.atan2(-away.x, -away.z) } },
    { name: 'Caro', at: { ...at(5, 12), yaw: Math.atan2(away.z, -away.x) }, hp: 20 },
  ])
  await server.start()
  const hosts = [`localhost:${server.port}`, `localhost:${slow.port}`] as const
  const [ana, caro] = await Promise.all([openChrome('Ana', hosts[0], 1), openChrome('Caro', hosts[1], 2)])
  await Promise.all([ana.goto(`http://${hosts[0]}/?prueba=1`), caro.goto(`http://${hosts[1]}/`)])
  await Promise.all([submitEntry(ana, 'Ana'), submitEntry(caro, 'Caro')])
  await waitForGame(ana, 'Ana')
  await Promise.all([keyboard(caro), inventory(ana)])

  // Como un trackpad: muchos eventos chicos seguidos.
  for (let i = 0; i < 40; i++) await caro.mouse.wheel(0, 4)
  await Bun.sleep(900)
  const slot = await caro.evaluate(() => [...document.querySelectorAll('.belt .slot')].findIndex((e) => e.classList.contains('selected')))
  const seen = named(await stateOf(ana), 'Caro')?.item
  const belt = [ItemId.Rock, ItemId.StoneHatchet, ItemId.BuildingPlan, ItemId.Bow, ItemId.Pistol9mm, ItemId.Bandage]
  check('tras la rueda, los dos lados tienen la misma arma', slot >= 0 && seen === belt[slot], { slot, seen })

  await select(ana, 4)
  let shots = 0
  for (; shots < 12 && !await caro.locator('.death').isVisible(); shots++) {
    const target = named(await stateOf(ana), 'Caro')
    if (!target) break
    const aiming = press(ana, Button.Aim, 500)
    await lookAt(ana, target.x, target.y + 1.2, target.z)
    await Bun.sleep(300)
    await use(ana)
    await aiming
  }
  check('Caro murió y se soltó el mouse', await caro.locator('.death').isVisible() && await caro.evaluate(() => document.pointerLockElement === null), { shots })
  await caro.click('.death button')
  await caro.waitForSelector('.death', { state: 'detached', timeout: 5000 })
  await eventually('reaparecer retoma el mouse', () => caro.evaluate(() => document.pointerLockElement !== null && document.querySelector('.pause') === null), (ok) => ok, 2000)
  await caro.context().close()

  // Misma dirección, otro mundo: se carga de nuevo y las teclas siguen valiendo una vez.
  await server.stop('SIGKILL')
  await server.start({ seed: SEED + 1, dir: join(server.dir, 'otro') })
  await waitForGame(ana, 'Ana')
  await ana.keyboard.press('Tab')
  await Bun.sleep(200)
  check('otro mundo: Tab abre el inventario una sola vez', await ana.locator('.inventory').isVisible())
  await ana.keyboard.press('Tab')
  await shot(ana, '32-otro-mundo')
  await closeAll()
  void slow.stop(true)
})

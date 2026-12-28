/**
 * Dos personas que entran al mar, contra un servidor Blood: a qué altura flota Ana en calma y con tormenta, y si Beto, que nada
 * a unos metros, la sigue viendo. Corrido con el cliente de antes y el de ahora tiene que dar los mismos números.
 *
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<cliente>] bun blood/ui/demo/nadar.ts <carpeta>
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { createWorld, heightAt, sitesOf, waterLevelAt } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, lookAt, named, openChrome, scenario, stateOf, submitEntry, waitForGame, walkTo } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-nadar')
mkdirSync(folder, { recursive: true })
const SWIMMING = 32

/** Una orilla del mar, no de un río, con agua honda a 40 m. */
const world = createWorld({ seed: 7, size: 2048 })
function shore(): { x: number; y: number; z: number; toX: number; toZ: number } {
  for (let x = -960; x <= 960; x += 16) for (let z = -960; z <= 960; z += 16) {
    const h = heightAt(world, x, z)
    if (h < 0.6 || h > 3 || waterLevelAt(world, x, z) !== null || sitesOf(world).some((s) => Math.hypot(s.x - x, s.z - z) < 120)) continue
    for (let a = 0; a < 8; a++) {
      const [dx, dz] = [Math.cos(a * Math.PI / 4), Math.sin(a * Math.PI / 4)]
      if (heightAt(world, x + dx * 40, z + dz * 40) < -2.4 && heightAt(world, x + dx * 90, z + dz * 90) < -3) return { x, y: h, z, toX: x + dx * 40, toZ: z + dz * 40 }
    }
  }
  throw new Error('no hay una orilla así')
}
const spot = shore()
const server = new TestServer(7, 2048)
await scenario('nadar', [server], async () => {
  const at = (side: number): { x: number; y: number; z: number; yaw: number } => ({ x: spot.x + side, y: spot.y + 0.4, z: spot.z, yaw: 0 })
  server.seedPlayers([{ name: 'Ana', at: at(0), inventory: createInventory(30) }, { name: 'Beto', at: at(3), inventory: createInventory(30) }])
  await server.start()
  server.command('time 10:00')
  const host = `localhost:${server.port}`
  const [ana, beto] = await Promise.all([openChrome('Ana', host, 1), openChrome('Beto', host, 2)])
  await Promise.all(([[ana, 'Ana'], [beto, 'Beto']] as [Page, string][]).map(async ([page, name]) => {
    await page.goto(`http://${host}/?prueba=1&calidad=high`)
    await submitEntry(page, name)
    await waitForGame(page, name, 60_000)
  }))
  await Promise.all([walkTo(ana, spot.toX, spot.toZ, 2, 20_000), walkTo(beto, spot.toX + 7, spot.toZ + 2, 2, 20_000)])
  const swims = async (): Promise<boolean> => (((named(await stateOf(beto), 'Ana') as unknown as { flags: number } | undefined)?.flags ?? 0) & SWIMMING) !== 0
  const feet = (): Promise<number> => ana.evaluate(() => (window as unknown as { __amon: { player(): { y: number } } }).__amon.player().y)
  await eventually('Ana nada, y Beto lo sabe', swims, (yes) => yes, 5000)
  for (const [name, time] of [['calma', '10:00'], ['tormenta', '16:12']] as const) {
    server.command(`time ${time}`)
    await ana.waitForTimeout(2500)
    const heights: number[] = []
    for (let i = 0; i < 12; i++) {
      heights.push(await feet())
      await ana.waitForTimeout(120)
    }
    const [low, high] = [Math.min(...heights), Math.max(...heights)]
    check(`${name}: flota quieta a 1,25 m bajo el agua`, Math.abs(low + 1.25) < 0.05 && high - low < 0.01, `${low.toFixed(3)} a ${high.toFixed(3)}`)
    const a = named(await stateOf(beto), 'Ana')!
    await Promise.all([lookAt(beto, a.x, 0.2, a.z), lookAt(ana, spot.toX * 3, 0, spot.toZ * 3)])
    await beto.waitForTimeout(900)
    await beto.screenshot({ path: join(folder, `${name}-beto-ve-a-ana.png`) })
    await ana.screenshot({ path: join(folder, `${name}-lo-que-ve-ana.png`) })
  }
})

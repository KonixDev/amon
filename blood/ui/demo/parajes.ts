/**
 * El mundo 3 en una partida de verdad: junto a un camino se rompe un barril y se choca con un auto; después, por los parajes, se
 * ven y se abren sus cajas. Termina con el mapa. Deja capturas.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/parajes.ts <carpeta> [semilla:lado] [paraje,paraje…]
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId, PieceKind } = await import('../../../shared/src/protocol/index.ts')
const { PropKind, createWorld, generateSector, heightAt, sitesOf } = await import('../../mundo/index.ts')
const { TestServer, check, countOf, eventually, lookAt, netOf, openChrome, scenario, select, stateOf, submitEntry, use, waitForGame, walkTo } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-parajes')
const [seed, size] = (process.argv[3] ?? '7:2048').split(':').map(Number) as [number, 2048 | 4096]
mkdirSync(folder, { recursive: true })
const world = createWorld({ seed, size })
const sites = sitesOf(world)
const wayside = sites.filter((s) => /Shipwreck|Cove|Plane|Watch|Home|Chapel|Check|Mast|Saw/.test(s.kind))
const names = process.argv[4]?.split(',') ?? [...new Set(wayside.map((s) => s.kind))]

/** El más cercano a la mitad del mundo de uno de esos tipos de objeto, con suelo parejo alrededor. */
function find(...kinds: number[]): { x: number; y: number; z: number; yaw: number } {
  const n = size / 64
  let best: { x: number; y: number; z: number; yaw: number } | null = null
  for (let k = 0; k < n * n; k++) {
    const p = generateSector(world, k % n, Math.floor(k / n)).props
    for (let i = 0; i < p.kind.length; i++) {
      if (!kinds.includes(p.kind[i]!)) continue
      const at = { x: p.x[i]!, y: p.y[i]!, z: p.z[i]!, yaw: p.yaw[i]! }
      if ([0, 1, 2, 3].some((q) => Math.abs(heightAt(world, at.x + Math.cos(q * Math.PI / 2) * 4, at.z + Math.sin(q * Math.PI / 2) * 4) - at.y) > 1.4)) continue
      if (!best || Math.hypot(at.x, at.z) < Math.hypot(best.x, best.z)) best = at
    }
  }
  if (!best) throw new Error(`no hay un objeto ${kinds.join(' o ')} en llano`)
  return best
}

const server = new TestServer(seed, size)
await scenario('parajes', [server], async () => {
  const [barrel, car] = [find(PropKind.Barrel), find(PropKind.Car, PropKind.Van)]
  const kit = createInventory()
  kit[0] = { item: ItemId.Rock, count: 1, extra: 0 }
  server.seedPlayers([{ name: 'Ana', at: { x: barrel.x, y: heightAt(world, barrel.x, barrel.z + 1.2) + 0.3, z: barrel.z + 1.2 }, inventory: kit }])
  await server.start({ env: { AMON_GUARDS: 'true' } })
  server.command('time 10:00')
  const page: Page = await openChrome('Ana', `localhost:${server.port}`, 1, { width: 1440, height: 900 })
  await page.goto(`http://localhost:${server.port}/?prueba=1&calidad=medium`)
  await submitEntry(page, 'Ana')
  await waitForGame(page, 'Ana', 60_000)
  const shot = (name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
  const tp = async (x: number, z: number): Promise<void> => {
    server.command(`tp Ana ${x.toFixed(1)} ${z.toFixed(1)}`)
    await eventually(`llega a ${x.toFixed(0)}, ${z.toFixed(0)}`, () => stateOf(page), (s) => Math.hypot(s.x - x, s.z - z) < 3, 5000)
    await Bun.sleep(2500)
  }

  // Un barril: a piedrazos, chatarra.
  await select(page, 0)
  await lookAt(page, barrel.x, barrel.y + 0.5, barrel.z)
  await Bun.sleep(1500)
  await shot('barril-antes')
  for (let k = 0; k < 6 && countOf(await stateOf(page), ItemId.Scrap) < 10; k++) {
    await lookAt(page, barrel.x, barrel.y + 0.5, barrel.z)
    await use(page)
    await Bun.sleep(1300)
  }
  check('el barril da 10 de chatarra', countOf(await stateOf(page), ItemId.Scrap) === 10, countOf(await stateOf(page), ItemId.Scrap))
  await shot('barril-despues')

  // Un auto frena a quien camina contra él, sin que el servidor corrija.
  const side = { x: car.x + Math.cos(car.yaw) * 5, z: car.z - Math.sin(car.yaw) * 5 }
  await tp(side.x, side.z)
  await lookAt(page, car.x, car.y + 0.8, car.z)
  await Bun.sleep(600)
  await shot('auto')
  const before = (await netOf(page)).corrections
  const left = await walkTo(page, car.x, car.z, 0.3, 2500)
  check('el auto frena', left > 1 && left < 3, left)
  check('chocar con el auto no pide correcciones', (await netOf(page)).corrections - before <= 1, (await netOf(page)).corrections - before)

  // Los parajes: qué cajas hay y abrir la más baja.
  for (const kind of names) {
    const s = sites.find((one) => one.kind === kind)
    if (!s) { check(`hay ${kind}`, false); continue }
    await tp(s.x, s.z)
    const state = await eventually(`${kind}: llegan sus cajas`, () => stateOf(page), (v) => v.pieces.some((p) => (p.piece === PieceKind.ScrapCrate || p.piece === 77) && Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < s.radius + 14), 6000)
    const crates = state.pieces.filter((p) => p.piece !== PieceKind.Recycler && Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < s.radius + 14)
    const low = [...crates].filter((p) => p.piece === PieceKind.ScrapCrate).sort((a, b) => a.pos.y - b.pos.y)[0]!
    const [dx, dz] = [-Math.sin(low.yaw), -Math.cos(low.yaw)]
    // En la costa, delante de la caja puede haber agua: ahí se la mira desde el medio.
    if (!/Cove|Shipwreck/.test(kind)) await tp(low.pos.x + dx * 1.3, low.pos.z + dz * 1.3)
    await lookAt(page, low.pos.x, low.pos.y + 0.4, low.pos.z)
    await Bun.sleep(500)
    await shot(kind)
    console.log(`  ${kind}: ${crates.length} cajas (${crates.map((p) => `${p.piece} a ${(p.pos.y - s.y).toFixed(1)} m`).join(', ')})`)
  }
  await page.keyboard.press('g')
  await Bun.sleep(3500)
  await shot('mapa')
})

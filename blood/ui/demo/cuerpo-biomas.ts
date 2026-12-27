/**
 * El frío de la nieve y la sed del árido en Chrome de verdad, contra un servidor Blood: de noche en la nieve, Ana sin ropa se
 * congela y se muere, y Beto con las cuatro prendas ni se entera; al mediodía en el árido, Ana pide sombra y agua antes que
 * Beto, que lleva sombrero. Deja las capturas de cada aviso. Tarda unos dos minutos porque Ana arranca con el frío y la sed
 * empezados: cuánto se tarda desde cero lo mide `server/game/players/survival_tests.blood`.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/cuerpo-biomas.ts <carpeta> [nieve|arido]
 */
import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import type { BIOMES } from '../../mundo/index.ts'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { BIOMES: NAMES, biomeAt, createWorld, generateSector, heightAt } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, lookAt, openChrome, scenario, submitEntry, waitForGame } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-cuerpo-biomas')
mkdirSync(folder, { recursive: true })
const SEED = 7
const SIZE = 2048
const NAKED = [0, 0, 0, 0]
/** Gorro de lana, campera, pantalón grueso y botas. */
const DRESSED = [66, 68, 70, 71]
const STRAW_HAT = [67, 0, 0, 0]

interface Body { hp: number; thirst: number; worn: number[]; dead: boolean; body: { heat: number; why: number; harm: number } }
interface Spot { x: number; y: number; z: number }
/** Cómo entra cada uno: `heat` como en `BodyState`, de -1 a 1. */
interface Start { worn: number[]; heat: number; hp: number }
const bodyOf = (page: Page): Promise<Body> => page.evaluate(() => (window as unknown as { __amon: { test: { state: () => unknown } } }).__amon.test.state() as Body)
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
const brief = (b: Body): unknown => ({ hp: b.hp, sed: b.thirst, ...b.body })

const world = createWorld({ seed: SEED, size: SIZE })

/** Un claro parejo, todo de ese bioma: Ana al medio y Beto cuatro metros al norte. */
function clearing(biome: (typeof BIOMES)[number]): Spot {
  const index = NAMES.indexOf(biome)
  for (let z = -940; z < 940; z += 12) for (let x = -940; x < 940; x += 12) {
    const y = heightAt(world, x, z)
    if (biomeAt(world, x, z)[index]! < 0.999 || y < 6 || y > 35) continue
    const around = [-8, -4, 4, 8].flatMap((d) => [heightAt(world, x + d, z), heightAt(world, x, z + d)])
    if (around.some((h) => Math.abs(h - y) > 1.2)) continue
    const sectors = new Set([-9, 9].flatMap((dx) => [-9, 9].map((dz) => `${Math.floor((x + dx + SIZE / 2) / 64)},${Math.floor((z + dz + SIZE / 2) / 64)}`)))
    const open = [...sectors].every((key) => {
      const [sx, sz] = key.split(',').map(Number)
      const { props } = generateSector(world, sx!, sz!)
      return props.x.every((px, i) => Math.hypot(px - x, props.z[i]! - z) > 9)
    })
    if (open) return { x, y, z }
  }
  throw new Error(`no hay un claro de ${biome}`)
}

/** Una partida con los dos parados ahí, así vestidos y con esa sed. */
function prepare(at: Spot, thirst: number, ana: Start, beto: Start): InstanceType<typeof TestServer> {
  const server = new TestServer(SEED, SIZE)
  server.seedPlayers([
    { name: 'Ana', hp: ana.hp, at: { x: at.x, y: at.y + 0.2, z: at.z } },
    { name: 'Beto', hp: beto.hp, at: { x: at.x, y: heightAt(world, at.x, at.z - 4) + 0.2, z: at.z - 4, yaw: Math.PI } },
  ])
  const db = new Database(join(server.dir, 'world.sqlite'), { readwrite: true })
  db.run('CREATE TABLE IF NOT EXISTS bodies (player INTEGER PRIMARY KEY, body TEXT NOT NULL)')
  for (const [i, { worn, heat }] of [ana, beto].entries()) db.run('INSERT INTO bodies VALUES (?, ?)', [i + 1, JSON.stringify({ hunger: 200, thirst, heat, worn })])
  db.close()
  return server
}

async function enter(server: InstanceType<typeof TestServer>, at: Spot): Promise<[Page, Page]> {
  const open = async (name: string, token: number): Promise<Page> => {
    const page = await openChrome(name, `localhost:${server.port}`, token, { width: 1440, height: 900 })
    await page.goto(`http://localhost:${server.port}/?prueba=1`)
    await page.waitForSelector('.entry')
    await submitEntry(page, name)
    await waitForGame(page, name, 90_000)
    return page
  }
  const pages = await Promise.all([open('Ana', 1), open('Beto', 2)])
  await lookAt(pages[0], at.x, at.y + 1.3, at.z - 4)
  await lookAt(pages[1], at.x, at.y + 1.3, at.z)
  return pages
}

const snow = clearing('nieve')
const arid = clearing('arido')
const cold = prepare(snow, 200, { worn: NAKED, heat: -0.4, hp: 3 }, { worn: DRESSED, heat: 0, hp: 100 })
const hot = prepare(arid, 54, { worn: NAKED, heat: 0.17, hp: 100 }, { worn: STRAW_HAT, heat: 0.1, hp: 100 })

/** La nieve, desde las 0:30. */
async function snowNight(): Promise<void> {
  await cold.start()
  const [ana, beto] = await enter(cold, snow)
  cold.command('time 0:30')
  const [bareSkin, covered] = [await bodyOf(ana), await bodyOf(beto)]
  check('Ana está sin ropa y Beto con las cuatro prendas', bareSkin.worn.every((w) => w === 0) && covered.worn.join() === DRESSED.join())
  await ana.waitForSelector('.need.cold', { timeout: 90_000 })
  await shot(ana, '1-nieve-tenes-frio')
  check('primero avisa que tiene frío y que hace falta abrigo', (await ana.textContent('.need.cold') ?? '').includes('ropa de abrigo'), await ana.textContent('.need.cold') ?? '')
  await ana.waitForSelector('.need.cold.bad', { timeout: 120_000 })
  await eventually('después se congela y pierde vida', () => bodyOf(ana), (b) => b.hp < bareSkin.hp && b.body.harm === 1, 60_000, brief)
  await shot(ana, '2-nieve-congelandose')
  await eventually('sin ropa se muere', () => bodyOf(ana), (b) => b.dead, 120_000, brief)
  await ana.waitForSelector('.death')
  await Bun.sleep(1500)
  check('y dice que fue el frío', (await ana.textContent('.death') ?? '').includes('Te mató el frío'))
  await shot(ana, '3-nieve-murio-de-frio')
  const warm = await bodyOf(beto)
  check('con las cuatro prendas sigue entero y sin avisos', warm.hp === 100 && await beto.locator('.need').count() === 0, brief(warm))
  await shot(beto, '4-nieve-abrigado')
  await Promise.all([ana.context().close(), beto.context().close()])
  await cold.stop('SIGTERM')
}

/** El árido, desde las 13. */
async function aridNoon(): Promise<void> {
  await hot.start()
  const [ana, beto] = await enter(hot, arid)
  hot.command('time 13')
  await ana.waitForSelector('.need.heat', { timeout: 150_000 })
  await ana.waitForSelector('.need.thirst', { timeout: 150_000 })
  await shot(ana, '5-arido-calor-y-sed')
  check('en el árido avisa del calor y de la sed', (await ana.textContent('.need.heat') ?? '').includes('sombra'), await ana.textContent('.needs') ?? '')
  const [bare, hat] = [await bodyOf(ana), await bodyOf(beto)]
  check('con sombrero no siente calor y le queda más agua', hat.body.heat < 0.2 && hat.thirst > bare.thirst && await beto.locator('.need.heat').count() === 0, [brief(bare), brief(hat)])
  await shot(beto, '6-arido-con-sombrero')
}

const only = process.argv[3]
await scenario('cuerpo-biomas', [cold, hot], async () => {
  if (only !== 'arido') await snowNight()
  if (only !== 'nieve') await aridNoon()
})

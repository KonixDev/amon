/**
 * Los guardias en dos Chrome de verdad, contra un servidor Blood: ronda, los dos jugadores ven lo mismo, el contacto, la
 * pelea, una baja en el registro de los dos y la bolsa que deja. Menos de dos minutos, con capturas y un video corto (si hay `ffmpeg`):
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/guardias.ts <carpeta> [sitio] [hora]
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { createWorld, sitesOf } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, lookAt, openChrome, press, scenario, select, stateOf, use, waitForGame, submitEntry } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-guardias')
const place = process.argv[3] ?? 'radar_base'
const hour = process.argv[4] ?? '10'
mkdirSync(folder, { recursive: true })
const frames = mkdtempSync(join(tmpdir(), 'amon-cuadros-'))

interface Seen { id: number; name: string; x: number; y: number; z: number; flags: number; item: number; rank: number }
const DEAD = 16, AIM = 128
const guardsOf = async (page: Page): Promise<Seen[]> => ((await stateOf(page)).players as unknown as Seen[]).filter((p) => p.rank > 0)
const hpOf = async (page: Page): Promise<number> => (await stateOf(page)).hp
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
const away = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z)

function kit(): ReturnType<typeof createInventory> {
  const bag = createInventory(30)
  bag[0] = { item: ItemId.BoltRifle, count: 1, extra: 5 }
  bag[1] = { item: ItemId.Smg, count: 1, extra: 24 }
  bag[2] = { item: ItemId.Syringe, count: 4, extra: 0 }
  bag[8] = { item: ItemId.Ammo762, count: 60, extra: 0 }
  bag[9] = { item: ItemId.Ammo9mm, count: 120, extra: 0 }
  return bag
}

const server = new TestServer(7, 2048)
const world = createWorld({ seed: 7, size: 2048 })
// `radar_base` → `RadarBase`.
const site = sitesOf(world).find((s) => s.kind.toLowerCase() === place.replaceAll('_', ''))
if (!site) throw new Error(`no hay ${place} en este mundo`)

let count = 0
let filming = true
/** Un cuadro cada tanto de lo que ve el primero que siga vivo. */
async function film(pages: readonly Page[]): Promise<void> {
  while (filming) {
    const from = Date.now()
    let page = pages.at(-1)!
    for (const one of pages.toReversed()) if (await hpOf(one) > 0) page = one
    await page.screenshot({ path: join(frames, `${String(count++).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 80 }).catch(() => undefined)
    await Bun.sleep(Math.max(0, 125 - (Date.now() - from)))
  }
}

async function enter(name: string, token: number): Promise<Page> {
  const page = await openChrome(name, `localhost:${server.port}`, token, { width: 1280, height: 720 })
  await page.goto(`http://localhost:${server.port}/?prueba=1`)
  await submitEntry(page, name)
  await waitForGame(page, name, 60_000)
  return page
}

/** Le tira al pecho al guardia más cercano que vea hasta que cae uno. */
async function fight(page: Page, shots: number): Promise<number | null> {
  for (let k = 0; k < shots; k++) {
    const hp = await hpOf(page)
    if (hp <= 0) return null
    if (hp < 50 && k % 4 === 0) {
      const slots = (await stateOf(page)).inventory
      const [cure, gun] = [slots.findIndex((one) => one.item === ItemId.Syringe), slots.findIndex((one) => one.item === ItemId.BoltRifle)]
      if (cure! >= 0 && cure! < 6 && gun! >= 0) {
        await select(page, cure!)
        await use(page)
        await page.waitForTimeout(2300)
        await select(page, gun!)
      }
    }
    const me = await page.evaluate(() => (window as unknown as { __amon: { player: () => { x: number; z: number } } }).__amon.player())
    const all = await guardsOf(page)
    const target = all.filter((g) => !(g.flags & DEAD)).toSorted((a, b) => away(a, me) - away(b, me))[0]
    if (!target) { await Bun.sleep(300); continue }
    const aimed = press(page, AIM, 700)
    await lookAt(page, target.x, target.y + (target.flags & 2 ? 0.7 : 1.15), target.z)
    await page.waitForTimeout(350)
    const now = (await guardsOf(page)).find((g) => g.id === target.id)
    if (now) await lookAt(page, now.x, now.y + (now.flags & 2 ? 0.7 : 1.15), now.z)
    await use(page)
    await aimed
    await page.waitForTimeout(k % 5 === 4 ? 3500 : 900)
    const dead = (await guardsOf(page)).find((g) => g.flags & DEAD)
    if (dead) return dead.id
  }
  return null
}

/** De cerca y con el subfusil: ráfagas siguiendo al más cercano. */
async function spray(page: Page, bursts: number): Promise<number | null> {
  const slot = (await stateOf(page)).inventory.findIndex((one) => one.item === ItemId.Smg)
  await select(page, slot)
  for (let k = 0; k < bursts; k++) {
    if (await hpOf(page) <= 0) return null
    const all = await guardsOf(page)
    const dead = all.find((g) => g.flags & DEAD)
    if (dead) return dead.id
    const me = await page.evaluate(() => (window as unknown as { __amon: { player: () => { x: number; z: number } } }).__amon.player())
    const target = all.toSorted((a, b) => away(a, me) - away(b, me))[0]
    if (!target) { await Bun.sleep(200); continue }
    const firing = page.evaluate(() => (window as unknown as { __amon: { test: { hold: (ms: number) => Promise<void> } } }).__amon.test.hold(500))
    const aiming = press(page, AIM, 600)
    for (let n = 0; n < 5; n++) {
      const now = (await guardsOf(page)).find((g) => g.id === target.id)
      if (now) await lookAt(page, now.x, now.y + (now.flags & 2 ? 0.7 : 1.2), now.z)
      await page.waitForTimeout(80)
    }
    await Promise.all([firing, aiming])
    if (k % 5 === 4) {
      await page.evaluate(() => { (window as unknown as { __amon: { test: { reload: () => void } } }).__amon.test.reload() })
      await page.waitForTimeout(2600)
    }
  }
  return (await guardsOf(page)).find((g) => g.flags & DEAD)?.id ?? null
}

await scenario(`guardias en ${place}`, [server], async () => {
  const start = { x: site.x + site.radius + 90, y: site.y + 40, z: site.z }
  server.seedPlayers([{ name: 'Ana', at: start, inventory: kit() }, { name: 'Beto', at: { ...start, z: start.z + 3 }, inventory: kit() }])
  await server.start({ env: { AMON_KIT: 'normal', AMON_GUARDS: 'true' } })
  const ana = await enter('Ana', 1)
  const beto = await enter('Beto', 2)
  server.command(`time ${hour}`)
  // Lejos y juntos: esperan a que el puesto se arme.
  for (const who of ['Ana', 'Beto']) server.command(`tp ${who} ${place} ${Math.round(site.radius + 100)}`)
  const crew = await eventually('el puesto se puebla y se lo ve', () => guardsOf(ana), (all) => all.length >= 3, 40_000, (all) => all.length)
  const other = await eventually('Beto ve a los mismos', () => guardsOf(beto), (all) => crew.every((g) => all.some((o) => o.id === g.id)), 8000, (all) => all.length)
  check('cada uno tiene su rango', new Set(crew.map((g) => g.rank)).size >= 2, crew.map((g) => g.name))
  check('van con el arma en la mano', other.every((g) => g.item > 0))

  // Ana se le aparece atrás a uno que hace su ronda.
  await Promise.all([select(ana, 1), select(beto, 0)])
  const walker = (await guardsOf(ana)).toSorted((a, b) => a.y - b.y)[0]!
  const before = await guardsOf(ana)
  // Entre un lugar y otro se paran unos segundos a mirar.
  await eventually('hacen su ronda', () => guardsOf(ana), (now) => before.some((g) => { const later = now.find((o) => o.id === g.id); return later !== undefined && away(g, later) > 2 }), 15_000, () => '')
  const filmed = film([ana, beto])
  const spot = (await guardsOf(ana)).find((g) => g.id === walker.id) ?? walker
  const toward = Math.hypot(spot.x - site.x, spot.z - site.z) || 1
  server.command(`tp Ana ${(spot.x + (spot.x - site.x) / toward * 6).toFixed(1)} ${(spot.z + (spot.z - site.z) / toward * 6).toFixed(1)}`)
  server.command(`tp Beto ${(spot.x + (spot.x - site.x) / toward * 46).toFixed(1)} ${(spot.z + (spot.z - site.z) / toward * 46).toFixed(1)}`)
  // Beto la cubre de lejos desde que empieza.
  const covering = Bun.sleep(1500).then(() => fight(beto, 12))
  const until = Date.now() + 9000
  let hurt = false
  for (let k = 0; Date.now() < until; k++) {
    const g = (await guardsOf(ana)).find((o) => o.id === walker.id)
    if (g) await lookAt(ana, g.x, g.y + 1.2, g.z)
    if (k === 1 || k === 8 || k === 20) await shot(ana, `contacto-${k}`)
    if (k === 8) await shot(beto, 'contacto-beto')
    if (await hpOf(ana) < 100) { hurt = true; if (k > 12) break }
    await Bun.sleep(200)
  }
  check('la ven y le tiran', hurt, await hpOf(ana))
  const [first, second] = await Promise.all([fight(ana, 14), covering])
  let fallen = first ?? second
  // Puede ganar la primera el guardia: Beto reaparece y vuelve, como cualquiera.
  for (let tries = 0; fallen === null && tries < 8; tries++) {
    if (await hpOf(beto) <= 0) {
      await beto.evaluate(() => { (window as unknown as { __amon: { test: { respawn: () => void } } }).__amon.test.respawn() })
      await eventually('Beto reaparece', () => hpOf(beto), (hp) => hp > 0, 8000)
      for (const what of ['Smg 1', 'Ammo9mm 120']) server.command(`give Beto ${what}`)
      await beto.waitForTimeout(500)
      await select(beto, (await stateOf(beto)).inventory.findIndex((one) => one.item === ItemId.Smg))
      await beto.evaluate(() => { (window as unknown as { __amon: { test: { reload: () => void } } }).__amon.test.reload() })
      await beto.waitForTimeout(3000)
    }
    // A un tirador lejano le escapan: hay que ir a buscarlos.
    const prey = (await guardsOf(beto)).filter((g) => !(g.flags & DEAD)).toSorted((a, b) => away(b, site) - away(a, site))[0]
    if (prey) {
      const long = away(prey, site) || 1
      server.command(`tp Beto ${(prey.x + (prey.x - site.x) / long * 14).toFixed(1)} ${(prey.z + (prey.z - site.z) / long * 14).toFixed(1)}`)
      await beto.waitForTimeout(600)
    }
    fallen = await spray(beto, 14)
  }
  await shot(ana, 'pelea-ana')
  await shot(beto, 'pelea-beto')
  check('entre los dos bajan a uno', fallen !== null)
  if (fallen !== null) {
    const line = /Vigía|Soldado|Pesado/
    for (const [page, name] of [[ana, 'Ana'], [beto, 'Beto']] as const) {
      await eventually(`${name} lo lee en el registro`, () => page.evaluate(() => document.body.textContent ?? ''), (text) => line.test(text), 4000, () => '')
    }
    const state = await stateOf(beto) as unknown as { bags?: unknown[] }
    check('deja una bolsa', (state.bags?.length ?? 0) > 0, state.bags?.length)
  }
  filming = false
  await filmed
  if (Bun.which('ffmpeg') && count > 20) {
    Bun.spawnSync(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '8', '-i', join(frames, '%04d.jpg'), '-vf', 'scale=960:-2', '-pix_fmt', 'yuv420p', join(folder, 'guardias.mp4')])
  }
  rmSync(frames, { recursive: true, force: true })
})

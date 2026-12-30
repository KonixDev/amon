/**
 * Las armas en Chrome de verdad contra un servidor Blood, en alrededor de un minuto: recargar, tirar y apuntar con cada una.
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/armas.ts <carpeta> [fusil cerrojo …]
 *
 * Por arma: los tiros que el servidor cuenta, cuánto sube la mira en ráfaga y cuánto vuelve sola, los ruidos de la recarga y que
 * termine a tiempo. Deja una captura en la cadera, otra apuntando y otra a mitad de la recarga.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { addItem, createInventory } = await import('../../../shared/src/game/index.ts')
const { Button, ItemId } = await import('../../../shared/src/protocol/index.ts')
const { createWorld, heightAt } = await import('../../../tools/mundo.ts')
const { TestServer, check, closeAll, countOf, eventually, look, openChrome, press, scenario, select, stateOf, submitEntry, use, waitForGame } = await import('../../../tools/e2e/src/lib.ts')
const { findPlace } = await import('../../../tools/e2e/src/lugar.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-armas')
const only = process.argv.slice(3)
mkdirSync(folder, { recursive: true })

/** `ItemId.AssaultRifle` no existe en el TypeScript congelado. */
const ASSAULT = 52
interface Gun { name: string; item: number; ammo: number; full: number; reload: number; auto?: boolean; dry: number; wet: number }
/** `dry` y `wet`: cuántos ruidos hace la recarga vacía y con una adentro (`reload_act`). */
const GUNS: readonly Gun[] = [
  { name: 'pistola', item: ItemId.Pistol9mm, ammo: ItemId.Ammo9mm, full: 12, reload: 2000, dry: 3, wet: 2 },
  { name: 'escopeta', item: ItemId.Shotgun, ammo: ItemId.Shell, full: 2, reload: 2800, dry: 3, wet: 3 },
  { name: 'subfusil', item: ItemId.Smg, ammo: ItemId.Ammo9mm, full: 24, reload: 2400, auto: true, dry: 4, wet: 2 },
  { name: 'cerrojo', item: ItemId.BoltRifle, ammo: ItemId.Ammo762, full: 5, reload: 3200, dry: 4, wet: 2 },
  { name: 'fusil', item: ASSAULT, ammo: ItemId.Ammo762, full: 30, reload: 3000, auto: true, dry: 4, wet: 2 },
  { name: 'ballesta', item: ItemId.Crossbow, ammo: ItemId.Arrow, full: 1, reload: 2600, dry: 2, wet: 2 },
  { name: 'cano', item: ItemId.PipePistol, ammo: ItemId.Shell, full: 1, reload: 2000, dry: 3, wet: 3 },
  { name: 'arco', item: ItemId.Bow, ammo: ItemId.Arrow, full: 1, reload: 1000, dry: 0, wet: 0 },
]
/** Lo que entra en la barra: con más armas entra otra persona. */
const BAR = 6

const SEED = 7, SIZE = 4096
const world = createWorld({ seed: SEED, size: SIZE })
const server = new TestServer(SEED, SIZE)
const place = findPlace(world)
const outward = Math.atan2(-place.away.x, -place.away.z)

interface Seen { at: number; yaw: number; pitch: number }
interface Hooks { __amon: { player: () => { yaw: number; pitch: number }; test: { reload: () => void; hold: (ms: number) => Promise<void> } }; __seen: Seen[]; __noises: number[] }
const since = (page: Page): Promise<Seen[]> => page.evaluate(() => (window as unknown as Hooks).__seen.splice(0))
const noises = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__noises.splice(0).length)

await scenario('armas en la mano', [server], async () => {
  const chosen = GUNS.filter((g) => only.length === 0 || only.includes(g.name))
  const hands = Array.from({ length: Math.ceil(chosen.length / BAR) }, (_, k) => chosen.slice(k * BAR, k * BAR + BAR))
  const kitOf = (guns: readonly Gun[]): ReturnType<typeof createInventory> => {
    let kit = createInventory(30)
    guns.forEach((g, i) => { kit[i] = { item: g.item, count: 1, extra: g.full } })
    for (const [ammo, count] of [[ItemId.Ammo9mm, 100], [ItemId.Ammo762, 100], [ItemId.Shell, 20], [ItemId.Arrow, 10]] as const) kit = addItem(kit, ammo, count, 0).inventory
    return kit
  }
  server.seedPlayers(hands.map((guns, k) => ({ name: `Ana${k}`, at: { x: place.x, y: heightAt(world, place.x, place.z) + 0.3, z: place.z, yaw: outward }, inventory: kitOf(guns) })))
  await server.start()
  server.command('time 11')
  const host = `localhost:${server.port}`
  for (const [k, guns] of hands.entries()) await tryGuns(host, k, guns)
})

async function tryGuns(host: string, k: number, guns: readonly Gun[]): Promise<void> {
  const page = await openChrome(`Ana${k}`, host, k + 1)
  await page.addInitScript(() => {
    const seen: Seen[] = [], heard: number[] = []
    Object.assign(window, { __seen: seen, __noises: heard })
    const watch = (): void => {
      const p = (window as unknown as Hooks).__amon?.player?.()
      if (p) seen.push({ at: performance.now(), yaw: p.yaw, pitch: p.pitch })
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) { heard.push(performance.now()); start.apply(this, args) }
  })
  await page.goto(`http://${host}/?prueba=1&calidad=media`)
  await submitEntry(page, `Ana${k}`)
  await waitForGame(page, `Ana${k}`, 60_000)
  await page.mouse.click(640, 200)
  await page.waitForTimeout(1200)
  const loaded = async (slot: number): Promise<number> => (await stateOf(page)).inventory[slot]?.extra ?? -1
  const photo = (name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.jpg`), type: 'jpeg', quality: 88 })

  for (const [slot, gun] of guns.entries()) {
    await select(page, slot)
    await look(page, outward, 0.12)
    await page.waitForTimeout(250)
    await photo(`${gun.name}-1-cadera`)
    if (gun.item === ItemId.Bow) {
      // El arco requiere tensar manteniendo Aim (~900 ms) y soltar clic izquierdo mientras Aim sigue presionado.
      const aiming = press(page, Button.Aim, 1200)
      await page.waitForTimeout(900)
      await photo(`${gun.name}-2-mira`)
      await use(page)
      await aiming
      await eventually(`${gun.name}: tira y se carga sola`, () => stateOf(page), (st) => st.inventory[slot]?.extra === gun.full && countOf(st, gun.ammo) === 9, gun.reload + 1200)
      continue
    }
    const aiming = press(page, Button.Aim, 1000)
    await page.waitForTimeout(500)
    await photo(`${gun.name}-2-mira`)
    await aiming

    // Una ráfaga (o un tiro) sin tocar el mouse.
    await since(page)
    if (gun.auto) await page.evaluate(() => (window as unknown as Hooks).__amon.test.hold(1000))
    else await use(page)
    await page.waitForTimeout(900)
    const path = (await since(page)).map((s) => s.pitch - 0.12)
    const top = Math.max(...path), end = path.at(-1)!
    const left = await loaded(slot)
    const fired = gun.full - left
    check(`${gun.name}: tira`, gun.auto ? fired >= 7 && fired <= 10 : fired === 1, fired)
    check(`${gun.name}: la mira sube y vuelve en parte`, top > 0.008 && end < top * 0.75 && end > top * 0.2, { sube: +top.toFixed(3), queda: +end.toFixed(3) })
    const biggest = Math.max(...path.map((p, i) => p - (path[i - 1] ?? 0)))
    check(`${gun.name}: sin saltos de un cuadro`, biggest < top * 0.75, +(biggest / top).toFixed(2))

    // La recarga, con los ruidos en su lugar.
    await page.waitForTimeout(gun.item === ItemId.BoltRifle ? 500 : 0)
    await noises(page)
    const from = Date.now()
    await page.evaluate(() => { (window as unknown as Hooks).__amon.test.reload() })
    await page.waitForTimeout(gun.reload * 0.22)
    await photo(`${gun.name}-3-recarga`)
    await eventually(`${gun.name}: recarga`, () => loaded(slot), (n) => n === gun.full, gun.reload + 1200)
    const took = Date.now() - from
    check(`${gun.name}: en su tiempo`, took > gun.reload * 0.85 && took < gun.reload + 700, took)
    await page.waitForTimeout(100)
    // Las vainas que caen también suenan: por eso puede haber de más.
    const heard = await noises(page), wanted = left === 0 ? gun.dry : gun.wet
    check(`${gun.name}: suena paso a paso`, heard >= wanted, { heard, wanted })
  }
  await closeAll()
}

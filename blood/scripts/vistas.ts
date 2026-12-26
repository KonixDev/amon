/**
 * Saca las mismas vistas del mundo, para comparar el dibujo antes y después de un cambio.
 *
 *   bun blood/scripts/vistas.ts <carpeta> [vista,vista…] [--hora 0.36] [--calidad medium] [--cliente blood/dist/client]
 *
 * `camino` y `claro` se eligen a la altura de los ojos, como las láminas de referencia; el resto son las de `tools/medir`.
 * `--mano 11,1,5`: cada objeto (número de `ItemId`) en la primera persona, en la cadera y apuntando, en la primera vista pedida.
 * `--espera 500`: milisegundos antes de cada una de esas capturas; con menos de 500 todavía se está sacando.
 * `--manos 0,1,2,3`: con cuáles de las manos que se eligen en Opciones (de fábrica, la primera).
 * `--sitio rail_station` (o los demás): parado en el camino que llega, mirando el edificio, y dos vistas más de cerca.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createWorld, forestAt, heightAt, sitesOf } from '../../shared/src/worldgen/index.ts'
import type { SiteKind } from '../../shared/src/worldgen/types.ts'

const ROOT = join(import.meta.dir, '../..')
const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const hour = Number(option('hora', '0.36'))
const quality = option('calidad', 'medium')
const siteName = option('sitio', '')
const held = option('mano', '').split(',').filter(Boolean).map(Number)
const hands = option('manos', '0').split(',').map(Number)
const pause = Number(option('espera', '1100'))
process.env['AMON_CLIENT'] = resolve(option('cliente', join(ROOT, 'blood/dist/client')))
const { openFly, withClient } = await import('../../tools/medir/src/correr.ts')
const { findViews } = await import('../../tools/medir/src/capturas.ts')
const folder = resolve(args[0] ?? '/tmp/amon-vistas')
const only = args[1]?.split(',')
mkdirSync(folder, { recursive: true })

const world = createWorld({ seed: 7, size: 4096 })
const h = (x: number, z: number): number => heightAt(world, x, z)
/** Parado en un camino, con bosque a los costados y el camino adelante. */
function road(): { name: string; x: number; y: number; z: number; yaw: number; pitch: number } {
  const r = world.globals.roads
  let best = { score: -Infinity, x: 0, z: 0, yaw: 0 }
  for (let i = 0; i + 7 < r.length; i += 8) {
    const [x, z, y, , x1, z1, y1] = [r[i]!, r[i + 1]!, r[i + 2]!, 0, r[i + 4]!, r[i + 5]!, r[i + 6]!]
    const length = Math.hypot(x1 - x, z1 - z)
    if (length < 1 || y < 4) continue
    const [dx, dz] = [(x1 - x) / length, (z1 - z) / length]
    let trees = 0
    for (const [ahead, side] of [[15, 14], [15, -14], [35, 16], [35, -16], [60, 20], [60, -20]] as const) {
      const [px, pz] = [x + dx * ahead - dz * side, z + dz * ahead + dx * side]
      trees += Math.min(forestAt(world, px, pz, h(px, pz)), 0.7)
    }
    const score = trees - Math.abs(y1 - y) / length * 6
    if (score > best.score) best = { score, x, z, yaw: Math.atan2(-dx, -dz) }
  }
  return { name: 'camino', x: best.x, y: h(best.x, best.z) + 1.65, z: best.z, yaw: best.yaw, pitch: -0.08 }
}
const way = road()
const views = [way, { ...way, name: 'claro', x: way.x + Math.cos(way.yaw) * 9, z: way.z - Math.sin(way.yaw) * 9, yaw: way.yaw + 0.5, pitch: -0.12 }, ...findViews(world)]
for (const v of views) if (v.name === 'claro') v.y = h(v.x, v.z) + 1.65

const SITES: Readonly<Record<string, SiteKind>> = {
  lighthouse: 'Lighthouse', fuel_stop: 'FuelStop', rail_station: 'RailStation', meat_plant: 'MeatPlant', quarry: 'Quarry', radar_base: 'RadarBase',
}
/** Vistas de un sitio: desde donde entra el camino, que es hacia donde mira el frente (igual que `amon.sites`). */
function siteViews(name: string): typeof views {
  const s = sitesOf(world).find((site) => site.kind === SITES[name])
  if (!s) throw new Error(`No hay sitio ${name}. Hay: ${Object.keys(SITES).join(', ')}`)
  const r = world.globals.roads
  let front = { x: 0, z: -1 }
  for (let i = 0; i + 7 < r.length; i += 8) {
    const [ax, az, bx, bz] = [r[i]! - s.x, r[i + 1]! - s.z, r[i + 4]! - s.x, r[i + 5]! - s.z]
    const [a, b] = [Math.hypot(ax, az), Math.hypot(bx, bz)]
    if (a < s.radius === b < s.radius) continue
    const t = (s.radius - a) / (b - a)
    front = { x: (ax + (bx - ax) * t) / s.radius, z: (az + (bz - az) * t) / s.radius }
    break
  }
  // `turn` gira alrededor del edificio y `away` es la distancia, en radios.
  const stand = (view: string, turn: number, away: number, pitch: number): (typeof views)[number] => {
    const [c, n] = [Math.cos(turn), Math.sin(turn)]
    const [x, z] = [s.x + (front.x * c - front.z * n) * s.radius * away, s.z + (front.z * c + front.x * n) * s.radius * away]
    return { name: view, x, y: h(x, z) + 1.65, z, yaw: Math.atan2(x - s.x, z - s.z), pitch }
  }
  return [stand(name, 0.12, 1, 0.02), stand(`${name}_cerca`, 0.62, 0.62, 0.03), stand(`${name}_lejos`, 0.5, 2.4, 0.02), stand(`${name}_centro`, 0.0, 0.3, 0.05)]
}
if (siteName) views.splice(0, views.length, ...siteViews(siteName))

await withClient(async (browser, origin) => {
  const page = await openFly(browser, origin, { semilla: '7', mapa: '4096', calidad: quality, limpio: '1', hora: String(hour) })
  for (const view of views) {
    if (only && !only.includes(view.name)) continue
    await page.evaluate((v) => { window.__amon.look(v.x, v.y, v.z, v.yaw, v.pitch) }, view)
    await page.waitForTimeout(400)
    await page.waitForFunction(() => window.__amon.settled(), undefined, { timeout: 20_000 })
    await page.waitForTimeout(siteName ? 3500 : 1200)
    if (held.length > 0) {
      for (const look of hands) for (const item of held) for (const aiming of [0, 1]) {
        await page.evaluate(([i, a, h]) => { (window.__amon as unknown as { hold(item: number, aiming: number, hands: number): void }).hold(i!, a!, h!) }, [item, aiming, look])
        await page.waitForTimeout(pause)
        await page.screenshot({ path: join(folder, `mano-${item}${aiming ? '-apuntando' : ''}${look > 0 ? `-${look}` : ''}.png`) })
      }
      break
    }
    const s = await page.evaluate(() => window.__amon.stats())
    await page.screenshot({ path: join(folder, `${view.name}.png`) })
    console.log(`${view.name} · ${s.fps.toFixed(0)} fps · ${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos`)
  }
})
process.exit(0)

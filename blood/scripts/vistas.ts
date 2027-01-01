/**
 * Saca las mismas vistas del mundo, para comparar el dibujo antes y después de un cambio.
 *
 *   bun blood/scripts/vistas.ts <carpeta> [vista,vista…] [--hora 0.36] [--calidad medium] [--cliente blood/dist/client]
 *
 * `camino` y `claro` se eligen a la altura de los ojos, como las láminas de referencia; el resto son las de `tools/medir`.
 * `--mano 11,1,5`: cada objeto (número de `ItemId`) en la primera persona, en la cadera y apuntando, en la primera vista pedida.
 * `--espera 500`: milisegundos antes de cada una de esas capturas; con menos de 500 todavía se está sacando.
 * `--corre 0,0.25,0.5,0.75`: en vez de apuntando, corriendo, congelado en esos momentos de la zancada.
 * `--manos 0,1,2,3`: con cuáles de las manos que se eligen en Opciones (de fábrica, la primera).
 * `--sitio rail_station` (o los demás; varios con coma): desde el aire, de afuera, parado en el camino que llega y de cerca.
 * `--bioma arido` (o `templado`, `tundra`, `nieve`; varios con coma): tres vistas a la altura de los ojos bien adentro del bioma.
 * `--azar 8`: parado en ocho puntos cualquiera, sin elegir.
 * `--cosa 16,17`: dos de cada objeto suelto de ese número (`PropKind`); con `--metros 3.5`, a esa distancia, y con `--bioma`, uno por bioma.
 * `--semilla 7 --mapa 4096`: qué mundo.
 * `--hora 0.3,0.5,0.742`: cada vista a varias horas, `<vista>-<hora>.png`, sin volver a cargar el mundo.
 * `--cambios archivo.json`: prueba un cambio de shader sin compilar. Una lista de pares [texto, reemplazo].
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { BIOMES, createWorld, heightAt, sitesOf } from '../mundo/index.ts'
import type { Browser } from 'playwright'
import type { SiteKind } from '../mundo/index.ts'
import { biomeViews, isBiome, randomViews, road, sizeOf, thingViews } from './lugares.ts'
import type { Place } from './lugares.ts'

const ROOT = join(import.meta.dir, '../..')
const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const hours = option('hora', '0.36').split(',').map(Number)
const changes = option('cambios', '')
const quality = option('calidad', 'medium')
const siteName = option('sitio', '')
const biomes = option('bioma', '').split(',').filter(Boolean)
const things = option('cosa', '').split(',').filter(Boolean).map(Number)
const metres = Number(option('metros', '0'))
const wandering = Number(option('azar', '0'))
const seed = Number(option('semilla', '7'))
const size = sizeOf(option('mapa', '4096'))
const held = option('mano', '').split(',').filter(Boolean).map(Number)
const hands = option('manos', '0').split(',').map(Number)
const strides = option('corre', '').split(',').filter(Boolean).map(Number)
const pause = Number(option('espera', '1100'))
process.env['AMON_CLIENT'] = resolve(option('cliente', join(ROOT, 'blood/dist/client')))
const { openFly, withClient } = await import('../../tools/medir/src/correr.ts')
const { findViews } = await import('../../tools/medir/src/capturas.ts')
const folder = resolve(args[0] ?? '/tmp/amon-vistas')
const only = args[1]?.split(',')
mkdirSync(folder, { recursive: true })

const world = createWorld({ seed, size })
const h = (x: number, z: number): number => heightAt(world, x, z)
function usualViews(): Place[] {
  const way = road(world)
  const [x, z] = [way.x + Math.cos(way.yaw) * 9, way.z - Math.sin(way.yaw) * 9]
  return [way, { name: 'claro', x, y: h(x, z) + 1.65, z, yaw: way.yaw + 0.5, pitch: -0.12 }, ...findViews(world)]
}

const SITES: Readonly<Record<string, SiteKind>> = {
  lighthouse: 'Lighthouse', fuel_stop: 'FuelStop', rail_station: 'RailStation', meat_plant: 'MeatPlant', quarry: 'Quarry', radar_base: 'RadarBase',
  shipwreck: 'Shipwreck', fishing_cove: 'FishingCove', plane_crash: 'PlaneCrash', watchtower: 'Watchtower', homestead: 'Homestead',
  chapel: 'Chapel', checkpoint: 'Checkpoint', radio_mast: 'RadioMast', sawmill: 'Sawmill',
}
/** Vistas de un sitio: desde donde entra el camino, que es hacia donde mira el frente (igual que `amon.sites`). */
function siteViews(name: string): Place[] {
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
  const stand = (view: string, turn: number, away: number, pitch: number): Place => {
    const [c, n] = [Math.cos(turn), Math.sin(turn)]
    const [x, z] = [s.x + (front.x * c - front.z * n) * s.radius * away, s.z + (front.z * c + front.x * n) * s.radius * away]
    return { name: view, x, y: h(x, z) + 1.65, z, yaw: Math.atan2(x - s.x, z - s.z), pitch }
  }
  // Desde el aire: lo que se ve volando, a 45° para abajo.
  const above = (view: string, turn: number, away: number): Place => {
    const p = stand(view, turn, away, -0.62)
    return { ...p, y: s.y + s.radius * away * 0.72 + 4 }
  }
  return [above(`${name}_aire`, 0.6, 1.5), stand(`${name}_afuera`, 0.35, 1.7, 0.03), stand(name, 0.12, 1, 0.02), stand(`${name}_cerca`, 0.62, 0.62, 0.03), stand(`${name}_lejos`, 0.5, 2.4, 0.02), stand(`${name}_centro`, 0.0, 0.3, 0.05)]
}
for (const name of biomes) if (!isBiome(name)) throw new Error(`No hay bioma ${name}. Hay: ${BIOMES.join(', ')}`)
const views = siteName ? siteName.split(',').flatMap(siteViews) : things.length > 0 ? things.flatMap((kind) => {
  const away = metres || (kind < 14 ? 14 : 9)
  return biomes.length > 0 ? biomes.filter(isBiome).flatMap((name) => thingViews(world, kind, 1, away, name)) : thingViews(world, kind, 2, away)
}) : wandering > 0 ? randomViews(world, wandering) : biomes.length > 0 ? biomes.filter(isBiome).flatMap((name) => biomeViews(world, name)) : usualViews()

/** Todo shader que se arme en `browser` pasa antes por los reemplazos. */
function changeShaders(browser: Browser, file: string): void {
  const pairs = JSON.parse(readFileSync(file, 'utf8')) as [string, string][]
  const open = browser.newPage.bind(browser)
  browser.newPage = async (options) => {
    const page = await open(options)
    await page.addInitScript((list) => {
      const own = WebGL2RenderingContext.prototype.shaderSource
      WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
        own.call(this, shader, list.reduce((now, [from, to]) => now.replaceAll(from, () => to), text))
      }
    }, pairs)
    return page
  }
}

await withClient(async (browser, origin) => {
  if (changes) changeShaders(browser, changes)
  const page = await openFly(browser, origin, { semilla: String(seed), mapa: String(size), calidad: quality, limpio: '1', hora: String(hours[0]) })
  let fresh = true
  for (const view of views) {
    if (only && !only.some((name) => view.name === name || (name.startsWith('_') && view.name.endsWith(name)))) continue
    await page.evaluate((v) => { window.__amon.look(v.x, v.y, v.z, v.yaw, v.pitch) }, view)
    await page.waitForTimeout(400)
    await page.waitForFunction(() => window.__amon.settled(), undefined, { timeout: 20_000 })
    // En la primera todavía están bajando los edificios y las cosas grandes: sin esto, a veces falta alguno.
    await page.waitForTimeout(siteName ? 3500 : fresh ? 5000 : 1200)
    fresh = false
    if (held.length > 0) {
      const poses = strides.length > 0 ? strides.map((at) => ({ aiming: 0, at, tag: `-corre-${at}` })) : [{ aiming: 0, at: -1, tag: '' }, { aiming: 1, at: -1, tag: '-apuntando' }]
      for (const look of hands) for (const item of held) for (const { aiming, at, tag } of poses) {
        await page.evaluate(([i, a, h, t]) => { (window.__amon as unknown as { hold(item: number, aiming: number, hands: number, stride: number): void }).hold(i!, a!, h!, t!) }, [item, aiming, look, at])
        await page.waitForTimeout(pause)
        await page.screenshot({ path: join(folder, `mano-${item}${tag}${look > 0 ? `-${look}` : ''}.png`) })
      }
      break
    }
    const s = await page.evaluate(() => window.__amon.stats())
    for (const hour of hours) {
      if (hours.length > 1) {
        // La tabla del cielo se rehace en 16 cuadros y el suavizado junta otros tantos.
        await page.evaluate((day) => { window.__amon.time(day) }, hour)
        await page.waitForTimeout(500)
        await page.waitForFunction(() => window.__amon.settled(), undefined, { timeout: 20_000 })
        await page.waitForTimeout(500)
      }
      await page.screenshot({ path: join(folder, `${view.name}${hours.length > 1 ? `-${hour}` : ''}.png`) })
    }
    console.log(`${view.name} · ${s.fps.toFixed(0)} fps · ${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos`)
  }
})
process.exit(0)

/**
 * El suelo del bosque de cerca, en los cuatro biomas y con las mismas vistas para cada versión: parado mirando al pie de un
 * árbol, agachado, y una caminata. Volando, sin servidor.
 *
 *   bun blood/scripts/suelo.ts <carpeta> antes=<cliente> ahora=blood/dist/client [--calidad medium,ultra] [--hora 0.36]
 *     [--solo bosque,claro] [--caminar 8] [--bolsa]
 *
 * `--caminar 8`: ocho cuadros de una caminata de 4 m por el bosque templado. `--bolsa`: una bolsa tirada entre las hojas.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { BIOMES, PropKind, biomeAt, createWorld, forestAt, generateSector, heightAt, sitesOf, waterLevelAt } from '../mundo/index.ts'
import type { Biome } from '../mundo/index.ts'
import { road } from './lugares.ts'
import type { Place } from './lugares.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const qualities = option('calidad', 'medium').split(',')
const hour = option('hora', '0.36')
const only = option('solo', '').split(',').filter(Boolean)
const steps = Number(option('caminar', '0'))
const bag = args.includes('--bolsa')
if (bag) args.splice(args.indexOf('--bolsa'), 1)
const [folderArg = '/tmp/amon-suelo', ...given] = args
const folder = resolve(folderArg)
const versions = (given.length > 0 ? given : ['ahora=blood/dist/client']).map((one) => { const at = one.indexOf('='); return { name: one.slice(0, at), client: resolve(one.slice(at + 1)) } })
mkdirSync(folder, { recursive: true })

const world = createWorld({ seed: 7, size: 4096 })
const h = (x: number, z: number): number => heightAt(world, x, z)

/** El árbol con más árboles alrededor bien adentro del bioma, en un lugar llano y con aire de un lado. */
function forestSpot(name: Biome): { x: number; z: number; yaw: number } {
  const biome = BIOMES.indexOf(name)
  const side = world.params.size / 64
  const sites = sitesOf(world)
  let best = { score: -Infinity, x: 0, z: 0, yaw: 0 }
  for (let sz = 6; sz < side - 6; sz += 2) for (let sx = 6; sx < side - 6; sx += 2) {
    const [cx, cz] = [sx * 64 + 32 - world.params.size / 2, sz * 64 + 32 - world.params.size / 2]
    const y = h(cx, cz)
    if (y < 4 || biomeAt(world, cx, cz)[biome]! < 0.9) continue
    if (sites.some((s) => Math.hypot(s.x - cx, s.z - cz) < s.radius + 60)) continue
    const { props } = generateSector(world, sx, sz)
    const trees = Array.from({ length: props.count }, (_, i) => i).filter((i) => props.kind[i]! <= PropKind.DeadTree!)
    for (const i of trees) {
      const [x, z] = [props.x[i]!, props.z[i]!]
      if (waterLevelAt(world, x, z) !== null) continue
      const slope = Math.hypot(h(x + 3, z) - h(x - 3, z), h(x, z + 3) - h(x, z - 3)) / 6
      const near = trees.filter((j) => j !== i && Math.hypot(props.x[j]! - x, props.z[j]! - z) < 9).length
      for (let k = 0; k < 8; k++) {
        const yaw = k / 8 * Math.PI * 2
        const [ex, ez] = [x + Math.sin(yaw) * 3, z + Math.cos(yaw) * 3]
        let clear = 9
        for (let j = 0; j < props.count; j++) if (j !== i) clear = Math.min(clear, Math.hypot(props.x[j]! - ex, props.z[j]! - ez))
        const score = near * 0.6 + forestAt(world, x, z, y) * 2 - slope * 8 + Math.min(clear, 3)
        if (score > best.score) best = { score, x, z, yaw }
      }
    }
  }
  if (best.score === -Infinity) throw new Error(`No hay un árbol bien adentro de ${name}`)
  return best
}

/** Tres vistas alrededor de un árbol: parado mirando al pie, agachado al lado y a lo largo del bosque. */
function views(): Place[] {
  const out: Place[] = []
  for (const name of BIOMES) {
    if (only.length > 0 && !only.some((o) => o === name)) continue
    const s = forestSpot(name)
    const at = (away: number, turn: number): [number, number] => [s.x + Math.sin(s.yaw + turn) * away, s.z + Math.cos(s.yaw + turn) * away]
    const [ax, az] = at(3, 0.18)
    out.push({ name, x: ax, y: h(ax, az) + 1.65, z: az, yaw: s.yaw + 0.05, pitch: -0.5 })
    const [bx, bz] = at(2.2, -0.35)
    out.push({ name: `${name}-agachado`, x: bx, y: h(bx, bz) + 0.75, z: bz, yaw: s.yaw - 0.1, pitch: -0.26 })
    const [cx, cz] = at(5.5, 0.3)
    out.push({ name: `${name}-lejos`, x: cx, y: h(cx, cz) + 1.65, z: cz, yaw: s.yaw + 0.25, pitch: -0.14 })
  }
  if (only.length === 0 || only.includes('claro')) {
    const way = road(world)
    const [x, z] = [way.x + Math.cos(way.yaw) * 9, way.z - Math.sin(way.yaw) * 9]
    out.push({ name: 'claro', x, y: h(x, z) + 1.65, z, yaw: way.yaw + 0.5, pitch: -0.12 })
    out.push({ name: 'claro-abajo', x, y: h(x, z) + 1.65, z, yaw: way.yaw + 0.5, pitch: -0.55 })
  }
  return out
}

type Extra = { bag?(...a: number[]): void }
async function shoot(page: Page, v: Place, file: string): Promise<void> {
  await page.evaluate((p) => { window.__amon.look(p.x, p.y, p.z, p.yaw, p.pitch) }, v)
  await page.waitForTimeout(250)
  await page.waitForFunction(() => window.__amon.settled(), undefined, { timeout: 20_000 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: file, type: 'jpeg', quality: 92 })
}

const places = views()
for (const { name, client } of versions) {
  process.env['AMON_CLIENT'] = client
  const { openFly, withClient } = await import('../../tools/medir/src/correr.ts')
  // Dos Chrome a la vez como mucho: con más, las capturas vencen.
  await withClient(async (browser, origin) => {
    await Promise.all(qualities.map(async (quality) => {
      const page = await openFly(browser, origin, { semilla: '7', mapa: '4096', calidad: quality, limpio: '1', hora: hour })
      for (const v of places) {
        await shoot(page, v, join(folder, `${v.name}.${quality}.${name}.jpg`))
        const s = await page.evaluate(() => window.__amon.stats())
        console.log(`${name} ${quality} ${v.name} · ${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M`)
      }
      if (bag) {
        const v = places[0]!
        const [x, z] = [v.x - Math.sin(v.yaw) * 1.7, v.z - Math.cos(v.yaw) * 1.7]
        await page.evaluate((p) => { (window.__amon as unknown as Extra).bag?.(...p) }, [x, h(x, z), z])
        await shoot(page, { ...v, pitch: -0.62 }, join(folder, `bolsa.${quality}.${name}.jpg`))
        await shoot(page, { ...v, x: v.x + Math.sin(v.yaw) * 4, z: v.z + Math.cos(v.yaw) * 4, y: h(v.x + Math.sin(v.yaw) * 4, v.z + Math.cos(v.yaw) * 4) + 1.65, pitch: -0.24 }, join(folder, `bolsa-lejos.${quality}.${name}.jpg`))
      }
      for (let i = 0; i < steps; i++) {
        const v = places[0]!
        const back = 6 - i / Math.max(steps - 1, 1) * 4
        const [x, z] = [v.x + Math.sin(v.yaw) * back, v.z + Math.cos(v.yaw) * back]
        await page.evaluate((p) => { window.__amon.look(p.x, p.y, p.z, p.yaw, p.pitch) }, { x, y: h(x, z) + 1.65, z, yaw: v.yaw, pitch: -0.34 })
        await page.waitForTimeout(i === 0 ? 900 : 220)
        await page.screenshot({ path: join(folder, `paso-${i}.${quality}.${name}.jpg`), type: 'jpeg', quality: 88 })
      }
      await page.close()
    }))
  })
}
process.exit(0)

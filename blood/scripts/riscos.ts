/**
 * Los cortes de roca de un mundo: acantilados de costa, escalones de tierra adentro, la cantera y las bocas de cueva,
 * siempre los mismos, para comparar antes y después.
 *
 *   bun blood/scripts/riscos.ts <carpeta> [vista,vista…] [--hora 0.42] [--calidad medium] [--cliente blood/dist/client] [--semilla 7] [--mapa 4096]
 *   … --tira 12: en vez de una captura por lugar, doce caminando de costado frente a la pared.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createWorld, heightAt, reservedSitesOf, sitesOf } from '../mundo/index.ts'
import { sizeOf } from './lugares.ts'
import type { Place } from './lugares.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const [seed, size] = [Number(option('semilla', '7')), sizeOf(option('mapa', '4096'))]
const [hour, quality, frames] = [option('hora', '0.42'), option('calidad', 'medium'), Number(option('tira', '1'))]
process.env['AMON_CLIENT'] = resolve(option('cliente', join(import.meta.dir, '../dist/client')))
const folder = resolve(args[0] ?? '/tmp/amon-riscos')
const only = args[1]?.split(',')
mkdirSync(folder, { recursive: true })

const world = createWorld({ seed, size })
const h = (x: number, z: number): number => heightAt(world, x, z)
/** Hacia dónde baja el terreno en 6 m, y cuánto. */
const fall = (x: number, z: number): { dx: number; dz: number; drop: number } => {
  const [gx, gz] = [h(x + 3, z) - h(x - 3, z), h(x, z + 3) - h(x, z - 3)]
  const drop = Math.hypot(gx, gz)
  return { dx: -gx / (drop || 1), dz: -gz / (drop || 1), drop }
}

interface Cliff { x: number; z: number; dx: number; dz: number; drop: number; coast: boolean }
/** Las paredes más altas y largas, lejos entre sí. */
function cliffs(coast: boolean, count: number): Cliff[] {
  const found: Cliff[] = []
  const half = size / 2 - 60
  for (let z = -half; z <= half; z += 14) for (let x = -half; x <= half; x += 14) {
    const y = h(x, z)
    if (y < 3) continue
    const f = fall(x, z)
    if (f.drop < 5.5) continue
    const toe = h(x + f.dx * 14, z + f.dz * 14)
    if (coast ? toe > 2.5 : toe < 5) continue
    // Que siga a los costados.
    let along = 0
    for (const s of [-16, -8, 8, 16]) along += Math.min(fall(x - f.dz * s, z + f.dx * s).drop, 9)
    found.push({ x, z, dx: f.dx, dz: f.dz, drop: along + f.drop, coast })
  }
  found.sort((a, b) => b.drop - a.drop)
  const out: Cliff[] = []
  for (const c of found) {
    if (out.length === count) break
    if (out.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 250)) out.push(c)
  }
  return out
}
/** Parado frente a la pared, abajo si se puede, mirando un poco en diagonal. */
function facing(name: string, c: Cliff, away: number, turn: number, rise = 1.65): Place {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const [x, z] = [c.x + (c.dx * cos - c.dz * sin) * away, c.z + (c.dz * cos + c.dx * sin) * away]
  const y = Math.max(h(x, z), 0) + rise
  const pitch = Math.atan2(h(c.x, c.z) - y, away)
  return { name, x, y, z, yaw: Math.atan2(x - c.x, z - c.z), pitch: Math.min(Math.max(pitch, -0.3), 0.3) }
}
interface Caves { caves(): { x: number; z: number; ready: boolean; mouths: { x: number; y: number; z: number; inX: number; inZ: number }[] }[] }
const views: Place[] = []
cliffs(true, 3).forEach((c, i) => views.push(facing(`costa-${i + 1}`, c, 20, 0.5), facing(`costa-${i + 1}-lejos`, c, 70, 0.9, 3)))
cliffs(false, 3).forEach((c, i) => views.push(facing(`escalon-${i + 1}`, c, 24, 0.5)))
const quarry = sitesOf(world).find((s) => s.kind === 'Quarry')
// Alrededor del anillo, a la altura de los ojos y de costado, y una desde arriba.
if (quarry) for (const k of [0, 1, 2, 3]) {
  const a = k * 1.6 + 0.4
  const r = quarry.radius + 24
  const [x, z] = [quarry.x + Math.sin(a) * r, quarry.z + Math.cos(a) * r]
  views.push({ name: `cantera-${k + 1}`, x, y: h(x, z) + 1.65, z, yaw: a + 0.75, pitch: 0.03 })
}
if (process.env['SOLO_LISTA']) { for (const v of views) console.log(v.name, [v.x, v.y, v.z, v.yaw, v.pitch].map((n) => n.toFixed(1)).join(' ')); process.exit(0) }

const { openFly, withClient } = await import('../../tools/medir/src/correr.ts')
await withClient(async (browser, origin) => {
  const page = await openFly(browser, origin, { semilla: String(seed), mapa: String(size), calidad: quality, limpio: '1', hora: hour })
  // Las bocas las talla un Worker: se preguntan al juego, parado al lado.
  for (const [i, s] of reservedSitesOf(world).filter((one) => one.kind.endsWith('Cave')).slice(0, 4).entries()) {
    if (only && !only.some((name) => name.startsWith('cueva'))) break
    await page.evaluate((v) => { window.__amon.look(v.x, v.y, v.z, 0, 0) }, { x: s.x, y: s.y + 20, z: s.z })
    const mouth = await page.waitForFunction((at) => (window.__amon as unknown as Caves).caves().find((c) => c.ready && Math.hypot(c.x - at.x, c.z - at.z) < 1)?.mouths[0], { x: s.x, z: s.z }, { timeout: 20_000 }).then((found) => found.jsonValue()).catch(() => null)
    if (!mouth) continue
    for (const [name, back, side] of [['', 11, 3.5], ['-lado', 8, -7]] as const) {
      const [x, z] = [mouth.x - mouth.inX * back - mouth.inZ * side, mouth.z - mouth.inZ * back + mouth.inX * side]
      const [aimX, aimZ] = [mouth.x + mouth.inX * 3, mouth.z + mouth.inZ * 3]
      const y = h(x, z) + 1.65
      views.push({ name: `cueva-${i + 1}${name}`, x, y, z, yaw: Math.atan2(x - aimX, z - aimZ), pitch: Math.atan2(h(aimX, aimZ) + 1 - y, Math.hypot(x - aimX, z - aimZ)) })
    }
  }
  for (const view of views) {
    if (only && !only.some((name) => view.name === name || (name.endsWith('*') && view.name.startsWith(name.slice(0, -1))))) continue
    for (let i = 0; i < frames; i++) {
      const side = frames === 1 ? 0 : (i / (frames - 1) - 0.5) * 14
      const [x, z] = [view.x + Math.cos(view.yaw) * side, view.z - Math.sin(view.yaw) * side]
      const at = { ...view, x, z, y: frames === 1 ? view.y : Math.max(h(x, z), 0) + 1.65 }
      await page.evaluate((v) => { window.__amon.look(v.x, v.y, v.z, v.yaw, v.pitch) }, at)
      if (i === 0) {
        await page.waitForTimeout(400)
        await page.waitForFunction(() => window.__amon.settled(), undefined, { timeout: 20_000 })
        await page.waitForTimeout(1500)
      } else await page.waitForTimeout(250)
      await page.screenshot({ path: join(folder, frames === 1 ? `${view.name}.png` : `${view.name}-${String(i).padStart(2, '0')}.png`) })
    }
    const s = await page.evaluate(() => window.__amon.stats())
    console.log(`${view.name} · ${s.fps.toFixed(0)} fps · ${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos`)
  }
})
process.exit(0)

/** Busca en el mundo una playa, un bosque, un acantilado y una vista alta, y los fotografía a varias horas. */
import type { Page } from 'playwright'
import { createWorld, findSpawn, forestAt, generateTile, heightAt } from '@amon/shared/worldgen'
import type { World } from '@amon/shared/worldgen'
import { WORLD_SIZES } from '@amon/shared/config'

interface View { name: string; x: number; y: number; z: number; yaw: number; pitch: number }

/** Rumbo (yaw) hacia donde `score` da más. */
function bestYaw(score: (dx: number, dz: number) => number): number {
  let best = 0
  let top = -Infinity
  for (let k = 0; k < 32; k++) {
    const yaw = (k / 32) * Math.PI * 2
    const value = score(-Math.sin(yaw), -Math.cos(yaw))
    if (value > top) { top = value; best = yaw }
  }
  return best
}

export function findViews(world: World): View[] {
  const h = (x: number, z: number): number => heightAt(world, x, z)
  const half = world.params.size / 2 - 200
  const spawn = findSpawn(world, 0)
  const beachYaw = bestYaw((dx, dz) => {
    // A lo largo de la orilla: agua cerca de un lado, tierra adelante.
    let s = 0
    for (let d = 10; d <= 160; d += 10) s -= Math.abs(h(spawn.x + dx * d, spawn.z + dz * d) - 0.6)
    return s
  })
  let forest = { v: -1, x: 0, z: 0 }
  let meadow = { v: -1, x: 0, z: 0 }
  let cliff = { v: -1, x: 0, z: 0 }
  let high = { v: -1, x: 0, z: 0 }
  for (let z = -half; z <= half; z += 40) {
    for (let x = -half; x <= half; x += 40) {
      const y = h(x, z)
      if (y > high.v) high = { v: y, x, z }
      if (y < 1.5) continue
      let density = 0
      for (const [dx, dz] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]] as const) density += forestAt(world, x + dx, z + dz, h(x + dx, z + dz))
      const slope = Math.hypot(h(x + 8, z) - h(x - 8, z), h(x, z + 8) - h(x, z - 8)) / 16
      const f = density - slope * 4
      if (f > forest.v) {
        // Suelo de bosque de verdad: ni camino ni sitio.
        const m = generateTile(world, x - 32, z - 32, 1).materials
        if (m[(32 * 65 + 32) * 4 + 3]! > 190) forest = { v: f, x, z }
      }
      if (y > 8 && y < 60 && slope < 0.15 && density < 0.6) {
        const g = generateTile(world, x - 32, z - 32, 1).materials[(32 * 65 + 32) * 4]! / 255 - slope
        if (g > meadow.v) meadow = { v: g, x, z }
      }
      // Pie de acantilado: playa angosta con pared cerca.
      if (y < 5) {
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2
          const rise = h(x + Math.cos(a) * 45, z + Math.sin(a) * 45) - y
          if (rise > cliff.v) cliff = { v: rise, x, z }
        }
      }
    }
  }
  const cliffYaw = bestYaw((dx, dz) => h(cliff.x + dx * 60, cliff.z + dz * 60) + h(cliff.x + dx * 90, cliff.z + dz * 90) * 0.3)
  // Se mira desde el mar, a unos 70 m de la pared.
  const off = { x: cliff.x + Math.sin(cliffYaw) * 40, z: cliff.z + Math.cos(cliffYaw) * 40 }
  const highYaw = Math.atan2(high.x, high.z)
  return [
    { name: 'playa', x: spawn.x, y: spawn.y + 1.65, z: spawn.z, yaw: beachYaw, pitch: -0.04 },
    { name: 'bosque', x: forest.x, y: h(forest.x, forest.z) + 1.65, z: forest.z, yaw: 2.4, pitch: 0.06 },
    { name: 'pradera', x: meadow.x, y: h(meadow.x, meadow.z) + 1.65, z: meadow.z, yaw: 0.6, pitch: -0.08 },
    { name: 'acantilado', x: off.x, y: Math.max(h(off.x, off.z), 0) + 3, z: off.z, yaw: cliffYaw + 0.35, pitch: 0.06 },
    { name: 'alta', x: high.x, y: high.v + 25, z: high.z, yaw: highYaw, pitch: -0.2 },
  ]
}

export async function capture(page: Page, folder: string, map: string, only: string, hours: number[]): Promise<void> {
  const size = WORLD_SIZES.find((s) => s === Number(map))
  if (!size) throw new Error(`mapa desconocido: ${map}`)
  const seed = Number(new URL(page.url()).searchParams.get('semilla'))
  for (const view of findViews(createWorld({ seed, size }))) {
    if (only && !only.split(',').includes(view.name)) continue
    await page.evaluate((v) => { window.__amon.look(v.x, v.y, v.z, v.yaw, v.pitch) }, view)
    await page.waitForTimeout(500)
    await page.waitForFunction(() => window.__amon.settled(), undefined, { timeout: 30_000 })
    for (const hour of hours) {
      await page.evaluate((t) => { window.__amon.time(t) }, hour)
      await page.waitForTimeout(500)
      const file = `${folder}/${view.name}-${map}-${hour.toFixed(2)}.png`
      await page.screenshot({ path: file })
      const s = await page.evaluate(() => window.__amon.stats())
      console.log(`${file} · ${s.fps.toFixed(0)} fps · ${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos`)
    }
  }
}

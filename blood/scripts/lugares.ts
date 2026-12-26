/** Dónde se para la cámara para mirar o medir el mundo de Blood: lo comparten `vistas.ts` y `gpu.ts`. */
import { forestAt, heightAt } from '../../shared/src/worldgen/index.ts'
import type { World } from '../../shared/src/worldgen/index.ts'

export interface Place { name: string; x: number; y: number; z: number; yaw: number; pitch: number }

/** Parado en un camino, con bosque a los costados y el camino adelante. */
export function road(world: World): Place {
  const h = (x: number, z: number): number => heightAt(world, x, z)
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

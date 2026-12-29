/**
 * Casos de la simulación en un mundo de prueba con agua, laderas, un borde sin cargar y colliders de las
 * tres formas. Desde la raíz del repo: `bun blood/golden/gen/sim-extra.ts [multiplicador] [salida]`.
 *
 * Los pasos van encadenados para no repetir el estado: `player` deja uno y cada `step_player` arranca del
 * estado del renglón anterior; lo mismo `create_projectile` y `sweep_projectile`.
 */
import { DT, box, cylinder, makeWorld, prism } from '../../../shared/test/sim-world.ts'
import { Button } from '../../../shared/src/protocol/index.ts'
import {
  createPlayerState, createProjectile, createRay, createRayHit, playerFlags, propCollider, raycastPlayer, raycastWorld,
  resetHit, setRayBetween, setRayFromView, stepPlayer, sweepProjectile,
} from '../../../shared/src/sim/index.ts'
import type { Collider, PlayerState, Ray, RayHit } from '../../../shared/src/sim/index.ts'

const times = Number(process.argv[2] ?? 1)
const output = process.argv[3] ?? new URL('../casos/sim-extra.txt', import.meta.url).pathname
const lines: string[] = ['# Lo escribe golden/gen/sim-extra.ts: ahí dice qué es cada caso.']

const view = new DataView(new ArrayBuffer(8))
function f(...values: number[]): string {
  return values.map((v) => {
    view.setFloat64(0, v)
    return `x${view.getBigUint64(0).toString(16).padStart(16, '0')}`
  }).join(' ')
}
const clean = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : Math.fround(v))
function near(...values: number[]): string { return f(...values.map(clean)) }
const b = (v: boolean): string => (v ? '1' : '0')

let seed = 20261
function next(): number {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed >>> 8
}
const r = (from: number, to: number): number => from + (next() / 16777216) * (to - from)
const chance = (p: number): boolean => next() < p * 16777216

/** Los mismos en `sim/golden_tests.blood`. */
const GROUNDS = [
  // Lomas suaves con un borde sin cargar.
  (x: number, z: number) => (x > 26 ? null : 2 + Math.abs((x + z) % 9) * 0.3 + Math.abs((x - 2 * z) % 7) * 0.1),
  // Laderas que no se caminan.
  (x: number, z: number) => Math.abs((x * 0.7 + z) % 8) * 1.3,
  // Playa y lago.
  (_x: number, z: number) => Math.max(-6, z * 0.35),
]
const WATERS = [() => null, () => null, (_x: number, z: number) => (z < 4 ? 0.2 : null)]

const worlds = GROUNDS.map((ground, w) => {
  const colliders: Collider[] = Array.from({ length: 70 }, (_, i) => {
    const [x, z] = [r(-20, 20), r(-20, 20)]
    const y = (ground(x, z) ?? 0) + r(-0.5, 1.8)
    if (chance(0.3)) return cylinder(x, y - 1, z, r(0.2, 1.2), r(0.5, 4), 100 + i)
    if (chance(0.25)) return prism(x, y, z, r(0.3, 1.2), r(0.05, 1.5), r(-7, 7), 100 + i)
    const c = box(x, y, z, r(0.1, 1.6), r(0.05, 1.5), chance(0.5) ? 0.1 : r(0.1, 1.6), r(-7, 7), 100 + i)
    if (chance(0.1)) c.passable = true
    return c
  })
  for (const c of colliders) {
    lines.push(c.kind === 'cylinder' ? `collider ${w} 0 ${f(c.x, c.y, c.z, 0, c.radius, c.height, 0, 0, 0, 0)} ${c.id} 0`
      : c.kind === 'box' ? `collider ${w} 1 ${f(c.x, c.y, c.z, c.yaw, 0, 0, c.hx, c.hy, c.hz, 0)} ${c.id} ${b(c.passable ?? false)}`
        : `collider ${w} 2 ${f(c.x, c.y, c.z, c.yaw, 0, 0, 0, c.hy, 0, c.inner)} ${c.id} 0`)
  }
  return makeWorld(ground, colliders, WATERS[w])
})

const state = (s: PlayerState): string => `${f(s.x, s.y, s.z, s.vx, s.vy, s.vz)} ${playerFlags(s, false, false)}`

const LIFE = 150
for (let n = 0; n < 36 * times; n++) {
  const w = n % 3
  const s = createPlayerState(Math.fround(r(-18, 18)), 0, Math.fround(r(-18, 18)))
  s.y = Math.fround((worlds[w].ground(s.x, s.z) ?? 0) + r(0, 5))
  if (chance(0.3)) [s.vx, s.vy, s.vz] = [Math.fround(r(-10, 10)), Math.fround(r(-40, 5)), Math.fround(r(-10, 10))]
  lines.push(`player ${w} ${state(s)}`)
  let buttons = 0
  let yaw = r(-3, 3)
  for (let i = 0; i < LIFE; i++) {
    if (i % 12 === 0) {
      // Casi siempre hacia el medio, donde hay con qué chocar.
      yaw = chance(0.7) ? clean(Math.atan2(s.x, s.z)) + r(-1.2, 1.2) : r(-4, 4)
      if (chance(0.05)) yaw *= 1e6
      buttons = chance(0.8) ? Button.Forward : next() & 15
      if (chance(0.6)) buttons |= Button.Run
      if (chance(0.3)) buttons |= Button.Jump
      if (chance(0.15)) buttons |= Button.Crouch
      if (chance(0.05)) buttons |= Button.Aim
      if (chance(0.2)) buttons |= next() & 15
    } else yaw += r(-0.1, 0.1)
    stepPlayer(s, { buttons, yaw, pitch: 0 }, DT, worlds[w])
    lines.push(`step_player ${buttons} ${f(yaw)} = ${state(s)}`)
  }
}

const KINDS = { none: 0, terrain: 1, cylinder: 2, box: 3, player: 4 } as const
const result = (better: boolean, hit: RayHit): string => (hit.kind === 'none' ? '0 0'
  : `${b(better)} ${KINDS[hit.kind]} ${hit.id} ${near(hit.distance, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz)}`)
const rayText = (ray: Ray): string => f(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, ray.max)

const ray = createRay()
const hit = createRayHit()
for (let n = 0; n < 1000 * times; n++) {
  const w = n % 3
  const from: [number, number, number] = [r(-24, 24), r(0, 9), r(-24, 24)]
  if (chance(0.5)) {
    // La mayoría apunta a un collider.
    const c = worlds[w].colliders[next() % 70]
    const to: [number, number, number] = chance(0.8)
      ? [c.x + r(-0.4, 0.4), c.y + r(-0.2, 1), c.z + r(-0.4, 0.4)]
      : [r(-24, 24), r(-2, 6), r(-24, 24)]
    // Rayos derechos: los ejes y la vertical tienen su propio camino.
    if (chance(0.2)) to[0] = from[0]
    if (chance(0.2)) to[2] = from[2]
    setRayBetween(ray, ...from, ...to)
    lines.push(`ray_between ${f(...from, ...to)} = ${rayText(ray)}`)
  } else {
    const [yaw, pitch, max] = [r(-7, 7), r(-1.5, 1.5), r(2, 60)]
    setRayFromView(ray, ...from, yaw, pitch, max)
    ray.dx = clean(ray.dx)
    ray.dy = clean(ray.dy)
    ray.dz = clean(ray.dz)
    lines.push(`ray_from_view ${f(...from, yaw, pitch, max)} = ${rayText(ray)}`)
  }
  // Cada consulta usa el rayo del renglón anterior.
  resetHit(hit)
  const better = raycastWorld(worlds[w], ray, hit)
  lines.push(`raycast_world ${w} = ${result(better, hit)}`)
}

for (let n = 0; n < 400 * times; n++) {
  const pose = { x: r(-5, 5), y: r(-1, 1), z: r(-5, 5), crouching: chance(0.3) }
  setRayBetween(ray, r(-9, 9), r(-1, 3), r(-9, 9), pose.x + r(-0.4, 0.4), pose.y + r(-0.2, 2), pose.z + r(-0.4, 0.4))
  if (chance(0.5)) ray.max *= 2
  resetHit(hit)
  const better = raycastPlayer(pose, n, ray, hit)
  lines.push(`raycast_player ${f(pose.x, pose.y, pose.z)} ${b(pose.crouching)} ${n} ${rayText(ray)} = ${result(better, hit)}${better ? ` ${hit.zone}` : ''}`)
}

for (let n = 0; n < 60 * times; n++) {
  const w = n % 3
  const speed = r(20, 750)
  const def = { gravity: 9.81, drag: r(0, 0.006), life: 3 }
  const p = createProjectile(r(-24, 24), r(5, 12), r(-24, 24), r(-0.6, 0.6) * speed, r(-0.2, 0.2) * speed, r(-0.6, 0.6) * speed)
  lines.push(`create_projectile ${f(p.x, p.y, p.z, p.vx, p.vy, p.vz)}`)
  resetHit(hit)
  for (let i = 0; i < 12 && hit.kind === 'none'; i++) {
    const better = sweepProjectile(p, def, DT, worlds[w], ray, hit)
    lines.push(`sweep_projectile ${f(def.gravity, def.drag, def.life)} ${w} = ${f(p.x, p.y, p.z, p.vx, p.vy, p.vz, p.px, p.py, p.pz, p.age)} ${result(better, hit)}`)
  }
}

for (let kind = 0; kind <= 11; kind++) {
  const scale = Math.fround(r(0.5, 1.5))
  const shape = propCollider(kind as Parameters<typeof propCollider>[0], scale)
  lines.push(`prop_collider ${kind} ${f(scale)} = ${shape ? f(shape.radius, shape.height) : '-'}`)
}

await Bun.write(output, `${lines.join('\n')}\n`)
console.log(`${output}: ${lines.length} renglones`)

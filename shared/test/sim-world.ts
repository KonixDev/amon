import { TICK_HZ } from '../src/config.ts'
import { createPlayerState, stepPlayer } from '../src/sim/index.ts'
import type { BoxCollider, Collider, CollisionWorld, CylinderCollider, PlayerState, PrismCollider } from '../src/sim/index.ts'

export const DT = 1 / TICK_HZ

export interface TestWorld extends CollisionWorld {
  colliders: Collider[]
}

/** Mundo de prueba: terreno y agua por función, colliders en una lista. */
export function makeWorld(
  ground: (x: number, z: number) => number | null = () => 0,
  colliders: Collider[] = [],
  water: (x: number, z: number) => number | null = () => null,
): TestWorld {
  return {
    size: 2048, ground, water, colliders,
    forEachCollider(_minX, _minZ, _maxX, _maxZ, cb) {
      for (const c of colliders) cb(c)
    },
  }
}

export function box(
  x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0, id = 1,
): BoxCollider {
  return { kind: 'box', x, y, z, yaw, hx, hy, hz, id }
}

/** Triángulo con el centro en `x, y, z`. */
export function prism(x: number, y: number, z: number, inner: number, hy: number, yaw = 0, id = 1): PrismCollider {
  return { kind: 'prism', x, y, z, yaw, inner, hy, id }
}

export function cylinder(x: number, y: number, z: number, radius: number, height: number, id = 1): CylinderCollider {
  return { kind: 'cylinder', x, y, z, radius, height, id }
}

/** Jugador ya apoyado en el piso. */
export function standing(world: CollisionWorld, x: number, z: number, y = world.ground(x, z) ?? 0): PlayerState {
  const s = createPlayerState(x, y, z)
  walk(world, s, 0, 0, 3)
  return s
}

export function walk(
  world: CollisionWorld, s: PlayerState, buttons: number, yaw: number, steps: number, each?: () => void,
): void {
  for (let i = 0; i < steps; i++) {
    stepPlayer(s, { buttons, yaw, pitch: 0 }, DT, world)
    each?.()
  }
}

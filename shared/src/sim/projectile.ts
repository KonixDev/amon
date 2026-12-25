/** Flechas y balas: gravedad y rozamiento. La misma función en los dos lados. */
import { raycastWorld, setRayBetween } from './ray.ts'
import type { Ray, RayHit } from './ray.ts'
import type { CollisionWorld } from './types.ts'

/** Vuelo de una munición. */
export interface ProjectileDef {
  /** m/s² hacia abajo. */
  gravity: number
  /** Rozamiento cuadrático (1/m): la velocidad cae `drag · v²` por segundo. */
  drag: number
  /** Segundos hasta desaparecer. */
  life: number
}

export interface ProjectileState {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** Posición antes del último paso. */
  px: number
  py: number
  pz: number
  /** Segundos en el aire. */
  age: number
}

export function createProjectile(
  x: number, y: number, z: number, vx: number, vy: number, vz: number,
): ProjectileState {
  return { x, y, z, vx, vy, vz, px: x, py: y, pz: z, age: 0 }
}

/** Avanza el vuelo sin mirar choques. */
export function stepProjectile(p: ProjectileState, def: ProjectileDef, dt: number): void {
  p.px = p.x
  p.py = p.y
  p.pz = p.z
  const half = def.gravity * dt * 0.5
  const vy = p.vy - half
  const speed = Math.sqrt(p.vx * p.vx + vy * vy + p.vz * p.vz)
  const keep = 1 / (1 + def.drag * speed * dt)
  const nx = p.vx * keep
  const ny = vy * keep - half
  const nz = p.vz * keep
  p.x += (p.vx + nx) * 0.5 * dt
  p.y += (p.vy + ny) * 0.5 * dt
  p.z += (p.vz + nz) * 0.5 * dt
  p.vx = nx
  p.vy = ny
  p.vz = nz
  p.age += dt
}

/** Rayo que cubre el último paso: con él se prueba el mundo y cada jugador, sin saltear nada. */
export function projectileRay(p: ProjectileState, ray: Ray): void {
  setRayBetween(ray, p.px, p.py, p.pz, p.x, p.y, p.z)
}

/**
 * Paso + barrido contra el mundo. Deja en `ray` el tramo recorrido (para seguir con `raycastPlayer`)
 * y en `hit` lo que tocó; `hit` tiene que venir limpio (`resetHit`). No mueve el proyectil al choque.
 */
export function sweepProjectile(
  p: ProjectileState, def: ProjectileDef, dt: number, world: CollisionWorld, ray: Ray, hit: RayHit,
): boolean {
  stepProjectile(p, def, dt)
  projectileRay(p, ray)
  return raycastWorld(world, ray, hit)
}

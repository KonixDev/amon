/** Rayos contra terreno, árboles, rocas, piezas y jugadores. No asignan memoria. */
import { HitZone } from '../protocol/enums.ts'
import { playerHeight } from './player.ts'
import { PRISM_NX, PRISM_NZ } from './types.ts'
import type { Collider, CollisionWorld } from './types.ts'

/** Segmento desde `o`, con dirección unitaria `d` y largo `max`. */
export interface Ray {
  ox: number
  oy: number
  oz: number
  dx: number
  dy: number
  dz: number
  max: number
}

/**
 * Lo primero que toca el rayo. Las funciones solo escriben acá si encuentran algo MÁS CERCA que lo
 * anotado: se llaman seguidas (mundo, después cada jugador) y queda el golpe más cercano.
 */
export interface RayHit {
  kind: 'none' | 'terrain' | 'cylinder' | 'box' | 'player'
  /** `resourceId` en `cylinder`; id de pieza en `box`, que vale también para los prismas; en `player`, el que pasó quien llama. */
  id: number
  /** Solo en `player`. */
  zone: HitZone
  distance: number
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
}

export function createRay(): Ray {
  return { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: -1, max: 0 }
}

export function createRayHit(): RayHit {
  return { kind: 'none', id: 0, zone: HitZone.Torso, distance: Infinity, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 }
}

/** Deja el golpe vacío. Hay que llamarla antes de cada consulta nueva. */
export function resetHit(hit: RayHit): void {
  hit.kind = 'none'
  hit.id = 0
  hit.distance = Infinity
}

/** Arma el rayo que va de un punto a otro. */
export function setRayBetween(
  ray: Ray, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
): void {
  const dx = x1 - x0
  const dy = y1 - y0
  const dz = z1 - z0
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const inv = length > 0 ? 1 / length : 0
  ray.ox = x0
  ray.oy = y0
  ray.oz = z0
  ray.dx = dx * inv
  ray.dy = dy * inv
  ray.dz = dz * inv
  ray.max = length
}

/** Arma el rayo de la mirada: yaw 0 mira a -z y pitch positivo, arriba. */
export function setRayFromView(
  ray: Ray, x: number, y: number, z: number, yaw: number, pitch: number, max: number,
): void {
  const flat = Math.cos(pitch)
  ray.ox = x
  ray.oy = y
  ray.oz = z
  ray.dx = -Math.sin(yaw) * flat
  ray.dy = Math.sin(pitch)
  ray.dz = -Math.cos(yaw) * flat
  ray.max = max
}

function record(
  hit: RayHit, ray: Ray, kind: RayHit['kind'], id: number, t: number, nx: number, ny: number, nz: number,
): void {
  hit.kind = kind
  hit.id = id
  hit.distance = t
  hit.x = ray.ox + ray.dx * t
  hit.y = ray.oy + ray.dy * t
  hit.z = ray.oz + ray.dz * t
  hit.nx = nx
  hit.ny = ny
  hit.nz = nz
}

/** Largo de cada tramo en que se piden colliders: evita rectángulos enormes en rayos largos. */
const CHUNK = 16

// Consulta en curso, para que el callback no sea un cierre nuevo por llamada.
let currentRay: Ray = createRay()
let currentHit: RayHit = createRayHit()
let anyHit = false

function testCollider(c: Collider): void {
  const found = c.kind === 'cylinder'
    ? rayCylinder(currentRay, c.x, c.y, c.z, c.radius, c.height, currentHit.distance)
    : c.kind === 'prism'
      ? rayPrism(currentRay, c.x, c.y, c.z, c.yaw, c.inner, c.hy, currentHit.distance)
      : rayBox(currentRay, c.x, c.y, c.z, c.yaw, c.hx, c.hy, c.hz, currentHit.distance)
  if (found < 0) return
  record(currentHit, currentRay, c.kind === 'cylinder' ? 'cylinder' : 'box', c.id, found, hitNx, hitNy, hitNz)
  anyHit = true
}

/** Primer choque contra terreno, cilindros, cajas y prismas. Devuelve si mejoró `hit`. */
export function raycastWorld(world: CollisionWorld, ray: Ray, hit: RayHit): boolean {
  currentRay = ray
  currentHit = hit
  anyHit = false
  for (let from = 0; from <= ray.max && from < hit.distance; from += CHUNK) {
    const to = Math.min(ray.max, from + CHUNK)
    const x0 = ray.ox + ray.dx * from
    const x1 = ray.ox + ray.dx * to
    const z0 = ray.oz + ray.dz * from
    const z1 = ray.oz + ray.dz * to
    world.forEachCollider(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), testCollider)
  }
  return raycastTerrain(world, ray, hit) || anyHit
}

/** Próximo cruce de `p + d·t` con un entero, después de `t`. */
function nextCross(p: number, d: number, t: number): number {
  if (d === 0) return Infinity
  const at = p + d * t
  const line = d > 0 ? Math.floor(at + 1e-7) + 1 : Math.ceil(at - 1e-7) - 1
  return (line - p) / d
}

/**
 * Exacto contra la malla: el terreno es plano dentro de cada triángulo de 1 m, así que alcanza con
 * mirar los cruces con las líneas `x`, `z` y la diagonal `x + z` enteras.
 */
function raycastTerrain(world: CollisionWorld, ray: Ray, hit: RayHit): boolean {
  const end = Math.min(ray.max, hit.distance)
  const { ox, oy, oz, dx, dy, dz } = ray
  let t = 0
  let ground = world.ground(ox, oz)
  let gap = ground === null ? Infinity : oy - ground
  while (true) {
    if (gap <= 0) break
    if (!(t < end)) return false
    const next = Math.min(end, nextCross(ox, dx, t), nextCross(oz, dz, t), nextCross(ox + oz, dx + dz, t))
    ground = world.ground(ox + dx * next, oz + dz * next)
    const nextGap = ground === null ? Infinity : oy + dy * next - ground
    if (nextGap <= 0) {
      t = gap === Infinity ? next : t + (next - t) * (gap / (gap - nextGap))
      break
    }
    t = next
    gap = nextGap
  }
  if (t > end || t >= hit.distance) return false
  const x = ox + dx * t
  const z = oz + dz * t
  const here = world.ground(x, z) ?? 0
  const gx = ((world.ground(x + 0.1, z) ?? here) - (world.ground(x - 0.1, z) ?? here)) * 5
  const gz = ((world.ground(x, z + 0.1) ?? here) - (world.ground(x, z - 0.1) ?? here)) * 5
  const inv = 1 / Math.sqrt(1 + gx * gx + gz * gz)
  record(hit, ray, 'terrain', 0, t, -gx * inv, inv, -gz * inv)
  return true
}

let hitNx = 0
let hitNy = 0
let hitNz = 0

/** Distancia al cilindro vertical (base en `y`) o -1. Deja la normal en `hitN*`. */
function rayCylinder(
  ray: Ray, x: number, y: number, z: number, radius: number, height: number, before: number,
): number {
  const px = ray.ox - x
  const pz = ray.oz - z
  const { dx, dy, dz } = ray
  let near = -Infinity
  let far = Infinity
  hitNx = 0
  hitNy = 1
  hitNz = 0
  const a = dx * dx + dz * dz
  const c = px * px + pz * pz - radius * radius
  if (a > 1e-12) {
    const b = px * dx + pz * dz
    const disc = b * b - a * c
    if (disc < 0) return -1
    const root = Math.sqrt(disc)
    near = (-b - root) / a
    far = (-b + root) / a
  } else if (c > 0) return -1
  const side = near
  if (Math.abs(dy) > 1e-12) {
    const t0 = (y - ray.oy) / dy
    const t1 = (y + height - ray.oy) / dy
    near = Math.max(near, Math.min(t0, t1))
    far = Math.min(far, Math.max(t0, t1))
  } else if (ray.oy < y || ray.oy > y + height) return -1
  if (near > far || far < 0) return -1
  const t = Math.max(0, near)
  if (t > ray.max || t >= before) return -1
  if (near === side) {
    hitNx = (px + dx * t) / radius
    hitNy = 0
    hitNz = (pz + dz * t) / radius
  } else hitNy = dy > 0 ? -1 : 1
  return t
}

/** Distancia a la caja girada (centro en `y`) o -1. Deja la normal en `hitN*`. */
function rayBox(
  ray: Ray, x: number, y: number, z: number, yaw: number, hx: number, hy: number, hz: number, before: number,
): number {
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  const wx = ray.ox - x
  const wz = ray.oz - z
  const px = wx * cos - wz * sin
  const py = ray.oy - y
  const pz = wx * sin + wz * cos
  const dx = ray.dx * cos - ray.dz * sin
  const dz = ray.dx * sin + ray.dz * cos
  let near = -Infinity
  let far = Infinity
  let axis = 0
  for (let k = 0; k < 3; k++) {
    const p = k === 0 ? px : k === 1 ? py : pz
    const d = k === 0 ? dx : k === 1 ? ray.dy : dz
    const half = k === 0 ? hx : k === 1 ? hy : hz
    if (Math.abs(d) < 1e-12) {
      if (Math.abs(p) > half) return -1
      continue
    }
    const t0 = (-half - p) / d
    const t1 = (half - p) / d
    const enter = Math.min(t0, t1)
    if (enter > near) {
      near = enter
      axis = k
    }
    far = Math.min(far, Math.max(t0, t1))
  }
  if (near > far || far < 0) return -1
  const t = Math.max(0, near)
  if (t > ray.max || t >= before) return -1
  const lx = axis === 0 ? (dx > 0 ? -1 : 1) : 0
  const lz = axis === 2 ? (dz > 0 ? -1 : 1) : 0
  hitNx = lx * cos + lz * sin
  hitNy = axis === 1 ? (ray.dy > 0 ? -1 : 1) : 0
  hitNz = lz * cos - lx * sin
  return t
}

/** Distancia al prisma triangular (centro en `y`) o -1. Deja la normal en `hitN*`. */
function rayPrism(
  ray: Ray, x: number, y: number, z: number, yaw: number, inner: number, hy: number, before: number,
): number {
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  const wx = ray.ox - x
  const wz = ray.oz - z
  const px = wx * cos - wz * sin
  const pz = wx * sin + wz * cos
  const dx = ray.dx * cos - ray.dz * sin
  const dz = ray.dx * sin + ray.dz * cos
  let near = -Infinity
  let far = Infinity
  let face = 0
  // Tres lados y las dos tapas: cada cara deja pasar el rayo solo de un lado.
  for (let k = 0; k < 5; k++) {
    const up = k === 3 ? 1 : k === 4 ? -1 : 0
    const nx = k < 3 ? PRISM_NX[k] : 0
    const nz = k < 3 ? PRISM_NZ[k] : 0
    const out = px * nx + (ray.oy - y) * up + pz * nz - (k < 3 ? inner : hy)
    const speed = dx * nx + ray.dy * up + dz * nz
    if (Math.abs(speed) < 1e-12) {
      if (out > 0) return -1
      continue
    }
    const t = -out / speed
    if (speed > 0) far = Math.min(far, t)
    else if (t > near) {
      near = t
      face = k
    }
  }
  if (near > far || far < 0) return -1
  const t = Math.max(0, near)
  if (t > ray.max || t >= before) return -1
  const lx = face < 3 ? PRISM_NX[face] : 0
  const lz = face < 3 ? PRISM_NZ[face] : 0
  hitNx = lx * cos + lz * sin
  hitNy = face === 3 ? 1 : face === 4 ? -1 : 0
  hitNz = lz * cos - lx * sin
  return t
}

/** Lo que hace falta de un jugador para acertarle. Sirve el estado o una pose rebobinada. */
export interface PlayerPose {
  x: number
  y: number
  z: number
  crouching: boolean
}

// Cuerpo parado (1,8 m): piernas hasta 0,85, torso hasta 1,5 y cabeza. Agachado se achica parejo.
const LEGS_TOP = 0.85 / 1.8
const TORSO_TOP = 1.5 / 1.8
const LEGS_RADIUS = 0.24
const TORSO_RADIUS = 0.28
const HEAD_RADIUS = 0.16

/** Primer choque contra el cuerpo de un jugador, con su zona. Devuelve si mejoró `hit`. */
export function raycastPlayer(player: PlayerPose, id: number, ray: Ray, hit: RayHit): boolean {
  const height = playerHeight(player)
  const legs = height * LEGS_TOP
  const torso = height * TORSO_TOP
  const { x, y, z } = player
  let better = false
  let t = rayCylinder(ray, x, y, z, LEGS_RADIUS, legs, hit.distance)
  if (t >= 0) {
    record(hit, ray, 'player', id, t, hitNx, hitNy, hitNz)
    hit.zone = HitZone.Legs
    better = true
  }
  t = rayCylinder(ray, x, y + legs, z, TORSO_RADIUS, torso - legs, hit.distance)
  if (t >= 0) {
    record(hit, ray, 'player', id, t, hitNx, hitNy, hitNz)
    hit.zone = HitZone.Torso
    better = true
  }
  t = rayCylinder(ray, x, y + torso, z, HEAD_RADIUS, height - torso, hit.distance)
  if (t >= 0) {
    record(hit, ray, 'player', id, t, hitNx, hitNy, hitNz)
    hit.zone = HitZone.Head
    better = true
  }
  return better
}

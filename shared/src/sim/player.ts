/** Movimiento del jugador. Lo corren igual el servidor (que manda) y el cliente (que predice). */
import { Button, PlayerFlag } from '../protocol/enums.ts'
import { PRISM_NX, PRISM_NZ } from './types.ts'
import type { Collider, CollisionWorld } from './types.ts'

export const PLAYER_RADIUS = 0.35
export const PLAYER_HEIGHT = 1.8
export const PLAYER_CROUCH_HEIGHT = 1.2
export const EYE_HEIGHT = 1.65
export const EYE_CROUCH_HEIGHT = 1.05
export const STEP_HEIGHT = 0.45
export const WALK_SPEED = 3.2
export const RUN_SPEED = 5.8
export const CROUCH_SPEED = 1.6
export const SWIM_SPEED = 2
/** Más que la real: el salto se siente firme y dura 0,7 s. */
export const PLAYER_GRAVITY = 18
export const JUMP_HEIGHT = 1.1
export const JUMP_SPEED = Math.sqrt(2 * PLAYER_GRAVITY * JUMP_HEIGHT)
/** Tangente de la pendiente máxima caminable (50°). */
export const MAX_SLOPE = 1.19175
/** Con más agua que esto sobre el fondo se nada; con menos se camina. */
export const SWIM_DEPTH = 1.25

/** Ponerse a caminar y doblar: 3,2 m/s en dos décimas. */
const GROUND_ACCEL = 16
/** De caminar a correr hay que tomar envión. */
const RUN_ACCEL = 6
const GROUND_FRICTION = 14
const AIR_ACCEL = 3
const WATER_ACCEL = 6
/** Velocidad que cuesta cada metro que se sube por metro que se avanza. */
const CLIMB_COST = 0.4
/** El golpe al caer frena desde esta velocidad (m/s), y al sumar `LANDING_RANGE` se lleva `LANDING_LOSS`. */
const LANDING_SPEED = 4
const LANDING_RANGE = 12
const LANDING_LOSS = 0.7
/** Con más agua que esto ya cuesta avanzar. */
const WADE_DEPTH = 0.1
const MAX_FALL_SPEED = 55
/** Tope horizontal: solo se alcanza resbalando. */
const MAX_SLIDE_SPEED = 10
/** En el aire no hay escalón automático, solo esta tolerancia. */
const AIR_STEP = 0.1
/** Menos que medio radio: el centro nunca llega a cruzar una cara en un tramo. */
const SUBSTEP = 0.15
/** Roce que no cuenta como estar encima ni debajo de algo. */
const TOUCH = 0.01
const MAX_PASSES = 8
/** Resbalar nunca aleja más que el tramo; esto deja lugar para el roce. */
const MAX_PUSH = SUBSTEP * 1.25

/**
 * Entra entero en `Snapshot.self`: posición y velocidad se redondean a f32 en cada paso, así que
 * el cliente puede retomar desde lo que mandó el servidor sin error.
 */
export interface PlayerState {
  /** Pies. */
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  grounded: boolean
  crouching: boolean
  /** Salida del último paso: se está moviendo corriendo. */
  running: boolean
  /** Salida del último paso: está nadando. */
  inWater: boolean
}

export interface PlayerInput {
  /** Combinación de `Button`. */
  buttons: number
  yaw: number
  pitch: number
}

export function createPlayerState(x: number, y: number, z: number): PlayerState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: false, crouching: false, running: false, inWater: false }
}

/** Alto actual del cuerpo. */
export function playerHeight(state: { crouching: boolean }): number {
  return state.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT
}

/** Altura de los ojos sobre los pies. */
export function eyeHeight(state: { crouching: boolean }): number {
  return state.crouching ? EYE_CROUCH_HEIGHT : EYE_HEIGHT
}

/** `flags` del protocolo a partir del estado. */
export function playerFlags(state: PlayerState, aiming: boolean, dead: boolean): number {
  return (state.grounded ? PlayerFlag.Grounded : 0) | (state.crouching ? PlayerFlag.Crouching : 0) |
    (state.running ? PlayerFlag.Running : 0) | (state.inWater ? PlayerFlag.InWater : 0) |
    (aiming ? PlayerFlag.Aiming : 0) | (dead ? PlayerFlag.Dead : 0)
}

/** Carga en `state` lo que llegó en `Snapshot.self`, para volver a aplicar las entradas pendientes. */
export function restorePlayer(
  state: PlayerState,
  self: { pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number }; flags: number },
): void {
  state.x = self.pos.x
  state.y = self.pos.y
  state.z = self.pos.z
  state.vx = self.vel.x
  state.vy = self.vel.y
  state.vz = self.vel.z
  state.grounded = (self.flags & PlayerFlag.Grounded) !== 0
  state.crouching = (self.flags & PlayerFlag.Crouching) !== 0
  state.running = (self.flags & PlayerFlag.Running) !== 0
  state.inWater = (self.flags & PlayerFlag.InWater) !== 0
}

// Copia de los colliders cercanos, de a FIELDS números: se reutiliza en cada paso. En vez de un radio,
// la caja lleva IS_BOX y el prisma IS_PRISM, con la distancia a sus lados en HX.
const IS_BOX = -1
const IS_PRISM = -2
const FIELDS = 9
const [CX, CZ, BOTTOM, TOP, RADIUS, COS, SIN, HX, HZ] = [0, 1, 2, 3, 4, 5, 6, 7, 8]
let near = new Float64Array(FIELDS * 64)
let nearCount = 0
let areaX = 0
let areaZ = 0
let areaReach = 0

function collect(c: Collider): void {
  if (c.kind === 'box' && c.passable) return
  const extent = c.kind === 'cylinder' ? c.radius : c.kind === 'prism' ? c.inner * 2 : Math.sqrt(c.hx * c.hx + c.hz * c.hz)
  const dx = c.x - areaX
  const dz = c.z - areaZ
  const reach = areaReach + extent
  if (dx * dx + dz * dz > reach * reach) return
  let o = nearCount * FIELDS
  if (o === near.length) {
    const bigger = new Float64Array(near.length * 2)
    bigger.set(near)
    near = bigger
  }
  nearCount++
  near[o++] = c.x
  near[o++] = c.z
  if (c.kind === 'cylinder') {
    near[o++] = c.y
    near[o++] = c.y + c.height
    near[o] = c.radius
  } else {
    near[o++] = c.y - c.hy
    near[o++] = c.y + c.hy
    near[o++] = c.kind === 'prism' ? IS_PRISM : IS_BOX
    near[o++] = Math.cos(c.yaw)
    near[o++] = Math.sin(c.yaw)
    near[o++] = c.kind === 'prism' ? c.inner : c.hx
    near[o] = c.kind === 'prism' ? 0 : c.hz
  }
}

// Normal horizontal de la última `penetration` positiva: hacia afuera del collider.
let normalX = 0
let normalZ = 0

/** Cuánto entra el círculo del jugador en el collider que empieza en `o`, visto desde arriba. */
function penetration(o: number, x: number, z: number): number {
  const dx = x - near[o + CX]
  const dz = z - near[o + CZ]
  const radius = near[o + RADIUS]
  if (radius >= 0) {
    const reach = radius + PLAYER_RADIUS
    const d2 = dx * dx + dz * dz
    if (d2 >= reach * reach) return 0
    const d = Math.sqrt(d2)
    normalX = d > 1e-9 ? dx / d : 1
    normalZ = d > 1e-9 ? dz / d : 0
    return reach - d
  }
  const cos = near[o + COS]
  const sin = near[o + SIN]
  const hx = near[o + HX]
  const hz = near[o + HZ]
  const lx = dx * cos - dz * sin
  const lz = dx * sin + dz * cos
  if (radius === IS_PRISM) return prismPenetration(lx, lz, hx, cos, sin)
  const ex = lx - Math.max(-hx, Math.min(hx, lx))
  const ez = lz - Math.max(-hz, Math.min(hz, lz))
  let nx: number
  let nz: number
  let depth: number
  if (ex !== 0 || ez !== 0) {
    const d2 = ex * ex + ez * ez
    if (d2 >= PLAYER_RADIUS * PLAYER_RADIUS) return 0
    const d = Math.sqrt(d2)
    nx = ex / d
    nz = ez / d
    depth = PLAYER_RADIUS - d
  } else if (hx - Math.abs(lx) < hz - Math.abs(lz)) {
    nx = lx < 0 ? -1 : 1
    nz = 0
    depth = hx - Math.abs(lx) + PLAYER_RADIUS
  } else {
    nx = 0
    nz = lz < 0 ? -1 : 1
    depth = hz - Math.abs(lz) + PLAYER_RADIUS
  }
  normalX = nx * cos + nz * sin
  normalZ = nz * cos - nx * sin
  return depth
}

/** Lo mismo contra un triángulo; `lx, lz` es el centro del círculo en los ejes del prisma. */
function prismPenetration(lx: number, lz: number, inner: number, cos: number, sin: number): number {
  const half = inner * Math.sqrt(3)
  let nx = 0
  let nz = 0
  let side = -Infinity
  let closest = Infinity
  for (let i = 0; i < 3; i++) {
    const ax = PRISM_NX[i]
    const az = PRISM_NZ[i]
    const out = lx * ax + lz * az - inner
    if (out <= 0) {
      // Adentro de los tres, sale por el lado que tiene más cerca.
      if (closest === Infinity && out > side) {
        side = out
        nx = ax
        nz = az
      }
      continue
    }
    const along = lz * ax - lx * az
    const over = along - Math.max(-half, Math.min(half, along))
    const d = Math.sqrt(out * out + over * over)
    if (d >= closest) continue
    closest = d
    nx = (ax * out - az * over) / d
    nz = (az * out + ax * over) / d
  }
  const depth = PLAYER_RADIUS - (closest === Infinity ? side : closest)
  if (depth <= 0) return 0
  normalX = nx * cos + nz * sin
  normalZ = nz * cos - nx * sin
  return depth
}

/** ¿Hay algo macizo entre `low` y `high` en ese punto? */
function blocked(x: number, z: number, low: number, high: number): boolean {
  for (let i = 0, o = 0; i < nearCount; i++, o += FIELDS) {
    if (near[o + BOTTOM] < high - TOUCH && near[o + TOP] > low + TOUCH && penetration(o, x, z) > TOUCH) return true
  }
  return false
}

/** La cara de arriba más alta que esté bajo los pies y no pase de `limit`. */
function topBelow(x: number, z: number, limit: number): number {
  let best = -Infinity
  for (let i = 0, o = 0; i < nearCount; i++, o += FIELDS) {
    const top = near[o + TOP]
    if (top > best && top <= limit && penetration(o, x, z) > TOUCH) best = top
  }
  return best
}

/** El techo más bajo por encima de `head`. */
function ceilingAbove(x: number, z: number, head: number): number {
  let best = Infinity
  for (let i = 0, o = 0; i < nearCount; i++, o += FIELDS) {
    const bottom = near[o + BOTTOM]
    if (bottom < best && bottom >= head - TOUCH && penetration(o, x, z) > TOUCH) best = bottom
  }
  return best
}

/** Saca al jugador de lo que lo frena, de lo más hundido a lo menos: así no se engancha en las uniones. */
function pushOut(s: PlayerState, low: number, high: number, fromX: number, fromZ: number): void {
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let deepest = 0
    let nx = 0
    let nz = 0
    for (let i = 0, o = 0; i < nearCount; i++, o += FIELDS) {
      if (near[o + BOTTOM] >= high || near[o + TOP] <= low) continue
      const depth = penetration(o, s.x, s.z)
      if (depth > deepest) {
        deepest = depth
        nx = normalX
        nz = normalZ
      }
    }
    if (deepest < 1e-6) break
    s.x += nx * deepest
    s.z += nz * deepest
    const into = s.vx * nx + s.vz * nz
    if (into < 0) {
      s.vx -= into * nx
      s.vz -= into * nz
    }
  }
  // Rincón sin salida, o hueco más angosto que él que lo escupiría del otro lado: vuelve a donde
  // estaba, salvo que ya estuviera adentro de algo.
  const dx = s.x - fromX
  const dz = s.z - fromZ
  const squeezed = dx * dx + dz * dz > MAX_PUSH * MAX_PUSH
  if ((squeezed || blocked(s.x, s.z, low, high)) && !blocked(fromX, fromZ, low, high)) {
    s.x = fromX
    s.z = fromZ
  }
}

// Pendiente del terreno (dy/dx, dy/dz) que deja `slopeAt`.
let gradX = 0
let gradZ = 0

function slopeAt(world: CollisionWorld, x: number, z: number, here: number): number {
  const e = PLAYER_RADIUS
  gradX = ((world.ground(x + e, z) ?? here) - (world.ground(x - e, z) ?? here)) / (2 * e)
  gradZ = ((world.ground(x, z + e) ?? here) - (world.ground(x, z - e) ?? here)) / (2 * e)
  return Math.sqrt(gradX * gradX + gradZ * gradZ)
}

/** Apoyado en una pendiente imposible: la velocidad se acuesta sobre la ladera y resbala. */
function slide(s: PlayerState): void {
  const inv = 1 / Math.sqrt(1 + gradX * gradX + gradZ * gradZ)
  const nx = -gradX * inv
  const nz = -gradZ * inv
  const into = s.vx * nx + s.vy * inv + s.vz * nz
  if (into < 0) {
    s.vx -= into * nx
    s.vy -= into * inv
    s.vz -= into * nz
  }
  if (s.vy > 0) {
    // El envión no alcanza para treparla: solo se va de costado o para abajo.
    const up = (s.vx * gradX + s.vz * gradZ) / (gradX * gradX + gradZ * gradZ)
    s.vx -= up * gradX
    s.vz -= up * gradZ
    s.vy = 0
  }
  const speed = Math.sqrt(s.vx * s.vx + s.vz * s.vz)
  if (speed > MAX_SLIDE_SPEED) {
    const k = MAX_SLIDE_SPEED / speed
    s.vx *= k
    s.vy *= k
    s.vz *= k
  }
}

/** Acerca la velocidad horizontal a la pedida. Nunca supera a la mayor de las dos. */
function approach(s: PlayerState, wishX: number, wishZ: number, maxChange: number): void {
  const dx = wishX - s.vx
  const dz = wishZ - s.vz
  const d = Math.sqrt(dx * dx + dz * dz)
  const k = d <= maxChange ? 1 : maxChange / d
  s.vx += dx * k
  s.vz += dz * k
}

/** Con los pies en el suelo: arrancar y doblar es rápido; pasar de caminar a correr, no. */
function drive(s: PlayerState, wishX: number, wishZ: number, dt: number): void {
  const dx = wishX - s.vx
  const dz = wishZ - s.vz
  const d = Math.sqrt(dx * dx + dz * dz)
  const wish = Math.sqrt(wishX * wishX + wishZ * wishZ)
  let rate = GROUND_ACCEL
  if (d > 0 && wish > 0) {
    const along = (s.vx * wishX + s.vz * wishZ) / wish
    const toward = (dx * wishX + dz * wishZ) / (wish * d)
    if (toward < 0) rate = GROUND_FRICTION
    else if (along > WALK_SPEED) rate += (RUN_ACCEL - GROUND_ACCEL) * toward * toward
  }
  approach(s, wishX, wishZ, rate * dt)
}

/**
 * Avanza un paso (1/30 s por entrada). Muta `state` y no asigna memoria. Si el sector no está
 * cargado no cambia nada. No es reentrante: `world` no puede llamar a `stepPlayer`.
 */
export function stepPlayer(state: PlayerState, input: PlayerInput, dt: number, world: CollisionWorld): void {
  const s = state
  const start = world.ground(s.x, s.z)
  if (start === null) return

  areaX = s.x
  areaZ = s.z
  areaReach = PLAYER_RADIUS + 0.25 +
    Math.max(RUN_SPEED, Math.sqrt(s.vx * s.vx + s.vz * s.vz)) * dt
  nearCount = 0
  world.forEachCollider(areaX - areaReach, areaZ - areaReach, areaX + areaReach, areaZ + areaReach, collect)

  const { buttons } = input
  const level = world.water(s.x, s.z)
  const swimming = level !== null && level - start > SWIM_DEPTH && s.y < level - SWIM_DEPTH + 0.3
  s.inWater = swimming

  if ((buttons & Button.Crouch) !== 0 && !swimming) s.crouching = true
  else if (s.crouching && !blocked(s.x, s.z, s.y + STEP_HEIGHT, s.y + PLAYER_HEIGHT)) s.crouching = false
  const height = playerHeight(s)

  // Dirección pedida, sin que la diagonal vaya más rápido.
  const ahead = ((buttons & Button.Forward) !== 0 ? 1 : 0) - ((buttons & Button.Back) !== 0 ? 1 : 0)
  const side = ((buttons & Button.Right) !== 0 ? 1 : 0) - ((buttons & Button.Left) !== 0 ? 1 : 0)
  const wishing = ahead !== 0 || side !== 0
  s.running = !swimming && !s.crouching && ahead > 0 && (buttons & Button.Run) !== 0 && (buttons & Button.Aim) === 0
  let speed = swimming ? SWIM_SPEED : s.crouching ? CROUCH_SPEED : s.running ? RUN_SPEED : WALK_SPEED
  if (!swimming && level !== null) {
    const wade = Math.min(1, (level - s.y - WADE_DEPTH) / (SWIM_DEPTH - WADE_DEPTH))
    if (wade > 0 && speed > SWIM_SPEED) speed += (SWIM_SPEED - speed) * wade
  }
  if (ahead !== 0 && side !== 0) speed *= Math.SQRT1_2
  const yaw = Math.fround(input.yaw)
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  let wishX = (cos * side - sin * ahead) * speed
  let wishZ = (-sin * side - cos * ahead) * speed
  if (wishing && s.grounded && !swimming && s.y < start + 0.1) {
    // Cuesta arriba se avanza menos; sobre un piso construido no importa lo que haga el terreno.
    slopeAt(world, s.x, s.z, start)
    const climb = (gradX * wishX + gradZ * wishZ) / Math.sqrt(wishX * wishX + wishZ * wishZ)
    if (climb > 0) {
      const k = 1 - CLIMB_COST * Math.min(climb, MAX_SLOPE)
      wishX *= k
      wishZ *= k
    }
  }

  if (swimming) approach(s, wishX, wishZ, WATER_ACCEL * dt)
  else if (s.grounded) {
    if (wishing) drive(s, wishX, wishZ, dt)
    else approach(s, 0, 0, GROUND_FRICTION * dt)
  }
  else if (wishing) approach(s, wishX, wishZ, AIR_ACCEL * dt)

  if (swimming) s.grounded = false
  else if (s.grounded && (buttons & Button.Jump) !== 0) {
    s.grounded = false
    s.vy = JUMP_SPEED
  }

  // Horizontal, en tramos cortos.
  const limit = world.size * 0.5 - PLAYER_RADIUS
  const distance = Math.sqrt(s.vx * s.vx + s.vz * s.vz) * dt
  const parts = Math.ceil(distance / SUBSTEP)
  const h = parts > 0 ? dt / parts : 0
  let ground = start
  for (let part = 0; part < parts; part++) {
    const fromX = s.x
    const fromZ = s.z
    const low = s.y + (s.grounded || swimming ? STEP_HEIGHT : AIR_STEP)
    s.x += s.vx * h
    s.z += s.vz * h
    pushOut(s, low, s.y + height, fromX, fromZ)
    if (Math.abs(s.x) > limit) {
      s.x = s.x < 0 ? -limit : limit
      s.vx = 0
    }
    if (Math.abs(s.z) > limit) {
      s.z = s.z < 0 ? -limit : limit
      s.vz = 0
    }
    const next = groundAfterMove(s, world, fromX, fromZ, low, height)
    if (next === null) break
    ground = next
    const support = Math.max(ground, topBelow(s.x, s.z, low))
    if (support > s.y && blocked(s.x, s.z, support, support + height)) {
      // El piso lo levantaría sin lugar para la cabeza: no pasa.
      s.x = fromX
      s.z = fromZ
      s.vx = 0
      s.vz = 0
      ground = world.ground(fromX, fromZ) ?? ground
      break
    }
    if (!s.grounded) continue
    if (support < s.y - STEP_HEIGHT) {
      s.grounded = false
      s.vy = 0
    } else s.y = support
  }

  if (swimming && level !== null) {
    const rise = Math.max(-3, Math.min(3, (level - SWIM_DEPTH - s.y) * 5))
    s.vy += Math.max(-40 * dt, Math.min(40 * dt, rise - s.vy))
    const support = Math.max(ground, topBelow(s.x, s.z, s.y + STEP_HEIGHT))
    const y = s.y + s.vy * dt
    if (y <= support) {
      s.y = support
      s.vy = 0
      s.grounded = true
    } else s.y = clampToCeiling(s, y, height)
  } else if (s.grounded) {
    // Quieto también cuenta: puede haber aparecido o desaparecido un piso debajo.
    const support = Math.max(ground, topBelow(s.x, s.z, s.y + STEP_HEIGHT))
    s.vy = 0
    if (support < s.y - STEP_HEIGHT) s.grounded = false
    else {
      if (support <= s.y || !blocked(s.x, s.z, support, support + height)) s.y = support
      if (support === ground && slopeAt(world, s.x, s.z, ground) > MAX_SLOPE) {
        s.grounded = false
        slide(s)
      }
    }
  } else {
    // Parábola exacta: la altura del salto no depende del paso.
    const y = s.y + s.vy * dt - 0.5 * PLAYER_GRAVITY * dt * dt
    s.vy = Math.max(-MAX_FALL_SPEED, s.vy - PLAYER_GRAVITY * dt)
    // El apoyo se busca desde la altura anterior: por rápido que caiga, no lo saltea.
    const support = Math.max(ground, topBelow(s.x, s.z, s.y + AIR_STEP))
    if (y > support) s.y = clampToCeiling(s, y, height)
    else {
      s.y = support
      if (support === ground && slopeAt(world, s.x, s.z, ground) > MAX_SLOPE) slide(s)
      else {
        // Las rodillas se comen el golpe: cuanto más alto, menos envión queda.
        const hard = -s.vy - LANDING_SPEED
        if (hard > 0) {
          const k = 1 - LANDING_LOSS * Math.min(hard / LANDING_RANGE, 1)
          s.vx *= k
          s.vz *= k
        }
        s.grounded = true
        s.vy = 0
      }
    }
  }

  s.x = Math.fround(s.x)
  s.y = Math.fround(s.y)
  s.z = Math.fround(s.z)
  s.vx = Math.fround(s.vx)
  s.vy = Math.fround(s.vy)
  s.vz = Math.fround(s.vz)
}

function clampToCeiling(s: PlayerState, y: number, height: number): number {
  if (y <= s.y) return y
  const ceiling = ceilingAbove(s.x, s.z, s.y + height)
  if (y + height <= ceiling) return y
  if (s.vy > 0) s.vy = 0
  return Math.max(s.y, ceiling - height)
}

/**
 * Altura del terreno tras un tramo. Una ladera imposible funciona como pared: se resbala por la
 * curva de nivel o no se avanza. `null` = sector sin cargar, y el jugador quedó donde estaba.
 */
function groundAfterMove(
  s: PlayerState, world: CollisionWorld, fromX: number, fromZ: number, low: number, height: number,
): number | null {
  const ground = world.ground(s.x, s.z)
  if (ground === null) {
    s.x = fromX
    s.z = fromZ
    s.vx = 0
    s.vz = 0
    return null
  }
  if (ground <= tooHigh(s, fromX, fromZ)) return ground
  const slope = slopeAt(world, s.x, s.z, ground)
  if (slope > 0) {
    const ux = gradX / slope
    const uz = gradZ / slope
    const move = (s.x - fromX) * ux + (s.z - fromZ) * uz
    if (move > 0) {
      s.x -= move * ux
      s.z -= move * uz
    }
    const into = s.vx * ux + s.vz * uz
    if (into > 0) {
      s.vx -= into * ux
      s.vz -= into * uz
    }
    const along = world.ground(s.x, s.z)
    if (along !== null && along <= tooHigh(s, fromX, fromZ) && !blocked(s.x, s.z, low, s.y + height)) return along
  }
  s.x = fromX
  s.z = fromZ
  return world.ground(fromX, fromZ)
}

function tooHigh(s: PlayerState, fromX: number, fromZ: number): number {
  const dx = s.x - fromX
  const dz = s.z - fromZ
  return s.y + Math.sqrt(dx * dx + dz * dz) * MAX_SLOPE + 0.05
}

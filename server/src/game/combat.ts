/** Golpes, disparos, daño y muerte. El cliente dice qué quiso hacer; acá se decide qué pasó. */
import { REWIND_MAX_MS, TICK_HZ } from '@amon/shared/config'
import {
  PIECES, applySpread, cancelAll, computeDamage, computePieceDamage, createFireState, createInventory, rangedOf, tryFire,
  trySwing, weaponOf,
} from '@amon/shared/game'
import type { FireResult } from '@amon/shared/game'
import { ActionCode, Button, EntityKind, ImpactKind } from '@amon/shared/protocol'
import type { ClientMessage, HitZone, ItemId } from '@amon/shared/protocol'
import {
  createProjectile, createRay, createRayHit, eyeHeight, raycastPlayer, raycastWorld, resetHit, setRayBetween,
  setRayFromView, sweepProjectile,
} from '@amon/shared/sim'
import type { PlayerPose, Ray, RayHit } from '@amon/shared/sim'
import { leaveBag, pack } from './bags.ts'
import type { Core } from './core.ts'
import { setQueue } from './crafting.ts'
import type { Player, Projectile } from './entities.ts'
import { gather, impactOf } from './resources.ts'
import type { PropRef } from './terrain.ts'

const TICK_MS = 1000 / TICK_HZ
const DT = 1 / TICK_HZ
/** Del ojo que ve el servidor al origen del tiro: cubre el paso que el cliente lleva de ventaja. */
const MAX_ORIGIN_OFFSET = 1
/** Vaivén de la red que se perdona en la cadencia (no sube la media). */
const CADENCE_TOLERANCE_MS = 50
/** Un arbusto cuenta si está a menos de este ángulo del rumbo de la mirada, o pegado a los pies. */
const BUSH_COS = Math.cos((40 * Math.PI) / 180)
const BUSH_TOUCH = 0.7
/** Proyectiles vivos por jugador: pasado esto se borran los más viejos. */
const MAX_PROJECTILES = 48
/** Hasta dónde se piden por adelantado los sectores de la trayectoria. */
const PREFETCH = 384

const ray: Ray = createRay()
const hit: RayHit = createRayHit()
const pose: PlayerPose = { x: 0, y: 0, z: 0, crouching: false }
const aimed = { x: 0, y: 0, z: 0 }

/** Guarda lo que devolvió la máquina de disparo. */
export function applyFire(core: Core, player: Player, result: FireResult): ActionCode {
  player.fire = result.state
  core.setInventory(player, result.inventory)
  return result.code
}

/** Cuánto hay que rebobinar para ver lo que veía el jugador: nunca más de `REWIND_MAX_MS` ni hacia adelante. */
function lagOf(core: Core, seenAt: number): number {
  // `seenAt` viaja en u32 y da la vuelta a los 49,7 días: la resta se hace en 32 bits.
  const whole = Math.floor(core.time)
  return Math.max(0, Math.min(REWIND_MAX_MS, ((whole - seenAt) | 0) + core.time - whole))
}

/** Prueba `ray` contra los jugadores vivos en `time`. `hit` ya trae lo del mundo. */
function raycastPlayers(core: Core, except: Player, time: number): void {
  const midX = ray.ox + ray.dx * ray.max * 0.5
  const midZ = ray.oz + ray.dz * ray.max * 0.5
  // Lo que se puede haber corrido en 200 ms, con aire.
  const reach = ray.max * 0.5 + 4
  for (const other of core.players.values()) {
    if (other === except || other.dead) continue
    const dx = other.state.x - midX
    const dz = other.state.z - midZ
    if (dx * dx + dz * dz > reach * reach) continue
    raycastPlayer(time < core.time && other.history.sample(time, pose) ? pose : other.state, other.id, ray, hit)
  }
}

export function swing(core: Core, player: Player, message: ClientMessage & { type: 'Swing' }, at: number): ActionCode {
  const code = applyFire(core, player, trySwing(player.fire, player.inventory, at, CADENCE_TOLERANCE_MS))
  if (code !== ActionCode.Ok) return code
  const { item } = player.fire
  const def = weaponOf(item)
  if (def?.kind !== 'melee') return ActionCode.Invalid
  const { state } = player
  resetHit(hit)
  setRayFromView(ray, state.x, state.y + eyeHeight(state), state.z, message.yaw, message.pitch, def.range)
  raycastWorld(core.terrain, ray, hit)
  raycastPlayers(core, player, core.time - lagOf(core, message.time))
  if (hit.kind === 'none' || hit.kind === 'terrain') {
    const bush = findBush(core, player, message.yaw, def.range)
    if (bush) {
      impact(core, ImpactKind.Wood, bush)
      return gather(core, player, bush)
    }
  }
  return strike(core, player, item, hit.distance)
}

/** El arbusto más cercano hacia donde mira, sin una pared en el medio. */
function findBush(core: Core, player: Player, yaw: number, range: number): PropRef | null {
  const { x, y, z } = player.state
  const found: PropRef[] = []
  let nearest = Infinity
  core.terrain.forEachBush(x, z, range, (bush) => {
    const dx = bush.x - x
    const dz = bush.z - z
    const distance = Math.hypot(dx, dz)
    if (distance >= nearest || Math.abs(bush.y - y) > range) return
    if (distance > BUSH_TOUCH && (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / distance < BUSH_COS) return
    nearest = distance
    found[0] = bush
  })
  const best = found.at(0)
  return best && isClear(core, player, best.x, best.y + 0.4, best.z) ? best : null
}

/** ¿Hay línea directa de los ojos a un punto? Solo frenan las piezas. */
export function isClear(core: Core, player: Player, x: number, y: number, z: number): boolean {
  const { state } = player
  const block = createRayHit()
  const line = createRay()
  setRayBetween(line, state.x, state.y + eyeHeight(state), state.z, x, y, z)
  raycastWorld(core.terrain, line, block)
  return block.kind !== 'box'
}

/** Resuelve lo que quedó en `hit`: a quién o a qué le pegó `item`. */
function strike(core: Core, attacker: Player, item: ItemId, distance: number): ActionCode {
  const at = { x: hit.x, y: hit.y, z: hit.z }
  switch (hit.kind) {
    case 'none': return ActionCode.Ok
    case 'terrain':
      impact(core, ImpactKind.Dirt, at)
      return ActionCode.Ok
    case 'cylinder': {
      const prop = core.terrain.prop(hit.id)
      if (!prop) return ActionCode.Ok
      impact(core, impactOf(prop.kind), at)
      // Solo se junta a golpes: una bala no tala.
      return rangedOf(item) ? ActionCode.Ok : gather(core, attacker, prop)
    }
    case 'box': {
      impact(core, ImpactKind.Wood, at)
      const piece = core.pieces.get(hit.id)
      const breakable = piece !== undefined && PIECES[piece.piece].group !== 'world'
      const damage = breakable ? computePieceDamage(item, piece.tier, core.random()) : 0
      if (!piece || damage === 0) return ActionCode.Ok
      piece.hp = Math.max(0, piece.hp - damage)
      piece.extra = { ...piece.extra, damagedAt: core.worldMs }
      if (piece.hp === 0) core.removePiece(piece.id)
      else core.updatePiece(piece)
      return ActionCode.Ok
    }
    case 'player': {
      impact(core, ImpactKind.Flesh, at)
      const victim = core.players.get(hit.id)
      if (victim && core.rules.pvp) hurt(core, victim, attacker, item, hit.zone, distance)
      return ActionCode.Ok
    }
  }
}

function impact(core: Core, kind: ImpactKind, { x, y, z }: { x: number; y: number; z: number }): void {
  core.broadcastNear(x, z, { type: 'ImpactFx', kind, pos: { x, y, z } })
}

export function hurt(
  core: Core, victim: Player, attacker: Player, item: ItemId, zone: HitZone, distance: number,
): void {
  if (victim.dead) return
  const damage = Math.min(255, computeDamage(item, zone, distance))
  hurtDirect(core, victim, damage, attacker.state, attacker.id, attacker.name, item, distance, attacker, zone)
}

/** Daño directo (combate, cerradura, explosivos): descuenta vida y resuelve muerte si llega a 0. */
export function hurtDirect(
  core: Core, victim: Player, rawDamage: number, from: { x: number; z: number },
  killerId: number, killerName: string, item: ItemId, distance: number,
  attacker?: Player, zone?: HitZone,
): void {
  if (victim.dead) return
  const damage = Math.min(255, Math.max(0, Math.round(rawDamage)))
  if (damage === 0) return
  victim.hp = Math.max(0, victim.hp - damage)
  victim.healAt = null
  const dx = from.x - victim.state.x
  const dz = from.z - victim.state.z
  core.send(victim, { type: 'Hurt', damage, fromYaw: Math.atan2(-dx, -dz) })
  if (attacker && zone !== undefined) core.send(attacker, { type: 'HitConfirm', zone, damage, killed: victim.hp === 0 })
  if (victim.hp > 0) return
  core.send(victim, { type: 'Death', killerId, killerName, item, distance })
  core.broadcast({ type: 'KillFeed', killer: killerName, victim: victim.name, item })
  die(core, victim)
}

/** Deja la bolsa con todo, exactamente como estaba (balas cargadas incluidas), más lo que vuelve de la cola. */
function die(core: Core, player: Player): void {
  player.dead = true
  player.hp = 0
  player.buttons = 0
  Object.assign(player.state, { vx: 0, vy: 0, vz: 0, running: false })
  core.closeContainer(player)
  leaveBag(core, player.state, player.name, pack(player.inventory, cancelAll(player.craft)))
  setQueue(player, [])
  player.stale.add('Beds')
  core.setInventory(player, createInventory())
  player.fire = createFireState(player.inventory, player.fire.slot, core.time)
}

/** `shotId` ya viene revisado: acá se valida el tiro y salen sus proyectiles. */
export function fire(core: Core, player: Player, message: ClientMessage & { type: 'Fire' }, at: number): ActionCode {
  const { state } = player
  const { origin, dir } = message
  const eyeY = state.y + eyeHeight(state)
  if (!(Math.hypot(origin.x - state.x, origin.y - eyeY, origin.z - state.z) <= MAX_ORIGIN_OFFSET)) {
    return ActionCode.TooFar
  }
  // Ni asomar el arma del otro lado de una pared.
  resetHit(hit)
  setRayBetween(ray, state.x, eyeY, state.z, origin.x, origin.y, origin.z)
  if (raycastWorld(core.terrain, ray, hit)) return ActionCode.Invalid

  const code = applyFire(core, player, tryFire(player.fire, player.inventory, at, CADENCE_TOLERANCE_MS))
  const def = rangedOf(player.fire.item)
  if (code !== ActionCode.Ok || !def) return code
  player.healAt = null
  core.broadcastNear(origin.x, origin.z, { type: 'ShotFx', shooterId: player.id, item: def.item, origin, dir })

  const aiming = (player.buttons & Button.Aim) !== 0
  for (let d = 0; d <= PREFETCH; d += 32) core.terrain.wantPoint(origin.x + dir.x * d, origin.z + dir.z * d)
  const steps = Math.round(lagOf(core, message.time) / TICK_MS)
  for (let pellet = 0; pellet < def.pellets; pellet++) {
    applySpread(dir, aiming ? def.spreadAim : def.spreadHip, message.shotId, aimed, pellet)
    const projectile: Projectile = {
      kind: EntityKind.Projectile, id: core.newProjectileId(), shooter: player, def, origin,
      flight: createProjectile(origin.x, origin.y, origin.z, aimed.x * def.speed, aimed.y * def.speed, aimed.z * def.speed),
    }
    if (!catchUp(core, projectile, steps)) core.addEntity(projectile)
  }
  trimProjectiles(core, player)
  return ActionCode.Ok
}

/** Lo que el tiro ya voló mientras viajaba el mensaje, contra lo que el tirador estaba viendo. Devuelve si terminó. */
function catchUp(core: Core, projectile: Projectile, steps: number): boolean {
  for (let left = steps - 1; left >= 0; left--) {
    if (advance(core, projectile, core.time - left * TICK_MS)) return true
  }
  return false
}

function trimProjectiles(core: Core, shooter: Player): void {
  const own = [...core.projectiles].filter((projectile) => projectile.shooter === shooter)
  for (const old of own.slice(0, Math.max(0, own.length - MAX_PROJECTILES))) core.removeEntity(old)
}

export function stepProjectiles(core: Core): void {
  for (const projectile of core.projectiles) {
    if (advance(core, projectile, core.time)) core.removeEntity(projectile)
    else core.entityGrid.place(projectile.id, projectile, projectile.flight.x, projectile.flight.z)
  }
}

/** Un paso de vuelo contra los jugadores en `time`. Devuelve si terminó. */
function advance(core: Core, projectile: Projectile, time: number): boolean {
  const { flight, def, shooter, origin } = projectile
  const { terrain } = core
  const nextX = flight.x + flight.vx * DT
  const nextZ = flight.z + flight.vz * DT
  if (!terrain.isLoaded(flight.x, flight.z) || !terrain.isLoaded(nextX, nextZ)) {
    // Sin el sector no se sabe si hay un cerro: espera, no lo atraviesa.
    terrain.wantPoint(flight.x, flight.z)
    terrain.wantPoint(nextX, nextZ)
    return false
  }
  resetHit(hit)
  sweepProjectile(flight, def.projectile, DT, terrain, ray, hit)
  raycastPlayers(core, shooter, time)
  if (hit.kind !== 'none') {
    strike(core, shooter, def.item, Math.hypot(hit.x - origin.x, hit.y - origin.y, hit.z - origin.z))
    return true
  }
  const half = terrain.size / 2
  return flight.age >= def.projectile.life || Math.abs(flight.x) > half || Math.abs(flight.z) > half
}

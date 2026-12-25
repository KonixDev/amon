/** Lo que un jugador hace con sus cosas: construir, curarse, juntar bolsas, reaparecer. */
import {
  EXPLOSIVES, INTERACT_RANGE, MAX_HP, PIECES, PLACES, buildTierOf, createFireState, createStarterInventory,
  flatDistanceTo, healOf, isEmpty, payFor, pieceMaxHp, takeFromSlot, takeItem, transferAll, validatePlacement,
} from '@amon/shared/game'
import type { Placement } from '@amon/shared/game'
import { ActionCode, ClaimState, EntityKind, ItemId, MAX_BEDS, PieceKind } from '@amon/shared/protocol'
import type { ClientMessage, ServerMessage } from '@amon/shared/protocol'
import { PLAYER_HEIGHT, PLAYER_RADIUS, createPlayerState, eyeHeight } from '@amon/shared/sim'
import { findSpawn } from '@amon/shared/worldgen'
import type { Spawn } from '@amon/shared/worldgen'
import { dropAtFeet } from './bags.ts'
import { canPlaceCupboardAt, claimStateAt, syncAllClaims, syncClaim } from './claims.ts'
import { isClear } from './combat.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'
import { blastClear } from './explosives.ts'

/** Espera entre reapariciones en la misma bolsa de dormir. */
export const BED_COOLDOWN_MS = 120_000

/** La estructura se construye con el plano; un objeto (incluidos explosivos), con él en la mano. */
function canHold(item: ItemId, piece: PieceKind): boolean {
  const { group } = PIECES[piece]
  if (group === 'structure') return item === ItemId.BuildingPlan
  return group === 'placeable' && PLACES[item] === piece
}

/** Se valida y se cobra en el mismo paso: no hay instante con pieza y sin pago, ni al revés. */
export function build(core: Core, player: Player, message: ClientMessage & { type: 'Build' }): ActionCode {
  if (!canHold(player.fire.item, message.piece)) return ActionCode.Invalid
  if (message.piece === PieceKind.SleepingBag && bedsOf(core, player).length >= MAX_BEDS) return ActionCode.NoSpace
  const placement: Placement = validatePlacement(message, {
    world: core.terrain, builder: player.state, inventory: player.inventory,
    piece: (id) => core.pieces.get(id) ?? null, structures: core.structures,
    forEachPiece: (x, z, reach, cb) => { core.pieceGrid.forEachNear(x, z, reach, cb) },
    forEachPlayer: (cb) => {
      for (const other of core.players.values()) if (!other.dead) cb(other.state)
    },
  })
  if (!placement.ok && placement.code !== ActionCode.NoResources) return placement.code
  const at = placement.transform
  if (at && PIECES[message.piece].group === 'placeable') {
    const { state } = player
    if (!blastClear(core, state.x, state.y + eyeHeight(state), state.z, at)) return ActionCode.Obstructed
  }
  if (at && !EXPLOSIVES[message.piece]) {
    if (claimStateAt(core, at, player.id).state === ClaimState.Foreign) return ActionCode.NotAuthorized
    if (message.piece === PieceKind.ToolCupboard && !canPlaceCupboardAt(core, at, player.id)) return ActionCode.NotAuthorized
  }
  if (!placement.ok) return placement.code
  const paid = payFor(player.inventory, message.piece)
  if (!paid) return ActionCode.NoResources
  core.setInventory(player, paid)
  const { x, y, z, yaw } = placement.transform
  const tier = buildTierOf(message.piece)
  const explosive = EXPLOSIVES[message.piece]
  const extra = message.piece === PieceKind.ToolCupboard
    ? { authorized: [player.id] }
    : explosive ? { detonateAt: core.worldMs + explosive.fuseMs, attachedTo: message.targetId } : {}
  const { id } = core.addPiece({
    id: core.newId(), piece: message.piece, tier, pos: { x, y, z }, yaw,
    hp: pieceMaxHp(message.piece, tier), owner: player.id, state: 0, extra,
  })
  core.dirtyPieces.change(id)
  if (message.piece === PieceKind.ToolCupboard) syncAllClaims(core)
  return ActionCode.Ok
}

/** Las bolsas de dormir que puso, con la espera real hasta poder volver a usarlas. */
export function bedsOf(core: Core, player: Player): (ServerMessage & { type: 'Beds' })['beds'] {
  const beds = []
  for (const { id, piece, pos, owner, extra } of core.pieces.values()) {
    if (piece !== PieceKind.SleepingBag || owner !== player.id || beds.length >= MAX_BEDS) continue
    const readyInMs = Math.max(0, Math.ceil((extra.readyAt ?? 0) - core.worldMs))
    beds.push({ pieceId: id, pos, readyInMs })
  }
  return beds
}

export function dropItem(core: Core, player: Player, slot: number, count: number): ActionCode {
  const rest = takeFromSlot(player.inventory, slot, count)
  if (!rest) return ActionCode.Invalid
  const { item, extra } = player.inventory[slot]
  core.setInventory(player, rest)
  dropAtFeet(core, player, [{ item, count, extra }])
  return ActionCode.Ok
}

export function useItem(core: Core, player: Player, slot: number): ActionCode {
  const { item } = player.inventory[slot]
  const heal = healOf(item)
  if (!heal || player.hp >= MAX_HP) return ActionCode.Invalid
  if (player.healAt !== null) return ActionCode.TooFast
  player.healItem = item
  player.healAt = core.time + heal.useMs
  return ActionCode.Ok
}

/** Se gasta recién al terminar: si lo interrumpen, no lo pierde. */
export function finishHealing(core: Core, player: Player): void {
  if (player.healAt === null || core.time < player.healAt) return
  player.healAt = null
  const heal = healOf(player.healItem)
  const rest = takeItem(player.inventory, player.healItem, 1)
  if (!heal || !rest) return
  core.setInventory(player, rest)
  player.hp = Math.min(MAX_HP, player.hp + heal.hp)
}

/** Junta de la bolsa todo lo que entre. */
export function interact(core: Core, player: Player, entityId: number): ActionCode {
  const bag = core.entities.get(entityId)
  if (bag?.kind !== EntityKind.Bag) return ActionCode.Invalid
  const { state } = player
  if (Math.hypot(bag.x - state.x, bag.y - state.y, bag.z - state.z) > INTERACT_RANGE) return ActionCode.TooFar
  if (!isClear(core, player, bag.x, bag.y + 0.3, bag.z)) return ActionCode.Obstructed
  const { from, to } = transferAll(bag.inventory, player.inventory)
  if (from.every((slot, i) => slot.count === bag.inventory[i].count)) return ActionCode.NoSpace
  bag.inventory = from
  core.setInventory(player, to)
  if (isEmpty(from)) {
    core.removeEntity(bag)
    core.dirtyBags.remove(bag.id)
  } else core.dirtyBags.change(bag.id)
  return ActionCode.Ok
}

/** Una costa al azar, mejor si nadie construyó encima. */
export function pickSpawn(core: Core): Spawn {
  let spawn = findSpawn(core.terrain.world, Math.floor(core.random() * 0x7fffffff))
  for (let tries = 0; tries < 8; tries++) {
    let free = true
    core.pieceGrid.forEachNear(spawn.x, spawn.z, 8, ({ pos }) => {
      free &&= Math.hypot(pos.x - spawn.x, pos.z - spawn.z) > 8
    })
    if (free) break
    spawn = findSpawn(core.terrain.world, Math.floor(core.random() * 0x7fffffff))
  }
  return spawn
}

/** Reaparece en `at`: compartido entre la costa y la bolsa de dormir. */
function spawnAt(core: Core, player: Player, { x, y, z, yaw }: Spawn): void {
  // Los demás lo ven irse y aparecer: no hay un recorrido entre los dos lugares.
  core.hide(player)
  core.terrain.want(x, z)
  player.state = createPlayerState(x, y, z)
  player.yaw = yaw
  player.pitch = 0
  player.buttons = 0
  player.dead = false
  player.hp = MAX_HP
  player.healAt = null
  player.lastInputAt = core.time
  player.history.clear()
  core.setInventory(player, createStarterInventory(core.rules.kit))
  player.fire = createFireState(player.inventory, 0, core.time)
  core.entityGrid.place(player.id, player, x, z)
  syncClaim(core, player)
}

/** ¿Entra el cuerpo parado sobre la bolsa sin chocar con nada sólido? */
function hasBodySpace(core: Core, x: number, y: number, z: number, bagId: number): boolean {
  const ground = core.terrain.ground(x, z)
  if (ground !== null && ground > y + 0.45) return false
  let blocked = false
  core.terrain.forEachCollider(x - PLAYER_RADIUS, z - PLAYER_RADIUS, x + PLAYER_RADIUS, z + PLAYER_RADIUS, (c) => {
    if (blocked) return
    if (c.kind === 'box' && (c.passable || c.id === bagId)) return
    if (c.kind === 'cylinder') {
      blocked = c.y + c.height > y + 0.05 && c.y < y + PLAYER_HEIGHT - 0.05
        && Math.hypot(c.x - x, c.z - z) < c.radius + PLAYER_RADIUS - 0.01
      return
    }
    blocked = c.y + c.hy > y + 0.05 && c.y - c.hy < y + PLAYER_HEIGHT - 0.05
      && flatDistanceTo(c, x, z) < PLAYER_RADIUS - 0.01
  })
  return !blocked
}

export function respawn(core: Core, player: Player): ActionCode {
  if (!player.dead) return ActionCode.Invalid
  spawnAt(core, player, pickSpawn(core))
  return ActionCode.Ok
}

export function respawnAt(core: Core, player: Player, pieceId: number): ActionCode {
  if (!player.dead) return ActionCode.Invalid
  const piece = core.pieces.get(pieceId)
  if (!piece || piece.piece !== PieceKind.SleepingBag) return ActionCode.Invalid
  if (piece.owner !== player.id) return ActionCode.NotAuthorized
  if (core.worldMs < (piece.extra.readyAt ?? 0)) return ActionCode.TooFast
  if (!hasBodySpace(core, piece.pos.x, piece.pos.y, piece.pos.z, piece.id)) return ActionCode.Obstructed
  piece.extra = { ...piece.extra, readyAt: core.worldMs + BED_COOLDOWN_MS }
  core.dirtyPieces.change(piece.id)
  player.stale.add('Beds')
  spawnAt(core, player, { x: piece.pos.x, y: piece.pos.y, z: piece.pos.z, yaw: piece.yaw })
  return ActionCode.Ok
}

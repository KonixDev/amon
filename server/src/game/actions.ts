/** Lo que un jugador hace con sus cosas: construir, curarse, juntar bolsas, reaparecer. */
import {
  EXPLOSIVES, INTERACT_RANGE, MAX_HP, PIECES, PLACES, buildTierOf, createFireState, createStarterInventory, healOf,
  isEmpty, payFor, pieceMaxHp, takeFromSlot, takeItem, transferAll, validatePlacement,
} from '@amon/shared/game'
import type { Placement } from '@amon/shared/game'
import { ActionCode, EntityKind, ItemId, MAX_BEDS, PieceKind } from '@amon/shared/protocol'
import type { ClientMessage, ServerMessage } from '@amon/shared/protocol'
import { createPlayerState } from '@amon/shared/sim'
import { findSpawn } from '@amon/shared/worldgen'
import type { Spawn } from '@amon/shared/worldgen'
import { dropAtFeet } from './bags.ts'
import { isClear } from './combat.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'

/** La estructura se construye con el plano; un objeto, con él en la mano. Los explosivos todavía no tienen reglas. */
function canHold(item: ItemId, piece: PieceKind): boolean {
  const { group } = PIECES[piece]
  if (group === 'structure') return item === ItemId.BuildingPlan
  return group === 'placeable' && PLACES[item] === piece && !EXPLOSIVES[piece]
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
  if (!placement.ok) return placement.code
  const paid = payFor(player.inventory, message.piece)
  if (!paid) return ActionCode.NoResources
  core.setInventory(player, paid)
  const { x, y, z, yaw } = placement.transform
  const tier = buildTierOf(message.piece)
  const { id } = core.addPiece({
    id: core.newId(), piece: message.piece, tier, pos: { x, y, z }, yaw,
    hp: pieceMaxHp(message.piece, tier), owner: player.id, state: 0,
  })
  core.dirtyPieces.change(id)
  return ActionCode.Ok
}

/** Las bolsas de dormir que puso. La espera entre usos llega con `RespawnAt`. */
export function bedsOf(core: Core, player: Player): (ServerMessage & { type: 'Beds' })['beds'] {
  const beds = []
  for (const { id, piece, pos, owner } of core.pieces.values()) {
    if (piece === PieceKind.SleepingBag && owner === player.id && beds.length < MAX_BEDS) beds.push({ pieceId: id, pos, readyInMs: 0 })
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

export function respawn(core: Core, player: Player): ActionCode {
  if (!player.dead) return ActionCode.Invalid
  // Los demás lo ven irse y aparecer: no hay un recorrido entre los dos lugares.
  core.hide(player)
  const { x, y, z, yaw } = pickSpawn(core)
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
  return ActionCode.Ok
}

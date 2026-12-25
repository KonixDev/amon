/** Martillo: mejorar, reparar y demoler piezas al alcance. */
import {
  BUILD_RANGE, DEMOLISH_WINDOW_MS, PIECES, REPAIR_DELAY_MS, canUpgrade, payFor, pieceMaxHp, repairCost, takeItem,
} from '@amon/shared/game'
import type { Cost, Inventory } from '@amon/shared/game'
import { ActionCode, ClaimState, ItemId } from '@amon/shared/protocol'
import type { Tier } from '@amon/shared/protocol'
import type { SavedPiece } from '../store.ts'
import { claimStateAt, syncAllClaims } from './claims.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'
import { reach } from './reach.ts'

function payCosts(inventory: Inventory, costs: readonly Cost[]): Inventory | null {
  let next: Inventory | null = inventory
  for (const { item, count } of costs) next = next && takeItem(next, item, count)
  return next
}

/** Valida martillo en mano, pieza existente y alcance. */
function targetOf(core: Core, player: Player, pieceId: number, structureOnly: boolean): SavedPiece | ActionCode {
  if (player.fire.item !== ItemId.Hammer) return ActionCode.Invalid
  const piece = core.pieces.get(pieceId)
  if (!piece) return ActionCode.Invalid
  const { group } = PIECES[piece.piece]
  if (group === 'world' || (structureOnly && group !== 'structure')) return ActionCode.Invalid
  const code = reach(core, player, piece, BUILD_RANGE)
  return code === ActionCode.Ok ? piece : code
}

export function upgrade(core: Core, player: Player, pieceId: number, tier: Tier): ActionCode {
  const target = targetOf(core, player, pieceId, true)
  if (typeof target === 'number') return target
  if (!canUpgrade(target.piece, target.tier, tier)) return ActionCode.Invalid
  const { state } = claimStateAt(core, target.pos, player.id)
  if (state === ClaimState.Foreign) return ActionCode.NotAuthorized
  if (target.extra.damagedAt !== undefined && core.worldMs - target.extra.damagedAt < REPAIR_DELAY_MS) {
    return ActionCode.TooFast
  }
  const paid = payFor(player.inventory, target.piece, tier)
  if (!paid) return ActionCode.NoResources
  core.setInventory(player, paid)
  target.tier = tier
  target.hp = pieceMaxHp(target.piece, tier)
  if (target.extra.decay !== undefined) {
    const { decay: _decay, ...rest } = target.extra
    target.extra = rest
  }
  core.updatePiece(target)
  syncAllClaims(core)
  return ActionCode.Ok
}

export function repair(core: Core, player: Player, pieceId: number): ActionCode {
  const target = targetOf(core, player, pieceId, false)
  if (typeof target === 'number') return target
  const max = pieceMaxHp(target.piece, target.tier)
  if (target.hp >= max) return ActionCode.Invalid
  const { state } = claimStateAt(core, target.pos, player.id)
  if (state === ClaimState.Foreign) return ActionCode.NotAuthorized
  if (target.extra.damagedAt !== undefined && core.worldMs - target.extra.damagedAt < REPAIR_DELAY_MS) {
    return ActionCode.TooFast
  }
  const cost = repairCost(target.piece, target.tier, target.hp)
  if (cost.length === 0) return ActionCode.Invalid
  const paid = payCosts(player.inventory, cost)
  if (!paid) return ActionCode.NoResources
  core.setInventory(player, paid)
  target.hp = max
  if (target.extra.decay !== undefined) {
    const { decay: _decay, ...rest } = target.extra
    target.extra = rest
  }
  core.updatePiece(target)
  return ActionCode.Ok
}

export function demolish(core: Core, player: Player, pieceId: number): ActionCode {
  const target = targetOf(core, player, pieceId, true)
  if (typeof target === 'number') return target
  const { state } = claimStateAt(core, target.pos, player.id)
  if (state === ClaimState.Foreign) return ActionCode.NotAuthorized
  if (state === ClaimState.None && target.owner !== player.id) return ActionCode.NotAuthorized
  if (core.worldMs - target.placedAt > DEMOLISH_WINDOW_MS) return ActionCode.Invalid
  core.removePiece(target.id)
  syncAllClaims(core)
  return ActionCode.Ok
}

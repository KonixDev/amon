/** Cerraduras con código en puertas, cajas y armario. Ningún código ni recordado sale por red ni logs. */
import { takeItem } from '@amon/shared/game'
import { ActionCode, ClaimState, ItemId, PieceKind, PieceState } from '@amon/shared/protocol'
import type { SavedPiece } from '../store.ts'
import { claimStateAt } from './claims.ts'
import { hurtDirect } from './combat.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'

const LOCKABLE: readonly PieceKind[] = [
  PieceKind.Door, PieceKind.SmallBox, PieceKind.LargeBox, PieceKind.ToolCupboard,
]
const CODE_RE = /^\d{4}$/
/** Castigo por código equivocado y bloqueo temporal tras 5 errores en un minuto. */
const WRONG_CODE_DAMAGE = 5
const MAX_WRONG_CODES = 5
const WRONG_CODE_WINDOW_MS = 60_000
const LOCKOUT_MS = 60_000

export interface LockAttempt {
  fails: number[]
  blockedUntil: number
}

export function isLockable(piece: PieceKind): boolean {
  return LOCKABLE.includes(piece)
}

export function isRemembered(piece: SavedPiece, playerId: number): boolean {
  return piece.extra.remembered?.includes(playerId) ?? false
}

/** ¿Está trabada para esta persona? */
export function isLockedFor(piece: SavedPiece, playerId: number): boolean {
  return (piece.state & PieceState.Locked) !== 0 && !isRemembered(piece, playerId)
}

/** Autorizado en la zona o, sin zona, quien puso la pieza. */
function canInstallLock(core: Core, piece: SavedPiece, playerId: number): boolean {
  const { state } = claimStateAt(core, piece.pos, playerId)
  return state === ClaimState.Own || (state === ClaimState.None && piece.owner === playerId)
}

/** A quien tenía abierta la caja/armario y no está recordado, se le cierra. */
function evictUnremembered(core: Core, piece: SavedPiece): void {
  for (const other of core.players.values()) {
    if (other.open === piece.id && !isRemembered(piece, other.id)) core.closeContainer(other)
  }
}

export function addLock(core: Core, player: Player, piece: SavedPiece): ActionCode {
  if (!isLockable(piece.piece) || (piece.state & PieceState.HasLock) !== 0) return ActionCode.Invalid
  if (!canInstallLock(core, piece, player.id)) return ActionCode.NotAuthorized
  const paid = takeItem(player.inventory, ItemId.CodeLock, 1)
  if (!paid) return ActionCode.NoResources
  core.setInventory(player, paid)
  piece.state |= PieceState.HasLock
  core.updatePiece(piece)
  return ActionCode.Ok
}

export function setCode(core: Core, player: Player, piece: SavedPiece, code: string): ActionCode {
  if (!isLockable(piece.piece) || (piece.state & PieceState.HasLock) === 0) return ActionCode.Invalid
  if (!CODE_RE.test(code)) return ActionCode.Invalid
  if (piece.extra.code === undefined) {
    if (!canInstallLock(core, piece, player.id)) return ActionCode.NotAuthorized
  } else if (!isRemembered(piece, player.id)) {
    return (piece.state & PieceState.Locked) !== 0 ? ActionCode.Locked : ActionCode.NotAuthorized
  }
  piece.extra = { ...piece.extra, code, remembered: [player.id] }
  piece.state |= PieceState.Locked
  evictUnremembered(core, piece)
  core.updatePiece(piece)
  return ActionCode.Ok
}

export function enterCode(core: Core, player: Player, piece: SavedPiece, code: string): ActionCode {
  if (!isLockable(piece.piece) || (piece.state & PieceState.HasLock) === 0 || piece.extra.code === undefined) {
    return ActionCode.Invalid
  }
  if (!CODE_RE.test(code)) return ActionCode.Invalid

  const byPlayer = core.lockAttempts.get(piece.id)
  const entry = byPlayer?.get(player.id)
  if (entry && core.time < entry.blockedUntil) return ActionCode.TooFast

  if (code === piece.extra.code) {
    const remembered = piece.extra.remembered ?? []
    if (!remembered.includes(player.id)) {
      piece.extra = { ...piece.extra, remembered: [...remembered, player.id] }
      core.dirtyPieces.change(piece.id)
    }
    byPlayer?.delete(player.id)
    return ActionCode.Ok
  }

  const now = core.time
  const fails = (entry?.fails ?? []).filter((t) => now - t < WRONG_CODE_WINDOW_MS)
  fails.push(now)
  let blockedUntil = entry?.blockedUntil ?? 0
  if (fails.length >= MAX_WRONG_CODES) {
    blockedUntil = now + LOCKOUT_MS
    fails.length = 0
  }
  let map = byPlayer
  if (!map) {
    map = new Map()
    core.lockAttempts.set(piece.id, map)
  }
  map.set(player.id, { fails, blockedUntil })
  hurtDirect(core, player, WRONG_CODE_DAMAGE, piece.pos, 0, '', ItemId.CodeLock, 0)
  return ActionCode.WrongCode
}

export function lockPiece(core: Core, player: Player, piece: SavedPiece): ActionCode {
  if (!isLockable(piece.piece) || (piece.state & PieceState.HasLock) === 0 || piece.extra.code === undefined) {
    return ActionCode.Invalid
  }
  if (!isRemembered(piece, player.id)) {
    return (piece.state & PieceState.Locked) !== 0 ? ActionCode.Locked : ActionCode.NotAuthorized
  }
  if ((piece.state & PieceState.Locked) !== 0) return ActionCode.Ok
  piece.state |= PieceState.Locked
  evictUnremembered(core, piece)
  core.updatePiece(piece)
  return ActionCode.Ok
}

export function unlockPiece(core: Core, player: Player, piece: SavedPiece): ActionCode {
  if (!isLockable(piece.piece) || (piece.state & PieceState.HasLock) === 0 || piece.extra.code === undefined) {
    return ActionCode.Invalid
  }
  if (!isRemembered(piece, player.id)) {
    return (piece.state & PieceState.Locked) !== 0 ? ActionCode.Locked : ActionCode.NotAuthorized
  }
  if ((piece.state & PieceState.Locked) === 0) return ActionCode.Ok
  piece.state &= ~PieceState.Locked
  core.updatePiece(piece)
  return ActionCode.Ok
}

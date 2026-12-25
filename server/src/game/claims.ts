/** Armario de herramientas: zona reclamada, autorizados, consulta de `Claim`, mantenimiento y desgaste. */
import {
  CLAIM_RADIUS, CUPBOARD_SPACING, EXPLOSIVES, PIECES, canPlaceCupboard, claimAt, decayDamage, isKept, payUpkeep,
  takeItem, upkeepPerHour, upkeepSeconds,
} from '@amon/shared/game'
import type { Amounts } from '@amon/shared/game'
import { ActionCode, ClaimState, PieceKind } from '@amon/shared/protocol'
import type { ItemId, ServerMessage } from '@amon/shared/protocol'
import type { SavedPiece } from '../store.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'
import { isLockedFor } from './locks.ts'

/** Máximo de personas autorizadas en un mismo armario. */
export const MAX_AUTHORIZED = 32
/** Cada cuánto cobra un armario, en ms de mundo. */
export const UPKEEP_HOUR_MS = 3_600_000
/** Si el tiempo de mantenimiento se corre más de esto respecto de lo que descuenta el cliente, se manda `Claim`. */
const CLAIM_DRIFT_SEC = 60
const MAX_U32 = 0xffffffff
/** Tope de armarios cobrados y piezas revisadas por paso, para evitar picos. */
const MAX_CUPBOARDS_PER_TICK = 2
const MAX_DECAY_PER_TICK = 64
const DECAY_SWEEP_TICKS = 1800

interface Position { x: number; y: number; z: number }
interface IndexedCupboard { piece: SavedPiece; pos: Position; authorized: readonly number[] }

const dist3 = (a: Position, b: Position): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

function nearCupboards(core: Core, at: Position, radius: number): IndexedCupboard[] {
  const list: IndexedCupboard[] = []
  core.cupboardGrid.forEachNear(at.x, at.z, radius, (piece) => {
    list.push({ piece, pos: piece.pos, authorized: piece.extra.authorized ?? [] })
  })
  return list
}

/** De quién es un lugar y qué armario manda, usando el índice por cercanía. */
export function claimStateAt(core: Core, at: Position, playerId: number): { state: ClaimState; cupboard: SavedPiece | null } {
  const { state, cupboard } = claimAt(at, playerId, nearCupboards(core, at, CLAIM_RADIUS))
  return { state, cupboard: cupboard?.piece ?? null }
}

/** ¿Puede poner un armario ahí? A menos de 50 m de otro, solo si está autorizado en él. */
export function canPlaceCupboardAt(core: Core, at: Position, playerId: number): boolean {
  return canPlaceCupboard(at, playerId, nearCupboards(core, at, CUPBOARD_SPACING))
}

/** Armario más cercano que cubre `at` (de quien sea). Desempate determinista por menor id. */
export function nearestCupboard(core: Core, at: Position): SavedPiece | null {
  let best: SavedPiece | null = null
  let bestDist = Infinity
  core.cupboardGrid.forEachNear(at.x, at.z, CLAIM_RADIUS, (tc) => {
    const d = dist3(at, tc.pos)
    if (d > CLAIM_RADIUS) return
    if (d < bestDist - 1e-9 || (Math.abs(d - bestDist) <= 1e-9 && (!best || tc.id < best.id))) {
      best = tc
      bestDist = d
    }
  })
  return best
}

/** Invalida el costo por hora cacheado de los armarios afectados por un cambio en `pos`. */
export function invalidateUpkeep(core: Core, piece: SavedPiece): void {
  if (PIECES[piece.piece].group === 'world' || EXPLOSIVES[piece.piece]) return
  const radius = piece.piece === PieceKind.ToolCupboard ? CUPBOARD_SPACING : CLAIM_RADIUS
  core.cupboardGrid.forEachNear(piece.pos.x, piece.pos.z, radius, (tc) => {
    core.upkeepCache.delete(tc.id)
  })
  if (piece.piece === PieceKind.ToolCupboard) core.upkeepCache.delete(piece.id)
}

/** Costo por hora de todas las piezas cuya cobertura corresponde a este armario. */
export function cupboardUpkeepPerHour(core: Core, cupboard: SavedPiece): Amounts {
  const cached = core.upkeepCache.get(cupboard.id)
  if (cached) return cached
  const covered: SavedPiece[] = []
  core.pieceGrid.forEachNear(cupboard.pos.x, cupboard.pos.z, CLAIM_RADIUS, (piece) => {
    if (PIECES[piece.piece].group === 'world' || EXPLOSIVES[piece.piece]) return
    if (dist3(piece.pos, cupboard.pos) > CLAIM_RADIUS) return
    if (nearestCupboard(core, piece.pos)?.id === cupboard.id) covered.push(piece)
  })
  const perHour = upkeepPerHour(covered)
  core.upkeepCache.set(cupboard.id, perHour)
  return perHour
}

export function authorize(core: Core, player: Player, piece: SavedPiece): ActionCode {
  if (piece.piece !== PieceKind.ToolCupboard) return ActionCode.Invalid
  if (isLockedFor(piece, player.id)) return ActionCode.Locked
  const auth = piece.extra.authorized ?? []
  if (auth.includes(player.id)) return ActionCode.Ok
  if (auth.length >= MAX_AUTHORIZED) return ActionCode.NoSpace
  piece.extra = { ...piece.extra, authorized: [...auth, player.id] }
  core.dirtyPieces.change(piece.id)
  syncClaim(core, player)
  return ActionCode.Ok
}

export function clearAuthorized(core: Core, player: Player, piece: SavedPiece): ActionCode {
  if (piece.piece !== PieceKind.ToolCupboard) return ActionCode.Invalid
  if (isLockedFor(piece, player.id)) return ActionCode.Locked
  const auth = piece.extra.authorized ?? []
  if (!auth.includes(player.id)) return ActionCode.NotAuthorized
  piece.extra = { ...piece.extra, authorized: [player.id] }
  core.dirtyPieces.change(piece.id)
  syncAllClaims(core)
  return ActionCode.Ok
}

function currentClaim(core: Core, player: Player): { state: ClaimState; upkeepSec: number } {
  const { state, cupboard } = claimStateAt(core, player.state, player.id)
  if (state !== ClaimState.Own || !cupboard) return { state, upkeepSec: 0 }
  const perHour = cupboardUpkeepPerHour(core, cupboard)
  const raw = upkeepSeconds(cupboard.items ?? [], perHour)
  return { state, upkeepSec: Number.isFinite(raw) ? Math.min(MAX_U32, Math.max(0, raw)) : 0 }
}

/** Revisa si hace falta mandar `Claim` a `player`: cambió el estado o el tiempo se corrió más de un minuto. */
export function syncClaim(core: Core, player: Player): void {
  const { state, upkeepSec } = currentClaim(core, player)
  if (player.claimState === null || state !== player.claimState) {
    player.stale.add('Claim')
    return
  }
  if (state === ClaimState.Own) {
    const elapsedSec = Math.max(0, (core.worldMs - player.claimSentAt) / 1000)
    const expected = Math.max(0, player.claimUpkeepSec - elapsedSec)
    if (Math.abs(upkeepSec - expected) > CLAIM_DRIFT_SEC) player.stale.add('Claim')
  }
}

export function syncAllClaims(core: Core): void {
  for (const player of core.players.values()) syncClaim(core, player)
}

/** Arma el mensaje `Claim` y guarda lo último que se le avisó al cliente. */
export function claimMessage(core: Core, player: Player): ServerMessage {
  const { state, upkeepSec } = currentClaim(core, player)
  player.claimState = state
  player.claimUpkeepSec = upkeepSec
  player.claimSentAt = core.worldMs
  return { type: 'Claim', state, upkeepSec }
}

/** Al sacarse un armario, las piezas que cubría arrancan a desgastarse desde ahora, no retroactivamente. */
export function resetDecayAround(core: Core, pos: Position): void {
  if (core.rules.upkeep === false) return
  core.pieceGrid.forEachNear(pos.x, pos.z, CLAIM_RADIUS, (piece) => {
    if (PIECES[piece.piece].group === 'world' || EXPLOSIVES[piece.piece]) return
    if (dist3(piece.pos, pos) > CLAIM_RADIUS) return
    piece.extra = { ...piece.extra, decayAt: core.worldMs }
    core.dirtyPieces.change(piece.id)
  })
}

function resetDecayForUnpaid(core: Core, cupboard: SavedPiece, newlyUnpaid: readonly ItemId[]): void {
  if (core.rules.upkeep === false || newlyUnpaid.length === 0) return
  core.pieceGrid.forEachNear(cupboard.pos.x, cupboard.pos.z, CLAIM_RADIUS, (piece) => {
    if (PIECES[piece.piece].group === 'world' || EXPLOSIVES[piece.piece]) return
    if (dist3(piece.pos, cupboard.pos) > CLAIM_RADIUS) return
    if (!isKept(piece.piece, piece.tier, newlyUnpaid)) {
      piece.extra = { ...piece.extra, decayAt: core.worldMs }
      core.dirtyPieces.change(piece.id)
    }
  })
}

/**
 * Al cambiar el contenido de un armario con materiales impagos, cobra en el momento la hora de los que
 * estaban en `unpaid` y ahora alcanzan (al menos 1 unidad para que meter y sacar no regale protección).
 * No vuelve a cobrar lo ya pago ni mueve `upkeepAt`.
 */
export function settleUnpaidUpkeep(core: Core, cupboard: SavedPiece): void {
  if (core.rules.upkeep === false) return
  const prevUnpaid = cupboard.extra.unpaid
  if (!prevUnpaid || prevUnpaid.length === 0) return
  const perHour = cupboardUpkeepPerHour(core, cupboard)
  const prevOwed = cupboard.extra.owed ?? {}
  const nextOwed: Partial<Record<ItemId, number>> = { ...prevOwed }
  const stillUnpaid: ItemId[] = []
  let stock = cupboard.items ?? []
  let changed = false
  for (const item of prevUnpaid) {
    const count = perHour[item]
    if (!count) {
      changed = true
      continue
    }
    const due = (prevOwed[item] ?? 0) + count
    const units = Math.max(1, Math.floor(due + 1e-6))
    const paid = takeItem(stock, item, units)
    if (!paid) {
      stillUnpaid.push(item)
      continue
    }
    stock = paid
    nextOwed[item] = Math.max(0, due - units)
    changed = true
  }
  if (!changed) return
  cupboard.extra = { ...cupboard.extra, owed: nextOwed, unpaid: stillUnpaid }
  core.setItems(cupboard, stock)
  core.dirtyPieces.change(cupboard.id)
}

/** Cobra mantenimiento por hora a los armarios vencidos y desgasta piezas repartido entre pasos. */
export function stepUpkeep(core: Core): void {
  if (core.rules.upkeep === false) return
  billCupboards(core)
  stepDecay(core)
}

function billCupboards(core: Core): void {
  const total = core.cupboards.size
  if (total === 0) return
  let billed = 0
  const maxScan = Math.min(total, 8)
  for (let scanned = 0; scanned < maxScan && billed < MAX_CUPBOARDS_PER_TICK; scanned++) {
    core.cupboardIter ??= core.cupboards.values()
    let next = core.cupboardIter.next()
    if (next.done) {
      core.cupboardIter = core.cupboards.values()
      next = core.cupboardIter.next()
      if (next.done) break
    }
    const tc = next.value
    const dueAt = tc.extra.upkeepAt ?? core.worldMs + UPKEEP_HOUR_MS
    if (core.worldMs < dueAt) continue
    const prevUnpaid = tc.extra.unpaid ?? []
    const perHour = cupboardUpkeepPerHour(core, tc)
    const { stock, owed, unpaid } = payUpkeep(tc.items ?? [], perHour, tc.extra.owed ?? {})
    const newlyUnpaid = unpaid.filter((id) => !prevUnpaid.includes(id))
    resetDecayForUnpaid(core, tc, newlyUnpaid)
    tc.extra = { ...tc.extra, upkeepAt: dueAt + UPKEEP_HOUR_MS, owed, unpaid }
    core.setItems(tc, stock)
    core.dirtyPieces.change(tc.id)
    billed++
  }
}

function stepDecay(core: Core): void {
  const total = core.pieces.size
  if (total === 0) return
  const budget = Math.min(MAX_DECAY_PER_TICK, Math.max(1, Math.ceil(total / DECAY_SWEEP_TICKS)))
  for (let i = 0; i < budget; i++) {
    core.decayIter ??= core.pieces.values()
    let next = core.decayIter.next()
    if (next.done) {
      core.decayIter = core.pieces.values()
      next = core.decayIter.next()
      if (next.done) break
    }
    const piece = next.value
    if (PIECES[piece.piece].group === 'world' || EXPLOSIVES[piece.piece]) continue
    const tc = nearestCupboard(core, piece.pos)
    if (tc && isKept(piece.piece, piece.tier, tc.extra.unpaid ?? [])) {
      piece.extra.decayAt = core.worldMs
      continue
    }
    const since = piece.extra.decayAt ?? core.worldMs
    const elapsed = core.worldMs - since
    if (elapsed <= 0) continue
    const loss = (piece.extra.decay ?? 0) + decayDamage(piece.piece, piece.tier, elapsed)
    const whole = Math.floor(loss)
    const rem = loss - whole
    piece.extra = { ...piece.extra, decayAt: core.worldMs, decay: rem }
    if (whole > 0) {
      piece.hp = Math.max(0, piece.hp - whole)
      if (piece.hp === 0) core.removePiece(piece.id)
      else core.updatePiece(piece)
    }
  }
}

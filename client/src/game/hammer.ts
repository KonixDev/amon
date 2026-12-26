/** Reglas de interfaz del martillo, zona reclamada y avisos por acción. Funciones puras: sin red ni DOM. */
import { PIECES, TIER_ORDER, canUpgrade, countItem, pieceCost, pieceMaxHp, repairCost } from '@amon/shared/game'
import type { Cost, Inventory } from '@amon/shared/game'
import { ActionCode, ActionKind, ClaimState, UseAction } from '@amon/shared/protocol'
import type { BuildPiece, ItemId, Tier } from '@amon/shared/protocol'
import { TEXTOS } from '../textos.ts'

/** Mantener apretado para demoler, y no hacerlo sin querer. */
export const DEMOLISH_HOLD_MS = 900
/** Debajo de 2 horas de mantenimiento el indicador se pone en rojo. */
export const UPKEEP_WARN_SEC = 2 * 3600

export type HammerReason = 'foreign' | 'noResources' | 'full' | 'maxTier'

export interface CostLine {
  item: ItemId
  count: number
  have: number
  missing: number
}

export interface HammerUpgrade {
  tier: Tier
  cost: readonly CostLine[]
  reason: HammerReason | null
}

export interface HammerPlan {
  piece: BuildPiece
  hp: number
  maxHp: number
  isStructure: boolean
  upgrades: readonly HammerUpgrade[]
  maxTier: boolean
  repair: { cost: readonly CostLine[]; reason: HammerReason | null }
  demolish: { available: boolean; reason: HammerReason | null }
}

export interface ClaimInfo {
  state: ClaimState
  upkeepSec: number
  /** `performance.now()` cuando llegó el último `Claim`. */
  at: number
}

function withInventory(costs: readonly Cost[], inventory: Inventory): CostLine[] {
  return costs.map(({ item, count }) => {
    const have = countItem(inventory, item)
    return { item, count, have, missing: Math.max(count - have, 0) }
  })
}

const lacksAny = (lines: readonly CostLine[]): boolean => lines.some((line) => line.missing > 0)

/** Qué se puede hacer con el martillo sobre `piece`, cuánto cuesta y por qué no se podría. */
export function hammerOptions(piece: BuildPiece, inventory: Inventory, claimState: ClaimState): HammerPlan {
  const isStructure = PIECES[piece.piece].group === 'structure'
  const maxHp = pieceMaxHp(piece.piece, piece.tier)
  const foreign = claimState === ClaimState.Foreign

  const upgrades: HammerUpgrade[] = []
  if (isStructure) {
    for (const tier of TIER_ORDER) {
      if (!canUpgrade(piece.piece, piece.tier, tier)) continue
      const raw = pieceCost(piece.piece, tier)
      if (!raw) continue
      const cost = withInventory(raw, inventory)
      const reason: HammerReason | null = foreign ? 'foreign' : lacksAny(cost) ? 'noResources' : null
      upgrades.push({ tier, cost, reason })
    }
  }

  let repair: HammerPlan['repair']
  if (piece.hp >= maxHp) {
    repair = { cost: [], reason: 'full' }
  } else {
    const cost = withInventory(repairCost(piece.piece, piece.tier, piece.hp), inventory)
    const reason: HammerReason | null = foreign ? 'foreign' : lacksAny(cost) ? 'noResources' : null
    repair = { cost, reason }
  }

  return {
    piece,
    hp: piece.hp,
    maxHp,
    isStructure,
    upgrades,
    maxTier: isStructure && upgrades.length === 0,
    repair,
    demolish: { available: isStructure, reason: foreign ? 'foreign' : null },
  }
}

/** Segundos de mantenimiento que quedan, descontando desde que llegó el último mensaje `Claim`. */
export function upkeepRemainingSec(claim: ClaimInfo, nowMs: number): number {
  if (claim.state !== ClaimState.Own) return 0
  const elapsedSec = Math.max(0, (nowMs - claim.at) / 1000)
  return Math.max(0, Math.floor(claim.upkeepSec - elapsedSec))
}

/** En rojo con menos de 2 horas o sin materiales. */
export function isLowUpkeep(claim: ClaimInfo, nowMs: number): boolean {
  return claim.state === ClaimState.Own && upkeepRemainingSec(claim, nowMs) < UPKEEP_WARN_SEC
}

/** Traduce el rechazo del servidor según la acción; `null` = no molestar en pantalla. */
export function actionNotice(action: ActionKind, code: ActionCode, useAction?: UseAction): string | null {
  if (code === ActionCode.Ok || code === ActionCode.Dead) return null
  if (action === ActionKind.CloseContainer) return null
  if (action === ActionKind.Swing || action === ActionKind.SelectSlot || action === ActionKind.Reload) return null

  if ((action === ActionKind.Repair || action === ActionKind.Upgrade) && code === ActionCode.TooFast) {
    return TEXTOS.hammer.damagedRecently
  }
  if (action === ActionKind.Demolish && code === ActionCode.Invalid) {
    return TEXTOS.hammer.demolishExpired
  }
  if (action === ActionKind.Repair && code === ActionCode.Invalid) {
    return TEXTOS.hammer.reasons.full
  }
  if (action === ActionKind.Use && useAction === UseAction.EnterCode) {
    if (code === ActionCode.WrongCode) return TEXTOS.lock.wrongCode
    if (code === ActionCode.TooFast) return TEXTOS.lock.wait
  }
  if (action === ActionKind.RespawnAt && code === ActionCode.TooFast) {
    return TEXTOS.death.bedCooling
  }
  if (code === ActionCode.TooFast) return null
  return TEXTOS.codes[code] || null
}

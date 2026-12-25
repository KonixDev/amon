/** Daño a lo construido: golpes, tiros y explosivos. */
import { PieceKind, Tier } from '../protocol/enums.ts'
import type { ItemId } from '../protocol/enums.ts'
import { PIECES } from './pieces.ts'
import { weaponOf } from './weapons.ts'

/** Parte del daño del arma que le entra a cada nivel. */
const MELEE_FACTOR: Readonly<Record<Tier, number>> = { [Tier.Twig]: 1, [Tier.Wood]: 0.3, [Tier.Stone]: 0.05, [Tier.Metal]: 0.02 }
const RANGED_FACTOR: Readonly<Record<Tier, number>> = { [Tier.Twig]: 1, [Tier.Wood]: 0.1, [Tier.Stone]: 0.03, [Tier.Metal]: 0.02 }

/**
 * Vida que pierde una pieza por un golpe, un tiro o un perdigón de `item`. La vida es entera, así que
 * la fracción se sortea con `roll` (0–1, uno nuevo por impacto): en promedio da justo lo que toca.
 */
export function computePieceDamage(item: ItemId, tier: Tier, roll = 0.5): number {
  const weapon = weaponOf(item)
  if (!weapon) return 0
  const factor = (weapon.kind === 'melee' ? MELEE_FACTOR : RANGED_FACTOR)[tier]
  // El margen evita que 60 × 0,05 quede en 2,999….
  return Math.floor(weapon.damage * factor + Math.min(roll, 0.999999) + 1e-9)
}

export interface ExplosiveDef {
  fuseMs: number
  /** A la pieza en la que está puesto. */
  contact: number
  /** A las demás que tengan algo a menos de `radius`. */
  splash: number
  radius: number
  /** A un jugador en el centro; baja en línea recta hasta 0 en `radius`. */
  player: number
}

export const EXPLOSIVES: Readonly<Partial<Record<PieceKind, Readonly<ExplosiveDef>>>> = {
  [PieceKind.HomemadeBomb]: { fuseMs: 6000, contact: 220, splash: 80, radius: 3, player: 100 },
  [PieceKind.ExplosiveCharge]: { fuseMs: 10_000, contact: 550, splash: 200, radius: 4, player: 100 },
}

/**
 * Vida que le saca un explosivo a una pieza, igual en todos los niveles. `distance` es a lo más cercano
 * de la pieza (`distanceToPiece`) y `touched`, si estaba puesto en ella.
 */
export function explosionPieceDamage(explosive: PieceKind, target: PieceKind, distance: number, touched: boolean): number {
  const def = EXPLOSIVES[explosive]
  if (!def || PIECES[target].group === 'world') return 0
  if (touched) return def.contact
  return distance <= def.radius ? def.splash : 0
}

/** Vida que le saca a un jugador con línea de vista a la explosión. */
export function explosionPlayerDamage(explosive: PieceKind, distance: number): number {
  const def = EXPLOSIVES[explosive]
  return def ? Math.round(def.player * Math.max(0, 1 - distance / def.radius)) : 0
}

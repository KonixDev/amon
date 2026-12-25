/** Armario de herramientas: de quién es la zona, cuánto cuesta mantenerla y cómo se gasta lo que no se mantiene. */
import { ClaimState, ItemId, Tier } from '../protocol/enums.ts'
import type { PieceKind } from '../protocol/enums.ts'
import { countItem, takeItem } from './inventory.ts'
import type { Inventory } from './inventory.ts'
import { PIECES, materialCost, pieceMaxHp } from './pieces.ts'

/** Hasta dónde reclama un armario, en 3D desde su `pos`. */
export const CLAIM_RADIUS = 25
/** Dos armarios de gente distinta no van a menos de esto. */
export const CUPBOARD_SPACING = 50
const HOUR_MS = 3_600_000
/** Parte del costo que se paga por hora: el 10 % por día. */
const UPKEEP_PER_HOUR = 0.1 / 24
/** En cuánto pierde toda la vida lo que no se mantiene. */
export const DECAY_MS: Readonly<Record<Tier, number>> = {
  [Tier.Twig]: HOUR_MS, [Tier.Wood]: 12 * HOUR_MS, [Tier.Stone]: 24 * HOUR_MS, [Tier.Metal]: 48 * HOUR_MS,
}

interface Position { x: number; y: number; z: number }
/** `K` es lo que identifique a una persona. */
export interface Cupboard<K> {
  pos: Position
  authorized: readonly K[]
}

const distance = (a: Position, b: Position): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/**
 * De quién es un lugar y qué armario manda: el más cercano. Si lo cubren varios, hay que estar
 * autorizado en todos, y manda el más cercano de los ajenos.
 */
export function claimAt<K, C extends Cupboard<K>>(at: Position, who: K, cupboards: Iterable<C>): { state: ClaimState; cupboard: C | null } {
  let state: ClaimState = ClaimState.None
  let cupboard: C | null = null
  let nearest = Infinity
  for (const other of cupboards) {
    const away = distance(at, other.pos)
    if (away > CLAIM_RADIUS) continue
    const found = other.authorized.includes(who) ? ClaimState.Own : ClaimState.Foreign
    if (state === ClaimState.Foreign && found === ClaimState.Own) continue
    if (found === state && away >= nearest) continue
    state = found
    cupboard = other
    nearest = away
  }
  return { state, cupboard }
}

/** ¿Puede poner un armario ahí? Cerca de otro, solo si está autorizado en él. */
export function canPlaceCupboard<K>(at: Position, who: K, cupboards: Iterable<Cupboard<K>>): boolean {
  for (const other of cupboards) {
    if (distance(at, other.pos) < CUPBOARD_SPACING && !other.authorized.includes(who)) return false
  }
  return true
}

/** Unidades con decimales, por objeto. */
export type Amounts = Readonly<Partial<Record<ItemId, number>>>
type Built = { piece: PieceKind; tier: Tier }

/** Lo que gastan por hora de mundo todas las piezas que cubre un armario (él incluido). */
export function upkeepPerHour(pieces: Iterable<Built>): Amounts {
  const total: Partial<Record<ItemId, number>> = {}
  for (const { piece, tier } of pieces) {
    for (const { item, count } of materialCost(piece, tier)) total[item] = (total[item] ?? 0) + count * UPKEEP_PER_HOUR
  }
  return total
}

const entries = (amounts: Amounts): [ItemId, number][] =>
  Object.values(ItemId).flatMap((item) => (amounts[item] ? [[item, amounts[item]]] : []))

/**
 * Cobra una hora. Lo que no llega a una unidad queda en `owed` para la próxima. El material que no
 * alcanza no se cobra y sale en `unpaid`: lo que se mantiene con él se desgasta (`isKept`).
 */
export function payUpkeep(
  stock: Inventory, perHour: Amounts, owed: Amounts,
): { stock: Inventory; owed: Amounts; unpaid: ItemId[] } {
  const next: Partial<Record<ItemId, number>> = {}
  const unpaid: ItemId[] = []
  let left = stock
  for (const [item, count] of entries(perHour)) {
    const due = (owed[item] ?? 0) + count
    // El margen absorbe el error de sumar decimales: 24 horas de 1/24 son una unidad.
    const units = Math.floor(due + 1e-6)
    const paid = units === 0 ? (countItem(left, item) > 0 ? left : null) : takeItem(left, item, units)
    if (!paid) {
      unpaid.push(item)
      next[item] = owed[item] ?? 0
      continue
    }
    left = paid
    next[item] = Math.max(0, due - units)
  }
  return { stock: left, owed: next, unpaid }
}

/** ¿Se pagó todo lo que mantiene a esta pieza? */
export function isKept(piece: PieceKind, tier: Tier, unpaid: readonly ItemId[]): boolean {
  return !materialCost(piece, tier).some(({ item }) => unpaid.includes(item))
}

/** Segundos que alcanza lo que hay, según lo primero que se acaba. 0 sin nada que mantener. */
export function upkeepSeconds(stock: Inventory, perHour: Amounts): number {
  const hours = entries(perHour).map(([item, count]) => countItem(stock, item) / count)
  return hours.length === 0 ? 0 : Math.floor(Math.min(...hours) * 3600)
}

/** Vida que pierde en ese tiempo algo que nadie mantiene, con decimales. Lo del mundo no se gasta. */
export function decayDamage(piece: PieceKind, tier: Tier, elapsedMs: number): number {
  return PIECES[piece].group === 'world' ? 0 : (pieceMaxHp(piece, tier) * elapsedMs) / DECAY_MS[tier]
}

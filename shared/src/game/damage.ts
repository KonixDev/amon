/** Daño a jugadores y a piezas. */
import { HitZone, ItemId, Tier } from '../protocol/enums.ts'
import { weaponOf } from './weapons.ts'

export const MAX_HP = 100

/** Por cuánto se multiplica el daño según dónde pega. */
export const ZONE_MULTIPLIER: Readonly<Record<HitZone, number>> = {
  [HitZone.Head]: 2,
  [HitZone.Torso]: 1,
  [HitZone.Legs]: 0.6,
}

/** Daño entero de un golpe o tiro a `distance` metros. 0 si el objeto no lastima. */
export function computeDamage(item: ItemId, zone: HitZone, distance: number): number {
  const def = weaponOf(item)
  if (!def) return 0
  let base = def.damage
  if (def.kind === 'ranged') {
    const t = (distance - def.falloffStart) / (def.falloffEnd - def.falloffStart)
    base *= 1 - Math.max(0, Math.min(1, t)) * (1 - def.falloffMin)
  }
  return Math.max(1, Math.round(base * ZONE_MULTIPLIER[zone]))
}

/** Daño por golpe o tiro a una pieza, según su nivel. Lo que no está en la tabla no le hace nada. */
const PIECE_DAMAGE: Readonly<Record<Tier, Readonly<Partial<Record<ItemId, number>>>>> = {
  [Tier.Wood]: {
    [ItemId.Rock]: 3,
    [ItemId.StoneHatchet]: 10,
    [ItemId.Bow]: 1,
    [ItemId.Pistol9mm]: 4,
  },
}

/** Vida que pierde una pieza construida por un golpe o tiro de `item`. */
export function computePieceDamage(item: ItemId, tier: Tier): number {
  return PIECE_DAMAGE[tier][item] ?? 0
}

/** Daño a lo construido. */
import { ItemId, Tier } from '../protocol/enums.ts'

/** Daño por golpe o tiro, según el nivel. Hoy solo se construye en madera. Lo que no está no le hace nada. */
const PIECE_DAMAGE: Readonly<Partial<Record<Tier, Readonly<Partial<Record<ItemId, number>>>>>> = {
  [Tier.Wood]: {
    [ItemId.Rock]: 3,
    [ItemId.StoneHatchet]: 10,
    [ItemId.Bow]: 1,
    [ItemId.Pistol9mm]: 4,
  },
}

/** Vida que pierde una pieza construida por un golpe o tiro de `item`. */
export function computePieceDamage(item: ItemId, tier: Tier): number {
  return PIECE_DAMAGE[tier]?.[item] ?? 0
}

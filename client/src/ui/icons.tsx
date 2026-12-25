/** Íconos de objetos: `assets/icons/`, armados por `tools/assets/src/icons.ts`. */
import { ItemId } from '@amon/shared/protocol'

export const ICONS: Record<ItemId, string | null> = {
  [ItemId.None]: null,
  [ItemId.Rock]: 'icons/rock.webp',
  [ItemId.StoneHatchet]: 'icons/stone_hatchet.webp',
  [ItemId.BuildingPlan]: 'icons/building_plan.webp',
  [ItemId.Bow]: 'icons/bow.webp',
  [ItemId.Pistol9mm]: 'icons/pistol.webp',
  [ItemId.Arrow]: 'icons/arrow.webp',
  [ItemId.Ammo9mm]: 'icons/ammo.webp',
  [ItemId.Bandage]: 'icons/bandage.webp',
  [ItemId.Wood]: 'icons/wood.webp',
  [ItemId.Stone]: 'icons/stone.webp',
  [ItemId.MetalOre]: 'icons/metal_ore.webp',
  [ItemId.Sulfur]: 'icons/sulfur.webp',
  [ItemId.Cloth]: 'icons/cloth.webp',
}

export function ItemIcon({ item }: { item: ItemId }) {
  const src = ICONS[item]
  // Sin arrastre nativo: el inventario mueve los objetos con eventos de puntero.
  return src === null ? <span class="icon" /> : <img class="icon" src={src} alt="" draggable={false} />
}

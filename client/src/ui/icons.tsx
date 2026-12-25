/** Íconos de objetos: `assets/icons/`, armados por `tools/assets/src/icons.ts`. Lo que no tiene va con el genérico. */
import { ItemId } from '@amon/shared/protocol'

export const ICONS: Readonly<Partial<Record<ItemId, string>>> = {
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
  [ItemId.Hammer]: 'icons/hammer.webp',
  [ItemId.StonePickaxe]: 'icons/pickaxe.webp',
  [ItemId.BoltRifle]: 'icons/rifle.webp',
  [ItemId.Scrap]: 'icons/scrap.webp',
}

export function ItemIcon({ item }: { item: ItemId }) {
  if (item === ItemId.None) return <span class="icon" />
  const src = ICONS[item]
  // Sin arrastre nativo: el inventario mueve los objetos con eventos de puntero.
  return src === undefined ? <GenericIcon /> : <img class="icon" src={src} alt="" draggable={false} />
}

/** Un paquete cerrado. Va dibujado acá y no como archivo: no depende de que bajen los recursos. */
function GenericIcon() {
  return (
    <svg class="icon" viewBox="0 0 48 48" fill="none" stroke="#b9b2a2" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 16 24 8l16 8v17l-16 8-16-8z" fill="#6b6456" /><path d="m8 16 16 8 16-8M24 24v17M16 12l16 8v6" />
    </svg>
  )
}

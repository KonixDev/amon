/** Íconos de objetos: `assets/icons/`, armados por `tools/assets/src/icons.ts`. */
import { ItemId } from '@amon/shared/protocol'

export const ICONS: Readonly<Partial<Record<ItemId, string>>> = {
  [ItemId.Rock]: 'icons/rock.webp', [ItemId.StoneHatchet]: 'icons/stone_hatchet.webp', [ItemId.BuildingPlan]: 'icons/building_plan.webp',
  [ItemId.Bow]: 'icons/bow.webp', [ItemId.Pistol9mm]: 'icons/pistol.webp', [ItemId.Arrow]: 'icons/arrow.webp',
  [ItemId.Ammo9mm]: 'icons/ammo.webp', [ItemId.Bandage]: 'icons/bandage.webp', [ItemId.Wood]: 'icons/wood.webp',
  [ItemId.Stone]: 'icons/stone.webp', [ItemId.MetalOre]: 'icons/metal_ore.webp', [ItemId.Sulfur]: 'icons/sulfur.webp',
  [ItemId.Cloth]: 'icons/cloth.webp', [ItemId.Hammer]: 'icons/hammer.webp', [ItemId.StonePickaxe]: 'icons/pickaxe.webp',
  [ItemId.MetalHatchet]: 'icons/metal_hatchet.webp', [ItemId.MetalPickaxe]: 'icons/metal_pickaxe.webp', [ItemId.Torch]: 'icons/torch.webp',
  [ItemId.Spear]: 'icons/spear.webp', [ItemId.Machete]: 'icons/machete.webp', [ItemId.Crossbow]: 'icons/crossbow.webp',
  [ItemId.PipePistol]: 'icons/pipe_pistol.webp', [ItemId.Shotgun]: 'icons/shotgun.webp', [ItemId.Smg]: 'icons/smg.webp',
  [ItemId.BoltRifle]: 'icons/rifle.webp', [ItemId.Shell]: 'icons/shell.webp', [ItemId.Ammo762]: 'icons/ammo_762.webp',
  [ItemId.Syringe]: 'icons/syringe.webp', [ItemId.Medkit]: 'icons/medkit.webp', [ItemId.Scrap]: 'icons/scrap.webp',
  [ItemId.Metal]: 'icons/metal.webp', [ItemId.SulfurPowder]: 'icons/sulfur_powder.webp', [ItemId.Charcoal]: 'icons/charcoal.webp',
  [ItemId.Gunpowder]: 'icons/gunpowder.webp', [ItemId.SmallBox]: 'icons/small_box.webp', [ItemId.LargeBox]: 'icons/large_box.webp',
  [ItemId.SleepingBag]: 'icons/sleeping_bag.webp', [ItemId.ToolCupboard]: 'icons/tool_cupboard.webp', [ItemId.CodeLock]: 'icons/code_lock.webp',
  [ItemId.Campfire]: 'icons/campfire.webp', [ItemId.Furnace]: 'icons/furnace.webp', [ItemId.Workbench1]: 'icons/workbench_1.webp',
  [ItemId.Workbench2]: 'icons/workbench_2.webp', [ItemId.Workbench3]: 'icons/workbench_3.webp', [ItemId.Lantern]: 'icons/lantern.webp',
  [ItemId.HomemadeBomb]: 'icons/homemade_bomb.webp', [ItemId.ExplosiveCharge]: 'icons/explosive_charge.webp',
} satisfies Record<Exclude<ItemId, typeof ItemId.None>, string>

export function ItemIcon({ item }: { item: ItemId }) {
  if (item === ItemId.None) return <span class="icon" />
  // Sin arrastre nativo: el inventario mueve los objetos con eventos de puntero.
  return <img class="icon" src={ICONS[item]} alt="" draggable={false} />
}

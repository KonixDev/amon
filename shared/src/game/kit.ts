/** Equipo con el que se entra en la etapa 1. No trae madera: la primera pared se paga juntando. */
import { ItemId } from '../protocol/enums.ts'
import { addItem, createInventory } from './inventory.ts'
import type { Inventory } from './inventory.ts'

/** Las balas y flechas cargadas (`loaded`) son parte del total: 20 flechas y 36 balas. */
export const STARTER_KIT: readonly { item: ItemId; count: number; loaded: number }[] = [
  { item: ItemId.Rock, count: 1, loaded: 0 },
  { item: ItemId.StoneHatchet, count: 1, loaded: 0 },
  { item: ItemId.BuildingPlan, count: 1, loaded: 0 },
  { item: ItemId.Bow, count: 1, loaded: 1 },
  { item: ItemId.Pistol9mm, count: 1, loaded: 12 },
  { item: ItemId.Bandage, count: 2, loaded: 0 },
  { item: ItemId.Arrow, count: 19, loaded: 0 },
  { item: ItemId.Ammo9mm, count: 24, loaded: 0 },
]

/** Inventario inicial, con las herramientas en la barra rápida. */
export function createStarterInventory(): Inventory {
  let inventory = createInventory()
  for (const { item, count, loaded } of STARTER_KIT) inventory = addItem(inventory, item, count, loaded).inventory
  return inventory
}

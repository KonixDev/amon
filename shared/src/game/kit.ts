/** Con qué se entra y se reaparece. */
import { ItemId } from '../protocol/enums.ts'
import { addItem, createInventory } from './inventory.ts'
import type { Inventory } from './inventory.ts'

/** `prueba` es para herramientas y tests: se pide con `--kit prueba` y el programa nunca lo usa. */
export const KIT_NAMES = ['normal', 'prueba'] as const
export type KitName = (typeof KIT_NAMES)[number]

/** Las balas y flechas cargadas (`loaded`) se suman a las sueltas. */
interface KitItem { item: ItemId; count: number; loaded?: number }

const KITS: Readonly<Record<KitName, readonly KitItem[]>> = {
  normal: [{ item: ItemId.Rock, count: 1 }, { item: ItemId.Torch, count: 1 }, { item: ItemId.Bandage, count: 1 }],
  // Las primeras ocho casillas son las de la etapa 1: las pruebas las usan por número.
  prueba: [
    { item: ItemId.Rock, count: 1 },
    { item: ItemId.StoneHatchet, count: 1 },
    { item: ItemId.BuildingPlan, count: 1 },
    { item: ItemId.Bow, count: 1, loaded: 1 },
    { item: ItemId.Pistol9mm, count: 1, loaded: 12 },
    { item: ItemId.Bandage, count: 2 },
    { item: ItemId.Arrow, count: 19 },
    { item: ItemId.Ammo9mm, count: 24 },
    { item: ItemId.Wood, count: 1000 },
    { item: ItemId.Stone, count: 1000 },
    { item: ItemId.Metal, count: 1000 },
    { item: ItemId.Scrap, count: 500 },
    { item: ItemId.Cloth, count: 200 },
    { item: ItemId.Hammer, count: 1 },
    { item: ItemId.Workbench1, count: 1 },
    { item: ItemId.ToolCupboard, count: 1 },
  ],
}

/** Inventario inicial, con las herramientas en la barra rápida. */
export function createStarterInventory(kit: KitName): Inventory {
  let inventory = createInventory()
  for (const { item, count, loaded } of KITS[kit]) inventory = addItem(inventory, item, count, loaded).inventory
  return inventory
}

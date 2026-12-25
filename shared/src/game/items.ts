/** Objetos. Los nombres visibles van en `client/src/textos.ts`, por `ItemId`. */
import { ItemId } from '../protocol/enums.ts'

export type ItemCategory = 'none' | 'tool' | 'weapon' | 'plan' | 'ammo' | 'medical' | 'resource'

export interface ItemDef {
  id: ItemId
  category: ItemCategory
  /** Cuántos entran en una casilla. Los de 1 nunca se apilan. */
  maxStack: number
}

const def = (id: ItemId, category: ItemCategory, maxStack: number): ItemDef => ({ id, category, maxStack })

export const ITEMS: Readonly<Record<ItemId, Readonly<ItemDef>>> = {
  [ItemId.None]: def(ItemId.None, 'none', 0),
  [ItemId.Rock]: def(ItemId.Rock, 'tool', 1),
  [ItemId.StoneHatchet]: def(ItemId.StoneHatchet, 'tool', 1),
  [ItemId.BuildingPlan]: def(ItemId.BuildingPlan, 'plan', 1),
  [ItemId.Bow]: def(ItemId.Bow, 'weapon', 1),
  [ItemId.Pistol9mm]: def(ItemId.Pistol9mm, 'weapon', 1),
  [ItemId.Arrow]: def(ItemId.Arrow, 'ammo', 64),
  [ItemId.Ammo9mm]: def(ItemId.Ammo9mm, 'ammo', 128),
  [ItemId.Bandage]: def(ItemId.Bandage, 'medical', 5),
  [ItemId.Wood]: def(ItemId.Wood, 'resource', 1000),
  [ItemId.Stone]: def(ItemId.Stone, 'resource', 1000),
  [ItemId.MetalOre]: def(ItemId.MetalOre, 'resource', 1000),
  [ItemId.Sulfur]: def(ItemId.Sulfur, 'resource', 1000),
  [ItemId.Cloth]: def(ItemId.Cloth, 'resource', 1000),
}

/** Lo que cura una venda y lo que tarda en ponerse. */
export const BANDAGE_HEAL = 20
export const BANDAGE_USE_MS = 2000

/** Distancia máxima para juntar una bolsa o usar algo del suelo. */
export const INTERACT_RANGE = 3

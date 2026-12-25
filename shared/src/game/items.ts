/** Objetos. Los nombres visibles van en `client/src/textos.ts`, por `ItemId`. */
import { ItemId, PieceKind } from '../protocol/enums.ts'

export type ItemCategory =
  | 'none' | 'tool' | 'weapon' | 'plan' | 'ammo' | 'medical' | 'resource' | 'placeable' | 'lock'

/** Unidades de un objeto: lo que cuesta algo o lo que pide una receta. */
export interface Cost {
  item: ItemId
  count: number
}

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
  [ItemId.Hammer]: def(ItemId.Hammer, 'tool', 1),
  [ItemId.StonePickaxe]: def(ItemId.StonePickaxe, 'tool', 1),
  [ItemId.MetalHatchet]: def(ItemId.MetalHatchet, 'tool', 1),
  [ItemId.MetalPickaxe]: def(ItemId.MetalPickaxe, 'tool', 1),
  [ItemId.Torch]: def(ItemId.Torch, 'tool', 1),
  [ItemId.Spear]: def(ItemId.Spear, 'weapon', 1),
  [ItemId.Machete]: def(ItemId.Machete, 'weapon', 1),
  [ItemId.Crossbow]: def(ItemId.Crossbow, 'weapon', 1),
  [ItemId.PipePistol]: def(ItemId.PipePistol, 'weapon', 1),
  [ItemId.Shotgun]: def(ItemId.Shotgun, 'weapon', 1),
  [ItemId.Smg]: def(ItemId.Smg, 'weapon', 1),
  [ItemId.BoltRifle]: def(ItemId.BoltRifle, 'weapon', 1),
  [ItemId.Shell]: def(ItemId.Shell, 'ammo', 64),
  [ItemId.Ammo762]: def(ItemId.Ammo762, 'ammo', 128),
  [ItemId.Syringe]: def(ItemId.Syringe, 'medical', 2),
  [ItemId.Medkit]: def(ItemId.Medkit, 'medical', 1),
  [ItemId.Scrap]: def(ItemId.Scrap, 'resource', 1000),
  [ItemId.Metal]: def(ItemId.Metal, 'resource', 1000),
  [ItemId.SulfurPowder]: def(ItemId.SulfurPowder, 'resource', 1000),
  [ItemId.Charcoal]: def(ItemId.Charcoal, 'resource', 1000),
  [ItemId.Gunpowder]: def(ItemId.Gunpowder, 'resource', 1000),
  [ItemId.SmallBox]: def(ItemId.SmallBox, 'placeable', 1),
  [ItemId.LargeBox]: def(ItemId.LargeBox, 'placeable', 1),
  [ItemId.SleepingBag]: def(ItemId.SleepingBag, 'placeable', 1),
  [ItemId.ToolCupboard]: def(ItemId.ToolCupboard, 'placeable', 1),
  [ItemId.CodeLock]: def(ItemId.CodeLock, 'lock', 5),
  [ItemId.Campfire]: def(ItemId.Campfire, 'placeable', 1),
  [ItemId.Furnace]: def(ItemId.Furnace, 'placeable', 1),
  [ItemId.Workbench1]: def(ItemId.Workbench1, 'placeable', 1),
  [ItemId.Workbench2]: def(ItemId.Workbench2, 'placeable', 1),
  [ItemId.Workbench3]: def(ItemId.Workbench3, 'placeable', 1),
  [ItemId.Lantern]: def(ItemId.Lantern, 'placeable', 5),
  [ItemId.HomemadeBomb]: def(ItemId.HomemadeBomb, 'placeable', 5),
  [ItemId.ExplosiveCharge]: def(ItemId.ExplosiveCharge, 'placeable', 5),
}

/** Qué pieza pone cada objeto que se coloca. Se pone con el objeto en la mano y cuesta ese objeto. */
export const PLACES: Readonly<Partial<Record<ItemId, PieceKind>>> = {
  [ItemId.SmallBox]: PieceKind.SmallBox,
  [ItemId.LargeBox]: PieceKind.LargeBox,
  [ItemId.SleepingBag]: PieceKind.SleepingBag,
  [ItemId.ToolCupboard]: PieceKind.ToolCupboard,
  [ItemId.Campfire]: PieceKind.Campfire,
  [ItemId.Furnace]: PieceKind.Furnace,
  [ItemId.Workbench1]: PieceKind.Workbench1,
  [ItemId.Workbench2]: PieceKind.Workbench2,
  [ItemId.Workbench3]: PieceKind.Workbench3,
  [ItemId.Lantern]: PieceKind.Lantern,
  [ItemId.HomemadeBomb]: PieceKind.HomemadeBomb,
  [ItemId.ExplosiveCharge]: PieceKind.ExplosiveCharge,
}

/** Lo que tarda en ponerse una venda. */
export const BANDAGE_USE_MS = 2000

export interface HealDef {
  /** Vida que devuelve al terminar. */
  hp: number
  useMs: number
}

/** Con qué se cura. Se gasta recién al terminar. */
export const HEALS: Readonly<Partial<Record<ItemId, Readonly<HealDef>>>> = {
  [ItemId.Bandage]: { hp: 20, useMs: BANDAGE_USE_MS },
  [ItemId.Syringe]: { hp: 40, useMs: 1000 },
  [ItemId.Medkit]: { hp: 100, useMs: 4000 },
}

export function healOf(item: ItemId): Readonly<HealDef> | null {
  return HEALS[item] ?? null
}

/** Distancia máxima para juntar una bolsa o usar algo del suelo. */
export const INTERACT_RANGE = 3

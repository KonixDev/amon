/** Qué se fabrica, con qué y dónde. Acá solo la tabla: la cola y el aprendizaje son otras reglas. */
import { ItemId } from '../protocol/enums.ts'
import type { Cost } from './items.ts'

/** Nivel de mesa de trabajo; 0 = se fabrica en cualquier lado. */
export type WorkbenchLevel = 0 | 1 | 2 | 3

export interface Recipe {
  item: ItemId
  /** Unidades que salen por cada una que se pide. */
  yields: number
  cost: readonly Cost[]
  /** Lo que tarda cada una. */
  craftMs: number
  workbench: WorkbenchLevel
  /** Chatarra para aprenderla; 0 = se sabe de fábrica. */
  learnCost: number
}

function recipe(
  item: ItemId, yields: number, cost: readonly (readonly [item: ItemId, count: number])[],
  seconds: number, workbench: WorkbenchLevel, learnCost: number,
): Recipe {
  return { item, yields, cost: cost.map(([of, count]) => ({ item: of, count })), craftMs: seconds * 1000, workbench, learnCost }
}

/** Lo que no está no se fabrica: se junta, sale del horno o se encuentra. */
export const RECIPES: Readonly<Partial<Record<ItemId, Readonly<Recipe>>>> = {
  [ItemId.BuildingPlan]: recipe(ItemId.BuildingPlan, 1, [[ItemId.Wood, 20]], 3, 0, 0),
  [ItemId.Hammer]: recipe(ItemId.Hammer, 1, [[ItemId.Wood, 60]], 5, 0, 0),
  [ItemId.StoneHatchet]: recipe(ItemId.StoneHatchet, 1, [[ItemId.Wood, 100], [ItemId.Stone, 50]], 10, 0, 0),
  [ItemId.StonePickaxe]: recipe(ItemId.StonePickaxe, 1, [[ItemId.Wood, 100], [ItemId.Stone, 50]], 10, 0, 0),
  [ItemId.Torch]: recipe(ItemId.Torch, 1, [[ItemId.Wood, 30], [ItemId.Cloth, 1]], 3, 0, 0),
  [ItemId.Spear]: recipe(ItemId.Spear, 1, [[ItemId.Wood, 200]], 10, 0, 0),
  [ItemId.Bow]: recipe(ItemId.Bow, 1, [[ItemId.Wood, 200], [ItemId.Cloth, 30]], 15, 0, 0),
  [ItemId.Arrow]: recipe(ItemId.Arrow, 2, [[ItemId.Wood, 25], [ItemId.Stone, 10]], 3, 0, 0),
  [ItemId.Bandage]: recipe(ItemId.Bandage, 1, [[ItemId.Cloth, 5]], 4, 0, 0),
  [ItemId.Campfire]: recipe(ItemId.Campfire, 1, [[ItemId.Wood, 100]], 5, 0, 0),
  [ItemId.SmallBox]: recipe(ItemId.SmallBox, 1, [[ItemId.Wood, 120]], 5, 0, 0),
  [ItemId.SleepingBag]: recipe(ItemId.SleepingBag, 1, [[ItemId.Cloth, 30]], 8, 0, 0),
  [ItemId.ToolCupboard]: recipe(ItemId.ToolCupboard, 1, [[ItemId.Wood, 400]], 10, 0, 0),
  [ItemId.Furnace]: recipe(ItemId.Furnace, 1, [[ItemId.Stone, 200], [ItemId.Wood, 100]], 15, 0, 0),
  [ItemId.Workbench1]: recipe(ItemId.Workbench1, 1, [[ItemId.Wood, 300], [ItemId.Scrap, 60]], 20, 0, 0),
  [ItemId.CodeLock]: recipe(ItemId.CodeLock, 1, [[ItemId.Metal, 60]], 10, 1, 20),
  [ItemId.Lantern]: recipe(ItemId.Lantern, 1, [[ItemId.Metal, 40]], 8, 1, 0),
  [ItemId.LargeBox]: recipe(ItemId.LargeBox, 1, [[ItemId.Wood, 250], [ItemId.Metal, 50]], 8, 1, 20),
  [ItemId.MetalHatchet]: recipe(ItemId.MetalHatchet, 1, [[ItemId.Wood, 100], [ItemId.Metal, 75]], 15, 1, 40),
  [ItemId.MetalPickaxe]: recipe(ItemId.MetalPickaxe, 1, [[ItemId.Wood, 100], [ItemId.Metal, 100]], 15, 1, 40),
  [ItemId.Machete]: recipe(ItemId.Machete, 1, [[ItemId.Metal, 90]], 12, 1, 30),
  [ItemId.Gunpowder]: recipe(ItemId.Gunpowder, 10, [[ItemId.Charcoal, 20], [ItemId.SulfurPowder, 20]], 4, 1, 0),
  [ItemId.PipePistol]: recipe(ItemId.PipePistol, 1, [[ItemId.Metal, 60], [ItemId.Wood, 40]], 15, 1, 30),
  [ItemId.Shell]: recipe(ItemId.Shell, 2, [[ItemId.Metal, 10], [ItemId.Gunpowder, 5]], 3, 1, 0),
  [ItemId.Crossbow]: recipe(ItemId.Crossbow, 1, [[ItemId.Wood, 200], [ItemId.Metal, 75], [ItemId.Cloth, 20]], 15, 1, 50),
  [ItemId.Syringe]: recipe(ItemId.Syringe, 1, [[ItemId.Cloth, 15], [ItemId.Metal, 10], [ItemId.Scrap, 10]], 8, 1, 60),
  [ItemId.Workbench2]: recipe(ItemId.Workbench2, 1, [[ItemId.Wood, 400], [ItemId.Metal, 200], [ItemId.Scrap, 200]], 30, 1, 0),
  [ItemId.Pistol9mm]: recipe(ItemId.Pistol9mm, 1, [[ItemId.Metal, 180], [ItemId.Scrap, 30]], 25, 2, 100),
  [ItemId.Ammo9mm]: recipe(ItemId.Ammo9mm, 4, [[ItemId.Metal, 10], [ItemId.Gunpowder, 5]], 3, 1, 40),
  [ItemId.Shotgun]: recipe(ItemId.Shotgun, 1, [[ItemId.Metal, 150], [ItemId.Wood, 100], [ItemId.Scrap, 30]], 25, 2, 100),
  [ItemId.HomemadeBomb]: recipe(ItemId.HomemadeBomb, 1, [[ItemId.Gunpowder, 60], [ItemId.Metal, 40], [ItemId.Cloth, 10]], 15, 2, 100),
  [ItemId.Medkit]: recipe(ItemId.Medkit, 1, [[ItemId.Cloth, 20], [ItemId.Syringe, 2], [ItemId.Scrap, 20]], 12, 2, 80),
  [ItemId.Ammo762]: recipe(ItemId.Ammo762, 3, [[ItemId.Metal, 15], [ItemId.Gunpowder, 8]], 4, 2, 80),
  [ItemId.Workbench3]: recipe(ItemId.Workbench3, 1, [[ItemId.Metal, 500], [ItemId.Scrap, 500]], 40, 2, 0),
  [ItemId.Smg]: recipe(ItemId.Smg, 1, [[ItemId.Metal, 300], [ItemId.Scrap, 80]], 30, 3, 200),
  [ItemId.BoltRifle]: recipe(ItemId.BoltRifle, 1, [[ItemId.Metal, 350], [ItemId.Wood, 100], [ItemId.Scrap, 100]], 30, 3, 250),
  [ItemId.ExplosiveCharge]: recipe(ItemId.ExplosiveCharge, 1, [[ItemId.Gunpowder, 200], [ItemId.Metal, 100], [ItemId.Scrap, 50]], 30, 3, 300),
}

export function recipeOf(item: ItemId): Readonly<Recipe> | null {
  return RECIPES[item] ?? null
}

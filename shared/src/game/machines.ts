/**
 * Fogata, horno y reciclador. Se llaman una vez por segundo (`MACHINE_STEP_MS`) mientras están encendidos.
 * `elapsedMs` es lo que llevan encendidos contando este segundo: con eso alcanza para saber si toca
 * quemar o reciclar, sin guardar nada más. Cada tanda sale entera o no sale: si algo no entra, se apaga.
 */
import { ItemId, PieceKind } from '../protocol/enums.ts'
import { RECYCLER_INPUTS } from './containers.ts'
import { addItem, countItem, takeFromSlot, takeItem } from './inventory.ts'
import type { Inventory } from './inventory.ts'
import { ITEMS } from './items.ts'
import type { Cost } from './items.ts'
import { recipeOf } from './recipes.ts'
import type { WorkbenchLevel } from './recipes.ts'
import { rangedOf } from './weapons.ts'

export const MACHINE_STEP_MS = 1000
/** Cada cuánto se quema una madera y se funde una unidad de cada pila de mineral. */
export const BURN_MS = 2000
/** Cada cuánto el reciclador toma una unidad. */
export const RECYCLE_MS = 5000
/** Carbón cada diez maderas. */
const CHARCOAL_PER_TEN = 7

const SMELTS: Readonly<Partial<Record<ItemId, ItemId>>> = {
  [ItemId.MetalOre]: ItemId.Metal,
  [ItemId.Sulfur]: ItemId.SulfurPowder,
}
/** Chatarra de más por reciclar algo, según el nivel de mesa de su receta. */
const RECYCLE_SCRAP: Readonly<Record<WorkbenchLevel, number>> = { 0: 0, 1: 3, 2: 8, 3: 20 }

export interface MachineResult {
  slots: Inventory
  on: boolean
}

/** Cuántas tandas de `every` ms hay hasta ahora, si justo se completó una en este segundo; si no, 0. */
function beat(elapsedMs: number, every: number): number {
  const done = Math.floor(elapsedMs / every)
  return done > Math.floor((elapsedMs - MACHINE_STEP_MS) / every) ? done : 0
}

/** Un segundo de fogata u horno. */
export function stepOven(piece: PieceKind, slots: Inventory, on: boolean, elapsedMs: number): MachineResult {
  if (!on || countItem(slots, ItemId.Wood) === 0) return { slots, on: false }
  const burned = beat(elapsedMs, BURN_MS)
  if (burned === 0) return { slots, on }
  const off: MachineResult = { slots, on: false }
  let next = takeItem(slots, ItemId.Wood, 1)
  if (!next) return off
  const charcoal = Math.floor((burned * CHARCOAL_PER_TEN) / 10) - Math.floor(((burned - 1) * CHARCOAL_PER_TEN) / 10)
  if (charcoal > 0) {
    const { inventory, added } = addItem(next, ItemId.Charcoal, charcoal)
    if (added < charcoal) return off
    next = inventory
  }
  if (piece === PieceKind.Furnace) {
    for (let i = 0; i < slots.length; i++) {
      const product = SMELTS[slots[i].item]
      if (product === undefined) continue
      const rest = takeFromSlot(next, i, 1)
      const result = rest && addItem(rest, product, 1)
      if (!result || result.added === 0) return off
      next = result.inventory
    }
  }
  return { slots: next, on: countItem(next, ItemId.Wood) > 0 }
}

/**
 * Lo que devuelve reciclar una unidad: la mitad de su costo más chatarra según el nivel, todo dividido por lo
 * que rinde la receta y hacia abajo. `null` si no se recicla (recursos y lo que no tiene receta).
 */
export function recycle(item: ItemId): Cost[] | null {
  const recipe = recipeOf(item)
  if (!recipe || ITEMS[item].category === 'resource') return null
  const totals = new Map<ItemId, number>()
  for (const cost of recipe.cost) totals.set(cost.item, Math.floor(cost.count / (2 * recipe.yields)))
  const scrap = Math.floor(RECYCLE_SCRAP[recipe.workbench] / recipe.yields)
  totals.set(ItemId.Scrap, (totals.get(ItemId.Scrap) ?? 0) + scrap)
  return Array.from(totals, ([of, count]) => ({ item: of, count })).filter(({ count }) => count > 0)
}

/** Un segundo de reciclador. Las balas cargadas de un arma también salen. Sin nada para reciclar se apaga. */
export function stepRecycler(slots: Inventory, on: boolean, elapsedMs: number): MachineResult {
  const off: MachineResult = { slots, on: false }
  if (!on) return off
  const index = slots.findIndex((slot, i) => i < RECYCLER_INPUTS && recycle(slot.item) !== null)
  if (index < 0) return off
  if (beat(elapsedMs, RECYCLE_MS) === 0) return { slots, on }
  const { item, extra } = slots[index]
  let next = takeFromSlot(slots, index, 1)
  const output = recycle(item) ?? []
  const ammo = rangedOf(item)?.ammo
  if (ammo !== undefined && extra > 0) output.push({ item: ammo, count: extra })
  for (const { item: of, count } of output) {
    const result = next && addItem(next, of, count, 0, RECYCLER_INPUTS)
    if (!result || result.added < count) return off
    next = result.inventory
  }
  return next ? { slots: next, on } : off
}

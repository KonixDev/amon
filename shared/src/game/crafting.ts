/**
 * Cola de fabricación y aprendizaje. Funciones puras: se paga al encolar, así que lo que está en la cola
 * es del jugador y siempre se puede devolver. Dónde va lo terminado o lo devuelto lo decide quien llama.
 */
import { ActionCode, ItemId, PieceKind } from '../protocol/enums.ts'
import { MAX_CRAFT_COUNT, MAX_CRAFT_JOBS } from '../protocol/messages.ts'
import { takeItem } from './inventory.ts'
import type { Inventory } from './inventory.ts'
import type { Cost } from './items.ts'
import { RECIPES, recipeOf } from './recipes.ts'
import type { WorkbenchLevel } from './recipes.ts'

/** Distancia máxima a la mesa para encolar o aprender (y sin pared en el medio). */
export const WORKBENCH_RANGE = 4

export interface CraftJob {
  readonly item: ItemId
  /** Las que faltan, contando la que está en curso. */
  readonly count: number
  /** Lo que le falta a la que está en curso. Solo corre la primera de la cola. */
  readonly leftMs: number
}
export type CraftQueue = readonly CraftJob[]

/** Nivel de una mesa de trabajo; 0 = la pieza no es una mesa. */
export function workbenchLevelOf(piece: PieceKind): WorkbenchLevel {
  switch (piece) {
    case PieceKind.Workbench1: return 1
    case PieceKind.Workbench2: return 2
    case PieceKind.Workbench3: return 3
    default: return 0
  }
}

/** ¿Lo sabe hacer? `learned` son los aprendidos, sin los de fábrica. */
export function knowsRecipe(learned: readonly ItemId[], item: ItemId): boolean {
  const recipe = recipeOf(item)
  return recipe !== null && (recipe.learnCost === 0 || learned.includes(item))
}

/** Lo que cuestan `count` tandas de una receta. */
function costOf(item: ItemId, count: number): Cost[] {
  return (RECIPES[item]?.cost ?? []).map((cost) => ({ item: cost.item, count: cost.count * count }))
}

function pay(inventory: Inventory, cost: readonly Cost[]): Inventory | null {
  let paid: Inventory | null = inventory
  for (const { item, count } of cost) paid = paid && takeItem(paid, item, count)
  return paid
}

/** Lo que pide `Craft`. `workbench` es el nivel de la mejor mesa al alcance. Si no es `Ok`, no cambia nada. */
export function enqueue(
  queue: CraftQueue, inventory: Inventory, learned: readonly ItemId[], item: ItemId, count: number, workbench: number,
): { queue: CraftQueue; inventory: Inventory; code: ActionCode } {
  const fail = (code: ActionCode) => ({ queue, inventory, code })
  const recipe = recipeOf(item)
  if (!recipe || !Number.isInteger(count) || count < 1 || count > MAX_CRAFT_COUNT) return fail(ActionCode.Invalid)
  if (!knowsRecipe(learned, item)) return fail(ActionCode.NotLearned)
  if (workbench < recipe.workbench) return fail(ActionCode.NeedsWorkbench)
  if (queue.length >= MAX_CRAFT_JOBS) return fail(ActionCode.QueueFull)
  const paid = pay(inventory, costOf(item, count))
  if (!paid) return fail(ActionCode.NoResources)
  return { queue: [...queue, { item, count, leftMs: recipe.craftMs }], inventory: paid, code: ActionCode.Ok }
}

/** Corre la cola `elapsedMs`. `made` es lo que salió; el tiempo que sobra pasa a la siguiente. */
export function stepCraft(queue: CraftQueue, elapsedMs: number): { queue: CraftQueue; made: Cost[] } {
  const made: Cost[] = []
  if (queue.length === 0 || !(elapsedMs > 0)) return { queue, made }
  const jobs = queue.slice()
  let time = elapsedMs
  while (jobs.length > 0) {
    const { item, count, leftMs } = jobs[0]
    if (time < leftMs) {
      jobs[0] = { item, count, leftMs: leftMs - time }
      break
    }
    time -= leftMs
    const recipe = recipeOf(item)
    const last = made.at(-1)
    if (last?.item === item) last.count += recipe?.yields ?? 0
    else made.push({ item, count: recipe?.yields ?? 0 })
    if (count > 1) jobs[0] = { item, count: count - 1, leftMs: recipe?.craftMs ?? 0 }
    else jobs.shift()
  }
  return { queue: jobs, made }
}

/** Saca un trabajo: `refund` es el costo de todo lo que no llegó a salir. `null` si no existe. */
export function cancel(queue: CraftQueue, index: number): { queue: CraftQueue; refund: Cost[] } | null {
  if (!Number.isInteger(index) || index < 0 || index >= queue.length) return null
  const { item, count } = queue[index]
  return { queue: queue.filter((_, i) => i !== index), refund: costOf(item, count) }
}

/** Al morir o irse: lo que devuelve la cola entera, sumado por objeto. */
export function cancelAll(queue: CraftQueue): Cost[] {
  const totals = new Map<ItemId, number>()
  for (const job of queue) {
    for (const { item, count } of costOf(job.item, job.count)) totals.set(item, (totals.get(item) ?? 0) + count)
  }
  return Array.from(totals, ([item, count]) => ({ item, count }))
}

/** Lo que pide `Learn`: gasta la chatarra. Si no es `Ok`, no cambia nada. */
export function learn(
  learned: readonly ItemId[], inventory: Inventory, item: ItemId, workbench: number,
): { learned: readonly ItemId[]; inventory: Inventory; code: ActionCode } {
  const recipe = recipeOf(item)
  if (!recipe || knowsRecipe(learned, item)) return { learned, inventory, code: ActionCode.Invalid }
  if (workbench < recipe.workbench) return { learned, inventory, code: ActionCode.NeedsWorkbench }
  const paid = takeItem(inventory, ItemId.Scrap, recipe.learnCost)
  if (!paid) return { learned, inventory, code: ActionCode.NoResources }
  return { learned: [...learned, item], inventory: paid, code: ActionCode.Ok }
}

import { describe, expect, test } from 'bun:test'
import { ActionCode, ItemId, MAX_CRAFT_JOBS, PieceKind } from '../src/protocol/index.ts'
import {
  HEALS, ITEMS, MAX_HP, addAll, addItem, cancel, cancelAll, countItem, createInventory, enqueue, healOf, knowsRecipe, learn, stepCraft,
  workbenchLevelOf,
} from '../src/game/index.ts'
import type { Cost, CraftQueue, Inventory } from '../src/game/index.ts'

const bag = (...items: [ItemId, number][]): Inventory =>
  addAll(createInventory(), items.map(([item, count]) => ({ item, count }))).inventory
const queueOf = (inventory: Inventory, ...wanted: [ItemId, number][]): { queue: CraftQueue; inventory: Inventory } => {
  let state: { queue: CraftQueue; inventory: Inventory } = { queue: [], inventory }
  for (const [item, count] of wanted) {
    const next = enqueue(state.queue, state.inventory, [], item, count, 3)
    expect(next.code).toBe(ActionCode.Ok)
    state = next
  }
  return state
}

describe('encolar', () => {
  test('cobra todo junto al encolar y arranca con el tiempo entero', () => {
    const r = enqueue([], bag([ItemId.Wood, 100], [ItemId.Stone, 50]), [], ItemId.Arrow, 3, 0)
    expect(r.code).toBe(ActionCode.Ok)
    expect(r.queue).toEqual([{ item: ItemId.Arrow, count: 3, leftMs: 3000 }])
    expect([countItem(r.inventory, ItemId.Wood), countItem(r.inventory, ItemId.Stone)]).toEqual([25, 20])
  })

  test('sin poder, no cambia nada y dice por qué', () => {
    const rich = bag([ItemId.Wood, 5000], [ItemId.Metal, 5000], [ItemId.Scrap, 1000])
    const eight = queueOf(rich, ...Array.from({ length: MAX_CRAFT_JOBS }, (): [ItemId, number] => [ItemId.Hammer, 1]))
    for (const [queue, inventory, item, count, bench, code] of [
      [[], rich, ItemId.Metal, 1, 3, ActionCode.Invalid],
      [[], rich, ItemId.None, 1, 3, ActionCode.Invalid],
      [[], rich, ItemId.Hammer, 0, 3, ActionCode.Invalid],
      [[], rich, ItemId.Hammer, 21, 3, ActionCode.Invalid],
      [[], rich, ItemId.Hammer, 1.5, 3, ActionCode.Invalid],
      [[], rich, ItemId.Machete, 1, 3, ActionCode.NotLearned],
      [[], rich, ItemId.Lantern, 1, 0, ActionCode.NeedsWorkbench],
      [[], rich, ItemId.Workbench3, 1, 1, ActionCode.NeedsWorkbench],
      [eight.queue, eight.inventory, ItemId.Hammer, 1, 0, ActionCode.QueueFull],
      // Alcanza la madera pero no la tela: tampoco se lleva la madera.
      [[], rich, ItemId.Torch, 1, 0, ActionCode.NoResources],
    ] as const) {
      const r = enqueue(queue, inventory, [], item, count, bench)
      expect(r.code).toBe(code)
      expect(r.queue).toBe(queue)
      expect(r.inventory).toBe(inventory)
    }
  })
})

describe('correr la cola', () => {
  test('solo corre la primera, entrega lo que rinde y el tiempo que sobra pasa a la siguiente', () => {
    const { queue } = queueOf(bag([ItemId.Wood, 1000], [ItemId.Stone, 100]), [ItemId.Arrow, 2], [ItemId.Hammer, 1])
    const a = stepCraft(queue, 2999)
    expect(a.made).toEqual([])
    expect(a.queue).toEqual([{ item: ItemId.Arrow, count: 2, leftMs: 1 }, { item: ItemId.Hammer, count: 1, leftMs: 5000 }])
    const b = stepCraft(a.queue, 1)
    expect(b.made).toEqual([{ item: ItemId.Arrow, count: 2 }])
    const c = stepCraft(b.queue, 4000)
    expect(c.made).toEqual([{ item: ItemId.Arrow, count: 2 }])
    expect(c.queue).toEqual([{ item: ItemId.Hammer, count: 1, leftMs: 4000 }])
    expect(stepCraft(c.queue, 60_000)).toEqual({ queue: [], made: [{ item: ItemId.Hammer, count: 1 }] })
    // De una sola vez da lo mismo que de a pasos.
    expect(stepCraft(queue, 11_000)).toEqual({ queue: [], made: [{ item: ItemId.Arrow, count: 4 }, { item: ItemId.Hammer, count: 1 }] })
  })

  test('cancelar devuelve lo que falta, también la que está a medio hacer', () => {
    const { queue } = queueOf(bag([ItemId.Wood, 1000], [ItemId.Stone, 100]), [ItemId.Arrow, 3], [ItemId.Hammer, 2])
    const stepped = stepCraft(queue, 4000).queue
    const r = cancel(stepped, 0)
    expect(r?.refund).toEqual([{ item: ItemId.Wood, count: 50 }, { item: ItemId.Stone, count: 20 }])
    // La siguiente arranca de cero: no hereda el tiempo.
    expect(r?.queue).toEqual([{ item: ItemId.Hammer, count: 2, leftMs: 5000 }])
    for (const index of [-1, 2, 0.5, NaN]) expect(cancel(stepped, index)).toBeNull()
    expect(cancelAll(stepped)).toEqual([{ item: ItemId.Wood, count: 170 }, { item: ItemId.Stone, count: 20 }])
    expect(cancelAll([])).toEqual([])
  })

  test('lo devuelto que no entra se informa', () => {
    const full = bag([ItemId.Bandage, 145], [ItemId.Wood, 900])
    expect(addAll(full, [{ item: ItemId.Wood, count: 170 }, { item: ItemId.Stone, count: 20 }]).rest)
      .toEqual([{ item: ItemId.Wood, count: 70 }, { item: ItemId.Stone, count: 20 }])
  })
})

test('aprender: pide la mesa, gasta la chatarra y no se paga dos veces', () => {
  const rich = bag([ItemId.Scrap, 100])
  expect(learn([], rich, ItemId.Machete, 0)).toEqual({ learned: [], inventory: rich, code: ActionCode.NeedsWorkbench })
  expect(learn([], bag([ItemId.Scrap, 29]), ItemId.Machete, 1).code).toBe(ActionCode.NoResources)
  // De fábrica o sin receta no hay nada que aprender.
  expect(learn([], rich, ItemId.Hammer, 3).code).toBe(ActionCode.Invalid)
  expect(learn([], rich, ItemId.Metal, 3).code).toBe(ActionCode.Invalid)
  const done = learn([], rich, ItemId.Machete, 2)
  expect(done.code).toBe(ActionCode.Ok)
  expect(done.learned).toEqual([ItemId.Machete])
  expect(countItem(done.inventory, ItemId.Scrap)).toBe(70)
  expect(knowsRecipe(done.learned, ItemId.Machete)).toBe(true)
  expect(learn(done.learned, done.inventory, ItemId.Machete, 2)).toEqual({ ...done, code: ActionCode.Invalid })
})

test('mesas y curaciones del contrato', () => {
  expect([PieceKind.Workbench1, PieceKind.Workbench2, PieceKind.Workbench3, PieceKind.Furnace].map(workbenchLevelOf)).toEqual([1, 2, 3, 0])
  expect(Object.values(ItemId).filter((item) => healOf(item) !== null)).toEqual(
    Object.values(ItemId).filter((item) => ITEMS[item].category === 'medical'))
  expect(HEALS).toEqual({
    [ItemId.Bandage]: { hp: 20, useMs: 2000 }, [ItemId.Syringe]: { hp: 40, useMs: 1000 }, [ItemId.Medkit]: { hp: MAX_HP, useMs: 4000 },
  })
})

test('lo que se fabrica con un inventario casi lleno no se pierde', () => {
  const { queue, inventory } = queueOf(addItem(bag([ItemId.Wood, 25], [ItemId.Stone, 10]), ItemId.Rock, 28).inventory, [ItemId.Arrow, 1])
  const made: Cost[] = stepCraft(queue, 3000).made
  const { inventory: after, rest } = addAll(inventory, made)
  expect(countItem(after, ItemId.Arrow)).toBe(2)
  expect(rest).toEqual([])
})

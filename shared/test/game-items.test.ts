import { expect, test } from 'bun:test'
import { ItemId, PieceKind } from '../src/protocol/index.ts'
import { ITEMS, PIECES, PLACES, RECIPES, recipeOf } from '../src/game/index.ts'

const items = Object.values(ItemId)

test('cada objeto está en la tabla con su número', () => {
  for (const item of items) expect(ITEMS[item].id).toBe(item)
  const stacks = (category: string) => items.filter((i) => ITEMS[i].category === category && ITEMS[i].maxStack !== 1).map((i) => [i, ITEMS[i].maxStack])
  expect(stacks('tool')).toEqual([])
  expect(stacks('weapon')).toEqual([])
  expect(stacks('ammo')).toEqual([[ItemId.Arrow, 64], [ItemId.Ammo9mm, 128], [ItemId.Shell, 64], [ItemId.Ammo762, 128]])
  expect(stacks('medical')).toEqual([[ItemId.Bandage, 5], [ItemId.Syringe, 2]])
  expect(stacks('placeable')).toEqual([[ItemId.Lantern, 5], [ItemId.HomemadeBomb, 5], [ItemId.ExplosiveCharge, 5]])
  expect(stacks('lock')).toEqual([[ItemId.CodeLock, 5]])
  expect(stacks('resource').every(([, stack]) => stack === 1000)).toBe(true)
})

test('cada colocable pone una pieza distinta y cuesta el objeto', () => {
  const placed = items.filter((i) => ITEMS[i].category === 'placeable')
  expect(Object.keys(PLACES).map(Number)).toEqual(placed)
  const pieces = placed.map((item) => PLACES[item]!)
  expect(pieces.toSorted((a, b) => a - b)).toEqual(Object.values(PieceKind).filter((p) => PIECES[p].group === 'placeable'))
  for (const item of placed) expect(Object.values(PIECES[PLACES[item]!].cost)).toEqual([[{ item, count: 1 }]])
})

test('recetas: las 37 del contrato, con costos que se pueden juntar', () => {
  const recipes = items.flatMap((i) => recipeOf(i) ?? [])
  expect(recipes).toHaveLength(37)
  for (const [key, recipe] of Object.entries(RECIPES)) {
    expect(recipe.item).toBe(Number(key) as ItemId)
    expect(recipe.cost.length).toBeGreaterThan(0)
    for (const { item, count } of recipe.cost) {
      expect(count).toBeGreaterThan(0)
      expect(count).toBeLessThanOrEqual(1000)
      // Ninguna receta se pide a sí misma, ni directo ni por un ingrediente.
      expect(item).not.toBe(recipe.item)
      expect(recipeOf(item)?.cost.some((c) => c.item === recipe.item) ?? false).toBe(false)
    }
    // De fábrica: todo lo que no pide mesa y las mesas.
    if (recipe.workbench === 0) expect(recipe.learnCost).toBe(0)
  }
  for (const raw of [ItemId.None, ItemId.Wood, ItemId.Metal, ItemId.SulfurPowder, ItemId.Charcoal, ItemId.Scrap]) expect(recipeOf(raw)).toBeNull()
  expect(recipeOf(ItemId.Crossbow)).toEqual({
    item: ItemId.Crossbow, yields: 1, craftMs: 15_000, workbench: 1, learnCost: 50,
    cost: [{ item: ItemId.Wood, count: 200 }, { item: ItemId.Metal, count: 75 }, { item: ItemId.Cloth, count: 20 }],
  })
  expect([1, 2, 3].map((n) => recipeOf(ItemId[`Workbench${n}` as 'Workbench1'])?.workbench)).toEqual([0, 1, 2])
})

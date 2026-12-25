/** Lo que la pantalla de fabricación necesita saber. Las reglas son las de `@amon/shared/game`: acá solo se consultan. */
import {
  EXPLOSIVES, ITEMS, PIECES, PLACES, RECIPES, WORKBENCH_RANGE, countItem, distanceToPiece, enqueue, learn, recipeOf, workbenchLevelOf,
} from '@amon/shared/game'
import type { Inventory, Recipe, WorkbenchLevel } from '@amon/shared/game'
import { ItemId, MAX_CRAFT_COUNT } from '@amon/shared/protocol'
import type { ActionCode, BuildPiece, CraftJob } from '@amon/shared/protocol'
import { createRay, createRayHit, raycastWorld, resetHit, setRayBetween } from '@amon/shared/sim'
import type { CollisionWorld } from '@amon/shared/sim'

export type RecipeGroup = 'tools' | 'weapons' | 'ammo' | 'medical' | 'base'
export const RECIPE_GROUPS: readonly RecipeGroup[] = ['tools', 'weapons', 'ammo', 'medical', 'base']

export const ALL_RECIPES: readonly Readonly<Recipe>[] = Object.values(ItemId).flatMap((item) => RECIPES[item] ?? [])

export function groupOf(item: ItemId): RecipeGroup {
  const piece = PLACES[item]
  if (piece !== undefined) return EXPLOSIVES[piece] ? 'weapons' : 'base'
  switch (ITEMS[item].category) {
    case 'weapon': return 'weapons'
    // La pólvora es un recurso, pero solo sirve para esto.
    case 'ammo': case 'resource': return 'ammo'
    case 'medical': return 'medical'
    case 'lock': return 'base'
    default: return 'tools'
  }
}

/** Para buscar: sin mayúsculas ni acentos. */
export const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Cuántas tandas alcanzan con lo que hay, hasta lo que acepta un pedido. */
export function maxCraft(inventory: Inventory, item: ItemId): number {
  const cost = recipeOf(item)?.cost
  if (!cost) return 0
  return Math.min(MAX_CRAFT_COUNT, ...cost.map((of) => Math.floor(countItem(inventory, of.item) / of.count)))
}

export interface CraftContext {
  inventory: Inventory
  queue: readonly CraftJob[]
  learned: readonly ItemId[]
  workbench: WorkbenchLevel
}

/** `Ok`, o por qué el servidor diría que no. */
export function craftCode({ inventory, queue, learned, workbench }: CraftContext, item: ItemId, count: number): ActionCode {
  return enqueue(queue, inventory, learned, item, count, workbench).code
}

export function learnCode({ inventory, learned, workbench }: CraftContext, item: ItemId): ActionCode {
  return learn(learned, inventory, item, workbench).code
}

/** Cada material de `count` tandas: lo que pide, lo que hay y lo que falta. */
export function materialsFor(inventory: Inventory, item: ItemId, count: number): { item: ItemId; need: number; have: number; missing: number }[] {
  return (recipeOf(item)?.cost ?? []).map((cost) => {
    const need = cost.count * count
    const have = countItem(inventory, cost.item)
    return { item: cost.item, need, have, missing: Math.max(need - have, 0) }
  })
}

/** Lo que le falta al trabajo `index`, contando todas sus unidades. Solo corre el primero. `at` = cuándo llegó la cola. */
export function jobLeftMs(queue: readonly CraftJob[], index: number, at: number, now: number): number {
  const job = queue[index]
  if (!job) return 0
  const left = job.leftMs + (job.count - 1) * job.totalMs
  return Math.max(index === 0 ? left - (now - at) : left, 0)
}

const ray = createRay()
const hit = createRayHit()

export interface PieceFinder extends CollisionWorld {
  forEachPiece(x: number, z: number, reach: number, cb: (piece: BuildPiece) => void): void
}

/**
 * Nivel de la mejor mesa al alcance y sin otra pieza en el medio; 0 = ninguna. `eyes` es la altura de los ojos.
 * Se mide como en el servidor: a lo más cercano de la mesa, viendo su centro o su parte de arriba.
 */
export function nearbyWorkbench(world: PieceFinder, feet: { x: number; y: number; z: number }, eyes: number): WorkbenchLevel {
  let best: WorkbenchLevel = 0
  const sees = (id: number, x: number, y: number, z: number): boolean => {
    resetHit(hit)
    setRayBetween(ray, feet.x, feet.y + eyes, feet.z, x, y, z)
    raycastWorld(world, ray, hit)
    return hit.kind !== 'box' || hit.id === id
  }
  // La mesa mide 2 m: su `pos` puede quedar afuera del alcance.
  world.forEachPiece(feet.x, feet.z, WORKBENCH_RANGE + 1, (piece) => {
    const level = workbenchLevelOf(piece.piece)
    const { x, y, z } = piece.pos
    if (level <= best) return
    if (distanceToPiece(piece, feet.x, Math.max(feet.y, Math.min(feet.y + eyes, y)), feet.z) > WORKBENCH_RANGE) return
    const { centerY, hy } = PIECES[piece.piece]
    if (sees(piece.id, x, y + centerY, z) || sees(piece.id, x, y + centerY + hy, z)) best = level
  })
  return best
}

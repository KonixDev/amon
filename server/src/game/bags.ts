/** Bolsas: lo que alguien tira, lo que no le entra, lo que deja al morir y lo que había en algo que se rompió. */
import { addItem, createInventory, isEmpty } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { EntityKind } from '@amon/shared/protocol'
import type { InventorySlot } from '@amon/shared/protocol'
import { createRay, createRayHit, raycastWorld, setRayBetween } from '@amon/shared/sim'
import type { Core } from './core.ts'
import type { Bag, Player } from './entities.ts'

export const BAG_LIFE_MS = 20 * 60_000
/** Cuánto se hunde la bolsa en agua honda: se ve desde afuera y queda a 0,95 m de quien nada encima (SWIM_DEPTH = 1,25). */
const BAG_DRAFT = 0.3
/** Lo que se tira a menos de esto de otra bolsa propia va a la misma. */
const SAME_BAG_RANGE = 1.5
/** De a cuántas casillas crece una bolsa llena. */
const GROWTH = 6
/** Tope de bolsas tiradas por jugador: al pasarlo se borra la más vieja. */
export const MAX_DROPPED_BAGS = 30

interface Position { x: number; y: number; z: number }
/** `extra` = balas cargadas. */
export type Stack = Pick<InventorySlot, 'item' | 'count'> & { extra?: number }

/** Suma todo: si no entra, agranda la bolsa. */
export function pack(inventory: Inventory, stacks: Iterable<Stack>): Inventory {
  let next = inventory
  for (const { item, count, extra = 0 } of stacks) {
    let left = count
    for (;;) {
      const { inventory: filled, added } = addItem(next, item, left, extra)
      next = filled
      left -= added
      // `added` 0 con casillas nuevas: no es un objeto que se pueda guardar.
      if (left <= 0 || (added === 0 && next.at(-1)?.count === 0)) break
      next = [...next, ...createInventory(GROWTH)]
    }
  }
  return next
}

/** Donde cae algo soltado en `at`: el piso, la pieza de abajo o flotando. */
export function floorBelow(core: Core, { x, y, z }: Position): number {
  const floor = createRayHit()
  const down = createRay()
  setRayBetween(down, x, y + 0.5, z, x, y - 200, z)
  raycastWorld(core.terrain, down, floor)
  const floorY = floor.kind === 'none' ? y : floor.y
  const water = core.terrain.water(x, z)
  return water === null ? floorY : Math.max(floorY, water - BAG_DRAFT)
}

/** Una bolsa nueva con ese contenido, tal cual. Sin nada adentro no deja nada. */
export function leaveBag(core: Core, at: Position, name: string, inventory: Inventory, droppedBy?: number): Bag | null {
  if (isEmpty(inventory)) return null
  const bag: Bag = {
    kind: EntityKind.Bag, id: core.newId(), name, x: at.x, y: floorBelow(core, at), z: at.z,
    expiresAt: core.worldMs + BAG_LIFE_MS, inventory, ...(droppedBy !== undefined ? { droppedBy } : {}),
  }
  core.addEntity(bag)
  core.dirtyBags.change(bag.id)
  return bag
}

/** A los pies del jugador, en la bolsa que ya haya dejado ahí si tiene una. */
export function dropAtFeet(core: Core, player: Player, stacks: readonly Stack[]): void {
  if (stacks.length === 0) return
  const { state, name } = player
  let near: Bag | null = null
  let nearest = SAME_BAG_RANGE
  core.entityGrid.forEachNear(state.x, state.z, SAME_BAG_RANGE, (entity) => {
    if (entity.kind !== EntityKind.Bag || entity.name !== name) return
    const distance = Math.hypot(entity.x - state.x, entity.y - state.y, entity.z - state.z)
    if (distance > nearest) return
    near = entity
    nearest = distance
  })
  addTo(core, near, player, stacks)
}

function addTo(core: Core, bag: Bag | null, player: Player, stacks: readonly Stack[]): void {
  if (!bag) {
    const created = leaveBag(core, player.state, player.name, pack(createInventory(), stacks), player.id)
    if (created) trackDroppedBag(core, player.id, created.id)
    return
  }
  bag.inventory = pack(bag.inventory, stacks)
  bag.expiresAt = core.worldMs + BAG_LIFE_MS
  core.dirtyBags.change(bag.id)
}

function trackDroppedBag(core: Core, playerId: number, bagId: number): void {
  let list = core.droppedBags.get(playerId)
  if (!list) {
    list = []
    core.droppedBags.set(playerId, list)
  }
  list.push(bagId)
  if (list.length <= MAX_DROPPED_BAGS) return
  // Limpia las que ya se juntaron o vencieron antes de borrar la más vieja.
  const alive = list.filter((id) => core.entities.get(id)?.kind === EntityKind.Bag)
  while (alive.length > MAX_DROPPED_BAGS) {
    const oldestId = alive.shift()!
    const oldest = core.entities.get(oldestId)
    if (oldest?.kind === EntityKind.Bag) {
      core.removeEntity(oldest)
      core.dirtyBags.remove(oldest.id)
    }
  }
  core.droppedBags.set(playerId, alive)
}

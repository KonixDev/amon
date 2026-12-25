/** Fabricar y aprender: la cola de cada jugador corre con el reloj del servidor. */
import {
  WORKBENCH_RANGE, addAll, cancel, cancelAll, enqueue, learn, stepCraft, workbenchLevelOf,
} from '@amon/shared/game'
import type { Cost, CraftQueue, WorkbenchLevel } from '@amon/shared/game'
import { ActionCode } from '@amon/shared/protocol'
import type { ItemId } from '@amon/shared/protocol'
import { dropAtFeet } from './bags.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'
import { reach } from './reach.ts'

export function setQueue(player: Player, queue: CraftQueue): void {
  if (queue.length === 0 && player.craft.length === 0) return
  player.craft = queue
  player.stale.add('CraftQueue')
}

/** Al inventario, y lo que no entre, a una bolsa a los pies. */
export function give(core: Core, player: Player, items: readonly Cost[]): void {
  const { inventory, rest } = addAll(player.inventory, items)
  core.setInventory(player, inventory)
  dropAtFeet(core, player, rest)
}

/** Nivel de la mejor mesa que tenga cerca y sin una pared en el medio. */
function workbenchNear(core: Core, player: Player): WorkbenchLevel {
  let best: WorkbenchLevel = 0
  // Lo que sobresale una mesa de su `pos` entra en el metro de más.
  core.pieceGrid.forEachNear(player.state.x, player.state.z, WORKBENCH_RANGE + 1, (piece) => {
    const level = workbenchLevelOf(piece.piece)
    if (level > best && reach(core, player, piece, WORKBENCH_RANGE) === ActionCode.Ok) best = level
  })
  return best
}

export function craft(core: Core, player: Player, item: ItemId, count: number): ActionCode {
  const { queue, inventory, code } = enqueue(
    player.craft, player.inventory, player.learned, item, count, workbenchNear(core, player),
  )
  if (code !== ActionCode.Ok) return code
  core.setInventory(player, inventory)
  setQueue(player, queue)
  return code
}

export function cancelCraft(core: Core, player: Player, index: number): ActionCode {
  const done = cancel(player.craft, index)
  if (!done) return ActionCode.Invalid
  setQueue(player, done.queue)
  give(core, player, done.refund)
  return ActionCode.Ok
}

/** Al irse: vuelve al inventario lo que se pagó y no llegó a salir. */
export function cancelQueue(core: Core, player: Player): void {
  const refund = cancelAll(player.craft)
  player.craft = []
  give(core, player, refund)
}

export function learnRecipe(core: Core, player: Player, item: ItemId): ActionCode {
  const { learned, inventory, code } = learn(player.learned, player.inventory, item, workbenchNear(core, player))
  if (code !== ActionCode.Ok) return code
  player.learned = learned
  player.stale.add('Blueprints')
  core.setInventory(player, inventory)
  return code
}

export function stepCrafting(core: Core, player: Player, elapsedMs: number): void {
  if (player.craft.length === 0) return
  const { queue, made } = stepCraft(player.craft, elapsedMs)
  // El cliente descuenta solo: se avisa cuando sale algo, no en cada paso.
  if (made.length === 0) {
    player.craft = queue
    return
  }
  setQueue(player, queue)
  give(core, player, made)
}

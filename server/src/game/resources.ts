/** Árboles, rocas, minerales y arbustos: juntar, agotarse y volver. */
import { RADIUS_BUILDINGS } from '@amon/shared/config'
import {
  PIECES, RESOURCES, RESOURCE_RESPAWN_MAX_MS, RESOURCE_RESPAWN_MIN_MS, addItem, gatherHit, resourceHpByte,
} from '@amon/shared/game'
import { ActionCode, ImpactKind } from '@amon/shared/protocol'
import { PropKind } from '@amon/shared/worldgen'
import type { SavedResource } from '../store.ts'
import { within } from './core.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'
import type { PropRef } from './terrain.ts'

/** Nada vuelve a crecer a menos de esto de una pieza, ni encima de alguien. */
const CLEAR_OF_PIECES = 12
const CLEAR_OF_PLAYERS = 4
/** Si el lugar está ocupado, se prueba de nuevo más tarde. */
const RETRY_MS = 5 * 60_000

export function impactOf(kind: PropKind): ImpactKind {
  if (kind === PropKind.MetalNode) return ImpactKind.Metal
  return RESOURCES[kind].substance === 'ore' ? ImpactKind.Stone : ImpactKind.Wood
}

/** Un golpe de herramienta. Lo que no entra en el inventario queda en el recurso. */
export function gather(core: Core, player: Player, prop: PropRef): ActionCode {
  const before = core.resources.get(prop.resourceId)?.remaining ?? RESOURCES[prop.kind].total
  const { item, gained } = gatherHit(prop.kind, player.fire.item, before)
  if (gained === 0) return ActionCode.Ok
  const amount = Math.max(1, Math.round(gained * core.rules.gatherRate))
  const { inventory, added } = addItem(player.inventory, item, amount)
  if (added === 0) return ActionCode.NoSpace
  core.setInventory(player, inventory)
  core.send(player, { type: 'Gathered', item, count: added })

  const { resourceId, kind, x, z } = prop
  const wait = RESOURCE_RESPAWN_MIN_MS + core.random() * (RESOURCE_RESPAWN_MAX_MS - RESOURCE_RESPAWN_MIN_MS)
  const resource: SavedResource = {
    resourceId, kind, x, z, remaining: before - Math.ceil((gained * added) / amount), respawnAt: core.worldMs + wait,
  }
  restoreResource(core, resource)
  core.dirtyResources.change(resourceId)
  announce(core, resource)
  return ActionCode.Ok
}

/** Lo pone en el mundo sin avisar: al cargar la partida o después de un golpe. */
export function restoreResource(core: Core, resource: SavedResource): void {
  const { resourceId, x, z, remaining } = resource
  core.resourceGrid.remove(resourceId)
  core.resources.set(resourceId, resource)
  core.resourceGrid.place(resourceId, resource, x, z)
  if (remaining === 0) core.terrain.depleted.add(resourceId)
}

function announce(core: Core, { resourceId, kind, x, z, remaining }: SavedResource): void {
  const hp = resourceHpByte(kind, remaining)
  for (const player of core.players.values()) {
    if (!player.session || !within(player, x, z, RADIUS_BUILDINGS)) continue
    player.session.resources.set(resourceId, { hp, x, z })
    core.send(player, { type: 'ResourceState', resources: [{ resourceId, hp }] })
  }
}

/** Una vez por segundo: lo vencido vuelve a estar entero, salvo que ahora estorbe. */
export function regrow(core: Core): void {
  for (const resource of core.resources.values()) {
    if (core.worldMs < resource.respawnAt) continue
    const { resourceId, x, z, remaining } = resource
    if (remaining === 0 && isTaken(core, x, z)) {
      resource.respawnAt = core.worldMs + RETRY_MS
      core.dirtyResources.change(resourceId)
      continue
    }
    core.resources.delete(resourceId)
    core.resourceGrid.remove(resourceId)
    core.terrain.depleted.delete(resourceId)
    core.dirtyResources.remove(resourceId)
    for (const player of core.players.values()) {
      if (!within(player, x, z, RADIUS_BUILDINGS) || !player.session?.resources.delete(resourceId)) continue
      core.send(player, { type: 'ResourceState', resources: [{ resourceId, hp: 255 }] })
    }
  }
}

function isTaken(core: Core, x: number, z: number): boolean {
  let taken = false
  core.pieceGrid.forEachNear(x, z, CLEAR_OF_PIECES, ({ piece, pos }) => {
    // Lo de los sitios se puso donde no estorba a ningún recurso.
    taken ||= PIECES[piece].group !== 'world' && Math.hypot(pos.x - x, pos.z - z) < CLEAR_OF_PIECES
  })
  for (const player of core.players.values()) taken ||= within(player, x, z, CLEAR_OF_PLAYERS)
  return taken
}

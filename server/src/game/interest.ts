/** Qué sabe cada cliente: entra al acercarse, sale al alejarse. Lo que está fuera de radio no se manda nunca. */
import { RADIUS_BUILDINGS, RADIUS_ENTITIES } from '@amon/shared/config'
import { resourceHpByte } from '@amon/shared/game'
import { Button, EntityKind, MAX_LIST, MAX_SNAPSHOT_PLAYERS } from '@amon/shared/protocol'
import type { BuildPiece, PlayerSnapshot, ServerMessage } from '@amon/shared/protocol'
import { playerFlags } from '@amon/shared/sim'
import { within } from './core.ts'
import type { Core } from './core.ts'
import { positionOf } from './entities.ts'
import type { Player } from './entities.ts'
import type { Session } from './session.ts'

/** Se entra en el radio y se sale recién pasado este margen: en el borde nada titila. */
const HYSTERESIS = 16

/** Hambre y sed viajan llenas hasta la etapa 3. */
const FULL_HUNGER = 250
const FULL_THIRST = 250

export function updateEntities(core: Core, session: Session, player: Player): void {
  for (const [id, entity] of session.entities) {
    const { x, z } = positionOf(entity)
    if (within(player, x, z, RADIUS_ENTITIES + HYSTERESIS)) continue
    session.entities.delete(id)
    core.sendTo(session, { type: 'EntityLeave', id })
  }
  const { x, z } = player.state
  core.entityGrid.forEachNear(x, z, RADIUS_ENTITIES, (entity) => {
    if (entity === player || session.entities.has(entity.id)) return
    const at = positionOf(entity)
    if (within(player, at.x, at.z, RADIUS_ENTITIES)) core.show(session, entity)
  })
}

/** Piezas y recursos cambiados: se mueven poco, alcanza con mirarlos unas veces por segundo. */
export function updateScenery(core: Core, session: Session, player: Player): void {
  const { x, z } = player.state
  for (const id of session.pieces) {
    const piece = core.pieces.get(id)
    if (piece && within(player, piece.pos.x, piece.pos.z, RADIUS_BUILDINGS + HYSTERESIS)) continue
    session.pieces.delete(id)
    core.sendTo(session, { type: 'BuildRemove', id })
  }
  const pieces: BuildPiece[] = []
  core.pieceGrid.forEachNear(x, z, RADIUS_BUILDINGS, (piece) => {
    if (session.pieces.has(piece.id) || !within(player, piece.pos.x, piece.pos.z, RADIUS_BUILDINGS)) return
    session.pieces.add(piece.id)
    pieces.push(piece)
  })
  for (let i = 0; i < pieces.length; i += MAX_LIST) {
    core.sendTo(session, { type: 'BuildAdd', pieces: pieces.slice(i, i + MAX_LIST) })
  }

  const resources: { resourceId: number; hp: number }[] = []
  core.resourceGrid.forEachNear(x, z, RADIUS_BUILDINGS, (r) => {
    const hp = resourceHpByte(r.kind, r.remaining)
    if (session.resources.get(r.resourceId)?.hp === hp || !within(player, r.x, r.z, RADIUS_BUILDINGS)) return
    session.resources.set(r.resourceId, { hp, x: r.x, z: r.z })
    resources.push({ resourceId: r.resourceId, hp })
  })
  // Los que volvieron a crecer mientras estaba lejos.
  for (const [resourceId, known] of session.resources) {
    if (core.resources.has(resourceId) || !within(player, known.x, known.z, RADIUS_BUILDINGS)) continue
    session.resources.delete(resourceId)
    resources.push({ resourceId, hp: 255 })
  }
  for (let i = 0; i < resources.length; i += MAX_LIST) {
    core.sendTo(session, { type: 'ResourceState', resources: resources.slice(i, i + MAX_LIST) })
  }
}

function flagsOf(player: Player): number {
  return playerFlags(player.state, (player.buttons & Button.Aim) !== 0, player.dead)
}

export function snapshotFor(core: Core, session: Session, player: Player, ackSeq: number): ServerMessage {
  const players: PlayerSnapshot[] = []
  for (const other of session.entities.values()) {
    if (other.kind !== EntityKind.Player || players.length === MAX_SNAPSHOT_PLAYERS) continue
    const { x, y, z } = other.state
    players.push({
      id: other.id, x, y, z, yaw: other.yaw, pitch: other.pitch, flags: flagsOf(other), item: other.fire.item,
    })
  }
  const { x, y, z, vx, vy, vz } = player.state
  return {
    type: 'Snapshot', time: Math.floor(core.time) >>> 0, ackSeq,
    self: {
      pos: { x, y, z }, vel: { x: vx, y: vy, z: vz }, flags: flagsOf(player), hp: player.hp,
      hunger: FULL_HUNGER, thirst: FULL_THIRST,
    },
    players,
  }
}

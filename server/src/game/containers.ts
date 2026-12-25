/** Usar lo colocado: abrir, mover cosas, prender, levantar. Y lo que hacen solas las máquinas y las cajas de chatarra. */
import {
  INTERACT_RANGE, MACHINE_STEP_MS, PIECES, SCRAP_CRATE_CLEAR_RANGE, SCRAP_CRATE_REFILL_MS, addItem, applyTransfer,
  fillScrapCrate, isEmpty, pieceCost, stepOven, stepRecycler,
} from '@amon/shared/game'
import type { Inventory, MachineResult } from '@amon/shared/game'
import { ActionCode, PieceKind, PieceState, UseAction } from '@amon/shared/protocol'
import type { ClientMessage, ServerMessage } from '@amon/shared/protocol'
import type { SavedPiece } from '../store.ts'
import { within } from './core.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'
import { distanceTo, reach } from './reach.ts'

/** Más lejos que esto se cierra. Es un poco más que para abrir: en el borde no parpadea. */
const CLOSE_RANGE = 3.5

export function use(core: Core, player: Player, { pieceId, action }: ClientMessage & { type: 'Use' }): ActionCode {
  const piece = core.pieces.get(pieceId)
  const act = ACTIONS[action]
  if (!piece || !act) return ActionCode.Invalid
  const code = reach(core, player, piece, INTERACT_RANGE)
  return code === ActionCode.Ok ? act(core, player, piece) : code
}

/** Las de armario y cerraduras llegan con sus reglas: hasta entonces, `Invalid`. */
const ACTIONS: Readonly<Partial<Record<UseAction, (core: Core, player: Player, piece: SavedPiece) => ActionCode>>> = {
  [UseAction.Toggle]: toggle,
  [UseAction.Open]: open,
  [UseAction.PickUp]: pickUp,
}

function toggle(core: Core, _player: Player, piece: SavedPiece): ActionCode {
  switch (piece.piece) {
    case PieceKind.Door:
      piece.state ^= PieceState.Open
      core.updatePiece(piece)
      return ActionCode.Ok
    case PieceKind.Lantern:
      setOn(core, piece, !isOn(piece))
      return ActionCode.Ok
    case PieceKind.Campfire:
    case PieceKind.Furnace:
    case PieceKind.Recycler:
      // Sin nada que quemar o reciclar no prende.
      if (!isOn(piece) && !run(piece, piece.items ?? [], 0).on) return ActionCode.NoResources
      setOn(core, piece, !isOn(piece))
      return ActionCode.Ok
    default: return ActionCode.Invalid
  }
}

const isOn = (piece: SavedPiece): boolean => (piece.state & PieceState.On) !== 0

function setOn(core: Core, piece: SavedPiece, on: boolean): void {
  piece.state = on ? piece.state | PieceState.On : piece.state & ~PieceState.On
  const { litAt: _litAt, ranMs: _ranMs, ...extra } = piece.extra
  piece.extra = on ? { ...extra, litAt: core.worldMs, ranMs: 0 } : extra
  core.updatePiece(piece)
}

function open(_core: Core, player: Player, piece: SavedPiece): ActionCode {
  if (!piece.items) return ActionCode.Invalid
  player.open = piece.id
  player.stale.add('Container')
  return ActionCode.Ok
}

/** Vuelve al inventario tal como se fabricó. Solo quien lo puso; con el armario se suman los autorizados. */
function pickUp(core: Core, player: Player, piece: SavedPiece): ActionCode {
  const [cost] = pieceCost(piece.piece) ?? []
  if (PIECES[piece.piece].group !== 'placeable' || !cost) return ActionCode.Invalid
  if (piece.owner !== player.id) return ActionCode.NotAuthorized
  if (piece.items && !isEmpty(piece.items)) return ActionCode.NotEmpty
  const { inventory, added } = addItem(player.inventory, cost.item, cost.count)
  if (added < cost.count) return ActionCode.NoSpace
  core.setInventory(player, inventory)
  core.removePiece(piece.id)
  return ActionCode.Ok
}

export function transferItem(core: Core, player: Player, message: ClientMessage & { type: 'Transfer' }): ActionCode {
  const piece = player.open === null ? undefined : core.pieces.get(player.open)
  if (!piece?.items) return ActionCode.Invalid
  // Se pudo haber alejado en este mismo paso.
  if (distanceTo(player, piece) > CLOSE_RANGE) return ActionCode.TooFar
  const moved = applyTransfer(player.inventory, piece.items, piece.piece, message)
  if (!moved) return ActionCode.Invalid
  core.setInventory(player, moved.own)
  core.setItems(piece, moved.container)
  if (piece.piece === PieceKind.ScrapCrate && isEmpty(moved.container)) {
    piece.extra = { ...piece.extra, refillAt: core.worldMs + SCRAP_CRATE_REFILL_MS }
  }
  return ActionCode.Ok
}

export function closeIfFar(core: Core, player: Player): void {
  if (player.open === null) return
  const piece = core.pieces.get(player.open)
  if (!piece || distanceTo(player, piece) > CLOSE_RANGE) core.closeContainer(player)
}

export function containerMessage(core: Core, player: Player): ServerMessage | null {
  const piece = player.open === null ? undefined : core.pieces.get(player.open)
  if (!piece?.items) return null
  return { type: 'Container', pieceId: piece.id, piece: piece.piece, on: isOn(piece), slots: [...piece.items] }
}

function run({ piece }: SavedPiece, items: Inventory, elapsedMs: number): MachineResult {
  return piece === PieceKind.Recycler ? stepRecycler(items, true, elapsedMs) : stepOven(piece, items, true, elapsedMs)
}

/**
 * Cada máquina cuenta sus segundos desde que se prendió, así que no caen todas en el mismo paso. Si el
 * servidor se atrasó, se pone al día de a un segundo por paso.
 */
export function stepMachines(core: Core): void {
  for (const piece of core.lit) {
    const { litAt = core.worldMs, ranMs = 0 } = piece.extra
    const elapsed = ranMs + MACHINE_STEP_MS
    // El margen absorbe el error de sumar pasos de 33,3 ms.
    if (core.worldMs - litAt < elapsed - 0.01) continue
    const { slots, on } = run(piece, piece.items ?? [], elapsed)
    piece.extra = { ...piece.extra, litAt, ranMs: elapsed }
    core.dirtyPieces.change(piece.id)
    core.setItems(piece, slots)
    if (!on) setOn(core, piece, false)
  }
}

/** Una vez por segundo: las que se vaciaron hace rato y no tienen a nadie cerca. */
export function refillCrates(core: Core): void {
  for (const crate of core.crates) {
    const { refillAt, ...extra } = crate.extra
    if (refillAt === undefined || core.worldMs < refillAt) continue
    let watched = false
    for (const player of core.players.values()) watched ||= within(player, crate.pos.x, crate.pos.z, SCRAP_CRATE_CLEAR_RANGE)
    if (watched) continue
    crate.extra = extra
    core.setItems(crate, fillScrapCrate(core.random))
  }
}

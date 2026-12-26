/** Qué hace la E con la pieza que se está mirando. */
import { EXPLOSIVES, INTERACT_RANGE, PIECES, workbenchLevelOf } from '@amon/shared/game'
import { ItemId, PieceKind, PieceState, UseAction } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { createRay, createRayHit, raycastWorld, resetHit, setRayFromView } from '@amon/shared/sim'
import type { CollisionWorld } from '@amon/shared/sim'
import type { Aim } from './placement.ts'

/** Lo que dice el botón. */
export type UseLabel = 'open' | 'openDoor' | 'closeDoor' | 'turnOn' | 'turnOff' | 'craft' | 'addLock'
export interface Target {
  id: number
  piece: PieceKind
  /** `null` = tocar la E no hace nada (una bolsa de dormir solo se levanta). */
  tap: UseLabel | null
  /** Manteniendo la E se levanta. */
  pickUp: boolean
  /** Tiene cerradura: manteniendo la E abre sus opciones. */
  lockMenu: boolean
}
/** Cuánto hay que mantener la E para levantar. */
export const PICK_UP_MS = 700
/** Cuánto hay que mantener la E para abrir las opciones de la cerradura. */
export const LOCK_MENU_MS = 350

/** `craft` abre el panel: no le pide nada al servidor. */
export const USE_OF: Readonly<Record<UseLabel, UseAction | null>> = {
  open: UseAction.Open, openDoor: UseAction.Toggle, closeDoor: UseAction.Toggle, turnOn: UseAction.Toggle, turnOff: UseAction.Toggle,
  addLock: UseAction.AddLock, craft: null,
}

const CONTAINERS: readonly PieceKind[] = [
  PieceKind.SmallBox, PieceKind.LargeBox, PieceKind.ToolCupboard, PieceKind.Campfire, PieceKind.Furnace, PieceKind.Recycler, PieceKind.ScrapCrate,
]
const LOCKABLE: readonly PieceKind[] = [PieceKind.Door, PieceKind.SmallBox, PieceKind.LargeBox, PieceKind.ToolCupboard]

const ray = createRay()
const hit = createRayHit()

/** La primera pieza que toca la mirada, si está al alcance. Lo que está detrás de una pared no cuenta. */
export function lookedPiece(world: CollisionWorld & { piece(id: number): BuildPiece | null }, eye: Aim, range = INTERACT_RANGE): BuildPiece | null {
  setRayFromView(ray, eye.x, eye.y, eye.z, eye.yaw, eye.pitch, range)
  resetHit(hit)
  return raycastWorld(world, ray, hit) && hit.kind === 'box' ? world.piece(hit.id) : null
}

export function targetOf(piece: BuildPiece, held: ItemId): Target | null {
  const tap = labelOf(piece, held)
  const lockMenu = LOCKABLE.includes(piece.piece) && (piece.state & PieceState.HasLock) !== 0
  const pickUp = !lockMenu && PIECES[piece.piece].group === 'placeable' && !EXPLOSIVES[piece.piece]
  return tap || pickUp || lockMenu ? { id: piece.id, piece: piece.piece, tap, pickUp, lockMenu } : null
}

function labelOf({ piece, state }: BuildPiece, held: ItemId): UseLabel | null {
  if (held === ItemId.CodeLock && LOCKABLE.includes(piece) && (state & PieceState.HasLock) === 0) return 'addLock'
  if (piece === PieceKind.Door) return (state & PieceState.Open) !== 0 ? 'closeDoor' : 'openDoor'
  if (piece === PieceKind.Lantern) return (state & PieceState.On) !== 0 ? 'turnOff' : 'turnOn'
  if (CONTAINERS.includes(piece)) return 'open'
  return workbenchLevelOf(piece) > 0 ? 'craft' : null
}

/** Para no avisar a la interfaz en cada paso si se sigue mirando lo mismo. */
export const sameTarget = (a: Target | null, b: Target | null): boolean =>
  a === b || (a !== null && b !== null && a.id === b.id && a.tap === b.tap && a.pickUp === b.pickUp && a.lockMenu === b.lockMenu)

/** Alcance de la mano: distancia a lo más cercano de una pieza y que no haya otra en el medio. */
import { distanceToPiece, pieceColliders } from '@amon/shared/game'
import { ActionCode } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { createRay, createRayHit, eyeHeight, raycastWorld, resetHit, setRayBetween } from '@amon/shared/sim'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'

const ray = createRay()
const hit = createRayHit()

/** De la parte del cuerpo que quede a la altura de la pieza a su punto más cercano. */
export function distanceTo({ state }: Player, piece: BuildPiece): number {
  const y = Math.max(state.y, Math.min(state.y + eyeHeight(state), piece.pos.y))
  return distanceToPiece(piece, state.x, y, state.z)
}

/** `Ok`, `TooFar` u `Obstructed`. */
export function reach(core: Core, player: Player, piece: BuildPiece, range: number): ActionCode {
  if (!(distanceTo(player, piece) <= range)) return ActionCode.TooFar
  // Alcanza con ver el medio o la parte de arriba: una caja puede tener otra adelante.
  const seen = pieceColliders(piece).some(({ x, y, z, hy }) =>
    sees(core, player, piece.id, x, y, z) || sees(core, player, piece.id, x, y + hy, z))
  return seen ? ActionCode.Ok : ActionCode.Obstructed
}

/** Solo frenan las piezas, como al juntar una bolsa. */
function sees(core: Core, { state }: Player, id: number, x: number, y: number, z: number): boolean {
  resetHit(hit)
  setRayBetween(ray, state.x, state.y + eyeHeight(state), state.z, x, y, z)
  raycastWorld(core.terrain, ray, hit)
  return hit.kind !== 'box' || hit.id === id
}

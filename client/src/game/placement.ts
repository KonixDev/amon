/** Dónde iría la pieza que se tiene en la mano, según hacia dónde se mira. */
import { ActionCode, PieceKind } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { BUILD_RANGE, PIECES, socketTransform, validatePlacement } from '@amon/shared/game'
import type { Placement, PlacementContext, PlacementRequest } from '@amon/shared/game'
import { createRay, createRayHit, raycastWorld, resetHit, setRayFromView } from '@amon/shared/sim'

/** Las que ofrece el plano. Falta la puerta: encastra y choca, pero todavía no se puede abrir. */
export const PLAN_PIECES: readonly PieceKind[] = [
  PieceKind.Foundation, PieceKind.FoundationTri, PieceKind.Wall, PieceKind.HalfWall, PieceKind.DoorFrame, PieceKind.WindowFrame,
  PieceKind.Floor, PieceKind.FloorTri, PieceKind.Roof, PieceKind.Stairs,
]

/** A cuánto del punto mirado puede quedar un encastre para que valga. */
const SNAP_REACH = 2.4
/** Mirando al vacío, la pieza suelta va a esta distancia. */
const FREE_DISTANCE = 4
/** Se prueban los encastres más cercanos: el primero que se pueda gana. */
const CANDIDATES = 4
/** Metros que «aleja» a un encastre quedar de espaldas a la mirada: desempata los que caen en el mismo lugar. */
const TURN_BIAS = 0.05

export interface Aim { x: number; y: number; z: number; yaw: number; pitch: number }
export interface Preview { request: PlacementRequest; result: Placement }

const ray = createRay()
const hit = createRayHit()

export function previewPlacement(
  piece: PieceKind, eye: Aim, turn: number, near: readonly BuildPiece[], ctx: PlacementContext,
): Preview {
  setRayFromView(ray, eye.x, eye.y, eye.z, eye.yaw, eye.pitch, BUILD_RANGE)
  resetHit(hit)
  const found = raycastWorld(ctx.world, ray, hit)
  const reach = found ? hit.distance : FREE_DISTANCE
  const point = { x: eye.x + ray.dx * reach, y: eye.y + ray.dy * reach, z: eye.z + ray.dz * reach }

  const options: { request: PlacementRequest; distance: number }[] = []
  for (const target of near) {
    PIECES[target.piece].sockets.forEach((_, socket) => {
      const at = socketTransform(piece, target, socket)
      if (!at) return
      // Sin tocar nada, vale lo cerca que pasa la mirada.
      const along = found ? reach : Math.min(Math.max((at.x - eye.x) * ray.dx + (at.y - eye.y) * ray.dy + (at.z - eye.z) * ray.dz, 0), BUILD_RANGE)
      const distance = Math.hypot(at.x - eye.x - ray.dx * along, (at.y - eye.y - ray.dy * along) * 0.7, at.z - eye.z - ray.dz * along)
      if (distance > SNAP_REACH) return
      const same = options.some(({ request: { pos, yaw } }) =>
        Math.hypot(pos.x - at.x, pos.y - at.y, pos.z - at.z) < 0.05 && Math.cos(yaw - at.yaw) > 0.99)
      if (same) return
      options.push({ request: { piece, targetId: target.id, socket, pos: { x: at.x, y: at.y, z: at.z }, yaw: at.yaw }, distance: distance + (1 - Math.cos(at.yaw - eye.yaw - turn)) * TURN_BIAS })
    })
  }
  options.sort((a, b) => a.distance - b.distance)
  let first: Preview | null = null
  for (const { request } of options.slice(0, CANDIDATES)) {
    const result = validatePlacement(request, ctx)
    const preview = { request, result }
    if (result.ok) return preview
    first ??= preview
    // Falta de madera no se arregla mirando a otro lado.
    if (result.code === ActionCode.NoResources) return preview
  }
  if (first) return first
  const request: PlacementRequest = {
    piece, targetId: 0, socket: 0, pos: { x: point.x, y: ctx.world.ground(point.x, point.z) ?? point.y, z: point.z }, yaw: eye.yaw + turn,
  }
  return { request, result: validatePlacement(request, ctx) }
}

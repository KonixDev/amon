/** Dónde iría la pieza que se tiene en la mano, según hacia dónde se mira. */
import { ActionCode, FREE_SOCKET, PieceKind } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { BUILD_RANGE, EXPLOSIVES, PIECES, socketTransform, validatePlacement } from '@amon/shared/game'
import type { Placement, PlacementContext, PlacementRequest } from '@amon/shared/game'
import { createRay, createRayHit, raycastWorld, resetHit, setRayBetween, setRayFromView } from '@amon/shared/sim'
import type { CollisionWorld } from '@amon/shared/sim'

/** Las que ofrece el plano. */
export const PLAN_PIECES: readonly PieceKind[] = [
  PieceKind.Foundation, PieceKind.FoundationTri, PieceKind.Wall, PieceKind.HalfWall, PieceKind.DoorFrame, PieceKind.WindowFrame,
  PieceKind.Floor, PieceKind.FloorTri, PieceKind.Roof, PieceKind.Stairs, PieceKind.Door,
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

/** Cuánto se baja desde el punto mirado buscando dónde apoyar un objeto. */
const DROP_REACH = 4
/** Más inclinado que esto no es un piso. */
const FLAT = 0.9
/** Margen al llegar a la cara de apoyo (misma regla que `blastClear` en el servidor). */
const LOS_FACE_MARGIN = 0.08
/** Profundidad máxima detrás de la cara golpeada: bloquea el otro lado incluso de una puerta (0,08 m). */
const LOS_DEPTH_MARGIN = 0.025

/** Línea de vista libre desde los ojos hasta el punto donde queda apoyado o pegado un colocable. */
function hasLineOfSight(world: CollisionWorld, from: Aim, to: { x: number; y: number; z: number }): boolean {
  const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
  if (dist <= 1e-4) return true
  resetHit(hit)
  setRayBetween(ray, from.x, from.y, from.z, to.x, to.y, to.z)
  if (!raycastWorld(world, ray, hit)) return true
  if (hit.distance < dist - LOS_FACE_MARGIN) return false
  const depth = -((to.x - hit.x) * hit.nx + (to.y - hit.y) * hit.ny + (to.z - hit.z) * hit.nz)
  return depth <= LOS_DEPTH_MARGIN
}

/**
 * Dónde quedaría un objeto que se coloca: parado en lo que se mira. Mirando una pared va al pie; un explosivo, en
 * cambio, va pegado a la cara que se mira.
 */
export function previewObject(piece: PieceKind, eye: Aim, turn: number, ctx: PlacementContext): Preview {
  const { world } = ctx
  setRayFromView(ray, eye.x, eye.y, eye.z, eye.yaw, eye.pitch, BUILD_RANGE)
  resetHit(hit)
  const found = raycastWorld(world, ray, hit)
  let yaw = eye.yaw + turn
  const flat = found && (hit.kind === 'terrain' || (hit.kind === 'box' && hit.ny > FLAT))
  if (EXPLOSIVES[piece] && found && hit.kind === 'box') {
    // `-z` mira hacia afuera de la cara tocada (paredes, marcos y techos); en horizontal sigue la mirada.
    yaw = Math.hypot(hit.nx, hit.nz) > 0.05 ? Math.atan2(-hit.nx, -hit.nz) : eye.yaw + turn
  } else if (!flat) {
    // Al pie de lo que se mira, separado lo que ocupa el objeto; mirando al vacío, abajo de ese punto.
    const reach = found ? hit.distance : FREE_DISTANCE
    const { hx, hz } = PIECES[piece]
    const away = found && hit.kind === 'box' ? Math.max(hx, hz) + 0.05 : 0
    const x = eye.x + ray.dx * reach + (found ? hit.nx * away : 0)
    const y = eye.y + ray.dy * reach
    const z = eye.z + ray.dz * reach + (found ? hit.nz * away : 0)
    setRayBetween(ray, x, y + 0.05, z, x, y - DROP_REACH, z)
    resetHit(hit)
    if (!raycastWorld(world, ray, hit)) Object.assign(hit, { kind: 'terrain', x, y, z })
  }
  const request: PlacementRequest = {
    piece, targetId: hit.kind === 'box' ? hit.id : 0, socket: FREE_SOCKET, pos: { x: hit.x, y: hit.y, z: hit.z }, yaw,
  }
  const result = validatePlacement(request, ctx)
  if ((result.ok || result.code === ActionCode.NoResources) && result.transform && !hasLineOfSight(world, eye, result.transform)) {
    return { request, result: { ok: false, code: ActionCode.Obstructed, transform: result.transform } }
  }
  return { request, result }
}

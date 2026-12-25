/**
 * Encastre y reglas para construir. `validatePlacement` no nombra ninguna pieza: las medidas, los
 * encastres y los costos están en `pieces.ts`.
 */
import { ActionCode, PieceKind } from '../protocol/enums.ts'
import type { Tier } from '../protocol/enums.ts'
import type { BuildPiece } from '../protocol/messages.ts'
import { FREE_SOCKET } from '../protocol/messages.ts'
import { PLAYER_RADIUS, STEP_HEIGHT, playerHeight } from '../sim/player.ts'
import { createRay, createRayHit, raycastWorld, resetHit, setRayBetween } from '../sim/ray.ts'
import type { BoxCollider, CollisionWorld } from '../sim/types.ts'
import { countItem, takeItem } from './inventory.ts'
import type { Inventory } from './inventory.ts'
import { EXPLOSIVES } from './pieceDamage.ts'
import { FLOOR_HEIGHT, PIECES, PIECE_SIZE, VERTICALS, pieceCost } from './pieces.ts'
import type { PieceDef, Transform } from './pieces.ts'
import {
  PIECE_REACH, distanceToPiece, flatDistanceTo, forEachPieceCollider, pieceColliders, pieceVolumes, shapesOverlap,
} from './pieceShapes.ts'
import type { PieceCollider, PlacedPiece } from './pieceShapes.ts'
import { MIN_STABILITY } from './stability.ts'
import type { Structures } from './stability.ts'

/** Desnivel máximo del terreno bajo un cimiento. */
export const MAX_FOUNDATION_DROP = 1.2
/** Distancia máxima de los pies del que construye a `pos`. */
export const BUILD_RANGE = 6
/** Dos piezas se pueden pisar hasta esto (las esquinas de dos paredes se pisan 0,1 m). */
const OVERLAP = 0.12
/**
 * Lo que no se mira de cada punta de una pieza parada contra otra parada: en la esquina de un triángulo
 * dos paredes se juntan a 60° o a 30° y ahí se meten una en la otra.
 */
const CORNER = 0.25
/** Desnivel máximo del terreno bajo un objeto colocable. */
export const MAX_PLACEABLE_DROP = 0.5
/** Cuánto puede errarle `pos` a la superficie donde se apoya un objeto. */
const SURFACE_SLACK = 0.3
/** Un explosivo va pegado a la cara que tocó la mirada. */
const FACE_SLACK = 0.02

/**
 * Lo que viaja en `Build`. En una pieza suelta (`targetId` 0) manda `pos` x/z y `yaw`; la altura sale del
 * terreno. Con `socket` = `FREE_SOCKET` un objeto se apoya en la superficie de `targetId` que está en `pos`.
 */
export interface PlacementRequest {
  piece: PieceKind
  targetId: number
  socket: number
  pos: { x: number; y: number; z: number }
  yaw: number
}

/** Jugador que puede estorbar. */
export interface Occupant {
  x: number
  y: number
  z: number
  crouching: boolean
}

/** Lo que hay que saber del mundo para validar. De `world` se usan el terreno, los árboles y las rocas. */
export interface PlacementContext {
  world: CollisionWorld
  /** Pies del que construye. */
  builder: { x: number; y: number; z: number }
  inventory: Inventory
  /** Pieza por id, o `null` si no existe. */
  piece(id: number): PlacedPiece | null
  /** Toda pieza con `pos` a menos de `reach` en x y en z (puede sobrar alguna, no faltar). */
  forEachPiece(x: number, z: number, reach: number, cb: (piece: PlacedPiece) => void): void
  /** Las mismas piezas, con lo que sostiene a cada una. */
  structures: Structures
  /** Todos los jugadores vivos cerca, incluido el que construye. */
  forEachPlayer(cb: (player: Occupant) => void): void
}

/** En el rechazo, `transform` es dónde iba (para la vista previa en rojo), o `null` si no hay dónde. */
export type Placement =
  | { ok: true; transform: Transform }
  | { ok: false; code: ActionCode; transform: Transform | null }

/** Dónde queda `piece` en un socket de `target`, o `null` si ahí no encastra. */
export function socketTransform(
  piece: PieceKind, target: Pick<BuildPiece, 'piece' | 'pos' | 'yaw'>, socket: number,
): Transform | null {
  const local = PIECES[target.piece].sockets[socket]?.[piece]
  if (!local) return null
  const cos = Math.cos(target.yaw)
  const sin = Math.sin(target.yaw)
  return rounded(
    target.pos.x + local.x * cos + local.z * sin,
    target.pos.y + local.y,
    target.pos.z + local.z * cos - local.x * sin,
    target.yaw + local.yaw,
  )
}

/** Socket de `target` cuyo lugar para `piece` queda más cerca de un punto: lo usa la vista previa al apuntar. */
export function nearestSocket(
  piece: PieceKind, target: Pick<BuildPiece, 'piece' | 'pos' | 'yaw'>, point: { x: number; y: number; z: number },
): { socket: number; transform: Transform; distance: number } | null {
  let best: { socket: number; transform: Transform; distance: number } | null = null
  const count = PIECES[target.piece].sockets.length
  for (let socket = 0; socket < count; socket++) {
    const transform = socketTransform(piece, target, socket)
    if (!transform) continue
    const distance = Math.hypot(transform.x - point.x, transform.y - point.y, transform.z - point.z)
    if (!best || distance < best.distance) best = { socket, transform, distance }
  }
  return best
}

/** Caja que contiene a una pieza en ese lugar. Para chocar están las formas de `forEachPieceCollider`. */
export function pieceCollider(piece: PieceKind, at: Transform, id: number): BoxCollider {
  const { hx, hy, hz, centerX, centerY, centerZ } = PIECES[piece]
  const cos = Math.cos(at.yaw)
  const sin = Math.sin(at.yaw)
  return {
    kind: 'box', x: at.x + centerX * cos + centerZ * sin, y: at.y + centerY, z: at.z + centerZ * cos - centerX * sin,
    yaw: at.yaw, hx, hy, hz, id,
  }
}

/** Caja que contiene a una pieza ya construida, como viaja en `BuildAdd`. */
export function placedCollider(p: Pick<BuildPiece, 'id' | 'piece' | 'pos' | 'yaw'>): BoxCollider {
  return pieceCollider(p.piece, { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw }, p.id)
}

/** ¿Alcanza el inventario para la pieza? */
export function canAfford(inventory: Inventory, piece: PieceKind, tier?: Tier): boolean {
  return pieceCost(piece, tier)?.every(({ item, count }) => countItem(inventory, item) >= count) ?? false
}

/** Inventario con el costo descontado, o `null` si no alcanza (y no se descuenta nada). */
export function payFor(inventory: Inventory, piece: PieceKind, tier?: Tier): Inventory | null {
  const cost = pieceCost(piece, tier)
  if (!cost) return null
  let next: Inventory | null = inventory
  for (const { item, count } of cost) next = next && takeItem(next, item, count)
  return next
}

/**
 * ¿Se puede poner la pieza ahí? La llaman igual la vista previa y el servidor.
 * Gana el primer motivo de esta lista: `Invalid`, `NoSnap` (sin apoyo), `TooFar`, `Water`, `Slope`,
 * `Occupied` (otra pieza), `Obstructed` (árbol o roca), `PlayerInWay`, `Unstable`, `NoResources`.
 * De quién es la zona lo mira quien llama (`claimAt`).
 */
export function validatePlacement(req: PlacementRequest, ctx: PlacementContext): Placement {
  const { pos } = req
  const def: PieceDef | undefined = PIECES[req.piece]
  if (!def || !Number.isFinite(pos.x + pos.y + pos.z + req.yaw)) return reject(ActionCode.Invalid, null)

  const at = def.group === 'placeable' ? surfaceTransform(req, ctx) : snapTransform(req, def, ctx)
  if (!at) return reject(ActionCode.NoSnap, null)

  const limit = ctx.world.size / 2 - PIECE_SIZE
  if (Math.abs(at.x) > limit || Math.abs(at.z) > limit) return reject(ActionCode.Invalid, at)

  let terrain: ActionCode = ActionCode.Ok
  if (def.onTerrain || req.targetId === 0) {
    const base = surveyTerrain(ctx.world, at, def)
    if (!base) return reject(ActionCode.Invalid, at)
    if (req.targetId === 0) at.y = Math.fround(def.onTerrain ? base.highest : base.center)
    if (base.wet) terrain = ActionCode.Water
    else if (!def.onTerrain) {
      if (base.highest - base.lowest > MAX_PLACEABLE_DROP) terrain = ActionCode.Slope
    } else if (at.y - base.lowest > MAX_FOUNDATION_DROP + 1e-3 || base.highest > at.y + FLOOR_HEIGHT) terrain = ActionCode.Slope
  }

  const { builder } = ctx
  if (!(Math.hypot(at.x - builder.x, at.y - builder.y, at.z - builder.z) <= BUILD_RANGE)) {
    return reject(ActionCode.TooFar, at)
  }
  if (terrain !== ActionCode.Ok) return reject(terrain, at)

  const obstacle = findObstacle(ctx, req, at, def.onTerrain)
  if (obstacle !== ActionCode.Ok) return reject(obstacle, at)
  if (ctx.structures.at(req.piece, at) < MIN_STABILITY) return reject(ActionCode.Unstable, at)
  if (!canAfford(ctx.inventory, req.piece)) return reject(ActionCode.NoResources, at)
  return { ok: true, transform: at }
}

/** Dónde queda una pieza de construcción: suelta sobre el terreno o en un encastre. */
function snapTransform(req: PlacementRequest, def: PieceDef, ctx: PlacementContext): Transform | null {
  const { piece, targetId, socket, pos } = req
  if (targetId === 0) return def.onTerrain ? rounded(pos.x, pos.y, pos.z, req.yaw) : null
  const target = ctx.piece(targetId)
  if (!target) return null
  // Un piso va a la altura de una pared entera: sobre una media sola, no.
  const isFloor = piece === PieceKind.Floor || piece === PieceKind.FloorTri
  if (isFloor && target.piece === PieceKind.HalfWall && !ctx.structures.restsOn(targetId, PieceKind.HalfWall)) return null
  return socketTransform(piece, target, socket)
}

const ray = createRay()
const hit = createRayHit()

/** Altura de lo que haya bajo un punto, mirando de `y + up` a `y - down`, o `null` si no hay una cara plana. */
function surfaceBelow(world: CollisionWorld, x: number, y: number, z: number, up: number, down: number): number | null {
  resetHit(hit)
  setRayBetween(ray, x, y + up, z, x, y - down, z)
  return raycastWorld(world, ray, hit) && hit.kind === 'box' && hit.distance > 0 && hit.ny > 0.9 ? hit.y : null
}

/** Dónde queda un objeto: parado sobre el terreno o una pieza, o un explosivo pegado a cualquier cara. */
function surfaceTransform(req: PlacementRequest, ctx: PlacementContext): Transform | null {
  const { piece, targetId, pos } = req
  if (req.socket !== FREE_SOCKET) return null
  if (targetId === 0) return rounded(pos.x, pos.y, pos.z, req.yaw)
  const target = ctx.piece(targetId)
  if (!target || PIECES[target.piece].group === 'world') return null
  if (EXPLOSIVES[piece]) {
    const onFace = !EXPLOSIVES[target.piece] && distanceToPiece(target, pos.x, pos.y, pos.z) <= FACE_SLACK
    return onFace ? rounded(pos.x, pos.y, pos.z, req.yaw) : null
  }
  // La puerta se mueve y los explosivos desaparecen.
  if (target.piece === PieceKind.Door || EXPLOSIVES[target.piece]) return null
  const colliders = pieceColliders(target)
  const only: CollisionWorld = {
    size: ctx.world.size, ground: () => null, water: () => null, forEachCollider: (_x0, _z0, _x1, _z1, cb) => { colliders.forEach(cb) },
  }
  const y = surfaceBelow(only, pos.x, pos.y, pos.z, SURFACE_SLACK, SURFACE_SLACK)
  if (y === null) return null
  const at = rounded(pos.x, y, pos.z, req.yaw)
  // Las cuatro esquinas también tienen que quedar sobre algo a esa altura, sea o no la misma pieza.
  const { hx, hz } = PIECES[piece]
  const cos = Math.cos(at.yaw)
  const sin = Math.sin(at.yaw)
  for (const [lx, lz] of [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]) {
    const x = at.x + (lx * cos + lz * sin) * 0.8
    const z = at.z + (lz * cos - lx * sin) * 0.8
    if (surfaceBelow(ctx.world, x, y, z, 0.05, 0.05) === null) return null
  }
  return at
}

function reject(code: ActionCode, transform: Transform | null): Placement {
  return { ok: false, code, transform }
}

/** Redondeado a f32: lo que valida el servidor es exactamente lo que llega en `BuildAdd`. */
function rounded(x: number, y: number, z: number, yaw: number): Transform {
  const turn = Math.PI * 2
  return {
    x: Math.fround(x), y: Math.fround(y), z: Math.fround(z),
    yaw: Math.fround(yaw - Math.round(yaw / turn) * turn),
  }
}

/** Terreno en esquinas, medios de los lados y centro de la caja que contiene a la pieza. `null` si falta el sector. */
function surveyTerrain(
  world: CollisionWorld, at: Transform, def: PieceDef,
): { lowest: number; highest: number; center: number; wet: boolean } | null {
  const cos = Math.cos(at.yaw)
  const sin = Math.sin(at.yaw)
  let lowest = Infinity
  let highest = -Infinity
  let center = 0
  let wet = false
  for (let i = -1; i <= 1; i++) {
    for (let k = -1; k <= 1; k++) {
      const lx = def.centerX + i * def.hx
      const lz = def.centerZ + k * def.hz
      const x = at.x + lx * cos + lz * sin
      const z = at.z + lz * cos - lx * sin
      const ground = world.ground(x, z)
      if (ground === null) return null
      const water = world.water(x, z)
      if (water !== null && water > ground) wet = true
      lowest = Math.min(lowest, ground)
      highest = Math.max(highest, ground)
      if (i === 0 && k === 0) center = ground
    }
  }
  return { lowest, highest, center, wet }
}

/** Una pieza parada, sin las puntas que se meten en la de al lado. */
function trimmed(c: PieceCollider): PieceCollider {
  return c.kind === 'box' ? { ...c, hx: c.hx - CORNER } : c
}

/** Primero piezas, después árboles y rocas, después jugadores. */
function findObstacle(ctx: PlacementContext, req: PlacementRequest, at: Transform, onTerrain: boolean): ActionCode {
  const { piece, targetId } = req
  const placed: PlacedPiece = { id: 0, piece, pos: at, yaw: at.yaw }
  const volumes = pieceVolumes(placed)
  const vertical = VERTICALS.includes(piece)
  const sloped = piece === PieceKind.Stairs || piece === PieceKind.Roof
  const placedBox = sloped ? placedCollider(placed) : null

  let occupied = false
  // Un explosivo va pegado a la pieza: nunca estorba.
  if (!EXPLOSIVES[piece]) ctx.forEachPiece(at.x, at.z, PIECE_REACH * 2, (other) => {
    // La puerta va adentro de su marco.
    if (occupied || (piece === PieceKind.Door && other.id === targetId)) return
    if (placedBox && (other.piece === PieceKind.Stairs || other.piece === PieceKind.Roof)) {
      occupied = shapesOverlap(placedBox, placedCollider(other), OVERLAP)
      return
    }
    const both = vertical && VERTICALS.includes(other.piece)
    for (const c of pieceVolumes(other)) {
      occupied ||= volumes.some((v) => (both ? shapesOverlap(trimmed(v), trimmed(c), OVERLAP) : shapesOverlap(v, c, OVERLAP)))
    }
  })
  if (occupied) return ActionCode.Occupied

  let obstructed = false
  ctx.world.forEachCollider(at.x - PIECE_REACH, at.z - PIECE_REACH, at.x + PIECE_REACH, at.z + PIECE_REACH, (c) => {
    if (obstructed || c.kind !== 'cylinder') return
    obstructed = volumes.some((v) =>
      // Una piedra que queda enterrada bajo el piso no molesta.
      c.y + c.height > (onTerrain ? v.y + v.hy : v.y - v.hy) && c.y < v.y + v.hy && flatDistanceTo(v, c.x, c.z) < c.radius)
  })
  if (obstructed) return ActionCode.Obstructed

  let inWay = false
  const solid: PieceCollider[] = []
  forEachPieceCollider(placed, (c) => { if (c.kind === 'prism' || !c.passable) solid.push(c) })
  ctx.forEachPlayer((p) => {
    // Al que está parado donde sube un piso bajito, el escalón automático lo levanta.
    const feet = onTerrain ? p.y + STEP_HEIGHT : p.y
    inWay ||= solid.some((c) => feet < c.y + c.hy - 0.01 && p.y + playerHeight(p) > c.y - c.hy + 0.01 &&
      flatDistanceTo(c, p.x, p.z) < PLAYER_RADIUS - 0.01)
  })
  return inWay ? ActionCode.PlayerInWay : ActionCode.Ok
}

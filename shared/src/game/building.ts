/**
 * Piezas, encastre y reglas para construir. Sumar una pieza = agregarla a `PIECES`; sumar un nivel =
 * agregarlo a `Tier` y a las tablas de costo y vida. `validatePlacement` no nombra ninguna pieza.
 *
 * `pos` de una pieza es el origen de su modelo: en el cimiento, el centro de la base del marco (el piso
 * queda `FLOOR_HEIGHT` más arriba); en la pared, el centro de la base.
 */
import { ActionCode, ItemId, PieceKind, Tier } from '../protocol/enums.ts'
import type { BuildPiece } from '../protocol/messages.ts'
import { PLAYER_RADIUS, STEP_HEIGHT, playerHeight } from '../sim/player.ts'
import type { BoxCollider, Collider, CollisionWorld } from '../sim/types.ts'
import { countItem, takeItem } from './inventory.ts'
import type { Inventory } from './inventory.ts'

export const PIECE_SIZE = 3
export const WALL_HEIGHT = 3
export const WALL_THICKNESS = 0.2
/** Del marco del cimiento (que apoya en el punto más alto del terreno) al piso: se sube caminando. */
export const FLOOR_HEIGHT = 0.3
/** Cuánto bajan los pilotes desde el marco. */
export const PILE_DEPTH = 1.5
/** Desnivel máximo del terreno bajo un cimiento. */
export const MAX_FOUNDATION_DROP = 1.2
/** Distancia máxima de los pies del que construye a `pos`. */
export const BUILD_RANGE = 6
/** Dos piezas se pueden pisar hasta esto (las esquinas de dos paredes se pisan 0,1 m). */
const OVERLAP = 0.12

export interface Transform {
  x: number
  y: number
  z: number
  yaw: number
}

export interface Cost {
  item: ItemId
  count: number
}

export interface PieceDef {
  /** Medias medidas de la caja y altura de su centro respecto de `pos`. */
  hx: number
  hy: number
  hz: number
  centerY: number
  /** `true` = va también suelta sobre el terreno y siempre tiene que apoyarse en él. */
  onTerrain: boolean
  /** Por número de socket: qué piezas recibe y dónde quedan, respecto de esta. */
  sockets: readonly Readonly<Partial<Record<PieceKind, Readonly<Transform>>>>[]
  cost: Readonly<Record<Tier, readonly Cost[]>>
  maxHp: Readonly<Record<Tier, number>>
}

const HALF = PIECE_SIZE / 2

/** Lado `i` del cimiento: 0 = adelante (-z local) y sigue girando hacia la izquierda, como el yaw. */
function edge(i: number): Partial<Record<PieceKind, Transform>> {
  const dx = [0, -1, 0, 1][i]
  const dz = [-1, 0, 1, 0][i]
  const yaw = (i * Math.PI) / 2
  return {
    [PieceKind.Foundation]: { x: dx * PIECE_SIZE, y: 0, z: dz * PIECE_SIZE, yaw: 0 },
    [PieceKind.Wall]: { x: dx * HALF, y: FLOOR_HEIGHT, z: dz * HALF, yaw },
  }
}

export const PIECES: Readonly<Record<PieceKind, PieceDef>> = {
  [PieceKind.Foundation]: {
    hx: HALF, hy: (FLOOR_HEIGHT + PILE_DEPTH) / 2, hz: HALF, centerY: (FLOOR_HEIGHT - PILE_DEPTH) / 2,
    onTerrain: true,
    sockets: [edge(0), edge(1), edge(2), edge(3)],
    cost: { [Tier.Wood]: [{ item: ItemId.Wood, count: 40 }] },
    maxHp: { [Tier.Wood]: 250 },
  },
  [PieceKind.Wall]: {
    hx: HALF, hy: WALL_HEIGHT / 2, hz: WALL_THICKNESS / 2, centerY: WALL_HEIGHT / 2,
    onTerrain: false,
    // El socket 4 es «arriba»: 0–3 quedan para los lados de cualquier pieza.
    sockets: [{}, {}, {}, {}, { [PieceKind.Wall]: { x: 0, y: WALL_HEIGHT, z: 0, yaw: 0 } }],
    cost: { [Tier.Wood]: [{ item: ItemId.Wood, count: 30 }] },
    maxHp: { [Tier.Wood]: 250 },
  },
}

/** Lo que viaja en `Build`. En una pieza suelta (`targetId` 0) manda `pos` x/z y `yaw`; la altura sale del terreno. */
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

/** Lo que hay que saber del mundo para validar. Cilindros = árboles y rocas; cajas = piezas. */
export interface PlacementContext {
  world: CollisionWorld
  /** Pies del que construye. */
  builder: { x: number; y: number; z: number }
  inventory: Inventory
  /** Pieza por id, o `null` si no existe. */
  piece(id: number): Pick<BuildPiece, 'piece' | 'pos' | 'yaw'> | null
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

/** Caja de choque de una pieza en ese lugar. */
export function pieceCollider(piece: PieceKind, at: Transform, id: number): BoxCollider {
  const def = PIECES[piece]
  return { kind: 'box', x: at.x, y: at.y + def.centerY, z: at.z, yaw: at.yaw, hx: def.hx, hy: def.hy, hz: def.hz, id }
}

/** Caja de choque de una pieza ya construida, como viaja en `BuildAdd`. */
export function placedCollider(p: Pick<BuildPiece, 'id' | 'piece' | 'pos' | 'yaw'>): BoxCollider {
  return pieceCollider(p.piece, { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw }, p.id)
}

/** Vida de una pieza recién puesta. */
export function pieceMaxHp(piece: PieceKind, tier: Tier): number {
  return PIECES[piece].maxHp[tier]
}

/** ¿Alcanza el inventario para la pieza? */
export function canAfford(inventory: Inventory, piece: PieceKind, tier: Tier = Tier.Wood): boolean {
  return PIECES[piece].cost[tier].every(({ item, count }) => countItem(inventory, item) >= count)
}

/** Inventario con el costo descontado, o `null` si no alcanza (y no se descuenta nada). */
export function payFor(inventory: Inventory, piece: PieceKind, tier: Tier = Tier.Wood): Inventory | null {
  let next: Inventory | null = inventory
  for (const { item, count } of PIECES[piece].cost[tier]) next = next && takeItem(next, item, count)
  return next
}

/**
 * ¿Se puede poner la pieza (nivel madera) ahí? La llaman igual la vista previa y el servidor.
 * Gana el primer motivo de esta lista: `Invalid`, `NoSnap` (sin apoyo), `TooFar`, `Water`, `Slope`,
 * `Occupied` (otra pieza), `Obstructed` (árbol o roca), `PlayerInWay`, `NoResources`.
 */
export function validatePlacement(req: PlacementRequest, ctx: PlacementContext): Placement {
  const { pos } = req
  const def: PieceDef | undefined = PIECES[req.piece]
  if (!def || !Number.isFinite(pos.x + pos.y + pos.z + req.yaw)) return reject(ActionCode.Invalid, null)

  let at: Transform | null
  if (req.targetId === 0) {
    if (!def.onTerrain) return reject(ActionCode.NoSnap, null)
    at = rounded(pos.x, pos.y, pos.z, req.yaw)
  } else {
    const target = ctx.piece(req.targetId)
    at = target && socketTransform(req.piece, target, req.socket)
  }
  if (!at) return reject(ActionCode.NoSnap, null)

  const limit = ctx.world.size / 2 - PIECE_SIZE
  if (Math.abs(at.x) > limit || Math.abs(at.z) > limit) return reject(ActionCode.Invalid, at)

  let terrain: ActionCode = ActionCode.Ok
  if (def.onTerrain) {
    const base = surveyTerrain(ctx.world, at, def)
    if (!base) return reject(ActionCode.Invalid, at)
    if (req.targetId === 0) at.y = Math.fround(base.highest)
    const drop = at.y - base.lowest
    if (base.wet) terrain = ActionCode.Water
    else if (drop > MAX_FOUNDATION_DROP + 1e-3 || base.highest > at.y + FLOOR_HEIGHT) terrain = ActionCode.Slope
  }

  const { builder } = ctx
  if (!(Math.hypot(at.x - builder.x, at.y - builder.y, at.z - builder.z) <= BUILD_RANGE)) {
    return reject(ActionCode.TooFar, at)
  }
  if (terrain !== ActionCode.Ok) return reject(terrain, at)

  const box = pieceCollider(req.piece, at, 0)
  const obstacle = findObstacle(ctx, box, def.onTerrain)
  if (obstacle !== ActionCode.Ok) return reject(obstacle, at)
  if (!canAfford(ctx.inventory, req.piece)) return reject(ActionCode.NoResources, at)
  return { ok: true, transform: at }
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

/** Terreno en esquinas, medios de los lados y centro. `null` si falta el sector. */
function surveyTerrain(
  world: CollisionWorld, at: Transform, def: PieceDef,
): { lowest: number; highest: number; wet: boolean } | null {
  const cos = Math.cos(at.yaw)
  const sin = Math.sin(at.yaw)
  let lowest = Infinity
  let highest = -Infinity
  let wet = false
  for (let i = -1; i <= 1; i++) {
    for (let k = -1; k <= 1; k++) {
      const lx = i * def.hx
      const lz = k * def.hz
      const x = at.x + lx * cos + lz * sin
      const z = at.z + lz * cos - lx * sin
      const ground = world.ground(x, z)
      if (ground === null) return null
      const water = world.water(x, z)
      if (water !== null && water > ground) wet = true
      lowest = Math.min(lowest, ground)
      highest = Math.max(highest, ground)
    }
  }
  return { lowest, highest, wet }
}

/** Primero piezas, después árboles y rocas, después jugadores. */
function findObstacle(ctx: PlacementContext, box: BoxCollider, onTerrain: boolean): ActionCode {
  const top = box.y + box.hy
  const bottom = box.y - box.hy
  const reach = Math.hypot(box.hx, box.hz)
  let piece = false
  let prop = false
  let player = false
  ctx.world.forEachCollider(box.x - reach, box.z - reach, box.x + reach, box.z + reach, (c: Collider) => {
    if (c.kind === 'box') piece ||= boxesOverlap(box, c)
    // Una piedra que queda enterrada bajo el piso no molesta.
    else if (c.y + c.height > (onTerrain ? top : bottom) && c.y < top) prop ||= circleDepth(box, c.x, c.z, c.radius) > 0
  })
  if (piece) return ActionCode.Occupied
  if (prop) return ActionCode.Obstructed
  ctx.forEachPlayer((p) => {
    // Al que está parado donde sube un piso bajito, el escalón automático lo levanta.
    const feet = onTerrain ? p.y + STEP_HEIGHT : p.y
    if (feet < top - 0.01 && p.y + playerHeight(p) > bottom + 0.01) {
      player ||= circleDepth(box, p.x, p.z, PLAYER_RADIUS) > 0.01
    }
  })
  return player ? ActionCode.PlayerInWay : ActionCode.Ok
}

/** Cuánto entra un círculo en la caja vista desde arriba (0 o menos = no la toca). */
function circleDepth(box: BoxCollider, x: number, z: number, radius: number): number {
  const cos = Math.cos(box.yaw)
  const sin = Math.sin(box.yaw)
  const dx = x - box.x
  const dz = z - box.z
  const ex = Math.max(0, Math.abs(dx * cos - dz * sin) - box.hx)
  const ez = Math.max(0, Math.abs(dx * sin + dz * cos) - box.hz)
  return radius - Math.hypot(ex, ez)
}

/** Ejes separadores: se pisan si en todos los ejes entran más que la tolerancia. */
function boxesOverlap(a: BoxCollider, b: BoxCollider): boolean {
  if (a.hy + b.hy - Math.abs(a.y - b.y) <= OVERLAP) return false
  const dx = b.x - a.x
  const dz = b.z - a.z
  const turn = b.yaw - a.yaw
  const cos = Math.abs(Math.cos(turn))
  const sin = Math.abs(Math.sin(turn))
  return overlapAlong(a, dx, dz, a.hx + b.hx * cos + b.hz * sin, a.hz + b.hx * sin + b.hz * cos) &&
    overlapAlong(b, dx, dz, b.hx + a.hx * cos + a.hz * sin, b.hz + a.hx * sin + a.hz * cos)
}

/** Distancia entre centros medida en los ejes de `box`, contra lo que ocupan las dos cajas en cada uno. */
function overlapAlong(box: BoxCollider, dx: number, dz: number, reachX: number, reachZ: number): boolean {
  const cos = Math.cos(box.yaw)
  const sin = Math.sin(box.yaw)
  return reachX - Math.abs(dx * cos - dz * sin) > OVERLAP && reachZ - Math.abs(dx * sin + dz * cos) > OVERLAP
}

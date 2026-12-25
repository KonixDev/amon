/**
 * Tabla de piezas: medidas, encastres, costo y vida por nivel. Sumar una pieza = agregarla a `PIECES`.
 * Un objeto que se coloca (caja, horno, mesa) también es una pieza.
 *
 * `pos` de una pieza es el origen de su modelo: en el cimiento, el centro de la base del marco (el piso
 * queda `FLOOR_HEIGHT` más arriba); en lo vertical y los colocables, el centro de la base; en el piso, el
 * centro de la cara de arriba; en los triángulos, el centro del lado 0, con el cuerpo hacia `+z`; en la
 * puerta, la bisagra.
 */
import { ItemId, PieceKind, Tier } from '../protocol/enums.ts'
import { PLACES } from './items.ts'
import type { Cost } from './items.ts'

export const PIECE_SIZE = 3
export const WALL_HEIGHT = 3
export const WALL_THICKNESS = 0.2
/** Del marco del cimiento (que apoya en el punto más alto del terreno) al piso: se sube caminando. */
export const FLOOR_HEIGHT = 0.3
/** Cuánto bajan los pilotes desde el marco. */
export const PILE_DEPTH = 1.5
export const FLOOR_THICKNESS = 0.2
/** Cuánto sube el techo de `+z` a `-z`. */
export const ROOF_RISE = 1.5
/** Del lado 0 de un triángulo a la punta de enfrente. */
export const TRI_DEPTH = (PIECE_SIZE * Math.sqrt(3)) / 2
/** Huecos, centrados en el ancho; `sill` es la altura del antepecho. */
export const DOOR_OPENING = { width: 1.1, height: 2.2 } as const
export const WINDOW_OPENING = { width: 1.2, height: 1.1, sill: 1.1 } as const
export const DOOR_THICKNESS = 0.08

/** Los niveles, del más débil al más fuerte. El número de `Tier` no sirve para comparar. */
export const TIER_ORDER: readonly Tier[] = [Tier.Twig, Tier.Wood, Tier.Stone, Tier.Metal]

export interface Transform {
  x: number
  y: number
  z: number
  yaw: number
}

/** `structure` se construye con el plano, `placeable` con el objeto en la mano y `world` lo pone el servidor. */
export type PieceGroup = 'structure' | 'placeable' | 'world'

export interface PieceDef {
  group: PieceGroup
  /** Medias medidas de la caja que la contiene y dónde queda su centro respecto de `pos`. */
  hx: number
  hy: number
  hz: number
  centerX: number
  centerY: number
  centerZ: number
  /** `true` = va también suelta sobre el terreno y siempre tiene que apoyarse en él. */
  onTerrain: boolean
  /** Por número de socket: qué piezas recibe y dónde quedan, respecto de esta. */
  sockets: readonly Readonly<Partial<Record<PieceKind, Readonly<Transform>>>>[]
  /** Solo los niveles que esa pieza tiene. */
  cost: Readonly<Partial<Record<Tier, readonly Cost[]>>>
  maxHp: Readonly<Partial<Record<Tier, number>>>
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

const of = (item: ItemId, count: number): readonly Cost[] => [{ item, count }]

/** Costo de los cuatro niveles; `factor` es el tamaño de la pieza comparada con un cimiento. */
function structureCost(factor: number): Record<Tier, readonly Cost[]> {
  return {
    [Tier.Twig]: of(ItemId.Wood, Math.ceil(20 * factor)),
    [Tier.Wood]: of(ItemId.Wood, Math.ceil(120 * factor)),
    [Tier.Stone]: of(ItemId.Stone, Math.ceil(180 * factor)),
    [Tier.Metal]: of(ItemId.Metal, Math.ceil(120 * factor)),
  }
}
const STRUCTURE_HP: Readonly<Record<Tier, number>> = {
  [Tier.Twig]: 10, [Tier.Wood]: 250, [Tier.Stone]: 500, [Tier.Metal]: 1000,
}

type Box = Pick<PieceDef, 'hx' | 'hy' | 'hz' | 'centerX' | 'centerY' | 'centerZ'>
/** Caja apoyada en `pos`, con las medidas enteras. */
const standing = (width: number, height: number, depth: number): Box =>
  ({ hx: width / 2, hy: height / 2, hz: depth / 2, centerX: 0, centerY: height / 2, centerZ: 0 })

/** Pieza que todavía no encastra en nada: los encastres los suma la fase de reglas de construcción. */
const structure = (box: Box, factor: number): PieceDef =>
  ({ group: 'structure', ...box, onTerrain: false, sockets: [], cost: structureCost(factor), maxHp: STRUCTURE_HP })

/** Cuesta el objeto que se tiene en la mano. */
function placeable(piece: PieceKind, box: Box, hp: number): PieceDef {
  const item = Object.values(ItemId).find((id) => PLACES[id] === piece)
  if (item === undefined) throw new Error(`a la pieza ${piece} le falta su objeto en PLACES`)
  return { group: 'placeable', ...box, onTerrain: false, sockets: [], cost: { [Tier.Wood]: of(item, 1) }, maxHp: { [Tier.Wood]: hp } }
}

/** No se construye (sin costo) ni se rompe: la vida es solo lo que viaja. */
const world = (box: Box): PieceDef =>
  ({ group: 'world', ...box, onTerrain: false, sockets: [], cost: {}, maxHp: { [Tier.Wood]: 1000 } })

const WALL = standing(PIECE_SIZE, WALL_HEIGHT, WALL_THICKNESS)
const FOUNDATION_HEIGHT = { hy: (FLOOR_HEIGHT + PILE_DEPTH) / 2, centerY: (FLOOR_HEIGHT - PILE_DEPTH) / 2 }
const FLOOR_BOX: Box = { ...standing(PIECE_SIZE, FLOOR_THICKNESS, PIECE_SIZE), centerY: -FLOOR_THICKNESS / 2 }
const TRI = { hz: TRI_DEPTH / 2, centerZ: TRI_DEPTH / 2 }

export const PIECES: Readonly<Record<PieceKind, PieceDef>> = {
  [PieceKind.Foundation]: {
    ...structure({ ...FLOOR_BOX, ...FOUNDATION_HEIGHT }, 1),
    onTerrain: true,
    sockets: [edge(0), edge(1), edge(2), edge(3)],
    // Precio de la etapa 1 mientras se construya directo en madera (`buildTierOf`): el del contrato es 120.
    cost: { ...structureCost(1), [Tier.Wood]: of(ItemId.Wood, 40) },
  },
  [PieceKind.Wall]: {
    ...structure(WALL, 1),
    // El socket 4 es «arriba»: 0–3 quedan para los lados de cualquier pieza.
    sockets: [{}, {}, {}, {}, { [PieceKind.Wall]: { x: 0, y: WALL_HEIGHT, z: 0, yaw: 0 } }],
    cost: { ...structureCost(1), [Tier.Wood]: of(ItemId.Wood, 30) },
  },
  [PieceKind.FoundationTri]: structure({ ...FLOOR_BOX, ...FOUNDATION_HEIGHT, ...TRI }, 0.5),
  [PieceKind.HalfWall]: structure(standing(PIECE_SIZE, WALL_HEIGHT / 2, WALL_THICKNESS), 0.5),
  [PieceKind.DoorFrame]: structure(WALL, 0.8),
  [PieceKind.WindowFrame]: structure(WALL, 0.8),
  [PieceKind.Floor]: structure(FLOOR_BOX, 0.5),
  [PieceKind.FloorTri]: structure({ ...FLOOR_BOX, ...TRI }, 0.25),
  [PieceKind.Roof]: structure(standing(PIECE_SIZE, ROOF_RISE, PIECE_SIZE), 1),
  [PieceKind.Stairs]: structure(standing(PIECE_SIZE, WALL_HEIGHT, PIECE_SIZE), 1),
  [PieceKind.Door]: {
    ...structure({ ...standing(DOOR_OPENING.width, DOOR_OPENING.height, DOOR_THICKNESS), centerX: DOOR_OPENING.width / 2 }, 1),
    cost: { [Tier.Wood]: of(ItemId.Wood, 60), [Tier.Metal]: of(ItemId.Metal, 80) },
    maxHp: { [Tier.Wood]: 200, [Tier.Metal]: 800 },
  },

  [PieceKind.SmallBox]: placeable(PieceKind.SmallBox, standing(0.9, 0.5, 0.5), 150),
  [PieceKind.LargeBox]: placeable(PieceKind.LargeBox, standing(1.7, 0.8, 0.8), 300),
  [PieceKind.SleepingBag]: placeable(PieceKind.SleepingBag, standing(0.8, 0.15, 2), 100),
  [PieceKind.ToolCupboard]: placeable(PieceKind.ToolCupboard, standing(1, 2, 0.5), 200),
  [PieceKind.Campfire]: placeable(PieceKind.Campfire, standing(0.9, 0.35, 0.9), 100),
  [PieceKind.Furnace]: placeable(PieceKind.Furnace, standing(1.1, 1.5, 1.1), 300),
  [PieceKind.Workbench1]: placeable(PieceKind.Workbench1, standing(2, 1, 0.9), 400),
  [PieceKind.Workbench2]: placeable(PieceKind.Workbench2, standing(2, 1, 0.9), 400),
  [PieceKind.Workbench3]: placeable(PieceKind.Workbench3, standing(2, 1, 0.9), 400),
  [PieceKind.Lantern]: placeable(PieceKind.Lantern, standing(0.2, 0.35, 0.2), 50),
  // Más que lo que se le puede pegar antes de que explote: no se desarman a golpes.
  [PieceKind.HomemadeBomb]: placeable(PieceKind.HomemadeBomb, standing(0.3, 0.2, 0.2), 100),
  [PieceKind.ExplosiveCharge]: placeable(PieceKind.ExplosiveCharge, standing(0.35, 0.25, 0.15), 100),

  [PieceKind.Recycler]: world(standing(1.6, 1.6, 1)),
  [PieceKind.ScrapCrate]: world(standing(1, 0.6, 0.6)),
}

/** Nivel con el que se pone una pieza. */
export function buildTierOf(_piece: PieceKind): Tier {
  return Tier.Wood
}

/** Vida de una pieza recién puesta. 0 si no tiene ese nivel. */
export function pieceMaxHp(piece: PieceKind, tier: Tier): number {
  return PIECES[piece].maxHp[tier] ?? 0
}

/** Lo que cuesta, o `null` si no se construye en ese nivel. */
export function pieceCost(piece: PieceKind, tier: Tier = buildTierOf(piece)): readonly Cost[] | null {
  return PIECES[piece].cost[tier] ?? null
}

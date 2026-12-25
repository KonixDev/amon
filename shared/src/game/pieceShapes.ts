/** Formas de choque de cada pieza y cuentas de geometría sobre ellas. Las medidas están en `pieces.ts`. */
import { PieceKind, PieceState } from '../protocol/enums.ts'
import type { BuildPiece } from '../protocol/messages.ts'
import { PRISM_NX, PRISM_NZ } from '../sim/types.ts'
import type { BoxCollider, PrismCollider } from '../sim/types.ts'
import {
  DOOR_OPENING, PIECES, PIECE_SIZE, ROOF_RISE, TRI_DEPTH, WALL_HEIGHT, WALL_THICKNESS, WINDOW_OPENING,
} from './pieces.ts'

export type PieceCollider = BoxCollider | PrismCollider
/** Lo que hace falta de una pieza para saber dónde está y si la puerta está abierta. */
export type PlacedPiece = Pick<BuildPiece, 'id' | 'piece' | 'pos' | 'yaw'> & { state?: number }

/** De `pos` a la punta más lejana de una pieza: cuánto agrandar una búsqueda por `pos`. */
export const PIECE_REACH = TRI_DEPTH + WALL_THICKNESS

const STEPS = 8
/** Un escalón de la escalera es más grueso que su salto: no queda luz entre uno y otro. */
const STAIR_THICKNESS = 0.45
const ROOF_THICKNESS = 0.25

/** Forma en los ejes de la pieza, con el centro respecto de `pos`. */
type Shape =
  | { kind: 'box'; x: number; y: number; z: number; hx: number; hy: number; hz: number }
  | { kind: 'prism'; x: number; y: number; z: number; inner: number; hy: number }

/** Caja entre dos alturas, en el plano de la pared. */
const panel = (x: number, width: number, bottom: number, top: number): Shape =>
  ({ kind: 'box', x, y: (bottom + top) / 2, z: 0, hx: width / 2, hy: (top - bottom) / 2, hz: WALL_THICKNESS / 2 })

/** Pared con un hueco centrado: los dos costados, el dintel y el antepecho si tiene. */
function frame({ width, height }: { width: number; height: number }, sill: number): Shape[] {
  const side = (PIECE_SIZE - width) / 2
  const at = (width + side) / 2
  const top = sill + height
  const shapes = [panel(-at, side, 0, WALL_HEIGHT), panel(at, side, 0, WALL_HEIGHT), panel(0, width, top, WALL_HEIGHT)]
  if (sill > 0) shapes.push(panel(0, width, 0, sill))
  return shapes
}

/** Escalones de +z a -z; `topOf(i)` es la cara de arriba del escalón `i` y ninguno baja de `floor`. */
function steps(topOf: (i: number) => number, thickness: number, floor: number): Shape[] {
  const depth = PIECE_SIZE / STEPS
  return Array.from({ length: STEPS }, (_, i) => {
    const top = topOf(i)
    const bottom = Math.max(floor, top - thickness)
    return {
      kind: 'box', x: 0, y: (top + bottom) / 2, z: PIECE_SIZE / 2 - (i + 0.5) * depth,
      hx: PIECE_SIZE / 2, hy: (top - bottom) / 2, hz: depth / 2,
    }
  })
}

const whole = (piece: PieceKind): Shape[] => {
  const { hx, hy, hz, centerX, centerY, centerZ } = PIECES[piece]
  return [{ kind: 'box', x: centerX, y: centerY, z: centerZ, hx, hy, hz }]
}
const triangle = (piece: PieceKind): Shape[] => {
  const { hy, centerY } = PIECES[piece]
  return [{ kind: 'prism', x: 0, y: centerY, z: TRI_DEPTH / 3, inner: TRI_DEPTH / 3, hy }]
}

/** Lo que no es una caja entera. */
const SHAPES: Readonly<Partial<Record<PieceKind, readonly Shape[]>>> = {
  [PieceKind.FoundationTri]: triangle(PieceKind.FoundationTri),
  [PieceKind.FloorTri]: triangle(PieceKind.FloorTri),
  [PieceKind.DoorFrame]: frame(DOOR_OPENING, 0),
  [PieceKind.WindowFrame]: frame(WINDOW_OPENING, WINDOW_OPENING.sill),
  [PieceKind.Stairs]: steps((i) => ((i + 1) * WALL_HEIGHT) / STEPS, STAIR_THICKNESS, 0),
  // El plano inclinado pasa por el medio de cada escalón. Bajo el borde entra apenas en la pared.
  [PieceKind.Roof]: steps((i) => ((i + 0.5) * ROOF_RISE) / STEPS, ROOF_THICKNESS, -WALL_THICKNESS / 2),
}
const BOXES = new Map(Object.values(PieceKind).map((piece) => [piece, whole(piece)]))
/** Los que se pisan sin que frenen; un tiro sí les pega. */
const PASSABLE: readonly PieceKind[] = [PieceKind.Lantern, PieceKind.SleepingBag]

const shapesOf = (piece: PieceKind): readonly Shape[] => SHAPES[piece] ?? BOXES.get(piece) ?? []

function placeShape(shape: Shape, p: PlacedPiece, yaw: number): PieceCollider {
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  const x = p.pos.x + shape.x * cos + shape.z * sin
  const y = p.pos.y + shape.y
  const z = p.pos.z + shape.z * cos - shape.x * sin
  return shape.kind === 'prism'
    ? { kind: 'prism', x, y, z, yaw, inner: shape.inner, hy: shape.hy, id: p.id }
    : { kind: 'box', x, y, z, yaw, hx: shape.hx, hy: shape.hy, hz: shape.hz, id: p.id }
}

/** Todas las formas que chocan de una pieza ya puesta. La puerta abierta gira 90° hacia su +z. */
export function forEachPieceCollider(p: PlacedPiece, cb: (c: PieceCollider) => void): void {
  const open = p.piece === PieceKind.Door && ((p.state ?? 0) & PieceState.Open) !== 0
  const yaw = open ? p.yaw - Math.PI / 2 : p.yaw
  const passable = PASSABLE.includes(p.piece)
  for (const shape of shapesOf(p.piece)) {
    const c = placeShape(shape, p, yaw)
    if (passable && c.kind === 'box') c.passable = true
    cb(c)
  }
}

/** Lo mismo, en una lista para guardar: se calcula una vez por pieza y cada vez que cambia su `state`. */
export function pieceColliders(p: PlacedPiece): PieceCollider[] {
  const list: PieceCollider[] = []
  forEachPieceCollider(p, (c) => { list.push(c) })
  return list
}

/** Las que ocupan un lugar entero: los marcos con su hueco, y la puerta, fina, el espesor del marco. */
const FILLED = new Map<PieceKind, readonly Shape[]>([
  [PieceKind.DoorFrame, whole(PieceKind.DoorFrame)], [PieceKind.WindowFrame, whole(PieceKind.WindowFrame)],
  [PieceKind.Door, [panel(DOOR_OPENING.width / 2, DOOR_OPENING.width, 0, DOOR_OPENING.height)]],
])

/** Lo que ocupa para las demás, que no siempre es lo que choca. */
export function pieceVolumes(p: PlacedPiece): PieceCollider[] {
  return (FILLED.get(p.piece) ?? shapesOf(p.piece)).map((shape) => placeShape(shape, p, p.yaw))
}

/** Las esquinas vistas desde arriba, en orden: x0, z0, x1, z1… */
function corners(c: PieceCollider): number[] {
  const cos = Math.cos(c.yaw)
  const sin = Math.sin(c.yaw)
  const local = c.kind === 'prism'
    ? [[-Math.sqrt(3) * c.inner, -c.inner], [Math.sqrt(3) * c.inner, -c.inner], [0, 2 * c.inner]]
    : [[-c.hx, -c.hz], [c.hx, -c.hz], [c.hx, c.hz], [-c.hx, c.hz]]
  return local.flatMap(([x, z]) => [c.x + x * cos + z * sin, c.z + z * cos - x * sin])
}

/** Cuánto se pisan dos plantas en el eje en que menos se pisan, mirando los lados de `a`. */
function overlapAlong(a: PieceCollider, pa: readonly number[], pb: readonly number[]): number {
  const cos = Math.cos(a.yaw)
  const sin = Math.sin(a.yaw)
  let least = Infinity
  for (let i = 0; i < (a.kind === 'prism' ? 3 : 2); i++) {
    const lx = a.kind === 'prism' ? PRISM_NX[i] : i
    const lz = a.kind === 'prism' ? PRISM_NZ[i] : 1 - i
    const nx = lx * cos + lz * sin
    const nz = lz * cos - lx * sin
    let [minA, maxA, minB, maxB] = [Infinity, -Infinity, Infinity, -Infinity]
    for (let k = 0; k < pa.length; k += 2) {
      const d = pa[k] * nx + pa[k + 1] * nz
      minA = Math.min(minA, d)
      maxA = Math.max(maxA, d)
    }
    for (let k = 0; k < pb.length; k += 2) {
      const d = pb[k] * nx + pb[k + 1] * nz
      minB = Math.min(minB, d)
      maxB = Math.max(maxB, d)
    }
    least = Math.min(least, maxA - minB, maxB - minA)
  }
  return least
}

/** ¿Se pisan más que `slack` en todos los ejes? */
export function shapesOverlap(a: PieceCollider, b: PieceCollider, slack: number): boolean {
  if (a.hy + b.hy - Math.abs(a.y - b.y) <= slack) return false
  const pa = corners(a)
  const pb = corners(b)
  return overlapAlong(a, pa, pb) > slack && overlapAlong(b, pb, pa) > slack
}

/** Distancia en planta de un punto a la forma; 0 si cae adentro. */
export function flatDistanceTo(c: PieceCollider, x: number, z: number): number {
  const points = corners(c)
  const count = points.length
  let inside = true
  let nearest = Infinity
  for (let i = 0; i < count; i += 2) {
    const ax = points[i]
    const az = points[i + 1]
    const ex = points[(i + 2) % count] - ax
    const ez = points[(i + 3) % count] - az
    const px = x - ax
    const pz = z - az
    if (ex * pz - ez * px < 0) inside = false
    const t = Math.max(0, Math.min(1, (px * ex + pz * ez) / (ex * ex + ez * ez)))
    nearest = Math.min(nearest, Math.hypot(px - ex * t, pz - ez * t))
  }
  return inside ? 0 : nearest
}

/** Distancia de un punto a lo más cercano de una pieza, 0 adentro. Para explosiones y para saber en qué se apoya algo. */
export function distanceToPiece(p: PlacedPiece, x: number, y: number, z: number): number {
  let nearest = Infinity
  forEachPieceCollider(p, (c) => {
    nearest = Math.min(nearest, Math.hypot(flatDistanceTo(c, x, z), Math.max(0, Math.abs(y - c.y) - c.hy)))
  })
  return nearest
}

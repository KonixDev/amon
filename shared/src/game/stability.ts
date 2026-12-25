/**
 * Estabilidad: qué sostiene a cada pieza y qué cae si una falta. No se guarda ni viaja: sale de dónde
 * está cada una. Reglas en docs/CONTRATOS.md §14.
 */
import { PieceKind } from '../protocol/enums.ts'
import { DOOR_OPENING, FLOOR_HEIGHT, PIECES, PIECE_SIZE, SQUARE_EDGES, TRI_EDGES, VERTICALS } from './pieces.ts'
import type { Transform } from './pieces.ts'
import { PIECE_REACH, distanceToPiece } from './pieceShapes.ts'
import type { PlacedPiece } from './pieceShapes.ts'

/** Con menos no se puede poner, y lo que baja de acá cae. */
export const MIN_STABILITY = 20
/** Dos encastres a menos de esto son el mismo: cubre el redondeo a f32 de una cadena de piezas. */
const SNAP = 0.05
/** Un objeto se apoya en lo que tenga a menos de esto de su base. */
const REST = 0.03

/** Lugares donde una pieza sostiene a otra. */
const Anchor = { BaseEdge: 0, FloorEdge: 1, Top: 2, Cell: 3, Hinge: 4 } as const
type Anchor = (typeof Anchor)[keyof typeof Anchor]
interface Point { x: number; y: number; z: number }

const isVertical = (piece: PieceKind): boolean => VERTICALS.includes(piece)
const isTri = (piece: PieceKind): boolean => piece === PieceKind.FoundationTri || piece === PieceKind.FloorTri
const isFoundation = (piece: PieceKind): boolean => PIECES[piece].onTerrain
const isFloor = (piece: PieceKind): boolean => piece === PieceKind.Floor || piece === PieceKind.FloorTri

const CENTER: readonly Point[] = [{ x: 0, y: 0, z: 0 }]
const LOW_EDGE: readonly Point[] = [{ x: 0, y: 0, z: PIECE_SIZE / 2 }]
const edgesAt = (piece: PieceKind, y: number): readonly Point[] =>
  (isTri(piece) ? TRI_EDGES : SQUARE_EDGES).map(({ x, z }) => ({ x, y, z }))

/** Dónde sostiene a otras, respecto de su `pos`. */
function anchorsOf(piece: PieceKind): (Point & { anchor: Anchor })[] {
  const as = (anchor: Anchor, points: readonly Point[]) => points.map((p) => ({ ...p, anchor }))
  if (isVertical(piece)) {
    const top = as(Anchor.Top, [{ x: 0, y: PIECES[piece].hy * 2, z: 0 }])
    return piece === PieceKind.DoorFrame ? [...top, ...as(Anchor.Hinge, [{ x: -DOOR_OPENING.width / 2, y: 0, z: 0 }])] : top
  }
  if (!isFoundation(piece) && !isFloor(piece)) return []
  const y = isFoundation(piece) ? FLOOR_HEIGHT : 0
  const edges = as(isFoundation(piece) ? Anchor.BaseEdge : Anchor.FloorEdge, edgesAt(piece, y))
  return isTri(piece) ? edges : [...edges, ...as(Anchor.Cell, [{ x: 0, y, z: 0 }])]
}

/** Dónde se apoya, respecto de su `pos`, y cuánto le llega (en %) según qué la sostiene. */
function needsOf(piece: PieceKind): { points: readonly Point[]; share: Readonly<Partial<Record<Anchor, number>>> } | null {
  if (isVertical(piece)) return { points: CENTER, share: { [Anchor.BaseEdge]: 90, [Anchor.FloorEdge]: 90, [Anchor.Top]: 90 } }
  if (isFloor(piece)) return { points: edgesAt(piece, 0), share: { [Anchor.Top]: 80, [Anchor.FloorEdge]: 60 } }
  if (piece === PieceKind.Roof) return { points: LOW_EDGE, share: { [Anchor.Top]: 80 } }
  if (piece === PieceKind.Stairs) return { points: CENTER, share: { [Anchor.Cell]: 90 } }
  if (piece === PieceKind.Door) return { points: CENTER, share: { [Anchor.Hinge]: 90 } }
  return null
}

const ANCHORS = new Map(Object.values(PieceKind).map((piece) => [piece, anchorsOf(piece)]))
const NEEDS = new Map(Object.values(PieceKind).map((piece) => [piece, needsOf(piece)]))

/** Cosas por punto. Una consulta puede traer de más (mismo casillero), nunca de menos. */
class PointMap<T> {
  private readonly cells = new Map<number, T[]>()
  constructor(private readonly size: number) {}

  private key(ix: number, iy: number, iz: number): number {
    return (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) | 0
  }

  private at({ x, y, z }: Point): number {
    return this.key(Math.floor(x / this.size), Math.floor(y / this.size), Math.floor(z / this.size))
  }

  add(at: Point, value: T): void {
    const key = this.at(at)
    const cell = this.cells.get(key)
    if (cell) cell.push(value)
    else this.cells.set(key, [value])
  }

  remove(at: Point, matches: (value: T) => boolean): void {
    const key = this.at(at)
    const rest = (this.cells.get(key) ?? []).filter((value) => !matches(value))
    if (rest.length > 0) this.cells.set(key, rest)
    else this.cells.delete(key)
  }

  near({ x, y, z }: Point, reach: number, cb: (value: T) => void): void {
    const { size } = this
    for (let ix = Math.floor((x - reach) / size); ix <= Math.floor((x + reach) / size); ix++) {
      for (let iy = Math.floor((y - reach) / size); iy <= Math.floor((y + reach) / size); iy++) {
        for (let iz = Math.floor((z - reach) / size); iz <= Math.floor((z + reach) / size); iz++) {
          for (const value of this.cells.get(this.key(ix, iy, iz)) ?? []) cb(value)
        }
      }
    }
  }
}

interface Node {
  piece: PlacedPiece
  value: number
  /** Qué la sostiene, y cuánto le llega. En un objeto colocable, en qué está apoyado. */
  supports: Map<Node, number>
  dependents: Set<Node>
}
interface Site extends Point { node: Node; anchor: Anchor }

const share = (value: number, percent: number): number => Math.floor((value * percent) / 100)
const isNear = (a: Point, b: Point): boolean =>
  Math.abs(a.x - b.x) <= SNAP && Math.abs(a.y - b.y) <= SNAP && Math.abs(a.z - b.z) <= SNAP

function placePoint(p: Pick<PlacedPiece, 'pos' | 'yaw'>, local: Point): Point {
  const cos = Math.cos(p.yaw)
  const sin = Math.sin(p.yaw)
  return { x: p.pos.x + local.x * cos + local.z * sin, y: p.pos.y + local.y, z: p.pos.z + local.z * cos - local.x * sin }
}

/**
 * Lo construido, con lo que sostiene a cada pieza al día. La tienen el servidor (que manda) y el
 * cliente (para la vista previa). Agregar o sacar cuesta según lo que cambia, no según el mundo.
 */
export class Structures {
  private readonly nodes = new Map<number, Node>()
  private readonly anchors = new PointMap<Site>(0.5)
  private readonly feet = new PointMap<Site>(0.5)
  /** Por `pos`, para saber sobre qué se apoya un objeto. */
  private readonly solids = new PointMap<Node>(4)
  private readonly loose = new PointMap<Node>(4)

  /** De 0 a 100; 0 si no existe. Los objetos y los cimientos, 100. */
  of(id: number): number {
    return this.nodes.get(id)?.value ?? 0
  }

  /** Estabilidad que tendría una pieza puesta ahí. */
  at(piece: PieceKind, at: Transform): number {
    const needs = NEEDS.get(piece)
    if (!needs) return 100
    let best = 0
    this.forEachSupport({ id: 0, piece, pos: at, yaw: at.yaw }, (support, percent) => {
      best = Math.max(best, share(support.value, percent))
    })
    return best
  }

  /** ¿Esa pieza se apoya en alguna de ese tipo? */
  restsOn(id: number, piece: PieceKind): boolean {
    const supports = this.nodes.get(id)?.supports.keys() ?? []
    for (const support of supports) if (support.piece.piece === piece) return true
    return false
  }

  /** Las piezas no se mueven: volver a agregar una que ya está no cambia nada. */
  add(piece: PlacedPiece): void {
    if (this.nodes.has(piece.id)) return
    const node: Node = { piece, value: 0, supports: new Map(), dependents: new Set() }
    this.nodes.set(piece.id, node)
    // Un objeto se busca por lo que tiene debajo; lo demás, por sus encastres.
    if (PIECES[piece.piece].group === 'placeable') {
      this.solids.near(piece.pos, PIECE_REACH + 0.5, (under) => { this.rest(node, under) })
      this.loose.add(piece.pos, node)
    }
    this.loose.near(piece.pos, PIECE_REACH + 0.5, (over) => { this.rest(over, node) })
    this.solids.add(piece.pos, node)

    for (const local of ANCHORS.get(piece.piece) ?? []) {
      const at = { ...placePoint(piece, local), node, anchor: local.anchor }
      this.feet.near(at, SNAP, (foot) => {
        const percent = NEEDS.get(foot.node.piece.piece)?.share[at.anchor]
        if (foot.node !== node && percent !== undefined && isNear(at, foot)) this.link(foot.node, node, percent)
      })
      this.anchors.add(at, at)
    }
    const needs = NEEDS.get(piece.piece)
    if (needs) {
      this.forEachSupport(piece, (support, percent) => { this.link(node, support, percent) })
      for (const local of needs.points) {
        const at = placePoint(piece, local)
        this.feet.add(at, { ...at, node, anchor: Anchor.Cell })
      }
    }
    node.value = needs ? this.best(node) : 100
    this.spread([node])
  }

  /**
   * Saca piezas y devuelve las que se quedan sin apoyo, sin sacarlas: hay que llamarla otra vez con
   * esas. Lo que ya estaba en el aire (una partida vieja) no cae hasta que le saquen algo.
   */
  remove(ids: Iterable<number>): number[] {
    const gone = new Set<Node>()
    for (const id of ids) {
      const node = this.nodes.get(id)
      if (!node) continue
      gone.add(node)
      this.forget(node)
    }
    // Primero se duda de todo lo que pudo haber sacado su valor de lo que ya no está: así dos pisos
    // que se tocan no se sostienen entre ellos.
    const doubt = new Set<Node>()
    const queue = [...gone]
    for (let node = queue.pop(); node; node = queue.pop()) {
      for (const over of node.dependents) {
        if (gone.has(over) || doubt.has(over) || !NEEDS.get(over.piece.piece)) continue
        if (share(node.value, over.supports.get(node) ?? 0) !== over.value) continue
        doubt.add(over)
        queue.push(over)
      }
    }
    const touched = new Set<Node>()
    for (const node of gone) {
      for (const over of node.dependents) {
        over.supports.delete(node)
        if (!gone.has(over)) touched.add(over)
      }
      for (const support of node.supports.keys()) support.dependents.delete(node)
    }
    for (const node of doubt) node.value = 0
    for (const node of doubt) node.value = this.best(node)
    this.spread([...doubt])

    const fallen = new Set([...doubt].filter((node) => node.value < MIN_STABILITY))
    // Los objetos caen con lo último que tenían debajo. Las cajas apiladas, en cadena.
    const lost = [...touched, ...[...fallen].flatMap((node) => [...node.dependents])]
    for (let node = lost.pop(); node; node = lost.pop()) {
      if (NEEDS.get(node.piece.piece) || fallen.has(node)) continue
      if ([...node.supports.keys()].some((support) => !fallen.has(support))) continue
      fallen.add(node)
      lost.push(...node.dependents)
    }
    return Array.from(fallen, (node) => node.piece.id)
  }

  private forEachSupport(piece: PlacedPiece, cb: (support: Node, percent: number) => void): void {
    const needs = NEEDS.get(piece.piece)
    if (!needs) return
    for (const local of needs.points) {
      const at = placePoint(piece, local)
      this.anchors.near(at, SNAP, (site) => {
        const percent = needs.share[site.anchor]
        if (percent !== undefined && site.node.piece.id !== piece.id && isNear(at, site)) cb(site.node, percent)
      })
    }
  }

  private link(over: Node, support: Node, percent: number): void {
    over.supports.set(support, Math.max(percent, over.supports.get(support) ?? 0))
    support.dependents.add(over)
  }

  private rest(over: Node, under: Node): void {
    const { pos } = over.piece
    if (over !== under && !under.supports.has(over) && distanceToPiece(under.piece, pos.x, pos.y, pos.z) <= REST) this.link(over, under, 100)
  }

  private best(node: Node): number {
    let best = 0
    for (const [support, percent] of node.supports) best = Math.max(best, share(support.value, percent))
    return best
  }

  /** Lleva para arriba lo que haya mejorado. */
  private spread(queue: Node[]): void {
    for (let node = queue.pop(); node; node = queue.pop()) {
      for (const over of node.dependents) {
        if (!NEEDS.get(over.piece.piece)) continue
        const value = share(node.value, over.supports.get(node) ?? 0)
        if (value <= over.value) continue
        over.value = value
        queue.push(over)
      }
    }
  }

  private forget(node: Node): void {
    const { piece } = node
    this.nodes.delete(piece.id)
    this.solids.remove(piece.pos, (other) => other === node)
    this.loose.remove(piece.pos, (other) => other === node)
    for (const local of ANCHORS.get(piece.piece) ?? []) {
      this.anchors.remove(placePoint(piece, local), (site) => site.node === node)
    }
    for (const local of NEEDS.get(piece.piece)?.points ?? []) {
      this.feet.remove(placePoint(piece, local), (site) => site.node === node)
    }
  }
}

function structuresOf(pieces: Iterable<PlacedPiece>): Structures {
  const all = new Structures()
  for (const piece of pieces) all.add(piece)
  return all
}

/** Estabilidad de cada pieza de una base, por id. */
export function stabilityOf(pieces: Iterable<PlacedPiece>): Map<number, number> {
  const list = [...pieces]
  const all = structuresOf(list)
  return new Map(list.map(({ id }) => [id, all.of(id)]))
}

/** Qué cae al sacar una pieza de una base, sin contarla a ella. */
export function collapseAfter(pieces: Iterable<PlacedPiece>, removed: number): number[] {
  return structuresOf(pieces).remove([removed])
}

/** Qué piezas lleva cada escena, en metros respecto del centro. */
import { PIECES } from '@amon/shared/game'
import { PieceKind, PieceState, Tier } from '@amon/shared/protocol'

export interface ScenePiece { id: number; piece: PieceKind; tier: Tier; x: number; y: number; z: number; yaw: number; state: number }
const TIERS = [Tier.Twig, Tier.Wood, Tier.Stone, Tier.Metal] as const
const PLACEABLES = Object.values(PieceKind).filter((k) => PIECES[k].group !== 'structure')
const FLOOR = 0.3

function builder(): { list: ScenePiece[]; add(piece: PieceKind, tier: Tier, x: number, y: number, z: number, yaw?: number, state?: number): void } {
  const list: ScenePiece[] = []
  return { list, add: (piece, tier, x, y, z, yaw = 0, state = 0) => { list.push({ id: list.length + 1, piece, tier, x, y, z, yaw, state }) } }
}

/** `total` piezas mezcladas, a lo ancho y en dos pisos: el frente queda en z = 0 y crece hacia −z. */
export function buildBase(total: number): ScenePiece[] {
  const { list, add } = builder()
  const vertical = [PieceKind.Wall, PieceKind.WindowFrame, PieceKind.Wall, PieceKind.DoorFrame, PieceKind.HalfWall] as const
  for (let i = 0; i < 64; i++) {
    const cx = ((i % 8) - 3.5) * 3
    const cz = -1.5 - Math.floor(i / 8) * 3
    const tier = TIERS[i % 4] ?? Tier.Wood
    const next = TIERS[(i + 1 + Math.floor(i / 8)) % 4] ?? Tier.Wood
    add(PieceKind.Foundation, tier, cx, 0, cz)
    add(PieceKind.Floor, next, cx, FLOOR + 3, cz)
    for (const storey of [0, 1]) {
      const y = FLOOR + storey * 3
      const front = vertical[(i + storey) % 5] ?? PieceKind.Wall
      add(front, next, cx, y, cz + 1.5, Math.PI)
      add(vertical[(i + 2 + storey) % 5] ?? PieceKind.Wall, tier, cx - 1.5, y, cz, Math.PI / 2)
      if (front === PieceKind.DoorFrame) add(PieceKind.Door, i % 2 ? Tier.Metal : Tier.Wood, cx + 0.55, y, cz + 1.5, Math.PI, i % 3 ? 0 : PieceState.Open)
    }
    add(i % 7 === 3 ? PieceKind.Stairs : PieceKind.Roof, tier, cx, FLOOR + 6, cz)
  }
  for (let k = 0; list.length < total; k++) {
    const cell = (k * 5) % 64
    const piece = PLACEABLES[k % PLACEABLES.length] ?? PieceKind.SmallBox
    add(piece, Tier.Wood, ((cell % 8) - 3.5) * 3, FLOOR + (k % 2) * 3, -1.5 - Math.floor(cell / 8) * 3, (k % 4) * Math.PI / 2, k % 2 ? PieceState.On : 0)
  }
  return list.slice(0, total)
}

/** Una casa de 4 × 1 celdas, cada una de un nivel; las puertas abiertas y cerradas, con cerradura. */
export function buildHouse(): ScenePiece[] {
  const { list, add } = builder()
  for (const [i, tier] of TIERS.entries()) {
    const x = (i - 1.5) * 3
    add(PieceKind.Foundation, tier, x, 0, 0)
    const front = i === 1 || i === 3 ? PieceKind.DoorFrame : PieceKind.WindowFrame
    add(front, tier, x, FLOOR, 1.5, Math.PI)
    if (front === PieceKind.DoorFrame) {
      // El marco mira a +z: su `-0,55` local queda del otro lado.
      add(PieceKind.Door, tier, x + 0.55, FLOOR, 1.5, Math.PI, i === 1 ? PieceState.Open | PieceState.HasLock : PieceState.HasLock | PieceState.Locked)
    }
    add(PieceKind.Wall, tier, x, FLOOR, -1.5)
    if (i === 0) add(PieceKind.Wall, tier, x - 1.5, FLOOR, 0, Math.PI / 2)
    if (i === 3) add(PieceKind.HalfWall, tier, x + 1.5, FLOOR, 0, -Math.PI / 2)
    if (i < 3) add(PieceKind.Floor, tier, x, FLOOR + 3, 0)
    if (i === 0 || i === 2) add(PieceKind.Roof, tier, x, FLOOR + 3, 0)
    add(PieceKind.FoundationTri, tier, x, 0, 1.5)
  }
  add(PieceKind.Stairs, Tier.Wood, 7.5, 0, 0)
  add(PieceKind.Furnace, Tier.Wood, 0.9, FLOOR, -0.7, Math.PI, PieceState.On)
  add(PieceKind.ExplosiveCharge, Tier.Wood, 0.95, 1.6, 1.6, Math.PI)
  add(PieceKind.HomemadeBomb, Tier.Wood, 5.6, 1.6, 1.6, Math.PI)
  return list
}

/** Todos los colocables y lo del mundo, en dos filas mirando a +z sobre un piso de madera. */
export function buildPlaceables(state: number): ScenePiece[] {
  const { list, add } = builder()
  for (let i = 0; i < 10; i++) add(PieceKind.Foundation, Tier.Wood, (i % 5 - 2) * 3, 0, -Math.floor(i / 5) * 3)
  for (const [i, piece] of PLACEABLES.entries()) {
    const locked = piece === PieceKind.LargeBox || piece === PieceKind.ToolCupboard ? PieceState.HasLock | PieceState.Locked : 0
    add(piece, Tier.Wood, (i % 7 - 3) * 2.15, FLOOR, i < 7 ? 0.8 : -2.2, Math.PI, state | locked)
  }
  return list
}

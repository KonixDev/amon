/** Contenedores: cuánto entra en cada uno, qué se puede poner y con qué aparece la caja de chatarra. */
import { ItemId, PieceKind, Side } from '../protocol/enums.ts'
import { ANY_SLOT } from '../protocol/messages.ts'
import { addItem, createInventory, moveItem, transfer } from './inventory.ts'
import type { Inventory } from './inventory.ts'

export const CONTAINER_SLOTS: Readonly<Partial<Record<PieceKind, number>>> = {
  [PieceKind.SmallBox]: 12,
  [PieceKind.LargeBox]: 30,
  [PieceKind.ToolCupboard]: 24,
  [PieceKind.Campfire]: 4,
  [PieceKind.Furnace]: 6,
  [PieceKind.Recycler]: 12,
  [PieceKind.ScrapCrate]: 6,
}
/** Reciclador: las primeras son la entrada y el resto, la salida. */
export const RECYCLER_INPUTS = 6

/** Un contenedor vacío; `null` si la pieza no guarda nada. */
export function createContainer(piece: PieceKind): Inventory | null {
  const slots = CONTAINER_SLOTS[piece]
  return slots === undefined ? null : createInventory(slots)
}

/** En cuántas casillas, desde la primera, puede dejar cosas un jugador. De todas se puede sacar. */
export function openSlots(piece: PieceKind): number {
  if (piece === PieceKind.ScrapCrate) return 0
  return piece === PieceKind.Recycler ? RECYCLER_INPUTS : CONTAINER_SLOTS[piece] ?? 0
}

/** Los campos de `Transfer`. */
export interface TransferRequest {
  fromSide: Side
  from: number
  toSide: Side
  to: number
  count: number
}

/**
 * Lo que pide `Transfer` con un contenedor abierto. Mover adentro del mismo lado es `moveItem`; ahí `ANY_SLOT`
 * no significa nada. `null` si no se puede o no cambia nada.
 */
export function applyTransfer(
  own: Inventory, container: Inventory, piece: PieceKind, { fromSide, from, toSide, to, count }: TransferRequest,
): { own: Inventory; container: Inventory } | null {
  const open = openSlots(piece)
  if (fromSide === toSide) {
    if (fromSide === Side.Own) {
      const moved = moveItem(own, from, to, count)
      return moved && { own: moved, container }
    }
    // Lo que se intercambia cae en `from`: también tiene que ser una casilla donde se pueda dejar.
    if (to >= open || (from >= open && to < container.length && container[to]?.item !== ItemId.None)) return null
    const moved = moveItem(container, from, to, count)
    return moved && { own, container: moved }
  }
  if (toSide === Side.Container) {
    const done = transfer(own, container, from, to, count, 0, open)
    return done && { own: done.from, container: done.to }
  }
  const target = to === ANY_SLOT ? undefined : own[to]
  // A una casilla ocupada por otra cosa se intercambia: eso también es dejar algo en el contenedor.
  if (target && target.item !== ItemId.None && target.item !== container[from]?.item && from >= open) return null
  const done = transfer(container, own, from, to, count)
  return done && { own: done.to, container: done.from }
}

/** La caja de chatarra se vuelve a llenar a este tiempo de vaciarse, sin nadie a esta distancia. */
export const SCRAP_CRATE_REFILL_MS = 10 * 60_000
export const SCRAP_CRATE_CLEAR_RANGE = 20
const CRATE_SCRAP = [20, 40] as const
const CRATE_BONUS = [5, 15] as const
/** Cada cuánto trae, además, tela o metal (la mitad de las veces cada uno). */
const CRATE_BONUS_CHANCE = 0.4

/** Contenido nuevo de una `ScrapCrate`. `random` da de 0 a 1 sin llegar a 1. */
export function fillScrapCrate(random: () => number): Inventory {
  const between = ([min, max]: readonly [number, number]): number => min + Math.floor(random() * (max - min + 1))
  const crate = addItem(createInventory(CONTAINER_SLOTS[PieceKind.ScrapCrate]), ItemId.Scrap, between(CRATE_SCRAP)).inventory
  if (random() >= CRATE_BONUS_CHANCE) return crate
  return addItem(crate, random() < 0.5 ? ItemId.Cloth : ItemId.Metal, between(CRATE_BONUS)).inventory
}

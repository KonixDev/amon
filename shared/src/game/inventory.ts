/**
 * Inventario de 30 casillas (0–5 = barra rápida). Funciones puras: devuelven un inventario nuevo y
 * nunca crean ni pierden unidades. Las que pueden fallar devuelven `null` y no cambian nada.
 */
import { ItemId } from '../protocol/enums.ts'
import { INVENTORY_SLOTS } from '../protocol/messages.ts'
import type { InventorySlot } from '../protocol/messages.ts'
import { ITEMS } from './items.ts'

/** Casillas de la barra rápida: de 0 a `BELT_SLOTS - 1`. */
export const BELT_SLOTS = 6

/** Siempre `INVENTORY_SLOTS` casillas; la vacía es `{ item: None, count: 0, extra: 0 }`. */
export type Inventory = readonly Readonly<InventorySlot>[]

const EMPTY: Readonly<InventorySlot> = Object.freeze({ item: ItemId.None, count: 0, extra: 0 })

export function createInventory(): Inventory {
  return Array.from({ length: INVENTORY_SLOTS }, () => EMPTY)
}

/** Casilla válida: entero dentro del inventario. */
export function isSlot(index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < INVENTORY_SLOTS
}

function isAmount(count: number): boolean {
  return Number.isInteger(count) && count > 0
}

/** Unidades de un objeto en todo el inventario (sin contar las balas cargadas en un arma). */
export function countItem(inventory: Inventory, item: ItemId): number {
  let total = 0
  for (const slot of inventory) if (slot.item === item) total += slot.count
  return total
}

/** Agrega lo que entre: primero completa pilas y después usa casillas vacías. `extra` = balas cargadas. */
export function addItem(
  inventory: Inventory, item: ItemId, count: number, extra = 0,
): { inventory: Inventory; added: number } {
  const { maxStack } = ITEMS[item]
  if (!isAmount(count) || maxStack === 0) return { inventory, added: 0 }
  const next = inventory.slice()
  let left = count
  if (maxStack > 1) {
    for (let i = 0; i < next.length && left > 0; i++) {
      const slot = next[i]
      const room = slot.item === item ? Math.min(left, maxStack - slot.count) : 0
      if (room <= 0) continue
      next[i] = { ...slot, count: slot.count + room }
      left -= room
    }
  }
  for (let i = 0; i < next.length && left > 0; i++) {
    if (next[i].item !== ItemId.None) continue
    const put = Math.min(left, maxStack)
    next[i] = { item, count: put, extra }
    left -= put
  }
  return { inventory: next, added: count - left }
}

/** Saca `count` unidades de donde haya, empezando por el fondo. `null` si no alcanza. */
export function takeItem(inventory: Inventory, item: ItemId, count: number): Inventory | null {
  if (!isAmount(count) || item === ItemId.None || countItem(inventory, item) < count) return null
  const next = inventory.slice()
  let left = count
  for (let i = next.length - 1; i >= 0 && left > 0; i--) {
    const slot = next[i]
    if (slot.item !== item) continue
    const taken = Math.min(left, slot.count)
    next[i] = taken === slot.count ? EMPTY : { ...slot, count: slot.count - taken }
    left -= taken
  }
  return next
}

/** Saca `count` unidades de una casilla puntual. `null` si no están. */
export function takeFromSlot(inventory: Inventory, index: number, count: number): Inventory | null {
  if (!isSlot(index) || !isAmount(count) || inventory[index].count < count) return null
  const slot = inventory[index]
  const next = inventory.slice()
  next[index] = count === slot.count ? EMPTY : { ...slot, count: slot.count - count }
  return next
}

/**
 * Lo que pide `MoveItem`: a una casilla vacía mueve o parte; a una igual, apila lo que entre; a una
 * distinta, intercambia si se mueve la pila entera. `null` si no se puede o no cambia nada.
 */
export function moveItem(inventory: Inventory, from: number, to: number, count: number): Inventory | null {
  if (!isSlot(from) || !isSlot(to) || from === to || !isAmount(count)) return null
  const source = inventory[from]
  const target = inventory[to]
  if (source.item === ItemId.None || count > source.count) return null
  const next = inventory.slice()
  if (target.item === ItemId.None) {
    next[to] = { ...source, count }
    next[from] = count === source.count ? EMPTY : { ...source, count: source.count - count }
    return next
  }
  const { maxStack } = ITEMS[source.item]
  if (target.item === source.item && maxStack > 1) {
    const moved = Math.min(count, maxStack - target.count)
    if (moved <= 0) return null
    next[to] = { ...target, count: target.count + moved }
    next[from] = moved === source.count ? EMPTY : { ...source, count: source.count - moved }
    return next
  }
  if (count !== source.count) return null
  next[to] = source
  next[from] = target
  return next
}

/** Pasa todo lo que entre de un inventario a otro (bolsa → jugador), con las balas cargadas. */
export function transferAll(from: Inventory, to: Inventory): { from: Inventory; to: Inventory } {
  const rest = from.slice()
  let target = to
  for (let i = 0; i < rest.length; i++) {
    const slot = rest[i]
    if (slot.item === ItemId.None) continue
    const { inventory, added } = addItem(target, slot.item, slot.count, slot.extra)
    target = inventory
    rest[i] = added === slot.count ? EMPTY : { ...slot, count: slot.count - added }
  }
  return { from: rest, to: target }
}

/** ¿No queda nada? */
export function isEmpty(inventory: Inventory): boolean {
  return inventory.every((slot) => slot.item === ItemId.None)
}

/** Cambia las balas cargadas de una casilla. Quien llama compensa la munición (ver `fireControl`). */
export function withLoaded(inventory: Inventory, index: number, loaded: number): Inventory {
  const next = inventory.slice()
  next[index] = { ...next[index], extra: loaded }
  return next
}

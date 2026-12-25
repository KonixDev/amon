/**
 * Inventario de 30 casillas (0–5 = barra rápida) y contenedores de cualquier tamaño: son la misma lista.
 * Funciones puras: devuelven un inventario nuevo y nunca crean ni pierden unidades. Las que pueden
 * fallar devuelven `null` y no cambian nada.
 */
import { ItemId } from '../protocol/enums.ts'
import { ANY_SLOT, INVENTORY_SLOTS } from '../protocol/messages.ts'
import type { InventorySlot } from '../protocol/messages.ts'
import { ITEMS } from './items.ts'
import type { Cost } from './items.ts'

/** Casillas de la barra rápida: de 0 a `BELT_SLOTS - 1`. */
export const BELT_SLOTS = 6

/** El del jugador tiene `INVENTORY_SLOTS` casillas; el de un contenedor, las suyas. La vacía es `{ item: None, count: 0, extra: 0 }`. */
export type Inventory = readonly Readonly<InventorySlot>[]

const EMPTY: Readonly<InventorySlot> = Object.freeze({ item: ItemId.None, count: 0, extra: 0 })

export function createInventory(slots = INVENTORY_SLOTS): Inventory {
  return Array.from({ length: slots }, () => EMPTY)
}

/** Casilla válida: entero dentro del inventario del jugador. */
export function isSlot(index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < INVENTORY_SLOTS
}

function hasSlot(inventory: Inventory, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < inventory.length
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

/**
 * Agrega lo que entre: primero completa pilas y después usa casillas vacías. `extra` = balas cargadas.
 * `start` y `end` limitan en qué casillas (sin contar `end`).
 */
export function addItem(
  inventory: Inventory, item: ItemId, count: number, extra = 0, start = 0, end = inventory.length,
): { inventory: Inventory; added: number } {
  const { maxStack } = ITEMS[item]
  if (!isAmount(count) || maxStack === 0) return { inventory, added: 0 }
  const next = inventory.slice()
  let left = count
  if (maxStack > 1) {
    for (let i = start; i < end && left > 0; i++) {
      const slot = next[i]
      const room = slot.item === item ? Math.min(left, maxStack - slot.count) : 0
      if (room <= 0) continue
      next[i] = { ...slot, count: slot.count + room }
      left -= room
    }
  }
  for (let i = start; i < end && left > 0; i++) {
    if (next[i].item !== ItemId.None) continue
    const put = Math.min(left, maxStack)
    next[i] = { item, count: put, extra }
    left -= put
  }
  return { inventory: next, added: count - left }
}

/** Agrega una lista (lo fabricado, lo devuelto). `rest` es lo que no entró: va a una bolsa. */
export function addAll(inventory: Inventory, items: readonly Cost[]): { inventory: Inventory; rest: Cost[] } {
  let next = inventory
  const rest: Cost[] = []
  for (const { item, count } of items) {
    const result = addItem(next, item, count)
    next = result.inventory
    if (result.added < count) rest.push({ item, count: count - result.added })
  }
  return { inventory: next, rest }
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
  if (!hasSlot(inventory, index) || !isAmount(count) || inventory[index].count < count) return null
  const slot = inventory[index]
  const next = inventory.slice()
  next[index] = count === slot.count ? EMPTY : { ...slot, count: slot.count - count }
  return next
}

/**
 * Mover `count` de una casilla a otra: a una vacía mueve o parte; a una igual, apila lo que entre; a una
 * distinta, intercambia si se mueve la pila entera. Devuelve cómo quedan las dos, o `null`.
 */
function moveBetween(
  source: Readonly<InventorySlot>, target: Readonly<InventorySlot>, count: number,
): [source: Readonly<InventorySlot>, target: Readonly<InventorySlot>] | null {
  if (source.item === ItemId.None || !isAmount(count) || count > source.count) return null
  const less = (moved: number): Readonly<InventorySlot> =>
    moved === source.count ? EMPTY : { ...source, count: source.count - moved }
  if (target.item === ItemId.None) return [less(count), { ...source, count }]
  const { maxStack } = ITEMS[source.item]
  if (target.item === source.item && maxStack > 1) {
    const moved = Math.min(count, maxStack - target.count)
    return moved > 0 ? [less(moved), { ...target, count: target.count + moved }] : null
  }
  return count === source.count ? [target, source] : null
}

/** Lo que pide `MoveItem`: mueve, parte, apila o intercambia. `null` si no se puede o no cambia nada. */
export function moveItem(inventory: Inventory, from: number, to: number, count: number): Inventory | null {
  if (!hasSlot(inventory, from) || !hasSlot(inventory, to) || from === to) return null
  const moved = moveBetween(inventory[from], inventory[to], count)
  if (!moved) return null
  const next = inventory.slice()
  ;[next[from], next[to]] = moved
  return next
}

/**
 * Como `moveItem`, de un contenedor a otro de cualquier tamaño. `toSlot = ANY_SLOT` deja lo que entre donde
 * entre, sin intercambiar. `null` si no se puede o no cambia nada.
 */
export function transfer(
  from: Inventory, to: Inventory, fromSlot: number, toSlot: number, count: number,
  start = 0, end = to.length,
): { from: Inventory; to: Inventory } | null {
  if (!hasSlot(from, fromSlot)) return null
  const source = from[fromSlot]
  if (toSlot === ANY_SLOT) {
    if (source.item === ItemId.None || !isAmount(count) || count > source.count) return null
    const { inventory, added } = addItem(to, source.item, count, source.extra, start, end)
    const rest = added > 0 ? takeFromSlot(from, fromSlot, added) : null
    return rest && { from: rest, to: inventory }
  }
  if (!hasSlot(to, toSlot) || toSlot < start || toSlot >= end) return null
  const moved = moveBetween(source, to[toSlot], count)
  if (!moved) return null
  const nextFrom = from.slice()
  const nextTo = to.slice()
  ;[nextFrom[fromSlot], nextTo[toSlot]] = moved
  return { from: nextFrom, to: nextTo }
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

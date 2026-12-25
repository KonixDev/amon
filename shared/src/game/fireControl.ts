/**
 * Cadencia, cargador, recarga y cambio de arma. Máquina pura: recibe estado + inventario + hora (ms)
 * y devuelve los nuevos. El cliente la usa para no mandar tiros imposibles; el servidor, para rechazarlos.
 * Las balas cargadas viven en `extra` de la casilla; acá solo hay tiempos.
 */
import { ActionCode, ItemId } from '../protocol/enums.ts'
import { countItem, isSlot, takeItem, withLoaded } from './inventory.ts'
import type { Inventory } from './inventory.ts'
import { rangedOf, weaponOf } from './weapons.ts'

export interface FireState {
  /** Casilla en la mano. */
  readonly slot: number
  /** Objeto en la mano cuando se eligió: si la casilla cambia, `tickFire` vuelve a sacar el arma. */
  readonly item: ItemId
  /** Desde cuándo se puede volver a usar. */
  readonly readyAt: number
  /** Cuándo termina la recarga en curso; `null` si no hay. */
  readonly reloadAt: number | null
}

export interface FireResult {
  state: FireState
  inventory: Inventory
  code: ActionCode
}

export function createFireState(inventory: Inventory, slot: number, now: number): FireState {
  const { item } = inventory[slot]
  return autoReload({ slot, item, readyAt: now + (weaponOf(item)?.deployMs ?? 0), reloadAt: null }, inventory, now)
}

/** El arma que se recarga sola (arco) y salió vacía empieza a cargarse apenas está lista, si hay con qué. */
function autoReload(state: FireState, inventory: Inventory, now: number): FireState {
  const def = rangedOf(state.item)
  if (!def?.autoReload || inventory[state.slot].extra > 0 || countItem(inventory, def.ammo) === 0) return state
  return { ...state, reloadAt: Math.max(now, state.readyAt) + def.reloadMs }
}

/** Cambia de casilla: corta la recarga (el arco vacío la empieza de nuevo) y no saltea la espera del tiro anterior. */
export function selectSlot(state: FireState, inventory: Inventory, slot: number, now: number): FireState {
  if (!isSlot(slot) || (slot === state.slot && inventory[slot].item === state.item)) return state
  const next = createFireState(inventory, slot, now)
  return autoReload({ ...next, readyAt: Math.max(next.readyAt, state.readyAt) }, inventory, now)
}

/** Llamar en cada tick y antes de cada acción: termina la recarga y nota si cambió el arma de la casilla. */
export function tickFire(state: FireState, inventory: Inventory, now: number): FireResult {
  if (inventory[state.slot].item !== state.item) {
    return { state: selectSlot(state, inventory, state.slot, now), inventory, code: ActionCode.Ok }
  }
  if (state.reloadAt === null || now < state.reloadAt) return { state, inventory, code: ActionCode.Ok }
  const done: FireState = { ...state, reloadAt: null }
  const def = rangedOf(state.item)
  if (!def) return { state: done, inventory, code: ActionCode.Ok }
  const loaded = inventory[state.slot].extra
  const moved = Math.min(def.magazine - loaded, countItem(inventory, def.ammo))
  const rest = moved > 0 ? takeItem(inventory, def.ammo, moved) : null
  return {
    state: done,
    inventory: rest ? withLoaded(rest, state.slot, loaded + moved) : inventory,
    code: ActionCode.Ok,
  }
}

/** Empieza a recargar. `Invalid` si no hace falta, `TooFast` si ya está, `NoAmmo` si no hay con qué. */
export function startReload(state: FireState, inventory: Inventory, now: number): FireResult {
  const tick = tickFire(state, inventory, now)
  const def = rangedOf(tick.state.item)
  let code: ActionCode = ActionCode.Ok
  if (!def || tick.inventory[tick.state.slot].extra >= def.magazine) code = ActionCode.Invalid
  else if (tick.state.reloadAt !== null) code = ActionCode.TooFast
  else if (countItem(tick.inventory, def.ammo) === 0) code = ActionCode.NoAmmo
  if (!def || code !== ActionCode.Ok) return { ...tick, code }
  return { ...tick, state: { ...tick.state, reloadAt: Math.max(now, tick.state.readyAt) + def.reloadMs } }
}

/**
 * Un tiro del arma en la mano: gasta una bala cargada. `toleranceMs` perdona el vaivén de la red sin
 * subir la cadencia media, porque la espera siguiente se cuenta desde la hora que correspondía.
 */
export function tryFire(state: FireState, inventory: Inventory, now: number, toleranceMs = 0): FireResult {
  const tick = tickFire(state, inventory, now)
  const def = rangedOf(tick.state.item)
  if (!def) return { ...tick, code: ActionCode.Invalid }
  if (tick.state.reloadAt !== null || now < tick.state.readyAt - toleranceMs) return { ...tick, code: ActionCode.TooFast }
  const loaded = tick.inventory[tick.state.slot].extra
  if (loaded <= 0) return { ...tick, code: ActionCode.NoAmmo }
  const fired: FireResult = {
    state: { ...tick.state, readyAt: Math.max(now, tick.state.readyAt) + def.intervalMs },
    inventory: withLoaded(tick.inventory, tick.state.slot, loaded - 1),
    code: ActionCode.Ok,
  }
  if (!def.autoReload || loaded > 1) return fired
  return { ...startReload(fired.state, fired.inventory, now), code: ActionCode.Ok }
}

/** Un golpe con la herramienta en la mano. Mismas reglas de tiempo que `tryFire`, sin munición. */
export function trySwing(state: FireState, inventory: Inventory, now: number, toleranceMs = 0): FireResult {
  const tick = tickFire(state, inventory, now)
  const def = weaponOf(tick.state.item)
  if (def?.kind !== 'melee') return { ...tick, code: ActionCode.Invalid }
  if (now < tick.state.readyAt - toleranceMs) return { ...tick, code: ActionCode.TooFast }
  return { ...tick, state: { ...tick.state, readyAt: Math.max(now, tick.state.readyAt) + def.intervalMs } }
}

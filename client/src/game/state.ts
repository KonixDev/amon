/** Lo que muestra la interfaz. El juego escribe, Preact lee. */
import { ItemId, PieceKind } from '@amon/shared/protocol'
import type { ActionCode, BuildPiece, ChatKind, RejectCode } from '@amon/shared/protocol'
import { createInventory } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import type { LoadStep } from '../render/api.ts'
import type { Target } from './look.ts'

export type EntryError = { type: 'reject'; code: RejectCode; detail: string } | { type: 'offline' | 'address' | 'name' | 'webgl' }
export interface DeathInfo { killer: string; item: ItemId; distance: number; self: boolean }
/** Pantalla del código de una cerradura: ponerlo o escribirlo. */
export interface CodePad { pieceId: number; mode: 'set' | 'enter' }
interface Timed { key: number; until: number }

export interface UiState {
  screen: 'entry' | 'loading' | 'game'
  error: EntryError | null
  step: LoadStep | 'connect'
  fraction: number
  /** Intento de reconexión; 0 = conectado. */
  retry: number
  locked: boolean
  /** Manejado por un script: no se pide el mouse. */
  scripted: boolean
  panel: 'none' | 'inventory' | 'chat' | 'code' | 'hammer' | 'plan' | 'lock'
  /** Con `panel: 'code'`. */
  code: CodePad | null
  hp: number
  hunger: number
  thirst: number
  inventory: Inventory
  selected: number
  /** Duración en ms de la recarga (`None`) o de la curación en curso, para la barra; `null` = ninguna. */
  busy: { key: number; ms: number; item: ItemId } | null
  aiming: boolean
  gathered: (Timed & { item: ItemId; count: number })[]
  feed: (Timed & { killer: string; victim: string; item: ItemId })[]
  chat: (Timed & { from: string; text: string; kind: ChatKind })[]
  hurt: (Timed & { angle: number; damage: number })[]
  hit: (Timed & { killed: boolean; head: boolean }) | null
  death: DeathInfo | null
  canTake: boolean
  /** Pieza que se mira y se puede usar. */
  target: Target | null
  /** Se está manteniendo la E para levantarla o abrir opciones de cerradura. */
  lifting: boolean
  /** Pieza que se mira con el martillo en la mano. */
  hammerTarget: BuildPiece | null
  /** Pieza abierta en el menú del martillo o de la cerradura. */
  menuPiece: BuildPiece | null
  build: { piece: PieceKind; code: ActionCode } | null
  notice: (Timed & { code: ActionCode; text: string }) | null
}

export function initialState(): UiState {
  return {
    screen: 'entry', error: null, step: 'connect', fraction: 0, retry: 0, locked: false, scripted: false, panel: 'none', code: null,
    hp: 100, hunger: 250, thirst: 250, inventory: createInventory(), selected: 0, busy: null, aiming: false,
    gathered: [], feed: [], chat: [], hurt: [], hit: null, death: null, canTake: false, target: null, lifting: false,
    hammerTarget: null, menuPiece: null, build: null, notice: null,
  }
}

/** Un golpe corta la curación en el servidor (`hurt`), pero no la recarga. */
export const busyAfterHurt = (busy: UiState['busy']): UiState['busy'] => (busy?.item === ItemId.None ? busy : null)

export class Store<T extends object> {
  private readonly listeners = new Set<() => void>()
  constructor(public value: T) {}

  /** Avisa solo si algo cambió. */
  set(patch: Partial<T>): void {
    const keys = Object.keys(patch) as (keyof T)[]
    if (keys.every((key) => Object.is(this.value[key], patch[key]))) return
    this.value = { ...this.value, ...patch }
    for (const listener of this.listeners) listener()
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
}
export type UiStore = Store<UiState>

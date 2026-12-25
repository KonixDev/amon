/**
 * Contenedor abierto, cola de fabricación, recetas aprendidas y bolsas de dormir. Va aparte de `UiState`:
 * cambian una vez por segundo con un horno prendido, y con eso no se puede redibujar todo el HUD.
 */
import { applyTransfer, moveItem, openSlots } from '@amon/shared/game'
import type { Inventory, TransferRequest, WorkbenchLevel } from '@amon/shared/game'
import { ANY_SLOT, ActionCode, ActionKind, ItemId, Side, UseAction } from '@amon/shared/protocol'
import type { Bed, ClientMessage, CraftJob, PieceKind, ServerMessage } from '@amon/shared/protocol'
import { Store } from './state.ts'

export interface OpenContainer { pieceId: number; piece: PieceKind; on: boolean; slots: Inventory }
export interface StashState {
  container: OpenContainer | null
  queue: readonly CraftJob[]
  /** Cuándo llegó la cola (`performance.now()`): de ahí corre la primera. */
  queueAt: number
  /** Sin los de fábrica. */
  learned: readonly ItemId[]
  /** Nivel de la mejor mesa al alcance. Se mira con el panel abierto. */
  workbench: WorkbenchLevel
  beds: readonly Bed[]
  bedsAt: number
}
export type StashStore = Store<StashState>
export type StashMessage = Extract<ServerMessage, { type: 'Container' | 'ContainerClosed' | 'CraftQueue' | 'Blueprints' | 'Beds' }>
interface Used { pieceId: number; action: UseAction }

const empty = (): StashState => ({ container: null, queue: [], queueAt: 0, learned: [], workbench: 0, beds: [], bedsAt: 0 })

export class Stash {
  readonly store: StashStore = new Store(empty())
  /** Lo que se pidió abrir. Un `Container` de otra pieza llegó tarde: no se muestra. */
  private wanted: number | null = null
  /** `CloseContainer` sin contestar. Lo que llega mientras tanto es de antes de cerrar. */
  private closing = 0
  /** Los `Use` sin contestar: el servidor contesta uno por uno y en orden. */
  private uses: Used[] = []

  constructor(private readonly send: (message: Extract<ClientMessage, { type: 'Use' | 'CloseContainer' }>) => boolean) {}

  /** Entró de nuevo: el servidor manda todo otra vez y no debe ninguna respuesta. */
  reset(): void {
    this.wanted = null
    this.closing = 0
    this.uses = []
    this.store.set(empty())
  }

  use(pieceId: number, action: UseAction, code = ''): void {
    if (!this.send({ type: 'Use', pieceId, action, code })) return
    this.uses.push({ pieceId, action })
    if (action === UseAction.Open) this.wanted = pieceId
  }

  close(): void {
    if (this.wanted === null) return
    this.wanted = null
    this.store.set({ container: null })
    if (this.send({ type: 'CloseContainer' })) this.closing++
  }

  /** `true` si con esto se acaba de abrir un contenedor. */
  receive(m: StashMessage, now: number): boolean {
    switch (m.type) {
      case 'Container': {
        if (this.closing > 0 || m.pieceId !== this.wanted) return false
        const opened = this.store.value.container?.pieceId !== m.pieceId
        this.store.set({ container: { pieceId: m.pieceId, piece: m.piece, on: m.on, slots: m.slots } })
        return opened
      }
      case 'ContainerClosed':
        // Sin nada abierto es el eco de haber cerrado: no puede cancelar lo que se acaba de pedir.
        if (this.closing > 0 || this.store.value.container === null) return false
        this.wanted = null
        this.store.set({ container: null })
        return false
      case 'CraftQueue': this.store.set({ queue: m.jobs, queueAt: now }); return false
      case 'Blueprints': this.store.set({ learned: m.items }); return false
      case 'Beds': this.store.set({ beds: m.beds, bedsAt: now }); return false
    }
  }

  /** Devuelve qué se había usado, si la respuesta es de un `Use`. */
  result(action: ActionKind, code: ActionCode): Used | null {
    if (action === ActionKind.CloseContainer) this.closing = Math.max(this.closing - 1, 0)
    if (action !== ActionKind.Use) return null
    const used = this.uses.shift() ?? null
    if (code !== ActionCode.Ok && used?.action === UseAction.Open && this.wanted === used.pieceId && this.store.value.container?.pieceId !== used.pieceId) {
      this.wanted = null
    }
    return used
  }
}

/** Por qué no se puede soltar ahí: `outOnly` = de esas casillas solo se saca; `taken` = hay otra cosa o no entra. */
export type DropProblem = 'outOnly' | 'taken'

export function dropProblem(own: Inventory, open: Pick<OpenContainer, 'piece' | 'slots'> | null, move: TransferRequest): DropProblem | null {
  const { fromSide, from, toSide, to, count } = move
  if (fromSide === toSide && from === to) return null
  if (!open) return moveItem(own, from, to, count) ? null : 'taken'
  if (applyTransfer(own, open.slots, open.piece, move)) return null
  const limit = openSlots(open.piece)
  if (toSide === Side.Container && (limit === 0 || (to !== ANY_SLOT && to >= limit))) return 'outOnly'
  // Intercambiar también es dejar algo donde solo se saca.
  if (fromSide === Side.Container && from >= limit) {
    const target = (toSide === Side.Own ? own : open.slots)[to]
    if (target && target.item !== ItemId.None && target.item !== open.slots[from]?.item) return 'outOnly'
  }
  return 'taken'
}

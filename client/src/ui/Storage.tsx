import { BELT_SLOTS, MACHINE_STEP_MS, RECYCLER_INPUTS, openSlots, rangedOf, stepOven, stepRecycler } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { ANY_SLOT, ClaimState, ItemId, PieceKind, Side } from '@amon/shared/protocol'
import type { InventorySlot } from '@amon/shared/protocol'
import { useEffect, useRef, useState } from 'preact/hooks'
import { isLowUpkeep, upkeepRemainingSec } from '../game/hammer.ts'
import type { ClaimInfo } from '../game/hammer.ts'
import type { GameSession } from '../game/session.ts'
import { dropProblem } from '../game/stash.ts'
import type { OpenContainer, StashState } from '../game/stash.ts'
import type { UiState, UiStore } from '../game/state.ts'
import { TEXTOS } from '../textos.ts'
import { useSelect, useTicker } from './hooks.ts'
import { ItemIcon } from './icons.tsx'

const T = TEXTOS.container
interface Spot { side: Side; index: number }
interface Drag extends Spot { count: number; x: number; y: number }

const inventoryOf = (ui: UiState): Inventory => ui.inventory
const selectedOf = (ui: UiState): number => ui.selected
const containerOf = (stash: StashState): OpenContainer | null => stash.container

const under = (x: number, y: number): Element | null => document.elementFromPoint(x, y)
function spotAt(element: Element | null): Spot | null {
  const slot = element?.closest<HTMLElement>('[data-slot], [data-box]')
  if (!slot) return null
  const { slot: own, box } = slot.dataset
  return own !== undefined ? { side: Side.Own, index: Number(own) } : { side: Side.Container, index: Number(box) }
}

/** ¿Se soltó afuera del panel? El hueco entre dos columnas, y esa misma distancia alrededor, todavía es el panel. */
function isOutside(x: number, y: number): boolean {
  const workspace = document.querySelector('.workspace')
  if (!workspace) return false
  const gap = Number.parseFloat(getComputedStyle(workspace).columnGap) || 0
  return Array.from(workspace.querySelectorAll(':scope > section'), (section) => section.getBoundingClientRect())
    .every((r) => x < r.left - gap || x > r.right + gap || y < r.top - gap || y > r.bottom + gap)
}

/** Lo propio y el contenedor abierto. Se arrastra con eventos de puntero: el arrastre nativo de HTML no deja ver bien qué se lleva. */
export function Storage({ store, session }: { store: UiStore; session: GameSession }) {
  const own = useSelect(store, inventoryOf)
  const selected = useSelect(store, selectedOf)
  const open = useSelect(session.stash.store, containerOf)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [over, setOver] = useState<Spot | null>(null)
  const ghost = useRef<HTMLDivElement>(null)

  const contents = (side: Side): Inventory => (side === Side.Own ? own : open?.slots ?? [])
  const moving = drag && contents(drag.side)[drag.index]
  // Lo que se llevaba se gastó, o cerraron el contenedor: no queda nada que soltar.
  const held = drag && moving && moving.item !== ItemId.None ? drag : null
  const problem = held && over && dropProblem(own, open, {
    fromSide: held.side, from: held.index, toSide: over.side, to: over.index, count: Math.min(held.count, moving?.count ?? 0),
  })

  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent): void => {
      // Sigue al puntero sin pasar por Preact.
      if (ghost.current) Object.assign(ghost.current.style, { left: `${e.clientX}px`, top: `${e.clientY}px` })
      const next = spotAt(under(e.clientX, e.clientY))
      setOver((now) => (now?.side === next?.side && now?.index === next?.index ? now : next))
    }
    const drop = (e: PointerEvent): void => {
      const to = spotAt(under(e.clientX, e.clientY))
      const { container } = session.stash.store.value
      const source = (drag.side === Side.Own ? store.value.inventory : container?.slots)?.[drag.index]
      const count = Math.min(drag.count, source?.count ?? 0)
      if (to) session.transfer(drag.side, drag.index, to.side, to.index, count)
      else if (drag.side === Side.Own && isOutside(e.clientX, e.clientY)) session.drop(drag.index, count)
      stop()
    }
    const stop = (): void => {
      setDrag(null)
      setOver(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', drop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', drop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [drag, session, store])

  const slot = (side: Side, index: number, { item, count, extra }: Readonly<InventorySlot>) => {
    const mine = side === Side.Own
    const taken = held?.side === side && held.index === index ? Math.min(held.count, count) : 0
    const hovered = held !== null && over?.side === side && over.index === index
    const classes = ['slot', mine && index === selected && 'selected', taken === count && count > 0 && 'taken', hovered && (problem ? 'deny' : 'over')]
    return (
      <div
        key={index} {...(mine ? { 'data-slot': index } : { 'data-box': index })} class={classes.filter(Boolean).join(' ')}
        title={item === ItemId.None ? '' : TEXTOS.items[item]}
        onContextMenu={(e) => { e.preventDefault() }}
        onPointerDown={(e) => {
          if (item === ItemId.None || (e.button !== 0 && e.button !== 2)) return
          e.preventDefault()
          if (e.shiftKey && open) {
            session.transfer(side, index, mine ? Side.Container : Side.Own, ANY_SLOT, count)
            return
          }
          setDrag({ side, index, count: e.button === 2 ? Math.ceil(count / 2) : count, x: e.clientX, y: e.clientY })
        }}
      >
        {mine && index < BELT_SLOTS && <em>{index + 1}</em>}
        <ItemIcon item={item} />
        {rangedOf(item) ? <b>{extra}</b> : count - taken > 1 && <b>{count - taken}</b>}
      </div>
    )
  }
  const grid = (side: Side, from: number, to?: number) => (
    <div class="grid">{contents(side).slice(from, to).map((value, i) => slot(side, from + i, value))}</div>
  )
  const { piece } = open ?? {}
  return (
    <>
      <section class="inventory">
        <h2>{TEXTOS.inventory.title}</h2>
        {grid(Side.Own, BELT_SLOTS)}
        <h3>{TEXTOS.inventory.belt}</h3>
        {grid(Side.Own, 0, BELT_SLOTS)}
        <p>{TEXTOS.inventory.help}</p>
      </section>
      {open && piece !== undefined && (
        <section class="container">
          <h2>{TEXTOS.pieces[piece]}</h2>
          {piece === PieceKind.Recycler ? (
            <>
              <h3>{T.input}</h3>
              {grid(Side.Container, 0, RECYCLER_INPUTS)}
              <h3>{T.output}</h3>
              {grid(Side.Container, RECYCLER_INPUTS)}
            </>
          ) : grid(Side.Container, 0)}
          <Power open={open} session={session} />
          {piece === PieceKind.ToolCupboard && <Cupboard open={open} session={session} />}
          <p class={problem ? 'lacks' : ''}>{problem ? T.drop[problem] : T.notes[piece] ?? (openSlots(piece) > 0 ? T.help : '')}</p>
        </section>
      )}
      {drag && held && moving && (
        <div ref={ghost} class="slot dragging" style={{ left: `${drag.x}px`, top: `${drag.y}px` }}>
          <ItemIcon item={moving.item} />{held.count > 1 && <b>{Math.min(held.count, moving.count)}</b>}
        </div>
      )}
    </>
  )
}

/** Botón de prender de la fogata, el horno y el reciclador, y por qué no prendería. */
function Power({ open: { pieceId, piece, on, slots }, session }: { open: OpenContainer; session: GameSession }) {
  const recycler = piece === PieceKind.Recycler
  if (!recycler && piece !== PieceKind.Furnace && piece !== PieceKind.Campfire) return null
  // La misma regla que va a correr el servidor en el primer segundo.
  const would = on || (recycler ? stepRecycler(slots, true, MACHINE_STEP_MS) : stepOven(piece, slots, true, MACHINE_STEP_MS)).on
  return (
    <div class="power">
      <button type="button" class="main" disabled={!would} onClick={() => { session.toggle(pieceId) }}>{on ? T.turnOff : T.turnOn}</button>
      <span class={on ? 'on' : ''}>{would ? (on ? T.on : T.off) : recycler ? T.idle.recycler : T.idle.oven}</span>
    </div>
  )
}

const claimOf = (claim: ClaimInfo): ClaimInfo => claim

/** Autorización y mantenimiento dentro del panel del armario (sin `confirm()`). */
function Cupboard({ open: { pieceId }, session }: { open: OpenContainer; session: GameSession }) {
  const claim = useSelect(session.claim, claimOf)
  const now = useTicker(1000, claim.state === ClaimState.Own)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => { setConfirming(false) }, [pieceId])
  const left = upkeepRemainingSec(claim, now)
  const low = isLowUpkeep(claim, now)
  const TC = TEXTOS.cupboard
  return (
    <div class="cupboard-panel">
      <div class={`cupboard-upkeep${low || claim.state === ClaimState.Foreign ? ' warn' : ''}`}>
        <span>{TC.upkeep}</span>
        <b>{claim.state === ClaimState.Own ? TEXTOS.claim.upkeep(left) : TC.notAuthorized}</b>
      </div>
      {!confirming ? (
        <div class="cupboard-actions">
          <button type="button" class="main" onClick={() => { session.authorize(pieceId) }}>{TC.authorize}</button>
          <button type="button" onClick={() => { setConfirming(true) }}>{TC.clear}</button>
        </div>
      ) : (
        <div class="cupboard-confirm">
          <span>{TC.confirmText}</span>
          <button type="button" class="main" onClick={() => { session.clearAuthorized(pieceId); setConfirming(false) }}>{TC.confirm}</button>
          <button type="button" onClick={() => { setConfirming(false) }}>{TC.cancel}</button>
        </div>
      )}
    </div>
  )
}

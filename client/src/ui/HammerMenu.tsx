/** Menú rápido de construcción (plano), martillo y opciones de cerradura. */
import { PIECES } from '@amon/shared/game'
import { PieceState } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { useEffect, useRef, useState } from 'preact/hooks'
import { DEMOLISH_HOLD_MS, hammerOptions } from '../game/hammer.ts'
import type { ClaimInfo, CostLine } from '../game/hammer.ts'
import { PLAN_PIECES } from '../game/placement.ts'
import type { GameSession } from '../game/session.ts'
import type { UiState, UiStore } from '../game/state.ts'
import { TEXTOS } from '../textos.ts'
import { useSelect } from './hooks.ts'
import { ItemIcon } from './icons.tsx'
import { PanelNotice } from './PanelNotice.tsx'

const TH = TEXTOS.hammer
const TL = TEXTOS.lock
const inventoryOf = (ui: UiState) => ui.inventory
const claimStateOf = (claim: ClaimInfo) => claim.state

/** Menú de piezas del plano: se abre y se cierra con la misma tecla que el martillo. */
export function PlanMenu({ store, session }: { store: UiStore; session: GameSession }) {
  const current = session.selectedPiece()
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'KeyQ' && !e.repeat) {
        e.preventDefault()
        session.closePanel(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [session])

  return (
    <div class="panel-back" onPointerDown={(e) => { if (e.target === e.currentTarget) session.closePanel(true) }}>
      <section class="action-menu plan-menu" role="dialog" aria-label={TEXTOS.plan.title}>
        <h2>{TEXTOS.plan.title}</h2>
        <div class="plan-grid">
          {PLAN_PIECES.map((piece) => (
            <button
              key={piece} type="button" aria-pressed={piece === current}
              onClick={() => { session.setPiece(piece); session.closePanel(true) }}
            >
              {TEXTOS.pieces[piece]}
            </button>
          ))}
        </div>
        <p class="menu-note">{TEXTOS.plan.help}</p>
      </section>
      <PanelNotice store={store} />
    </div>
  )
}

function Costs({ lines }: { lines: readonly CostLine[] }) {
  if (lines.length === 0) return null
  return (
    <span class="hammer-costs">
      {lines.map(({ item, count, have, missing }) => (
        <span key={item} class={`cost-row${missing > 0 ? ' lacks' : ''}`}>
          <ItemIcon item={item} />
          <span>{TEXTOS.items[item]}</span>
          <b>{TEXTOS.crafting.has(have, count)}</b>
          {missing > 0 && <small>{TEXTOS.crafting.lacks(missing)}</small>}
        </span>
      ))}
    </span>
  )
}

/** Menú del martillo sobre la pieza mirada: mejorar, reparar y demoler (manteniendo apretado). */
export function HammerMenu({ piece, store, session }: { piece: BuildPiece; store: UiStore; session: GameSession }) {
  const inventory = useSelect(store, inventoryOf)
  const claimState = useSelect(session.claim, claimStateOf)
  const [holding, setHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const plan = hammerOptions(piece, inventory, claimState)

  const stopHold = (): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    setHolding(false)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'KeyQ' && !e.repeat) {
        e.preventDefault()
        session.closePanel(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [session])

  // Si la pieza cambia de id, suelta cualquier demolición en curso.
  useEffect(() => stopHold, [piece.id])

  const startDemolish = (): void => {
    if (plan.demolish.reason !== null) return
    stopHold()
    setHolding(true)
    const id = piece.id
    timer.current = setTimeout(() => {
      timer.current = null
      setHolding(false)
      session.demolish(id)
      session.closePanel(true)
    }, DEMOLISH_HOLD_MS)
  }

  const ratio = plan.maxHp > 0 ? Math.min(plan.hp / plan.maxHp, 1) : 1
  return (
    <div class="panel-back" onPointerDown={(e) => { if (e.target === e.currentTarget) session.closePanel(true) }}>
      <section class="action-menu hammer-menu" role="dialog" aria-label={TEXTOS.pieces[piece.piece]}>
        <header class="hammer-head">
          <div>
            <h2>{TEXTOS.pieces[piece.piece]}</h2>
            {plan.isStructure && <span class="tier-tag">{TEXTOS.tiers[piece.tier]}</span>}
          </div>
          <div class="hammer-hp">
            <span>{TEXTOS.hud.hpOf(plan.hp, plan.maxHp)}</span>
            <div><i style={{ transform: `scaleX(${ratio})` }} /></div>
          </div>
        </header>

        <div class="hammer-list">
          {plan.upgrades.map((up) => (
            <button
              key={up.tier} type="button" class={`hammer-opt${up.reason === null ? ' ready' : ''}`}
              disabled={up.reason !== null}
              onClick={() => { session.upgrade(piece.id, up.tier) }}
            >
              <div class="opt-top">
                <strong>{TH.upgradeTo(TEXTOS.tiers[up.tier])}</strong>
                {up.reason !== null && <span class="why lacks">{TH.reasons[up.reason]}</span>}
              </div>
              <Costs lines={up.cost} />
            </button>
          ))}

          {plan.maxTier && (
            <div class="hammer-opt muted">
              <div class="opt-top">
                <strong>{TH.reasons.maxTier}</strong>
              </div>
            </div>
          )}

          <button
            type="button" class={`hammer-opt${plan.repair.reason === null ? ' ready' : ''}`}
            disabled={plan.repair.reason !== null}
            onClick={() => { session.repair(piece.id) }}
          >
            <div class="opt-top">
              <strong>{TH.repair}</strong>
              {plan.repair.reason !== null && (
                <span class={`why${plan.repair.reason === 'full' ? '' : ' lacks'}`}>{TH.reasons[plan.repair.reason]}</span>
              )}
            </div>
            <Costs lines={plan.repair.cost} />
          </button>

          {plan.demolish.available && (
            <button
              type="button" class={`hammer-opt demolish${holding ? ' holding' : ''}`}
              disabled={plan.demolish.reason !== null}
              onPointerDown={(e) => { if (e.button === 0) startDemolish() }}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
            >
              <div class="opt-top">
                <strong>{TH.demolish}</strong>
                <span class={`why${plan.demolish.reason !== null ? ' lacks' : ''}`}>
                  {plan.demolish.reason !== null ? TH.reasons[plan.demolish.reason] : TH.holdDemolish}
                </span>
              </div>
              <small>{TH.demolishNote}</small>
              {holding && <i class="hold-bar" style={{ animationDuration: `${DEMOLISH_HOLD_MS}ms` }} />}
            </button>
          )}
        </div>
      </section>
      <PanelNotice store={store} />
    </div>
  )
}

/** Menú corto de la cerradura en puerta, cajas y armario (manteniendo E). */
export function LockMenu({ piece, store, session }: { piece: BuildPiece; store: UiStore; session: GameSession }) {
  const locked = (piece.state & PieceState.Locked) !== 0
  const pickable = PIECES[piece.piece].group === 'placeable'
  return (
    <div class="panel-back" onPointerDown={(e) => { if (e.target === e.currentTarget) session.closePanel(true) }}>
      <section class="action-menu lock-menu" role="dialog" aria-label={TL.title}>
        <header class="hammer-head">
          <div>
            <h2>{TEXTOS.pieces[piece.piece]}</h2>
            <span class="tier-tag">{locked ? TL.lockedState : TL.unlockedState}</span>
          </div>
        </header>
        <div class="lock-actions">
          {locked ? (
            <button type="button" class="main" onClick={() => { session.unlock(piece.id); session.closePanel(true) }}>{TL.unlock}</button>
          ) : (
            <button type="button" class="main" onClick={() => { session.lock(piece.id); session.closePanel(true) }}>{TL.lock}</button>
          )}
          <button type="button" onClick={() => { session.askCode({ pieceId: piece.id, mode: 'set' }) }}>{TL.changeCode}</button>
          <button type="button" onClick={() => { session.askCode({ pieceId: piece.id, mode: 'enter' }) }}>{TL.enterCode}</button>
          {pickable && (
            <button type="button" onClick={() => { session.pickUp(piece.id); session.closePanel(true) }}>{TL.pickUp}</button>
          )}
        </div>
      </section>
      <PanelNotice store={store} />
    </div>
  )
}

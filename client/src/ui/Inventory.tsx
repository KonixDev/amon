import { BELT_SLOTS, rangedOf } from '@amon/shared/game'
import { ItemId } from '@amon/shared/protocol'
import { useEffect, useState } from 'preact/hooks'
import type { GameSession } from '../game/session.ts'
import type { UiState } from '../game/state.ts'
import { TEXTOS } from '../textos.ts'
import { ItemIcon } from './icons.tsx'

interface Drag { from: number; count: number; x: number; y: number }

/** Se arrastra con eventos de puntero: el arrastre nativo de HTML no deja ver bien qué se lleva. */
export function InventoryPanel({ ui, session }: { ui: UiState; session: GameSession }) {
  const [drag, setDrag] = useState<Drag | null>(null)
  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent): void => { setDrag({ ...drag, x: e.clientX, y: e.clientY }) }
    const drop = (e: PointerEvent): void => {
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-slot]')
      if (target) session.move(drag.from, Number(target.dataset['slot']), drag.count)
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', drop)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', drop)
    }
  }, [drag, session])

  const slot = (index: number) => {
    const { item, count, extra } = ui.inventory[index]
    const taken = drag?.from === index ? drag.count : 0
    return (
      <div
        key={index} data-slot={index} class={`slot${index === ui.selected ? ' selected' : ''}${taken === count && count > 0 ? ' taken' : ''}`}
        title={item === ItemId.None ? '' : TEXTOS.items[item]}
        onContextMenu={(e) => { e.preventDefault() }}
        onPointerDown={(e) => {
          if (item === ItemId.None || (e.button !== 0 && e.button !== 2)) return
          e.preventDefault()
          setDrag({ from: index, count: e.button === 2 ? Math.ceil(count / 2) : count, x: e.clientX, y: e.clientY })
        }}
      >
        {index < BELT_SLOTS && <em>{index + 1}</em>}
        <ItemIcon item={item} />
        {rangedOf(item) ? <b>{extra}</b> : count - taken > 1 && <b>{count - taken}</b>}
      </div>
    )
  }
  const all = ui.inventory.map((_, i) => i)
  const moving = drag && ui.inventory[drag.from]
  return (
    <div class="panel-back" onPointerDown={(e) => { if (e.target === e.currentTarget) session.closePanel(true) }}>
      <section class="inventory">
        <h2>{TEXTOS.inventory.title}</h2>
        <div class="grid">{all.slice(BELT_SLOTS).map(slot)}</div>
        <h3>{TEXTOS.inventory.belt}</h3>
        <div class="grid">{all.slice(0, BELT_SLOTS).map(slot)}</div>
        <p>{TEXTOS.inventory.help}</p>
      </section>
      {drag && moving && moving.item !== ItemId.None && (
        <div class="slot dragging" style={{ left: `${drag.x}px`, top: `${drag.y}px` }}><ItemIcon item={moving.item} />{drag.count > 1 && <b>{drag.count}</b>}</div>
      )}
    </div>
  )
}

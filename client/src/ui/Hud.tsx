import { ActionCode, ChatKind, ItemId, MAX_CHAT } from '@amon/shared/protocol'
import { BELT_SLOTS, PIECES, countItem, pieceCost, rangedOf } from '@amon/shared/game'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { PICK_UP_MS } from '../game/look.ts'
import type { GameSession } from '../game/session.ts'
import type { UiState } from '../game/state.ts'
import { TEXTOS } from '../textos.ts'
import { ItemIcon } from './icons.tsx'

const T = TEXTOS.hud

export function Hud({ ui, session }: { ui: UiState; session: GameSession }) {
  const held = ui.inventory[ui.selected]
  const ranged = rangedOf(held.item)
  const playing = ui.death === null
  return (
    <div class="hud">
      {playing && <Compass session={session} />}
      {playing && ui.panel !== 'inventory' && !(ui.aiming && ranged) && <div class={`crosshair${ui.canTake || ui.target ? ' active' : ''}`} />}
      {playing && ui.aiming && ranged && <div class="crosshair dot" />}
      {ui.hit && <div key={ui.hit.key} class={`hitmark${ui.hit.killed ? ' killed' : ui.hit.head ? ' head' : ''}`} />}
      {ui.hurt.map((h) => <div key={h.key} class="hurt" style={{ transform: `rotate(${-h.angle}rad)` }}><i /></div>)}
      {playing && ui.hp < 35 && <div class="low" style={{ opacity: (1 - ui.hp / 35) * 0.8 }} />}
      <Feed ui={ui} />
      <Chat ui={ui} session={session} />
      {ui.retry > 0 && <p class="banner" role="status">{TEXTOS.retrying(ui.retry)}</p>}
      {playing && ui.panel !== 'inventory' && ui.panel !== 'code' && <Center ui={ui} />}
      {playing && (
        <div class="gathered">
          {ui.gathered.map((g) => <p key={g.key}><ItemIcon item={g.item} />{TEXTOS.items[g.item]} <b>+{g.count}</b></p>)}
        </div>
      )}
      {playing && ui.panel !== 'inventory' && (
        <>
          <div class="belt">
            {ui.inventory.slice(0, BELT_SLOTS).map((slot, i) => (
              <div key={i} class={`slot${i === ui.selected ? ' selected' : ''}`}>
                <em>{i + 1}</em><ItemIcon item={slot.item} />{slot.count > 1 && <b>{slot.count}</b>}
              </div>
            ))}
          </div>
          <div class="vitals">
            {ranged && <p class="ammo"><b>{held.extra}</b> / {countItem(ui.inventory, ranged.ammo)}</p>}
            <Vital name={T.hp} value={ui.hp} max={100} kind="hp" />
            <Vital name={T.thirst} value={ui.thirst} max={250} kind="thirst" />
            <Vital name={T.hunger} value={ui.hunger} max={250} kind="hunger" />
          </div>
        </>
      )}
    </div>
  )
}

function Vital({ name, value, max, kind }: { name: string; value: number; max: number; kind: string }) {
  return (
    <div class={`vital ${kind}`} title={name}>
      <span>{name}</span><div><i style={{ transform: `scaleX(${Math.min(value / max, 1)})` }} /></div><b>{value}</b>
    </div>
  )
}

/** Lo que pasa cerca de la mira: construir, juntar, recargar y avisos. */
function Center({ ui }: { ui: UiState }) {
  const { build, busy, notice, target } = ui
  const cost = build && pieceCost(build.piece)?.[0]
  // Lo que se coloca cuesta lo que se tiene en la mano: no hay nada que contar.
  const object = build !== null && PIECES[build.piece].group === 'placeable'
  return (
    <div class="center">
      {notice && <p key={notice.key} class="notice">{TEXTOS.codes[notice.code]}</p>}
      {busy && <div class="busy" key={busy.key}><span>{T.healing[busy.item] ?? T.reload}</span><i style={{ animationDuration: `${busy.ms}ms` }} /></div>}
      {target?.tap && <p class="use"><kbd>E</kbd> {T.use[target.tap]}</p>}
      {ui.canTake && <p class="use"><kbd>E</kbd> {T.take}</p>}
      {target?.pickUp && (
        <p class="use hold"><kbd>E</kbd> <small>{T.pickUpHold}</small> {T.pickUp}{ui.lifting && <i style={{ animationDuration: `${PICK_UP_MS}ms` }} />}</p>
      )}
      {build && cost && (
        <div class={`build ${build.code === ActionCode.Ok ? 'ok' : 'bad'}`}>
          <strong>{TEXTOS.pieces[build.piece]}</strong>{!object && ` ${T.cost(cost.count, TEXTOS.items[cost.item], countItem(ui.inventory, cost.item))}`}
          {!notice && <p>{build.code === ActionCode.Ok ? (object ? T.place : T.build) : TEXTOS.codes[build.code]}</p>}
          <small>{object ? T.placeKeys : T.buildKeys}</small>
        </div>
      )}
    </div>
  )
}

const DEGREES = 180 / Math.PI
/** Píxeles por grado. */
const SCALE = 3

/** Se mueve con cada cuadro: escribe el estilo directo, sin pasar por Preact. */
function Compass({ session }: { session: GameSession }) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let frame = 0
    const tick = (): void => {
      frame = requestAnimationFrame(tick)
      const heading = (((-session.controls.yaw * DEGREES) % 360) + 360) % 360
      if (strip.current) strip.current.style.transform = `translateX(${-(heading + 360) * SCALE}px)`
    }
    tick()
    return () => { cancelAnimationFrame(frame) }
  }, [session])
  // Tres vueltas seguidas: el norte nunca corta.
  const marks = Array.from({ length: 72 }, (_, i) => i * 15)
  return (
    <div class="compass" aria-hidden="true">
      <div ref={strip}>
        {marks.map((degrees) => {
          const point = degrees % 45 === 0 ? T.points[(degrees / 45) % 8] : null
          return <span key={degrees} class={point ? (degrees % 90 === 0 ? 'main' : 'half') : ''} style={{ left: `${degrees * SCALE}px` }}>{point ?? '·'}</span>
        })}
      </div>
    </div>
  )
}

function Feed({ ui }: { ui: UiState }) {
  return (
    <div class="feed">
      {ui.feed.map((f) => (
        <p key={f.key}>{f.killer !== '' && f.killer !== f.victim && <b>{f.killer}</b>}<ItemIcon item={f.item === ItemId.None ? ItemId.Rock : f.item} /><span>{f.victim}</span></p>
      ))}
    </div>
  )
}

function Chat({ ui, session }: { ui: UiState; session: GameSession }) {
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const open = ui.panel === 'chat'
  const [, refresh] = useState(0)
  // Antes de volver al navegador: si no, las primeras letras de quien escribe rápido se pierden.
  useLayoutEffect(() => { if (open) input.current?.focus() }, [open])
  useEffect(() => {
    // Los renglones se apagan solos aunque no llegue nada nuevo.
    const timer = setInterval(() => { refresh((n) => n + 1) }, 1000)
    return () => { clearInterval(timer) }
  }, [])
  const now = performance.now()
  const lines = open ? ui.chat.slice(-12) : ui.chat.filter((c) => c.until > now).slice(-7)
  return (
    <div class={`chat${open ? ' open' : ''}`}>
      {lines.map((c) => (
        <p key={c.key} class={c.kind === ChatKind.System ? 'system' : ''}><b>{c.kind === ChatKind.System ? TEXTOS.chat.system : c.from}</b> {c.text}</p>
      ))}
      {open && (
        <input
          ref={input} value={text} maxLength={MAX_CHAT} placeholder={TEXTOS.chat.placeholder}
          onInput={(e) => { setText(e.currentTarget.value) }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.isComposing) return
            e.preventDefault()
            e.stopPropagation()
            session.chat(text)
            setText('')
            session.closePanel(true)
          }}
        />
      )}
    </div>
  )
}

import { CODE_LENGTH } from '@amon/shared/protocol'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { GameSession } from '../game/session.ts'
import type { CodePad as Pad, UiStore } from '../game/state.ts'
import { TEXTOS } from '../textos.ts'
import { PanelNotice } from './PanelNotice.tsx'

const T = TEXTOS.code
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

/** Código de una cerradura: se escribe con el teclado o con el mouse. */
export function CodePad({ pad, store, session }: { pad: Pad; store: UiStore; session: GameSession }) {
  const [code, setCode] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { input.current?.focus() }, [])
  const write = (text: string): void => {
    setCode(text.replace(/\D/g, '').slice(0, CODE_LENGTH))
    input.current?.focus()
  }
  const ready = code.length === CODE_LENGTH
  const submit = (e: Event): void => {
    e.preventDefault()
    if (!ready) return
    const value = code
    setCode('')
    if (input.current) input.current.value = ''
    session.sendCode(value)
  }
  return (
    <div class="panel-back" onPointerDown={(e) => { if (e.target === e.currentTarget) session.closePanel(true) }}>
      <form class="code" onSubmit={submit}>
        <h2>{pad.mode === 'set' ? T.set : T.enter}</h2>
        <input
          ref={input} value={code} inputMode="numeric" autocomplete="off" aria-label={T.label} maxLength={CODE_LENGTH}
          // Sin esto queda escrito lo que no es una cifra cuando el código no cambia.
          onInput={(e) => { write(e.currentTarget.value); e.currentTarget.value = e.currentTarget.value.replace(/\D/g, '') }}
        />
        <div class="keys">
          {KEYS.map((key) => <button key={key} type="button" onClick={() => { write(code + key) }}>{key}</button>)}
          <button type="button" class="word" onClick={() => { write(code.slice(0, -1)) }}>{T.erase}</button>
          <button type="button" onClick={() => { write(`${code}0`) }}>0</button>
          <button type="submit" class="main word" disabled={!ready}>{T.send}</button>
        </div>
        <p>{pad.mode === 'set' ? T.setHelp : T.enterHelp}</p>
      </form>
      <PanelNotice store={store} />
    </div>
  )
}

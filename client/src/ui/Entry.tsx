import { GAME_NAME, PROTOCOL_VERSION, WORLDGEN_VERSION } from '@amon/shared/config'
import { MAX_NAME, MAX_PASSWORD, RejectCode } from '@amon/shared/protocol'
import { useEffect, useState } from 'preact/hooks'
import type { EntryError, UiState } from '../game/state.ts'
import { fetchInfo, parseHost } from '../net/address.ts'
import type { ServerInfo } from '../net/address.ts'
import { desktop } from '../net/desktop.ts'
import { TEXTOS } from '../textos.ts'
import { HostForm } from './Host.tsx'
import type { Hosted } from './Host.tsx'

export interface EntryForm { name: string; host: string; password: string }
const T = TEXTOS.entry

export function errorText(error: EntryError): string {
  if (error.type !== 'reject') return TEXTOS.errors[error.type]
  // El motivo del servidor suma solo cuando el nuestro es genérico.
  return (error.code === RejectCode.Other || error.code === RejectCode.Kicked) && error.detail !== '' ? error.detail : TEXTOS.reject[error.code]
}

type JoinProps = { ui: UiState; initial: EntryForm; onEnter: (form: EntryForm) => void; onError: (error: EntryError | null) => void }

/** La entrada: en el navegador, un formulario; en el programa instalado, además, «Crear partida». */
export function Entry({ onHosted, ...join }: JoinProps & { onHosted: (hosted: Hosted) => void }) {
  const [mode, setMode] = useState<'join' | 'host'>('join')
  const pick = (next: 'join' | 'host') => (): void => {
    setMode(next)
    join.onError(null)
  }
  return (
    <main class="entry">
      <div class="entry-box">
        <h1>{GAME_NAME}</h1>
        <p class="tagline">{T.tagline}</p>
        {desktop !== null && (
          <nav class="tabs">
            <button type="button" aria-pressed={mode === 'join'} onClick={pick('join')}>{T.join}</button>
            <button type="button" aria-pressed={mode === 'host'} onClick={pick('host')}>{TEXTOS.host.title}</button>
          </nav>
        )}
        {desktop !== null && mode === 'host'
          ? <HostForm desktop={desktop} initialName={join.initial.name} onReady={onHosted} />
          : <JoinForm {...join} />}
        {join.ui.error && <p class="error" role="alert">{errorText(join.ui.error)}</p>}
      </div>
    </main>
  )
}

function JoinForm({ ui, initial, onEnter, onError }: JoinProps) {
  const [name, setName] = useState(initial.name)
  const [server, setServer] = useState(initial.host)
  const [password, setPassword] = useState(initial.password)
  const [info, setInfo] = useState<ServerInfo | null | 'looking'>('looking')
  const host = parseHost(server)
  useEffect(() => {
    let current = true
    setInfo('looking')
    const timer = setTimeout(() => {
      void (host === null ? Promise.resolve(null) : fetchInfo(host)).then((found) => { if (current) setInfo(found) })
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [host])
  const known = info !== 'looking' && info !== null ? info : null
  const outdated = known !== null && (known.protocol !== PROTOCOL_VERSION || known.worldgen !== WORLDGEN_VERSION)
  const asksPassword = known?.password === true || (ui.error?.type === 'reject' && ui.error.code === RejectCode.Password)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim() === '') onError({ type: 'name' })
        else if (host === null) onError({ type: 'address' })
        else onEnter({ name: name.trim(), host, password: asksPassword ? password : '' })
      }}
    >
      <label>
        <span>{T.name}</span>
        <input name="name" value={name} maxLength={MAX_NAME} autocomplete="off" autofocus onInput={(e) => { setName(e.currentTarget.value) }} />
      </label>
      <label>
        <span>{T.server}</span>
        <input name="server" value={server} spellcheck={false} autocomplete="off" onInput={(e) => { setServer(e.currentTarget.value) }} />
        <small class={info === null || outdated ? 'warn' : ''}>
          {info === 'looking' ? T.looking : known === null ? T.noInfo : outdated ? T.wrongVersion : T.info(known.name, known.players, known.maxPlayers)}
        </small>
      </label>
      {asksPassword && (
        <label>
          <span>{T.password}</span>
          <input name="password" type="password" value={password} maxLength={MAX_PASSWORD} onInput={(e) => { setPassword(e.currentTarget.value) }} />
        </label>
      )}
      <button type="submit">{T.enter}</button>
    </form>
  )
}

export function Loading({ ui }: { ui: UiState }) {
  return (
    <main class="entry loading">
      <div class="progress-box" role="status">
        <h1>{GAME_NAME}</h1>
        <div class="progress"><i style={{ transform: `scaleX(${Math.max(ui.fraction, 0.02)})` }} /></div>
        <p>{ui.retry > 0 ? TEXTOS.retrying(ui.retry) : TEXTOS.loading[ui.step]}</p>
      </div>
    </main>
  )
}

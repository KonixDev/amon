/** «Crear partida»: solo en el programa instalado. */
import { DEFAULT_PORT, DEFAULT_WORLD_SIZE, WORLD_SIZES } from '@amon/shared/config'
import { MAX_NAME, MAX_PASSWORD } from '@amon/shared/protocol'
import { useEffect, useState } from 'preact/hooks'
import type { DesktopBridge, HostResult, HostStatus } from '../net/desktop.ts'
import { TEXTOS } from '../textos.ts'

const T = TEXTOS.host
type Problem = Extract<HostResult, { ok: false }> | { error: 'name' }

export interface Hosted { name: string; host: string; password: string; addresses: string[] }

export function HostForm({ desktop, initialName, onReady }: {
  desktop: DesktopBridge; initialName: string; onReady: (hosted: Hosted) => void
}) {
  const [name, setName] = useState(initialName)
  const [status, setStatus] = useState<HostStatus | null>(null)
  const [port, setPort] = useState(String(DEFAULT_PORT))
  const [password, setPassword] = useState('')
  const [size, setSize] = useState<number>(DEFAULT_WORLD_SIZE)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  useEffect(() => {
    void desktop.status().then((found) => {
      setStatus(found)
      setPort(String(found.game.port))
      setPassword(found.game.password)
      setSize(found.game.size)
    })
  }, [desktop])

  const start = async (): Promise<void> => {
    if (status === null || busy) return
    if (name.trim() === '') {
      setProblem({ error: 'name' })
      return
    }
    setBusy(true)
    setProblem(null)
    const result = await desktop.host({
      name: status.saved ? status.game.name : T.serverName(name.trim()),
      port: /^\d{1,5}$/.test(port.trim()) ? Number(port) : 0, password,
      size: WORLD_SIZES.find((s) => s === size) ?? DEFAULT_WORLD_SIZE,
    })
    setBusy(false)
    if (result.ok) onReady({ name: name.trim(), host: `127.0.0.1:${Number(port)}`, password, addresses: status.addresses.map((ip) => `${ip}:${Number(port)}`) })
    else setProblem(result)
  }

  return (
    <form onSubmit={(event) => { event.preventDefault(); void start() }}>
      <label>
        <span>{TEXTOS.entry.name}</span>
        <input name="name" value={name} maxLength={MAX_NAME} autocomplete="off" autofocus onInput={(e) => { setName(e.currentTarget.value) }} />
      </label>
      <label>
        <span>{T.password}</span>
        <input name="host-password" value={password} maxLength={MAX_PASSWORD} autocomplete="off" spellcheck={false} onInput={(e) => { setPassword(e.currentTarget.value) }} />
      </label>
      <label>
        <span>{T.port}</span>
        <input name="port" value={port} inputMode="numeric" maxLength={5} autocomplete="off" onInput={(e) => { setPort(e.currentTarget.value) }} />
      </label>
      {status !== null && !status.saved && (
        <label>
          <span>{T.size}</span>
          <select name="size" value={String(size)} onChange={(e) => { setSize(Number(e.currentTarget.value)) }}>
            {WORLD_SIZES.map((s) => <option key={s} value={String(s)}>{TEXTOS.km(s)}</option>)}
          </select>
        </label>
      )}
      {status !== null && (
        <p class="share">
          {status.addresses.length > 0 ? T.share : T.noNetwork}
          {status.addresses.length > 0 && <b>{status.addresses[0]}:{port}</b>}
          {status.addresses.length > 0 && <small>{T.internet(port)}</small>}
        </p>
      )}
      <button type="submit" disabled={busy || status === null}>{busy ? T.starting : status?.saved ? T.resume : T.create}</button>
      {problem && (
        <p class="error" role="alert">
          {problem.error === 'name' ? TEXTOS.errors.name : T.errors[problem.error](port)}
          {'detail' in problem && problem.detail !== '' && problem.error === 'failed' && <small>{problem.detail}</small>}
        </p>
      )}
    </form>
  )
}

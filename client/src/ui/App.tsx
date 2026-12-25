import { useMemo, useState } from 'preact/hooks'
import { GameSession } from '../game/session.ts'
import type { UiStore } from '../game/state.ts'
import { socketUrl } from '../net/address.ts'
import { browserStore, read, tokenFor } from '../net/token.ts'
import type { Quality } from '../render/api.ts'
import { TEXTOS } from '../textos.ts'
import { Entry, Loading } from './Entry.tsx'
import type { EntryForm } from './Entry.tsx'
import { useUi } from './hooks.ts'
import { Hud } from './Hud.tsx'
import { InventoryPanel } from './Inventory.tsx'

const NAME_KEY = 'amon.name'
const HOST_KEY = 'amon.host'

export interface AppProps {
  store: UiStore
  /** Host que sirvió la página, o `null` dentro del programa instalado. */
  served: string | null
  quality: Quality
  scripted: boolean
  world: HTMLElement
  onSession: (session: GameSession | null) => void
}

export function App({ store, served, quality, scripted, world, onSession }: AppProps) {
  const ui = useUi(store)
  const [session, setSession] = useState<GameSession | null>(null)
  const storage = useMemo(browserStore, [])
  const [form, setForm] = useState<EntryForm>(() => ({
    name: read(storage, NAME_KEY) ?? '', host: served ?? read(storage, HOST_KEY) ?? 'localhost', password: '',
  }))

  const enter = (next: EntryForm): void => {
    setForm(next)
    try {
      storage?.setItem(NAME_KEY, next.name)
      storage?.setItem(HOST_KEY, next.host)
    } catch {
      // Modo privado: la próxima vez hay que volver a escribirlo.
    }
    const created = new GameSession({
      url: socketUrl(next.host), credentials: { name: next.name, password: next.password, token: tokenFor(next.host, storage) },
      quality, scripted, container: world,
    }, store, () => {
      setSession(null)
      onSession(null)
    })
    setSession(created)
    onSession(created)
    created.start()
  }

  if (ui.screen === 'loading') return <Loading ui={ui} />
  if (ui.screen === 'entry' || !session) {
    return <Entry ui={ui} initial={form} onEnter={enter} onError={(error) => { store.set({ error }) }} />
  }
  const paused = !ui.locked && !ui.scripted && ui.panel === 'none' && ui.death === null
  return (
    <>
      <Hud ui={ui} session={session} />
      {ui.panel === 'inventory' && <InventoryPanel ui={ui} session={session} />}
      {ui.death && <Death ui={ui} session={session} />}
      {paused && <Pause session={session} />}
    </>
  )
}

function Pause({ session }: { session: GameSession }) {
  return (
    <div class="pause" onClick={() => { session.resume() }}>
      <h2>{TEXTOS.pause.title}</h2>
      <dl>{TEXTOS.pause.keys.map(([key, does]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{does}</dd></div>)}</dl>
    </div>
  )
}

function Death({ ui, session }: { ui: ReturnType<typeof useUi>; session: GameSession }) {
  const { death } = ui
  if (!death) return null
  return (
    <div class="death" role="alertdialog" aria-labelledby="death-title">
      <h2 id="death-title">{TEXTOS.death.title}</h2>
      {death.killer !== '' && <p>{TEXTOS.death.by(death.killer, TEXTOS.items[death.item], Math.round(death.distance))}</p>}
      <p class="quiet">{TEXTOS.death.alone}</p>
      <button type="button" autofocus onClick={() => { session.respawn() }}>{TEXTOS.death.respawn}</button>
    </div>
  )
}

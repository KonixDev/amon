import { useMemo, useState } from 'preact/hooks'
import { GameSession } from '../game/session.ts'
import type { UiStore } from '../game/state.ts'
import { socketUrl } from '../net/address.ts'
import { desktop } from '../net/desktop.ts'
import { browserStore, read, tokenFor } from '../net/token.ts'
import type { Quality } from '../render/api.ts'
import { TEXTOS } from '../textos.ts'
import { Entry, Loading } from './Entry.tsx'
import type { EntryForm } from './Entry.tsx'
import type { Hosted } from './Host.tsx'
import { useUi } from './hooks.ts'
import { Hud } from './Hud.tsx'
import { InventoryPanel } from './Inventory.tsx'

const NAME_KEY = 'amon.name'
const HOST_KEY = 'amon.host'
/** La identidad en la partida propia no depende del puerto: cambiarlo no puede hacer perder el personaje. */
const OWN_GAME = 'partida-propia'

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

  /** Direcciones para pasarle a otro, mientras la partida es de esta PC. */
  const [shared, setShared] = useState<string[] | null>(null)

  const enter = (next: EntryForm, hosted: Hosted | null = null): void => {
    setForm(hosted ? { ...form, name: next.name } : next)
    setShared(hosted?.addresses ?? null)
    try {
      storage?.setItem(NAME_KEY, next.name)
      if (hosted === null) storage?.setItem(HOST_KEY, next.host)
    } catch {
      // Modo privado: la próxima vez hay que volver a escribirlo.
    }
    const created = new GameSession({
      url: socketUrl(next.host), credentials: { name: next.name, password: next.password, token: tokenFor(hosted ? OWN_GAME : next.host, storage) },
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
    return <Entry ui={ui} initial={form} onEnter={(next) => { enter(next) }} onHosted={(hosted) => { enter(hosted, hosted) }} onError={(error) => { store.set({ error }) }} />
  }
  const paused = !ui.locked && !ui.scripted && ui.panel === 'none' && ui.death === null
  return (
    <>
      <Hud ui={ui} session={session} />
      {ui.panel === 'inventory' && <InventoryPanel ui={ui} session={session} />}
      {ui.death && <Death ui={ui} session={session} />}
      {paused && <Pause session={session} shared={shared} />}
    </>
  )
}

/** Cierra guardando la partida propia, si la hay, y vuelve a la entrada con la página limpia. */
async function leave(session: GameSession): Promise<void> {
  session.dispose()
  await desktop?.stop()
  location.reload()
}

function Pause({ session, shared }: { session: GameSession; shared: string[] | null }) {
  return (
    <div class="pause" onClick={() => { session.resume() }}>
      <h2>{TEXTOS.pause.title}</h2>
      <dl>{TEXTOS.pause.keys.map(([key, does]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{does}</dd></div>)}</dl>
      {shared !== null && shared.length > 0 && <p class="share">{TEXTOS.host.share}<b>{shared[0]}</b></p>}
      {desktop !== null && (
        <button type="button" onClick={(event) => { event.stopPropagation(); void leave(session) }}>
          {shared !== null ? TEXTOS.host.close : TEXTOS.pause.leave}
        </button>
      )}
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

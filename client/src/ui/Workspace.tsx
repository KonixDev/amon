/** Lo que abre Tab: a la izquierda se fabrica, en el centro está lo propio y a la derecha lo que esté abierto. */
import type { GameSession } from '../game/session.ts'
import type { UiState, UiStore } from '../game/state.ts'
import { TEXTOS } from '../textos.ts'
import { Crafting } from './Crafting.tsx'
import { useSelect } from './hooks.ts'
import { Storage } from './Storage.tsx'

const noticeOf = (ui: UiState): UiState['notice'] => ui.notice

export function Workspace({ store, session }: { store: UiStore; session: GameSession }) {
  return (
    <div class="panel-back" onPointerDown={(e) => { if (e.target === e.currentTarget) session.closePanel(true) }}>
      <div class="workspace">
        <Crafting store={store} session={session} />
        <Storage store={store} session={session} />
      </div>
      <Notice store={store} />
    </div>
  )
}

/** Los avisos del HUD quedan tapados por el panel. */
function Notice({ store }: { store: UiStore }) {
  const notice = useSelect(store, noticeOf)
  return <p class="panel-notice" role="status">{notice && TEXTOS.codes[notice.code]}</p>
}

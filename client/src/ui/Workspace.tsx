/** Lo que abre Tab: a la izquierda se fabrica, en el centro está lo propio y a la derecha lo que esté abierto. */
import type { GameSession } from '../game/session.ts'
import type { UiStore } from '../game/state.ts'
import { Crafting } from './Crafting.tsx'
import { PanelNotice } from './PanelNotice.tsx'
import { Storage } from './Storage.tsx'

export function Workspace({ store, session }: { store: UiStore; session: GameSession }) {
  return (
    <div class="panel-back" onPointerDown={(e) => { if (e.target === e.currentTarget) session.closePanel(true) }}>
      <div class="workspace">
        <Crafting store={store} session={session} />
        <Storage store={store} session={session} />
      </div>
      <PanelNotice store={store} />
    </div>
  )
}

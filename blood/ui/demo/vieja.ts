/** Las vistas del cliente actual (Preact) con el mismo estado. */
import type { ComponentType, h as createElement, render as renderTree } from '../../../client/node_modules/preact/src/index.d.ts'
import { Store } from '../../../client/src/game/state.ts'
import * as app from '../../../client/src/ui/App.tsx'
import { CodePad } from '../../../client/src/ui/CodePad.tsx'
import { Death } from '../../../client/src/ui/Death.tsx'
import { Entry, Loading } from '../../../client/src/ui/Entry.tsx'
import { HammerMenu, LockMenu, PlanMenu } from '../../../client/src/ui/HammerMenu.tsx'
import { Hud } from '../../../client/src/ui/Hud.tsx'
import { Workspace } from '../../../client/src/ui/Workspace.tsx'
import * as net from '../../../client/src/net/desktop.ts'
import type { DesktopBridge } from '../../../client/src/net/desktop.ts'
import type { GameSession } from '../../../client/src/game/session.ts'
import type { DemoState } from './estados.ts'

// Lo que agrega `reemplazos.ts`.
const { Pause, h, render } = app as unknown as {
  Pause: ComponentType<{ session: GameSession; shared: string[] | null }>; h: typeof createElement; render: typeof renderTree
}
const { setDesktop } = net as unknown as { setDesktop: (next: DesktopBridge | null) => void }

/** Una partida de mentira: contesta lo que las vistas leen y todo lo demás no hace nada. */
function fakeSession({ stash, claim, yaw, at, piece }: DemoState): GameSession {
  const answers: Record<string, unknown> = {
    stash: { store: new Store(stash) }, claim: new Store(claim), controls: { yaw }, player: () => at, selectedPiece: () => piece,
  }
  return new Proxy({}, { get: (_, name) => answers[String(name)] ?? (() => {}) }) as GameSession
}

export function showOld(state: DemoState, root: Element): void {
  const { desktop, info, ui } = state
  setDesktop(desktop && { status: () => Promise.resolve(desktop), host: () => new Promise(() => {}), stop: () => Promise.resolve() })
  globalThis.fetch = Object.assign(() => (info ? Promise.resolve(new Response(JSON.stringify(info))) : Promise.reject(new Error('nadie'))), { preconnect: () => {} })
  render(null, root)
  const store = new Store(ui)
  const session = fakeSession(state)
  if (ui.screen === 'loading') {
    render(h(Loading, { ui }), root)
    return
  }
  if (ui.screen === 'entry') {
    render(h(Entry, { ui, initial: { name: state.name, host: state.host, password: '' }, onEnter: () => {}, onHosted: () => {}, onError: () => {} }), root)
    return
  }
  const { panel, code, menuPiece, death } = ui
  // El mismo orden que `App`.
  render([
    h(Hud, { ui, session }),
    panel === 'inventory' && h(Workspace, { store, session }),
    panel === 'code' && code && h(CodePad, { pad: code, store, session }),
    panel === 'plan' && h(PlanMenu, { store, session }),
    panel === 'hammer' && menuPiece && h(HammerMenu, { piece: menuPiece, store, session }),
    panel === 'lock' && menuPiece && h(LockMenu, { piece: menuPiece, store, session }),
    death && h(Death, { death, store, session }),
    !ui.locked && !ui.scripted && panel === 'none' && death === null && h(Pause, { session, shared: state.shared }),
  ], root)
}

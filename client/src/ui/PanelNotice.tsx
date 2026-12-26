/** Aviso del servidor sobre los paneles que tapan el centro del HUD. */
import type { UiState, UiStore } from '../game/state.ts'
import { useSelect } from './hooks.ts'

const noticeOf = (ui: UiState): UiState['notice'] => ui.notice

export function PanelNotice({ store }: { store: UiStore }) {
  const notice = useSelect(store, noticeOf)
  return <p class="panel-notice" role="status">{notice?.text}</p>
}

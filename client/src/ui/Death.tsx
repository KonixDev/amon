import { ItemId } from '@amon/shared/protocol'
import type { Bed } from '@amon/shared/protocol'
import { useMemo } from 'preact/hooks'
import type { GameSession } from '../game/session.ts'
import type { StashState } from '../game/stash.ts'
import type { DeathInfo, UiStore } from '../game/state.ts'
import { TEXTOS } from '../textos.ts'
import { useSelect, useTicker } from './hooks.ts'
import { PanelNotice } from './PanelNotice.tsx'

const T = TEXTOS.death
const bedsOf = (stash: StashState): readonly Bed[] => stash.beds

/** Texto de causa de muerte: jugador, cerradura con código o explosivo (propio o sin dueño conectado). */
export function deathMessage(death: DeathInfo): string | null {
  if (death.killer !== '') return T.by(death.killer, TEXTOS.items[death.item], Math.round(death.distance))
  if (death.item === ItemId.CodeLock) return T.byCodeLock
  if (death.item === ItemId.HomemadeBomb || death.item === ItemId.ExplosiveCharge) {
    return death.self ? T.byOwnExplosive(TEXTOS.items[death.item]) : T.byExplosive(TEXTOS.items[death.item])
  }
  return null
}

export function Death({ death, store, session }: { death: DeathInfo; store: UiStore; session: GameSession }) {
  const beds = useSelect(session.stash.store, bedsOf)
  const now = useTicker(500, beds.length > 0)
  // Distancia y rumbo desde donde murió.
  const from = useMemo(() => session.player(), [session])
  const waited = now - session.stash.store.value.bedsAt
  const detail = deathMessage(death)
  return (
    <div class="death" role="alertdialog" aria-labelledby="death-title">
      <h2 id="death-title">{T.title}</h2>
      {detail && <p>{detail}</p>}
      <p class="quiet">{T.alone}</p>
      <button type="button" autofocus onClick={() => { session.respawn() }}>{beds.length > 0 ? T.respawn : T.respawnOnly}</button>
      {beds.length > 0 && (
        <div class="beds">
          <h3>{T.beds}</h3>
          {beds.map(({ pieceId, pos, readyInMs }, i) => {
            const dx = pos.x - from.x
            const dz = pos.z - from.z
            const left = Math.max(readyInMs - waited, 0)
            // El norte es -z y se cuenta hacia el este, como en la brújula.
            const point = (Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) + 8) % 8
            return (
              <button key={pieceId} type="button" disabled={left > 0} onClick={() => { session.respawnAt(pieceId) }}>
                {T.bed(i + 1, Math.round(Math.hypot(dx, dz)), point)}<span>{left > 0 ? T.bedWait(TEXTOS.seconds(left)) : T.bedReady}</span>
              </button>
            )
          })}
        </div>
      )}
      <PanelNotice store={store} />
    </div>
  )
}

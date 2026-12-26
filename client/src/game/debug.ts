/** `window.__amon`: lo que leen las pruebas y las mediciones. Ver docs/CONTRATOS.md §8. */
import type { ItemId, PieceKind, Side, Tier } from '@amon/shared/protocol'
import type { GameSession, Marks } from './session.ts'

export interface AmonTest {
  look(yaw: number, pitch: number): void
  /** Aprieta una combinación de `Button` por un rato; la promesa termina cuando se suelta. */
  press(buttons: number, ms: number): Promise<void>
  /** Un clic izquierdo. */
  use(): void
  /** Mantiene apretado el clic izquierdo. */
  hold(ms: number): Promise<void>
  select(slot: number): void
  reload(): void
  interact(): void
  piece(piece: PieceKind): void
  move(from: number, to: number, count: number): void
  craft(item: ItemId, count: number): void
  cancelCraft(index: number): void
  learn(item: ItemId): void
  /** Abre un contenedor por el id de su pieza. */
  open(pieceId: number): void
  /** Puerta, farol, fogata, horno o reciclador. */
  toggle(pieceId: number): void
  upgrade(pieceId: number, tier: Tier): void
  repair(pieceId: number): void
  demolish(pieceId: number): void
  authorize(pieceId: number): void
  lock(pieceId: number): void
  unlock(pieceId: number): void
  transfer(fromSide: Side, from: number, toSide: Side, to: number, count: number): void
  /** Pone lo que muestra la vista previa. */
  place(): void
  drop(slot: number, count: number): void
  chat(text: string): void
  respawn(): void
  props(reach: number): ReturnType<GameSession['propsNear']>
  state(): ReturnType<GameSession['snapshot']> | null
}
export interface AmonHandle {
  stats(): ReturnType<GameSession['stats']>
  net(): ReturnType<GameSession['net']> | null
  readonly marks: Marks | null
  player(): ReturnType<GameSession['player']> | null
  test?: AmonTest
}

/** Devuelve la función que avisa cuál es la partida en curso. */
export function exposeForTests(scripted: boolean): (session: GameSession | null) => void {
  let current: GameSession | null = null
  const handle: AmonHandle = {
    stats: () => current?.stats() ?? null,
    net: () => current?.net() ?? null,
    get marks() { return current?.marks ?? null },
    player: () => current?.player() ?? null,
  }
  if (scripted) {
    handle.test = {
      look: (yaw, pitch) => { current?.controls.look(yaw, pitch) },
      press: (buttons, ms) => {
        current?.controls.force(buttons, performance.now() + ms)
        return new Promise((resolve) => { setTimeout(resolve, ms) })
      },
      use: () => {
        current?.controls.click()
        if (current) current.controls.using = false
      },
      hold: (ms) => {
        const session = current
        session?.controls.click()
        return new Promise((resolve) => {
          setTimeout(() => {
            if (session) session.controls.using = false
            resolve()
          }, ms)
        })
      },
      select: (slot) => { current?.select(slot) },
      reload: () => { current?.reload() },
      interact: () => { current?.interact() },
      piece: (piece) => { current?.setPiece(piece) },
      move: (from, to, count) => { current?.move(from, to, count) },
      craft: (item, count) => { current?.craft(item, count) },
      cancelCraft: (index) => { current?.cancelCraft(index) },
      learn: (item) => { current?.learn(item) },
      open: (pieceId) => { current?.open(pieceId) },
      toggle: (pieceId) => { current?.toggle(pieceId) },
      upgrade: (pieceId, tier) => { current?.upgrade(pieceId, tier) },
      repair: (pieceId) => { current?.repair(pieceId) },
      demolish: (pieceId) => { current?.demolish(pieceId) },
      authorize: (pieceId) => { current?.authorize(pieceId) },
      lock: (pieceId) => { current?.lock(pieceId) },
      unlock: (pieceId) => { current?.unlock(pieceId) },
      transfer: (fromSide, from, toSide, to, count) => { current?.transfer(fromSide, from, toSide, to, count) },
      place: () => { current?.place() },
      drop: (slot, count) => { current?.drop(slot, count) },
      chat: (text) => { current?.chat(text) },
      respawn: () => { current?.respawn() },
      props: (reach) => current?.propsNear(reach) ?? [],
      state: () => current?.snapshot() ?? null,
    }
  }
  Object.assign(window, { __amon: handle })
  return (session) => { current = session }
}

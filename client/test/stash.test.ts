/** Orden de los mensajes de la etapa 2, contra un servidor falso que contesta como dice docs/CONTRATOS.md §11. */
import { describe, expect, test } from 'bun:test'
import { createContainer, createInventory } from '@amon/shared/game'
import { ActionCode, ActionKind, HitZone, ItemId, PieceKind, UseAction, decodeServer, encodeServer } from '@amon/shared/protocol'
import type { ClientMessage, ServerMessage } from '@amon/shared/protocol'
import { GameSession } from '../src/game/session.ts'
import { Store, initialState } from '../src/game/state.ts'

const container = (pieceId: number, on = false): ServerMessage =>
  ({ type: 'Container', pieceId, piece: PieceKind.Furnace, on, slots: createContainer(PieceKind.Furnace)!.slice() })
const done = (action: ActionKind, code: ActionCode = ActionCode.Ok): ServerMessage => ({ type: 'ActionResult', action, code })

function play() {
  const ui = new Store(initialState())
  const session = new GameSession({
    url: 'ws://localhost:1/ws', credentials: { name: 'Ana', password: '', token: new Uint8Array(32) }, quality: 'low', scripted: true,
    container: {} as HTMLElement,
  }, ui, () => {})
  const sent: ClientMessage[] = []
  // La conexión anota lo que sale en vez de mandarlo.
  session['connection'].send = (message) => sent.push(message) > 0
  const stash = session.stash.store
  /** Pasa por el código binario de verdad. */
  const receive = (...messages: ServerMessage[]): void => {
    for (const message of messages) {
      const arrived = decodeServer(encodeServer(message))
      if (!arrived || arrived.type === 'Welcome' || arrived.type === 'Reject' || arrived.type === 'Pong') throw new Error('no es de una partida')
      session['receive'](arrived)
    }
  }
  return { ui, session, sent, stash, receive }
}
// El panel suelta el mouse al abrirse; acá no hay página.
Object.assign(globalThis, { document: { pointerLockElement: null } })

describe('contenedor abierto', () => {
  test('se abre con el panel, se actualiza, y al cerrarlo el servidor sigue abierto lo propio', () => {
    const { ui, session, sent, stash, receive } = play()
    session.open(7)
    expect(sent).toEqual([{ type: 'Use', pieceId: 7, action: UseAction.Open, code: '' }])
    receive(container(7), done(ActionKind.Use))
    expect(ui.value.panel).toBe('inventory')
    receive(container(7, true))
    expect(stash.value.container).toMatchObject({ pieceId: 7, on: true })
    receive({ type: 'ContainerClosed' })
    expect(stash.value.container).toBeNull()
    expect(ui.value.panel).toBe('inventory')
    // Ya estaba cerrado de aquel lado: no hay nada que avisar.
    session.closePanel()
    expect(sent).toHaveLength(1)
  })

  test('un Container que llega después de cerrar no lo reabre', () => {
    const { ui, session, sent, stash, receive } = play()
    session.open(7)
    receive(container(7), done(ActionKind.Use))
    session.closePanel()
    expect(sent.at(-1)).toEqual({ type: 'CloseContainer' })
    receive(container(7, true), { type: 'ContainerClosed' }, done(ActionKind.CloseContainer), container(7))
    expect(stash.value.container).toBeNull()
    expect(ui.value.panel).toBe('none')
    // Se había cerrado también de aquel lado: no es un error de nadie.
    receive(done(ActionKind.CloseContainer, ActionCode.Invalid))
    expect(ui.value.notice).toBeNull()
  })

  test('cerrar y abrir otro enseguida: ni lo viejo ni el eco del cierre lo pisan', () => {
    for (const echo of [[{ type: 'ContainerClosed' }, done(ActionKind.CloseContainer)], [done(ActionKind.CloseContainer), { type: 'ContainerClosed' }]] as ServerMessage[][]) {
      const { session, stash, receive } = play()
      session.open(7)
      receive(container(7), done(ActionKind.Use))
      session.closePanel()
      session.open(8)
      receive(container(7, true), ...echo)
      expect(stash.value.container).toBeNull()
      receive(container(8), done(ActionKind.Use))
      expect(stash.value.container?.pieceId).toBe(8)
    }
  })

  test('trabado pide el código; si no se pudo abrir, lo que llegue después no abre nada', () => {
    const { ui, session, sent, stash, receive } = play()
    session.open(7)
    receive(done(ActionKind.Use, ActionCode.Locked))
    expect(ui.value).toMatchObject({ panel: 'code', code: { pieceId: 7, mode: 'enter' } })
    session.sendCode('1234')
    expect(sent.at(-1)).toEqual({ type: 'Use', pieceId: 7, action: UseAction.EnterCode, code: '1234' })
    expect(ui.value.panel).toBe('none')
    receive(done(ActionKind.Use, ActionCode.WrongCode), container(7))
    expect(ui.value.notice?.code).toBe(ActionCode.WrongCode)
    expect(stash.value.container).toBeNull()
  })

  test('muerto no se abre nada', () => {
    const { ui, session, sent, stash, receive } = play()
    session.open(7)
    receive({ type: 'Death', killerId: 2, killerName: 'Caro', item: ItemId.Bow, distance: 3 }, container(7))
    expect(stash.value.container).toBeNull()
    expect(ui.value.panel).toBe('none')
    expect(sent.at(-1)).toEqual({ type: 'CloseContainer' })
  })
})

test('la cola, lo aprendido y las bolsas de dormir no avisan al HUD', () => {
  const { ui, session, stash, receive } = play()
  session.open(7)
  receive(container(7))
  let hud = 0
  ui.subscribe(() => { hud++ })
  receive(
    { type: 'CraftQueue', jobs: [{ item: ItemId.Bow, count: 2, leftMs: 100, totalMs: 15_000 }] }, { type: 'Blueprints', items: [ItemId.CodeLock] },
    { type: 'Beds', beds: [{ pieceId: 5, pos: { x: 1, y: 2, z: 3 }, readyInMs: 9000 }] }, container(7, true))
  expect(hud).toBe(0)
  expect(stash.value).toMatchObject({ queue: [{ item: ItemId.Bow, count: 2 }], learned: [ItemId.CodeLock], beds: [{ pieceId: 5 }], container: { on: true } })
})

test('un golpe corta la curación y deja curarse de nuevo; la recarga sigue', () => {
  const { ui, receive } = play()
  ui.set({ busy: { key: 1, ms: 4000, item: ItemId.Medkit } })
  receive({ type: 'HitConfirm', zone: HitZone.Head, damage: 5, killed: false })
  expect(ui.value.busy).not.toBeNull()
  receive({ type: 'Hurt', damage: 5, fromYaw: 0 })
  expect(ui.value.busy).toBeNull()
  ui.set({ busy: { key: 2, ms: 2000, item: ItemId.None } })
  receive({ type: 'Hurt', damage: 5, fromYaw: 0 })
  expect(ui.value.busy).not.toBeNull()
})

test('mover: adentro de lo propio es MoveItem, entre lados Transfer, y lo imposible no se manda', () => {
  const { session, sent, receive } = play()
  const slots = createInventory().slice()
  slots[0] = { item: ItemId.Wood, count: 50, extra: 0 }
  receive({ type: 'Inventory', slots, selected: 0 })
  session.transfer(0, 0, 0, 4, 50)
  session.transfer(0, 0, 1, 255, 50)
  expect(sent).toEqual([{ type: 'MoveItem', from: 0, to: 4, count: 50 }])
  session.open(7)
  receive(container(7))
  session.transfer(0, 0, 1, 255, 50)
  session.transfer(0, 3, 1, 255, 1)
  expect(sent.slice(2)).toEqual([{ type: 'Transfer', fromSide: 0, from: 0, toSide: 1, to: 255, count: 50 }])
})

test('un clic sin arrastrar suelta donde estaba: no se manda nada, ni de un lado ni del otro', () => {
  const { session, sent, receive } = play()
  const slots = createInventory().slice()
  slots[2] = { item: ItemId.Stone, count: 30, extra: 0 }
  receive({ type: 'Inventory', slots, selected: 0 })
  session.open(7)
  const inside = createContainer(PieceKind.Furnace)!.slice()
  inside[1] = { item: ItemId.Wood, count: 50, extra: 0 }
  receive({ type: 'Container', pieceId: 7, piece: PieceKind.Furnace, on: false, slots: inside })
  sent.length = 0
  // Clic simple lleva todo; clic derecho, la mitad.
  for (const count of [50, 25]) session.transfer(1, 1, 1, 1, count)
  for (const count of [30, 15]) session.transfer(0, 2, 0, 2, count)
  expect(sent).toEqual([])
  session.transfer(1, 1, 1, 2, 25)
  expect(sent).toEqual([{ type: 'Transfer', fromSide: 1, from: 1, toSide: 1, to: 2, count: 25 }])
})

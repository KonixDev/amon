import { describe, expect, test } from 'bun:test'
import { PROTOCOL_VERSION, WORLDGEN_VERSION } from '@amon/shared/config'
import { addItem, createInventory } from '@amon/shared/game'
import { ActionCode, ActionKind, ClaimState, ItemId, PieceKind, PieceState, Tier, UseAction, decodeServer, encodeServer } from '@amon/shared/protocol'
import type { BuildPiece, ClientMessage, ServerMessage } from '@amon/shared/protocol'
import { actionNotice, hammerOptions, isLowUpkeep, upkeepRemainingSec } from '../src/game/hammer.ts'
import { targetOf } from '../src/game/look.ts'
import { GameSession } from '../src/game/session.ts'
import { Store, initialState } from '../src/game/state.ts'
import { TEXTOS } from '../src/textos.ts'
import { deathMessage } from '../src/ui/Death.tsx'

const piece = (overrides: Partial<BuildPiece> = {}): BuildPiece => ({
  id: 10, piece: PieceKind.Wall, tier: Tier.Twig, pos: { x: 0, y: 0, z: -3 }, yaw: 0, hp: 10, owner: 1, state: 0, ...overrides,
})

function inv(...items: readonly [ItemId, number][]) {
  let out = createInventory()
  for (const [item, count] of items) out = addItem(out, item, count).inventory
  return out
}

describe('martillo: opciones y motivos', () => {
  test('pared de paja sana en zona propia ofrece madera/piedra/metal y reparar dice entera', () => {
    const plan = hammerOptions(piece(), inv([ItemId.Wood, 120], [ItemId.Stone, 50]), ClaimState.Own)
    expect(plan.isStructure).toBe(true)
    expect(plan.maxTier).toBe(false)
    expect(plan.upgrades.map((u) => [u.tier, u.reason])).toEqual([
      [Tier.Wood, null],
      [Tier.Stone, 'noResources'],
      [Tier.Metal, 'noResources'],
    ])
    const stone = plan.upgrades[1]!
    expect(stone.cost).toEqual([{ item: ItemId.Stone, count: 180, have: 50, missing: 130 }])
    expect(plan.repair.reason).toBe('full')
    expect(plan.demolish).toEqual({ available: true, reason: null })
  })

  test('pared de metal dañada no tiene más niveles y sí reparar con su costo', () => {
    const plan = hammerOptions(piece({ tier: Tier.Metal, hp: 500 }), inv([ItemId.Metal, 30]), ClaimState.None)
    expect(plan.upgrades).toHaveLength(0)
    expect(plan.maxTier).toBe(true)
    expect(plan.repair.reason).toBeNull()
    expect(plan.repair.cost).toEqual([{ item: ItemId.Metal, count: 30, have: 30, missing: 0 }])
  })

  test('en zona ajena todo queda bloqueado por zona ajena (salvo reparar entera)', () => {
    const damaged = hammerOptions(piece({ tier: Tier.Wood, hp: 100 }), inv([ItemId.Stone, 500], [ItemId.Wood, 500]), ClaimState.Foreign)
    expect(damaged.upgrades.every((u) => u.reason === 'foreign')).toBe(true)
    expect(damaged.repair.reason).toBe('foreign')
    expect(damaged.demolish.reason).toBe('foreign')
    const full = hammerOptions(piece({ tier: Tier.Wood, hp: 250 }), inv([ItemId.Stone, 500]), ClaimState.Foreign)
    expect(full.repair.reason).toBe('full')
  })

  test('puerta solo mejora de madera a metal y colocable solo repara', () => {
    const door = hammerOptions(piece({ piece: PieceKind.Door, tier: Tier.Wood, hp: 100 }), inv([ItemId.Metal, 80], [ItemId.Wood, 30]), ClaimState.Own)
    expect(door.upgrades.map((u) => u.tier)).toEqual([Tier.Metal])
    expect(door.repair.reason).toBeNull()
    expect(door.demolish.available).toBe(true)

    const box = hammerOptions(piece({ piece: PieceKind.SmallBox, tier: Tier.Wood, hp: 75 }), inv([ItemId.Wood, 10]), ClaimState.Own)
    expect(box.isStructure).toBe(false)
    expect(box.upgrades).toHaveLength(0)
    expect(box.maxTier).toBe(false)
    expect(box.repair.reason).toBe('noResources')
    expect(box.repair.cost[0]?.missing).toBeGreaterThan(0)
    expect(box.demolish.available).toBe(false)
  })
})

describe('zona y descuento de mantenimiento', () => {
  test('descuenta segundos sin ir abajo de 0 y marca rojo con menos de 2 horas o sin materiales', () => {
    const own = { state: ClaimState.Own, upkeepSec: 7210, at: 1000 }
    expect(upkeepRemainingSec(own, 1000)).toBe(7210)
    expect(isLowUpkeep(own, 1000)).toBe(false)
    expect(upkeepRemainingSec(own, 16_000)).toBe(7195)
    expect(isLowUpkeep(own, 16_000)).toBe(true)
    expect(upkeepRemainingSec(own, 9_000_000)).toBe(0)
    expect(isLowUpkeep({ state: ClaimState.Own, upkeepSec: 0, at: 1000 }, 1000)).toBe(true)
    expect(upkeepRemainingSec({ state: ClaimState.Foreign, upkeepSec: 500, at: 1000 }, 1000)).toBe(0)
    expect(isLowUpkeep({ state: ClaimState.Foreign, upkeepSec: 0, at: 1000 }, 1000)).toBe(false)
  })

  test('formateo de mantenimiento en español', () => {
    expect(TEXTOS.claim.upkeep(0)).toBe('Sin materiales')
    expect(TEXTOS.claim.upkeep(45)).toBe('< 1 min')
    expect(TEXTOS.claim.upkeep(300)).toBe('5 min')
    expect(TEXTOS.claim.upkeep(7500)).toBe('2 h 5 min')
    expect(TEXTOS.claim.upkeep(90_000)).toBe('1 d 1 h')
  })
})

describe('avisos según acción y código', () => {
  test('traduce cada rechazo especial del martillo y cerradura', () => {
    expect(actionNotice(ActionKind.Repair, ActionCode.TooFast)).toBe(TEXTOS.hammer.damagedRecently)
    expect(actionNotice(ActionKind.Upgrade, ActionCode.TooFast)).toBe(TEXTOS.hammer.damagedRecently)
    expect(actionNotice(ActionKind.Demolish, ActionCode.Invalid)).toBe(TEXTOS.hammer.demolishExpired)
    expect(actionNotice(ActionKind.Repair, ActionCode.Invalid)).toBe(TEXTOS.hammer.reasons.full)
    expect(actionNotice(ActionKind.Use, ActionCode.WrongCode, UseAction.EnterCode)).toBe(TEXTOS.lock.wrongCode)
    expect(actionNotice(ActionKind.Use, ActionCode.TooFast, UseAction.EnterCode)).toBe(TEXTOS.lock.wait)
    expect(actionNotice(ActionKind.Fire, ActionCode.TooFast)).toBeNull()
    expect(actionNotice(ActionKind.Build, ActionCode.NotAuthorized)).toBe(TEXTOS.codes[ActionCode.NotAuthorized])
    expect(actionNotice(ActionKind.Upgrade, ActionCode.Ok)).toBeNull()
  })
})

describe('sesión: Claim, menú del martillo y cerradura ya puesta', () => {
  Object.assign(globalThis, { document: { pointerLockElement: null } })

  function play() {
    const ui = new Store(initialState())
    const session = new GameSession({
      url: 'ws://localhost:1/ws', credentials: { name: 'Ana', password: '', token: new Uint8Array(32) }, quality: 'low', scripted: true,
      container: {} as HTMLElement,
    }, ui, () => {})
    const sent: ClientMessage[] = []
    session['connection'].send = (message) => sent.push(message) > 0
    const receive = (...messages: ServerMessage[]): void => {
      for (const message of messages) {
        const arrived = decodeServer(encodeServer(message))
        if (!arrived || arrived.type === 'Welcome' || arrived.type === 'Reject' || arrived.type === 'Pong') throw new Error('inesperado')
        session['receive'](arrived)
      }
    }
    return { ui, session, sent, receive }
  }

  test('Claim no redibuja UiStore y se expone en snapshot()', () => {
    const { ui, session, receive } = play()
    let hudCalls = 0
    ui.subscribe(() => { hudCalls++ })
    receive({ type: 'Claim', state: ClaimState.Own, upkeepSec: 3600 })
    expect(hudCalls).toBe(0)
    expect(session.snapshot().claim.state).toBe(ClaimState.Own)
    expect(session.snapshot().claim.upkeepSec).toBeGreaterThan(3590)
  })

  test('si la pieza cambia o se borra con el menú del martillo abierto, actualiza o cierra', () => {
    const { ui, receive } = play()
    const wall = piece({ id: 55, tier: Tier.Twig, hp: 10 })
    receive({ type: 'BuildAdd', pieces: [wall] })
    ui.set({ panel: 'hammer', menuPiece: wall })
    receive({ type: 'BuildUpdate', id: 55, tier: Tier.Wood, hp: 250, state: 0 })
    expect(ui.value.menuPiece?.tier).toBe(Tier.Wood)
    expect(ui.value.menuPiece?.hp).toBe(250)
    receive({ type: 'BuildRemove', id: 55 })
    expect(ui.value.panel).toBe('none')
    expect(ui.value.menuPiece).toBeNull()
  })

  test('con la cerradura en la mano, una pieza que ya tiene cerradura ofrece abrir normal', () => {
    const bare = piece({ piece: PieceKind.Door, state: 0 })
    const withLock = piece({ piece: PieceKind.Door, state: PieceState.HasLock })
    expect(targetOf(bare, ItemId.CodeLock)?.tap).toBe('addLock')
    expect(targetOf(withLock, ItemId.CodeLock)?.tap).toBe('openDoor')
    expect(targetOf(withLock, ItemId.CodeLock)?.lockMenu).toBe(true)
  })

  test('armario trabado abre el pedido de código al intentar autorizarse', () => {
    const { ui, session, receive } = play()
    session.authorize(20)
    receive({ type: 'ActionResult', action: ActionKind.Use, code: ActionCode.Locked })
    expect(ui.value.panel).toBe('code')
    expect(ui.value.code).toEqual({ pieceId: 20, mode: 'enter' })
  })

  test('el código no queda en el estado ni en snapshot() después de mandarlo', () => {
    const { ui, session, sent } = play()
    session.askCode({ pieceId: 20, mode: 'enter' })
    session.sendCode('4242')
    expect(sent.at(-1)).toEqual({ type: 'Use', pieceId: 20, action: UseAction.EnterCode, code: '4242' })
    expect(JSON.stringify(ui.value)).not.toContain('4242')
    expect(JSON.stringify(session.snapshot())).not.toContain('4242')
    expect(JSON.stringify(session.stash.store.value)).not.toContain('4242')
  })

  test('al reconectar (welcome) se cierran los menús de martillo y cerradura con la pieza vieja', async () => {
    for (const panel of ['hammer', 'lock'] as const) {
      const { ui, session, receive } = play()
      const wall = piece({ id: 77, tier: Tier.Wood, hp: 180 })
      receive({ type: 'BuildAdd', pieces: [wall] })
      session['params'] = { seed: 7, size: 2048 }
      ui.set({ panel, menuPiece: wall, hammerTarget: wall })
      await session['welcome']({
        type: 'Welcome', protocol: PROTOCOL_VERSION, worldgen: WORLDGEN_VERSION,
        playerId: 1, seed: 7, size: 2048, pos: { x: 0, y: 0, z: 0 }, yaw: 0, time: 1000, dayTime: 0.5, dayLengthSec: 1800, serverName: 'test',
      })
      expect(ui.value.panel).toBe('none')
      expect(ui.value.menuPiece).toBeNull()
      expect(ui.value.hammerTarget).toBeNull()
    }
  })

  test('en zona ajena la vista previa roja igual manda Build al servidor y lee su rechazo', () => {
    const { ui, session, sent, receive } = play()
    const request = { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x: 0, y: 0, z: -4 }, yaw: 0 }
    session['preview'] = { request, result: { ok: false, code: ActionCode.NotAuthorized, transform: { x: 0, y: 0, z: -4, yaw: 0 } } }
    session.place()
    expect(sent.at(-1)).toEqual({ type: 'Build', ...request })
    receive({ type: 'ActionResult', action: ActionKind.Build, code: ActionCode.NotAuthorized })
    expect(ui.value.notice?.text).toBe(TEXTOS.codes[ActionCode.NotAuthorized])
  })
})

describe('muerte: explosivos y cerradura', () => {
  test('muestra quién lo puso, sin dueño conectado, propio y descarga de cerradura', () => {
    expect(deathMessage({ killer: 'Beto', item: ItemId.ExplosiveCharge, distance: 3.4, self: false }))
      .toBe(TEXTOS.death.by('Beto', TEXTOS.items[ItemId.ExplosiveCharge], 3))
    expect(deathMessage({ killer: '', item: ItemId.ExplosiveCharge, distance: 2, self: false }))
      .toBe(TEXTOS.death.byExplosive(TEXTOS.items[ItemId.ExplosiveCharge]))
    expect(deathMessage({ killer: '', item: ItemId.HomemadeBomb, distance: 1, self: true }))
      .toBe(TEXTOS.death.byOwnExplosive(TEXTOS.items[ItemId.HomemadeBomb]))
    expect(deathMessage({ killer: '', item: ItemId.CodeLock, distance: 0, self: false }))
      .toBe(TEXTOS.death.byCodeLock)
    expect(deathMessage({ killer: '', item: ItemId.None, distance: 0, self: false })).toBeNull()
  })
})

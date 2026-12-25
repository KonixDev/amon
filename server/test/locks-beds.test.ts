import { describe, expect, test } from 'bun:test'
import { addItem, countItem, createInventory } from '@amon/shared/game'
import {
  ActionCode, ItemId, PieceKind, PieceState, Tier, UseAction,
} from '@amon/shared/protocol'
import { BED_COOLDOWN_MS } from '../src/game/actions.ts'
import { serverInfo } from '../src/http.ts'
import { defaultConfig } from '../src/config.ts'
import { Store } from '../src/store.ts'
import { Harness, SEED, SIZE, TICK } from './harness.ts'

describe('cerraduras con código', () => {
  test('puerta trabada contra desconocido: 5 códigos malos (5 daño cada uno) -> 60 s TooFast incluso reconectado -> código bueno', () => {
    const logs: string[] = []
    const store = new Store(null, { seed: SEED, size: SIZE })
    const h = new Harness({}, store)
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 0, 0.5)

    // Ana construye cimiento + marco de puerta + puerta.
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 2 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.DoorFrame, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const frame = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Door, targetId: frame.id, socket: 6, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const door = h.built.at(-1)!
    a.clear()

    // Ana pone cerradura (toma CodeLock de cualquier casilla) y fija código 4242.
    a.hold(ItemId.CodeLock, 2, 10)
    // Código mal formado no castiga ni funciona antes de AddLock.
    a.say('Use', { pieceId: door.id, action: UseAction.SetCode, code: '1234' })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid])
    a.clear()

    // Beto no puede poner cerradura en la puerta de Ana (sin zona, solo dueño).
    b.hold(ItemId.CodeLock, 1, 10)
    expect(b.use(door, UseAction.AddLock)).toBe(ActionCode.NotAuthorized)
    b.clear()

    expect(a.use(door, UseAction.AddLock)).toBe(ActionCode.Ok)
    expect((door.state & PieceState.HasLock) !== 0).toBe(true)
    expect((door.state & PieceState.Locked) !== 0).toBe(false)
    expect(countItem(a.player.inventory, ItemId.CodeLock)).toBe(1)
    a.clear()

    // Código de 3 letras o no dígitos: Invalid sin castigo.
    a.say('Use', { pieceId: door.id, action: UseAction.SetCode, code: '12a4' })
    a.say('Use', { pieceId: door.id, action: UseAction.SetCode, code: '4242' })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid, ActionCode.Ok])
    expect((door.state & PieceState.Locked) !== 0).toBe(true)

    // Ningún código ni recordado sale en mensajes ni en /info.
    const serialized = JSON.stringify([...a.inbox, ...b.inbox, serverInfo(defaultConfig(SEED), h.game), logs])
    expect(serialized).not.toContain('4242')
    expect(serialized).not.toContain('remembered')
    a.clear()
    b.clear()

    // Beto (desconocido) no puede abrir/cerrar, trabar, destrabar ni cambiar código.
    expect(b.use(door, UseAction.Toggle)).toBe(ActionCode.Locked)
    expect(b.use(door, UseAction.Unlock)).toBe(ActionCode.Locked)
    b.say('Use', { pieceId: door.id, action: UseAction.SetCode, code: '9999' })
    h.run(TICK)
    expect(b.codes().at(-1)).toBe(ActionCode.Locked)
    b.clear()

    // Código inválido (no 4 dígitos) en EnterCode: Invalid sin daño.
    b.say('Use', { pieceId: door.id, action: UseAction.EnterCode, code: '12' })
    h.run(TICK)
    expect(b.codes()).toEqual([ActionCode.Invalid])
    expect(b.player.hp).toBe(100)
    b.clear()

    // 5 códigos malos: 5 de daño cada uno (75 HP) y luego 60 s de TooFast.
    for (let i = 0; i < 5; i++) {
      b.say('Use', { pieceId: door.id, action: UseAction.EnterCode, code: '0000' })
      h.run(250)
    }
    expect(b.codes()).toEqual([
      ActionCode.WrongCode, ActionCode.WrongCode, ActionCode.WrongCode, ActionCode.WrongCode, ActionCode.WrongCode,
    ])
    expect(b.player.hp).toBe(75)
    b.clear()

    // Incluso con código bueno da TooFast, y reconectarse no lo borra.
    b.say('Use', { pieceId: door.id, action: UseAction.EnterCode, code: '4242' })
    h.run(TICK)
    expect(b.codes()).toEqual([ActionCode.TooFast])
    h.game.disconnect(b.session)
    const b2 = h.hello('Beto', 2)
    h.run(250)
    b2.clear()
    b2.say('Use', { pieceId: door.id, action: UseAction.EnterCode, code: '4242' })
    h.run(TICK)
    expect(b2.codes()).toEqual([ActionCode.TooFast])
    b2.clear()

    // Pasados 60 s, el código bueno funciona y Beto puede abrir la puerta.
    h.run(60_500)
    b2.clear()
    b2.say('Use', { pieceId: door.id, action: UseAction.EnterCode, code: '4242' })
    h.run(TICK)
    expect(b2.codes()).toEqual([ActionCode.Ok])
    expect(b2.use(door, UseAction.Toggle)).toBe(ActionCode.Ok)
    expect((door.state & PieceState.Open) !== 0).toBe(true)

    // Ana cambia el código: olvida a Beto.
    a.say('Use', { pieceId: door.id, action: UseAction.SetCode, code: '7777' })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)
    b2.clear()
    expect(b2.use(door, UseAction.Toggle)).toBe(ActionCode.Locked)
    store.close()
  })

  test('caja y armario trabados: cierra a quien la tenía abierta, bloquea Authorize/ClearAuthorized y levantar devuelve ambos o NoSpace', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 1, 0)
    a.hold(ItemId.SmallBox)
    const box = a.put(PieceKind.SmallBox, 0, -2)
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, 1.5, -2)

    // Beto abre la caja mientras está destrabada.
    expect(b.use(box, UseAction.Open)).toBe(ActionCode.Ok)
    expect(b.player.open).toBe(box.id)
    b.clear()

    // Ana pone cerradura y fija código en la caja y el armario: a Beto se le cierra la caja.
    a.hold(ItemId.CodeLock, 2, 10)
    expect(a.use(box, UseAction.AddLock)).toBe(ActionCode.Ok)
    a.say('Use', { pieceId: box.id, action: UseAction.SetCode, code: '1111' })
    expect(a.use(tc, UseAction.AddLock)).toBe(ActionCode.Ok)
    a.say('Use', { pieceId: tc.id, action: UseAction.SetCode, code: '2222' })
    h.run(TICK)
    expect(b.player.open).toBe(null)
    expect(b.all('ContainerClosed').length).toBe(1)
    b.clear()

    // Bloqueados para Beto: Open, PickUp, Authorize, ClearAuthorized.
    expect(b.use(box, UseAction.Open)).toBe(ActionCode.Locked)
    expect(b.use(box, UseAction.PickUp)).toBe(ActionCode.Locked)
    expect(b.use(tc, UseAction.Authorize)).toBe(ActionCode.Locked)
    expect(b.use(tc, UseAction.ClearAuthorized)).toBe(ActionCode.Locked)

    // Levantar caja con cerradura: inventario lleno (solo 1 hueco) -> NoSpace y no la borra.
    let full = createInventory()
    for (let i = 0; i < 29; i++) full = addItem(full, ItemId.Rock, 1).inventory
    h.game.core.setInventory(a.player, full)
    a.clear()
    expect(a.use(box, UseAction.PickUp)).toBe(ActionCode.NoSpace)
    expect(h.game.core.pieces.has(box.id)).toBe(true)

    // Con 2 huecos, devuelve SmallBox y CodeLock.
    const inv = a.player.inventory.slice()
    inv[28] = { item: ItemId.None, count: 0, extra: 0 }
    h.game.core.setInventory(a.player, inv)
    expect(a.use(box, UseAction.PickUp)).toBe(ActionCode.Ok)
    expect(h.game.core.pieces.has(box.id)).toBe(false)
    expect(countItem(a.player.inventory, ItemId.SmallBox)).toBe(1)
    expect(countItem(a.player.inventory, ItemId.CodeLock)).toBe(1)
  })

  test('morir por el castigo de la cerradura manda killerId 0 y CodeLock', () => {
    const h = new Harness({ pvp: false })
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 1, 0)
    a.hold(ItemId.SmallBox)
    const box = a.put(PieceKind.SmallBox, 0, -2)
    a.hold(ItemId.CodeLock, 1, 10)
    expect(a.use(box, UseAction.AddLock)).toBe(ActionCode.Ok)
    a.say('Use', { pieceId: box.id, action: UseAction.SetCode, code: '1234' })
    h.run(TICK)

    b.player.hp = 5
    b.clear()
    b.say('Use', { pieceId: box.id, action: UseAction.EnterCode, code: '9999' })
    h.run(TICK)
    expect(b.player.dead).toBe(true)
    expect(b.last('Death')).toMatchObject({ killerId: 0, killerName: '', item: ItemId.CodeLock })
    expect(a.last('KillFeed')).toEqual({ type: 'KillFeed', killer: '', victim: 'Beto', item: ItemId.CodeLock })
  })
})

describe('bolsa de dormir: RespawnAt y espera persistida', () => {
  test('RespawnAt solo muerto, propia, 120 s persistidos, tapada -> Obstructed y permite elegir otra', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({}, store)
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 2, 0)
    a.hold(ItemId.SleepingBag)
    const bag1 = a.put(PieceKind.SleepingBag, 0, -2)
    a.hold(ItemId.SleepingBag)
    const bag2 = a.put(PieceKind.SleepingBag, 3, -2)
    b.hold(ItemId.SleepingBag)
    const betoBag = b.put(PieceKind.SleepingBag, 0, -2)

    // Vivo: Invalid.
    a.say('RespawnAt', { pieceId: bag1.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid])
    a.clear()

    // Muerto: bolsa ajena -> NotAuthorized; inexistente -> Invalid.
    h.run(1000)
    a.clear()
    a.player.dead = true
    a.say('RespawnAt', { pieceId: betoBag.id })
    a.say('RespawnAt', { pieceId: 999999 })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.NotAuthorized, ActionCode.Invalid])
    h.run(1000)
    a.clear()

    // Tapa bag1 con una caja encima: Obstructed y sigue muerto pudiendo elegir bag2.
    h.game.core.addPiece({
      id: h.game.core.newId(), piece: PieceKind.LargeBox, tier: Tier.Wood,
      pos: { x: bag1.pos.x, y: bag1.pos.y, z: bag1.pos.z }, yaw: 0, hp: 300, owner: b.player.id, state: 0,
    })
    a.say('RespawnAt', { pieceId: bag1.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Obstructed])
    expect(a.player.dead).toBe(true)
    a.clear()

    // Reaparece en bag2: encima de bag2 y readyInMs ≈ 120 s.
    a.say('RespawnAt', { pieceId: bag2.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok])
    expect(a.player.dead).toBe(false)
    expect(Math.hypot(a.player.state.x - bag2.pos.x, a.player.state.z - bag2.pos.z)).toBeLessThan(0.01)
    const b2info = a.last('Beds').beds.find((bed) => bed.pieceId === bag2.id)!
    expect(b2info.readyInMs).toBeGreaterThan(119_000)
    expect(b2info.readyInMs).toBeLessThanOrEqual(BED_COOLDOWN_MS)

    // Muere enseguida y reintenta bag2: TooFast.
    h.run(1000)
    a.player.dead = true
    a.clear()
    a.say('RespawnAt', { pieceId: bag2.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.TooFast])

    // Guarda y reinicia: la espera se conserva y al pasar los 120 s vuelve a dejar.
    h.game.shutdown()
    h = new Harness({}, store)
    const a2 = h.hello('Ana', 1)
    h.run(TICK)
    const afterRestart = a2.last('Beds').beds.find((bed) => bed.pieceId === bag2.id)!
    expect(afterRestart.readyInMs).toBeGreaterThan(110_000)
    a2.player.dead = true
    a2.clear()
    a2.say('RespawnAt', { pieceId: bag2.id })
    h.run(TICK)
    expect(a2.codes()).toEqual([ActionCode.TooFast])

    h.game.core.worldMs += BED_COOLDOWN_MS + 100
    h.run(1000)
    a2.clear()
    a2.say('RespawnAt', { pieceId: bag2.id })
    h.run(TICK)
    expect(a2.codes()).toEqual([ActionCode.Ok])
    store.close()
  })
})

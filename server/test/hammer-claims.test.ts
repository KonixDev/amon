import { describe, expect, test } from 'bun:test'
import {
  DEMOLISH_WINDOW_MS, REPAIR_DELAY_MS, countItem, pieceCost, pieceMaxHp, repairCost,
} from '@amon/shared/game'
import {
  ANY_SLOT, ActionCode, ClaimState, FREE_SOCKET, ItemId, PieceKind, Side, Tier, UseAction,
} from '@amon/shared/protocol'
import { Store } from '../src/store.ts'
import { FLAT, Harness, SEED, SIZE, TICK } from './harness.ts'

describe('martillo: mejorar, reparar y demoler', () => {
  test('Upgrade exige martillo, nivel mayor permitido, alcance, paga entero y llena vida; doble en un paso no cobra dos veces', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 3 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    expect(found.tier).toBe(Tier.Twig)
    a.clear()

    // Sin martillo en la mano: Invalid.
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Wood })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid])
    a.clear()

    a.hold(ItemId.Hammer)
    // Mismo nivel o menor: Invalid.
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Twig })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid])
    a.clear()

    // Dos Upgrade al mismo nivel en un mismo paso: solo el primero cobra.
    const stoneBefore = countItem(a.player.inventory, ItemId.Stone)
    const stoneCost = pieceCost(PieceKind.Foundation, Tier.Stone)![0].count
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Stone })
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Stone })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok, ActionCode.Invalid])
    expect(found.tier).toBe(Tier.Stone)
    expect(found.hp).toBe(pieceMaxHp(PieceKind.Foundation, Tier.Stone))
    expect(countItem(a.player.inventory, ItemId.Stone)).toBe(stoneBefore - stoneCost)

    // Colocable no se mejora; pieza del mundo tampoco; inexistente tampoco.
    a.clear()
    a.hold(ItemId.SmallBox)
    const box = a.put(PieceKind.SmallBox, 2, -2)
    a.hold(ItemId.Hammer)
    const crate = [...h.game.core.crates][0]
    a.say('Upgrade', { pieceId: box.id, tier: Tier.Stone })
    a.say('Upgrade', { pieceId: crate.id, tier: Tier.Stone })
    a.say('Upgrade', { pieceId: 999999, tier: Tier.Stone })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid, ActionCode.Invalid, ActionCode.Invalid])
  })

  test('Upgrade y Repair bloqueados 30 s tras daño; Repair cobra proporción y falla con vida llena', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 3 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.hold(ItemId.Hammer)
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Wood })
    h.run(TICK)
    a.clear()

    // Vida llena: Invalid.
    a.say('Repair', { pieceId: found.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid])
    a.clear()

    // Le pega con hacha: queda dañada hace < 30 s.
    found.hp = 150
    found.extra = { ...found.extra, damagedAt: h.game.core.worldMs }
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Stone })
    a.say('Repair', { pieceId: found.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.TooFast, ActionCode.TooFast])
    a.clear()

    // Pasados 30 s, Repair funciona y doble Repair en el mismo paso no cobra dos veces.
    h.game.core.worldMs += REPAIR_DELAY_MS + 100
    const expectedWood = repairCost(PieceKind.Foundation, Tier.Wood, 150)[0].count
    const woodBefore = countItem(a.player.inventory, ItemId.Wood)
    a.say('Repair', { pieceId: found.id })
    a.say('Repair', { pieceId: found.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok, ActionCode.Invalid])
    expect(found.hp).toBe(pieceMaxHp(PieceKind.Foundation, Tier.Wood))
    expect(countItem(a.player.inventory, ItemId.Wood)).toBe(woodBefore - expectedWood)
  })

  test('Demolish: solo 10 min, fuera de zona solo dueño (mientras cualquiera mejora/repara), y cae lo apoyado', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 1, 0)
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 3 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const wall = h.built.at(-1)!
    a.clear()

    // Beto (sin zona) puede mejorar y reparar, pero no demoler lo de Ana.
    b.hold(ItemId.Hammer)
    b.say('Upgrade', { pieceId: wall.id, tier: Tier.Wood })
    b.say('Demolish', { pieceId: wall.id })
    h.run(TICK)
    expect(b.codes()).toEqual([ActionCode.Ok, ActionCode.NotAuthorized])
    b.clear()

    // Ana pasa de 10 minutos: Demolish da Invalid.
    a.hold(ItemId.Hammer)
    h.game.core.worldMs += DEMOLISH_WINDOW_MS + 1000
    a.say('Demolish', { pieceId: found.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid])
    a.clear()

    // Pieza recién puesta: demoler cimiento tira también la pared apoyada.
    a.hold(ItemId.BuildingPlan)
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x: x + 4, y, z: z - 3 }, yaw: 0 })
    h.run(TICK)
    const f2 = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: f2.id, socket: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const w2 = h.built.at(-1)!
    a.clear()
    a.hold(ItemId.Hammer)
    a.say('Demolish', { pieceId: f2.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok])
    expect(h.game.core.pieces.has(f2.id)).toBe(false)
    expect(h.game.core.pieces.has(w2.id)).toBe(false)
  })
})

describe('armario: zona, autorización, PickUp y Claim', () => {
  test('un ajeno no construye, coloca, mejora, repara, demuele ni levanta (ni su caja); tras Authorize sí', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 2, 0)

    // Beto deja una caja antes del armario de Ana.
    b.hold(ItemId.SmallBox)
    const betoBox = b.put(PieceKind.SmallBox, 0, -2)

    // Ana pone su armario: queda autorizada automáticamente.
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, 0, -2)
    expect(tc.extra.authorized).toEqual([a.player.id])

    // Ana construye un cimiento dentro de la zona.
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x: x + 3, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    found.hp = 5
    a.clear()

    // Beto (ajeno) falla en todo, incluido levantar su propia caja y poner otro armario a < 50 m.
    b.hold(ItemId.BuildingPlan)
    b.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x: x + 6, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    expect(b.codes()).toEqual([ActionCode.NotAuthorized])
    b.clear()

    b.hold(ItemId.Hammer)
    b.say('Upgrade', { pieceId: found.id, tier: Tier.Wood })
    b.say('Repair', { pieceId: found.id })
    b.say('Demolish', { pieceId: found.id })
    h.run(TICK)
    expect(b.codes()).toEqual([ActionCode.NotAuthorized, ActionCode.NotAuthorized, ActionCode.NotAuthorized])
    b.clear()

    expect(b.use(betoBox, UseAction.PickUp)).toBe(ActionCode.NotAuthorized)
    b.clear()

    // Otro armario de Beto a 35 m (fuera de 25 m pero dentro de 50 m): NotAuthorized.
    b.place(FLAT.x + 35, FLAT.z)
    b.hold(ItemId.ToolCupboard)
    const bp = b.player.state
    b.say('Build', { piece: PieceKind.ToolCupboard, targetId: 0, socket: FREE_SOCKET, pos: { x: bp.x, y: bp.y, z: bp.z - 2 }, yaw: 0 })
    h.run(TICK)
    expect(b.codes()).toEqual([ActionCode.NotAuthorized])
    b.clear()

    // Beto vuelve, se autoriza y ahora sí puede construir y levantar.
    b.place(FLAT.x + 1, FLAT.z)
    expect(b.use(tc, UseAction.ClearAuthorized)).toBe(ActionCode.NotAuthorized)
    expect(b.use(tc, UseAction.Authorize)).toBe(ActionCode.Ok)
    expect(b.last('Claim').state).toBe(ClaimState.Own)
    b.clear()
    expect(b.use(betoBox, UseAction.PickUp)).toBe(ActionCode.Ok)
    b.clear()

    // Ana limpia autorizados: Beto pierde acceso y vuelve a Foreign.
    expect(a.use(tc, UseAction.ClearAuthorized)).toBe(ActionCode.Ok)
    expect(tc.extra.authorized).toEqual([a.player.id])
    expect(b.last('Claim').state).toBe(ClaimState.Foreign)
  })

  test('armario: tope de 32 autorizados y partida guardada vieja autoriza al dueño', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({}, store)
    const a = h.join('Ana', 1, 0, 0)
    const anaId = a.player.id
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, 0, -2)
    // Simula guardado viejo sin `authorized`.
    tc.extra = {}
    h.game.core.dirtyPieces.change(tc.id)
    h.game.shutdown()

    h = new Harness({}, store)
    const loaded = h.game.core.pieces.get(tc.id)!
    expect(loaded.extra.authorized).toEqual([anaId])

    // Llenamos hasta 32 y el 33 da NoSpace.
    loaded.extra = { ...loaded.extra, authorized: Array.from({ length: 32 }, (_, i) => i + 100) }
    const b = h.join('Beto', 2, 0, 0)
    expect(b.use(loaded, UseAction.Authorize)).toBe(ActionCode.NoSpace)
    store.close()
  })

  test('Claim: llega al entrar, al cambiar zona/mantenimiento (>60s) y no spamea si solo descuenta solo', () => {
    const h = new Harness()
    const a = h.hello('Ana', 1)
    a.place(FLAT.x, FLAT.z)
    h.run(TICK)
    expect(a.last('Claim')).toEqual({ type: 'Claim', state: ClaimState.None, upkeepSec: 0 })
    a.clear()

    // Pone armario y le mete madera: sube upkeepSec > 60 s y llega Claim Own.
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, 0, -2)
    a.clear()
    a.use(tc, UseAction.Open)
    const woodSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Wood)
    a.say('Transfer', { fromSide: Side.Own, from: woodSlot, toSide: Side.Container, to: ANY_SLOT, count: 200 })
    h.run(TICK)
    const claim = a.last('Claim')
    expect(claim.state).toBe(ClaimState.Own)
    expect(claim.upkeepSec).toBeGreaterThan(3600)
    a.clear()

    // Pasan 5 segundos sin cambios: no se reenvía Claim porque el cliente descuenta solo.
    h.run(5000)
    expect(a.all('Claim').length).toBe(0)

    // Sale de los 25 m: en 1 segundo llega Claim None.
    a.place(FLAT.x + 30, FLAT.z)
    h.run(1100)
    expect(a.last('Claim')).toEqual({ type: 'Claim', state: ClaimState.None, upkeepSec: 0 })
  })
})

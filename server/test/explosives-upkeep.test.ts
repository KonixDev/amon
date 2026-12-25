import { describe, expect, test } from 'bun:test'
import {
  DOOR_THICKNESS, EXPLOSIVES, WALL_THICKNESS, addItem, countItem, createInventory, isEmpty, pieceMaxHp,
} from '@amon/shared/game'
import {
  ANY_SLOT, ActionCode, EntityKind, FREE_SOCKET, ImpactKind, ItemId, PieceKind, PieceState, Side, Tier, UseAction,
} from '@amon/shared/protocol'
import { MAX_DROPPED_BAGS } from '../src/game/bags.ts'
import { UPKEEP_HOUR_MS } from '../src/game/claims.ts'
import { Store } from '../src/store.ts'
import { FLAT, Harness, SEED, SIZE, TICK } from './harness.ts'

describe('explosivos', () => {
  test('dos cargas tumban una pared de metal (1000 HP) y una sola no; lo apoyado cae y su contenido queda en bolsas', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 0, 1.5)

    // Ana arma una base con armario (zona ajena para Beto), pared de metal, piso arriba y caja con botín.
    a.hold(ItemId.ToolCupboard)
    a.put(PieceKind.ToolCupboard, -4, -3)
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const wall = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Floor, targetId: wall.id, socket: 5, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const upperFloor = h.built.at(-1)!
    a.hold(ItemId.Hammer)
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Metal })
    a.say('Upgrade', { pieceId: wall.id, tier: Tier.Metal })
    a.say('Upgrade', { pieceId: upperFloor.id, tier: Tier.Wood })
    h.run(TICK)
    expect(wall.hp).toBe(1000)

    // Caja arriba del piso con 200 de metal.
    const topBox = h.game.core.addPiece({
      id: h.game.core.newId(), piece: PieceKind.SmallBox, tier: Tier.Wood,
      pos: { x: upperFloor.pos.x, y: upperFloor.pos.y, z: upperFloor.pos.z }, yaw: 0, hp: 150, owner: a.player.id, state: 0,
      items: addItem(createInventory(12), ItemId.Metal, 200).inventory,
    })
    a.place(FLAT.x - 10, FLAT.z)

    // Beto (ajeno) SÍ puede poner explosivos en la zona de Ana, pero no levantarlos.
    b.hold(ItemId.ExplosiveCharge, 3)
    const face = { x: wall.pos.x, y: wall.pos.y + 1, z: wall.pos.z + 0.1 }
    b.say('Build', { piece: PieceKind.ExplosiveCharge, targetId: wall.id, socket: FREE_SOCKET, pos: face, yaw: 0 })
    h.run(TICK)
    expect(b.codes().at(-1)).toBe(ActionCode.Ok)
    const c1 = h.built.at(-1)!
    expect(b.use(c1, UseAction.PickUp)).toBe(ActionCode.Invalid)

    // Beto se aleja y espera 10 s: una sola carga saca 550 y NO tumba la pared de metal.
    b.place(FLAT.x, FLAT.z + 10)
    b.clear()
    h.run(EXPLOSIVES[PieceKind.ExplosiveCharge]!.fuseMs + 200)
    expect(h.game.core.pieces.has(c1.id)).toBe(false)
    expect(wall.hp).toBe(450)
    expect(h.game.core.pieces.has(upperFloor.id)).toBe(true)
    expect(b.all('ImpactFx').some((fx) => fx.kind === ImpactKind.Explosion)).toBe(true)

    // Segunda carga: 450 - 550 = 0 -> cae la pared, el piso de arriba, la caja y queda bolsa con los 200 Metal.
    b.place(FLAT.x, FLAT.z + 1.5)
    b.say('Build', { piece: PieceKind.ExplosiveCharge, targetId: wall.id, socket: FREE_SOCKET, pos: face, yaw: 0 })
    h.run(TICK)
    expect(b.codes().at(-1)).toBe(ActionCode.Ok)
    b.place(FLAT.x, FLAT.z + 10)
    h.run(EXPLOSIVES[PieceKind.ExplosiveCharge]!.fuseMs + 200)
    expect(h.game.core.pieces.has(wall.id)).toBe(false)
    expect(h.game.core.pieces.has(upperFloor.id)).toBe(false)
    expect(h.game.core.pieces.has(topBox.id)).toBe(false)
    const bags = [...h.game.core.entities.values()].filter((e) => e.kind === EntityKind.Bag)
    expect(bags.some((bag) => countItem(bag.inventory, ItemId.Metal) === 200)).toBe(true)
  })

  test('explosivo roto a golpes no explota; si cae lo que lo sostiene explota ahí mismo (cadena en cola)', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const wall = h.built.at(-1)!

    // 1. Pone bomba y la rompe a tiros/golpes (simulando combate directo con removePiece sobre la bomba): desaparece sin explotar.
    a.hold(ItemId.HomemadeBomb, 3)
    const face = { x: wall.pos.x, y: wall.pos.y + 1, z: wall.pos.z + 0.1 }
    a.say('Build', { piece: PieceKind.HomemadeBomb, targetId: wall.id, socket: FREE_SOCKET, pos: face, yaw: 0 })
    h.run(TICK)
    const bomb1 = h.built.at(-1)!
    a.clear()
    h.game.core.removePiece(bomb1.id)
    expect(h.game.core.pieces.has(bomb1.id)).toBe(false)
    expect(wall.hp).toBe(10)
    expect(a.all('ImpactFx').length).toBe(0)

    // 2. Pone otra pared al lado (250 HP) y pega una bomba a la pared de paja; al demoler la de paja, la bomba explota ahí mismo y daña la pared vecina.
    a.hold(ItemId.BuildingPlan)
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 1, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const sideWall = h.built.at(-1)!
    a.place(FLAT.x - 3, FLAT.z - 4)
    a.hold(ItemId.Hammer)
    a.say('Upgrade', { pieceId: sideWall.id, tier: Tier.Wood })
    h.run(TICK)
    expect(sideWall.hp).toBe(250)
    a.place(FLAT.x, FLAT.z)

    a.hold(ItemId.HomemadeBomb, 2)
    a.say('Build', { piece: PieceKind.HomemadeBomb, targetId: wall.id, socket: FREE_SOCKET, pos: face, yaw: 0 })
    h.run(TICK)
    a.hold(ItemId.Hammer)
    a.clear()
    a.say('Demolish', { pieceId: wall.id })
    h.run(TICK)
    expect(a.all('ImpactFx').some((fx) => fx.kind === ImpactKind.Explosion)).toBe(true)
    expect(sideWall.hp).toBe(250 - EXPLOSIVES[PieceKind.HomemadeBomb]!.splash)
  })

  test('daño a jugadores: línea de vista, pvp: false solo daña al dueño, y dueño desconectado manda killerId 0', () => {
    const h = new Harness({ pvp: false })
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 0.5, -1)
    a.hold(ItemId.HomemadeBomb, 2)
    const bomb = a.put(PieceKind.HomemadeBomb, 0, -1)
    h.run(EXPLOSIVES[PieceKind.HomemadeBomb]!.fuseMs + 200)
    // Con pvp: false, Ana (dueña) recibe daño y Beto no.
    expect(a.player.hp).toBeLessThan(100)
    expect(b.player.hp).toBe(100)
    expect(h.game.core.pieces.has(bomb.id)).toBe(false)

    // Con pvp: true y dueño desconectado, la víctima muere con killerId 0 y nombre vacío; detrás de una pared no recibe daño.
    const h2 = new Harness({ pvp: true })
    const p1 = h2.join('Ana', 1, 0, 0)
    const p2 = h2.join('Beto', 2, 0.7, -1)
    const p3 = h2.join('Carla', 3, 0, -5)
    p1.hold(ItemId.BuildingPlan)
    const { x, y, z } = p1.player.state
    p1.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 4 }, yaw: 0 })
    h2.run(TICK)
    const f = h2.built.at(-1)!
    p1.say('Build', { piece: PieceKind.Wall, targetId: f.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h2.run(TICK)
    const wall = h2.built.at(-1)!
    p1.hold(ItemId.Hammer)
    p1.say('Upgrade', { pieceId: wall.id, tier: Tier.Metal })
    h2.run(TICK)
    p3.place(wall.pos.x, wall.pos.z - 1)
    p2.place(wall.pos.x, wall.pos.z + 1)
    p2.player.hp = 50
    p1.hold(ItemId.ExplosiveCharge)
    p1.say('Build', { piece: PieceKind.ExplosiveCharge, targetId: wall.id, socket: FREE_SOCKET, pos: { x: wall.pos.x, y: wall.pos.y + 1, z: wall.pos.z + 0.1 }, yaw: 0 })
    h2.run(TICK)
    h2.game.disconnect(p1.session)
    p2.clear()
    h2.run(EXPLOSIVES[PieceKind.ExplosiveCharge]!.fuseMs + 200)
    expect(p2.player.dead).toBe(true)
    expect(p2.last('Death')).toMatchObject({ killerId: 0, killerName: '', item: ItemId.ExplosiveCharge })
    expect(p2.last('KillFeed')).toMatchObject({ killer: '', victim: 'Beto', item: ItemId.ExplosiveCharge })
    // Carla estaba detrás de la pared de metal (a 1 m pero sin línea de vista): intacta.
    expect(p3.player.hp).toBe(100)
  })

  test('base completa mejorada a piedra -> guardar -> reiniciar -> conserva autorizados, códigos y mechas', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({}, store)
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 1, 0)
    const anaId = a.player.id
    const betoId = b.player.id

    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, -2, -2)
    b.place(tc.pos.x + 1, tc.pos.z)
    expect(b.use(tc, UseAction.Authorize)).toBe(ActionCode.Ok)

    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.DoorFrame, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const frame = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Door, targetId: frame.id, socket: 6, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const door = h.built.at(-1)!

    a.hold(ItemId.Hammer)
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Stone })
    a.say('Upgrade', { pieceId: frame.id, tier: Tier.Stone })
    h.run(TICK)

    a.hold(ItemId.CodeLock, 1, 10)
    expect(a.use(door, UseAction.AddLock)).toBe(ActionCode.Ok)
    a.say('Use', { pieceId: door.id, action: UseAction.SetCode, code: '1357' })
    h.run(TICK)

    // Pone carga explosiva en el paño sólido del marco (no en el hueco de la puerta) y deja pasar 4 s (quedan 6 s), luego guarda y reinicia.
    a.hold(ItemId.ExplosiveCharge)
    const chargePos = { x: frame.pos.x + 1, y: frame.pos.y + 1, z: frame.pos.z + 0.1 }
    a.say('Build', { piece: PieceKind.ExplosiveCharge, targetId: frame.id, socket: FREE_SOCKET, pos: chargePos, yaw: 0 })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)
    const charge = h.built.at(-1)!
    expect(charge.piece).toBe(PieceKind.ExplosiveCharge)
    h.run(4000)
    h.game.shutdown()

    // Reinicio: todo sigue igual y la mecha explota en ~6 s (no en 10 s ni se pierde).
    h = new Harness({}, store)
    const reloadedFound = h.game.core.pieces.get(found.id)!
    const reloadedTc = h.game.core.pieces.get(tc.id)!
    const reloadedDoor = h.game.core.pieces.get(door.id)!
    expect(reloadedFound.tier).toBe(Tier.Stone)
    expect(reloadedFound.hp).toBe(pieceMaxHp(PieceKind.Foundation, Tier.Stone))
    expect(reloadedTc.extra.authorized).toEqual([anaId, betoId])
    expect((reloadedDoor.state & PieceState.Locked) !== 0).toBe(true)
    expect(h.game.core.pieces.has(charge.id)).toBe(true)

    // Beto sigue trabado hasta meter el código guardado 1357.
    const b2 = h.hello('Beto', 2)
    b2.place(door.pos.x, door.pos.z + 1)
    h.run(TICK)
    expect(b2.use(reloadedDoor, UseAction.Toggle)).toBe(ActionCode.Locked)
    b2.say('Use', { pieceId: reloadedDoor.id, action: UseAction.EnterCode, code: '1357' })
    h.run(TICK)
    expect(b2.codes().at(-1)).toBe(ActionCode.Ok)

    // A los 5 s todavía no explotó; a los 6,5 s ya explotó y rompió el marco de piedra (500 HP < 550).
    h.run(4500)
    expect(h.game.core.pieces.has(charge.id)).toBe(true)
    h.run(2000)
    expect(h.game.core.pieces.has(charge.id)).toBe(false)
    expect(h.game.core.pieces.has(frame.id)).toBe(false)
    store.close()
  })
})

describe('mantenimiento y desgaste (24 horas)', () => {
  test('24 h con materiales mantiene la base intacta y cobra el 10 %; 24 h sin materiales desgasta según nivel; mundo no se gasta', () => {
    const h = new Harness({ upkeep: true })
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, -3, -2)

    // Cimiento de piedra cubierto por el armario.
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x: x + 2, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const covered = h.built.at(-1)!
    a.hold(ItemId.Hammer)
    a.say('Upgrade', { pieceId: covered.id, tier: Tier.Stone })
    h.run(TICK)
    expect(covered.hp).toBe(500)
    a.place(tc.pos.x + 1, tc.pos.z)

    // Le cargamos madera (para el armario: 400 -> 40/día) y piedra (para el cimiento: 180 -> 18/día).
    a.use(tc, UseAction.Open)
    const woodSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Wood)
    const stoneSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Stone)
    a.say('Transfer', { fromSide: Side.Own, from: woodSlot, toSide: Side.Container, to: ANY_SLOT, count: 100 })
    a.say('Transfer', { fromSide: Side.Own, from: stoneSlot, toSide: Side.Container, to: ANY_SLOT, count: 100 })
    h.run(TICK)

    // Piezas sin zona (a 60 m): madera (12 h), piedra (24 h) y metal (48 h).
    const farX = FLAT.x + 60
    const farZ = FLAT.z
    const farY = h.game.core.terrain.ground(farX, farZ) ?? y
    const woodFree = h.game.core.addPiece({
      id: h.game.core.newId(), piece: PieceKind.Foundation, tier: Tier.Wood, pos: { x: farX, y: farY, z: farZ },
      yaw: 0, hp: 250, owner: a.player.id, state: 0,
    })
    const stoneFree = h.game.core.addPiece({
      id: h.game.core.newId(), piece: PieceKind.Foundation, tier: Tier.Stone, pos: { x: farX + 3, y: farY, z: farZ },
      yaw: 0, hp: 500, owner: a.player.id, state: 0,
    })
    const metalFree = h.game.core.addPiece({
      id: h.game.core.newId(), piece: PieceKind.Foundation, tier: Tier.Metal, pos: { x: farX + 6, y: farY, z: farZ },
      yaw: 0, hp: 1000, owner: a.player.id, state: 0,
    })
    const crate = [...h.game.core.crates][0]
    const crateHpBefore = crate.hp

    // Avanzamos 24 horas de mundo, de a 1 hora por vuelta.
    for (let hour = 0; hour < 24; hour++) {
      h.game.core.worldMs += UPKEEP_HOUR_MS
      h.run(1000)
    }

    // Lo mantenido sigue al 100 % y cobró el 10 % diario (40 Wood del armario, 18 Stone del cimiento).
    expect(covered.hp).toBe(500)
    expect(tc.hp).toBe(200)
    expect(countItem(tc.items!, ItemId.Wood)).toBe(60)
    expect(countItem(tc.items!, ItemId.Stone)).toBe(82)

    // Lo sin zona se desgastó: Wood (12 h) y Stone (24 h) cayeron; Metal (48 h) quedó en la mitad (~500 HP).
    expect(h.game.core.pieces.has(woodFree.id)).toBe(false)
    expect(h.game.core.pieces.has(stoneFree.id)).toBe(false)
    expect(metalFree.hp).toBeGreaterThanOrEqual(490)
    expect(metalFree.hp).toBeLessThanOrEqual(510)
    // Piezas del mundo nunca se desgastan.
    expect(crate.hp).toBe(crateHpBefore)
  })

  test('partida guardada sin decayAt/upkeepAt empieza a contar al abrirla, no desde placedAt', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({ upkeep: true }, store)
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.SmallBox)
    const box = a.put(PieceKind.SmallBox, 0, -2)
    // Simula una partida guardada vieja: placedAt = 0, worldMs = 20 h, sin decayAt.
    box.placedAt = 0
    box.extra = {}
    h.game.core.worldMs = 20 * UPKEEP_HOUR_MS
    h.game.core.dirtyPieces.change(box.id)
    h.game.shutdown()

    h = new Harness({ upkeep: true }, store)
    const loaded = h.game.core.pieces.get(box.id)!
    h.run(2000)
    // No perdió 20 h de golpe: recién empieza a contar al abrirse.
    expect(loaded.hp).toBe(150)
    store.close()
  })

  test('con upkeep: false no hay desgaste ni cobro', () => {
    const h = new Harness({ upkeep: false })
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.SmallBox)
    const box = a.put(PieceKind.SmallBox, 0, -2)
    h.game.core.worldMs += 24 * UPKEEP_HOUR_MS
    h.run(1000)
    expect(box.hp).toBe(150)
  })
})

describe('menores: sobrante de cola al guardar y tope de 30 bolsas tiradas', () => {
  test('sobrante de cola que no entra en el inventario se guarda ante corte y no se duplica si no se corta', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({}, store)
    const a = h.join('Ana', 1, 0, 0)

    // Inventario con madera justa para encolar 20 Arrows (20*25=500 Wood, 20*10=200 Stone) y resto lleno de rocas.
    let inv = createInventory()
    inv = addItem(inv, ItemId.Wood, 500).inventory
    inv = addItem(inv, ItemId.Stone, 200).inventory
    for (let i = 2; i < 30; i++) inv = addItem(inv, ItemId.Rock, 1).inventory
    h.game.core.setInventory(a.player, inv)

    // Encola 20 Arrows (libera casillas 0 y 1), y vuelve a llenar esas 2 casillas con Rock.
    a.say('Craft', { item: ItemId.Arrow, count: 20 })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)
    let full = a.player.inventory.slice()
    full[0] = { item: ItemId.Rock, count: 1, extra: 0 }
    full[1] = { item: ItemId.Rock, count: 1, extra: 0 }
    h.game.core.setInventory(a.player, full)

    // Guardado periódico mientras sigue conectado (sin cortar): no aparece ninguna bolsa en vivo.
    expect(h.game.save()).toBe(true)
    const liveBags = [...h.game.core.entities.values()].filter((e) => e.kind === EntityKind.Bag)
    expect(liveBags.length).toBe(0)

    // Caso 1: el servidor se corta sin shutdown (crash): al abrir la base, el sobrante está en una bolsa y no se perdió.
    const crashed = new Harness({}, store)
    const recoveredBags = [...crashed.game.core.entities.values()].filter((e) => e.kind === EntityKind.Bag)
    expect(recoveredBags.length).toBe(1)
    expect(countItem(recoveredBags[0].inventory, ItemId.Wood)).toBe(500)
    expect(countItem(recoveredBags[0].inventory, ItemId.Stone)).toBe(200)

    // Caso 2: en la corrida original NO se cortó; el jugador cancela y sale limpio -> la bolsa virtual se borra, sin duplicar.
    a.say('CancelCraft', { index: 0 })
    h.run(TICK)
    expect(h.game.shutdown()).toBe(true)

    h = new Harness({}, store)
    const cleanBags = [...h.game.core.entities.values()].filter((e) => e.kind === EntityKind.Bag)
    const totalWood = cleanBags.reduce((sum, bag) => sum + countItem(bag.inventory, ItemId.Wood), 0)
    const totalStone = cleanBags.reduce((sum, bag) => sum + countItem(bag.inventory, ItemId.Stone), 0)
    expect(totalWood).toBe(500)
    expect(totalStone).toBe(200)
    store.close()
  })

  test('tirar de a uno caminando tiene tope de 30 bolsas por jugador; muerte y cajas rotas no cuentan ni se tocan', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 0, 10)

    // Bolsa de caja rota (sin nombre) y bolsa de muerte de Beto.
    a.hold(ItemId.SmallBox)
    const box = a.put(PieceKind.SmallBox, -2, -2)
    h.game.core.setItems(box, addItem(box.items!, ItemId.Scrap, 10).inventory)
    h.game.core.removePiece(box.id)
    const boxBag = [...h.game.core.entities.values()].find((e) => e.kind === EntityKind.Bag && e.name === '')
    expect(boxBag?.kind).toBe(EntityKind.Bag)
    if (!boxBag || boxBag.kind !== EntityKind.Bag) throw new Error('falta bolsa de caja')

    // Muerte de Ana (deja bolsa de muerte con su nombre).
    b.hold(ItemId.Pistol9mm)
    // Dejamos una bolsa de muerte directa de Ana mediante hurtDirect / muerte.
    a.player.hp = 5
    a.hold(ItemId.SmallBox)
    const trap = a.put(PieceKind.SmallBox, -2, -2)
    a.hold(ItemId.CodeLock, 1, 10)
    a.use(trap, UseAction.AddLock)
    a.say('Use', { pieceId: trap.id, action: UseAction.SetCode, code: '1111' })
    h.run(TICK)
    // Beto muere por código equivocado (bolsa de muerte de Beto).
    b.place(trap.pos.x, trap.pos.z + 1)
    b.player.hp = 5
    b.say('Use', { pieceId: trap.id, action: UseAction.EnterCode, code: '0000' })
    h.run(TICK)
    const deathBag = [...h.game.core.entities.values()].find((e) => e.kind === EntityKind.Bag && e.name === 'Beto')!
    expect(deathBag).toBeDefined()

    // Ana tira 35 bolsas de 1 madera caminando de a 3 m (para que no se junten).
    const woodSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Wood)
    for (let i = 0; i < 35; i++) {
      a.place(FLAT.x + i * 3, FLAT.z + 20)
      a.say('DropItem', { slot: woodSlot, count: 1 })
      h.run(250)
    }
    const allBags = [...h.game.core.entities.values()].filter((e) => e.kind === EntityKind.Bag)
    const anaDropped = allBags.filter((bag) => bag.droppedBy === a.player.id)
    expect(anaDropped.length).toBe(MAX_DROPPED_BAGS)
    expect(h.game.core.entities.has(boxBag.id)).toBe(true)
    expect(h.game.core.entities.has(deathBag.id)).toBe(true)
    expect(isEmpty(boxBag.inventory)).toBe(false)
  })
})

describe('línea de vista al colocar (build)', () => {
  test('bloquea carga al armario detrás de una pared, cara interior de pared, puerta (0,08 m) y bolsa a través de pared', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 0, 0)
    const b = h.join('Beto', 2, 0, 1.5)

    // Ana levanta un cimiento con pared enfrente (+z), marco con puerta cerrada al costado y armario adentro.
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const wall = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.DoorFrame, targetId: found.id, socket: 1, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const frame = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Door, targetId: frame.id, socket: 6, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const door = h.built.at(-1)!

    // Armario apoyado adentro sobre el cimiento (detrás de la pared respecto de +z).
    a.place(found.pos.x + 1, found.pos.z - 1)
    a.hold(ItemId.ToolCupboard)
    a.say('Build', {
      piece: PieceKind.ToolCupboard, targetId: found.id, socket: FREE_SOCKET,
      pos: { x: found.pos.x - 0.5, y: found.pos.y + 0.3, z: found.pos.z - 0.5 }, yaw: 0,
    })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)
    const tc = h.built.at(-1)!

    // 1. Beto afuera (+z de la pared) intenta pegar una carga al armario del otro lado -> Obstructed, no cobra ni explota.
    b.place(wall.pos.x, wall.pos.z + 1.5)
    b.hold(ItemId.ExplosiveCharge, 3)
    const chargesBefore = countItem(b.player.inventory, ItemId.ExplosiveCharge)
    const countBefore = h.built.length
    b.say('Build', {
      piece: PieceKind.ExplosiveCharge, targetId: tc.id, socket: FREE_SOCKET,
      pos: { x: tc.pos.x, y: tc.pos.y + 1, z: tc.pos.z + 0.25 }, yaw: 0,
    })
    h.run(TICK)
    expect(b.codes().at(-1)).toBe(ActionCode.Obstructed)
    expect(countItem(b.player.inventory, ItemId.ExplosiveCharge)).toBe(chargesBefore)
    expect(h.built.length).toBe(countBefore)
    h.run(EXPLOSIVES[PieceKind.ExplosiveCharge]!.fuseMs + 500)
    expect(h.game.core.pieces.has(tc.id)).toBe(true)
    expect(tc.hp).toBe(200)

    // 2. Beto afuera intenta pegar una carga en la cara INTERIOR (-z) de la pared -> Obstructed.
    b.clear()
    b.say('Build', {
      piece: PieceKind.ExplosiveCharge, targetId: wall.id, socket: FREE_SOCKET,
      pos: { x: wall.pos.x, y: wall.pos.y + 1, z: wall.pos.z - WALL_THICKNESS / 2 }, yaw: 0,
    })
    h.run(TICK)
    expect(b.codes().at(-1)).toBe(ActionCode.Obstructed)
    expect(countItem(b.player.inventory, ItemId.ExplosiveCharge)).toBe(chargesBefore)

    // 3. Pieza más fina (puerta cerrada, espesor 0,08 m): desde afuera (-x del marco con yaw π/2), cara interior (+x) -> Obstructed.
    // Rayo estrictamente horizontal (y === b.eyes.y) para probar el peor caso donde dist - hit.distance === 0,08 exacto.
    const doorMidZ = frame.pos.z
    b.place(frame.pos.x - 1.5, doorMidZ)
    b.clear()
    b.say('Build', {
      piece: PieceKind.ExplosiveCharge, targetId: door.id, socket: FREE_SOCKET,
      pos: { x: frame.pos.x + DOOR_THICKNESS / 2, y: b.eyes.y, z: doorMidZ }, yaw: 0,
    })
    h.run(TICK)
    expect(b.codes().at(-1)).toBe(ActionCode.Obstructed)
    expect(countItem(b.player.inventory, ItemId.ExplosiveCharge)).toBe(chargesBefore)

    // 4. Bolsa de dormir a través de la pared (incluso en zona ajena): gana Obstructed antes que NotAuthorized y sin cobrar.
    b.place(wall.pos.x, wall.pos.z + 1.5)
    b.hold(ItemId.SleepingBag, 1)
    b.clear()
    b.say('Build', {
      piece: PieceKind.SleepingBag, targetId: found.id, socket: FREE_SOCKET,
      pos: { x: found.pos.x + 0.7, y: found.pos.y + 0.3, z: found.pos.z + 0.1 }, yaw: 0,
    })
    h.run(TICK)
    expect(b.codes().at(-1)).toBe(ActionCode.Obstructed)
    expect(countItem(b.player.inventory, ItemId.SleepingBag)).toBe(1)

    // Orden: si hay motivo de validatePlacement (ej. TooFar), gana antes que Obstructed.
    b.place(wall.pos.x, wall.pos.z + 10)
    b.clear()
    b.say('Build', {
      piece: PieceKind.SleepingBag, targetId: found.id, socket: FREE_SOCKET,
      pos: { x: found.pos.x + 0.7, y: found.pos.y + 0.3, z: found.pos.z + 0.1 }, yaw: 0,
    })
    h.run(TICK)
    expect(b.codes().at(-1)).toBe(ActionCode.TooFar)
  })

  test('casos buenos siguen en Ok: carga en cara visible (pared, puerta, piso), colocables en piso pegados a pared agachado y terreno en pendiente', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 0, 0)

    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const wall = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Floor, targetId: wall.id, socket: 5, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const floor = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.DoorFrame, targetId: found.id, socket: 1, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const frame = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Door, targetId: frame.id, socket: 6, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const door = h.built.at(-1)!

    // 1. Carga en la cara visible de pared (+z), puerta (-x) y piso (cara inferior vista desde abajo).
    a.place(wall.pos.x, wall.pos.z + 1.5)
    a.hold(ItemId.ExplosiveCharge, 5)
    a.clear()
    a.say('Build', {
      piece: PieceKind.ExplosiveCharge, targetId: wall.id, socket: FREE_SOCKET,
      pos: { x: wall.pos.x, y: wall.pos.y + 1, z: wall.pos.z + WALL_THICKNESS / 2 }, yaw: 0,
    })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)

    a.place(frame.pos.x - 1.5, frame.pos.z)
    a.clear()
    a.say('Build', {
      piece: PieceKind.ExplosiveCharge, targetId: door.id, socket: FREE_SOCKET,
      pos: { x: frame.pos.x - DOOR_THICKNESS / 2, y: door.pos.y + 1, z: frame.pos.z }, yaw: 0,
    })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)

    a.place(floor.pos.x, floor.pos.z)
    a.clear()
    a.say('Build', {
      piece: PieceKind.ExplosiveCharge, targetId: floor.id, socket: FREE_SOCKET,
      pos: { x: floor.pos.x, y: floor.pos.y - 0.2, z: floor.pos.z }, yaw: 0,
    })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)

    // 2. Caja, horno y armario apoyados en el piso, pegados a la pared interior y con el jugador agachado.
    // Agregamos un segundo cimiento al lado (+x) con su pared para que los tres quepan sin pisarse entre sí.
    a.hold(ItemId.BuildingPlan)
    a.place(found.pos.x + 1, found.pos.z - 1)
    a.say('Build', { piece: PieceKind.Foundation, targetId: found.id, socket: 3, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const found2 = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found2.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const wall2 = h.built.at(-1)!

    const floorTop = found.pos.y + 0.3
    a.place(found.pos.x, found.pos.z - 0.6)
    a.player.state.y = floorTop
    a.player.state.crouching = true

    a.hold(ItemId.SmallBox)
    a.clear()
    a.say('Build', {
      piece: PieceKind.SmallBox, targetId: found.id, socket: FREE_SOCKET,
      pos: { x: found.pos.x - 0.8, y: floorTop, z: wall.pos.z - WALL_THICKNESS / 2 - 0.26 }, yaw: 0,
    })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)

    a.hold(ItemId.Furnace)
    a.clear()
    a.say('Build', {
      piece: PieceKind.Furnace, targetId: found.id, socket: FREE_SOCKET,
      pos: { x: found.pos.x + 0.8, y: floorTop, z: wall.pos.z - WALL_THICKNESS / 2 - 0.56 }, yaw: 0,
    })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)

    a.place(found2.pos.x, found2.pos.z - 0.6)
    a.player.state.y = floorTop
    a.player.state.crouching = true
    a.hold(ItemId.ToolCupboard)
    a.clear()
    a.say('Build', {
      piece: PieceKind.ToolCupboard, targetId: found2.id, socket: FREE_SOCKET,
      pos: { x: found2.pos.x, y: floorTop, z: wall2.pos.z - WALL_THICKNESS / 2 - 0.26 }, yaw: 0,
    })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)

    // 3. Colocable sobre terreno en pendiente caminable (sin obstáculos).
    a.player.state.crouching = false
    const { terrain } = h.game.core
    let slopePt: { x: number; z: number } | null = null
    for (let dx = 20; dx <= 120 && !slopePt; dx += 4) {
      for (let dz = -80; dz <= 80 && !slopePt; dz += 4) {
        const px = FLAT.x + dx
        const pz = FLAT.z + dz
        terrain.want(px, pz)
        terrain.pump(50)
        const g0 = terrain.ground(px, pz)
        const gx = terrain.ground(px + 1, pz)
        const gz = terrain.ground(px, pz + 1)
        const w = terrain.water(px, pz)
        if (g0 === null || gx === null || gz === null || (w !== null && w > g0)) continue
        const drop = Math.max(Math.abs(gx - g0), Math.abs(gz - g0))
        if (drop >= 0.15 && drop <= 0.35) {
          let clear = true
          terrain.forEachCollider(px - 3, pz - 3, px + 3, pz + 3, () => { clear = false })
          if (clear) slopePt = { x: px, z: pz }
        }
      }
    }
    expect(slopePt).not.toBeNull()
    a.place(slopePt!.x - 2, slopePt!.z)
    a.hold(ItemId.SmallBox)
    a.clear()
    const gy = terrain.ground(slopePt!.x, slopePt!.z)!
    a.say('Build', {
      piece: PieceKind.SmallBox, targetId: 0, socket: FREE_SOCKET,
      pos: { x: slopePt!.x, y: gy, z: slopePt!.z }, yaw: 0,
    })
    h.run(TICK)
    expect(a.codes().at(-1)).toBe(ActionCode.Ok)
  })
})

describe('upkeep al apagar/prender y recarga de armario', () => {
  test('(a) apagado -> 100 h -> prendido: cimiento y pared sin armario siguen enteros al primer barrido y luego se desgastan normal', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({ upkeep: false }, store)
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const wall = h.built.at(-1)!
    a.hold(ItemId.Hammer)
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Wood })
    a.say('Upgrade', { pieceId: wall.id, tier: Tier.Wood })
    h.run(TICK)

    // Con upkeep apagado no tienen decayAt.
    expect(found.extra.decayAt).toBeUndefined()
    expect(wall.extra.decayAt).toBeUndefined()

    // Pasan 100 horas apagado, se guarda y se reabre con upkeep prendido.
    h.game.core.worldMs += 100 * UPKEEP_HOUR_MS
    h.run(1000)
    expect(h.game.shutdown()).toBe(true)

    h = new Harness({ upkeep: true }, store)
    const f2 = h.game.core.pieces.get(found.id)!
    const w2 = h.game.core.pieces.get(wall.id)!
    h.run(2000)
    // En el primer barrido siguen con la vida entera.
    expect(f2.hp).toBe(250)
    expect(w2.hp).toBe(250)

    // Desde ahí se desgastan al ritmo normal (Wood = 12 h -> en 6 h pierden ~125 HP).
    h.game.core.worldMs += 6 * UPKEEP_HOUR_MS
    h.run(2000)
    expect(f2.hp).toBeGreaterThanOrEqual(120)
    expect(f2.hp).toBeLessThanOrEqual(130)
    expect(w2.hp).toBeGreaterThanOrEqual(120)
    expect(w2.hp).toBeLessThanOrEqual(130)
    store.close()
  })

  test('(b) prendido -> apagado 100 h -> prendido: el armario con materiales no cobra las horas apagadas', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({ upkeep: true }, store)
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, -2, -2)
    a.place(tc.pos.x + 1, tc.pos.z)
    a.use(tc, UseAction.Open)
    const woodSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Wood)
    a.say('Transfer', { fromSide: Side.Own, from: woodSlot, toSide: Side.Container, to: ANY_SLOT, count: 200 })
    h.run(TICK)
    expect(tc.extra.upkeepAt).toBeDefined()
    expect(tc.extra.decayAt).toBeDefined()
    expect(h.game.shutdown()).toBe(true)

    // Reabre con upkeep apagado: descarta relojes, marca dirty solo porque los tenían, avanza 100 h y guarda.
    h = new Harness({ upkeep: false }, store)
    const tcOff = h.game.core.pieces.get(tc.id)!
    expect(tcOff.extra.upkeepAt).toBeUndefined()
    expect(tcOff.extra.decayAt).toBeUndefined()
    expect(h.game.core.dirtyPieces.changed.has(tc.id)).toBe(true)
    h.game.core.worldMs += 100 * UPKEEP_HOUR_MS
    h.run(1000)
    expect(h.game.shutdown()).toBe(true)

    // Un segundo reinicio con upkeep apagado ya no marca la pieza como sucia.
    h = new Harness({ upkeep: false }, store)
    expect(h.game.core.dirtyPieces.changed.has(tc.id)).toBe(false)
    expect(h.game.shutdown()).toBe(true)

    // Reabre con upkeep prendido: no cobra las 100 horas apagadas; recién cobra 1 hora después.
    h = new Harness({ upkeep: true }, store)
    const tcOn = h.game.core.pieces.get(tc.id)!
    h.run(2000)
    expect(countItem(tcOn.items!, ItemId.Wood)).toBe(200)

    h.game.core.worldMs += UPKEEP_HOUR_MS
    h.run(1000)
    // 400 Wood * 0.1 / 24 = 1.6667 -> cobra 1 Wood en su primera hora.
    expect(countItem(tcOn.items!, ItemId.Wood)).toBe(199)
    store.close()
  })

  test('(c) siempre prendido con reinicio en el medio: el reloj del armario y del desgaste no se reinicia', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({ upkeep: true }, store)
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, -2, -2)
    a.place(tc.pos.x + 1, tc.pos.z)
    a.use(tc, UseAction.Open)
    const woodSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Wood)
    a.say('Transfer', { fromSide: Side.Own, from: woodSlot, toSide: Side.Container, to: ANY_SLOT, count: 100 })
    h.run(TICK)

    // Pieza sin armario (a 60 m), Wood (250 HP, 12 h).
    const farX = FLAT.x + 60
    const farZ = FLAT.z
    const farY = h.game.core.terrain.ground(farX, farZ) ?? a.player.state.y
    const free = h.game.core.addPiece({
      id: h.game.core.newId(), piece: PieceKind.Foundation, tier: Tier.Wood, pos: { x: farX, y: farY, z: farZ },
      yaw: 0, hp: 250, owner: a.player.id, state: 0,
    })
    h.game.core.dirtyPieces.change(free.id)
    const originalUpkeepAt = tc.extra.upkeepAt!

    // Pasan 40 min -> todavía no cobró el armario -> guarda y reinicia.
    h.game.core.worldMs += 40 * 60_000
    h.run(1000)
    expect(countItem(tc.items!, ItemId.Wood)).toBe(100)
    expect(h.game.shutdown()).toBe(true)

    h = new Harness({ upkeep: true }, store)
    const tc2 = h.game.core.pieces.get(tc.id)!
    const free2 = h.game.core.pieces.get(free.id)!
    expect(tc2.extra.upkeepAt).toBe(originalUpkeepAt)

    // Pasan 25 min más (65 min totales > 1 h): el armario cobra ya mismo sin haberse reiniciado a +1 h.
    h.game.core.worldMs += 25 * 60_000
    h.run(1000)
    expect(countItem(tc2.items!, ItemId.Wood)).toBe(99)
    // Y la pieza libre perdió ~65 min de 12 h (~22 HP), no solo 25 min (~8 HP).
    expect(free2.hp).toBeLessThanOrEqual(232)
    store.close()
  })

  test('recargar un armario frena el desgaste en el barrido siguiente, meter y sacar lo gasta y no hay cobro doble de lo ya pago', () => {
    const h = new Harness({ upkeep: true })
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, -2, -2)

    // Cimiento de piedra (Stone) y pared de ramas (Twig, 10 HP, se rompe en 1 h).
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x: x + 2, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const twigWall = h.built.at(-1)!
    a.hold(ItemId.Hammer)
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Stone })
    h.run(TICK)

    // Cargamos SOLO piedra (no madera): Stone queda pago y Wood entra en unpaid tras 1 hora.
    a.place(tc.pos.x + 1, tc.pos.z)
    a.use(tc, UseAction.Open)
    const stoneSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Stone)
    a.say('Transfer', { fromSide: Side.Own, from: stoneSlot, toSide: Side.Container, to: ANY_SLOT, count: 100 })
    h.run(TICK)

    // Hora 1: Stone se paga (180*0.1/24 = 0.75 -> 0 unidades + 0.75 owed); Wood entra en unpaid.
    h.game.core.worldMs += UPKEEP_HOUR_MS
    h.run(1000)
    expect(tc.extra.unpaid).toEqual([ItemId.Wood])
    const upkeepAtBefore = tc.extra.upkeepAt!
    const stoneAfterHour1 = countItem(tc.items!, ItemId.Stone)
    const stoneOwedAfterHour1 = tc.extra.owed?.[ItemId.Stone] ?? 0

    // Pasan 15 min: la pared Twig ya pierde ~2-3 HP por falta de madera.
    h.game.core.worldMs += 15 * 60_000
    h.run(1000)
    const hpAfter15m = twigWall.hp
    expect(hpAfter15m).toBeLessThan(10)
    expect(hpAfter15m).toBeGreaterThan(0)

    // 1. Recargar madera (meter 10 Wood) y sacarla enseguida: cobra la hora al entrar -> solo quedan < 10 para sacar,
    //    Wood sale de unpaid, NO cobra Stone de nuevo y NO mueve upkeepAt.
    const woodSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Wood)
    const woodBefore = countItem(a.player.inventory, ItemId.Wood)
    a.say('Transfer', { fromSide: Side.Own, from: woodSlot, toSide: Side.Container, to: ANY_SLOT, count: 10 })
    h.run(TICK)
    expect(tc.extra.unpaid).toEqual([])
    expect(tc.extra.upkeepAt).toBe(upkeepAtBefore)
    // No hubo cobro doble de Stone ni cambió su fracción owed.
    expect(countItem(tc.items!, ItemId.Stone)).toBe(stoneAfterHour1)
    expect(tc.extra.owed?.[ItemId.Stone]).toBeCloseTo(stoneOwedAfterHour1, 6)
    // Se cobró la hora de Wood (420*0.1/24 = 1.75 -> 1 Wood), así que al sacar todo recupera 9, no 10.
    const woodInTcSlot = tc.items!.findIndex((s) => s.item === ItemId.Wood)
    const woodInTc = countItem(tc.items!, ItemId.Wood)
    expect(woodInTc).toBeLessThan(10)
    a.say('Transfer', { fromSide: Side.Container, from: woodInTcSlot, toSide: Side.Own, to: ANY_SLOT, count: woodInTc })
    h.run(TICK)
    expect(countItem(a.player.inventory, ItemId.Wood)).toBe(woodBefore - (10 - woodInTc))

    // 2. El desgaste de la pared Twig se frenó de inmediato: pasan otros 35 min (sin llegar a upkeepAt) y no pierde vida.
    h.game.core.worldMs += 35 * 60_000
    h.run(1000)
    expect(twigWall.hp).toBe(hpAfter15m)
  })

  test('armario impago -> apagar upkeep -> recargar -> volver a prender: limpia unpaid, conserva owed y no desgasta al prender', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    let h = new Harness({ upkeep: true }, store)
    const a = h.join('Ana', 1, 0, 0)
    a.hold(ItemId.ToolCupboard)
    const tc = a.put(PieceKind.ToolCupboard, -2, -2)

    // Cimiento de piedra (Stone) y pared de ramas (Twig, 10 HP, se destruye en 1 h sin madera).
    a.hold(ItemId.BuildingPlan)
    const { x, y, z } = a.player.state
    a.say('Build', { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos: { x: x + 2, y, z: z - 4 }, yaw: 0 })
    h.run(TICK)
    const found = h.built.at(-1)!
    a.say('Build', { piece: PieceKind.Wall, targetId: found.id, socket: 2, pos: { x: 0, y: 0, z: 0 }, yaw: 0 })
    h.run(TICK)
    const twigWall = h.built.at(-1)!
    a.hold(ItemId.Hammer)
    a.say('Upgrade', { pieceId: found.id, tier: Tier.Stone })
    h.run(TICK)

    // Cargamos solo piedra: tras 1 h, Stone deja fracción en `owed` y Wood entra en `unpaid`.
    a.place(tc.pos.x + 1, tc.pos.z)
    a.use(tc, UseAction.Open)
    const stoneSlot = a.player.inventory.findIndex((s) => s.item === ItemId.Stone)
    a.say('Transfer', { fromSide: Side.Own, from: stoneSlot, toSide: Side.Container, to: ANY_SLOT, count: 100 })
    h.run(TICK)

    h.game.core.worldMs += UPKEEP_HOUR_MS
    h.run(1000)
    expect(tc.extra.unpaid).toEqual([ItemId.Wood])
    const stoneOwed = tc.extra.owed?.[ItemId.Stone] ?? 0
    expect(stoneOwed).toBeGreaterThan(0)
    expect(h.game.shutdown()).toBe(true)

    // Reabre con upkeep apagado: limpia `upkeepAt` y `unpaid`, conserva `owed` y marca sucia la pieza.
    h = new Harness({ upkeep: false }, store)
    const tcOff = h.game.core.pieces.get(tc.id)!
    expect(tcOff.extra.upkeepAt).toBeUndefined()
    expect(tcOff.extra.unpaid).toBeUndefined()
    expect(tcOff.extra.owed?.[ItemId.Stone]).toBeCloseTo(stoneOwed, 6)
    expect(h.game.core.dirtyPieces.changed.has(tc.id)).toBe(true)

    // Recargan madera mientras upkeep está apagado y guardan.
    const aOff = h.hello('Ana', 1)
    aOff.place(tcOff.pos.x + 1, tcOff.pos.z)
    h.run(TICK)
    expect(aOff.use(tcOff, UseAction.Open)).toBe(ActionCode.Ok)
    const woodSlot = aOff.player.inventory.findIndex((s) => s.item === ItemId.Wood)
    aOff.say('Transfer', { fromSide: Side.Own, from: woodSlot, toSide: Side.Container, to: ANY_SLOT, count: 100 })
    h.run(TICK)
    expect(countItem(tcOff.items!, ItemId.Wood)).toBe(100)
    expect(h.game.shutdown()).toBe(true)

    // Un segundo reinicio con upkeep apagado ya no ensucia el armario (no había nada que quitar).
    h = new Harness({ upkeep: false }, store)
    expect(h.game.core.dirtyPieces.changed.has(tc.id)).toBe(false)
    expect(h.game.shutdown()).toBe(true)

    // Vuelve a prender upkeep: la pared Twig NO se desgasta durante la primera hora ni tras el cobro.
    h = new Harness({ upkeep: true }, store)
    const tcOn = h.game.core.pieces.get(tc.id)!
    const wallOn = h.game.core.pieces.get(twigWall.id)!
    expect(tcOn.extra.unpaid).toBeUndefined()
    expect(tcOn.extra.owed?.[ItemId.Stone]).toBeCloseTo(stoneOwed, 6)

    h.game.core.worldMs += 45 * 60_000
    h.run(2000)
    expect(wallOn.hp).toBe(10)

    h.game.core.worldMs += 20 * 60_000
    h.run(2000)
    expect(wallOn.hp).toBe(10)
    expect(countItem(tcOn.items!, ItemId.Wood)).toBeLessThan(100)
    store.close()
  })
})

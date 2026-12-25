import { describe, expect, test } from 'bun:test'
import { ActionCode, Button, ClaimState, FREE_SOCKET, ItemId, PieceKind, Tier } from '../src/protocol/index.ts'
import {
  EXPLOSIVES, PIECES, TIER_ORDER, addItem, buildTierOf, canPlaceCupboard, canUpgrade, claimAt, computePieceDamage, countItem, createInventory,
  decayDamage, explosionPieceDamage, explosionPlayerDamage, isKept, nearestSocket, payFor, payUpkeep, pieceCollider, pieceCost, pieceMaxHp,
  repairCost, socketTransform, upkeepPerHour, upkeepSeconds,
} from '../src/game/index.ts'
import type { Amounts } from '../src/game/index.ts'
import { cylinder, standing, walk } from './sim-world.ts'
import { Site, wood } from './site.ts'

const { Foundation, Wall } = PieceKind
const { Twig, Wood, Stone, Metal } = Tier

describe('costos', () => {
  test('se construye en ramas: cimiento y pared 20 de madera, 10 de vida; la puerta, en madera', () => {
    expect([Foundation, Wall, PieceKind.Door, PieceKind.Furnace].map(buildTierOf)).toEqual([Twig, Twig, Wood, Wood])
    const after = payFor(wood(50), Foundation)
    expect(after && countItem(after, ItemId.Wood)).toBe(30)
    expect(payFor(wood(19), Wall)).toBeNull()
    expect(pieceMaxHp(Wall, buildTierOf(Wall))).toBe(10)
  })

  test('mejorar: a cualquier nivel superior que exista', () => {
    expect(TIER_ORDER.map((to) => canUpgrade(Wall, Wood, to))).toEqual([false, false, true, true])
    expect(TIER_ORDER.map((to) => canUpgrade(Wall, Twig, to))).toEqual([false, true, true, true])
    expect(TIER_ORDER.map((to) => canUpgrade(PieceKind.Door, Wood, to))).toEqual([false, false, false, true])
    expect(canUpgrade(PieceKind.SmallBox, Wood, Metal)).toBe(false)
  })

  test('reparar: la mitad del costo por lo que falta; un objeto, con los materiales de su receta', () => {
    expect(repairCost(Wall, Stone, 500)).toEqual([])
    expect(repairCost(Wall, Stone, 250)).toEqual([{ item: ItemId.Stone, count: 45 }])
    expect(repairCost(Wall, Stone, 499)).toEqual([{ item: ItemId.Stone, count: 1 }])
    expect(repairCost(PieceKind.LargeBox, Wood, 0)).toEqual([{ item: ItemId.Wood, count: 125 }, { item: ItemId.Metal, count: 25 }])
    expect(repairCost(PieceKind.Recycler, Wood, 1)).toEqual([])
  })

  test('niveles de la etapa 2: costo por tamaño, redondeado para arriba, y vida', () => {
    expect(TIER_ORDER).toEqual([Twig, Wood, Stone, Metal])
    const costs = (piece: PieceKind) => TIER_ORDER.map((tier) => pieceCost(piece, tier)?.map((c) => [c.item, c.count]) ?? null)
    expect(costs(PieceKind.DoorFrame)).toEqual([[[ItemId.Wood, 16]], [[ItemId.Wood, 96]], [[ItemId.Stone, 144]], [[ItemId.Metal, 96]]])
    expect(costs(PieceKind.FloorTri)).toEqual([[[ItemId.Wood, 5]], [[ItemId.Wood, 30]], [[ItemId.Stone, 45]], [[ItemId.Metal, 30]]])
    expect(costs(PieceKind.Door)).toEqual([null, [[ItemId.Wood, 60]], null, [[ItemId.Metal, 80]]])
    expect(costs(PieceKind.Furnace)).toEqual([null, [[ItemId.Furnace, 1]], null, null])
    expect(costs(PieceKind.Recycler)).toEqual([null, null, null, null])
    expect(TIER_ORDER.map((tier) => pieceMaxHp(PieceKind.Roof, tier))).toEqual([10, 250, 500, 1000])
    expect(TIER_ORDER.map((tier) => pieceMaxHp(PieceKind.Door, tier))).toEqual([0, 200, 0, 800])
    // Lo que no existe en un nivel no se puede pagar.
    expect(payFor(addItem(createInventory(), ItemId.Wood, 1000).inventory, PieceKind.Door, Twig)).toBeNull()
  })

  test('toda pieza menos las del mundo se puede pagar en el nivel con el que se pone', () => {
    for (const piece of Object.values(PieceKind)) {
      const { group } = PIECES[piece]
      expect(group).toBe(piece < 32 ? 'structure' : piece < 64 ? 'placeable' : 'world')
      expect(pieceCost(piece) === null).toBe(group === 'world')
      expect(pieceMaxHp(piece, buildTierOf(piece))).toBeGreaterThan(0)
    }
  })
})

describe('daño', () => {
  test('por nivel: golpe 1 / 0,3 / 0,05 / 0,02 y tiro 1 / 0,1 / 0,03 / 0,02', () => {
    /** Promedio de muchos impactos: la fracción se sortea. */
    const mean = (item: ItemId, tier: Tier): number => {
      let sum = 0
      for (let i = 0; i < 1000; i++) sum += computePieceDamage(item, tier, (i + 0.5) / 1000)
      return sum / 1000
    }
    const row = (item: ItemId): number[] => TIER_ORDER.map((tier) => Math.round(mean(item, tier) * 100) / 100)
    expect(row(ItemId.StoneHatchet)).toEqual([25, 7.5, 1.25, 0.5])
    expect(row(ItemId.Pistol9mm)).toEqual([35, 3.5, 1.05, 0.7])
    expect(row(ItemId.Wood)).toEqual([0, 0, 0, 0])
    // Entero siempre, y sin sorteo redondea.
    expect(computePieceDamage(ItemId.StoneHatchet, Metal, 1)).toBe(1)
    expect(computePieceDamage(ItemId.StoneHatchet, Metal, 0)).toBe(0)
  })

  test('explosivos: lo tocado, lo cercano y los jugadores', () => {
    const { HomemadeBomb, ExplosiveCharge } = PieceKind
    expect(EXPLOSIVES[HomemadeBomb]?.fuseMs).toBe(6000)
    expect(explosionPieceDamage(HomemadeBomb, Wall, 0, true)).toBe(220)
    expect([0, 3, 3.01].map((d) => explosionPieceDamage(HomemadeBomb, Wall, d, false))).toEqual([80, 80, 0])
    expect([4, 4.01].map((d) => explosionPieceDamage(ExplosiveCharge, Wall, d, false))).toEqual([200, 0])
    expect(explosionPieceDamage(ExplosiveCharge, PieceKind.Recycler, 0, true)).toBe(0)
    expect([0, 1, 2, 4, 9].map((d) => explosionPlayerDamage(ExplosiveCharge, d))).toEqual([100, 75, 50, 0, 0])
    // Dos cargas voltean una pared de metal; con una sola no alcanza.
    expect(Math.ceil(pieceMaxHp(Wall, Metal) / explosionPieceDamage(ExplosiveCharge, Wall, 0, true))).toBe(2)
  })
})

describe('armario', () => {
  const at = (x: number, y = 0) => ({ x, y, z: 0 })
  const mine = { pos: at(0), authorized: [1, 2] }
  const theirs = { pos: at(40), authorized: [3] }

  test('reclama 25 m en 3D; donde se cruzan dos hay que estar en los dos', () => {
    expect(claimAt(at(0), 1, [])).toEqual({ state: ClaimState.None, cupboard: null })
    expect(claimAt(at(10), 2, [mine, theirs])).toEqual({ state: ClaimState.Own, cupboard: mine })
    expect(claimAt(at(10), 3, [mine, theirs])).toEqual({ state: ClaimState.Foreign, cupboard: mine })
    expect(claimAt(at(20, 16), 1, [mine]).state).toBe(ClaimState.None)
    for (const list of [[mine, theirs], [theirs, mine]]) {
      expect(claimAt(at(18), 1, list)).toEqual({ state: ClaimState.Foreign, cupboard: theirs })
    }
  })

  test('otro armario: a 50 m, o más cerca si está autorizado', () => {
    expect(canPlaceCupboard(at(49.9), 3, [mine])).toBe(false)
    expect(canPlaceCupboard(at(50), 3, [mine])).toBe(true)
    expect(canPlaceCupboard(at(10), 1, [mine])).toBe(true)
  })

  test('gasto: 10 % por día, juntando fracciones, y desgaste de lo que no se paga', () => {
    // 1 cimiento y 1 pared de piedra = 36 por día; 1 puerta de madera = 6 por día.
    const base = [{ piece: Foundation, tier: Stone }, { piece: Wall, tier: Stone }, { piece: PieceKind.Door, tier: Wood }]
    const perHour = upkeepPerHour(base)
    expect(perHour[ItemId.Stone]).toBeCloseTo(1.5, 9)
    expect(perHour[ItemId.Wood]).toBeCloseTo(0.25, 9)
    let stock = addItem(wood(6), ItemId.Stone, 100).inventory
    expect(upkeepSeconds(stock, perHour)).toBe(24 * 3600)
    let owed: Amounts = {}
    for (let hour = 0; hour < 24; hour++) {
      const paid = payUpkeep(stock, perHour, owed)
      expect(paid.unpaid).toEqual([])
      stock = paid.stock
      owed = paid.owed
    }
    expect([countItem(stock, ItemId.Stone), countItem(stock, ItemId.Wood)]).toEqual([64, 0])
    // Se acabó la madera: la puerta se gasta y la piedra se sigue pagando.
    const { unpaid } = payUpkeep(stock, perHour, owed)
    expect(unpaid).toEqual([ItemId.Wood])
    expect(base.map(({ piece, tier }) => isKept(piece, tier, unpaid))).toEqual([true, true, false])
    expect(upkeepSeconds(stock, {})).toBe(0)
    const hour = 3_600_000
    expect(TIER_ORDER.map((tier, i) => decayDamage(Wall, tier, [1, 12, 24, 48][i] * hour))).toEqual([10, 250, 500, 1000])
    expect(decayDamage(PieceKind.SmallBox, Wood, 6 * hour)).toBe(75)
    expect(decayDamage(PieceKind.ScrapCrate, Wood, hour)).toBe(0)
  })
})

describe('piezas de la etapa 2', () => {
  test('triángulo y puerta: el origen queda en el borde y la caja gira con él', () => {
    const at = { x: 10, y: 1, z: 20, yaw: Math.PI / 2 }
    // Con un cuarto de vuelta, el +z local mira a +x y el +x local a -z.
    const tri = pieceCollider(PieceKind.FloorTri, at, 1)
    expect([tri.x, tri.y, tri.z]).toEqual([expect.closeTo(10 + 1.299, 3), expect.closeTo(0.9, 9), expect.closeTo(20, 9)])
    const door = pieceCollider(PieceKind.Door, at, 1)
    expect([door.x, door.y, door.z]).toEqual([expect.closeTo(10, 9), expect.closeTo(2.1, 9), expect.closeTo(20 - 0.55, 9)])
  })
})

describe('cimiento', () => {
  test('libre en el llano: el marco apoya en el suelo, con el giro pedido', () => {
    const r = new Site().check(Foundation, 0, 0, 3, -2, 0.5)
    expect(r).toEqual({ ok: true, transform: { x: 3, y: 0, z: -2, yaw: 0.5 } })
  })

  test('pegado a los cuatro lados, a 3 m y a la misma altura', () => {
    const site = new Site()
    const first = site.build(Foundation, 0, 0)
    const expected = [[0, -3], [-3, 0], [0, 3], [3, 0]]
    for (let socket = 0; socket < 4; socket++) {
      const { pos } = site.at(site.build(Foundation, first, socket))
      expect([pos.x, pos.z]).toEqual([expect.closeTo(expected[socket][0], 5), expect.closeTo(expected[socket][1], 5)])
      expect(pos.y).toBe(site.at(first).pos.y)
    }
  })

  test('girado 90° a la izquierda, su frente queda hacia -x', () => {
    const site = new Site()
    const first = site.build(Foundation, 0, 0, 0, 0, Math.PI / 2)
    const next = site.at(site.build(Foundation, first, 0))
    expect(next.pos.x).toBeCloseTo(-3, 5)
    expect(next.pos.z).toBeCloseTo(0, 5)
  })

  test('desnivel: 1,2 m entra y 1,5 m no; colgado de otro tampoco', () => {
    const slope = (k: number) => new Site((_x, z) => -z * k)
    expect(slope(0.399).code(Foundation, 0, 0)).toBe(ActionCode.Ok)
    expect(slope(0.5).code(Foundation, 0, 0)).toBe(ActionCode.Slope)
    // Baja 0,2 m por metro: el vecino queda con 0,6 m más de aire debajo y el siguiente ya no llega.
    const site = new Site((_x, z) => -z * 0.2)
    const a = site.build(Foundation, 0, 0)
    const b = site.build(Foundation, a, 2)
    site.builder = { x: 0, y: -0.6, z: 3 }
    expect(site.code(Foundation, b, 2)).toBe(ActionCode.Slope)
    // Para arriba, el terreno taparía el piso.
    site.builder = { x: 0, y: 0, z: 0 }
    expect(site.code(Foundation, a, 0)).toBe(ActionCode.Slope)
  })

  test('en el agua no, aunque sea una esquina', () => {
    const site = new Site((x) => x * 0.1, (x) => (x < 0 ? 0 : null))
    expect(site.code(Foundation, 0, 0, 1.4)).toBe(ActionCode.Water)
    expect(site.code(Foundation, 0, 0, 1.6)).toBe(ActionCode.Ok)
  })
})

describe('pared', () => {
  test('en los cuatro bordes, parada en el piso y mirando para afuera', () => {
    const site = new Site()
    const base = site.build(Foundation, 0, 0)
    const expected = [[0, -1.5], [-1.5, 0], [0, 1.5], [1.5, 0]]
    for (let socket = 0; socket < 4; socket++) {
      const { pos, yaw } = site.at(site.build(Wall, base, socket))
      expect(pos.x).toBeCloseTo(expected[socket][0], 5)
      expect(pos.z).toBeCloseTo(expected[socket][1], 5)
      expect(pos.y).toBeCloseTo(0.3, 5)
      // Hacia dónde mira: -z girado.
      expect(-Math.sin(yaw) * 1.5).toBeCloseTo(expected[socket][0], 5)
      expect(-Math.cos(yaw) * 1.5).toBeCloseTo(expected[socket][1], 5)
    }
  })

  test('arriba de otra pared, 3 m más alto', () => {
    const site = new Site()
    const wall = site.build(Wall, site.build(Foundation, 0, 0), 0)
    expect(site.at(site.build(Wall, wall, 4)).pos.y).toBeCloseTo(3.3, 5)
  })

  test('sin apoyo: suelta, en una pieza que no existe o en un socket que no es', () => {
    const site = new Site()
    const base = site.build(Foundation, 0, 0)
    const wall = site.build(Wall, base, 0)
    expect(site.code(Wall, 0, 0, 5)).toBe(ActionCode.NoSnap)
    expect(site.code(Wall, 999, 0)).toBe(ActionCode.NoSnap)
    expect(site.code(Wall, base, 4)).toBe(ActionCode.NoSnap)
    expect(site.code(Wall, base, FREE_SOCKET)).toBe(ActionCode.NoSnap)
    expect(site.code(Wall, wall, 0)).toBe(ActionCode.NoSnap)
    expect(site.code(Foundation, wall, 4)).toBe(ActionCode.NoSnap)
  })
})

describe('motivos de rechazo', () => {
  test('sin recursos, y es el último motivo', () => {
    const site = new Site()
    site.inventory = wood(19)
    expect(site.code(Foundation, 0, 0)).toBe(ActionCode.NoResources)
    site.inventory = wood(20)
    expect(site.code(Foundation, 0, 0)).toBe(ActionCode.Ok)
    site.inventory = createInventory()
    expect(site.code(Foundation, 0, 0, 50)).toBe(ActionCode.TooFar)
  })

  test('lejos: 6 m sí, 6,1 no; el rechazo dice dónde iba', () => {
    const site = new Site()
    expect(site.code(Foundation, 0, 0, 5.99)).toBe(ActionCode.Ok)
    const far = site.check(Foundation, 0, 0, 6.1)
    expect(far.ok ? null : [far.code, far.transform?.x]).toEqual([ActionCode.TooFar, Math.fround(6.1)])
  })

  test('ocupado: encima, a medias, girado, y la misma pared desde el cimiento vecino', () => {
    const site = new Site()
    const a = site.build(Foundation, 0, 0)
    expect(site.code(Foundation, 0, 0)).toBe(ActionCode.Occupied)
    expect(site.code(Foundation, 0, 0, 2.5, 0)).toBe(ActionCode.Occupied)
    expect(site.code(Foundation, 0, 0, 3.4, 0, Math.PI / 4)).toBe(ActionCode.Occupied)
    expect(site.code(Foundation, 0, 0, 3.8, 0, Math.PI / 4)).toBe(ActionCode.Ok)
    const b = site.build(Foundation, a, 3)
    site.build(Wall, a, 3)
    expect(site.code(Wall, a, 3)).toBe(ActionCode.Occupied)
    expect(site.code(Wall, b, 1)).toBe(ActionCode.Occupied)
    expect(site.code(Wall, b, 0)).toBe(ActionCode.Ok)
  })

  test('árbol o roca en el medio; una piedra que queda abajo del piso no molesta', () => {
    const tree = new Site()
    tree.colliders.push(cylinder(1.6, 0, 0, 0.25, 8))
    expect(tree.code(Foundation, 0, 0)).toBe(ActionCode.Obstructed)
    expect(tree.code(Foundation, 0, 0, -0.2)).toBe(ActionCode.Ok)
    const pebble = new Site()
    pebble.colliders.push(cylinder(0, -0.3, 0, 0.3, 0.45))
    expect(pebble.code(Foundation, 0, 0)).toBe(ActionCode.Ok)
    const branch = new Site()
    const base = branch.build(Foundation, 0, 0)
    branch.colliders.push(cylinder(0, 0, -1.8, 0.25, 8))
    expect(branch.code(Wall, base, 0)).toBe(ActionCode.Obstructed)
    expect(branch.code(Wall, base, 2)).toBe(ActionCode.Ok)
  })

  test('jugador en el medio: la pared no entra; el cimiento bajito lo levanta', () => {
    const site = new Site()
    site.players.push({ x: 0, y: 0, z: 0, crouching: false })
    const base = site.build(Foundation, 0, 0)
    expect(site.code(Wall, base, 0)).toBe(ActionCode.Ok)
    site.players[0] = { x: 0.5, y: 0.3, z: -1.2, crouching: false }
    expect(site.code(Wall, base, 0)).toBe(ActionCode.PlayerInWay)
    site.players[0] = { x: 0.5, y: 0.3, z: -1, crouching: false }
    expect(site.code(Wall, base, 0)).toBe(ActionCode.Ok)
    // En el pie de la ladera el piso le quedaría a 1,11 m: no lo puede levantar.
    const hill = new Site((_x, z) => -z * 0.3)
    hill.players.push({ x: 0, y: -0.36, z: 1.2, crouching: false })
    expect(hill.code(Foundation, 0, 0)).toBe(ActionCode.PlayerInWay)
  })

  test('números rotos, sector sin cargar y borde del mundo', () => {
    const site = new Site()
    expect(site.code(Foundation, 0, 0, NaN)).toBe(ActionCode.Invalid)
    expect(site.code(Foundation, 0, 0, 0, 0, Infinity)).toBe(ActionCode.Invalid)
    site.builder = { x: 1022, y: 0, z: 0 }
    expect(site.code(Foundation, 0, 0, 1022)).toBe(ActionCode.Invalid)
    expect(new Site(() => null).code(Foundation, 0, 0)).toBe(ActionCode.Invalid)
  })
})

test('nearestSocket elige el borde al que se apunta', () => {
  const site = new Site()
  const base = site.at(site.build(Foundation, 0, 0))
  expect(nearestSocket(Wall, base, { x: 1.2, y: 0.2, z: 0.3 })?.socket).toBe(3)
  expect(nearestSocket(Foundation, base, { x: -1, y: 0, z: 0.2 })?.socket).toBe(1)
  expect(socketTransform(Wall, base, 3)?.x).toBeCloseTo(1.5, 6)
  const wall = { piece: Wall, pos: base.pos, yaw: 0 }
  expect(nearestSocket(Foundation, wall, base.pos)).toBeNull()
})

test('de punta a punta: sube al cimiento que construyó y las cuatro paredes lo encierran', () => {
  const site = new Site((_x, z) => -z * 0.1)
  const s = standing(site.world, 0, 4)
  site.builder = s
  const base = site.build(Foundation, 0, 0)
  // Lado de abajo: el piso queda a 0,15 + 0,3 + 0,15 = 0,6 m, no sube; por el de arriba, a 0,3 m, sí.
  walk(site.world, s, Button.Forward, 0, 60)
  expect(s.z).toBeCloseTo(1.85, 2)
  const up = standing(site.world, 0, -4)
  walk(site.world, up, Button.Forward, Math.PI, 40)
  expect(up.y).toBeCloseTo(0.45, 5)
  site.builder = up
  for (let socket = 0; socket < 4; socket++) site.build(Wall, base, socket)
  for (let yaw = 0; yaw < 6.3; yaw += 0.35) {
    walk(site.world, up, Button.Forward | Button.Run | Button.Jump, yaw, 45)
    expect(Math.max(Math.abs(up.x), Math.abs(up.z))).toBeLessThan(1.051)
  }
})

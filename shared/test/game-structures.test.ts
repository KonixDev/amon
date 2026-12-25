import { describe, expect, test } from 'bun:test'
import {
  EXPLOSIVES, PIECES, Structures, addItem, collapseAfter, createInventory, distanceToPiece, pieceColliders, pieceVolumes, shapesOverlap,
  socketTransform, stabilityOf,
} from '../src/game/index.ts'
import type { PlacedPiece } from '../src/game/index.ts'
import { ActionCode, Button, FREE_SOCKET, ItemId, PieceKind, PieceState } from '../src/protocol/index.ts'
import { createRay, createRayHit, raycastWorld, resetHit, setRayBetween } from '../src/sim/index.ts'
import { box, makeWorld, standing, walk } from './sim-world.ts'
import { Site } from './site.ts'

const {
  Foundation, FoundationTri, Wall, HalfWall, DoorFrame, WindowFrame, Floor, FloorTri, Roof, Stairs, Door, SmallBox, Lantern, SleepingBag,
} = PieceKind
const [FRONT, LEFT, BACK, RIGHT, UP, OUT, HINGE] = [0, 1, 2, 3, 4, 5, 6]
const STAIRS = 4
const { Forward, Run } = Button

/** Obra donde quien construye está siempre cerca y sobra madera. */
function site(): Site {
  const s = new Site()
  s.near = true
  s.inventory = addItem(s.inventory, ItemId.Wood, 5000).inventory
  return s
}

/**
 * Casa de dos pisos en tres cimientos en fila (z = 3, 0 y -3): se entra por el marco del fondo (+z), la
 * escalera del medio sube hacia -z y arriba hay un cuarto techado.
 */
function house() {
  const s = site()
  const middle = s.build(Foundation, 0, 0)
  const entry = s.build(Foundation, middle, BACK)
  const far = s.build(Foundation, middle, FRONT)
  const doorway = s.build(DoorFrame, entry, BACK)
  const window = s.build(WindowFrame, entry, LEFT)
  const right = s.build(Wall, entry, RIGHT)
  const midLeft = s.build(Wall, middle, LEFT)
  const midRight = s.build(Wall, middle, RIGHT)
  const farLeft = s.build(Wall, far, LEFT)
  const farRight = s.build(Wall, far, RIGHT)
  const farFront = s.build(Wall, far, FRONT)
  const stairs = s.build(Stairs, middle, STAIRS)
  const floor = s.build(Floor, farFront, UP)
  const entryFloor = s.build(Floor, doorway, UP)
  const upLeft = s.build(Wall, floor, LEFT)
  const upRight = s.build(HalfWall, farRight, UP)
  const upRightTop = s.build(HalfWall, upRight, UP)
  const upFront = s.build(WindowFrame, floor, FRONT)
  const roof = s.build(Roof, upFront, UP)
  const door = s.build(Door, doorway, HINGE)
  return {
    s, middle, entry, far, doorway, window, right, midLeft, midRight, farLeft, farRight, farFront, stairs, floor, entryFloor, upLeft,
    upRight, upRightTop, upFront, roof, door,
  }
}

function openDoor(s: Site, id: number): void {
  const door = { ...s.at(id), state: PieceState.Open }
  s.colliders.splice(0, s.colliders.length, ...s.colliders.filter((c) => c.id !== id), ...pieceColliders(door))
}

describe('encastres', () => {
  test('casa de dos pisos, encastre por encastre, y cada cosa a su altura', () => {
    const h = house()
    const y = (id: number): number => h.s.at(id).pos.y
    expect([h.floor, h.entryFloor, h.stairs, h.upLeft, h.upFront].map(y)).toEqual([3.3, 3.3, 0.3, 3.3, 3.3].map(Math.fround))
    expect(y(h.upRightTop)).toBeCloseTo(4.8, 5)
    expect(y(h.roof)).toBeCloseTo(6.3, 5)
    // El techo cubre el cuarto de arriba.
    expect([h.s.at(h.roof).pos.x, h.s.at(h.roof).pos.z]).toEqual([expect.closeTo(0, 5), expect.closeTo(-3, 5)])
  })

  test('todo encastre de la tabla sostiene lo que se pone en él', () => {
    let count = 0
    for (const host of Object.values(PieceKind)) {
      const target: PlacedPiece = { id: 1, piece: host, pos: { x: 100.3, y: 7, z: -900.7 }, yaw: 0.83 }
      PIECES[host].sockets.forEach((socket, i) => {
        for (const piece of Object.values(PieceKind)) {
          if (!socket[piece] || PIECES[piece].onTerrain) continue
          const at = socketTransform(piece, target, i)!
          const placed: PlacedPiece = { id: 2, piece, pos: at, yaw: at.yaw }
          const all = new Structures()
          all.add(placed)
          expect(all.of(2)).toBe(0)
          all.add(target)
          // Un piso o una pared sueltos en el aire no tienen qué dar: alcanza con que estén enganchados.
          expect([host, piece, all.restsOn(2, host)]).toEqual([host, piece, true])
          // Y no se pisan entre ellos, salvo la puerta con su marco.
          const clash = pieceVolumes(target).some((a) => pieceVolumes(placed).some((b) => shapesOverlap(a, b, 0.12)))
          expect([host, piece, i, clash]).toEqual([host, piece, i, piece === Door])
          count++
        }
      })
    }
    expect(count).toBeGreaterThan(80)
  })

  test('escalera: deja libre el hueco de arriba, y no entra donde ya hay piso', () => {
    const { s, stairs, middle, entryFloor, midLeft, floor } = house()
    expect(s.code(Floor, midLeft, UP)).toBe(ActionCode.Occupied)
    expect(s.code(Floor, floor, BACK)).toBe(ActionCode.Occupied)
    expect(s.code(Stairs, middle, STAIRS + 1)).toBe(ActionCode.Occupied)
    // Dos escaleras enfrentadas en el mismo cimiento (sockets 4 y 6): Occupied.
    expect(s.code(Stairs, middle, STAIRS + 2)).toBe(ActionCode.Occupied)
    s.remove(stairs)
    // Heredó el giro del marco, que mira a +z: su lado de atrás es el del medio.
    s.build(Floor, entryFloor, BACK)
    expect(s.code(Stairs, middle, STAIRS)).toBe(ActionCode.Occupied)
  })

  test('dos techos enfrentados en la misma celda dan Occupied; dos techos a dos aguas en celdas vecinas valen', () => {
    const s = site()
    const f1 = s.build(Foundation, 0, 0)
    const wFront = s.build(Wall, f1, FRONT)
    const wBack = s.build(Wall, f1, BACK)
    s.build(Roof, wFront, UP)
    // Desde la pared opuesta hacia la misma celda: cruzado -> Occupied.
    expect(s.code(Roof, wBack, UP)).toBe(ActionCode.Occupied)
    // En la celda de al lado (a dos aguas, tocando cumbrera): válido.
    const f2 = s.build(Foundation, f1, BACK)
    const wFar = s.build(Wall, f2, BACK)
    expect(s.code(Roof, wFar, UP)).toBe(ActionCode.Ok)
  })

  test('el piso va sobre una pared entera o dos medias; el techo, también sobre una media', () => {
    const s = site()
    const half = s.build(HalfWall, s.build(Foundation, 0, 0), FRONT)
    expect(s.code(Floor, half, UP)).toBe(ActionCode.NoSnap)
    expect(s.code(Roof, half, UP)).toBe(ActionCode.Ok)
    const second = s.build(HalfWall, half, UP)
    expect(s.at(s.build(Floor, second, UP)).pos.y).toBeCloseTo(3.3, 5)
  })

  test('puerta solo en su marco, una sola', () => {
    const s = site()
    const base = s.build(Foundation, 0, 0)
    const frame = s.build(DoorFrame, base, FRONT)
    const wall = s.build(Wall, base, LEFT)
    for (const [target, socket] of [[base, FRONT], [wall, HINGE], [wall, UP], [0, 0]]) expect(s.code(Door, target, socket)).toBe(ActionCode.NoSnap)
    s.build(Door, frame, HINGE)
    expect(s.code(Door, frame, HINGE)).toBe(ActionCode.Occupied)
  })
})

describe('triángulos', () => {
  test('comparten lados de 3 m con los cuadrados, sin pisarse, y se pueden cerrar en ronda', () => {
    const s = site()
    const square = s.build(Foundation, 0, 0, 0, 0, 0.4)
    for (let i = 0; i < 4; i++) s.build(FoundationTri, square, i)
    // Encima de uno ya puesto, ni cuadrado ni triángulo; en el lado libre del triángulo, sí.
    expect(s.code(FoundationTri, square, 0)).toBe(ActionCode.Occupied)
    expect(s.code(Foundation, square, 0)).toBe(ActionCode.Occupied)
    expect(s.code(Foundation, 2, 1)).toBe(ActionCode.Ok)

    const round = site()
    let last = round.build(FoundationTri, 0, 0, 0, 0, 1.1)
    for (let i = 0; i < 5; i++) last = round.build(FoundationTri, last, 1)
    // Seis cierran la vuelta justo: el séptimo cae sobre el primero.
    expect(round.code(FoundationTri, last, 1)).toBe(ActionCode.Occupied)
    const loose = site()
    loose.build(FoundationTri, 0, 0)
    // La caja que lo contiene no cuenta: al lado de la punta hay lugar.
    expect(loose.code(FoundationTri, 0, 0, 1.75, 2.7, Math.PI)).toBe(ActionCode.Ok)
    expect(loose.code(FoundationTri, 0, 0, 1, 2.4, Math.PI)).toBe(ActionCode.Occupied)
  })

  test('las paredes en esquina de 30° y 60° entran, y arriba va su piso', () => {
    const s = site()
    const tri = s.build(FoundationTri, 0, 0)
    const walls = [0, 1, 2].map((i) => s.build(Wall, tri, i))
    const floor = s.build(FloorTri, walls[0], UP)
    // Desde cualquiera de las tres paredes es el mismo lugar.
    expect([walls[1], walls[2]].map((id) => s.code(FloorTri, id, UP))).toEqual([ActionCode.Occupied, ActionCode.Occupied])
    expect(s.structures.of(floor)).toBe(72)
    expect(s.code(Wall, tri, 0)).toBe(ActionCode.Occupied)

    // Tres cuadrados y un triángulo alrededor de un punto dejan 30° libres, con una pared de cada lado.
    const corner = site()
    const a = corner.build(Foundation, 0, 0)
    const b = corner.build(Foundation, a, RIGHT)
    const c = corner.build(Foundation, b, FRONT)
    const t = corner.build(FoundationTri, a, FRONT)
    corner.build(Wall, c, LEFT)
    expect(corner.code(Wall, t, 2)).toBe(ActionCode.Ok)
  })
})

describe('caminar y tirar', () => {
  test('entra por la puerta abierta, sube la escalera y llega al cuarto de arriba', () => {
    const { s, door } = house()
    const p = standing(s.world, 0, 6.5)
    walk(s.world, p, Forward, 0, 90)
    // Cerrada no pasa.
    expect(p.z).toBeGreaterThan(4.8)
    openDoor(s, door)
    let highest = 0
    walk(s.world, p, Forward, 0, 110, () => {
      expect(p.y - highest).toBeLessThan(0.451)
      highest = Math.max(highest, p.y)
    })
    expect(p.y).toBeCloseTo(3.3, 5)
    expect(p.z).toBeCloseTo(-3 - 1.5 + 0.1 + 0.35, 1)
    expect(p.grounded).toBe(true)
    // Y baja por donde subió.
    walk(s.world, p, Forward, Math.PI, 65)
    expect(p.y).toBeCloseTo(0.3, 5)
  })

  test('el techo se sube caminando de punta a punta', () => {
    const s = site()
    const wall = s.build(Wall, s.build(Foundation, 0, 0), FRONT)
    s.build(Floor, wall, UP)
    s.build(Roof, wall, OUT)
    const p = standing(s.world, 0, 0.5, 3.3)
    expect(p.y).toBeCloseTo(3.3, 5)
    walk(s.world, p, Forward, 0, 42)
    expect(p.z).toBeLessThan(-3.5)
    expect(p.y).toBeGreaterThan(4.4)
    expect(p.y).toBeLessThan(4.8)
  })

  test('por el marco se pasa; por la ventana, ni saltando', () => {
    const { s, door } = house()
    s.remove(door)
    const inside = standing(s.world, 0, 6.5)
    walk(s.world, inside, Forward | Run, 0, 25)
    expect(inside.z).toBeLessThan(4)
    // Corrido un metro, pega en el costado del marco.
    const beside = standing(s.world, 1, 6.5)
    walk(s.world, beside, Forward | Run, 0, 25)
    expect(beside.z).toBeGreaterThan(4.8)
    const window = standing(s.world, -4, 3)
    walk(s.world, window, Forward | Run | Button.Jump, -Math.PI / 2, 90)
    expect(window.x).toBeLessThan(-1.9)
  })

  test('un tiro pasa por la ventana y no por la pared', () => {
    const { s, window } = house()
    const hit = createRayHit()
    const ray = createRay()
    const shoot = (y: number, z: number): number => {
      resetHit(hit)
      setRayBetween(ray, -6, y, z, 1, y, z)
      raycastWorld(s.world, ray, hit)
      return hit.kind === 'box' ? hit.id : 0
    }
    // Antepecho hasta 1,4 (0,3 del piso + 1,1) y dintel desde 2,5.
    expect([1.35, 1.45, 2.45, 2.55].map((y) => shoot(y, 3))).toEqual([window, 0, 0, window])
    expect([2.35, 2.45, 3.55, 3.65].map((z) => shoot(2, z))).toEqual([window, 0, 0, window])
    expect(shoot(2, 0)).not.toBe(0)
  })

  test('farol y bolsa de dormir no frenan el cuerpo, sí un tiro', () => {
    for (const piece of [Lantern, SleepingBag, SmallBox]) {
      const colliders = pieceColliders({ id: 5, piece, pos: { x: 0, y: 0.4, z: 0 }, yaw: 0 })
      const world = makeWorld(() => 0, colliders)
      const p = standing(world, 0, 3)
      walk(world, p, Forward, 0, 60)
      expect([piece, p.z < -1]).toEqual([piece, piece !== SmallBox])
      const hit = createRayHit()
      const ray = createRay()
      setRayBetween(ray, 0, 0.5, 5, 0, 0.5, -5)
      raycastWorld(world, ray, hit)
      expect(hit.id).toBe(5)
    }
  })
})

describe('estabilidad', () => {
  test('altura máxima: 13 paredes una arriba de otra', () => {
    const s = site()
    let last = s.build(Foundation, 0, 0)
    const values: number[] = []
    for (let i = 0; i < 13; i++) {
      last = s.build(Wall, last, i === 0 ? FRONT : UP)
      values.push(s.structures.of(last))
    }
    expect(values).toEqual([90, 81, 72, 64, 57, 51, 45, 40, 36, 32, 28, 25, 22])
    expect(s.code(Wall, last, UP)).toBe(ActionCode.Unstable)
  })

  test('voladizo máximo: tres pisos', () => {
    const s = site()
    const wall = s.build(Wall, s.build(Foundation, 0, 0), FRONT)
    let last = s.build(Floor, wall, OUT)
    const values = [s.structures.of(last)]
    for (let i = 0; i < 2; i++) {
      last = s.build(Floor, last, FRONT)
      values.push(s.structures.of(last))
    }
    expect(values).toEqual([72, 43, 25])
    expect(s.code(Floor, last, FRONT)).toBe(ActionCode.Unstable)
    // Con una pared abajo del último, sigue, y el del medio también mejora.
    const post = s.build(Foundation, 0, 0, 0, -9)
    const support = s.build(Wall, post, FRONT)
    expect([last - 1, last].map((id) => s.structures.of(id))).toEqual([43, 72])
    expect(s.code(Floor, last, FRONT)).toBe(ActionCode.Ok)
    s.remove(support)
    expect(s.code(Floor, last, FRONT)).toBe(ActionCode.Unstable)
  })

  test('sin una pared cae justo lo que se apoyaba en ella', () => {
    const h = house()
    const { s } = h
    const before = [...s.pieces.values()]
    const value = stabilityOf(before)
    for (const { id } of before) expect(value.get(id)).toBe(s.structures.of(id))
    // El piso de arriba sigue por las paredes de los costados.
    expect(collapseAfter(before, h.farFront)).toEqual([])
    // Sin el marco de entrada caen la puerta y nada más: el piso de encima tiene otras dos paredes.
    expect(collapseAfter(before, h.doorway)).toEqual([h.door])
    // La media pared de arriba cae con la de abajo.
    expect(collapseAfter(before, h.upRight)).toEqual([h.upRightTop])
    expect(collapseAfter(before, h.upFront)).toEqual([h.roof])

    s.remove(h.farLeft)
    s.remove(h.farRight)
    // Las de arriba siguen: además de la pared que ya no está, se paran en el borde del piso.
    for (const id of [h.floor, h.upLeft, h.upRight, h.upRightTop]) expect(s.pieces.has(id)).toBe(true)
    // La última que sostenía el cuarto: cae entero, y la escalera y la entrada quedan.
    expect(s.remove(h.farFront)).toEqual([h.floor, h.upLeft, h.upRight, h.upRightTop, h.upFront, h.roof])
    for (const id of [h.stairs, h.entryFloor, h.midLeft, h.far]) expect(s.pieces.has(id)).toBe(true)
  })

  test('una ronda de pisos no se sostiene sola', () => {
    const s = site()
    const wall = s.build(Wall, s.build(Foundation, 0, 0), FRONT)
    const a = s.build(Floor, wall, OUT)
    const b = s.build(Floor, a, LEFT)
    const c = s.build(Floor, b, BACK)
    const d = s.build(Floor, a, FRONT)
    const e = s.build(Floor, d, LEFT)
    expect(s.remove(wall)).toEqual([a, b, c, d, e])
  })

  test('el orden en que llegan no cambia nada', () => {
    const pieces = [...house().s.pieces.values()]
    const expected = stabilityOf(pieces)
    const shuffled = pieces.map((p, i) => ({ p, key: Math.imul(i + 1, 0x9e3779b1) >>> 0 })).sort((a, b) => a.key - b.key).map(({ p }) => p)
    const other = stabilityOf(shuffled)
    for (const { id } of pieces) expect([id, other.get(id)]).toEqual([id, expected.get(id) ?? -1])
  })

  test('sacar de a una da lo mismo que recalcular todo', () => {
    const { s } = house()
    const order = [...s.pieces.keys()].sort((a, b) => ((a * 7) % 23) - ((b * 7) % 23))
    for (const id of order) {
      if (!s.pieces.has(id)) continue
      s.remove(id)
      const left = [...s.pieces.values()]
      const fresh = stabilityOf(left)
      for (const p of left) {
        expect([p.id, s.structures.of(p.id)]).toEqual([p.id, fresh.get(p.id) ?? -1])
        expect(s.structures.of(p.id)).toBeGreaterThanOrEqual(20)
      }
    }
    expect(s.pieces.size).toBe(0)
  })

  test('2000 piezas: recalcular una caída tarda menos de 50 ms', () => {
    // Un edificio de 20 × 20 con cuatro plantas de piso apoyadas en una sola hilera de paredes por planta.
    const pieces: PlacedPiece[] = []
    const add = (piece: PieceKind, x: number, y: number, z: number, yaw = 0): number =>
      pieces.push({ id: pieces.length + 1, piece, pos: { x: x * 3, y, z: z * 3 }, yaw })
    for (let x = 0; x < 20; x++) for (let z = 0; z < 20; z++) add(Foundation, x, 0, z)
    for (let level = 0; level < 2; level++) {
      const y = 0.3 + level * 3
      for (let x = 0; x < 20; x++) for (let z = 0; z < 20; z++) add(Wall, x, y, z - 0.5)
      for (let x = 0; x < 20; x++) for (let z = 0; z < 20; z++) add(Floor, x, y + 3, z)
    }
    expect(pieces.length).toBe(2000)
    const all = new Structures()
    for (const p of pieces) all.add(p)
    // Los 400 pisos de abajo pierden sus paredes de a una; al final cae todo lo de arriba.
    const walls = pieces.slice(400, 800).map((p) => p.id)
    let slowest = 0
    let fell = 0
    for (const id of walls) {
      const start = performance.now()
      const fallen = all.remove([id])
      all.remove(fallen)
      slowest = Math.max(slowest, performance.now() - start)
      fell += fallen.length
    }
    expect(fell).toBe(1200)
    expect(slowest).toBeLessThan(50)
    // Y de golpe, armando todo de cero: lo que tarda quien no guarda nada.
    const start = performance.now()
    collapseAfter(pieces, walls[0])
    expect(performance.now() - start).toBeLessThan(50)
  })
})

describe('objetos colocables', () => {
  const stocked = (...items: ItemId[]): Site => {
    const s = site()
    for (const item of items) s.inventory = addItem(s.inventory, item, 1).inventory
    return s
  }

  test('apoyados en el terreno, el cimiento, un piso o una caja; con el encastre libre y no otro', () => {
    const s = stocked(ItemId.SmallBox, ItemId.Lantern)
    const ground = s.check(SmallBox, 0, FREE_SOCKET, 10, 10, 0.3)
    expect(ground).toEqual({ ok: true, transform: { x: 10, y: 0, z: 10, yaw: Math.fround(0.3) } })
    const base = s.build(Foundation, 0, 0)
    // La altura la pone la superficie, aunque el pedido le erre un poco.
    const small = s.build(SmallBox, base, FREE_SOCKET, 0.5, 0.5, 0, 0.35)
    expect(s.at(small).pos.y).toBeCloseTo(0.3, 6)
    expect(s.code(SmallBox, base, 0, 0.5, 0.5, 0, 0.3)).toBe(ActionCode.NoSnap)
    expect(s.code(SmallBox, base, FREE_SOCKET, -0.7, -0.7, 0, 2)).toBe(ActionCode.NoSnap)
    expect(s.code(SmallBox, 0, FREE_SOCKET, 0, 0)).toBe(ActionCode.Occupied)
    const lantern = s.build(Lantern, small, FREE_SOCKET, 0.5, 0.5, 0, 0.8)
    expect(s.at(lantern).pos.y).toBeCloseTo(0.8, 6)
    // Colgada del borde, no. En la unión de dos cimientos, sí.
    expect(s.code(SmallBox, base, FREE_SOCKET, -1.4, 0, 0, 0.3)).toBe(ActionCode.NoSnap)
    s.build(Foundation, base, LEFT)
    expect(s.code(SmallBox, base, FREE_SOCKET, -1.4, 0, 0, 0.3)).toBe(ActionCode.Ok)
    s.inventory = createInventory()
    expect(s.code(SmallBox, base, FREE_SOCKET, -0.7, -0.7, 0, 0.3)).toBe(ActionCode.NoResources)
  })

  test('en una ladera fuerte o en el agua, no; tampoco en la escalera ni en el techo', () => {
    const hill = new Site((x) => x * 0.8)
    hill.near = true
    hill.inventory = addItem(createInventory(), ItemId.SmallBox, 1).inventory
    expect(hill.code(SmallBox, 0, FREE_SOCKET)).toBe(ActionCode.Slope)
    const lake = new Site(() => 0, () => 1)
    lake.near = true
    expect(lake.code(SmallBox, 0, FREE_SOCKET)).toBe(ActionCode.Water)
    const { s, stairs, roof } = house()
    expect(s.code(SmallBox, stairs, FREE_SOCKET, 0, 0, 0, 1.8)).toBe(ActionCode.NoSnap)
    expect(s.code(SmallBox, roof, FREE_SOCKET, 0, -3, 0, 7)).toBe(ActionCode.NoSnap)
  })

  test('un explosivo va en cualquier cara, también de una pared o la puerta', () => {
    const { s, door, midLeft } = house()
    s.inventory = addItem(s.inventory, ItemId.ExplosiveCharge, 1).inventory
    const charge = PieceKind.ExplosiveCharge
    expect(EXPLOSIVES[charge]).toBeDefined()
    const onWall = s.build(charge, midLeft, FREE_SOCKET, -1.6, 0.3, Math.PI / 2, 1.5)
    expect(distanceToPiece(s.at(midLeft), -1.6, 1.5, 0.3)).toBeCloseTo(0, 6)
    expect(s.code(charge, midLeft, FREE_SOCKET, -1.9, 0.3, 0, 1.5)).toBe(ActionCode.NoSnap)
    expect(s.code(charge, door, FREE_SOCKET, 0, 4.54, 0, 1.3)).toBe(ActionCode.Ok)
    // Si la pared cae, se va con ella.
    expect(s.remove(midLeft)).toContain(onWall)
  })

  test('cae con lo que tiene debajo, en cadena; apoyado en el terreno no cae nunca', () => {
    const s = stocked(ItemId.SmallBox, ItemId.Lantern)
    const wall = s.build(Wall, s.build(Foundation, 0, 0), FRONT)
    const floor = s.build(Floor, wall, UP)
    const small = s.build(SmallBox, floor, FREE_SOCKET, 0, 0, 0, 3.3)
    const lantern = s.build(Lantern, small, FREE_SOCKET, 0, 0, 0, 3.8)
    const loose = s.build(SmallBox, 0, FREE_SOCKET, 4, 4)
    expect(s.remove(wall)).toEqual([floor, small, lantern])
    expect(s.pieces.has(loose)).toBe(true)
  })
})

test('una base de la etapa 1 con paredes en el aire no se cae sola al abrirla', () => {
  const all = new Structures()
  const wall = (id: number, y: number): PlacedPiece => ({ id, piece: Wall, pos: { x: 0, y, z: 0 }, yaw: 0 })
  all.add(wall(1, 3.3))
  all.add(wall(2, 6.3))
  all.add({ id: 3, piece: Foundation, pos: { x: 9, y: 0, z: 0 }, yaw: 0 })
  expect(all.remove([3])).toEqual([])
  expect(all.remove([1])).toEqual([2])
})

test('la vista desde arriba: la puerta abierta deja libre el paso', () => {
  const frame: PlacedPiece = { id: 1, piece: DoorFrame, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }
  const at = socketTransform(Door, frame, HINGE)!
  const door: PlacedPiece = { id: 2, piece: Door, pos: at, yaw: at.yaw }
  const body = box(0, 1, 0, 0.35, 0.9, 0.35)
  const clear = (state: number): boolean => !pieceColliders({ ...door, state }).some((c) => shapesOverlap(c, body, 0))
  expect([clear(0), clear(PieceState.Open)]).toEqual([false, true])
  // Abre hacia +z.
  const [opened] = pieceColliders({ ...door, state: PieceState.Open })
  expect([opened.x, opened.z]).toEqual([expect.closeTo(-0.55, 5), expect.closeTo(0.55, 5)])
})

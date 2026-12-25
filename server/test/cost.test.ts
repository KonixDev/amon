import { expect, test } from 'bun:test'
import { addItem, countItem, createContainer } from '@amon/shared/game'
import { Button, ItemId, PieceKind, PieceState, Tier, UseAction } from '@amon/shared/protocol'
import type { Client } from './harness.ts'
import { FLAT, Harness, TICK } from './harness.ts'

test('20 jugadores juntos, corriendo y disparando: el paso entra sobrado en 33 ms', () => {
  const h = new Harness({ pvp: false })
  const clients: Client[] = []
  for (let i = 0; i < 20; i++) clients.push(h.join(`J${i}`, i + 1, (i % 5) * 8 - 16, Math.floor(i / 5) * 8 - 12))
  for (const c of clients) c.say('SelectSlot', { slot: 4 })
  h.run(1000)
  for (const c of clients) c.bytes = 0
  const seconds = 20
  h.run(seconds * 1000, (tick) => {
    for (const [i, c] of clients.entries()) {
      c.input(Button.Forward | Button.Run, i + Math.floor(tick / 30), 0)
      if (tick % 15 === i % 15) c.fireAt(c.eyes.x + Math.sin(i), c.eyes.y + 0.1, c.eyes.z + Math.cos(i))
      if (tick % 300 === 0) c.say('Reload', {})
      c.clear()
    }
  })
  const stats = h.game.stats()
  const perClient = clients.reduce((sum, c) => sum + c.bytes, 0) / clients.length / seconds / 1024
  console.log(`paso con 20 jugadores: ${JSON.stringify(stats)} · ${perClient.toFixed(1)} KB/s por cliente`)
  expect(clients.every((c) => !c.closed)).toBe(true)
  expect(stats.skipped).toBe(0)
  // Ancho a propósito: corre también en máquinas de CI cargadas.
  expect(stats.p95Ms).toBeLessThan(TICK / 2)
  expect(perClient).toBeLessThan(40)
})

test('nadie paga la entrada de otro: 20 que entran a la vez en lugares distintos no frenan el paso', () => {
  let n = 0
  const h = new Harness({}, null, () => (n = (n * 16807 + 12345) % 2147483647) / 2147483647)
  for (let i = 0; i < 20; i++) h.hello(`J${i}`, i + 1)
  h.run(10_000)
  const stats = h.game.stats()
  console.log(`paso con 20 entradas a la vez: ${JSON.stringify(stats)}`)
  expect(h.game.core.terrain.pending).toBe(0)
  expect(stats.p95Ms).toBeLessThan(TICK / 2)
})

test('200 hornos prendidos, diez abiertos: casi no se notan en el paso', () => {
  const h = new Harness()
  const { core } = h.game
  const clients = Array.from({ length: 10 }, (_, i) => h.join(`J${i}`, i + 1, i * 2 - 9, 1.6))
  const ovens = Array.from({ length: 200 }, (_, i) => {
    const [x, z] = [FLAT.x + (i % 20) * 1.5 - 14, FLAT.z - Math.floor(i / 20) * 1.5]
    const items = [[ItemId.Wood, 1000], [ItemId.MetalOre, 1000], [ItemId.Sulfur, 1000]] as const
    return core.addPiece({
      id: core.newId(), piece: PieceKind.Furnace, tier: Tier.Wood, pos: { x, y: core.terrain.ground(x, z)!, z }, yaw: 0, hp: 300,
      owner: 0, state: PieceState.On, extra: { litAt: core.worldMs + i * 5, ranMs: 0 },
      items: items.reduce((all, [item, count]) => addItem(all, item, count).inventory, createContainer(PieceKind.Furnace)!),
    })
  })
  for (const [i, c] of clients.entries()) c.use(ovens[i], UseAction.Open)
  h.run(35_000, () => { for (const c of clients) c.clear() })
  const stats = h.game.stats()
  console.log(`paso con 200 hornos prendidos y 10 jugadores: ${JSON.stringify(stats)}`)
  expect(core.lit.size).toBe(200)
  expect(countItem(ovens[0].items!, ItemId.Metal)).toBe(17)
  expect(stats.p95Ms).toBeLessThan(TICK / 4)
})

test('20.000 piezas, 50 armarios y desgaste repartido: el paso no tiene picos', () => {
  const h = new Harness({ upkeep: true })
  const { core } = h.game
  const y0 = core.terrain.ground(FLAT.x, FLAT.z) ?? 10
  // 50 armarios en grilla de 10 × 5 separados por 60 m (50 × 400 = 20.000 piezas).
  for (let c = 0; c < 50; c++) {
    const cx = FLAT.x + (c % 10) * 60 - 270
    const cz = FLAT.z + Math.floor(c / 10) * 60 - 120
    const stock = addItem(createContainer(PieceKind.ToolCupboard)!, ItemId.Wood, c < 25 ? 1000 : 0).inventory
    core.addPiece({
      id: core.newId(), piece: PieceKind.ToolCupboard, tier: Tier.Wood, pos: { x: cx, y: y0, z: cz }, yaw: 0,
      hp: 200, owner: 1, state: 0, items: stock,
      extra: { authorized: [1], upkeepAt: core.worldMs + 500 + c * 10, unpaid: c < 25 ? [] : [ItemId.Stone] },
    })
    for (let k = 0; k < 399; k++) {
      const px = cx + (k % 15) * 1.4 - 10
      const pz = cz + Math.floor(k / 15) * 0.8 - 10
      const piece = core.addPiece({
        id: core.newId(), piece: PieceKind.Wall, tier: Tier.Stone, pos: { x: px, y: y0, z: pz }, yaw: 0,
        hp: 500, owner: 1, state: 0, extra: { decayAt: core.worldMs - 600_000 },
      })
      void piece
    }
  }
  expect(h.built.length).toBe(20_000)
  expect(core.cupboards.size).toBe(50)

  // Corre 3 segundos (90 pasos) atravesando todos los cobros vencidos de los 50 armarios y desgaste.
  h.run(3000)
  const stats = h.game.stats()
  console.log(`paso con 20.000 piezas, 50 armarios y desgaste: ${JSON.stringify(stats)}`)
  expect(stats.skipped).toBe(0)
  expect(stats.p95Ms).toBeLessThan(TICK / 2)
  expect(stats.maxMs).toBeLessThan(TICK)
})

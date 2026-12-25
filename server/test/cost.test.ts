import { expect, test } from 'bun:test'
import { Button } from '@amon/shared/protocol'
import type { Client } from './harness.ts'
import { Harness, TICK } from './harness.ts'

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

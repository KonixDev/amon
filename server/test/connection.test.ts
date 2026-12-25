import { describe, expect, test } from 'bun:test'
import { PROTOCOL_VERSION } from '@amon/shared/config'
import { PIECES } from '@amon/shared/game'
import { ActionCode, ActionKind, Button, ItemId, PieceKind, RejectCode, Tier, UseAction, encodeClient } from '@amon/shared/protocol'
import type { ClientMessage } from '@amon/shared/protocol'
import { PropKind } from '@amon/shared/worldgen'
import { cleanName, uniqueName } from '../src/game/identity.ts'
import { restoreResource } from '../src/game/resources.ts'
import { SCENERY_EVERY } from '../src/game/server.ts'
import { Client, FLAT, Harness, TICK } from './harness.ts'

describe('entrar', () => {
  test('Welcome con el lugar, inventario inicial y estados a 20 por segundo', () => {
    const h = new Harness()
    const c = h.hello('  Ana\u202e\n ', 1)
    expect(c.last('Welcome')).toMatchObject({ seed: 7, size: 2048, serverName: 'Prueba' })
    expect(c.player.name).toBe('Ana')
    h.run(1000)
    expect(c.all('Snapshot').length).toBe(20)
    expect(c.last('Inventory').slots[1].item).toBe(ItemId.StoneHatchet)
    expect(c.last('Snapshot').self).toMatchObject({ hp: 100, hunger: 250, thirst: 250 })
  })

  test('equipo normal: al entrar y al reaparecer, piedra, antorcha y venda', () => {
    const h = new Harness({ kit: 'normal' })
    const c = h.join('Ana', 1)
    const carried = () => c.player.inventory.filter((s) => s.item !== ItemId.None).map((s) => s.item)
    expect(carried()).toEqual([ItemId.Rock, ItemId.Torch, ItemId.Bandage])
    c.player.inventory = []
    c.player.dead = true
    c.say('Respawn', {})
    h.run(TICK)
    expect(carried()).toEqual([ItemId.Rock, ItemId.Torch, ItemId.Bandage])
  })

  test.each([
    ['otro protocolo', { protocol: PROTOCOL_VERSION + 1 }, RejectCode.Version],
    ['otro mundo', { worldgen: 99 }, RejectCode.Version],
    ['sin clave', {}, RejectCode.Password],
    ['clave mala', { password: 'nop' }, RejectCode.Password],
    ['nombre vacío', { password: 'sal', name: ' \u200b ' }, RejectCode.Name],
  ])('rechaza: %s', (_what, extra, code) => {
    const h = new Harness({ password: 'sal' })
    const c = h.hello('Ana', 1, extra)
    expect(c.last('Reject').code).toBe(code)
    expect(c.last('Reject').detail.length).toBeGreaterThan(10)
    expect(c.closed).toBe(true)
    expect(h.game.playerCount).toBe(0)
  })

  test('un saludo de otra versión con otros campos también se explica', () => {
    const other = new Client(new Harness())
    other.raw(new Uint8Array([1, PROTOCOL_VERSION + 1, 0, 42]))
    expect(other.last('Reject').code).toBe(RejectCode.Version)
    const noise = new Client(new Harness())
    noise.raw(new Uint8Array([1, PROTOCOL_VERSION, 0, 42]))
    expect(noise.last('Reject').code).toBe(RejectCode.Other)
  })

  test('lleno', () => {
    const h = new Harness({ maxPlayers: 1 })
    h.hello('Ana', 1)
    expect(h.hello('Beto', 2).last('Reject').code).toBe(RejectCode.Full)
    // La misma persona desplaza a su conexión anterior aunque esté lleno.
    expect(h.hello('Ana', 1).last('Welcome').playerId).toBeGreaterThan(0)
  })

  test('el mismo token recupera personaje y posición, y desplaza a la primera conexión', () => {
    const h = new Harness()
    const a = h.join('Ana', 1, 5, 5)
    const { id } = a.player
    const again = h.hello('Ana', 1)
    expect(a.closed).toBe(true)
    expect(a.last('Reject').code).toBe(RejectCode.Other)
    expect(again.last('Welcome').playerId).toBe(id)
    expect(again.last('Welcome').pos.x).toBeCloseTo(FLAT.x + 5, 3)
    expect(h.game.playerCount).toBe(1)
    // El corte tardío del socket viejo no saca al nuevo.
    h.game.disconnect(a.session)
    expect(h.game.playerCount).toBe(1)
    h.game.disconnect(again.session)
    expect(h.game.playerCount).toBe(0)
    expect(h.hello('Ana', 1).last('Welcome').playerId).toBe(id)
  })

  test('sin saludo en 10 s, afuera', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const mute = new Client(h)
    h.run(12_000)
    expect(mute.closed).toBe(true)
    expect(c.closed).toBe(false)
  })

  test('nombres', () => {
    expect(cleanName('\u0000<b>Ñandú</b>')).toBe('<b>Ñandú</b>')
    expect(cleanName('!!!')).toBeNull()
    expect(uniqueName('a'.repeat(24), (n) => n === 'a'.repeat(24))).toBe(`${'a'.repeat(22)} 2`)
  })
})

describe('entradas hostiles', () => {
  test('90 entradas por segundo no avanzan más que 30', () => {
    const distance = (perTick: number): number => {
      const h = new Harness()
      const c = h.join('Ana', 1)
      const z = c.player.state.z
      h.run(3000, () => {
        for (let i = 0; i < perTick; i++) c.input(Button.Forward | Button.Run)
      })
      expect(c.closed).toBe(false)
      expect(c.last('Snapshot').ackSeq).toBe(90 * perTick)
      return z - c.player.state.z
    }
    const honest = distance(1)
    expect(honest).toBeGreaterThan(16)
    // La ráfaga de 6 se gasta una sola vez: 6 pasos de 0,19 m.
    expect(distance(3)).toBeLessThan(honest + 1.3)
  })

  test('mensajes rotos y NaN: ni se caen ni mueven nada, y a los 10 corta', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const before = { ...c.player.state }
    const nan = new Uint8Array(15)
    nan[0] = 2
    nan[1] = 1
    new DataView(nan.buffer).setFloat32(7, NaN, true)
    const broken = [new Uint8Array(0), new Uint8Array([250]), new Uint8Array([3, 1]), new Uint8Array(5000), nan]
    for (const bytes of broken) c.raw(bytes)
    h.run(200)
    expect(c.closed).toBe(false)
    expect(c.player.state).toEqual(before)
    for (const bytes of broken) c.raw(bytes)
    expect(c.closed).toBe(true)
    expect(h.game.playerCount).toBe(0)
  })

  test('la inclinación apenas pasada de π/2 que acepta el protocolo no rompe los estados', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 3)
    a.input(0, 1e30, 1.5708)
    h.run(200)
    expect(b.closed).toBe(false)
    expect(a.closed).toBe(false)
    expect(b.last('Snapshot').players.length).toBe(1)
  })

  test('inundar corta la conexión y no afecta a los demás', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 3)
    for (let i = 0; i < 1000; i++) a.say('Reload', {})
    expect(a.last('Reject').code).toBe(RejectCode.Kicked)
    h.run(100)
    expect(b.closed).toBe(false)
  })

  test('el chat tiene ritmo', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    for (let i = 0; i < 20; i++) a.say('Chat', { text: `hola ${i}` })
    h.run(TICK)
    expect(a.all('ChatMsg').length).toBe(4)
    expect(a.codes().filter((code) => code === ActionCode.TooFast).length).toBe(16)
  })

  test('ActionResult sale en orden: Fire válido + shotId salteado + Reload en el mismo paso', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    a.select(4)
    const { x, y, z } = a.eyes
    a.fireAt(x, y + 5, z - 5)
    a.say('Fire', { shotId: 99, origin: { x, y, z }, dir: { x: 0, y: 1, z: 0 }, time: 0 })
    a.say('Reload', {})
    // Nada sale antes del paso; nextShot ya avanzó en receive().
    expect(a.all('ActionResult').length).toBe(0)
    expect(a.session.nextShot).toBe(2)
    h.run(TICK)
    expect(a.all('ActionResult').map((m) => [m.action, m.code])).toEqual([
      [ActionKind.Fire, ActionCode.Ok],
      [ActionKind.Fire, ActionCode.Invalid],
      [ActionKind.Reload, ActionCode.Ok],
    ])
  })

  test('ActionResult sale en orden cuando una acción supera el ritmo y sigue otra distinta', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    // Chat tiene ráfaga de 4: el 5° queda TooFast, seguido de un SelectSlot válido.
    for (let i = 0; i < 5; i++) a.say('Chat', { text: `m${i}` })
    a.say('SelectSlot', { slot: 1 })
    expect(a.all('ActionResult').length).toBe(0)
    h.run(TICK)
    expect(a.all('ActionResult').map((m) => [m.action, m.code])).toEqual([
      [ActionKind.Chat, ActionCode.Ok],
      [ActionKind.Chat, ActionCode.Ok],
      [ActionKind.Chat, ActionCode.Ok],
      [ActionKind.Chat, ActionCode.Ok],
      [ActionKind.Chat, ActionCode.TooFast],
      [ActionKind.SelectSlot, ActionCode.Ok],
    ])
  })

  test('las acciones de la etapa 2 que todavía no tienen reglas contestan Invalid, una vez cada una, y no cambian nada', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const alive: ClientMessage[] = [
      { type: 'Upgrade', pieceId: 1, tier: Tier.Stone }, { type: 'Repair', pieceId: 1 }, { type: 'Demolish', pieceId: 1 },
      { type: 'RespawnAt', pieceId: 1 },
      { type: 'Use', pieceId: 1, action: UseAction.Authorize, code: '' }, { type: 'Use', pieceId: 1, action: UseAction.AddLock, code: '' },
      { type: 'Use', pieceId: 1, action: UseAction.SetCode, code: '1234' },
    ]
    const before = c.player.inventory
    for (const message of alive) c.raw(encodeClient(message))
    h.run(TICK)
    expect(c.all('ActionResult').map(({ action, code }) => [action, code])).toEqual(alive.map(({ type }) => [ActionKind[type as keyof typeof ActionKind], ActionCode.Invalid]))
    expect(c.player.inventory).toBe(before)
    c.clear()
    c.player.dead = true
    c.say('RespawnAt', { pieceId: 1 })
    c.say('Learn', { item: ItemId.Smg })
    h.run(TICK)
    expect(c.codes()).toEqual([ActionCode.Invalid, ActionCode.Dead])
    expect(c.player.dead).toBe(true)
  })

  test('Ping se contesta en el momento y Fire TooFast igual avanza nextShot en receive', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    a.select(4)
    a.say('Ping', { clientTime: 1234 })
    expect(a.all('Pong').length).toBe(1)

    const { x, y, z } = a.eyes
    // Ráfaga de Fire es 12: el 13° se rechaza por ritmo pero igual incrementa nextShot al llegar.
    for (let i = 0; i < 13; i++) a.fireAt(x, y + 5, z - 5)
    expect(a.session.nextShot).toBe(14)
    expect(a.all('ActionResult').length).toBe(0)
    h.run(TICK)
    expect(a.all('ActionResult').length).toBe(13)
    expect(a.all('ActionResult').at(-1)).toMatchObject({ action: ActionKind.Fire, code: ActionCode.TooFast })
  })

  test('sin entradas, el que está en el aire cae', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const floor = c.player.state.y
    Object.assign(c.player.state, { y: floor + 5, grounded: false })
    h.run(3000)
    expect(c.player.state.y).toBeCloseTo(floor, 1)
  })
})

describe('contrapresión', () => {
  test('si no drena se saltean estados; si dura 10 s, afuera', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    c.buffered = 100_000
    h.run(1000)
    expect(c.all('Snapshot').length).toBe(0)
    c.buffered = 0
    h.run(1000)
    expect(c.all('Snapshot').length).toBe(20)
    c.buffered = 100_000
    h.run(10_500)
    expect(c.closed).toBe(true)
  })
})

describe('interés', () => {
  test('dos clientes se ven, y dejan de verse por radio con margen', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 10)
    h.run(100)
    expect(a.all('EntityEnter').find((e) => e.id === b.player.id)?.name).toBe('Beto')
    expect(b.last('Snapshot').players.map((p) => p.id)).toEqual([a.player.id])
    b.input(Button.Aim)
    b.place(FLAT.x + 260, FLAT.z)
    h.run(100)
    expect(a.last('Snapshot').players.length).toBe(1)
    b.place(FLAT.x + 280, FLAT.z)
    h.run(100)
    expect(a.last('EntityLeave').id).toBe(b.player.id)
    expect(a.last('Snapshot').players.length).toBe(0)
    a.clear()
    b.place(FLAT.x + 265, FLAT.z)
    h.run(200)
    expect(a.all('EntityEnter').length).toBe(0)
    b.place(FLAT.x + 250, FLAT.z)
    h.run(100)
    expect(a.all('EntityEnter').length).toBe(1)
  })

  test('un mundo virgen no manda ni piezas ni recursos, salvo lo de los sitios', () => {
    const h = new Harness()
    const c = h.hello('Ana', 1)
    h.run(3000)
    for (const type of ['ResourceState', 'EntityEnter'] as const) expect(c.all(type).length).toBe(0)
    expect(c.all('BuildAdd').flatMap((m) => m.pieces).every((p) => PIECES[p.piece].group === 'world')).toBe(true)
    expect(c.bytes).toBeLessThan(5000)
  })

  test('actualiza piezas y recursos al entrar a otra zona aunque el servidor saltee pasos', () => {
    const h = new Harness({ maxPlayers: 2 })
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2)
    a.place(600, 600)
    b.place(-600, 600)
    h.run(500)

    // Pieza construida y recurso talado en otra zona (fuera del radio de ambos jugadores).
    const destX = -600
    const destZ = -600
    const { core } = h.game
    core.terrain.want(destX, destZ)
    while (core.terrain.pending > 0) core.terrain.pump(1000)
    const destY = core.terrain.ground(destX, destZ) ?? 0
    const piece = core.addPiece({
      id: core.newId(), piece: PieceKind.Foundation, tier: Tier.Wood,
      pos: { x: destX, y: destY, z: destZ }, yaw: 0, hp: 250, owner: 0, state: 0,
    })
    const resourceId = 123_456
    restoreResource(core, {
      resourceId, kind: PropKind.PineA, x: destX + 5, z: destZ,
      remaining: 0, respawnAt: core.worldMs + 600_000,
    })

    // Alineamos `time` a fase (tick + a.id) % 8 === 0: cada salto de 8 pasos ejecuta +1..+5 y saltea +6, +7, +0.
    // Con el número de paso de `core.time`, ni `a` ni `b` (a.id + 1) recibían turno jamás.
    while ((Math.round(core.time / TICK) + a.player.id) % SCENERY_EVERY !== 0) h.run(TICK)

    a.clear()
    b.clear()
    a.place(destX, destZ)
    b.place(destX + 4, destZ)

    for (let burst = 0; burst < 6; burst++) {
      h.now += TICK * SCENERY_EVERY
      h.game.step(h.now)
    }

    expect(h.game.stats().skipped).toBeGreaterThan(0)
    for (const client of [a, b]) {
      const addedIds = client.all('BuildAdd').flatMap((m) => m.pieces.map((p) => p.id))
      const resources = client.all('ResourceState').flatMap((m) => m.resources)
      expect(addedIds).toContain(piece.id)
      expect(resources).toContainEqual({ resourceId, hp: 0 })
    }
  })

  test('si la conexión está tapada en su turno de escenario, recibe piezas y recursos al destaparse', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    a.place(600, 600)
    h.run(500)

    const destX = -600
    const destZ = -600
    const { core } = h.game
    core.terrain.want(destX, destZ)
    while (core.terrain.pending > 0) core.terrain.pump(1000)
    const destY = core.terrain.ground(destX, destZ) ?? 0
    const piece = core.addPiece({
      id: core.newId(), piece: PieceKind.Foundation, tier: Tier.Wood,
      pos: { x: destX, y: destY, z: destZ }, yaw: 0, hp: 250, owner: 0, state: 0,
    })
    const resourceId = 123_457
    restoreResource(core, {
      resourceId, kind: PropKind.PineA, x: destX + 5, z: destZ,
      remaining: 0, respawnAt: core.worldMs + 600_000,
    })

    // Alineamos para que el próximo paso sea exactamente el turno de escenario de Ana.
    while ((Math.round(core.time / TICK) + a.player.id + 1) % SCENERY_EVERY !== 0) h.run(TICK)

    a.clear()
    a.place(destX, destZ)

    // En cada ciclo la conexión se tapa justo en el paso que le toca y se destapa en el resto.
    for (let step = 0; step < 4 * SCENERY_EVERY; step++) {
      a.buffered = step % SCENERY_EVERY === 0 ? 100_000 : 0
      h.run(TICK)
      if (step === 0) {
        expect(a.all('BuildAdd').length).toBe(0)
        expect(a.all('ResourceState').length).toBe(0)
      }
      if (step === 1) {
        expect(a.all('BuildAdd').flatMap((m) => m.pieces.map((p) => p.id))).toContain(piece.id)
        expect(a.all('ResourceState').flatMap((m) => m.resources)).toContainEqual({ resourceId, hp: 0 })
      }
    }
    expect(a.closed).toBe(false)
  })
})

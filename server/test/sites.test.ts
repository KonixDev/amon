import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WORLDGEN_VERSION } from '@amon/shared/config'
import { PIECES, SCRAP_CRATE_REFILL_MS, countItem, createInventory, isEmpty } from '@amon/shared/game'
import { ANY_SLOT, ActionCode, EntityKind, ItemId, PieceKind, Side, Tier, UseAction } from '@amon/shared/protocol'
import { PropKind, createWorld, sitesOf } from '@amon/shared/worldgen'
import { GameServer } from '../src/game/server.ts'
import { identityOf } from '../src/game/identity.ts'
import { restoreResource } from '../src/game/resources.ts'
import { Store } from '../src/store.ts'
import type { SavedPiece } from '../src/store.ts'
import { FLAT, Harness, SEED, SIZE, TICK, token } from './harness.ts'

const PARAMS = { seed: SEED, size: SIZE }
const worldPieces = (game: GameServer): SavedPiece[] => [...game.core.pieces.values()].filter((p) => PIECES[p.piece].group === 'world')
const RECYCLED = ['MeatPlant', 'Quarry', 'RadarBase']

describe('sitios', () => {
  test('en cada sitio, tres cajas y su reciclador: en seco, a nivel, sin pisar nada y siempre en el mismo lugar', () => {
    for (const seed of [1, 7, 99, 2024, 31337]) {
      const world = createWorld({ seed, size: 2048 })
      const create = (): GameServer => new GameServer(
        { name: '', maxPlayers: 5, password: '', pvp: true, gatherRate: 1, dayLength: 60, kit: 'normal', admins: [] },
        { world, store: null, now: 0, random: () => 0.5 },
      )
      const game = create()
      const { terrain } = game.core
      const placed = worldPieces(game)
      for (const site of sitesOf(world)) {
        const here = placed.filter(({ pos }) => Math.hypot(pos.x - site.x, pos.z - site.z) < site.radius)
        expect(here.filter((p) => p.piece === PieceKind.ScrapCrate).length).toBe(3)
        expect(here.filter((p) => p.piece === PieceKind.Recycler).length).toBe(RECYCLED.includes(site.kind) ? 1 : 0)
      }
      for (const { id, piece, pos, items } of placed) {
        const { hx, hz } = PIECES[piece]
        expect(Math.abs(terrain.ground(pos.x, pos.z)! - pos.y)).toBeLessThan(0.3)
        const water = terrain.water(pos.x, pos.z)
        expect(water === null || water < pos.y).toBe(true)
        terrain.forEachCollider(pos.x - 4, pos.z - 4, pos.x + 4, pos.z + 4, (c) => {
          const size = c.kind === 'cylinder' ? c.radius : c.kind === 'box' && c.id !== id ? Math.hypot(c.hx, c.hz) : -10
          expect(Math.hypot(c.x - pos.x, c.z - pos.z)).toBeGreaterThan(size + Math.hypot(hx, hz))
        })
        expect(isEmpty(items!)).toBe(piece === PieceKind.Recycler)
      }
      expect(worldPieces(create()).map((p) => [p.pos, p.yaw])).toEqual(placed.map((p) => [p.pos, p.yaw]))
    }
  })

  test('la caja se vacía, no acepta nada y vuelve a los 10 minutos, sin nadie cerca; un reinicio no la adelanta', () => {
    const store = new Store(null, PARAMS)
    let h = new Harness({}, store)
    const all = worldPieces(h.game).length
    const crate = [...h.game.core.crates][0]
    const c = h.join('Ana', 1)
    c.place(crate.pos.x + 1.5, crate.pos.z)
    h.run(TICK)
    expect(c.use(crate, UseAction.Open)).toBe(ActionCode.Ok)
    expect(countItem(crate.items!, ItemId.Scrap)).toBe(30)
    c.say('Transfer', { fromSide: Side.Own, from: 8, toSide: Side.Container, to: 3, count: 1 })
    c.say('Transfer', { fromSide: Side.Container, from: 0, toSide: Side.Own, to: ANY_SLOT, count: 30 })
    h.run(TICK)
    expect(c.codes().slice(-2)).toEqual([ActionCode.Invalid, ActionCode.Ok])
    expect(c.use(crate, UseAction.PickUp)).toBe(ActionCode.Invalid)
    h.game.shutdown()

    h = new Harness({}, store)
    const again = h.game.core.pieces.get(crate.id)!
    expect(worldPieces(h.game).length).toBe(all)
    expect(isEmpty(again.items!)).toBe(true)
    // Diez minutos sin correr cada paso: alcanza con mover la hora del mundo.
    h.game.core.worldMs += SCRAP_CRATE_REFILL_MS - 3000
    h.run(1500)
    expect(isEmpty(again.items!)).toBe(true)
    const near = h.join('Beto', 2)
    near.place(again.pos.x + 15, again.pos.z)
    h.run(5000)
    expect(isEmpty(again.items!)).toBe(true)
    near.place(again.pos.x + 25, again.pos.z)
    h.run(1100)
    expect(countItem(again.items!, ItemId.Scrap)).toBe(30)
    store.close()
  })

  test('una caja del mundo no impide que vuelva a crecer lo de alrededor; algo construido, sí', () => {
    const h = new Harness()
    const { core } = h.game
    const { pos } = [...core.crates][0]
    const stump = (resourceId: number, x: number): void => {
      restoreResource(core, { resourceId, kind: PropKind.PineA, x, z: pos.z, remaining: 0, respawnAt: core.worldMs })
    }
    stump(1, pos.x + 6)
    h.run(1100)
    expect(core.resources.size).toBe(0)
    core.addPiece({ id: core.newId(), piece: PieceKind.SmallBox, tier: Tier.Wood, pos: { ...pos, x: pos.x + 3 }, yaw: 0, hp: 150, owner: 1, state: 0 })
    stump(1, pos.x + 6)
    h.run(1100)
    expect(core.resources.size).toBe(1)
  })
})

test('una partida de la etapa 1 abre, conserva todo y suma lo nuevo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'amon-v1-'))
  try {
    // La base tal como la dejaba la versión anterior: esquema 1, sin las columnas nuevas.
    const db = new Database(join(dir, 'world.sqlite'), { create: true })
    db.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value REAL NOT NULL) WITHOUT ROWID;
      CREATE TABLE players (id INTEGER PRIMARY KEY, identity TEXT NOT NULL UNIQUE, name TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
        z REAL NOT NULL, yaw REAL NOT NULL, hp INTEGER NOT NULL, dead INTEGER NOT NULL, selected INTEGER NOT NULL, inventory TEXT NOT NULL);
      CREATE TABLE pieces (id INTEGER PRIMARY KEY, piece INTEGER NOT NULL, tier INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
        z REAL NOT NULL, yaw REAL NOT NULL, hp INTEGER NOT NULL, owner INTEGER NOT NULL);
      CREATE TABLE bags (id INTEGER PRIMARY KEY, name TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
        expires_at REAL NOT NULL, inventory TEXT NOT NULL);
      CREATE TABLE resources (id INTEGER PRIMARY KEY, kind INTEGER NOT NULL, x REAL NOT NULL, z REAL NOT NULL, remaining INTEGER NOT NULL,
        respawn_at REAL NOT NULL);
      CREATE TABLE bans (identity TEXT PRIMARY KEY, name TEXT NOT NULL) WITHOUT ROWID;
      PRAGMA user_version = 1`)
    for (const [key, value] of Object.entries({ seed: SEED, size: SIZE, worldgen: WORLDGEN_VERSION, nextId: 50, worldMs: 900_000, dayTime: 0.3 })) {
      db.run('INSERT INTO meta VALUES (?, ?)', [key, value])
    }
    db.run('INSERT INTO players VALUES (1, ?, ?, ?, 20, ?, 0.5, 77, 0, 2, ?)', [identityOf(token(1)), 'Ana', FLAT.x, FLAT.z, '[[0,1,1,0],[4,5,1,9],[9,9,640,0]]'])
    db.run('INSERT INTO pieces VALUES (10, 1, 1, ?, ?, ?, 0, 250, 1), (11, 2, 1, ?, ?, ?, 0, 120, 1)',
      [FLAT.x, FLAT.y, FLAT.z, FLAT.x, FLAT.y + 0.3, FLAT.z - 1.5])
    db.run('INSERT INTO bags VALUES (12, ?, ?, ?, ?, 2000000, ?)', ['Beto', FLAT.x + 5, FLAT.y, FLAT.z, '[[29,13,8,0]]'])
    db.run('INSERT INTO resources VALUES (2048, 0, 10, 20, 35, 1500000)')
    db.run('INSERT INTO bans VALUES (?, ?)', [identityOf(token(9)), 'Malo'])
    db.close()

    const store = new Store(dir, PARAMS)
    const h = new Harness({}, store)
    const { core } = h.game
    expect(core.worldMs).toBe(900_000)
    expect(h.built.map(({ id, piece, tier, hp, owner, state, items }) => ({ id, piece, tier, hp, owner, state, items }))).toEqual([
      { id: 10, piece: PieceKind.Foundation, tier: Tier.Wood, hp: 250, owner: 1, state: 0, items: null },
      { id: 11, piece: PieceKind.Wall, tier: Tier.Wood, hp: 120, owner: 1, state: 0, items: null },
    ])
    expect([...core.entities.values()]).toMatchObject([{ kind: EntityKind.Bag, id: 12, name: 'Beto', expiresAt: 2_000_000 }])
    expect(core.resources.get(2048)).toMatchObject({ remaining: 35, respawnAt: 1_500_000 })
    const ana = h.hello('Ana', 1)
    expect(ana.player).toMatchObject({ id: 1, hp: 77, learned: [] })
    const wanted = createInventory().slice()
    wanted[0] = { item: ItemId.Rock, count: 1, extra: 0 }
    wanted[4] = { item: ItemId.Pistol9mm, count: 1, extra: 9 }
    wanted[9] = { item: ItemId.Wood, count: 640, extra: 0 }
    expect(ana.player.inventory).toEqual(wanted)
    expect(h.hello('Malo', 9).closed).toBe(true)
    // Los sitios se suman a la partida vieja con números que nadie usaba.
    expect(worldPieces(h.game).length).toBe(21)
    expect(worldPieces(h.game).every((p) => p.id >= 50)).toBe(true)
    h.game.shutdown()
    store.close()
    const reopened = new Store(dir, PARAMS)
    expect(reopened.loadPieces().length).toBe(23)
    reopened.close()
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

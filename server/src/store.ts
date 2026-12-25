/**
 * Guardado en SQLite (WAL). Un solo proceso por base, una transacción por guardado y migraciones
 * numeradas por `PRAGMA user_version`: se agregan al final y nunca se editan.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { WORLDGEN_VERSION } from '@amon/shared/config'
import { ITEMS, PIECES, createContainer, createInventory, recipeOf } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { INVENTORY_SLOTS, ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { PropKind } from '@amon/shared/worldgen'

export interface SavedPlayer {
  id: number
  /** SHA-256 del token, en hexadecimal. El token no se guarda nunca. */
  identity: string
  name: string
  x: number
  y: number
  z: number
  yaw: number
  hp: number
  dead: boolean
  selected: number
  inventory: Inventory
  /** Lo que aprendió a fabricar. */
  blueprints?: readonly ItemId[]
}

/** Lo que solo tienen algunas piezas. Va como JSON: sumar un campo no pide otra migración. */
export interface PieceExtra {
  /** Máquina encendida: hora del mundo en que se prendió y cuánto de eso ya se procesó. */
  litAt?: number
  ranMs?: number
  /** Caja de chatarra vacía: hora del mundo en que se vuelve a llenar. */
  refillAt?: number
  /** Pieza del mundo: qué lugar ocupa (ver `sites.ts`). */
  spot?: number
  /** Último daño por combate o explosivo (hora del mundo): frena reparación y mejora 30 s. */
  damagedAt?: number
  /** Armario: ids de jugadores autorizados. */
  authorized?: number[]
  /** Armario: próxima hora del mundo en la que cobra mantenimiento. */
  upkeepAt?: number
  /** Armario: fracciones pendientes de cobro por objeto. */
  owed?: Partial<Record<ItemId, number>>
  /** Armario: materiales que faltaron en el último cobro. */
  unpaid?: ItemId[]
  /** Cerradura con código: 4 cifras (nunca viaja ni sale en registros). */
  code?: string
  /** Cerradura: ids de jugadores recordados. */
  remembered?: number[]
  /** Bolsa de dormir: hora del mundo en que vuelve a estar disponible. */
  readyAt?: number
  /** Explosivo: hora del mundo en que explota y pieza a la que quedó pegado (0 = terreno). */
  detonateAt?: number
  attachedTo?: number
  /** Desgaste: última hora del mundo contabilizada y daño fraccional acumulado. */
  decayAt?: number
  decay?: number
}

/** Una pieza con lo que el servidor sabe de ella y nunca viaja en `BuildAdd`. */
export interface SavedPiece extends BuildPiece {
  /** Hora del mundo en que se puso. */
  placedAt: number
  /** Lo que tiene adentro; `null` si no es un contenedor. */
  items: Inventory | null
  extra: PieceExtra
}

export interface SavedBag {
  id: number
  name: string
  x: number
  y: number
  z: number
  /** Hora del mundo (`worldMs`) en que desaparece. */
  expiresAt: number
  inventory: Inventory
}

export interface SavedResource {
  resourceId: number
  kind: PropKind
  x: number
  z: number
  remaining: number
  /** Hora del mundo en que vuelve a estar entero. */
  respawnAt: number
}

export interface SavedWorld {
  nextId: number
  /** Milisegundos que el mundo lleva andando, sumando todas las sesiones. */
  worldMs: number
  dayTime: number
}

export interface Changes {
  world: SavedWorld
  players: SavedPlayer[]
  pieces: SavedPiece[]
  removedPieces: number[]
  bags: SavedBag[]
  removedBags: number[]
  resources: SavedResource[]
  removedResources: number[]
}

/** El problema es de la configuración o del archivo: se le muestra a la persona, sin traza. */
export class StoreError extends Error {}

const WORLD_PIECES = Object.values(PieceKind).filter((piece) => PIECES[piece].group === 'world')

const MIGRATIONS: readonly string[] = [
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value REAL NOT NULL) WITHOUT ROWID;
   CREATE TABLE players (
     id INTEGER PRIMARY KEY, identity TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
     x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, yaw REAL NOT NULL,
     hp INTEGER NOT NULL, dead INTEGER NOT NULL, selected INTEGER NOT NULL, inventory TEXT NOT NULL
   );
   CREATE TABLE pieces (
     id INTEGER PRIMARY KEY, piece INTEGER NOT NULL, tier INTEGER NOT NULL,
     x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, yaw REAL NOT NULL, hp INTEGER NOT NULL, owner INTEGER NOT NULL
   );
   CREATE TABLE bags (
     id INTEGER PRIMARY KEY, name TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
     expires_at REAL NOT NULL, inventory TEXT NOT NULL
   );
   CREATE TABLE resources (
     id INTEGER PRIMARY KEY, kind INTEGER NOT NULL, x REAL NOT NULL, z REAL NOT NULL,
     remaining INTEGER NOT NULL, respawn_at REAL NOT NULL
   );
   CREATE TABLE bans (identity TEXT PRIMARY KEY, name TEXT NOT NULL) WITHOUT ROWID;`,
  `ALTER TABLE pieces ADD COLUMN state INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE pieces ADD COLUMN placed_at REAL NOT NULL DEFAULT 0;
   ALTER TABLE pieces ADD COLUMN items TEXT NOT NULL DEFAULT '[]';
   ALTER TABLE pieces ADD COLUMN extra TEXT NOT NULL DEFAULT '{}';
   ALTER TABLE players ADD COLUMN blueprints TEXT NOT NULL DEFAULT '[]';`,
]

/** Solo las casillas ocupadas: `[casilla, objeto, cantidad, extra]`. */
function packInventory(inventory: Inventory): string {
  const out: number[][] = []
  inventory.forEach((slot, i) => {
    if (slot.item !== ItemId.None) out.push([i, slot.item, slot.count, slot.extra])
  })
  return JSON.stringify(out)
}

/** `empty` es el inventario vacío que se llena: del jugador, de un contenedor o de una bolsa. */
function unpackInventory(text: string, empty: Inventory = createInventory()): Inventory {
  const inventory = empty.slice()
  const items = Object.values(ItemId)
  for (const [slot, id, count, extra] of JSON.parse(text) as number[][]) {
    const item = items.find((known) => known === id)
    // Un objeto que esta versión no conoce se pierde: es mejor que no poder abrir la partida.
    if (item === undefined || !(slot >= 0 && slot < inventory.length)) continue
    if (!(count > 0 && count <= ITEMS[item].maxStack)) continue
    inventory[slot] = { item, count, extra }
  }
  return inventory
}

/** Una bolsa crece lo que haga falta: puede tener más casillas que un jugador. */
function unpackBag(text: string): Inventory {
  const used = (JSON.parse(text) as number[][]).map(([slot]) => slot + 1)
  return unpackInventory(text, createInventory(Math.max(INVENTORY_SLOTS, ...used)))
}

function unpackBlueprints(text: string): ItemId[] {
  const ids = JSON.parse(text) as number[]
  return Object.values(ItemId).filter((item) => ids.includes(item) && recipeOf(item) !== null)
}

type PlayerRow = Omit<SavedPlayer, 'dead' | 'inventory' | 'blueprints'> & { dead: number; inventory: string; blueprints: string }
interface PieceRow {
  id: number; piece: number; tier: number; x: number; y: number; z: number; yaw: number; hp: number; owner: number
  state: number; placed_at: number; items: string; extra: string
}
interface BagRow { id: number; name: string; x: number; y: number; z: number; expires_at: number; inventory: string }
interface ResourceRow { id: number; kind: number; x: number; z: number; remaining: number; respawn_at: number }

export class Store {
  private readonly db: Database
  private readonly dir: string | null

  /** `dir` es la carpeta de la partida; `null` = en memoria (tests). */
  constructor(dir: string | null, params: { seed: number; size: number }) {
    this.dir = dir
    if (dir !== null) mkdirSync(dir, { recursive: true })
    this.db = new Database(dir === null ? ':memory:' : join(dir, 'world.sqlite'), { create: true, strict: true })
    try {
      // Exclusivo antes de WAL: otro servidor con la misma carpeta falla al abrir en vez de pisar la partida.
      this.db.run('PRAGMA locking_mode = EXCLUSIVE')
      this.db.run('PRAGMA journal_mode = WAL')
      // Se escribe cada 30 s: esperar al disco no cuesta nada y un corte de luz no pierde lo ya guardado.
      this.db.run('PRAGMA synchronous = FULL')
      this.migrate()
      this.checkParams(params)
    } catch (error) {
      this.db.close()
      if (error instanceof Error && 'code' in error && String(error.code).startsWith('SQLITE_BUSY')) {
        throw new StoreError(`Otro servidor ya está usando la partida de ${dir}.`)
      }
      throw error
    }
  }

  private migrate(): void {
    const row = this.db.query<{ user_version: number }, []>('PRAGMA user_version').get()
    const version = row?.user_version ?? 0
    if (version > MIGRATIONS.length) {
      throw new StoreError('La partida es de una versión más nueva del servidor. Actualizalo para abrirla.')
    }
    this.db.transaction(() => {
      for (let i = version; i < MIGRATIONS.length; i++) this.db.run(MIGRATIONS[i])
      this.db.run(`PRAGMA user_version = ${MIGRATIONS.length}`)
    }).immediate()
  }

  private checkParams({ seed, size }: { seed: number; size: number }): void {
    const saved = this.meta()
    if (saved.has('seed') && (saved.get('seed') !== seed || saved.get('size') !== size)) {
      throw new StoreError(
        `La partida guardada es de otro mundo: semilla ${saved.get('seed')} y ${saved.get('size')} m, ` +
        `pero la configuración pide semilla ${seed} y ${size} m. ` +
        'Volvé a poner esos valores en server.json o usá otra carpeta con --data.',
      )
    }
    this.db.transaction(() => {
      this.setMeta({ seed, size })
      if (saved.has('worldgen') && saved.get('worldgen') !== WORLDGEN_VERSION) {
        console.warn('Esta versión genera el mundo distinto: los árboles y rocas tocados vuelven a estar enteros.')
        this.db.run('DELETE FROM resources')
        // Las cajas y recicladores del mundo se vuelven a poner donde quedaron los sitios.
        this.db.run(`DELETE FROM pieces WHERE piece IN (${WORLD_PIECES.join()})`)
      }
      this.setMeta({ worldgen: WORLDGEN_VERSION })
    })()
  }

  private meta(): Map<string, number> {
    return new Map(this.db.query<{ key: string; value: number }, []>('SELECT key, value FROM meta').all()
      .map(({ key, value }) => [key, value]))
  }

  private setMeta(values: Readonly<Record<string, number>>): void {
    const put = this.db.query('INSERT OR REPLACE INTO meta VALUES (?, ?)')
    for (const [key, value] of Object.entries(values)) put.run(key, value)
  }

  loadWorld(): SavedWorld | null {
    const meta = this.meta()
    const nextId = meta.get('nextId')
    if (nextId === undefined) return null
    return { nextId, worldMs: meta.get('worldMs') ?? 0, dayTime: meta.get('dayTime') ?? 0 }
  }

  loadPieces(): SavedPiece[] {
    const kinds = Object.values(PieceKind)
    const tiers = Object.values(Tier)
    const out: SavedPiece[] = []
    for (const { x, y, z, placed_at, items, extra, ...row } of this.db.query<PieceRow, []>('SELECT * FROM pieces').all()) {
      const piece = kinds.find((k) => k === row.piece)
      const tier = tiers.find((t) => t === row.tier)
      if (piece === undefined || tier === undefined) continue
      const empty = createContainer(piece)
      out.push({
        ...row, piece, tier, pos: { x, y, z }, placedAt: placed_at, items: empty && unpackInventory(items, empty),
        extra: JSON.parse(extra) as PieceExtra,
      })
    }
    return out
  }

  loadBags(): SavedBag[] {
    return this.db.query<BagRow, []>('SELECT * FROM bags').all()
      .map(({ expires_at, inventory, ...bag }) => ({ ...bag, expiresAt: expires_at, inventory: unpackBag(inventory) }))
  }

  loadResources(): SavedResource[] {
    const kinds = Object.values(PropKind)
    const out: SavedResource[] = []
    for (const { id, respawn_at, ...row } of this.db.query<ResourceRow, []>('SELECT * FROM resources').all()) {
      const kind = kinds.find((k) => k === row.kind)
      if (kind !== undefined) out.push({ ...row, resourceId: id, kind, respawnAt: respawn_at })
    }
    return out
  }

  findPlayer(identity: string): SavedPlayer | null {
    const row = this.db.query<PlayerRow, [string]>('SELECT * FROM players WHERE identity = ?').get(identity)
    return row && { ...row, dead: row.dead !== 0, inventory: unpackInventory(row.inventory), blueprints: unpackBlueprints(row.blueprints) }
  }

  isBanned(identity: string): boolean {
    return this.db.query('SELECT 1 FROM bans WHERE identity = ?').get(identity) !== null
  }

  ban(identity: string, name: string): void {
    this.db.query('INSERT OR REPLACE INTO bans VALUES (?, ?)').run(identity, name)
  }

  /** Todo o nada: si algo falla, la partida queda como estaba. */
  save(changes: Changes): void {
    const player = this.db.query('INSERT OR REPLACE INTO players VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const piece = this.db.query('INSERT OR REPLACE INTO pieces VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const bag = this.db.query('INSERT OR REPLACE INTO bags VALUES (?, ?, ?, ?, ?, ?, ?)')
    const resource = this.db.query('INSERT OR REPLACE INTO resources VALUES (?, ?, ?, ?, ?, ?)')
    const dropPiece = this.db.query('DELETE FROM pieces WHERE id = ?')
    const dropBag = this.db.query('DELETE FROM bags WHERE id = ?')
    const dropResource = this.db.query('DELETE FROM resources WHERE id = ?')
    this.db.transaction(() => {
      this.setMeta({ ...changes.world })
      for (const p of changes.players) {
        player.run(
          p.id, p.identity, p.name, p.x, p.y, p.z, p.yaw, p.hp, p.dead ? 1 : 0, p.selected, packInventory(p.inventory),
          JSON.stringify(p.blueprints ?? []),
        )
      }
      for (const p of changes.pieces) {
        piece.run(
          p.id, p.piece, p.tier, p.pos.x, p.pos.y, p.pos.z, p.yaw, p.hp, p.owner, p.state, p.placedAt,
          packInventory(p.items ?? []), JSON.stringify(p.extra),
        )
      }
      for (const b of changes.bags) bag.run(b.id, b.name, b.x, b.y, b.z, b.expiresAt, packInventory(b.inventory))
      for (const r of changes.resources) resource.run(r.resourceId, r.kind, r.x, r.z, r.remaining, r.respawnAt)
      for (const id of changes.removedPieces) dropPiece.run(id)
      for (const id of changes.removedBags) dropBag.run(id)
      for (const id of changes.removedResources) dropResource.run(id)
    }).immediate()
  }

  /** Copia entera y consistente en `backups/`; deja las `keep` más nuevas. */
  backup(when: Date, keep = 5): string | null {
    if (this.dir === null) return null
    const dir = join(this.dir, 'backups')
    mkdirSync(dir, { recursive: true })
    const stamp = when.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
    const file = join(dir, `world-${stamp}.sqlite`)
    const partial = `${file}.tmp`
    rmSync(partial, { force: true })
    this.db.query('VACUUM INTO ?').run(partial)
    renameSync(partial, file)
    const copies = readdirSync(dir).filter((name) => /^world-\d{8}-\d{6}\.sqlite$/.test(name)).sort()
    for (const name of copies.slice(0, -keep)) rmSync(join(dir, name), { force: true })
    return file
  }

  close(): void {
    this.db.close()
  }
}

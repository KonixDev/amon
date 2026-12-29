/**
 * Guardado de partidas del navegador en IndexedDB (`amon`: almacenes `parties` y `rows`),
 * control de `lease` (una pestaña por partida), cola de reintentos con mezcla por clave,
 * y funciones de exportar, importar y borrar.
 *
 * Sin `crypto.subtle` ni `crypto.randomUUID`: funciona también en `http://192.168.x.x`.
 */
import { TEXTOS } from './textos.ts'

export const DB_NAME = 'amon'
export const DB_VERSION = 1
export const FORMAT_VERSION = 1
export const LEASE_MS = 15_000
export const LEASE_RENEW_MS = 5_000
export const DELETE_MARK = 0xffffffff

const WORLD_SIZES = new Set([2048, 4096, 8192])
export const MAX_IMPORT_BYTES = 64 * 1024 * 1024
const MAX_ROWS_COUNT = 200_000
const MAX_ROW_KEY = 256
const MAX_ROW_VALUE = 1024 * 1024
const ROOM_RE = /^[a-z2-7]{16}$/
const SECRET_RE = /^[0-9a-f]{64}$/
const IDENTITY_ROW_RE = /^(?:player|ban)\/[0-9a-f]{16,64}$/
const NUMERIC_ROW_RE = /^(?:piece|bag|resource|team)\/(0|[1-9][0-9]{0,9})$/

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export type PartyStoreErrorCode = 'leased' | 'lease_lost' | 'newer_format' | 'not_found' | 'invalid_import' | 'io'

export class PartyStoreError extends Error {
  constructor(readonly code: PartyStoreErrorCode, message: string) {
    super(message)
    this.name = 'PartyStoreError'
  }
}

export interface PartyLease {
  id: string
  at: number
}

export interface PartyRecord {
  room: string
  secret: string
  name: string
  seed: number
  size: number
  pvp: boolean
  worldgen: number
  format: number
  created: number
  played: number
  lease: PartyLease | null
}

/** `string` = guardar valor; `null` = borrar fila. */
export type RowDelta = Map<string, string | null>

export interface SaveMeta {
  worldgen?: number
  name?: string
}

/** Operaciones atómicas sobre la base (una transacción real de IndexedDB por método). */
export interface PartyDb {
  listParties(): Promise<PartyRecord[]>
  claimAndLoad(room: string, lease: PartyLease, now: number, leaseMs: number, create?: PartyRecord): Promise<{ party: PartyRecord; rows: Map<string, string> }>
  renewLease(room: string, lease: PartyLease, now: number): Promise<boolean>
  saveBatch(room: string, leaseId: string, now: number, delta: RowDelta, meta?: SaveMeta): Promise<void>
  releaseLease(room: string, leaseId: string, now: number): Promise<void>
  readParty(room: string): Promise<{ party: PartyRecord; rows: Map<string, string> } | null>
  importParty(party: PartyRecord, rows: Map<string, string>, now: number, leaseMs: number): Promise<void>
  deleteParty(room: string, now: number, leaseMs: number): Promise<void>
  close(): void
}

export interface ExportedParty {
  amon: 1
  format: number
  party: Omit<PartyRecord, 'lease' | 'format'>
  rows: Record<string, string>
}

// ───────────────────────────── criptografía pura (sin crypto.subtle) ─────────────────────────────

export function randomHex(bytes: number): string {
  const raw = new Uint8Array(bytes)
  crypto.getRandomValues(raw)
  let out = ''
  for (let i = 0; i < raw.length; i++) out += raw[i]!.toString(16).padStart(2, '0')
  return out
}

const SHA256_K = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n))

/** SHA-256 sin depender de contexto seguro (`crypto.subtle` no existe en `http://192.168.x.x`). */
export function sha256(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const bitLen = data.length * 8
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLen)
  padded.set(data)
  padded[data.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19
  const w = new Uint32Array(64)

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3)
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10)
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (s0 + maj) >>> 0
      h = g; g = f; f = e; e = (d + temp1) >>> 0
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0
  }

  const digest = new Uint8Array(32)
  const out = new DataView(digest.buffer)
  out.setUint32(0, h0, false); out.setUint32(4, h1, false); out.setUint32(8, h2, false); out.setUint32(12, h3, false)
  out.setUint32(16, h4, false); out.setUint32(20, h5, false); out.setUint32(24, h6, false); out.setUint32(28, h7, false)
  return digest
}

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

/** Base32 sin relleno de los primeros 10 bytes de SHA-256 del secreto (32 bytes en hex). */
export function roomOfSecret(secretHex: string): string {
  if (!SECRET_RE.test(secretHex)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  const bytes = new Uint8Array(32)
  for (let i = 0; i < 32; i++) bytes[i] = Number.parseInt(secretHex.slice(i * 2, i * 2 + 2), 16)
  const digest = sha256(bytes)
  let out = ''
  let bits = 0
  let count = 0
  for (let i = 0; i < 10; i++) {
    bits = (bits << 8) | digest[i]!
    count += 8
    while (count >= 5) {
      count -= 5
      out += BASE32[(bits >>> count) & 31]!
    }
  }
  return out
}

// ───────────────────────────── formato binario de filas ─────────────────────────────

/** `[largo u16, clave, largo u32, valor]…` para pasar a `amon_hosting_init`. */
export function encodeRows(rows: ReadonlyMap<string, string>): Uint8Array<ArrayBuffer> {
  const parts: [Uint8Array, Uint8Array][] = []
  let total = 0
  for (const [key, value] of rows) {
    const k = encoder.encode(key)
    const v = encoder.encode(value)
    if (k.length === 0 || k.length > 65_535 || v.length >= DELETE_MARK) continue
    parts.push([k, v])
    total += 2 + k.length + 4 + v.length
  }
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  let at = 0
  for (const [k, v] of parts) {
    view.setUint16(at, k.length, true)
    at += 2
    out.set(k, at)
    at += k.length
    view.setUint32(at, v.length, true)
    at += 4
    out.set(v, at)
    at += v.length
  }
  return out
}

/** Decodifica un paquete `OUT_ROWS` (desde `offset`, por defecto 1 por el byte de tipo). */
export function decodeRowPacket(packet: Uint8Array, offset = 1): RowDelta {
  const delta: RowDelta = new Map()
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength)
  let at = offset
  while (at < packet.byteLength) {
    if (at + 2 > packet.byteLength) throw new PartyStoreError('io', 'paquete de filas truncado')
    const keyLen = view.getUint16(at, true)
    at += 2
    if (keyLen === 0 || at + keyLen + 4 > packet.byteLength) throw new PartyStoreError('io', 'clave de fila truncada')
    const key = decoder.decode(packet.subarray(at, at + keyLen))
    at += keyLen
    const valLen = view.getUint32(at, true)
    at += 4
    if (valLen === DELETE_MARK) {
      delta.set(key, null)
      continue
    }
    if (at + valLen > packet.byteLength) throw new PartyStoreError('io', 'valor de fila truncado')
    const value = decoder.decode(packet.subarray(at, at + valLen))
    at += valLen
    delta.set(key, value)
  }
  return delta
}

function worldgenFromDelta(delta: RowDelta): number | undefined {
  const world = delta.get('world')
  if (typeof world !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(world)
    if (isRecord(parsed) && typeof parsed['worldgen'] === 'number' && Number.isInteger(parsed['worldgen']) && parsed['worldgen'] >= 1) {
      return parsed['worldgen']
    }
  } catch {
    // Se conserva el worldgen anterior.
  }
  return undefined
}

// ───────────────────────────── cola de guardado y lease ─────────────────────────────

export interface PartySaverHooks {
  now?: () => number
  onStatus?: (ok: boolean, detail?: string) => void
  onLeaseLost?: () => void
}

/**
 * Recibe deltas de `hosting.wasm` (al que ya se le contestó `saved(true)`), los escribe en una transacción
 * comprobando el `lease`, y si falla guarda lo pendiente en un mapa clave → valor para juntarlo con la próxima tanda.
 */
export class PartySaver {
  private readonly pending: RowDelta = new Map()
  private readonly now: () => number
  private readonly onStatus: (ok: boolean, detail?: string) => void
  private readonly onLeaseLost: () => void
  private writing: Promise<void> | null = null
  private failed = false
  private lost = false
  private renewTimer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly db: PartyDb,
    readonly room: string,
    readonly lease: PartyLease,
    hooks: PartySaverHooks = {},
  ) {
    this.now = hooks.now ?? (() => Date.now())
    this.onStatus = hooks.onStatus ?? (() => {})
    this.onLeaseLost = hooks.onLeaseLost ?? (() => {})
  }

  get hasPending(): boolean { return this.pending.size > 0 }
  get isLeaseLost(): boolean { return this.lost }

  startLeaseRenewal(intervalMs = LEASE_RENEW_MS): void {
    this.stopLeaseRenewal()
    this.renewTimer = setInterval(() => { void this.renewNow() }, intervalMs)
  }

  stopLeaseRenewal(): void {
    if (this.renewTimer !== null) {
      clearInterval(this.renewTimer)
      this.renewTimer = null
    }
  }

  async renewNow(): Promise<boolean> {
    if (this.lost) return false
    try {
      const ok = await this.db.renewLease(this.room, this.lease, this.now())
      if (!ok) this.markLeaseLost()
      return ok
    } catch (error) {
      if (error instanceof PartyStoreError && error.code === 'lease_lost') this.markLeaseLost()
      return false
    }
  }

  enqueue(delta: RowDelta): void {
    if (this.lost || delta.size === 0) return
    for (const [key, value] of delta) this.pending.set(key, value)
    if (!this.writing) this.writing = this.drain()
  }

  /** Espera lo que está escribiendo y, si quedó algo pendiente, intenta escribirlo una vez ahora. */
  async flushNow(): Promise<boolean> {
    if (this.writing) await this.writing
    if (!this.lost && this.pending.size > 0) {
      this.writing = this.drain()
      await this.writing
    }
    return !this.lost && this.pending.size === 0
  }

  private markLeaseLost(): void {
    if (this.lost) return
    this.lost = true
    this.stopLeaseRenewal()
    this.onLeaseLost()
  }

  private async drain(): Promise<void> {
    try {
      while (!this.lost && this.pending.size > 0) {
        const batch: RowDelta = new Map(this.pending)
        this.pending.clear()
        const worldgen = worldgenFromDelta(batch)
        const meta: SaveMeta | undefined = worldgen !== undefined ? { worldgen } : undefined
        try {
          await this.db.saveBatch(this.room, this.lease.id, this.now(), batch, meta)
          if (this.failed) {
            this.failed = false
            this.onStatus(true)
          }
        } catch (error) {
          if (error instanceof PartyStoreError && error.code === 'lease_lost') {
            this.markLeaseLost()
            return
          }
          // Lo que no se pudo escribir vuelve abajo de lo nuevo que haya llegado mientras tanto.
          for (const [key, value] of batch) {
            if (!this.pending.has(key)) this.pending.set(key, value)
          }
          const detail = error instanceof Error ? error.message : String(error)
          if (!this.failed) {
            this.failed = true
            this.onStatus(false, detail)
          }
          // No reintentar en bucle cerrado: se vuelve a intentar con la próxima tanda o al cerrar.
          return
        }
      }
    } finally {
      this.writing = null
    }
  }
}

// ───────────────────────────── validación de exportación/importación ─────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isUint32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff
}

function isValidRowKey(key: string): boolean {
  if (key.length === 0 || key.length > MAX_ROW_KEY) return false
  if (key === 'world' || key === 'trade' || key === 'events') return true
  if (IDENTITY_ROW_RE.test(key)) return true
  const num = NUMERIC_ROW_RE.exec(key)
  if (!num) return false
  const id = Number(num[1])
  return Number.isSafeInteger(id) && id >= 0 && id <= 0xffffffff
}

/** Valida un archivo importado entero ANTES de tocar la base. */
export function validateImport(raw: string | Uint8Array): { party: PartyRecord; rows: Map<string, string> } {
  const text = typeof raw === 'string'
    ? (raw.length > MAX_IMPORT_BYTES ? (() => { throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport) })() : raw)
    : (() => {
        if (raw.byteLength > MAX_IMPORT_BYTES) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
        try {
          return decoder.decode(raw)
        } catch {
          throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
        }
      })()

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  }
  if (!isRecord(parsed) || parsed['amon'] !== 1) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)

  const format = parsed['format']
  if (typeof format !== 'number' || !Number.isInteger(format) || format < 1) {
    throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  }
  if (format > FORMAT_VERSION) throw new PartyStoreError('newer_format', TEXTOS.partyNewer)

  const rawParty = parsed['party']
  if (!isRecord(rawParty)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  const room = rawParty['room']
  const secret = rawParty['secret']
  const name = rawParty['name']
  const seed = rawParty['seed']
  const size = rawParty['size']
  const pvp = rawParty['pvp']
  const worldgen = rawParty['worldgen']
  const created = rawParty['created']
  const played = rawParty['played']

  if (typeof room !== 'string' || !ROOM_RE.test(room)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  if (typeof secret !== 'string' || !SECRET_RE.test(secret)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  if (roomOfSecret(secret) !== room) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 64) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  if (!isUint32(seed)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  if (typeof size !== 'number' || !WORLD_SIZES.has(size)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  if (typeof pvp !== 'boolean') throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  if (typeof worldgen !== 'number' || !Number.isInteger(worldgen) || worldgen < 1 || worldgen > 65_535) {
    throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  }
  if (typeof created !== 'number' || !Number.isFinite(created) || created < 0) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  if (typeof played !== 'number' || !Number.isFinite(played) || played < 0) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)

  const rawRows = parsed['rows']
  if (!isRecord(rawRows)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
  const keys = Object.keys(rawRows)
  if (keys.length > MAX_ROWS_COUNT) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)

  const rows = new Map<string, string>()
  let totalValueChars = 0
  for (const key of keys) {
    if (!isValidRowKey(key)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
    const value = rawRows[key]
    if (typeof value !== 'string' || value.length > MAX_ROW_VALUE) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
    totalValueChars += value.length
    if (totalValueChars > MAX_IMPORT_BYTES) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
    if (key === 'events' && value === '') {
      rows.set(key, value)
      continue
    }
    let decoded: unknown
    try {
      decoded = JSON.parse(value)
    } catch {
      throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
    }
    if (key === 'world') {
      if (!isRecord(decoded)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
      if (decoded['format'] !== undefined) {
        const wf = decoded['format']
        if (typeof wf !== 'number' || !Number.isInteger(wf) || wf < 1) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
        if (wf > FORMAT_VERSION) throw new PartyStoreError('newer_format', TEXTOS.partyNewer)
      }
      if (decoded['seed'] !== undefined && decoded['seed'] !== seed) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
      if (decoded['size'] !== undefined && decoded['size'] !== size) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
      if (!isUint32(decoded['nextId'])) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
      if (typeof decoded['worldMs'] !== 'number' || !Number.isFinite(decoded['worldMs']) || decoded['worldMs'] < 0) {
        throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
      }
      if (typeof decoded['dayTime'] !== 'number' || !Number.isFinite(decoded['dayTime'])) {
        throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
      }
    } else if (key === 'trade') {
      if (!Array.isArray(decoded)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
    } else if (key !== 'events') {
      if (!isRecord(decoded)) throw new PartyStoreError('invalid_import', TEXTOS.partyInvalidImport)
    }
    rows.set(key, value)
  }

  return {
    party: { room, secret, name, seed, size, pvp, worldgen, format, created, played, lease: null },
    rows,
  }
}

export async function listParties(db: PartyDb): Promise<PartyRecord[]> {
  const all = await db.listParties()
  return all.sort((a, b) => b.played - a.played)
}

export async function exportParty(db: PartyDb, room: string): Promise<string> {
  const found = await db.readParty(room)
  if (!found) throw new PartyStoreError('not_found', TEXTOS.partyNotFound)
  if (found.party.format > FORMAT_VERSION) throw new PartyStoreError('newer_format', TEXTOS.partyNewer)
  const rows: Record<string, string> = {}
  for (const key of [...found.rows.keys()].sort()) rows[key] = found.rows.get(key)!
  const payload: ExportedParty = {
    amon: 1,
    format: found.party.format,
    party: {
      room: found.party.room,
      secret: found.party.secret,
      name: found.party.name,
      seed: found.party.seed,
      size: found.party.size,
      pvp: found.party.pvp,
      worldgen: found.party.worldgen,
      created: found.party.created,
      played: found.party.played,
    },
    rows,
  }
  return JSON.stringify(payload)
}

export async function importParty(db: PartyDb, raw: string | Uint8Array, now = Date.now()): Promise<PartyRecord> {
  const { party, rows } = validateImport(raw)
  await db.importParty(party, rows, now, LEASE_MS)
  return party
}

export async function deleteParty(db: PartyDb, room: string, now = Date.now()): Promise<void> {
  await db.deleteParty(room, now, LEASE_MS)
}

// ───────────────────────────── IndexedDB real ─────────────────────────────

function isLeasedByOther(lease: PartyLease | null, ownId: string | null, now: number, leaseMs: number): boolean {
  return lease !== null && lease.id !== ownId && now - lease.at < leaseMs
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => { resolve(request.result) }
    request.onerror = () => { reject(request.error ?? new Error('error de IndexedDB')) }
  })
}

function idbDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => { resolve() }
    tx.onerror = () => { reject(tx.error ?? new Error('falló la transacción de IndexedDB')) }
    tx.onabort = () => { reject(tx.error ?? new Error('transacción abortada')) }
  })
}

function roomRange(room: string): IDBKeyRange {
  return IDBKeyRange.bound([room], [room, []], true, true)
}

function readAllRowsInTx(store: IDBObjectStore, room: string): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    const out = new Map<string, string>()
    const cursorReq = store.openCursor(roomRange(room))
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result
      if (!cursor) {
        resolve(out)
        return
      }
      const key = cursor.key
      if (Array.isArray(key) && typeof key[1] === 'string' && typeof cursor.value === 'string') {
        out.set(key[1], cursor.value)
      }
      cursor.continue()
    }
    cursorReq.onerror = () => { reject(cursorReq.error ?? new Error('no se pudieron leer las filas')) }
  })
}

export class IndexedPartyDb implements PartyDb {
  constructor(private readonly db: IDBDatabase) {}

  async listParties(): Promise<PartyRecord[]> {
    const tx = this.db.transaction(['parties'], 'readonly')
    const all = await idbRequest(tx.objectStore('parties').getAll() as IDBRequest<PartyRecord[]>)
    await idbDone(tx)
    return all
  }

  async claimAndLoad(room: string, lease: PartyLease, now: number, leaseMs: number, create?: PartyRecord): Promise<{ party: PartyRecord; rows: Map<string, string> }> {
    const tx = this.db.transaction(['parties', 'rows'], 'readwrite')
    const parties = tx.objectStore('parties')
    const rowStore = tx.objectStore('rows')
    let aborted: PartyStoreError | null = null
    let result: { party: PartyRecord; rows: Map<string, string> } | null = null

    const existing = await idbRequest(parties.get(room) as IDBRequest<PartyRecord | undefined>)
    if (!existing) {
      if (!create) {
        aborted = new PartyStoreError('not_found', TEXTOS.partyNotFound)
        tx.abort()
      } else {
        const party: PartyRecord = { ...create, room, lease: { ...lease }, played: now }
        parties.put(party)
        result = { party, rows: new Map() }
      }
    } else if (existing.format > FORMAT_VERSION) {
      aborted = new PartyStoreError('newer_format', TEXTOS.partyNewer)
      tx.abort()
    } else if (isLeasedByOther(existing.lease, lease.id, now, leaseMs)) {
      aborted = new PartyStoreError('leased', TEXTOS.partyLeased)
      tx.abort()
    } else {
      const party: PartyRecord = { ...existing, lease: { ...lease }, played: now }
      parties.put(party)
      const rows = await readAllRowsInTx(rowStore, room)
      result = { party, rows }
    }

    try {
      await idbDone(tx)
    } catch (error) {
      if (aborted) throw aborted
      throw error
    }
    if (!result) throw aborted ?? new PartyStoreError('io', TEXTOS.partyOpenFailed)
    return result
  }

  async renewLease(room: string, lease: PartyLease, now: number): Promise<boolean> {
    const tx = this.db.transaction(['parties'], 'readwrite')
    const parties = tx.objectStore('parties')
    const existing = await idbRequest(parties.get(room) as IDBRequest<PartyRecord | undefined>)
    if (!existing || existing.lease?.id !== lease.id) {
      await idbDone(tx)
      return false
    }
    parties.put({ ...existing, lease: { id: lease.id, at: now }, played: now })
    await idbDone(tx)
    return true
  }

  async saveBatch(room: string, leaseId: string, now: number, delta: RowDelta, meta?: SaveMeta): Promise<void> {
    const tx = this.db.transaction(['parties', 'rows'], 'readwrite')
    const parties = tx.objectStore('parties')
    const rowStore = tx.objectStore('rows')
    let aborted: PartyStoreError | null = null

    const existing = await idbRequest(parties.get(room) as IDBRequest<PartyRecord | undefined>)
    if (!existing) {
      aborted = new PartyStoreError('not_found', TEXTOS.partyNotFound)
      tx.abort()
    } else if (existing.format > FORMAT_VERSION) {
      aborted = new PartyStoreError('newer_format', TEXTOS.partyNewer)
      tx.abort()
    } else if (existing.lease?.id !== leaseId) {
      aborted = new PartyStoreError('lease_lost', TEXTOS.partyLeaseLost)
      tx.abort()
    } else {
      const updated: PartyRecord = {
        ...existing,
        lease: { id: leaseId, at: now },
        played: now,
        ...(meta?.worldgen !== undefined ? { worldgen: meta.worldgen } : {}),
        ...(meta?.name !== undefined ? { name: meta.name } : {}),
      }
      parties.put(updated)
      for (const [key, value] of delta) {
        if (value === null) rowStore.delete([room, key])
        else rowStore.put(value, [room, key])
      }
    }

    try {
      await idbDone(tx)
    } catch (error) {
      if (aborted) throw aborted
      throw new PartyStoreError('io', error instanceof Error ? error.message : String(error))
    }
  }

  async releaseLease(room: string, leaseId: string, now: number): Promise<void> {
    const tx = this.db.transaction(['parties'], 'readwrite')
    const parties = tx.objectStore('parties')
    const existing = await idbRequest(parties.get(room) as IDBRequest<PartyRecord | undefined>)
    if (existing && existing.lease?.id === leaseId) {
      parties.put({ ...existing, lease: null, played: now })
    }
    await idbDone(tx)
  }

  async readParty(room: string): Promise<{ party: PartyRecord; rows: Map<string, string> } | null> {
    const tx = this.db.transaction(['parties', 'rows'], 'readonly')
    const existing = await idbRequest(tx.objectStore('parties').get(room) as IDBRequest<PartyRecord | undefined>)
    if (!existing) {
      await idbDone(tx)
      return null
    }
    const rows = await readAllRowsInTx(tx.objectStore('rows'), room)
    await idbDone(tx)
    return { party: existing, rows }
  }

  async importParty(party: PartyRecord, rows: Map<string, string>, now: number, leaseMs: number): Promise<void> {
    const tx = this.db.transaction(['parties', 'rows'], 'readwrite')
    const parties = tx.objectStore('parties')
    const rowStore = tx.objectStore('rows')
    let aborted: PartyStoreError | null = null

    const existing = await idbRequest(parties.get(party.room) as IDBRequest<PartyRecord | undefined>)
    if (existing && isLeasedByOther(existing.lease, null, now, leaseMs)) {
      aborted = new PartyStoreError('leased', TEXTOS.partyLeased)
      tx.abort()
    } else {
      rowStore.delete(roomRange(party.room))
      parties.put({ ...party, lease: null })
      for (const [key, value] of rows) rowStore.put(value, [party.room, key])
    }

    try {
      await idbDone(tx)
    } catch (error) {
      if (aborted) throw aborted
      throw new PartyStoreError('io', error instanceof Error ? error.message : String(error))
    }
  }

  async deleteParty(room: string, now: number, leaseMs: number): Promise<void> {
    const tx = this.db.transaction(['parties', 'rows'], 'readwrite')
    const parties = tx.objectStore('parties')
    const rowStore = tx.objectStore('rows')
    let aborted: PartyStoreError | null = null

    const existing = await idbRequest(parties.get(room) as IDBRequest<PartyRecord | undefined>)
    if (existing && isLeasedByOther(existing.lease, null, now, leaseMs)) {
      aborted = new PartyStoreError('leased', TEXTOS.partyLeased)
      tx.abort()
    } else {
      parties.delete(room)
      rowStore.delete(roomRange(room))
    }

    try {
      await idbDone(tx)
    } catch (error) {
      if (aborted) throw aborted
      throw new PartyStoreError('io', error instanceof Error ? error.message : String(error))
    }
  }

  close(): void { this.db.close() }
}

export function openPartyDb(name = DB_NAME): Promise<PartyDb> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('parties')) db.createObjectStore('parties', { keyPath: 'room' })
      if (!db.objectStoreNames.contains('rows')) db.createObjectStore('rows')
    }
    req.onsuccess = () => { resolve(new IndexedPartyDb(req.result)) }
    req.onerror = () => { reject(req.error ?? new PartyStoreError('io', TEXTOS.partyOpenFailed)) }
  })
}

// ───────────────────────────── base de mentira (para pruebas) ─────────────────────────────

export class MemoryPartyDb implements PartyDb {
  readonly parties = new Map<string, PartyRecord>()
  readonly rows = new Map<string, Map<string, string>>()
  /** Si está puesto, la próxima llamada a `saveBatch` falla con este error (o lo llama para decidir). */
  failSave: ((room: string, delta: RowDelta) => Error | null) | null = null
  saveCalls = 0
  closed = false

  private cloneParty(p: PartyRecord): PartyRecord {
    return { ...p, lease: p.lease ? { ...p.lease } : null }
  }

  async listParties(): Promise<PartyRecord[]> {
    return [...this.parties.values()].map((p) => this.cloneParty(p))
  }

  async claimAndLoad(room: string, lease: PartyLease, now: number, leaseMs: number, create?: PartyRecord): Promise<{ party: PartyRecord; rows: Map<string, string> }> {
    const existing = this.parties.get(room)
    if (!existing) {
      if (!create) throw new PartyStoreError('not_found', TEXTOS.partyNotFound)
      const party: PartyRecord = { ...this.cloneParty(create), room, lease: { ...lease }, played: now }
      this.parties.set(room, party)
      this.rows.set(room, new Map())
      return { party: this.cloneParty(party), rows: new Map() }
    }
    if (existing.format > FORMAT_VERSION) throw new PartyStoreError('newer_format', TEXTOS.partyNewer)
    if (isLeasedByOther(existing.lease, lease.id, now, leaseMs)) throw new PartyStoreError('leased', TEXTOS.partyLeased)
    const party: PartyRecord = { ...this.cloneParty(existing), lease: { ...lease }, played: now }
    this.parties.set(room, party)
    return { party: this.cloneParty(party), rows: new Map(this.rows.get(room) ?? []) }
  }

  async renewLease(room: string, lease: PartyLease, now: number): Promise<boolean> {
    const existing = this.parties.get(room)
    if (!existing || existing.lease?.id !== lease.id) return false
    this.parties.set(room, { ...this.cloneParty(existing), lease: { id: lease.id, at: now }, played: now })
    return true
  }

  async saveBatch(room: string, leaseId: string, now: number, delta: RowDelta, meta?: SaveMeta): Promise<void> {
    this.saveCalls++
    const existing = this.parties.get(room)
    if (!existing) throw new PartyStoreError('not_found', TEXTOS.partyNotFound)
    if (existing.format > FORMAT_VERSION) throw new PartyStoreError('newer_format', TEXTOS.partyNewer)
    if (existing.lease?.id !== leaseId) throw new PartyStoreError('lease_lost', TEXTOS.partyLeaseLost)
    const injected = this.failSave?.(room, delta)
    if (injected) throw injected

    // Todo o nada: copia primero, aplica después.
    const nextRows = new Map(this.rows.get(room) ?? [])
    for (const [key, value] of delta) {
      if (value === null) nextRows.delete(key)
      else nextRows.set(key, value)
    }
    this.rows.set(room, nextRows)
    this.parties.set(room, {
      ...this.cloneParty(existing),
      lease: { id: leaseId, at: now },
      played: now,
      ...(meta?.worldgen !== undefined ? { worldgen: meta.worldgen } : {}),
      ...(meta?.name !== undefined ? { name: meta.name } : {}),
    })
  }

  async releaseLease(room: string, leaseId: string, now: number): Promise<void> {
    const existing = this.parties.get(room)
    if (existing && existing.lease?.id === leaseId) {
      this.parties.set(room, { ...this.cloneParty(existing), lease: null, played: now })
    }
  }

  async readParty(room: string): Promise<{ party: PartyRecord; rows: Map<string, string> } | null> {
    const existing = this.parties.get(room)
    if (!existing) return null
    return { party: this.cloneParty(existing), rows: new Map(this.rows.get(room) ?? []) }
  }

  async importParty(party: PartyRecord, rows: Map<string, string>, now: number, leaseMs: number): Promise<void> {
    const existing = this.parties.get(party.room)
    if (existing && isLeasedByOther(existing.lease, null, now, leaseMs)) {
      throw new PartyStoreError('leased', TEXTOS.partyLeased)
    }
    this.parties.set(party.room, { ...this.cloneParty(party), lease: null })
    this.rows.set(party.room, new Map(rows))
  }

  async deleteParty(room: string, now: number, leaseMs: number): Promise<void> {
    const existing = this.parties.get(room)
    if (existing && isLeasedByOther(existing.lease, null, now, leaseMs)) {
      throw new PartyStoreError('leased', TEXTOS.partyLeased)
    }
    this.parties.delete(room)
    this.rows.delete(room)
  }

  close(): void { this.closed = true }
}

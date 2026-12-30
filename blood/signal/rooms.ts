/**
 * Núcleo del servicio de presentación de salas WebRTC: solo pasa señas entre anfitrión y amigos.
 * No depende de Bun, Node ni Cloudflare (`crypto.subtle` tampoco se usa).
 */

export const SIGNAL_VERSION = 1
export const DEFAULT_ICE: readonly string[] = [
  'stun:stun.cloudflare.com:3478',
  'stun:stun.l.google.com:19302',
]

export const MAX_GUEST_BYTES = 16_384
export const MAX_GUEST_MESSAGES = 64
export const GUEST_TIMEOUT_MS = 60_000
export const IDLE_TIMEOUT_MS = 15_000
export const MAX_WAITING_GUESTS = 16
export const MAX_JOINS_PER_SEC = 5
export const MAX_HOST_MESSAGE_BYTES = 16_384
export const MAX_PUBLIC_ROOMS = 150
export const PUBLIC_TTL_MS = 40_000
export const PUBLIC_HEARTBEAT_MS = 12_000
export const MAX_PUBLIC_TEXT = 24
export const MAX_PUBLIC_PLAYERS = 8

const ROOM_RE = /^[a-z2-7]{16}$/
const SECRET_RE = /^[0-9a-f]{64}$/
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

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

/** SHA-256 puro para ambientes sin `crypto.subtle`. */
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

export function isValidRoom(name: string): boolean { return ROOM_RE.test(name) }
export function isValidSecret(secret: string): boolean { return SECRET_RE.test(secret) }

/** Base32 sin relleno de los primeros 10 bytes de SHA-256 del secreto (32 bytes en hex). `null` si el secreto es inválido. */
export function roomOfSecret(secretHex: string): string | null {
  if (!SECRET_RE.test(secretHex)) return null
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

export interface SignalInfo {
  signal: 1
  page: string | null
  ice: string[]
}

export function signalInfo(page: string | null = null, ice: readonly string[] = DEFAULT_ICE): SignalInfo {
  return { signal: SIGNAL_VERSION, page: page && page.length > 0 ? page : null, ice: [...ice] }
}

export interface Line {
  send(text: string): void
  close(code?: number, reason?: string): void
}

export type ConnectionState =
  | { kind: 'idle'; at: number }
  | { kind: 'host' }
  | { kind: 'guest'; id: number; joinedAt: number; bytes: number; messages: number }

export interface RoomMeta {
  last: number
  joinTimes: number[]
}

export interface RestoreEntry {
  line: Line
  state: ConnectionState
}

export interface PublicRoomListing {
  id: string
  name: string
  owner: string
  size: 2048 | 4096
  pvp: boolean
  players: number
  max: number
}

export type PublicFields = Omit<PublicRoomListing, 'id'>

export interface PublicListResponse {
  signal: 1
  rooms: PublicRoomListing[]
}

export type PublicResult = { ok: true } | { ok: false; code: 'full' | 'invalid' }

/** Quien junta las salas publicadas por los anfitriones (el proceso en Bun o el DO del directorio en Cloudflare). */
export interface PublicSink {
  publish(id: string, fields: PublicFields, at: number): PublicResult | Promise<PublicResult>
  remove(id: string): void | Promise<void>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Texto corto de afuera: sin caracteres de control, espacios colapsados y hasta `max` caracteres. `null` si no sirve. */
export function cleanPublicText(raw: unknown, max: number = MAX_PUBLIC_TEXT): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()
  if (clean.length === 0) return null
  const points = Array.from(clean)
  return points.length > max ? points.slice(0, max).join('') : clean
}

/** Valida y sanea los campos de una sala pública. Lo que sobra (como el secreto) se ignora. */
export function validatePublicFields(raw: unknown): PublicFields | null {
  if (!isRecord(raw)) return null
  const name = cleanPublicText(raw['name'])
  const owner = cleanPublicText(raw['owner'])
  if (name === null || owner === null) return null
  const size = raw['size']
  if (size !== 2048 && size !== 4096) return null
  const pvp = raw['pvp']
  if (typeof pvp !== 'boolean') return null
  const max = raw['max']
  const players = raw['players']
  if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > MAX_PUBLIC_PLAYERS) return null
  if (typeof players !== 'number' || !Number.isInteger(players) || players < 1 || players > max) return null
  return { name, owner, size, pvp, players, max }
}

interface StoredPublic {
  listing: PublicRoomListing
  expiresAt: number
}

/** Directorio en memoria: salas públicas con vencimiento y tope. Nunca guarda ni muestra el secreto. */
export class PublicDirectory implements PublicSink {
  private readonly entries = new Map<string, StoredPublic>()

  constructor(private readonly now: () => number = () => Date.now()) {}

  get size(): number { return this.entries.size }

  publish(id: string, fields: PublicFields, at: number = this.now()): PublicResult {
    if (!isValidRoom(id)) return { ok: false, code: 'invalid' }
    const clean = validatePublicFields(fields)
    if (clean === null) return { ok: false, code: 'invalid' }
    this.sweep(at)
    if (!this.entries.has(id) && this.entries.size >= MAX_PUBLIC_ROOMS) return { ok: false, code: 'full' }
    this.entries.set(id, { listing: { id, ...clean }, expiresAt: at + PUBLIC_TTL_MS })
    return { ok: true }
  }

  remove(id: string): void {
    this.entries.delete(id)
  }

  sweep(at: number = this.now()): void {
    for (const [id, stored] of this.entries) {
      if (stored.expiresAt <= at) this.entries.delete(id)
    }
  }

  /** Las vigentes, con más jugadores primero y luego por código de sala. Copias nuevas: no se toca lo guardado. */
  list(at: number = this.now()): PublicRoomListing[] {
    this.sweep(at)
    return [...this.entries.values()]
      .map((stored) => stored.listing)
      .sort((a, b) => b.players - a.players || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((room) => ({ ...room }))
  }

  has(id: string, at: number = this.now()): boolean {
    this.sweep(at)
    return this.entries.has(id)
  }
}

export function publicInfo(directory: PublicDirectory, at: number = Date.now()): PublicListResponse {
  return { signal: SIGNAL_VERSION, rooms: directory.list(at) }
}

interface Guest {
  id: number
  line: Line
  bytes: number
  messages: number
  joinedAt: number
}

interface Room {
  host: Line | null
  guests: Map<number, Guest>
  guestByLine: Map<Line, Guest>
  last: number
  joinTimes: number[]
  published: boolean
  publicSeq: number
}

const encoder = new TextEncoder()

function isPositiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 0x7fffffff
}

function safeSend(line: Line, payload: object): void {
  try {
    line.send(JSON.stringify(payload))
  } catch {
    // El enchufe ya cerró del otro lado.
  }
}

function safeClose(line: Line, code?: number, reason?: string): void {
  try {
    line.close(code, reason)
  } catch {
    // Ya estaba cerrado.
  }
}

export class Rooms {
  private readonly rooms = new Map<string, Room>()
  private readonly idle = new Map<Line, { room: string; at: number }>()

  constructor(
    private readonly now: () => number = () => Date.now(),
    private readonly publicSink?: PublicSink,
  ) {}

  get roomCount(): number { return this.rooms.size }

  get idleCount(): number { return this.idle.size }

  guestCount(name: string): number { return this.rooms.get(name)?.guests.size ?? 0 }

  hasHost(name: string): boolean { return this.rooms.get(name)?.host !== null && this.rooms.has(name) }

  connectionState(name: string, line: Line): ConnectionState | null {
    const idle = this.idle.get(line)
    if (idle && idle.room === name) return { kind: 'idle', at: idle.at }
    const room = this.rooms.get(name)
    if (!room) return null
    if (room.host === line) return { kind: 'host' }
    const guest = room.guestByLine.get(line)
    if (guest) {
      return {
        kind: 'guest',
        id: guest.id,
        joinedAt: guest.joinedAt,
        bytes: guest.bytes,
        messages: guest.messages,
      }
    }
    return null
  }

  roomMeta(name: string): RoomMeta | undefined {
    const room = this.rooms.get(name)
    if (!room) return undefined
    return { last: room.last, joinTimes: [...room.joinTimes] }
  }

  nextDeadline(name: string, now: number = this.now()): number | null {
    let earliest: number | null = null
    for (const info of this.idle.values()) {
      if (info.room !== name) continue
      const due = info.at + IDLE_TIMEOUT_MS
      if (earliest === null || due < earliest) earliest = due
    }
    const room = this.rooms.get(name)
    if (room) {
      for (const guest of room.guests.values()) {
        const due = guest.joinedAt + GUEST_TIMEOUT_MS
        if (earliest === null || due < earliest) earliest = due
      }
    }
    if (earliest === null) return null
    return earliest < now ? now : earliest
  }

  restore(name: string, entries: readonly RestoreEntry[], meta?: RoomMeta): void {
    if (!isValidRoom(name)) return
    this.rooms.delete(name)
    for (const [line, info] of [...this.idle]) {
      if (info.room === name) this.idle.delete(line)
    }

    let last = 0
    if (meta && typeof meta.last === 'number' && Number.isInteger(meta.last) && meta.last >= 0 && meta.last <= 0x7fffffff) {
      last = meta.last
    }
    const cutoff = this.now() - 1000
    const joinTimes: number[] = []
    if (meta && Array.isArray(meta.joinTimes)) {
      for (const ts of meta.joinTimes) {
        if (typeof ts === 'number' && Number.isFinite(ts) && ts > cutoff) joinTimes.push(ts)
      }
      joinTimes.sort((a, b) => a - b)
      if (joinTimes.length > MAX_JOINS_PER_SEC) {
        joinTimes.splice(0, joinTimes.length - MAX_JOINS_PER_SEC)
      }
    }

    let host: Line | null = null
    const guests = new Map<number, Guest>()
    const guestByLine = new Map<Line, Guest>()
    const seen = new Set<Line>()

    for (const entry of entries) {
      if (!entry || !entry.line || !entry.state || seen.has(entry.line)) continue
      const { line, state } = entry
      if (state.kind === 'idle') {
        if (typeof state.at !== 'number' || !Number.isFinite(state.at)) continue
        seen.add(line)
        this.idle.set(line, { room: name, at: state.at })
      } else if (state.kind === 'host') {
        if (host !== null) continue
        seen.add(line)
        host = line
      } else if (state.kind === 'guest') {
        if (
          !isPositiveId(state.id) ||
          guests.has(state.id) ||
          typeof state.joinedAt !== 'number' ||
          !Number.isFinite(state.joinedAt) ||
          typeof state.bytes !== 'number' ||
          !Number.isInteger(state.bytes) ||
          state.bytes < 0 ||
          state.bytes > MAX_GUEST_BYTES ||
          typeof state.messages !== 'number' ||
          !Number.isInteger(state.messages) ||
          state.messages < 0 ||
          state.messages > MAX_GUEST_MESSAGES
        ) {
          continue
        }
        seen.add(line)
        const guest: Guest = {
          id: state.id,
          line,
          bytes: state.bytes,
          messages: state.messages,
          joinedAt: state.joinedAt,
        }
        guests.set(state.id, guest)
        guestByLine.set(line, guest)
        if (state.id > last) last = state.id
      }
    }

    if (host !== null || guests.size > 0) {
      this.rooms.set(name, {
        host,
        guests,
        guestByLine,
        last,
        joinTimes,
        published: false,
        publicSeq: 0,
      })
    }
  }

  /** Registra un socket recién abierto antes de mandar `host` o `join`, para cerrarlo si queda ocioso. */
  opened(name: string, line: Line): void {
    if (!isValidRoom(name)) {
      safeClose(line, 1008, 'room')
      return
    }
    this.idle.set(line, { room: name, at: this.now() })
  }

  heard(name: string, line: Line, text: string): void {
    if (!isValidRoom(name)) {
      this.idle.delete(line)
      safeClose(line, 1008, 'room')
      return
    }
    this.idle.delete(line)
    const now = this.now()
    const room = this.rooms.get(name)
    const guest = room?.guestByLine.get(line)

    if (text.length === 0 || text.length > MAX_HOST_MESSAGE_BYTES) {
      this.rejectLine(name, line, guest)
      return
    }
    const size = encoder.encode(text).byteLength
    if (size === 0 || size > MAX_HOST_MESSAGE_BYTES) {
      this.rejectLine(name, line, guest)
      return
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      this.rejectLine(name, line, guest)
      return
    }
    if (!isRecord(parsed) || typeof parsed['t'] !== 'string') {
      this.rejectLine(name, line, guest)
      return
    }

    const kind = parsed['t']
    if (kind === 'host') {
      this.onHost(name, line, guest, parsed['secret'])
    } else if (kind === 'to') {
      this.onTo(name, room, line, guest, parsed['id'], parsed['data'])
    } else if (kind === 'drop') {
      this.onDrop(name, room, line, guest, parsed['id'])
    } else if (kind === 'join') {
      this.onJoin(name, line, guest, size, now)
    } else if (kind === 'data') {
      this.onGuestData(name, room, line, guest, parsed['data'], size, now)
    } else if (kind === 'public') {
      this.onPublic(name, line, guest, parsed, now)
    } else if (kind === 'unpublic') {
      this.onUnpublic(name, line, guest, parsed)
    } else {
      this.rejectLine(name, line, guest)
    }
  }

  left(name: string, line: Line): void {
    this.idle.delete(line)
    const room = this.rooms.get(name)
    if (!room) return
    if (room.host === line) {
      this.clearPublic(name, room)
      room.host = null
      const pending = [...room.guests.values()]
      room.guests.clear()
      room.guestByLine.clear()
      for (const guest of pending) safeClose(guest.line)
      this.rooms.delete(name)
      return
    }
    const guest = room.guestByLine.get(line)
    if (!guest) return
    room.guestByLine.delete(line)
    room.guests.delete(guest.id)
    if (room.host) safeSend(room.host, { t: 'gone', id: guest.id })
  }

  sweep(at: number = this.now()): void {
    for (const [line, info] of [...this.idle]) {
      if (at - info.at >= IDLE_TIMEOUT_MS) {
        this.idle.delete(line)
        safeClose(line, 1000, 'timeout')
      }
    }
    for (const [name, room] of this.rooms) {
      this.sweepRoom(room, at)
      if (!room.host && room.guests.size === 0) {
        this.clearPublic(name, room)
        this.rooms.delete(name)
      }
    }
  }

  private rejectLine(name: string, line: Line, guest: Guest | undefined, reason = 'bad-message'): void {
    this.idle.delete(line)
    if (guest) {
      this.removeGuest(name, guest, true)
      safeClose(line, 1008, reason)
      return
    }
    const room = this.rooms.get(name)
    if (room?.host === line) {
      this.left(name, line)
    }
    safeClose(line, 1008, reason)
  }

  private removeGuest(name: string, guest: Guest, notifyHost: boolean): void {
    const room = this.rooms.get(name)
    if (!room) return
    if (!room.guests.delete(guest.id)) return
    room.guestByLine.delete(guest.line)
    if (notifyHost && room.host) safeSend(room.host, { t: 'gone', id: guest.id })
  }

  private sweepRoom(room: Room, now: number): void {
    const cutoff = now - 1000
    while (room.joinTimes.length > 0 && room.joinTimes[0]! <= cutoff) room.joinTimes.shift()
    for (const guest of [...room.guests.values()]) {
      if (now - guest.joinedAt >= GUEST_TIMEOUT_MS) {
        room.guests.delete(guest.id)
        room.guestByLine.delete(guest.line)
        safeClose(guest.line, 1000, 'timeout')
        if (room.host) safeSend(room.host, { t: 'gone', id: guest.id })
      }
    }
  }

  private onHost(name: string, line: Line, guest: Guest | undefined, secret: unknown): void {
    if (guest || typeof secret !== 'string' || roomOfSecret(secret) !== name) {
      this.rejectLine(name, line, guest, 'secret')
      return
    }
    let room = this.rooms.get(name)
    if (!room) {
      room = { host: null, guests: new Map(), guestByLine: new Map(), last: 0, joinTimes: [], published: false, publicSeq: 0 }
      this.rooms.set(name, room)
    }
    if (room.host === line) {
      safeSend(line, { t: 'ready' })
      return
    }
    // Al cambiar de anfitrión, la sala sale de la lista pública hasta que el nuevo la publique.
    this.clearPublic(name, room)
    const previous = room.host
    const oldGuests = [...room.guests.values()]
    room.guests.clear()
    room.guestByLine.clear()
    room.host = line
    if (previous) {
      safeSend(previous, { t: 'taken' })
      safeClose(previous, 1000, 'taken')
    }
    for (const old of oldGuests) safeClose(old.line)
    safeSend(line, { t: 'ready' })
  }

  private onPublic(name: string, line: Line, guest: Guest | undefined, parsed: Record<string, unknown>, now: number): void {
    const room = this.rooms.get(name)
    if (
      guest ||
      !room ||
      room.host !== line ||
      typeof parsed['secret'] !== 'string' ||
      roomOfSecret(parsed['secret']) !== name
    ) {
      this.rejectLine(name, line, guest)
      return
    }
    const fields = validatePublicFields(parsed)
    if (fields === null) {
      this.rejectLine(name, line, guest)
      return
    }
    if (!this.publicSink) {
      room.published = false
      safeSend(line, { t: 'listed', ok: false, on: true, code: 'invalid' })
      return
    }
    const seq = ++room.publicSeq
    // Se marca enseguida para que un corte mientras se publica también avise la baja.
    room.published = true
    const finish = (result: PublicResult): void => {
      if (this.rooms.get(name) !== room || room.host !== line || room.publicSeq !== seq) return
      room.published = result.ok
      if (result.ok) safeSend(line, { t: 'listed', ok: true, on: true })
      else safeSend(line, { t: 'listed', ok: false, on: true, code: result.code })
    }
    try {
      const result = this.publicSink.publish(name, fields, now)
      if (result instanceof Promise) result.then(finish, () => { finish({ ok: false, code: 'invalid' }) })
      else finish(result)
    } catch {
      finish({ ok: false, code: 'invalid' })
    }
  }

  private onUnpublic(name: string, line: Line, guest: Guest | undefined, parsed: Record<string, unknown>): void {
    const room = this.rooms.get(name)
    if (
      guest ||
      !room ||
      room.host !== line ||
      typeof parsed['secret'] !== 'string' ||
      roomOfSecret(parsed['secret']) !== name
    ) {
      this.rejectLine(name, line, guest)
      return
    }
    this.clearPublic(name, room)
    safeSend(line, { t: 'listed', ok: true, on: false })
  }

  private clearPublic(name: string, room: Room): void {
    room.publicSeq++
    room.published = false
    if (!this.publicSink) return
    try {
      const result = this.publicSink.remove(name)
      if (result instanceof Promise) void result.catch(() => {})
    } catch {
      // La lista se limpia sola por vencimiento.
    }
  }

  private onTo(name: string, room: Room | undefined, line: Line, guest: Guest | undefined, id: unknown, data: unknown): void {
    if (guest || !room || room.host !== line || !isPositiveId(id) || !isRecord(data)) {
      this.rejectLine(name, line, guest, 'bad-to')
      return
    }
    const target = room.guests.get(id)
    if (target) safeSend(target.line, { t: 'data', data })
  }

  private onDrop(name: string, room: Room | undefined, line: Line, guest: Guest | undefined, id: unknown): void {
    if (guest || !room || room.host !== line || !isPositiveId(id)) {
      this.rejectLine(name, line, guest, 'bad-drop')
      return
    }
    const target = room.guests.get(id)
    if (!target) return
    room.guests.delete(id)
    room.guestByLine.delete(target.line)
    safeClose(target.line, 1000, 'drop')
  }

  private onJoin(name: string, line: Line, guest: Guest | undefined, size: number, now: number): void {
    const room = this.rooms.get(name)
    if (guest || room?.host === line) {
      this.rejectLine(name, line, guest)
      return
    }
    if (!room?.host) {
      safeSend(line, { t: 'error', code: 'no-room' })
      safeClose(line, 1000, 'no-room')
      return
    }
    this.sweepRoom(room, now)
    if (room.joinTimes.length >= MAX_JOINS_PER_SEC) {
      safeSend(line, { t: 'error', code: 'busy' })
      safeClose(line, 1000, 'busy')
      return
    }
    room.joinTimes.push(now)
    if (room.guests.size >= MAX_WAITING_GUESTS) {
      safeSend(line, { t: 'error', code: 'full' })
      safeClose(line, 1000, 'full')
      return
    }
    const id = ++room.last
    const created: Guest = { id, line, bytes: size, messages: 1, joinedAt: now }
    room.guests.set(id, created)
    room.guestByLine.set(line, created)
  }

  private onGuestData(
    name: string,
    room: Room | undefined,
    line: Line,
    guest: Guest | undefined,
    data: unknown,
    size: number,
    now: number,
  ): void {
    if (!room || !guest || !room.host) {
      this.rejectLine(name, line, guest)
      return
    }
    if (now - guest.joinedAt >= GUEST_TIMEOUT_MS) {
      this.removeGuest(name, guest, true)
      safeClose(line, 1000, 'timeout')
      return
    }
    guest.messages += 1
    guest.bytes += size
    if (guest.messages > MAX_GUEST_MESSAGES || guest.bytes > MAX_GUEST_BYTES || !isRecord(data)) {
      this.removeGuest(name, guest, true)
      safeClose(line, 1008, 'limit')
      return
    }
    safeSend(room.host, { t: 'from', id: guest.id, data })
  }
}

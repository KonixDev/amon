/**
 * Servicio de presentación para Cloudflare Workers: un Durable Object por sala
 * con WebSocket Hibernation API, sobre el mismo núcleo `rooms.ts` que usa `serve.ts`.
 */
import {
  DEFAULT_ICE,
  MAX_GUEST_BYTES,
  MAX_GUEST_MESSAGES,
  PublicDirectory,
  Rooms,
  isValidRoom,
  publicInfo,
  signalInfo,
  validatePublicFields,
} from './rooms.ts'
import type { Line, PublicFields, PublicResult, PublicSink, RestoreEntry, RoomMeta } from './rooms.ts'

/** Declaraciones mínimas del entorno Cloudflare Workers para compilar con `tsc --strict` sin dependencias extra. */
interface CfWebSocket {
  send(message: string): void
  close(code?: number, reason?: string): void
  serializeAttachment(value: unknown): void
  deserializeAttachment(): unknown
}

interface CfWebSocketPair {
  0: CfWebSocket
  1: CfWebSocket
}

declare const WebSocketPair: { new (): CfWebSocketPair }

interface CfResponseInit extends ResponseInit {
  webSocket?: CfWebSocket
}

interface CfDurableObjectStorage {
  getAlarm(): Promise<number | null>
  setAlarm(scheduledTime: number | Date): Promise<void>
  deleteAlarm(): Promise<void>
}

interface CfDurableObjectState {
  acceptWebSocket(ws: CfWebSocket, tags?: string[]): void
  getWebSockets(tag?: string): CfWebSocket[]
  storage: CfDurableObjectStorage
}

interface CfDurableObjectStub {
  fetch(request: Request): Promise<Response>
}

interface CfDurableObjectNamespace {
  idFromName(name: string): unknown
  get(id: unknown): CfDurableObjectStub
}

export interface Env {
  ROOMS: CfDurableObjectNamespace
  /** Directorio global de salas públicas (una sola instancia lógica). */
  PUBLIC?: CfDurableObjectNamespace
  /** URL pública de la página del juego (ej. Cloudflare Pages). Vacío = la misma desde donde se abrió. */
  PAGE?: string
  /** URLs STUN/TURN separadas por coma. Vacío = `DEFAULT_ICE`. */
  ICE?: string
}

type WsAttachment =
  | { room: string; kind: 'idle'; at: number }
  | { room: string; kind: 'host'; last: number; joinTimes: number[] }
  | { room: string; kind: 'guest'; id: number; joinedAt: number; bytes: number; messages: number }

interface ManagedLine {
  readonly ws: CfWebSocket
  readonly room: string
  readonly line: Line
  closed: boolean
}

function iceList(raw: string | undefined): readonly string[] {
  if (!raw) return DEFAULT_ICE
  const list = raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
  return list.length > 0 ? list : DEFAULT_ICE
}

function isValidCloseCode(code: number): boolean {
  return (
    Number.isInteger(code) &&
    code >= 1000 &&
    code <= 4999 &&
    code !== 1004 &&
    code !== 1005 &&
    code !== 1006 &&
    code !== 1015
  )
}

function parseAttachment(raw: unknown): WsAttachment | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const room = rec['room']
  const kind = rec['kind']
  if (typeof room !== 'string' || !isValidRoom(room)) return null
  if (kind === 'idle') {
    const at = rec['at']
    if (typeof at !== 'number' || !Number.isFinite(at)) return null
    return { room, kind: 'idle', at }
  }
  if (kind === 'host') {
    const last = rec['last']
    const rawTimes = rec['joinTimes']
    if (typeof last !== 'number' || !Number.isInteger(last) || last < 0 || last > 0x7fffffff) return null
    const joinTimes: number[] = []
    if (Array.isArray(rawTimes)) {
      for (const item of rawTimes) {
        if (typeof item === 'number' && Number.isFinite(item)) joinTimes.push(item)
      }
    }
    return { room, kind: 'host', last, joinTimes }
  }
  if (kind === 'guest') {
    const id = rec['id']
    const joinedAt = rec['joinedAt']
    const bytes = rec['bytes']
    const messages = rec['messages']
    if (
      typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 0x7fffffff ||
      typeof joinedAt !== 'number' || !Number.isFinite(joinedAt) ||
      typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0 || bytes > MAX_GUEST_BYTES ||
      typeof messages !== 'number' || !Number.isInteger(messages) || messages < 0 || messages > MAX_GUEST_MESSAGES
    ) {
      return null
    }
    return { room, kind: 'guest', id, joinedAt, bytes, messages }
  }
  return null
}

function jsonHeaders(): HeadersInit {
  return {
    'content-type': 'application/json;charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  }
}

function publicOptions(): Response {
  return new Response(null, {
    status: 204,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS' },
  })
}

function publicAnswer(directory: PublicDirectory, request: Request): Response {
  if (request.method === 'OPTIONS') return publicOptions()
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('', { status: 405 })
  const body = JSON.stringify(publicInfo(directory))
  return new Response(request.method === 'HEAD' ? null : body, { headers: jsonHeaders() })
}

/** Un Durable Object global: junta las salas que publican todos los RoomObject. */
export class DirectoryObject {
  private readonly directory = new PublicDirectory()

  constructor(_state?: unknown, _env?: Env) {}

  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/signal/public') return publicAnswer(this.directory, request)
    if (pathname === '/internal/publish') return this.publish(request)
    if (pathname === '/internal/remove') return this.remove(request)
    return new Response('', { status: 404 })
  }

  private async publish(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('', { status: 405 })
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return new Response('', { status: 400 })
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return new Response('', { status: 400 })
    const record = body as Record<string, unknown>
    const id = record['id']
    const at = record['at']
    const fields = validatePublicFields(record['fields'])
    if (typeof id !== 'string' || !isValidRoom(id) || fields === null || typeof at !== 'number' || !Number.isFinite(at)) {
      return new Response('', { status: 400 })
    }
    const result = this.directory.publish(id, fields, at)
    return new Response(JSON.stringify(result), { headers: jsonHeaders() })
  }

  private async remove(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('', { status: 405 })
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return new Response('', { status: 400 })
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return new Response('', { status: 400 })
    const id = (body as Record<string, unknown>)['id']
    if (typeof id !== 'string' || !isValidRoom(id)) return new Response('', { status: 400 })
    this.directory.remove(id)
    return new Response(JSON.stringify({ ok: true }), { headers: jsonHeaders() })
  }
}

/** Un Durable Object por sala con WebSocket Hibernation API: hiberna cuando no hay vencimientos pendientes. */
export class RoomObject {
  private readonly rooms: Rooms
  private readonly lines = new Map<CfWebSocket, ManagedLine>()
  private roomName: string | null = null
  private restored = false
  private queue: Promise<unknown> = Promise.resolve()
  private alarmQueue: Promise<unknown> = Promise.resolve()

  constructor(private readonly state: CfDurableObjectState, private readonly env?: Env) {
    this.rooms = new Rooms(() => Date.now(), this.directorySink())
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn)
    this.queue = next.then(() => {}, () => {})
    return next
  }

  private directorySink(): PublicSink | undefined {
    const namespace = this.env?.PUBLIC
    if (!namespace) return undefined
    const stub = namespace.get(namespace.idFromName('public'))
    return {
      publish: (id: string, fields: PublicFields, at: number): Promise<PublicResult> =>
        this.enqueue(async () => {
          try {
            const response = await stub.fetch(new Request('https://public.internal/internal/publish', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id, fields, at }),
            }))
            if (!response.ok) return { ok: false, code: 'invalid' }
            return await response.json() as PublicResult
          } catch {
            return { ok: false, code: 'invalid' }
          }
        }),
      remove: (id: string): Promise<void> =>
        this.enqueue(async () => {
          try {
            await stub.fetch(new Request('https://public.internal/internal/remove', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id }),
            }))
          } catch {
            // La lista se limpia sola por vencimiento.
          }
        }),
    }
  }

  private safeCloseWs(ws: CfWebSocket, code?: number, reason?: string): void {
    try {
      if (code !== undefined && isValidCloseCode(code)) ws.close(code, reason)
      else ws.close()
    } catch {
      // Ya cerrado.
    }
  }

  private completeCloseHandshake(ws: CfWebSocket, code: number, reason: string): void {
    try {
      if (isValidCloseCode(code)) ws.close(code, reason)
      else ws.close()
    } catch {
      // Ya cerrado.
    }
  }

  private createLine(ws: CfWebSocket, room: string): ManagedLine {
    const managed: ManagedLine = {
      ws,
      room,
      closed: false,
      line: {
        send: (text) => {
          if (managed.closed) return
          ws.send(text)
        },
        close: (code, reason) => {
          if (managed.closed) return
          managed.closed = true
          this.lines.delete(ws)
          try { ws.serializeAttachment(null) } catch { /* ya cerrado */ }
          this.safeCloseWs(ws, code, reason)
        },
      },
    }
    this.lines.set(ws, managed)
    return managed
  }

  private ensureRestored(): void {
    if (this.restored) return
    this.restored = true
    const grouped = new Map<string, { entries: RestoreEntry[]; meta?: RoomMeta }>()
    for (const ws of this.state.getWebSockets()) {
      let raw: unknown
      try {
        raw = ws.deserializeAttachment()
      } catch {
        continue
      }
      const attachment = parseAttachment(raw)
      if (attachment === null) continue
      this.roomName = attachment.room
      const managed = this.createLine(ws, attachment.room)
      let bucket = grouped.get(attachment.room)
      if (!bucket) {
        bucket = { entries: [] }
        grouped.set(attachment.room, bucket)
      }
      if (attachment.kind === 'idle') {
        bucket.entries.push({ line: managed.line, state: { kind: 'idle', at: attachment.at } })
      } else if (attachment.kind === 'host') {
        bucket.entries.push({ line: managed.line, state: { kind: 'host' } })
        bucket.meta = { last: attachment.last, joinTimes: attachment.joinTimes }
      } else {
        bucket.entries.push({
          line: managed.line,
          state: {
            kind: 'guest',
            id: attachment.id,
            joinedAt: attachment.joinedAt,
            bytes: attachment.bytes,
            messages: attachment.messages,
          },
        })
      }
    }
    for (const [room, bucket] of grouped) {
      this.rooms.restore(room, bucket.entries, bucket.meta)
    }
    for (const [ws, managed] of [...this.lines]) {
      if (this.rooms.connectionState(managed.room, managed.line) === null) {
        managed.closed = true
        this.lines.delete(ws)
      }
    }
  }

  private persistAttachments(): void {
    for (const [ws, managed] of [...this.lines]) {
      if (managed.closed) {
        this.lines.delete(ws)
        try { ws.serializeAttachment(null) } catch { /* ya cerrado */ }
        continue
      }
      const state = this.rooms.connectionState(managed.room, managed.line)
      if (state === null) {
        try { ws.serializeAttachment(null) } catch { /* ya cerrado */ }
        continue
      }
      let attachment: WsAttachment
      if (state.kind === 'idle') {
        attachment = { room: managed.room, kind: 'idle', at: state.at }
      } else if (state.kind === 'host') {
        const meta = this.rooms.roomMeta(managed.room)
        attachment = {
          room: managed.room,
          kind: 'host',
          last: meta?.last ?? 0,
          joinTimes: meta?.joinTimes ?? [],
        }
      } else {
        attachment = {
          room: managed.room,
          kind: 'guest',
          id: state.id,
          joinedAt: state.joinedAt,
          bytes: state.bytes,
          messages: state.messages,
        }
      }
      try { ws.serializeAttachment(attachment) } catch { /* ya cerrado */ }
    }
  }

  private computeNextDeadline(): number | null {
    const now = Date.now()
    let earliest: number | null = null
    const rooms = new Set<string>()
    if (this.roomName !== null) rooms.add(this.roomName)
    for (const managed of this.lines.values()) rooms.add(managed.room)
    for (const room of rooms) {
      const due = this.rooms.nextDeadline(room, now)
      if (due !== null && (earliest === null || due < earliest)) earliest = due
    }
    return earliest
  }

  private syncAlarm(): Promise<void> {
    const run = async (): Promise<void> => {
      const current = await this.state.storage.getAlarm()
      const latest = this.computeNextDeadline()
      if (latest === null) {
        if (current !== null) await this.state.storage.deleteAlarm()
        return
      }
      if (current !== latest) {
        await this.state.storage.setAlarm(latest)
      }
    }
    const next = this.alarmQueue.then(run, run)
    this.alarmQueue = next.then(() => {}, () => {})
    return next
  }

  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith('/signal/')) return new Response('', { status: 404 })
    const room = pathname.slice('/signal/'.length)
    if (!isValidRoom(room)) return new Response('', { status: 404 })
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('', { status: 426 })
    }

    this.ensureRestored()
    this.roomName = room

    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    this.state.acceptWebSocket(server)

    const managed = this.createLine(server, room)
    this.rooms.opened(room, managed.line)
    this.persistAttachments()
    await this.syncAlarm()

    const init: CfResponseInit = { status: 101, webSocket: client }
    return new Response(null, init)
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer): Promise<void> {
    this.ensureRestored()
    const managed = this.lines.get(ws)
    if (!managed || managed.closed) return
    if (typeof message !== 'string') {
      managed.closed = true
      this.lines.delete(ws)
      try { ws.serializeAttachment(null) } catch { /* ya cerrado */ }
      this.rooms.left(managed.room, managed.line)
      this.safeCloseWs(ws, 1003, 'text-only')
      this.persistAttachments()
      await this.syncAlarm()
      await this.queue
      return
    }
    this.rooms.heard(managed.room, managed.line, message)
    this.persistAttachments()
    await this.syncAlarm()
    await this.queue
  }

  async webSocketClose(ws: CfWebSocket, code: number, reason: string, _wasClean: boolean): Promise<void> {
    this.ensureRestored()
    const managed = this.lines.get(ws)
    if (!managed || managed.closed) return
    managed.closed = true
    this.lines.delete(ws)
    try { ws.serializeAttachment(null) } catch { /* ya cerrado */ }
    this.rooms.left(managed.room, managed.line)
    this.completeCloseHandshake(ws, code, reason)
    this.persistAttachments()
    await this.syncAlarm()
    await this.queue
  }

  async webSocketError(ws: CfWebSocket, _error: unknown): Promise<void> {
    this.ensureRestored()
    const managed = this.lines.get(ws)
    if (!managed || managed.closed) return
    managed.closed = true
    this.lines.delete(ws)
    try { ws.serializeAttachment(null) } catch { /* ya cerrado */ }
    this.rooms.left(managed.room, managed.line)
    this.safeCloseWs(ws)
    this.persistAttachments()
    await this.syncAlarm()
    await this.queue
  }

  async alarm(): Promise<void> {
    this.ensureRestored()
    this.rooms.sweep()
    this.persistAttachments()
    await this.syncAlarm()
    await this.queue
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)

    if (pathname === '/signal/info') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS' },
        })
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('', { status: 405 })
      }
      const body = JSON.stringify(signalInfo(env.PAGE ?? null, iceList(env.ICE)))
      return new Response(request.method === 'HEAD' ? null : body, {
        headers: {
          'content-type': 'application/json;charset=utf-8',
          'cache-control': 'no-store',
          'access-control-allow-origin': '*',
        },
      })
    }

    if (pathname === '/signal/public') {
      if (!env.PUBLIC) return publicAnswer(new PublicDirectory(), request)
      return env.PUBLIC.get(env.PUBLIC.idFromName('public')).fetch(request)
    }

    if (pathname.startsWith('/signal/')) {
      const room = pathname.slice('/signal/'.length)
      if (!isValidRoom(room)) return new Response('', { status: 404 })
      const id = env.ROOMS.idFromName(room)
      return env.ROOMS.get(id).fetch(request)
    }

    return new Response('', { status: 404 })
  },
}

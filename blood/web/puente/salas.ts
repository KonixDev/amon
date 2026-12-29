/**
 * Partidas sin servidor: la que corre en esta página (un Worker con `hosting.wasm`) y las de otros, por WebRTC.
 * Para el juego las dos son un enchufe más, con los mismos bytes que por WebSocket.
 * El servicio de presentación (`blood/signal/`) solo pasa las señas.
 */
import type { PartyStoreErrorCode } from './guardado.ts'
import type { FromParty, PartyReadyInfo, PartyRules, PartyStats, ToParty } from './partida.ts'

export const SOCKET_FAIL = {
  /** No hay nadie en esa sala. */
  NO_ROOM: 1,
  /** Las dos redes no se pudieron conectar (WebRTC / ICE). */
  NETWORK: 2,
  /** No contesta el servicio de presentación. */
  SIGNAL: 3,
  /** La sala está llena. */
  FULL: 4,
} as const
export type SocketFailReason = (typeof SOCKET_FAIL)[keyof typeof SOCKET_FAIL]

export interface Plug {
  send(data: Uint8Array<ArrayBuffer>): boolean
  close(): void
}

export interface PlugEvents {
  open(): void
  message(data: Uint8Array): void
  failed?(reason: SocketFailReason): void
  closed(): void
}

export const CLOSE_MARK = 0xffffffff
/** Un mensaje grande va en pedazos: el primer byte dice si sigue (1) o si es el último (0). */
export const PIECE = 16_000
/** Tope de mensaje entrante de un amigo (`MAX_MESSAGE_BYTES`). */
export const MAX_IN = 4096
/** Tope de mensaje entrante desde el anfitrión (4 MB). */
export const MAX_FROM_HOST = 4 << 20
/** Topes que en el servidor nativo cuidaba `net.blood`. */
export const MAX_PLAYERS = 8
export const MAX_WAITING = 8
export const MAX_QUEUE = 4 << 20
export const MAX_PUBLIC_ROOMS = 150
export const MAX_PUBLIC_TEXT = 24
export const PUBLIC_HEARTBEAT_MS = 12_000
export const PUBLIC_REFRESH_MS = 10_000
export const PUBLIC_TIMEOUT_MS = 6_000

export const DEFAULT_ICE: readonly string[] = [
  'stun:stun.cloudflare.com:3478',
  'stun:stun.l.google.com:19302',
]

const LOCAL = 1
const MAX_SDP_CHARS = 16_384
const MAX_CANDIDATE_CHARS = 4096
const MAX_FIELD_CHARS = 256
const HANDSHAKE_TIMEOUT_MS = 60_000
const JOIN_TIMEOUT_MS = 25_000
const RECONNECT_BACKOFF_MS = [1000, 2000, 4000, 8000, 10_000] as const
const ROOM_RE = /^[a-z2-7]{16}$/

export function isValidRoomCode(room: string): boolean { return ROOM_RE.test(room) }

/** Parte un mensaje en pedazos con 1 (sigue) o 0 (último) adelante. */
export function splitPieces(data: Uint8Array, pieceSize = PIECE): Uint8Array<ArrayBuffer>[] {
  const chunks: Uint8Array<ArrayBuffer>[] = []
  for (let at = 0; at === 0 || at < data.length; at += pieceSize) {
    const part = data.subarray(at, at + pieceSize)
    const out = new Uint8Array(part.length + 1)
    out[0] = at + pieceSize < data.length ? 1 : 0
    out.set(part, 1)
    chunks.push(out)
  }
  return chunks
}

export function sendPieces(channel: Pick<RTCDataChannel, 'send'>, data: Uint8Array): void {
  for (const chunk of splitPieces(data, PIECE)) channel.send(chunk)
}

/** Junta los pedazos; `null` = el otro lado manda algo que no es del juego; `undefined` = faltan pedazos. */
export class Pieces {
  private parts: Uint8Array[] = []
  private size = 0

  constructor(private readonly max: number) {}

  reset(): void {
    this.parts = []
    this.size = 0
  }

  add(data: unknown): Uint8Array<ArrayBuffer> | null | undefined {
    if (!(data instanceof ArrayBuffer) || data.byteLength < 1) {
      this.reset()
      return null
    }
    const piece = new Uint8Array(data)
    const flag = piece[0]
    if (flag !== 0 && flag !== 1) {
      this.reset()
      return null
    }
    this.size += piece.length - 1
    if (this.size > this.max) {
      this.reset()
      return null
    }
    this.parts.push(piece.subarray(1))
    if (flag === 1) return undefined
    const whole = new Uint8Array(this.size)
    let at = 0
    for (const part of this.parts) {
      whole.set(part, at)
      at += part.length
    }
    this.reset()
    return whole
  }
}

// ───────────────────────────── validación de JSON ajeno ─────────────────────────────

export type Signal = { description: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit }

export type HostSignalMessage =
  | { t: 'ready' }
  | { t: 'taken' }
  | { t: 'gone'; id: number }
  | { t: 'from'; id: number; data: Signal }
  | { t: 'listed'; ok: boolean; on: boolean; code?: 'full' | 'invalid' }

export type GuestSignalMessage =
  | { t: 'data'; data: Signal }
  | { t: 'error'; code: 'no-room' | 'full' | 'busy' }

export interface ParsedSignalInfo {
  signal: 1
  page: string | null
  ice: string[]
}

export interface PublicRoom {
  id: string
  name: string
  owner: string
  size: 2048 | 4096
  pvp: boolean
  players: number
  max: number
}

export function cleanPublicText(raw: unknown, max: number = MAX_PUBLIC_TEXT): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()
  if (clean.length === 0) return null
  const points = Array.from(clean)
  return points.length > max ? points.slice(0, max).join('') : clean
}

function isCleanPublicText(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false
  if (/[\u0000-\u001f\u007f-\u009f]/.test(value) || value.trim() !== value) return false
  return Array.from(value).length <= MAX_PUBLIC_TEXT
}

/** `GET /signal/public` de afuera: se valida entero o se descarta. */
export function parsePublicList(raw: unknown): PublicRoom[] | null {
  if (!isRecord(raw) || raw['signal'] !== 1) return null
  const list = raw['rooms']
  if (!Array.isArray(list) || list.length > MAX_PUBLIC_ROOMS) return null
  const rooms: PublicRoom[] = []
  for (const item of list) {
    if (!isRecord(item)) return null
    const id = item['id']
    if (typeof id !== 'string' || !isValidRoomCode(id)) return null
    const name = item['name']
    const owner = item['owner']
    if (!isCleanPublicText(name) || !isCleanPublicText(owner)) return null
    const size = item['size']
    if (size !== 2048 && size !== 4096) return null
    const pvp = item['pvp']
    if (typeof pvp !== 'boolean') return null
    const max = item['max']
    const players = item['players']
    if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > MAX_PLAYERS) return null
    if (typeof players !== 'number' || !Number.isInteger(players) || players < 1 || players > max) return null
    rooms.push({ id, name, owner, size, pvp, players, max })
  }
  return rooms
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 0x7fffffff
}

export function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 32_768) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function isSdpType(value: unknown): value is RTCSdpType {
  return value === 'offer' || value === 'answer' || value === 'pranswer' || value === 'rollback'
}

export function parseSignal(raw: unknown): Signal | null {
  if (!isRecord(raw)) return null
  if ('description' in raw && raw['description'] !== undefined) {
    const desc = raw['description']
    if (!isRecord(desc)) return null
    const type = desc['type']
    if (!isSdpType(type)) return null
    const sdp = desc['sdp']
    if (sdp !== undefined && (typeof sdp !== 'string' || sdp.length > MAX_SDP_CHARS)) return null
    const clean: RTCSessionDescriptionInit = sdp !== undefined ? { type, sdp } : { type }
    return { description: clean }
  }
  if ('candidate' in raw && raw['candidate'] !== undefined) {
    const cand = raw['candidate']
    if (!isRecord(cand)) return null
    const candidate = cand['candidate']
    if (typeof candidate !== 'string' || candidate.length > MAX_CANDIDATE_CHARS) return null
    const sdpMid = cand['sdpMid']
    if (sdpMid !== undefined && sdpMid !== null && (typeof sdpMid !== 'string' || sdpMid.length > MAX_FIELD_CHARS)) return null
    const sdpMLineIndex = cand['sdpMLineIndex']
    if (
      sdpMLineIndex !== undefined &&
      sdpMLineIndex !== null &&
      (typeof sdpMLineIndex !== 'number' || !Number.isInteger(sdpMLineIndex) || sdpMLineIndex < 0 || sdpMLineIndex > 65_535)
    ) {
      return null
    }
    const usernameFragment = cand['usernameFragment']
    if (
      usernameFragment !== undefined &&
      usernameFragment !== null &&
      (typeof usernameFragment !== 'string' || usernameFragment.length > MAX_FIELD_CHARS)
    ) {
      return null
    }
    const clean: RTCIceCandidateInit = { candidate }
    if (sdpMid !== undefined) clean.sdpMid = sdpMid
    if (sdpMLineIndex !== undefined) clean.sdpMLineIndex = sdpMLineIndex
    if (usernameFragment !== undefined) clean.usernameFragment = usernameFragment
    return { candidate: clean }
  }
  return null
}

export function parseHostSignalMessage(raw: unknown): HostSignalMessage | null {
  const obj = parseJsonObject(raw)
  if (!obj) return null
  const kind = obj['t']
  if (kind === 'ready') return { t: 'ready' }
  if (kind === 'taken') return { t: 'taken' }
  if (kind === 'gone') {
    const id = obj['id']
    return isPositiveInt(id) ? { t: 'gone', id } : null
  }
  if (kind === 'from') {
    const id = obj['id']
    const signal = parseSignal(obj['data'])
    return isPositiveInt(id) && signal ? { t: 'from', id, data: signal } : null
  }
  if (kind === 'listed') {
    const ok = obj['ok']
    const on = obj['on']
    if (typeof ok !== 'boolean' || typeof on !== 'boolean') return null
    const code = obj['code']
    if (code !== undefined && code !== 'full' && code !== 'invalid') return null
    return code !== undefined ? { t: 'listed', ok, on, code } : { t: 'listed', ok, on }
  }
  return null
}

export function parseGuestSignalMessage(raw: unknown): GuestSignalMessage | null {
  const obj = parseJsonObject(raw)
  if (!obj) return null
  const kind = obj['t']
  if (kind === 'data') {
    const signal = parseSignal(obj['data'])
    return signal ? { t: 'data', data: signal } : null
  }
  if (kind === 'error') {
    const code = obj['code']
    if (code === 'no-room' || code === 'full' || code === 'busy') return { t: 'error', code }
    return null
  }
  return null
}

export function parseSignalInfo(raw: unknown): ParsedSignalInfo | null {
  if (!isRecord(raw) || raw['signal'] !== 1) return null
  const page = raw['page']
  if (page !== null && page !== undefined && (typeof page !== 'string' || page.length > 1024)) return null
  const rawIce = raw['ice']
  if (!Array.isArray(rawIce) || rawIce.length > 16) return null
  const ice: string[] = []
  for (const item of rawIce) {
    if (typeof item !== 'string' || item.length === 0 || item.length > 512) return null
    if (!/^(?:stun|stuns|turn|turns):/i.test(item)) return null
    ice.push(item)
  }
  return { signal: 1, page: typeof page === 'string' && page.length > 0 ? page : null, ice: ice.length > 0 ? ice : [...DEFAULT_ICE] }
}

export type LocalScope = '' | 'localhost' | 'lan'

/** URL base limpia para armar `<página>/?sala=<sala>`. */
export function partyPageBase(sigPage: string | null | undefined, pageHref: string): string {
  const raw = (sigPage ?? '').trim()
  if (raw.length > 0) return raw.replace(/\/+$/, '')
  try {
    const parsed = new URL(pageHref)
    const cleanPath = parsed.pathname.replace(/\/(?:index\.html)?$/, '')
    return `${parsed.origin}${cleanPath}`
  } catch {
    return ''
  }
}

/** Si la página del link solo sirve en esta PC (`localhost`) o dentro de la red de la casa (`lan`). */
export function localKindOf(url: string): LocalScope {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  if (host === 'localhost' || host === '::1' || host.endsWith('.localhost') || /^127\./.test(host)) return 'localhost'
  if (host.endsWith('.local') || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return 'lan'
  const m172 = /^172\.(\d+)\./.exec(host)
  if (m172) {
    const second = Number.parseInt(m172[1]!, 10)
    if (second >= 16 && second <= 31) return 'lan'
  }
  if (/^(?:fe[89ab][0-9a-f]:|f[cd][0-9a-f]{2}:)/i.test(host)) return 'lan'
  return ''
}

/** Resuelve las URLs de `/signal/info` y `/signal/<sala>` a partir de `<meta name="amon-signal">`. */
export function signalUrls(metaContent: string | null | undefined, pageHref: string): { info: string; public: string; wsRoom: (room: string) => string } {
  const raw = (metaContent ?? '').trim()
  const base = raw === '' ? new URL('/signal', pageHref) : new URL(raw, pageHref)
  const cleanPath = base.pathname.replace(/\/+$/, '')
  const infoUrl = new URL(base.href)
  infoUrl.pathname = `${cleanPath}/info`
  infoUrl.search = ''
  infoUrl.hash = ''
  const publicUrl = new URL(base.href)
  publicUrl.pathname = `${cleanPath}/public`
  publicUrl.search = ''
  publicUrl.hash = ''
  const wsProto = base.protocol === 'https:' || base.protocol === 'wss:' ? 'wss:' : 'ws:'
  return {
    info: infoUrl.href,
    public: publicUrl.href,
    wsRoom: (room: string) => `${wsProto}//${base.host}${cleanPath}/${room}`,
  }
}

function rtcConfig(ice?: readonly string[]): RTCConfiguration {
  const urls = ice && ice.length > 0 ? [...ice] : [...DEFAULT_ICE]
  return { iceServers: [{ urls }] }
}

// ───────────────────────────── WebRTC Peer ─────────────────────────────

/** Un `RTCPeerConnection` con sus señas en orden y limpieza completa al cerrar. */
class Peer {
  readonly rtc: RTCPeerConnection
  private early: RTCIceCandidateInit[] = []
  private chain = Promise.resolve()
  private closed = false

  constructor(
    ice: readonly string[] | undefined,
    private readonly tell: (signal: Signal) => void,
    private readonly onFailed: () => void,
  ) {
    this.rtc = new RTCPeerConnection(rtcConfig(ice))
    this.rtc.onicecandidate = ({ candidate }) => {
      if (this.closed || !candidate) return
      const json = candidate.toJSON()
      if (typeof json.candidate === 'string') this.tell({ candidate: json })
    }
    this.rtc.onconnectionstatechange = () => {
      if (!this.closed && this.rtc.connectionState === 'failed') this.fail()
    }
    this.rtc.oniceconnectionstatechange = () => {
      if (!this.closed && this.rtc.iceConnectionState === 'failed') this.fail()
    }
  }

  private fail(): void {
    if (this.closed) return
    this.onFailed()
  }

  async offer(): Promise<void> {
    if (this.closed) return
    await this.rtc.setLocalDescription()
    if (this.closed) return
    const local = this.rtc.localDescription
    if (!local) throw new Error('sin descripción local')
    const parsed = parseSignal({ description: local.toJSON() })
    if (!parsed || !('description' in parsed)) throw new Error('descripción local incompleta')
    this.tell(parsed)
  }

  take(signal: Signal): void {
    if (this.closed) return
    this.chain = this.chain.then(() => this.apply(signal)).catch(() => { this.fail() })
  }

  private async apply(signal: Signal): Promise<void> {
    if (this.closed) return
    if ('candidate' in signal) {
      if (this.rtc.remoteDescription) await this.rtc.addIceCandidate(signal.candidate)
      else this.early.push(signal.candidate)
      return
    }
    await this.rtc.setRemoteDescription(signal.description)
    if (this.closed) return
    for (const candidate of this.early.splice(0)) {
      if (this.closed) return
      await this.rtc.addIceCandidate(candidate)
    }
    if (!this.closed && signal.description.type === 'offer') await this.offer()
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.early.length = 0
    this.rtc.onicecandidate = null
    this.rtc.onconnectionstatechange = null
    this.rtc.oniceconnectionstatechange = null
    this.rtc.ondatachannel = null
    try {
      this.rtc.close()
    } catch {
      // Ya cerrado.
    }
  }
}

// ───────────────────────────── sonido de -100 dB ─────────────────────────────

export interface AwakeHandle {
  readonly state: AudioContextState
  resume(): void
  close(): void
}

/**
 * Con la pestaña atrás, Chrome le saca prioridad al proceso entero y la partida se arrastra (medido: pasos de 130 ms).
 * No lo hace con una salida de sonido andando: una señal constante de -100 dB (`1e-5`), que no se oye ni prende el parlante.
 * Debe llamarse dentro de un clic de la persona.
 */
export function stayAwake(): AwakeHandle | null {
  try {
    const context = new AudioContext()
    const source = new ConstantSourceNode(context, { offset: 1e-5 })
    source.connect(context.destination)
    source.start()
    void context.resume().catch(() => {})
    let closed = false
    return {
      get state() { return context.state },
      resume() {
        if (!closed && context.state === 'suspended') void context.resume().catch(() => {})
      },
      close() {
        if (closed) return
        closed = true
        try { source.stop() } catch { /* ya parado */ }
        try { source.disconnect() } catch { /* ya desconectado */ }
        void context.close().catch(() => {})
      },
    }
  } catch {
    return null
  }
}

// ───────────────────────────── Partida (anfitrión) ─────────────────────────────

export type SignalLinkState = 'open' | 'lost' | 'taken'

export interface PartyOptions {
  module: WebAssembly.Module
  rules: PartyRules
  room?: string
  secret?: string
  owner?: Uint8Array<ArrayBuffer>
  worldgen?: number
  /** Nombre visible del anfitrión en la lista pública. */
  ownerName?: string
  /** Arranca publicada en la lista (solo si la página no es local). */
  public?: boolean
  onReady?: (info?: PartyReadyInfo) => void
  onPlayers?: (count: number, max: number) => void
  onSaveStatus?: (ok: boolean, detail?: string) => void
  onLeaseLost?: () => void
  onFailed: (detail: string, code?: PartyStoreErrorCode) => void
}

interface ActivePlug {
  deliver(data: Uint8Array<ArrayBuffer>): void
  end(immediate?: boolean): void
  remote: boolean
  greeted: boolean
}

interface PeerEntry {
  peer: Peer
  connected: boolean
  dropped: boolean
  channel: RTCDataChannel | null
  timer: ReturnType<typeof setTimeout> | null
  endPlug: (() => void) | null
  closingTimer: ReturnType<typeof setTimeout> | null
}

/** La partida que corre en esta página. */
export class Party {
  readonly room: string | null
  readonly maxPlayers: number
  private readonly worker: Worker
  private readonly plugs = new Map<number, ActivePlug>()
  private readonly pendingPeers = new Map<number, PeerEntry>()
  private readonly promotedIds = new Set<number>()
  private readonly activePeers = new Set<PeerEntry>()
  private readonly onReady: ((info?: PartyReadyInfo) => void) | undefined
  private readonly onPlayers: ((count: number, max: number) => void) | undefined
  private readonly onSaveStatus: ((ok: boolean, detail?: string) => void) | undefined
  private readonly onLeaseLost: (() => void) | undefined
  private readonly onFailed: (detail: string, code?: PartyStoreErrorCode) => void
  private last = LOCAL
  private waiting = 0
  private lastReportedPlayers = -1
  private asked: ((stats: PartyStats) => void)[] = []
  private stopWaiters: ((saved: boolean) => void)[] = []
  private stopTimer: ReturnType<typeof setTimeout> | null = null
  private drainTimer: ReturnType<typeof setTimeout> | null = null
  private stopping = false
  private signalSocket: WebSocket | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private signalTaken = false
  private stopped = false
  private signalReady = false
  private publicSecret: string | null = null
  private publicName: string
  private publicSize: number
  private publicPvp: boolean
  private readonly ownerName: string
  private publicOn: boolean
  private publicTimer: ReturnType<typeof setInterval> | null = null
  sentBytes = 0

  constructor(options: PartyOptions) {
    this.room = options.room ?? null
    this.maxPlayers = Math.min(Math.max(1, Math.floor(options.rules.players)), MAX_PLAYERS)
    this.ownerName = options.ownerName ?? options.rules.name ?? 'Partida'
    this.publicName = options.rules.name ?? 'Partida'
    this.publicSize = options.rules.size
    this.publicPvp = options.rules.pvp ?? true
    this.publicOn = options.public === true
    this.onReady = options.onReady
    this.onPlayers = options.onPlayers
    this.onSaveStatus = options.onSaveStatus
    this.onLeaseLost = options.onLeaseLost
    this.onFailed = options.onFailed

    this.worker = new Worker(new URL('partida.js', document.baseURI), { type: 'module' })
    this.worker.onmessage = ({ data }: MessageEvent<FromParty>) => { this.heard(data) }
    this.worker.onerror = (event) => {
      this.close()
      this.onFailed(event.message || 'error en el Worker de la partida')
    }
    const startMsg: ToParty = {
      type: 'start',
      module: options.module,
      rules: { ...options.rules, players: this.maxPlayers },
      ...(options.room !== undefined ? { room: options.room } : {}),
      ...(options.secret !== undefined ? { secret: options.secret } : {}),
      ...(options.owner !== undefined ? { owner: options.owner } : {}),
      ...(options.worldgen !== undefined ? { worldgen: options.worldgen } : {}),
    }
    const transfer = options.owner ? [options.owner.buffer] : []
    this.post(startMsg, transfer)
  }

  get playerCount(): number { return this.plugs.size }
  get waitingCount(): number { return this.waiting }

  private emitPlayers(): void {
    if (this.stopped) return
    let greeted = 0
    for (const plug of this.plugs.values()) if (plug.greeted) greeted++
    if (greeted === this.lastReportedPlayers) return
    this.lastReportedPlayers = greeted
    this.onPlayers?.(greeted, this.maxPlayers)
    this.sendPublicListing()
  }

  private sendSignalFrame(payload: object): void {
    const socket = this.signalSocket
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    try {
      socket.send(JSON.stringify(payload))
    } catch {
      // Se reintenta al reconectar.
    }
  }

  private sendPublicListing(): void {
    if (this.stopped || !this.publicOn || !this.signalReady || this.publicSecret === null) return
    this.sendSignalFrame({
      t: 'public',
      secret: this.publicSecret,
      name: this.publicName,
      owner: this.ownerName || this.publicName,
      size: this.publicSize === 4096 ? 4096 : 2048,
      pvp: this.publicPvp,
      players: Math.max(1, this.greetedCount()),
      max: this.maxPlayers,
    })
  }

  private sendUnpublic(): void {
    if (this.publicSecret === null || !this.signalReady) return
    this.sendSignalFrame({ t: 'unpublic', secret: this.publicSecret })
  }

  private startPublicTimer(): void {
    if (this.publicTimer !== null) return
    this.publicTimer = setInterval(() => { this.sendPublicListing() }, PUBLIC_HEARTBEAT_MS)
  }

  private stopPublicTimer(): void {
    if (this.publicTimer === null) return
    clearInterval(this.publicTimer)
    this.publicTimer = null
  }

  /** Publica o saca la sala de la lista global. Si la presentación está caída, queda pendiente hasta reconectar. */
  setPublic(on: boolean): void {
    if (this.stopped || this.signalTaken) return
    this.publicOn = on
    if (on) {
      if (this.signalReady) {
        this.sendPublicListing()
        this.startPublicTimer()
      }
    } else {
      this.stopPublicTimer()
      this.sendUnpublic()
    }
  }

  private greetedCount(): number {
    let greeted = 0
    for (const plug of this.plugs.values()) if (plug.greeted) greeted++
    return greeted
  }

  private post(message: ToParty, transfer: Transferable[] = []): void {
    if (this.stopped) return
    this.worker.postMessage(message, transfer)
  }

  private heard(message: FromParty): void {
    if (message.type === 'ready') {
      if (message.party) {
        this.publicName = message.party.name
        this.publicSize = message.party.size
        this.publicPvp = message.party.pvp
      }
      this.onReady?.(message.party)
    } else if (message.type === 'failed') {
      this.close()
      this.onFailed(message.detail, message.code)
    } else if (message.type === 'leaseLost') {
      this.close()
      this.onLeaseLost?.()
    } else if (message.type === 'saveStatus') {
      this.onSaveStatus?.(message.ok, message.detail)
    } else if (message.type === 'greeted') {
      const plug = this.plugs.get(message.conn)
      if (plug && plug.remote && !plug.greeted) {
        plug.greeted = true
        this.waiting = Math.max(0, this.waiting - 1)
        this.emitPlayers()
      }
    } else if (message.type === 'stopped') {
      if (this.stopTimer !== null) {
        clearTimeout(this.stopTimer)
        this.stopTimer = null
      }
      if (this.drainTimer !== null) return
      if (this.activePeers.size > 0) {
        this.drainTimer = setTimeout(() => {
          this.drainTimer = null
          this.finishStop(message.saved)
        }, 150)
      } else {
        this.finishStop(message.saved)
      }
    } else if (message.type === 'stats') {
      for (const done of this.asked.splice(0)) done(message.stats)
    } else if (message.type === 'out') {
      this.spread(message.packet)
    }
  }

  private spread(packet: Uint8Array<ArrayBuffer>): void {
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength)
    for (let at = 1; at + 8 <= packet.length;) {
      const conn = view.getUint32(at, true)
      const size = view.getUint32(at + 4, true)
      at += 8
      const plug = this.plugs.get(conn)
      if (size === CLOSE_MARK) {
        plug?.end(false)
        continue
      }
      if (at + size > packet.length) break
      plug?.deliver(packet.subarray(at, at + size))
      at += size
    }
  }

  stats(): Promise<PartyStats> {
    return new Promise((resolve) => {
      this.asked.push(resolve)
      this.post({ type: 'stats' })
    })
  }

  save(): void { this.post({ type: 'save' }) }

  /** Quien juega en esta misma página. */
  join(events: PlugEvents): Plug {
    if (this.stopped) {
      queueMicrotask(() => { events.closed() })
      return { send: () => false, close: () => {} }
    }
    const conn = ++this.last
    let live = true
    const end = (): void => {
      if (!live) return
      live = false
      this.plugs.delete(conn)
      this.emitPlayers()
      this.post({ type: 'close', conn })
      queueMicrotask(() => { events.closed() })
    }
    this.plugs.set(conn, {
      deliver: (data) => { events.message(data) },
      end,
      remote: false,
      greeted: true,
    })
    this.emitPlayers()
    this.post({ type: 'open', conn })
    queueMicrotask(() => { if (live) events.open() })
    return {
      send: (data) => {
        if (!live || this.stopped) return false
        this.post({ type: 'data', conn, data }, [data.buffer])
        return true
      },
      close: () => {
        events = { open() {}, message() {}, closed() {} }
        end()
      },
    }
  }

  /** Un amigo que llegó por WebRTC. */
  private welcome(peerEntry: PeerEntry, channel: RTCDataChannel): void {
    if (this.stopped || this.plugs.size >= this.maxPlayers || this.waiting >= MAX_WAITING) {
      this.dropEntry(peerEntry)
      return
    }
    const conn = ++this.last
    const pieces = new Pieces(MAX_IN)
    let live = true

    const entry: ActivePlug = {
      remote: true,
      greeted: false,
      deliver: (data) => {
        if (!live || channel.readyState !== 'open') return
        if (channel.bufferedAmount + data.length > MAX_QUEUE) {
          end(true)
          return
        }
        this.sentBytes += data.length
        try {
          sendPieces(channel, data)
        } catch {
          end(true)
          return
        }
        if (channel.bufferedAmount > MAX_QUEUE) {
          end(true)
          return
        }
        if (channel.bufferedAmount > 0) this.post({ type: 'backlog', conn, bytes: channel.bufferedAmount })
      },
      end: (immediate = false) => { end(immediate) },
    }

    const end = (immediate = false): void => {
      if (!live) return
      live = false
      peerEntry.endPlug = null
      if (!entry.greeted) {
        entry.greeted = true
        this.waiting = Math.max(0, this.waiting - 1)
      }
      this.plugs.delete(conn)
      this.emitPlayers()
      channel.onmessage = null
      this.post({ type: 'close', conn })
      if (immediate) {
        channel.onclose = null
        this.dropEntry(peerEntry)
      } else {
        // Que salga lo último (el motivo del rechazo) antes de cortar.
        channel.onclose = () => { this.dropEntry(peerEntry) }
        peerEntry.closingTimer = setTimeout(() => {
          peerEntry.closingTimer = null
          this.dropEntry(peerEntry)
        }, 500)
      }
    }

    peerEntry.endPlug = () => { end(true) }
    this.waiting++
    this.plugs.set(conn, entry)
    channel.onclose = () => { end(true) }
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      const whole = pieces.add(data)
      if (whole === null) end(true)
      else if (whole && live) this.post({ type: 'data', conn, data: whole }, [whole.buffer])
    }
    this.post({ type: 'open', conn })
  }

  private dropEntry(entry: PeerEntry, pendingId?: number): void {
    if (entry.dropped) return
    entry.dropped = true
    if (pendingId !== undefined && this.pendingPeers.get(pendingId) === entry) {
      this.pendingPeers.delete(pendingId)
    }
    this.activePeers.delete(entry)
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    if (entry.closingTimer !== null) {
      clearTimeout(entry.closingTimer)
      entry.closingTimer = null
    }
    const endPlug = entry.endPlug
    entry.endPlug = null
    endPlug?.()
    if (entry.channel) {
      entry.channel.onopen = null
      entry.channel.onclose = null
      entry.channel.onmessage = null
      try { entry.channel.close() } catch { /* ya cerrado */ }
    }
    entry.peer.close()
  }

  private dropPendingPeers(): void {
    this.promotedIds.clear()
    for (const [id, entry] of [...this.pendingPeers]) {
      this.dropEntry(entry, id)
    }
  }

  /**
   * Publica la sala en el servicio de presentación y mantiene la conexión viva:
   * si se corta la presentación, reintenta con espera creciente sin frenar ni cortar la partida.
   */
  publish(
    url: string,
    secret: string,
    options: {
      ice?: readonly string[]
      onState?: (state: SignalLinkState) => void
      onPublic?: (on: boolean, ok: boolean, code?: 'full' | 'invalid') => void
    } = {},
  ): void {
    if (this.stopped) return
    this.stopSignal()
    this.publicSecret = secret
    this.signalReady = false
    this.signalTaken = false
    this.reconnectAttempt = 0
    let lastState: SignalLinkState | null = null
    const notify = (state: SignalLinkState): void => {
      if (lastState === state) return
      lastState = state
      options.onState?.(state)
    }

    const sendSignal = (socket: WebSocket, payload: object): void => {
      if (socket.readyState === WebSocket.OPEN) {
        try { socket.send(JSON.stringify(payload)) } catch { /* se reintenta al cerrarse */ }
      }
    }

    const connect = (): void => {
      if (this.stopped || this.signalTaken) return
      let socket: WebSocket
      try {
        socket = new WebSocket(url)
      } catch {
        notify('lost')
        scheduleReconnect()
        return
      }
      this.signalSocket = socket
      const current = (): boolean => this.signalSocket === socket && !this.stopped

      socket.onopen = () => {
        if (!current()) return
        sendSignal(socket, { t: 'host', secret })
      }

      socket.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (!current()) return
        const message = parseHostSignalMessage(data)
        if (!message) return
        if (message.t === 'ready') {
          this.reconnectAttempt = 0
          this.signalReady = true
          notify('open')
          if (this.publicOn) {
            this.sendPublicListing()
            this.startPublicTimer()
          }
          return
        }
        if (message.t === 'listed') {
          if (!message.ok && message.on) {
            this.publicOn = false
            this.stopPublicTimer()
          }
          options.onPublic?.(message.on, message.ok, message.code)
          return
        }
        if (message.t === 'taken') {
          this.signalTaken = true
          this.publicOn = false
          this.stopPublicTimer()
          this.signalReady = false
          this.stopSignal()
          notify('taken')
          options.onPublic?.(false, true)
          return
        }
        if (message.t === 'gone') {
          this.promotedIds.delete(message.id)
          const existing = this.pendingPeers.get(message.id)
          if (existing) this.dropEntry(existing, message.id)
          return
        }
        const { id } = message
        if (this.promotedIds.has(id)) return
        let entry = this.pendingPeers.get(id)
        if (!entry) {
          if (
            this.plugs.size >= this.maxPlayers ||
            this.waiting + this.pendingPeers.size >= MAX_WAITING
          ) {
            sendSignal(socket, { t: 'drop', id })
            return
          }
          let created!: PeerEntry
          const peer = new Peer(
            options.ice,
            (signal) => {
              if (current() && !created.connected) sendSignal(socket, { t: 'to', id, data: signal })
            },
            () => {
              if (!created.connected && current()) sendSignal(socket, { t: 'drop', id })
              this.dropEntry(created, id)
            },
          )
          const timer = setTimeout(() => {
            if (!created.connected) {
              if (current()) sendSignal(socket, { t: 'drop', id })
              this.dropEntry(created, id)
            }
          }, HANDSHAKE_TIMEOUT_MS)
          created = {
            peer,
            connected: false,
            dropped: false,
            channel: null,
            timer,
            endPlug: null,
            closingTimer: null,
          }
          entry = created
          peer.rtc.ondatachannel = ({ channel }) => {
            if (created.channel !== null || channel.label !== 'amon') {
              try { channel.close() } catch { /* ignorar */ }
              return
            }
            created.channel = channel
            channel.binaryType = 'arraybuffer'
            const ready = (): void => {
              if (this.pendingPeers.get(id) !== created || created.dropped) {
                try { channel.close() } catch { /* ya cerrado */ }
                return
              }
              this.pendingPeers.delete(id)
              this.promotedIds.add(id)
              created.connected = true
              this.activePeers.add(created)
              if (created.timer !== null) {
                clearTimeout(created.timer)
                created.timer = null
              }
              this.welcome(created, channel)
            }
            if (channel.readyState === 'open') ready()
            else channel.onopen = ready
          }
          this.pendingPeers.set(id, created)
        }
        entry.peer.take(message.data)
      }

      const disconnected = (): void => {
        if (!current()) return
        this.signalSocket = null
        this.signalReady = false
        this.stopPublicTimer()
        this.dropPendingPeers()
        if (this.signalTaken || this.stopped) return
        notify('lost')
        scheduleReconnect()
      }
      socket.onclose = disconnected
      socket.onerror = () => {
        if (current()) {
          try { socket.close() } catch { /* ignorar */ }
        }
      }
    }

    const scheduleReconnect = (): void => {
      if (this.stopped || this.signalTaken || this.reconnectTimer !== null) return
      const delay = RECONNECT_BACKOFF_MS[Math.min(this.reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)]!
      this.reconnectAttempt++
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null
        connect()
      }, delay)
    }

    connect()
  }

  private stopSignal(): void {
    this.signalReady = false
    this.stopPublicTimer()
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    const socket = this.signalSocket
    this.signalSocket = null
    if (socket) {
      socket.onopen = null
      socket.onmessage = null
      socket.onclose = null
      socket.onerror = null
      try { socket.close() } catch { /* ya cerrado */ }
    }
  }

  /** Avisa, guarda lo último en IndexedDB, corta a todos y cierra el Worker. */
  stop(): Promise<boolean> {
    if (this.stopped) return Promise.resolve(true)
    this.stopSignal()
    this.dropPendingPeers()
    return new Promise((resolve) => {
      this.stopWaiters.push(resolve)
      if (this.stopping) return
      this.stopping = true
      this.post({ type: 'stop' })
      this.stopTimer = setTimeout(() => { this.finishStop(false) }, 5_000)
    })
  }

  private finishStop(saved: boolean): void {
    if (this.stopped) return
    this.stopped = true
    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer)
      this.stopTimer = null
    }
    if (this.drainTimer !== null) {
      clearTimeout(this.drainTimer)
      this.drainTimer = null
    }
    this.stopSignal()
    this.dropPendingPeers()
    for (const entry of [...this.activePeers]) this.dropEntry(entry)
    for (const plug of [...this.plugs.values()]) plug.end(true)
    this.plugs.clear()
    this.waiting = 0
    this.worker.terminate()
    for (const resolve of this.stopWaiters.splice(0)) resolve(saved)
  }

  close(): void { this.finishStop(false) }
}

// ───────────────────────────── Entrar a una sala (amigo) ─────────────────────────────

export interface JoinRoomOptions {
  ice?: readonly string[]
  timeoutMs?: number
}

/** La partida de otro, por WebRTC. */
export function joinRoom(url: string, events: PlugEvents, options: JoinRoomOptions = {}): Plug {
  const pieces = new Pieces(MAX_FROM_HOST)
  let live = true
  let opened = false
  let gotHostSignal = false
  let peer: Peer | null = null
  let channel: RTCDataChannel | null = null
  let socket: WebSocket | null = null
  let timeout: ReturnType<typeof setTimeout> | null = null

  const cleanup = (): void => {
    if (timeout !== null) {
      clearTimeout(timeout)
      timeout = null
    }
    if (socket) {
      socket.onopen = null
      socket.onmessage = null
      socket.onclose = null
      socket.onerror = null
      try { socket.close() } catch { /* ya cerrado */ }
      socket = null
    }
    if (channel) {
      channel.onopen = null
      channel.onclose = null
      channel.onmessage = null
      try { channel.close() } catch { /* ya cerrado */ }
      channel = null
    }
    peer?.close()
    peer = null
  }

  const end = (reason?: SocketFailReason): void => {
    if (!live) return
    live = false
    const notifyFailure = !opened && reason !== undefined
    cleanup()
    if (notifyFailure) events.failed?.(reason)
    events.closed()
  }

  try {
    socket = new WebSocket(url)
  } catch {
    queueMicrotask(() => { end(SOCKET_FAIL.SIGNAL) })
    return { send: () => false, close: () => { live = false; cleanup() } }
  }

  const activeSocket = socket
  const sendSignal = (payload: object): void => {
    if (activeSocket.readyState === WebSocket.OPEN) {
      try { activeSocket.send(JSON.stringify(payload)) } catch { end(SOCKET_FAIL.SIGNAL) }
    }
  }

  try {
    peer = new Peer(
      options.ice,
      (signal) => { if (live && !opened) sendSignal({ t: 'data', data: signal }) },
      () => { end(opened ? undefined : SOCKET_FAIL.NETWORK) },
    )
    channel = peer.rtc.createDataChannel('amon', { ordered: true })
  } catch {
    queueMicrotask(() => { end(SOCKET_FAIL.NETWORK) })
    return { send: () => false, close: () => { live = false; cleanup() } }
  }

  const activePeer = peer
  const activeChannel = channel
  activeChannel.binaryType = 'arraybuffer'

  timeout = setTimeout(() => {
    if (!opened) end(gotHostSignal ? SOCKET_FAIL.NETWORK : SOCKET_FAIL.SIGNAL)
  }, options.timeoutMs ?? JOIN_TIMEOUT_MS)

  activeChannel.onopen = () => {
    if (!live || opened) return
    opened = true
    if (timeout !== null) {
      clearTimeout(timeout)
      timeout = null
    }
    if (socket) {
      socket.onopen = null
      socket.onmessage = null
      socket.onclose = null
      socket.onerror = null
      try { socket.close() } catch { /* ya cerrado */ }
      socket = null
    }
    events.open()
  }
  activeChannel.onclose = () => { end(opened ? undefined : SOCKET_FAIL.NETWORK) }
  activeChannel.onmessage = ({ data }: MessageEvent<unknown>) => {
    const whole = pieces.add(data)
    if (whole === null) end(opened ? undefined : SOCKET_FAIL.NETWORK)
    else if (whole && live) events.message(whole)
  }

  activeSocket.onopen = () => {
    if (!live) return
    sendSignal({ t: 'join' })
    activePeer.offer().catch(() => { end(SOCKET_FAIL.NETWORK) })
  }
  activeSocket.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (!live || opened) return
    const message = parseGuestSignalMessage(data)
    if (!message) {
      end(SOCKET_FAIL.SIGNAL)
      return
    }
    if (message.t === 'data') {
      gotHostSignal = true
      activePeer.take(message.data)
    } else if (message.code === 'no-room') {
      end(SOCKET_FAIL.NO_ROOM)
    } else if (message.code === 'full') {
      end(SOCKET_FAIL.FULL)
    } else {
      end(SOCKET_FAIL.SIGNAL)
    }
  }
  activeSocket.onerror = () => {
    if (live && !opened) end(gotHostSignal ? SOCKET_FAIL.NETWORK : SOCKET_FAIL.SIGNAL)
  }
  activeSocket.onclose = () => {
    if (live && !opened) end(gotHostSignal ? SOCKET_FAIL.NETWORK : SOCKET_FAIL.SIGNAL)
  }

  return {
    send: (data) => {
      if (!live || !opened || !channel || channel.readyState !== 'open') return false
      try {
        sendPieces(channel, data)
        return true
      } catch {
        end()
        return false
      }
    },
    close: () => {
      events = { open() {}, message() {}, closed() {} }
      live = false
      cleanup()
    },
  }
}

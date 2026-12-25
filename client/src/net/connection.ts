/** Conexión con el servidor: saludo, latido, reconexión y cuenta de bytes. No sabe nada del juego. */
import { PROTOCOL_VERSION, WORLDGEN_VERSION } from '@amon/shared/config'
import { RejectCode, decodeServer, encodeClient } from '@amon/shared/protocol'
import type { ClientMessage, ServerMessage } from '@amon/shared/protocol'
import { ServerClock } from './clock.ts'

export type Welcome = Extract<ServerMessage, { type: 'Welcome' }>
export interface Credentials { name: string; password: string; token: Uint8Array }

export interface ConnectionEvents {
  /** También en cada reconexión. */
  welcome(message: Welcome): void
  message(message: Exclude<ServerMessage, { type: 'Welcome' | 'Reject' | 'Pong' }>): void
  /** El servidor no nos quiere: no se reintenta. */
  rejected(code: RejectCode, detail: string): void
  /** Se cortó; `attempt` empieza en 1. */
  retrying(attempt: number): void
  /** Nunca se llegó a entrar. */
  failed(): void
}

/** Lo que se usa de `WebSocket`: los tests ponen uno propio. */
export interface Socket {
  binaryType: string
  readyState: number
  onopen: ((event: Event) => void) | null
  onmessage: ((event: MessageEvent) => void) | null
  onclose: ((event: CloseEvent) => void) | null
  send(data: Uint8Array<ArrayBuffer>): void
  close(): void
}

const OPEN = 1
const HELLO_TIMEOUT_MS = 8000
/** Sin una sola palabra del servidor en este tiempo, se da por cortado. */
const SILENCE_MS = 10_000
const PING_FAST_MS = 200
const PING_MS = 1000
const FAST_PINGS = 6
const BACKOFF_MS = [500, 1000, 2000, 4000, 5000]

export class Connection {
  readonly clock = new ServerClock()
  received = 0
  sent = 0
  private socket: Socket | null = null
  private joined = false
  private everJoined = false
  private attempt = 0
  private closed = false
  private pings = 0
  private heard = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private heartbeat: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly url: string, private readonly credentials: Credentials, private readonly events: ConnectionEvents,
    private readonly open: (url: string) => Socket = (target) => new WebSocket(target),
  ) {}

  get online(): boolean { return this.joined }

  connect(): void {
    let socket: Socket
    try {
      socket = this.open(this.url)
    } catch {
      this.lost()
      return
    }
    this.socket = socket
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      const { name, password, token } = this.credentials
      this.write({ type: 'Hello', protocol: PROTOCOL_VERSION, worldgen: WORLDGEN_VERSION, name, token, password })
    }
    socket.onmessage = (event) => { if (this.socket === socket) this.receive(event.data) }
    socket.onclose = () => { if (this.socket === socket) this.lost() }
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { if (!this.joined) this.drop() }, HELLO_TIMEOUT_MS)
  }

  /** `false` si no hay conexión: el mensaje se pierde, no se guarda para después. */
  send(message: Exclude<ClientMessage, { type: 'Hello' | 'Ping' }>): boolean {
    return this.joined && this.write(message)
  }

  close(): void {
    this.closed = true
    this.stop()
    const { socket } = this
    this.socket = null
    socket?.close()
  }

  private write(message: ClientMessage): boolean {
    if (this.socket?.readyState !== OPEN) return false
    const data = encodeClient(message)
    this.sent += data.byteLength
    this.socket.send(data)
    return true
  }

  private receive(data: unknown): void {
    if (!(data instanceof ArrayBuffer)) return
    this.received += data.byteLength
    this.heard = performance.now()
    const message = decodeServer(new Uint8Array(data))
    if (message === null) return
    if (message.type === 'Pong') {
      this.clock.pong(message.clientTime, message.time, performance.now())
      return
    }
    if (message.type === 'Reject') {
      this.close()
      this.events.rejected(message.code, message.detail)
      return
    }
    if (message.type === 'Welcome') {
      if (message.protocol !== PROTOCOL_VERSION || message.worldgen !== WORLDGEN_VERSION) {
        this.close()
        this.events.rejected(RejectCode.Version, '')
        return
      }
      clearTimeout(this.timer)
      this.joined = true
      this.everJoined = true
      this.attempt = 0
      this.pings = 0
      this.clock.seed(message.time, performance.now())
      this.events.welcome(message)
      this.beat()
      return
    }
    if (this.joined) this.events.message(message)
  }

  private beat(): void {
    if (!this.joined) return
    const now = performance.now()
    if (now - this.heard > SILENCE_MS) {
      this.drop()
      return
    }
    this.write({ type: 'Ping', clientTime: now })
    this.heartbeat = setTimeout(() => { this.beat() }, ++this.pings < FAST_PINGS ? PING_FAST_MS : PING_MS)
  }

  private drop(): void {
    const { socket } = this
    this.socket = null
    socket?.close()
    this.lost()
  }

  private stop(): void {
    this.joined = false
    clearTimeout(this.timer)
    clearTimeout(this.heartbeat)
  }

  private lost(): void {
    if (this.closed) return
    this.stop()
    this.socket = null
    if (!this.everJoined) {
      this.closed = true
      this.events.failed()
      return
    }
    this.attempt++
    this.events.retrying(this.attempt)
    this.timer = setTimeout(() => { this.connect() }, BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length) - 1])
  }
}

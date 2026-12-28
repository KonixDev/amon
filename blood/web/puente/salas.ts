/**
 * Partidas sin servidor: la que corre en esta página (un Worker) y las de otros, por WebRTC. Para el juego las dos son un
 * enchufe más, con los mismos bytes que por WebSocket. El servicio de presentación (`blood/signal/`) solo pasa las señas.
 */
import type { FromParty, PartyRules, PartyStats, ToParty } from './partida.ts'

export interface Plug {
  send(data: Uint8Array<ArrayBuffer>): boolean
  close(): void
}
export interface PlugEvents { open(): void; message(data: Uint8Array): void; closed(): void }

const CLOSE_MARK = 0xffffffff
const LOCAL = 1
/** Un mensaje grande va en pedazos: el primer byte dice si sigue (1) o si es el último (0). */
const PIECE = 16_000
const MAX_IN = 4096
const MAX_FROM_HOST = 4 << 20

function sendPieces(channel: RTCDataChannel, data: Uint8Array): void {
  for (let at = 0; at === 0 || at < data.length; at += PIECE) {
    const part = data.subarray(at, at + PIECE)
    const out = new Uint8Array(part.length + 1)
    out[0] = at + PIECE < data.length ? 1 : 0
    out.set(part, 1)
    channel.send(out)
  }
}
/** Junta los pedazos; `null` = el otro lado manda algo que no es del juego. */
class Pieces {
  private parts: Uint8Array[] = []
  private size = 0
  constructor(private readonly max: number) {}
  add(data: unknown): Uint8Array<ArrayBuffer> | null | undefined {
    if (!(data instanceof ArrayBuffer) || data.byteLength < 1) return null
    const piece = new Uint8Array(data)
    this.size += piece.length - 1
    if (this.size > this.max || (piece[0] !== 0 && piece[0] !== 1)) return null
    this.parts.push(piece.subarray(1))
    if (piece[0] === 1) return undefined
    const whole = new Uint8Array(this.size)
    let at = 0
    for (const part of this.parts) { whole.set(part, at); at += part.length }
    this.parts = []
    this.size = 0
    return whole
  }
}

type Signal = { description: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit }
const ICE: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] }

/** Un `RTCPeerConnection` con sus señas en orden: los candidatos que llegan antes que la descripción esperan. */
class Peer {
  readonly rtc = new RTCPeerConnection(ICE)
  private early: RTCIceCandidateInit[] = []
  private chain = Promise.resolve()
  constructor(private readonly tell: (signal: Signal) => void, private readonly failed: () => void) {
    this.rtc.onicecandidate = ({ candidate }) => { if (candidate) tell({ candidate: candidate.toJSON() }) }
    this.rtc.onconnectionstatechange = () => { if (this.rtc.connectionState === 'failed') failed() }
  }
  async offer(): Promise<void> {
    await this.rtc.setLocalDescription()
    this.tell({ description: this.rtc.localDescription!.toJSON() as RTCSessionDescriptionInit })
  }
  take(signal: Signal): void { this.chain = this.chain.then(() => this.apply(signal)).catch(() => { this.failed() }) }
  private async apply(signal: Signal): Promise<void> {
    if ('candidate' in signal) {
      if (this.rtc.remoteDescription) await this.rtc.addIceCandidate(signal.candidate)
      else this.early.push(signal.candidate)
      return
    }
    await this.rtc.setRemoteDescription(signal.description)
    for (const candidate of this.early.splice(0)) await this.rtc.addIceCandidate(candidate)
    if (signal.description.type === 'offer') await this.offer()
  }
}

/**
 * Con la pestaña atrás, Chrome le saca prioridad al proceso entero y la partida se arrastra (medido: pasos de 130 ms). No lo
 * hace con quien tiene una salida de sonido andando: una señal constante de -100 dB, que no se oye ni prende el parlante.
 */
export function stayAwake(): AudioContext {
  const context = new AudioContext()
  const source = new ConstantSourceNode(context, { offset: 1e-5 })
  source.connect(context.destination)
  source.start()
  return context
}

/** La partida de esta página. */
export class Party {
  private readonly worker = new Worker(new URL('partida.js', document.baseURI), { type: 'module' })
  private readonly plugs = new Map<number, { deliver(data: Uint8Array<ArrayBuffer>): void; end(): void }>()
  private last = LOCAL
  private asked: ((stats: PartyStats) => void)[] = []
  sentBytes = 0

  constructor(module: WebAssembly.Module, rules: PartyRules, private readonly failed: (detail: string) => void) {
    this.worker.onmessage = ({ data }: MessageEvent<FromParty>) => { this.heard(data) }
    this.worker.onerror = (event) => { failed(event.message) }
    this.post({ type: 'start', module, rules })
  }
  private post(message: ToParty, transfer: Transferable[] = []): void { this.worker.postMessage(message, transfer) }
  private heard(message: FromParty): void {
    if (message.type === 'failed') this.failed(message.detail)
    else if (message.type === 'stats') for (const done of this.asked.splice(0)) done(message.stats)
    else if (message.type === 'out') this.spread(message.packet)
  }
  private spread(packet: Uint8Array<ArrayBuffer>): void {
    const view = new DataView(packet.buffer)
    for (let at = 1; at + 8 <= packet.length;) {
      const conn = view.getUint32(at, true)
      const size = view.getUint32(at + 4, true)
      at += 8
      const plug = this.plugs.get(conn)
      if (size === CLOSE_MARK) { plug?.end(); continue }
      plug?.deliver(packet.subarray(at, at + size))
      at += size
    }
  }
  stats(): Promise<PartyStats> { return new Promise((resolve) => { this.asked.push(resolve); this.post({ type: 'stats' }) }) }

  /** Quien juega en esta misma página. */
  join(events: PlugEvents): Plug {
    const conn = ++this.last
    let live = true
    const end = (): void => {
      if (!live) return
      live = false
      this.plugs.delete(conn)
      this.post({ type: 'close', conn })
      queueMicrotask(() => { events.closed() })
    }
    this.plugs.set(conn, { deliver: (data) => { events.message(data) }, end })
    this.post({ type: 'open', conn })
    queueMicrotask(() => { if (live) events.open() })
    return {
      send: (data) => { if (live) this.post({ type: 'data', conn, data }, [data.buffer]); return live },
      close: () => { events = { open() {}, message() {}, closed() {} }; end() },
    }
  }

  /** Un amigo que llegó por WebRTC. */
  private welcome(channel: RTCDataChannel, gone: () => void): void {
    const conn = ++this.last
    const pieces = new Pieces(MAX_IN)
    let live = true
    const end = (): void => {
      if (!live) return
      live = false
      this.plugs.delete(conn)
      this.post({ type: 'close', conn })
      // Que salga lo último (el motivo del rechazo) antes de cortar.
      setTimeout(gone, 500)
    }
    this.plugs.set(conn, {
      deliver: (data) => {
        if (channel.readyState !== 'open') return
        this.sentBytes += data.length
        sendPieces(channel, data)
        if (channel.bufferedAmount > 0) this.post({ type: 'backlog', conn, bytes: channel.bufferedAmount })
      },
      end,
    })
    channel.onclose = end
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      const whole = pieces.add(data)
      if (whole === null) end()
      else if (whole && live) this.post({ type: 'data', conn, data: whole }, [whole.buffer])
    }
    this.post({ type: 'open', conn })
  }

  /** Queda esperando amigos en la sala. */
  publish(url: string): void {
    const peers = new Map<number, Peer>()
    const socket = new WebSocket(url)
    const drop = (id: number): void => { peers.get(id)?.rtc.close(); peers.delete(id) }
    socket.onopen = () => { socket.send(JSON.stringify({ t: 'host' })) }
    socket.onmessage = ({ data }: MessageEvent<string>) => {
      const message = JSON.parse(data) as { t: string; id: number; data: Signal }
      if (message.t !== 'from') return
      const { id } = message
      let peer = peers.get(id)
      if (!peer) {
        peer = new Peer((signal) => { socket.send(JSON.stringify({ t: 'to', id, data: signal })) }, () => { drop(id) })
        peer.rtc.ondatachannel = ({ channel }) => {
          channel.binaryType = 'arraybuffer'
          const ready = (): void => { this.welcome(channel, () => { drop(id) }) }
          if (channel.readyState === 'open') ready()
          else channel.onopen = ready
        }
        peers.set(id, peer)
      }
      peer.take(message.data)
    }
  }
}

/** La partida de otro. */
export function joinRoom(url: string, events: PlugEvents): Plug {
  const socket = new WebSocket(url)
  const pieces = new Pieces(MAX_FROM_HOST)
  let live = true
  const end = (): void => {
    if (!live) return
    live = false
    socket.close()
    peer.rtc.close()
    events.closed()
  }
  const peer = new Peer((signal) => { socket.send(JSON.stringify({ t: 'data', data: signal })) }, end)
  const channel = peer.rtc.createDataChannel('amon', { ordered: true })
  channel.binaryType = 'arraybuffer'
  channel.onopen = () => { socket.close(); events.open() }
  channel.onclose = end
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    const whole = pieces.add(data)
    if (whole === null) end()
    else if (whole && live) events.message(whole)
  }
  socket.onopen = () => { socket.send(JSON.stringify({ t: 'join' })); peer.offer().catch(end) }
  socket.onmessage = ({ data }: MessageEvent<string>) => {
    const message = JSON.parse(data) as { t: string; data: Signal }
    if (message.t === 'data') peer.take(message.data)
    else if (message.t === 'error') end()
  }
  socket.onclose = () => { if (channel.readyState !== 'open') end() }
  return {
    send: (data) => { if (!live || channel.readyState !== 'open') return false; sendPieces(channel, data); return true },
    close: () => { events = { open() {}, message() {}, closed() {} }; end() },
  }
}

import { expect, test } from 'bun:test'
import { roomOfSecret } from '../../signal/rooms.ts'
import { startServer } from '../../signal/serve.ts'
import {
  CLOSE_MARK,
  DEFAULT_ICE,
  MAX_FROM_HOST,
  MAX_IN,
  MAX_PLAYERS,
  MAX_PUBLIC_ROOMS,
  MAX_QUEUE,
  MAX_WAITING,
  PIECE,
  Party,
  Pieces,
  PUBLIC_REFRESH_MS,
  SOCKET_FAIL,
  cleanPublicText,
  isValidRoomCode,
  joinRoom,
  localKindOf,
  parseGuestSignalMessage,
  parseHostSignalMessage,
  parseJsonObject,
  parsePublicList,
  parseSignal,
  parseSignalInfo,
  partyPageBase,
  signalUrls,
  splitPieces,
} from './salas.ts'
import type { SignalLinkState, SocketFailReason } from './salas.ts'

test('pedazos: sigue/último, vacío, exacto, grande y reconstrucción entera', () => {
  const empty = splitPieces(new Uint8Array(0))
  expect(empty.length).toBe(1)
  expect(Array.from(empty[0]!)).toEqual([0])

  const rxEmpty = new Pieces(MAX_IN)
  const rebuiltEmpty = rxEmpty.add(empty[0]!.buffer)
  expect(rebuiltEmpty).toBeInstanceOf(Uint8Array)
  expect(rebuiltEmpty!.length).toBe(0)

  // Mensaje de 2,5 pedazos: dos con marca 1 (sigue) y el tercero con 0 (último).
  const payload = new Uint8Array(PIECE * 2 + 123)
  for (let i = 0; i < payload.length; i++) payload[i] = (i * 37) & 0xff
  const chunks = splitPieces(payload)
  expect(chunks.length).toBe(3)
  expect(chunks[0]![0]).toBe(1)
  expect(chunks[1]![0]).toBe(1)
  expect(chunks[2]![0]).toBe(0)

  const rx = new Pieces(MAX_FROM_HOST)
  expect(rx.add(chunks[0]!.buffer)).toBeUndefined()
  expect(rx.add(chunks[1]!.buffer)).toBeUndefined()
  const whole = rx.add(chunks[2]!.buffer)
  expect(whole).toEqual(payload)

  // Justo en el borde exacto de un pedazo (PIECE bytes) sale en un solo bloque con 0.
  const exact = splitPieces(new Uint8Array(PIECE))
  expect(exact.length).toBe(1)
  expect(exact[0]![0]).toBe(0)
})

test('pedazos: gigante, byte raro, vacío sin marca y tipo ajeno devuelven null y limpian estado', () => {
  const rx = new Pieces(MAX_IN)

  // Byte raro (ni 0 ni 1).
  const weird = new Uint8Array([2, 10, 20])
  expect(rx.add(weird.buffer)).toBeNull()

  // Buffer vacío (0 bytes).
  expect(rx.add(new ArrayBuffer(0))).toBeNull()

  // Tipo que no es ArrayBuffer.
  expect(rx.add('texto')).toBeNull()
  expect(rx.add(null)).toBeNull()

  // Gigante: supera MAX_IN en varios pedazos.
  const first = new Uint8Array(1 + 3000)
  first[0] = 1
  const second = new Uint8Array(1 + 1097)
  second[0] = 0
  expect(rx.add(first.buffer)).toBeUndefined()
  expect(rx.add(second.buffer)).toBeNull()

  // Después de fallar, un mensaje sano entra limpio.
  const ok = new Uint8Array([0, 7, 8, 9])
  expect(rx.add(ok.buffer)).toEqual(new Uint8Array([7, 8, 9]))
})

test('validación de señas y JSON ajeno: nunca tira excepción y rechaza formas raras', () => {
  for (const bad of [null, undefined, 42, '', '{roto', '[]', '"hola"', 'null', 'x'.repeat(40_000)]) {
    expect(() => parseJsonObject(bad)).not.toThrow()
    expect(parseJsonObject(bad)).toBeNull()
    expect(parseHostSignalMessage(bad)).toBeNull()
    expect(parseGuestSignalMessage(bad)).toBeNull()
  }

  // Señas válidas.
  expect(parseSignal({ description: { type: 'offer', sdp: 'v=0' } })).toEqual({
    description: { type: 'offer', sdp: 'v=0' },
  })
  expect(parseSignal({ candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } })).toEqual({
    candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 },
  })

  // Señas inválidas.
  expect(parseSignal({ description: { type: 'inventado', sdp: 'v=0' } })).toBeNull()
  expect(parseSignal({ description: { type: 'offer', sdp: 123 } })).toBeNull()
  expect(parseSignal({ description: { type: 'offer', sdp: 'a'.repeat(20_000) } })).toBeNull()
  expect(parseSignal({ candidate: { candidate: 123 } })).toBeNull()
  expect(parseSignal({ candidate: { candidate: 'a', sdpMLineIndex: -1 } })).toBeNull()
  expect(parseSignal({})).toBeNull()

  // Mensajes del anfitrión.
  expect(parseHostSignalMessage(JSON.stringify({ t: 'ready' }))).toEqual({ t: 'ready' })
  expect(parseHostSignalMessage(JSON.stringify({ t: 'taken' }))).toEqual({ t: 'taken' })
  expect(parseHostSignalMessage(JSON.stringify({ t: 'gone', id: 3 }))).toEqual({ t: 'gone', id: 3 })
  expect(parseHostSignalMessage(JSON.stringify({ t: 'gone', id: 0 }))).toBeNull()
  expect(parseHostSignalMessage(JSON.stringify({ t: 'from', id: 2, data: { description: { type: 'offer', sdp: 'v=0' } } }))).toEqual({
    t: 'from',
    id: 2,
    data: { description: { type: 'offer', sdp: 'v=0' } },
  })
  expect(parseHostSignalMessage(JSON.stringify({ t: 'from', id: '2', data: {} }))).toBeNull()
  expect(parseHostSignalMessage(JSON.stringify({ t: 'listed', ok: true, on: true }))).toEqual({ t: 'listed', ok: true, on: true })
  expect(parseHostSignalMessage(JSON.stringify({ t: 'listed', ok: false, on: true, code: 'full' }))).toEqual({
    t: 'listed', ok: false, on: true, code: 'full',
  })
  expect(parseHostSignalMessage(JSON.stringify({ t: 'listed', ok: true, on: false }))).toEqual({ t: 'listed', ok: true, on: false })
  expect(parseHostSignalMessage(JSON.stringify({ t: 'listed', ok: true }))).toBeNull()
  expect(parseHostSignalMessage(JSON.stringify({ t: 'listed', ok: true, on: true, code: 'otro' }))).toBeNull()

  // Mensajes del amigo.
  expect(parseGuestSignalMessage(JSON.stringify({ t: 'error', code: 'no-room' }))).toEqual({ t: 'error', code: 'no-room' })
  expect(parseGuestSignalMessage(JSON.stringify({ t: 'error', code: 'full' }))).toEqual({ t: 'error', code: 'full' })
  expect(parseGuestSignalMessage(JSON.stringify({ t: 'error', code: 'busy' }))).toEqual({ t: 'error', code: 'busy' })
  expect(parseGuestSignalMessage(JSON.stringify({ t: 'error', code: 'otro' }))).toBeNull()
  expect(parseGuestSignalMessage(JSON.stringify({ t: 'data', data: { candidate: { candidate: 'c' } } }))).toEqual({
    t: 'data',
    data: { candidate: { candidate: 'c' } },
  })
})

test('meta amon-signal, /signal/info y códigos de sala y falla', () => {
  expect(SOCKET_FAIL).toEqual({ NO_ROOM: 1, NETWORK: 2, SIGNAL: 3, FULL: 4 })
  expect(isValidRoomCode('mzuhvlpymk6xo3ep')).toBe(true)
  expect(isValidRoomCode('MZUHVL')).toBe(false)

  const same = signalUrls('', 'https://amon.pages.dev/?sala=mzuhvlpymk6xo3ep')
  expect(same.info).toBe('https://amon.pages.dev/signal/info')
  expect(same.public).toBe('https://amon.pages.dev/signal/public')
  expect(same.wsRoom('mzuhvlpymk6xo3ep')).toBe('wss://amon.pages.dev/signal/mzuhvlpymk6xo3ep')

  const other = signalUrls('https://sig.ejemplo/signal/', 'http://192.168.1.5:28920/')
  expect(other.info).toBe('https://sig.ejemplo/signal/info')
  expect(other.public).toBe('https://sig.ejemplo/signal/public')
  expect(other.wsRoom('mzuhvlpymk6xo3ep')).toBe('wss://sig.ejemplo/signal/mzuhvlpymk6xo3ep')

  expect(parseSignalInfo({ signal: 1, page: 'https://amon.pages.dev', ice: ['stun:a:3478'] })).toEqual({
    signal: 1,
    page: 'https://amon.pages.dev',
    ice: ['stun:a:3478'],
  })
  expect(parseSignalInfo({ signal: 1, page: null, ice: [] })).toEqual({
    signal: 1,
    page: null,
    ice: [...DEFAULT_ICE],
  })
  expect(parseSignalInfo({ signal: 2, page: null, ice: [] })).toBeNull()
  expect(parseSignalInfo({ signal: 1, page: null, ice: ['http://no-ice'] })).toBeNull()
})

test('lista pública: parseo estricto de GET /signal/public y saneo de nombres', () => {
  expect(PUBLIC_REFRESH_MS).toBe(10_000)
  expect(cleanPublicText('  hola\u0000\n mundo  ')).toBe('hola mundo')
  expect(cleanPublicText('a'.repeat(30))).toBe('a'.repeat(24))
  expect(cleanPublicText('   ')).toBeNull()
  expect(cleanPublicText(7)).toBeNull()

  const room = {
    id: 'abcdefghijklmnop', name: 'Partida de Ana', owner: 'Ana', size: 4096, pvp: false, players: 2, max: 8,
    secret: '00'.repeat(32),
  }
  const parsed = parsePublicList({ signal: 1, rooms: [room] })
  expect(parsed).toEqual([{
    id: 'abcdefghijklmnop', name: 'Partida de Ana', owner: 'Ana', size: 4096, pvp: false, players: 2, max: 8,
  }])
  expect(JSON.stringify(parsed)).not.toContain('secret')
  expect(parsePublicList({ signal: 1, rooms: [] })).toEqual([])

  const bads: unknown[] = [
    null, [], 'texto',
    { signal: 2, rooms: [] },
    { signal: 1 },
    { signal: 1, rooms: 'no' },
    { signal: 1, rooms: Array.from({ length: MAX_PUBLIC_ROOMS + 1 }, () => room) },
    { signal: 1, rooms: [null] },
    { signal: 1, rooms: [{ ...room, id: 'ABCDEFGHIJKLMNOP' }] },
    { signal: 1, rooms: [{ ...room, id: 'corta' }] },
    { signal: 1, rooms: [{ ...room, name: '' }] },
    { signal: 1, rooms: [{ ...room, name: 'con\u0000control' }] },
    { signal: 1, rooms: [{ ...room, name: 'a'.repeat(25) }] },
    { signal: 1, rooms: [{ ...room, name: ' espacio' }] },
    { signal: 1, rooms: [{ ...room, owner: 5 }] },
    { signal: 1, rooms: [{ ...room, size: 8192 }] },
    { signal: 1, rooms: [{ ...room, pvp: 1 }] },
    { signal: 1, rooms: [{ ...room, max: 0 }] },
    { signal: 1, rooms: [{ ...room, max: 9 }] },
    { signal: 1, rooms: [{ ...room, players: 0 }] },
    { signal: 1, rooms: [{ ...room, players: 9 }] },
    { signal: 1, rooms: [{ ...room, players: 1.5 }] },
  ]
  for (const bad of bads) expect(parsePublicList(bad)).toBeNull()
})

class FakeDataChannel {
  label = 'amon'
  binaryType = 'arraybuffer'
  readyState: RTCDataChannelState = 'connecting'
  bufferedAmount = 0
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  closed = false
  readonly sent: Uint8Array[] = []
  send(data: Uint8Array): void { this.sent.push(new Uint8Array(data)) }
  close(): void { this.closed = true; this.readyState = 'closed' }
}

class FakePeerConnection {
  static instances: FakePeerConnection[] = []
  connectionState: RTCPeerConnectionState = 'new'
  iceConnectionState: RTCIceConnectionState = 'new'
  localDescription: { toJSON(): RTCSessionDescriptionInit } | null = null
  remoteDescription: RTCSessionDescriptionInit | null = null
  remoteDescriptions: RTCSessionDescriptionInit[] = []
  onicecandidate: ((event: { candidate: null }) => void) | null = null
  onconnectionstatechange: (() => void) | null = null
  oniceconnectionstatechange: (() => void) | null = null
  ondatachannel: ((event: { channel: FakeDataChannel }) => void) | null = null
  closed = false
  channel: FakeDataChannel | null = null

  constructor() { FakePeerConnection.instances.push(this) }
  createDataChannel(): FakeDataChannel {
    this.channel = new FakeDataChannel()
    return this.channel
  }
  async setLocalDescription(): Promise<void> {
    this.localDescription = { toJSON: () => ({ type: 'offer', sdp: 'v=0' }) }
  }
  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc
    this.remoteDescriptions.push(desc)
  }
  async addIceCandidate(): Promise<void> {}
  close(): void { this.closed = true }
}

function withFakeRtc<T>(run: () => Promise<T>): Promise<T> {
  const prev = (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection
  FakePeerConnection.instances = []
  ;(globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection = FakePeerConnection
  return run().finally(() => {
    ;(globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection = prev
  })
}

function waitFail(url: string): Promise<{ reason: SocketFailReason | null; closed: boolean }> {
  return new Promise((resolve) => {
    let reason: SocketFailReason | null = null
    joinRoom(url, {
      open: () => {},
      message: () => {},
      failed: (r) => { reason = r },
      closed: () => { resolve({ reason, closed: true }) },
    }, { timeoutMs: 2_000 })
  })
}

test('joinRoom: motivos de falla 1 (sin sala), 2 (red WebRTC), 3 (presentación) y 4 (llena) + limpieza RTC', async () => {
  await withFakeRtc(async () => {
    const started = startServer({ port: 0 })
    const secret = '44'.repeat(32)
    const room = roomOfSecret(secret)!
    const wsUrl = `ws://127.0.0.1:${started.port}/signal/${room}`

    try {
      // Motivo 1: no hay anfitrión en la sala.
      const noRoom = await waitFail(wsUrl)
      expect(noRoom).toEqual({ reason: SOCKET_FAIL.NO_ROOM, closed: true })
      expect(FakePeerConnection.instances.at(-1)?.closed).toBe(true)

      // Motivo 3: presentación inalcanzable (ruta inexistente / 404).
      const noSignal = await waitFail(`ws://127.0.0.1:${started.port}/no-existe`)
      expect(noSignal).toEqual({ reason: SOCKET_FAIL.SIGNAL, closed: true })
      expect(FakePeerConnection.instances.at(-1)?.closed).toBe(true)

      // Abrimos un anfitrión real en el servidor de presentación.
      const hostWs = new WebSocket(wsUrl)
      await new Promise<void>((resolve, reject) => {
        hostWs.onopen = () => { hostWs.send(JSON.stringify({ t: 'host', secret })) }
        hostWs.onmessage = ({ data }) => {
          if (typeof data === 'string' && JSON.parse(data).t === 'ready') resolve()
        }
        hostWs.onerror = () => { reject(new Error('host ws')) }
      })

      // Motivo 2: el anfitrión contesta una seña y falla la conexión WebRTC.
      hostWs.onmessage = ({ data }) => {
        if (typeof data !== 'string') return
        const msg = JSON.parse(data) as { t: string; id?: number }
        if (msg.t === 'from' && msg.id) {
          hostWs.send(JSON.stringify({ t: 'to', id: msg.id, data: { description: { type: 'answer', sdp: 'v=0' } } }))
          setTimeout(() => {
            const pc = FakePeerConnection.instances.at(-1)
            if (pc) {
              pc.connectionState = 'failed'
              pc.onconnectionstatechange?.()
            }
          }, 20)
        }
      }
      const netFail = await waitFail(wsUrl)
      expect(netFail).toEqual({ reason: SOCKET_FAIL.NETWORK, closed: true })
      expect(FakePeerConnection.instances.at(-1)?.closed).toBe(true)

      // Motivo 4: sala llena (código full desde presentación).
      const fakeFull = Bun.serve({
        port: 0,
        fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response('', { status: 400 }) },
        websocket: {
          message(ws) { ws.send(JSON.stringify({ t: 'error', code: 'full' })); ws.close() },
        },
      })
      try {
        const fullFail = await waitFail(`ws://127.0.0.1:${fakeFull.port}/signal/${room}`)
        expect(fullFail).toEqual({ reason: SOCKET_FAIL.FULL, closed: true })
        expect(FakePeerConnection.instances.at(-1)?.closed).toBe(true)
      } finally {
        await fakeFull.stop(true)
      }

      hostWs.close()
    } finally {
      await started.stop(true)
    }
  })
})

class FakeWorker {
  static last: FakeWorker | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  readonly posted: unknown[] = []
  terminated = false

  constructor() { FakeWorker.last = this }
  postMessage(message: unknown): void { this.posted.push(message) }
  emit(data: unknown): void { this.onmessage?.({ data }) }
  terminate(): void { this.terminated = true }
}

function makeOutPacket(conn: number, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(1 + 8 + payload.length)
  out[0] = 1
  const view = new DataView(out.buffer)
  view.setUint32(1, conn, true)
  view.setUint32(5, payload.length, true)
  out.set(payload, 9)
  return out
}

test('Party: reconexión de presentación sin cortar partida, gone, taken y topes (8 jugadores, 8 sin saludar, 4 MB)', async () => {
  const prevWorker = (globalThis as { Worker?: unknown }).Worker
  const prevDoc = (globalThis as { document?: unknown }).document
  ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
  ;(globalThis as { document?: unknown }).document = { baseURI: 'http://127.0.0.1/' }

  await withFakeRtc(async () => {
    const secret = '55'.repeat(32)
    const room = roomOfSecret(secret)!
    const serverMessages: { t: string; id?: number }[] = []
    let sockets: { send(text: string): void; close(): void }[] = []
    const sig = Bun.serve({
      port: 0,
      fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response('', { status: 400 }) },
      websocket: {
        open(ws) { sockets.push(ws) },
        message(ws, raw) {
          if (typeof raw !== 'string') return
          const msg = JSON.parse(raw) as { t: string; id?: number; secret?: string }
          serverMessages.push(msg)
          if (msg.t === 'host' && msg.secret === secret) ws.send(JSON.stringify({ t: 'ready' }))
        },
        close(ws) { sockets = sockets.filter((s) => s !== ws) },
      },
    })

    const states: SignalLinkState[] = []
    const party = new Party({
      module: {} as WebAssembly.Module,
      rules: { seed: 7, size: 2048, players: 20 },
      room,
      secret,
      onFailed: () => {},
    })
    const worker = FakeWorker.last!
    try {
      // El tope de jugadores queda acotado a MAX_PLAYERS (8).
      expect(party.maxPlayers).toBe(MAX_PLAYERS)
      let localOpen = false
      let localClosed = false
      const local = party.join({
        open: () => { localOpen = true },
        message: () => {},
        closed: () => { localClosed = true },
      })
      await Promise.resolve()
      expect(localOpen).toBe(true)

      party.publish(`ws://127.0.0.1:${sig.port}/signal/${room}`, secret, {
        onState: (s) => { states.push(s) },
      })
      await Bun.sleep(60)
      expect(states).toEqual(['open'])
      expect(sockets.length).toBe(1)

      // Llega un amigo (id=1), abre canal, luego llega un segundo (id=2) que se va con `gone` antes de abrir.
      sockets[0]!.send(JSON.stringify({ t: 'from', id: 1, data: { description: { type: 'offer', sdp: 'v=0' } } }))
      sockets[0]!.send(JSON.stringify({ t: 'from', id: 2, data: { description: { type: 'offer', sdp: 'v=0' } } }))
      await Bun.sleep(30)
      expect(FakePeerConnection.instances.length).toBe(2)

      const pc1 = FakePeerConnection.instances[0]!
      const pc2 = FakePeerConnection.instances[1]!
      const ch1 = new FakeDataChannel()
      ch1.readyState = 'open'
      pc1.ondatachannel?.({ channel: ch1 })
      // Amigo 1 conectado; llega `gone` por id=1 (normal al cerrar su WS de señas) → NO debe cortarlo.
      sockets[0]!.send(JSON.stringify({ t: 'gone', id: 1 }))
      // Amigo 2 no abrió canal → `gone` SÍ limpia su RTCPeerConnection.
      sockets[0]!.send(JSON.stringify({ t: 'gone', id: 2 }))
      await Bun.sleep(30)
      expect(pc1.closed).toBe(false)
      expect(pc2.closed).toBe(true)
      expect(party.waitingCount).toBe(1)

      // Al saludar (OUT_GREETED desde hosting.wasm), deja de contar como sin saludar.
      worker.emit({ type: 'greeted', conn: 3 })
      expect(party.waitingCount).toBe(0)

      // Se corta la presentación: la partida sigue viva (ni local ni pc1 se cierran) y reconecta sola.
      sockets[0]!.close()
      await Bun.sleep(1250)
      expect(localClosed).toBe(false)
      expect(pc1.closed).toBe(false)
      expect(states).toEqual(['open', 'lost', 'open'])
      expect(sockets.length).toBe(1)

      // Amigo 1 junta > 4 MB sin leer → se corta al entregarle un paquete.
      ch1.bufferedAmount = MAX_QUEUE + 1
      worker.emit({ type: 'out', packet: makeOutPacket(3, new Uint8Array([1, 2, 3])) })
      expect(pc1.closed).toBe(true)
      expect(ch1.closed).toBe(true)

      // Llenamos los 8 lugares (1 local + 7 remotos) y comprobamos que el 9° recibe `drop`.
      for (let id = 10; id < 10 + MAX_PLAYERS - 1; id++) {
        sockets[0]!.send(JSON.stringify({ t: 'from', id, data: { description: { type: 'offer', sdp: 'v=0' } } }))
        await Bun.sleep(10)
        const pc = FakePeerConnection.instances.at(-1)!
        const ch = new FakeDataChannel()
        ch.readyState = 'open'
        pc.ondatachannel?.({ channel: ch })
      }
      expect(party.playerCount).toBe(MAX_PLAYERS)
      expect(party.waitingCount).toBe(MAX_PLAYERS - 1)
      expect(MAX_WAITING).toBe(8)

      sockets[0]!.send(JSON.stringify({ t: 'from', id: 99, data: { description: { type: 'offer', sdp: 'v=0' } } }))
      await Bun.sleep(30)
      expect(serverMessages.some((m) => m.t === 'drop' && m.id === 99)).toBe(true)

      // Aviso `taken` frena la reconexión y notifica estado `taken`.
      sockets[0]!.send(JSON.stringify({ t: 'taken' }))
      await Bun.sleep(30)
      expect(states.at(-1)).toBe('taken')

      local.close()
    } finally {
      party.close()
      expect(worker.terminated).toBe(true)
      await sig.stop(true)
    }
  }).finally(() => {
    ;(globalThis as { Worker?: unknown }).Worker = prevWorker
    ;(globalThis as { document?: unknown }).document = prevDoc
  })
})

test('Party: publica con latido, actualiza jugadores al saludar, despublica, falla por llena y taken', async () => {
  const prevWorker = (globalThis as { Worker?: unknown }).Worker
  const prevDoc = (globalThis as { document?: unknown }).document
  ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
  ;(globalThis as { document?: unknown }).document = { baseURI: 'http://127.0.0.1/' }

  await withFakeRtc(async () => {
    const secret = '66'.repeat(32)
    const room = roomOfSecret(secret)!
    const serverMessages: Record<string, unknown>[] = []
    const hostSockets: { send(text: string): void; close(): void }[] = []
    let full = false
    const sig = Bun.serve({
      port: 0,
      fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response('', { status: 400 }) },
      websocket: {
        open(ws) { hostSockets.push(ws) },
        message(ws, raw) {
          if (typeof raw !== 'string') return
          const msg = JSON.parse(raw) as Record<string, unknown>
          serverMessages.push(msg)
          if (msg['t'] === 'host' && msg['secret'] === secret) {
            ws.send(JSON.stringify({ t: 'ready' }))
          } else if (msg['t'] === 'public' && msg['secret'] === secret) {
            if (full) ws.send(JSON.stringify({ t: 'listed', ok: false, on: true, code: 'full' }))
            else ws.send(JSON.stringify({ t: 'listed', ok: true, on: true }))
          } else if (msg['t'] === 'unpublic' && msg['secret'] === secret) {
            ws.send(JSON.stringify({ t: 'listed', ok: true, on: false }))
          }
        },
      },
    })

    const states: SignalLinkState[] = []
    const publicEvents: [boolean, boolean, string | undefined][] = []
    const party = new Party({
      module: {} as WebAssembly.Module,
      rules: { name: 'Partida de Ana', seed: 7, size: 2048, players: 20, pvp: false },
      room,
      secret,
      ownerName: 'Ana',
      public: true,
      onFailed: () => {},
    })
    const worker = FakeWorker.last!
    try {
      const local = party.join({ open: () => {}, message: () => {}, closed: () => {} })
      await Promise.resolve()
      party.publish(`ws://127.0.0.1:${sig.port}/signal/${room}`, secret, {
        onState: (s) => { states.push(s) },
        onPublic: (on, ok, code) => { publicEvents.push([on, ok, code]) },
      })
      await Bun.sleep(80)
      expect(states).toEqual(['open'])
      const published = serverMessages.filter((m) => m['t'] === 'public')
      expect(published.length).toBeGreaterThanOrEqual(1)
      expect(published[0]).toEqual({
        t: 'public', secret, name: 'Partida de Ana', owner: 'Ana', size: 2048, pvp: false, players: 1, max: 8,
      })
      expect(publicEvents).toContainEqual([true, true, undefined])

      // Un amigo saluda: el latido de actualización avisa 2 jugadores.
      hostSockets[0]!.send(JSON.stringify({ t: 'from', id: 1, data: { description: { type: 'offer', sdp: 'v=0' } } }))
      await Bun.sleep(30)
      const pc = FakePeerConnection.instances.at(-1)!
      const ch = new FakeDataChannel()
      ch.readyState = 'open'
      pc.ondatachannel?.({ channel: ch })
      worker.emit({ type: 'greeted', conn: 3 })
      await Bun.sleep(60)
      expect(serverMessages.some((m) => m['t'] === 'public' && m['players'] === 2)).toBe(true)

      // Despublicar avisa y no frena la partida.
      party.setPublic(false)
      await Bun.sleep(60)
      expect(serverMessages.some((m) => m['t'] === 'unpublic' && m['secret'] === secret)).toBe(true)
      expect(publicEvents).toContainEqual([false, true, undefined])
      expect(pc.closed).toBe(false)

      // Lista llena: aviso de falla y deja de insistir.
      full = true
      party.setPublic(true)
      await Bun.sleep(60)
      expect(publicEvents).toContainEqual([true, false, 'full'])
      const publicCount = serverMessages.filter((m) => m['t'] === 'public').length
      await Bun.sleep(100)
      expect(serverMessages.filter((m) => m['t'] === 'public').length).toBe(publicCount)

      // Tomar la sala avisa taken y la saca de la lista en la interfaz.
      hostSockets[0]!.send(JSON.stringify({ t: 'taken' }))
      await Bun.sleep(40)
      expect(states.at(-1)).toBe('taken')
      expect(publicEvents.at(-1)).toEqual([false, true, undefined])
      local.close()
    } finally {
      party.close()
      expect(worker.terminated).toBe(true)
      await sig.stop(true)
    }
  }).finally(() => {
    ;(globalThis as { Worker?: unknown }).Worker = prevWorker
    ;(globalThis as { document?: unknown }).document = prevDoc
  })
})

test('partyPageBase y localKindOf distinguen internet, localhost y red local', () => {
  expect(partyPageBase('https://amon-7bk.pages.dev/', 'http://localhost:28920/?prueba=1')).toBe('https://amon-7bk.pages.dev')
  expect(partyPageBase(null, 'http://192.168.1.55:28920/?calidad=media')).toBe('http://192.168.1.55:28920')
  expect(partyPageBase('', 'https://ejemplo.com/amon/index.html?x=1')).toBe('https://ejemplo.com/amon')
  expect(localKindOf('http://localhost:28920')).toBe('localhost')
  expect(localKindOf('http://127.0.0.1:28920')).toBe('localhost')
  expect(localKindOf('http://[::1]:28920')).toBe('localhost')
  expect(localKindOf('http://192.168.0.15:28920')).toBe('lan')
  expect(localKindOf('http://10.0.0.5:28920')).toBe('lan')
  expect(localKindOf('http://172.16.4.2:28920')).toBe('lan')
  expect(localKindOf('http://172.31.255.1:28920')).toBe('lan')
  expect(localKindOf('http://172.32.0.1:28920')).toBe('')
  expect(localKindOf('https://amon-7bk.pages.dev')).toBe('')
  expect(localKindOf('http://[fe80::1]:28920')).toBe('lan')
  expect(localKindOf('http://[fc12::1]:28920')).toBe('lan')
  expect(localKindOf('http://[fd00::1]:28920')).toBe('lan')
  expect(localKindOf('https://fdroid.org')).toBe('')
  expect(localKindOf('https://fc-club.example')).toBe('')
})

function makeRejectAndClosePacket(conn: number, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(1 + 8 + payload.length + 8)
  out[0] = 1
  const view = new DataView(out.buffer)
  view.setUint32(1, conn, true)
  view.setUint32(5, payload.length, true)
  out.set(payload, 9)
  const at = 9 + payload.length
  view.setUint32(at, conn, true)
  view.setUint32(at + 4, CLOSE_MARK, true)
  return out
}

test('Party: reconexión de señalización no colisiona id=1 con amigo ya conectado', async () => {
  const prevWorker = (globalThis as { Worker?: unknown }).Worker
  const prevDoc = (globalThis as { document?: unknown }).document
  ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
  ;(globalThis as { document?: unknown }).document = { baseURI: 'http://127.0.0.1/' }

  await withFakeRtc(async () => {
    const secret = '66'.repeat(32)
    const room = roomOfSecret(secret)!
    let sockets: { send(text: string): void; close(): void }[] = []
    const sig = Bun.serve({
      port: 0,
      fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response('', { status: 400 }) },
      websocket: {
        open(ws) { sockets.push(ws) },
        message(ws, raw) {
          if (typeof raw !== 'string') return
          const msg = JSON.parse(raw) as { t: string; secret?: string }
          if (msg.t === 'host' && msg.secret === secret) ws.send(JSON.stringify({ t: 'ready' }))
        },
        close(ws) { sockets = sockets.filter((s) => s !== ws) },
      },
    })

    const party = new Party({
      module: {} as WebAssembly.Module,
      rules: { seed: 7, size: 2048, players: 8 },
      room,
      secret,
      onFailed: () => {},
    })
    try {
      party.publish(`ws://127.0.0.1:${sig.port}/signal/${room}`, secret)
      await Bun.sleep(60)
      expect(sockets.length).toBe(1)

      // Amigo 1 entra con id=1 y abre el canal WebRTC.
      sockets[0]!.send(JSON.stringify({ t: 'from', id: 1, data: { description: { type: 'offer', sdp: 'v=0\r\n#amigo1' } } }))
      await Bun.sleep(30)
      expect(FakePeerConnection.instances.length).toBe(1)
      const pc1 = FakePeerConnection.instances[0]!
      const ch1 = new FakeDataChannel()
      ch1.readyState = 'open'
      pc1.ondatachannel?.({ channel: ch1 })
      expect(party.playerCount).toBe(1)
      expect(pc1.remoteDescriptions.length).toBe(1)

      // Se cae la señalización y reconecta; la sala se recrea y el nuevo amigo vuelve a recibir id=1.
      sockets[0]!.close()
      await Bun.sleep(1250)
      expect(sockets.length).toBe(1)

      sockets[0]!.send(JSON.stringify({ t: 'from', id: 1, data: { description: { type: 'offer', sdp: 'v=0\r\n#amigo2' } } }))
      await Bun.sleep(30)
      // Debe crearse un segundo RTCPeerConnection sin tocar al primero.
      expect(FakePeerConnection.instances.length).toBe(2)
      const pc2 = FakePeerConnection.instances[1]!
      expect(pc1.closed).toBe(false)
      expect(pc1.remoteDescriptions.length).toBe(1)
      expect(pc2.remoteDescription?.sdp).toBe('v=0\r\n#amigo2')

      const ch2 = new FakeDataChannel()
      ch2.readyState = 'open'
      pc2.ondatachannel?.({ channel: ch2 })
      expect(party.playerCount).toBe(2)
    } finally {
      party.close()
      await sig.stop(true)
    }
  }).finally(() => {
    ;(globalThis as { Worker?: unknown }).Worker = prevWorker
    ;(globalThis as { document?: unknown }).document = prevDoc
  })
})

test('Party: Peer.onFailed en un amigo conectado libera el plug, el cupo y avisa al Worker', async () => {
  const prevWorker = (globalThis as { Worker?: unknown }).Worker
  const prevDoc = (globalThis as { document?: unknown }).document
  ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
  ;(globalThis as { document?: unknown }).document = { baseURI: 'http://127.0.0.1/' }

  await withFakeRtc(async () => {
    const secret = '77'.repeat(32)
    const room = roomOfSecret(secret)!
    let sockets: { send(text: string): void; close(): void }[] = []
    const sig = Bun.serve({
      port: 0,
      fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response('', { status: 400 }) },
      websocket: {
        open(ws) { sockets.push(ws) },
        message(ws, raw) {
          if (typeof raw !== 'string') return
          const msg = JSON.parse(raw) as { t: string; secret?: string }
          if (msg.t === 'host' && msg.secret === secret) ws.send(JSON.stringify({ t: 'ready' }))
        },
        close(ws) { sockets = sockets.filter((s) => s !== ws) },
      },
    })

    const playerCounts: number[] = []
    const party = new Party({
      module: {} as WebAssembly.Module,
      rules: { seed: 7, size: 2048, players: 8 },
      room,
      secret,
      onPlayers: (count) => { playerCounts.push(count) },
      onFailed: () => {},
    })
    const worker = FakeWorker.last!
    try {
      party.join({ open: () => {}, message: () => {}, closed: () => {} })
      party.publish(`ws://127.0.0.1:${sig.port}/signal/${room}`, secret)
      await Bun.sleep(60)

      // Amigo 1 saludado y Amigo 2 todavía esperando saludo.
      sockets[0]!.send(JSON.stringify({ t: 'from', id: 1, data: { description: { type: 'offer', sdp: 'v=0' } } }))
      sockets[0]!.send(JSON.stringify({ t: 'from', id: 2, data: { description: { type: 'offer', sdp: 'v=0' } } }))
      await Bun.sleep(30)
      const pc1 = FakePeerConnection.instances[0]!
      const pc2 = FakePeerConnection.instances[1]!
      const ch1 = new FakeDataChannel()
      ch1.readyState = 'open'
      pc1.ondatachannel?.({ channel: ch1 })
      const ch2 = new FakeDataChannel()
      ch2.readyState = 'open'
      pc2.ondatachannel?.({ channel: ch2 })

      worker.emit({ type: 'greeted', conn: 3 })
      expect(party.playerCount).toBe(3)
      expect(party.waitingCount).toBe(1)
      expect(playerCounts.at(-1)).toBe(2)

      // Amigo 1 falla por ICE sin disparar ch1.onclose: debe cerrar el plug y avisar close(3).
      pc1.iceConnectionState = 'failed'
      pc1.oniceconnectionstatechange?.()
      expect(pc1.closed).toBe(true)
      expect(ch1.closed).toBe(true)
      expect(party.playerCount).toBe(2)
      expect(playerCounts.at(-1)).toBe(1)
      expect(worker.posted).toContainEqual({ type: 'close', conn: 3 })

      // Amigo 2 (sin saludar) falla por connectionState: libera waitingCount y avisa close(4).
      pc2.connectionState = 'failed'
      pc2.onconnectionstatechange?.()
      expect(pc2.closed).toBe(true)
      expect(ch2.closed).toBe(true)
      expect(party.playerCount).toBe(1)
      expect(party.waitingCount).toBe(0)
      expect(worker.posted).toContainEqual({ type: 'close', conn: 4 })
    } finally {
      party.close()
      await sig.stop(true)
    }
  }).finally(() => {
    ;(globalThis as { Worker?: unknown }).Worker = prevWorker
    ;(globalThis as { document?: unknown }).document = prevDoc
  })
})

test('Party.stop(): espera 150 ms tras Reject + CLOSE_MARK antes de cerrar los canales remotos', async () => {
  const prevWorker = (globalThis as { Worker?: unknown }).Worker
  const prevDoc = (globalThis as { document?: unknown }).document
  ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
  ;(globalThis as { document?: unknown }).document = { baseURI: 'http://127.0.0.1/' }

  await withFakeRtc(async () => {
    const secret = '88'.repeat(32)
    const room = roomOfSecret(secret)!
    let sockets: { send(text: string): void; close(): void }[] = []
    const sig = Bun.serve({
      port: 0,
      fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response('', { status: 400 }) },
      websocket: {
        open(ws) { sockets.push(ws) },
        message(ws, raw) {
          if (typeof raw !== 'string') return
          const msg = JSON.parse(raw) as { t: string; secret?: string }
          if (msg.t === 'host' && msg.secret === secret) ws.send(JSON.stringify({ t: 'ready' }))
        },
        close(ws) { sockets = sockets.filter((s) => s !== ws) },
      },
    })

    const party = new Party({
      module: {} as WebAssembly.Module,
      rules: { seed: 7, size: 2048, players: 8 },
      room,
      secret,
      onFailed: () => {},
    })
    const worker = FakeWorker.last!
    try {
      party.publish(`ws://127.0.0.1:${sig.port}/signal/${room}`, secret)
      await Bun.sleep(60)
      sockets[0]!.send(JSON.stringify({ t: 'from', id: 1, data: { description: { type: 'offer', sdp: 'v=0' } } }))
      await Bun.sleep(30)
      const pc = FakePeerConnection.instances[0]!
      const ch = new FakeDataChannel()
      ch.readyState = 'open'
      pc.ondatachannel?.({ channel: ch })

      let resolved = false
      const stopping = party.stop().then((saved) => { resolved = true; return saved })
      // El Worker manda Reject + CLOSE_MARK y enseguida stopped.
      worker.emit({ type: 'out', packet: makeRejectAndClosePacket(2, new Uint8Array([65, 1, 2])) })
      worker.emit({ type: 'stopped', saved: true })

      // El Reject salió y el canal sigue abierto durante la ventana de 150 ms.
      expect(ch.sent.length).toBe(1)
      expect(ch.closed).toBe(false)
      expect(pc.closed).toBe(false)
      expect(resolved).toBe(false)

      await Bun.sleep(50)
      expect(ch.closed).toBe(false)
      expect(resolved).toBe(false)

      const saved = await stopping
      expect(saved).toBe(true)
      expect(ch.closed).toBe(true)
      expect(pc.closed).toBe(true)
      expect(worker.terminated).toBe(true)
    } finally {
      party.close()
      await sig.stop(true)
    }
  }).finally(() => {
    ;(globalThis as { Worker?: unknown }).Worker = prevWorker
    ;(globalThis as { document?: unknown }).document = prevDoc
  })
})

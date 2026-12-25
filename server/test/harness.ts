/** Servidor de juego en memoria: el tiempo avanza cuando el test lo dice. */
import { PROTOCOL_VERSION, TICK_HZ, WORLDGEN_VERSION } from '@amon/shared/config'
import { EYE_HEIGHT } from '@amon/shared/sim'
import { decodeServer, encodeClient } from '@amon/shared/protocol'
import type { ClientMessage, ServerMessage } from '@amon/shared/protocol'
import { createWorld, sitesOf } from '@amon/shared/worldgen'
import type { World } from '@amon/shared/worldgen'
import { GameServer } from '../src/game/server.ts'
import type { GameOptions } from '../src/game/server.ts'
import type { Player } from '../src/game/entities.ts'
import type { Connection, Session } from '../src/game/session.ts'
import type { Store } from '../src/store.ts'

export const TICK = 1000 / TICK_HZ
export const SEED = 7
export const SIZE = 2048
/** Lejos de cero, para que nadie confunda la hora del servidor con la de la máquina. */
const START = 5_000_000

let shared: World | null = null
export function testWorld(): World {
  return (shared ??= createWorld({ seed: SEED, size: SIZE }))
}

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>
type Sent<T extends ClientMessage['type']> = Omit<Extract<ClientMessage, { type: T }>, 'type'>

export class Client implements Connection {
  readonly inbox: ServerMessage[] = []
  readonly session: Session
  readonly host: Harness
  buffered = 0
  closed = false
  bytes = 0
  private seq = 0
  private shot = 0

  constructor(host: Harness) {
    this.host = host
    this.session = host.game.connect(this, host.now)
  }

  send(bytes: Uint8Array): void {
    this.bytes += bytes.length
    const message = decodeServer(bytes)
    if (!message) throw new Error('el servidor mandó algo que no se entiende')
    this.inbox.push(message)
  }
  close(): void { this.closed = true }
  bufferedBytes(): number { return this.buffered }

  raw(bytes: Uint8Array): void { this.host.game.receive(this.session, bytes, this.host.now) }
  say<T extends ClientMessage['type']>(type: T, fields: Sent<T>): void {
    this.raw(encodeClient({ type, ...fields } as unknown as ClientMessage))
  }
  input(buttons = 0, yaw = 0, pitch = 0): void { this.say('Input', { seq: ++this.seq, buttons, yaw, pitch }) }

  /** Dispara hacia un punto desde los ojos (o desde `from`). */
  fireAt(x: number, y: number, z: number, from = this.eyes, time = Math.floor(this.host.game.core.time) >>> 0): void {
    const d = Math.hypot(x - from.x, y - from.y, z - from.z)
    const dir = { x: (x - from.x) / d, y: (y - from.y) / d, z: (z - from.z) / d }
    this.say('Fire', { shotId: ++this.shot, origin: from, dir, time })
  }

  get player(): Player {
    const { player } = this.session
    if (!player) throw new Error('no entró')
    return player
  }
  get eyes(): { x: number; y: number; z: number } {
    const { x, y, z } = this.player.state
    return { x, y: y + EYE_HEIGHT, z }
  }

  all<T extends ServerMessage['type']>(type: T): Of<T>[] {
    return this.inbox.filter((m): m is Of<T> => m.type === type)
  }
  last<T extends ServerMessage['type']>(type: T): Of<T> {
    const found = this.all(type).at(-1)
    if (!found) throw new Error(`no llegó ${type}`)
    return found
  }
  /** Códigos de respuesta, en orden. */
  codes(): number[] { return this.all('ActionResult').map((m) => m.code) }
  clear(): void { this.inbox.length = 0 }

  /** Lo pone parado en un lugar, con su sector listo. */
  place(x: number, z: number, yaw = 0): void {
    const { player } = this
    const { terrain } = this.host.game.core
    do {
      terrain.want(x, z)
      terrain.pump(1000)
    } while (terrain.pending > 0)
    Object.assign(player.state, { x, z, y: terrain.ground(x, z), vx: 0, vy: 0, vz: 0, grounded: true })
    player.yaw = yaw
    player.history.clear()
  }
  select(slot: number): void {
    this.say('SelectSlot', { slot })
    this.host.run(1000)
    this.clear()
  }
}

export function token(n: number): Uint8Array {
  return new Uint8Array(32).fill(n)
}

export class Harness {
  readonly game: GameServer
  now = START

  constructor(options: Partial<GameOptions> = {}, store: Store | null = null, random: () => number = () => 0.5) {
    this.game = new GameServer(
      { name: 'Prueba', maxPlayers: 50, password: '', pvp: true, gatherRate: 1, dayLength: 60, kit: 'prueba', admins: [], ...options },
      { world: testWorld(), store, now: START, random },
    )
  }

  /** Avanza el tiempo; `each` corre antes de cada paso. */
  run(ms: number, each?: (i: number) => void): void {
    for (let i = 0; i < Math.round(ms / TICK); i++) {
      this.now += TICK
      each?.(i)
      this.game.step(this.now)
    }
  }

  hello(name: string, tokenByte: number, extra: Partial<Sent<'Hello'>> = {}): Client {
    const client = new Client(this)
    client.say('Hello', {
      protocol: PROTOCOL_VERSION, worldgen: WORLDGEN_VERSION, name, token: token(tokenByte), password: '', ...extra,
    })
    return client
  }

  /** Entra y queda parado en el llano, corrido `dx`, `dz` del centro. */
  join(name: string, tokenByte: number, dx = 0, dz = 0): Client {
    const client = this.hello(name, tokenByte)
    client.place(FLAT.x + dx, FLAT.z + dz)
    this.run(100)
    client.clear()
    return client
  }
}

/** El sitio más ancho: llano y sin árboles. */
export const FLAT = sitesOf(testWorld()).reduce((a, b) => (b.radius > a.radius ? b : a))

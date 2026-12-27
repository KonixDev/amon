/**
 * Un jugador sin gráficos: habla el protocolo real, predice su cuerpo con `stepPlayer` como el cliente
 * y sabe solo lo que el servidor le contó. Qué hacer en cada paso lo decide su comportamiento.
 */
import { INPUT_HZ, PROTOCOL_VERSION } from '@amon/shared/config'
import { BANDAGE_USE_MS, BELT_SLOTS, MAX_HP, countItem, createInventory, weaponOf } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { ActionKind, EntityKind, ItemId, PlayerFlag, decodeServer, encodeClient } from '@amon/shared/protocol'
import type { ClientMessage, PlayerSnapshot, SelfState, ServerMessage, Vec3 } from '@amon/shared/protocol'
import { createPlayerState, eyeHeight, restorePlayer, stepPlayer } from '@amon/shared/sim'
import type { PlayerInput, PlayerState } from '@amon/shared/sim'
import { WORLDGEN_VERSION } from '../../mundo.ts'
import type { WorldParams } from '../../mundo.ts'
import { Metrics, actionName, addTo, codeName } from './metrics.ts'
import { BotWorld } from './world.ts'
import type { SharedWorld } from './world.ts'

const DT = 1 / INPUT_HZ
const STEP_MS = 1000 / INPUT_HZ
/** Pasos atrasados que se recuperan juntos: menos que la ráfaga de 6 que acepta el servidor. */
const MAX_CATCH_UP = 4
const PING_EVERY_MS = 1000
/** Menos que esto es el mismo lugar (igual que el cliente). */
const SAME_PLACE = 1e-4
/** Aire sobre los tiempos de las armas, para que el vaivén de la red no los vuelva rechazos. */
const MARGIN_MS = 60
const RESPAWN_AFTER_MS = 1500
const HEAL_BELOW = 60

/** Lo que decide un comportamiento para un paso. `act` corre después de moverse, desde la posición nueva. */
export interface Intent extends PlayerInput { act?: () => void }
export type Behavior = (bot: Bot, now: number) => Intent

interface NumberedInput extends PlayerInput { seq: number }

export interface BotOptions {
  name: string
  mode: string
  url: string
  password: string
  token: Uint8Array
  /** Semilla de sus decisiones. */
  seed: number
  behavior: Behavior
  /** El mundo se genera una vez por proceso. */
  worldFor: (params: WorldParams) => SharedWorld
}

export class Bot {
  readonly name: string
  readonly mode: string
  readonly metrics = new Metrics()
  readonly players = new Map<number, PlayerSnapshot>()
  readonly bags = new Map<number, Vec3>()
  readonly state: PlayerState = createPlayerState(0, 0, 0)
  id = 0
  hp = MAX_HP
  dead = false
  inventory: Inventory = createInventory()
  selected = 0
  /** Hora del servidor del último `Snapshot`: el instante que el bot «está viendo». Se devuelve tal cual (u32, da la vuelta): no se compara. */
  seenAt = 0
  /** Desde cuándo se puede usar lo que tiene en la mano. */
  readyAt = 0
  enteredAt: number | null = null
  leftAt: number | null = null
  /** Por qué se cortó sin que lo pidiera; `null` si sigue o si se fue solo. */
  dropped: string | null = null
  private readonly options: BotOptions
  private socket: WebSocket | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private known: BotWorld | null = null
  private leaving = false
  private rejected = ''
  private seq = 0
  private shot = 0
  private pending: NumberedInput[] = []
  /**
   * Prediciendo. Al entrar y al reaparecer el servidor puede tardar unos pasos en generar el suelo y
   * el jugador espera: hasta que apoya, se sigue al servidor sin adivinar.
   */
  private predicting = false
  private nextStep = 0
  private nextPing = 0
  private nextRespawn = 0
  private nextHeal = 0
  private nextSelect = 0
  private rng: number

  constructor(options: BotOptions) {
    this.options = options
    this.name = options.name
    this.mode = options.mode
    this.rng = options.seed >>> 0
  }

  get world(): BotWorld {
    if (!this.known) throw new Error('el bot todavía no entró')
    return this.known
  }
  get online(): boolean {
    return this.enteredAt !== null && this.leftAt === null
  }
  get eyes(): Vec3 {
    return { x: this.state.x, y: this.state.y + eyeHeight(this.state), z: this.state.z }
  }
  /** 0–1, repetible con la misma semilla. */
  random(): number {
    this.rng = (this.rng + 0x6d2b79f5) >>> 0
    let t = Math.imul(this.rng ^ (this.rng >>> 15), this.rng | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  count(item: ItemId): number {
    return countItem(this.inventory, item)
  }

  // ───────────────────────────── conexión ─────────────────────────────

  connect(): void {
    const socket = new WebSocket(this.options.url)
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.onopen = () => {
      const { token, password } = this.options
      this.send({ type: 'Hello', protocol: PROTOCOL_VERSION, worldgen: WORLDGEN_VERSION, name: this.name, token, password })
    }
    socket.onmessage = ({ data }: MessageEvent) => {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(0)
      this.metrics.bytesDown += bytes.length
      const message = decodeServer(bytes)
      if (message) this.receive(message, performance.now())
      else this.metrics.unreadable++
    }
    socket.onclose = ({ code }: CloseEvent) => {
      if (this.timer) clearTimeout(this.timer)
      this.leftAt ??= performance.now()
      if (!this.leaving) this.dropped ??= this.rejected || `se cortó (${code})`
    }
  }

  leave(): void {
    this.leaving = true
    this.leftAt ??= performance.now()
    if (this.timer) clearTimeout(this.timer)
    this.socket?.close()
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return
    const bytes = encodeClient(message)
    this.metrics.bytesUp += bytes.length
    if (message.type in ActionKind) addTo(this.metrics.sent, message.type)
    this.socket.send(bytes)
  }

  private receive(message: ServerMessage, now: number): void {
    const { metrics } = this
    switch (message.type) {
      case 'Welcome':
        this.known = new BotWorld(this.options.worldFor({ seed: message.seed, size: message.size }))
        this.id = message.playerId
        Object.assign(this.state, createPlayerState(message.pos.x, message.pos.y, message.pos.z))
        // Los sectores de alrededor se generan ahora y no en medio de un paso.
        for (let dx = -64; dx <= 64; dx += 64) for (let dz = -64; dz <= 64; dz += 64) this.known.ground(message.pos.x + dx, message.pos.z + dz)
        this.enteredAt = performance.now()
        this.nextStep = this.enteredAt
        this.nextPing = this.enteredAt + this.random() * PING_EVERY_MS
        this.loop()
        return
      case 'Reject':
        this.rejected = `rechazado (${message.code}): ${message.detail}`
        return
      case 'Snapshot':
        this.seenAt = message.time
        this.hp = message.self.hp
        this.players.clear()
        for (const player of message.players) this.players.set(player.id, player)
        this.reconcile(message.self, message.ackSeq, now)
        return
      case 'EntityEnter':
        if (message.kind !== EntityKind.Bag) return
        metrics.bagsSeen++
        this.bags.set(message.id, message.pos)
        return
      case 'EntityLeave': this.bags.delete(message.id); return
      case 'BuildAdd':
        for (const piece of message.pieces) this.world.addPiece(piece)
        return
      case 'BuildRemove': this.world.removePiece(message.id); return
      case 'ResourceState':
        for (const { resourceId, hp } of message.resources) this.world.setResource(resourceId, hp)
        return
      case 'Inventory':
        this.inventory = message.slots
        this.selected = message.selected
        return
      case 'Gathered':
        if (message.item === ItemId.Wood) metrics.wood += message.count
        return
      case 'HitConfirm': if (message.killed) metrics.kills++; return
      case 'Death': metrics.deaths++; return
      case 'ActionResult':
        addTo(metrics.results[actionName(message.action)] ??= {}, codeName(message.code))
        return
      case 'Pong':
        if (now >= message.clientTime) metrics.rtts.push(now - message.clientTime)
        return
      default:
    }
  }

  // ───────────────────────────── cuerpo ─────────────────────────────

  private reconcile(self: SelfState, ackSeq: number, now: number): void {
    const wasDead = this.dead
    this.dead = (self.flags & PlayerFlag.Dead) !== 0
    if (this.dead && !wasDead) this.nextRespawn = now + RESPAWN_AFTER_MS
    if (wasDead && !this.dead) {
      this.metrics.respawns++
      this.readyAt = now + 1000
    }
    let confirmed = 0
    while (confirmed < this.pending.length && this.pending[confirmed].seq <= ackSeq) confirmed++
    this.pending.splice(0, confirmed)
    const { state } = this
    const { x, y, z } = state
    restorePlayer(state, self)
    const settled = (self.flags & (PlayerFlag.Grounded | PlayerFlag.InWater)) !== 0
    if (this.dead || wasDead || !(this.predicting || settled)) {
      this.predicting = false
      return
    }
    for (const input of this.pending) stepPlayer(state, input, DT, this.world)
    const error = Math.hypot(state.x - x, state.y - y, state.z - z)
    if (this.predicting && error >= SAME_PLACE) {
      this.metrics.corrections++
      this.metrics.worstCorrection = Math.max(this.metrics.worstCorrection, error)
    }
    this.predicting = true
  }

  private loop(): void {
    const now = performance.now()
    for (let done = 0; done < MAX_CATCH_UP && this.nextStep <= now; done++) {
      this.step(now)
      this.nextStep += STEP_MS
    }
    if (this.nextStep <= now) {
      const late = Math.floor((now - this.nextStep) / STEP_MS) + 1
      this.metrics.lateSteps += late
      this.nextStep += late * STEP_MS
    }
    this.timer = setTimeout(() => this.loop(), Math.max(0, this.nextStep - performance.now()))
  }

  private step(now: number): void {
    if (now >= this.nextPing) {
      this.nextPing = now + PING_EVERY_MS
      this.send({ type: 'Ping', clientTime: performance.now() })
    }
    const playing = this.predicting && !this.dead
    const intent: Intent = playing ? this.options.behavior(this, now) : { buttons: 0, yaw: 0, pitch: 0 }
    const input: NumberedInput = {
      seq: ++this.seq, buttons: intent.buttons, yaw: Math.fround(intent.yaw), pitch: Math.fround(intent.pitch),
    }
    this.pending.push(input)
    this.send({ type: 'Input', ...input })
    if (playing) {
      const { x, z } = this.state
      stepPlayer(this.state, input, DT, this.world)
      this.metrics.walked += Math.hypot(this.state.x - x, this.state.z - z)
      intent.act?.()
      this.heal(now)
    } else if (this.dead && now >= this.nextRespawn) {
      this.nextRespawn = now + 1000
      this.send({ type: 'Respawn' })
    }
  }

  // ───────────────────────────── acciones ─────────────────────────────

  /** Pide tener `item` en la mano. `true` cuando ya se puede usar. */
  equip(item: ItemId, now: number): boolean {
    if (this.inventory[this.selected].item === item) return now >= this.readyAt
    const slot = this.inventory.findIndex((s, i) => i < BELT_SLOTS && s.item === item)
    if (slot >= 0 && now >= this.nextSelect) {
      this.nextSelect = now + 500
      this.readyAt = Math.max(this.readyAt, now + (weaponOf(item)?.deployMs ?? 0) + MARGIN_MS)
      this.send({ type: 'SelectSlot', slot })
    }
    return false
  }

  /** Lo que tiene cargado el arma de la mano. */
  get loaded(): number {
    return this.inventory[this.selected].extra
  }

  private busy(ms: number): void {
    this.readyAt = performance.now() + ms + MARGIN_MS
  }

  swing(yaw: number, pitch: number): void {
    this.busy(weaponOf(this.inventory[this.selected].item)?.intervalMs ?? 0)
    this.send({ type: 'Swing', yaw, pitch, time: this.seenAt })
  }

  fireAt({ x, y, z }: Vec3): void {
    const origin = this.eyes
    const length = Math.hypot(x - origin.x, y - origin.y, z - origin.z)
    const def = weaponOf(this.inventory[this.selected].item)
    if (def?.kind !== 'ranged' || !(length > 0)) return
    this.busy(def.intervalMs + (def.autoReload ? def.reloadMs : 0))
    const dir = { x: (x - origin.x) / length, y: (y - origin.y) / length, z: (z - origin.z) / length }
    this.send({ type: 'Fire', shotId: ++this.shot, origin, dir, time: this.seenAt })
  }

  reload(): void {
    const def = weaponOf(this.inventory[this.selected].item)
    this.busy(def?.kind === 'ranged' ? def.reloadMs : 0)
    this.send({ type: 'Reload' })
  }

  build(request: Omit<Extract<ClientMessage, { type: 'Build' }>, 'type'>): void {
    this.send({ type: 'Build', ...request })
  }

  interact(entityId: number): void {
    this.send({ type: 'Interact', entityId })
  }

  private heal(now: number): void {
    if (this.hp >= HEAL_BELOW || now < this.nextHeal) return
    const slot = this.inventory.findIndex((s) => s.item === ItemId.Bandage)
    if (slot < 0) return
    this.nextHeal = now + BANDAGE_USE_MS + 500
    this.send({ type: 'UseItem', slot })
  }
}

/** Una partida: une red, predicción, dibujo, sonido e interfaz. */
import { INTERP_DELAY_MS } from '@amon/shared/config'
import {
  INTERACT_RANGE, applySpread, createFireState, createInventory, healOf, isFirearm, rangedOf, selectSlot, startReload, tickFire,
  tryFire, trySwing, weaponOf,
} from '@amon/shared/game'
import type { FireResult, FireState, Occupant } from '@amon/shared/game'
import { ActionCode, ActionKind, Button, EntityKind, HitZone, ImpactKind, ItemId, PieceKind, PlayerFlag } from '@amon/shared/protocol'
import type { ServerMessage } from '@amon/shared/protocol'
import { eyeHeight } from '@amon/shared/sim'
import { Connection } from '../net/connection.ts'
import type { Credentials, Welcome } from '../net/connection.ts'
import { unwrapTime } from '../net/clock.ts'
import { createRenderer } from '../render/api.ts'
import type { GameRenderer, Quality, RenderStats } from '../render/api.ts'
import { createEntities } from '../render/entities/api.ts'
import type { GameEntities } from '../render/entities/api.ts'
import { Controls, lock as lockCanvas } from './controls.ts'
import type { Action } from './controls.ts'
import { PoseBuffer, createPose } from './interpolation.ts'
import type { Pose } from './interpolation.ts'
import { PLAN_PIECES, previewPlacement } from './placement.ts'
import type { Preview } from './placement.ts'
import { Predictor, STEP } from './prediction.ts'
import { Projectiles } from './projectiles.ts'
import { Sounds } from './sounds.ts'
import type { SoundName } from './sounds.ts'
import type { UiStore } from './state.ts'
import { ClientWorld } from './world.ts'

const FOV = 75
const FOV_AIM = 52
/** Más atraso que esto en un cuadro (pestaña escondida) no se recupera: el servidor igual lo descartaría. */
const MAX_CATCH_UP = 0.2
const BUILD_COOLDOWN_MS = 300
const ROTATE = Math.PI / 4
/** Los demás que dejaron de venir en los estados se esconden. */
const STALE_MS = 1500
const IMPACT_SOUND: Record<ImpactKind, SoundName> = {
  [ImpactKind.Dirt]: 'dirt', [ImpactKind.Wood]: 'wood', [ImpactKind.Stone]: 'stone', [ImpactKind.Metal]: 'metal', [ImpactKind.Flesh]: 'flesh',
}

/** Los perdigones pegan todos juntos: suena uno. */
const SAME_HIT_MS = 40

function shotSound(item: ItemId): SoundName {
  if (!isFirearm(item)) return 'bow'
  if (item === ItemId.BoltRifle) return 'rifle'
  return item === ItemId.Shotgun || item === ItemId.PipePistol ? 'shotgun' : 'pistol'
}

interface Remote { name: string; buffer: PoseBuffer; pose: Pose; seen: boolean; walked: number }
export interface Marks { enter: number; world: number | null; sector: number | null; playable: number | null }
export interface JoinOptions { url: string; credentials: Credentials; quality: Quality; scripted: boolean; container: HTMLElement }

export class GameSession {
  readonly controls: Controls
  readonly sounds = new Sounds()
  readonly marks: Marks = { enter: performance.now(), world: null, sector: null, playable: null }
  readonly world = new ClientWorld(() => this.renderer)
  readonly predictor = new Predictor()
  playerId = 0
  lastDeath: Extract<ServerMessage, { type: 'Death' }> | null = null
  private readonly connection: Connection
  private renderer: GameRenderer | null = null
  private entities: GameEntities | null = null
  private projectiles: Projectiles | null = null
  private canvas: HTMLCanvasElement | null = null
  private params: { seed: number; size: number } | null = null
  private readonly remotes = new Map<number, Remote>()
  private readonly bags = new Map<number, { x: number; y: number; z: number }>()
  private readonly resources = new Map<number, number>()
  private inventory = createInventory()
  private fire: FireState = createFireState(this.inventory, 0, 0)
  private selectedAt = -Infinity
  private shotId = 1
  private dead = false
  private sawDead = false
  /** Hora del último estado, sin la vuelta del u32: uno más viejo no puede matar ni revivir a nadie. */
  private stateTime = 0
  private running = false
  private disposed = false
  private last = 0
  private accumulator = 0
  private readonly view = { x: 0, y: 0, z: 0, eyes: 1.65 }
  private fov = FOV
  private shake = 0
  private walked = 0
  private wasGrounded = true
  private piece: PieceKind = PieceKind.Foundation
  private turn = 0
  private preview: Preview | null = null
  private builtAt = -Infinity
  private readonly heard = new Map<SoundName, number>()
  private lastYaw = 0
  private lastPitch = 0
  private keys = 1
  private readonly abort = new AbortController()

  constructor(private readonly options: JoinOptions, private readonly ui: UiStore, private readonly onEnd: () => void) {
    this.controls = new Controls({
      action: (action) => { this.act(action) },
      locked: (locked) => { this.ui.set({ locked }) },
    })
    this.connection = new Connection(options.url, options.credentials, {
      welcome: (message) => { void this.welcome(message) },
      message: (message) => { this.receive(message) },
      rejected: (code, detail) => { this.end({ type: 'reject', code, detail }) },
      retrying: (attempt) => { this.ui.set({ retry: attempt }) },
      failed: () => { this.end({ type: 'offline' }) },
    })
  }

  start(): void {
    this.ui.set({ screen: 'loading', error: null, step: 'connect', fraction: 0, retry: 0, scripted: this.options.scripted })
    this.sounds.start()
    this.connection.connect()
  }

  private end(error: NonNullable<UiStore['value']['error']>): void {
    this.dispose()
    this.ui.set({ screen: 'entry', error, retry: 0, locked: false, panel: 'none', death: null })
    this.onEnd()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.running = false
    this.abort.abort()
    this.connection.close()
    this.controls.detach()
    this.sounds.dispose()
    this.renderer?.dispose()
    this.canvas?.remove()
  }

  // ——— Entrada ———

  private async welcome(m: Welcome): Promise<void> {
    this.playerId = m.playerId
    this.predictor.reset(m.pos.x, m.pos.y, m.pos.z)
    this.shotId = 1
    this.dead = false
    this.sawDead = false
    this.stateTime = m.time
    this.selectedAt = -Infinity
    this.remotes.clear()
    this.bags.clear()
    this.world.clearPieces()
    this.projectiles?.clear()
    this.entities?.clear()
    // El servidor vuelve a mandar lo talado; lo que creció mientras tanto no, así que arranca entero.
    for (const id of this.resources.keys()) this.renderer?.setResource(id, 255)
    this.resources.clear()
    this.ui.set({ retry: 0, death: null })
    this.renderer?.setDayTime(m.dayTime)
    if (this.params) {
      if (this.params.seed === m.seed && this.params.size === m.size) return
      // Otro mundo en la misma dirección: se carga de nuevo.
      this.running = false
      this.renderer?.dispose()
      this.canvas?.remove()
      this.renderer = null
    }
    this.params = { seed: m.seed, size: m.size }
    this.world.size = m.size
    this.controls.look(m.yaw, 0)
    await this.load(m)
  }

  private async load(m: Welcome): Promise<void> {
    this.ui.set({ screen: 'loading', step: 'world', fraction: 0 })
    const canvas = document.createElement('canvas')
    canvas.className = 'world'
    this.options.container.prepend(canvas)
    this.canvas = canvas
    const [renderer, entities] = await Promise.all([createRenderer(), createEntities()])
    if (this.disposed) return
    renderer.entities = entities
    renderer.setDayTime(m.dayTime)
    renderer.setCamera(m.pos.x, m.pos.y + 1.65, m.pos.z, m.yaw, 0, FOV)
    this.renderer = renderer
    this.entities = entities
    this.projectiles = new Projectiles(entities)
    // Lo que llegó mientras se descargaba el código del dibujo.
    for (const [id, hp] of this.resources) renderer.setResource(id, hp)
    for (const p of this.world.allPieces()) entities.setPiece(p.id, p.piece, p.pos.x, p.pos.y, p.pos.z, p.yaw, p.tier, p.state)
    for (const [id, bag] of this.bags) entities.setBag(id, bag.x, bag.y, bag.z)
    const started = performance.now()
    try {
      await renderer.init(canvas, { seed: m.seed, size: m.size }, this.options.quality, (step, fraction) => {
        if (!this.disposed && this.renderer === renderer) this.ui.set({ step, fraction })
      })
    } catch (error) {
      console.error(error)
      if (!this.disposed) this.end({ type: 'webgl' })
      return
    }
    if (this.disposed || this.renderer !== renderer) return
    const { marks } = renderer.stats()
    const at = (ms: number | null): number | null => (ms === null ? null : started + ms)
    Object.assign(this.marks, { world: at(marks.world), sector: at(marks.sector), playable: performance.now() })
    this.attach(canvas)
    this.ui.set({ screen: 'game' })
    this.running = true
    this.last = performance.now()
    requestAnimationFrame(this.loop)
  }

  private attached = false
  private attach(canvas: HTMLCanvasElement): void {
    this.controls.attach(canvas)
    if (this.attached) return
    this.attached = true
    window.addEventListener('resize', () => { this.renderer?.resize() }, { signal: this.abort.signal })
  }

  // ——— Mensajes ———

  private receive(m: Exclude<ServerMessage, { type: 'Welcome' | 'Reject' | 'Pong' }>): void {
    const now = performance.now()
    switch (m.type) {
      case 'Snapshot': {
        const time = unwrapTime(this.stateTime, m.time)
        if (time < this.stateTime) return
        this.stateTime = time
        this.updateSelf(m)
        for (const p of m.players) {
          if (p.id !== this.playerId) this.remote(p.id).buffer.push(time, p)
        }
        return
      }
      case 'EntityEnter':
        if (m.kind === EntityKind.Player) {
          if (m.id === this.playerId) return
          this.forget(m.id)
          this.remote(m.id).name = m.name
        } else if (m.kind === EntityKind.Bag) {
          this.bags.set(m.id, m.pos)
          this.entities?.setBag(m.id, m.pos.x, m.pos.y, m.pos.z)
        } else this.projectiles?.enter(m.id, m.item, m.pos, m.vel, now)
        return
      case 'EntityLeave':
        this.forget(m.id)
        if (this.bags.delete(m.id)) this.entities?.removeBag(m.id)
        this.projectiles?.leave(m.id, now)
        return
      case 'BuildAdd':
        for (const p of m.pieces) {
          this.world.addPiece(p)
          this.entities?.setPiece(p.id, p.piece, p.pos.x, p.pos.y, p.pos.z, p.yaw, p.tier, p.state)
          // De a una es alguien construyendo; de a muchas, lo que ya estaba.
          if (m.pieces.length === 1 && this.running) this.sounds.play('build', p.pos)
        }
        return
      case 'BuildUpdate': {
        const piece = this.world.piece(m.id)
        if (!piece) return
        this.world.addPiece({ ...piece, hp: m.hp, tier: m.tier, state: m.state })
        this.entities?.setPiece(piece.id, piece.piece, piece.pos.x, piece.pos.y, piece.pos.z, piece.yaw, m.tier, m.state)
        return
      }
      case 'BuildRemove': {
        this.world.removePiece(m.id)
        this.entities?.removePiece(m.id)
        return
      }
      case 'ResourceState':
        for (const { resourceId, hp } of m.resources) {
          if (hp === 255) this.resources.delete(resourceId)
          else this.resources.set(resourceId, hp)
          this.renderer?.setResource(resourceId, hp)
        }
        return
      case 'Inventory': {
        this.inventory = m.slots
        // Lo que se acaba de elegir acá todavía puede estar viajando.
        const slot = now - this.selectedAt > 1000 ? m.selected : this.fire.slot
        this.fire = tickFire(selectSlot(this.fire, this.inventory, slot, now), this.inventory, now).state
        this.ui.set({ inventory: this.inventory, selected: this.fire.slot })
        return
      }
      case 'ShotFx': {
        if (m.shooterId === this.playerId) return
        const ranged = rangedOf(m.item)
        this.entities?.playerUsed(m.shooterId, ranged !== null)
        this.sounds.play(ranged ? shotSound(m.item) : 'swing', m.origin)
        return
      }
      case 'ImpactFx':
        this.entities?.impact(m.kind, m.pos.x, m.pos.y, m.pos.z)
        this.playHit(IMPACT_SOUND[m.kind], now, m.pos)
        return
      case 'HitConfirm':
        this.ui.set({ hit: { key: this.keys++, until: now + 350, killed: m.killed, head: m.zone === HitZone.Head } })
        this.playHit('hit', now)
        return
      case 'Hurt':
        this.shake = Math.min(this.shake + 0.35 + m.damage / 80, 1.2)
        this.ui.set({ hurt: [...this.ui.value.hurt, { key: this.keys++, until: now + 1200, angle: m.fromYaw - this.controls.yaw, damage: m.damage }].slice(-4) })
        this.playHit('hurt', now)
        return
      case 'Death':
        this.lastDeath = m
        this.die({ killer: m.killerId === 0 || m.killerId === this.playerId ? '' : m.killerName, item: m.item, distance: m.distance })
        return
      case 'KillFeed':
        this.ui.set({ feed: [...this.ui.value.feed, { ...m, key: this.keys++, until: now + 8000 }].slice(-5) })
        return
      case 'ChatMsg':
        this.ui.set({ chat: [...this.ui.value.chat, { from: m.from, text: m.text, kind: m.kind, key: this.keys++, until: now + 12_000 }].slice(-60) })
        return
      case 'ActionResult':
        this.result(m.action, m.code, now)
        return
      case 'Gathered': {
        const before = this.ui.value.gathered.find((g) => g.item === m.item)
        const rest = this.ui.value.gathered.filter((g) => g !== before)
        this.ui.set({ gathered: [...rest, { key: this.keys++, until: now + 3000, item: m.item, count: m.count + (before?.count ?? 0) }].slice(-5) })
        this.sounds.play('pickup')
        return
      }
      case 'DayTime':
        this.renderer?.setDayTime(m.dayTime)
    }
  }

  private playHit(name: SoundName, now: number, at?: { x: number; y: number; z: number }): void {
    if (now - (this.heard.get(name) ?? -Infinity) < SAME_HIT_MS) return
    this.heard.set(name, now)
    this.sounds.play(name, at)
  }

  private updateSelf(m: Extract<ServerMessage, { type: 'Snapshot' }>): void {
    const { self } = m
    this.ui.set({ hp: self.hp, hunger: self.hunger, thirst: self.thirst })
    if ((self.flags & PlayerFlag.Dead) !== 0) {
      this.sawDead = true
      if (!this.dead) this.die({ killer: '', item: ItemId.None, distance: 0 })
    } else if (this.dead && this.sawDead) {
      this.dead = false
      this.sawDead = false
      this.ui.set({ death: null })
      this.predictor.follow(self, m.ackSeq)
      return
    }
    // Antes de poder jugar tampoco hay nada que predecir.
    if (this.dead || !this.running) this.predictor.follow(self, m.ackSeq)
    else this.predictor.reconcile(self, m.ackSeq, this.world)
  }

  private die(death: NonNullable<UiStore['value']['death']>): void {
    this.dead = true
    this.controls.release()
    this.closePanel()
    if (document.pointerLockElement) document.exitPointerLock()
    this.ui.set({ death, busy: null, build: null })
  }

  private result(action: ActionKind, code: ActionCode, now: number): void {
    if (code === ActionCode.Ok) return
    if (action === ActionKind.UseItem) this.ui.set({ busy: null })
    // Cadencia y «muerto» son carreras normales de la red: no se le cuentan a nadie.
    if (code === ActionCode.TooFast || code === ActionCode.Dead) return
    if (action === ActionKind.Swing || action === ActionKind.SelectSlot || action === ActionKind.Reload) return
    this.ui.set({ notice: { key: this.keys++, until: now + 2500, code } })
  }

  private remote(id: number): Remote {
    let remote = this.remotes.get(id)
    if (!remote) {
      remote = { name: '', buffer: new PoseBuffer(), pose: createPose(), seen: false, walked: 0 }
      this.remotes.set(id, remote)
    }
    return remote
  }

  private forget(id: number): void {
    if (this.remotes.delete(id)) this.entities?.removePlayer(id)
  }

  // ——— Acciones ———

  act(action: Action): void {
    const { panel } = this.ui.value
    if (action.type === 'escape') {
      this.closePanel()
      return
    }
    if (!this.running || this.dead) return
    switch (action.type) {
      case 'inventory':
        if (panel === 'inventory') this.closePanel(true)
        else if (panel === 'none') this.openPanel('inventory')
        return
      case 'chat': this.openPanel('chat'); return
      case 'slot': this.select(action.slot); return
      case 'wheel':
        if (this.fire.item === ItemId.BuildingPlan) this.nextPiece()
        else this.select((this.fire.slot + action.by + 6) % 6)
        return
      case 'piece': if (this.fire.item === ItemId.BuildingPlan) this.nextPiece(); return
      case 'rotate': this.turn = (this.turn + ROTATE) % (Math.PI * 2); return
      case 'reload': this.reload(); return
      case 'interact': this.interact()
    }
  }

  private openPanel(panel: 'inventory' | 'chat'): void {
    this.controls.pause(true)
    this.ui.set({ panel })
    if (document.pointerLockElement) document.exitPointerLock()
  }

  /** `resume` vuelve a tomar el mouse: solo sirve desde una tecla o un clic. */
  closePanel(resume = false): void {
    if (this.ui.value.panel === 'none') return
    this.ui.set({ panel: 'none' })
    this.controls.pause(false)
    if (resume) this.resume()
  }

  /** También desde «Reaparecer», cuando el servidor todavía no contestó: el mouse solo se puede pedir en el clic. */
  resume(): void {
    this.sounds.start()
    if (this.canvas && !this.options.scripted) lockCanvas(this.canvas)
  }

  select(slot: number): void {
    if (this.dead || !Number.isInteger(slot) || slot < 0 || slot > 5) return
    if (slot === this.fire.slot && this.inventory[slot].item === this.fire.item) return
    const now = performance.now()
    if (!this.connection.send({ type: 'SelectSlot', slot })) return
    this.selectedAt = now
    this.fire = selectSlot(this.fire, this.inventory, slot, now)
    this.ui.set({ selected: slot, busy: null })
  }

  private nextPiece(): void {
    this.piece = PLAN_PIECES[(PLAN_PIECES.indexOf(this.piece) + 1) % PLAN_PIECES.length]
  }
  setPiece(piece: PieceKind): void { this.piece = piece }

  reload(): void {
    const result = startReload(this.fire, this.inventory, performance.now())
    if (result.code === ActionCode.Ok && this.connection.send({ type: 'Reload' })) this.apply(result)
  }

  interact(): void {
    const id = this.nearestBag()
    if (id !== null) this.connection.send({ type: 'Interact', entityId: id })
  }

  move(from: number, to: number, count: number): void {
    if (from !== to && count > 0) this.connection.send({ type: 'MoveItem', from, to, count })
  }

  chat(text: string): void {
    const clean = text.trim().slice(0, 200)
    if (clean !== '') this.connection.send({ type: 'Chat', text: clean })
  }

  respawn(): void {
    if (!this.dead) return
    this.connection.send({ type: 'Respawn' })
    this.resume()
  }

  /** Guarda lo que dijo la máquina de disparo y muestra la recarga si empezó una. */
  private apply(result: FireResult): void {
    const before = this.fire.reloadAt
    this.fire = result.state
    if (result.inventory !== this.inventory) {
      this.inventory = result.inventory
      this.ui.set({ inventory: this.inventory })
    }
    const { reloadAt } = this.fire
    if (reloadAt === before) return
    if (reloadAt === null) {
      if (this.ui.value.busy?.item === ItemId.None) this.ui.set({ busy: null })
      return
    }
    const ms = reloadAt - performance.now()
    this.entities?.reload(ms / 1000)
    this.sounds.play('reload')
    this.ui.set({ busy: { key: this.keys++, ms, item: ItemId.None } })
  }

  private nearestBag(): number | null {
    const { x, y, z } = this.predictor.state
    let best: number | null = null
    let nearest = INTERACT_RANGE
    for (const [id, bag] of this.bags) {
      const distance = Math.hypot(bag.x - x, bag.y - y, bag.z - z)
      if (distance >= nearest) continue
      // Hacia donde se mira, o pegada a los pies.
      const ahead = -Math.sin(this.controls.yaw) * (bag.x - x) - Math.cos(this.controls.yaw) * (bag.z - z)
      if (distance > 1 && ahead < distance * 0.3) continue
      nearest = distance
      best = id
    }
    return best
  }

  /** Hora del servidor que se está viendo: con esto se rebobina. */
  private viewTime(now: number): number {
    return Math.max(Math.round(this.connection.clock.now(now) - INTERP_DELAY_MS), 0) >>> 0
  }

  private use(now: number, clicked: boolean): void {
    const { item } = this.fire
    const { yaw, pitch } = this.controls
    if (item === ItemId.BuildingPlan) {
      if (!clicked || !this.preview || now - this.builtAt < BUILD_COOLDOWN_MS) return
      this.builtAt = now
      const { request, result } = this.preview
      if (result.ok) this.connection.send({ type: 'Build', ...request })
      else {
        this.sounds.play('empty')
        this.ui.set({ notice: { key: this.keys++, until: now + 2000, code: result.code } })
      }
      return
    }
    const heal = healOf(item)
    if (heal) {
      if (!clicked || this.ui.value.busy || !this.connection.send({ type: 'UseItem', slot: this.fire.slot })) return
      const key = this.keys++
      this.ui.set({ busy: { key, ms: heal.useMs, item } })
      this.entities?.reload(heal.useMs / 1000)
      setTimeout(() => { if (this.ui.value.busy?.key === key) this.ui.set({ busy: null }) }, heal.useMs)
      return
    }
    const weapon = weaponOf(item)
    if (weapon?.kind === 'melee') {
      const result = trySwing(this.fire, this.inventory, now)
      this.apply(result)
      if (result.code !== ActionCode.Ok) return
      this.connection.send({ type: 'Swing', yaw, pitch, time: this.viewTime(now) })
      this.entities?.swing()
      this.sounds.play('swing')
      return
    }
    const ranged = rangedOf(item)
    if (!ranged || !(clicked || ranged.automatic)) return
    // La automática tira en el paso más cercano a su hora: si no, los pasos de 33 ms le comen cadencia.
    const result = tryFire(this.fire, this.inventory, now, ranged.automatic ? STEP * 500 : 0)
    this.apply(result)
    if (result.code === ActionCode.NoAmmo) {
      if (clicked) this.sounds.play('empty')
      this.reload()
      return
    }
    if (result.code !== ActionCode.Ok) return
    const { state } = this.predictor
    const origin = { x: state.x, y: state.y + eyeHeight(state), z: state.z }
    const flat = Math.cos(pitch)
    const dir = { x: -Math.sin(yaw) * flat, y: Math.sin(pitch), z: -Math.cos(yaw) * flat }
    const shotId = this.shotId
    if (!this.connection.send({ type: 'Fire', shotId, origin, dir, time: this.viewTime(now) })) return
    this.shotId++
    const side = this.ui.value.aiming ? 0.02 : 0.17
    const hand = { x: Math.cos(yaw) * side, y: -0.12, z: -Math.sin(yaw) * side }
    const flying = { x: 0, y: 0, z: 0 }
    for (let pellet = 0; pellet < ranged.pellets; pellet++) {
      applySpread(dir, this.ui.value.aiming ? ranged.spreadAim : ranged.spreadHip, shotId, flying, pellet)
      this.projectiles?.shoot(item, origin, flying, hand, now)
    }
    this.entities?.shoot()
    this.sounds.play(shotSound(item))
    this.controls.look(yaw + (Math.random() * 2 - 1) * ranged.recoilYaw, pitch + ranged.recoilPitch)
  }

  // ——— Pasos y cuadros ———

  private step(now: number): void {
    const { controls, predictor, ui } = this
    const active = !this.dead && this.connection.online
    this.projectiles?.step(STEP, this.world, now)
    if (!active) {
      controls.takeClick()
      return
    }
    const buttons = controls.buttons(now)
    const sent = predictor.step({ buttons, yaw: controls.yaw, pitch: controls.pitch }, this.world)
    if (sent) this.connection.send({ type: 'Input', ...sent })
    const aiming = (buttons & Button.Aim) !== 0
    ui.set({ aiming })
    this.apply(tickFire(this.fire, this.inventory, now))
    const clicked = controls.takeClick()
    if (clicked || controls.using) this.use(now, clicked)
    const { state } = predictor
    const speed = Math.hypot(state.vx, state.vz)
    if (!this.wasGrounded && state.grounded) this.sounds.play('step', undefined, 1.6)
    this.wasGrounded = state.grounded
    if (state.grounded) this.walked += speed * STEP
    if (this.walked > stride(speed)) {
      this.walked = 0
      this.sounds.play('step', undefined, state.crouching ? 0.35 : 1)
    }
    this.updatePreview()
    ui.set({ canTake: this.nearestBag() !== null })
  }

  private updatePreview(): void {
    if (this.fire.item !== ItemId.BuildingPlan) {
      if (this.preview) {
        this.preview = null
        this.entities?.setGhost(null)
        this.ui.set({ build: null })
      }
      return
    }
    const { state } = this.predictor
    const near = this.world.allPieces().filter((p) => Math.hypot(p.pos.x - state.x, p.pos.z - state.z) < 10)
    const eye = { x: state.x, y: state.y + eyeHeight(state), z: state.z, yaw: this.controls.yaw, pitch: this.controls.pitch }
    this.preview = previewPlacement(this.piece, eye, this.turn, near, {
      world: this.world, builder: state, inventory: this.inventory,
      piece: (id) => this.world.piece(id), structures: this.world.structures,
      forEachPiece: (x, z, reach, cb) => { this.world.forEachPiece(x, z, reach, cb) },
      forEachPlayer: (cb: (player: Occupant) => void) => {
        cb(state)
        for (const { pose, seen } of this.remotes.values()) {
          if (seen && (pose.flags & PlayerFlag.Dead) === 0) cb({ x: pose.x, y: pose.y, z: pose.z, crouching: (pose.flags & PlayerFlag.Crouching) !== 0 })
        }
      },
    })
    const { result } = this.preview
    const at = result.transform
    this.entities?.setGhost(at && { piece: this.piece, x: at.x, y: at.y, z: at.z, yaw: at.yaw, ok: result.ok })
    const code = result.ok ? ActionCode.Ok : result.code
    const { build } = this.ui.value
    if (build?.piece !== this.piece || build.code !== code) this.ui.set({ build: { piece: this.piece, code } })
  }

  private readonly loop = (time: number): void => {
    const { renderer, entities, projectiles, controls } = this
    if (!this.running || !renderer || !entities || !projectiles) return
    requestAnimationFrame(this.loop)
    const now = performance.now()
    const dt = Math.min(Math.max((time - this.last) / 1000, 0), 0.25)
    this.last = time
    this.accumulator = Math.min(this.accumulator + dt, MAX_CATCH_UP)
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP
      this.step(now)
    }
    const alpha = this.accumulator / STEP
    this.drawRemotes(now, dt)
    projectiles.draw(alpha)

    const { view, predictor } = this
    predictor.view(this.dead ? 1 : alpha, dt, view)
    this.shake *= Math.exp(-dt / 0.14)
    const wobble = this.shake * 0.035
    const { aiming } = this.ui.value
    const zoomed = aiming && rangedOf(this.fire.item) !== null
    this.fov += ((zoomed ? FOV_AIM : FOV) - this.fov) * (1 - Math.exp(-dt / 0.07))
    controls.zoom = this.fov / FOV
    const eyes = this.dead ? 0.35 : view.eyes
    renderer.setCamera(
      view.x, view.y + eyes, view.z, controls.yaw + Math.sin(now * 0.071) * wobble, controls.pitch + Math.sin(now * 0.093) * wobble,
      Math.round(this.fov * 10) / 10)
    entities.setHeld(this.fire.item, !this.dead)
    entities.setMotion(
      Math.hypot(predictor.state.vx, predictor.state.vz), predictor.state.grounded, aiming,
      controls.yaw - this.lastYaw, controls.pitch - this.lastPitch)
    this.lastYaw = controls.yaw
    this.lastPitch = controls.pitch
    this.sounds.listen(view.x, view.y + eyes, view.z, controls.yaw)
    renderer.frame(dt)
    this.expire(now)
  }

  private drawRemotes(now: number, dt: number): void {
    const time = this.connection.clock.now(now) - INTERP_DELAY_MS
    for (const [id, remote] of this.remotes) {
      const { pose, buffer } = remote
      const { x, z } = pose
      if (!buffer.sample(time, pose) || time - buffer.newest > STALE_MS) {
        if (remote.seen) this.entities?.removePlayer(id)
        remote.seen = false
        continue
      }
      if (remote.seen) {
        const moved = Math.hypot(pose.x - x, pose.z - z)
        if ((pose.flags & PlayerFlag.Grounded) !== 0 && moved < 1) remote.walked += moved
        if (remote.walked > stride(moved / Math.max(dt, 0.001))) {
          remote.walked = 0
          this.sounds.play('step', pose, (pose.flags & PlayerFlag.Crouching) !== 0 ? 0.6 : 2)
        }
      }
      remote.seen = true
      this.entities?.setPlayer(id, remote.name, pose)
    }
  }

  /** Saca los avisos vencidos. */
  private expire(now: number): void {
    const { gathered, feed, hurt, hit, notice } = this.ui.value
    const alive = <T extends { until: number }>(list: T[]): T[] => (list.some((e) => e.until <= now) ? list.filter((e) => e.until > now) : list)
    this.ui.set({
      gathered: alive(gathered), feed: alive(feed), hurt: alive(hurt),
      hit: hit && hit.until <= now ? null : hit, notice: notice && notice.until <= now ? null : notice,
    })
  }

  // ——— Para pruebas y mediciones ———

  stats(): RenderStats | null { return this.running ? this.renderer?.stats() ?? null : null }
  net(): { received: number; sent: number; rtt: number; online: boolean; pending: number; lastError: number; corrections: number } {
    const { received, sent, clock, online } = this.connection
    const { unconfirmed, lastError, corrections } = this.predictor
    return { received, sent, rtt: clock.rtt, online, pending: unconfirmed, lastError, corrections }
  }
  player() {
    const { x, y, z, vx, vy, vz, grounded, inWater } = this.predictor.state
    return { x, y, z, vx, vy, vz, grounded, inWater, yaw: this.controls.yaw, pitch: this.controls.pitch, dead: this.dead }
  }
  snapshot() {
    const { hp, hunger, thirst, chat, feed, screen, build, retry } = this.ui.value
    return {
      screen, id: this.playerId, hp, hunger, thirst, retry, ...this.player(),
      inventory: this.inventory.map((slot) => ({ ...slot })), selected: this.fire.slot, item: this.fire.item,
      players: [...this.remotes].filter(([, r]) => r.seen).map(([id, r]) => ({ id, name: r.name, ...r.pose })),
      pieces: this.world.allPieces().map((p) => ({ ...p, pos: { ...p.pos } })),
      bags: Array.from(this.bags, ([id, at]) => ({ id, ...at })),
      projectiles: this.projectiles?.count ?? 0, resources: Array.from(this.resources, ([resourceId, amount]) => ({ resourceId, hp: amount })),
      lastDeath: this.lastDeath, chat: chat.map(({ from, text }) => ({ from, text })), feed: feed.map(({ killer, victim, item }) => ({ killer, victim, item })),
      build: build && { ...build, transform: this.preview?.result.transform ?? null },
    }
  }
  /** Árboles y rocas en pie a `reach` metros: la prueba busca uno y camina hasta ahí. */
  propsNear(reach: number) {
    const { x, z } = this.predictor.state
    const found: { resourceId: number; kind: number; x: number; y: number; z: number; scale: number }[] = []
    this.renderer?.propsNear(x - reach, z - reach, x + reach, z + reach, (p) => {
      found.push({ resourceId: p.resourceId, kind: p.kind, x: p.x, y: p.y, z: p.z, scale: p.scale })
    })
    return found
  }
}

const stride = (speed: number): number => (speed > 4 ? 2.1 : 1.45)

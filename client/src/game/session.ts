/** Una partida: une red, predicción, dibujo, sonido e interfaz. */
import { INTERP_DELAY_MS, RADIUS_BUILDINGS } from '@amon/shared/config'
import {
  BUILD_RANGE, EXPLOSIVES, INTERACT_RANGE, PIECES, PLACES, applySpread, createFireState, createInventory, healOf, isFirearm, pieceMaxHp, rangedOf, selectSlot, startReload, tickFire,
  tryFire, trySwing, weaponOf,
} from '@amon/shared/game'
import type { FireResult, FireState, Occupant, PlacementContext } from '@amon/shared/game'
import {
  ActionCode, ActionKind, Button, ClaimState, EntityKind, HitZone, ImpactKind, ItemId, PieceKind, PlayerFlag, Side, UseAction,
} from '@amon/shared/protocol'
import type { BuildPiece, ServerMessage, Tier } from '@amon/shared/protocol'
import { eyeHeight } from '@amon/shared/sim'
import { Connection } from '../net/connection.ts'
import type { Credentials, Welcome } from '../net/connection.ts'
import { unwrapTime } from '../net/clock.ts'
import { createRenderer } from '../render/api.ts'
import type { GameRenderer, Quality, RenderStats } from '../render/api.ts'
import { createEntities } from '../render/entities/api.ts'
import type { GameEntities } from '../render/entities/api.ts'
import { TEXTOS } from '../textos.ts'
import { Controls, lock as lockCanvas } from './controls.ts'
import type { Action } from './controls.ts'
import { nearbyWorkbench } from './crafting.ts'
import { FuseTracker } from './fuses.ts'
import { actionNotice, upkeepRemainingSec } from './hammer.ts'
import type { ClaimInfo } from './hammer.ts'
import { PoseBuffer, createPose } from './interpolation.ts'
import type { Pose } from './interpolation.ts'
import { LOCK_MENU_MS, PICK_UP_MS, USE_OF, lookedPiece, sameTarget, targetOf } from './look.ts'
import type { Target } from './look.ts'
import { PLAN_PIECES, previewObject, previewPlacement } from './placement.ts'
import type { Aim, Preview } from './placement.ts'
import { Predictor, STEP } from './prediction.ts'
import { Projectiles } from './projectiles.ts'
import { Sounds } from './sounds.ts'
import type { SoundName } from './sounds.ts'
import { Stash, dropProblem } from './stash.ts'
import { Store, busyAfterHurt } from './state.ts'
import type { CodePad, UiState, UiStore } from './state.ts'
import { ClientWorld } from './world.ts'

const FOV = 75
const FOV_AIM = 52
/** Más atraso que esto en un cuadro (pestaña escondida) no se recupera: el servidor igual lo descartaría. */
const MAX_CATCH_UP = 0.2
const BUILD_COOLDOWN_MS = 300
const ROTATE = Math.PI / 4
/** Los demás que dejaron de venir en los estados se esconden. */
const STALE_MS = 1500
/** Cada cuánto se busca una mesa de trabajo cerca, con el panel abierto. */
const WORKBENCH_MS = 250
const IMPACT_SOUND: Record<ImpactKind, SoundName> = {
  [ImpactKind.Dirt]: 'dirt', [ImpactKind.Wood]: 'wood', [ImpactKind.Stone]: 'stone', [ImpactKind.Metal]: 'metal',
  [ImpactKind.Flesh]: 'flesh', [ImpactKind.Explosion]: 'explosion',
}
/** Metros hasta donde se siente la sacudida de una explosión. */
const EXPLOSION_SHAKE_RANGE = 40
/** Margen dentro de `RADIUS_BUILDINGS` para no confundir un explosivo que entra por cercanía con uno recién puesto. */
const FRESH_EDGE_MARGIN = 32
/** Ventana tras reconectar o reaparecer en la que `BuildAdd` trae piezas que ya existían. */
const SCENERY_SYNC_MS = 1000

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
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
  readonly stash = new Stash((message) => this.connection.send(message))
  /** Zona reclamada y mantenimiento: va aparte de `UiState` para que el reloj no redibuje todo el HUD. */
  readonly claim = new Store<ClaimInfo>({ state: ClaimState.None, upkeepSec: 0, at: 0 })
  private readonly fuses = new FuseTracker()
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
  private scenerySyncUntil = 0
  /** Pieza sobre la que se está manteniendo la E (levantar o abrir opciones de cerradura). */
  private lift: { id: number; at: number; mode: 'pickUp' | 'lock' } | null = null
  private workbenchAt = -Infinity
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
    this.ui.set({ screen: 'entry', error, retry: 0, locked: false, panel: 'none', code: null, target: null, lifting: false, hammerTarget: null, menuPiece: null, death: null })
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
    this.stash.reset()
    this.claim.set({ state: ClaimState.None, upkeepSec: 0, at: 0 })
    this.fuses.clear()
    this.lift = null
    this.projectiles?.clear()
    this.entities?.clear()
    // El servidor vuelve a mandar lo talado; lo que creció mientras tanto no, así que arranca entero.
    for (const id of this.resources.keys()) this.renderer?.setResource(id, 255)
    this.resources.clear()
    this.scenerySyncUntil = performance.now() + SCENERY_SYNC_MS
    const { panel } = this.ui.value
    if (panel === 'hammer' || panel === 'lock' || panel === 'code') this.closePanel()
    this.ui.set({ retry: 0, death: null, target: null, lifting: false, hammerTarget: null, menuPiece: null, code: null })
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
      case 'BuildAdd': {
        const batchOfOne = m.pieces.length === 1 && this.running && now >= this.scenerySyncUntil
        const { x, z } = this.predictor.state
        for (const p of m.pieces) {
          this.world.addPiece(p)
          this.entities?.setPiece(p.id, p.piece, p.pos.x, p.pos.y, p.pos.z, p.yaw, p.tier, p.state)
          const fresh = batchOfOne && Math.hypot(p.pos.x - x, p.pos.z - z) < RADIUS_BUILDINGS - FRESH_EDGE_MARGIN
          if (EXPLOSIVES[p.piece]) this.fuses.add(p.id, p.piece, p.pos, p.yaw, now, fresh)
          // De a una y dentro del radio es alguien construyendo; en lote o en el borde, algo que ya estaba.
          if (fresh) this.sounds.play('build', p.pos)
        }
        return
      }
      case 'BuildUpdate': {
        const piece = this.world.piece(m.id)
        if (!piece) return
        const updated: BuildPiece = { ...piece, hp: m.hp, tier: m.tier, state: m.state }
        this.world.addPiece(updated)
        this.entities?.setPiece(piece.id, piece.piece, piece.pos.x, piece.pos.y, piece.pos.z, piece.yaw, m.tier, m.state)
        const { hammerTarget, menuPiece } = this.ui.value
        if (hammerTarget?.id === m.id) this.ui.set({ hammerTarget: updated })
        if (menuPiece?.id === m.id) this.ui.set({ menuPiece: updated })
        return
      }
      case 'BuildRemove': {
        this.world.removePiece(m.id)
        this.entities?.removePiece(m.id)
        this.fuses.remove(m.id)
        const { hammerTarget, menuPiece, panel } = this.ui.value
        if (hammerTarget?.id === m.id) this.ui.set({ hammerTarget: null })
        if (menuPiece?.id === m.id && (panel === 'hammer' || panel === 'lock')) this.closePanel()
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
        if (m.kind === ImpactKind.Explosion) {
          this.sounds.play('explosion', m.pos)
          if (!prefersReducedMotion()) {
            const { x, y, z } = this.predictor.state
            const dist = Math.hypot(m.pos.x - x, m.pos.y - y, m.pos.z - z)
            if (dist < EXPLOSION_SHAKE_RANGE) {
              const force = Math.pow(1 - dist / EXPLOSION_SHAKE_RANGE, 1.5) * 1.4
              this.shake = Math.min(this.shake + force, 1.6)
            }
          }
        } else this.playHit(IMPACT_SOUND[m.kind], now, m.pos)
        return
      case 'HitConfirm':
        this.ui.set({ hit: { key: this.keys++, until: now + 350, killed: m.killed, head: m.zone === HitZone.Head } })
        this.playHit('hit', now)
        return
      case 'Hurt':
        this.shake = Math.min(this.shake + 0.35 + m.damage / 80, 1.2)
        this.ui.set({ hurt: [...this.ui.value.hurt, { key: this.keys++, until: now + 1200, angle: m.fromYaw - this.controls.yaw, damage: m.damage }].slice(-4) })
        this.ui.set({ busy: busyAfterHurt(this.ui.value.busy) })
        this.playHit('hurt', now)
        return
      case 'Death':
        this.lastDeath = m
        this.die({
          killer: m.killerId === 0 || m.killerId === this.playerId ? '' : m.killerName,
          item: m.item,
          distance: m.distance,
          self: m.killerId !== 0 && m.killerId === this.playerId,
        })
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
        return
      case 'Claim':
        this.claim.set({ state: m.state, upkeepSec: m.upkeepSec, at: now })
        return
      case 'Container': case 'ContainerClosed': case 'CraftQueue': case 'Blueprints': case 'Beds':
        if (!this.stash.receive(m, now)) return
        if (this.ui.value.panel === 'none' && !this.dead) this.openPanel('inventory')
        // Mientras llegaba se abrió el chat, o se murió: no hay dónde mostrarlo.
        else if (this.ui.value.panel !== 'inventory') this.stash.close()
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
      if (!this.dead) this.die({ killer: '', item: ItemId.None, distance: 0, self: false })
    } else if (this.dead && this.sawDead) {
      this.dead = false
      this.sawDead = false
      this.scenerySyncUntil = performance.now() + SCENERY_SYNC_MS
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
    this.ui.set({ death, busy: null, build: null, target: null, hammerTarget: null, menuPiece: null, canTake: false })
  }

  private result(action: ActionKind, code: ActionCode, now: number): void {
    const used = this.stash.result(action, code)
    if (used?.action === UseAction.AddLock && code === ActionCode.Ok) this.askCode({ pieceId: used.pieceId, mode: 'set' })
    if (used && code === ActionCode.Locked && (
      used.action === UseAction.Open || used.action === UseAction.Toggle ||
      used.action === UseAction.Authorize || used.action === UseAction.ClearAuthorized
    )) {
      this.askCode({ pieceId: used.pieceId, mode: 'enter' })
      return
    }
    if (code === ActionCode.Ok) {
      if (action === ActionKind.Upgrade || action === ActionKind.Repair) this.sounds.play('build')
      return
    }
    if (action === ActionKind.UseItem) this.ui.set({ busy: null })
    const text = actionNotice(action, code, used?.action)
    if (text) this.showNotice(code, text, now)
  }

  private showNotice(code: ActionCode, text: string, now: number, ms = 2500): void {
    this.ui.set({ notice: { key: this.keys++, until: now + ms, code, text } })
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
      case 'piece':
        if (panel === 'plan' || panel === 'hammer') this.closePanel(true)
        else if (panel !== 'none') return
        else if (this.fire.item === ItemId.BuildingPlan) this.openPanel('plan')
        else if (this.fire.item === ItemId.Hammer && this.ui.value.hammerTarget) this.openPanel('hammer', null, this.ui.value.hammerTarget)
        return
      case 'rotate': this.turn = (this.turn + ROTATE) % (Math.PI * 2); return
      case 'reload': this.reload(); return
      case 'interact': this.pressUse(); return
      case 'interactEnd':
        if (this.lift && this.lift.id === this.ui.value.target?.id) this.interact()
        this.dropLift()
    }
  }

  private openPanel(panel: Exclude<UiState['panel'], 'none'>, code: CodePad | null = null, menuPiece: BuildPiece | null = null): void {
    this.controls.pause(true)
    this.dropLift()
    this.ui.set({ panel, code, menuPiece })
    if (panel === 'inventory') this.findWorkbench(performance.now(), true)
    if (document.pointerLockElement) document.exitPointerLock()
  }

  /** `resume` vuelve a tomar el mouse: solo sirve desde una tecla o un clic. */
  closePanel(resume = false): void {
    if (this.ui.value.panel === 'none') return
    this.stash.close()
    this.ui.set({ panel: 'none', code: null, menuPiece: null })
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

  /** Lo que se puede levantar o tiene cerradura espera a ver si se mantiene; lo demás se usa al apretar. */
  private pressUse(): void {
    const { target } = this.ui.value
    if (!target?.pickUp && !target?.lockMenu) {
      this.interact()
      return
    }
    this.lift = { id: target.id, at: performance.now(), mode: target.lockMenu ? 'lock' : 'pickUp' }
    this.ui.set({ lifting: true })
  }

  private dropLift(): void {
    this.lift = null
    this.ui.set({ lifting: false })
  }

  /** Un toque de E: la pieza que se mira o, si no, la bolsa más cercana. */
  interact(): void {
    const { target } = this.ui.value
    if (target?.tap) {
      const action = USE_OF[target.tap]
      if (action === null) this.openPanel('inventory')
      else this.stash.use(target.id, action)
      return
    }
    const id = this.nearestBag()
    if (id !== null) this.connection.send({ type: 'Interact', entityId: id })
  }

  move(from: number, to: number, count: number): void {
    if (from !== to && count > 0) this.connection.send({ type: 'MoveItem', from, to, count })
  }

  // ——— Fabricación, martillo, armario y cerraduras ———

  craft(item: ItemId, count: number): void { this.connection.send({ type: 'Craft', item, count }) }
  cancelCraft(index: number): void { this.connection.send({ type: 'CancelCraft', index }) }
  learn(item: ItemId): void { this.connection.send({ type: 'Learn', item }) }
  open(pieceId: number): void { this.stash.use(pieceId, UseAction.Open) }
  toggle(pieceId: number): void { this.stash.use(pieceId, UseAction.Toggle) }
  upgrade(pieceId: number, tier: Tier): void { this.connection.send({ type: 'Upgrade', pieceId, tier }) }
  repair(pieceId: number): void { this.connection.send({ type: 'Repair', pieceId }) }
  demolish(pieceId: number): void { this.connection.send({ type: 'Demolish', pieceId }) }
  authorize(pieceId: number): void { this.stash.use(pieceId, UseAction.Authorize) }
  clearAuthorized(pieceId: number): void { this.stash.use(pieceId, UseAction.ClearAuthorized) }
  lock(pieceId: number): void { this.stash.use(pieceId, UseAction.Lock) }
  unlock(pieceId: number): void { this.stash.use(pieceId, UseAction.Unlock) }
  pickUp(pieceId: number): void { this.stash.use(pieceId, UseAction.PickUp) }
  selectedPiece(): PieceKind { return this.piece }

  /** Mover adentro de lo propio vale también sin nada abierto. `to` puede ser `ANY_SLOT`. */
  transfer(fromSide: Side, from: number, toSide: Side, to: number, count: number): void {
    // Un clic sin arrastrar: el servidor lo rechazaría.
    if (fromSide === toSide && from === to) return
    const { container } = this.stash.store.value
    if (count < 1 || (!container && (fromSide !== Side.Own || toSide !== Side.Own))) return
    if (dropProblem(this.inventory, container, { fromSide, from, toSide, to, count }) !== null) return
    if (fromSide === Side.Own && toSide === Side.Own) this.move(from, to, count)
    else this.connection.send({ type: 'Transfer', fromSide, from, toSide, to, count })
  }

  drop(slot: number, count: number): void {
    if (count > 0) this.connection.send({ type: 'DropItem', slot, count })
  }

  /** Abre la pantalla del código de una cerradura. */
  askCode(code: CodePad): void {
    const { panel } = this.ui.value
    if (this.dead || (panel !== 'none' && panel !== 'inventory' && panel !== 'lock')) return
    if (panel === 'inventory') this.stash.close()
    this.openPanel('code', code)
  }

  sendCode(code: string): void {
    const pad = this.ui.value.code
    if (pad) this.stash.use(pad.pieceId, pad.mode === 'set' ? UseAction.SetCode : UseAction.EnterCode, code)
    this.closePanel(true)
  }

  private findWorkbench(now: number, force = false): void {
    if (!force && now - this.workbenchAt < WORKBENCH_MS) return
    this.workbenchAt = now
    const { state } = this.predictor
    this.stash.store.set({ workbench: nearbyWorkbench(this.world, state, eyeHeight(state)) })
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

  respawnAt(pieceId: number): void {
    if (!this.dead) return
    this.connection.send({ type: 'RespawnAt', pieceId })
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

  /** La pieza que se pone con lo que hay en la mano. */
  private heldPiece(): PieceKind | null {
    const { item } = this.fire
    return item === ItemId.BuildingPlan ? this.piece : PLACES[item] ?? null
  }

  /** Pone lo que muestra la vista previa. */
  place(): void {
    if (!this.preview) return
    const now = performance.now()
    this.builtAt = now
    const { request, result } = this.preview
    // La zona ajena del cliente mira dónde está parado el jugador, no el punto de colocación:
    // en el borde el servidor puede aceptarlo, así que se manda y se lee su respuesta.
    if (result.ok || result.code === ActionCode.NotAuthorized) this.connection.send({ type: 'Build', ...request })
    else {
      this.sounds.play('empty')
      this.showNotice(result.code, TEXTOS.codes[result.code], now, 2000)
    }
  }

  private use(now: number, clicked: boolean): void {
    const { item } = this.fire
    const { yaw, pitch } = this.controls
    if (this.heldPiece() !== null) {
      if (clicked && now - this.builtAt >= BUILD_COOLDOWN_MS) this.place()
      return
    }
    if (item === ItemId.Hammer) {
      if (!clicked) return
      const target = this.ui.value.hammerTarget
      if (!target) return
      if (target.hp >= pieceMaxHp(target.piece, target.tier)) {
        this.sounds.play('empty')
        this.showNotice(ActionCode.Invalid, TEXTOS.hammer.reasons.full, now, 2000)
        return
      }
      this.repair(target.id)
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
    const eye: Aim = { x: state.x, y: state.y + eyeHeight(state), z: state.z, yaw: controls.yaw, pitch: controls.pitch }
    this.updatePreview(eye)
    this.updateTarget(eye, now)
    if (ui.value.panel === 'inventory') this.findWorkbench(now)
  }

  private updateTarget(eye: Aim, now: number): void {
    const piece = lookedPiece(this.world, eye)
    const target: Target | null = piece && targetOf(piece, this.fire.item)
    if (!sameTarget(target, this.ui.value.target)) this.ui.set({ target })
    this.ui.set({ canTake: !target?.tap && this.nearestBag() !== null })
    const rawHammer = this.fire.item === ItemId.Hammer ? lookedPiece(this.world, eye, BUILD_RANGE) : null
    const hammerTarget = rawHammer && PIECES[rawHammer.piece].group !== 'world' ? rawHammer : null
    const prev = this.ui.value.hammerTarget
    if (!samePiece(prev, hammerTarget)) this.ui.set({ hammerTarget })
    if (this.ui.value.panel === 'hammer' && this.fire.item !== ItemId.Hammer) this.closePanel()
    const { lift } = this
    if (!lift) return
    if (!this.controls.interacting || target?.id !== lift.id) this.dropLift()
    else if (lift.mode === 'lock' && now - lift.at >= LOCK_MENU_MS) {
      const looked = this.world.piece(lift.id)
      this.dropLift()
      if (looked) this.openPanel('lock', null, looked)
    } else if (lift.mode === 'pickUp' && now - lift.at >= PICK_UP_MS) {
      this.stash.use(lift.id, UseAction.PickUp)
      this.dropLift()
    }
  }

  private updatePreview(eye: Aim): void {
    const piece = this.heldPiece()
    if (piece === null) {
      if (this.preview) {
        this.preview = null
        this.entities?.setGhost(null)
        this.ui.set({ build: null })
      }
      return
    }
    const { state } = this.predictor
    const ctx: PlacementContext = {
      world: this.world, builder: state, inventory: this.inventory,
      piece: (id) => this.world.piece(id), structures: this.world.structures,
      forEachPiece: (x, z, reach, cb) => { this.world.forEachPiece(x, z, reach, cb) },
      forEachPlayer: (cb: (player: Occupant) => void) => {
        cb(state)
        for (const { pose, seen } of this.remotes.values()) {
          if (seen && (pose.flags & PlayerFlag.Dead) === 0) cb({ x: pose.x, y: pose.y, z: pose.z, crouching: (pose.flags & PlayerFlag.Crouching) !== 0 })
        }
      },
    }
    if (this.fire.item === ItemId.BuildingPlan) {
      const near = this.world.allPieces().filter((p) => Math.hypot(p.pos.x - state.x, p.pos.z - state.z) < 10)
      this.preview = previewPlacement(piece, eye, this.turn, near, ctx)
    } else this.preview = previewObject(piece, eye, this.turn, ctx)
    if (
      this.claim.value.state === ClaimState.Foreign && !EXPLOSIVES[piece] &&
      (this.preview.result.ok || this.preview.result.code === ActionCode.NoResources)
    ) {
      this.preview = {
        request: this.preview.request,
        result: { ok: false, code: ActionCode.NotAuthorized, transform: this.preview.result.transform },
      }
    }
    const { result } = this.preview
    const at = result.transform
    this.entities?.setGhost(at && { piece, x: at.x, y: at.y, z: at.z, yaw: at.yaw, ok: result.ok })
    const code = result.ok ? ActionCode.Ok : result.code
    const { build } = this.ui.value
    if (build?.piece !== piece || build.code !== code) this.ui.set({ build: { piece, code } })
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
    entities.setFuseLights(this.fuses.step(now, (pos) => { this.sounds.play('beep', pos) }))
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
    const { hp, hunger, thirst, chat, feed, screen, build, retry, panel, target, busy } = this.ui.value
    const { container, queue, learned, beds, workbench } = this.stash.store.value
    return {
      screen, id: this.playerId, hp, hunger, thirst, retry, ...this.player(),
      inventory: this.inventory.map((slot) => ({ ...slot })), selected: this.fire.slot, item: this.fire.item,
      players: [...this.remotes].filter(([, r]) => r.seen).map(([id, r]) => ({ id, name: r.name, ...r.pose })),
      pieces: this.world.allPieces().map((p) => ({ ...p, pos: { ...p.pos } })),
      bags: Array.from(this.bags, ([id, at]) => ({ id, ...at })),
      projectiles: this.projectiles?.count ?? 0, resources: Array.from(this.resources, ([resourceId, amount]) => ({ resourceId, hp: amount })),
      lastDeath: this.lastDeath, chat: chat.map(({ from, text }) => ({ from, text })), feed: feed.map(({ killer, victim, item }) => ({ killer, victim, item })),
      panel, target, busy: busy && { item: busy.item, ms: busy.ms },
      container: container && { ...container, slots: container.slots.map((slot) => ({ ...slot })) },
      queue: queue.map((job) => ({ ...job })), learned: [...learned], beds: beds.map((bed) => ({ ...bed })), workbench,
      claim: { state: this.claim.value.state, upkeepSec: upkeepRemainingSec(this.claim.value, performance.now()) },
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
const samePiece = (a: BuildPiece | null, b: BuildPiece | null): boolean =>
  a === b || (a !== null && b !== null && a.id === b.id && a.tier === b.tier && a.hp === b.hp && a.state === b.state)

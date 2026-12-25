/**
 * El servidor de juego, sin sockets ni reloj: recibe conexiones por `Connection` y avanza con
 * `step(nowMs)`. Todo lo que manda un cliente se encola y se resuelve en orden dentro del paso.
 */
import {
  GAME_VERSION, PROTOCOL_VERSION, SNAPSHOT_HZ, TICK_HZ, WORLDGEN_VERSION,
} from '@amon/shared/config'
import {
  BELT_SLOTS, addAll, cancelAll, createInventory, createStarterInventory, moveItem, recipeOf, selectSlot, startReload,
  tickFire,
} from '@amon/shared/game'
import {
  ActionCode, ActionKind, ChatKind, EntityKind, RejectCode, decodeClient,
} from '@amon/shared/protocol'
import type { ClientMessage, ServerMessage } from '@amon/shared/protocol'
import { stepPlayer } from '@amon/shared/sim'
import type { World } from '@amon/shared/worldgen'
import type { SavedBag, SavedPlayer, Store } from '../store.ts'
import { TEXTS } from '../texts.ts'
import { bedsOf, build, dropItem, finishHealing, interact, pickSpawn, respawn, respawnAt, useItem } from './actions.ts'
import { BAG_LIFE_MS, floorBelow, pack } from './bags.ts'
import { claimMessage, stepUpkeep, syncAllClaims } from './claims.ts'
import { applyFire, fire, stepProjectiles, swing } from './combat.ts'
import { runCommand } from './commands.ts'
import {
  closeIfFar, containerMessage, refillCrates, stepMachines, transferItem, use,
} from './containers.ts'
import { Core } from './core.ts'
import type { Rules } from './core.ts'
import { cancelCraft, cancelQueue, craft, learnRecipe, stepCrafting } from './crafting.ts'
import { createPlayer } from './entities.ts'
import type { Notice, Player } from './entities.ts'
import { stepExplosives } from './explosives.ts'
import { demolish, repair, upgrade } from './hammer.ts'
import { cleanName, cleanText, identityOf, passwordMatches, uniqueName } from './identity.ts'
import { snapshotFor, updateEntities, updateScenery } from './interest.ts'
import { regrow, restoreResource } from './resources.ts'
import { MAX_BROKEN, Session } from './session.ts'
import type { Connection } from './session.ts'
import { placeSitePieces } from './sites.ts'
import { StepTimer } from './stats.ts'
import type { StepStats } from './stats.ts'
import { TERRAIN_EVERY } from './terrain.ts'

const TICK_MS = 1000 / TICK_HZ
const DT = 1 / TICK_HZ
/** Pasos atrasados que se recuperan de una; más que eso se pierde, para no hundirse. */
const MAX_CATCH_UP = 5
/** Lo que puede gastar un paso generando sectores. */
const TERRAIN_BUDGET_MS = 6
/** Cada cuántos pasos ejecutados se revisa lo construido alrededor de cada jugador. */
export const SCENERY_EVERY = 8
const SAVE_EVERY_MS = 30_000
const HELLO_TIMEOUT_MS = 10_000
const DAY_TIME_EVERY_MS = 60_000
/** Sin entradas por este rato el cuerpo se mueve solo: cae y frena, no queda colgado en el aire. */
const IDLE_MS = 500
/** Con esto sin salir se saltean estados; si dura, o si llega al tope, se corta. */
const CLOGGED_BYTES = 64 * 1024
const CLOGGED_LIMIT_BYTES = 2 * 1024 * 1024
const CLOGGED_LIMIT_MS = 10_000
/** Un mundo nuevo arranca a las 9. */
const FIRST_DAY_TIME = 9 / 24
/** Con lo que se entra, en el orden en que llega. */
const ENTRY_NOTICES: readonly Notice[] = ['Inventory', 'Blueprints', 'CraftQueue', 'Beds', 'Claim']
const NOTICES: readonly Notice[] = [...ENTRY_NOTICES, 'Container']

export interface GameOptions extends Rules {
  name: string
  /** Vacía = entra cualquiera. */
  password: string
  /** Minutos que dura un día. */
  dayLength: number
  /** Identidades, enteras o sus primeras 16 cifras o más. */
  admins: readonly string[]
}

export interface GameDeps {
  world: World
  store: Store | null
  /** Hora de arranque, en la misma escala que `step` y `receive`. */
  now: number
  random?: () => number
  log?: (line: string) => void
}

export class GameServer {
  readonly core: Core
  private readonly options: GameOptions
  private readonly store: Store | null
  private readonly log: (line: string) => void
  private readonly startMs: number
  private readonly timer = new StepTimer()
  private nextSave = SAVE_EVERY_MS
  /** Se fueron y todavía no se guardaron. */
  private readonly leaving = new Map<string, Player>()
  private nextTick = 1
  /** Pasos ejecutados (no salteados): da el turno de escenario sin huecos. */
  private executedTicks = 0
  private snapshotDebt = 0
  private dayTime = FIRST_DAY_TIME

  constructor(options: GameOptions, { world, store, now, random = Math.random, log = () => {} }: GameDeps) {
    this.options = options
    this.store = store
    this.log = log
    this.startMs = now
    this.core = new Core(world, options, random)
    const { core } = this
    const saved = store?.loadWorld()
    if (!store || !saved) {
      placeSitePieces(core)
      return
    }
    core.nextId = saved.nextId
    core.worldMs = saved.worldMs
    this.dayTime = saved.dayTime
    for (const piece of store.loadPieces()) core.addPiece(piece)
    placeSitePieces(core)
    for (const bag of store.loadBags()) core.addEntity({ kind: EntityKind.Bag, ...bag })
    for (const resource of store.loadResources()) restoreResource(core, resource)
  }

  get playerCount(): number {
    return this.core.players.size
  }

  /** Conexiones abiertas, hayan saludado o no. */
  get connectionCount(): number {
    return this.core.sessions.size
  }

  stats(): StepStats {
    return this.timer.read()
  }

  // ───────────────────────────── conexiones ─────────────────────────────

  connect(conn: Connection, nowMs: number): Session {
    const session = new Session(conn, nowMs - this.startMs)
    this.core.sessions.add(session)
    return session
  }

  /** Se cortó del otro lado. */
  disconnect(session: Session): void {
    if (session.closed) return
    session.closed = true
    session.queue = []
    this.core.sessions.delete(session)
    const { player } = session
    if (!player) return
    session.player = null
    player.session = null
    player.buttons = 0
    player.open = null
    cancelQueue(this.core, player)
    this.core.removeEntity(player)
    this.leaving.set(player.identity, player)
    this.core.say(TEXTS.left(player.name))
    this.log(TEXTS.left(player.name))
  }

  private reject(session: Session, code: RejectCode, detail: string): void {
    if (session.closed) return
    this.core.sendTo(session, { type: 'Reject', code, detail: detail.slice(0, 200) })
    this.disconnect(session)
    session.conn.close()
  }

  kick(player: Player, reason = ''): void {
    if (player.session) this.reject(player.session, RejectCode.Kicked, TEXTS.kicked(reason))
  }

  ban(player: Player, reason = ''): void {
    this.store?.ban(player.identity, player.name)
    this.kick(player, reason)
  }

  /** `bytes` es hostil: puede ser cualquier cosa, a cualquier ritmo. */
  receive(session: Session, bytes: Uint8Array, nowMs: number): void {
    if (session.closed) return
    const at = nowMs - this.startMs
    if (!session.allowMessage(at)) {
      this.reject(session, RejectCode.Kicked, TEXTS.flood)
      return
    }
    const message = decodeClient(bytes)
    if (!session.player) {
      this.greet(session, bytes, message)
      return
    }
    if (!message) {
      if (++session.broken >= MAX_BROKEN) this.reject(session, RejectCode.Other, TEXTS.broken)
      return
    }
    const allowed = session.allow(message.type, at)
    switch (message.type) {
      case 'Hello': return
      case 'Ping':
        // Se contesta ya: esperar al paso le metería hasta 33 ms de error al reloj del cliente.
        if (allowed) this.core.sendTo(session, { type: 'Pong', clientTime: message.clientTime, time: Math.floor(at) >>> 0 })
        return
      case 'Input':
        if (message.seq <= session.lastSeq) return
        session.lastSeq = message.seq
        if (allowed) session.queue.push({ message, at })
        return
      case 'Fire':
        // El número avanza aunque el tiro no valga: así los dos lados cuentan siempre igual.
        if (message.shotId !== session.nextShot) {
          session.queue.push({ message, at, rejected: ActionCode.Invalid })
          return
        }
        session.nextShot = (session.nextShot + 1) >>> 0
    }
    session.queue.push(allowed ? { message, at } : { message, at, rejected: ActionCode.TooFast })
  }

  private answer(session: Session, { type }: ClientMessage, code: ActionCode): void {
    if (type === 'Hello' || type === 'Input' || type === 'Ping') return
    this.core.sendTo(session, { type: 'ActionResult', action: ActionKind[type], code })
  }

  /** Primer mensaje: tiene que ser un `Hello` que cierre por todos lados. */
  private greet(session: Session, bytes: Uint8Array, message: ClientMessage | null): void {
    if (message?.type !== 'Hello') {
      // Un `Hello` de otra versión puede tener otros campos: la versión va siempre primero.
      const other = bytes.length >= 3 && bytes[0] === 1 && bytes[1] + bytes[2] * 256 !== PROTOCOL_VERSION
      this.reject(session, other ? RejectCode.Version : RejectCode.Other, other ? TEXTS.version(GAME_VERSION) : TEXTS.broken)
      return
    }
    if (message.protocol !== PROTOCOL_VERSION || message.worldgen !== WORLDGEN_VERSION) {
      this.reject(session, RejectCode.Version, TEXTS.version(GAME_VERSION))
      return
    }
    const { password } = this.options
    if (password !== '' && !passwordMatches(password, message.password)) {
      this.reject(session, RejectCode.Password, message.password === '' ? TEXTS.passwordNeeded : TEXTS.password)
      return
    }
    const identity = identityOf(message.token)
    if (this.store?.isBanned(identity)) {
      this.reject(session, RejectCode.Kicked, TEXTS.banned)
      return
    }
    const name = cleanName(message.name)
    if (name === null) {
      this.reject(session, RejectCode.Name, TEXTS.name)
      return
    }
    const present = [...this.core.players.values()].find((p) => p.identity === identity)
    if (present?.session) this.reject(present.session, RejectCode.Other, TEXTS.replaced)
    if (this.core.players.size >= this.options.maxPlayers) {
      this.reject(session, RejectCode.Full, TEXTS.full)
      return
    }
    this.enter(session, identity, name)
  }

  private enter(session: Session, identity: string, wantedName: string): void {
    const { core } = this
    const taken = new Set([...core.players.values()].map((p) => p.name.toLowerCase()))
    const name = uniqueName(wantedName, (candidate) => taken.has(candidate.toLowerCase()))
    const player = this.leaving.get(identity) ?? this.loadPlayer(identity, name)
    this.leaving.delete(identity)
    player.name = name
    if (player.dead) respawn(core, player)
    player.lastInputAt = core.time
    player.healAt = null
    player.claimState = null
    player.history.clear()
    for (const notice of ENTRY_NOTICES) player.stale.add(notice)
    player.session = session
    session.player = player
    const { x, y, z } = player.state
    core.terrain.want(x, z)
    core.sendTo(session, {
      type: 'Welcome', protocol: PROTOCOL_VERSION, worldgen: WORLDGEN_VERSION, playerId: player.id,
      seed: core.terrain.world.params.seed, size: core.terrain.world.params.size, time: Math.floor(core.time) >>> 0,
      dayTime: this.dayTime, dayLengthSec: Math.round(this.options.dayLength * 60),
      serverName: this.options.name.slice(0, 64), pos: { x, y, z }, yaw: player.yaw,
    })
    core.addEntity(player)
    core.say(TEXTS.joined(name))
    this.log(`${TEXTS.joined(name)} Es el #${player.id}, identidad ${identity.slice(0, 16)}`)
  }

  private loadPlayer(identity: string, name: string): Player {
    const { core } = this
    const saved = this.store?.findPlayer(identity)
    if (!saved) {
      return createPlayer(core.newId(), identity, name, pickSpawn(core), createStarterInventory(core.rules.kit), 0, core.time)
    }
    const player = createPlayer(saved.id, identity, name, saved, saved.inventory, saved.selected, core.time)
    player.hp = saved.hp
    player.dead = saved.dead
    player.learned = saved.blueprints ?? []
    return player
  }

  // ───────────────────────────── bucle ─────────────────────────────

  /** Cuánto falta para que haya un paso que dar. */
  msUntilNextStep(nowMs: number): number {
    return Math.max(0, this.nextTick * TICK_MS - (nowMs - this.startMs))
  }

  /** Da los pasos que correspondan hasta `nowMs`. */
  step(nowMs: number): void {
    const now = nowMs - this.startMs
    for (let done = 0; done < MAX_CATCH_UP && this.nextTick * TICK_MS <= now + 1e-6; done++) {
      const start = performance.now()
      this.tick(this.nextTick * TICK_MS)
      this.nextTick++
      this.timer.add(performance.now() - start)
    }
    const behind = Math.floor((now + 1e-6) / TICK_MS) + 1 - this.nextTick
    if (behind > 0) {
      this.nextTick += behind
      this.timer.skip(behind)
    }
  }

  private tick(time: number): void {
    const { core } = this
    core.worldMs += time - core.time
    this.dayTime = (this.dayTime + (time - core.time) / (this.options.dayLength * 60_000)) % 1
    const elapsed = time - core.time
    const second = Math.floor(time / 1000) !== Math.floor(core.time / 1000)
    const minute = Math.floor(time / DAY_TIME_EVERY_MS) !== Math.floor(core.time / DAY_TIME_EVERY_MS)
    core.time = time

    for (const session of core.sessions) this.guard(session, () => this.runQueue(session))
    for (const player of core.players.values()) this.stepBody(player, elapsed)
    stepMachines(core)
    stepExplosives(core)
    stepUpkeep(core)
    stepProjectiles(core)
    const { round } = core.terrain
    for (const { id, state } of core.players.values()) {
      if ((round + id) % TERRAIN_EVERY === 0 || !core.terrain.isLoaded(state.x, state.z)) core.terrain.want(state.x, state.z)
    }
    core.terrain.pump(TERRAIN_BUDGET_MS)
    if (second) this.everySecond()
    if (minute) core.broadcast({ type: 'DayTime', dayTime: this.dayTime })

    this.executedTicks++
    this.snapshotDebt += SNAPSHOT_HZ
    const snapshot = this.snapshotDebt >= TICK_HZ
    if (snapshot) this.snapshotDebt -= TICK_HZ
    for (const session of core.sessions) this.guard(session, () => this.publish(session, snapshot))

    if (time >= this.nextSave) this.save()
  }

  /** Un error con un cliente lo saca a él: el servidor sigue para los demás. */
  private guard(session: Session, work: () => void): void {
    try {
      work()
    } catch (error) {
      this.log(`Error con ${session.player?.name ?? 'una conexión'}: ${error instanceof Error ? error.stack : String(error)}`)
      this.reject(session, RejectCode.Other, TEXTS.broken)
    }
  }

  private runQueue(session: Session): void {
    if (session.queue.length === 0) return
    const { queue } = session
    session.queue = []
    for (const { message, at, rejected } of queue) {
      const { player } = session
      if (!player) return
      if (message.type === 'Input') this.input(player, message, at)
      else this.answer(session, message, rejected ?? this.act(player, message, at))
    }
  }

  private input(player: Player, message: ClientMessage & { type: 'Input' }, at: number): void {
    player.lastInputAt = at
    if (player.dead) return
    player.yaw = message.yaw
    // El protocolo deja pasar un pelo más que π/2; `Snapshot` no.
    player.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, message.pitch))
    player.buttons = message.buttons
    stepPlayer(player.state, message, DT, this.core.terrain)
  }

  private act(player: Player, message: ClientMessage, at: number): ActionCode {
    const { core } = this
    if (message.type === 'Chat') return this.chat(player, message.text)
    if (message.type === 'Respawn') return respawn(core, player)
    if (message.type === 'RespawnAt') return respawnAt(core, player, message.pieceId)
    if (player.dead) return ActionCode.Dead
    // Termina la recarga que venció y nota si cambió el arma, antes de decidir nada.
    applyFire(core, player, tickFire(player.fire, player.inventory, at))
    switch (message.type) {
      case 'Fire': return fire(core, player, message, at)
      case 'Swing':
        player.healAt = null
        return swing(core, player, message, at)
      case 'Reload': return applyFire(core, player, startReload(player.fire, player.inventory, at))
      case 'SelectSlot': {
        if (message.slot >= BELT_SLOTS) return ActionCode.Invalid
        const next = selectSlot(player.fire, player.inventory, message.slot, at)
        if (next === player.fire) return ActionCode.Ok
        player.fire = next
        player.healAt = null
        player.stale.add('Inventory')
        return ActionCode.Ok
      }
      case 'MoveItem': {
        const moved = moveItem(player.inventory, message.from, message.to, message.count)
        if (!moved) return ActionCode.Invalid
        core.setInventory(player, moved)
        applyFire(core, player, tickFire(player.fire, moved, at))
        return ActionCode.Ok
      }
      case 'Build': return build(core, player, message)
      case 'Interact': return interact(core, player, message.entityId)
      case 'UseItem': return useItem(core, player, message.slot)
      case 'Craft': return craft(core, player, message.item, message.count)
      case 'CancelCraft': return cancelCraft(core, player, message.index)
      case 'Upgrade': return upgrade(core, player, message.pieceId, message.tier)
      case 'Repair': return repair(core, player, message.pieceId)
      case 'Demolish': return demolish(core, player, message.pieceId)
      case 'Learn': return learnRecipe(core, player, message.item)
      case 'Use': return use(core, player, message)
      case 'Transfer': return transferItem(core, player, message)
      case 'CloseContainer':
        if (player.open === null) return ActionCode.Invalid
        core.closeContainer(player)
        return ActionCode.Ok
      case 'DropItem': return dropItem(core, player, message.slot, message.count)
      // Mejorar, reparar y demoler llegan con la próxima fase de la etapa 2.
      default: return ActionCode.Invalid
    }
  }

  private chat(player: Player, raw: string): ActionCode {
    const text = cleanText(raw)
    if (text === '') return ActionCode.Invalid
    if (!text.startsWith('/')) {
      this.core.broadcast({ type: 'ChatMsg', from: player.name, text, kind: ChatKind.Player })
      this.log(`<${player.name}> ${text}`)
      return ActionCode.Ok
    }
    let reply: string = TEXTS.notAdmin
    if (this.options.admins.some((admin) => admin.length >= 16 && player.identity.startsWith(admin))) {
      this.log(`${player.name}: ${text}`)
      reply = this.command(text)
    }
    this.core.send(player, { type: 'ChatMsg', from: '', text: reply.slice(0, 200), kind: ChatKind.System })
    return ActionCode.Ok
  }

  /** Orden de la consola o de un administrador ya autorizado. */
  command(line: string): string {
    return runCommand(this, line)
  }

  setDayTime(dayTime: number): void {
    this.dayTime = dayTime
    this.core.broadcast({ type: 'DayTime', dayTime })
  }

  private stepBody(player: Player, elapsedMs: number): void {
    const { core } = this
    if (!player.dead) {
      // Gasta del mismo cupo que las entradas: callarse no regala pasos.
      if (core.time - player.lastInputAt > IDLE_MS && player.session?.allow('Input', core.time)) {
        player.buttons = 0
        stepPlayer(player.state, { buttons: 0, yaw: player.yaw, pitch: player.pitch }, DT, core.terrain)
      }
      applyFire(core, player, tickFire(player.fire, player.inventory, core.time))
      finishHealing(core, player)
      stepCrafting(core, player, elapsedMs)
      closeIfFar(core, player)
    }
    player.history.push(core.time, player.state)
    core.entityGrid.place(player.id, player, player.state.x, player.state.z)
  }

  private everySecond(): void {
    const { core } = this
    regrow(core)
    refillCrates(core)
    syncAllClaims(core)
    for (const entity of core.entities.values()) {
      if (entity.kind !== EntityKind.Bag || core.worldMs < entity.expiresAt) continue
      core.removeEntity(entity)
      core.dirtyBags.remove(entity.id)
    }
    for (const session of core.sessions) {
      if (!session.player && core.time - session.openedAt > HELLO_TIMEOUT_MS) {
        this.reject(session, RejectCode.Other, TEXTS.timeout)
      }
    }
  }

  private publish(session: Session, snapshot: boolean): void {
    const { player } = session
    if (!player) return
    const { core } = this
    if ((this.executedTicks + player.id) % SCENERY_EVERY === 0) session.sceneryDue = true
    const waiting = session.conn.bufferedBytes()
    if (waiting > CLOGGED_BYTES) {
      session.cloggedSince ??= core.time
      if (waiting > CLOGGED_LIMIT_BYTES || core.time - session.cloggedSince > CLOGGED_LIMIT_MS) {
        this.reject(session, RejectCode.Other, TEXTS.slow)
      }
      return
    }
    session.cloggedSince = null
    for (const notice of NOTICES) {
      const message = player.stale.delete(notice) ? this.notice(player, notice) : null
      if (message) core.sendTo(session, message)
    }
    if (session.sceneryDue) {
      session.sceneryDue = false
      updateScenery(core, session, player)
    }
    if (!snapshot) return
    updateEntities(core, session, player)
    core.sendTo(session, snapshotFor(core, session, player, session.lastSeq))
  }

  private notice(player: Player, notice: Notice): ServerMessage | null {
    switch (notice) {
      case 'Inventory': return { type: 'Inventory', slots: [...player.inventory], selected: player.fire.slot }
      case 'Blueprints': return { type: 'Blueprints', items: [...player.learned] }
      case 'CraftQueue': return {
        type: 'CraftQueue',
        jobs: player.craft.map(({ item, count, leftMs }) => (
          { item, count, leftMs: Math.ceil(leftMs), totalMs: recipeOf(item)?.craftMs ?? 0 })),
      }
      case 'Beds': return { type: 'Beds', beds: bedsOf(this.core, player) }
      case 'Claim': return claimMessage(this.core, player)
      case 'Container': return containerMessage(this.core, player)
    }
  }

  // ───────────────────────────── guardado ─────────────────────────────

  /** Todo lo sucio en una transacción. Si falla, queda sucio y se reintenta. */
  save(): boolean {
    this.nextSave = this.core.time + SAVE_EVERY_MS
    if (!this.store) return true
    const { core } = this
    const present = <T>(ids: Iterable<number>, from: ReadonlyMap<number, T>): T[] =>
      [...ids].flatMap((id) => from.get(id) ?? [])
    const players: SavedPlayer[] = []
    const overflowBags: SavedBag[] = []
    const clearOverflow: Player[] = []
    for (const player of [...core.players.values(), ...this.leaving.values()]) {
      const { saved, rest } = toSaved(player)
      players.push(saved)
      if (rest.length > 0) {
        player.overflowBagId ??= core.newId()
        overflowBags.push({
          id: player.overflowBagId, name: player.name,
          x: player.state.x, y: floorBelow(core, player.state), z: player.state.z,
          expiresAt: core.worldMs + BAG_LIFE_MS, inventory: pack(createInventory(), rest),
        })
      } else if (player.overflowBagId !== null) {
        clearOverflow.push(player)
      }
    }
    try {
      this.store.save({
        world: { nextId: core.nextId, worldMs: core.worldMs, dayTime: this.dayTime },
        players,
        pieces: present(core.dirtyPieces.changed, core.pieces),
        removedPieces: [...core.dirtyPieces.removed],
        bags: [
          ...present(core.dirtyBags.changed, core.entities).flatMap((e) => (e.kind === EntityKind.Bag ? e : [])),
          ...overflowBags,
        ],
        removedBags: [...core.dirtyBags.removed, ...clearOverflow.map((p) => p.overflowBagId!)],
        resources: present(core.dirtyResources.changed, core.resources),
        removedResources: [...core.dirtyResources.removed],
      })
    } catch (error) {
      this.log(`No se pudo guardar: ${error instanceof Error ? error.message : String(error)}`)
      return false
    }
    for (const player of clearOverflow) player.overflowBagId = null
    this.leaving.clear()
    core.dirtyPieces.clear()
    core.dirtyBags.clear()
    core.dirtyResources.clear()
    return true
  }

  /** Avisa, guarda y corta a todos. */
  shutdown(): boolean {
    for (const session of [...this.core.sessions]) this.reject(session, RejectCode.Other, TEXTS.stopping)
    return this.save()
  }
}

/** Con cola, se guarda como si la cancelara: si el servidor se corta, no pierde ni lo que no entra (`rest`). */
function toSaved({ id, identity, name, state, yaw, hp, dead, fire: { slot }, inventory, craft, learned }: Player) {
  const { x, y, z } = state
  const { inventory: savedInventory, rest } = addAll(inventory, cancelAll(craft))
  return {
    saved: { id, identity, name, x, y, z, yaw, hp, dead, selected: slot, blueprints: learned, inventory: savedInventory },
    rest,
  }
}

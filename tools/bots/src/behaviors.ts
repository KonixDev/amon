/** Qué hace cada bot. Juegan con las reglas: lo que gastan lo juntan. */
import { BUILD_RANGE, INTERACT_RANGE, MELEE_RANGE, canAfford, socketTransform, validatePlacement } from '@amon/shared/game'
import type { PlacementRequest } from '@amon/shared/game'
import { Button, ItemId, PieceKind, PlayerFlag } from '@amon/shared/protocol'
import type { BuildPiece, PlayerSnapshot, Vec3 } from '@amon/shared/protocol'
import { createRay, createRayHit, raycastWorld, resetHit, setRayBetween, setRayFromView } from '@amon/shared/sim'
import type { CylinderCollider } from '@amon/shared/sim'
import type { Behavior, Bot, Intent } from './bot.ts'

export const MODES = ['quieto', 'caminar', 'juntar', 'construir', 'pelear'] as const
export type Mode = (typeof MODES)[number]
/** Cómo se reparten en `mixto`: de a cinco, uno de cada uno. */
const MIX: readonly Mode[] = ['construir', 'pelear', 'juntar', 'caminar', 'quieto']

export function modeFor(mode: Mode | 'mixto', index: number): Mode {
  return mode === 'mixto' ? MIX[index % MIX.length] : mode
}

const ray = createRay()
const hit = createRayHit()

const yawTo = (from: { x: number; z: number }, to: { x: number; z: number }): number =>
  Math.atan2(from.x - to.x, from.z - to.z)
const flatDistance = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z)

// ───────────────────────────── caminar ─────────────────────────────

const LOOK_AHEAD = 1.8
/** Agua hasta la cintura: más hondo se rodea. */
const MAX_WADE = 0.9
const DETOURS = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI]
const THINK_MS = 150
const STUCK_MS = 1200

/** Va a un punto rodeando árboles, piezas y agua. Sin mapa: tantea adelante y, si no avanza, salta y se corre. */
class Walker {
  private yaw = 0
  private thinkAt = 0
  private checkAt = 0
  private from = { x: 0, z: 0 }
  private escapeUntil = 0
  private side = 1

  go(bot: Bot, now: number, to: { x: number; z: number }, run: boolean, ignore = 0): Intent {
    if (now >= this.checkAt) {
      if (this.checkAt > 0 && now < this.checkAt + STUCK_MS && flatDistance(this.from, bot.state) < 0.8) {
        this.escapeUntil = now + 700
        this.side = -this.side
      }
      this.checkAt = now + STUCK_MS
      this.from = { x: bot.state.x, z: bot.state.z }
    }
    if (now < this.escapeUntil) {
      return { buttons: Button.Forward | Button.Jump, yaw: this.yaw + this.side * 1.4, pitch: 0 }
    }
    if (now >= this.thinkAt) {
      this.thinkAt = now + THINK_MS
      const straight = yawTo(bot.state, to)
      const turn = DETOURS.find((d) => this.isClear(bot, straight + d * this.side, ignore)) ?? 0
      this.yaw = straight + turn * this.side
    }
    return { buttons: Button.Forward | (run ? Button.Run : 0), yaw: this.yaw, pitch: 0 }
  }

  private isClear(bot: Bot, yaw: number, ignore: number): boolean {
    const { x, y, z } = bot.state
    const ahead = { x: x - Math.sin(yaw) * 2.5, z: z - Math.cos(yaw) * 2.5 }
    if (bot.world.depth(ahead.x, ahead.z) > Math.max(MAX_WADE, bot.world.depth(x, z))) return false
    setRayFromView(ray, x, y + 0.6, z, yaw, 0, LOOK_AHEAD)
    resetHit(hit)
    raycastWorld(bot.world, ray, hit)
    // Una loma no frena; un tronco, una roca o una pared, sí.
    return hit.kind === 'none' || hit.kind === 'terrain' || (hit.kind === 'cylinder' && hit.id === ignore)
  }
}

/** Un lugar seco a no más de `radius` de `home`. */
function dryPoint(bot: Bot, home: { x: number; z: number }, radius: number): { x: number; z: number } {
  for (let tries = 0; tries < 12; tries++) {
    const angle = bot.random() * Math.PI * 2
    const distance = radius * (0.3 + 0.7 * bot.random())
    const at = { x: home.x + Math.cos(angle) * distance, z: home.z + Math.sin(angle) * distance }
    if (bot.world.ground(at.x, at.z) !== null && bot.world.depth(at.x, at.z) === 0) return at
  }
  return home
}

/** Pasea alrededor de donde empezó, un tramo caminando y otro corriendo. */
function wander(radius = 30): Behavior {
  const walker = new Walker()
  let home: { x: number; z: number } | null = null
  let to = { x: 0, z: 0 }
  let until = 0
  let run = false
  return (bot, now) => {
    // Reapareció lejos: el paseo sigue desde ahí.
    if (!home || flatDistance(home, bot.state) > radius * 3) {
      home = { x: bot.state.x, z: bot.state.z }
      until = 0
    }
    if (now >= until || flatDistance(to, bot.state) < 1) {
      to = dryPoint(bot, home, radius)
      until = now + 15_000
      run = bot.random() < 0.5
    }
    return walker.go(bot, now, to, run)
  }
}

function still(): Behavior {
  return (_bot, now) => ({ buttons: 0, yaw: Math.sin(now / 4000), pitch: 0 })
}

// ───────────────────────────── juntar ─────────────────────────────

/** Tala el árbol más cercano; si no hay a la vista, va para donde hay bosque. */
function gather(): Behavior {
  const walker = new Walker()
  const roam = wander(60)
  const skipped = new Set<number>()
  let tree: CylinderCollider | null = null
  let giveUpAt = 0
  let forest: { x: number; z: number } | null = null
  let lookAt = 0
  return (bot, now) => {
    if (tree && (bot.world.isDepleted(tree.id) || flatDistance(tree, bot.state) > 80)) tree = null
    if (tree && now > giveUpAt) {
      skipped.add(tree.id)
      tree = null
    }
    if (!tree) {
      const { x, y, z } = bot.state
      tree = bot.world.nearestTree(x, z, 60, (t) => !skipped.has(t.id) && Math.abs(t.y - y) < 25)
      if (!tree) {
        if (now >= lookAt) {
          lookAt = now + 20_000
          forest = bot.world.forestNear(x, z)
        }
        return forest && flatDistance(forest, bot.state) > 5 ? walker.go(bot, now, forest, true) : roam(bot, now)
      }
      giveUpAt = now + 25_000
    }
    const target = tree
    const ready = bot.equip(ItemId.StoneHatchet, now)
    if (flatDistance(target, bot.state) - target.radius > MELEE_RANGE - 0.9) {
      return walker.go(bot, now, target, true, target.id)
    }
    const yaw = yawTo(bot.state, target)
    return ready ? { buttons: 0, yaw, pitch: 0, act: () => bot.swing(yawTo(bot.state, target), 0) } : { buttons: 0, yaw, pitch: 0 }
  }
}

// ───────────────────────────── construir ─────────────────────────────

/** Lo que tarda como mucho en verse una pieza pedida. Después se prueba otra cosa. */
const BUILD_WAIT_MS = 1500
const FIRST_WOOD = 70

function placementOf(bot: Bot, request: PlacementRequest): ReturnType<typeof validatePlacement> {
  return validatePlacement(request, {
    world: bot.world, builder: bot.state, inventory: bot.inventory,
    piece: (id) => bot.world.pieces.get(id) ?? null, structures: bot.world.structures,
    forEachPiece: (x, z, reach, cb) => { bot.world.forEachPiece(x, z, reach, cb) },
    forEachPlayer: (cb) => {
      cb(bot.state)
      for (const { x, y, z, flags } of bot.players.values()) {
        if ((flags & PlayerFlag.Dead) === 0) cb({ x, y, z, crouching: (flags & PlayerFlag.Crouching) !== 0 })
      }
    },
  })
}

/** Dónde entra un cimiento alrededor, o `null`. */
function foundationSpot(bot: Bot): PlacementRequest | null {
  const start = bot.random() * Math.PI * 2
  for (const distance of [3.2, 4.2, 5.2]) {
    for (let i = 0; i < 12; i++) {
      const angle = start + (i * Math.PI) / 6
      const pos = { x: bot.state.x + Math.cos(angle) * distance, y: bot.state.y, z: bot.state.z + Math.sin(angle) * distance }
      const request = { piece: PieceKind.Foundation, targetId: 0, socket: 0, pos, yaw: angle }
      if (placementOf(bot, request).ok) return request
    }
  }
  return null
}

/** Una pared que entre desde donde está parado, en alguno de sus cimientos. */
function wallSpot(bot: Bot, base: BuildPiece): PlacementRequest | null {
  for (let socket = 0; socket < 4; socket++) {
    const at = socketTransform(PieceKind.Wall, base, socket)
    if (!at) continue
    const request = { piece: PieceKind.Wall, targetId: base.id, socket, pos: { x: at.x, y: at.y, z: at.z }, yaw: at.yaw }
    if (placementOf(bot, request).ok) return request
  }
  return null
}

/** Junta madera, pone un cimiento, lo rodea de paredes y empieza otro. */
function construct(): Behavior {
  const collect = gather()
  const roam = wander(20)
  const walker = new Walker()
  const mine = new Set<number>()
  let base: BuildPiece | null = null
  let waitUntil = 0
  let moveUntil = 0
  let walls = 0
  let spin = 0

  return (bot, now) => {
    for (const piece of bot.world.pieces.values()) {
      if (piece.owner !== bot.id || mine.has(piece.id)) continue
      mine.add(piece.id)
      bot.metrics.pieces++
      waitUntil = now + 300
      if (piece.piece === PieceKind.Foundation) {
        base = piece
        walls = 0
      } else walls++
    }
    if (base && (walls >= 4 || !bot.world.pieces.has(base.id) || flatDistance(base.pos, bot.state) > 80)) {
      base = null
      moveUntil = now + 3000
    }
    if (base ? !canAfford(bot.inventory, PieceKind.Wall) : bot.count(ItemId.Wood) < FIRST_WOOD) return collect(bot, now)

    if (now < moveUntil) {
      return base ? walker.go(bot, now, around(base.pos, spin), false) : roam(bot, now)
    }
    const idle: Intent = { buttons: 0, yaw: base ? yawTo(bot.state, base.pos) : 0, pitch: -0.3 }
    if (base && flatDistance(base.pos, bot.state) > BUILD_RANGE - 1) return walker.go(bot, now, around(base.pos, spin), true)
    if (!bot.equip(ItemId.BuildingPlan, now) || now < waitUntil) return idle
    const request = base ? wallSpot(bot, base) : foundationSpot(bot)
    if (!request) {
      // Acá no entra: se corre un poco y prueba de nuevo.
      spin += 1.3
      moveUntil = now + 1200
      return idle
    }
    waitUntil = now + BUILD_WAIT_MS
    return { ...idle, act: () => bot.build(request) }
  }
}

function around({ x, z }: { x: number; z: number }, angle: number): { x: number; z: number } {
  return { x: x + Math.cos(angle) * 3.6, z: z + Math.sin(angle) * 3.6 }
}

// ───────────────────────────── pelear ─────────────────────────────

const FIGHT_RANGE = 14
const BAG_RADIUS = 25

function nearestEnemy(bot: Bot): PlayerSnapshot | null {
  let best: PlayerSnapshot | null = null
  let nearest = Infinity
  for (const player of bot.players.values()) {
    const distance = flatDistance(player, bot.state)
    if ((player.flags & PlayerFlag.Dead) !== 0 || distance >= nearest) continue
    nearest = distance
    best = player
  }
  return best
}

function canSee(bot: Bot, at: Vec3): boolean {
  const { x, y, z } = bot.eyes
  setRayBetween(ray, x, y, z, at.x, at.y, at.z)
  resetHit(hit)
  return !raycastWorld(bot.world, ray, hit)
}

/** Con qué pelea: pistola, arco cuando se queda sin balas y hacha cuando no le queda nada. */
function weaponFor(bot: Bot): ItemId {
  const has = (gun: ItemId, ammo: ItemId): boolean =>
    bot.inventory.some((s) => s.item === gun && (s.extra > 0 || bot.count(ammo) > 0))
  if (has(ItemId.Pistol9mm, ItemId.Ammo9mm)) return ItemId.Pistol9mm
  return has(ItemId.Bow, ItemId.Arrow) ? ItemId.Bow : ItemId.StoneHatchet
}

/**
 * Persigue al jugador más cercano que ve y le tira. Si no ve a nadie va hacia el bot más cercano del
 * proceso (`others`): en un mapa de 4 km, por azar no se cruzan. Después de pelear se lleva la bolsa.
 */
function fight(others: () => readonly Bot[]): Behavior {
  const walker = new Walker()
  const roam = wander(60)
  const visited = new Set<number>()
  return (bot, now) => {
    const enemy = nearestEnemy(bot)
    const near = enemy !== null && flatDistance(enemy, bot.state) < BAG_RADIUS
    if (!near) {
      for (const [id, at] of bot.bags) {
        if (visited.has(id) || flatDistance(at, bot.state) > BAG_RADIUS) continue
        if (flatDistance(at, bot.state) > INTERACT_RANGE - 1.2) return walker.go(bot, now, at, true)
        visited.add(id)
        return { buttons: 0, yaw: yawTo(bot.state, at), pitch: -0.5, act: () => bot.interact(id) }
      }
    }
    if (!enemy) {
      const mates = others().filter((other) => other !== bot && other.online && !other.dead)
        .sort((a, b) => flatDistance(a.state, bot.state) - flatDistance(b.state, bot.state))
      return mates.length > 0 ? walker.go(bot, now, mates[0].state, true) : roam(bot, now)
    }
    const weapon = weaponFor(bot)
    const ready = bot.equip(weapon, now)
    const at: Vec3 = { x: enemy.x, y: enemy.y + ((enemy.flags & PlayerFlag.Crouching) !== 0 ? 0.7 : 1.1), z: enemy.z }
    const distance = flatDistance(enemy, bot.state)
    const melee = weapon === ItemId.StoneHatchet
    if (distance > (melee ? MELEE_RANGE - 0.7 : FIGHT_RANGE) || !canSee(bot, at)) return walker.go(bot, now, enemy, true)
    const pitch = Math.atan2(at.y - bot.eyes.y, Math.max(0.1, distance))
    const aim: Intent = { buttons: melee ? 0 : Button.Aim, yaw: yawTo(bot.state, enemy), pitch }
    if (!ready) return aim
    if (melee) return { ...aim, act: () => bot.swing(yawTo(bot.state, enemy), pitch) }
    return { ...aim, act: () => { if (bot.loaded > 0) bot.fireAt(at); else if (weapon === ItemId.Pistol9mm) bot.reload() } }
  }
}

export function createBehavior(mode: Mode, others: () => readonly Bot[]): Behavior {
  switch (mode) {
    case 'quieto': return still()
    case 'caminar': return wander()
    case 'juntar': return gather()
    case 'construir': return construct()
    case 'pelear': return fight(others)
  }
}

/** Flechas y balas en vuelo. El servidor decide a quién le pegan; acá solo se las ve. */
import { ItemId } from '@amon/shared/protocol'
import { isFirearm, rangedOf } from '@amon/shared/game'
import { createProjectile, createRay, createRayHit, resetHit, sweepProjectile } from '@amon/shared/sim'
import type { CollisionWorld, ProjectileDef, ProjectileState } from '@amon/shared/sim'

const STUCK_MS = 12_000
/** Un proyectil propio espera a que el servidor le ponga número este tiempo. */
const ADOPT_MS = 1500
/** El trazo propio sale de la mano y se junta con el real a esta distancia. */
const MERGE_DISTANCE = 14

export interface ProjectileSink {
  setProjectile(id: number, item: ItemId, x: number, y: number, z: number, vx: number, vy: number, vz: number): void
  removeProjectile(id: number): void
}
interface Flying {
  id: number
  item: ItemId
  state: ProjectileState
  def: Readonly<ProjectileDef>
  dir: Vec
  bornAt: number
  /** Hora en la que se borra una vez clavado; `null` = en vuelo. */
  stuckUntil: number | null
  hand: Vec | null
  adopted: boolean
  travelled: number
}
interface Vec { x: number; y: number; z: number }

const ray = createRay()
const hit = createRayHit()

/** El servidor puede nombrar el arma o la munición. */
function weaponFor(item: ItemId): ItemId {
  return item === ItemId.Arrow ? ItemId.Bow : item === ItemId.Ammo9mm ? ItemId.Pistol9mm : item
}

export class Projectiles {
  private readonly flying = new Map<number, Flying>()
  /** Número del servidor → número local. */
  private readonly alias = new Map<number, number>()
  private nextLocal = -1

  constructor(private readonly sink: ProjectileSink) {}

  get count(): number { return this.flying.size }

  /** Tiro propio: `hand` es de dónde parece salir, respecto del ojo. */
  shoot(item: ItemId, origin: Vec, dir: Vec, hand: Vec, now: number): void {
    const weapon = rangedOf(item)
    if (weapon) this.add(this.nextLocal--, item, origin, { x: dir.x * weapon.speed, y: dir.y * weapon.speed, z: dir.z * weapon.speed }, hand, now)
  }

  /** Aviso del servidor. Si es el tiro propio que ya se dibuja, solo lo reconoce. */
  enter(id: number, rawItem: ItemId, pos: Vec, vel: Vec, now: number): void {
    const item = weaponFor(rawItem)
    const speed = Math.hypot(vel.x, vel.y, vel.z)
    if (!(speed > 0) || this.alias.has(id)) return
    let mine: Flying | null = null
    let closest = 0.9995
    for (const own of this.flying.values()) {
      if (own.id > 0 || own.adopted || own.item !== item || now - own.bornAt > ADOPT_MS) continue
      // Los perdigones salen casi juntos: es el que va más derecho a donde dice el servidor.
      const along = (own.dir.x * vel.x + own.dir.y * vel.y + own.dir.z * vel.z) / speed
      if (along < closest) continue
      closest = along
      mine = own
    }
    if (mine) {
      mine.adopted = true
      this.alias.set(id, mine.id)
      return
    }
    this.alias.set(id, id)
    this.add(id, item, pos, vel, null, now)
  }

  leave(id: number, now: number): void {
    const local = this.alias.get(id)
    this.alias.delete(id)
    const p = local === undefined ? undefined : this.flying.get(local)
    // Clavada en algo: se queda un rato. En el aire: pegó en un jugador o se perdió.
    if (p && (p.stuckUntil === null || now >= p.stuckUntil)) this.drop(p.id)
  }

  private add(id: number, item: ItemId, pos: Vec, vel: Vec, hand: Vec | null, now: number): void {
    const weapon = rangedOf(item)
    if (!weapon) return
    const speed = Math.hypot(vel.x, vel.y, vel.z)
    this.flying.set(id, {
      id, item, def: weapon.projectile, state: createProjectile(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z),
      dir: { x: vel.x / speed, y: vel.y / speed, z: vel.z / speed }, bornAt: now, stuckUntil: null, hand, adopted: false, travelled: 0,
    })
  }

  step(dt: number, world: CollisionWorld, now: number): void {
    for (const p of this.flying.values()) {
      if (p.stuckUntil !== null) {
        if (now >= p.stuckUntil) this.drop(p.id)
        continue
      }
      resetHit(hit)
      const touched = sweepProjectile(p.state, p.def, dt, world, ray, hit)
      p.travelled += Math.hypot(p.state.x - p.state.px, p.state.y - p.state.py, p.state.z - p.state.pz)
      if (touched) {
        if (isFirearm(p.item)) {
          this.drop(p.id)
          continue
        }
        p.state.px = p.state.x = hit.x
        p.state.py = p.state.y = hit.y
        p.state.pz = p.state.z = hit.z
        p.stuckUntil = now + STUCK_MS
        p.hand = null
      } else if (p.state.age >= p.def.life) this.drop(p.id)
    }
  }

  draw(alpha: number): void {
    for (const p of this.flying.values()) {
      const { state: s } = p
      const k = p.hand ? Math.max(1 - (p.travelled * alpha) / MERGE_DISTANCE, 0) : 0
      this.sink.setProjectile(
        p.id, p.item, s.px + (s.x - s.px) * alpha + (p.hand?.x ?? 0) * k, s.py + (s.y - s.py) * alpha + (p.hand?.y ?? 0) * k,
        s.pz + (s.z - s.pz) * alpha + (p.hand?.z ?? 0) * k, s.vx, s.vy, s.vz)
    }
  }

  clear(): void {
    for (const id of [...this.flying.keys()]) this.drop(id)
    this.alias.clear()
  }

  private drop(id: number): void {
    this.flying.delete(id)
    this.sink.removeProjectile(id)
  }
}

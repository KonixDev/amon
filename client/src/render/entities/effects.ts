/** Astillas, polvo, chispas, fogonazos, explosiones y luces de mecha. Cupos fijos: no asigna memoria al jugar. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, Points, PointsMaterial, Sprite, SpriteMaterial,
} from 'three'
import type { Texture } from 'three'
import { ImpactKind } from '@amon/shared/protocol'
import type { EntityHost } from '../api.ts'

const MAX = 768
const BLAST_POOL = 10
const SMOKE_POOL = 32
const FUSE_POOL = 8

const LOOK: Record<ImpactKind, { color: number; count: number; speed: number; life: number }> = {
  [ImpactKind.Dirt]: { color: 0x6b5a44, count: 16, speed: 2.4, life: 0.6 },
  [ImpactKind.Wood]: { color: 0xb08a5a, count: 14, speed: 2.8, life: 0.7 },
  [ImpactKind.Stone]: { color: 0x9a978f, count: 16, speed: 3, life: 0.55 },
  [ImpactKind.Metal]: { color: 0xffc46b, count: 14, speed: 4.5, life: 0.3 },
  [ImpactKind.Flesh]: { color: 0x7a1512, count: 14, speed: 1.9, life: 0.5 },
  [ImpactKind.Explosion]: { color: 0xff8a3b, count: 48, speed: 7.5, life: 0.95 },
}

export function glowTexture(): Texture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    glow.addColorStop(0, 'rgba(255,255,255,1)')
    glow.addColorStop(0.3, 'rgba(255,255,255,0.75)')
    glow.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 64, 64)
  }
  return new CanvasTexture(canvas)
}

interface BlastSlot { sprite: Sprite; left: number; duration: number }
interface SmokeSlot { sprite: Sprite; left: number; duration: number; vx: number; vy: number; vz: number }

export class Effects {
  private readonly position = new Float32Array(MAX * 3)
  private readonly color = new Float32Array(MAX * 3)
  private readonly velocity = new Float32Array(MAX * 3)
  private readonly life = new Float32Array(MAX)
  private readonly geometry = new BufferGeometry()
  private readonly points: Points
  private readonly flashes: { sprite: Sprite; left: number }[] = []
  private readonly blasts: BlastSlot[] = []
  private readonly smokes: SmokeSlot[] = []
  private readonly fuseSprites: Sprite[] = []
  private readonly tint = new Color()
  private next = 0
  private nextBlast = 0
  private nextSmoke = 0

  constructor(private readonly host: EntityHost, glow: Texture) {
    this.position.fill(-9999)
    this.geometry.setAttribute('position', new BufferAttribute(this.position, 3))
    this.geometry.setAttribute('color', new BufferAttribute(this.color, 3))
    this.points = new Points(this.geometry, new PointsMaterial({
      size: 0.065, map: glow, vertexColors: true, transparent: true, alphaTest: 0.25, depthWrite: false, sizeAttenuation: true,
    }))
    this.points.frustumCulled = false
    host.add(this.points)
    for (let i = 0; i < 4; i++) {
      const sprite = new Sprite(new SpriteMaterial({ map: glow, color: 0xffc873, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }))
      sprite.scale.setScalar(0.45)
      sprite.visible = false
      host.add(sprite)
      this.flashes.push({ sprite, left: 0 })
    }
    for (let i = 0; i < BLAST_POOL; i++) {
      const sprite = new Sprite(new SpriteMaterial({ map: glow, color: 0xffa84c, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }))
      sprite.visible = false
      host.add(sprite)
      this.blasts.push({ sprite, left: 0, duration: 0.28 })
    }
    for (let i = 0; i < SMOKE_POOL; i++) {
      const sprite = new Sprite(new SpriteMaterial({ map: glow, color: 0x3b3835, transparent: true, opacity: 0, depthWrite: false }))
      sprite.visible = false
      host.add(sprite)
      this.smokes.push({ sprite, left: 0, duration: 1.35, vx: 0, vy: 0, vz: 0 })
    }
    for (let i = 0; i < FUSE_POOL; i++) {
      const sprite = new Sprite(new SpriteMaterial({ map: glow, color: 0xff3524, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }))
      sprite.scale.setScalar(0.24)
      sprite.visible = false
      host.add(sprite)
      this.fuseSprites.push(sprite)
    }
  }

  impact(kind: ImpactKind, x: number, y: number, z: number): void {
    const look = LOOK[kind]
    this.tint.set(look.color)
    const isBlast = kind === ImpactKind.Explosion
    for (let n = 0; n < look.count; n++) {
      const i = this.next
      this.next = (this.next + 1) % MAX
      const shade = isBlast && n % 3 === 0 ? 0.22 : 0.7 + Math.random() * 0.5
      this.position.set([x, y, z], i * 3)
      this.color.set([this.tint.r * shade, this.tint.g * shade, this.tint.b * shade], i * 3)
      const angle = Math.random() * Math.PI * 2
      const out = (isBlast ? 0.25 + Math.random() * 0.85 : Math.random() * 0.6) * look.speed
      this.velocity.set([Math.cos(angle) * out, (0.3 + Math.random() * 0.7) * look.speed, Math.sin(angle) * out], i * 3)
      this.life[i] = look.life * (0.6 + Math.random() * 0.7)
    }
    if (!isBlast) return
    const blast = this.blasts[this.nextBlast]!
    this.nextBlast = (this.nextBlast + 1) % BLAST_POOL
    blast.sprite.position.set(x, y + 0.15, z)
    blast.sprite.scale.setScalar(1.2)
    blast.sprite.material.opacity = 1
    blast.sprite.visible = true
    blast.left = blast.duration
    for (let s = 0; s < 4; s++) {
      const smoke = this.smokes[this.nextSmoke]!
      this.nextSmoke = (this.nextSmoke + 1) % SMOKE_POOL
      const a = (s * Math.PI) / 2 + Math.random() * 0.7
      const r = 0.25 + Math.random() * 0.35
      smoke.sprite.position.set(x + Math.cos(a) * r, y + 0.2 + Math.random() * 0.3, z + Math.sin(a) * r)
      smoke.sprite.scale.setScalar(0.9)
      smoke.sprite.material.opacity = 0.68
      smoke.sprite.visible = true
      smoke.vx = Math.cos(a) * (0.6 + Math.random() * 0.9)
      smoke.vy = 1.4 + Math.random() * 1.1
      smoke.vz = Math.sin(a) * (0.6 + Math.random() * 0.9)
      smoke.duration = 1.15 + Math.random() * 0.45
      smoke.left = smoke.duration
    }
  }

  setFuseLights(lights: readonly { x: number; y: number; z: number; lit: boolean }[]): void {
    for (let i = 0; i < FUSE_POOL; i++) {
      const sprite = this.fuseSprites[i]!
      const light = lights[i]
      if (!light || !light.lit) {
        sprite.visible = false
        continue
      }
      sprite.position.set(light.x, light.y, light.z)
      sprite.visible = true
    }
  }

  muzzle(x: number, y: number, z: number): void {
    const free = this.flashes.find((f) => f.left <= 0) ?? this.flashes[0]!
    free.sprite.position.set(x, y, z)
    free.sprite.visible = true
    free.left = 0.06
  }

  update(dt: number): void {
    for (const flash of this.flashes) {
      flash.left -= dt
      if (flash.left <= 0) flash.sprite.visible = false
    }
    for (const blast of this.blasts) {
      if (blast.left <= 0) continue
      blast.left -= dt
      if (blast.left <= 0) {
        blast.sprite.visible = false
        continue
      }
      const p = 1 - blast.left / blast.duration
      blast.sprite.scale.setScalar(1.2 + p * 3.8)
      blast.sprite.material.opacity = Math.max(0, 1 - p * p)
    }
    for (const smoke of this.smokes) {
      if (smoke.left <= 0) continue
      smoke.left -= dt
      if (smoke.left <= 0) {
        smoke.sprite.visible = false
        continue
      }
      const p = 1 - smoke.left / smoke.duration
      smoke.sprite.position.x += smoke.vx * dt
      smoke.sprite.position.y += smoke.vy * dt
      smoke.sprite.position.z += smoke.vz * dt
      smoke.vy *= Math.exp(-dt * 1.4)
      smoke.sprite.scale.setScalar(0.9 + p * 3.2)
      smoke.sprite.material.opacity = 0.65 * (1 - p)
    }
    let alive = false
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue
      alive = true
      const o = i * 3
      this.life[i] -= dt
      if (this.life[i] <= 0) {
        this.position[o + 1] = -9999
        continue
      }
      this.velocity[o + 1] -= 9.81 * dt
      for (let k = 0; k < 3; k++) this.position[o + k] += this.velocity[o + k] * dt
    }
    this.points.visible = alive
    if (alive) for (const name of ['position', 'color']) this.geometry.getAttribute(name).needsUpdate = true
  }

  dispose(): void {
    this.geometry.dispose()
    this.host.remove(this.points)
    for (const { sprite } of this.flashes) {
      this.host.remove(sprite)
      sprite.material.dispose()
    }
    for (const { sprite } of this.blasts) {
      this.host.remove(sprite)
      sprite.material.dispose()
    }
    for (const { sprite } of this.smokes) {
      this.host.remove(sprite)
      sprite.material.dispose()
    }
    for (const sprite of this.fuseSprites) {
      this.host.remove(sprite)
      sprite.material.dispose()
    }
  }
}

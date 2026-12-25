/** Astillas, polvo, chispas y fogonazos. Un solo buffer de puntos: no asigna memoria al jugar. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, Points, PointsMaterial, Sprite, SpriteMaterial,
} from 'three'
import type { Texture } from 'three'
import { ImpactKind } from '@amon/shared/protocol'
import type { EntityHost } from '../api.ts'

const MAX = 480
const LOOK: Record<ImpactKind, { color: number; count: number; speed: number; life: number }> = {
  [ImpactKind.Dirt]: { color: 0x6b5a44, count: 16, speed: 2.4, life: 0.6 },
  [ImpactKind.Wood]: { color: 0xb08a5a, count: 14, speed: 2.8, life: 0.7 },
  [ImpactKind.Stone]: { color: 0x9a978f, count: 16, speed: 3, life: 0.55 },
  [ImpactKind.Metal]: { color: 0xffc46b, count: 14, speed: 4.5, life: 0.3 },
  [ImpactKind.Flesh]: { color: 0x7a1512, count: 14, speed: 1.9, life: 0.5 },
  [ImpactKind.Explosion]: { color: 0xff7a2b, count: 36, speed: 6, life: 0.9 },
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

export class Effects {
  private readonly position = new Float32Array(MAX * 3)
  private readonly color = new Float32Array(MAX * 3)
  private readonly velocity = new Float32Array(MAX * 3)
  private readonly life = new Float32Array(MAX)
  private readonly geometry = new BufferGeometry()
  private readonly points: Points
  private readonly flashes: { sprite: Sprite; left: number }[] = []
  private readonly tint = new Color()
  private next = 0

  constructor(private readonly host: EntityHost, glow: Texture) {
    this.position.fill(-9999)
    this.geometry.setAttribute('position', new BufferAttribute(this.position, 3))
    this.geometry.setAttribute('color', new BufferAttribute(this.color, 3))
    this.points = new Points(this.geometry, new PointsMaterial({
      size: 0.055, map: glow, vertexColors: true, transparent: true, alphaTest: 0.25, depthWrite: false, sizeAttenuation: true,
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
  }

  impact(kind: ImpactKind, x: number, y: number, z: number): void {
    const look = LOOK[kind]
    this.tint.set(look.color)
    for (let n = 0; n < look.count; n++) {
      const i = this.next
      this.next = (this.next + 1) % MAX
      const shade = 0.7 + Math.random() * 0.5
      this.position.set([x, y, z], i * 3)
      this.color.set([this.tint.r * shade, this.tint.g * shade, this.tint.b * shade], i * 3)
      const angle = Math.random() * Math.PI * 2
      const out = Math.random() * look.speed * 0.6
      this.velocity.set([Math.cos(angle) * out, (0.3 + Math.random() * 0.7) * look.speed, Math.sin(angle) * out], i * 3)
      this.life[i] = look.life * (0.6 + Math.random() * 0.7)
    }
  }

  muzzle(x: number, y: number, z: number): void {
    const free = this.flashes.find((f) => f.left <= 0) ?? this.flashes[0]
    free.sprite.position.set(x, y, z)
    free.sprite.visible = true
    free.left = 0.06
  }

  update(dt: number): void {
    for (const flash of this.flashes) {
      flash.left -= dt
      if (flash.left <= 0) flash.sprite.visible = false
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
    for (const { sprite } of this.flashes) this.host.remove(sprite)
  }
}

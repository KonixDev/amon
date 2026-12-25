/** Primera persona: brazo, arma, balanceo, golpe, retroceso, recarga y apuntado. Todo calculado, sin clips. */
import { CapsuleGeometry, Group, Mesh, MeshStandardMaterial, PointLight, Sprite, SpriteMaterial } from 'three'
import type { Camera, Object3D, Texture, WebGLRenderer } from 'three'
import { ItemId } from '@amon/shared/protocol'
import { bakeArm } from './arm.ts'
import { group, part } from './models.ts'
import type { Models } from './models.ts'

interface Hold { x: number; y: number; z: number; rx: number; ry: number; rz: number; aimX: number; aimY: number; aimZ: number; muzzle: number }
/** Dónde queda la empuñadura respecto del ojo, en la cadera y apuntando. */
const HOLDS: Partial<Record<ItemId, Hold>> = {
  [ItemId.Rock]: { x: 0.24, y: -0.2, z: -0.46, rx: 0.2, ry: 0.3, rz: 0, aimX: 0.18, aimY: -0.16, aimZ: -0.45, muzzle: 0 },
  [ItemId.StoneHatchet]: { x: 0.26, y: -0.25, z: -0.48, rx: -0.25, ry: 0.25, rz: 0.12, aimX: 0.2, aimY: -0.2, aimZ: -0.46, muzzle: 0 },
  [ItemId.BuildingPlan]: { x: 0.12, y: -0.21, z: -0.46, rx: 0.75, ry: 0.12, rz: 0.02, aimX: 0.06, aimY: -0.17, aimZ: -0.42, muzzle: 0 },
  [ItemId.Bow]: { x: 0.17, y: -0.13, z: -0.62, rx: 0, ry: 0.05, rz: -0.35, aimX: 0.07, aimY: -0.08, aimZ: -0.58, muzzle: 0.7 },
  [ItemId.Pistol9mm]: { x: 0.18, y: -0.17, z: -0.48, rx: 0, ry: 0.03, rz: 0, aimX: 0, aimY: -0.087, aimZ: -0.42, muzzle: 0.2 },
  [ItemId.Bandage]: { x: 0.16, y: -0.2, z: -0.42, rx: 0.3, ry: 0.4, rz: 0, aimX: 0.1, aimY: -0.16, aimZ: -0.4, muzzle: 0 },
}
const ease = (from: number, to: number, dt: number, seconds: number): number => from + (to - from) * (1 - Math.exp(-dt / seconds))

/** Manga y puño lisos: solo si falta el personaje. */
function simpleArm(): Object3D {
  const forearm = part(new CapsuleGeometry(0.043, 0.34, 6, 14), new MeshStandardMaterial({ color: 0x3e463c, roughness: 0.95 }), 0.055, -0.15, 0.24)
  forearm.rotation.set(1.05, 0, 0.2)
  return group(forearm, part(new CapsuleGeometry(0.036, 0.04, 8, 14), new MeshStandardMaterial({ color: 0x2b2e2b, roughness: 0.8 }), 0.006, -0.012, 0.016))
}

export class ViewModel {
  readonly root = new Group()
  private readonly pivot = new Group()
  private readonly arm: Object3D
  private readonly flash: Sprite
  private readonly light = new PointLight(0xffc27a, 0, 9, 2)
  private nocked: Object3D | null = null
  private item: ItemId = ItemId.None
  private readonly held = new Map<ItemId, Object3D>()
  private visible = true
  private draw = 0
  private walk = 0
  private amount = 0
  private aim = 0
  private swingAt = 1
  private kick = 0
  private flashLeft = 0
  private reloadLeft = 0
  private reloadTotal = 1
  private speed = 0
  private grounded = true
  private aiming = false
  private swayX = 0
  private swayY = 0

  constructor(private readonly models: Models, glow: Texture) {
    this.arm = (models.player && bakeArm(models.player)) ?? simpleArm()
    this.pivot.add(this.arm)
    this.root.add(this.pivot)
    this.flash = new Sprite(new SpriteMaterial({ map: glow, color: 0xffc873, transparent: true, depthWrite: false, blending: 2, toneMapped: false }))
    this.flash.visible = false
    this.pivot.add(this.flash)
    this.root.add(this.light)
    this.near(this.arm)
    this.near(this.flash)
  }

  /** El arma ocupa el frente del rango de profundidad: no se mete en las paredes. */
  private near(object: Object3D): void {
    object.traverse((child) => {
      child.frustumCulled = false
      child.renderOrder = 50
      child.castShadow = false
      if (child instanceof Mesh) child.receiveShadow = false
      child.onBeforeRender = (renderer: WebGLRenderer) => { renderer.getContext().depthRange(0, 0.04) }
      child.onAfterRender = (renderer: WebGLRenderer) => { renderer.getContext().depthRange(0, 1) }
    })
  }

  setHeld(item: ItemId, visible: boolean): void {
    this.visible = visible
    if (item === this.item) return
    const before = this.held.get(this.item)
    if (before) before.visible = false
    this.item = item
    this.draw = 0
    this.reloadLeft = 0
    this.swingAt = 1
    let model = this.held.get(item)
    const source = this.models.items.get(item)
    if (!model && source) {
      model = group(source.clone())
      // Se sostienen de un borde o asoman del puño: no van centradas en la palma.
      if (item === ItemId.BuildingPlan) model.children[0].position.set(-0.1, 0.035, -0.09)
      if (item === ItemId.Rock) model.children[0].position.set(-0.025, 0.05, -0.045)
      if (item === ItemId.Bandage) model.children[0].position.set(-0.015, 0.03, -0.03)
      if (item === ItemId.Bow) {
        this.nocked = this.models.arrow.clone()
        this.nocked.position.set(0.012, 0.01, 0.13)
        model.add(this.nocked)
      }
      this.near(model)
      this.held.set(item, model)
      this.pivot.add(model)
    }
    if (model) model.visible = true
  }

  setMotion(speed: number, grounded: boolean, aiming: boolean, turnX: number, turnY: number): void {
    this.speed = speed
    this.grounded = grounded
    this.aiming = aiming
    this.swayX = Math.min(Math.max(this.swayX + turnX * 0.25, -0.06), 0.06)
    this.swayY = Math.min(Math.max(this.swayY + turnY * 0.25, -0.06), 0.06)
  }

  swing(): void { this.swingAt = 0 }
  shoot(): void {
    this.kick = 1
    if (this.item === ItemId.Pistol9mm) this.flashLeft = 0.045
    this.flash.material.rotation = Math.random() * Math.PI
  }
  reload(seconds: number): void {
    this.reloadTotal = Math.max(seconds, 0.1)
    this.reloadLeft = this.reloadTotal
  }

  update(dt: number, camera: Camera): void {
    camera.matrixWorld.decompose(this.root.position, this.root.quaternion, this.root.scale)
    const hold = HOLDS[this.item]
    this.root.visible = this.visible && hold !== undefined
    this.flashLeft = Math.max(this.flashLeft - dt, 0)
    this.light.intensity = this.flashLeft > 0 ? 14 : 0
    this.flash.visible = this.flashLeft > 0
    if (!hold) return
    this.draw = Math.min(this.draw + dt / 0.32, 1)
    this.swingAt = Math.min(this.swingAt + dt / 0.5, 1)
    this.kick = ease(this.kick, 0, dt, 0.07)
    this.aim = ease(this.aim, this.aiming ? 1 : 0, dt, 0.06)
    this.swayX = ease(this.swayX, 0, dt, 0.08)
    this.swayY = ease(this.swayY, 0, dt, 0.08)
    this.amount = ease(this.amount, this.grounded ? Math.min(this.speed / 5.8, 1) : 0, dt, 0.12)
    this.walk += dt * (4.5 + this.speed * 1.15)
    this.reloadLeft = Math.max(this.reloadLeft - dt, 0)
    const { aim } = this
    const loose = 1 - aim * 0.85
    const bobX = Math.sin(this.walk) * 0.022 * this.amount * loose
    const bobY = -Math.abs(Math.cos(this.walk)) * 0.02 * this.amount * loose + Math.sin(this.walk * 0.32) * 0.0025
    // Golpe: arma atrás, baja con fuerza y vuelve.
    const s = this.swingAt
    const wind = s < 0.25 ? s / 0.25 : s < 0.5 ? 1 - (s - 0.25) / 0.25 * 2 : -1 + (s - 0.5) / 0.5
    const hit = s >= 1 ? 0 : wind
    const done = 1 - this.reloadLeft / this.reloadTotal
    const tilt = this.reloadLeft > 0 ? Math.sin(Math.min(done * 1.15, 1) * Math.PI) : 0
    const hidden = (1 - this.draw) ** 2
    this.pivot.position.set(
      hold.x + (hold.aimX - hold.x) * aim + bobX + this.swayX * 0.4 - (hit < 0 ? hit * -0.14 : 0),
      hold.y + (hold.aimY - hold.y) * aim + bobY - this.swayY * 0.4 - hidden * 0.35 - tilt * 0.09 + hit * 0.09,
      hold.z + (hold.aimZ - hold.z) * aim + this.kick * 0.055 + (hit < 0 ? hit * 0.16 : hit * 0.06),
    )
    this.pivot.rotation.set(
      hold.rx * (1 - aim) + this.kick * 0.16 + hit * 0.95 - hidden * 0.8 - tilt * 0.35 + this.swayY,
      hold.ry * (1 - aim) + this.swayX * 1.4 + (hit < 0 ? -hit * 0.35 : 0),
      hold.rz * (1 - aim * 0.6) + tilt * 0.7 + bobX * 0.6, 'YXZ')
    if (this.nocked) this.nocked.visible = this.reloadLeft < this.reloadTotal * 0.35 && this.kick < 0.35
    this.flash.position.set(0, 0.066, -hold.muzzle - 0.06)
    this.flash.scale.setScalar(0.2 + Math.random() * 0.08)
    this.light.position.set(0.1, 0, -0.9)
  }
}

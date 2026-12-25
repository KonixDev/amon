/** Primera persona: brazo, arma, balanceo, golpe, retroceso, recarga y apuntado. Todo calculado, sin clips. */
import { BufferAttribute, CapsuleGeometry, Group, Mesh, MeshStandardMaterial, PointLight, Sprite, SpriteMaterial, Vector3 } from 'three'
import type { BufferGeometry, Camera, Object3D, Texture, WebGLRenderer } from 'three'
import { isFirearm } from '@amon/shared/game'
import { ItemId } from '@amon/shared/protocol'
import { bakeArm } from './arm.ts'
import { disposeTree, group, itemModel, part } from './models.ts'
import type { Models } from './models.ts'

interface Hold {
  x: number; y: number; z: number; rx: number; ry: number; rz: number
  aimX: number; aimY: number; aimZ: number
  /** Giro que queda al apuntar. */
  aimRx?: number; aimRy?: number; aimRz?: number
  /** Boca del cañón: metros hacia adelante y, en `bore`, hacia arriba de la empuñadura. */
  muzzle: number
  bore?: number
  /** Dónde va la palma respecto de la empuñadura, al apuntar y en la cadera. */
  hand?: readonly [number, number, number]
  size?: number
  /** Cuánto cae el antebrazo en la cadera; al apuntar con mira cae del todo. */
  drop?: number
  sighted?: boolean
  /** Mano izquierda: el arco se tensa con la otra. */
  left?: boolean
}
type Point = readonly [number, number, number]
interface Sights { rear: Point; front: Point }
/** Alza y guion de `pistol.glb`, en metros desde la empuñadura. El test los mide en la malla. */
export const PISTOL_SIGHTS = { rear: [0, 0.0835, -0.0095], front: [-0.0006, 0.0827, -0.1815] } as const

/** Los de las armas de la etapa 2, medidos igual. */
export const SIGHTS = {
  [ItemId.Pistol9mm]: PISTOL_SIGHTS,
  [ItemId.PipePistol]: { rear: [0, 0.0915, 0.0375], front: [0, 0.094, -0.2485] },
  [ItemId.Shotgun]: { rear: [0, 0.0617, -0.045], front: [0, 0.0525, -0.675] },
  [ItemId.Smg]: { rear: [0, 0.089, 0.057], front: [0, 0.09, -0.3715] },
  [ItemId.BoltRifle]: { rear: [0, 0.0958, -0.3115], front: [0, 0.0936, -0.9275] },
  [ItemId.Crossbow]: { rear: [0, 0.085, 0.013], front: [0, 0.0644, -0.46] },
} as const satisfies Partial<Record<ItemId, Sights>>

/** Pose que deja la línea alza–guion sobre el eje de la cámara, con la empuñadura a `distance` del ojo. */
function sightLine({ rear, front }: Sights, distance: number): Pick<Hold, 'aimX' | 'aimY' | 'aimZ' | 'aimRx' | 'aimRy' | 'aimRz'> {
  const aimRy = Math.atan2(front[0] - rear[0], rear[2] - front[2])
  const aimRx = Math.atan2(rear[1] - front[1], Math.hypot(front[0] - rear[0], front[2] - rear[2]))
  const lifted = rear[1] * Math.sin(aimRx) + rear[2] * Math.cos(aimRx)
  return {
    aimX: -(rear[0] * Math.cos(aimRy) + lifted * Math.sin(aimRy)),
    aimY: -(rear[1] * Math.cos(aimRx) - rear[2] * Math.sin(aimRx)),
    aimZ: -distance, aimRx, aimRy, aimRz: 0,
  }
}

/** Lo que no apunta apenas se acerca: con el campo de visión cerrado, más arriba se saldría de cuadro. */
const resting = (x: number, y: number, z: number, aimRx: number, aimRy: number, aimRz: number): Pick<Hold, 'aimX' | 'aimY' | 'aimZ' | 'aimRx' | 'aimRy' | 'aimRz'> =>
  ({ aimX: x * 0.84, aimY: y * 0.98, aimZ: z * 1.12, aimRx: aimRx * 1.3, aimRy, aimRz })

/** Dónde queda la empuñadura respecto del ojo, en la cadera y apuntando. */
const HOLDS: Partial<Record<ItemId, Hold>> = {
  [ItemId.Rock]: { x: 0.24, y: -0.2, z: -0.46, rx: 0.2, ry: 0.3, rz: 0, aimX: 0.18, aimY: -0.16, aimZ: -0.45, muzzle: 0 },
  [ItemId.StoneHatchet]: { x: 0.26, y: -0.25, z: -0.48, rx: -0.25, ry: 0.25, rz: 0.12, aimX: 0.2, aimY: -0.2, aimZ: -0.46, aimRz: 0.05, muzzle: 0 },
  [ItemId.BuildingPlan]: { x: 0.33, y: -0.29, z: -0.52, rx: 0.75, ry: 0.12, rz: 0.02, aimX: 0.31, aimY: -0.27, aimZ: -0.5, aimRx: 0.75, aimRy: 0.12, muzzle: 0, drop: 1 },
  [ItemId.Bow]: {
    x: 0.17, y: -0.17, z: -0.62, rx: 0, ry: 0.05, rz: -0.35, aimX: 0.05, aimY: -0.105, aimZ: -0.68, aimRz: -0.3, muzzle: 0.7,
    hand: [0, -0.045, 0.01], drop: 1, sighted: true, left: true,
  },
  [ItemId.Pistol9mm]: { x: 0.18, y: -0.17, z: -0.48, rx: 0, ry: 0.03, rz: 0, ...sightLine(PISTOL_SIGHTS, 0.5), muzzle: 0.2, hand: [0.014, -0.05, 0.016], size: 0.8, sighted: true },
  [ItemId.Hammer]: { x: 0.25, y: -0.23, z: -0.47, rx: -0.2, ry: 0.35, rz: 0.12, ...resting(0.25, -0.23, -0.47, -0.2, 0.35, 0.12), muzzle: 0 },
  [ItemId.StonePickaxe]: { x: 0.26, y: -0.27, z: -0.5, rx: -0.25, ry: 0.3, rz: 0.12, ...resting(0.26, -0.27, -0.5, -0.25, 0.3, 0.12), muzzle: 0 },
  [ItemId.MetalHatchet]: { x: 0.26, y: -0.28, z: -0.5, rx: -0.25, ry: 0.28, rz: 0.12, ...resting(0.26, -0.28, -0.5, -0.25, 0.28, 0.12), muzzle: 0 },
  [ItemId.MetalPickaxe]: { x: 0.28, y: -0.36, z: -0.58, rx: -0.35, ry: 0.32, rz: 0.14, ...resting(0.28, -0.36, -0.58, -0.35, 0.32, 0.14), muzzle: 0 },
  [ItemId.Torch]: { x: 0.27, y: -0.29, z: -0.52, rx: -0.22, ry: 0.2, rz: 0.1, ...resting(0.27, -0.29, -0.52, -0.22, 0.2, 0.1), muzzle: 0 },
  [ItemId.Machete]: { x: 0.27, y: -0.28, z: -0.5, rx: -0.45, ry: 0.35, rz: 0.2, ...resting(0.27, -0.28, -0.5, -0.45, 0.35, 0.2), muzzle: 0 },
  [ItemId.Spear]: { x: 0.27, y: -0.2, z: -0.42, rx: 0.02, ry: 0.06, rz: 0, aimX: 0.2, aimY: -0.13, aimZ: -0.36, aimRx: -0.02, aimRy: 0.05, muzzle: 0, drop: 0.6 },
  [ItemId.PipePistol]: { x: 0.18, y: -0.18, z: -0.46, rx: 0, ry: 0.03, rz: 0, ...sightLine(SIGHTS[ItemId.PipePistol], 0.5), muzzle: 0.255, bore: 0.07, hand: [0.014, -0.05, 0.016], size: 0.8, sighted: true },
  [ItemId.Shotgun]: { x: 0.16, y: -0.17, z: -0.36, rx: 0.01, ry: 0.05, rz: 0, ...sightLine(SIGHTS[ItemId.Shotgun], 0.34), muzzle: 0.69, bore: 0.036, hand: [0.016, -0.035, 0.03], size: 0.9, sighted: true, drop: 0.5 },
  [ItemId.Smg]: { x: 0.16, y: -0.18, z: -0.36, rx: 0.01, ry: 0.05, rz: 0, ...sightLine(SIGHTS[ItemId.Smg], 0.34), muzzle: 0.385, bore: 0.055, hand: [0.016, -0.035, 0.03], size: 0.9, sighted: true, drop: 0.5 },
  [ItemId.BoltRifle]: { x: 0.16, y: -0.18, z: -0.36, rx: 0.01, ry: 0.05, rz: 0, ...sightLine(SIGHTS[ItemId.BoltRifle], 0.3), muzzle: 0.95, bore: 0.073, hand: [0.016, -0.03, 0.05], size: 0.9, sighted: true, drop: 0.5 },
  [ItemId.Crossbow]: { x: 0.15, y: -0.18, z: -0.4, rx: 0.01, ry: 0.05, rz: 0, ...sightLine(SIGHTS[ItemId.Crossbow], 0.36), muzzle: 0.52, bore: 0.05, hand: [0.016, -0.035, 0.03], size: 0.9, sighted: true, drop: 0.5 },
  [ItemId.Syringe]: { x: 0.17, y: -0.19, z: -0.42, rx: 0.35, ry: 0.5, rz: 0, ...resting(0.17, -0.19, -0.42, 0.35, 0.5, 0), muzzle: 0, drop: 1 },
  [ItemId.Medkit]: { x: 0.22, y: -0.27, z: -0.5, rx: 0.1, ry: 0.35, rz: 0, ...resting(0.22, -0.27, -0.5, 0.1, 0.35, 0), muzzle: 0 },
  [ItemId.Bandage]: { x: 0.16, y: -0.2, z: -0.42, rx: 0.3, ry: 0.4, rz: 0, aimX: 0.1, aimY: -0.16, aimZ: -0.4, muzzle: 0 },
}
/** Metros de la empuñadura a la boca del cañón. */
export const muzzleOf = (item: ItemId): number => HOLDS[item]?.muzzle ?? 0

/** Los colocables y lo que tiene solo ícono: sobre la palma. */
const GENERIC_HOLD: Hold = { x: 0.24, y: -0.22, z: -0.48, rx: 0.15, ry: 0.3, rz: 0, aimX: 0.18, aimY: -0.18, aimZ: -0.46, muzzle: 0 }
/** Dónde apoya la flecha en el arco y cuánto retrocede la cuerda al tensar. */
const REST = new Vector3(-0.02, 0.03, 0.151)
const PULL = 0.15
/** La mano que tensa va más cerca del ojo que la otra: más chica, se ven del mismo tamaño. */
const DRAWER_SIZE = 0.74
const ease = (from: number, to: number, dt: number, seconds: number): number => from + (to - from) * (1 - Math.exp(-dt / seconds))

/** Manga y puño lisos: solo si falta el personaje. */
function simpleArm(): Object3D {
  const forearm = part(new CapsuleGeometry(0.043, 0.34, 6, 14), new MeshStandardMaterial({ color: 0x3e463c, roughness: 0.95 }), 0.055, -0.15, 0.24)
  forearm.rotation.set(1.05, 0, 0.2)
  return group(forearm, part(new CapsuleGeometry(0.036, 0.04, 8, 14), new MeshStandardMaterial({ color: 0x2b2e2b, roughness: 0.8 }), 0.006, -0.012, 0.016))
}

interface Bowstring { geometry: BufferGeometry; position: BufferAttribute; rest: Float32Array; middle: number[] }
/** La cuerda es un tubo de tres anillos: se corre el del medio. Copia la geometría, que comparten los demás jugadores. */
function findBowstring(bow: Object3D): Bowstring | null {
  let found: Bowstring | null = null
  bow.traverse((child) => {
    if (found || !(child instanceof Mesh) || !(child.material instanceof MeshStandardMaterial) || child.material.name !== 'string') return
    child.geometry = child.geometry.clone()
    const source = child.geometry.getAttribute('position')
    const rest = new Float32Array(source.count * 3)
    const middle: number[] = []
    for (let i = 0; i < source.count; i++) {
      rest.set([source.getX(i), source.getY(i), source.getZ(i)], i * 3)
      if (Math.abs(source.getY(i)) < 0.2) middle.push(i)
    }
    const position = new BufferAttribute(rest.slice(), 3)
    child.geometry.setAttribute('position', position)
    found = { geometry: child.geometry, position, rest, middle }
  })
  return found
}

export class ViewModel {
  readonly root = new Group()
  private readonly pivot = new Group()
  private readonly arm: Object3D
  /** La que tira de la cuerda del arco. */
  private readonly drawer: Object3D
  private readonly flash: Sprite
  private readonly light = new PointLight(0xffc27a, 0, 9, 2)
  private nocked: Object3D | null = null
  private bowstring: Bowstring | null = null
  private bend = 0
  private item: ItemId = ItemId.None
  private readonly held = new Map<ItemId, Object3D>()
  private visible = true
  private pending = false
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
    this.drawer = this.arm.clone()
    this.drawer.visible = false
    this.pivot.add(this.arm, this.drawer)
    this.root.add(this.pivot)
    this.flash = new Sprite(new SpriteMaterial({ map: glow, color: 0xffc873, transparent: true, depthWrite: false, blending: 2, toneMapped: false }))
    this.flash.visible = false
    this.pivot.add(this.flash)
    this.root.add(this.light)
    this.near(this.arm)
    this.near(this.drawer)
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
    this.pending = true
    this.take()
  }

  /** Pone el modelo en la mano; si todavía está bajando, se vuelve a probar en cada cuadro. */
  private take(): void {
    const { item } = this
    let model = this.held.get(item)
    if (!model) {
      const source = itemModel(this.models, item)
      if (source === undefined) return
      if (source) {
        model = group(source.clone())
        this.fit(item, model)
        this.near(model)
        this.held.set(item, model)
        this.pivot.add(model)
      }
    }
    this.pending = false
    if (model) model.visible = true
  }

  /** Se sostienen de un borde o asoman del puño: no van centradas en la palma. */
  private fit(item: ItemId, model: Object3D): void {
    const [inner] = model.children
    if (!inner) return
    if (item === ItemId.BuildingPlan) {
      inner.position.set(-0.06, 0.03, -0.055)
      inner.scale.setScalar(0.6)
    }
    if (item === ItemId.Rock) inner.position.set(-0.025, 0.05, -0.045)
    if (item === ItemId.Medkit) inner.position.set(-0.05, -0.03, -0.07)
    if (item === ItemId.Bandage) inner.position.set(-0.015, 0.03, -0.03)
    if (item === ItemId.Bow) {
      this.nocked = this.models.arrow.clone()
      model.add(this.nocked)
      this.bowstring = findBowstring(inner)
    }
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
    if (isFirearm(this.item)) this.flashLeft = 0.045
    this.flash.material.rotation = Math.random() * Math.PI
  }
  reload(seconds: number): void {
    this.reloadTotal = Math.max(seconds, 0.1)
    this.reloadLeft = this.reloadTotal
  }

  update(dt: number, camera: Camera): void {
    camera.matrixWorld.decompose(this.root.position, this.root.quaternion, this.root.scale)
    const hold = this.item === ItemId.None ? undefined : HOLDS[this.item] ?? GENERIC_HOLD
    this.root.visible = this.visible && hold !== undefined
    this.flashLeft = Math.max(this.flashLeft - dt, 0)
    this.light.intensity = this.flashLeft > 0 ? 14 : 0
    this.flash.visible = this.flashLeft > 0
    if (!hold) return
    if (this.pending) this.take()
    this.draw = Math.min(this.draw + dt / 0.32, 1)
    this.placeArm(hold)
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
    const bobY = -Math.abs(Math.cos(this.walk)) * 0.02 * this.amount * loose + Math.sin(this.walk * 0.32) * 0.0025 * loose
    // Golpe: arma atrás, baja con fuerza y vuelve.
    const s = this.swingAt
    const wind = s < 0.25 ? s / 0.25 : s < 0.5 ? 1 - (s - 0.25) / 0.25 * 2 : -1 + (s - 0.5) / 0.5
    const hit = s >= 1 ? 0 : wind
    const done = 1 - this.reloadLeft / this.reloadTotal
    const tilt = this.reloadLeft > 0 ? Math.sin(Math.min(done * 1.15, 1) * Math.PI) : 0
    const hidden = (1 - this.draw) ** 2
    this.pivot.position.set(
      hold.x + (hold.aimX - hold.x) * aim + bobX + this.swayX * 0.4 * loose - (hit < 0 ? hit * -0.14 : 0),
      hold.y + (hold.aimY - hold.y) * aim + bobY - this.swayY * 0.4 * loose - hidden * 0.35 - tilt * 0.09 + hit * 0.09,
      hold.z + (hold.aimZ - hold.z) * aim + this.kick * 0.055 + (hit < 0 ? hit * 0.16 : hit * 0.06),
    )
    this.pivot.rotation.set(
      hold.rx + ((hold.aimRx ?? 0) - hold.rx) * aim + this.kick * 0.16 + hit * 0.95 - hidden * 0.8 - tilt * 0.35 + this.swayY * loose,
      hold.ry + ((hold.aimRy ?? 0) - hold.ry) * aim + this.swayX * 1.4 * loose + (hit < 0 ? -hit * 0.35 : 0),
      hold.rz + ((hold.aimRz ?? 0) - hold.rz) * aim + tilt * 0.7 + bobX * 0.6, 'YXZ')
    this.drawBow()
    this.flash.position.set(0, hold.bore ?? 0.066, -hold.muzzle - 0.06)
    this.flash.scale.setScalar(0.2 + Math.random() * 0.08)
    this.light.position.set(0.1, 0, -0.9)
  }

  /** Mano y antebrazo según el objeto: al apuntar con mira, el antebrazo cae hacia abajo y afuera. */
  private placeArm(hold: Hold): void {
    const [x, y, z] = hold.hand ?? [0, 0, 0]
    this.arm.position.set(x, y, z)
    const size = hold.size ?? 1
    this.arm.scale.set(hold.left ? -size : size, size, size)
    const rest = hold.drop ?? 0
    this.bend = hold.sighted ? rest + (1 - rest) * this.aim : rest
    this.arm.traverse((child) => { if (child instanceof Mesh && child.morphTargetInfluences) child.morphTargetInfluences[0] = this.bend })
    this.drawer.traverse((child) => { if (child instanceof Mesh && child.morphTargetInfluences) child.morphTargetInfluences[0] = 1 })
  }

  /** Apuntando, la cuerda y la flecha van para atrás; al soltar, la cuerda vuelve de golpe. */
  private drawBow(): void {
    this.drawer.visible = this.item === ItemId.Bow && this.aim > 0.04
    if (!this.nocked || this.item !== ItemId.Bow) return
    const ready = this.reloadLeft < this.reloadTotal * 0.35 && this.kick < 0.35
    const pull = ready ? this.aim * PULL : 0
    this.nocked.visible = ready
    this.nocked.position.copy(REST)
    this.nocked.position.z += pull
    // Viene de abajo a buscar la cuerda, tira y, al soltar, queda atrás.
    const reach = 1 - this.aim
    this.drawer.scale.setScalar(DRAWER_SIZE)
    this.drawer.position.set(REST.x + 0.02 + reach * 0.16, REST.y - 0.012 - reach * 0.3, REST.z + 0.02 + this.aim * PULL)
    if (!this.bowstring) return
    const { position, rest, middle } = this.bowstring
    // La flecha va apoyada al costado del arco: la cuerda la acompaña.
    for (const i of middle) {
      position.setXYZ(i, rest[i * 3] + REST.x * this.aim, rest[i * 3 + 1] + REST.y * this.aim, rest[i * 3 + 2] + pull)
    }
    position.needsUpdate = true
  }

  dispose(): void {
    disposeTree(this.arm)
    this.flash.material.dispose()
    this.light.dispose()
    this.bowstring?.geometry.dispose()
  }
}

/** Los demás jugadores: cuerpo animado, arma en la mano y nombre arriba. */
import {
  AnimationMixer, CanvasTexture, Group, LoopOnce, Matrix4, Quaternion, SRGBColorSpace, SkinnedMesh, Sprite, SpriteMaterial, Vector3,
} from 'three'
import type { AnimationAction, AnimationClip, Object3D } from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { rangedOf } from '@amon/shared/game'
import { ItemId, PlayerFlag } from '@amon/shared/protocol'
import type { PlayerView } from './api.ts'
import { dummyPlayer, itemModel } from './models.ts'
import type { Models } from './models.ts'

const LOOPS = ['idle', 'walk', 'run', 'crouch_idle', 'crouch_walk'] as const
type Loop = (typeof LOOPS)[number]
/** Metros por segundo con los que se ve natural cada ciclo. */
const PACE: Record<Loop, number> = { idle: 0, walk: 1.5, run: 4.6, crouch_idle: 0, crouch_walk: 1.1 }
/** El mezclador promedia por peso: con esto los brazos de `aim` le ganan a los de caminar. */
const OVERRIDE = 30
const NAME_RANGE = 60
const UPPER = /^(?:spine_0[23]|neck_01|Head|clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/

const right = new Vector3()
const parentTurn = new Quaternion()
const lean = new Quaternion()

/** `aim` solo de la cintura para arriba: las piernas siguen caminando. */
export function upperBody(clip: AnimationClip): AnimationClip {
  const upper = clip.clone()
  upper.name = `${clip.name}_upper`
  upper.tracks = upper.tracks.filter((track) => UPPER.test(track.name))
  return upper
}

/** Centro de la palma derecha, con las matrices ya al día. */
export function palmOf(body: Object3D, hand: Object3D): Vector3 {
  const palm = new Vector3().setFromMatrixPosition(hand.matrixWorld)
  const knuckle = body.getObjectByName('middle_01_r')
  if (knuckle) palm.lerp(new Vector3().setFromMatrixPosition(knuckle.matrixWorld), 0.7)
  palm.y -= 0.02
  return palm
}

export class PlayerFigure {
  readonly root = new Group()
  private readonly body: Object3D
  private readonly mixer: AnimationMixer | null = null
  private readonly loops = new Map<Loop, AnimationAction>()
  private jump: AnimationAction | null = null
  private aim: AnimationAction | null = null
  private death: AnimationAction | null = null
  private readonly spine: Object3D | null = null
  private readonly hand: Object3D | null = null
  private readonly grip = new Group()
  private readonly label: Sprite
  private item: ItemId | null = null
  /** El que se pidió, aunque su modelo no haya llegado. */
  private shown: ItemId | null = null
  private view: PlayerView | null = null
  private lastX = 0
  private lastZ = 0
  private speed = 0
  private dead = false
  private kick = 0
  private airborne = 0

  constructor(private readonly models: Models, name: string) {
    const source = models.player
    this.body = source ? cloneSkinned(source.scene) : dummyPlayer()
    // El cuerpo se deforma: su caja quieta no sirve para descartarlo.
    this.body.traverse((object) => {
      object.frustumCulled = false
      if (/^LOD[12]/.test(object.name)) object.visible = false
    })
    this.root.add(this.body)
    this.label = nameLabel(name)
    this.root.add(this.label)
    if (!source) {
      this.grip.position.set(0.28, 1.0, -0.25)
      this.body.add(this.grip)
      return
    }
    const mixer = new AnimationMixer(this.body)
    this.mixer = mixer
    const action = (clipName: string): AnimationAction | null => {
      const clip = source.clips.get(clipName)
      return clip ? mixer.clipAction(clip) : null
    }
    this.spine = this.body.getObjectByName('spine_03') ?? null
    this.hand = this.body.getObjectByName('hand_r') ?? null
    const aim = source.clips.get('aim')
    if (aim) {
      this.aim = mixer.clipAction(upperBody(aim))
      const pose = mixer.clipAction(aim)
      pose.play()
      mixer.update(0)
      this.placeGrip()
      pose.stop()
    }
    for (const name of LOOPS) {
      const loop = action(name)
      if (!loop) continue
      loop.setEffectiveWeight(name === 'idle' ? 1 : 0).play()
      loop.time = Math.random() * loop.getClip().duration
      this.loops.set(name, loop)
    }
    this.aim?.setEffectiveWeight(0).play()
    this.jump = action('jump')
    this.death = action('death')
    for (const once of [this.jump, this.death]) {
      if (!once) continue
      once.setLoop(LoopOnce, 1)
      once.clampWhenFinished = true
    }
  }

  /** En la pose de apuntar, lo que se tiene en la mano mira derecho hacia adelante: de ahí sale el agarre. */
  private placeGrip(): void {
    const { hand } = this
    if (!hand) return
    this.body.updateMatrixWorld(true)
    const toHand = new Matrix4().copy(hand.matrixWorld).invert()
    const palm = palmOf(this.body, hand)
    toHand.multiply(new Matrix4().makeTranslation(palm.x, palm.y, palm.z))
    toHand.decompose(this.grip.position, this.grip.quaternion, this.grip.scale)
    hand.add(this.grip)
  }

  set(view: PlayerView): void {
    if (!this.view) {
      this.lastX = view.x
      this.lastZ = view.z
    }
    this.view = { ...view }
  }

  used(): void { this.kick = 1 }

  update(dt: number, cameraX: number, cameraY: number, cameraZ: number): void {
    const { view, mixer } = this
    if (!view || dt <= 0) return
    const dx = view.x - this.lastX
    const dz = view.z - this.lastZ
    this.lastX = view.x
    this.lastZ = view.z
    const now = Math.min(Math.hypot(dx, dz) / dt, 8)
    this.speed += (now - this.speed) * (1 - Math.exp(-dt / 0.08))
    // Para atrás, el ciclo va al revés.
    const forward = -Math.sin(view.yaw) * dx - Math.cos(view.yaw) * dz
    const direction = forward < -0.3 * Math.hypot(dx, dz) ? -1 : 1
    this.root.position.set(view.x, view.y, view.z)
    this.root.rotation.y = view.yaw
    this.hold(view.item)

    const has = (flag: number): boolean => (view.flags & flag) !== 0
    const dead = has(PlayerFlag.Dead)
    this.label.visible = !dead && Math.hypot(view.x - cameraX, view.y - cameraY, view.z - cameraZ) < NAME_RANGE
    this.label.position.y = has(PlayerFlag.Crouching) ? 1.55 : 2.05
    this.grip.visible = !dead
    if (dead !== this.dead) {
      this.dead = dead
      if (dead) this.death?.reset().setEffectiveWeight(1).play()
      else this.death?.stop()
      if (!this.death) this.body.rotation.x = dead ? -Math.PI / 2 : 0
    }
    if (!mixer) return
    this.airborne = has(PlayerFlag.Grounded) || has(PlayerFlag.InWater) ? 0 : this.airborne + dt
    // Un escalón no es un salto.
    const jumping = !dead && this.airborne > 0.1
    const moving = this.speed > 0.35
    const wanted: Loop = has(PlayerFlag.Crouching) ? (moving ? 'crouch_walk' : 'crouch_idle')
      : !moving ? 'idle' : this.speed > 4 ? 'run' : 'walk'
    const blend = 1 - Math.exp(-dt / 0.09)
    for (const [name, loop] of this.loops) {
      const target = !dead && !jumping && name === wanted ? 1 : 0
      loop.setEffectiveWeight(loop.getEffectiveWeight() + (target - loop.getEffectiveWeight()) * blend)
      if (PACE[name] > 0) loop.setEffectiveTimeScale(direction * Math.max(this.speed / PACE[name], 0.5))
    }
    if (this.jump) {
      if (jumping && !this.jump.isRunning() && this.jump.getEffectiveWeight() < 0.05) this.jump.reset().setEffectiveWeight(0.06).play()
      const weight = this.jump.getEffectiveWeight()
      this.jump.setEffectiveWeight(weight + ((jumping ? 1 : 0) - weight) * blend)
    }
    const armed = rangedOf(view.item) !== null
    this.kick = Math.max(this.kick - dt * 3.2, 0)
    if (this.aim) {
      const raise = dead ? 0 : has(PlayerFlag.Aiming) ? OVERRIDE : armed ? 6 : this.kick > 0 ? OVERRIDE : 0
      const weight = this.aim.getEffectiveWeight()
      this.aim.setEffectiveWeight(weight + (raise - weight) * blend)
    }
    mixer.update(dt)
    if (this.spine && !dead) {
      // El torso acompaña la mirada y el golpe, alrededor del eje de los hombros.
      const parent = this.spine.parent
      if (parent) {
        this.root.updateMatrixWorld(true)
        parent.getWorldQuaternion(parentTurn)
        right.set(1, 0, 0).applyQuaternion(this.root.quaternion).applyQuaternion(parentTurn.invert())
        const swing = armed ? this.kick * 0.12 : -Math.sin(this.kick * Math.PI) * 0.7
        this.spine.quaternion.premultiply(lean.setFromAxisAngle(right, view.pitch * 0.7 + swing))
      }
    }
  }

  private hold(item: ItemId): void {
    if (item === this.item && item === this.shown) return
    if (item !== this.shown) this.grip.clear()
    this.shown = item
    const model = itemModel(this.models, item, true)
    // Todavía está bajando: se vuelve a mirar en el próximo cuadro.
    if (model === undefined) return
    this.item = item
    if (model) this.grip.add(model.clone())
  }

  dispose(): void {
    this.mixer?.stopAllAction()
    if (this.mixer) this.mixer.uncacheRoot(this.body)
    // La textura de huesos es de cada cuerpo; la geometría y los materiales, de todos.
    this.body.traverse((object) => { if (object instanceof SkinnedMesh) object.skeleton.dispose() })
    this.label.material.map?.dispose()
    this.label.material.dispose()
  }
}

/** Nombre dibujado en un canvas: es texto ajeno y así nunca se interpreta. */
function nameLabel(name: string): Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 80
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.font = '600 42px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 8
    ctx.lineJoin = 'round'
    ctx.strokeStyle = 'rgba(8, 12, 14, 0.75)'
    ctx.strokeText(name, 256, 40, 500)
    ctx.fillStyle = '#f2efe6'
    ctx.fillText(name, 256, 40, 500)
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  // Con prueba de profundidad: el nombre se esconde detrás de las cosas y no delata a nadie.
  const sprite = new Sprite(new SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, fog: false }))
  sprite.scale.set(1.6, 0.25, 1)
  return sprite
}

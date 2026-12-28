/** Las manos y las piezas de un arma animada, cuadro por cuadro, en los ejes del juego. */
import type { Animation, Node } from '@gltf-transform/core'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { type Arms, FPS, armsReader } from './convert.ts'
import { ARM_BONES, type Frame, METERS, type Pose, dressArms, gunToGame, need, pose, seenFrom, within } from './rig.ts'
import type { Source } from './source.ts'
import type { Nudge, Rig } from './weapons.ts'

const HAND = /_(wrist|palm|thumb|point|middle|ring|pink)/

export class Player {
  private readonly source: Source
  private readonly rig: Rig
  private readonly frame: Frame
  private readonly arms: Arms
  private readonly gun: Node
  private readonly bind: Matrix4 | null
  private readonly readers = new Map<string, (time: number) => Map<string, Pose>>()

  constructor(source: Source, rig: Rig, arms: Arms) {
    this.source = source
    this.rig = rig
    this.arms = arms
    this.frame = { eye: new Vector3(...rig.eye), meters: METERS * (rig.scale ?? 1) }
    this.gun = source.node(rig.gun)
    this.bind = rig.skinned ? need(source.bindPose(rig.gun), rig.gun).clone().invert() : null
  }

  private clip(name?: string): Animation { return this.source.clip(name ?? this.rig.clip) }

  /** El arma en los ejes del autor. Si es una malla con piel, su reposo es el que está derecho, no el hueso. */
  gunMatrix(frame: number, clip?: string): Matrix4 {
    const world = this.source.world(this.gun, this.clip(clip), frame / FPS)
    return this.bind ? world.multiply(this.bind) : world
  }

  gunAt(frame: number, clip?: string): Pose { return gunToGame(this.gunMatrix(frame, clip), this.frame) }

  /** Una pieza respecto del arma. */
  partAt(node: string, frame: number, clip?: string): Pose {
    const gun = this.gunMatrix(frame, clip), unit = new Vector3().setFromMatrixScale(gun).x
    const world = this.source.world(this.source.node(node), this.clip(clip), frame / FPS)
    return gunToGame(gun.invert().multiply(world), { eye: new Vector3(), meters: this.frame.meters * unit })
  }

  /** Los brazos, con los retoques de esta arma. */
  armsAt(frame: number, clip?: string): Map<string, Pose> {
    const name = clip ?? this.rig.clip
    const read = this.readers.get(name) ?? armsReader(this.source, this.arms, this.frame, name, this.rig.skeleton)
    this.readers.set(name, read)
    const out = read(frame / FPS), nudges = (this.rig.nudges ?? []).filter((one) => one.clip === undefined || one.clip === name)
    if (nudges.length === 0) return out
    const gun = this.gunAt(frame, clip)
    for (const nudge of nudges) push(out, gun, nudge, frame)
    // Los huesos ya son los del juego: queda recolgar el brazo de la mano corrida.
    const shoulder = this.rig.skeleton?.shoulder
    return dressArms(out, this.arms.rest, undefined, shoulder ? { shoulder } : {})
  }
}

/** Cuánto pesa un retoque en ese cuadro: entra y sale de a poco. */
function weightAt({ frames }: Nudge, frame: number): number {
  if (!frames) return 1
  const [a, b, c, d] = frames
  const smooth = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x) }
  return Math.min(b > a ? smooth((frame - a) / (b - a)) : Number(frame >= a), d > c ? smooth((d - frame) / (d - c)) : Number(frame <= d))
}

function push(arms: Map<string, Pose>, gun: Pose, nudge: Nudge, frame: number): void {
  const weight = weightAt(nudge, frame)
  if (weight <= 0) return
  const side = `${nudge.side}_`
  const turn = new Quaternion().slerp(new Quaternion().setFromEuler(new Euler(...(nudge.turn ?? [0, 0, 0]).map((x) => x * Math.PI / 180) as [number, number, number])), weight)
  const move = new Vector3(...(nudge.move ?? [0, 0, 0])).multiplyScalar(0.01 * weight), about = new Vector3(...(nudge.about ?? [0, 0, 0])).multiplyScalar(0.01)
  for (const [bone] of ARM_BONES) {
    if (!bone.startsWith(side)) continue
    const here = seenFrom(gun, need(arms, bone))
    const turns = HAND.test(bone) || nudge.arm === true
    arms.set(bone, within(gun, pose(here.position.sub(about).applyQuaternion(turn).add(about).add(move), turns ? turn.clone().multiply(here.rotation) : here.rotation)))
  }
  for (const [finger, degrees] of Object.entries(nudge.curl ?? {})) {
    // Cerrar o abrir un dedo: gira sobre la línea de los nudillos.
    const across = need(arms, `${side}pink1`).position.clone().sub(need(arms, `${side}point1`).position).normalize()
    const bones = [1, 2, 3].map((k) => `${side}${finger}${k}`)
    bones.forEach((bone, k) => {
      const one = need(arms, bone)
      arms.set(bone, pose(one.position, new Quaternion().setFromAxisAngle(across, degrees * (k + 1) * weight * Math.PI / 180 * (nudge.side === 'L' ? 1 : -1)).multiply(one.rotation)))
    })
  }
}

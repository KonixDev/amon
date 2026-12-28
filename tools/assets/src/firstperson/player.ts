/** Las manos y las piezas de un arma animada, cuadro por cuadro, en los ejes del juego. */
import type { Animation, Node } from '@gltf-transform/core'
import { type Matrix4, Vector3 } from 'three'
import { type Arms, FPS, armsReader } from './convert.ts'
import { type Frame, METERS, type Pose, gunToGame } from './rig.ts'
import type { Source } from './source.ts'
import type { Rig } from './weapons.ts'

export class Player {
  private readonly source: Source
  private readonly rig: Rig
  private readonly frame: Frame
  private readonly arms: Arms
  private readonly gun: Node
  private readonly readers = new Map<string, (time: number) => Map<string, Pose>>()

  constructor(source: Source, rig: Rig, arms: Arms) {
    this.source = source
    this.rig = rig
    this.arms = arms
    this.frame = { eye: new Vector3(...rig.eye), meters: METERS * (rig.scale ?? 1) }
    this.gun = source.node(rig.gun)
  }

  private clip(name?: string): Animation { return this.source.clip(name ?? this.rig.clip) }

  /** El arma en los ejes del autor. */
  gunMatrix(frame: number, clip?: string): Matrix4 {
    return this.source.world(this.gun, this.clip(clip), frame / FPS)
  }

  gunAt(frame: number, clip?: string): Pose { return gunToGame(this.gunMatrix(frame, clip), this.frame) }

  /** Una pieza respecto del arma. */
  partAt(node: string, frame: number, clip?: string): Pose {
    const gun = this.gunMatrix(frame, clip), unit = new Vector3().setFromMatrixScale(gun).x
    const world = this.source.world(this.source.node(node), this.clip(clip), frame / FPS)
    return gunToGame(gun.invert().multiply(world), { eye: new Vector3(), meters: this.frame.meters * unit })
  }

  armsAt(frame: number, clip?: string): Map<string, Pose> {
    const name = clip ?? this.rig.clip
    const read = this.readers.get(name) ?? armsReader(this.source, this.arms, this.frame, name, this.rig.skeleton)
    this.readers.set(name, read)
    return read(frame / FPS)
  }
}

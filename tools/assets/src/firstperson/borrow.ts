/**
 * Un arma ya animada que le presta brazos, huesos y clips a otra: acá se la lee como poses sueltas, para corregir lo que cambia entre
 * las dos (dónde está la perilla, por dónde entra el cargador) y volver a escribirlas. Lo de cada arma está en `retakes.ts`.
 */
import { join } from 'node:path'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { ASSETS_DIR } from '../paths.ts'
import type { Arms, Bone, Marker } from './convert.ts'
import { ARM_BONES, type Pose, need, pose, restLocals } from './rig.ts'
import { type Geometry, Source } from './source.ts'

export type World = Map<string, Pose>

export class Donor {
  private constructor(
    private readonly source: Source,
    /** Los brazos primero y después las piezas, con el reposo de la malla. */
    readonly bones: readonly Bone[],
    readonly markers: readonly Marker[],
    readonly clips: ReadonlyArray<{ name: string; seconds: number; events: Readonly<Record<string, number>> }>,
  ) {}

  static async open(name: string): Promise<Donor> {
    const source = await Source.open(join(ASSETS_DIR, 'models/firstperson', `${name}.glb`), 'root'), root = source.doc.getRoot()
    const skin = root.listSkins()[0], inverse = skin?.getInverseBindMatrices()
    if (!skin || !inverse) throw new Error(`${name} no tiene esqueleto`)
    const joints = skin.listJoints(), names = new Set(joints.map((joint) => joint.getName())), arms = new Map(ARM_BONES)
    const binds = new Map(joints.map((joint, i) => {
      const one = pose()
      new Matrix4().fromArray(inverse.getElement(i, [])).invert().decompose(one.position, one.rotation, new Vector3())
      return [joint.getName(), one] as const
    }))
    // Sin clip, los brazos quedan como en su archivo: un clip que no los mueve de ahí no se escribe, y el juego pide `idle`.
    const locals = restLocals(binds)
    const bones = joints.map((joint): Bone => {
      const bone = joint.getName(), up = joint.getParentNode()?.getName() ?? ''
      return {
        name: bone, parent: names.has(up) ? up : null, bind: need(binds, bone),
        local: arms.has(bone) ? need(locals, bone) : pose(new Vector3(...joint.getTranslation()), new Quaternion(...joint.getRotation())),
      }
    })
    const markers = root.listNodes().flatMap((node): Marker[] => {
      const up = node.getParentNode()?.getName() ?? ''
      return names.has(node.getName()) || !names.has(up) ? [] : [{ name: node.getName(), parent: up, at: new Vector3(...node.getTranslation()) }]
    })
    const clips = root.listAnimations().map((clip) => {
      const { seconds, events = {} } = clip.getExtras() as { seconds?: number; events?: Record<string, number> }
      if (seconds === undefined) throw new Error(`${name}: ${clip.getName()} no dice cuánto dura`)
      return { name: clip.getName(), seconds, events }
    })
    return new Donor(source, bones, markers, clips)
  }

  get arms(): Arms { return { rest: new Map(this.bones.map(({ name, bind }) => [name, bind])), bones: this.bones.slice(0, ARM_BONES.length) } }

  /** Dónde está cada hueso a los `time` segundos de un clip. */
  at(clip: string, time: number): World {
    const animation = this.source.clip(clip)
    return new Map(this.bones.map(({ name }) => {
      const one = pose()
      this.source.world(this.source.node(name), animation, time).decompose(one.position, one.rotation, new Vector3())
      return [name, one]
    }))
  }
}

const emptyGeometry = (): Geometry => ({ position: [], normal: [], uv: [], index: [] })
export function addTo(into: Geometry, one: Geometry): void {
  const first = into.position.length / 3
  for (const key of ['position', 'normal', 'uv'] as const) for (const value of one[key]) into[key].push(value)
  for (const i of one.index) into.index.push(i + first)
}

export interface Box { lo: Vector3; hi: Vector3 }

/** Parte una malla en sus cáscaras sueltas (las que no comparten ningún punto) y las junta según la pieza a la que va cada una. */
export function splitShells(g: Geometry, pieceOf: (box: Box) => string, touch?: (shell: Geometry, box: Box) => void): Map<string, Geometry> {
  const count = g.position.length / 3, up = Array.from({ length: count }, (_, i) => i), first = new Map<string, number>()
  const root = (i: number): number => { let at = i; while (up[at] !== at) { up[at] = up[up[at] ?? at] ?? at; at = up[at] ?? at } return at }
  for (let i = 0; i < count; i++) {
    const key = [0, 1, 2].map((k) => Math.round((g.position[i * 3 + k] ?? 0) * 1e5)).join()
    const same = first.get(key)
    if (same === undefined) first.set(key, i)
    else up[i] = same
  }
  for (let t = 0; t < g.index.length; t += 3) for (const k of [1, 2]) up[root(g.index[t + k] ?? 0)] = root(g.index[t] ?? 0)
  const boxes = new Map<number, Box>(), p = new Vector3()
  for (const i of g.index) {
    const box = boxes.get(root(i)) ?? { lo: new Vector3(9, 9, 9), hi: new Vector3(-9, -9, -9) }
    boxes.set(root(i), box)
    box.lo.min(p.fromArray(g.position, i * 3)); box.hi.max(p)
  }
  // Primero cada cáscara por su lado, y después todas las de una misma pieza juntas.
  const shells = new Map([...boxes].map(([at, box]) => [at, { box, geometry: emptyGeometry() }])), moved = new Map<number, number>()
  for (const i of g.index) {
    const into = shells.get(root(i))?.geometry ?? emptyGeometry()
    let at = moved.get(i)
    if (at === undefined) {
      at = into.position.length / 3
      moved.set(i, at)
      into.position.push(...g.position.slice(i * 3, i * 3 + 3)); into.normal.push(...g.normal.slice(i * 3, i * 3 + 3)); into.uv.push(...g.uv.slice(i * 2, i * 2 + 2))
    }
    into.index.push(at)
  }
  const out = new Map<string, Geometry>()
  for (const { box, geometry } of shells.values()) {
    touch?.(geometry, box)
    const piece = pieceOf(box), into = out.get(piece) ?? emptyGeometry()
    out.set(piece, into)
    addTo(into, geometry)
  }
  return out
}

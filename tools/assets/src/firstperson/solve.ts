/** Resuelve los agarres de `holds.ts` con los modelos de verdad. */
import { join } from 'node:path'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { gltfIO } from '../glb.ts'
import { ASSETS_DIR } from '../paths.ts'
import type { Skinned } from './convert.ts'
import { Grasper, type Touchable, palmOf, skinOf, solidOf, wristAt } from './grasp.ts'
import { type Hand, Surface, handOf } from './grip.ts'
import { type HandSpec, type HoldSpec, SHAPES, type Six, miniature, shaped } from './holds.ts'
import { ARM_BONES, type Pose, type Rest, need, pose, within } from './rig.ts'
import { type Geometry, Source } from './source.ts'

const at = (path: string): string => join(ASSETS_DIR, 'models', `${path}.glb`)
const turnOf = ([, , , x = 0, y = 0, z = 0]: Six): Quaternion => new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ'))
const poseOf = (six: Six): Pose => pose(new Vector3(six[0], six[1], six[2]), turnOf(six))
/** Una mano en el espejo: la izquierda y la derecha son la misma malla. */
const MIRROR = new Matrix4().makeScale(-1, 1, 1)
const flipped = ({ x, y, z, w }: Quaternion): Quaternion => new Quaternion(x, -y, -z, w)

export async function armsRest(name = 'arms'): Promise<{ mesh: Skinned; rest: Rest }> {
  const source = await Source.open(at(`firstperson/${name}`), 'root')
  const node = source.doc.getRoot().listNodes().find((one) => one.getMesh() && one.getSkin()), skin = node?.getSkin(), inverse = skin?.getInverseBindMatrices(), primitive = node?.getMesh()?.listPrimitives()[0]
  if (!inverse || !primitive) throw new Error(`${name} no trae brazos`)
  const all = (semantic: string): number[] => { const from = primitive.getAttribute(semantic); return Array.from({ length: from?.getCount() ?? 0 }, (_, i) => from?.getElement(i, []) ?? []).flat() }
  const rest = new Map(ARM_BONES.map(([bone], i) => {
    const one = pose()
    new Matrix4().fromArray(inverse.getElement(i, [])).invert().decompose(one.position, one.rotation, new Vector3())
    return [bone, one] as const
  }))
  return { rest, mesh: { position: all('POSITION'), normal: all('NORMAL'), uv: all('TEXCOORD_0'), joints: all('JOINTS_0'), weights: all('WEIGHTS_0'), index: [...primitive.getIndices()?.getArray() ?? []] } }
}
/** La mano del artista en el reposo de un arma, vista como derecha. */
async function lent(weapon: string, side: 'L' | 'R'): Promise<ReadonlyMap<string, Quaternion>> {
  const source = await Source.open(at(`firstperson/${weapon}`), 'root'), clip = source.clip('idle')
  const world = new Map(ARM_BONES.map(([bone]) => { const one = pose(); source.world(source.node(bone), clip, 0).decompose(one.position, one.rotation, new Vector3()); return [bone, one] as const }))
  return new Map([...handOf(world, side, pose()).bones].map(([bone, turn]) => [`R${bone.slice(1)}`, side === 'L' ? flipped(turn) : turn]))
}

/** Las caras del objeto entero, con la tapa cerrada, en metros: como las lee `Library.parts`. Lo aplastado se saltea. */
export async function surfaceOf(model: string): Promise<Geometry[]> {
  const doc = await (await gltfIO()).read(at(model)), out: Geometry[] = []
  for (const node of doc.getRoot().listNodes()) if (/^(LOD|LID)0$/.test(node.getName())) node.traverse((one) => {
    const matrix = new Matrix4().fromArray(one.getWorldMatrix()), v = new Vector3()
    for (const primitive of one.getMesh()?.listPrimitives() ?? []) {
      const P = primitive.getAttribute('POSITION')
      if (!P) continue
      const position = Array.from({ length: P.getCount() }, (_, i) => v.fromArray(P.getElement(i, [])).applyMatrix4(matrix).toArray()).flat()
      out.push({ position, normal: [], uv: [], index: [...primitive.getIndices()?.getArray() ?? Array.from({ length: P.getCount() }, (_, i) => i)] })
    }
  })
  return out
}
const boxOf = ([x, y, z]: readonly [number, number, number]): Geometry => ({
  position: [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [(i & 1 ? x : -x) / 2, (i & 2 ? y : -y) / 2, (i & 4 ? z : -z) / 2]), normal: [], uv: [],
  index: [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5],
})

/** Con el objeto en el espejo la cara de cada triángulo se da vuelta. */
export const surfaceIn = (geometry: readonly Geometry[], matrix: Matrix4): Surface => new Surface(geometry.map((one) => ({
  geometry: matrix.determinant() < 0 ? { ...one, index: one.index.map((_, i) => one.index[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1] ?? 0) } : one, matrix,
})))
/** A cuánto de la palma se mira y cada cuánto se toma un punto, en metros. */
const HAND_SPAN = 0.13, GRAIN = 0.006
/** Puntos del objeto al alcance de la mano. */
function pointsNear(geometry: readonly Geometry[], fit: Matrix4, middle: Vector3): Vector3[] {
  const seen = new Map<string, Vector3>()
  const corner = (position: readonly number[], i: number): Vector3 => new Vector3(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]).applyMatrix4(fit)
  for (const { position, index } of geometry) for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => corner(position, index[t + k] ?? 0))
    if (!a || !b || !c) continue
    const cuts = Math.min(200, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / GRAIN)))
    for (let i = 0; i <= cuts; i++) for (let j = 0; i + j <= cuts; j++) {
      const p = a.clone().multiplyScalar(cuts - i - j).addScaledVector(b, i).addScaledVector(c, j).divideScalar(cuts)
      if (p.distanceTo(middle) < HAND_SPAN) seen.set(p.toArray().map((n) => Math.round(n * 400)).join(), p)
    }
  }
  if (seen.size < 8) throw new Error('No hay nada cerca de la mano')
  return [...seen.values()]
}
export interface Held { fit: Matrix4; place: Pose; size: number; hands: readonly Hand[]; palms: readonly Pose[]; geometry: readonly Geometry[] }
export class Solver {
  private constructor(readonly rest: Rest, readonly grasper: Grasper, readonly inWrist: Pose, private readonly from: ReadonlyMap<string, ReadonlyMap<string, Quaternion>>) {}
  static async make(): Promise<Solver> {
    const { mesh, rest } = await armsRest()
    const from = new Map<string, ReadonlyMap<string, Quaternion>>(Object.entries(SHAPES).map(([name, shape]) => [name, shaped(rest, shape)]))
    from.set('fist', await lent('knife', 'R')).set('cradle', await lent('assault_rifle', 'L'))
    return new Solver(rest, new Grasper(mesh, rest), palmOf(rest), from)
  }
  /** Lo que la mano puede tocar, visto como derecha. Lo que queda lejos, no. */
  touchable(spec: HandSpec, geometry: readonly Geometry[], fit: Matrix4): Touchable {
    const to = spec.left ? MIRROR.clone().multiply(fit) : fit, middle = new Vector3(spec.palm[0], spec.palm[1], spec.palm[2])
    return spec.hull ? solidOf(pointsNear(geometry, to, middle)) : skinOf(surfaceIn(geometry, to).near(middle, middle, 0.22))
  }
  /** Una mano sobre esas caras, vista como derecha: la izquierda se pide y se contesta en el espejo. */
  grip(spec: HandSpec, geometry: readonly Geometry[], fit = new Matrix4()): Hand {
    const on = this.touchable(spec, geometry, fit)
    let hand: Hand = { bones: need(this.from, spec.from), wrist: wristAt(poseOf(spec.palm), this.inWrist) }
    if (spec.rest !== false) {
      const rested = this.grasper.rest(hand, this.inWrist, on, spec.rest ?? 0.007)
      if (rested === hand) throw new Error('La palma no encuentra el objeto')
      hand = rested
    }
    const still = [...spec.grasp?.still ?? [], ...Object.keys(spec.pins ?? {}) as Array<keyof NonNullable<HandSpec['pins']>>]
    if (spec.close !== false) hand = this.grasper.close(hand, on, { ...spec.grasp, still })
    return spec.pins ? this.grasper.pin(hand, spec.pins) : hand
  }
  /** Dónde va el objeto respecto de la empuñadura, y sus caras. */
  async seat(spec: HoldSpec): Promise<Pick<Held, 'fit' | 'place' | 'size' | 'geometry'>> {
    const geometry = spec.box ? [boxOf(spec.box)] : await surfaceOf(spec.model), size = spec.size ?? 1, place = poseOf(spec.fit ?? [0, 0, 0])
    const fit = new Matrix4().compose(place.position, place.rotation, new Vector3(size, size, size))
    if (spec.small) {
      const lo = new Vector3(9, 9, 9), hi = new Vector3(-9, -9, -9), v = new Vector3()
      for (const { position } of geometry) for (let i = 0; i < position.length; i += 3) { v.fromArray(position, i); lo.min(v); hi.max(v) }
      fit.multiply(miniature(lo, hi))
    }
    return { fit, place, size, geometry }
  }
  async solve(spec: HoldSpec): Promise<Held> {
    const seat = await this.seat(spec), { fit, geometry } = seat
    const specs: HandSpec[] = [spec, ...spec.second ? [spec.second] : []], hands = specs.map((one) => this.grip(one, geometry, fit))
    const palms = hands.map(({ wrist }, i) => {
      const { position, rotation } = within(wrist, this.inWrist)
      return specs[i]?.left ? pose(new Vector3(-position.x, position.y, position.z), flipped(rotation)) : pose(position, rotation)
    })
    return { ...seat, hands, palms }
  }
}

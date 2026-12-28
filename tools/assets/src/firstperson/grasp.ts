/**
 * Cierra una mano sobre un objeto de verdad: apoya la palma y dobla cada dedo, falange por falange, hasta que toca la malla. Se parte
 * de una mano del artista (el cuchillo, el guardamanos del fusil), así los dedos conservan su forma y solo cambia cuánto se cierran.
 */
import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Skinned } from './convert.ts'
import { FINGER_NAMES, type Finger, type Hand, type Surface, placeHand } from './grip.ts'
import { ARM_BONES, type Pose, type Rest, matrixOf, need, pose, restLocals, seenFrom, within } from './rig.ts'

/** Medio de la palma: metros desde la muñeca hacia los dedos y hacia donde mira la palma. */
const PALM = { forward: 0.085, inward: 0.016 } as const

/**
 * Los ejes de la mano derecha, vistos desde su muñeca: el origen en el medio de la palma, los dedos hacia `-Z`, el índice arriba (`+Y`)
 * y la palma hacia `-X`. La izquierda es la misma, en el espejo.
 */
export function palmOf(rest: Rest): Pose {
  const at = (bone: string): Vector3 => need(rest, `R_${bone}`).position
  const back = at('wrist').clone().sub(at('middle1')).normalize(), up = at('point1').clone().sub(at('pink1'))
  up.addScaledVector(back, -up.dot(back)).normalize()
  const side = up.clone().cross(back)
  const turn = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, up, back))
  return seenFrom(need(rest, 'R_wrist'), pose(at('wrist').clone().addScaledVector(back, -PALM.forward).addScaledVector(side, -PALM.inward), turn))
}
/** De dónde está la palma a dónde va la muñeca. */
export const wristAt = (palm: Pose, inWrist: Pose): Pose => {
  const turn = palm.rotation.clone().multiply(inWrist.rotation.clone().invert())
  return pose(palm.position.clone().sub(inWrist.position.clone().applyQuaternion(turn)), turn)
}

/** Lo que se agarra: a cuánto está un punto, en metros (negativo: adentro). `near` avisa por dónde se va a preguntar. */
export interface Touchable { near: (lo: Vector3, hi: Vector3) => (x: number, y: number, z: number) => number }
/** La malla tal cual. Más de `DEEPEST` no es hundirse: es estar del otro lado de una chapa sin espesor. */
export const skinOf = (surface: Surface): Touchable => ({
  near: (lo, hi) => { const some = surface.near(lo, hi, REACH); return (x, y, z) => { const far = some.distance(x, y, z); return far < -DEEPEST ? -far : far } },
})
/** La envolvente maciza de esos puntos, por sus topes en muchas direcciones: adentro es adentro por hondo que sea. */
const SIDES = 320
export function solidOf(points: readonly Vector3[]): Touchable {
  const planes = Array.from({ length: SIDES }, (_, i) => {
    const y = 1 - (2 * i + 1) / SIDES, wide = Math.sqrt(1 - y * y), turn = i * Math.PI * (3 - Math.sqrt(5)), way = new Vector3(Math.cos(turn) * wide, y, Math.sin(turn) * wide)
    return [way, points.reduce((most, p) => Math.max(most, p.dot(way)), -Infinity)] as const
  })
  return { near: () => (x, y, z) => planes.reduce((most, [way, stop]) => Math.max(most, way.x * x + way.y * y + way.z * z - stop), -Infinity) }
}
export interface Grasp {
  /** Cuánto se hunde la palma en el objeto y cuánto cada dedo: lo que ceden el guante y la carne. */
  palm?: number
  sink?: number
  /** Radianes que se abre cada falange antes de cerrarse, y lo más que se cierra desde ahí. */
  open?: readonly [number, number, number]
  most?: readonly [number, number, number]
  /** Dedos que se quedan como están. */
  still?: readonly Finger[]
  thumb?: { across?: number; open?: number; most?: number }
}
const OPEN = [0.35, 0.55, 0.40] as const, MOST = [0.75, 1.15, 0.85] as const
/** De la última articulación a la yema. */
const TIP = 0.018
/** Más lejos que esto da lo mismo cuánto. */
const REACH = 0.025
const DEEPEST = 0.022
const AXIS = new Vector3(0, 1, 0), ASIDE = new Vector3(0, 0, 1)

export class Grasper {
  private readonly inverse: Matrix4[]
  private readonly groups = new Map<string, number[]>()
  readonly locals: Map<string, Pose>
  constructor(private readonly mesh: Skinned, rest: Rest) {
    this.locals = restLocals(rest)
    this.inverse = ARM_BONES.map(([name]) => matrixOf(need(rest, name)).invert())
    const seen = new Set<string>()
    for (let v = 0; v < mesh.position.length / 3; v++) {
      let main = 0
      for (let k = 1; k < 4; k++) if ((mesh.weights[v * 4 + k] ?? 0) > (mesh.weights[v * 4 + main] ?? 0)) main = k
      const bone = ARM_BONES[mesh.joints[v * 4 + main] ?? 0]?.[0] ?? '', key = `${bone}|${[0, 1, 2].map((k) => Math.round((mesh.position[v * 3 + k] ?? 0) * 300)).join()}`
      if (!bone.startsWith('R_') || seen.has(key)) continue
      seen.add(key)
      this.groups.set(bone, [...this.groups.get(bone) ?? [], v])
    }
  }
  /** Lo más adentro (negativo) o más cerca que está lo que mueven esos huesos, en metros. */
  gap(hand: Hand, on: Touchable, bones: readonly string[]): number {
    const world = new Map<string, Pose>()
    placeHand(hand, 'R', this.locals, world)
    const back = need(this.locals, 'R_wrist'), turn = hand.wrist.rotation.clone().multiply(back.rotation.clone().invert())
    world.set('R_elbow', pose(hand.wrist.position.clone().sub(back.position.clone().applyQuaternion(turn)), turn))
    const matrices = new Map<number, Matrix4>(), points: Vector3[] = [], p = new Vector3(), lo = new Vector3(9, 9, 9), hi = new Vector3(-9, -9, -9)
    for (const bone of bones) for (const v of this.groups.get(bone) ?? []) {
      const out = new Vector3()
      for (let k = 0; k < 4; k++) {
        const weight = this.mesh.weights[v * 4 + k] ?? 0, joint = this.mesh.joints[v * 4 + k] ?? 0
        if (weight <= 0) continue
        const matrix = matrices.get(joint) ?? matrixOf(need(world, ARM_BONES[joint]?.[0] ?? '')).multiply(this.inverse[joint] ?? new Matrix4())
        matrices.set(joint, matrix)
        out.addScaledVector(p.fromArray(this.mesh.position, v * 3).applyMatrix4(matrix), weight)
      }
      points.push(out); lo.min(out); hi.max(out)
    }
    const distance = on.near(lo, hi)
    return points.reduce((least, q) => Math.min(least, distance(q.x, q.y, q.z)), REACH)
  }
  /** La mano corrida hacia donde mira la palma (o para atrás) hasta que apoya. */
  rest(hand: Hand, inWrist: Pose, on: Touchable, sink: number): Hand {
    const inward = new Vector3(-1, 0, 0).applyQuaternion(within(hand.wrist, inWrist).rotation)
    const moved = (by: number): Hand => ({ ...hand, wrist: pose(hand.wrist.position.clone().addScaledVector(inward, by), hand.wrist.rotation) })
    const deep = (by: number): boolean => this.gap(moved(by), on, ['R_wrist', 'R_palm']) < -sink
    // Desde lejos hacia el objeto, de a poco: pasado de largo, del otro lado, tampoco toca.
    let from = -0.10, to = from
    while (!deep(to)) { from = to; to += 0.006; if (to > 0.12) return hand }
    for (let n = 0; n < 6; n++) { const half = (from + to) / 2; if (deep(half)) to = half; else from = half }
    return moved(from)
  }
  /** Los dedos, desde abiertos, hasta que cada falange apoya. El pulgar prueba además de costado y queda como menos se hunde. */
  close(hand: Hand, on: Touchable, { sink = 0.002, open = OPEN, most = MOST, still = [], thumb = {} }: Grasp = {}): Hand {
    let now = hand
    for (const finger of FINGER_NAMES) if (finger !== 'thumb' && !still.includes(finger)) now = this.curl(now, finger, on, sink, open, most, 0)
    if (still.includes('thumb')) return now
    const wide = thumb.open ?? 0.5, far = thumb.most ?? 0.9, base = thumb.across ?? 0
    let best = now, least = Infinity
    for (const across of [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6, 0.8, -0.8]) for (const lift of [0, 0.25, 0.5, 0.8]) {
      const tried = this.curl(now, 'thumb', on, sink, [lift, wide * 0.6, wide * 0.4], [0.35, far, far], base + across)
      const deep = this.gap(tried, on, ['R_thumb1', 'R_thumb2', 'R_thumb3']), tip = this.gap(tried, on, ['R_thumb3'])
      const cost = Math.max(0, -deep - sink * 3) * 100 + Math.max(0, tip) * 150 + Math.abs(across) * 0.25 + lift * 0.25
      if (cost < least) { least = cost; best = tried }
    }
    return best
  }
  /** Lleva la yema de cada dedo a un punto (el aro de una jeringa, el borde de una tarjeta) con el menor doblez que alcance. */
  pin(hand: Hand, targets: Partial<Record<Finger, readonly [number, number, number]>>): Hand {
    let now = hand
    for (const finger of FINGER_NAMES) {
      const target = targets[finger]
      if (!target) continue
      const goal = new Vector3(...target), base = now, sum = [0, 0, 0, 0]
      const made = (angles: readonly number[]): Hand => {
        const bones = new Map(base.bones)
        for (const k of [1, 2, 3]) {
          const own = need(base.bones, `R_${finger}${k}`).clone()
          if (k === 1) own.multiply(new Quaternion().setFromAxisAngle(ASIDE, angles[3] ?? 0))
          bones.set(`R_${finger}${k}`, own.multiply(new Quaternion().setFromAxisAngle(AXIS, angles[k - 1] ?? 0)))
        }
        return { ...base, bones }
      }
      const cost = (angles: readonly number[]): number => {
        const world = new Map<string, Pose>(), one = made(angles)
        placeHand(one, 'R', this.locals, world)
        const tip = within(need(world, `R_${finger}3`), pose(new Vector3(0, 0, -TIP)))
        return tip.position.distanceTo(goal) + angles.reduce((all, a, i) => all + a * a * (i === 3 ? 0.004 : 0.0012), 0) + Math.max(0, -(angles[1] ?? 0)) * 0.01
      }
      let best = cost(sum)
      for (let step = 0.5; step > 0.004; step *= 0.6) for (let round = 0; round < 6; round++) for (const i of [0, 1, 2, 3]) for (const by of [step, -step]) {
        const tried = sum.map((a, k) => k === i ? Math.max(i === 3 ? -0.7 : -1.2, Math.min(i === 3 ? 0.7 : 1.7, a + by)) : a), found = cost(tried)
        if (found < best) { best = found; tried.forEach((a, k) => { sum[k] = a }) }
      }
      now = made(sum)
    }
    return now
  }
  private curl(from: Hand, finger: Finger, on: Touchable, sink: number, open: readonly number[], most: readonly number[], across: number): Hand {
    let now = from
    const turned = (one: Hand, bone: string, angle: number, aside = 0): Hand => {
      const bones = new Map(one.bones), own = need(one.bones, bone).clone()
      if (aside !== 0) own.multiply(new Quaternion().setFromAxisAngle(ASIDE, aside))
      return { ...one, bones: bones.set(bone, own.multiply(new Quaternion().setFromAxisAngle(AXIS, angle))) }
    }
    const bone = (k: number): string => `R_${finger}${k}`
    for (const k of [1, 2, 3]) now = turned(now, bone(k), -(open[k - 1] ?? 0), k === 1 ? across : 0)
    for (const k of [1, 2, 3]) {
      const cap = most[k - 1] ?? 0
      if (cap <= 0) continue
      // Con la primera falange se frena cuando tocan las de adelante; la última, cuando toca ella.
      const feel = [1, 2, 3].filter((j) => j >= Math.max(2, k)).map(bone), hits = (angle: number): boolean => this.gap(turned(now, bone(k), angle), on, feel) < -sink
      if (hits(0)) {
        // Ni abierto entraba: se abre otro poco, lo que dé el dedo.
        let more = 0
        while (more > -0.5 && hits(more)) more -= 0.08
        now = turned(now, bone(k), more)
        continue
      }
      let low = 0, high = 0.06
      while (high < cap && !hits(high)) { low = high; high += 0.06 }
      if (high >= cap) { now = turned(now, bone(k), cap); continue }
      for (let n = 0; n < 5; n++) { const half = (low + high) / 2; if (hits(half)) high = half; else low = half }
      now = turned(now, bone(k), low)
    }
    return now
  }
}

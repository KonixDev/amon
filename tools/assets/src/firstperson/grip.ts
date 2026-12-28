/**
 * Manos de un arma que el autor hizo sin manos: el agarre sale de otra arma del mismo esqueleto, el brazo llega con dos huesos y
 * cada dedo se cierra hasta tocar la malla. La misma cuenta dice, cuadro por cuadro, si algo atraviesa o flota.
 */
import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Skinned } from './convert.ts'
import { ARM_BONES, type Pose, type Rest, matrixOf, need, pose, restLocals, seenFrom, within } from './rig.ts'
import type { Geometry } from './source.ts'

export type Side = 'L' | 'R'
export const FINGER_NAMES = ['thumb', 'point', 'middle', 'ring', 'pink'] as const
export type Finger = typeof FINGER_NAMES[number]

/** Cómo está una mano: la muñeca respecto de algo y cada hueso de la mano respecto del suyo. */
export interface Hand { wrist: Pose; bones: ReadonlyMap<string, Quaternion> }

const HAND_BONES = (side: Side): string[] => ARM_BONES.map(([name]) => name).filter((name) => name.startsWith(side) && !/_(arm|elbow|wrist)$/.test(name))
const PARENT = new Map(ARM_BONES)

export function handOf(world: ReadonlyMap<string, Pose>, side: Side, from: Pose): Hand {
  return {
    wrist: seenFrom(from, need(world, `${side}_wrist`)),
    bones: new Map(HAND_BONES(side).map((bone) => [bone, seenFrom(need(world, PARENT.get(bone) ?? ''), need(world, bone)).rotation])),
  }
}
export const moveHand = (hand: Hand, by: Pose): Hand => ({ ...hand, wrist: within(by, hand.wrist) })

/** La mano entera en el mundo, con la muñeca en `hand.wrist`. */
export function placeHand(hand: Hand, side: Side, locals: ReadonlyMap<string, Pose>, out: Map<string, Pose>): void {
  out.set(`${side}_wrist`, hand.wrist)
  for (const bone of HAND_BONES(side)) out.set(bone, within(need(out, PARENT.get(bone) ?? ''), pose(need(locals, bone).position, need(hand.bones, bone))))
}

/** Hombro y codo para que la muñeca llegue: se parte del brazo del donante, que ya tiene el codo donde lo pondría una persona. */
export function reach(world: Map<string, Pose>, side: Side, donor: ReadonlyMap<string, Pose>, locals: ReadonlyMap<string, Pose>): void {
  const wrist = need(world, `${side}_wrist`), arm = need(donor, `${side}_arm`), elbow = need(donor, `${side}_elbow`), old = need(donor, `${side}_wrist`)
  const upper = need(locals, `${side}_elbow`).position.length(), lower = need(locals, `${side}_wrist`).position.length()
  const shoulder = arm.position.clone(), line = wrist.position.clone().sub(shoulder)
  const most = (upper + lower) * 0.985
  // Si no llega, se adelanta el hombro, que no se ve.
  if (line.length() > most) { shoulder.add(line.clone().setLength(line.length() - most)); line.setLength(most) }
  const far = Math.max(line.length(), Math.abs(upper - lower) + 1e-3), axis = line.clone().normalize()
  const pole = elbow.position.clone().sub(arm.position)
  pole.addScaledVector(axis, -pole.dot(axis)).normalize()
  const along = (upper * upper - lower * lower + far * far) / (2 * far), out = Math.sqrt(Math.max(0, upper * upper - along * along))
  const bend = shoulder.clone().addScaledVector(axis, along).addScaledVector(pole, out)
  const aimed = (turn: Quaternion, from: Vector3, to: Vector3): Quaternion => new Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize()).multiply(turn)
  const upperTurn = aimed(arm.rotation, elbow.position.clone().sub(arm.position), bend.clone().sub(shoulder))
  const forearm = wrist.position.clone().sub(bend)
  let lowerTurn = aimed(elbow.rotation, old.position.clone().sub(elbow.position), forearm)
  // El antebrazo acompaña el giro de la muñeca: sin esto la manga se retuerce como un caramelo.
  const carried = lowerTurn.clone().multiply(elbow.rotation.clone().invert()).multiply(old.rotation)
  const extra = wrist.rotation.clone().multiply(carried.invert()), dir = forearm.clone().normalize()
  const twist = 2 * Math.atan2(new Vector3(extra.x, extra.y, extra.z).dot(dir), extra.w)
  const turn = Math.atan2(Math.sin(twist), Math.cos(twist)) * 0.6
  lowerTurn = new Quaternion().setFromAxisAngle(dir, turn).multiply(lowerTurn)
  world.set(`${side}_arm`, pose(shoulder, upperTurn))
  world.set(`${side}_elbow`, pose(bend, lowerTurn))
}

/** Triángulos de lo que se agarra, en los ejes del arma, para medir distancias con signo (negativa: adentro). */
export class Surface {
  private readonly points: Float32Array
  private readonly count: number
  constructor(pieces: ReadonlyArray<{ geometry: Geometry; matrix?: Matrix4 }>) {
    const all: number[] = [], v = new Vector3()
    for (const { geometry, matrix } of pieces) for (const i of geometry.index) { v.fromArray(geometry.position, i * 3); if (matrix) v.applyMatrix4(matrix); all.push(v.x, v.y, v.z) }
    this.points = Float32Array.from(all)
    this.count = all.length / 9
  }
  /** Solo los triángulos a menos de `margin` de la caja: el resto no puede ser el más cercano que importa. */
  near(lo: Vector3, hi: Vector3, margin: number): Surface {
    const out = new Surface([]), kept: number[] = [], P = this.points
    for (let t = 0; t < this.count; t++) {
      let away = false
      for (let k = 0; k < 3 && !away; k++) {
        const a = P[t * 9 + k] ?? 0, b = P[t * 9 + 3 + k] ?? 0, c = P[t * 9 + 6 + k] ?? 0
        away = Math.min(a, b, c) > hi.getComponent(k) + margin || Math.max(a, b, c) < lo.getComponent(k) - margin
      }
      if (!away) for (let k = 0; k < 9; k++) kept.push(P[t * 9 + k] ?? 0)
    }
    Object.assign(out, { points: Float32Array.from(kept), count: kept.length / 9 })
    return out
  }
  distance(px: number, py: number, pz: number): number {
    const P = this.points
    let best = Infinity, sign = 1, facing = 0
    for (let t = 0; t < this.count; t++) {
      const o = t * 9
      const ax = P[o]!, ay = P[o + 1]!, az = P[o + 2]!, abx = P[o + 3]! - ax, aby = P[o + 4]! - ay, abz = P[o + 5]! - az, acx = P[o + 6]! - ax, acy = P[o + 7]! - ay, acz = P[o + 8]! - az
      const apx = px - ax, apy = py - ay, apz = pz - az
      const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz
      let v = 0, w = 0
      if (d1 > 0 || d2 > 0) {
        const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz
        const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz
        const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4
        if (d3 >= 0 && d4 <= d3) v = 1
        else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3)
        else if (d6 >= 0 && d5 <= d6) w = 1
        else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6)
        else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + d5 - d6); v = 1 - w }
        else { const sum = va + vb + vc; if (sum !== 0) { v = vb / sum; w = vc / sum } }
      }
      const x = apx - abx * v - acx * w, y = apy - aby * v - acy * w, z = apz - abz * v - acz * w, far = x * x + y * y + z * z
      if (far > best * 1.0001 + 1e-14) continue
      const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx, size = Math.hypot(nx, ny, nz)
      if (size < 1e-14) continue
      // En una arista empatan varios: manda el que está más de frente.
      const face = (x * nx + y * ny + z * nz) / size / (Math.sqrt(far) + 1e-12)
      if (far < best * 0.9999 - 1e-14 || Math.abs(face) > facing) { sign = face < 0 ? -1 : 1; facing = Math.abs(face) }
      if (far < best) best = far
    }
    return Math.sqrt(best) * sign
  }
}

/** La malla de la mano, repartida: qué puntos lleva cada dedo y cuáles la palma. */
export class Glove {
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
      const bone = ARM_BONES[mesh.joints[v * 4 + main] ?? 0]?.[0] ?? '', key = `${bone}|${[0, 1, 2].map((k) => Math.round((mesh.position[v * 3 + k] ?? 0) * 700)).join()}`
      if (seen.has(key)) continue
      seen.add(key)
      const group = /_(arm|elbow)$/.test(bone) ? '' : /_(wrist|palm)$/.test(bone) ? `${bone.slice(0, 2)}palm` : bone.slice(0, -1)
      if (group) this.groups.set(group, [...this.groups.get(group) ?? [], v])
    }
  }
  /** Los puntos de un dedo (`L_point`) o de la palma (`L_palm`) con la mano en `world`. */
  points(group: string, world: ReadonlyMap<string, Pose>): Vector3[] {
    const matrices = new Map<number, Matrix4>(), p = new Vector3()
    return need(this.groups, group).map((v) => {
      const out = new Vector3()
      p.fromArray(this.mesh.position, v * 3)
      for (let k = 0; k < 4; k++) {
        const weight = this.mesh.weights[v * 4 + k] ?? 0, joint = this.mesh.joints[v * 4 + k] ?? 0
        if (weight <= 0) continue
        const matrix = matrices.get(joint) ?? matrixOf(need(world, ARM_BONES[joint]?.[0] ?? '')).multiply(this.inverse[joint] ?? new Matrix4())
        matrices.set(joint, matrix)
        out.addScaledVector(p.clone().applyMatrix4(matrix), weight)
      }
      return out
    })
  }
  /** Lo más cerca (o más adentro) que está cada parte de la mano, en metros. */
  touch(hand: Hand, side: Side, on: Surface, groups: readonly string[] = [...FINGER_NAMES, 'palm']): Map<string, number> {
    const world = new Map<string, Pose>()
    placeHand(hand, side, this.locals, world)
    // El puño de la manga cuelga del codo: para medir alcanza con el antebrazo derecho.
    const back = need(this.locals, `${side}_wrist`), turn = hand.wrist.rotation.clone().multiply(back.rotation.clone().invert())
    world.set(`${side}_elbow`, pose(hand.wrist.position.clone().sub(back.position.clone().applyQuaternion(turn)), turn))
    return new Map(groups.map((group) => [group, this.least(`${side}_${group}`, world, on)]))
  }
  private least(group: string, world: ReadonlyMap<string, Pose>, on: Surface): number {
    const points = this.points(group, world), lo = new Vector3(9, 9, 9), hi = new Vector3(-9, -9, -9)
    for (const p of points) { lo.min(p); hi.max(p) }
    const near = on.near(lo, hi, 0.05)
    return points.reduce((least, p) => Math.min(least, near.distance(p.x, p.y, p.z)), 0.05)
  }
  /** Cierra o abre cada dedo hasta que apoya: queda hundido `sink`, lo que cede un guante. */
  close(hand: Hand, side: Side, on: Surface, fingers: readonly Finger[], { sink = 0.001, most = 1.1 } = {}): Hand {
    let now = hand
    for (const finger of fingers) {
      const swept = (across: number): { hand: Hand; gap: number; cost: number } => {
        const curled = (angle: number): Hand => {
          const bones = new Map(now.bones)
          for (const [k, share] of [[1, finger === 'thumb' ? 0.3 : 0.8], [2, 1], [3, 0.8]] as const) {
            const bone = `${side}_${finger}${k}`, own = need(now.bones, bone).clone()
            if (k === 1 && across !== 0) own.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), across))
            bones.set(bone, own.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle * share)))
          }
          return { ...now, bones }
        }
        const at = (angle: number): number => need(this.touch(curled(angle), side, on, [finger]), finger)
        // Los dedos del autor giran sobre `Y`: los de la izquierda se cierran para un lado y los de la derecha, para el otro.
        const inward = side === 'L' ? -1 : 1, start = at(0), step = 0.07 * (start < -sink ? -inward : inward)
        let from = 0, to = 0, best = 0, least = Math.abs(start + sink)
        for (let n = 1; n * 0.07 <= most; n++) {
          to = n * step
          const gap = at(to)
          if ((gap < -sink) !== (start < -sink)) break
          if (Math.abs(gap + sink) < least) { least = Math.abs(gap + sink); best = to }
          from = to
          // Pasó de largo sin tocar: se queda donde estuvo más cerca.
          if ((n + 1) * 0.07 > most) from = to = best
        }
        for (let n = 0; n < 5 && to !== from; n++) { const half = (from + to) / 2; if ((at(half) < -sink) === (start < -sink)) from = half; else to = half }
        return { hand: curled(from), gap: Math.abs(at(from) + sink), cost: Math.abs(across) + Math.abs(from) * 0.3 }
      }
      let chosen = swept(0)
      // El pulgar además se abre y se cierra de costado: si derecho no llega, se busca con qué giro sí.
      if (finger === 'thumb' && chosen.gap > 0.002) for (const across of [0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.8, -0.8]) {
        const other = swept(across)
        if (other.gap * 100 + other.cost < chosen.gap * 100 + chosen.cost) chosen = other
      }
      now = chosen.hand
    }
    return now
  }
}

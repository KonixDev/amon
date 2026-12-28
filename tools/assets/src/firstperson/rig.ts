/**
 * Pasa los brazos y el arma de cada autor al esqueleto único del juego: los huesos de los brazos primero, siempre los mismos y
 * en el mismo orden, y después los del arma. Metros, frente en `-Z`, arriba `+Y` y el origen en el ojo.
 */
import { Matrix4, Quaternion, Vector3 } from 'three'

const FINGERS = ['thumb', 'point', 'middle', 'ring', 'pink'] as const
const SIDES = ['L', 'R'] as const

/** Hueso y de cuál cuelga. El orden es parte del contrato con el juego: se agrega al final. */
export const ARM_BONES: ReadonlyArray<readonly [name: string, parent: string | null]> = SIDES.flatMap((side): Array<readonly [string, string | null]> => [
  [`${side}_arm`, null], [`${side}_elbow`, `${side}_arm`], [`${side}_wrist`, `${side}_elbow`],
  ...FINGERS.flatMap((finger): Array<readonly [string, string]> => {
    const base = finger === 'ring' || finger === 'pink' ? `${side}_palm` : `${side}_wrist`
    return [
      ...(finger === 'ring' ? [[`${side}_palm`, `${side}_wrist`] as const] : []),
      [`${side}_${finger}1`, base], [`${side}_${finger}2`, `${side}_${finger}1`], [`${side}_${finger}3`, `${side}_${finger}2`],
    ]
  }),
])

/** Los modelos vienen a 1,15 de lo real (un AK de 1,10 m, una mano de 21,5 cm). */
export const METERS = 0.0087
const TURN = new Quaternion(0, 1, 0, 0)

export interface Pose { position: Vector3; rotation: Quaternion }
export const pose = (position = new Vector3(), rotation = new Quaternion()): Pose => ({ position, rotation })
export const matrixOf = ({ position, rotation }: Pose): Matrix4 => new Matrix4().compose(position, rotation, new Vector3(1, 1, 1))
/** `inner`, que está dada respecto de `outer`, en los ejes de afuera. */
export const within = (outer: Pose, inner: Pose): Pose => pose(
  inner.position.clone().applyQuaternion(outer.rotation).add(outer.position), outer.rotation.clone().multiply(inner.rotation))
/** `one` visto desde `from`. */
export const seenFrom = (from: Pose, one: Pose): Pose => {
  const back = from.rotation.clone().invert()
  return pose(one.position.clone().sub(from.position).applyQuaternion(back), back.clone().multiply(one.rotation))
}
export const between = (a: Pose, b: Pose, mix: number): Pose => pose(a.position.clone().lerp(b.position, mix), a.rotation.clone().slerp(b.rotation, mix))

export interface Frame { eye: Vector3; meters: number }

/** De los ejes del autor (centímetros, frente en `+Z`) a los del juego, con el ojo en el origen. */
export function toGame(matrix: Matrix4, { eye, meters }: Frame): Pose {
  const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3()
  matrix.decompose(position, rotation, scale)
  if (Math.abs(scale.y / scale.x - 1) + Math.abs(scale.z / scale.x - 1) > 0.02) throw new Error(`Hueso con escala ${scale.toArray().join(' ')}`)
  return pose(position.sub(eye).multiplyScalar(meters).applyQuaternion(TURN), TURN.clone().multiply(rotation))
}
/** Lo mismo para los puntos de una malla que están en los ejes del autor. */
export const pointsToGame = ({ eye, meters }: Frame): Matrix4 =>
  new Matrix4().compose(new Vector3(), TURN, new Vector3(meters, meters, meters)).multiply(new Matrix4().makeTranslation(-eye.x, -eye.y, -eye.z))

/** Reposo de los brazos del juego: dónde está cada hueso cuando la malla está sin mover. */
export type Rest = ReadonlyMap<string, Pose>
export const need = <V>(map: ReadonlyMap<string, V>, name: string): V => {
  const found = map.get(name)
  if (found === undefined) throw new Error(`Falta ${name}`)
  return found
}
const parentOf = new Map(ARM_BONES)

/** Los huesos no se estiran: cada uno cuelga del suyo siempre a la misma distancia. */
export function restLocals(rest: Rest): Map<string, Pose> {
  return new Map(ARM_BONES.map(([name, parent]) => [name, parent === null ? need(rest, name) : seenFrom(need(rest, parent), need(rest, name))]))
}

/** Cómo se llama y cómo está orientado cada hueso en el esqueleto de un autor. */
export interface Skeleton {
  /** Hueso del juego → nodo del autor, si se llaman distinto. */
  names?: Readonly<Record<string, string>>
  /** Hacia dónde va el hueso en sus propios ejes. Los de DJMaesen, hacia `-Z`. */
  along?: readonly [number, number, number]
  /** Qué parte de la mano queda donde la puso el autor: la muñeca, o los nudillos si su mano es de otro tamaño. */
  anchor?: 'wrist' | 'knuckles'
  /**
   * Dónde está el hombro derecho, en centímetros del juego desde el ojo (el izquierdo es su espejo). Si está, el brazo sale de
   * ahí hacia el codo en vez de copiar el del autor, que con otra cámara se metería en el cuadro.
   */
  shoulder?: readonly [number, number, number]
}

const FORWARD = new Vector3(0, 0, -1)
/** Un giro con `forward` hacia adelante y lo más cerca posible de `across` a lo ancho. */
function facing(forward: Vector3, across: Vector3): Quaternion {
  const z = forward.clone().normalize().negate(), x = across.clone().addScaledVector(z, -across.dot(z)).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z))
}

/**
 * Cada autor giró los huesos a su manera, aunque la mano sea la misma. Se comparan por lo que significan (hacia dónde va el
 * hueso y para dónde está la línea de los nudillos) y sale el giro que lleva los ejes de uno a los del otro.
 */
export function relate(bind: Rest, rest: Rest, { along = [0, 0, -1] }: Skeleton): Map<string, Quaternion> {
  const turn = new Quaternion().setFromUnitVectors(FORWARD, new Vector3(...along))
  const frameOf = (map: Rest, name: string, forward: Vector3): Quaternion => {
    const side = name.slice(0, 2), at = (bone: string): Vector3 => need(map, `${side}${bone}`).position
    const knuckles = at('pink1').clone().sub(at('point1'))
    const hand = name.endsWith('wrist') || name.endsWith('palm')
    const { rotation } = need(map, name)
    const world = facing(hand ? at('middle1').clone().sub(at('wrist')) : forward.clone().applyQuaternion(rotation), knuckles)
    return rotation.clone().invert().multiply(world)
  }
  return new Map(ARM_BONES.map(([name]) => [name, frameOf(bind, name, FORWARD.clone().applyQuaternion(turn)).multiply(frameOf(rest, name, FORWARD).invert())]))
}

/**
 * Los brazos del autor (en los ejes del juego) puestos en los huesos del juego. La mano queda donde la puso el autor, que es la
 * que agarra: si el brazo del autor era más corto o más largo, lo que se corre es el hombro, que no se ve.
 */
export function dressArms(source: ReadonlyMap<string, Pose>, rest: Rest, turns?: ReadonlyMap<string, Quaternion>, { anchor = 'wrist', shoulder }: Skeleton = {}): Map<string, Pose> {
  const locals = restLocals(rest)
  const turned = new Map(ARM_BONES.map(([name]) => [name, need(source, name).rotation.clone().multiply(turns ? need(turns, name) : new Quaternion())]))
  const out = new Map<string, Pose>()
  for (const [name, parent] of ARM_BONES) {
    const rotation = need(turned, name)
    if (parent !== null) {
      out.set(name, pose(need(locals, name).position.clone().applyQuaternion(need(out, parent).rotation).add(need(out, parent).position), rotation))
      continue
    }
    const side = name.slice(0, 2)
    const back = (at: Vector3, bone: string, on: string): Vector3 => at.sub(need(locals, `${side}${bone}`).position.clone().applyQuaternion(need(turned, `${side}${on}`)))
    let turn = rotation
    const wrist = anchor === 'wrist' ? need(source, `${side}wrist`).position.clone() : back(need(source, `${side}middle1`).position.clone(), 'middle1', 'wrist')
    const elbow = back(wrist, 'wrist', 'elbow')
    if (shoulder) {
      const forearm = need(turned, `${side}elbow`)
      const from = new Vector3(side === 'L_' ? -shoulder[0] : shoulder[0], shoulder[1], shoulder[2]).multiplyScalar(0.01)
      turn = new Quaternion().setFromUnitVectors(FORWARD.clone().applyQuaternion(forearm), elbow.clone().sub(from).normalize()).multiply(forearm)
    }
    out.set(name, pose(elbow.sub(need(locals, `${side}elbow`).position.clone().applyQuaternion(turn)), turn))
  }
  return out
}

/** De mundo a local, según de quién cuelga cada uno. */
export function toLocals(world: ReadonlyMap<string, Pose>, parents: ReadonlyMap<string, string | null>): Map<string, Pose> {
  return new Map([...world].map(([name, one]) => {
    const parent = parents.get(name) ?? parentOf.get(name) ?? null
    return [name, parent === null ? one : seenFrom(need(world, parent), one)]
  }))
}

/** Los huesos del arma llevan los ejes del juego: con el arma derecha, su giro es la identidad y la boca apunta a `-Z`. */
export function gunToGame(matrix: Matrix4, frame: Frame): Pose {
  const { position, rotation } = toGame(matrix, frame)
  return pose(position, rotation.multiply(TURN.clone().invert()))
}

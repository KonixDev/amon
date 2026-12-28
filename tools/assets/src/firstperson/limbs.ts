/**
 * El arma donde se la ve en el juego, y los brazos saliendo de los hombros de quien mira. Cada autor los puso para su cámara: con
 * otra, la manga se cruza delante del ojo al buscar un cargador o al apuntar. Las manos no se tocan.
 */
import { Quaternion, Vector3 } from 'three'
import type { Arms } from './convert.ts'
import { type Pose, need, pose, restLocals, seenFrom } from './rig.ts'

/** Los hombros, en metros desde el ojo, y para dónde dobla el codo. */
const SHOULDER = { L: [new Vector3(-0.19, -0.25, 0.06), new Vector3(-0.55, -1, 0.1)], R: [new Vector3(0.20, -0.22, 0.10), new Vector3(0.75, -1, 0.2)] } as const
const SIDES = ['L', 'R'] as const
/** Qué parte del giro de la muñeca se lleva el antebrazo: nuestros brazos no tienen los huesos que lo reparten. */
const FOREARM = 0.85

/**
 * Un giro que lleva hacia `way` lo que en los ejes del hueso va por `along`, moviéndolo lo menos posible. Se parte siempre del reposo de
 * nuestros brazos: desde el del autor, que en algún cuadro mira para el otro lado, el hueso pega vueltas sobre sí mismo.
 */
const aimed = (was: Quaternion, along: Vector3, way: Vector3): Quaternion =>
  new Quaternion().setFromUnitVectors(along.clone().normalize().applyQuaternion(was), way.clone().normalize()).multiply(was)

/**
 * Lleva todo lo de `world` a que el arma en reposo (`idle`) quede derecha en `hip`, que es el `hip` de su planilla en
 * `blood/entities/fp_<arma>.blood`, y rehace los brazos desde los hombros.
 */
export function seating(arms: Arms): (world: Map<string, Pose>, idle: Pose, hip: Vector3) => void {
  const locals = restLocals(arms.rest)
  const reach = (bone: string): number => need(locals, bone).position.length()
  /** Cómo está la muñeca respecto del antebrazo sin torcerse. */
  const neutral = new Map(SIDES.map((side) => [side, seenFrom(need(arms.rest, `${side}_elbow`), need(arms.rest, `${side}_wrist`)).rotation] as const))
  const place = (world: Map<string, Pose>, side: typeof SIDES[number]): void => {
    const wrist = need(world, `${side}_wrist`), [from, pole] = SHOULDER[side], shoulder = from.clone()
    const upper = reach(`${side}_elbow`), lower = reach(`${side}_wrist`), way = wrist.position.clone().sub(shoulder), whole = way.length()
    way.normalize()
    // Si no llega, se adelanta el hombro, que no se ve.
    const most = (upper + lower) * 0.985, far = Math.min(whole, most)
    if (whole > most) shoulder.addScaledVector(way, whole - most)
    const along = (upper * upper - lower * lower + far * far) / (2 * far)
    const out = pole.clone().addScaledVector(way, -pole.dot(way)).normalize()
    const elbow = shoulder.clone().addScaledVector(way, along).addScaledVector(out, Math.sqrt(Math.max(0, upper * upper - along * along)))
    const arm = aimed(need(arms.rest, `${side}_arm`).rotation, need(locals, `${side}_elbow`).position, elbow.clone().sub(shoulder))
    const fore = aimed(need(arms.rest, `${side}_elbow`).rotation, need(locals, `${side}_wrist`).position, wrist.position.clone().sub(elbow))
    const extra = fore.clone().invert().multiply(wrist.rotation).multiply(need(neutral, side).clone().invert())
    if (extra.w < 0) extra.set(-extra.x, -extra.y, -extra.z, -extra.w)
    fore.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 2 * Math.atan2(extra.z, extra.w) * FOREARM))
    world.set(`${side}_arm`, pose(shoulder, arm))
    world.set(`${side}_elbow`, pose(elbow, fore))
  }
  return (world, idle, hip) => {
    for (const [name, one] of world) {
      const seen = seenFrom(idle, one)
      world.set(name, pose(seen.position.add(hip), seen.rotation))
    }
    for (const side of SIDES) place(world, side)
  }
}

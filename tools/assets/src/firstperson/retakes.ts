/**
 * Lo que cada arma adaptada (`adapt.ts`) corrige de los clips que le prestan: el cerrojo o la manija van donde los tiene este modelo y la
 * mano que los lleva se corre con ellos. La STEN además hace de nuevo lo que su donante no sabe: el cargador entra de costado.
 * Todo en los ejes del arma: metros, frente en `-Z`, arriba `+Y`.
 */
import { Euler, Quaternion, Vector3 } from 'three'
import { type Donor, type World, splitShells } from './borrow.ts'
import { type Hand, type Side, handOf, moveHand, placeHand } from './grip.ts'
import { type HandSpec, type Shape, facing, shaped } from './holds.ts'
import { type Pose, between, need, pose, restLocals, seenFrom, within } from './rig.ts'
import { Solver } from './solve.ts'
import type { Geometry } from './source.ts'

/** Cambia las poses de un momento de un clip. */
export type Retake = (world: World, clip: string, time: number) => void
/** Las piezas del modelo nuevo, ya en los ejes del arma. */
export type Pieces = ReadonlyMap<string, Geometry>

/** La mano está en la pieza de `[empieza a ir, llega, suelta, ya se fue]`, en segundos del clip. */
type Visit = readonly [number, number, number, number]
const smooth = (x: number): number => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k) }
const part = (t: number, from: number, to: number): number => smooth((t - from) / (to - from))
const visiting = ([a, b, c, d]: Visit, t: number): number => Math.min(part(t, a, b), 1 - part(t, c, d))

interface Bolt {
  side: Side
  /** Dónde está el hueso del cerrojo en el modelo nuevo, y la perilla desde él; y la perilla del donante desde el suyo. */
  at: Vector3
  knob: Vector3
  was: Vector3
  visits: Readonly<Record<string, readonly Visit[]>>
}
/** El cerrojo hace el mismo recorrido desde su lugar, y la mano lo acompaña de principio a fin. */
function boltTo(donor: Donor, { side, at, knob, was, visits }: Bolt): Retake {
  const rest = seenFrom(need(donor.at('idle', 0), 'gun'), need(donor.at('idle', 0), 'bolt')).position
  return (world, clip, time) => {
    const gun = need(world, 'gun'), old = seenFrom(gun, need(world, 'bolt'))
    const now = pose(old.position.clone().sub(rest).add(at), old.rotation)
    world.set('bolt', within(gun, now))
    const held = Math.max(0, ...(visits[clip] ?? []).map((visit) => visiting(visit, time)))
    if (held === 0) return
    const shift = knob.clone().applyQuaternion(now.rotation).add(now.position).sub(was.clone().applyQuaternion(old.rotation).add(old.position))
    shift.multiplyScalar(held).applyQuaternion(gun.rotation)
    for (const [name, one] of world) if (name.startsWith(`${side}_`)) world.set(name, pose(one.position.clone().add(shift), one.rotation))
  }
}

/** El pulgar derecho, plegado sobre la palma mientras dura cada visita (empieza, está, suelta, ya volvió); el resto de la mano queda como estaba. */
function foldThumb(donor: Donor, folded: Shape[0], visits: Readonly<Record<string, readonly Visit[]>>): Retake {
  const { rest } = donor.arms, locals = restLocals(rest), bent = shaped(rest, [folded, [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]])
  return (world, clip, time) => {
    const k = Math.max(0, ...(visits[clip] ?? []).map((visit) => visiting(visit, time)))
    if (k === 0) return
    let was = need(world, 'R_wrist'), now = was
    for (const bone of ['R_thumb1', 'R_thumb2', 'R_thumb3']) {
      const one = need(world, bone), turn = seenFrom(was, one).rotation.slerp(need(bent, bone), k)
      was = one
      now = within(now, pose(need(locals, bone).position, turn))
      world.set(bone, now)
    }
  }
}

const flipped = ({ x, y, z, w }: Quaternion): Quaternion => new Quaternion(x, -y, -z, w)
/** Una mano resuelta como derecha, del otro lado. */
const asLeft = (hand: Hand): Hand => ({
  wrist: pose(new Vector3(-hand.wrist.position.x, hand.wrist.position.y, hand.wrist.position.z), flipped(hand.wrist.rotation)),
  bones: new Map([...hand.bones].map(([bone, turn]) => [`L${bone.slice(1)}`, flipped(turn)])),
})
const blendHand = (a: Hand, b: Hand, k: number): Hand => ({ wrist: between(a.wrist, b.wrist, k), bones: new Map([...a.bones].map(([bone, turn]) => [bone, turn.clone().slerp(need(b.bones, bone), k)])) })

// ——— STEN ———

/** El medio de la parte del cargador que queda a la vista: de ahí lo agarra la mano, y alrededor de ahí gira. */
export const STEN_MAG = new Vector3(-0.20, 0.093, -0.252)
/** La izquierda, dicha como derecha en el espejo: en la empuñadura de adelante, y sobre el cargador, como un manubrio. */
const STEN_FORE: HandSpec = { from: 'fist', left: true, rest: 0.004, palm: facing([0.013, 0.020, -0.340], [0.06, -0.40, 0.90], [0.1, 0.93, 0.34]) }
const STEN_GRAB: HandSpec = { from: 'fist', left: true, hull: true, palm: facing([0.195, 0.118, -0.236], [0.28, -0.50, 0.82], [-1, -0.1, 0.2]) }
/** La empuñadura de atrás queda más abajo que la del donante: la derecha baja con ella. */
const STEN_GRIP = new Vector3(0, -0.030, -0.012)
/** Segundos: llega al cargador, lo afloja, sale (`mag_out`), está abajo, vuelve alineado, entra (`mag_in`) y lo suelta. Los dos ruidos son los del donante. */
const STEN_AT = { go: 0.05, grab: 0.36, pull: 0.48, out: 0.667, low: 0.96, back: 1.02, lined: 1.25, in: 1.333, free: 1.44 } as const
/** Cuánto sale derecho antes de poder bajarlo, y dónde termina: fuera del cuadro, con la boca para arriba. */
const STEN_CLEAR = new Vector3(-0.10, 0, 0)
const STEN_LOW = pose(new Vector3(-0.20, -0.44, 0.16), new Quaternion().setFromEuler(new Euler(0.25, 0.2, 1.15)))

async function sten(donor: Donor, pieces: Pieces): Promise<Retake> {
  const solver = await Solver.make(), left = (spec: HandSpec, piece: string): Hand => asLeft(solver.grip(spec, [need(pieces, piece)]))
  const [front] = [splitShells(need(pieces, 'gun'), ({ lo, hi }) => hi.z < -0.30 && lo.y < 0 ? 'front' : 'rest')]
  const fore = asLeft(solver.grip(STEN_FORE, [need(front, 'front')])), grab = moveHand(left(STEN_GRAB, 'mag'), pose(STEN_MAG.clone().negate())), locals = solver.grasper.locals
  const bolt = boltTo(donor, {
    side: 'L', at: new Vector3(0, 0.099, -0.172), knob: new Vector3(0.036, 0, -0.006), was: new Vector3(0.050, 0, -0.012),
    visits: { reload_empty: [[1.78, 1.96, 2.36, 2.55]] },
  })
  const clear = pose(STEN_MAG.clone().add(STEN_CLEAR), new Quaternion().setFromEuler(new Euler(0, 0, 0.06))), home = pose(STEN_MAG.clone())
  const low = pose(STEN_MAG.clone().add(STEN_LOW.position), STEN_LOW.rotation), at = STEN_AT
  const mag = (t: number): Pose => {
    if (t <= at.pull) return home
    if (t <= at.out) return between(home, clear, part(t, at.pull, at.out + 0.03))
    if (t <= at.low) return between(between(home, clear, part(t, at.pull, at.out + 0.03)), low, part(t, at.out, at.low))
    if (t <= at.lined) return between(low, clear, part(t, at.back, at.lined))
    return between(clear, home, ((t - at.lined) / (at.in - at.lined)) ** 2)
  }
  const idle = need(donor.at('idle', 0), 'gun')
  return (world, clip, time) => {
    bolt(world, clip, time)
    const loading = clip === 'reload' || clip === 'reload_empty'
    if (loading) {
      // Con el cargador abajo, el donante levanta y vuelca el arma; de costado eso le sube el brazo a la cara: lo justo para mirarlo.
      const was = need(world, 'gun'), calm = 1 - part(time, at.free, 1.8), now = between(was, pose(idle.position, was.rotation.clone().slerp(idle.rotation, 0.55)), calm)
      for (const [name, one] of world) world.set(name, within(now, seenFrom(was, one)))
    }
    const gun = need(world, 'gun'), lower = STEN_GRIP.clone().applyQuaternion(gun.rotation)
    for (const [name, one] of world) if (name.startsWith('R_')) world.set(name, pose(one.position.clone().add(lower), one.rotation))
    const now = loading && time < at.in ? mag(time) : home
    world.set('mag', within(gun, now))
    let hand = fore
    if (loading) {
      const holding = moveHand(grab, now), end = clip === 'reload' ? 1.8 : 2.967
      // De la empuñadura al cargador por atrás, sin atravesarlo.
      const out = (k: number): Pose => pose(new Vector3(-0.05, 0.01, 0.085).multiplyScalar(Math.sin(Math.PI * k)))
      if (time < at.grab) { const k = part(time, at.go, at.grab); hand = moveHand(blendHand(fore, holding, k), out(k)) }
      else if (time < at.free) hand = holding
      else if (clip === 'reload') { const k = part(time, at.free, end - 0.05); hand = moveHand(blendHand(holding, fore, k), out(k)) }
      else {
        // De ahí a la manija, que es lo del donante, y otra vez a la empuñadura.
        const lent = handOf(world, 'L', gun)
        hand = time < 2 ? blendHand(holding, lent, part(time, at.free, 1.92)) : blendHand(lent, fore, part(time, 2.55, end - 0.04))
      }
    }
    placeHand({ ...hand, wrist: within(gun, hand.wrist) }, 'L', locals, world)
  }
}

/** Por arma: dónde va cada hueso que se movió de lugar en la malla, y cómo cambian las poses. */
export const RETAKES: Readonly<Record<string, { rest: Readonly<Record<string, Vector3>>; make: (donor: Donor, pieces: Pieces) => Promise<Retake> }>> = {
  sten_mk5: { rest: { bolt: new Vector3(0, 0.099, -0.172), mag: STEN_MAG }, make: sten },
  hunting_rifle: {
    rest: { bolt: new Vector3(0, 0.0905, -0.030) },
    make: (donor) => {
      const bolt = boltTo(donor, {
        side: 'R', at: new Vector3(0, 0.0905, -0.030), knob: new Vector3(0.022, -0.0215, 0.0585), was: new Vector3(0.050, -0.033, 0.062),
        visits: { fire: [[0.1, 0.30, 0.97, 1.2]], reload_empty: [[0.14, 0.36, 0.86, 1.04], [3.39, 3.53, 3.81, 4.15]] },
      })
      // El autor abre el pulgar del todo camino a la perilla. Con la mira telescópica el arma está más cerca del ojo, y quedaba delante de la cara.
      const thumb = foldThumb(donor, [0.5, 0.5, 0.5, 0.3], { fire: [[0.07, 0.22, 1.04, 1.3]], reload_empty: [[0.1, 0.27, 0.9, 1.08], [3.3, 3.46, 3.9, 4.18]] })
      return Promise.resolve((world, clip, time) => { bolt(world, clip, time); thumb(world, clip, time) })
    },
  },
  sg553: {
    rest: { bolt: new Vector3(0, 0.0945, -0.150) },
    make: (donor) => Promise.resolve(boltTo(donor, {
      side: 'L', at: new Vector3(0, 0.0945, -0.150), knob: new Vector3(0.030, 0, -0.006), was: new Vector3(0.055, 0.004, -0.012),
      visits: { reload_empty: [[1.78, 1.96, 2.36, 2.55]], draw: [[0.1, 0.36, 0.72, 0.95]] },
    })),
  },
}

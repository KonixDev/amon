/**
 * Las dos armas caseras que sus autores hicieron sin manos: la pistola de caño y el subfusil. El cuerpo y los brazos se mueven como
 * los de un arma animada (la pistola y el fusil automático); lo que cambia es dónde agarra cada mano, que sale de `grip.ts`, y la
 * recarga de la pistola, que es propia: tirar de la perilla, meter un cartucho por la ventana y volver.
 */
import { join } from 'node:path'
import sharp, { type OverlayOptions, type Region, type Sharp } from 'sharp'
import { BoxGeometry, Matrix4, Quaternion, Vector3 } from 'three'
import { gltfIO } from '../glb.ts'
import { type Arms, type Bone, type Clip, FPS, type Marker, type Skinned, append, armsMesh, armsReader, emptyMesh } from './convert.ts'
import { type Finger, Glove, type Hand, type Side, Surface, handOf, moveHand, placeHand, reach } from './grip.ts'
import { ARM_BONES, type Frame, METERS, type Pose, between, gunToGame, need, pointsToGame, pose, seenFrom, toLocals, within } from './rig.ts'
import { seating } from './limbs.ts'
import { type Geometry, Source, geometryOf } from './source.ts'

const cm = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z).multiplyScalar(0.01)
const turn = (x: number, y: number, z: number): Quaternion => {
  const about = (axis: Vector3, degrees: number): Quaternion => new Quaternion().setFromAxisAngle(axis, degrees * Math.PI / 180)
  return about(new Vector3(0, 1, 0), y).multiply(about(new Vector3(1, 0, 0), x)).multiply(about(new Vector3(0, 0, 1), z))
}
const shift = (x: number, y: number, z: number): Pose => pose(cm(x, y, z))

/** Un arma animada por su autor, para tomarle el cuerpo, los brazos y los agarres. */
class Donor {
  private constructor(private readonly source: Source, private readonly clip: string, private readonly gunNode: string, private readonly frame: Frame, private readonly read: (time: number) => Map<string, Pose>) {}
  static async open(path: string, clip: string, gun: string, eye: readonly [number, number, number], arms: Arms): Promise<Donor> {
    const source = await Source.open(path), frame: Frame = { eye: new Vector3(...eye), meters: METERS }
    return new Donor(source, clip, gun, frame, armsReader(source, arms, frame, clip))
  }
  arms(frame: number): Map<string, Pose> { return this.read(frame / FPS) }
  gun(frame: number): Pose { return gunToGame(this.source.world(this.source.node(this.gunNode), this.source.clip(this.clip), frame / FPS), this.frame) }
  /** Una pieza, respecto del arma. */
  part(name: string, frame: number): Pose { return seenFrom(this.gun(frame), gunToGame(this.source.world(this.source.node(name), this.source.clip(this.clip), frame / FPS), this.frame)) }
  hand(side: Side, frame: number, part?: string): Hand {
    const gun = this.gun(frame)
    return handOf(this.arms(frame), side, part === undefined ? gun : within(gun, this.part(part, frame)))
  }
  /** La malla de una pieza, en sus propios ejes. */
  geometry(name: string): Geometry {
    const node = this.source.node(name), drawn = node.listChildren().find((one) => one.getMesh())
    const primitive = drawn?.getMesh()?.listPrimitives()[0]
    if (!drawn || !primitive) throw new Error(`${name} sin malla`)
    return geometryOf(primitive, pointsToGame({ eye: new Vector3(), meters: METERS }).multiply(new Matrix4().fromArray(drawn.getMatrix())))
  }
}

/** Curva que pasa por todos los puntos sin pasarse de largo: lo quieto queda quieto y lo demás no frena en cada marca. */
function curve(times: readonly number[], values: readonly number[], t: number): number {
  const last = times.length - 1, at = (i: number): number => values[i] ?? 0, when = (i: number): number => times[i] ?? 0
  if (t <= when(0)) return at(0)
  if (t >= when(last)) return at(last)
  let i = 0
  while (t > when(i + 1)) i++
  const slope = (k: number): number => (at(k + 1) - at(k)) / (when(k + 1) - when(k))
  const tangent = (k: number): number => {
    if (k === 0 || k === last) return 0
    const a = slope(k - 1), b = slope(k)
    return a * b <= 0 ? 0 : 2 * a * b / (a + b)
  }
  const h = when(i + 1) - when(i), u = (t - when(i)) / h, u2 = u * u, u3 = u2 * u
  return (2 * u3 - 3 * u2 + 1) * at(i) + (u3 - 2 * u2 + u) * h * tangent(i) + (3 * u2 - 2 * u3) * at(i + 1) + (u3 - u2) * h * tangent(i + 1)
}
const curveTurn = (times: readonly number[], turns: readonly Quaternion[], t: number): Quaternion => {
  const aligned: Quaternion[] = []
  for (const one of turns) { const before = aligned.at(-1); aligned.push(before && before.dot(one) < 0 ? new Quaternion(-one.x, -one.y, -one.z, -one.w) : one) }
  const [x, y, z, w] = (['x', 'y', 'z', 'w'] as const).map((axis) => curve(times, aligned.map((one) => one[axis]), t))
  return new Quaternion(x, y, z, w).normalize()
}
const curvePose = (times: readonly number[], poses: readonly Pose[], t: number): Pose => pose(
  new Vector3(...(['x', 'y', 'z'] as const).map((axis) => curve(times, poses.map((one) => one.position[axis]), t))), curveTurn(times, poses.map((one) => one.rotation), t))
const curveHand = (times: readonly number[], hands: readonly Hand[], t: number): Hand => ({
  wrist: curvePose(times, hands.map((one) => one.wrist), t),
  bones: new Map([...hands[0]?.bones.keys() ?? []].map((bone) => [bone, curveTurn(times, hands.map((one) => need(one.bones, bone)), t)])),
})

interface Piece { part: string; geometry: Geometry }
interface Homemade {
  mesh: Skinned
  bones: Bone[]
  clips: Clip[]
  markers: Marker[]
}
interface Moment { arms: Map<string, Pose>; gun: Pose; parts: ReadonlyMap<string, Pose> }

/** De momentos a clips, con el esqueleto del juego. `rests`: dónde está cada pieza con el arma quieta, respecto del arma. */
function assemble(pieces: readonly Piece[], rests: ReadonlyMap<string, Pose>, idle: Moment, plans: Readonly<Record<string, { moments: readonly Moment[]; events?: Readonly<Record<string, number>> }>>, arms: Arms, hip: Vector3, markers: Markers): Homemade {
  const order = ['gun', ...rests.keys()], mesh = emptyMesh()
  const parents = new Map<string, string | null>([...ARM_BONES, ['gun', null], ...[...rests.keys()].map((part) => [part, 'gun'] as const)])
  for (const { part, geometry } of pieces) append(mesh, geometry, ARM_BONES.length + order.indexOf(part))
  const seat = seating(arms)
  // Los brazos salen de los hombros de quien mira, con el arma en su cadera, como en las demás (`limbs.ts`).
  const locals = ({ arms: world, gun, parts }: Moment): Map<string, Pose> => {
    const all = new Map([...ARM_BONES.map(([name]) => [name, need(world, name)] as const), ['gun', gun], ...[...rests.keys()].map((part) => [part, within(gun, need(parts, part))] as const)])
    seat(all, idle.gun, hip)
    return toLocals(all, parents)
  }
  const rest = locals(idle)
  return {
    mesh,
    bones: [...arms.bones.map((bone) => ({ ...bone, local: need(rest, bone.name) })), ...order.map((part) => ({ name: part, parent: parents.get(part) ?? null, bind: part === 'gun' ? pose() : need(rests, part), local: need(rest, part) }))],
    clips: Object.entries(plans).map(([name, { moments, events = {} }]) => {
      const frames = moments.map(locals)
      return { name, seconds: (frames.length - 1) / FPS, events: Object.fromEntries(Object.entries(events).map(([event, frame]) => [event, Math.round(frame / FPS * 1000) / 1000])), frames: new Map([...parents.keys()].map((bone) => [bone, frames.map((one) => need(one, bone))])) }
    }),
    markers: Object.entries(markers).map(([name, [x, y, z]]) => ({ name, parent: 'gun', at: cm(x, y, z) })),
  }
}
type Markers = Readonly<Record<string, readonly [number, number, number]>>

const mapGeometry = (geometry: Geometry, matrix: Matrix4): Geometry => {
  const position: number[] = [], normal: number[] = [], v = new Vector3()
  for (let i = 0; i < geometry.position.length; i += 3) {
    position.push(...v.fromArray(geometry.position, i).applyMatrix4(matrix).toArray())
    normal.push(...v.fromArray(geometry.normal, i).transformDirection(matrix).toArray())
  }
  return { position, normal, uv: [...geometry.uv], index: [...geometry.index] }
}

/** Los dedos corregidos de un agarre, para sumárselos a los cuadros de alrededor. */
interface Fix { by: Pose; bones: ReadonlyMap<string, Quaternion> }
const fixOf = (before: Hand, by: Pose, after: Hand): Fix => ({ by, bones: new Map([...after.bones].map(([bone, one]) => [bone, need(before.bones, bone).clone().invert().multiply(one)])) })
const mixFix = (a: Fix, b: Fix, mix: number): Fix => ({ by: between(a.by, b.by, mix), bones: new Map([...a.bones].map(([bone, one]) => [bone, one.clone().slerp(need(b.bones, bone), mix)])) })
const fixed = (hand: Hand, fix: Fix): Hand => ({ wrist: within(fix.by, hand.wrist), bones: new Map([...hand.bones].map(([bone, one]) => [bone, one.clone().multiply(need(fix.bones, bone))])) })
const ALL: readonly Finger[] = ['thumb', 'point', 'middle', 'ring', 'pink']
const smooth = (t: number): number => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }

interface Originals { arms: string; rifle: string; pistol: string; shotgun: string; pipePistol: string; smg: string }

// ─────────────────────────────────────────────────────────────── El subfusil

/** El modelo mide 35 cm: al doble queda de 70, con un caño de 4,5 y un cargador de 25. */
const SMG_SCALE = 2
/** Qué malla del original es de qué pieza; lo demás va con el arma. */
const SMG_PARTS: Readonly<Record<string, string>> = { 'Mag.002': 'mag', Trigger_1: 'trigger', Trigger_2: 'trigger' }

export async function buildSmg(from: Originals, arms: Arms, hip: Vector3): Promise<Homemade> {
  const io = await (await gltfIO()).read(from.smg)
  // El gatillo del original, sobre el del fusil: la boca va por +X y la derecha por +Z.
  const toGun = new Matrix4().makeTranslation(...cm(0, 1.5, -5.3).toArray()).multiply(new Matrix4().makeRotationY(Math.PI / 2)).scale(new Vector3(SMG_SCALE, SMG_SCALE, SMG_SCALE)).multiply(new Matrix4().makeTranslation(2.333, 0.985, 0))
  const pieces: Piece[] = []
  for (const node of io.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
    // La chapa con un aro de la culata: de lejos parece la marca de alguien.
    if (node.getName().startsWith('NurbsPath') || node.getName() === 'Cylinder_005') continue
    const geometry = geometryOf(primitive, toGun.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix())))
    if (node.getName() !== 'SMG_Slide') { pieces.push({ part: SMG_PARTS[node.getName()] ?? 'gun', geometry }); continue }
    // El resorte, la manija y el cierre vienen juntos: corren el cierre y la manija.
    const [moving, still] = split(geometry, (middle) => middle.z < -0.1035 || middle.x > 0.0125)
    pieces.push({ part: 'bolt', geometry: moving }, { part: 'gun', geometry: still })
  }
  // El original no trae miras: un alza con muesca y un guion, dos chapitas soldadas al caño.
  const spot = pieces.find(({ part }) => part === 'mag')?.geometry.uv.slice(0, 2) ?? [0, 0]
  for (const [x, z, wide, tall] of [[-0.42, 3.4, 0.34, 0.75], [0.42, 3.4, 0.34, 0.75], [0, 3.4, 1.18, 0.32], [0, -37.6, 0.26, 0.75]] as const) pieces.push({ part: 'gun', geometry: plate(cm(x, 11.95 + tall / 2, z), cm(wide, tall, 0.3), spot) })
  const rifle = await Donor.open(from.rifle, 'allanims', 'ak', [6, 17, -20], arms)
  const shotgun = await Donor.open(from.shotgun, 'allanims', 'sawnoff', [6, 12, -20], arms)
  const glove = new Glove(armsMesh(await Source.open(from.arms), arms), arms.rest)
  const rests = new Map([['mag', shift(0, -4, -21.9)], ['bolt', shift(0, 9.6, -15.8)], ['trigger', shift(0, 2.8, -5.3)]])
  const on = (...parts: string[]): Surface => new Surface(pieces.filter(({ part }) => parts.includes(part)))

  // La derecha empuña la muñeca de la culata, como en la escopeta recortada.
  const stock = moveHand(shotgun.hand('R', 0), shift(...SMG_HOLD.stock))
  const right = glove.close(stock, 'R', on('gun'), ['middle', 'ring', 'pink', 'thumb'], { sink: 0.003 })
  const squeeze = (frame: number): Hand => {
    const fire = shotgun.hand('R', frame), still = shotgun.hand('R', 0)
    return { ...right, bones: new Map([...right.bones].map(([bone, one]) => [bone, bone.startsWith('R_point') ? one.clone().multiply(need(still.bones, bone).clone().invert()).multiply(need(fire.bones, bone)) : one])) }
  }
  const fix = (frame: number, by: Pose, surface: Surface, fingers: readonly Finger[], sink = 0.003): Fix => {
    const before = rifle.hand('L', frame), moved = moveHand(before, by)
    return fixOf(before, by, glove.close(moved, 'L', surface, fingers, { sink }))
  }
  const magAt = (frame: number, by: Pose): Pose => {
    // Lo que la mano le hace al cargador del fusil, a éste: los dos se mueven con ella.
    const seat = rifle.part('mag', 0), now = rifle.part('mag', frame)
    const moved = matrix(by).multiply(matrix(now)).multiply(matrix(seat).invert()).multiply(matrix(by).invert()).multiply(matrix(need(rests, 'mag')))
    return poseOf(moved)
  }
  const barrel = fix(0, shift(...SMG_HOLD.barrel), on('gun'), ALL)
  const mag = fix(52, shift(...SMG_HOLD.mag), on('mag', 'gun'), ALL)
  const travel = 0.07 / 0.08
  const boltBack = (frame: number): number => (rifle.part('bolt', frame).position.z - rifle.part('bolt', 0).position.z) * travel
  const handle = shift(...SMG_HOLD.handle)
  const pulledSurface = new Surface(pieces.filter(({ part }) => part === 'bolt').map(({ geometry }) => ({ geometry, matrix: new Matrix4().makeTranslation(0, 0, boltBack(74)) })))
  const bolt = fix(74, handle, pulledSurface, ['point', 'middle', 'ring'], 0.002)

  const at = (frame: number, hold: readonly (readonly [number, Fix])[], fire = 0): Moment => {
    const base = rifle.arms(frame), gun = rifle.gun(frame)
    let i = 0
    while (i < hold.length - 1 && frame > (hold[i + 1]?.[0] ?? 0)) i++
    const [t0, a] = hold[i] ?? [0, barrel], [t1, b] = hold[i + 1] ?? [t0 + 1, a]
    const now = mixFix(a, b, smooth((frame - t0) / (t1 - t0)))
    const world = new Map<string, Pose>()
    placeHand(moveHand(fixed(rifle.hand('L', frame), now), gun), 'L', glove.locals, world)
    placeHand(moveHand(squeeze(fire), gun), 'R', glove.locals, world)
    for (const side of ['L', 'R'] as const) reach(world, side, base, glove.locals)
    return { arms: world, gun, parts: new Map([['mag', magAt(frame, mag.by)], ['bolt', within(shift(0, 0, boltBack(frame) * 100), need(rests, 'bolt'))], ['trigger', { ...need(rests, 'trigger'), rotation: turn(fire > 0 ? 12 * Math.sin(Math.PI * Math.min(1, fire / 7)) : 0, 0, 0) }]]) }
  }
  const still = [[0, barrel]] as const
  const idle = at(0, still)
  const settle = settledOn(idle)
  return assemble(pieces, rests, idle, {
    idle: { moments: settle(range(199, 221).map((f) => at(f, still)), 3, 3) },
    fire: { moments: settle(range(0, 7).map((f) => at(f, still, f)), 0, 2) },
    reload_empty: { moments: settle(range(8, 97).map((f) => at(f, [[8, barrel], [12, barrel], [22, mag], [54, mag], [66, bolt], [80, bolt], [92, barrel]])), 3, 3), events: { mag_out: 20, mag_in: 40, bolt_back: 61, bolt_home: 71 } },
    reload: { moments: settle(range(98, 152).map((f) => at(f, [[98, barrel], [102, barrel], [112, mag], [142, mag], [150, barrel]])), 3, 3), events: { mag_out: 20, mag_in: 40 } },
    stow: { moments: settle(range(153, 163).map((f) => at(f, still)), 3, 0) },
    draw: { moments: settle([...range(163, 172), ...range(1, 8).map(() => 172)].map((f) => at(f, still)), 0, 9) },
    melee: { moments: settle(range(222, 243).map((f) => at(f, still)), 3, 3), events: { hit: 3 } },
  }, arms, hip, SMG_MARKERS)
}
function plate(at: Vector3, size: Vector3, [u = 0, v = 0]: readonly number[]): Geometry {
  const box = new BoxGeometry(size.x, size.y, size.z).translate(at.x, at.y, at.z), list = (name: string): number[] => [...box.getAttribute(name).array]
  return { position: list('position'), normal: list('normal'), uv: list('uv').map((value, i) => (i % 2 ? v : u) + value * 0.01), index: [...box.getIndex()?.array ?? []] }
}

/** Centímetros: cuánto se corre cada agarre del donante para caer en el subfusil. */
const SMG_HOLD = { stock: [0, 3.5, 3], barrel: [0, 2, 0], mag: [0, 0, -5], handle: [0.6, 1.6, 1] } as const
const SMG_MARKERS: Markers = { sight_rear: [0, 12.6, 3.4], sight_front: [0, 12.6, -37.6], muzzle: [0, 9.6, -44.9] }

const matrix = (one: Pose): Matrix4 => new Matrix4().compose(one.position, one.rotation, new Vector3(1, 1, 1))
const poseOf = (from: Matrix4): Pose => { const p = new Vector3(), q = new Quaternion(); from.decompose(p, q, new Vector3()); return pose(p, q) }
const mixMoments = (a: Moment, b: Moment, mix: number): Moment => mix <= 0 ? a : ({
  gun: between(a.gun, b.gun, mix), parts: new Map([...a.parts].map(([part, one]) => [part, between(one, need(b.parts, part), mix)])),
  arms: mixArms(a, b, mix),
})
/** Los brazos se mezclan pegados al arma y no por el aire: si no, la mano se despega a mitad de camino. */
function mixArms(a: Moment, b: Moment, mix: number): Map<string, Pose> {
  const gun = between(a.gun, b.gun, mix)
  return new Map(ARM_BONES.map(([bone]) => [bone, within(gun, between(seenFrom(a.gun, need(a.arms, bone)), seenFrom(b.gun, need(b.arms, bone)), mix))]))
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
/** Acomoda las puntas de un clip al reposo, en esa cantidad de cuadros. */
const settledOn = (idle: Moment) => (moments: readonly Moment[], start: number, end: number): Moment[] => moments.map((one, i) =>
  mixMoments(mixMoments(one, idle, start > 0 ? smooth(1 - i / start) : 0), idle, end > 0 ? smooth(1 - (moments.length - 1 - i) / end) : 0))

/** Parte una malla en dos según dónde está el centro de cada isla. */
function split(geometry: Geometry, first: (middle: Vector3) => boolean): [Geometry, Geometry] {
  const count = geometry.position.length / 3, up = Array.from({ length: count }, (_, i) => i), seen = new Map<string, number>()
  const find = (i: number): number => { let at = i; while (up[at] !== at) at = up[at] ?? at; return at }
  for (let i = 0; i < count; i++) {
    const key = [0, 1, 2].map((k) => Math.round((geometry.position[i * 3 + k] ?? 0) * 1e5)).join()
    const same = seen.get(key)
    if (same === undefined) seen.set(key, i); else up[find(i)] = find(same)
  }
  const { index } = geometry
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) up[find(index[t + k] ?? 0)] = find(index[t] ?? 0)
  const boxes = new Map<number, [Vector3, Vector3]>(), p = new Vector3()
  for (let i = 0; i < count; i++) { const box = boxes.get(find(i)) ?? [new Vector3(9, 9, 9), new Vector3(-9, -9, -9)]; p.fromArray(geometry.position, i * 3); box[0].min(p); box[1].max(p); boxes.set(find(i), box) }
  const chosen = new Map([...boxes].map(([root, [lo, hi]]) => [root, first(lo.clone().add(hi).multiplyScalar(0.5))]))
  const pick = (yes: boolean): Geometry => ({ ...geometry, index: index.filter((_, i) => chosen.get(find(index[i - i % 3] ?? 0)) === yes) })
  return [pick(true), pick(false)]
}

// ─────────────────────────────────────────────────────────────── La pistola de caño

/** Agrandada un cuarto: 23 cm de largo y una ventana donde entra un cartucho fino. */
const PIPE_SCALE = 1.25
/** El cartucho es el de la escopeta, afinado hasta entrar en el caño: 9 mm de grueso y 30 de largo. */
const SHELL_SCALE = { across: 0.35, along: 0.33 }
/** Dónde queda cada mapa en la hoja de la pistola: arma, empuñadura y caño, y el cartucho. */
const PIPE_SHEET = { body: [0, 0, 0.5], rest: [0.5, 0, 0.5], shell: [0, 0.5, 0.25] } as const
const onSheet = (geometry: Geometry, [u, v, size]: readonly [number, number, number], from: readonly [number, number, number, number] = [0, 0, 1, 1]): Geometry => ({
  ...geometry, uv: geometry.uv.map((value, i) => i % 2 === 0 ? u + (value - from[0]) / (from[2] - from[0]) * size : v + (value - from[1]) / (from[3] - from[1]) * size),
})
const uvBox = (geometry: Geometry): [number, number, number, number] => {
  const out: [number, number, number, number] = [9, 9, -9, -9]
  geometry.uv.forEach((value, i) => { const k = i % 2; if (value < (k ? out[1] : out[0])) out[k] = value; if (value > (k ? out[3] : out[2])) out[k + 2] = value })
  return out
}

/** Centímetros, en los ejes de la pistola: la ventana, cuánto retrocede la perilla, y los agarres. */
const PIPE = {
  slot: [0, 6.9, -7.2], pull: 3.5, chamber: [0, 6.9, -11.6],
  hold: [0, 0, 0], shellTurn: 26, shellBy: [0, 0.6, 0.7], knobTurn: 10, knobBy: [0, 0.3, -3],
} as const
const PIPE_MARKERS: Markers = { sight_rear: [0, 8.55, 2.2], sight_front: [0, 8.5, -16.2], muzzle: [0, 6.9, -17.1] }

export async function buildPipePistol(from: Originals, arms: Arms, hip: Vector3): Promise<Homemade> {
  const io = await (await gltfIO()).read(from.pipePistol)
  // Espejada: la ventana queda a la izquierda, a la vista y del lado de la mano que carga.
  const toGun = new Matrix4().makeTranslation(...cm(0, 2, -5.3).toArray()).multiply(new Matrix4().makeScale(PIPE_SCALE, PIPE_SCALE, -PIPE_SCALE)).multiply(new Matrix4().makeTranslation(17.392, -25.593, -14.082))
  const pieces: Piece[] = []
  for (const node of io.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
    const geometry = geometryOf(primitive, toGun.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix())))
    if (primitive.getMaterial()?.getName() === 'Body') { pieces.push({ part: 'gun', geometry: onSheet(geometry, PIPE_SHEET.body) }); continue }
    const sheet = onSheet(geometry, PIPE_SHEET.rest)
    // La perilla con su varilla, y el resorte: los únicos que viven adentro del caño grueso y llegan atrás.
    const [knob, others] = split(sheet, (middle) => middle.y > 0.06 && middle.y < 0.0725 && middle.z > -0.08 && Math.abs(middle.x) < 0.002)
    const [trigger, still] = split(others, (middle) => middle.y > 0.005 && middle.y < 0.035 && middle.z < -0.045 && middle.z > -0.06)
    pieces.push({ part: 'bolt', geometry: knob }, { part: 'trigger', geometry: trigger }, { part: 'gun', geometry: still })
  }
  const pistol = await Donor.open(from.pistol, 'allanimations', 'pistol', [5, 14, -10], arms)
  const shotgun = await Donor.open(from.shotgun, 'allanims', 'sawnoff', [6, 12, -20], arms)
  const glove = new Glove(armsMesh(await Source.open(from.arms), arms), arms.rest)
  const slug = shotgun.geometry('slug1'), lo = new Vector3(9, 9, 9), hi = new Vector3(-9, -9, -9), p = new Vector3()
  for (let i = 0; i < slug.position.length; i += 3) { p.fromArray(slug.position, i); lo.min(p); hi.max(p) }
  const middle = lo.clone().add(hi).multiplyScalar(0.5)
  const thin = new Matrix4().makeScale(SHELL_SCALE.across, SHELL_SCALE.across, SHELL_SCALE.along).multiply(new Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z))
  const chamber = shift(...PIPE.chamber), slot = shift(...PIPE.slot)
  pieces.push({ part: 'round', geometry: mapGeometry(onSheet(slug, PIPE_SHEET.shell, uvBox(slug)), new Matrix4().makeTranslation(...chamber.position.toArray()).multiply(thin)) })
  const rests = new Map([['bolt', shift(0, 6.9, 5)], ['trigger', shift(0, 3.6, -4.8)], ['round', chamber]])
  const on = (...parts: string[]): Surface => new Surface(pieces.filter(({ part }) => parts.includes(part)))

  const right = glove.close(moveHand(pistol.hand('R', 0), shift(...PIPE.hold)), 'R', on('gun'), ['middle', 'ring', 'pink', 'thumb'], { sink: 0.003 })
  const support = pistol.hand('L', 0)
  const back = (hand: Hand, z: number): Hand => moveHand(hand, shift(0, 0, z))
  // El cartucho se sostiene como los de la escopeta; el autor lo lleva en el cuadro 76.
  const slugAt = shotgun.part('slug1', 76), carried = shotgun.hand('L', 76)
  const center = within(slugAt, pose(middle))
  /** La mano que lleva un cilindro acostado con el centro en `at`, girada `roll` alrededor de él. */
  const holding = (at: Pose, roll: number, by: Pose): Hand => {
    const spun = within(pose(at.position, turn(0, 0, roll)), pose(new Vector3(), slugAt.rotation.clone().invert()))
    return moveHand({ ...carried, wrist: within(spun, pose(carried.wrist.position.clone().sub(center.position), carried.wrist.rotation)) }, by)
  }
  const loose = holding(slot, PIPE.shellTurn, shift(...PIPE.shellBy))
  const round = pieces.filter(({ part }) => part === 'round').map(({ geometry }) => ({ geometry, matrix: new Matrix4().makeTranslation(...slot.position.clone().sub(chamber.position).toArray()) }))
  const pinch = glove.close(loose, 'L', new Surface(round), ['thumb', 'point', 'middle'], { sink: 0.0015, most: 1.7 })
  // La perilla se pellizca igual, desde atrás.
  const knobLoose = holding(shift(0, 6.9, 5.7), PIPE.knobTurn, shift(...PIPE.knobBy))
  const knob = glove.close(knobLoose, 'L', on('bolt'), ['thumb', 'point', 'middle'], { sink: 0.0015, most: 1.7 })
  // Al meterlo, el pulgar se apoya en el caño por afuera.
  const seated = glove.close(pinch, 'L', on('gun'), ['thumb'], { sink: 0.003 })
  const inHand = seenFrom(pinch.wrist, slot)

  const keep = pistol.gun(0), donorArms = pistol.arms(0)
  const moment = (gun: Pose, left: Hand, parts: Readonly<Partial<Record<'bolt' | 'round' | 'trigger', Pose>>> = {}, body: ReadonlyMap<string, Pose> = donorArms, finger = 0): Moment => {
    const world = new Map<string, Pose>(), shoot = pistol.hand('R', finger), calm = pistol.hand('R', 0)
    placeHand(moveHand(left, gun), 'L', glove.locals, world)
    placeHand(moveHand({ ...right, bones: new Map([...right.bones].map(([bone, one]) => [bone, bone.startsWith('R_point') ? one.clone().multiply(need(calm.bones, bone).clone().invert()).multiply(need(shoot.bones, bone)) : one])) }, gun), 'R', glove.locals, world)
    for (const side of ['L', 'R'] as const) reach(world, side, body, glove.locals)
    return { arms: world, gun, parts: new Map([...rests].map(([part, rest]) => [part, parts[part as 'bolt'] ?? rest])) }
  }
  const plain = (frame: number, extra = {}, finger = 0): Moment => moment(pistol.gun(frame), support, extra, pistol.arms(frame), finger)
  const idle = plain(0)

  // La recarga, en cuadros de 30 por segundo. El arma se acuesta hacia la derecha para mostrar la ventana.
  const gunKeys: readonly (readonly [frame: number, x: number, y: number, z: number, rx: number, ry: number, rz: number])[] = [
    [0, 0, 0, 0, 0, 0, 0], [8, -2, 3.6, -7, 5, 6, -14], [12, -2.4, 3.8, -9, 5, 7, -16], [17, -2.2, 3, -5.5, 9, 7, -16], [21, -2, 3.4, -2, 8, 7, -22],
    [31, -2.5, 4.2, 1, 8, 9, -36], [40, -2.5, 4.4, 1, 8, 10, -38], [44, -2.3, 3.8, 0.4, 6, 9, -36], [48, -2, 3.6, 0.4, 6, 7, -26], [51, -1.4, 2.8, 2, 8, 4, -14], [60, 0, 0, 0, 0, 0, 0],
  ]
  const track = (frame: number): Pose => {
    const [x, y, z, rx, ry, rz] = [1, 2, 3, 4, 5, 6].map((k) => curve(gunKeys.map(([f]) => f), gunKeys.map((row) => row[k] ?? 0), frame))
    const by = shift(x ?? 0, y ?? 0, z ?? 0)
    // Gira alrededor de la empuñadura, que es donde está la mano.
    return pose(keep.position.clone().add(by.position), turn(rx ?? 0, ry ?? 0, rz ?? 0).multiply(keep.rotation))
  }
  const pulled = (frame: number): number => curve([0, 12, 16.5, 49, 50.5, 60], [0, 0, PIPE.pull, PIPE.pull, 0, 0], frame)
  // Fuera de la vista, abajo a la izquierda: busca el cartucho en el cinto.
  const away = (hand: Hand, frame: number): Hand => ({ ...hand, wrist: seenFrom(track(frame), pose(new Vector3(-0.16, -0.44, -0.12), within(track(frame), hand.wrist).rotation)) })
  // Llega cruzada, con el cartucho a la vista, y se endereza al meterlo.
  const shown = (yaw: number, pitch: number, x: number, y: number, z: number): Hand =>
    moveHand(moveHand(pinch, pose(slot.position.clone().negate())), pose(slot.position.clone().add(cm(x, y, z)), turn(pitch, yaw, 0)))
  // Suelta la otra mano y ya va girando hacia la perilla.
  const aside = moveHand(support, shift(-6, -0.5, 3)), halfway: Hand = { ...aside, wrist: pose(aside.wrist.position, aside.wrist.rotation.clone().slerp(knobLoose.wrist.rotation, 0.4)) }
  const leftKeys: readonly (readonly [number, Hand])[] = [
    [0, support], [3, support], [6, halfway], [10, back(knobLoose, 3)], [11.5, knob], [12, knob], [14, back(knob, pulled(14))], [16.5, back(knob, PIPE.pull)], [18, back(knob, PIPE.pull)],
    [20.5, moveHand(knobLoose, shift(-3, 0, PIPE.pull + 4))], [24.5, away(knobLoose, 24.5)], [28.5, away(shown(-75, 25, 0, 0, 0), 28.5)], [34, shown(-75, 25, -9, 0, 1)], [37.5, shown(-50, 14, -4.5, 1.2, 1)], [40.5, moveHand(seated, shift(-2.4, 0.6, 0.4))], [42, seated], [44, seated],
    [45.5, moveHand(loose, shift(-1.5, 0.6, 0.6))], [58, support], [60, support],
  ]
  const left = (frame: number): Hand => curveHand(leftKeys.map(([f]) => f), leftKeys.map(([, hand]) => hand), frame)
  const roundAt = (frame: number): Pose => {
    if (frame >= 27 && frame <= 44) return within(left(frame).wrist, inHand)
    if (frame > 44) return between(slot, chamber, frame < 49 ? 0 : smooth((frame - 49) / 1.5))
    if (frame <= 12) return chamber
    if (frame <= 17) return between(chamber, slot, pulled(frame) / PIPE.pull)
    // La vaina que salta la pone el juego, y queda en el piso (`Cue.OPEN`): ésta se va abajo, a esperar a la mano.
    return seenFrom(track(frame), pose(new Vector3(-0.2, -0.45, -0.15), track(frame).rotation))
  }
  const reload = range(0, 60).map((frame) => moment(track(frame), left(frame), { bolt: within(shift(0, 0, pulled(frame)), need(rests, 'bolt')), round: roundAt(frame) }))
  const events = { bolt_back: 16, shells_out: 17, shells_in: 42, bolt_home: 50 }
  const kicked = (frame: number): Moment => plain(frame, { bolt: within(shift(0, 0, frame <= 1 ? 0 : 0.6 * Math.max(0, 1 - (frame - 2) / 4)), need(rests, 'bolt')), trigger: { ...need(rests, 'trigger'), rotation: turn(frame === 0 ? 0 : 14 * Math.max(0, 1 - frame / 6), 0, 0) } }, frame)
  const settle = settledOn(idle)
  return assemble(pieces, rests, idle, {
    idle: { moments: settle(range(233, 264).map((f) => plain(f)), 3, 3) },
    fire: { moments: settle(range(0, 11).map(kicked), 0, 3) },
    reload: { moments: reload, events }, reload_empty: { moments: reload, events },
    stow: { moments: settle(range(176, 187).map((f) => plain(f)), 3, 0) },
    draw: { moments: settle([...range(187, 193), ...range(1, 8).map(() => 193)].map((f) => plain(f)), 0, 9) },
  }, arms, hip, PIPE_MARKERS)
}

/** Los mapas del autor, en la hoja que usa cada una: los de la pistola vienen en dos materiales y el cartucho, de la escopeta. */
export async function saveHomemadeMaps(name: 'pipe_pistol' | 'smg', from: Originals, dir: string, as: string): Promise<void> {
  const io = await gltfIO(), images = async (path: string, material: string): Promise<Record<'color' | 'normal' | 'orm', Uint8Array>> => {
    const found = (await io.read(path)).getRoot().listMaterials().find((one) => one.getName() === material)
    const [color, normal, orm] = [found?.getBaseColorTexture()?.getImage(), found?.getNormalTexture()?.getImage(), found?.getMetallicRoughnessTexture()?.getImage()]
    if (!color || !normal || !orm) throw new Error(`${material} sin mapas`)
    return { color, normal, orm }
  }
  // Sin oclusión en el original: el rojo queda en blanco.
  const clean = (kind: string, image: Sharp): Sharp => kind === 'orm' ? image.removeAlpha().linear([0, 1, 1], [255, 0, 0]) : image.removeAlpha()
  if (name === 'smg') {
    const maps = await images(from.smg, 'SMG.001')
    // Donde estaba la chapa, madera de al lado, con el borde fundido.
    const hole = { left: 516, top: 868, width: 118, height: 146 }, soft = Buffer.from(`<svg width="${hole.width}" height="${hole.height}"><defs><filter id="f"><feGaussianBlur stdDeviation="7"/></filter></defs><rect x="14" y="14" width="${hole.width - 28}" height="${hole.height - 28}" fill="#fff" filter="url(#f)"/></svg>`)
    await Promise.all(Object.entries(maps).map(async ([kind, image]) => {
      const whole = await clean(kind, sharp(image).resize(2048, 2048)).png({ compressionLevel: 1 }).toBuffer()
      const wood = await sharp(whole).extract({ ...hole, left: 494, top: 1042 }).ensureAlpha().composite([{ input: soft, blend: 'dest-in' }]).png().toBuffer()
      await sharp(whole).composite([{ input: wood, left: hole.left, top: hole.top }]).removeAlpha().png({ compressionLevel: 3 }).toFile(join(dir, `${as}.${kind}.png`))
    }))
    return
  }
  const shotgun = await images(from.shotgun, 'sawnoff'), [body, rest] = [await images(from.pipePistol, 'Body'), await images(from.pipePistol, 'Rest')]
  const slug = (await io.read(from.shotgun)).getRoot().listNodes().find((node) => node.getName().startsWith('slug1_') && node.getMesh())?.getMesh()?.listPrimitives()[0]
  if (!slug) throw new Error('Sin cartucho')
  const [u0, v0, u1, v1] = uvBox(geometryOf(slug, new Matrix4())), side = 2048
  await Promise.all((['color', 'normal', 'orm'] as const).map(async (kind) => {
    const part = async (image: Uint8Array, [u, v, wide]: readonly [number, number, number], crop?: Region): Promise<OverlayOptions> => {
      const cut = crop ? sharp(await sharp(image).extract(crop).png().toBuffer()) : sharp(image)
      return { input: await clean(kind, cut.resize(wide * side, wide * side, { fit: 'fill' })).png({ compressionLevel: 1 }).toBuffer(), left: u * side, top: v * side }
    }
    const { width = 1, height = 1 } = await sharp(shotgun[kind]).metadata()
    const crop = { left: Math.floor(u0 * width), top: Math.floor(v0 * height), width: Math.ceil((u1 - u0) * width), height: Math.ceil((v1 - v0) * height) }
    await sharp({ create: { width: side, height: side, channels: 3, background: kind === 'normal' ? '#8080ff' : kind === 'orm' ? '#ffc000' : '#3a342e' } })
      .composite([await part(body[kind], PIPE_SHEET.body), await part(rest[kind], PIPE_SHEET.rest), await part(shotgun[kind], PIPE_SHEET.shell, crop)]).png({ compressionLevel: 3 }).toFile(join(dir, `${as}.${kind}.png`))
  }))
}

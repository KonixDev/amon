/**
 * El fusil de cerrojo: un Lee-Enfield de un autor (sin huesos) con las manos y el cerrojo que otro animó para un fusil distinto.
 * Se copia el movimiento y se corrige lo que cambia entre los dos: dónde están la perilla, el cargador y el guardamanos.
 * Dos espacios: el del fusil animado en reposo (`M5`, metros del autor, frente en `+Z`) y el del arma del juego (`gun`, metros,
 * frente en `-Z`, origen en la garganta de la culata). De uno a otro, el gatillo cae sobre el gatillo.
 */
import { join } from 'node:path'
import sharp from 'sharp'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { type Arms, type Bone, type Clip, FPS, type Marker, append, armsReader, bindOf, emptyMesh, rawOf, writeRigged } from './convert.ts'
import { ARM_BONES, type Frame, METERS, type Pose, type Skeleton, between, dressArms, gunToGame, need, pose, pointsToGame, relate, seenFrom, toGame, toLocals, within } from './rig.ts'
import { seating } from './limbs.ts'
import { type Geometry, type Source, geometryOf } from './source.ts'
import { steel, wood } from './finish.ts'
import { type Painter, wearDown } from './wear.ts'

const FINGER_BONES = { point: ['005', '006', '007'], middle: ['009', '010', '011'], ring: ['013', '014', '015'], pink: ['017', '018', '019'], thumb: ['020', '021', '022'] } as const
export const SNIPER_SKELETON: Skeleton = {
  along: [0, 1, 0],
  anchor: 'knuckles',
  names: Object.fromEntries((['L', 'R'] as const).flatMap((side) => [
    [`${side}_arm`, `UpArm_${side}`], [`${side}_elbow`, `Forearm_${side}`], [`${side}_wrist`, `Hand_${side}`], [`${side}_palm`, `Bone_${side}.012`],
    ...Object.entries(FINGER_BONES).flatMap(([finger, bones]) => bones.map((bone, i) => [`${side}_${finger}${i + 1}`, `Bone_${side}.${bone}`])),
  ])),
}

/** La mano del autor mide 1,37 de la nuestra. */
const HAND = 0.73
/** Metros por unidad del Lee-Enfield: 1,13 m de punta a punta. */
const METERS_PER_UNIT = 0.0753
/** Gatillo en cada modelo, y dónde queda en el arma del juego. */
const TRIGGER_M5 = new Vector3(0, 0.017, 0.198), TRIGGER_ENFIELD = new Vector3(0, 0.085, -3.09), TRIGGER = new Vector3(0, 0.042, -0.048)
const TURN = new Quaternion(0, 1, 0, 0)

/** Del Lee-Enfield al arma del juego, y del fusil animado en reposo al arma del juego. */
const fromEnfield = (at: Vector3): Vector3 => at.clone().sub(TRIGGER_ENFIELD).multiplyScalar(METERS_PER_UNIT).applyQuaternion(TURN).add(TRIGGER)
const fromSniper = (at: Vector3): Vector3 => at.clone().sub(TRIGGER_M5).multiplyScalar(HAND).applyQuaternion(TURN).add(TRIGGER)

const BOLT_AXIS = fromEnfield(new Vector3(0, 0.985, -2.6)), KNOB = fromEnfield(new Vector3(-0.66, 0.55, -3.42))
const KNOB_M5 = fromSniper(new Vector3(-0.0555, 0.0532, 0.158)), BOLT_AXIS_M5 = fromSniper(new Vector3(0, 0.076, 0.158))
const MAG = fromEnfield(new Vector3(0, 0.25, -1.9)), MAG_M5 = fromSniper(new Vector3(0, -0.032, 0.31))
/** Cuánto levanta y cuánto corre cada cerrojo. */
const LIFT_M5 = 40 / 57.2958, LIFT = 58 / 57.2958, PULL_M5 = 0.073, PULL = 0.092

/** Lo que le falta a la mano del fusil automático para abrazar esta madera, en metros y en los ejes del arma. */
const FORE = new Vector3(0, 0.010, 0.010)

/** Dónde queda el arma en la cadera, desde el ojo: lo mismo que `hip` en `blood/entities/fp_bolt_rifle.blood`. De ahí salen los brazos. */
const HIP = new Vector3(0.115, -0.165, -0.30)
/** Cuánto está la mano en otra cosa: `[empieza, llega, suelta, vuelve]` en segundos del original, las veces que haga falta. */
type Visits = ReadonlyArray<readonly [number, number, number, number]>
const smooth = (x: number): number => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k) }
const visiting = (visits: Visits, t: number): number => Math.max(0, ...visits.map(([a, b, c, d]) => Math.min(smooth((t - a) / (b - a)), 1 - smooth((t - c) / (d - c)))))

interface Take {
  clip: string
  /** Segundos en el juego → segundos del original. */
  time: ReadonlyArray<readonly [number, number]>
  bolt?: Visits
  mag?: Visits
  /** La derecha no suelta la garganta. */
  gripped?: boolean
  events?: Readonly<Record<string, number>>
  /** Cuánto se aparta el conjunto entero, de 0 (en su lugar) a 1 (fuera del cuadro). */
  away?: (part: number) => number
}
const at = (rows: ReadonlyArray<readonly [number, number]>, t: number): number => {
  for (let i = 1; i < rows.length; i++) {
    const [from, a] = rows[i - 1] ?? [0, 0], [to, b] = rows[i] ?? [0, 0]
    if (t <= to) return a + (b - a) * (t - from) / (to - from)
  }
  return rows.at(-1)?.[1] ?? 0
}
const IDLE = 'Rig|SRifle_Idle', SHOT = 'Rig|SRifle_Shot_nosight', RELOAD = 'Rig|SRifle_Reload', FULL = 'Rig|SRifle_Reload_Full'
export const TAKES: Readonly<Record<string, Take>> = {
  idle: { clip: IDLE, time: [[0, 0], [3, 3]] },
  // El servidor deja tirar cada 1,5 s: el cerrojo termina antes.
  fire: { clip: SHOT, time: [[0, 0], [0.2, 0.2], [1.4, 1.6]], bolt: [[0.1, 0.32, 1.1, 1.38]], events: { bolt_back: 0.66, bolt_home: 1.0 } },
  fire_last: { clip: SHOT, time: [[0, 0], [0.5, 0.5]], gripped: true },
  reload: { clip: RELOAD, time: [[0, 0], [1.3, 1.3], [1.45, 1.86], [2.6, 3.0]], mag: [[0.05, 0.4, 2.45, 2.8]], events: { mag_out: 0.75, mag_in: 2.3 } },
  reload_empty: {
    clip: FULL, time: [[0, 0], [2.2, 2.2], [2.4, 2.75], [4.3, 4.65]], bolt: [[0.14, 0.36, 0.86, 1.04], [3.74, 3.88, 4.16, 4.5]], mag: [[1.05, 1.32, 3.4, 3.72]],
    events: { bolt_back: 0.78, mag_out: 1.68, mag_in: 3.2, bolt_home: 4.05 },
  },
  stow: { clip: IDLE, time: [[0, 0], [0.3, 0]], away: (part) => part * part },
  draw: { clip: IDLE, time: [[0, 0], [0.8, 0]], away: (part) => (1 - part) ** 3 },
}
/** Afuera del cuadro: baja, se acerca y apunta para el piso. */
const AWAY = pose(new Vector3(0.05, -0.42, 0.10), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.9))

export interface Built { bones: Bone[]; clips: Clip[]; markers: Marker[] }

const ORDER = ['gun', 'bolt', 'mag', 'round'] as const
type Part = typeof ORDER[number]
const PARENTS = new Map<string, string | null>([['gun', null], ['bolt', 'gun'], ['mag', 'gun'], ['round', 'mag']])
const BIND = new Map<Part, Pose>([['gun', pose()], ['bolt', pose(BOLT_AXIS)], ['mag', pose(MAG)], ['round', pose(fromEnfield(new Vector3(0, 0.9, -1.9)))]])

/** Dónde está todo en cada cuadro de cada toma. */
export function animateEnfield(sniper: Source, rifle: Source, arms: Arms): Built {
  const frame: Frame = { eye: new Vector3(), meters: 0.01 * HAND }
  const rest = sniper.bindPose('Hand_L'), turns = relate(bindOf(sniper, SNIPER_SKELETON), arms.rest, SNIPER_SKELETON)
  const undo = (bone: string): Matrix4 => need(rest, bone).clone().invert()
  const names = ARM_BONES.map(([name]) => [name, sniper.node(SNIPER_SKELETON.names?.[name] ?? name)] as const)
  const body = sniper.node('Body'), bolt = sniper.node('Bolt'), mag = sniper.node('Mag')
  // El arma del juego puesta en el fusil animado en reposo.
  const inSniper = new Matrix4().compose(TRIGGER.clone().applyQuaternion(TURN).multiplyScalar(-1 / HAND).add(TRIGGER_M5), TURN, new Vector3(1 / HAND, 1 / HAND, 1 / HAND))
  const toEye = pointsToGame(frame)

  const seat = seating(arms)
  // El fusil animado tenía una empuñadura adelante. La izquierda que abraza un guardamanos es la del fusil automático.
  const holdFore = ((): Map<string, Pose> => {
    const own: Frame = { eye: new Vector3(), meters: METERS }
    const gun = gunToGame(rifle.world(rifle.node('ak'), rifle.clip('allanims'), 0), own)
    return new Map([...armsReader(rifle, arms, own, 'allanims')(0)].filter(([name]) => name.startsWith('L_')).map(([name, one]) => {
      const seen = seenFrom(gun, one)
      return [name, pose(seen.position.add(FORE), seen.rotation)]
    }))
  })()
  const same = new Map(ARM_BONES.map(([name]) => [name, new Quaternion()]))

  const moment = (take: Take, t: number, part: number): Map<string, Pose> => {
    const clip = sniper.clip(take.clip)
    const moved = sniper.world(body, clip, t).multiply(undo('Body'))
    const position = new Vector3(), rotation = new Quaternion()
    toEye.clone().multiply(moved).multiply(inSniper).decompose(position, rotation, new Vector3())
    const gun = pose(position, rotation)

    // El cerrojo del autor: cuánto levantó y cuánto corrió.
    const inBody = moved.clone().invert()
    const now = inBody.clone().multiply(sniper.world(bolt, clip, t)).multiply(undo('Bolt'))
    const spun = new Quaternion()
    now.decompose(new Vector3(), spun, new Vector3())
    const lifted = Math.min(1, Math.max(0, -2 * Math.atan2(spun.z, spun.w) / LIFT_M5))
    const pulled = Math.min(1, Math.max(0, -new Vector3(0, 0.076, 0.158).applyMatrix4(now).sub(new Vector3(0, 0.076, 0.158)).z / PULL_M5))
    const around = (axis: Vector3, knob: Vector3, angle: number, back: number): Vector3 => knob.clone().sub(axis).applyAxisAngle(new Vector3(0, 0, 1), angle).add(axis).add(new Vector3(0, 0, back))
    const knob = around(BOLT_AXIS, KNOB, lifted * LIFT, pulled * PULL), knobThere = around(BOLT_AXIS_M5, KNOB_M5, lifted * LIFT_M5, pulled * PULL_M5 * HAND)

    // El cargador: el mismo camino, desde donde va en este fusil.
    const magNow = inBody.clone().multiply(sniper.world(mag, clip, t)).multiply(undo('Mag'))
    const magAt = new Vector3(0, -0.032, 0.31), magTurn = new Quaternion()
    magNow.decompose(new Vector3(), magTurn, new Vector3())
    const gone = magAt.clone().applyMatrix4(magNow).sub(magAt).multiplyScalar(HAND).applyQuaternion(TURN)
    const magPose = pose(MAG.clone().add(gone), TURN.clone().multiply(magTurn).multiply(TURN.clone().invert()))

    const onBolt = visiting(take.bolt ?? [], t), onMag = visiting(take.mag ?? [], t)
    const right = knob.clone().sub(knobThere).multiplyScalar(onBolt)
    const left = MAG.clone().sub(MAG_M5)
    const holding = sniper.clip(IDLE)
    const gunIdle = (() => {
      const p = new Vector3(), q = new Quaternion()
      toEye.clone().multiply(sniper.world(body, holding, 0).multiply(undo('Body'))).multiply(inSniper).decompose(p, q, new Vector3())
      return pose(p, q)
    })()
    const source = new Map(names.map(([name, node]): [string, Pose] => {
      const isRight = name.startsWith('R_')
      const kept = isRight && take.gripped === true
      const seen = seenFrom(kept ? gunIdle : gun, toGame(sniper.world(node, kept ? holding : clip, kept ? 0 : t), frame))
      return [name, within(gun, pose(seen.position.add(isRight ? right : left), seen.rotation))]
    }))
    const own = dressArms(source, arms.rest, turns, SNIPER_SKELETON)
    for (const [name, one] of holdFore) own.set(name, between(within(gun, one), need(own, name), onMag))
    const world = dressArms(own, arms.rest, same)
    world.set('gun', gun)
    seat(world, gunIdle, HIP)
    const gunNow = need(world, 'gun')
    const roundIn = pose(need(BIND, 'round').position.clone().sub(MAG))
    world.set('bolt', within(gunNow, pose(BOLT_AXIS.clone().add(new Vector3(0, 0, pulled * PULL)), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), lifted * LIFT))))
    world.set('mag', within(gunNow, magPose))
    world.set('round', within(within(gunNow, magPose), roundIn))
    const off = take.away?.(part) ?? 0
    if (off > 0) {
      const about = gunNow.position
      const turn = new Quaternion().slerp(AWAY.rotation, off), shift = AWAY.position.clone().multiplyScalar(off)
      for (const [name, one] of world) world.set(name, pose(one.position.clone().sub(about).applyQuaternion(turn).add(about).add(shift), turn.clone().multiply(one.rotation)))
    }
    return toLocals(world, new Map<string, string | null>([...ARM_BONES, ...PARENTS]))
  }

  const all = [...ARM_BONES.map(([name]) => name), ...ORDER]
  const idleTake = need(new Map(Object.entries(TAKES)), 'idle'), still = moment(idleTake, 0, 0)
  const clips = Object.entries(TAKES).map(([name, take]): Clip => {
    const seconds = take.time.at(-1)?.[0] ?? 0, last = Math.round(seconds * FPS)
    const frames = Array.from({ length: last + 1 }, (_, i) => moment(take, at(take.time, i * seconds / last), i / last))
    // El principio ya es el reposo. Al final faltan unos milímetros.
    if (!take.away) for (let i = 0; i < 3; i++) {
      const here = frames[last - i]
      if (here) for (const [bone, one] of here) here.set(bone, between(one, need(still, bone), 1 - i / 3))
    }
    const back = (t: number): number => { // del original al juego
      for (let s = 0; s <= seconds; s += 0.005) if (at(take.time, s) >= t) return s
      return seconds
    }
    return {
      name, seconds, frames: new Map(all.map((bone) => [bone, frames.map((one) => need(one, bone))])),
      events: Object.fromEntries(Object.entries(take.events ?? {}).map(([event, t]) => [event, Math.round(back(t) * 1000) / 1000])),
    }
  })
  const bones: Bone[] = [
    ...arms.bones.map((bone) => ({ ...bone, local: need(still, bone.name) })),
    ...ORDER.map((part) => ({ name: part, parent: PARENTS.get(part) ?? null, bind: need(BIND, part), local: need(still, part) })),
  ]
  const marker = (name: string, x: number, y: number, z: number): Marker => ({ name, parent: 'gun', at: fromEnfield(new Vector3(x, y, z)) })
  return { bones, clips, markers: [{ name: 'knob', parent: 'bolt', at: KNOB.clone().sub(BOLT_AXIS) }, marker('sight_rear', 0, 1.495, 0.97), marker('sight_front', 0, 1.443, 6.5), marker('muzzle', 0, 0.98, 6.92)] }
}

/** Los mapas de los cinco materiales, en uno solo de 2048: de dónde a dónde va cada uno. */
const ATLAS = { Metal: [0, 0, 1024], Wood: [1024, 0, 1024], Mechanic: [0, 1024, 1024], Magazine: [1024, 1024, 512], Ammo: [1536, 1024, 512] } as const
type Sheet = keyof typeof ATLAS
const isSheet = (name: string): name is Sheet => name in ATLAS
const ATLAS_SIZE = 2048

export async function enfieldMaps(enfield: Source, dir: string): Promise<void> {
  for (const kind of ['color', 'normal', 'orm'] as const) {
    const pieces = await Promise.all(enfield.doc.getRoot().listMaterials().flatMap((material) => {
      const name = material.getName()
      if (!isSheet(name)) return []
      const texture = kind === 'color' ? material.getBaseColorTexture() : kind === 'normal' ? material.getNormalTexture() : material.getMetallicRoughnessTexture()
      const image = texture?.getImage()
      if (!image) throw new Error(`${name} sin ${kind}`)
      const [left, top, size] = ATLAS[name]
      return [sharp(image).removeAlpha().resize(size, size).png({ compressionLevel: 1 }).toBuffer().then((input) => ({ input, left, top }))]
    }))
    const background = kind === 'normal' ? { r: 128, g: 128, b: 255 } : { r: 60, g: 60, b: 60 }
    await sharp({ create: { width: ATLAS_SIZE, height: ATLAS_SIZE, channels: 3, background } }).composite(pieces).png({ compressionLevel: 3 }).toFile(join(dir, `gun.${kind}.png`))
  }
}

/** Qué hueso mueve cada malla. La bala que flota en el original va arriba del cargador. */
const OWNER: Readonly<Record<Sheet, Part>> = { Metal: 'gun', Wood: 'gun', Mechanic: 'bolt', Magazine: 'mag', Ammo: 'round' }

export function enfieldMesh(enfield: Source): ReturnType<typeof emptyMesh> {
  const mesh = emptyMesh()
  const move = new Matrix4().compose(TRIGGER.clone().sub(TRIGGER_ENFIELD.clone().multiplyScalar(METERS_PER_UNIT).applyQuaternion(TURN)), TURN, new Vector3(METERS_PER_UNIT, METERS_PER_UNIT, METERS_PER_UNIT))
  for (const node of enfield.doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
    const sheet = primitive.getMaterial()?.getName() ?? ''
    if (!isSheet(sheet)) continue
    const own = move.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix()))
    if (sheet === 'Ammo') own.premultiply(new Matrix4().makeTranslation(...fromEnfield(new Vector3(0, 0.90, -1.9)).sub(fromEnfield(new Vector3(0, 1.79, -1.57))).toArray()))
    const piece: Geometry = geometryOf(primitive, own)
    const [left, top, size] = ATLAS[sheet]
    for (let i = 0; i < piece.uv.length; i += 2) {
      piece.uv[i] = (left + (piece.uv[i] ?? 0) * size) / ATLAS_SIZE
      piece.uv[i + 1] = (top + (piece.uv[i + 1] ?? 0) * size) / ATLAS_SIZE
    }
    append(mesh, piece, ARM_BONES.length + ORDER.indexOf(OWNER[sheet]))
  }
  return mesh
}

const PAINT: Partial<Record<Sheet, Painter>> = { Metal: steel(0.05), Mechanic: steel(0.75), Magazine: steel(0), Wood: wood }
const painterAt = (u: number, v: number): Painter | null => {
  for (const [name, [left, top, size]] of Object.entries(ATLAS)) {
    if (isSheet(name) && u * ATLAS_SIZE >= left && u * ATLAS_SIZE < left + size && v * ATLAS_SIZE >= top && v * ATLAS_SIZE < top + size) return PAINT[name] ?? null
  }
  return null
}

/** Escribe el `.glb` sin comprimir y sus mapas; `packModel` hace el resto. */
export async function writeEnfield(enfield: Source, sniper: Source, rifle: Source, arms: Arms): Promise<string> {
  const raw = rawOf('bolt_rifle')
  const mesh = enfieldMesh(enfield)
  await enfieldMaps(enfield, raw)
  await wearDown(mesh, raw, painterAt)
  const { bones, clips, markers } = animateEnfield(sniper, rifle, arms)
  const file = join(raw, 'bolt_rifle.glb')
  await writeRigged(file, 'gun', mesh, bones, clips, markers)
  return file
}

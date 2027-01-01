/**
 * Arco y flecha de la primera persona: el mismo modelo del mundo (`tools/assets/blender/gear.py`), con esqueleto para doblar las
 * palas y la cuerda, los brazos comunes (`arms.glb`) y los clips que maneja `first_person.blood`.
 *
 *   bun tools/assets/src/build.ts firstbow
 *
 * La malla del arco y la flecha salen de `bow.glb` y `arrow.glb` recién armados por Blender; las texturas de sus materiales se
 * juntan en una sola lámina (`gun`). La cuerda se arma acá: dos mitades que se juntan donde va la flecha. En los ejes del arco el
 * origen es la empuñadura, el frente `-Z` y arriba `+Y`; la cuerda queda siempre en el plano `X = 0` y la flecha pasa pegada al
 * costado derecho de la madera. El largo de la cuerda no cambia: al tensar, son las palas las que se doblan lo que haga falta.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { type Primitive } from '@gltf-transform/core'
import sharp from 'sharp'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { ARM_BONES, type Pose, type Rest, between, need, pose, restLocals, seenFrom, toLocals, within } from './rig.ts'
import { type Bone, type Clip, type Marker, type Skinned, emptyMesh, writeRigged } from './convert.ts'
import { type Hand, placeHand } from './grip.ts'
import { type HoldSpec, type Shape, facing, shaped } from './holds.ts'
import { Solver, armsRest } from './solve.ts'
import { Source } from './source.ts'
import { gltfIO, packModel } from '../glb.ts'
import { rawDir } from '../blender.ts'
import { ASSETS_DIR } from '../paths.ts'
import { MATERIALS, buildArchery, prepareMaterials } from '../gear.ts'

const FPS = 30
/** La empuñadura en la cadera, desde el ojo: el mismo `hip` de `fp_bow.blood`. */
const GUN = new Vector3(-0.13, -0.15, -0.58)
/** Cuánto se vuelca para la izquierda (radianes): la pala de arriba se aparta del centro y la flecha descansa sobre la madera. */
const CANT = 0.36
/** De la empuñadura a la cuerda, encordado y sin tensar, y cuánto retrocede al tensar. */
export const BRACE = 0.16
export const PULL = 0.25
/** A qué alto de la cuerda va la flecha, y por dónde pasa al costado de la empuñadura. */
const NOCK_UP = 0.062
const REST = new Vector3(0.0325, NOCK_UP + 0.004, 0)
/** La línea de mira, desde la cola de la flecha a tensión plena: por arriba de la mano, y la punta queda justo abajo del centro. */
const SIGHT = new Vector3(-0.004, 0.088, 0)
/** Lo que sube la flecha tensada hacia la línea de mira (radianes). */
const RISE = 0.03

const X = new Vector3(1, 0, 0)
const Z = new Vector3(0, 0, 1)
const AHEAD = new Vector3(0, 0, -1)

interface Geo {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  index: Uint32Array
}

interface RawPart { material: string; geo: Geo }

function readPart(primitive: Primitive, material: string): RawPart {
  const P = primitive.getAttribute('POSITION'), N = primitive.getAttribute('NORMAL'), T = primitive.getAttribute('TEXCOORD_0'), I = primitive.getIndices()
  if (!P || !N || !T || !I) throw new Error(`Al modelo le falta geometría en ${material}`)
  return {
    material,
    geo: {
      positions: new Float32Array(P.getArray() as Float32Array),
      normals: new Float32Array(N.getArray() as Float32Array),
      uvs: new Float32Array(T.getArray() as Float32Array),
      index: new Uint32Array(I.getArray() as Uint32Array),
    },
  }
}

async function readParts(path: string): Promise<RawPart[]> {
  const doc = await (await gltfIO()).read(path)
  const node = doc.getRoot().listNodes().find((one) => one.getMesh())
  const mesh = node?.getMesh()
  if (!mesh) throw new Error(`Sin malla: ${path}`)
  return mesh.listPrimitives().map((primitive) => readPart(primitive, primitive.getMaterial()?.getName() ?? ''))
}

/** Los mapas de cada material, todos juntos en una lámina. `v` crece hacia abajo, como las uv de glTF. */
const REGIONS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  wood: [0, 0, 0.5, 0.5],
  hide: [0.5, 0, 1, 0.5],
  string: [0, 0.5, 0.25, 1],
  flint: [0.25, 0.5, 0.5, 0.75],
  feather: [0.5, 0.5, 1, 1],
}

const atlasUv = (material: string, u: number, v: number): [number, number] => {
  const region = REGIONS[material] ?? REGIONS.wood!
  // Ida y vuelta, no de un salto: el triángulo que cruza el borde aplastaría la lámina entera en una franja.
  const fold = (n: number): number => { const k = ((n % 2) + 2) % 2; return k > 1 ? 2 - k : k }
  const fu = fold(u), fv = fold(v)
  return [region[0] + fu * (region[2] - region[0]), region[1] + fv * (region[3] - region[1])]
}

async function sourceMap(dir: string, name: string, kind: 'color' | 'normal' | 'orm'): Promise<string> {
  const candidates = kind === 'color'
    ? [`${name}.color.png`, `${name}.color.jpg`]
    : kind === 'normal' ? [`${name}.normal.png`, `${name}.normal.jpg`] : [`${name}.orm.png`, `${name}.orm.jpg`]
  for (const file of candidates) {
    const path = join(dir, file)
    if (existsSync(path)) return path
  }
  throw new Error(`Falta el mapa ${kind} de ${name} en ${dir}`)
}

/** Junta una lámina 1024 con un trozo de cada material en su sitio; las uv de la malla se mueven a esa región. */
async function composeAtlas(raw: string): Promise<void> {
  const source = raw
  for (const kind of ['color', 'normal', 'orm'] as const) {
    const base = kind === 'normal' ? { r: 128, g: 128, b: 255, alpha: 1 } : { r: 0, g: 0, b: 0, alpha: 1 }
    const layers: { input: Buffer; left: number; top: number }[] = []
    for (const [material, [x0, y0, x1, y1]] of Object.entries(REGIONS)) {
      const path = await sourceMap(source, material, kind)
      const width = Math.round((x1 - x0) * 1024), height = Math.round((y1 - y0) * 1024)
      const image = await sharp(path).resize(width, height, { fit: 'fill' }).png().toBuffer()
      layers.push({ input: image, left: Math.round(x0 * 1024), top: Math.round(y0 * 1024) })
    }
    await sharp({ create: { width: 1024, height: 1024, channels: 4, background: base } })
      .composite(layers).png({ compressionLevel: 3 }).toFile(join(source, `gun.${kind}.png`))
  }
}

// ——— La cuerda y las palas ———

/** Cuánto de la pala acompaña el giro a esa altura: nada en la empuñadura, todo desde la mitad. */
const limbShare = (y: number): number => Math.max(0, Math.min(1, (Math.abs(y) - 0.11) / 0.14))

/** Dónde quedan las puntas y la flecha con el arco encordado, y los dos largos de cuerda. */
interface Strung { top: Vector3; bottom: Vector3; nock: Vector3; above: number; below: number; bend: number }

/** El modelo viene casi sin encordar, con la cuerda metida en las palas: se lo dobla hasta que pasa a `BRACE` de la empuñadura. */
function string(parts: readonly RawPart[]): Strung {
  const part = parts.find((one) => one.material === 'string')
  if (!part) throw new Error('El arco no trae cuerda')
  const points = Array.from({ length: part.geo.positions.length / 3 }, (_, i) => new Vector3().fromArray(part.geo.positions, i * 3)).filter((p) => Math.abs(p.x) < 0.006 && p.z > 0.02)
  const high = Math.max(...points.map((p) => p.y)), low = Math.min(...points.map((p) => p.y))
  const middle = (at: number): Vector3 => { const near = points.filter((p) => Math.abs(p.y - at) < 0.004); return near.reduce((a, p) => a.add(p), new Vector3()).divideScalar(near.length).setX(0) }
  const top = middle(high), bottom = middle(low)
  let bend = 0
  for (let step = 0.1; step > 1e-5; step /= 2) while (turnedLimb(top, bend + step).z + turnedLimb(bottom, bend + step).z < BRACE * 2) bend += step
  const up = turnedLimb(top, bend), down = turnedLimb(bottom, bend)
  const nock = down.clone().lerp(up, (NOCK_UP - down.y) / (up.y - down.y))
  return { top: up, bottom: down, nock, above: up.distanceTo(nock), below: down.distanceTo(nock), bend }
}
/** Un punto de una pala, girada `angle` hacia el arquero alrededor de la empuñadura. */
const turnedLimb = (p: Vector3, angle: number): Vector3 => p.clone().applyAxisAngle(X, p.y > 0 ? angle : -angle)

/** Cuánto se dobla una pala para que su punta quede a `length` de la flecha: es un cruce de dos círculos. `world_arms.blood` hace la misma cuenta. */
export function flexOf(tip: Vector3, nock: Vector3, length: number): number {
  const reach = Math.hypot(tip.y, tip.z), far = Math.hypot(nock.y, nock.z), side = Math.sign(tip.y)
  const toTip = Math.atan2(tip.z, side * tip.y), toNock = Math.atan2(nock.z, side * nock.y)
  const open = Math.acos(Math.max(-1, Math.min(1, (reach * reach + far * far - length * length) / (2 * reach * far))))
  return toNock - open - toTip
}

/** Dónde está cada pieza, en los ejes del arco, con la cuerda corrida `back` metros y la flecha en `arrow`. */
function bowParts(strung: Strung, back: number): Map<string, Pose> {
  const nock = strung.nock.clone().add(new Vector3(0, 0, back)), out = new Map<string, Pose>()
  for (const [end, tip, length] of [['up', strung.top, strung.above], ['down', strung.bottom, strung.below]] as const) {
    const flex = flexOf(tip, nock, length), limb = new Quaternion().setFromAxisAngle(X, end === 'up' ? flex : -flex)
    const from = tip.clone().applyQuaternion(limb)
    const turn = new Quaternion().setFromUnitVectors(strung.nock.clone().sub(tip).normalize(), nock.clone().sub(from).normalize())
    out.set(`limb_${end}`, pose(new Vector3(), limb))
    out.set(`string_${end}`, pose(from.sub(tip.clone().applyQuaternion(turn)), turn))
  }
  return out
}
/** La flecha puesta: la cola en la cuerda y el asta apoyada en `REST`. */
function nocked(strung: Strung, back: number): Pose {
  const at = strung.nock.clone().add(new Vector3(0, 0, back))
  return pose(at, new Quaternion().setFromUnitVectors(AHEAD, REST.clone().sub(at).normalize()))
}

/** El arco en la cadera: volcado, y girado para que la flecha, a tensión plena, apunte adelante. */
function stillOf(strung: Strung): Pose {
  const cant = new Quaternion().setFromAxisAngle(Z, CANT), flight = AHEAD.clone().applyQuaternion(nocked(strung, PULL).rotation).applyQuaternion(cant)
  return pose(GUN.clone(), new Quaternion().setFromUnitVectors(flight, new Vector3(0, Math.sin(RISE), -Math.cos(RISE))).multiply(cant))
}

// ——— Las manos ———

/** La izquierda empuja la empuñadura con la palma y la rodea. Se dice como derecha, en el espejo (`HandSpec.left`). */
const GRIP: HoldSpec = { model: 'weapons/bow', left: true, from: 'fist', palm: facing([0.016, -0.012, 0.0], [0.34, -0.30, 0.88], [0.1, 0.95, 0.25]) }
/** Tres dedos en gancho sobre la cuerda, el índice arriba de la flecha; el meñique y el pulgar, recogidos. */
const HOOK: Shape = [[0.35, 0.55, 0.5], [0.42, 1.25, 0.62, 0.03], [0.48, 1.25, 0.66], [0.5, 1.25, 0.66], [0.9, 1.3, 0.8]]
const LOOSE: Shape = [[0.1, 0.25, 0.2], [0.18, 0.4, 0.25, 0.03], [0.25, 0.5, 0.3], [0.32, 0.55, 0.32], [0.4, 0.55, 0.32]]
/** Recién soltada: los dedos se abren de golpe. */
const OPEN: Shape = [[0.1, 0.25, 0.2], [0.05, 0.35, 0.2, 0.04], [0.08, 0.4, 0.22], [0.12, 0.42, 0.25], [0.5, 0.9, 0.5]]
/** El antebrazo derecho, desde la muñeca y en los ejes del ojo: sin tensar entra por el costado y no tapa la otra mano; tensado, sigue la flecha. */
const FOREARM = { rest: new Vector3(0.62, -0.46, 0.64), full: new Vector3(0.36, -0.44, 0.82) } as const
/** Cuánto de la torcida entre la flecha y el antebrazo se lleva la muñeca; el resto lo ponen los dedos. */
const WRIST = 0.72
/** Qué punto de los dedos engancha la cuerda: hacia la palma desde la última articulación, y cuánto más abajo que la flecha. */
const CREASE = { inward: 0.009, below: 0.012 } as const

interface Hands { left: Hand; /** En la cuerda, sin tensar y a tensión plena. */ hooked: Hand; drawn: Hand; loose: Hand; open: Hand }

const flipped = ({ x, y, z, w }: Quaternion): Quaternion => new Quaternion(x, -y, -z, w)
/** Una mano resuelta como derecha, del otro lado. */
const asLeft = (hand: Hand): Hand => ({
  wrist: pose(new Vector3(-hand.wrist.position.x, hand.wrist.position.y, hand.wrist.position.z), flipped(hand.wrist.rotation)),
  bones: new Map([...hand.bones].map(([bone, turn]) => [`L${bone.slice(1)}`, flipped(turn)])),
})

/** Las manos en los ejes de lo que agarran: la izquierda, del arco; la derecha, de la flecha (`arrow` = cómo está girada). */
async function handsOf(rest: Rest, arrow: { rest: Quaternion; full: Quaternion }): Promise<Hands> {
  const solver = await Solver.make(), [held] = (await solver.solve(GRIP)).hands
  if (!held) throw new Error('La mano no encuentra la empuñadura')
  const hooking = (when: 'rest' | 'full', shape: Shape): Hand => {
    const back = new Vector3(0, 0, 1).lerp(FOREARM[when].clone().normalize().applyQuaternion(arrow[when].clone().invert()), WRIST).normalize()
    const up = new Vector3(0, 1, 0).addScaledVector(back, -back.y).normalize()
    const palm = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(up.clone().cross(back), up, back))
    const wrist = palm.multiply(solver.inWrist.rotation.clone().invert()), bones = shaped(rest, shape), world = new Map<string, Pose>()
    placeHand({ wrist: pose(new Vector3(), wrist), bones: shaped(rest, HOOK) }, 'R', solver.grasper.locals, world)
    // La cuerda pasa por el pliegue de la última articulación; la flecha, entre el índice y el medio.
    const at = (bone: string): Vector3 => need(world, `R_${bone}`).position
    const crease = at('point3').clone().add(at('middle3')).add(at('ring3')).divideScalar(3)
    crease.addScaledVector(at('wrist').clone().lerp(at('middle1'), 0.75).sub(at('middle2')).normalize(), CREASE.inward)
    return { wrist: pose(crease.negate().add(new Vector3(0, -CREASE.below, 0)), wrist), bones }
  }
  return { left: asLeft(held), hooked: hooking('rest', HOOK), drawn: hooking('full', HOOK), loose: hooking('rest', LOOSE), open: hooking('full', OPEN) }
}

// ——— Un cuadro ———

const SHOULDERS = { L: new Vector3(-0.19, -0.31, 0.02), R: new Vector3(0.24, -0.42, 0.10) } as const
/** Hacia dónde cae el codo izquierdo. */
const POLE = new Vector3(-0.55, -1, 0.1)

/** El brazo que trae la muñeca a donde está. Con `sleeve`, el antebrazo sale de ella para ese lado y el hombro queda donde caiga; sin él, el
 * codo va hacia `POLE` y, si no llega, se adelanta el hombro. Los hombros no se ven. */
function bendArm(world: Map<string, Pose>, side: 'L' | 'R', donor: ReadonlyMap<string, Pose>, locals: ReadonlyMap<string, Pose>, shoulder: Vector3, sleeve?: Vector3): void {
  const wrist = need(world, `${side}_wrist`), old = (bone: string): Pose => need(donor, `${side}_${bone}`)
  const upper = need(locals, `${side}_elbow`).position.length(), lower = need(locals, `${side}_wrist`).position.length()
  const from = shoulder.clone(), elbow = wrist.position.clone()
  if (sleeve) {
    elbow.addScaledVector(sleeve, lower / sleeve.length())
    from.copy(elbow).add(shoulder.clone().sub(elbow).setLength(upper))
  } else {
    const line = wrist.position.clone().sub(from), most = (upper + lower) * 0.985
    if (line.length() > most) { from.add(line.clone().setLength(line.length() - most)); line.setLength(most) }
    const far = Math.max(line.length(), Math.abs(upper - lower) + 1e-3), axis = line.clone().normalize(), out = POLE.clone().addScaledVector(axis, -POLE.dot(axis)).normalize()
    const along = (upper * upper - lower * lower + far * far) / (2 * far)
    elbow.copy(from).addScaledVector(axis, along).addScaledVector(out, Math.sqrt(Math.max(0, upper * upper - along * along)))
  }
  const aimed = (turn: Quaternion, was: Vector3, to: Vector3): Quaternion => new Quaternion().setFromUnitVectors(was.clone().normalize(), to.clone().normalize()).multiply(turn)
  const forearm = wrist.position.clone().sub(elbow), dir = forearm.clone().normalize()
  const straight = aimed(old('elbow').rotation, old('wrist').position.clone().sub(old('elbow').position), forearm)
  // El antebrazo acompaña casi todo el giro de la muñeca: sin esto la manga se retuerce como un caramelo.
  const carried = straight.clone().multiply(old('elbow').rotation.clone().invert()).multiply(old('wrist').rotation)
  const extra = wrist.rotation.clone().multiply(carried.invert()), twist = 2 * Math.atan2(new Vector3(extra.x, extra.y, extra.z).dot(dir), extra.w)
  world.set(`${side}_arm`, pose(from, aimed(old('arm').rotation, old('elbow').position.clone().sub(old('arm').position), elbow.clone().sub(from))))
  world.set(`${side}_elbow`, pose(elbow, new Quaternion().setFromAxisAngle(dir, Math.atan2(Math.sin(twist), Math.cos(twist)) * 0.8).multiply(straight)))
}

/** Un momento: el arco, cuánto está corrida la cuerda, la flecha con la mano que la lleva, y cómo van sus dedos. */
interface Moment {
  gun: Pose
  back: number
  /** La flecha, en los ejes del ojo. */
  arrow: Pose
  /** La mano derecha, si no va en la flecha: dónde estaría la flecha que lleva. */
  right?: Pose
  fingers?: Hand
  /** Cuánto va el brazo derecho como tensado, de 0 a 1; si no se dice, lo que esté corrida la cuerda. */
  drawn?: number
  /** Cuánto bajan los hombros con el arma. */
  drop?: number
}

const ease = (t: number): number => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k) }
const blendHand = (a: Hand, b: Hand, k: number): Hand => ({ wrist: between(a.wrist, b.wrist, k), bones: new Map([...a.bones].map(([bone, turn]) => [bone, turn.clone().slerp(need(b.bones, bone), k)])) })

class Archer {
  private readonly locals: Map<string, Pose>
  constructor(readonly strung: Strung, readonly hands: Hands, rest: Rest, private readonly donor: ReadonlyMap<string, Pose>, readonly still: Pose) { this.locals = restLocals(rest) }

  /** La flecha puesta en la cuerda. */
  nocked(gun: Pose, back: number): Pose { return within(gun, nocked(this.strung, back)) }

  solve({ gun, back, arrow, right, drawn = back / PULL, fingers, drop = 0 }: Moment, parents: ReadonlyMap<string, string | null>): Map<string, Pose> {
    const world = new Map<string, Pose>(), low = new Vector3(0, -drop, 0), hand = fingers ?? blendHand(this.hands.hooked, this.hands.drawn, drawn)
    placeHand({ ...this.hands.left, wrist: within(gun, this.hands.left.wrist) }, 'L', this.locals, world)
    placeHand({ ...hand, wrist: within(right ?? arrow, hand.wrist) }, 'R', this.locals, world)
    bendArm(world, 'L', this.donor, this.locals, SHOULDERS.L.clone().add(low))
    bendArm(world, 'R', this.donor, this.locals, SHOULDERS.R.clone().add(low), FOREARM.rest.clone().lerp(FOREARM.full, drawn))
    world.set('gun', gun)
    for (const [name, one] of bowParts(this.strung, back)) world.set(name, within(gun, one))
    // La malla de la flecha está dibujada puesta y sin tensar: el hueso lleva eso al lugar de ahora.
    world.set('arrow', within(arrow, seenFrom(nocked(this.strung, 0), pose())))
    return toLocals(world, parents)
  }
}

// ——— Los clips ———

interface ClipSpec { name: string; seconds: number; at: (t: number) => Moment; events?: Record<string, number> }

/** Dónde la derecha saca la flecha, debajo del cuadro y con la punta hacia el piso: así, al subir, lo primero que se ve es la mano. */
const QUIVER = pose(new Vector3(0.24, -0.42, -0.26), new Quaternion().setFromUnitVectors(AHEAD, new Vector3(0.05, -0.72, -0.69).normalize()))
/** La derecha sin flecha: suelta, a un costado del arco. */
const IDLE_HAND = pose(new Vector3(0.175, -0.285, -0.30), new Quaternion().setFromUnitVectors(AHEAD, new Vector3(-0.32, 0.28, -0.9).normalize()))
/** Partes de la recarga: la mano llega a la flecha, la apoya en la cuerda, y suena. `fp_bow.blood` usa las mismas. */
const TAKEN = 0.30, SET = 0.65
/** Segundos del tiro. Se recarga sola apenas sale: termina donde la recarga va a estar a esa altura. */
const SHOT = 0.32

function makeClips(archer: Archer): ClipSpec[] {
  const { hooked, drawn, loose, open } = archer.hands, gun = archer.still
  const ready = archer.nocked(gun, 0), full = archer.nocked(gun, PULL)
  const lowered = (k: number): Pose => pose(gun.position.clone().add(new Vector3(-0.05 * k, -0.55 * k, 0.05 * k)), new Quaternion().setFromAxisAngle(Z, 0.35 * k).multiply(gun.rotation))
  const carry = (k: number): Moment => { const at = lowered(k); return { gun: at, back: 0, arrow: archer.nocked(at, 0), drop: 0.5 * k } }
  // Del costado a la cuerda sin cruzar la madera: sube la mano, con la flecha colgando de ella, y con la mano ya a la vista levanta la punta.
  const bring = (k: number): Pose => {
    const up = ease(k / 0.9), at = pose(QUIVER.position.clone().lerp(ready.position, up), QUIVER.rotation.clone().slerp(ready.rotation, ease((k - 0.3) / 0.7)))
    at.position.add(new Vector3(0.05, 0.02, 0).multiplyScalar(Math.sin(Math.PI * up)))
    return at
  }
  const reload = (t: number): Moment => {
    if (t < TAKEN) { const k = ease(t / TAKEN), at = between(IDLE_HAND, QUIVER, k); return { gun, back: 0, arrow: at, fingers: blendHand(loose, hooked, k) } }
    if (t < SET) return { gun, back: 0, arrow: bring((t - TAKEN) / (SET - TAKEN)) }
    // Un tironcito, para ver que quedó bien puesta.
    const back = 0.016 * Math.sin(Math.PI * Math.max(0, Math.min(1, (t - SET - 0.02) / 0.24))) ** 2
    return { gun, back, arrow: archer.nocked(gun, back) }
  }
  const after = reload(SHOT)
  return [
    { name: 'idle', seconds: 0.2, at: () => ({ gun, back: 0, arrow: ready }) },
    { name: 'idle_empty', seconds: 0.2, at: () => ({ gun, back: 0, arrow: QUIVER, right: IDLE_HAND, fingers: loose }) },
    { name: 'draw', seconds: 0.35, at: (t) => carry(1 - ease(t)) },
    { name: 'stow', seconds: 0.22, at: (t) => carry(ease(t)) },
    {
      name: 'fire', seconds: SHOT, at: (t) => {
        // La cuerda vuelve de un golpe, pasa apenas de largo y tiembla hasta quedar recta. La mano se abre, sigue para atrás y baja a buscar otra.
        const s = t * SHOT, back = s < 1e-6 ? PULL : 0.022 * Math.exp(-s / 0.07) * Math.cos(s * 2 * Math.PI * 9)
        const gone = pose(full.position.clone().add(new Vector3(0.035, -0.01, 0.045)), full.rotation.clone())
        const right = s < 0.07 ? between(full, gone, ease(s / 0.07)) : between(gone, after.arrow, ease((s - 0.07) / (SHOT - 0.07)))
        return { gun, back, arrow: right, drawn: 1 - ease((s - 0.07) / (SHOT - 0.07)), fingers: s < 0.07 ? blendHand(drawn, open, ease(s / 0.05)) : blendHand(open, hooked, ease((s - 0.12) / (SHOT - 0.12))) }
      },
    },
    { name: 'pull', seconds: 0.8, at: (t) => ({ gun, back: PULL * t, arrow: archer.nocked(gun, PULL * t) }) },
    {
      name: 'hold', seconds: 1.0, at: (t) => {
        const back = PULL + Math.sin(t * Math.PI * 2) * 0.0025
        return { gun, back, arrow: archer.nocked(gun, back) }
      },
    },
    { name: 'reload', seconds: 1.0, events: { nock: SET }, at: reload },
    { name: 'reload_empty', seconds: 1.0, events: { nock: SET }, at: reload },
  ]
}

// ——— La malla ———

const WEAPON_BONES = ['gun', 'limb_up', 'limb_down', 'string_up', 'string_down', 'arrow'] as const

/** La cuerda nueva: un tubo por mitad, rígido, que termina justo en la flecha, con el entorchado donde van los dedos. */
function stringGeo(strung: Strung, end: 'up' | 'down'): Geo {
  const tip = end === 'up' ? strung.top : strung.bottom, way = tip.clone().sub(strung.nock), long = way.length(), dir = way.clone().normalize()
  const side = X.clone(), out = dir.clone().cross(side).normalize()
  const wrapped = end === 'up' ? 0.045 : 0.075, rings: [number, number][] = [[0, 0.0031], [wrapped, 0.0031], [wrapped + 0.002, 0.0021], [long * 0.5, 0.0021], [long, 0.0021]]
  const geo = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], index: [] as number[] }, SIDES = 8
  rings.forEach(([far, wide], r) => {
    for (let k = 0; k <= SIDES; k++) {
      const a = k / SIDES * Math.PI * 2, n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(out, Math.sin(a)), p = strung.nock.clone().addScaledVector(dir, far).addScaledVector(n, wide)
      geo.positions.push(...p.toArray()); geo.normals.push(...n.toArray()); geo.uvs.push(k / SIDES, far * 4)
      if (r === 0 || k === SIDES) continue
      const a0 = (r - 1) * (SIDES + 1) + k, b0 = r * (SIDES + 1) + k
      geo.index.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1)
    }
  })
  return { positions: Float32Array.from(geo.positions), normals: Float32Array.from(geo.normals), uvs: Float32Array.from(geo.uvs), index: Uint32Array.from(geo.index) }
}
/** La cuerda del original con su entorchado, y las costuras de la empuñadura, que quedan separadas de la madera y de cerca flotan. */
const leftOut = (material: string, p: Vector3): boolean => material === 'string' || (Math.abs(p.y) < 0.1 && p.z > 0.04)

function buildGeometry(bow: readonly RawPart[], arrow: readonly RawPart[], strung: Strung, still: Pose): Skinned {
  const mesh = emptyMesh(), first = ARM_BONES.length
  const joint = (bone: typeof WEAPON_BONES[number]): number => first + WEAPON_BONES.indexOf(bone)
  /** `place` lleva un punto del original a los ejes del arco encordado, y dice cómo gira ahí su normal. */
  const add = (geo: Geo, material: string, place: (p: Vector3) => Pose, weights: (p: Vector3) => readonly [number, number, number, number], keep: (p: Vector3) => boolean = () => true): void => {
    const from = mesh.position.length / 3, point = (i: number): Vector3 => new Vector3().fromArray(geo.positions, i * 3)
    for (let i = 0; i < geo.positions.length / 3; i++) {
      const p = point(i), at = place(p), [a, ka, b, kb] = weights(p)
      mesh.position.push(...at.position.applyQuaternion(still.rotation).add(still.position).toArray())
      mesh.normal.push(...new Vector3().fromArray(geo.normals, i * 3).applyQuaternion(at.rotation).applyQuaternion(still.rotation).toArray())
      mesh.uv.push(...atlasUv(material, geo.uvs[i * 2] ?? 0, geo.uvs[i * 2 + 1] ?? 0))
      mesh.joints.push(a, b, 0, 0); mesh.weights.push(ka, kb, 0, 0)
    }
    for (let t = 0; t < geo.index.length; t += 3) {
      const corners = [geo.index[t] ?? 0, geo.index[t + 1] ?? 0, geo.index[t + 2] ?? 0]
      if (corners.every((i) => keep(point(i)))) mesh.index.push(...corners.map((i) => i + from))
    }
  }
  for (const part of bow) {
    add(part.geo, part.material, (p) => {
      const turn = new Quaternion().setFromAxisAngle(X, (p.y > 0 ? 1 : -1) * strung.bend * limbShare(p.y))
      return pose(p.applyQuaternion(turn), turn)
    }, (p) => { const k = limbShare(p.y); return [joint(p.y > 0 ? 'limb_up' : 'limb_down'), k, joint('gun'), 1 - k] }, (p) => !leftOut(part.material, p))
  }
  for (const end of ['up', 'down'] as const) add(stringGeo(strung, end), 'string', (p) => pose(p), () => [joint(`string_${end}`), 1, 0, 0])
  const ready = nocked(strung, 0)
  for (const part of arrow) add(part.geo, part.material, (p) => within(ready, pose(p)), () => [joint('arrow'), 1, 0, 0])
  return mesh
}

/** Los brazos del fusil en reposo: de ahí sale cómo cae cada manga. */
async function donorArms(): Promise<Map<string, Pose>> {
  const source = await Source.open(join(ASSETS_DIR, 'models/firstperson/assault_rifle.glb'), 'root'), clip = source.clip('idle')
  return new Map(ARM_BONES.map(([bone]) => { const one = pose(); source.world(source.node(bone), clip, 0).decompose(one.position, one.rotation, new Vector3()); return [bone, one] as const }))
}

export async function buildBowFirstPerson(): Promise<void> {
  const gearRaw = rawDir('gear')
  if (!existsSync(join(gearRaw, 'bow.glb')) || !existsSync(join(gearRaw, 'arrow.glb'))) await buildArchery()
  const out = rawDir('firstbow')
  await prepareMaterials(MATERIALS, out)
  await composeAtlas(out)

  const [bow, arrow, { rest }, donor] = await Promise.all([readParts(join(gearRaw, 'bow.glb')), readParts(join(gearRaw, 'arrow.glb')), armsRest(), donorArms()])
  const strung = string(bow), still = stillOf(strung)
  const hands = await handsOf(rest, { rest: within(still, nocked(strung, 0)).rotation, full: within(still, nocked(strung, PULL)).rotation }), archer = new Archer(strung, hands, rest, donor, still)
  const parents = new Map<string, string | null>([...ARM_BONES, ...WEAPON_BONES.map((name) => [name, name === 'gun' ? null : 'gun'] as const)])
  const mesh = buildGeometry(bow, arrow, strung, still)

  const clips: Clip[] = makeClips(archer).map(({ name, seconds, at, events = {} }) => {
    const frames = Math.max(1, Math.round(seconds * FPS)), track = new Map<string, Pose[]>([...parents.keys()].map((bone) => [bone, []]))
    for (let i = 0; i <= frames; i++) for (const [bone, one] of archer.solve(at(i / frames), parents)) need(track, bone).push(pose(one.position.clone(), one.rotation.clone().normalize()))
    return { name, seconds, frames: track, events }
  })
  // Sin clip, los brazos quedan como en su archivo: un clip que no mueve nada respecto de eso no se escribe, y el juego pide `idle`.
  const arms = restLocals(rest)
  const bones: Bone[] = [...parents].map(([name, parent]) => ({ name, parent, bind: rest.get(name) ?? still, local: arms.get(name) ?? (name === 'gun' ? still : pose()) }))

  // La línea de mira va derecha adelante en los ejes del ojo; colgada del arco, acompaña lo que se incline.
  const line = archer.nocked(still, PULL).position.add(SIGHT), onGun = (x: number, y: number, z: number): Vector3 => seenFrom(still, pose(new Vector3(x, y, z))).position
  const markers: Marker[] = [
    { name: 'sight_rear', parent: 'gun', at: onGun(line.x, line.y, GUN.z) },
    { name: 'sight_front', parent: 'gun', at: onGun(line.x, line.y, GUN.z - 0.4) },
    { name: 'muzzle', parent: 'gun', at: onGun(line.x, line.y - 0.07, GUN.z - 0.2) },
  ]
  const rawOut = join(out, 'bow.glb')
  await writeRigged(rawOut, 'gun', mesh, bones, clips, markers)
  await packModel(rawOut, join(ASSETS_DIR, 'models/firstperson/bow.glb'), { textureSize: { gun: 1024 }, steps: { position: 8192, uv: 4096, normal: 256 } })
  const written = (await (await gltfIO()).read(join(ASSETS_DIR, 'models/firstperson/bow.glb'))).getRoot().listAnimations().map((one) => one.getName())
  for (const { name } of clips) if (!written.includes(name)) throw new Error(`El arco quedó sin el clip ${name}`)
  const mm = (v: Vector3): string => v.toArray().map((n) => n.toFixed(5)).join(', ')
  console.log(`arco: ${mesh.position.length / 3} vértices · puntas ${mm(strung.top)} y ${mm(strung.bottom)} · flecha en ${mm(strung.nock)} · pala ${flexOf(strung.top, strung.nock.clone().add(new Vector3(0, 0, PULL)), strung.above).toFixed(3)} rad`)
}

if (import.meta.main) {
  await buildBowFirstPerson()
}

/**
 * Arco y flecha de la primera persona: el mismo modelo del mundo (`tools/assets/blender/gear.py`), con esqueleto para doblar las
 * palas y la cuerda, los brazos comunes (`arms.glb`) y los clips que maneja `first_person.blood`.
 *
 *   bun tools/assets/src/build.ts firstbow
 *
 * La malla del arco y la flecha salen de `bow.glb` y `arrow.glb` recién armados por Blender; las texturas de sus materiales se
 * juntan en una sola lámina (`gun`). El origen del arma es la empuñadura; el frente es `-Z` y arriba `+Y`.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { type Document, type Node, type Primitive } from '@gltf-transform/core'
import sharp from 'sharp'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { ARM_BONES, type Pose, pose } from './rig.ts'
import { type Bone, type Clip, type Marker, type Skinned, append, emptyMesh, writeRigged } from './convert.ts'
import { SHAPES } from './holds.ts'
import { gltfIO, packModel } from '../glb.ts'
import { rawDir } from '../blender.ts'
import { ASSETS_DIR, ensureDir } from '../paths.ts'
import { MATERIALS, buildArchery, prepareMaterials } from '../gear.ts'

const FPS = 30
const GUN = new Vector3(-0.08, -0.11, -0.54)
/** A dónde va el centro de la cuerda y la flecha respecto de la empuñadura: el arquero toma el arco a la izquierda. */
const SHELF = 0.12
const ARROW_UP = 0.025
const PULL = 0.30
/** Cuánto se doblan las palas a tensión plena (radianes). */
const FLEX = 0.30

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

interface Geo {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  index: Uint32Array
}

interface RawPart { material: string; geo: Geo }

const emptyGeo = (): Geo => ({ positions: new Float32Array(), normals: new Float32Array(), uvs: new Float32Array(), index: new Uint32Array() })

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
  const fu = ((u % 1) + 1) % 1, fv = ((v % 1) + 1) % 1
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
    const layers: sharp.OverlayOptions[] = []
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

const quatFromMatrix = (m: Matrix4): Quaternion => new Quaternion().setFromRotationMatrix(m)
const basisQuat = (wide: Vector3, along: Vector3): Quaternion => {
  const a = along.clone().normalize()
  const w = wide.clone().addScaledVector(a, -wide.dot(a)).normalize()
  const o = a.clone().cross(w)
  return quatFromMatrix(new Matrix4().makeBasis(w, o, a))
}
const mirrored = (q: Quaternion): Quaternion => new Quaternion(q.x, -q.y, -q.z, q.w).normalize()

/** Locales del esqueleto de los brazos, en el orden de `ARM_BONES` y con sus matrices de reposo. */
interface ArmsDoc { local: Map<string, Pose>; bind: Map<string, Pose>; parents: Map<string, string | null> }

async function readArms(): Promise<ArmsDoc> {
  const doc = await (await gltfIO()).read(join(ASSETS_DIR, 'models/firstperson/arms.glb'))
  const root = doc.getRoot()
  const nodes = new Map(root.listNodes().map((node) => [node.getName(), node] as const))
  const skin = root.listSkins()[0]
  if (!skin) throw new Error('arms.glb sin esqueleto')
  const inverse = skin.getInverseBindMatrices()
  const local = new Map<string, Pose>(), bind = new Map<string, Pose>(), parents = new Map<string, string | null>()
  ARM_BONES.forEach(([name, parent], i) => {
    const node = nodes.get(name)
    if (!node) throw new Error(`arms.glb sin hueso ${name}`)
    const m = new Matrix4().fromArray(inverse?.getElement(i, []) ?? [])
    const inverseBind = m.clone().invert()
    const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3()
    inverseBind.decompose(position, rotation, scale)
    bind.set(name, pose(position, rotation))
    const p = new Vector3(...(node.getTranslation() as [number, number, number]))
    const q = new Quaternion(...(node.getRotation() as [number, number, number, number]))
    local.set(name, pose(p, q))
    parents.set(name, parent)
  })
  return { local, bind, parents }
}

interface WorldPose { position: Vector3; rotation: Quaternion }

class Figure {
  readonly locals: Map<string, Pose> = new Map()
  readonly parents: Map<string, string | null> = new Map()
  readonly rest: Map<string, Pose> = new Map()

  constructor(arms: ArmsDoc) {
    for (const [name] of ARM_BONES) {
      this.parents.set(name, arms.parents.get(name) ?? null)
      this.locals.set(name, pose(arms.local.get(name)!.position.clone(), arms.local.get(name)!.rotation.clone()))
      this.rest.set(name, pose(arms.local.get(name)!.position.clone(), arms.local.get(name)!.rotation.clone()))
    }
    this.parents.set('gun', null); this.parents.set('limb_up', 'gun'); this.parents.set('limb_down', 'gun')
    this.parents.set('string_up', 'gun'); this.parents.set('string_down', 'gun'); this.parents.set('arrow', 'gun')
    this.locals.set('gun', pose(GUN.clone(), new Quaternion()))
    for (const name of ['limb_up', 'limb_down', 'string_up', 'string_down', 'arrow']) this.locals.set(name, pose(new Vector3(), new Quaternion()))
  }

  reset(): void {
    for (const [name, p] of this.rest) this.locals.set(name, pose(p.position.clone(), p.rotation.clone()))
    this.locals.set('gun', pose(GUN.clone(), new Quaternion()))
    for (const name of ['limb_up', 'limb_down', 'string_up', 'string_down', 'arrow']) this.locals.set(name, pose(new Vector3(), new Quaternion()))
  }

  worlds(): Map<string, WorldPose> {
    const out = new Map<string, WorldPose>()
    const solve = (name: string): WorldPose => {
      const known = out.get(name)
      if (known) return known
      const p = this.locals.get(name) ?? pose(), parent = this.parents.get(name) ?? null
      const base = parent ? solve(parent) : { position: new Vector3(), rotation: new Quaternion() }
      const position = p.position.clone().applyQuaternion(base.rotation).add(base.position)
      const rotation = base.rotation.clone().multiply(p.rotation).normalize()
      const made = { position, rotation }
      out.set(name, made)
      return made
    }
    for (const name of this.locals.keys()) solve(name)
    return out
  }

  turnBone(name: string, delta: Quaternion): void {
    const world = this.worlds()
    const parent = this.parents.get(name) ?? null
    const above = parent ? world.get(parent)!.rotation : new Quaternion()
    const local = this.locals.get(name) ?? pose()
    local.rotation = above.clone().invert().multiply(delta).multiply(above).multiply(local.rotation).normalize()
  }
}

const FINGERS = ['thumb', 'point', 'middle', 'ring', 'pink'] as const
type ShapeName = keyof typeof SHAPES

/** Cierra una mano con la forma de `holds.ts`, en sus huesos locales. */
function pronounceFingers(fig: Figure, rest: ArmsDoc, side: 'L' | 'R', shape: ShapeName): void {
  const curls = SHAPES[shape]
  for (let i = 0; i < 5; i++) {
    const finger = FINGERS[i]!, curl = curls[i]!
    for (const k of [1, 2, 3] as const) {
      const own = rest.local.get(`R_${finger}${k}`)!.rotation.clone()
      if (k === 1) own.multiply(new Quaternion().setFromAxisAngle(Z, curl[3] ?? 0))
      own.multiply(new Quaternion().setFromAxisAngle(Y, curl[k - 1] ?? 0))
      fig.locals.get(`${side}_${finger}${k}`)!.rotation.copy(side === 'L' ? mirrored(own) : own)
    }
  }
}

interface ArmCtx {
  rest: ArmsDoc
  basisRel: Map<'L' | 'R', Quaternion>
  upper: Map<'L' | 'R', number>
  lower: Map<'L' | 'R', number>
}

/** Rotación de la muñeca respecto de la base dedos (índice→meñique) en el reposo. */
function armContext(fig: Figure, rest: ArmsDoc): ArmCtx {
  const world = fig.worlds()
  const basisRel = new Map<'L' | 'R', Quaternion>(), upper = new Map<'L' | 'R', number>(), lower = new Map<'L' | 'R', number>()
  for (const side of ['L', 'R'] as const) {
    const at = (bone: string): Vector3 => world.get(`${side}_${bone}`)!.position
    const wrist = at('wrist'), point = at('point1'), pink = at('pink1'), elbow = at('elbow'), arm = at('arm')
    const along = point.clone().sub(wrist).normalize(), wide = pink.clone().sub(point)
    const qb = basisQuat(wide, along)
    basisRel.set(side, world.get(`${side}_wrist`)!.rotation.clone().invert().multiply(qb).normalize())
    upper.set(side, elbow.distanceTo(arm)); lower.set(side, wrist.distanceTo(elbow))
  }
  return { rest, basisRel, upper, lower }
}

interface ArmTarget {
  wrist: Vector3
  shoulder: Vector3
  pole: Vector3
  forward: Vector3
  wide: Vector3
}

function poseArm(fig: Figure, ctx: ArmCtx, side: 'L' | 'R', target: ArmTarget): void {
  fig.locals.get(`${side}_arm`)!.position.copy(target.shoulder)
  fig.locals.get(`${side}_arm`)!.rotation.copy(ctx.rest.local.get(`${side}_arm`)!.rotation)
  fig.locals.get(`${side}_elbow`)!.rotation.copy(ctx.rest.local.get(`${side}_elbow`)!.rotation)
  fig.locals.get(`${side}_wrist`)!.rotation.copy(ctx.rest.local.get(`${side}_wrist`)!.rotation)
  fig.turnBone(`${side}_wrist`, new Quaternion())
  let world = fig.worlds()
  const shoulder = world.get(`${side}_arm`)!.position.clone()
  const elbow = world.get(`${side}_elbow`)!.position.clone()
  const upper = ctx.upper.get(side)!, lower = ctx.lower.get(side)!
  const way = target.wrist.clone().sub(shoulder)
  const far = Math.max(0.06, Math.min(way.length(), (upper + lower) * 0.97))
  const along = way.clone().normalize()
  const pole = target.pole.clone().addScaledVector(along, -target.pole.dot(along))
  const out = pole.length() > 1e-5 ? pole.normalize() : new Vector3(0, -1, 0)
  const x = (upper * upper - lower * lower + far * far) / (2 * far)
  const rise = Math.sqrt(Math.max(0, upper * upper - x * x))
  const bend = shoulder.clone().addScaledVector(along, x).addScaledVector(out, rise)
  fig.turnBone(`${side}_arm`, new Quaternion().setFromUnitVectors(elbow.clone().sub(shoulder).normalize(), bend.clone().sub(shoulder).normalize()))
  world = fig.worlds()
  const elbowNow = world.get(`${side}_elbow`)!.position.clone()
  const wristNow = world.get(`${side}_wrist`)!.position.clone()
  const wantWrist = shoulder.clone().addScaledVector(along, far)
  fig.turnBone(`${side}_elbow`, new Quaternion().setFromUnitVectors(wristNow.clone().sub(elbowNow).normalize(), wantWrist.clone().sub(elbowNow).normalize()))
  world = fig.worlds()
  const wristWorld = world.get(`${side}_wrist`)!
  const qb = basisQuat(target.wide, target.forward)
  const desired = qb.clone().multiply(ctx.basisRel.get(side)!.clone().invert()).normalize()
  const delta = desired.multiply(wristWorld.rotation.clone().invert()).normalize()
  fig.turnBone(`${side}_wrist`, delta)
}

interface StringEnds { top: Vector3; bottom: Vector3; center: Vector3 }

interface PoseInput {
  /** Tensión del arco, 0..1. */
  draw: number
  /** Cuánto se baja el arma al sacarla o guardarla. */
  drop?: number
  /** La flecha: oculta, puesta en la cuerda o en un punto del espacio (coordenadas del ojo). */
  arrow?: 'hidden' | 'nocked' | Vector3
  /** La mano derecha en un punto del espacio, en vez de seguir a la cuerda. */
  rightWrist?: Vector3
  rightShape?: ShapeName
  leftShape?: ShapeName
  /** Flexión de las palas si no sale de `draw` (la suelta que vibra). */
  flexOverride?: number
}

function handShape(shape: ShapeName): [Vector3, Vector3] {
  // Dedos hacia adelante, un poco abiertos; el índice arriba y el meñique abajo.
  return [new Vector3(0.18, -0.12, -0.97).normalize(), new Vector3(0.0, -0.95, 0.25).normalize()]
}

function buildFrame(fig: Figure, ctx: ArmCtx, ends: StringEnds, input: PoseInput, arrowOffset: Vector3): void {
  fig.reset()
  const drop = input.drop ?? 0
  const gun = GUN.clone().add(new Vector3(0, -drop, 0.05 * drop))
  fig.locals.get('gun')!.position.copy(gun)

  const draw = Math.max(0, Math.min(1, input.draw))
  const theta = input.flexOverride ?? FLEX * draw
  fig.locals.get('limb_up')!.rotation.copy(new Quaternion().setFromAxisAngle(X, theta))
  fig.locals.get('limb_down')!.rotation.copy(new Quaternion().setFromAxisAngle(X, -theta))

  const center = ends.center.clone().add(new Vector3(0, 0, PULL * draw))
  const top = ends.top.clone().applyQuaternion(new Quaternion().setFromAxisAngle(X, theta))
  const bottom = ends.bottom.clone().applyQuaternion(new Quaternion().setFromAxisAngle(X, -theta))
  for (const [bone, from, to] of [['string_up', ends.top, center], ['string_down', ends.bottom, center]] as const) {
    const animated = bone === 'string_up' ? top : bottom
    const restVec = ends.center.clone().sub(from), nowVec = center.clone().sub(animated)
    const q = new Quaternion().setFromUnitVectors(restVec.clone().normalize(), nowVec.clone().normalize())
    const t = animated.clone().sub(from.clone().applyQuaternion(q))
    fig.locals.get(bone)!.position.copy(t)
    fig.locals.get(bone)!.rotation.copy(q)
  }

  // La flecha sigue a la cuerda cuando está puesta; si no, lejos o en la mano.
  const arrowLocal = fig.locals.get('arrow')!
  if (input.arrow === 'hidden') {
    arrowLocal.position.set(0, 0, 40)
    arrowLocal.rotation.identity()
  } else if (input.arrow instanceof Vector3) {
    arrowLocal.position.copy(input.arrow.clone().sub(gun).sub(arrowOffset))
    arrowLocal.rotation.identity()
  } else {
    arrowLocal.position.set(0, 0, PULL * draw)
    arrowLocal.rotation.identity()
  }

  const nock = gun.clone().add(new Vector3(SHELF, ends.center.y + ARROW_UP, ends.center.z + PULL * draw))
  const leftWrist = gun.clone().add(new Vector3(-0.004, 0.006, 0.062))
  const rightWrist = input.rightWrist ? input.rightWrist.clone() : nock.clone().add(new Vector3(0.032, 0.018, 0.058))
  const lower = new Vector3(0, -drop * 0.86, 0.04 * drop)
  const leftShoulder = new Vector3(-0.22, -0.29, 0.0).add(lower)
  const rightShoulder = new Vector3(0.22, -0.28, 0.0).add(lower)

  const [lf, lw] = handShape('fist')
  const [rf, rw] = handShape(input.rightShape ?? 'string')
  poseArm(fig, ctx, 'L', { wrist: leftWrist, shoulder: leftShoulder, pole: new Vector3(-0.75, -1.0, 0.15), forward: lf, wide: lw })
  poseArm(fig, ctx, 'R', { wrist: rightWrist, shoulder: rightShoulder, pole: new Vector3(0.75, -1.0, 0.0), forward: rf, wide: rw })
  pronounceFingers(fig, ctx.rest, 'L', input.leftShape ?? 'fist')
  pronounceFingers(fig, ctx.rest, 'R', input.rightShape ?? 'string')
}

const ease = (t: number): number => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k) }
const mix = (a: Vector3, b: Vector3, k: number): Vector3 => a.clone().lerp(b, k)

interface ClipSpec { name: string; seconds: number; pose: (t: number, fig: Figure, ctx: ArmCtx, ends: StringEnds, offset: Vector3) => void; events?: Record<string, number> }

function makeClips(): ClipSpec[] {
  const idlePose = (t: number, fig: Figure, ctx: ArmCtx, ends: StringEnds, offset: Vector3): void => {
    buildFrame(fig, ctx, ends, { draw: 0, arrow: 'nocked', rightShape: 'string', leftShape: 'fist' }, offset)
  }
  const idleEmptyPose = (t: number, fig: Figure, ctx: ArmCtx, ends: StringEnds, offset: Vector3): void => {
    buildFrame(fig, ctx, ends, { draw: 0, arrow: 'hidden', rightShape: 'loose', leftShape: 'fist' }, offset)
  }
  const beltWrist = new Vector3(0.15, -0.30, -0.18)
  const beltArrow = new Vector3(-0.02, -0.36, -0.08)
  return [
    { name: 'idle', seconds: 0.2, pose: idlePose },
    { name: 'idle_empty', seconds: 0.2, pose: idleEmptyPose },
    {
      name: 'draw', seconds: 0.35, pose: (t, fig, ctx, ends, offset) => {
        buildFrame(fig, ctx, ends, { draw: 0, drop: 0.55 * (1 - ease(t)), arrow: 'nocked', rightShape: 'string' }, offset)
      },
    },
    {
      name: 'stow', seconds: 0.22, pose: (t, fig, ctx, ends, offset) => {
        buildFrame(fig, ctx, ends, { draw: 0, drop: 0.55 * ease(t), arrow: 'nocked', rightShape: 'string' }, offset)
      },
    },
    {
      name: 'fire', seconds: 0.32, pose: (t, fig, ctx, ends, offset) => {
        // La cuerda golpea las palas, tiembla y se queda; la derecha suelta y acompaña la flecha.
        const s = t * 0.32
        const decay = Math.exp(-s / 0.045)
        const flex = FLEX * decay * Math.cos(s * 46.0)
        const idleRight = GUN.clone().add(new Vector3(SHELF + 0.032, ends.center.y + ARROW_UP + 0.018, ends.center.z + 0.058))
        const fullRight = idleRight.clone().add(new Vector3(0, 0, PULL))
        const back = fullRight.clone().add(new Vector3(0.13, -0.16, 0.02))
        const release = ease(Math.max(0, Math.min(1, (s - 0.08) / 0.24)))
        const target = mix(fullRight, back, ease(Math.min(1, s / 0.08))).lerp(idleRight, release)
        buildFrame(fig, ctx, ends, { draw: 0, flexOverride: flex, arrow: 'hidden', rightWrist: target, rightShape: s < 0.14 ? 'flat' : 'loose' }, offset)
      },
    },
    {
      name: 'pull', seconds: 0.8, pose: (t, fig, ctx, ends, offset) => {
        buildFrame(fig, ctx, ends, { draw: t, arrow: 'nocked', rightShape: 'string' }, offset)
      },
    },
    {
      name: 'hold', seconds: 1.0, pose: (t, fig, ctx, ends, offset) => {
        const phase = t * Math.PI * 2
        const tremor = Math.sin(phase) * 0.002
        const bend = Math.sin(phase) * 0.004
        const wrist = GUN.clone().add(new Vector3(SHELF + 0.032, ends.center.y + ARROW_UP + 0.018 + tremor, ends.center.z + PULL + 0.058))
        buildFrame(fig, ctx, ends, { draw: 1, flexOverride: FLEX + bend, arrow: 'nocked', rightShape: 'string', rightWrist: wrist }, offset)
      },
    },
    {
      name: 'cancel', seconds: 0.2, pose: (t, fig, ctx, ends, offset) => {
        const draw = 1 - ease(t)
        buildFrame(fig, ctx, ends, { draw, arrow: 'nocked', rightShape: 'string' }, offset)
      },
    },
    {
      name: 'reload', seconds: 1.0, events: { nock: 0.65 }, pose: (t, fig, ctx, ends, offset) => {
        const take = ease(Math.max(0, Math.min(1, t / 0.28)))
        const bring = ease(Math.max(0, Math.min(1, (t - 0.28) / 0.37)))
        const idle = GUN.clone().add(new Vector3(SHELF + 0.032, ends.center.y + ARROW_UP + 0.018, ends.center.z + 0.058))
        const target = t < 0.28 ? mix(idle, beltWrist, take) : mix(beltWrist, idle, bring)
        const shape: ShapeName = t < 0.2 ? 'loose' : t < 0.7 ? 'fist' : 'string'
        const arrow: 'hidden' | Vector3 = t < 0.27 ? 'hidden' : t < 0.65 ? mix(beltArrow, GUN.clone().add(new Vector3(SHELF, ends.center.y + ARROW_UP, ends.center.z)), bring) : 'nocked'
        buildFrame(fig, ctx, ends, { draw: 0, arrow, rightWrist: target, rightShape: shape }, offset)
      },
    },
    {
      name: 'reload_empty', seconds: 1.0, events: { nock: 0.65 }, pose: (t, fig, ctx, ends, offset) => {
        const take = ease(Math.max(0, Math.min(1, t / 0.28)))
        const bring = ease(Math.max(0, Math.min(1, (t - 0.28) / 0.37)))
        const idle = GUN.clone().add(new Vector3(SHELF + 0.032, ends.center.y + ARROW_UP + 0.018, ends.center.z + 0.058))
        const target = t < 0.28 ? mix(idle, beltWrist, take) : mix(beltWrist, idle, bring)
        const shape: ShapeName = t < 0.2 ? 'loose' : t < 0.7 ? 'fist' : 'string'
        const arrow: 'hidden' | Vector3 = t < 0.27 ? 'hidden' : t < 0.65 ? mix(beltArrow, GUN.clone().add(new Vector3(SHELF, ends.center.y + ARROW_UP, ends.center.z)), bring) : 'nocked'
        buildFrame(fig, ctx, ends, { draw: 0, arrow, rightWrist: target, rightShape: shape }, offset)
      },
    },
  ]
}

async function buildGeometry(raw: RawPart[], arrow: RawPart[], ends: StringEnds, arrowOffset: Vector3): Promise<{ mesh: Skinned; count: number }> {
  const mesh = emptyMesh()
  const armCount = ARM_BONES.length
  const joint = { gun: armCount, limb_up: armCount + 1, limb_down: armCount + 2, string_up: armCount + 3, string_down: armCount + 4, arrow: armCount + 5 } as const
  const add = (geo: Geo, material: string, pos: (p: Vector3, i: number) => Vector3, weights: (p: Vector3, i: number) => readonly number[]): void => {
    const from = mesh.position.length / 3
    for (let i = 0; i < geo.positions.length / 3; i++) {
      const p = new Vector3(geo.positions[i * 3], geo.positions[i * 3 + 1], geo.positions[i * 3 + 2])
      const out = pos(p, i)
      mesh.position.push(out.x, out.y, out.z)
      mesh.normal.push(geo.normals[i * 3] ?? 0, geo.normals[i * 3 + 1] ?? 0, geo.normals[i * 3 + 2] ?? 1)
      const [u, v] = atlasUv(material, geo.uvs[i * 2] ?? 0, geo.uvs[i * 2 + 1] ?? 0)
      mesh.uv.push(u, v)
      const w = weights(p, i)
      for (let k = 0; k < 4; k++) { mesh.joints.push(w[k * 2] ?? 0); mesh.weights.push(w[k * 2 + 1] ?? 0) }
    }
    for (const i of geo.index) mesh.index.push(i + from)
  }
  const stringX = (p: Vector3): number => SHELF * Math.max(0, 1 - Math.abs(p.y) / 0.16)
  for (const part of raw) {
    const stringy = part.material === 'string'
    add(part.geo, part.material, (p) => {
      // La cuerda se inclina solo junto a la flecha: las puntas siguen en las palas.
      let x = p.x
      if (stringy && Math.abs(p.x) < 0.006 && p.z > 0.02) x = p.x + stringX(p)
      return new Vector3(GUN.x + x, GUN.y + p.y, GUN.z + p.z)
    }, (p) => {
      if (stringy && Math.abs(p.x) < 0.006 && p.z > 0.02) {
        const k = Math.max(0, Math.min(1, (p.y + 0.06) / 0.12))
        return [joint.string_up, 1 - k, joint.string_down, k, 0, 0, 0, 0]
      }
      if (p.y > 0.11) {
        const k = Math.max(0, Math.min(1, (p.y - 0.11) / 0.14))
        return [joint.limb_up, k, joint.gun, 1 - k, 0, 0, 0, 0]
      }
      if (p.y < -0.11) {
        const k = Math.max(0, Math.min(1, (-p.y - 0.11) / 0.14))
        return [joint.limb_down, k, joint.gun, 1 - k, 0, 0, 0, 0]
      }
      return [joint.gun, 1, 0, 0, 0, 0, 0, 0]
    })
  }
  for (const part of arrow) {
    add(part.geo, part.material, (p) => new Vector3(GUN.x + arrowOffset.x + p.x, GUN.y + arrowOffset.y + p.y, GUN.z + arrowOffset.z + p.z), () => [joint.arrow, 1, 0, 0, 0, 0, 0, 0])
  }
  return { mesh, count: mesh.position.length / 3 }
}

function stringEnds(parts: RawPart[]): StringEnds {
  const part = parts.find((one) => one.material === 'string')
  if (!part) throw new Error('El arco no trae cuerda')
  const pts: Vector3[] = []
  const g = part.geo
  for (let i = 0; i < g.positions.length / 3; i++) {
    const p = new Vector3(g.positions[i * 3], g.positions[i * 3 + 1], g.positions[i * 3 + 2])
    if (Math.abs(p.x) < 0.006 && p.z > 0.02) pts.push(p)
  }
  const top = pts.reduce((a, b) => b.y > a.y ? b : a, pts[0]!)
  const bottom = pts.reduce((a, b) => b.y < a.y ? b : a, pts[0]!)
  const near = pts.filter((p) => Math.abs(p.y) < 0.04)
  const center = near.reduce((a, b) => a.add(b), new Vector3()).multiplyScalar(1 / Math.max(1, near.length))
  return { top, bottom, center }
}

export async function buildBowFirstPerson(): Promise<void> {
  const gearRaw = rawDir('gear')
  if (!existsSync(join(gearRaw, 'bow.glb')) || !existsSync(join(gearRaw, 'arrow.glb'))) await buildArchery()
  const out = rawDir('firstbow')
  await prepareMaterials(MATERIALS, out)
  await composeAtlas(out)

  const bow = await readParts(join(gearRaw, 'bow.glb'))
  const arrow = await readParts(join(gearRaw, 'arrow.glb'))
  const ends = stringEnds(bow)
  ends.center.x += SHELF
  const arrowOffset = new Vector3(SHELF, ends.center.y + ARROW_UP, ends.center.z)

  const arms = await readArms()
  const fig = new Figure(arms)
  const ctx = armContext(fig, arms)
  const { mesh, count } = await buildGeometry(bow, arrow, ends, arrowOffset)

  const boneDefs: Bone[] = ARM_BONES.map(([name, parent]) => ({
    name, parent, bind: arms.bind.get(name)!, local: arms.local.get(name)!,
  }))
  const weaponBones: Array<[string, string | null]> = [['gun', null], ['limb_up', 'gun'], ['limb_down', 'gun'], ['string_up', 'gun'], ['string_down', 'gun'], ['arrow', 'gun']]
  for (const [name, parent] of weaponBones) {
    boneDefs.push({ name, parent, bind: pose(GUN.clone(), new Quaternion()), local: name === 'gun' ? pose(GUN.clone(), new Quaternion()) : pose(new Vector3(), new Quaternion()) })
  }

  const clips: Clip[] = []
  const figures = makeClips()
  for (const spec of figures) {
    const frames = Math.max(1, Math.round(spec.seconds * FPS)) + 1
    const track = new Map<string, Pose[]>()
    for (const { name } of boneDefs) track.set(name, [])
    for (let i = 0; i < frames; i++) {
      const t = i / (frames - 1)
      spec.pose(t, fig, ctx, ends, new Vector3())
      for (const { name } of boneDefs) {
        const p = fig.locals.get(name)!
        track.get(name)!.push(pose(p.position.clone(), p.rotation.clone().normalize()))
      }
    }
    clips.push({ name: spec.name, seconds: spec.seconds, frames: track, events: spec.events ?? {} })
  }

  const markers: Marker[] = [
    { name: 'sight_rear', parent: 'gun', at: new Vector3(SHELF, ends.center.y + ARROW_UP, 0.0) },
    { name: 'sight_front', parent: 'gun', at: new Vector3(SHELF, ends.center.y + ARROW_UP, -0.40) },
    { name: 'muzzle', parent: 'gun', at: new Vector3(SHELF, ends.center.y + ARROW_UP - 0.08, -0.20) },
  ]
  const rawOut = join(out, 'bow.glb')
  await writeRigged(rawOut, 'gun', mesh, boneDefs, clips, markers)
  await packModel(rawOut, join(ASSETS_DIR, 'models/firstperson/bow.glb'), { textureSize: { gun: 1024 }, steps: { position: 8192, uv: 4096, normal: 256 } })
  console.log(`bow firstperson: ${count} vertices · ${clips.map((c) => c.name).join(', ')} · cuerda en ${ends.center.toArray().map((n) => n.toFixed(3)).join(', ')}`)
}

if (import.meta.main) {
  await buildBowFirstPerson()
}

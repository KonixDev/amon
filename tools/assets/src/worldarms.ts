/**
 * Las armas vistas de afuera: en manos de otro, de un guardia, tiradas en el piso y en los íconos. Salen del mismo archivo que la
 * primera persona (`models/firstperson/`), sin los brazos: por eso el arma es la misma en todos lados. Cada una trae
 * - `LOD0..2`: entera y en reposo, una sola malla por nivel;
 * - `part_…`: las piezas que se ven mover al recargar, y el resto en `part_gun`, cada una en sus propios ejes;
 * - `hand_l` y `hand_r`: el medio de cada palma y cómo está girada, desde la empuñadura; de la izquierda cuelgan sus falanges
 *   (`l_index1`…), con la dirección de cada una en `translation`;
 * - los clips `reload` y `reload_empty`, con las piezas y las palmas.
 * El origen es el medio de la palma derecha; el caño mira a −Z.
 *
 *   bun tools/assets/src/build.ts world          (o `AMON_ASSETS_SOLO=smg,pistol`)
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Document, type Animation, type Node } from '@gltf-transform/core'
import { MeshoptSimplifier, type Flags } from 'meshoptimizer'
import sharp from 'sharp'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { rawDir } from './blender.ts'
import { gltfIO, packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { WORLD_ARMS, WORLD_DIR, WORLD_LIMITS, WORLD_PARTS_LIMIT } from './worldarms-list.ts'

const TEXTURE = 512
/** Con menos cuadros que el original: de afuera no se distingue, y pesa la mitad. */
const FPS = 15

const CLIPS = ['reload', 'reload_empty'] as const

interface Shape { position: number[]; normal: number[]; uv: number[]; index: number[] }
const emptyShape = (): Shape => ({ position: [], normal: [], uv: [], index: [] })
const need = <T>(value: T | null | undefined, what: string): T => {
  if (value === null || value === undefined) throw new Error(`Falta ${what}`)
  return value
}

/** Dónde está cada nodo en un momento de un clip (o en el reposo del archivo). */
function poser(animation: Animation | null): (node: Node, time: number) => Matrix4 {
  const channels = new Map<Node, { path: string; times: ArrayLike<number>; values: ArrayLike<number> }[]>()
  for (const channel of animation?.listChannels() ?? []) {
    const node = channel.getTargetNode(), sampler = channel.getSampler()
    if (!node || !sampler) continue
    const one = { path: channel.getTargetPath() ?? '', times: need(sampler.getInput()?.getArray(), 'tiempos'), values: need(sampler.getOutput()?.getArray(), 'valores') }
    channels.set(node, [...(channels.get(node) ?? []), one])
  }
  const local = (node: Node, time: number): Matrix4 => {
    const position = new Vector3(...node.getTranslation()), rotation = new Quaternion(...node.getRotation()), scale = new Vector3(...node.getScale())
    for (const { path, times, values } of channels.get(node) ?? []) {
      let k = 0
      while (k < times.length - 1 && (times[k + 1] ?? 0) <= time) k++
      const next = Math.min(k + 1, times.length - 1), from = times[k] ?? 0, to = times[next] ?? 0
      const mix = to > from ? Math.min(Math.max((time - from) / (to - from), 0), 1) : 0
      if (path === 'translation') position.fromArray(values, k * 3).lerp(new Vector3().fromArray(values, next * 3), mix)
      if (path === 'rotation') rotation.fromArray(values, k * 4).slerp(new Quaternion().fromArray(values, next * 4), mix).normalize()
    }
    return new Matrix4().compose(position, rotation, scale)
  }
  const world = (node: Node, time: number): Matrix4 => {
    const up = node.getParentNode()
    return up ? world(up, time).multiply(local(node, time)) : local(node, time)
  }
  return world
}

/** Hasta `limit` triángulos, sin mezclar partes de la lámina: cuánto se corre la textura pesa como la forma. */
function lighter(shape: Shape, limit: number, rough: boolean): Shape {
  const count = shape.position.length / 3, target = Math.floor(limit) * 3
  if (shape.index.length <= target) return shape
  const position = Float32Array.from(shape.position), index = Uint32Array.from(shape.index)
  const attributes = new Float32Array(count * 5)
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) attributes[i * 5 + k] = shape.normal[i * 3 + k] ?? 0
    for (let k = 0; k < 2; k++) attributes[i * 5 + 3 + k] = shape.uv[i * 2 + k] ?? 0
  }
  const weights = rough ? [0.1, 0.1, 0.1, 0.6, 0.6] : [0.4, 0.4, 0.4, 0.5, 0.5]
  let made: Uint32Array = index
  // De a poco: primero sin romper costuras y, si no alcanza, corriéndolas y sacando lo suelto más chico.
  for (const [error, flags] of [[0.05, []], [0.15, ['Permissive', 'Prune']], [0.6, ['Permissive', 'Prune']]] as const) {
    [made] = MeshoptSimplifier.simplifyWithAttributes(index, position, 3, attributes, 5, weights, null, target, error, [...flags] as Flags[])
    if (made.length <= target * 1.05) break
  }
  const moved = new Map<number, number>(), out = emptyShape()
  for (const i of made) {
    let at = moved.get(i)
    if (at === undefined) {
      at = moved.size
      moved.set(i, at)
      for (const [list, from, n] of [[out.position, shape.position, 3], [out.normal, shape.normal, 3], [out.uv, shape.uv, 2]] as const) for (let k = 0; k < n; k++) list.push(from[i * n + k] ?? 0)
    }
    out.index.push(at)
  }
  return out
}

function moved(shape: Shape, by: Matrix4): Shape {
  const out = { ...shape, position: [...shape.position], normal: [...shape.normal] }, p = new Vector3()
  for (let i = 0; i < out.position.length; i += 3) {
    p.fromArray(out.position, i).applyMatrix4(by).toArray(out.position, i)
    p.fromArray(out.normal, i).transformDirection(by).toArray(out.normal, i)
  }
  return out
}
const join2 = (shapes: Iterable<Shape>): Shape => {
  const out = emptyShape()
  for (const one of shapes) {
    const first = out.position.length / 3
    for (const key of ['position', 'normal', 'uv'] as const) for (const value of one[key]) out[key].push(value)
    for (const i of one.index) out.index.push(i + first)
  }
  return out
}
const size = (shape: Shape): number => shape.index.length / 3

/** La huella del archivo de la primera persona. */
export const sourceOf = async (path: string): Promise<string> => new Bun.CryptoHasher('sha256').update(await Bun.file(path).arrayBuffer()).digest('hex').slice(0, 16)

async function buildOne(name: string, bones: readonly string[]): Promise<void> {
  const source = join(process.env['AMON_FIRSTPERSON'] ?? join(ASSETS_DIR, 'models/firstperson'), `${name}.glb`)
  if (!existsSync(source)) throw new Error(`Falta ${source}`)
  const io = await gltfIO(), doc = await io.read(source), root = doc.getRoot()
  const nodeOf = (wanted: string): Node => need(root.listNodes().find((one) => one.getName() === wanted), `${wanted} en ${name}`)
  const clipOf = (wanted: string): Animation | null => root.listAnimations().find((one) => one.getName() === wanted) ?? null
  const drawn = need(root.listNodes().find((one) => one.getMesh() && one.getSkin()), `malla en ${name}`)
  const skin = need(drawn.getSkin(), 'esqueleto'), joints = skin.listJoints(), gun = nodeOf('gun')
  const inverse = need(skin.getInverseBindMatrices(), 'reposo')

  // De quién es cada hueso: el primero, subiendo, que se mueve aparte.
  const owner = (joint: Node | null): string => {
    for (let up = joint; up; up = up.getParentNode()) if (up === gun || bones.includes(up.getName())) return up.getName()
    return 'gun'
  }
  const owners = joints.map(owner)
  /** La malla está dibujada con el arma en su reposo: `bind` lleva una pieza a ese lugar. */
  const bind = new Map(joints.map((joint, i) => [joint.getName(), new Matrix4().fromArray(inverse.getElement(i, [])).invert()]))
  const gunBind = need(bind.get('gun'), 'reposo del arma')

  // El medio de cada palma: entre la palma y la punta de los dedos cerrados, que es por donde pasa la empuñadura.
  const still = poser(clipOf('idle'))
  const palm = (side: 'L' | 'R', at: (node: Node, time: number) => Matrix4, time: number): Vector3 => {
    const place = (bone: string): Vector3 => new Vector3().setFromMatrixPosition(at(nodeOf(`${side}_${bone}`), time))
    const flat = place('wrist').lerp(place('middle1'), 0.7), tips = place('middle3').add(place('ring3')).multiplyScalar(0.5)
    return flat.lerp(tips, 0.5).applyMatrix4(at(gun, time).invert())
  }
  /** Los ejes de una palma, iguales en cualquier esqueleto: a lo ancho (del índice al meñique), el que sale de ella y a lo largo. */
  const palmTurn = (side: 'L' | 'R', at: (node: Node, time: number) => Matrix4, time: number): Matrix4 => {
    const place = (bone: string): Vector3 => new Vector3().setFromMatrixPosition(at(nodeOf(`${side}_${bone}`), time))
    const along = place('middle1').sub(place('wrist')).normalize(), wide = place('pink1').sub(place('point1'))
    wide.addScaledVector(along, -wide.dot(along)).normalize()
    return new Matrix4().extractRotation(at(gun, time)).invert().multiply(new Matrix4().makeBasis(wide, along.clone().cross(wide), along))
  }
  // El arco va en la izquierda, con la cuerda y la flecha hacia la derecha. Las armas de fuego, en la derecha.
  const anchor = name === 'bow' ? 'L' : 'R'
  const grip = palm(anchor, still, 0), toGrip = new Matrix4().makeTranslation(grip.clone().negate())

  const whole = new Map<string, Shape>()
  const material = need(drawn.getMesh()?.listPrimitives()[0]?.getMaterial(), 'material')
  for (const primitive of drawn.getMesh()?.listPrimitives() ?? []) {
    const attribute = (semantic: string) => need(primitive.getAttribute(semantic), semantic)
    const P = attribute('POSITION'), N = attribute('NORMAL'), T = attribute('TEXCOORD_0'), J = attribute('JOINTS_0'), W = attribute('WEIGHTS_0')
    const index = need(primitive.getIndices()?.getArray(), 'índices')
    const of = Array.from({ length: P.getCount() }, (_, i) => {
      const weights: number[] = W.getElement(i, []), most = weights.indexOf(Math.max(...weights))
      return owners[J.getElement(i, [])[most] ?? 0] ?? 'gun'
    })
    const places = new Map<string, Map<number, number>>()
    for (let t = 0; t < index.length; t += 3) {
      const part = of[index[t] ?? 0] ?? 'gun'
      const into = whole.get(part) ?? emptyShape(), known = places.get(part) ?? new Map<number, number>()
      whole.set(part, into)
      places.set(part, known)
      for (let k = 0; k < 3; k++) {
        const i = index[t + k] ?? 0
        let at = known.get(i)
        if (at === undefined) {
          at = known.size
          known.set(i, at)
          into.position.push(...P.getElement(i, []))
          into.normal.push(...N.getElement(i, []))
          into.uv.push(...T.getElement(i, []))
        }
        into.index.push(at)
      }
    }
  }
  /** Cómo está una pieza respecto de la empuñadura. */
  const partAt = (part: string, at: (node: Node, time: number) => Matrix4, time: number): Matrix4 =>
    part === 'gun' ? toGrip.clone() : toGrip.clone().multiply(at(gun, time).invert()).multiply(at(nodeOf(part), time))
  /** En los ejes de cada pieza. */
  const own = new Map([...whole].map(([part, shape]) => [part, moved(shape, part === 'gun' ? gunBind.clone().invert() : need(bind.get(part), part).clone().invert())]))
  const rest = join2([...own].map(([part, shape]) => moved(shape, partAt(part, still, 0))))

  // De qué archivo salió: si la primera persona cambia y esto no, lo dice una prueba.
  const out = new Document(), buffer = out.createBuffer(), scene = out.createScene('escena').setExtras({ source: await sourceOf(source) }), look = out.createMaterial('gun')
  const accessor = (type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4', array: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) => out.createAccessor().setType(type).setArray(array).setBuffer(buffer)
  const add = (node: string, shape: Shape | null): Node => {
    const made = out.createNode(node)
    scene.addChild(made)
    if (!shape) return made
    return made.setMesh(out.createMesh(node).addPrimitive(out.createPrimitive().setMaterial(look)
      .setIndices(accessor('SCALAR', Uint32Array.from(shape.index))).setAttribute('POSITION', accessor('VEC3', Float32Array.from(shape.position)))
      .setAttribute('NORMAL', accessor('VEC3', Float32Array.from(shape.normal))).setAttribute('TEXCOORD_0', accessor('VEC2', Float32Array.from(shape.uv)))))
  }
  // De lejos no hay cartuchos adentro de los caños que ver. La flecha del arco va aparte: se ve cuando está puesta.
  const hidden = (part: string): boolean => /^(shell_|round)/.test(part) || part === 'arrow'
  const outside = join2([...own].filter(([part]) => !hidden(part)).map(([part, shape]) => moved(shape, partAt(part, still, 0))))
  const levels = WORLD_LIMITS.map((limit, i) => lighter(i > 0 || name === 'bow' ? outside : rest, limit, i > 0))
  levels.forEach((shape, i) => add(`LOD${i}`, shape))
  const share = Math.min(1, WORLD_PARTS_LIMIT / size(rest)), targets = new Map<string, Node>()
  const place = (node: Node, at: Matrix4): void => {
    const position = new Vector3(), rotation = new Quaternion()
    at.decompose(position, rotation, new Vector3())
    node.setTranslation(position.toArray()).setRotation(rotation.toArray())
  }
  for (const [part, shape] of own) {
    const node = add(`part_${part}`, lighter(shape, size(shape) * share, false))
    place(node, partAt(part, still, 0))
    if (part !== 'gun') targets.set(part, node)
  }
  for (const side of ['L', 'R'] as const) {
    const node = add(`hand_${side.toLowerCase()}`, null)
    const turn = palmTurn(side, still, 0)
    node.setTranslation(palm(side, still, 0).applyMatrix4(toGrip).toArray()).setRotation(new Quaternion().setFromRotationMatrix(turn).toArray())
    if (side === 'L') {
      // Hacia dónde apunta cada falange, en los ejes de la palma. Los huesos del autor van hacia −Z.
      const toPalm = turn.clone().invert().multiply(new Matrix4().extractRotation(still(gun, 0)).invert())
      for (const [ours, theirs] of [['index', 'point'], ['middle', 'middle'], ['ring', 'ring'], ['pinky', 'pink'], ['thumb', 'thumb']] as const) for (const k of [1, 2, 3]) {
        const way = new Vector3(0, 0, -1).transformDirection(still(nodeOf(`L_${theirs}${k}`), 0)).transformDirection(toPalm)
        node.addChild(out.createNode(`l_${ours}${k}`).setTranslation(way.toArray()))
      }
    }
    targets.set(side, node)
  }
  for (const clip of CLIPS) {
    const animation = clipOf(clip)
    if (!animation) continue
    const at = poser(animation), seconds = Math.max(...animation.listSamplers().map((one) => need(one.getInput(), 'tiempos').getMax([])[0] ?? 0))
    const frames = Math.round(seconds * FPS), times = accessor('SCALAR', Float32Array.from({ length: frames + 1 }, (_, i) => i * seconds / frames))
    const track = out.createAnimation(clip)
    const channel = (node: Node, path: 'translation' | 'rotation', values: number[]): void => {
      const sampler = out.createAnimationSampler().setInput(times).setOutput(accessor(path === 'rotation' ? 'VEC4' : 'VEC3', Float32Array.from(values)))
      track.addSampler(sampler).addChannel(out.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler))
    }
    for (const [part, node] of targets) {
      const hand = part === 'L' || part === 'R', positions: number[] = [], rotations: number[] = [], last = new Quaternion()
      for (let i = 0; i <= frames; i++) {
        const time = i * seconds / frames
        const position = new Vector3(), rotation = new Quaternion()
        if (hand) {
          position.copy(palm(part, at, time).applyMatrix4(toGrip))
          rotation.setFromRotationMatrix(palmTurn(part, at, time))
        } else partAt(part, at, time).decompose(position, rotation, new Vector3())
        if (i > 0 && rotation.dot(last) < 0) rotation.set(-rotation.x, -rotation.y, -rotation.z, -rotation.w)
        last.copy(rotation)
        positions.push(...position.toArray())
        rotations.push(...rotation.toArray())
      }
      channel(node, 'translation', positions)
      channel(node, 'rotation', rotations)
    }
  }

  const raw = ensureDir(rawDir(`world-${name}`))
  for (const [kind, texture] of [['color', material.getBaseColorTexture()], ['normal', material.getNormalTexture()], ['orm', material.getMetallicRoughnessTexture()]] as const) {
    await sharp(need(texture?.getImage(), `${kind} de ${name}`)).resize(TEXTURE, TEXTURE, { fit: 'inside' }).png({ compressionLevel: 3 }).toFile(join(raw, `gun.${kind}.png`))
  }
  await io.write(join(raw, `${name}.glb`), out)
  await packModel(join(raw, `${name}.glb`), join(ASSETS_DIR, WORLD_DIR, `${name}.glb`), { textureSize: { gun: TEXTURE }, steps: { position: 8192, uv: 4096, normal: 256 }, resample: true, hideFar: true })
  const mm = (v: Vector3): string => v.toArray().map((n) => Math.round(n * 1000)).join(' ')
  console.log(`${name}: ${levels.map(size).join('/')} · piezas ${[...own].map(([part, shape]) => `${part} ${size(shape)}`).join(', ')} · palma derecha ${mm(grip)} mm, izquierda ${mm(palm('L', still, 0).applyMatrix4(toGrip))} mm`)
}

export async function buildWorldArms(): Promise<void> {
  await MeshoptSimplifier.ready
  const only = process.env['AMON_ASSETS_SOLO']?.split(',')
  for (const [name, bones] of Object.entries(WORLD_ARMS)) if (!only || only.includes(name)) await buildOne(name, bones)
}

if (import.meta.main) await buildWorldArms()

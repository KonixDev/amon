/** Arma el `.glb` de los brazos y el de cada arma: ver `rig.ts` para el esqueleto y `weapons.ts` para los cortes de cada una. */
import { join } from 'node:path'
import { Document, type Node, type Primitive } from '@gltf-transform/core'
import { resample } from '@gltf-transform/functions'
import sharp from 'sharp'
import { Matrix4, Vector3 } from 'three'
import { rawDir } from '../blender.ts'
import { gltfIO } from '../glb.ts'
import { ensureDir } from '../paths.ts'
import { ARM_BONES, type Frame, METERS, type Pose, type Rest, type Skeleton, dressArms, gunToGame, matrixOf, need, pointsToGame, pose, relate, toGame, toLocals } from './rig.ts'
import { type Geometry, type Source, geometryOf, plain } from './source.ts'

export const FPS = 30

export interface Skinned extends Geometry { joints: number[]; weights: number[] }
export const emptyMesh = (): Skinned => ({ position: [], normal: [], uv: [], index: [], joints: [], weights: [] })

export function append(into: Skinned, piece: Geometry, joints: readonly number[] | number, weights?: readonly number[]): void {
  const first = into.position.length / 3, count = piece.position.length / 3
  for (const key of ['position', 'normal', 'uv'] as const) for (const value of piece[key]) into[key].push(value)
  for (const i of piece.index) into.index.push(i + first)
  if (typeof joints === 'number') for (let i = 0; i < count; i++) { into.joints.push(joints, 0, 0, 0); into.weights.push(1, 0, 0, 0) }
  else { for (const joint of joints) into.joints.push(joint); for (const weight of weights ?? []) into.weights.push(weight) }
}

export interface Bone { name: string; parent: string | null; /** Reposo de la malla, en los ejes de la malla. */ bind: Pose; /** Cómo queda sin clip, respecto del padre. */ local: Pose }
export interface Clip { name: string; seconds: number; /** Por hueso, una pose local por cuadro. */ frames: ReadonlyMap<string, readonly Pose[]>; events: Readonly<Record<string, number>> }
export interface Marker { name: string; parent: string; at: Vector3 }

/** Un esqueleto, una malla y sus clips. Los mapas van al lado, con el nombre del material (`packModel` los engancha). */
export async function writeRigged(file: string, material: string, mesh: Skinned, bones: readonly Bone[], clips: readonly Clip[], markers: readonly Marker[]): Promise<void> {
  const doc = new Document()
  const buffer = doc.createBuffer(), scene = doc.createScene('escena'), root = doc.createNode('root')
  scene.addChild(root)
  const accessor = (type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4', array: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>): ReturnType<Document['createAccessor']> =>
    doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
  const nodes = new Map<string, Node>()
  for (const { name, parent, local } of bones) {
    const node = doc.createNode(name).setTranslation(local.position.toArray()).setRotation(local.rotation.toArray())
    ;(parent === null ? root : need(nodes, parent)).addChild(node)
    nodes.set(name, node)
  }
  for (const { name, parent, at } of markers) need(nodes, parent).addChild(doc.createNode(name).setTranslation(at.toArray()))
  const skin = doc.createSkin('skin').setInverseBindMatrices(accessor('MAT4', Float32Array.from(bones.flatMap(({ bind }) => matrixOf(bind).invert().elements))))
  for (const { name } of bones) skin.addJoint(need(nodes, name))
  const primitive = doc.createPrimitive().setMaterial(doc.createMaterial(material))
    .setIndices(accessor('SCALAR', Uint32Array.from(mesh.index)))
    .setAttribute('POSITION', accessor('VEC3', Float32Array.from(mesh.position)))
    .setAttribute('NORMAL', accessor('VEC3', Float32Array.from(mesh.normal)))
    .setAttribute('TEXCOORD_0', accessor('VEC2', Float32Array.from(mesh.uv)))
    .setAttribute('JOINTS_0', accessor('VEC4', Uint8Array.from(mesh.joints)))
    .setAttribute('WEIGHTS_0', accessor('VEC4', Float32Array.from(mesh.weights)))
  root.addChild(doc.createNode('LOD0').setMesh(doc.createMesh('LOD0').addPrimitive(primitive)).setSkin(skin))
  for (const { name, seconds, frames, events } of clips) {
    const animation = doc.createAnimation(name).setExtras({ events, seconds })
    for (const [bone, poses] of frames) {
      const node = need(nodes, bone), rest = bones.find((one) => one.name === bone)?.local ?? pose()
      const times = accessor('SCALAR', Float32Array.from(poses, (_, i) => poses.length > 1 ? i * seconds / (poses.length - 1) : 0))
      // El canal que no se mueve de como está el nodo no dice nada.
      if (poses.some(({ position }) => position.distanceTo(rest.position) > 2e-5)) {
        const sampler = doc.createAnimationSampler().setInput(times).setOutput(accessor('VEC3', Float32Array.from(poses.flatMap(({ position }) => position.toArray()))))
        animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath('translation').setSampler(sampler))
      }
      if (poses.some(({ rotation }) => rotation.angleTo(rest.rotation) > 2e-4)) {
        const turns = poses.map(({ rotation }) => rotation.clone().normalize())
        turns.forEach((turn, i) => { const before = turns[i - 1]; if (before && before.dot(turn) < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w) })
        const sampler = doc.createAnimationSampler().setInput(times).setOutput(accessor('VEC4', Float32Array.from(turns.flatMap((turn) => turn.toArray()))))
        animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath('rotation').setSampler(sampler))
      }
    }
  }
  await doc.transform(resample({ tolerance: 1e-4 }))
  await (await gltfIO()).write(file, doc)
}

/** Los brazos del juego: la malla y el reposo que comparten las cuatro primeras armas del autor. */
export interface Arms { rest: Rest; bones: readonly Bone[] }
export const ARMS_FRAME: Frame = { eye: new Vector3(), meters: METERS }

/** Reposo de los brazos de un autor, con los nombres y los ejes del juego. */
export function bindOf(source: Source, skeleton: Skeleton): Rest {
  const bind = source.bindPose(skeleton.names?.L_wrist ?? 'L_wrist')
  return new Map(ARM_BONES.map(([name]) => [name, toGame(need(bind, skeleton.names?.[name] ?? name), ARMS_FRAME)]))
}

export function armsOf(source: Source): Arms {
  const rest = bindOf(source, {})
  const locals = toLocals(rest, new Map(ARM_BONES))
  return { rest, bones: ARM_BONES.map(([name, parent]) => ({ name, parent, bind: need(rest, name), local: need(locals, name) })) }
}

/** Malla con piel del autor llevada al reposo del juego: cada punto va con los huesos que lo mueven. */
export function armsMesh(source: Source, arms: Arms, skeleton: Skeleton = {}): Skinned {
  const out = emptyMesh()
  const node = source.doc.getRoot().listNodes().find((one) => one.getSkin()?.listJoints().some((joint) => plain(joint.getName()) === 'L_wrist'))
  const skin = node?.getSkin(), bind = bindOf(source, skeleton), turns = relate(bind, arms.rest, skeleton)
  if (!node || !skin) throw new Error('Sin malla de brazos')
  const names = skin.listJoints().map((joint) => plain(joint.getName()))
  const to = names.map((name) => { const at = ARM_BONES.findIndex(([bone]) => bone === name); return at })
  // Del reposo del autor al del juego. Con los mismos brazos es solo el cambio de ejes.
  const move = names.map((name, i) => {
    if ((to[i] ?? -1) < 0) return null
    const from = need(bind, name)
    return matrixOf(need(arms.rest, name)).multiply(matrixOf(pose(from.position, from.rotation.clone().multiply(need(turns, name)))).invert()).multiply(pointsToGame(ARMS_FRAME))
  })
  for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
    const piece = geometryOf(primitive, new Matrix4())
    const J = primitive.getAttribute('JOINTS_0'), W = primitive.getAttribute('WEIGHTS_0')
    const joints: number[] = [], weights: number[] = [], p = new Vector3(), n = new Vector3()
    for (let i = 0; i < piece.position.length / 3; i++) {
      const js = J?.getElement(i, []) ?? [], ws = W?.getElement(i, []) ?? []
      const used = js.map((joint, k) => ({ joint, weight: ws[k] ?? 0 })).filter(({ weight }) => weight > 1e-3)
      const total = used.reduce((sum, { weight }) => sum + weight, 0)
      const at = new Vector3(), normal = new Vector3()
      p.fromArray(piece.position, i * 3); n.fromArray(piece.normal, i * 3)
      for (const { joint, weight } of used) {
        const matrix = move[joint]
        if (!matrix) throw new Error(`La malla usa el hueso ${names[joint] ?? '?'}, que no se lleva`)
        at.addScaledVector(p.clone().applyMatrix4(matrix), weight / total)
        normal.addScaledVector(n.clone().transformDirection(matrix), weight / total)
      }
      at.toArray(piece.position, i * 3); normal.normalize().toArray(piece.normal, i * 3)
      for (let k = 0; k < 4; k++) { joints.push(to[used[k]?.joint ?? -1] ?? 0); weights.push((used[k]?.weight ?? 0) / total) }
    }
    append(out, piece, joints, weights)
  }
  return out
}

/** Malla del arma que se dobla: cada punto pasa del reposo del autor al del arma, hueso por hueso. */
export function bent(primitive: Primitive, names: readonly string[], own: ReadonlyMap<string, Matrix4>, find: (bone: string) => { joint: number; bind: Pose } | null, frame: Frame): [Geometry, number[], number[]] {
  const piece = geometryOf(primitive, new Matrix4())
  const J = primitive.getAttribute('JOINTS_0'), W = primitive.getAttribute('WEIGHTS_0')
  const bones = names.map((name) => {
    const found = find(name)
    return found && { joint: found.joint, move: matrixOf(found.bind).multiply(matrixOf(gunToGame(need(own, name), frame)).invert()).multiply(pointsToGame(frame)) }
  })
  const joints: number[] = [], weights: number[] = []
  for (let i = 0; i < piece.position.length / 3; i++) {
    const p = new Vector3().fromArray(piece.position, i * 3), n = new Vector3().fromArray(piece.normal, i * 3)
    const at = new Vector3(), normal = new Vector3(), ws = W?.getElement(i, []) ?? []
    const used = (J?.getElement(i, []) ?? []).flatMap((joint, k) => (ws[k] ?? 0) > 1e-3 ? [{ bone: bones[joint], name: names[joint], weight: ws[k] ?? 0 }] : [])
    const total = used.reduce((sum, { weight }) => sum + weight, 0)
    for (const { bone, name, weight } of used) {
      if (!bone) throw new Error(`El arma usa el hueso ${name ?? '?'}, que no se lleva`)
      at.addScaledVector(p.clone().applyMatrix4(bone.move), weight / total)
      normal.addScaledVector(n.clone().transformDirection(bone.move), weight / total)
    }
    at.toArray(piece.position, i * 3); normal.normalize().toArray(piece.normal, i * 3)
    for (let k = 0; k < 4; k++) { joints.push(used[k]?.bone?.joint ?? 0); weights.push((used[k]?.weight ?? 0) / total) }
  }
  return [piece, joints, weights]
}

/** Contesta cómo están los brazos del autor en un cuadro, en los ejes del juego y con los huesos del juego. */
export function armsReader(source: Source, arms: Arms, frame: Frame, clip: string, skeleton: Skeleton = {}): (time: number) => Map<string, Pose> {
  const animation = source.clip(clip), turns = relate(bindOf(source, skeleton), arms.rest, skeleton)
  const nodes = ARM_BONES.map(([name]) => [name, source.node(skeleton.names?.[name] ?? name)] as const)
  return (time) => dressArms(new Map(nodes.map(([name, node]) => [name, toGame(source.world(node, animation, time), frame)])), arms.rest, turns, skeleton)
}

/**
 * Guarda los mapas de un material con el nombre que busca `packModel`. En los originales el metal y la rugosidad pueden venir
 * apagados por un factor, y la oclusión faltar: acá quedan ya escritos en la imagen.
 */
export async function saveMaps(source: Source, material: string, dir: string, as: string): Promise<void> {
  const found = source.doc.getRoot().listMaterials().find((one) => one.getName() === material)
  if (!found) throw new Error(`No está el material ${material}`)
  for (const [kind, texture] of [['color', found.getBaseColorTexture()], ['normal', found.getNormalTexture()]] as const) {
    const image = texture?.getImage()
    if (image) await sharp(image).removeAlpha().png({ compressionLevel: 3 }).toFile(join(dir, `${as}.${kind}.png`))
  }
  const orm = found.getMetallicRoughnessTexture()?.getImage()
  if (!orm) throw new Error(`${material} sin rugosidad`)
  const gain = [found.getOcclusionTexture() ? 1 : 0, found.getRoughnessFactor(), found.getMetallicFactor()]
  await sharp(orm).removeAlpha().linear(gain, [found.getOcclusionTexture() ? 0 : 255, 0, 0]).png({ compressionLevel: 3 }).toFile(join(dir, `${as}.orm.png`))
}

export const rawOf = (name: string): string => ensureDir(rawDir(`firstperson-${name}`))

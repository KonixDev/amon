/**
 * Armas elegidas de C-1739 que llegan sin huesos ni animación: se les pone el modelo estático en el esqueleto y los
 * clips de un arma animada del mismo tipo (`donor`), alineado por la empuñadura, las miras y la boca.
 *
 * El archivo de salida tiene el mismo contrato que los demás de `models/firstperson/` (`rig.ts`, `weapons.ts`): brazos
 * comunes, huesos del arma, clips, marcadores y una malla con piel. La malla nueva va entera al hueso `gun`: las piezas
 * del donante siguen en el esqueleto y en los clips, pero el modelo estático no viene partido.
 */
import { join } from 'node:path'
import { Document, type Accessor, type Node } from '@gltf-transform/core'
import sharp from 'sharp'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { ELEGIDOS, OBJAVERSE_GLBS } from '../elegidos.ts'
import { gltfIO, packModel } from '../glb.ts'
import { CACHE_DIR, ASSETS_DIR } from '../paths.ts'
import { download } from '../polyhaven.ts'
import { type Bone, append, emptyMesh, rawOf } from './convert.ts'
import { pose } from './rig.ts'
import { geometryOf, type Geometry } from './source.ts'

export interface AdaptedSpec {
  donor: 'shotgun' | 'smg' | 'bolt_rifle' | 'assault_rifle'
  /** UID del elegido en `elegidos.ts`. */
  uid: string
  /** Grado de giro alrededor de Y para llevar el modelo al eje del juego. */
  rotateY: number
  scale: number
  /** Punto del modelo original y su equivalente en los ejes del juego. */
  from: readonly [number, number, number]
  to: readonly [number, number, number]
  markers: { sight_rear: readonly [number, number, number]; sight_front: readonly [number, number, number]; muzzle: readonly [number, number, number] }
  textureSize?: number
}

export const ADAPTED: Readonly<Record<string, AdaptedSpec>> = {
  double_barrel: {
    donor: 'shotgun', uid: 'f608de1a0c594297908d6a300832ee73', rotateY: 90, scale: 0.416,
    // El corte de los caños cae donde abre la recortada: más atrás, al quebrarse se separan de la culata.
    from: [-0.08, 0, 0], to: [0, -0.012, -0.0565],
    markers: { sight_rear: [0, 0.092, -0.1787], sight_front: [0, 0.087, -0.4686], muzzle: [0, 0.066, -0.506] }, textureSize: 1024,
  },
  sten_mk5: {
    donor: 'smg', uid: '746a00d1a1bd4278927839fdc903dff6', rotateY: 0, scale: 0.99,
    from: [0, 0, 0.18], to: [0, 0.093, 0.045],
    markers: { sight_rear: [0, 0.133, 0.02], sight_front: [0, 0.130, -0.365], muzzle: [0, 0.093, -0.4271] }, textureSize: 1024,
  },
  hunting_rifle: {
    donor: 'bolt_rifle', uid: '5df7cc598b134b1cb19d41669df05c4b', rotateY: 0, scale: 0.575,
    // La culata, a la altura de las manos: más abajo, agarran la mira telescópica.
    from: [0, 0, 0.42], to: [0, 0.05, 0.049],
    // La lente es opaca: se apunta por arriba del tubo, o taparía el blanco.
    markers: { sight_rear: [0, 0.168, 0.107], sight_front: [0, 0.168, -0.272], muzzle: [0, 0.091, -0.768] }, textureSize: 1024,
  },
  sg553: {
    donor: 'assault_rifle', uid: '92a2efa3086b4eec8ee93b910ce77aa1', rotateY: 0, scale: 0.0019,
    from: [0, 42, 60], to: [0, 0.072, 0.012],
    markers: { sight_rear: [0, 0.1175, -0.0414], sight_front: [0, 0.121, -0.3364], muzzle: [0, 0.072, -0.4364] }, textureSize: 1024,
  },
}
export type AdaptedName = keyof typeof ADAPTED

/** Agrupa los triángulos por pieza según el centro de cada uno; cada pieza mantiene sus vértices sin estirar. */
function splitParts(g: Geometry, partOf: (at: Vector3) => string): Map<string, Geometry> {
  const out = new Map<string, Geometry>(), p = new Vector3()
  for (let t = 0; t < g.index.length; t += 3) {
    const ids = [g.index[t] ?? 0, g.index[t + 1] ?? 0, g.index[t + 2] ?? 0]
    p.set(0, 0, 0)
    for (const id of ids) p.x += (g.position[id * 3] ?? 0) / 3, p.y += (g.position[id * 3 + 1] ?? 0) / 3, p.z += (g.position[id * 3 + 2] ?? 0) / 3
    const part = partOf(p)
    let one = out.get(part)
    if (!one) { one = { position: [], normal: [], uv: [], index: [] }; out.set(part, one) }
    for (const id of ids) {
      const at = one.position.length / 3
      one.position.push(g.position[id * 3] ?? 0, g.position[id * 3 + 1] ?? 0, g.position[id * 3 + 2] ?? 0)
      one.normal.push(g.normal[id * 3] ?? 0, g.normal[id * 3 + 1] ?? 0, g.normal[id * 3 + 2] ?? 0)
      one.uv.push(g.uv[id * 2] ?? 0, g.uv[id * 2 + 1] ?? 0)
      one.index.push(at)
    }
  }
  return out
}

const STEPS = { position: 8192, uv: 8192, normal: 256 } as const

async function sourceOf(uid: string): Promise<string> {
  const entry = ELEGIDOS.find((one) => one.id === uid)
  if (!entry || entry.fuente.tipo !== 'objaverse') throw new Error(`Falta el elegido ${uid}`)
  return download(`${OBJAVERSE_GLBS}${entry.fuente.ruta}`, join(CACHE_DIR, 'objaverse', `${uid}.glb`))
}

const quat = (q: readonly number[]): Quaternion => new Quaternion(q[0] ?? 0, q[1] ?? 0, q[2] ?? 0, q[3] ?? 1).normalize()

/** Copia los huesos, marcadores y clips del donante y le cambia la malla por la del modelo estático. */
async function adaptOne(name: AdaptedName, spec: AdaptedSpec): Promise<void> {
  const io = await gltfIO()
  const donorPath = join(ASSETS_DIR, 'models/firstperson', `${spec.donor}.glb`)
  const staticPath = await sourceOf(spec.uid)
  const [donor, chosen] = await Promise.all([io.read(donorPath), io.read(staticPath)])

  // —— La malla estática, en los ejes del arma ——
  const matrix = new Matrix4().makeTranslation(...spec.to)
    .multiply(new Matrix4().makeScale(spec.scale, spec.scale, spec.scale))
    .multiply(new Matrix4().makeRotationY(spec.rotateY * Math.PI / 180))
    .multiply(new Matrix4().makeTranslation(-spec.from[0], -spec.from[1], -spec.from[2]))
  const staticRoot = chosen.getRoot()
  let material = staticRoot.listMaterials()[0] ?? null
  for (const node of staticRoot.listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    for (const primitive of mesh.listPrimitives()) { const found = primitive.getMaterial(); if (found?.getBaseColorTexture()) material = found }
  }
  if (!material) throw new Error(`${name}: el modelo elegido no tiene material`)

  const donorRoot = donor.getRoot()
  const meshNode = donorRoot.listNodes().find((node) => node.getMesh() && node.getSkin())
  const skin = meshNode?.getSkin()
  if (!meshNode || !skin) throw new Error(`${name}: el donante ${spec.donor} no tiene malla con piel`)
  const joints = skin.listJoints()
  const jointIndex = new Map(joints.map((joint, i) => [joint, i]))
  const gunAt = jointIndex.get(donorRoot.listNodes().find((node) => node.getName() === 'gun') ?? (undefined as unknown as Node))
  if (gunAt === undefined) throw new Error(`${name}: falta el hueso gun en ${spec.donor}`)

  const mesh = emptyMesh()
  const partOf = (at: Vector3): string => {
    if (name === 'double_barrel') return at.z < -0.115 ? 'barrels' : 'gun'
    if (name === 'sten_mk5') return at.x < -0.02 && at.z < -0.1 ? 'mag' : 'gun'
    if (name === 'hunting_rifle') return at.z > -0.15 && at.z < -0.05 && at.y < 0.05 ? 'mag' : 'gun'
    if (name === 'sg553') return at.z < -0.085 && at.y < 0.04 ? 'mag' : 'gun'
    return 'gun'
  }
  const jointOf = (part: string): number => jointIndex.get(donorRoot.listNodes().find((node) => node.getName() === part) ?? (undefined as unknown as Node)) ?? gunAt
  for (const node of staticRoot.listNodes()) {
    const drawn = node.getMesh()
    if (!drawn) continue
    const world = new Matrix4().fromArray(node.getWorldMatrix())
    const place = matrix.clone().multiply(world)
    for (const primitive of drawn.listPrimitives()) {
      const piece = geometryOf(primitive, place)
      for (const [part, grouped] of splitParts(piece, partOf)) append(mesh, grouped, jointOf(part))
    }
  }

  // —— Documento nuevo: huesos, marcadores, piel, clips y malla ——
  const out = new Document()
  const buffer = out.createBuffer(), scene = out.createScene('escena'), root = out.createNode('root')
  scene.addChild(root)
  const nodeOf = new Map<Node, Node>()
  const nodes = new Map<string, Node>()
  const accessor = (type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4', array: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>): Accessor =>
    out.createAccessor().setType(type).setArray(array).setBuffer(buffer)

  const bones: Bone[] = []
  for (const joint of joints) {
    const name = joint.getName()
    let parent: Node | null = joint.getParentNode()
    while (parent && !jointIndex.has(parent)) parent = parent.getParentNode()
    const local = pose(new Vector3(...joint.getTranslation()), quat(joint.getRotation()))
    const inverse = skin.getInverseBindMatrices()
    const at = jointIndex.get(joint) ?? 0
    const bindMatrix = new Matrix4().fromArray(inverse?.getElement(at, []) ?? []).invert()
    const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3()
    bindMatrix.decompose(position, rotation, scale)
    bones.push({ name, parent: parent?.getName() ?? null, bind: pose(position, rotation), local })
    const node = out.createNode(name).setTranslation(local.position.toArray()).setRotation(local.rotation.toArray())
    ;(parent ? nodes.get(parent.getName()) : root)?.addChild(node)
    nodes.set(name, node)
    nodeOf.set(joint, node)
  }

  // Los marcadores que cuelgan de los huesos (las miras, la boca, la perilla del cerrojo).
  const MARKERS = new Set(['sight_rear', 'sight_front', 'muzzle'])
  for (const node of donorRoot.listNodes()) {
    if (jointIndex.has(node) || node === meshNode || node.getMesh()) continue
    if (node.getName() === 'root' || node.getName() === '') continue
    const over = MARKERS.has(node.getName()) ? spec.markers[node.getName() as keyof AdaptedSpec['markers']] : undefined
    const move = node.getTranslation()
    const translation: [number, number, number] = over ? [over[0], over[1], over[2]] : [move[0] ?? 0, move[1] ?? 0, move[2] ?? 0]
    const created = out.createNode(node.getName()).setTranslation(translation).setRotation(node.getRotation())
    const parent = node.getParentNode()
    ;(parent && nodeOf.has(parent) ? nodeOf.get(parent) : root)?.addChild(created)
    nodeOf.set(node, created)
  }

  const primer = out.createSkin('skin').setInverseBindMatrices(accessor('MAT4', Float32Array.from(bones.flatMap(({ bind }) => new Matrix4().compose(bind.position, bind.rotation, new Vector3(1, 1, 1)).invert().elements))))
  for (const bone of bones) primer.addJoint(nodes.get(bone.name) ?? (undefined as unknown as Node))

  const primitive = out.createPrimitive().setMaterial(out.createMaterial('gun'))
    .setIndices(accessor('SCALAR', Uint32Array.from(mesh.index)))
    .setAttribute('POSITION', accessor('VEC3', Float32Array.from(mesh.position)))
    .setAttribute('NORMAL', accessor('VEC3', Float32Array.from(mesh.normal)))
    .setAttribute('TEXCOORD_0', accessor('VEC2', Float32Array.from(mesh.uv)))
    .setAttribute('JOINTS_0', accessor('VEC4', Uint8Array.from(mesh.joints)))
    .setAttribute('WEIGHTS_0', accessor('VEC4', Float32Array.from(mesh.weights)))
  root.addChild(out.createNode('LOD0').setMesh(out.createMesh('LOD0').addPrimitive(primitive)).setSkin(primer))

  // Los clips, copiados con sus tiempos y sus curvas.
  for (const animation of donorRoot.listAnimations()) {
    const copy = out.createAnimation(animation.getName())
    const extras = animation.getExtras() as { events?: Record<string, number>; seconds?: number } | undefined
    if (extras) copy.setExtras(extras)
    for (const channel of animation.listChannels()) {
      const from = channel.getTargetNode(), sampler = channel.getSampler(), path = channel.getTargetPath()
      if (!from || !sampler || !path) continue
      const target = nodeOf.get(from)
      if (!target) continue
      const input = sampler.getInput()?.getArray(), output = sampler.getOutput()?.getArray()
      if (!input || !output) continue
      const time = accessor('SCALAR', Float32Array.from(input as ArrayLike<number>))
      const value = accessor(path === 'rotation' ? 'VEC4' : 'VEC3', Float32Array.from(output as ArrayLike<number>))
      const track = out.createAnimationSampler().setInput(time).setOutput(value)
      if (sampler.getInterpolation()) track.setInterpolation(sampler.getInterpolation())
      copy.addSampler(track).addChannel(out.createAnimationChannel().setTargetNode(target).setTargetPath(path).setSampler(track))
    }
  }

  // —— Los mapas del modelo elegido, en la hoja que pide `packModel` ——
  const raw = rawOf(name)
  const size = spec.textureSize ?? 1024
  const base = material.getBaseColorTexture()?.getImage()
  const normal = material.getNormalTexture()?.getImage()
  const orm = material.getMetallicRoughnessTexture()?.getImage()
  if (!base || !normal || !orm) throw new Error(`${name}: faltan mapas del material ${material.getName()}`)
  // Si el autor trae oclusión (en la misma imagen o aparte), su canal rojo se conserva como en `saveMaps`.
  const occluded = material.getOcclusionTexture() !== null
  const gain = [occluded ? 1 : 0, material.getRoughnessFactor(), material.getMetallicFactor()]
  await Promise.all([
    sharp(base).removeAlpha().resize(size, size, { fit: 'fill' }).png({ compressionLevel: 3 }).toFile(join(raw, 'gun.color.png')),
    sharp(normal).removeAlpha().resize(size, size, { fit: 'fill' }).png({ compressionLevel: 3 }).toFile(join(raw, 'gun.normal.png')),
    sharp(orm).removeAlpha().resize(size, size, { fit: 'fill' }).linear(gain, [occluded ? 0 : 255, 0, 0]).png({ compressionLevel: 3 }).toFile(join(raw, 'gun.orm.png')),
  ])
  const rawFile = join(raw, `${name}.glb`)
  await io.write(rawFile, out)
  await packModel(rawFile, join(ASSETS_DIR, 'models/firstperson', `${name}.glb`), { textureSize: { gun: size }, steps: STEPS })
  console.log(`adaptada ${name}: ${spec.uid} sobre ${spec.donor}`)
}

export async function buildAdapted(only?: readonly string[]): Promise<void> {
  for (const [name, spec] of Object.entries(ADAPTED)) {
    if (only && !only.includes(name)) continue
    await adaptOne(name as AdaptedName, spec)
  }
}

export const ADAPTED_NAMES: readonly AdaptedName[] = Object.keys(ADAPTED) as AdaptedName[]

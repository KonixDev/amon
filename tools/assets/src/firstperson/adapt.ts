/**
 * Armas elegidas de C-1739 que llegan sin huesos ni animación: se les pone el modelo estático en el esqueleto y los
 * clips de un arma animada del mismo tipo (`donor`), alineado por la empuñadura, las miras y la boca.
 *
 * El archivo de salida tiene el mismo contrato que los demás de `models/firstperson/` (`rig.ts`, `weapons.ts`): brazos
 * comunes, huesos del arma, clips, marcadores y una malla con piel. La malla se parte en las cáscaras sueltas que trae
 * (cargador, cerrojo, manija) y cada una va a su hueso; las poses que no le calzan a este modelo se corrigen en `retakes.ts`.
 */
import { join } from 'node:path'
import sharp from 'sharp'
import { Matrix4, Vector3 } from 'three'
import { ELEGIDOS, OBJAVERSE_GLBS } from '../elegidos.ts'
import { gltfIO, packModel } from '../glb.ts'
import { CACHE_DIR, ASSETS_DIR } from '../paths.ts'
import { download } from '../polyhaven.ts'
import { type Box, Donor, addTo, splitShells } from './borrow.ts'
import { type Bone, type Clip, FPS, type Marker, append, emptyMesh, rawOf, writeRigged } from './convert.ts'
import { seating } from './limbs.ts'
import { RETAKES } from './retakes.ts'
import { type Pose, need, pose, toLocals } from './rig.ts'
import { type Geometry, geometryOf } from './source.ts'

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
  /** Dónde queda en la cadera, desde el ojo: el `hip` de su planilla en `blood/entities/fp_<arma>.blood`. */
  hip: readonly [number, number, number]
  /** La perilla del cerrojo, desde su hueso. */
  knob?: readonly [number, number, number]
  markers: { sight_rear: readonly [number, number, number]; sight_front: readonly [number, number, number]; muzzle: readonly [number, number, number] }
  textureSize?: number
}

export const ADAPTED: Readonly<Record<string, AdaptedSpec>> = {
  double_barrel: {
    donor: 'shotgun', uid: 'f608de1a0c594297908d6a300832ee73', rotateY: 90, scale: 0.416,
    // El corte de los caños cae donde abre la recortada: más atrás, al quebrarse se separan de la culata.
    from: [-0.08, 0, 0], to: [0, -0.012, -0.0565],
    hip: [0.10, -0.165, -0.30],
    markers: { sight_rear: [0, 0.092, -0.1787], sight_front: [0, 0.087, -0.4686], muzzle: [0, 0.066, -0.506] }, textureSize: 1024,
  },
  sten_mk5: {
    donor: 'smg', uid: '746a00d1a1bd4278927839fdc903dff6', rotateY: 0, scale: 0.99,
    from: [0, 0, 0.18], to: [0, 0.093, -0.010],
    hip: [0.10, -0.185, -0.33],
    markers: { sight_rear: [0, 0.133, -0.035], sight_front: [0, 0.130, -0.420], muzzle: [0, 0.093, -0.482] }, textureSize: 1024,
  },
  hunting_rifle: {
    donor: 'bolt_rifle', uid: '5df7cc598b134b1cb19d41669df05c4b', rotateY: 0, scale: 0.575,
    // La culata, a la altura de las manos: más abajo, agarran la mira telescópica.
    from: [0, 0, 0.42], to: [0, 0.05, 0.049],
    hip: [0.115, -0.165, -0.30], knob: [0.022, -0.0215, 0.0585],
    // Por el medio de la mira telescópica.
    markers: { sight_rear: [0, 0.1295, 0.107], sight_front: [0, 0.1295, -0.272], muzzle: [0, 0.091, -0.768] }, textureSize: 1024,
  },
  sg553: {
    donor: 'assault_rifle', uid: '92a2efa3086b4eec8ee93b910ce77aa1', rotateY: 0, scale: 0.0019,
    from: [0, 42, 60], to: [0, 0.072, 0.012],
    hip: [0.10, -0.17, -0.30],
    markers: { sight_rear: [0, 0.1225, 0.006], sight_front: [0, 0.1245, -0.327], muzzle: [0, 0.072, -0.4364] }, textureSize: 1024,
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

/** De qué pieza es cada cáscara suelta del modelo, por su caja; lo que no se mueve aparte va con el arma. */
const PIECES: Readonly<Record<string, (box: Box) => string>> = {
  // El tubo del cargador con sus dos tapas; y la manija.
  sten_mk5: ({ lo, hi }) => lo.x < -0.25 ? 'mag' : hi.x > 0.035 ? 'bolt' : 'gun',
  // El cerrojo entero y su perilla; y el cargador.
  hunting_rifle: ({ lo, hi }) => lo.y > 0.06 && hi.y < 0.105 && lo.z > -0.13 && hi.z < 0.06 ? 'bolt' : lo.y < 0 && lo.z > -0.13 && hi.z < -0.06 ? 'mag' : 'gun',
  // La manija y la chapa que tapa la ventana de las vainas; y el cargador.
  sg553: ({ lo, hi }) => lo.x > 0.007 && lo.y > 0.07 && hi.y < 0.101 && lo.z > -0.165 && hi.z < -0.03 && (hi.x > 0.03 || hi.z - lo.z > 0.12) ? 'bolt' : hi.z < -0.08 && lo.y < -0.1 ? 'mag' : 'gun',
}

/** Lo que se retoca de una cáscara antes de ponerla en su lugar. */
const TOUCHED: Readonly<Record<string, (shell: Geometry, box: Box) => void>> = {
  // Los dos vidrios de la mira telescópica vienen facetados, en la malla y en el relieve, y reflejaban un tablero de ajedrez: se los
  // alisa y se los pinta con el pedacito del medio.
  hunting_rifle: (shell, { lo, hi }) => {
    if (lo.y < 0.1 || hi.z - lo.z > 0.01 || hi.x - lo.x < 0.025) return
    const way = lo.z > 0 ? 1 : -1, off = Array.from({ length: shell.position.length / 3 }, (_, i) => new Vector3().fromArray(shell.position, i * 3).sub(new Vector3(0, 0.1295, 0)).setZ(0))
    const middle = off.reduce((best, one, i) => one.length() < (off[best]?.length() ?? 0) ? i : best, 0), [u = 0, v = 0] = shell.uv.slice(middle * 2, middle * 2 + 2)
    off.forEach((one, i) => {
      one.clone().setZ(way * 0.05).normalize().toArray(shell.normal, i * 3)
      for (const [k, to] of [[0, u], [1, v]] as const) shell.uv[i * 2 + k] = to + ((shell.uv[i * 2 + k] ?? to) - to) * 0.03
    })
  },
  // El tambor del alza, 9 mm más hundido en su base: por su agujero no se ve nada, y así se apunta por arriba, con el guion entero.
  sg553: (shell, { lo, hi }) => { if (lo.y > 0.104 && hi.z > 0.01 && hi.y > 0.12) for (let i = 1; i < shell.position.length; i += 3) shell.position[i] = (shell.position[i] ?? 0) - 0.009 },
}

/** El modelo estático en el esqueleto y los clips del donante, con lo que `retakes.ts` le corrige. */
async function adaptOne(name: AdaptedName, spec: AdaptedSpec): Promise<void> {
  const io = await gltfIO(), [donor, chosen] = await Promise.all([Donor.open(spec.donor), sourceOf(spec.uid).then((path) => io.read(path))])

  // —— La malla estática, en los ejes del arma y por piezas ——
  const matrix = new Matrix4().makeTranslation(...spec.to)
    .multiply(new Matrix4().makeScale(spec.scale, spec.scale, spec.scale))
    .multiply(new Matrix4().makeRotationY(spec.rotateY * Math.PI / 180))
    .multiply(new Matrix4().makeTranslation(-spec.from[0], -spec.from[1], -spec.from[2]))
  const staticRoot = chosen.getRoot()
  let material = staticRoot.listMaterials()[0] ?? null
  const pieces = new Map<string, Geometry>(), split = PIECES[name]
  for (const node of staticRoot.listNodes()) for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
    const found = primitive.getMaterial()
    if (found?.getBaseColorTexture()) material = found
    const whole = geometryOf(primitive, matrix.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix())))
    for (const [piece, one] of split ? splitShells(whole, split, TOUCHED[name]) : splitParts(whole, (at) => at.z < -0.115 ? 'barrels' : 'gun')) {
      const into = pieces.get(piece)
      if (into) addTo(into, one)
      else pieces.set(piece, one)
    }
  }
  if (!material) throw new Error(`${name}: el modelo elegido no tiene material`)

  // —— Los clips, cuadro por cuadro ——
  const { rest = {}, make } = RETAKES[name] ?? {}, retake = await make?.(donor, pieces), seat = seating(donor.arms), idle = need(donor.at('idle', 0), 'gun')
  const parents = new Map(donor.bones.map((bone) => [bone.name, bone.parent])), hip = new Vector3(...spec.hip)
  const moment = (clip: string, time: number): Map<string, Pose> => {
    const world = donor.at(clip, time)
    retake?.(world, clip, time)
    seat(world, idle, hip)
    return toLocals(world, parents)
  }
  const clips = donor.clips.map(({ name: clip, seconds, events }): Clip => {
    const last = Math.round(seconds * FPS), frames = Array.from({ length: last + 1 }, (_, i) => moment(clip, i * seconds / last))
    return { name: clip, seconds, events, frames: new Map(donor.bones.map((bone) => [bone.name, frames.map((one) => need(one, bone.name))])) }
  })
  // La malla va dibujada con el arma derecha en el origen: cada pieza que cambió de lugar, con su hueso donde la tiene este modelo.
  const still = moment('idle', 0), bones = donor.bones.map((bone): Bone => ({
    ...bone, bind: rest[bone.name] ? pose(rest[bone.name]?.clone()) : bone.bind, local: bone.name.includes('_') ? bone.local : need(still, bone.name),
  }))
  const markers = donor.markers.map((one): Marker => {
    const over = one.name in spec.markers ? spec.markers[one.name as keyof AdaptedSpec['markers']] : one.name === 'knob' ? spec.knob : undefined
    return over ? { ...one, at: new Vector3(...over) } : one
  })
  const mesh = emptyMesh()
  for (const [piece, one] of pieces) {
    const joint = bones.findIndex((bone) => bone.name === piece)
    if (joint < 0) throw new Error(`${name}: ${spec.donor} no tiene el hueso ${piece}`)
    append(mesh, one, joint)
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
  await writeRigged(rawFile, 'gun', mesh, bones, clips, markers)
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

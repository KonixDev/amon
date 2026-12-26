/** Brazo de la primera persona: el antebrazo y la mano del personaje, congelados en la pose de apuntar. */
import { AnimationMixer, BufferAttribute, BufferGeometry, Group, Mesh, Quaternion, SkinnedMesh, Vector3 } from 'three'
import type { Object3D } from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import type { PlayerModel } from './models.ts'
import { palmOf } from './players.ts'

const ARM = /^(?:lowerarm|hand|index|middle|ring|pinky|thumb).*_r$/

/** Desde acá para atrás ya no es la mano. */
const WRIST = 0.09

/**
 * Con la mira en el ojo el antebrazo no puede venir de atrás: taparía el arma y media pantalla.
 * Segunda forma de la misma malla (`morphTargetInfluences[0]`): desde la muñeca cae a la derecha y sale enseguida de cuadro.
 */
const CUFF = new Vector3(-0.012, 0.01, 0.03)
const DROP = new Vector3(0.62, -0.74, 0.28).normalize()
const BEND = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), DROP)
const turned = new Quaternion()
/** La manga empieza más atrás que el borde del guante: al doblar se corre hacia la mano para taparlo. */
const SLEEVE_SLIDE = 0.045
function dropForearm(point: Vector3, normal: Vector3, slide: number): void {
  if (point.z <= CUFF.z) return
  const back = Math.max(point.z - CUFF.z - slide, 0)
  // Se alarga hacia el codo para que el corte quede siempre fuera de cuadro.
  // El puño gira de a poco y se afina hacia el codo: si no, la manga se quiebra en la muñeca.
  const t = Math.min(back / 0.05, 1)
  turned.identity().slerp(BEND, t * t * (3 - 2 * t))
  const width = 1 - 0.48 * Math.min(back / 0.14, 1)
  point.set((point.x - CUFF.x) * width, (point.y - CUFF.y) * width, 0).applyQuaternion(turned).add(CUFF).addScaledVector(DROP, back * (1.2 + back * 4))
  normal.applyQuaternion(turned)
}

/** Origen en la palma y frente a `-Z`, como las armas. `null` si el modelo no tiene lo necesario. */
export function bakeArm(player: PlayerModel): Object3D | null {
  const body = cloneSkinned(player.scene)
  const clip = player.clips.get('aim')
  const hand = body.getObjectByName('hand_r')
  if (!clip || !hand) return null
  const mixer = new AnimationMixer(body)
  mixer.clipAction(clip).play()
  mixer.update(0)
  body.updateMatrixWorld(true)
  const palm = palmOf(body, hand)
  const arm = new Group()
  const at = new Vector3()
  const tip = new Vector3()
  body.traverse((mesh) => {
    if (!(mesh instanceof SkinnedMesh) || /^LOD[12]/.test(mesh.name)) return
    mesh.skeleton.update()
    const source = mesh.geometry as BufferGeometry
    const { index } = source
    const [position, normal, uv, bones, weights] = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].map((name) => source.getAttribute(name))
    if (!index || !position || !normal || !bones || !weights) return
    const inArm = mesh.skeleton.bones.map((bone) => ARM.test(bone.name))
    const belongs = (v: number): boolean => {
      let sum = 0
      for (let k = 0; k < 4; k++) if (inArm[bones.getComponent(v, k)]) sum += weights.getComponent(v, k)
      return sum > 0.5
    }
    const renumbered = new Map<number, number>()
    const points: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const droppedPoints: number[] = []
    const droppedNormals: number[] = []
    const triangles: number[] = []
    const { material } = mesh
    const skin = Array.isArray(material) ? material[0] : material
    const glove = skin.name === 'leather'
    const add = (v: number): number => {
      const known = renumbered.get(v)
      if (known !== undefined) return known
      at.fromBufferAttribute(position, v)
      // La normal se deforma como un segundo punto apenas más afuera.
      tip.fromBufferAttribute(normal, v).multiplyScalar(0.01).add(at)
      mesh.applyBoneTransform(v, at).applyMatrix4(mesh.matrixWorld)
      mesh.applyBoneTransform(v, tip).applyMatrix4(mesh.matrixWorld)
      tip.sub(at).normalize()
      at.sub(palm)
      // Apuntando el brazo viene derecho hacia el ojo: acá baja y se alarga hasta salir de cuadro.
      const back = Math.max(at.z - WRIST, 0)
      points.push(at.x + back * 0.25, at.y - back * 1.15, at.z + back * 0.7)
      normals.push(tip.x, tip.y, tip.z)
      uvs.push(uv?.getX(v) ?? 0, uv?.getY(v) ?? 0)
      dropForearm(at, tip, glove ? 0 : SLEEVE_SLIDE)
      droppedPoints.push(at.x, at.y, at.z)
      droppedNormals.push(tip.x, tip.y, tip.z)
      const id = renumbered.size
      renumbered.set(v, id)
      return id
    }
    for (let i = 0; i < index.count; i += 3) {
      const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      if (corners.every(belongs)) triangles.push(...corners.map(add))
    }
    if (triangles.length === 0) return
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
    geometry.morphAttributes.position = [new BufferAttribute(new Float32Array(droppedPoints), 3)]
    geometry.morphAttributes.normal = [new BufferAttribute(new Float32Array(droppedNormals), 3)]
    geometry.setIndex(triangles)
    // Material propio: el mismo en una malla con huesos y en otra sin ellos son dos programas distintos.
    arm.add(new Mesh(geometry, skin.clone()))
  })
  mixer.stopAllAction()
  return arm.children.length > 0 ? arm : null
}

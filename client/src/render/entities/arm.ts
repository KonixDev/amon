/** Brazo de la primera persona: el antebrazo y la mano del personaje, congelados en la pose de apuntar. */
import { AnimationMixer, BufferAttribute, BufferGeometry, Group, Mesh, SkinnedMesh, Vector3 } from 'three'
import type { Object3D } from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import type { PlayerModel } from './models.ts'
import { palmOf } from './players.ts'

const ARM = /^(?:lowerarm|hand|index|middle|ring|pinky|thumb).*_r$/

/** Desde acá para atrás ya no es la mano. */
const WRIST = 0.09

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
    if (!(mesh instanceof SkinnedMesh)) return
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
    const triangles: number[] = []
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
    geometry.setIndex(triangles)
    // Material propio: el mismo en una malla con huesos y en otra sin ellos son dos programas distintos.
    const { material } = mesh
    arm.add(new Mesh(geometry, Array.isArray(material) ? material[0].clone() : material.clone()))
  })
  mixer.stopAllAction()
  return arm.children.length > 0 ? arm : null
}

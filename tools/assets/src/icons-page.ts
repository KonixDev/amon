/** Dibuja en Chromium los íconos que la lámina no trae, con su misma luz: arriba a la izquierda, suave, vista en tres cuartos. */
import {
  ACESFilmicToneMapping, Box3, BufferGeometry, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, Mesh, MeshStandardMaterial,
  PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three'
import type { Object3D } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ItemId } from '@amon/shared/protocol'
import { loadEntityModels } from '../../../client/src/render/entities/models.ts'
import type { RENDERED_ICONS } from './icons.ts'

type IconName = (typeof RENDERED_ICONS)[number]
declare global {
  interface Window { drawIcon: (name: IconName) => string }
}

const SIZE = 768
const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
renderer.setSize(SIZE, SIZE)
renderer.toneMapping = ACESFilmicToneMapping
renderer.shadowMap.enabled = true
renderer.shadowMap.type = PCFShadowMap

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const near = async (path: string): Promise<Object3D> => {
  const { scene } = await loader.loadAsync(path)
  // Solo el nivel de cerca.
  scene.traverse((o) => { if (/^LOD[12]/.test(o.name)) o.visible = false })
  return scene
}
const [models, metal, sulfur] = await Promise.all([
  loadEntityModels(), near('models/rocks/metal_node.glb'), near('models/rocks/sulfur_node.glb'),
])

const placed = (object: Object3D, scale: number, x: number, y: number, z: number, turn: number, tip = 0): Object3D => {
  const copy = object.clone()
  copy.scale.setScalar(scale)
  copy.rotation.set(tip, turn, 0)
  copy.position.set(x, y, z)
  return copy
}
/** Tres trozos: se distingue de la piedra de mano. */
const chunks = (rock: Object3D): Group => new Group().add(
  placed(rock, 1, 0, 0, 0, 0.6), placed(rock, 0.55, 1.05, -0.05, 0.75, 2.3), placed(rock, 0.45, -1.0, -0.05, 0.85, 4.1))

/** Tela doblada en cuatro: capas onduladas con la arpillera de la bolsa. */
function foldedCloth(): Group {
  let fabric: MeshStandardMaterial | null = null
  models.bag.traverse((o) => { if (!fabric && o instanceof Mesh && o.material instanceof MeshStandardMaterial) fabric = o.material.clone() })
  const stack = new Group()
  const N = 40, SIDES = 14
  for (let layer = 0; layer < 5; layer++) {
    const positions: number[] = [], uvs: number[] = [], index: number[] = []
    const half = 0.5 - layer * 0.012
    for (let i = 0; i <= N; i++) for (let k = 0; k < SIDES * 2; k++) {
      // Sección: un rectángulo muy redondeado (el doblez) que recorre el largo de la tela.
      const a = k / (SIDES * 2) * Math.PI * 2
      const cos = Math.cos(a), sin = Math.sin(a)
      const across = Math.sign(cos) * Math.abs(cos) ** 0.35 * half * 0.78
      const along = (i / N * 2 - 1) * half
      const pinch = 1 - Math.max(Math.abs(i / N * 2 - 1) - 0.9, 0) * 6
      const wave = 0.012 * Math.sin(along * 9 + layer * 2) + 0.01 * Math.sin(across * 11 + layer * 1.3) + 0.012 * Math.sin((along + across) * 6 + layer)
      positions.push(along + 0.012 * Math.sin(across * 13 + layer), layer * 0.085 + Math.sign(sin) * Math.abs(sin) ** 0.7 * 0.045 * pinch + wave, across + 0.014 * Math.sin(along * 8 + layer * 1.7))
      uvs.push(along * 1.6 + layer * 0.3, (k <= SIDES ? k : SIDES * 2 - k) / SIDES * 1.3)
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < SIDES * 2; k++) {
      const a = i * SIDES * 2 + k, b = i * SIDES * 2 + (k + 1) % (SIDES * 2)
      index.push(a, b, a + SIDES * 2, b, b + SIDES * 2, a + SIDES * 2)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    stack.add(new Mesh(geometry, fabric ?? new MeshStandardMaterial({ color: 0xa89a7c })))
  }
  stack.traverse((o) => { if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) { o.material.side = 2; o.material.color.setScalar(1.5) } })
  return stack
}

const held = (item: ItemId): Object3D => models.items.get(item)?.clone() ?? new Group()
const SUBJECTS: Record<IconName, { object: Object3D; turn: number; height: number; exposure?: number }> = {
  rock: { object: held(ItemId.Rock), turn: 0.5, height: 0.55, exposure: 1.9 },
  building_plan: { object: held(ItemId.BuildingPlan), turn: 0.5, height: 1.1 },
  metal_ore: { object: chunks(metal), turn: 0, height: 0.6 },
  sulfur: { object: chunks(sulfur), turn: 0, height: 0.6 },
  cloth: { object: foldedCloth(), turn: 0.62, height: 0.75 },
}

window.drawIcon = (name) => {
  const { object, turn, height, exposure = 1.15 } = SUBJECTS[name]
  renderer.toneMappingExposure = exposure
  const scene = new Scene()
  const pivot = new Group().add(object)
  pivot.rotation.y = turn
  pivot.updateMatrixWorld(true)
  const box = new Box3().setFromObject(pivot)
  const center = box.getCenter(new Vector3())
  const radius = box.getSize(new Vector3()).length() / 2
  pivot.position.sub(center)
  pivot.traverse((o) => { if (o instanceof Mesh) { o.castShadow = true; o.receiveShadow = true } })
  const key = new DirectionalLight(0xfff4e6, 3.4)
  key.position.set(-1.1, 2, 1.3).multiplyScalar(radius * 2)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.01, far: radius * 10 })
  key.shadow.normalBias = radius * 0.01
  key.shadow.radius = 4
  const rim = new DirectionalLight(0xcfe0f0, 1.1)
  rim.position.set(1.5, 0.8, -1)
  scene.add(pivot, key, rim, new HemisphereLight(0xdfe8f0, 0x4a4640, 1.5))
  const camera = new PerspectiveCamera(24, 1, radius * 0.1, radius * 20)
  camera.position.set(0, height, 1).normalize().multiplyScalar(radius * 5.2)
  camera.lookAt(0, 0, 0)
  renderer.render(scene, camera)
  return renderer.domElement.toDataURL('image/png')
}

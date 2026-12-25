/** Láminas de las piezas de construcción con el Three.js y la luz del juego. La abre `pieces-sheet.ts`. */
import {
  ACESFilmicToneMapping, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, SRGBColorSpace, Scene, TextureLoader, WebGLRenderer,
} from 'three'
import type { Object3D } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { type Placed, house } from './pieces-house.ts'

export interface Shot { tier: string; view: string; lod: number }
declare global {
  interface Window { drawPieces: (shot: Shot) => Promise<string> }
}

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setSize(1600, 900)
renderer.toneMapping = ACESFilmicToneMapping
renderer.toneMappingExposure = 0.92
renderer.shadowMap.enabled = true
renderer.shadowMap.type = PCFShadowMap

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const cache = new Map<string, Promise<Object3D>>()
const materials = new Map<string, MeshStandardMaterial>()

async function load(name: string, lod: number): Promise<Object3D> {
  const pending = cache.get(name) ?? loader.loadAsync(`models/build/${name}.glb`).then(({ scene }) => scene)
  cache.set(name, pending)
  const copy = (await pending).clone()
  for (const node of [...copy.children]) {
    if (!node.name.startsWith('LOD')) continue
    if (node.name !== `LOD${lod}`) { copy.remove(node); continue }
    node.scale.setScalar(1)
    node.traverse((o) => {
      if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return
      // Un material por nivel para todas las piezas: así se comparten las texturas.
      const shared = materials.get(o.material.name) ?? o.material
      materials.set(shared.name, shared)
      for (const map of [shared.map, shared.normalMap, shared.roughnessMap]) if (map) map.anisotropy = 8
      o.material = shared
      o.castShadow = o.receiveShadow = true
    })
  }
  return copy
}

const NAMES = ['foundation', 'foundation_tri', 'wall', 'half_wall', 'door_frame', 'window_frame', 'floor', 'floor_tri', 'roof', 'stairs', 'door']
const row = (tier: string, z: number, turn: number): Placed[] =>
  NAMES.filter((name) => name !== 'door' || tier === 'wood' || tier === 'metal').map((name, i) => [`${name}_${tier}`, (i - 5) * 3.9, name.startsWith('found') ? 1.5 : 0.25, z, turn])

type Camera = [x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number]
const VIEWS: Readonly<Record<string, Camera>> = {
  front: [-8.5, 3.2, -10.5, -0.3, 2.9, 0, 48],
  back: [9.5, 5.2, 9.5, 0.3, 2.9, 0, 48],
  near: [-1.0, 1.95, -6.0, 0.3, 1.8, -3, 62],
  door: [-0.6, 1.95, -5.2, -1.6, 1.4, -3, 58],
  doorInside: [-0.9, 1.95, -0.6, -1.6, 1.4, -3, 62],
  inside: [-2.4, 1.95, 2.3, 0.9, 1.6, -1.6, 78],
  stairs: [-2.3, 1.95, -2.3, 1.6, 1.9, 1.7, 78],
  upstairs: [0.5, 4.95, -2.5, 2.2, 4.9, 2.6, 82],
  terrace: [-2.6, 4.95, 2.6, 1.0, 4.4, -2.2, 74],
  outside: [0, 14, -45, 0, 1.3, 0, 48],
  behind: [0, 14, 45, 0, 1.3, 0, 48],
}

window.drawPieces = async ({ tier, view, lod }) => {
  const scene = new Scene()
  scene.background = new Color(0.42, 0.52, 0.64)
  scene.fog = new Fog(0x9fb0c0, 60, 260)
  const grass = await new TextureLoader().loadAsync('terrain/dryGrass_color.webp')
  grass.wrapS = grass.wrapT = RepeatWrapping
  grass.repeat.set(100, 100)
  grass.colorSpace = SRGBColorSpace
  const ground = new Mesh(new PlaneGeometry(200, 200), new MeshStandardMaterial({ map: grass, roughness: 1 }))
  ground.rotation.x = -Math.PI / 2
  const isRow = view === 'outside' || view === 'behind'
  ground.position.y = isRow ? 0 : -0.35
  ground.receiveShadow = true
  const sun = new DirectionalLight(new Color(1, 0.93, 0.82), 3.4)
  sun.position.set(-14, 17, view === 'behind' || view === 'back' ? 14 : -14)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  sun.shadow.normalBias = 0.02
  const reach = isRow ? 26 : 9
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 70 })
  scene.add(ground, sun, new HemisphereLight(new Color(0.55, 0.68, 0.9), new Color(0.42, 0.38, 0.32), 1.5))
  const placed = isRow ? row(tier, 0, 0) : house(tier, view.startsWith('door') ? 0 : -1.9)
  await Promise.all(placed.map(async ([name, x, y, z, turn]) => {
    const object = await load(name, lod)
    object.position.set(x, y, z)
    object.rotation.y = turn ?? 0
    scene.add(object)
  }))
  const [x, y, z, tx, ty, tz, fov] = VIEWS[view] ?? [8, 4, 8, 0, 1, 0, 50]
  const height = isRow ? 300 : 900
  renderer.setSize(1600, height)
  const camera = new PerspectiveCamera(isRow ? 10.5 : fov, 1600 / height, 0.05, 400)
  camera.position.set(x, y, z)
  camera.lookAt(tx, ty, tz)
  renderer.render(scene, camera)
  return renderer.domElement.toDataURL('image/jpeg', 0.9)
}

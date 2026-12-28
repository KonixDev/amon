/** Dibuja en Chromium un arma con sus brazos en un momento de un clip: desde el ojo, como la ve el jugador, o desde un costado. */
import {
  ACESFilmicToneMapping, AnimationMixer, Color, DirectionalLight, HemisphereLight, Mesh, PMREMGenerator, PerspectiveCamera, Scene, SkinnedMesh,
  WebGLRenderer,
} from 'three'
import type { Object3D } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'

export interface Shot {
  model: string
  /** Malla de brazos aparte: se viste con los primeros huesos del esqueleto del arma. */
  arms?: string
  clip: string
  time: number
  width: number
  height: number
  /** Dónde se para la cámara, en metros respecto del ojo, y hacia dónde mira. */
  from?: readonly [number, number, number]
  to?: readonly [number, number, number]
  /** Hueso que se mira de cerca: `from` pasa a ser la distancia hasta él, en los ejes del arma. */
  focus?: string
  /** Mirando por la mira: detrás del alza, a esos metros, hacia el guion. */
  aim?: number
  /** Grados de alto. */
  fov: number
  /** Nodo del que cuelga la cámara (los originales traen sus ejes adentro de `RootNode`) y si mira a `+Z`. */
  within?: string
  exposure?: number
}

declare global {
  interface Window { drawFirstPerson: (shot: Shot) => Promise<string> }
}

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.toneMapping = ACESFilmicToneMapping
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const loaded = new Map<string, Promise<GLTF>>()
const open = (path: string): Promise<GLTF> => {
  const found = loaded.get(path) ?? loader.loadAsync(path)
  loaded.set(path, found)
  return found
}
const room = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture

const skinned = (root: Object3D): SkinnedMesh[] => {
  const all: SkinnedMesh[] = []
  root.traverse((o) => { if (o instanceof SkinnedMesh) all.push(o) })
  return all
}

window.drawFirstPerson = async (shot) => {
  const gltf = await open(shot.model)
  const scene = new Scene()
  scene.background = new Color(0x6d7560)
  scene.environment = room
  scene.environmentIntensity = 0.7
  scene.add(gltf.scene)
  gltf.scene.traverse((o) => { if (o instanceof Mesh) o.frustumCulled = false })
  if (shot.arms !== undefined && shot.arms !== '') {
    const [body] = skinned(gltf.scene), [arms] = skinned((await open(shot.arms)).scene)
    if (!body || !arms) throw new Error('Falta una malla con huesos')
    const dressed = new SkinnedMesh(arms.geometry, arms.material)
    dressed.frustumCulled = false
    dressed.name = 'arms'
    dressed.bind(body.skeleton, body.bindMatrix)
    body.parent?.getObjectByName('arms')?.removeFromParent()
    body.parent?.add(dressed)
  }
  const mixer = new AnimationMixer(gltf.scene)
  const clip = gltf.animations.find((one) => one.name === shot.clip)
  if (clip) {
    const action = mixer.clipAction(clip)
    action.play()
    // El último cuadro es el final del clip, no otra vez el principio.
    action.time = Math.min(shot.time, clip.duration - 1e-4)
    mixer.update(0)
  }
  const camera = new PerspectiveCamera(shot.fov, shot.width / shot.height, 0.01, 2000)
  const base = shot.within === undefined ? scene : gltf.scene.getObjectByName(shot.within) ?? scene
  const [x, y, z] = shot.from ?? [0, 0, 0]
  gltf.scene.updateMatrixWorld(true)
  const eye = base.localToWorld(camera.position.clone().set(x, y, z))
  const [tx, ty, tz] = shot.to ?? [x, y, z + (shot.within === undefined ? -1 : 1)]
  const target = base.localToWorld(camera.position.clone().set(tx, ty, tz))
  camera.up.copy(base.localToWorld(camera.position.clone().set(x, y + 1, z)).sub(eye).normalize())
  if (shot.focus !== undefined) {
    const gun = gltf.scene.getObjectByName('gun'), node = gltf.scene.getObjectByName(shot.focus) ?? gun
    if (gun && node) {
      node.getWorldPosition(target)
      eye.copy(target).add(camera.position.clone().set(x, y, z).applyQuaternion(gun.getWorldQuaternion(camera.quaternion.clone())))
    }
  }
  if (shot.aim !== undefined) {
    const [rear, front] = ['sight_rear', 'sight_front'].map((name) => gltf.scene.getObjectByName(name)?.getWorldPosition(eye.clone()) ?? eye.clone())
    if (rear && front) {
      target.copy(front)
      eye.copy(rear).addScaledVector(rear.clone().sub(front).normalize(), shot.aim)
    }
  }
  camera.position.copy(eye)
  camera.lookAt(target)
  const sun = new DirectionalLight(0xfff1dc, 2.4)
  sun.position.copy(eye).add(camera.up.clone().multiplyScalar(3)).add(camera.position.clone().set(-1, 0, 1))
  sun.target.position.copy(eye)
  scene.add(sun, sun.target, new HemisphereLight(0xcfe0ff, 0x4a4438, 0.7))
  renderer.toneMappingExposure = shot.exposure ?? 1.5
  renderer.setSize(shot.width, shot.height)
  renderer.render(scene, camera)
  mixer.stopAllAction()
  return renderer.domElement.toDataURL('image/jpeg', 0.9)
}

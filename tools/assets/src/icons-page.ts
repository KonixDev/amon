/** Dibuja en Chromium los íconos que la lámina no trae, con su misma luz: arriba a la izquierda, suave, vista en tres cuartos. */
import {
  ACESFilmicToneMapping, Box3, BufferGeometry, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, Mesh, MeshStandardMaterial,
  PCFShadowMap, PMREMGenerator, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three'
import type { Object3D } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ItemId } from '@amon/shared/protocol'
import { loadEntityModels } from '../../../client/src/render/entities/models.ts'
import { WORLD_ARMS, WORLD_DIR } from './worldarms-list.ts'

declare global {
  interface Window { drawIcon: (name: string) => Promise<string> }
}

const SIZE = 768
const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
renderer.setSize(SIZE, SIZE)
renderer.toneMapping = ACESFilmicToneMapping
renderer.shadowMap.enabled = true
renderer.shadowMap.type = PCFShadowMap

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const near = async (path: string, level = '0', lid = 0): Promise<Object3D> => {
  const { scene } = await loader.loadAsync(path)
  const hinge = scene.getObjectByName('hinge')
  scene.traverse((o) => {
    // Las piezas sueltas de las armas están además en `LOD0`.
    if (o.name.startsWith('part_')) o.visible = false
    if (!/^(LOD|LID)\d/.test(o.name)) return
    o.visible = o.name.slice(3).startsWith(level)
    o.scale.setScalar(1)
    if (!/^LID\d$/.test(o.name) || !hinge) return
    // La tapa gira alrededor del eje de la bisagra, no del origen.
    o.rotation.x = lid * Math.PI / 180
    o.position.copy(hinge.position).sub(hinge.position.clone().applyEuler(o.rotation))
  })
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
interface Subject {
  object: Object3D
  turn: number
  /** Vuelco en el plano de la imagen: lo largo va en diagonal, como en la lámina. */
  roll?: number
  height: number
  /** Acorta el largo (z): a 48 px una lanza entera es una raya. */
  squash?: number
  exposure?: number
  /** Cuánto refleja un cuarto claro: sin nada alrededor, el metal sale negro. */
  shine?: number
}
const SUBJECTS: Record<string, Subject> = {
  rock: { object: held(ItemId.Rock), turn: 0.5, height: 0.55, exposure: 1.9 },
  building_plan: { object: held(ItemId.BuildingPlan), turn: 0.5, height: 1.1 },
  metal_ore: { object: chunks(metal), turn: 0, height: 0.6 },
  sulfur: { object: chunks(sulfur), turn: 0, height: 0.6 },
  cloth: { object: foldedCloth(), turn: 0.62, height: 0.75 },
}

type View = Omit<Subject, 'object'>
/** De costado, con el frente a la derecha y la punta arriba. */
const gun = (roll = 0.5, exposure = 1): View => ({ turn: -1.22, roll, height: 0.12, exposure, shine: 0.9 })
const tool = (roll = -0.72, exposure = 1): View => ({ turn: -1.2, roll, height: 0.1, exposure, shine: 0.7 })
/** Los colocables muestran el frente (-Z) y un costado. */
const prop = (exposure = 1, height = 0.5, turn = Math.PI - 0.6): View => ({ turn, height, exposure, shine: 0.7 })
const CROSSBOW_VIEW = { turn: -0.75, roll: 0.35, height: 0.75, exposure: 1, shine: 0.8 }
const BOW_VIEW = { turn: -0.78, roll: 0.58, height: 0.62, exposure: 1.15, shine: 0.55 }
const WEAPONS: Record<string, View> = {
  pistol: gun(0.3, 1.3), pipe_pistol: gun(0.35), shotgun: gun(0.62, 1.6), smg: gun(0.45, 1.9), assault_rifle: gun(0.55, 1.2), iodine: prop(0.7, 0.35, Math.PI - 0.25), bolt_rifle: gun(0.68),
  crossbow: { ...CROSSBOW_VIEW }, bow: { ...BOW_VIEW }, spear: { ...gun(0.76), turn: -1.35, squash: 0.42 },
  can: prop(1.15, 0.55), hot_can: prop(1.3, 0.45), berries: prop(1.35, 0.75, 0.4), potato: { turn: 0.5, roll: -0.9, height: 0.35, exposure: 1.25, shine: 0.4 }, roast_potato: { turn: 0.25, roll: -0.9, height: 0.25, exposure: 1.5, shine: 0.5 }, canteen: prop(1.4, 0.2),
  hammer: tool(), stone_pickaxe: tool(), metal_hatchet: tool(-0.72, 1.3), metal_pickaxe: tool(-0.72), torch: tool(-0.6, 1.5), machete: tool(-0.8, 1.7),
  double_barrel: gun(0.62, 1.5), sten_mk5: gun(0.5, 1.3), hunting_rifle: gun(0.62, 1.2), sg553: gun(0.55, 1.2),
}
const PROPS: Record<string, View> = {
  small_box: prop(), large_box: prop(1), scrap_crate: prop(1, 0.7), sleeping_bag: prop(1, 0.95, Math.PI - 0.95), tool_cupboard: prop(1, 0.25), campfire: prop(1, 0.6),
  furnace: prop(1, 0.4), workbench_1: prop(1, 0.45), workbench_2: prop(1.35, 0.45), workbench_3: prop(1.35, 0.4), recycler: prop(1, 0.45),
  lantern: prop(1, 0.25), homemade_bomb: prop(1.25, 0.4), explosive_charge: prop(1, 0.3), code_lock: prop(1.25, 0.25), fuel_can: prop(1.1, 0.3), parcel: prop(1.1, 0.6), sentry: prop(1.2, 0.35), pit_engine: prop(1.2, 0.45), pit_hopper: prop(1.2, 0.6),
  military_crate: prop(1.1, 0.5), elite_crate: prop(1.3, 0.5), fuse_box: prop(1.2, 0.2), timed_switch: prop(1.1, 0.2), exit_button: prop(1.1, 0.2), beacon: prop(1.2, 0.2),
  ...Object.fromEntries(['green', 'blue', 'red'].flatMap((color) => [
    [`card_reader_${color}`, prop(1.2, 0.2)], [`security_door_${color}`, prop(1.2, 0.1)], [`pickup_${color}`, { ...prop(0.62, 1.7, Math.PI + 0.45), roll: 0.18 }],
  ])),
  pickup_fuse: { ...prop(0.75, 0.7, 0.5), roll: 0.5 },
  supply_drop: prop(1, 0.5), locked_crate: prop(1.2, 0.5), parachute: prop(1, -0.15), plane: prop(1, 0.35, Math.PI - 0.8),
}
/** Lo que no tiene modelo en el juego: `items.ts` lo deja en la carpeta temporal. */
const LOOSE: Record<string, View> = {
  shell: prop(1, 0.45, 0.2), ammo_762: prop(1, 0.4, 0.2), syringe: { turn: 0.35, roll: -0.75, height: 0.2, exposure: 1, shine: 0.9 },
  wool_hat: { turn: 0.6, height: 0.25, exposure: 1.5, shine: 0.5 }, straw_hat: { turn: 0.5, height: 0.42, exposure: 1.1, shine: 0.4 },
  coat: { turn: 0.3, height: 0.12, exposure: 1.5, shine: 0.5 }, metal_vest: { turn: 0.5, height: 0.15, exposure: 1.7, shine: 1.1 },
  pants: { turn: 0.35, height: 0.12, exposure: 2, shine: 0.5 }, boots: { turn: 0.7, height: 0.35, exposure: 1.4, shine: 0.6 },
  medkit: { turn: Math.PI + 0.5, height: 0.95, exposure: 1.2, shine: 0.6 }, metal: { ...prop(1.1, 0.6), shine: 1.3 }, sulfur_powder: prop(1, 0.45), charcoal: prop(1.6, 0.55), gunpowder: prop(1.2, 0.75),
}

/** Los que se guardan con otro nombre que el del modelo. */
const ALIAS: Readonly<Record<string, string>> = {
  rifle: 'bolt_rifle', green_card: 'pickup_green', blue_card: 'pickup_blue', red_card: 'pickup_red', fuse: 'pickup_fuse',
}

/** Lo que cambia con el estado, como lo hace el juego: `stop` alumbra apagado, `go` prendido, y `on_…` y `off_…` están solo en el suyo. */
function setState(root: Object3D, on: boolean): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return
    const { name } = o.material
    if (name.startsWith(on ? 'off_' : 'on_')) o.visible = false
    if (name === (on ? 'go' : 'stop')) o.material = new MeshStandardMaterial({ emissive: on ? 0x4dff7a : 0xff3a24, emissiveIntensity: 1.1, color: 0x000000 })
  })
}

/**
 * Lo que entiende `review.ts`: `nombre@2` muestra ese nivel de detalle; `nombre+on`, lo prendido; `nombre~90`, la tapa abierta
 * a esos grados, y `nombre:arriba` o `:lado`, `:atras`, `:adentro`, desde otro lugar. En ese orden: `small_box@1+on~90:lado`.
 */
const ANGLES: Readonly<Record<string, Partial<View>>> = {
  arriba: { height: 1.1, turn: Math.PI - 0.35 }, lado: { height: 0.12, turn: Math.PI / 2 }, atras: { height: 0.5, turn: 0.6 }, adentro: { height: 2.6, turn: Math.PI - 0.15 },
}
async function subject(all: string): Promise<Subject> {
  const [open = '', from] = all.split(':')
  const [whole = '', lid] = open.split('~')
  const [asked = '', state] = whole.split('+')
  const [name = '', level] = asked.split('@')
  const alias = ALIAS[name]
  if (alias) return subject(alias)
  if (name === 'signal') return { object: await near('models/props/signal_smoke.glb', level), turn: 0.45, roll: 0.85, height: 0.25, exposure: 1.25, shine: 0.8 }
  const known = SUBJECTS[name]
  if (known) return known
  const [folder, view] = name in WEAPONS ? [name in WORLD_ARMS ? WORLD_DIR : 'models/weapons', WEAPONS[name]] : name in PROPS ? ['models/props', PROPS[name]] : ['icon-models', LOOSE[name]]
  if (!view) throw new Error(`Ícono desconocido: ${asked}`)
  const object = await near(folder === 'icon-models' ? `icon-models/icon_${name}` : `${folder}/${name}.glb`, level, Number(lid ?? 0))
  setState(object, state === 'on')
  return { object, ...view, ...(from === undefined ? {} : ANGLES[from]) }
}

const room = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture

/** `setFromObject` cuenta también los niveles ocultos. */
function visibleBox(root: Object3D): Box3 {
  const box = new Box3()
  root.traverseVisible((o) => { if (o instanceof Mesh) box.union(new Box3().setFromObject(o)) })
  return box
}

window.drawIcon = async (name) => {
  const { object, turn, roll = 0, height, squash = 1, exposure = 1.15, shine = 0 } = await subject(name)
  renderer.toneMappingExposure = exposure
  const scene = new Scene()
  scene.environment = shine > 0 ? room : null
  scene.environmentIntensity = shine
  const turned = new Group().add(object)
  turned.scale.z = squash
  turned.rotation.y = turn
  const pivot = new Group().add(turned)
  pivot.rotation.z = roll
  pivot.updateMatrixWorld(true)
  const box = visibleBox(pivot)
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

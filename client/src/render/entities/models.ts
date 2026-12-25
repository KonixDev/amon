/** Modelos de personajes, armas y piezas. Si falta un archivo, una forma simple con las mismas medidas. */
import {
  AnimationClip, Box3, BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, TorusGeometry, Vector3,
} from 'three'
import type { BufferGeometry, Object3D } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { pieceColliders } from '@amon/shared/game'
import { ItemId } from '@amon/shared/protocol'
import type { PieceKind } from '@amon/shared/protocol'
import { itemPath } from './catalog.ts'
import { release } from './library.ts'
import type { Library, Part } from './library.ts'

export interface PlayerModel { scene: Object3D; clips: Map<string, AnimationClip> }
export interface Models {
  /** `null` = se usa el muñeco simple. */
  player: PlayerModel | null
  items: Map<ItemId, Object3D>
  /** Los que llevan los demás, con menos detalle. */
  farItems: Map<ItemId, Object3D>
  /** De dónde salen los que se bajan recién cuando hacen falta; `null` = no hay. */
  library: Library | null
  bag: Object3D
  arrow: Object3D
  missing: string[]
}

const url = (path: string): string => new URL(path, document.baseURI).href
const standard = (color: number, roughness = 0.9, metalness = 0): MeshStandardMaterial =>
  new MeshStandardMaterial({ color, roughness, metalness })

export function part(geometry: BufferGeometry, material: MeshStandardMaterial, x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}
export function group(...parts: Object3D[]): Group {
  const root = new Group()
  root.add(...parts)
  return root
}

export async function loadEntityModels(library: Library | null = null): Promise<Models> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const missing: string[] = []
  const load = async (path: string): Promise<{ scene: Object3D; clips: AnimationClip[] } | null> => {
    try {
      const gltf = await loader.loadAsync(url(path))
      gltf.scene.traverse((object) => {
        if (!(object instanceof Mesh)) return
        object.castShadow = true
        object.receiveShadow = true
      })
      return { scene: gltf.scene, clips: gltf.animations }
    } catch {
      missing.push(path)
      return null
    }
  }
  const model = async (path: string, fallback: () => Object3D): Promise<Object3D> => (await load(path))?.scene ?? fallback()
  const wood = standard(0x7a6248)
  const [player, rock, hatchet, bow, pistol, arrow, bag] = await Promise.all([
    load('models/player/player.glb'),
    model('models/weapons/rock_tool.glb', () => group(part(new IcosahedronGeometry(0.065, 1), standard(0x6f6d68)))),
    model('models/weapons/hatchet.glb', () => group(
      part(new CylinderGeometry(0.014, 0.017, 0.5, 8), wood, 0, 0.14), part(new BoxGeometry(0.03, 0.1, 0.17), standard(0x65666a), 0, 0.33, -0.05))),
    model('models/weapons/bow.glb', () => {
      const arc = part(new TorusGeometry(0.62, 0.014, 6, 24, 2.3), wood, 0, 0, 0.48)
      arc.rotation.set(0, Math.PI / 2, -1.15 + Math.PI, 'YXZ')
      return group(arc)
    }),
    model('models/weapons/pistol.glb', () => group(
      part(new BoxGeometry(0.026, 0.034, 0.2), standard(0x2b2d30, 0.45, 0.8), 0, 0.055, -0.08), part(new BoxGeometry(0.026, 0.1, 0.045), standard(0x1c1c1e), 0, 0, 0))),
    model('models/weapons/arrow.glb', () => {
      const shaft = part(new CylinderGeometry(0.004, 0.004, 0.74, 6), wood, 0, 0, -0.37)
      shaft.rotation.x = Math.PI / 2
      return group(shaft)
    }),
    model('models/props/loot_bag.glb', () => {
      const sack = part(new IcosahedronGeometry(0.27, 2), standard(0x6d5a3e), 0, 0.2)
      sack.scale.y = 0.8
      return group(sack)
    }),
  ])
  const plan = group(
    part(new BoxGeometry(0.3, 0.004, 0.21), standard(0x8fa3a8, 0.85)), part(new BoxGeometry(0.26, 0.005, 0.17), standard(0x3f6478, 0.9), 0, 0.001),
    part(new CylinderGeometry(0.012, 0.012, 0.215, 8).rotateX(Math.PI / 2), standard(0xb8b39f), 0.15, 0.006))
  const bandage = group(part(new CylinderGeometry(0.035, 0.035, 0.07, 14).rotateZ(Math.PI / 2), standard(0xd8d2c0, 1)))
  const items = new Map<ItemId, Object3D>([
    [ItemId.Rock, rock], [ItemId.StoneHatchet, hatchet], [ItemId.Bow, bow], [ItemId.Pistol9mm, pistol],
    [ItemId.BuildingPlan, plan], [ItemId.Bandage, bandage],
  ])
  return {
    player: player && { scene: player.scene, clips: new Map(player.clips.map((clip) => [clip.name, clip])) },
    items, farItems: new Map(items), library, bag, arrow, missing,
  }
}

/** Suelta las geometrías y los materiales de un modelo, con sus texturas. */
export function disposeTree(root: Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    object.geometry.dispose()
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) release(material)
  })
}

/** Pieza sin modelo: sus formas de choque. */
export function genericPiece(piece: PieceKind): Object3D {
  const material = standard(0x7d7568)
  return group(...pieceColliders({ id: 0, piece, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }).map((c) => c.kind === 'box'
    ? part(new BoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2), material, c.x, c.y, c.z)
    // Un cilindro de tres caras arranca con una punta en +z, como el prisma.
    : part(new CylinderGeometry(c.inner * 2, c.inner * 2, c.hy * 2, 3), material, c.x, c.y, c.z)))
}

/** Alto, ancho o fondo máximo de un colocable en la mano: se ve entero. */
const MINIATURE = 0.24

/** Un colocable achicado, apoyado sobre la palma. */
function miniature(parts: readonly Part[]): Object3D {
  const inner = group(...parts.map(({ geometry, material }) => part(geometry, material)))
  const box = new Box3().setFromObject(inner)
  const size = box.getSize(new Vector3())
  const scale = Math.min(MINIATURE / Math.max(size.x, size.y, size.z), 1)
  const middle = box.getCenter(new Vector3())
  inner.position.set(-middle.x, -box.min.y, -middle.z)
  const turned = group(inner)
  turned.scale.setScalar(scale)
  // De frente a quien lo lleva; lo chato, además, inclinado para que se vea de arriba.
  const flat = size.y * 4 < Math.max(size.x, size.z)
  turned.rotation.set(flat ? 0.8 : 0.2, Math.PI - 0.5, 0)
  turned.position.set(-0.05, flat ? 0.07 : 0.045, -0.09)
  return group(turned)
}

const syringe = (): Object3D => {
  const glass = standard(0xb9c7c4, 0.25)
  const steel = standard(0x9a9d9f, 0.35, 0.8)
  const along = (radius: number, length: number, material: MeshStandardMaterial, z: number, sides = 12): Mesh =>
    part(new CylinderGeometry(radius, radius, length, sides).rotateX(Math.PI / 2), material, 0, 0.012, z)
  const body = group(along(0.011, 0.085, glass, -0.05), along(0.0085, 0.05, standard(0x9c3b2e, 0.5), -0.062), along(0.0012, 0.045, steel, -0.114, 6),
    along(0.004, 0.05, steel, 0.015), along(0.013, 0.004, steel, 0.04), along(0.017, 0.004, standard(0xd8d2c0), -0.006))
  // Asoma del puño con la aguja para arriba.
  body.position.set(-0.03, 0.05, -0.05)
  body.rotation.set(0.75, 0.5, 0)
  body.scale.setScalar(1.35)
  return group(body)
}
const medkit = (): Object3D => {
  const cloth = standard(0x5c6146, 1)
  const white = standard(0xe2ddcf, 0.9)
  const red = standard(0x9e2b23, 0.8)
  return group(part(new BoxGeometry(0.2, 0.13, 0.08), cloth, 0, 0.065), part(new BoxGeometry(0.206, 0.012, 0.086), standard(0x3b3f2f, 1), 0, 0.098),
    part(new BoxGeometry(0.075, 0.075, 0.004), white, 0, 0.052, 0.041), part(new BoxGeometry(0.052, 0.017, 0.004), red, 0, 0.052, 0.043),
    part(new BoxGeometry(0.017, 0.052, 0.004), red, 0, 0.052, 0.043), part(new BoxGeometry(0.07, 0.014, 0.014), standard(0x3b3f2f, 1), 0, 0.142))
}
const SIMPLE: Readonly<Partial<Record<ItemId, () => Object3D>>> = { [ItemId.Syringe]: syringe, [ItemId.Medkit]: medkit }
/** Recursos, munición y polvos: tienen solo ícono. */
const parcel = (): Object3D => group(part(new BoxGeometry(0.12, 0.09, 0.12), standard(0x7d7568), 0, 0.02, -0.03))

/** Lo que se tiene en la mano. `null` con la mano vacía; `undefined` mientras baja su modelo. `far` = lo tiene otro. */
export function itemModel(models: Models, item: ItemId, far = false): Object3D | null | undefined {
  if (item === ItemId.None) return null
  const cache = far ? models.farItems : models.items
  const known = cache.get(item)
  if (known) return known
  const path = itemPath(item)
  const loaded = path === null || !models.library ? null : models.library.get(path)
  if (loaded === undefined) return undefined
  let model: Object3D
  if (loaded) {
    const parts = (loaded.lods[far ? 1 : 0] ?? []).map((p) => ({ ...p, material: models.library?.forHand(p.material) ?? p.material }))
    model = path?.includes('/props/') ? miniature(parts) : group(...parts.map(({ geometry, material }) => part(geometry, material)))
  } else model = (SIMPLE[item] ?? parcel)()
  cache.set(item, model)
  return model
}

/** Personaje simple: se usa solo si no está `player.glb`. */
export function dummyPlayer(): Object3D {
  const cloth = standard(0x4a5248)
  const skin = standard(0xb98d6e)
  const leg = (x: number): Mesh => part(new CapsuleGeometry(0.085, 0.65, 4, 8), standard(0x35383c), x, 0.42)
  const arm = (x: number): Mesh => part(new CapsuleGeometry(0.06, 0.5, 4, 8), cloth, x, 1.18)
  return group(leg(-0.11), leg(0.11), arm(-0.28), arm(0.28),
    part(new CapsuleGeometry(0.2, 0.42, 6, 12), cloth, 0, 1.15), part(new IcosahedronGeometry(0.13, 3), skin, 0, 1.65))
}

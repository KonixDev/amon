/** Modelos de personajes, armas y piezas. Si falta un archivo, una forma simple con las mismas medidas. */
import {
  AnimationClip, BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, TorusGeometry,
} from 'three'
import type { BufferGeometry, Object3D } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { pieceColliders } from '@amon/shared/game'
import { ItemId, PieceKind } from '@amon/shared/protocol'

export interface PlayerModel { scene: Object3D; clips: Map<string, AnimationClip> }
export interface Models {
  /** `null` = se usa el muñeco simple. */
  player: PlayerModel | null
  items: Map<ItemId, Object3D>
  /** Las que faltan se dibujan con `genericPiece`. */
  pieces: Partial<Record<PieceKind, Object3D>>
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

export async function loadEntityModels(): Promise<Models> {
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
  const [player, rock, hatchet, bow, pistol, arrow, foundation, wall, bag] = await Promise.all([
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
    model('models/build/foundation_wood.glb', () => group(part(new BoxGeometry(3, 1.8, 3), wood, 0, -0.6))),
    model('models/build/wall_wood.glb', () => group(part(new BoxGeometry(3, 3, 0.2), wood, 0, 1.5))),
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
  return {
    player: player && { scene: player.scene, clips: new Map(player.clips.map((clip) => [clip.name, clip])) },
    items: new Map<ItemId, Object3D>([
      [ItemId.Rock, rock], [ItemId.StoneHatchet, hatchet], [ItemId.Bow, bow], [ItemId.Pistol9mm, pistol],
      [ItemId.BuildingPlan, plan], [ItemId.Bandage, bandage],
    ]),
    pieces: { [PieceKind.Foundation]: foundation, [PieceKind.Wall]: wall },
    bag, arrow, missing,
  }
}

/** Pieza sin modelo: sus formas de choque. */
export function genericPiece(piece: PieceKind): Object3D {
  const material = standard(0x7d7568)
  return group(...pieceColliders({ id: 0, piece, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }).map((c) => c.kind === 'box'
    ? part(new BoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2), material, c.x, c.y, c.z)
    // Un cilindro de tres caras arranca con una punta en +z, como el prisma.
    : part(new CylinderGeometry(c.inner * 2, c.inner * 2, c.hy * 2, 3), material, c.x, c.y, c.z)))
}

/** Con qué se ve en la mano lo que todavía no tiene modelo: algo parecido que ya está. */
export const STAND_INS: Readonly<Partial<Record<ItemId, ItemId>>> = {
  [ItemId.Hammer]: ItemId.StoneHatchet, [ItemId.StonePickaxe]: ItemId.StoneHatchet, [ItemId.MetalHatchet]: ItemId.StoneHatchet,
  [ItemId.MetalPickaxe]: ItemId.StoneHatchet, [ItemId.Machete]: ItemId.StoneHatchet, [ItemId.Torch]: ItemId.StoneHatchet,
  [ItemId.Spear]: ItemId.StoneHatchet, [ItemId.Crossbow]: ItemId.Bow, [ItemId.PipePistol]: ItemId.Pistol9mm,
  [ItemId.Shotgun]: ItemId.Pistol9mm, [ItemId.Smg]: ItemId.Pistol9mm, [ItemId.BoltRifle]: ItemId.Pistol9mm,
  [ItemId.Syringe]: ItemId.Bandage, [ItemId.Medkit]: ItemId.Bandage,
}

/** Lo que se tiene en la mano. Sin modelo propio ni parecido, un paquete chico; `null` con la mano vacía. */
export function itemModel(models: Models, item: ItemId): Object3D | null {
  if (item === ItemId.None) return null
  let model = models.items.get(item) ?? models.items.get(STAND_INS[item] ?? item)
  if (!model) {
    model = group(part(new BoxGeometry(0.12, 0.09, 0.12), standard(0x7d7568), 0, 0.02, -0.03))
    models.items.set(item, model)
  }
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

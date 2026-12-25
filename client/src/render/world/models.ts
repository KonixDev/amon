/** Modelos de árboles y rocas en tres niveles, con reemplazo por formas simples si el archivo no está. */
import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, IcosahedronGeometry, Mesh,
  MeshStandardMaterial, ShaderChunk,
} from 'three'
import type { Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PROP_KINDS } from '@amon/shared/worldgen'
import type { PropKindName } from '@amon/shared/worldgen'
import { assetUrl } from './textures.ts'

export interface ModelPart { geometry: BufferGeometry; material: MeshStandardMaterial; foliage: boolean }
export interface PropModel {
  /** Tres niveles, de cerca a lejos. */
  lods: ModelPart[][]
  tree: boolean
  height: number
}

export const MODEL_PATHS: Record<PropKindName, string> = {
  PineA: 'models/trees/pine_a.glb', PineB: 'models/trees/pine_b.glb', PineC: 'models/trees/pine_c.glb',
  DeadTree: 'models/trees/dead_tree.glb', Bush: 'models/trees/bush.glb',
  RockSmall: 'models/rocks/rock_small.glb', RockMedium: 'models/rocks/rock_medium.glb', RockLarge: 'models/rocks/rock_large.glb',
  StoneNode: 'models/rocks/stone_node.glb', MetalNode: 'models/rocks/metal_node.glb', SulfurNode: 'models/rocks/sulfur_node.glb',
}

export const isTree = (name: PropKindName): boolean => MODEL_PATHS[name].includes('/trees/')

function partsOf(root: Object3D): ModelPart[] {
  const parts: ModelPart[] = []
  root.traverse((object) => {
    if (!(object instanceof Mesh) || !(object.material instanceof MeshStandardMaterial)) return
    const geometry = object.geometry as BufferGeometry
    const color = geometry.getAttribute('color')
    if (color) {
      // En los árboles el color de vértice es viento, fase y oclusión: no es un tinte.
      geometry.setAttribute('sway', color)
      geometry.deleteAttribute('color')
    }
    const { material } = object
    material.vertexColors = false
    parts.push({ geometry, material, foliage: material.alphaTest > 0 })
  })
  return parts
}

export async function loadModels(): Promise<{ models: PropModel[]; missing: number }> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  let missing = 0
  const models = await Promise.all(PROP_KINDS.map(async (name): Promise<PropModel> => {
    const tree = isTree(name)
    try {
      const gltf = await loader.loadAsync(assetUrl(MODEL_PATHS[name]))
      const lods = [0, 1, 2].map((i) => {
        const node = gltf.scene.getObjectByName(`LOD${i}`)
        const parts = node ? partsOf(node) : []
        if (parts.length === 0) throw new Error(`falta LOD${i}`)
        return parts
      })
      let height = 0
      for (const { geometry } of lods[0]!) {
        geometry.computeBoundingBox()
        height = Math.max(height, geometry.boundingBox?.max.y ?? 0)
      }
      return { lods, tree, height }
    } catch {
      missing++
      return fallbackModel(name)
    }
  }))
  return { models, missing }
}

/** Forma simple con las mismas proporciones, para que el mundo ande sin `assets/`. */
export function fallbackModel(name: PropKindName): PropModel {
  const tree = isTree(name)
  const build = (detail: number): ModelPart[] => {
    if (!tree) {
      const size = name === 'RockLarge' ? 1.9 : name === 'RockSmall' ? 0.45 : 0.95
      const geometry = new IcosahedronGeometry(size, detail)
      const p = geometry.getAttribute('position')
      for (let i = 0; i < p.count; i++) {
        const k = 1 + Math.sin(p.getX(i) * 5.1 + p.getZ(i) * 3.7) * 0.12 + Math.sin(p.getY(i) * 7.3) * 0.08
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.72 + size * 0.35, p.getZ(i) * k)
      }
      geometry.computeVertexNormals()
      const tint = name === 'MetalNode' ? 0x7a5a46 : name === 'SulfurNode' ? 0x9a8a4c : 0x74726d
      return [{ geometry, material: new MeshStandardMaterial({ color: tint, roughness: 0.95 }), foliage: false }]
    }
    const sides = 5 + detail * 3
    if (name === 'Bush') {
      const geometry = sway(new IcosahedronGeometry(0.9, detail).translate(0, 0.7, 0), 1.6)
      return [{ geometry, material: new MeshStandardMaterial({ color: 0x4a5236, roughness: 1 }), foliage: false }]
    }
    const height = name === 'PineC' ? 16.5 : name === 'PineA' ? 15 : 10.8
    const trunk = sway(new CylinderGeometry(0.06, 0.26, height * 0.96, sides).translate(0, height * 0.48, 0), height)
    const bark: ModelPart = { geometry: trunk, material: new MeshStandardMaterial({ color: 0x5b4c3f, roughness: 1 }), foliage: false }
    if (name === 'DeadTree') return [bark]
    const cones = [0, 1, 2, 3].map((i) => new ConeGeometry(2.6 - i * 0.55, height * 0.32, sides + 2, 1, true)
      .translate(0, height * (0.3 + i * 0.185), 0).toNonIndexed())
    const crown = mergeGeometries(cones)
    return [bark, {
      geometry: sway(crown, height),
      material: new MeshStandardMaterial({ color: new Color(0x33452f), roughness: 1, side: DoubleSide }), foliage: true,
    }]
  }
  const height = name === 'PineC' ? 16.5 : name === 'PineA' ? 15 : name === 'Bush' ? 1.8 : tree ? 10.8 : 1.5
  return { lods: [build(2), build(1), build(0)], tree, height }
}

function sway(geometry: BufferGeometry, height: number): BufferGeometry {
  const p = geometry.getAttribute('position')
  const data = new Float32Array(p.count * 4)
  for (let i = 0; i < p.count; i++) data.set([Math.max(p.getY(i) / height, 0), 0.5, 1, 1], i * 4)
  return geometry.setAttribute('sway', new BufferAttribute(data, 4))
}

/** Normal sin invertir en el reverso: el follaje trae normales infladas y se ilumina parejo. */
export const FOLIAGE_NORMAL = (ShaderChunk.normal_fragment_begin)
  .replace('normal *= faceDirection;', '')
  .replace('tbn[0] *= faceDirection;', '')
  .replace('tbn[1] *= faceDirection;', '')

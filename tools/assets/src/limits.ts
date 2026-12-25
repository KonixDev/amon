import { PIECES } from './pieces.ts'

export const MAX_FILE_BYTES = 4 * 1024 * 1024
export const MAX_TOTAL_BYTES = 60 * 1024 * 1024

export interface ModelSpec {
  /** Tope de triángulos por malla: LOD0, LOD1, LOD2. */
  limits: readonly number[]
  maxMaterials?: number
  impostor?: boolean
  clips?: readonly string[]
}

const tree: ModelSpec = { limits: [12000, 3000, 600], maxMaterials: 2, impostor: true }
const rock: ModelSpec = { limits: [5000, 1200, 250], maxMaterials: 1 }
const weapon: ModelSpec = { limits: [25000] }
const piece: ModelSpec = { limits: [3000, 1200, 500], maxMaterials: 2 }

/** Todo lo que tiene que existir. El test y el manifiesto salen de acá. */
export const MODELS: Readonly<Record<string, ModelSpec>> = {
  'models/trees/pine_a.glb': tree,
  'models/trees/pine_b.glb': tree,
  'models/trees/pine_c.glb': tree,
  'models/trees/dead_tree.glb': tree,
  'models/trees/bush.glb': tree,
  'models/rocks/rock_small.glb': rock,
  'models/rocks/rock_medium.glb': rock,
  'models/rocks/rock_large.glb': rock,
  'models/rocks/stone_node.glb': rock,
  'models/rocks/metal_node.glb': rock,
  'models/rocks/sulfur_node.glb': rock,
  'models/weapons/pistol.glb': weapon,
  'models/weapons/hatchet.glb': weapon,
  'models/weapons/rock_tool.glb': weapon,
  'models/weapons/bow.glb': weapon,
  'models/weapons/arrow.glb': weapon,
  'models/props/loot_bag.glb': { limits: [3000] },
  ...Object.fromEntries(PIECES.map((name) => [`models/build/${name}.glb`, piece])),
  'models/player/player.glb': {
    limits: [12000],
    clips: ['idle', 'walk', 'run', 'crouch_idle', 'crouch_walk', 'jump', 'aim', 'death'],
  },
}

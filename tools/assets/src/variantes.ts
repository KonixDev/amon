/**
 * Variantes visuales de C-1739: modelos elegidos que no ocupan un slot propio sino que se agregan como aspecto
 * determinista del mismo prop (`blood/nature/trees.blood`). Comparten caja, choque y topes con su slot base.
 */
import type { Box } from './externo.ts'

export interface Variante {
  /** `id` del catálogo `elegidos.ts`. */
  id: string
  /** Slot base: la clave de `REEMPLAZOS` que dice caja, ejes y topes. */
  slot: string
  /** Archivo final dentro de `assets/`. */
  target: string
  map?: readonly [string, string, string]
  textureSize?: number
  quality?: number
  bulge?: number
  core?: number
  maxMaterials?: number
  cutout?: boolean
  sway?: boolean
  renameMaterials?: boolean
  thickness?: number
}

export const VARIANTES: readonly Variante[] = [
  // Autos: el colectivo destruido y el conjunto de autos destruidos, al mismo choque del auto.
  { id: 'fdf39ca893a64368af45f82a6b6d68a4', slot: 'car', target: 'models/wild/variants/car_1.glb', map: ['z', 'y', 'x'], textureSize: 256, quality: 70, maxMaterials: 7 },
  { id: 'd4dcc5c38fee489094ce595722243259', slot: 'car', target: 'models/wild/variants/car_2.glb', map: ['z', 'y', 'x'], textureSize: 512, quality: 70 },
  // Camionetas: el Żuk y la Step Van.
  { id: 'bb4OJb5V4L0hgYjM3vtGvPB7ZMt', slot: 'van', target: 'models/wild/variants/van_1.glb', textureSize: 512, quality: 72 },
  { id: '37552782dca6402fabaac914e62e3783', slot: 'van', target: 'models/wild/variants/van_2.glb', textureSize: 512, quality: 70 },
  // Botes: "Venus" y el arrastrero de Svitzer.
  { id: 'ce4d6915e1d041459e08f2d8da521e86', slot: 'boat', target: 'models/wild/variants/boat_1.glb', map: ['z', 'y', 'x'], textureSize: 512, quality: 74 },
  { id: '172f7b2cddb942c4a6867e55bea4c47a', slot: 'boat', target: 'models/wild/variants/boat_2.glb', textureSize: 512, quality: 74 },
  // Postes: el de Electricidad de Helindu.
  { id: '7cb81ca1f1f045889cf5917b9ead7817', slot: 'pole', target: 'models/wild/variants/pole_1.glb', map: ['y', 'x', 'z'], textureSize: 384, quality: 70, maxMaterials: 7 },
  // Barriles: los dos de Sketchfab y los dos de Poly Haven.
  { id: '5a81fe9284a44a5a86b2141822a4af99', slot: 'barrel', target: 'models/wild/variants/barrel_1.glb', textureSize: 512, quality: 76 },
  { id: 'e82ab4d755884aeb8796372262509b9d', slot: 'barrel', target: 'models/wild/variants/barrel_2.glb', textureSize: 384, quality: 72, maxMaterials: 3 },
  { id: 'Barrel_01', slot: 'barrel', target: 'models/wild/variants/barrel_3.glb', textureSize: 512, quality: 76 },
  { id: 'Barrel_02', slot: 'barrel', target: 'models/wild/variants/barrel_4.glb', textureSize: 512, quality: 76 },
  // Rocas.
  { id: '70b586d54a1e46ab9398f25369a39df3', slot: 'boulder', target: 'models/wild/variants/boulder_1.glb', textureSize: 1024, quality: 74 },
  { id: '9a74494d93024599ae1655d908f34c03', slot: 'boulder', target: 'models/wild/variants/boulder_2.glb', textureSize: 1024, quality: 74 },
  { id: 'namaqualand_boulder_02', slot: 'crag', target: 'models/wild/variants/crag_1.glb', textureSize: 1024, quality: 74 },
  { id: 'd1f2ce6f71aa4c19adbdc541cc888194', slot: 'crag', target: 'models/wild/variants/crag_2.glb', textureSize: 1024, quality: 74 },
  { id: 'rock_moss_set_02', slot: 'slab', target: 'models/wild/variants/slab_1.glb', textureSize: 1024, quality: 74 },
  { id: 'b45a40fd145c4b9ba7bc5351d344db17', slot: 'slab', target: 'models/wild/variants/slab_2.glb', textureSize: 1024, quality: 74 },
  { id: '98cfb014188245a984d174c294a494b7', slot: 'rock_small', target: 'models/rocks/variants/rock_small_1.glb', textureSize: 1024, quality: 74 },
  { id: '112533f65f3d4848ae14d18ed59f0db2', slot: 'rock_small', target: 'models/rocks/variants/rock_small_2.glb', textureSize: 1024, quality: 74 },
  { id: '5206d4d96c2d428b9c1f7ee0e13bcffb', slot: 'rock_medium', target: 'models/rocks/variants/rock_medium_1.glb', textureSize: 1024, quality: 74 },
  { id: 'boulder_01', slot: 'rock_medium', target: 'models/rocks/variants/rock_medium_2.glb', textureSize: 1024, quality: 74 },
  { id: 'f9c05a8914a04b6aa3417d4a8db17c85', slot: 'rock_large', target: 'models/rocks/variants/rock_large_1.glb', textureSize: 1024, quality: 74 },
]

/** Cajas y topes de los árboles base (los mismos de `tools/assets/src/limits.ts` y `trees.py`). */
export const ARBOLES_BASE: Readonly<Record<string, { box: Box; limits: readonly number[] }>> = {
  pine_a: { box: { min: [-2.883, -1.066, -3.565], max: [3.275, 14.758, 2.935] }, limits: [24000, 4000, 800] },
  pine_b: { box: { min: [-2.029, -0.35, -3.945], max: [5.798, 11.745, 3.317] }, limits: [24000, 4000, 800] },
  pine_c: { box: { min: [-3.802, -0.352, -4.056], max: [3.816, 15.96, 4.306] }, limits: [24000, 4000, 800] },
  dead_tree: { box: { min: [-3.322, -0.376, -2.526], max: [4.482, 9.433, 2.821] }, limits: [12000, 2500, 600] },
  bush: { box: { min: [-1.853, -0.546, -1.979], max: [1.894, 2.532, 2.335] }, limits: [6000, 1500, 400] },
  broadleaf: { box: { min: [-5.794, -0.353, -5.797], max: [6.051, 11.439, 5.661] }, limits: [24000, 4000, 800] },
}

/** Árboles y arbustos externos: variantes deterministas de los 5 árboles/arbustos base. */
export const ARBOLES: readonly Variante[] = [
  { id: 'a50a5df3164246a5af97992cec33a143', slot: 'pine_a', target: 'models/trees/variants/pine_a_1.glb', textureSize: 512, quality: 72, maxMaterials: 4, cutout: true, sway: true, renameMaterials: true },
  { id: 'd45218a3fab349e5b1de040f29e7b6f9', slot: 'pine_a', target: 'models/trees/variants/pine_a_2.glb', textureSize: 512, quality: 72, maxMaterials: 4, cutout: true, sway: true, renameMaterials: true },
  { id: '3f39aa5485e94477a36b435f7a1a8b54', slot: 'pine_b', target: 'models/trees/variants/pine_b_1.glb', textureSize: 512, quality: 72, maxMaterials: 4, cutout: true, sway: true, renameMaterials: true },
  { id: 'dead_tree_trunk_02', slot: 'dead_tree', target: 'models/trees/variants/dead_tree_1.glb', map: ['z', 'x', 'y'], textureSize: 768, quality: 74, maxMaterials: 4, cutout: true, sway: true, renameMaterials: true },
  { id: '9bdd36641ef541adb51f0d01ddb07b2c', slot: 'dead_tree', target: 'models/trees/variants/dead_tree_2.glb', textureSize: 512, quality: 72, maxMaterials: 4, cutout: true, sway: true, renameMaterials: true },
  { id: 'shrub_03', slot: 'bush', target: 'models/trees/variants/bush_1.glb', textureSize: 512, quality: 76, maxMaterials: 4, cutout: true, sway: true, renameMaterials: true },
  { id: '8db54bf299954daa9ee29b233e923672', slot: 'bush', target: 'models/trees/variants/bush_2.glb', textureSize: 512, quality: 72, maxMaterials: 6, cutout: true, sway: true, renameMaterials: true },
  { id: 'island_tree_02', slot: 'broadleaf', target: 'models/trees/variants/broadleaf_1.glb', textureSize: 512, quality: 72, maxMaterials: 6, cutout: true, sway: true, renameMaterials: true },
  { id: 'shrub_02', slot: 'bush', target: 'models/trees/variants/bush_3.glb', textureSize: 512, quality: 76, maxMaterials: 4, cutout: true, sway: true, renameMaterials: true },
]

/** Cajas y topes de los acantilados base (los mismos de `models/wild/cliff_*.glb` y `wild.ts`). */
export const ACANTILADOS_BASE: Readonly<Record<string, { box: Box; limits: readonly number[] }>> = {
  cliff_blocks: { box: { min: [-4.199, -0.895, -2.1], max: [4.204, 4.802, 2.102] }, limits: [6000, 1500, 320] },
  cliff_beds: { box: { min: [-3.8, -0.9, -2], max: [3.8, 5.195, 2.004] }, limits: [5000, 1300, 280] },
  cliff_slate: { box: { min: [-3.8, -0.906, -2], max: [3.8, 4.998, 2] }, limits: [5000, 1300, 280] },
  cliff_alcove: { box: { min: [-2.706, -0.893, -2.299], max: [2.699, 5.4, 2.302] }, limits: [5000, 1300, 280] },
  cliff_pillar: { box: { min: [-1.9, -0.885, -1.7], max: [1.9, 7.2, 1.7] }, limits: [4500, 1100, 240] },
  fallen_block: { box: { min: [-1.806, -0.512, -1.353], max: [1.806, 1.904, 1.363] }, limits: [1600, 450, 120] },
  rubble: { box: { min: [-2.693, -0.417, -1.905], max: [2.69, 1.25, 1.903] }, limits: [3200, 900, 240] },
  sea_arch: { box: { min: [-6.5, -2.401, -2.613], max: [6.5, 8.599, 2.598] }, limits: [7000, 1800, 420] },
}

/** Acantilados elegidos que reemplazan a los 8 base (C-1739). */
export const ACANTILADOS: readonly Variante[] = [
  { id: 'rock_face_01', slot: 'cliff_blocks', target: 'models/wild/cliff_blocks.glb', map: ['x', 'y', 'z'], textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.35, thickness: 0.4 },
  { id: 'rock_face_02', slot: 'cliff_beds', target: 'models/wild/cliff_beds.glb', map: ['x', 'y', '-z'], textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.4, thickness: 0.4 },
  { id: 'coastal_cliff_01', slot: 'cliff_slate', target: 'models/wild/cliff_slate.glb', map: ['x', 'y', '-z'], textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.55, thickness: 0.4 },
  { id: 'mountainside', slot: 'cliff_alcove', target: 'models/wild/cliff_alcove.glb', map: ['x', 'y', '-z'], textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.55, thickness: 0.4 },
  { id: '082da1166a814c6e9c9e6c1b38159e4e', slot: 'cliff_pillar', target: 'models/wild/cliff_pillar.glb', textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.55, thickness: 0.4 },
  { id: '14fe5023840146179c8515093e88fae0', slot: 'fallen_block', target: 'models/wild/fallen_block.glb', textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.55, thickness: 0.4 },
  { id: '587dc66ec17e4c3da88bc2714b23452f', slot: 'rubble', target: 'models/wild/rubble.glb', textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.55, thickness: 0.4 },
]

/** Los 2 acantilados restantes, variantes visuales deterministas de su base. */
export const ACANTILADOS_VARIANTES: readonly Variante[] = [
  { id: '6ecad9d2b2294fd387577a05ba7e8bdb', slot: 'cliff_slate', target: 'models/wild/variants/cliff_slate_1.glb', textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.55, thickness: 0.4 },
  { id: '166ad4fc797c4289ae20e665e3b6a1d0', slot: 'cliff_beds', target: 'models/wild/variants/cliff_beds_1.glb', textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.55, thickness: 0.4 },
  { id: 'd1a80d182db148d3989e440244378b64', slot: 'cliff_alcove', target: 'models/wild/variants/cliff_alcove_1.glb', textureSize: 512, quality: 70, maxMaterials: 8 , bulge: 0.55, thickness: 0.4 },
]

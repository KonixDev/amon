/**
 * Variantes visuales de C-1739: modelos elegidos que no ocupan un slot propio sino que se agregan como aspecto
 * determinista del mismo prop (`blood/nature/trees.blood`). Comparten caja, choque y topes con su slot base.
 */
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
}

export const VARIANTES: readonly Variante[] = [
  // Autos: el colectivo destruido y el conjunto de autos destruidos, al mismo choque del auto.
  { id: 'fdf39ca893a64368af45f82a6b6d68a4', slot: 'car', target: 'models/wild/variants/car_1.glb', map: ['z', 'y', 'x'], textureSize: 256, quality: 70, maxMaterials: 7 },
  { id: 'd4dcc5c38fee489094ce595722243259', slot: 'car', target: 'models/wild/variants/car_2.glb', map: ['z', 'y', 'x'], textureSize: 512, quality: 70 },
  // Camionetas: el Żuk.
  { id: 'bb4OJb5V4L0hgYjM3vtGvPB7ZMt', slot: 'van', target: 'models/wild/variants/van_1.glb', textureSize: 512, quality: 72 },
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

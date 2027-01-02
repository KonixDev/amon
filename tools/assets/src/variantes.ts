/**
 * Otros dibujos del mismo objeto del mundo (C-1739), con originales elegidos por el cliente (`VARIANTS` en
 * `blood/nature/trees.blood`). Cada uno va a su medida real. Si no choca como el de siempre, lleva sus propias cajas (`boxes`),
 * que salen de acá a `blood/sim/variant_boxes.blood`: el servidor y el navegador saben cuál toca por el lugar donde está.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type CliffFit, cliffVariantsSource, fitBoxes } from './cliffs.ts'
import { ELEGIDOS, OBJAVERSE_GLBS, type Elegido } from './elegidos.ts'
import { type ExternalOptions, packExterno } from './externo.ts'
import { ASSETS_DIR, CACHE_DIR, REPO_DIR } from './paths.ts'
import { download, modelGltf } from './polyhaven.ts'
import { type StoneFit, ballsSource, fitStone, nearMesh, stonesSource } from './stones.ts'

/** x del centro, piso, z del centro, medio ancho, alto y medio largo, en metros y en los ejes del modelo. */
export type VariantBox = readonly [x: number, floor: number, z: number, hx: number, height: number, hz: number]

export interface Variante {
  /** `id` del catálogo `elegidos.ts`. */
  id: string
  /** El objeto del que es otro dibujo: un `PropKind`, en minúscula. */
  base: string
  /** Archivo final dentro de `assets/`. */
  target: string
  make: ExternalOptions
  /** A qué tamaño de textura se baja de Poly Haven, si no es el de siempre. */
  scan?: '4k'
  /** Su choque, cuando no es el de la base. Las piedras no lo escriben: se mide en la malla (`stones.ts`). */
  boxes?: readonly VariantBox[]
}

/** Topes de los vehículos: los del auto y la camioneta de siempre (`wild.ts`). */
const VEHICLE = [9000, 2200, 450]

/** Topes de las piedras: los del peñasco de siempre para las grandes, y menos para las que se repiten por cientos. */
const HUGE = { limits: [5000, 1200, 250], textureSize: 1536, quality: 40, skirt: 0.6, bake: { reach: 0.08, stone: {} } } as const
const STONE = { limits: [4000, 1000, 220], quality: 44, skirt: 0.4, bake: { reach: 0.035, stone: {} } } as const
const PEBBLE = { limits: [2200, 600, 140], quality: 44, skirt: 0.15, bake: { reach: 0.02, stone: {} } } as const

/** Acantilados: los topes, el gris y el fondo de los de siempre (`wild.ts`). `FACE`: un escaneo de una sola cara. */
const CLIFF = { limits: [5000, 1300, 280], textureSize: 1536, quality: 38, bake: { reach: 0.12, stone: { grey: 0.182, keep: 0.16, grain: 0.8, contrast: 0.8, level: 0.15, crease: 80 } } } as const
const FACE = { ...CLIFF, size: { axis: 'x', meters: 7.6 }, facade: { deep: 4 }, remesh: 0.06, limits: [7000, 1600, 320], bake: { ...CLIFF.bake, stone: { ...CLIFF.bake.stone, crease: 180 } } } as const

/** Las mismas que dibuja el juego, y en el mismo orden: una prueba compara las dos listas. */
export const VARIANTES: readonly Variante[] = [
  // Piedras: horneadas con el gris y la veta de la del mundo (`STONE`), a una sola escala y cerradas por abajo.
  {
    id: '112533f65f3d4848ae14d18ed59f0db2', base: 'rock_small', target: 'models/rocks/variants/rock_small_2.glb',
    make: { ...PEBBLE, size: { axis: 'x', meters: 1 }, sink: 0.12 },
  },
  {
    id: 'rock_07', base: 'rock_small', target: 'models/rocks/variants/rock_small_1.glb',
    make: { ...PEBBLE, size: { axis: 'z', meters: 1.05 }, sink: 0.06 },
  },
  // Finita: va inclinada, con una punta enterrada.
  {
    id: 'rock_09', base: 'rock_small', target: 'models/rocks/variants/rock_small_3.glb',
    make: { ...PEBBLE, turn: [['x', 24]], size: { axis: 'z', meters: 1.02 }, sink: 0.18 },
  },
  {
    id: 'stone_01', base: 'rock_small', target: 'models/rocks/variants/rock_small_4.glb',
    make: { ...PEBBLE, size: { axis: 'x', meters: 1.05 }, sink: 0.1 },
  },
  {
    id: '98cfb014188245a984d174c294a494b7', base: 'rock_medium', target: 'models/rocks/variants/rock_medium_1.glb',
    make: { ...STONE, size: { axis: 'x', meters: 2 }, sink: 0.12 },
  },
  {
    id: 'namaqualand_boulder_05', base: 'rock_medium', target: 'models/rocks/variants/rock_medium_2.glb',
    make: { ...STONE, size: { axis: 'x', meters: 2.05 }, sink: 0.08 },
  },
  {
    id: 'namaqualand_boulder_06', base: 'rock_medium', target: 'models/rocks/variants/rock_medium_3.glb',
    make: { ...STONE, size: { axis: 'z', meters: 1.95 }, sink: 0.15 },
  },
  // La única del juego de ocho que no usaba ya otra piedra o un mineral.
  {
    id: 'rock_moss_set_02', base: 'rock_medium', target: 'models/rocks/variants/rock_medium_4.glb',
    make: { ...STONE, pick: { nodes: ['rock_moss_set_02_rock09'] }, size: { axis: 'x', meters: 2 }, sink: 0.1 },
  },
  // Dos de las cinco del conjunto, sin el pasto que traen al pie.
  {
    id: 'b45a40fd145c4b9ba7bc5351d344db17', base: 'rock_medium', target: 'models/rocks/variants/rock_medium_5.glb',
    make: { ...STONE, pick: { nodes: ['Object_6'] }, trim: { min: [-9, 0.06, -9], max: [9, 9, 9] }, size: { axis: 'z', meters: 1.85 }, sink: 0.25 },
  },
  {
    id: 'b45a40fd145c4b9ba7bc5351d344db17', base: 'rock_medium', target: 'models/rocks/variants/rock_medium_6.glb',
    make: { ...STONE, pick: { nodes: ['Object_10'] }, trim: { min: [-9, 0.06, -9], max: [9, 9, 9] }, size: { axis: 'z', meters: 1.7 }, sink: 0.2 },
  },
  // Sin el disco de pedregullo sobre el que se la fotografió.
  {
    id: '70b586d54a1e46ab9398f25369a39df3', base: 'rock_large', target: 'models/rocks/variants/rock_large_1.glb',
    make: { ...STONE, trim: { min: [-9, -10.02, -9], max: [9, 9, 9] }, size: { axis: 'x', meters: 3.25 }, sink: 0.15 },
  },
  {
    id: 'namaqualand_boulder_02', base: 'rock_large', target: 'models/rocks/variants/rock_large_2.glb',
    make: { ...STONE, size: { axis: 'x', meters: 3.5 }, sink: 0.03 },
  },
  {
    id: 'boulder_01', base: 'rock_large', target: 'models/rocks/variants/rock_large_3.glb',
    make: { ...STONE, size: { axis: 'z', meters: 3.5 }, sink: 0.3 },
  },
  // La Cloughmore Stone: 4 a 5 m de granito que dejó un glaciar. Se la gira hasta dejar la loma a nivel y se corta justo encima.
  {
    id: '9a74494d93024599ae1655d908f34c03', base: 'boulder', target: 'models/wild/variants/boulder_1.glb',
    make: { ...HUGE, turn: [['z', 12]], trim: { min: [-0.5, -6.45, -1.8], max: [4.6, 0, 2.6] }, size: { axis: 'x', meters: 5.1 }, sink: 0.45 },
  },
  {
    id: 'b66d5b63deb447299ca3effa904bc789', base: 'boulder', target: 'models/wild/variants/boulder_2.glb',
    make: { ...HUGE, size: { axis: 'x', meters: 5.4 }, sink: 0.45 },
  },
  // Agujas: dos peñascos largos, parados. Son los que el escaneo trae enteros, sin base abierta.
  {
    id: 'namaqualand_boulder_06', base: 'crag', target: 'models/wild/variants/crag_1.glb',
    make: { ...HUGE, turn: [['x', 90]], size: { axis: 'y', meters: 8.8 }, sink: 1.1, bake: { reach: 0.08, stone: { keep: 0.16 } } },
  },
  {
    id: '98cfb014188245a984d174c294a494b7', base: 'crag', target: 'models/wild/variants/crag_2.glb',
    make: { ...HUGE, turn: [['z', 90]], size: { axis: 'y', meters: 8 }, sink: 1.1 },
  },
  // Afloramiento de costa, sin la punta angosta que se iba para un costado ni la arena del pie.
  {
    id: 'f9c05a8914a04b6aa3417d4a8db17c85', base: 'slab', target: 'models/wild/variants/slab_1.glb',
    make: { ...HUGE, trim: { min: [-1.35, -9, -9], max: [9, 9, 2.35] }, even: true, size: { axis: 'x', meters: 6.2 }, sink: 0.85, skirt: 0.3, open: true },
  },
  // Dos recortes de una ladera de 10 m, a su medida: capas paradas, como las de la pizarra.
  {
    id: 'mountainside', base: 'cliff_slate', target: 'models/wild/variants/cliff_slate_1.glb',
    make: { ...FACE, turn: [['y', 180]], trim: { min: [-3.9, 0.9, -9], max: [3.9, 7.2, 9] }, sink: 0.9, remesh: 0.085 },
  },
  {
    id: 'mountainside', base: 'cliff_slate', target: 'models/wild/variants/cliff_slate_2.glb',
    make: { ...FACE, turn: [['y', 180]], trim: { min: [-3.9, 3.9, -9], max: [3.9, 10.1, 9] }, sink: 0.9, remesh: 0.085 },
  },
  // Las dos «Rock Face» son lajas acostadas a 45°: van más paradas. De la primera, lo que está debajo de la cornisa.
  {
    id: 'rock_face_01', base: 'cliff_beds', target: 'models/wild/variants/cliff_beds_1.glb',
    make: { ...FACE, turn: [['y', 180], ['x', -32]], trim: { min: [-2.3, 0.35, -9], max: [1.4, 3, 9] }, sink: 0.5 },
  },
  {
    id: 'rock_face_02', base: 'cliff_beds', target: 'models/wild/variants/cliff_beds_2.glb',
    make: { ...FACE, turn: [['y', 180], ['x', -28], ['y', 15]], trim: { min: [-0.7, 0.72, -9], max: [1.9, 2.6, 9] }, sink: 0.45 },
  },
  // 7,8 m del medio de una pared de 15, a su medida.
  {
    id: '166ad4fc797c4289ae20e665e3b6a1d0', base: 'cliff_beds', target: 'models/wild/variants/cliff_beds_3.glb',
    make: { ...FACE, turn: [['y', 180]], trim: { min: [-4.2, 8.1, -9], max: [3.6, 14.1, 9] }, sink: 0.9 },
  },
  // 8 de los 92 m de un acantilado de costa, a su medida: por eso la foto de 4K.
  {
    id: 'coastal_cliff_01', base: 'cliff_beds', target: 'models/wild/variants/cliff_beds_4.glb', scan: '4k',
    make: { ...FACE, turn: [['y', 180]], trim: { min: [-4, 0, -9], max: [4, 6.2, 9] }, sink: 0.9 },
  },
  // La torre de bloques de DJMaesen, a un tercio de los 16 m del original. Entera: alrededor de la cantera van sueltos y se los ve de todos lados.
  {
    id: '14fe5023840146179c8515093e88fae0', base: 'cliff_blocks', target: 'models/wild/variants/cliff_blocks_1.glb',
    make: { ...CLIFF, pick: { nodes: ['cliff3_cliff2_0'] }, turn: [['y', 60]], size: { axis: 'y', meters: 5.3 }, sink: 0.5, skirt: 0.3 },
  },
  {
    id: '14fe5023840146179c8515093e88fae0', base: 'cliff_alcove', target: 'models/wild/variants/cliff_alcove_1.glb',
    make: { ...CLIFF, pick: { nodes: ['cliff3_cliff2_0'] }, turn: [['y', 180]], size: { axis: 'x', meters: 5.4 }, sink: 0.6, skirt: 0.3 },
  },
  // Un Mercedes «Ponton» escaneado entre la maleza: 4,46 m, y 4,7 con las ramas. El recorte le saca el piso.
  {
    id: 'b288c431e9a54e9b9c4c80ca466231ca', base: 'car', target: 'models/wild/variants/car_1.glb',
    make: { turn: [['y', 189]], trim: { min: [-5, 1.1, 9], max: [14.2, 30, 50.4] }, size: { axis: 'z', meters: 4.7 }, sink: 0.06, limits: VEHICLE, bake: { reach: 0.06 } },
    boxes: [[-0.03, 0, 0, 0.93, 0.86, 2.3], [0, 0.86, -1.6, 0.75, 0.27, 0.72], [-0.05, 0.86, 0.15, 0.72, 0.54, 1]],
  },
  // Żuk A-07: 4,35 m de largo y 2 de alto.
  {
    id: 'bb4OJb5V4L0hgYjM3vtGvPB7ZMt', base: 'van', target: 'models/wild/variants/van_1.glb',
    make: { turn: [['y', 180]], size: { axis: 'z', meters: 4.35 }, sink: 0.05, limits: VEHICLE },
    boxes: [[0, 0, 0, 0.82, 1.28, 2.15], [0, 1.28, 0.08, 0.76, 0.73, 2]],
  },
  // Camión liviano de caja abierta: 4,5 m. Se puede subir a la caja.
  {
    id: '0e44906698d74142a58cd90addbba927', base: 'van', target: 'models/wild/variants/van_2.glb',
    make: { turn: [['y', 236.5]], size: { axis: 'z', meters: 4.5 }, sink: 0.05, limits: [5600, 2200, 1300] },
    boxes: [[0.09, 0, -1.47, 0.86, 1.9, 0.72], [0.1, 0, 0.73, 0.88, 0.72, 1.48], [-0.75, 0.72, 0.73, 0.04, 0.36, 1.48], [0.95, 0.72, 0.73, 0.04, 0.36, 1.48], [0.1, 0.72, 2.17, 0.88, 0.44, 0.04]],
  },
  // Furgón de reparto: 5 m. El escaneo se hizo desde el suelo e inventó el techo, que se aplasta; la puerta apoyada es del original.
  {
    id: '37552782dca6402fabaac914e62e3783', base: 'van', target: 'models/wild/variants/van_3.glb',
    make: { turn: [['y', 192]], trim: { min: [-5.6, -3.2, -14], max: [4.5, 9, 3.9] }, flat: 5.25, size: { axis: 'z', meters: 5 }, sink: 0.08, limits: VEHICLE, bake: { reach: 0.06 } },
    boxes: [[-0.21, 0, 0.15, 1.1, 2.47, 2.25], [-0.21, 0, -2.3, 1.05, 1.25, 0.2], [1.13, 0, -0.35, 0.24, 1, 0.65]],
  },
  // Bote de remos de 3,9 m, sin los remos, que abiertos miden más que el bote.
  {
    id: '9922d5678af84adeb1c9b479856446ca', base: 'boat', target: 'models/wild/variants/boat_1.glb',
    make: { turn: [['y', 180]], pick: { skip: ['Cylinder_low.001_Material_0'] }, size: { axis: 'z', meters: 3.9 }, sink: 0.15, limits: [4300, 1100, 250] },
    boxes: [[0, 0, -1.45, 0.38, 0.6, 0.47], [0, 0, 0.47, 0.7, 0.56, 1.45]],
  },
  // «Venus», un cuatro remos de las Shetland: 5,4 m con el timón.
  {
    id: 'ce4d6915e1d041459e08f2d8da521e86', base: 'boat', target: 'models/wild/variants/boat_2.glb',
    make: { turn: [['y', 90]], size: { axis: 'z', meters: 5.4 }, sink: 0.2, limits: [6000, 1500, 300], bake: { reach: 0.03 } },
    boxes: [[0, 0, -2.12, 0.38, 0.84, 0.5], [0, 0, -0.1, 0.7, 0.62, 1.52], [0, 0, 1.75, 0.38, 0.72, 0.33]],
  },
  // Tambores de 200 litros: 0,57 de ancho y 0,88 de alto. El original trae dos; va el parado.
  {
    id: 'ec37cc2a844f4f0ca0873d85a8b3b976', base: 'barrel', target: 'models/wild/variants/barrel_1.glb',
    make: { pick: { nodes: ['barrel_oil_barrel_oil_0'] }, size: { axis: 'y', meters: 0.91 }, sink: 0.02, limits: [1300, 500, 300] },
  },
  {
    id: '5a81fe9284a44a5a86b2141822a4af99', base: 'barrel', target: 'models/wild/variants/barrel_2.glb',
    make: { size: { axis: 'y', meters: 0.89 }, sink: 0.02, limits: [1400, 500, 470] },
  },
  {
    id: 'Barrel_01', base: 'barrel', target: 'models/wild/variants/barrel_3.glb',
    make: { size: { axis: 'y', meters: 0.89 }, sink: 0.02, limits: [1400, 500, 300] },
  },
  {
    id: 'Barrel_02', base: 'barrel', target: 'models/wild/variants/barrel_4.glb',
    make: { size: { axis: 'y', meters: 0.9 }, sink: 0.02, limits: [1400, 500, 440] },
  },
]

/**
 * Los árboles que son otro dibujo de uno del juego. Los arma `trees.ts`, con la corteza, el viento, los niveles y la imagen de lejos de los
 * demás árboles, y van después de `VARIANTES` en la lista del juego.
 */
export const ARBOLES: readonly Pick<Variante, 'id' | 'base' | 'target'>[] = [
  { id: '9bdd36641ef541adb51f0d01ddb07b2c', base: 'dead_tree', target: 'models/trees/dead_tree_1.glb' },
]

/** La ficha de una variante en el catálogo: autor, licencia y de dónde se baja. */
export function originalOf(variant: Pick<Variante, 'id' | 'target'>): Elegido {
  const entry = ELEGIDOS.find((one) => one.id === variant.id)
  if (!entry) throw new Error(`Variante sin original: ${variant.target}`)
  return entry
}

export async function sourceOf({ id, fuente }: Elegido, { make, scan }: Pick<Variante, 'scan'> & { make: Pick<ExternalOptions, 'bake'> }): Promise<string> {
  if (fuente.tipo === 'polyhaven') return modelGltf(fuente.id, scan ?? (make.bake ? '2k' : '1k'))
  if (fuente.tipo === 'objaverse') return download(`${OBJAVERSE_GLBS}${fuente.ruta}`, join(CACHE_DIR, 'objaverse', `${fuente.uid}.glb`))
  throw new Error(`Bloqueado: ${id}`)
}

const BOXES_FILE = join(REPO_DIR, 'blood/sim/variant_boxes.blood')
const STONES_FILE = join(REPO_DIR, 'blood/sim/variant_rocks.blood')
const BALLS_FILE = join(REPO_DIR, 'blood/nature/variant_balls.blood')
const CLIFFS_FILE = join(REPO_DIR, 'blood/sim/variant_cliffs.blood')

/** Las piedras con choque propio, y entre qué escalas las pone el mundo (`blood/worldgen/sector.blood`). Las chicas entran en el de la suya. */
export const STONE_SCALES: Readonly<Record<string, readonly number[]>> = { boulder: [0.55, 1.25], crag: [0.55, 1.25], slab: [0.55, 1.25], rock_large: [0.7, 0.96], rock_medium: [0.96, 1.45] }
const ownCollider = ({ base, boxes }: Variante): boolean => boxes !== undefined || base in STONE_SCALES || isCliff(base)
const isCliff = (base: string): boolean => base.startsWith('cliff_')
const lookOf = ({ base, target }: Variante): number => VARIANTES.filter((one) => one.base === base).findIndex((one) => one.target === target) + 1

/** Las cajas de cada acantilado, medidas en las mallas de `assets/` como las de los de siempre. */
export async function measureCliffs(): Promise<{ kind: string; look: number; target: string; fit: CliffFit }[]> {
  return Promise.all(VARIANTES.filter(({ base }) => isCliff(base)).map(async (variant) => {
    const { position, index } = await nearMesh(join(ASSETS_DIR, variant.target))
    return { kind: variant.base.toUpperCase(), look: lookOf(variant), target: variant.target, fit: fitBoxes(position, index, { first: 1.5, step: 1.12, near: 6 }) }
  }))
}

/** Mide las piedras en las mallas de `assets/`; sin `zones`, no busca dónde entra el punto marcado. */
export async function measureStones(zones = true): Promise<{ kind: string; look: number; place: number; target: string; fit: StoneFit }[]> {
  return Promise.all(VARIANTES.filter(({ base }) => base in STONE_SCALES).map(async (variant) => ({
    kind: variant.base.toUpperCase(), look: lookOf(variant), place: VARIANTES.indexOf(variant), target: variant.target,
    fit: fitStone(await nearMesh(join(ASSETS_DIR, variant.target)), zones ? STONE_SCALES[variant.base]! : []),
  })))
}

/** El choque de las variantes, en Blood. Los números de dibujo son los de `variant_look`: 1 es la primera variante de su base. */
export function variantBoxesSource(): string {
  const own = [...new Set(VARIANTES.filter(ownCollider).map(({ base }) => base))].map((base) => ({ base, all: VARIANTES.filter((one) => one.base === base) }))
  const rows = own.flatMap(({ base, all }) => all.flatMap(({ target, boxes }, i) => (boxes ? [{ base, look: i + 1, target, boxes }] : [])))
  const real = (v: number): string => v.toFixed(2)
  const kind = (base: string): string => `amon.worldgen.PropKind.${base.toUpperCase()}`
  const start = (row: number): number => rows.slice(0, row).reduce((sum, { boxes }) => sum + boxes.length, 0)
  return `/// Generado por \`tools/assets/src/variantes.ts\`: no se toca a mano.
namespace amon.sim

/// Cuántas variantes tiene cada objeto con alguna que choca distinto.
priv const VARIANT_COUNTS: [[u8; 2]; ${own.length}] = [${own.map(({ base, all }) => `[${kind(base)}, ${all.length}]`).join(', ')}]
/// Objeto, número de dibujo, y desde dónde hasta dónde van sus cajas.
priv const VARIANT_SPANS: [[u64; 4]; ${rows.length}] = [
${rows.map(({ base, look, boxes }, i) => `    [${kind(base)}.to_u64(), ${look}, ${start(i)}, ${start(i) + boxes.length}],`).join('\n')}
]
/// Por caja, con \`scale\` 1 y en los ejes del modelo: x del centro, piso, z del centro, medio ancho, alto y medio largo.
priv const VARIANT_BOXES: [[f64; 6]; ${start(rows.length)}] = [
${rows.map(({ target, boxes }) => `    // ${target}\n${boxes.map((box) => `    [${box.map(real).join(', ')}],`).join('\n')}`).join('\n')}
]
`
}

/** `AMON_ASSETS_SOLO=car_1,van_3` rehace solo esas. */
export async function buildVariantes(): Promise<void> {
  writeFileSync(BOXES_FILE, variantBoxesSource())
  const only = process.env['AMON_ASSETS_SOLO']?.split(',')
  // De a una: un escaneo de dos millones de triángulos ocupa varios gigas.
  for (const variant of VARIANTES) {
    if (only && !only.some((name) => variant.target.endsWith(`/${name}.glb`))) continue
    await packExterno(await sourceOf(originalOf(variant), variant), join(ASSETS_DIR, variant.target), variant.make)
  }
  const stones = await measureStones()
  writeFileSync(STONES_FILE, stonesSource(stones))
  writeFileSync(BALLS_FILE, ballsSource(stones))
  writeFileSync(CLIFFS_FILE, cliffVariantsSource(await measureCliffs()))
}

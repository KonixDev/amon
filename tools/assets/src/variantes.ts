/**
 * Otros dibujos del mismo objeto del mundo (C-1739), con originales elegidos por el cliente (`VARIANTS` en
 * `blood/nature/trees.blood`). Cada uno va a su medida real. Si no choca como el de siempre, lleva sus propias cajas (`boxes`),
 * que salen de acá a `blood/sim/variant_boxes.blood`: el servidor y el navegador saben cuál toca por el lugar donde está.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ELEGIDOS, OBJAVERSE_GLBS, type Elegido } from './elegidos.ts'
import { type ExternalOptions, packExterno } from './externo.ts'
import { ASSETS_DIR, CACHE_DIR, REPO_DIR } from './paths.ts'
import { download, modelGltf } from './polyhaven.ts'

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
  /** Su choque, cuando no es el de la base. */
  boxes?: readonly VariantBox[]
}

/** Topes de los vehículos: los del auto y la camioneta de siempre (`wild.ts`). */
const VEHICLE = [9000, 2200, 450]

/** Las mismas que dibuja el juego, y en el mismo orden: una prueba compara las dos listas. */
export const VARIANTES: readonly Variante[] = [
  {
    id: '112533f65f3d4848ae14d18ed59f0db2', base: 'rock_small', target: 'models/rocks/variants/rock_small_2.glb',
    make: { size: { axis: 'x', meters: 1 }, sink: 0.12, limits: [16000, 3500, 700], quality: 74 },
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

/** La ficha de una variante en el catálogo: autor, licencia y de dónde se baja. */
export function originalOf(variant: Variante): Elegido {
  const entry = ELEGIDOS.find((one) => one.id === variant.id)
  if (!entry) throw new Error(`Variante sin original: ${variant.target}`)
  return entry
}

async function sourceOf({ id, fuente }: Elegido): Promise<string> {
  if (fuente.tipo === 'polyhaven') return modelGltf(fuente.id, '1k')
  if (fuente.tipo === 'objaverse') return download(`${OBJAVERSE_GLBS}${fuente.ruta}`, join(CACHE_DIR, 'objaverse', `${fuente.uid}.glb`))
  throw new Error(`Bloqueado: ${id}`)
}

const BOXES_FILE = join(REPO_DIR, 'blood/sim/variant_boxes.blood')

/** El choque de las variantes, en Blood. Los números de dibujo son los de `variant_look`: 1 es la primera variante de su base. */
export function variantBoxesSource(): string {
  const own = [...new Set(VARIANTES.flatMap(({ base, boxes }) => (boxes ? [base] : [])))].map((base) => ({ base, all: VARIANTES.filter((one) => one.base === base) }))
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
    await packExterno(await sourceOf(originalOf(variant)), join(ASSETS_DIR, variant.target), variant.make)
  }
}

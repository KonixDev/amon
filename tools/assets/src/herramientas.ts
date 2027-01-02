/**
 * Herramientas de mano y explosivos elegidos por el cliente (C-1739): reemplazan al de siempre, a su medida real. Como todo lo que va en
 * la mano, el mango va en Y con el filo o la punta hacia -Z, y el origen, en el medio de la empuñadura (`grip`).
 */
import { join } from 'node:path'
import { ELEGIDOS, OBJAVERSE_GLBS, type Elegido } from './elegidos.ts'
import { type ExternalOptions, packExterno } from './externo.ts'
import { ASSETS_DIR, CACHE_DIR } from './paths.ts'
import { download } from './polyhaven.ts'

export interface Herramienta {
  /** `id` del catálogo `elegidos.ts`. */
  id: string
  /** Archivo final dentro de `assets/`. */
  target: string
  make: ExternalOptions
}

const TOOL = { limits: [7000, 2200, 700], quality: 80 } as const

export const HERRAMIENTAS: readonly Herramienta[] = [
  // Vino inclinada: las direcciones son las de sus propios nodos. Sin la etiqueta ni el recuadro negro que tiene pintado debajo.
  {
    id: 'e167efcb7a01479babb99a2997878211', target: 'models/weapons/metal_hatchet.glb',
    make: { ...TOOL, pick: { skip: ['axe_label_low_axe_0'] }, patches: [{ x: 236, y: 74, width: 68, height: 104, fromX: 166 }], aim: { up: [-0.899, 0.4, -0.179], front: [-0.386, -0.53, 0.755] }, size: { axis: 'y', meters: 0.5 }, grip: { axis: 'y', at: 0.175 } },
  },
  // Golpea con la cara chata; la cuña queda del lado de quien lo empuña.
  {
    id: 'a0e76cba79784776b4346e6ae1732472', target: 'models/weapons/hammer.glb',
    make: { ...TOOL, several: true, aim: { up: [-1, 0, 0], front: [0, 1, 0] }, size: { axis: 'y', meters: 0.4 }, grip: { axis: 'y', at: 0.175 } },
  },
  // La punta adelante y la azuela atrás. La cabeza es de metal: va en el pico de metal.
  {
    id: 'd1fe496bfc16495187d5515433fd1eb8', target: 'models/weapons/metal_pickaxe.glb',
    make: { ...TOOL, several: true, aim: { up: [0, 1, 0], front: [1, 0, 0] }, size: { axis: 'y', meters: 0.52 }, grip: { axis: 'y', at: 0.19 } },
  },
  {
    id: 'f61070945153418fa11c4abae286b292', target: 'models/weapons/spear.glb',
    make: { ...TOOL, several: true, aim: { up: [0, 1.55, -1.28], front: [0, 1.28, 1.55] }, size: { axis: 'z', meters: 1.95 }, grip: { axis: 'z', at: 0.72 } },
  },
  {
    id: 'e34b86256f1f44fba4073fc0ee00fdd7', target: 'models/weapons/torch.glb',
    make: { ...TOOL, limits: [9000, 3000, 2500], aim: { up: [-1, 0, 0], front: [0, 0, 1] }, size: { axis: 'y', meters: 0.56 }, grip: { axis: 'y', at: 0.18 } },
  },
  // El reloj mira a quien la pone; el dorso de los cartuchos, a la pared.
  {
    id: '0f5deb2dcbd9416dac3b72a3fd85d054', target: 'models/props/homemade_bomb.glb',
    make: { ...TOOL, limits: [7000, 2800, 2000], aim: { up: [0, 1, 0], front: [0, 0, 1] }, size: { axis: 'x', meters: 0.29 }, back: 0.1 },
  },
  // Parada: el teléfono queda derecho y el centro, en el de su caja de choque.
  {
    id: 'b72abe326c5d4bc5affe67e41edb88ad', target: 'models/props/explosive_charge.glb',
    make: { ...TOOL, limits: [6000, 1600, 600], pick: { skip: ['Glass'] }, aim: { up: [0, 0, -1], front: [0, 1, 0] }, size: { axis: 'y', meters: 0.27 }, back: 0.075 },
  },
]

export function originalDe({ id }: Herramienta): Elegido {
  const entry = ELEGIDOS.find((one) => one.id === id)
  if (!entry) throw new Error(`Herramienta sin original: ${id}`)
  return entry
}

/** `AMON_ASSETS_SOLO=torch,spear` rehace solo esas. */
export async function buildHerramientas(folder = ASSETS_DIR): Promise<void> {
  const only = process.env['AMON_ASSETS_SOLO']?.split(',')
  for (const one of HERRAMIENTAS) {
    if (only && !only.some((name) => one.target.endsWith(`/${name}.glb`))) continue
    const { fuente, titulo } = originalDe(one)
    if (fuente.tipo !== 'objaverse') throw new Error(`No se puede bajar: ${titulo}`)
    await packExterno(await download(`${OBJAVERSE_GLBS}${fuente.ruta}`, join(CACHE_DIR, 'objaverse', `${fuente.uid}.glb`)), join(folder, one.target), one.make)
  }
}

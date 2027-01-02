/** Cómo se agarra cada cosa que no es un arma de fuego. Los nombres son los de `ItemId`. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Grasp } from './grasp.ts'
import { FINGER_NAMES, type Finger } from './grip.ts'
import { ARM_BONES, type Rest, need, restLocals } from './rig.ts'

export type Six = readonly [x: number, y: number, z: number, rx?: number, ry?: number, rz?: number]
type Point = readonly [x: number, y: number, z: number]
export interface HandSpec {
  /** De qué mano del artista se parte: el puño del cuchillo, o la que sostiene el guardamanos del fusil, vista como derecha. */
  from: 'fist' | 'cradle' | keyof typeof SHAPES
  /** Dónde va el medio de la palma respecto de la empuñadura, y su giro (`YXZ`). Sin giro, los dedos van a `-Z` y la palma mira a `-X`. */
  palm: Six
  grasp?: Grasp
  /** Cuánto se hunde la palma; `false` = se queda donde dice, toque o no. */
  rest?: number | false
  /** La yema de estos dedos, en ese punto, en vez de cerrarse hasta tocar. */
  pins?: Partial<Record<Finger, Point>>
  /** Apoya sobre la envolvente maciza de lo que tiene cerca, y no sobre su malla: los montones y la ropa son cáscaras abiertas. */
  hull?: boolean
  /** Es la izquierda: se dice y se resuelve como derecha sobre el objeto en el espejo, y se da vuelta al final. */
  left?: boolean
  /** Los dedos se cierran hasta tocar; `false` = quedan con la forma de `from`. */
  close?: boolean
}
export interface HoldSpec extends HandSpec {
  /** En `assets/models`; vacío = se arma por código en el juego. */
  model: string
  /** El objeto respecto de la empuñadura: lugar, giro (`YXZ`) y tamaño. */
  fit?: Six
  size?: number
  /** Un colocable: se achica solo (`miniature_place`), y `fit` no va. */
  small?: boolean
  /** Otra manera de tener lo mismo (el émbolo a fondo) o la otra mano. */
  second?: HandSpec
  /** Largo, alto y ancho para lo que no tiene archivo, o en lugar de su malla. */
  box?: Point
}
/** Una palma dicha por dónde queda la muñeca (`back`) y hacia dónde va el índice. */
export const facing = (at: Point, back: Point, index: Point): Six => {
  const z = new Vector3(...back).normalize(), y = new Vector3(...index).addScaledVector(z, -new Vector3(...index).dot(z)).normalize()
  const { x, y: ry, z: rz } = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z), 'YXZ')
  return [...at, x, ry, rz]
}
/** El puño: la palma respecto del mango, que la cruza en diagonal. Con el mango derecho el antebrazo sale de costado y cruza la pantalla. */
const FIST = facing([0.013, 0.019, -0.009], [-0.1, -0.45, 0.88], [0.2, 0.9, 0.4])
/** Lo ancho se rodea casi derecho. */
const ROUND = facing([0.013, 0.019, -0.009], [-0.1, -0.25, 0.96], [0.15, 0.95, 0.24])
const add = ([x, y, z, ...turn]: Six, by: Point): Six => [x + by[0], y + by[1], z + by[2], ...turn]
const tool = (model: string, down: number, more: Partial<HoldSpec> = {}): HoldSpec => ({ model, fit: [0, down, 0], from: 'fist', palm: FIST, ...more })
/** Se rodea de costado, como un vaso. */
const WIDE: Grasp = { open: [0.8, 0.9, 0.6], most: [1.3, 1.5, 1.0] }
const round = (model: string, x: number, more: Partial<HoldSpec> = {}): HoldSpec => ({ model, from: 'fist', palm: add(ROUND, [x, 0, 0]), grasp: WIDE, ...more })
/** Sobre la palma, con los dedos hacia adelante. */
const UP = [0, 0.35, -Math.PI / 2] as const
const FLAT: Grasp = { open: [0.5, 0.6, 0.4], most: [0.9, 1.2, 0.8] }
const palm = (model: string, more: Partial<HoldSpec> = {}): HoldSpec => ({ model, from: 'cradle', palm: [0, -0.04, -0.02, ...UP], hull: true, grasp: FLAT, ...more })
/** Debajo de algo ancho los dedos quedan casi estirados. */
const UNDER: Grasp = { open: [0.5, 0.6, 0.4], most: [0.55, 0.75, 0.5], thumb: { most: 0.4 } }
const small = (name: string, more: Partial<HoldSpec> = {}): HoldSpec => palm(`props/${name}`, { small: true, from: 'flat', palm: [-0.045, -0.02, -0.06, ...UP], grasp: UNDER, ...more })
/** Un bife, un papel: los dedos abajo y el pulgar arriba. */
const pinched = (model: string, at: Point, thumb: Point, more: Partial<HoldSpec> = {}): HoldSpec => palm(model, { palm: [...at, ...UP], pins: { thumb }, ...more })

export const HOLDS: Readonly<Record<string, HoldSpec>> = {
  ROCK: { model: 'weapons/rock_tool', fit: [0, 0.012, 0, 1.42, 0, 0], from: 'fist', palm: add(FIST, [0.02, 0, 0]), grasp: WIDE },
  STONE_HATCHET: tool('weapons/hatchet', -0.125),
  METAL_HATCHET: tool('weapons/metal_hatchet', 0),
  STONE_PICKAXE: tool('weapons/stone_pickaxe', -0.12),
  // Mango grueso, forrado: la palma más atrás y más hundida, para que el pulgar llegue a cerrarse.
  METAL_PICKAXE: tool('weapons/metal_pickaxe', 0, { palm: add(FIST, [0.006, 0, 0.008]), rest: 0.01 }),
  HAMMER: tool('weapons/hammer', 0),
  MACHETE: tool('weapons/machete', -0.04, { palm: add(FIST, [0, 0, -0.014]) }),
  TORCH: tool('weapons/torch', 0),
  SPEAR: {
    model: 'weapons/spear', from: 'fist', hull: true, palm: facing([0.0, -0.01, 0.0], [0.72, -0.58, 0.38], [0, 0, -1]),
    second: { from: 'fist', left: true, palm: facing([0.0, -0.03, -0.30], [0.70, -0.62, 0.35], [0, 0, -1]), hull: true },
  },
  // La muñeca, hacia afuera: derecha, la cuerda le atravesaría la manga.
  BOW: { model: 'weapons/bow', left: true, from: 'fist', palm: facing([0.016, 0.0, -0.004], [0.30, -0.42, 0.86], [0.2, 0.9, 0.4]), second: { from: 'string', palm: facing([0.012, -0.005, 0.062], [0.35, -0.12, 1], [0.1, 1, 0]), rest: false, close: false } },
  BUILDING_PLAN: { model: '', box: [0.3, 0.006, 0.21], fit: [-0.06, 0.03, -0.055], size: 0.6, from: 'flat', palm: facing([0.026, -0.010, 0.004], [0.34, 0.16, 0.92], [1, 0, -0.35]), rest: false, close: false, pins: { thumb: [0.008, 0.040, -0.030] } },
  IODINE: round('weapons/iodine', 0.02, { fit: [0, -0.03, 0] }),
  CAN: round('weapons/can', 0.04), HOT_CAN: round('weapons/hot_can', 0.04),
  CANTEEN: round('weapons/canteen', 0.05, { size: 0.62 }),
  POTATO: round('weapons/potato', 0.03), ROAST_POTATO: round('weapons/roast_potato', 0.03),
  RAW_MEAT: pinched('weapons/raw_meat', [0.01, -0.04, 0.045], [0.03, 0.022, 0.0]), ROAST_MEAT: pinched('weapons/roast_meat', [0.01, -0.04, 0.045], [0.03, 0.022, 0.0]),
  BERRIES: palm('weapons/berries', { from: 'flat' }), WOOD: palm('weapons/wood', { from: 'flat' }), STONE: palm('weapons/stone'), METAL_ORE: palm('weapons/metal_ore'), SULFUR: palm('weapons/sulfur'),
  CLOTH: palm('weapons/cloth'), METAL: palm('weapons/metal'), SULFUR_POWDER: palm('weapons/sulfur_powder', { from: 'flat' }), CHARCOAL: palm('weapons/charcoal'), GUNPOWDER: palm('weapons/gunpowder', { from: 'flat' }),
  SCRAP: palm('weapons/scrap', { from: 'flat' }), AMMO_9MM: palm('weapons/ammo_9mm'), SHELL: palm('weapons/shell'), AMMO_762: palm('weapons/ammo_762'), LEATHER: palm('weapons/leather', { from: 'flat' }), ANIMAL_FAT: palm('weapons/animal_fat'),
  ARROW: { model: 'weapons/arrows', fit: [0, 0.03, 0, 1.35, 0, 0], from: 'fist', palm: add(FIST, [0.02, 0, 0]), grasp: WIDE, hull: true },
  WOOL_HAT: palm('weapons/wool_hat'), STRAW_HAT: palm('weapons/straw_hat', { grasp: UNDER }), COAT: palm('weapons/coat', { from: 'flat' }), METAL_VEST: palm('weapons/metal_vest'), PANTS: palm('weapons/pants'), BOOTS: palm('weapons/boots'),
  MEDKIT: palm('weapons/medkit', { fit: [-0.045, 0, -0.03], from: 'flat', palm: [0.035, -0.04, 0.01, ...UP], grasp: UNDER }),
  BANDAGE: palm('weapons/bandage', { palm: [0, -0.05, 0.02, ...UP] }),
  SYRINGE: {
    model: 'weapons/syringe', from: 'loose', palm: [0.0, 0.040, 0.060, 0, 0, Math.PI / 2], rest: false, close: false, pins: { point: [-0.021, -0.004, 0], middle: [0.021, -0.004, 0], thumb: [0, 0.004, 0.06] },
    second: { from: 'loose', palm: [0.0, 0.040, 0.060, 0, 0, Math.PI / 2], rest: false, close: false, pins: { point: [-0.021, -0.004, 0], middle: [0.021, -0.004, 0], thumb: [0, 0.004, 0.031] } },
  },
  CODE_LOCK: { model: 'props/code_lock', fit: [-0.075, 0.03, -0.03, -0.15, 2.9, 0], size: 0.75, from: 'cradle', palm: facing([0.02, 0.0, 0.0], [0.45, -0.45, 0.75], [0, 0.8, -0.3]), hull: true, grasp: WIDE },
  // Se cierra sobre una tablita: la tarjeta es tan fina que los dedos la atraviesan.
  GREEN_CARD: { model: 'props/pickup_green', box: [0.11, 0.016, 0.07], fit: [-0.045, 0.045, -0.035, 1.25, 0.1, 0], from: 'cradle', palm: facing([0.034, -0.006, -0.006], [0.45, -0.50, 0.70], [0, 0.8, -0.3]), rest: false, grasp: WIDE, pins: { thumb: [-0.002, 0.042, -0.022], point: [-0.006, 0.046, -0.048] } },
  FUSE: round('props/pickup_fuse', 0.02, { fit: [0.021, 0, 0, 0, 0, Math.PI / 2] }),
  SIGNAL: round('props/signal_smoke', 0.05, { fit: [0.04, 0, 0, 0, 0, Math.PI / 2], size: 0.62 }),
  LANTERN: { model: 'props/lantern', fit: [0, -0.225, 0], size: 0.64, from: 'fist', palm: [-0.018, 0.032, -0.004, 0, 0, Math.PI / 2], rest: false, close: false },
  FUEL_CAN: { model: 'props/fuel_can', fit: [0, -0.22, 0], size: 0.5, from: 'fist', palm: [0, 0.03, 0.0, 0, 0, Math.PI / 2] },
  PARCEL: small('parcel'), SMALL_BOX: small('small_box'), LARGE_BOX: small('large_box'), SLEEPING_BAG: small('sleeping_bag', { palm: [-0.045, -0.06, -0.06, ...UP] }), TOOL_CUPBOARD: small('tool_cupboard'), CAMPFIRE: small('campfire'),
  FURNACE: small('furnace'), WORKBENCH1: small('workbench_1'), WORKBENCH2: small('workbench_2'), WORKBENCH3: small('workbench_3'), HOMEMADE_BOMB: small('homemade_bomb'), EXPLOSIVE_CHARGE: small('explosive_charge'),
}
/** Se tienen igual que otro. */
export const SAME: Readonly<Record<string, string>> = { BLUE_CARD: 'GREEN_CARD', RED_CARD: 'GREEN_CARD' }

/** Alto, ancho o fondo máximo de un colocable en la mano: el mismo número que `miniature_place` en `blood/entities/shapes.blood`. */
const MINIATURE = 0.24
export function miniature(lo: Vector3, hi: Vector3): Matrix4 {
  const size = hi.clone().sub(lo), middle = hi.clone().add(lo).multiplyScalar(0.5), scale = Math.min(1, MINIATURE / Math.max(size.x, size.y, size.z, 0.001))
  const flat = size.y * 4 < Math.max(size.x, size.z), x = flat ? 0.8 : 0.2, y = Math.PI - 0.5
  const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), x).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), y))
  return new Matrix4().compose(new Vector3(-0.05, flat ? 0.07 : 0.045, -0.09), turn, new Vector3(scale, scale, scale)).multiply(new Matrix4().makeTranslation(-middle.x, -lo.y, -middle.z))
}

/** Cuánto se cierra cada falange desde la mano estirada, y cuánto se abre el dedo de costado: pulgar, índice, medio, anular y meñique. */
type Curl = readonly [first: number, second: number, third: number, across?: number]
export type Shape = readonly [thumb: Curl, point: Curl, middle: Curl, ring: Curl, pink: Curl]
/** Las formas de la mano libre (`touches.blood` y `uses.blood`). El orden es el de `FLAT`, `FIST`… en `blood/entities/hands.blood`. */
export const SHAPES: Readonly<Record<string, Shape>> = {
  flat: [[-0.1, -0.1, -0.1], [-0.25, -0.2, -0.15, 0.06], [-0.25, -0.22, -0.15], [-0.24, -0.2, -0.15, -0.04], [-0.2, -0.15, -0.1, -0.1]],
  fist: [[0.3, 0.7, 0.8], [1.0, 1.5, 0.9], [1.1, 1.5, 0.9], [1.1, 1.5, 0.9], [1.1, 1.45, 0.9]],
  hook: [[0, 0.15, 0.2], [0.1, 0.75, 0.45], [0.12, 0.8, 0.5], [0.16, 0.8, 0.5], [0.2, 0.75, 0.5]],
  loose: [[0, 0.1, 0.05], [-0.02, 0.12, 0.05, 0.03], [0.06, 0.2, 0.1], [0.14, 0.26, 0.14], [0.2, 0.28, 0.15, -0.05]],
  string: [[0.4, 0.6, 0.6], [0.15, 1.05, 0.5], [0.2, 1.05, 0.5], [0.25, 1.05, 0.5], [0.8, 1.3, 0.7]],
}
/** Los huesos de la mano derecha con esa forma. */
export function shaped(rest: Rest, shape: Shape): Map<string, Quaternion> {
  const locals = restLocals(rest), out = new Map<string, Quaternion>()
  for (const [bone] of ARM_BONES) if (bone.startsWith('R_') && !/_(arm|elbow|wrist)$/.test(bone)) out.set(bone, need(locals, bone).rotation.clone())
  FINGER_NAMES.forEach((finger, i) => {
    const curl = shape[i] ?? [0, 0, 0]
    for (const k of [1, 2, 3] as const) {
      const own = need(out, `R_${finger}${k}`)
      if (k === 1) own.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), curl[3] ?? 0))
      own.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), curl[k - 1] ?? 0))
    }
  })
  return out
}

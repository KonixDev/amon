/** Qué original usa cada arma, dónde se corta cada clip y cómo se llaman sus piezas en el juego. */
import { sidearm } from './finish.ts'
import { LOOKS } from './looks.ts'
import type { OriginFile } from './origins.ts'
import type { Skeleton } from './rig.ts'
import type { Painter } from './wear.ts'
import type { Look } from './workshop.ts'

type Triple = readonly [number, number, number]

export interface Segment {
  /** Cuadros del original, los dos incluidos. */
  from: number
  to: number
  /** Si no es el clip del arma. */
  clip?: string
}
export interface Cut extends Segment {
  /** Más tramos a continuación: cada unión se funde en unos cuadros. */
  then?: readonly Segment[]
  /** Cómo está el arma antes y después: con bala o vacía (corredera atrás, ballesta sin tensar). Guardada, es afuera del cuadro. */
  start?: 'empty' | 'away'
  end?: 'empty' | 'away'
  /** Cuadros del original en los que pasa cada cosa: van al clip en segundos, para el sonido. */
  events?: Readonly<Record<string, number>>
  /** Piezas que en este clip no se mueven del reposo, haga lo que haga el autor. */
  still?: readonly string[]
}

/** De dónde salen las manos y el movimiento. */
export interface Rig {
  /** Archivo en la carpeta de los originales. */
  source: OriginFile
  clip: string
  skeleton?: Skeleton
  /** Cuánto se agranda lo del autor, además de `METERS`. */
  scale?: number
  /** Nodo del arma entera. */
  gun: string
  /** El ojo, en los ejes del autor (centímetros, `+X` es la izquierda). */
  eye: Triple
}

export interface Weapon extends Rig {
  /** Tiene su propio armado, con estos originales: de acá salen solo los nombres de las piezas y de los clips. */
  apart?: readonly OriginFile[]
  /** Material del arma, si el modelo es el mismo que trae la animación. */
  material?: string
  /** Nombre en el juego → nodo del original. Lo que no esté va con el arma. */
  parts: Readonly<Record<string, string>>
  /** Huesos que doblan la malla del arma (la cuerda y el arco), con el mismo nombre que en el original. */
  bends?: readonly string[]
  /** Lo que sale volando con el tiro: el autor lo deja flotando a esta distancia (centímetros, `-Z`); de ahí en más va fuera de la vista. */
  flown?: Readonly<Record<string, number>>
  /** Cuadro de reposo, y el de reposo con el arma vacía si es distinto. */
  idle: number
  empty?: number
  cuts: Readonly<Record<string, Cut>>
  /** Alza, guion y boca: centímetros del juego respecto del arma, con la boca hacia `-Z`. */
  markers?: Readonly<Record<string, Triple>>
  textureSize?: number
  /** El `hip` de su planilla en el juego, en metros desde el ojo: si está, los brazos salen de los hombros de quien mira (`limbs.ts`). */
  hip?: Triple
  /** Desgaste pintado encima de los mapas del autor. */
  finish?: Painter
  /** Rehecha en un taller: óxido, madera, soldadura y alambre (`workshop.ts`). */
  look?: Look
}

/** Un clip de un arma con armado propio: los cuadros se eligen allá. */
const APART = { from: 0, to: 0 } as const

export const FIRST_PERSON = {
  assault_rifle: {
    source: 'M6-fps-ak-animated.glb', clip: 'allanims', gun: 'ak', material: 'ak74',
    parts: { mag: 'mag', round: 'bullet', bolt: 'bolt', trigger: 'trigger', release: 'release' },
    eye: [6, 17, -20], idle: 0,
    cuts: {
      idle: { from: 199, to: 221 },
      fire: { from: 0, to: 7 },
      reload_empty: { from: 8, to: 97, events: { mag_out: 28, mag_in: 48, bolt_back: 69, bolt_home: 79 } },
      reload: { from: 98, to: 152, events: { mag_out: 118, mag_in: 138 } },
      stow: { from: 153, to: 163, end: 'away' },
      draw: { from: 163, to: 198, start: 'away', events: { bolt_back: 176, bolt_home: 184 } },
      melee: { from: 222, to: 243, events: { hit: 225 } },
    },
    markers: { sight_rear: [0, 11.75, -26.5], sight_front: [0, 12.1, -56], muzzle: [0, 7.2, -66] },
  },
  pistol: {
    source: 'M1-animated-pistol.glb', clip: 'allanimations', gun: 'pistol', material: 'beretta', textureSize: 2048,
    parts: { mag: 'mag', slide: 'slide', hammer: 'hammer', trigger: 'trigger', stop: 'stopper', round: 'shell_1', round_top: 'shell', round_next: 'shell_1_2' },
    eye: [5, 14, -10], idle: 0, empty: 94,
    cuts: {
      idle: { from: 233, to: 264 },
      idle_empty: { from: 94, to: 94, start: 'empty', end: 'empty' },
      fire: { from: 0, to: 11 },
      fire_last: { from: 83, to: 94, end: 'empty' },
      // El autor la recarga siempre con la corredera atrás; con una bala adentro no se abre.
      reload: { from: 12, to: 82, still: ['slide', 'stop', 'hammer', 'round'], events: { mag_out: 20, mag_in: 48 } },
      reload_empty: { from: 95, to: 175, start: 'empty', events: { mag_out: 104, mag_in: 125, slide_home: 152 } },
      stow: { from: 176, to: 187, end: 'away' },
      // Sin tirar de la corredera: el servidor deja usarla a los 0,5 s, y no entraba.
      draw: { from: 187, to: 197, start: 'away', then: [{ from: 221, to: 233 }] },
    },
    markers: { sight_rear: [0, 8.14, 0.77], sight_front: [0, 8.14, -16.1], muzzle: [0, 6.8, -17.5] },
    hip: [0.075, -0.135, -0.36], finish: sidearm,
  },
  shotgun: {
    source: 'C3-sawnoff-animated.glb', clip: 'allanims', gun: 'sawnoff', material: 'sawnoff',
    parts: { barrels: 'front', shell_left: 'slug1', shell_right: 'slug2', ejector: 'ejector', release: 'release', trigger: 'trigger1', trigger_back: 'trigger2' },
    eye: [6, 12, -20], idle: 0,
    cuts: {
      idle: { from: 220, to: 249 },
      fire: { from: 0, to: 13 },
      reload: { from: 14, to: 105, events: { open: 36, shells_out: 58, shells_in: 80, close: 97 } },
      reload_empty: { from: 106, to: 193, events: { open: 128, shells_out: 148, shells_in: 170, close: 185 } },
      stow: { from: 194, to: 204, end: 'away' },
      draw: { from: 204, to: 219, start: 'away' },
      melee: { from: 250, to: 270, events: { hit: 257 } },
    },
    markers: { sight_rear: [0, 6.9, -13.5], sight_front: [0, 6.75, -45], muzzle: [0, 4.8, -46.1] },
    textureSize: 2048, hip: [0.10, -0.165, -0.30], look: LOOKS.shotgun,
  },
  crossbow: {
    source: 'C7-crossbow-animated.glb', clip: 'allanimations', gun: 'crossbow', material: 'crossbow', textureSize: 2048,
    skeleton: { names: { L_palm: 'palm', R_palm: 'palm_2' } },
    parts: { bolt: 'stick', puller: 'puller', loader: 'loader', trigger: 'trigger' }, flown: { bolt: -50 },
    bends: ['L_wire', 'L_wiretip', 'R_wire', 'R_wiretip', 'bowbase', ...['L', 'R'].flatMap((side) => ['bow', 'bow_2', 'bow_3', 'bow_4', 'bow_5', 'bow_6', 'bowtip'].map((bone) => `${side}_${bone}`))],
    eye: [6, 17, -20], idle: 0, empty: 11,
    cuts: {
      idle: { from: 125, to: 148 },
      idle_empty: { from: 11, to: 11, start: 'empty', end: 'empty' },
      fire: { from: 0, to: 11, end: 'empty' },
      reload: { from: 11, to: 99, start: 'empty', events: { string_back: 33, bolt_in: 74 } },
      reload_empty: { from: 11, to: 99, start: 'empty', events: { string_back: 33, bolt_in: 74 } },
      stow: { from: 100, to: 111, end: 'away' },
      draw: { from: 111, to: 125, start: 'away' },
      melee: { from: 149, to: 170, events: { hit: 153 } },
    },
    markers: { sight_rear: [0, 11.2, -4], sight_front: [0, 11.2, -36], muzzle: [0, 7.5, -46.7] },
    hip: [0.10, -0.175, -0.31], look: LOOKS.crossbow,
  },
  knife: {
    source: 'A3-knife-animated.glb', clip: 'anims', gun: 'knife', material: 'knife', parts: {},
    eye: [0, 14, -22], idle: 0,
    cuts: {
      idle: { from: 0, to: 40 },
      slash: { from: 41, to: 60, events: { hit: 44 } },
      slash_back: { from: 61, to: 80, events: { hit: 65 } },
      stab: { from: 81, to: 102, events: { hit: 86 } },
      thrust: { from: 103, to: 124, events: { hit: 107 } },
      stow: { from: 125, to: 135, end: 'away' },
      draw: { from: 135, to: 145, start: 'away' },
    },
  },
  bolt_rifle: {
    // Lo arma `enfield.ts`: el fusil de uno, las manos y el cerrojo de otro, y la izquierda del fusil automático.
    apart: ['M3-lee-enfield.glb', 'M5-fps-animations-sniper-rifle.glb', 'M6-fps-ak-animated.glb'],
    source: 'M5-fps-animations-sniper-rifle.glb', clip: 'Rig|SRifle_Idle', gun: 'Body', eye: [0, 0, 0], idle: 0,
    parts: { bolt: 'Bolt', mag: 'Mag', round: 'Mag' },
    cuts: {
      idle: APART, fire: { ...APART, events: { bolt_back: 0, bolt_home: 0 } }, fire_last: APART,
      reload: { ...APART, events: { mag_out: 0, mag_in: 0 } }, reload_empty: { ...APART, events: { bolt_back: 0, mag_out: 0, mag_in: 0, bolt_home: 0 } },
      stow: { ...APART, end: 'away' }, draw: { ...APART, start: 'away' },
    },
  },
  // Las dos caseras que vienen sin manos las arma `homemade.ts`: el cuerpo y los brazos de otra, los agarres y la recarga propios.
  pipe_pistol: {
    apart: ['C1-hand-made-pistol.glb', 'M1-animated-pistol.glb', 'C3-sawnoff-animated.glb'],
    source: 'M1-animated-pistol.glb', clip: 'allanimations', gun: 'pistol', eye: [5, 14, -10], idle: 0,
    parts: { bolt: 'slide', trigger: 'trigger', round: 'mag' },
    cuts: {
      idle: APART, fire: APART, reload: { ...APART, events: { bolt_back: 0, shells_out: 0, shells_in: 0, bolt_home: 0 } },
      reload_empty: { ...APART, events: { bolt_back: 0, shells_out: 0, shells_in: 0, bolt_home: 0 } }, stow: { ...APART, end: 'away' }, draw: { ...APART, start: 'away' },
    },
    hip: [0.085, -0.145, -0.32], look: LOOKS.pipe_pistol,
  },
  smg: {
    apart: ['C5-handmade-smg.glb', 'M6-fps-ak-animated.glb', 'C3-sawnoff-animated.glb'],
    source: 'M6-fps-ak-animated.glb', clip: 'allanims', gun: 'ak', eye: [6, 17, -20], idle: 0,
    parts: { mag: 'mag', bolt: 'bolt', trigger: 'trigger' },
    cuts: {
      idle: APART, fire: APART, reload_empty: { ...APART, events: { mag_out: 0, mag_in: 0, bolt_back: 0, bolt_home: 0 } }, reload: { ...APART, events: { mag_out: 0, mag_in: 0 } },
      stow: { ...APART, end: 'away' }, draw: { ...APART, start: 'away' }, melee: { ...APART, events: { hit: 0 } },
    },
    hip: [0.10, -0.185, -0.33], look: LOOKS.smg,
  },
  // Elegidas en C-1739: modelo estático sobre el esqueleto y los clips de la del mismo tipo (`adapt.ts`).
  double_barrel: {
    apart: ['E1-shotgun-artem-goyko.glb', 'C3-sawnoff-animated.glb'],
    source: 'C3-sawnoff-animated.glb', clip: 'allanims', gun: 'sawnoff', material: 'sawnoff',
    parts: { barrels: 'front', shell_left: 'slug1', shell_right: 'slug2', ejector: 'ejector', release: 'release', trigger: 'trigger1', trigger_back: 'trigger2' },
    eye: [6, 12, -20], idle: 0,
    cuts: {
      idle: { from: 220, to: 249 },
      fire: { from: 0, to: 13 },
      reload: { from: 14, to: 105, events: { open: 36, shells_out: 58, shells_in: 80, close: 97 } },
      reload_empty: { from: 106, to: 193, events: { open: 128, shells_out: 148, shells_in: 170, close: 185 } },
      stow: { from: 194, to: 204, end: 'away' },
      draw: { from: 204, to: 219, start: 'away' },
      melee: { from: 250, to: 270, events: { hit: 257 } },
    },
    markers: { sight_rear: [0, 8.0, -7.9], sight_front: [0, 7.6, -30.2], muzzle: [0, 6.0, -33.06] },
    textureSize: 1024, hip: [0.10, -0.165, -0.30],
  },
  sten_mk5: {
    apart: ['E2-sten-mk5-alexander-kirby.glb', 'C5-handmade-smg.glb', 'M6-fps-ak-animated.glb', 'C3-sawnoff-animated.glb'],
    source: 'M6-fps-ak-animated.glb', clip: 'allanims', gun: 'ak', eye: [6, 17, -20], idle: 0,
    parts: { mag: 'mag', bolt: 'bolt', trigger: 'trigger' },
    cuts: {
      idle: APART, fire: APART, reload_empty: { ...APART, events: { mag_out: 0, mag_in: 0, bolt_back: 0, bolt_home: 0 } }, reload: { ...APART, events: { mag_out: 0, mag_in: 0 } },
      stow: { ...APART, end: 'away' }, draw: { ...APART, start: 'away' }, melee: { ...APART, events: { hit: 0 } },
    },
    markers: { sight_rear: [0, 9.5, 2], sight_front: [0, 9.2, -36.5], muzzle: [0, 5.5, -42.71] },
    textureSize: 1024, hip: [0.10, -0.185, -0.33],
  },
  hunting_rifle: {
    apart: ['E3-hunting-rifle-charlie-tinley.glb', 'M3-lee-enfield.glb', 'M5-fps-animations-sniper-rifle.glb', 'M6-fps-ak-animated.glb'],
    source: 'M5-fps-animations-sniper-rifle.glb', clip: 'Rig|SRifle_Idle', gun: 'Body', eye: [0, 0, 0], idle: 0,
    parts: { bolt: 'Bolt', mag: 'Mag', round: 'Mag' },
    cuts: {
      idle: APART, fire: { ...APART, events: { bolt_back: 0, bolt_home: 0 } }, fire_last: APART,
      reload: { ...APART, events: { mag_out: 0, mag_in: 0 } }, reload_empty: { ...APART, events: { bolt_back: 0, mag_out: 0, mag_in: 0, bolt_home: 0 } },
      stow: { ...APART, end: 'away' }, draw: { ...APART, start: 'away' },
    },
    markers: { sight_rear: [0, 8.0, 10.7], sight_front: [0, 8.0, -27.2], muzzle: [0, 4.1, -76.8] },
    textureSize: 1024, hip: [0.115, -0.165, -0.30],
  },
  sg553: {
    apart: ['E4-sg553-wburton.glb', 'M6-fps-ak-animated.glb'],
    source: 'M6-fps-ak-animated.glb', clip: 'allanims', gun: 'ak', material: 'ak74',
    parts: { mag: 'mag', round: 'bullet', bolt: 'bolt', trigger: 'trigger', release: 'release' },
    eye: [6, 17, -20], idle: 0,
    cuts: {
      idle: { from: 199, to: 221 },
      fire: { from: 0, to: 7 },
      reload_empty: { from: 8, to: 97, events: { mag_out: 28, mag_in: 48, bolt_back: 69, bolt_home: 79 } },
      reload: { from: 98, to: 152, events: { mag_out: 118, mag_in: 138 } },
      stow: { from: 153, to: 163, end: 'away' },
      draw: { from: 163, to: 198, start: 'away', events: { bolt_back: 176, bolt_home: 184 } },
      melee: { from: 222, to: 243, events: { hit: 225 } },
    },
    markers: { sight_rear: [0, 11.75, -4.14], sight_front: [0, 12.1, -33.64], muzzle: [0, 7.2, -43.64] },
    textureSize: 1024, hip: [0.0522, -0.1046, -0.175],
  },
} satisfies Readonly<Record<string, Weapon>>
export type FirstPerson = keyof typeof FIRST_PERSON

/** Las mallas de brazos: valen para todas las armas. La primera pone el esqueleto; las demás se llevan a él. */
export const FIRST_PERSON_ARMS = {
  arms: 'A1-fps-animated-carbine.glb',
  arms_bare: 'A2-first-person-arms.glb',
} as const satisfies Readonly<Record<string, OriginFile>>
export type ArmsName = keyof typeof FIRST_PERSON_ARMS

/** De qué originales sale cada archivo, para los créditos. */
export function originsOf(name: FirstPerson | ArmsName): OriginFile[] {
  if (name === 'arms' || name === 'arms_bare') return [FIRST_PERSON_ARMS[name]]
  const { apart, source }: Weapon = FIRST_PERSON[name]
  return apart ? [...apart] : [source]
}

/** Qué original usa cada arma, dónde se corta cada clip y cómo se llaman sus piezas en el juego. */
import type { Body } from './body.ts'
import type { OriginFile } from './origins.ts'
import type { Skeleton } from './rig.ts'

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
  /** El arma y las manos quietas, con el movimiento entero de otra: para las que no traen cómo se guardan. */
  borrows?: 'shotgun'
  /** Cómo está el arma antes y después: con bala o vacía (corredera atrás, ballesta sin tensar). Guardada, es afuera del cuadro. */
  start?: 'empty' | 'away'
  end?: 'empty' | 'away'
  /** Cuadros del original en los que pasa cada cosa: van al clip en segundos, para el sonido. */
  events?: Readonly<Record<string, number>>
}

/** Retoque de una mano respecto del arma, en centímetros y grados del juego. */
export interface Nudge {
  side: 'L' | 'R'
  clip?: string
  /** Empieza, llega, se va y termina. Sin cuadros, siempre. */
  frames?: readonly [number, number, number, number]
  move?: Triple
  turn?: Triple
  /** Punto alrededor del que gira. */
  about?: Triple
  /** El giro lo acompaña todo el brazo, no solo la mano. */
  arm?: boolean
  /** Grados que se cierra cada falange de un dedo (`point`, `thumb`…). */
  curl?: Readonly<Record<string, number>>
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
  /** El arma es una malla con piel: sus huesos están torcidos y el derecho es su reposo. */
  skinned?: boolean
  /** El ojo, en los ejes del autor (centímetros, `+X` es la izquierda). */
  eye: Triple
  nudges?: readonly Nudge[]
}

export interface Weapon extends Rig {
  /** Material del arma, si el modelo es el mismo que trae la animación. */
  material?: string
  /** Nombre en el juego → nodo del original. Lo que no esté va con el arma. */
  parts: Readonly<Record<string, string>>
  /** Huesos que doblan la malla del arma (la cuerda y el arco), con el mismo nombre que en el original. */
  bends?: readonly string[]
  /** El modelo de otro autor que va en lugar del que trae la animación. */
  body?: Body
  /** Cuadro de reposo, y el de reposo con el arma vacía si es distinto. */
  idle: number
  empty?: number
  cuts: Readonly<Record<string, Cut>>
  /** Alza, guion y boca: centímetros del juego respecto del arma, con la boca hacia `-Z`. */
  markers?: Readonly<Record<string, Triple>>
  textureSize?: number
}

/** El esqueleto de M5: huesos hacia `+Y`, sin nombre los dedos, y un antebrazo en tres tramos que se tuercen. */
const CRANSH: Skeleton = {
  along: [0, 1, 0], anchor: 'knuckles', shoulder: [22, -30, 14],
  names: Object.fromEntries((['L', 'R'] as const).flatMap((side) => [
    [`${side}_arm`, `UpArm_${side}`], [`${side}_elbow`, `BoneTwist_02.${side}`], [`${side}_wrist`, `Hand_${side}`], [`${side}_palm`, `Hand_${side}`],
    ...([['point', 5], ['middle', 9], ['ring', 13], ['pink', 17], ['thumb', 20]] as const).flatMap(([finger, first]) =>
      [0, 1, 2].map((k) => [`${side}_${finger}${k + 1}`, `Bone_${side}.${String(first + k).padStart(3, '0')}`])),
  ])),
}
const RELOAD = 'Rig|SRifle_Reload', RELOAD_FULL = 'Rig|SRifle_Reload_Full', SHOT = 'Rig|SRifle_Shot_nosight'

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
      reload: { from: 12, to: 82, events: { mag_out: 20, mag_in: 48, slide_home: 59 } },
      reload_empty: { from: 95, to: 175, start: 'empty', events: { mag_out: 104, mag_in: 125, slide_home: 152 } },
      stow: { from: 176, to: 187, end: 'away' },
      draw: { from: 187, to: 233, start: 'away', events: { slide_back: 201, slide_home: 211 } },
    },
    markers: { sight_rear: [0, 8.0, 0.5], sight_front: [0, 8.0, -16.5], muzzle: [0, 6.3, -17.6] },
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
    markers: { sight_rear: [0, 7, -12], sight_front: [0, 6.6, -46], muzzle: [0, 5, -46.5] },
  },
  crossbow: {
    source: 'C7-crossbow-animated.glb', clip: 'allanimations', gun: 'crossbow', material: 'crossbow', textureSize: 2048,
    skeleton: { names: { L_palm: 'palm', R_palm: 'palm_2' } },
    parts: { bolt: 'stick', puller: 'puller', loader: 'loader', trigger: 'trigger' },
    bends: ['L_wire', 'L_wiretip', 'R_wire', 'R_wiretip', 'bowbase', ...['L', 'R'].flatMap((side) => ['bow', 'bow_2', 'bow_3', 'bow_4', 'bow_5', 'bow_6', 'bowtip'].map((bone) => `${side}_${bone}`))],
    eye: [6, 17, -20], idle: 0, empty: 11,
    cuts: {
      idle: { from: 125, to: 148 },
      idle_empty: { from: 11, to: 11, start: 'empty', end: 'empty' },
      fire: { from: 0, to: 11, end: 'empty' },
      reload: { from: 11, to: 99, start: 'empty', events: { string_back: 33, bolt_in: 74 } },
      stow: { from: 100, to: 111, end: 'away' },
      draw: { from: 111, to: 125, start: 'away' },
      melee: { from: 149, to: 170, events: { hit: 153 } },
    },
    markers: { sight_rear: [0, 10, -7.5], sight_front: [0, 10.4, -45.5], muzzle: [0, 6.6, -47] },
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
    source: 'M5-fps-animations-sniper-rifle.glb', clip: 'Rig|SRifle_Idle', gun: 'Body', skinned: true, skeleton: CRANSH, parts: {}, textureSize: 2048,
    eye: [0, 24, -20], idle: 0,
    nudges: [
      // La caja del Lee-Enfield es más fina y más alta que la del fusil original.
      { side: 'L', move: [0.5, 6.4, 0], curl: { point: -9, middle: -9, ring: -9, pink: -9 } },
      { side: 'L', clip: RELOAD, frames: [4, 14, 68, 80], move: [-0.5, -4.8, 0], curl: { point: 9, middle: 9, ring: 9, pink: 9 } },
      { side: 'L', clip: RELOAD_FULL, frames: [34, 44, 96, 108], move: [-0.5, -4.8, 0], curl: { point: 9, middle: 9, ring: 9, pink: 9 } },
      { side: 'R', clip: SHOT, frames: [10, 16, 31, 37], move: [-1.2, 1, 0] },
      { side: 'R', clip: RELOAD_FULL, frames: [10, 17, 26, 32], move: [-1.2, 1, 0] },
      { side: 'R', clip: RELOAD_FULL, frames: [112, 118, 126, 134], move: [-1.2, 1, 0] },
    ],
    body: {
      source: 'M3-lee-enfield.glb', turn: [0, 180, 0], scale: 0.0752, at: [0, 0.9, -41.8],
      sort: ({ material }) => material === 'Bayonet' || material === 'Strap' || material === 'Ammo' ? null : material === 'Magazine' ? 'mag' : material === 'Mechanic' ? 'bolt' : 'gun',
      bones: {
        bolt: { copies: 'Bolt', pivot: [0, 8.6, -13.7] },
        mag: { copies: 'Mag', pivot: [0, -2.8, -27] },
      },
      sheet: { Wood: [0, 0, 0.5], Metal: [0.5, 0, 0.5], Mechanic: [0, 0.5, 0.5], Magazine: [0.5, 0.5, 0.5] }, sheetSize: [2048, 2048],
    },
    cuts: {
      idle: { from: 0, to: 90 },
      fire: { from: 0, to: 50, clip: SHOT, events: { bolt_back: 20, bolt_home: 30 } },
      reload: { from: 0, to: 95, clip: RELOAD, events: { mag_out: 20, mag_in: 66 } },
      reload_empty: { from: 0, to: 143, clip: RELOAD_FULL, events: { bolt_back: 23, mag_out: 48, mag_in: 94, bolt_home: 124 } },
      stow: { from: 194, to: 204, borrows: 'shotgun', end: 'away' },
      draw: { from: 204, to: 219, borrows: 'shotgun', start: 'away' },
      melee: { from: 250, to: 270, borrows: 'shotgun', events: { hit: 257 } },
    },
    markers: { sight_rear: [0, 12, -49], sight_front: [0, 12.2, -91], muzzle: [0, 9.6, -94.5] },
  },
  pipe_pistol: {
    source: 'M1-animated-pistol.glb', clip: 'allanimations', gun: 'pistol', parts: {}, textureSize: 2048,
    eye: [5, 14, -10], idle: 0,
    body: {
      source: 'C1-hand-made-pistol.glb', turn: [0, 180, 0], scale: 1.15, at: [-2000.1, -2940.9, 1614.3],
      sort: ({ material, triangles }) => material === 'Rest' && triangles === 1242 ? 'bolt' : material === 'Rest' && triangles === 294 ? 'trigger' : 'gun',
      bones: {
        bolt: { copies: 'slide', pivot: [0, 6.8, 4], frames: [196, 213] },
        trigger: { copies: 'trigger', pivot: [0, 4.4, -5.6] },
        round: { copies: 'mag', pivot: [0, 6.8, 0] },
      },
      sheet: { Body: [0, 0, 0.5], Rest: [0.5, 0, 0.5] }, sheetSize: [2048, 1024],
    },
    cuts: {
      idle: { from: 233, to: 264 },
      fire: { from: 0, to: 11 },
      reload: { from: 12, to: 60, then: [{ from: 192, to: 233 }], events: { round_in: 48, bolt_back: 204, bolt_home: 211 } },
      stow: { from: 176, to: 187, end: 'away' },
      draw: { from: 187, to: 233, start: 'away', events: { bolt_back: 204, bolt_home: 211 } },
    },
    markers: { sight_rear: [0, 8.4, 2], sight_front: [0, 8.2, -15], muzzle: [0, 6.8, -16.8] },
  },
  smg: {
    source: 'M6-fps-ak-animated.glb', clip: 'allanims', gun: 'ak', parts: {}, textureSize: 2048,
    eye: [7, 23, -26], idle: 0,
    nudges: [
      // El caño queda más alto y es más fino que el guardamanos del fusil; el cargador está más adelante.
      { side: 'L', move: [0, 3.4, 0] },
      { side: 'L', frames: [-9, -9, 7, 12], curl: { point: 9, middle: 9, ring: 9, pink: 9 } },
      { side: 'L', frames: [90, 96, 99, 104], curl: { point: 9, middle: 9, ring: 9, pink: 9 } },
      { side: 'L', frames: [146, 152, 999, 999], curl: { point: 9, middle: 9, ring: 9, pink: 9 } },
      { side: 'L', frames: [104, 111, 141, 146], move: [0, -4.4, -7] },
      { side: 'L', frames: [14, 21, 51, 56], move: [0, -4.4, -7] },
      { side: 'L', frames: [60, 67, 80, 88], move: [0.8, -0.8, 1.8] },
      { side: 'R', turn: [-35, 0, 0], about: [0, 3, -5] },
    ],
    body: {
      source: 'C5-handmade-smg.glb', turn: [0, 90, 0], scale: 2, at: [0, 199.6, -473.5],
      sort: ({ node, triangles }) => node === 'Mag.002' ? 'mag' : node === 'Trigger_1' || node === 'Trigger_2' ? 'trigger' : node === 'SMG_Slide' && triangles === 204 ? 'bolt' : 'gun',
      bones: {
        mag: { copies: 'mag', pivot: [0, -0.1, -21.5] },
        bolt: { copies: 'bolt', pivot: [0, 10.8, -17.3] },
        trigger: { copies: 'trigger', pivot: [0, 4, -5] },
      },
      sheet: { 'SMG.001': [0, 0, 1] }, sheetSize: [2048, 2048],
    },
    cuts: {
      idle: { from: 199, to: 221 },
      fire: { from: 0, to: 7 },
      reload_empty: { from: 8, to: 97, events: { mag_out: 28, mag_in: 48, bolt_back: 69, bolt_home: 79 } },
      reload: { from: 98, to: 152, events: { mag_out: 118, mag_in: 138 } },
      stow: { from: 153, to: 163, end: 'away' },
      draw: { from: 204, to: 219, borrows: 'shotgun', start: 'away' },
      melee: { from: 222, to: 243, events: { hit: 225 } },
    },
    markers: { sight_rear: [0, 13.7, 2], sight_front: [0, 13.35, -30], muzzle: [0, 10.8, -47] },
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
  const { source, body, cuts }: Weapon = FIRST_PERSON[name]
  return [...new Set([...(body ? [body.source] : []), source, ...(Object.values(cuts).some(({ borrows }) => borrows) ? [FIRST_PERSON.shotgun.source] : [])])]
}

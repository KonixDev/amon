import { CLOTHES, GARMENTS } from './clothes.ts'
import { CC_BY, ORIGINS } from './firstperson/origins.ts'
import { type ArmsName, FIRST_PERSON, FIRST_PERSON_ARMS, type FirstPerson, originsOf } from './firstperson/weapons.ts'
import { ARM_ICONS, BLOOD_ICONS, RENDERED_ICONS, iconModel, SHEET_A_NAMES, SHEET_B_NAMES } from './icons.ts'
import { CURES, itemSources } from './items.ts'
import { SHARED } from './sketchfab.ts'
import { GUARD_RANKS } from './guards.ts'
import { MODELS } from './limits.ts'
import { PEOPLE, type Person } from './player.ts'
import { SITE_TEXTURES } from './site-textures.ts'
import { RAIL_STATION_MODEL, RAIL_STATION_SOURCES } from './rail-station.ts'
import { TERRAIN } from './terrain.ts'
import { CLIFFS } from './cliffs.ts'
import { ELEGIDOS, type Elegido } from './elegidos.ts'
import { slotOf } from './reemplazos.ts'
import { ACANTILADOS, ACANTILADOS_VARIANTES, ARBOLES, VARIANTES } from './variantes.ts'
import { WILD } from './wild.ts'

/** Fila de crédito de un original externo que ocupa un archivo del juego. */
function creditoExterno(entry: Elegido, target: string): Credit {
  const polyhaven = entry.fuente.tipo === 'polyhaven'
  const origin = polyhaven ? entry.pagina : `«${entry.titulo}» ${entry.pagina}`
  const changes = target.startsWith('models/weapons/')
    ? 'Original externo llevado a la caja y los ejes del arma del juego (mango en Y, punta hacia -Z, origen en la empuñadura); normales suavizadas, tres niveles LOD0..LOD2, texturas reducidas a WebP y Meshopt (tools/assets/src/externo.ts)'
    : target.startsWith('models/rocks/')
      ? 'Original externo llevado a la caja de la piedra del juego; normales suavizadas, tres niveles LOD0..LOD2, texturas reducidas a WebP y Meshopt (tools/assets/src/externo.ts)'
      : 'Original externo llevado a la caja del choque del juego; normales suavizadas, tres niveles LOD0..LOD2, texturas reducidas a WebP y Meshopt (tools/assets/src/externo.ts)'
  return {
    pattern: target,
    origin,
    author: entry.autor,
    license: entry.licencia.includes('CC BY') ? 'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)' : 'CC0 1.0',
    changes,
  }
}

/** Filas de los originales elegidos (C-1739) que ya ocupan un slot o una variante del juego. */
const REEMPLAZOS_CREDITOS: readonly Credit[] = [
  ...ELEGIDOS.flatMap((entry): Credit[] => {
    const slot = slotOf(entry)
    return slot ? [creditoExterno(entry, slot.target)] : []
  }),
  ...VARIANTES.flatMap((variant): Credit[] => {
    const entry = ELEGIDOS.find((one) => one.id === variant.id)
    return entry ? [creditoExterno(entry, variant.target)] : []
  }),
  ...ARBOLES.flatMap((variant): Credit[] => {
    const entry = ELEGIDOS.find((one) => one.id === variant.id)
    return entry ? [creditoExterno(entry, variant.target)] : []
  }),
  ...ACANTILADOS.flatMap((variant): Credit[] => {
    const entry = ELEGIDOS.find((one) => one.id === variant.id)
    return entry ? [creditoExterno(entry, variant.target)] : []
  }),
  ...ACANTILADOS_VARIANTES.flatMap((variant): Credit[] => {
    const entry = ELEGIDOS.find((one) => one.id === variant.id)
    return entry ? [creditoExterno(entry, variant.target)] : []
  }),
]
const REEMPLAZADOS_WILD = new Set(ELEGIDOS.flatMap((entry) => entry.reemplazo && slotOf(entry)?.target.startsWith('models/wild/') ? [entry.reemplazo] : []))
import { WORLD_ARMS, WORLD_DIR } from './worldarms-list.ts'

export interface Credit {
  /** Ruta dentro de assets/, con comodín `*`. */
  pattern: string
  origin: string
  author: string
  license: string
  changes: string
}

const CC0 = 'CC0 1.0'
const ph = (...ids: string[]): string => ids.map((id) => `https://polyhaven.com/a/${id}`).join(' · ')
const acg = (...ids: string[]): string => ids.map((id) => `https://ambientcg.com/view?id=${id}`).join(' · ')
/** Animal, página de origen (la segunda, por el esqueleto y los clips) y lo que se le cambió además de lo de todos. */
const ANIMAL_SOURCES = [
  ['stag', 'red-deer-stag', ''],
  ['doe', 'red-deer-stag', 'sin astas, con el cuello más fino y más chica; '],
  ['boar', 'wild-boar', ''],
  ['wolf', 'wolf arctic-wolf', 'enderezado y llevado al esqueleto del lobo blanco; '],
  ['white_wolf', 'arctic-wolf', ''],
  ['bear', 'grizzly-bear', ''],
  ['polar_bear', 'polar-bear grizzly-bear', 'enderezado y llevado al esqueleto del oso pardo; '],
] as const
const OWN = 'Generado por código en este repo (tools/assets)'

/** Autores según la API de Poly Haven (25/12/2026). */
const AUTHORS: Readonly<Record<string, string>> = {
  sparse_grass: 'Amal Kumar',
  leafy_grass: 'Charlotte Baglioni',
  dry_ground_rocks: 'Rob Tuytel',
  forest_leaves_02: 'Rob Tuytel',
  rocky_trail: 'Amal Kumar',
  marble_cliff_02: 'Amal Kumar',
  ganges_river_pebbles: 'Amal Kumar',
  rock_moss_set_01: 'Kless Gyzen',
  forest_ground_06: 'Charlotte Baglioni',
  forest_leaves_04: 'Rob Tuytel',
  forest_ground_04: 'Rob Tuytel, Rico Cilliers',
  mossy_rock: 'Rob Tuytel',
  coast_sand_03: 'Rob Tuytel',
  boulder_01: 'Rico Cilliers',
  fir_sapling: 'Rob Tuytel, Rico Cilliers',
  fern_02: 'Rob Tuytel, Rico Cilliers',
  pine_sapling_small: 'Rob Tuytel, Rico Cilliers',
  rock_moss_set_02: 'Kless Gyzen',
  tree_stump_01: 'Rob Tuytel',
  dead_tree_trunk_02: 'Jenelle van Heerden, Rico Cilliers',
  namaqualand_boulder_02: 'Greg Zaal, Rico Cilliers',
  namaqualand_boulder_03: 'Jenelle van Heerden, Dario Barresi',
  namaqualand_boulder_04: 'Jenelle van Heerden',
  namaqualand_boulder_05: 'Jenelle van Heerden, Dario Barresi',
  namaqualand_boulder_06: 'Greg Zaal, Jenelle van Heerden',
  rock_07: 'Jenelle van Heerden',
  rock_09: 'Jenelle van Heerden',
  service_pistol: 'Mateusz Sadek',
  pine_bark: 'Dimitrios Savva',
  rough_wood: 'Rob Tuytel',
  thatch_roof_angled: 'Rob Tuytel, Dimitrios Savva',
  weathered_planks: 'Dario Barresi, Dimitrios Savva',
  castle_wall_slates: 'Rob Tuytel',
  rusty_metal_02: 'Rob Tuytel',
  bark_brown_02: 'Rob Tuytel',
  rock_boulder_dry: 'Dimitrios Savva, Rico Cilliers',
  fabric_leather_02: 'Rob Tuytel',
  hessian_230: 'colormass, Rico Cilliers',
  rough_linen: 'colormass, Rico Cilliers',
  brown_leather: 'Rob Tuytel',
  denim_fabric: 'Rob Tuytel',
  rock_face_03: 'Dario Barresi, Rico Cilliers',
  denim_fabric_03: 'colormass, Rico Cilliers',
  knitted_fleece: 'colormass, Rico Cilliers',
  cross_pein_hammer: 'Tics',
  wooden_axe_03: 'Ulan Cabanilla',
  picke_dirty_01: 'Dennis Halbeck',
  machete: 'Ulan Cabanilla',
  bolt_action_rifle_7_62: 'Mateusz Sadek',
  wooden_crate_01: 'James Ray Cock',
  old_military_crate: 'Jack Mavar',
  wooden_military_crate: 'Prabhjinder Singh',
  stone_fire_pit: 'Sebastian Platen',
  Lantern_01: 'Rajil Jose Macatangay',
  oil_tin: 'Niklas',
  alarm_clock_01: 'Yann Kervran, James Ray Cock',
  bench_vice_01: 'Yann Kervran, Antanas Kep',
  old_drill_press: 'Harsh Vardhan Singh',
  metal_toolbox: 'Mateusz Sadek',
  handsaw_wood: 'Konrad Szałankiewicz',
  combination_wrench: 'BKS',
  retro_multimeter: 'elli moeller',
  painted_wooden_cabinet_02: 'Kirill Sannikov',
  medical_box: 'Ulan Cabanilla',
  ammo_box: 'DanKit',
  rusty_metal_03: 'Amal Kumar',
  rusty_metal_04: 'Amal Kumar',
  rusty_metal_05: 'Amal Kumar',
  worn_corrugated_iron: 'Jenelle van Heerden, Dimitrios Savva',
  old_planks_02: 'Rob Tuytel',
  dark_wooden_planks: 'Amal Kumar',
  dirty_concrete: 'Rob Tuytel',
  worn_mossy_plasterwall: 'Amal Kumar',
  red_bricks_04: 'Rob Tuytel',
  worn_plaster_wall: 'Dimitrios Savva',
  gravel_stones: 'Amal Kumar',
  wood_planks_grey: 'Rob Tuytel',
  asphalt_02: 'Rob Tuytel',
  whitewashed_brick: 'Charlotte Baglioni',
  rusty_metal_sheet: 'Amal Kumar',
  green_metal_rust: 'Rob Tuytel',
  rust_coarse_01: 'Dimitrios Savva, Rico Cilliers',
  withered_grass: 'Charlotte Baglioni',
  forest_leaves_03: 'Rob Tuytel, Dimitrios Savva',
  gravelly_sand: 'Dario Barresi',
  bark_willow_02: 'Charlotte Baglioni',
  fever_tree_bark: 'Dimitrios Savva',
  forrest_ground_01: 'Rob Tuytel',
  brown_mud_03: 'Rob Tuytel',
  brown_mud_rocks_01: 'Rob Tuytel',
  coast_sand_04: 'Rob Tuytel, Dario Barresi',
  snow_02: 'Rob Tuytel',
  Barrel_01: 'Jorge Camacho',
  Barrel_02: 'Jorge Camacho',
  barrel_03: 'Serhii Khromov',
  wooden_crate_02: 'James Ray Cock, Jurita Burger',
  vintage_suitcase: 'Maximilian Schuster',
  drawer_cabinet: 'Ulan Cabanilla',
  utility_box_01: 'James Ray Cock',
  painted_wooden_chair_01: 'Kuutti Siitonen',
  WoodenTable_01: 'Ethan Place',
  wooden_bookshelf_worn: 'Ulan Cabanilla',
  old_tyre: 'MP',
  hand_truck: 'Mutanzom3D',
  wood_peeling_paint_weathered: 'Dimitrios Savva, Rob Tuytel',
  stacked_stone_wall: 'Dimitrios Savva',
}

const VOICE_CARDS = 'https://huggingface.co/rhasspy/piper-voices/blob/main/es/es_ES'
const MPFB = 'https://github.com/makehumancommunity/mpfb2/releases/tag/v2.0.18'
const MAKEHUMAN_PACKS = 'https://static.makehumancommunity.org/assets/assetpacks.html'
/** Paquetes de cada persona, además de los del sistema. La piel del relieve va en todas. */
const RELIEF = 'skins02: mindfront_skin_male_african_middleage'
const PERSON_SOURCES: Readonly<Record<Person, readonly string[]>> = {
  player: [RELIEF, 'skins02: jartur69_middleage_slavic_male_with_genitals_and_beard'],
  person_1: [RELIEF],
  person_2: [RELIEF],
  person_3: [RELIEF, 'skins02: mindfront_aksel_skin'],
  person_4: [RELIEF],
  person_5: [RELIEF, 'skin old_caucasian_male'],
  person_6: [RELIEF, 'skins01: onlytheghosts_middle_aged_eurasian_female'],
  person_7: [RELIEF, 'skins02: toigo_light_skin_male_ginger'],
}
const PERSON_AUTHORS: Readonly<Record<Person, string>> = {
  player: 'jartur69', person_1: 'Mindfront', person_2: 'MakeHuman Community', person_3: 'Mindfront', person_4: 'MakeHuman Community',
  person_5: 'MakeHuman Community', person_6: 'OnlyTheGhosts', person_7: 'MargaretToigo',
}
const grabbed = (slug: string): string => `https://grab3d.com/models/characters/${slug}/`
const MESHY = 'Original hecho con IA (Meshy) y corregido en Blender por su autor'
const QUATERNIUS = 'https://quaternius.com/packs/universalanimationlibrary.html'

function scanned(pattern: string, ids: readonly string[], changes: string): Credit {
  const authors = new Set(ids.flatMap((id) => {
    const names = AUTHORS[id]
    if (!names) throw new Error(`Falta el autor de ${id}`)
    return names.split(', ')
  }))
  // Sin texturas ni escaneos ajenos: es nuestro.
  if (ids.length === 0) return { pattern, origin: OWN, author: 'AMON', license: CC0, changes }
  return { pattern, origin: ph(...ids), author: [...authors].join(', '), license: CC0, changes }
}

/** Con un modelo de Sketchfab adentro: manda su licencia, que pide el nombre, el enlace y qué se cambió. `ids` = lo de Poly Haven que lleva además. */
function shared(pattern: string, id: string, ids: readonly string[], changes: string): Credit {
  const model = SHARED[id]
  if (!model) throw new Error(`No está en SHARED: ${id}`)
  const rest = ids.length > 0 ? scanned('', ids, '') : undefined
  return {
    pattern, origin: [`«${model.title}» ${model.page}`, ...(rest ? [rest.origin] : [])].join(' · '),
    author: `${model.author}${rest ? ` (venda); ${rest.author} (caja y tela, ${CC0})` : ''}`,
    license: CC_BY,
    changes: `${changes}; tres niveles, WebP y Meshopt (tools/assets/blender/arms.py)`,
  }
}

/** Primera persona (CC BY 4.0): título, autor y enlace de cada original, y qué se le cambió. */
function animated(name: FirstPerson | ArmsName, changes: string): Credit {
  const origins = originsOf(name).map((file) => ORIGINS[file])
  return {
    pattern: `models/firstperson/${name}.glb`,
    origin: origins.map(({ title, url }) => `«${title}» ${url}`).join(' · '),
    author: [...new Set(origins.map(({ author }) => author))].join(', '),
    license: CC_BY,
    changes: `${changes}; WebP y Meshopt (tools/assets/src/firstperson.ts)`,
  }
}
const REHUNG = 'pasada a metros y al esqueleto único del juego, piezas unidas en una malla con huesos, animación cortada en clips y puesta en los brazos comunes'
const SEATED = 'brazos llevados a los hombros de quien mira'
const ANIMATED_CHANGES: Readonly<Partial<Record<FirstPerson | ArmsName, string>>> = {
  arms: 'Solo los brazos, sin la carabina; pasados a metros y al esqueleto único del juego',
  arms_bare: 'Llevados al esqueleto y las proporciones de los otros brazos, para usar sus mismas animaciones',
  pistol: `Arma ${REHUNG}; ${SEATED} y desgaste pintado encima`,
  bolt_rifle: 'Modelo del Lee-Enfield sin bayoneta ni correa, partido en cerrojo, cargador, bala y arma, con sus materiales en una lámina y desgaste pintado encima; recarga y cerrojo de «FPS animations sniper rifle» (fusil original de Oleg Anufriev y brazos de DJMaesen, que no se usan), corregidos para la perilla y el cargador de este modelo; mano izquierda de «fps AK animated»',
  shotgun: `Arma ${REHUNG}; ${SEATED}; óxido, madera, soldadura y alambre pintados encima`,
  crossbow: `Arma ${REHUNG}; ${SEATED}; óxido, madera, alambre y trapo pintados encima, y la flecha se va de la vista después del tiro`,
  pipe_pistol: `Modelo espejado, agrandado un cuarto y partido en cerrojo, gatillo y arma, con sus materiales en una lámina; óxido, soldadura y alambre pintados encima; manos y movimientos de «animated pistol», con los dedos cerrados sobre este modelo y una recarga propia; el cartucho, afinado, y la mano que lo lleva, de «sawnoff animated»; ${SEATED}`,
  smg: `Modelo agrandado al doble y partido en cargador, cerrojo, gatillo y arma, sin la chapa de la culata y con alza y guion agregados; óxido, soldadura y alambre pintados encima; manos y movimientos de «fps AK animated», con los dedos cerrados sobre este modelo; la mano derecha, de «sawnoff animated»; ${SEATED}`,
  double_barrel: 'Escopeta de dos caños de Artem Goyko, pasada a metros y a los ejes del arma, con sus texturas en la hoja del juego (1024 px, WebP y Meshopt); puesta entera en el hueso del arma sobre el esqueleto, los marcadores y los clips de «sawnoff animated» de DJMaesen, con las manos de ese mismo original',
  sten_mk5: 'STEN Mk5 de Alexander Kirby, pasada a metros y a los ejes del arma, con sus texturas en la hoja del juego (1024 px, WebP y Meshopt); puesta entera en el hueso del arma sobre el esqueleto, los marcadores y los clips del subfusil casero (movimientos de «fps AK animated» y «sawnoff animated»), con los agarres ajustados a la culata y el cargador lateral',
  hunting_rifle: 'Rifle de caza con mira de Charlie Tinley, pasado a metros y a los ejes del arma, con sus texturas en la hoja del juego (1024 px, WebP y Meshopt); puesto entero en el hueso del arma sobre el esqueleto, los marcadores y los clips del fusil de cerrojo de «FPS animations sniper rifle» (Cransh), con la mano izquierda de «fps AK animated»; las miras se movieron al eje de la mira telescópica',
  sg553: 'SG553 Assault Rifle de wburton, pasada a metros y a los ejes del arma, con sus texturas en la hoja del juego (1024 px, WebP y Meshopt); puesta entera en el hueso del arma sobre el esqueleto, los marcadores y los clips de «fps AK animated» de DJMaesen, con alza y guion movidos a los del modelo nuevo',
}

/** Lo que sale de esas armas: las de afuera, sus íconos y sus grabados. Son obras derivadas: llevan el mismo autor y la misma licencia. */
const derived = (name: string, pattern: string, changes: string): Credit => ({ ...animated(name as FirstPerson, ''), pattern, changes })

const REDUCED = 'Reducido a tres niveles, detalle horneado en el mapa de normales, color a paleta fría, WebP y Meshopt'
const CODED = 'Geometría hecha por código en este repo (tools/assets/blender); texturas del origen reducidas y recoloreadas'
const RECOLORED = 'Reducida, recoloreada, oclusión/rugosidad/metal en un mapa, WebP'

const GARMENT_CLOTHS = [...new Set(Object.values(CLOTHES).map((look) => look.source))]
/** De dónde salió una prenda: recortada de un modelo ajeno, o hecha por código con telas de Poly Haven. */
function garmentOrigin(name: (typeof GARMENTS)[number]): Omit<Credit, 'pattern' | 'changes'> {
  if (name === 'coat' || name === 'pants' || name === 'boots') {
    return { origin: grabbed(name === 'coat' ? 'female-pilot' : 'female-soldier'), author: 'Grab3D (Alexander Popov)', license: CC0 }
  }
  const { origin, author, license } = scanned('', GARMENT_CLOTHS, '')
  return { origin, author, license }
}
const DRAWN = 'Dibujado con el modelo del juego en tools/assets/src/icons-page.ts, 128 px, WebP'

/** Los íconos que se dibujan con un modelo propio llevan los créditos de ese modelo. */
const OLD_ICONS: readonly string[] = ['rock', 'building_plan', 'metal_ore', 'sulfur', 'cloth']

const OFL = 'SIL OFL 1.1'
const FLOW = 'Imagen propia hecha con Google Flow'

export const CREDITS: readonly Credit[] = [
  { pattern: 'sounds/golpes.bin', origin: 'https://kenney.nl/assets/impact-sounds', author: 'Kenney', license: CC0, changes: 'Cada toma mezcla grabaciones de «Impact Sounds» y de «RPG Audio» (https://kenney.nl/assets/rpg-audio, también CC0) con ruido y tonos hechos por código en este repo (blood/scripts/sonidos.ts); mono, 32 kHz, 16 bits, todas en un archivo' },
  { pattern: 'sounds/armas.bin', origin: 'https://opengameart.org/content/the-free-firearm-sound-library', author: 'Ben Jaszczak y equipo (disparos); SpringySpringo, zer0_sol y BMacZero (recargas)', license: CC0, changes: 'Disparos recortados, nivelados y separados en capas. Recargas y vainas: https://opengameart.org/content/gun-reload-sounds (SpringySpringo), https://opengameart.org/content/handgun-reload-sound-effect y https://opengameart.org/content/shotgun-reload-sound-effects (zer0_sol), https://opengameart.org/content/gun-reload-sound-effects (BMacZero). Impactos sobre tomas de `sounds/golpes.bin` (Kenney). Todo CC0, mezclado con ruido y tonos hechos por código en este repo (blood/scripts/disparos.ts); mono, comprimido a 4 bits, todo en un archivo' },
  { pattern: 'sounds/arco.bin', origin: 'https://freesound.org/people/Paveroux/sounds/490556/ · https://freesound.org/people/matthewHoldenSound/sounds/542559/ · https://freesound.org/people/PorkMuncher/sounds/263675/ · https://freesound.org/people/Ali_6868/sounds/384918/ · https://freesound.org/people/Ali_6868/sounds/384908/ · https://freesound.org/people/saturdaysoundguy/sounds/394180/ · https://freesound.org/people/saturdaysoundguy/sounds/394185/ · https://freesound.org/people/JoeDinesSound/sounds/534956/ · https://freesound.org/people/Mythmazter/sounds/708223/ · https://freesound.org/people/cyoung510/sounds/521242/ · https://freesound.org/people/Twisted_Euphoria/sounds/205938/ · https://freesound.org/people/omerbhatti34/sounds/521552/ · https://freesound.org/people/worthahep88/sounds/319214/ · https://freesound.org/people/kevinklang/sounds/843548/ · https://freesound.org/people/greenlinker/sounds/757508/', author: 'Paveroux, matthewHoldenSound, PorkMuncher, Ali_6868, saturdaysoundguy, JoeDinesSound, Mythmazter, cyoung510, Twisted_Euphoria, omerbhatti34, worthahep88, kevinklang, greenlinker', license: CC0, changes: 'Grabaciones CC0 de Freesound (las URLs de cada toma están arriba), recortadas, niveladas y mezcladas en capas por `blood/scripts/arco.ts`: crujido al tensar, nock, suelta, silbido e impactos de madera, tierra, piedra y carne; mono, 32 kHz, comprimido a 4 bits, todo en un archivo' },
  { pattern: 'sounds/pasos.bin', origin: 'https://zenodo.org/records/4060432', author: 'jamesabels (166960, 166961, 166966, 166967, 166969, 166953); monte32 (353799, 405112, 405114); stomachache (48248); sturmankin (278930, 278931, 273104, 273409); MTJohnson (426315); aglinder (264470); markbolden (421791); j1987 (106115); bsumusictech (62591); XiiiSamples (382275); Ryding (94345, 94322); qubodup (162254, de un video del gobierno de EE. UU.); Anthousai (398778); hintringer (249922, 249911, 249930); GiocoSound (401346, 421134, 421147); ABouch (174936); harrietniamh (219673); callumgrgbrrgbrvb (431902); hello_flowers (39473); laurenmartin236 (219303); Adam_N (346692 a 346695)', license: CC0, changes: 'Pisadas en nueve suelos y cuerpos que caen. Grabaciones de Freesound, cada una en https://freesound.org/s/<número>/, bajadas del conjunto FSD50K (Fonseca y otros), que declara la licencia de cada toma: solo las CC0. Separadas paso por paso, filtradas, combinadas y niveladas (blood/scripts/pasos.ts); mono, comprimido a 4 bits, todo en un archivo' },
  { pattern: 'sounds/animales.bin', origin: 'https://www.nps.gov/yell/learn/photosmultimedia/soundlibrary.htm', author: 'Servicio de Parques de EE. UU. (NPS), con Jennifer Jerrett y MSU Acoustic Atlas, Shan Burson y otros (lobos, osos y wapitíes); JarredGibb (serie «Pig»), akiuee (337167), ivolipa (332173), esperri (118969), Bidone (69571), black_trillium (397236), Max_Headroom (175356) y sturmankin (278930)', license: `Dominio público (NPS) y ${CC0}`, changes: 'Lo de NPS es de dominio público: Yellowstone, el grizzly https://commons.wikimedia.org/wiki/File:Yellowstone_sound_library_-_Grizzly_Bears_Roar_-_001.mp3 y el aullido de Denali https://www.nps.gov/subjects/sound/sounds-wolf.htm. Lo demás, de Freesound por FSD50K (https://zenodo.org/records/4060432), solo CC0. Recortado, limpio de fondo, cambiado de tono y combinado (blood/scripts/animales.ts); mono, comprimido a 4 bits' },
  { pattern: 'sounds/cosas.bin', origin: 'https://www.nps.gov/yell/learn/photosmultimedia/soundlibrary.htm', author: 'Servicio de Parques de EE. UU. (NPS): Jennifer Jerrett, David Restivo y otros (truenos, lechuza y cuervo); Department64 (95264), Bini_trns (354098, 354099, 354104), ldezem (386222, 386223), Kinoton (414515), fkurz (169127), sturmankin (278930), Kastenfrosch (162455), northern87 (369981), AbuNijmeh (319104), Adam_N (346692, 164594, 166318, 166321), Yoyodaman234 (334683), bsumusictech (83507), Bird_man (316744), music.boy (189504), Dalibor (34268), 13FPanska_Kolar_Jan (378639) y Sandermotions (330816)', license: `Dominio público (NPS) y ${CC0}`, changes: 'Lo de NPS, de dominio público, de esa página y de https://www.nps.gov/subjects/sound/gallery.htm. Lo demás, de Freesound por FSD50K (https://zenodo.org/records/4060432), solo CC0. Recortado, limpio de fondo y nivelado (blood/scripts/cosas.ts); mono, comprimido a 4 bits' },
  { pattern: 'sounds/ambiente/*.mp3', origin: 'https://www.nps.gov/yell/learn/photosmultimedia/soundlibrary.htm', author: 'Servicio de Parques de EE. UU. (NPS): Peter Comley (viento entre pinos), Jennifer Jerrett (coro del amanecer) y otros (grillos); FractalStudios (363117) y TicAshfield (245683), el mar; BonnyOrbit (380153), la lluvia', license: `Dominio público (NPS) y ${CC0}`, changes: 'Lo de NPS, de dominio público, de esa página y de https://www.nps.gov/subjects/sound/gallery.htm. Lo demás, de Freesound por FSD50K (https://zenodo.org/records/4060432), solo CC0. Un tramo de cada una, filtrado y nivelado (blood/scripts/ambiente.ts)' },
  { pattern: 'fonts/rajdhani-*.woff2', origin: 'https://github.com/itfoundry/rajdhani', author: 'Indian Type Foundry', license: OFL, changes: 'Subconjunto latino de Google Fonts, un archivo por grosor, sin cambios' },
  { pattern: 'fonts/rajdhani-OFL.txt', origin: 'https://github.com/google/fonts/tree/main/ofl/rajdhani', author: 'Indian Type Foundry', license: OFL, changes: 'Texto de la licencia' },
  { pattern: 'fonts/big-shoulders-stencil.woff2', origin: 'https://github.com/xotypeco/big_shoulders', author: 'The Big Shoulders Project Authors (XO Type Co)', license: OFL, changes: 'Subconjunto latino variable de Google Fonts, sin cambios' },
  { pattern: 'fonts/big-shoulders-stencil-OFL.txt', origin: 'https://github.com/google/fonts/tree/main/ofl/bigshouldersstencil', author: 'The Big Shoulders Project Authors (XO Type Co)', license: OFL, changes: 'Texto de la licencia' },
  { pattern: 'ui/menu.webp', origin: FLOW, author: 'AMON', license: CC_BY, changes: 'Campamento frente al frigorífico, con Nano Banana 3; reducida a 2560 px, WebP' },
  { pattern: 'ui/carga.webp', origin: FLOW, author: 'AMON', license: CC_BY, changes: 'Estación de tren, con Nano Banana 3; reducida a 2560 px, WebP' },
  { pattern: 'ui/body.webp', origin: FLOW, author: 'AMON', license: CC_BY, changes: 'Cuerpo del inventario, con Nano Banana 3; la luz pasada a transparencia (tools/assets/src/interface.ts)' },
  ...['fuel_can', 'parcel', 'signal'].map((name) => ({ pattern: `ui/engravings/${name}.webp`, origin: OWN, author: 'AMON', license: CC0, changes: `Del ícono \`icons/${name}.webp\`, rayado por código (tools/assets/src/interface.ts)` })),
  { pattern: 'ui/engravings/*.webp', origin: FLOW, author: 'AMON', license: CC_BY, changes: 'Los íconos de los objetos redibujados como grabado con Nano Banana 3, menos los de las armas de fuego y la ballesta, que tienen su fila; recortados y con la luz pasada a transparencia (tools/assets/src/interface.ts)' },
  scanned('ui/worn.webp', ['rusty_metal_04'], 'Máscara de desgaste de la marca, sacada de sus manchas (tools/assets/src/interface.ts)'),
  { pattern: 'ui/symbols.webp', origin: FLOW, author: 'AMON', license: CC_BY, changes: 'Símbolos de la interfaz, con Nano Banana 3, en una sola tira; «todo» y la tilde, dibujados por código (tools/assets/src/interface.ts)' },
  ...Object.entries(TERRAIN).map(([name, material]) =>
    scanned(
      `terrain/${name}_*.webp`,
      [material.source, ...(material.mat ? [material.mat.source] : [])],
      `Reducida a 1024 y a 2048 (\`_2k\`), color medio llevado a la paleta del juego, oclusión/rugosidad/altura en un mapa, WebP${material.cracks ? '; grietas grandes hechas por código' : ''}${material.mat ? '; matas de un escaneo puestas a manchones sobre el otro, y liquen, por código' : ''}`,
    ),
  ),
  {
    ...scanned('terrain/litter.webp', ['fern_02', 'bark_brown_02'], 'Frondes, hojas, agujas, musgo y corteza recortados y juntados en una lámina; colchones de hojas y de agujas armados por código con esos recortes, hongos pintados por código (tools/assets/src/litter.ts); color a la paleta del juego, WebP'),
    origin: `${ph('fern_02', 'bark_brown_02')} · ${acg('LeafSet030', 'LeafSet015', 'LeafSet028', 'LeafSet019', 'PineNeedles001', 'Moss001')}`,
    author: 'Rob Tuytel, Rico Cilliers, ambientCG',
  },
  scanned('models/trees/fallen_log.glb', ['dead_tree_trunk_02'], REDUCED),
  scanned('models/trees/stump.glb', ['tree_stump_01'], REDUCED),
  scanned('models/trees/pine_*', ['pine_bark', 'fir_sapling', 'pine_sapling_small'], `${CODED}. Ramitas dibujadas desde los renovales escaneados; impostores hechos con el modelo`),
  scanned('models/trees/dead_tree*', ['pine_bark'], `${CODED}. Impostores hechos con el modelo`),
  { ...scanned('models/trees/bush*', ['pine_bark'], `${CODED}. Ramitas armadas con las hojas escaneadas; impostores hechos con el modelo`), origin: `${ph('pine_bark')} · ${acg('LeafSet024')}`, author: 'Dimitrios Savva, ambientCG' },
  { pattern: 'models/trees/birch*', origin: acg('LeafSet007', 'Bark009'), author: 'ambientCG', license: CC0, changes: `${CODED}. Corteza de abedul horneada sobre el escaneo; ramitas armadas con las hojas; impostores hechos con el modelo` },
  { ...scanned('models/trees/broadleaf*', ['bark_brown_02'], `${CODED}. Ramitas armadas con las hojas escaneadas; impostores hechos con el modelo`), origin: `${ph('bark_brown_02')} · ${acg('LeafSet024')}`, author: 'Rob Tuytel, ambientCG' },
  { ...scanned('models/trees/acacia*', ['bark_willow_02'], `${CODED}. Hojas compuestas armadas con las hojas escaneadas; impostores hechos con el modelo`), origin: `${ph('bark_willow_02')} · ${acg('LeafSet024')}`, author: 'Charlotte Baglioni, ambientCG' },
  scanned('models/trees/cactus*', ['fever_tree_bark'], `${CODED}. Costillas, areolas y espinas dibujadas sobre el escaneo; impostores hechos con el modelo`),
  { ...scanned('models/trees/dry_shrub*', ['pine_bark'], `${CODED}. Ramitas dibujadas por código, con las hojas escaneadas; impostores hechos con el modelo`), origin: `${ph('pine_bark')} · ${acg('LeafSet024')}`, author: 'Dimitrios Savva, ambientCG' },
  ...REEMPLAZOS_CREDITOS,
  scanned('models/rocks/*_node.glb', ['rock_moss_set_02'], `${REDUCED}; veta agregada por código`),
  scanned('models/weapons/pistol.glb', ['service_pistol'], 'Una sola malla, girada y centrada en la empuñadura, WebP y Meshopt'),
  scanned('models/weapons/hatchet.glb', ['rock_09', 'rough_wood', 'fabric_leather_02'], `${CODED}. Cabeza: escaneo deformado`),
  scanned('models/weapons/rock_tool.glb', ['rock_07'], 'Reducido, escalado a la mano, color a paleta fría'),
  scanned('models/weapons/bow.glb', ['rough_wood', 'fabric_leather_02', 'hessian_230'], CODED),
  scanned('models/weapons/arrow.glb', ['rough_wood', 'fabric_leather_02', 'rock_face_03', 'rough_linen'], CODED),
  { pattern: 'models/weapons/berries.glb', origin: OWN, author: 'AMON', license: CC0, changes: 'Geometría hecha por código (tools/assets/blender/arms.py), en colores lisos; tres niveles, Meshopt' },
  shared('models/weapons/syringe.glb', 'syringe', [], 'Acostada y a escala de la mano; sin los vidrios, con el émbolo afuera y la ventana llena; más clara'),
  shared('models/weapons/bandage.glb', 'bandage_roll', [], 'A escala de la mano y con el doble de lados; las cruces rojas pasadas a verde y los avisos impresos borrados'),
  shared('models/weapons/medkit.glb', 'bandage_roll', ['medical_box', 'hessian_230'], 'La caja, a escala de la mano y con su leyenda tapada; adentro, dos rollos de venda (con las cruces pasadas a verde), y gasas, frasco y tela hechos por código'),
  ...Object.entries(MODELS).filter(([path, spec]) => spec.script && !path.endsWith('/berries.glb') && !(CURES as readonly string[]).includes(path.replace(/^.*\/|\.glb$/g, ''))).map(([path]) =>
    scanned(path, itemSources(path.replace(/^.*\/|\.glb$/g, '')), 'Armado y unido por código en este repo (tools/assets/blender) con escaneos y texturas del origen, reducidos y recoloreados; tres niveles, WebP y Meshopt' + (path.endsWith('/large_box.glb') ? '; leyendas pintadas tapadas' : ''))),
  scanned('models/props/loot_bag.glb', ['hessian_230'], CODED),
  scanned(RAIL_STATION_MODEL, RAIL_STATION_SOURCES, 'Edificio, andén, vías, locomotora, vagones y plantas hechos por código en este repo (tools/assets/blender/sites/rail_station.py); objetos chicos del origen reducidos y decolorados, 512 px, WebP y Meshopt'),
  scanned('models/build/*.glb', ['thatch_roof_angled', 'withered_grass', 'weathered_planks', 'rough_wood', 'rock_boulder_dry', 'castle_wall_slates', 'rock_face_03', 'rusty_metal_02', 'rusty_metal_03', 'rusty_metal_04', 'rusty_metal_05', 'rust_coarse_01'], 'Geometría hecha por código en este repo (tools/assets/blender/pieces.py); usan las texturas de `models/build/textures`'),
  scanned('models/build/textures/brush_*.webp', ['thatch_roof_angled'], RECOLORED),
  scanned('models/build/textures/straw_*.webp', ['withered_grass'], `${RECOLORED}. Solo el fondo: las hebras de paja están dibujadas por código`),
  scanned('models/build/textures/planks_*.webp', ['weathered_planks', 'rough_wood'], `${RECOLORED}. Tablas y clavos de una, veta de la otra`),
  scanned('models/build/textures/stone_*.webp', ['rock_boulder_dry'], RECOLORED),
  scanned('models/build/textures/masonry_*.webp', ['castle_wall_slates', 'rock_face_03'], `${RECOLORED}. Sillares de las puntas armados por código`),
  scanned('models/build/textures/iron_*.webp', ['rust_coarse_01', 'rusty_metal_02', 'rusty_metal_03', 'rusty_metal_04', 'rusty_metal_05'], `${RECOLORED}. Ondas y tornillos dibujados por código`),
  scanned('models/build/textures/plate_*.webp', ['rusty_metal_04', 'rust_coarse_01'], `${RECOLORED}. Mezcladas por código, con remaches dibujados`),
  ...['', '1k/'].flatMap((folder): Credit[] => [
    ...Object.entries(SITE_TEXTURES).map(([name, m]) =>
      scanned(`models/sites/textures/${folder}${name}_*.webp`, m.rust ? [m.source, m.rust.color, m.rust.mask] : [m.source], m.rust ? `${RECOLORED}. Óxido de otro escaneo mezclado por código` : RECOLORED)),
    scanned(`models/sites/textures/${folder}glass_dirty_*.webp`, ['worn_mossy_plasterwall', 'rusty_metal_05'], 'Vidrio sucio hecho por código (tools/assets/src/site-textures.ts) con las manchas del origen'),
    { pattern: `models/sites/textures/${folder}lamp_glow_*.webp`, origin: OWN, author: 'AMON', license: CC0, changes: 'Color liso' },
  ]),
  { pattern: 'models/sites/fuel_stop.glb', origin: OWN, author: 'AMON', license: CC0, changes: 'Geometría hecha por código (tools/assets/blender/sites/fuel_stop.py); usa las texturas de `models/sites/textures`. Meshopt' },
  { pattern: 'models/sites/meat_plant.glb', origin: OWN, author: 'AMON', license: CC0, changes: 'Geometría hecha por código (tools/assets/blender/sites/meat_plant.py); usa las texturas de `models/sites/textures`. Meshopt' },
  { pattern: 'models/sites/lighthouse.glb', origin: OWN, author: 'AMON', license: CC0, changes: 'Geometría hecha por código (tools/assets/blender/sites/lighthouse.py); usa las texturas de `models/sites/textures`. Meshopt' },
  { pattern: 'models/sites/trading_post.glb', origin: OWN, author: 'AMON', license: CC0, changes: 'Geometría hecha por código (tools/assets/blender/sites/trading_post.py); usa las texturas de `models/sites/textures`. Meshopt' },
  { pattern: 'models/sites/quarry.glb', origin: OWN, author: 'AMON', license: CC0, changes: 'Geometría hecha por código (tools/assets/blender/sites/quarry.py), con la pala cargadora incluida; usa las texturas de `models/sites/textures`. Meshopt' },
  ...['shipwreck', 'fishing_cove', 'plane_crash', 'watchtower', 'homestead', 'chapel', 'checkpoint', 'radio_mast', 'sawmill'].map((name): Credit => ({
    pattern: `models/sites/${name}.glb`, origin: OWN, author: 'AMON', license: CC0, changes: `Geometría hecha por código (tools/assets/blender/sites/${name}.py); usa las texturas de \`models/sites/textures\`. Meshopt`,
  })),
  {
    pattern: 'models/sites/radar_base.glb', origin: ph('sparse_grass', 'rock_moss_set_01'), author: 'AMON; Amal Kumar, Kless Gyzen', license: CC0,
    changes: 'Geometría hecha por código (tools/assets/blender/sites/radar_base.py); piedras, pasto y suelo de los escaneos, reducidos; lo demás usa las texturas de `models/sites/textures`. WebP y Meshopt',
  },
  ...PEOPLE.map((name): Credit => ({
    pattern: `models/player/${name}.glb`,
    origin: `${MPFB} · ${MAKEHUMAN_PACKS} (makehuman_system_assets, ${PERSON_SOURCES[name].join(', ')})${name === 'player' ? ` · ${QUATERNIUS}` : ''}`,
    author: `MakeHuman Community (cuerpo, pelo, ojos); ${PERSON_AUTHORS[name]} (piel); Mindfront (relieve)${name === 'player' ? '; Quaternius (esqueleto y movimientos)' : ''}`,
    license: CC0,
    changes: `Cara y cuerpo armados con las deformaciones de MakeHuman y llevados al esqueleto de los movimientos; ropa interior, mugre y poros pintados por código, pelo teñido${name === 'person_5' || name === 'person_7' ? ' y barba propia' : ''} (tools/assets/blender/people.py)${name === 'player' ? '; 10 movimientos elegidos, con los hombros más bajos' : ''}; tres niveles, WebP y Meshopt`,
  })),
  ...ANIMAL_SOURCES.map(([name, page, changes]): Credit => ({
    pattern: `models/animals/${name}.glb`,
    origin: page.split(' ').map((slug) => `https://grab3d.com/models/animals/${slug}/`).join(' · '),
    author: 'Grab3D (Alexander Popov)',
    license: CC0,
    changes: `Original hecho con IA (Meshy) y corregido en Blender por su autor. Acá: ${changes}reducido a tres niveles con color y relieve horneados, a escala real, largo del pelo pintado, boca con mandíbula, dientes y lengua, y ${name.endsWith('wolf') ? 14 : 12} clips (paso y carrera del original, los demás por código); WebP y Meshopt`,
  })),
  {
    pattern: 'models/player/clothes.glb',
    origin: `${grabbed('female-pilot')} (campera) · ${grabbed('female-soldier')} (pantalón y borceguíes) · ${ph(...GARMENT_CLOTHS)}`,
    author: 'Grab3D (Alexander Popov); AMON (sombreros y chaleco); Rob Tuytel, colormass, Rico Cilliers, Amal Kumar (telas y chapa)', license: CC0,
    changes: `${MESHY}. Acá: prendas recortadas, teñidas, con textura horneada y a medida de los dos cuerpos (tools/assets/blender/outfits.py); sombreros y chaleco hechos por código (clothes.py); dos niveles, WebP y Meshopt`,
  },
  ...([['lookout', 'female-pilot', ''], ['soldier', 'soldier', ''], ['heavy', 'soldier', '; casco, careta y placas propias, hechas por código (armor.py)']] as const).map(([rank, source, extra]): Credit => ({
    pattern: GUARD_RANKS[rank],
    origin: `${grabbed(source)} · ${MPFB} y ${MAKEHUMAN_PACKS} (manos: ${PERSON_SOURCES[rank === 'lookout' ? 'person_2' : 'player'].join(', ')})${rank === 'heavy' ? ` · ${ph('knitted_fleece', 'hessian_230')}` : ''}`,
    author: `Grab3D (Alexander Popov); MakeHuman Community, Mindfront${rank === 'lookout' ? '' : ' y jartur69'} (manos)${rank === 'heavy' ? '; colormass, Rico Cilliers (telas)' : ''}`,
    license: CC0,
    changes: `${MESHY}. Acá: reducido con color y relieve horneados, llevado al esqueleto del juego, manos articuladas, colores apagados, barro y brazalete (tools/assets/blender/outfits.py)${extra}; tres niveles, WebP y Meshopt`,
  })),
  {
    pattern: 'audio/guards.mp3',
    origin: `Piper 1.9.2 (https://github.com/OHF-Voice/piper1-gpl) con las voces es_ES-davefx-medium (${VOICE_CARDS}/davefx/medium/MODEL_CARD) y es_ES-carlfm-medium (${VOICE_CARDS}/carlfm/medium/MODEL_CARD)`,
    author: 'AMON (textos y proceso); voces entrenadas por Rhasspy / Open Home Foundation con https://github.com/OHF-Voice/voice-datasets (davefx, CC0) y https://github.com/carlfm01/my-speech-datasets (LibriVox, dominio público), sobre el modelo rdh (https://github.com/r-dh/dutch-vl-tts, CC0, entrenado desde cero)',
    license: 'CC0 1.0',
    changes: '50 frases propias sintetizadas, con pronunciación rioplatense, filtradas como radio o tela, con chasquido de radio; MP3 mono (tools/assets/voices/guards.py)',
  },
  ...([...Object.keys(FIRST_PERSON_ARMS), ...Object.keys(FIRST_PERSON)] as Array<FirstPerson | ArmsName>).map((name) => animated(name, ANIMATED_CHANGES[name] ?? `Arma ${REHUNG}`)),
  {
    pattern: 'models/firstperson/bow.glb',
    origin: `«${ORIGINS['A1-fps-animated-carbine.glb'].title}» ${ORIGINS['A1-fps-animated-carbine.glb'].url} · ${ph('rough_wood', 'fabric_leather_02', 'hessian_230', 'rock_face_03', 'rough_linen')}`,
    author: `${ORIGINS['A1-fps-animated-carbine.glb'].author}; Rob Tuytel, Dario Barresi, colormass, Rico Cilliers`,
    license: CC_BY,
    changes: 'Arco de caza y flecha hechos por código en este repo (tools/assets/blender/gear.py y tools/assets/src/firstperson/bow.ts), con palas y cuerda con huesos propios y clips de tensado, suelta y recarga; brazos de «fps animated carbine» llevados al esqueleto único del juego; texturas propias armadas con Poly Haven, reducidas y recoloreadas en una lámina; WebP y Meshopt',
  },
  ...Object.keys(WORLD_ARMS).filter((name) => name !== 'bow').map((name) => derived(name, `${WORLD_DIR}/${name}.glb`, 'El arma de la primera persona sin brazos ni huesos, en tres niveles y en piezas, con el lugar de las manos y sus recargas; WebP y Meshopt (tools/assets/src/worldarms.ts)')),
  {
    pattern: `${WORLD_DIR}/bow.glb`,
    origin: `«${ORIGINS['A1-fps-animated-carbine.glb'].title}» ${ORIGINS['A1-fps-animated-carbine.glb'].url} · ${ph('rough_wood', 'fabric_leather_02', 'hessian_230', 'rock_face_03', 'rough_linen')}`,
    author: `${ORIGINS['A1-fps-animated-carbine.glb'].author}; Rob Tuytel, Dario Barresi, colormass, Rico Cilliers`,
    license: CC_BY,
    changes: 'El arco de la primera persona sin brazos ni huesos, en tres niveles y en piezas, con el lugar de las manos y su recarga; WebP y Meshopt (tools/assets/src/worldarms.ts)',
  },
  ...ARM_ICONS.flatMap((name) => name === 'bow' ? [
    scanned(`icons/${name}.webp`, ['rough_wood', 'fabric_leather_02', 'hessian_230', 'rock_face_03', 'rough_linen'], `${DRAWN}; del arco nuevo hecho por código`),
    scanned(`ui/engravings/${name}.webp`, ['rough_wood', 'fabric_leather_02', 'hessian_230', 'rock_face_03', 'rough_linen'], 'El dibujo del ícono pasado a grabado por código (tools/assets/src/engrave.ts), 320 px, WebP'),
  ] : [
    derived(iconModel(name), `icons/${name}.webp`, 'Dibujado con el modelo del juego ya adaptado (tools/assets/src/icons-page.ts), fondo transparente, 128 px, WebP'),
    derived(iconModel(name), `ui/engravings/${name}.webp`, 'El dibujo del ícono pasado a grabado por código (tools/assets/src/engrave.ts), 320 px, WebP'),
  ]),
  ...SHEET_A_NAMES.map((name): Credit => ({
    pattern: `icons/${name}.webp`,
    origin: 'Lámina generada con IA para este proyecto, Nano Banana 3 (tools/assets/icons/sheet.webp)',
    author: 'AMON (sin autor externo)',
    license: CC0,
    changes: 'Recortado, fondo transparente, 128 px, WebP',
  })),
  ...SHEET_B_NAMES.map((name): Credit => ({
    pattern: `icons/${name}.webp`,
    origin: 'Lámina generada con IA para este proyecto, Nano Banana 3 (tools/assets/icons/sheet_b.webp)',
    author: 'AMON (sin autor externo)',
    license: CC0,
    changes: 'Recortado, fondo transparente, 128 px, WebP',
  })),
  scanned('icons/rock.webp', ['rock_07'], DRAWN),
  { pattern: 'icons/building_plan.webp', origin: OWN, author: 'AMON', license: CC0, changes: DRAWN },
  scanned('icons/metal_ore.webp', ['namaqualand_boulder_03'], DRAWN),
  scanned('icons/sulfur.webp', ['namaqualand_boulder_02'], DRAWN),
  scanned('icons/cloth.webp', ['hessian_230'], `${DRAWN}. Tela doblada hecha por código con la textura de la bolsa`),
  ...GARMENTS.map((name): Credit => ({ ...garmentOrigin(name), pattern: `models/weapons/${name}.glb`, changes: 'La prenda de `models/player/clothes.glb` en miniatura, para llevarla en la mano; WebP y Meshopt' })),
  ...GARMENTS.map((name): Credit => ({ ...garmentOrigin(name), pattern: `icons/${name}.webp`, changes: DRAWN })),
  { pattern: 'icons/berries.webp', origin: OWN, author: 'AMON', license: CC0, changes: DRAWN },
  ...RENDERED_ICONS.filter((name) => !OLD_ICONS.includes(name) && !(ARM_ICONS as readonly string[]).includes(name) && name !== 'berries' && name !== 'homemade_bomb' && name !== 'explosive_charge' && !(GARMENTS as readonly string[]).includes(name)).map((name) => scanned(`icons/${name}.webp`, itemSources(iconModel(name)), DRAWN)),
  { pattern: 'icons/homemade_bomb.webp', origin: '«Time Bomb» https://sketchfab.com/models/0f5deb2dcbd9416dac3b72a3fd85d054', author: 'barism09', license: CC_BY, changes: 'Ícono dibujado con el modelo adaptado del explosivo (tools/assets/src/icons-page.ts), fondo transparente, 128 px, WebP' },
  { pattern: 'icons/explosive_charge.webp', origin: '«Makeshift C-4 Explosive» https://sketchfab.com/models/b72abe326c5d4bc5affe67e41edb88ad', author: 'lion.gelders', license: CC_BY, changes: 'Ícono dibujado con el modelo adaptado del explosivo (tools/assets/src/icons-page.ts), fondo transparente, 128 px, WebP' },
  ...BLOOD_ICONS.map((name): Credit => ({
    pattern: `icons/${name}.webp`, origin: OWN, author: 'AMON', license: CC0, changes: 'Modelado, pintado y dibujado por código en Blender (tools/assets/blender/animal_icons.py), 128 px, WebP',
  })),
  ...CLIFFS.filter((name) => !ACANTILADOS.some((variant) => variant.target === `models/wild/${name}.glb`)).map((name): Credit => ({
    pattern: `models/wild/${name}.glb`, origin: `https://github.com/maxliebscher/GeoloJS · ${ph('marble_cliff_02')}`, author: 'Max Liebscher (forma); Amal Kumar (textura)', license: CC0,
    changes: 'Forma calculada con GeoloJS, un generador con código MIT (© 2026 Max Liebscher) que se baja y no se copia acá (tools/assets/src/cliffs.ts), llevada a la medida del juego, con la roca del terreno proyectada y capas, grietas y líquen por código (tools/assets/src/blender/wild.py); no usa las texturas ni las fotos de GeoloJS. Tres niveles, WebP y Meshopt',
  })),
  ...Object.entries(WILD).filter(([name]) => !CLIFFS.includes(name) && !REEMPLAZADOS_WILD.has(name)).map(([name, { scans, tiles }]) => scanned(`models/wild/${name}.glb`, [...scans, ...tiles],
    tiles.length > 0
      ? 'Geometría, desgaste y lámina hechos por código en este repo (tools/assets/blender/wild.py), con las texturas y los escaneos del origen proyectados y recoloreados; tres niveles, WebP y Meshopt'
      : 'Varios escaneos unidos y deformados a la medida del juego (tools/assets/blender/wild.py), horneados en una lámina, llevados al gris de las otras rocas y con liquen por código; tres niveles, WebP y Meshopt')),
  { pattern: 'manifest.json', origin: OWN, author: 'AMON', license: CC0, changes: 'Índice generado' },
  { pattern: 'CREDITOS.md', origin: OWN, author: 'AMON', license: CC0, changes: 'Tabla generada' },
]

export function matches(pattern: string, path: string): boolean {
  const source = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${source.join('[^/]*')}$`).test(path)
}

export function creditsMarkdown(): string {
  const rows = CREDITS.map(
    (credit) =>
      `| \`${credit.pattern}\` | ${credit.origin} | ${credit.author} | ${credit.license} | ${credit.changes} |`,
  )
  return [
    '# Créditos de los recursos',
    '',
    'Lo genera `bun run --cwd tools/assets build` desde `tools/assets/src/credits.ts`: no se edita a mano.',
    'Los recursos de `assets/` no van bajo la AGPL-3.0 del código: cada uno se rige por la licencia de su fila.',
    'Licencia de Poly Haven: https://polyhaven.com/license (CC0). Universal Animation Library: CC0 según su página y el `License.txt` del paquete.',
    '',
    '| archivo | origen (URL) | autor | licencia | cambios |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n')
}

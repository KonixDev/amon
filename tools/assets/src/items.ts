/** Armas, herramientas, colocables y lo de las salas cerradas. La geometría sale de `blender/arms.py`, `placeables.py` y `security.py`. */
import { join } from 'node:path'
import { rawDir, runBlender, SOURCE_DIR } from './blender.ts'
import { type Look, prepareMaterials } from './gear.ts'
import { packModel } from './glb.ts'
import type { Patch } from './glb.ts'
import { CARD_COLORS, MODELS, type ModelSpec } from './limits.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { modelGltf } from './polyhaven.ts'
import { SHARED, sharedGltf } from './sketchfab.ts'

const MATERIALS: Readonly<Record<string, Look>> = {
  wood: { source: 'rough_wood', saturation: 1.7, brightness: 0.78 },
  planks: { source: 'rough_wood', saturation: 1.5, brightness: 0.82 },
  /** Madera aceitada de culatas. */
  stock: { source: 'rough_wood', saturation: 2.1, brightness: 0.5, hue: -8 },
  hide: { source: 'fabric_leather_02', saturation: 0.45, brightness: 0.48 },
  sack: { source: 'hessian_230', saturation: 0.7, brightness: 0.7 },
  string: { source: 'hessian_230', saturation: 0.55, brightness: 0.8 },
  burnt: { source: 'hessian_230', saturation: 0.35, brightness: 0.24 },
  flint: { source: 'rock_face_03', saturation: 0.2, brightness: 0.75 },
  stone: { source: 'rock_face_03', saturation: 0.32, brightness: 0.7 },
  bark: { source: "pine_bark", saturation: 0.8, brightness: 0.85 },
  mortar: { source: "rock_face_03", saturation: 0.15, brightness: 0.38 },
  coal: { source: 'rock_face_03', saturation: 0.05, brightness: 0.2 },
  powder: { source: 'rock_face_03', saturation: 0.05, brightness: 0.36 },
  sulfur: { source: 'rock_face_03', saturation: 1.9, brightness: 1.45, hue: 24 },
  gunmetal: { source: 'green_metal_rust', saturation: 0.1, brightness: 0.42, metal: 0.45 },
  worn: { source: 'rusty_metal_04', saturation: 0.3, brightness: 0.62, metal: 0.45 },
  wire: { source: 'rusty_metal_04', saturation: 0.3, brightness: 0.9, metal: 0.45 },
  rust: { source: 'rust_coarse_01', saturation: 0.75, brightness: 0.75, metal: 0.25 },
  ingot: { source: 'green_metal_rust', saturation: 0.08, brightness: 1.9, metal: 0.8 },
  brass: { source: 'green_metal_rust', saturation: 2.2, brightness: 1.9, hue: -58, metal: 0.6 },
  copper: { source: 'green_metal_rust', saturation: 1.7, brightness: 1.4, hue: -82, metal: 0.6 },
  red: { source: 'green_metal_rust', saturation: 2.2, brightness: 0.95, hue: -112 },
  olive: { source: 'green_metal_rust', saturation: 0.55, brightness: 0.9, hue: -30, metal: 0.15 },
  /** Lo de los eventos tiene que verse de lejos. */
  orange: { source: 'green_metal_rust', saturation: 3, brightness: 1.25, hue: -72 },
  orange_cloth: { source: 'rough_linen', saturation: 4.2, brightness: 0.85, hue: 158 },
  white_cloth: { source: 'rough_linen', saturation: 0.25, brightness: 1.25 },
  hull: { source: 'green_metal_rust', saturation: 0.3, brightness: 1.05, hue: -20, metal: 0.2 },
  yellow: { source: 'rusty_metal_03', saturation: 0.75, brightness: 0.72, metal: 0.15 },
  /** Pintura de lectores, puertas y tarjetas. */
  paint_green: { source: 'green_metal_rust', saturation: 1.9, brightness: 0.95, hue: 18 },
  paint_blue: { source: 'green_metal_rust', saturation: 1.9, brightness: 0.78, hue: 128 },
  paint_red: { source: 'rusty_metal_03', saturation: 1.0, brightness: 0.58, hue: -34 },
  /** Chapa pintada de gris claro. */
  panel: { source: 'green_metal_rust', saturation: 0.12, brightness: 1.35 },
  /** Forro de las cajas militares: espuma y tela casi negras. */
  foam: { source: 'rough_linen', saturation: 0.05, brightness: 0.17 },
  blanket: { source: 'rough_linen', saturation: 0.6, brightness: 0.36, hue: -125 },
  /** Cáscara de papa, cruda y quemada. */
  tuber: { source: 'fabric_leather_02', saturation: 0.85, brightness: 1.75, hue: 12 },
  char: { source: 'fabric_leather_02', saturation: 0.45, brightness: 0.55 },
  /** Carne: cruda con su grasa, y asada. */
  flesh: { source: 'fabric_leather_02', saturation: 1.55, brightness: 0.62, hue: -20 },
  tallow: { source: 'fabric_leather_02', saturation: 0.5, brightness: 1.75, hue: 8 },
  roast: { source: 'fabric_leather_02', saturation: 0.9, brightness: 0.5, hue: 2 },
  crust: { source: 'fabric_leather_02', saturation: 0.95, brightness: 0.85, hue: 6 },
  lining: { source: 'rough_linen', saturation: 0.5, brightness: 0.42, hue: -195 },
}

interface Recipe {
  scans: readonly string[]
  /** Materiales de `MATERIALS` que usa: de acá salen los créditos, y un test lo compara con el archivo final. */
  looks: readonly string[]
}
const RECIPES: Readonly<Record<string, Recipe>> = {
  hammer: { scans: ['cross_pein_hammer'], looks: [] },
  stone_pickaxe: { scans: [], looks: ['flint', 'hide', 'wood'] },
  metal_hatchet: { scans: ['wooden_axe_03'], looks: [] },
  metal_pickaxe: { scans: ['picke_dirty_01'], looks: [] },
  torch: { scans: [], looks: ['burnt', 'hide', 'sack', 'string', 'wood'] },
  spear: { scans: [], looks: ['flint', 'hide', 'string', 'wood'] },
  machete: { scans: ['machete'], looks: [] },
  crossbow: { scans: [], looks: ['gunmetal', 'rust', 'stock', 'string', 'wood', 'worn'] },
  pipe_pistol: { scans: [], looks: ['gunmetal', 'hide', 'rust', 'wood', 'worn'] },
  shotgun: { scans: [], looks: ['brass', 'burnt', 'gunmetal', 'stock', 'string', 'worn'] },
  smg: { scans: [], looks: ['gunmetal', 'hide', 'stock', 'worn'] },
  bolt_rifle: { scans: ['bolt_action_rifle_7_62'], looks: [] },
  small_box: { scans: ['wooden_crate_01'], looks: ['worn'] },
  large_box: { scans: ['wooden_military_crate'], looks: [] },
  sleeping_bag: { scans: [], looks: ['blanket', 'hide', 'lining', 'sack'] },
  tool_cupboard: { scans: ['painted_wooden_cabinet_02', 'oil_tin', 'ammo_box', 'cross_pein_hammer'], looks: ['rust', 'string', 'worn'] },
  campfire: { scans: ['stone_fire_pit'], looks: ['bark', 'coal'] },
  furnace: { scans: [], looks: ['mortar', 'rust', 'stone'] },
  workbench_1: { scans: ['bench_vice_01', 'handsaw_wood', 'cross_pein_hammer'], looks: ['planks', 'rust'] },
  workbench_2: { scans: ['bench_vice_01', 'old_drill_press', 'metal_toolbox', 'combination_wrench'], looks: ['gunmetal', 'olive', 'rust', 'worn'] },
  workbench_3: { scans: ['bench_vice_01', 'handsaw_wood', 'cross_pein_hammer', 'combination_wrench', 'retro_multimeter', 'metal_toolbox'], looks: ['gunmetal', 'olive', 'red', 'worn', 'yellow'] },
  lantern: { scans: ['Lantern_01'], looks: [] },
  homemade_bomb: { scans: ['oil_tin'], looks: ['burnt', 'rust', 'sack', 'string', 'worn'] },
  explosive_charge: { scans: ['alarm_clock_01'], looks: ['blanket', 'brass', 'hide', 'planks', 'red', 'sack', 'wire', 'worn'] },
  code_lock: { scans: [], looks: ['gunmetal', 'rust', 'worn'] },
  recycler: { scans: [], looks: ['burnt', 'gunmetal', 'olive', 'rust', 'worn', 'yellow'] },
  scrap_crate: { scans: ['old_military_crate'], looks: ['planks', 'rust', 'worn'] },
  military_crate: { scans: [], looks: ['foam', 'gunmetal', 'olive', 'worn'] },
  elite_crate: { scans: [], looks: ['brass', 'foam', 'gunmetal', 'paint_red', 'worn'] },
  sentry: { scans: [], looks: ['gunmetal', 'olive', 'rust', 'stone', 'worn', 'yellow'] },
  pit_engine: { scans: [], looks: ['brass', 'burnt', 'copper', 'gunmetal', 'olive', 'rust', 'worn', 'yellow'] },
  pit_hopper: { scans: [], looks: ['gunmetal', 'rust', 'stone', 'sulfur', 'worn', 'yellow'] },
  parcel: { scans: [], looks: ['burnt', 'rust', 'sack', 'string'] },
  fuel_can: { scans: [], looks: ['gunmetal', 'worn', 'yellow'] },
  ...Object.fromEntries(CARD_COLORS.flatMap((color) => [
    [`card_reader_${color}`, { scans: [], looks: ['gunmetal', `paint_${color}`, 'worn'] }],
    [`security_door_${color}`, { scans: [], looks: ['gunmetal', `paint_${color}`, 'worn'] }],
    [`pickup_${color}`, { scans: [], looks: [] }],
  ])),
  pickup_fuse: { scans: [], looks: ['brass', 'copper'] },
  fuse_box: { scans: [], looks: ['brass', 'copper', 'gunmetal', 'olive', 'panel', 'worn'] },
  timed_switch: { scans: [], looks: ['gunmetal', 'worn', 'yellow'] },
  exit_button: { scans: [], looks: ['gunmetal', 'worn'] },
  beacon: { scans: [], looks: ['gunmetal', 'worn'] },
  assault_rifle: { scans: [], looks: ['burnt', 'gunmetal', 'stock', 'worn'] },
  iodine: { scans: [], looks: [] },
  // Curarse.
  syringe: { scans: ['syringe'], looks: [] },
  bandage: { scans: ['bandage_roll'], looks: [] },
  medkit: { scans: ['medical_box', 'bandage_roll'], looks: ['sack'] },
  // Supervivencia (etapa 3).
  can: { scans: [], looks: ['ingot', 'sack'] },
  hot_can: { scans: [], looks: ['burnt', 'ingot'] },
  berries: { scans: [], looks: [] },
  raw_meat: { scans: [], looks: ['flesh', 'tallow'] },
  roast_meat: { scans: [], looks: ['crust', 'roast'] },
  potato: { scans: [], looks: ['tuber'] },
  roast_potato: { scans: [], looks: ['char'] },
  canteen: { scans: [], looks: ['blanket', 'hide', 'ingot', 'string', 'worn'] },
  // Lo que se junta, la munición y los polvos: en la mano, lo mismo que muestra su ícono.
  wood: { scans: [], looks: ['bark', 'string'] },
  stone: { scans: [], looks: ['flint'] },
  metal_ore: { scans: [], looks: ['ingot', 'rust'] },
  sulfur: { scans: [], looks: ['coal', 'sulfur'] },
  cloth: { scans: [], looks: ['sack'] },
  metal: { scans: [], looks: ['ingot'] },
  sulfur_powder: { scans: [], looks: ['sack', 'sulfur'] },
  charcoal: { scans: [], looks: ['coal'] },
  gunpowder: { scans: [], looks: ['powder', 'sack'] },
  scrap: { scans: [], looks: ['rust', 'worn'] },
  arrows: { scans: [], looks: ['flint', 'string', 'wood'] },
  ammo_9mm: { scans: [], looks: ['brass', 'copper', 'olive'] },
  shell: { scans: [], looks: ['brass', 'red'] },
  ammo_762: { scans: [], looks: ['brass', 'copper', 'string'] },
  leather: { scans: [], looks: ['burnt', 'hide'] },
  animal_fat: { scans: [], looks: ['tallow'] },
  supply_drop: { scans: [], looks: ['gunmetal', 'hide', 'olive', 'orange', 'planks', 'worn'] },
  locked_crate: { scans: [], looks: ['burnt', 'gunmetal', 'olive', 'rust', 'worn', 'yellow'] },
  signal_smoke: { scans: [], looks: ['olive', 'orange', 'worn'] },
  parachute: { scans: [], looks: ['orange_cloth', 'string', 'white_cloth'] },
  plane: { scans: [], looks: ['burnt', 'gunmetal', 'hull', 'orange', 'worn'] },
  icon_metal: { scans: [], looks: ['ingot'] },
  icon_sulfur_powder: { scans: [], looks: ['sulfur'] },
  icon_charcoal: { scans: [], looks: ['coal'] },
  icon_gunpowder: { scans: [], looks: ['powder', 'worn'] },
  icon_shell: { scans: [], looks: ['brass', 'red'] },
  icon_ammo_762: { scans: [], looks: ['brass', 'copper'] },
  icon_syringe: { scans: [], looks: ['worn'] },
  icon_medkit: { scans: ['medical_box'], looks: [] },
}

/** Modelos que solo sirven para dibujar su ícono: quedan en la carpeta temporal. */
export const ICON_MODELS = [
  'icon_metal', 'icon_sulfur_powder', 'icon_charcoal', 'icon_gunpowder', 'icon_shell', 'icon_ammo_762', 'icon_syringe', 'icon_medkit',
] as const

/** Lo que se ve chico adentro de otro objeto no necesita su textura entera. */
const ACCESSORIES = [
  'bench_vice_01', 'handsaw_wood', 'cross_pein_hammer', 'combination_wrench', 'retro_multimeter', 'metal_toolbox', 'oil_tin', 'ammo_box',
  'old_drill_press', 'alarm_clock_01',
]
/** Ataduras, cables y detalles finos. */
const FINE = ['string', 'wire', 'brass', 'copper', 'red', 'burnt', 'hide', 'sack', 'foam']
/** Donde el accesorio es el objeto. */
const STARS: Readonly<Record<string, string>> = { hammer: 'cross_pein_hammer', homemade_bomb: 'oil_tin' }

const textureSize = (name: string): Record<string, number> => Object.fromEntries([
  // La comida mide diez centímetros: con 256 sobra.
  ...Object.keys(MATERIALS).map((material) => [material, FINE.includes(material) || ([...FOOD, ...MEALS, ...HANDFULS] as readonly string[]).includes(name) ? 256 : 512]),
  // Bisagras y tirantes: poca cosa al lado del cajón.
  ...(name === 'small_box' ? [['worn', 256]] : name === 'scrap_crate' ? [['planks', 256]] : []),
  ...ACCESSORIES.filter((id) => STARS[name] !== id).map((id) => [`m_${id}`, 256]),
])

/** Los escaneos de los cajones traen leyendas en inglés: se tapan con madera de las tablas de al lado. */
export const PATCHES: Readonly<Record<string, readonly Patch[]>> = {
  m_wooden_military_crate: [
    { x: 4, y: 690, width: 17, height: 252, fromX: 21 }, { x: 526, y: 718, width: 18, height: 214, fromX: 550 },
    { x: 634, y: 448, width: 28, height: 92, fromX: 546 }, { x: 692, y: 460, width: 34, height: 94, fromX: 572 },
  ],
  // «FIRST AID»: queda la cruz sola.
  m_medical_box: [{ x: 204, y: 668, width: 48, height: 200, fromX: 256 }],
  m_military_crate_m_01: [{ x: 840, y: 806, width: 21, height: 207, fromX: 864 }],
}

interface Job { name: string; limits: readonly number[]; target: string }
let prepared: Promise<void> | undefined
let packing: Promise<void> = Promise.resolve()

/** Primero todo Blender y después empaquetar de a uno: mezclado, Bun 1.5.0 se cae cada tanto («Bus error»). */
async function buildItems(script: string, jobs: readonly Job[]): Promise<void> {
  const raw = ensureDir(rawDir('items'))
  prepared ??= prepareMaterials(MATERIALS, raw)
  await prepared
  await Promise.all([...new Set(jobs.flatMap(({ name }) => RECIPES[name]?.scans ?? []))].map((id) => id in SHARED ? sharedGltf(id) : modelGltf(id)))
  await Promise.all(jobs.map(({ name, limits }) => runBlender(script, [SOURCE_DIR, raw, name, limits.join(',')])))
  packing = packing.then(async () => {
    for (const { name, target } of jobs) {
      await packModel(join(raw, `${name}.glb`), target, { textureSize: textureSize(name), hideFar: true, patches: PATCHES, keepNames: script === 'security.py' })
    }
  })
  await packing
}

/** Los materiales con textura que un objeto declara. */
export const looksOf = (name: string): readonly string[] => RECIPES[name]?.looks ?? []
export const isLook = (material: string): boolean => material in MATERIALS

/** Escaneos y texturas de Poly Haven de un objeto o de un ícono. */
export function itemSources(name: string): string[] {
  const recipe = RECIPES[name] ?? RECIPES[`icon_${name}`]
  if (!recipe) throw new Error(`Falta la receta de ${name}`)
  return [...new Set([...recipe.scans, ...recipe.looks.map((look) => MATERIALS[look]?.source ?? look)])]
}

/** Todo lo de `MODELS` marcado con el script pedido. */
/** `AMON_ASSETS_SOLO=a,b` rehace solo esos. */
const ONLY = process.env['AMON_ASSETS_SOLO']?.split(',')
const buildAll = (script: NonNullable<ModelSpec['script']>): Promise<void> =>
  buildItems(script, Object.entries(MODELS).filter(([path, spec]) => spec.script === script && (!ONLY || ONLY.includes(path.replace(/^.*\/|\.glb$/g, '')))).map(([path, spec]) =>
    ({ name: path.replace(/^.*\/|\.glb$/g, ''), limits: spec.limits, target: join(ASSETS_DIR, path) })))

/** Los de la supervivencia solos. */
/** Lo que se come o se toma, con modelo para la mano. */
export const MEALS = ['raw_meat', 'roast_meat'] as const
export const FOOD = ['can', 'hot_can', 'berries', 'potato', 'roast_potato', 'canteen'] as const
/** Recursos, munición y polvos. */
export const HANDFULS = [
  'wood', 'stone', 'metal_ore', 'sulfur', 'cloth', 'metal', 'sulfur_powder', 'charcoal', 'gunpowder',
  'scrap', 'arrows', 'ammo_9mm', 'shell', 'ammo_762', 'leather', 'animal_fat',
] as const
/** Lo de curarse. */
export const CURES = ['syringe', 'bandage', 'medkit'] as const
export const buildCures = (): Promise<void> => buildItems('arms.py', CURES.map((name) => ({ name, limits: MODELS[`models/weapons/${name}.glb`]?.limits ?? [], target: join(ASSETS_DIR, `models/weapons/${name}.glb`) })))
export const buildHandfuls = (): Promise<void> => buildItems('arms.py', HANDFULS.map((name) => ({ name, limits: MODELS[`models/weapons/${name}.glb`]?.limits ?? [], target: join(ASSETS_DIR, `models/weapons/${name}.glb`) })))
export const buildFood = (): Promise<void> => buildItems('arms.py', [...FOOD, ...MEALS].map((name) => ({ name, limits: MODELS[`models/weapons/${name}.glb`]?.limits ?? [], target: join(ASSETS_DIR, `models/weapons/${name}.glb`) })))
export const buildArms = (): Promise<void> => buildAll('arms.py')
export const buildPlaceables = async (): Promise<void> => { await buildAll('placeables.py'); await buildAll('security.py') }
export const buildEvents = (): Promise<void> => buildAll('events.py')
export const iconModelPath = (name: string): string => join(rawDir('items'), `${name}.packed.glb`)
export const buildIconModels = (): Promise<void> =>
  buildItems('arms.py', ICON_MODELS.map((name) => ({ name, limits: [60000], target: iconModelPath(name) })))

/** Solo algunos: `bun tools/assets/src/items.ts sentry parcel`. */
if (import.meta.main) {
  const wanted = process.argv.slice(2)
  const jobs = Object.entries(MODELS).filter(([path, spec]) => spec.script === 'placeables.py' && wanted.some((name) => path.endsWith(`/${name}.glb`)))
  await buildItems('placeables.py', jobs.map(([path, spec]) => ({ name: path.replace(/^.*\/|\.glb$/g, ''), limits: spec.limits, target: join(ASSETS_DIR, path) })))
}

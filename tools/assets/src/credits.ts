import { RENDERED_ICONS, SHEET_A_NAMES, SHEET_B_NAMES } from './icons.ts'
import { itemSources } from './items.ts'
import { MODELS } from './limits.ts'
import { TERRAIN } from './terrain.ts'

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
const OWN = 'Generado por código en este repo (tools/assets)'

/** Autores según la API de Poly Haven (25/12/2026). */
const AUTHORS: Readonly<Record<string, string>> = {
  boulder_01: 'Rico Cilliers',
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
  bark_brown_02: 'Rob Tuytel',
  rock_boulder_dry: 'Dimitrios Savva, Rico Cilliers',
  fabric_leather_02: 'Rob Tuytel',
  hessian_230: 'colormass, Rico Cilliers',
  rough_linen: 'colormass, Rico Cilliers',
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
  rusty_metal_sheet: 'Amal Kumar',
  green_metal_rust: 'Rob Tuytel',
  rust_coarse_01: 'Dimitrios Savva, Rico Cilliers',
  leafy_grass: 'Charlotte Baglioni',
  withered_grass: 'Charlotte Baglioni',
  dirt: 'Charlotte Baglioni',
  forrest_ground_01: 'Rob Tuytel',
  gravel_floor_02: 'Jenelle van Heerden, Dimitrios Savva',
  damp_sand: 'eye-candy.xyz',
  snow_02: 'Rob Tuytel',
}

const QUATERNIUS = 'https://quaternius.com/packs/universalanimationlibrary.html'

function scanned(pattern: string, ids: readonly string[], changes: string): Credit {
  const authors = new Set(ids.flatMap((id) => {
    const names = AUTHORS[id]
    if (!names) throw new Error(`Falta el autor de ${id}`)
    return names.split(', ')
  }))
  return { pattern, origin: ph(...ids), author: [...authors].join(', '), license: CC0, changes }
}

const REDUCED = 'Reducido a tres niveles, detalle horneado en el mapa de normales, color a paleta fría, WebP y Meshopt'
const VEINS = `${REDUCED}; vetas de mineral agregadas por código`
const CODED = 'Geometría hecha por código en este repo (tools/assets/blender); texturas del origen reducidas y recoloreadas'
const RECOLORED = 'Reducida, recoloreada, oclusión/rugosidad/metal en un mapa, WebP'

const DRAWN = 'Dibujado con el modelo del juego en tools/assets/src/icons-page.ts, 128 px, WebP'

/** Los íconos que se dibujan con un modelo propio llevan los créditos de ese modelo. */
const OLD_ICONS: readonly string[] = ['rock', 'building_plan', 'metal_ore', 'sulfur', 'cloth', 'pistol']

export const CREDITS: readonly Credit[] = [
  ...Object.entries(TERRAIN).map(([name, material]) =>
    scanned(
      `terrain/${name}_*.webp`,
      [material.source],
      'Reducida a 1024, color llevado a paleta fría, oclusión/rugosidad/altura en un mapa, WebP',
    ),
  ),
  scanned('models/trees/*', ['pine_bark'], `${CODED}. Follaje e impostores dibujados por código`),
  scanned('models/rocks/rock_small.glb', ['namaqualand_boulder_05'], REDUCED),
  scanned('models/rocks/rock_medium.glb', ['boulder_01'], REDUCED),
  scanned('models/rocks/rock_large.glb', ['namaqualand_boulder_04'], REDUCED),
  scanned('models/rocks/stone_node.glb', ['namaqualand_boulder_06'], VEINS),
  scanned('models/rocks/metal_node.glb', ['namaqualand_boulder_03'], VEINS),
  scanned('models/rocks/sulfur_node.glb', ['namaqualand_boulder_02'], VEINS),
  scanned('models/weapons/pistol.glb', ['service_pistol'], 'Una sola malla, girada y centrada en la empuñadura, WebP y Meshopt'),
  scanned('models/weapons/hatchet.glb', ['rock_09', 'rough_wood', 'fabric_leather_02'], `${CODED}. Cabeza: escaneo deformado`),
  scanned('models/weapons/rock_tool.glb', ['rock_07'], 'Reducido, escalado a la mano, color a paleta fría'),
  scanned('models/weapons/bow.glb', ['rough_wood', 'fabric_leather_02', 'hessian_230'], CODED),
  scanned('models/weapons/arrow.glb', ['rough_wood', 'fabric_leather_02', 'rock_face_03', 'rough_linen'], CODED),
  ...Object.entries(MODELS).filter(([, spec]) => spec.script).map(([path]) =>
    scanned(path, itemSources(path.replace(/^.*\/|\.glb$/g, '')), 'Armado y unido por código en este repo (tools/assets/blender) con escaneos y texturas del origen, reducidos y recoloreados; tres niveles, WebP y Meshopt' + (path.endsWith('/large_box.glb') ? '; leyendas pintadas tapadas' : ''))),
  scanned('models/props/loot_bag.glb', ['hessian_230'], CODED),
  scanned('models/build/*.glb', ['bark_brown_02', 'hessian_230', 'rough_wood', 'rock_boulder_dry', 'rusty_metal_sheet', 'rust_coarse_01'], 'Geometría hecha por código en este repo (tools/assets/blender/pieces.py); usan las texturas de `models/build/textures`'),
  scanned('models/build/textures/twig_*.webp', ['bark_brown_02'], RECOLORED),
  scanned('models/build/textures/rope_*.webp', ['hessian_230'], RECOLORED),
  scanned('models/build/textures/planks_*.webp', ['rough_wood'], RECOLORED),
  scanned('models/build/textures/stone_*.webp', ['rock_boulder_dry'], RECOLORED),
  scanned('models/build/textures/plate_*.webp', ['rusty_metal_sheet', 'rust_coarse_01'], `${RECOLORED}. Acero y óxido mezclados por código, con remaches dibujados`),
  {
    pattern: 'models/player/player.glb',
    origin: `${QUATERNIUS} · ${ph('rough_linen', 'denim_fabric_03', 'fabric_leather_02', 'knitted_fleece')}`,
    author: 'Quaternius (cuerpo, esqueleto y clips); Rob Tuytel, colormass, Rico Cilliers (telas)',
    license: CC0,
    changes: 'Ropa, mochila y antiparras hechas por código sobre el cuerpo; 8 clips elegidos y renombrados',
  },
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
  scanned('icons/pistol.webp', ['service_pistol'], DRAWN),
  ...RENDERED_ICONS.filter((name) => !OLD_ICONS.includes(name)).map((name) => scanned(`icons/${name}.webp`, itemSources(name === 'rifle' ? 'bolt_rifle' : name), DRAWN)),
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
    'Licencia de Poly Haven: https://polyhaven.com/license (CC0). Universal Animation Library: CC0 según su página y el `License.txt` del paquete.',
    '',
    '| archivo | origen (URL) | autor | licencia | cambios |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n')
}

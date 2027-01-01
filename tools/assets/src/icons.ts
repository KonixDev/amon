/** Íconos de objetos: recorta la lámina y dibuja los que faltan con los modelos del juego. */
import { basename, join } from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { rawDir, runBlender } from './blender.ts'
import { buildClothes } from './clothes.ts'
import { engrave } from './engrave.ts'
import { buildIconModels, iconModelPath } from './items.ts'
import { ASSETS_DIR, TOOL_DIR, ensureDir } from './paths.ts'
import { WORLD_ARMS } from './worldarms-list.ts'

export const ICON_SIZE = 128
export const MAX_ICONS_BYTES = 540 * 1024
/** La lámina, de izquierda a derecha y de arriba abajo. `null`: ese dibujo no se usa. */
export const SHEET_ICONS = [
  'stone_hatchet', 'pickaxe', null, null,
  'arrow', null, null, 'ammo',
  'bandage', 'wood', 'stone', 'scrap',
] as const
/** Segunda lámina: lingote, polvos, munición y curación (se leen mejor a 48 px que el modelo 3D). */
export const SHEET_B_ICONS = [
  'metal', 'sulfur_powder', 'charcoal', 'gunpowder',
  'shell', 'ammo_762', 'syringe', 'medkit',
  null, null, null, null,
] as const
export const SHEET_A_NAMES = SHEET_ICONS.filter((name) => name !== null)
export const SHEET_B_NAMES = SHEET_B_ICONS.filter((name) => name !== null)
export const SHEET_NAMES = [...SHEET_A_NAMES, ...SHEET_B_NAMES] as const
/** Los que las láminas no traen, o donde no coincide con lo que hay en la mano (martillo, pistola y fusil). Ver `icons-page.ts`. `rifle` es `bolt_rifle` y `pickaxe`, `stone_pickaxe`: el cliente ya los pide así. */
export const RENDERED_ICONS = [
  'rock', 'building_plan', 'metal_ore', 'sulfur', 'cloth', 'pistol',
  'hammer', 'metal_hatchet', 'metal_pickaxe', 'torch', 'spear', 'machete', 'crossbow', 'bow', 'pipe_pistol', 'shotgun', 'smg', 'rifle',
  'small_box', 'large_box', 'sleeping_bag', 'tool_cupboard', 'code_lock', 'campfire', 'furnace',
  'workbench_1', 'workbench_2', 'workbench_3', 'lantern', 'homemade_bomb', 'explosive_charge',
  'green_card', 'blue_card', 'red_card', 'fuse', 'assault_rifle', 'iodine', 'signal',
  'double_barrel', 'sten_mk5', 'hunting_rifle', 'sg553',
  'fuel_can', 'parcel',
  // Supervivencia (etapa 3): solo existen en Blood.
  'can', 'hot_can', 'berries', 'potato', 'roast_potato', 'canteen', 'wool_hat', 'straw_hat', 'coat', 'metal_vest', 'pants', 'boots',
] as const

/** Los íconos que se llaman distinto que su modelo. */
const ICON_MODEL: Readonly<Record<string, string>> = {
  rifle: 'bolt_rifle', green_card: 'pickup_green', blue_card: 'pickup_blue', red_card: 'pickup_red', fuse: 'pickup_fuse', signal: 'signal_smoke',
}
export const iconModel = (name: string): string => ICON_MODEL[name] ?? name

/** Los que existen solo en Blood (etapa 3): los dibuja Blender (`blender/animal_icons.py`). */
export const BLOOD_ICONS = ['raw_meat', 'roast_meat', 'leather', 'animal_fat'] as const

const CELL = { width: 400, height: 300, margin: 6 }

/** Deja transparente el fondo gris de la lámina, también el que encierran el arco y su cuerda. `darkSubject` conserva objetos oscuros (carbón, pólvora). */
function cutout(data: Buffer, width: number, height: number, darkSubject = false): Buffer {
  const count = width * height
  const at = (i: number, c: number): number => data[i * 3 + c] ?? 0
  // El fondo tiene un degradé suave: se toma de cada borde y se interpola.
  const edge = (pick: (k: number) => number, length: number, c: number): number => {
    const values = Array.from({ length }, (_, k) => at(pick(k), c)).sort((a, b) => a - b)
    return values[length >> 1] ?? 0
  }
  const borders = [0, 1, 2].map((c) => ({
    top: edge((k) => k, width, c), bottom: edge((k) => (height - 1) * width + k, width, c),
  }))
  /** Cuánto se aparta del fondo. Sin `darkSubject`, la sombra (más oscura y sin color) cuenta como fondo. */
  const away = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const t = Math.floor(i / width) / (height - 1)
    const d = borders.map(({ top, bottom }, c) => at(i, c) - (top + (bottom - top) * t))
    const chroma = Math.max(...d) - Math.min(...d)
    const diff = darkSubject ? Math.max(...d.map(Math.abs)) : Math.max(...d)
    away[i] = Math.max(diff, chroma)
  }
  const LIMIT = darkSubject ? 18 : 15
  const outside = new Uint8Array(count)
  const seen = new Uint8Array(count)
  for (let start = 0; start < count; start++) {
    if (seen[start] || (away[start] ?? 0) >= LIMIT) continue
    const region = [start]
    let border = false
    seen[start] = 1
    for (let n = 0; n < region.length; n++) {
      const i = region[n] ?? 0
      const x = i % width, y = Math.floor(i / width)
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border = true
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= count || seen[j] || (away[j] ?? 0) >= LIMIT) continue
        seen[j] = 1
        region.push(j)
      }
    }
    // Un hueco chico adentro del objeto es una sombra suya, no fondo.
    if (border || region.length > 600) for (const i of region) outside[i] = 1
  }
  const out = Buffer.alloc(count * 4)
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = at(i, c)
    out[i * 4 + 3] = outside[i] ? Math.round(Math.max((away[i] ?? 0) - 7, 0) / (LIMIT - 7) * 200) : 255
  }
  return out
}

/** Encuadre cuadrado y centrado sobre lo que se ve. */
async function save(name: string, rgba: Buffer, width: number, height: number): Promise<void> {
  // Las motas sueltas del fondo no cuentan para el encuadre: hace falta más de un píxel firme por línea.
  const rows = new Uint32Array(height), columns = new Uint32Array(width)
  for (let i = 0; i < width * height; i++) {
    if ((rgba[i * 4 + 3] ?? 0) < 250) continue
    const x = i % width, y = Math.floor(i / width)
    rows[y] = (rows[y] ?? 0) + 1
    columns[x] = (columns[x] ?? 0) + 1
  }
  const span = (line: Uint32Array): [number, number] => [line.findIndex((n) => n > 1), line.findLastIndex((n) => n > 1)]
  const [left, right] = span(columns), [top, bottom] = span(rows)
  const w = right - left + 1, h = bottom - top + 1
  const side = Math.ceil(Math.max(w, h) * 1.04)
  const padX = Math.floor((side - w) / 2), padY = Math.floor((side - h) / 2)
  const square = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .extract({ left, top, width: w, height: h })
    .extend({ left: padX, right: side - w - padX, top: padY, bottom: side - h - padY, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png().toBuffer()
  await sharp(square).resize(ICON_SIZE, ICON_SIZE, { kernel: 'lanczos3' }).sharpen({ sigma: 0.6 })
    .webp({ quality: 84, alphaQuality: 90, effort: 6 })
    .toFile(join(ASSETS_DIR, 'icons', `${name}.webp`))
}

async function fromSheet(file: string, icons: readonly (string | null)[], darkSubject = false): Promise<void> {
  const sheet = join(TOOL_DIR, 'icons', file)
  const margin = darkSubject ? 12 : CELL.margin
  const width = CELL.width - margin * 2, height = CELL.height - margin * 2
  await Promise.all(icons.map(async (name, i) => {
    if (!name) return
    const data = await sharp(sheet)
      .extract({ left: (i % 4) * CELL.width + margin, top: Math.floor(i / 4) * CELL.height + margin, width, height })
      .removeAlpha().raw().toBuffer()
    await save(name, cutout(data, width, height, darkSubject), width, height)
  }))
}

export async function buildSheetB(): Promise<void> {
  ensureDir(join(ASSETS_DIR, 'icons'))
  await fromSheet('sheet_b.webp', SHEET_B_ICONS, true)
}

/** Abre la página de `icons-page.ts` y entrega cada dibujo en PNG. También la usa `review.ts`. */
export async function drawWithPage(names: readonly string[], each: (name: string, png: Buffer) => Promise<void>): Promise<void> {
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, 'icons-page.ts')], target: 'browser' })
  const bundle = built.outputs[0]
  if (!built.success || !bundle) throw new AggregateError(built.logs, 'No se pudo armar la página de los íconos')
  const script = await bundle.text()
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname
      if (path === '/') return new Response('<!doctype html><script type="module" src="/page.js"></script>', { headers: { 'content-type': 'text/html' } })
      if (path === '/page.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } })
      if (path.startsWith('/icon-models/')) return new Response(Bun.file(iconModelPath(basename(path))))
      return new Response(Bun.file(join(ASSETS_DIR, path)))
    },
  })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    page.on('pageerror', (error) => { console.error(error.message) })
    await page.goto(server.url.href)
    await page.waitForFunction(() => window.drawIcon !== undefined, undefined, { timeout: 30_000 })
    for (const name of names) {
      const url = await page.evaluate((icon) => window.drawIcon(icon), name)
      await each(name, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
    }
  } finally {
    await browser.close()
    await server.stop(true)
  }
}

/** El ícono de cada arma se llama como su modelo, menos `rifle`. Su grabado sale del mismo dibujo: así nunca quedan de otro modelo. */
export const ARM_ICONS = RENDERED_ICONS.filter((name) => iconModel(name) in WORLD_ARMS)
/** Los que salen de un modelo propio (CC0) en vez de una obra ajena: el arco y su flecha. */
export const OWN_ARMS = ['bow'] as const

/** Dibuja solo esos, con los modelos que ya están en `assets/`. */
export const drawIcons = (names: readonly (typeof RENDERED_ICONS)[number][]): Promise<void> =>
  drawWithPage(names, async (name, png) => {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    await save(name, data, info.width, info.height)
    if ((ARM_ICONS as readonly string[]).includes(name)) await engrave(png, join(ASSETS_DIR, 'ui/engravings', `${name}.webp`))
  })

async function fromModels(): Promise<void> {
  await Promise.all([buildIconModels(), buildClothes()])
  await drawIcons(RENDERED_ICONS)
}

export async function buildBloodIcons(): Promise<void> {
  ensureDir(join(ASSETS_DIR, 'icons'))
  const raw = ensureDir(rawDir('icons'))
  await runBlender('animal_icons.py', ['-', raw])
  await Promise.all(BLOOD_ICONS.map(async (name) => {
    const { data, info } = await sharp(join(raw, `${name}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    await save(name, data, info.width, info.height)
  }))
}

/** Con `AMON_ICONOS=signal,…` dibuja solo esos, con los modelos que ya están en `assets/`. */
export async function buildIcons(): Promise<void> {
  ensureDir(join(ASSETS_DIR, 'icons'))
  const only = process.env['AMON_ICONOS']?.split(',')
  if (only) return drawIcons(RENDERED_ICONS.filter((name) => only.includes(name)))
  await Promise.all([fromSheet('sheet.webp', SHEET_ICONS), fromSheet('sheet_b.webp', SHEET_B_ICONS, true), fromModels(), buildBloodIcons()])
}

/** Solo algunos de los dibujados: `bun tools/assets/src/icons.ts fuel_can parcel`. */
if (import.meta.main) await drawIcons(RENDERED_ICONS.filter((name) => process.argv.includes(name)))

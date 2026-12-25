import { DEFAULT_WORLD_SIZE, GAME_NAME, WORLD_SIZES } from '@amon/shared/config'
import type { WorldSize } from '@amon/shared/config'
import { SITE_KINDS } from '@amon/shared/worldgen'
import type { SiteKind } from '@amon/shared/worldgen'
import { TEXTOS } from './textos.ts'
import type { MapReply, MapRequest } from './workers/map.worker.ts'

/** `/?seed=…&size=…`: vista cenital de una semilla, para revisar el mundo sin entrar a jugar. */

const PIXELS = 1024
const SITE_COLORS: Record<SiteKind, string> = {
  Lighthouse: '#ffd166', FuelStop: '#ef8354', RailStation: '#c8b6ff',
  MeatPlant: '#ff5d73', Quarry: '#e8e4da', RadarBase: '#5ce1e6',
}
const SPAWN_COLOR = '#9bff8a'

const PAGE = `<main class="map">
  <canvas id="map"></canvas>
  <aside>
    <h1 id="title"></h1>
    <form id="form">
      <label><span id="seed-label"></span><input id="seed" inputmode="numeric" autocomplete="off" /></label>
      <label><span id="size-label"></span><select id="size"></select></label>
      <button type="submit" id="draw"></button>
      <button type="button" id="random"></button>
    </form>
    <p id="status" role="status"></p>
    <ul id="legend"></ul>
  </aside>
</main>`
// Es una constante nuestra: acá no entra texto de nadie.
document.body.innerHTML = PAGE

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id)
  if (!(found instanceof type)) throw new Error(`falta #${id}`)
  return found
}

const canvas = element('map', HTMLCanvasElement)
const seedInput = element('seed', HTMLInputElement)
const sizeSelect = element('size', HTMLSelectElement)
const status = element('status', HTMLParagraphElement)

document.title = GAME_NAME
element('title', HTMLHeadingElement).textContent = GAME_NAME
element('seed-label', HTMLSpanElement).textContent = TEXTOS.seed
element('size-label', HTMLSpanElement).textContent = TEXTOS.size
element('draw', HTMLButtonElement).textContent = TEXTOS.draw
element('random', HTMLButtonElement).textContent = TEXTOS.random
for (const size of WORLD_SIZES) sizeSelect.add(new Option(TEXTOS.km(size), String(size)))

const legend = element('legend', HTMLUListElement)
const addLegend = (text: string, color: string): void => {
  const item = document.createElement('li')
  item.textContent = text
  item.style.setProperty('--dot', color)
  legend.append(item)
}
for (const kind of SITE_KINDS) addLegend(TEXTOS.sites[kind], SITE_COLORS[kind])
addLegend(TEXTOS.spawn, SPAWN_COLOR)

const parseSeed = (text: string): number | null => {
  const seed = Number(text)
  return /^\d{1,10}$/.test(text) && seed <= 0xffffffff ? seed : null
}
const parseSize = (value: number): WorldSize => WORLD_SIZES.find((s) => s === value) ?? DEFAULT_WORLD_SIZE

let worker: Worker | null = null

function draw(): void {
  const seed = parseSeed(seedInput.value.trim())
  if (seed === null) {
    status.textContent = TEXTOS.badSeed
    return
  }
  const size = parseSize(Number(sizeSelect.value))
  document.body.dataset['ready'] = 'no'
  status.textContent = TEXTOS.drawing
  worker?.terminate()
  worker = new Worker(new URL('./workers/map.worker.ts', import.meta.url), { type: 'module' })
  worker.onerror = () => { status.textContent = TEXTOS.failed }
  worker.onmessage = (event: MessageEvent<MapReply>) => {
    paint(event.data, size)
    status.textContent = TEXTOS.ready(event.data.worldMs, event.data.land)
    document.body.dataset['ready'] = 'yes'
  }
  const request: MapRequest = { params: { seed, size }, pixels: PIXELS }
  worker.postMessage(request)
}

function paint(map: MapReply, size: number): void {
  canvas.width = map.pixels
  canvas.height = map.pixels
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.putImageData(new ImageData(map.image, map.pixels, map.pixels), 0, 0)
  const px = (v: number): number => ((v + size / 2) / size) * map.pixels
  const lines = (seg: Float32Array, color: string, width: (halfWidth: number) => number): void => {
    ctx.strokeStyle = color
    ctx.lineCap = 'round'
    for (let o = 0; o < seg.length; o += 8) {
      ctx.lineWidth = width(seg[o + 3]!)
      ctx.beginPath()
      ctx.moveTo(px(seg[o]!), px(seg[o + 1]!))
      ctx.lineTo(px(seg[o + 4]!), px(seg[o + 5]!))
      ctx.stroke()
    }
  }
  lines(map.rivers, '#487686', (w) => Math.max((w * 2 * map.pixels) / size, 1))
  lines(map.roads, '#d8cdb4', () => 1.4)
  const dot = (x: number, z: number, r: number, color: string): void => {
    ctx.beginPath()
    ctx.arc(px(x), px(z), r, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#10181a'
    ctx.stroke()
  }
  for (const s of map.spawns) dot(s.x, s.z, 3, SPAWN_COLOR)
  for (const s of map.sites) dot(s.x, s.z, Math.max((s.radius * map.pixels) / size, 6), SITE_COLORS[s.kind])
}

element('form', HTMLFormElement).addEventListener('submit', (event) => {
  event.preventDefault()
  draw()
})
element('random', HTMLButtonElement).addEventListener('click', () => {
  seedInput.value = String(crypto.getRandomValues(new Uint32Array(1))[0])
  draw()
})

async function serverMap(): Promise<{ seed: number; size: number }> {
  try {
    const info: unknown = await (await fetch('/info')).json()
    if (typeof info === 'object' && info !== null && 'seed' in info && 'size' in info) {
      return { seed: Number(info.seed), size: Number(info.size) }
    }
  } catch {
    // Sin servidor (por ejemplo con `vite dev`): semilla de muestra.
  }
  return { seed: 1, size: DEFAULT_WORLD_SIZE }
}

const query = new URLSearchParams(location.search)
if (query.has('volar')) {
  // Vuelo libre por el mundo, sin servidor. Se carga aparte para que el mapa siga liviano.
  const { startFly } = await import('./render/world/fly.ts')
  await startFly(query)
} else {
  const defaults = await serverMap()
  seedInput.value = query.get('seed') ?? String(defaults.seed)
  sizeSelect.value = String(parseSize(Number(query.get('size') ?? defaults.size)))
  draw()
}

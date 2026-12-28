/** Arma la página, levanta `client.wasm` y le pasa lo que hace la persona. No decide nada del juego. */
import { DomView } from './dom.ts'
import { createGl } from './gl.ts'
import type { GlImage } from './gl.ts'
import { Blobs, commonHost, download, pageHost } from './host.ts'
import { Module, importsFor } from './modulo.ts'
import type { Page } from './host.ts'
import type { Import } from './modulo.ts'
import { exposeForTests } from './pruebas.ts'
import { Pace } from './ritmo.ts'
import { Audio } from './sonido.ts'
import { Party, joinRoom, stayAwake } from './salas.ts'
import { TEXTOS } from './textos.ts'

const query = new URLSearchParams(location.search)

/** El juego ya no puede dibujar nada: lo dice la página. */
let told = false
function tell(title: string, help: string, detail: string): void {
  if (told) return
  told = true
  if (document.pointerLockElement) document.exitPointerLock()
  const add = (parent: HTMLElement, tag: 'div' | 'h2' | 'p' | 'small' | 'button', text: string): HTMLElement => {
    const made = document.createElement(tag)
    made.textContent = text
    parent.append(made)
    return made
  }
  const box = add(document.body, 'div', '')
  box.className = 'death'
  box.setAttribute('role', 'alertdialog')
  add(box, 'h2', title)
  add(box, 'p', help)
  add(box, 'small', detail)
  add(box, 'button', TEXTOS.reload).addEventListener('click', () => { location.reload() })
}
const crashed = (detail: string): void => { tell(TEXTOS.crashed, TEXTOS.crashedHelp, detail) }

async function compile(name: string): Promise<WebAssembly.Module> {
  const response = await fetch(new URL(name, document.baseURI))
  if (!response.ok) throw new Error(`${name}: ${response.status}`)
  // Sin `compileStreaming`: pide un tipo de archivo que no todo servidor manda.
  return WebAssembly.compile(await response.arrayBuffer())
}

/** Jugando, todas las teclas son del juego (cada uno elige las suyas) salvo estas. */
const BROWSER_KEYS = /^(?:F\d+|Escape|Meta(?:Left|Right))$/

function listen(module: Module, canvas: HTMLCanvasElement, dom: DomView, audio: Audio): void {
  const encoder = new TextEncoder()
  const locked = (): boolean => document.pointerLockElement === canvas
  const size = (): [number, number, number] => [innerWidth, innerHeight, devicePixelRatio]
  for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => { audio.unlock() }, { capture: true })

  window.addEventListener('keydown', (e) => {
    const field = e.target instanceof HTMLElement && e.target.closest('input, textarea') !== null
    // Lo que se escribe en un campo es texto, no una orden; Escape cierra igual.
    if (field && e.code !== 'Escape') return
    if (e.code === 'Tab' ? dom.keys !== 0 : dom.keys === 2 && !BROWSER_KEYS.test(e.code)) e.preventDefault()
    module.send('amon_key', encoder.encode(e.code), 1, e.repeat ? 1 : 0)
  })
  window.addEventListener('keyup', (e) => { module.send('amon_key', encoder.encode(e.code), 0, 0) })
  canvas.addEventListener('mousedown', (e) => { module.send('amon_pointer_button', e.button, 1) })
  window.addEventListener('mouseup', (e) => { module.send('amon_pointer_button', e.button, 0) })
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault() })
  document.addEventListener('mousemove', (e) => { if (locked()) module.send('amon_pointer_move', e.movementX, e.movementY) })
  window.addEventListener('wheel', (e) => { if (locked()) module.send('amon_wheel', e.deltaY) }, { passive: true })
  document.addEventListener('pointerlockchange', () => { module.send('amon_lock_changed', locked() ? 1 : 0) })
  window.addEventListener('blur', () => { module.send('amon_blur') })
  document.addEventListener('visibilitychange', () => { if (document.hidden) module.send('amon_blur') })
  window.addEventListener('resize', () => { module.send('amon_resize', ...size()) })
}

async function start(): Promise<void> {
  const root = document.getElementById('app')
  if (!root) throw new Error('falta #app')
  const world = document.createElement('div')
  world.className = 'world-box'
  const canvas = document.createElement('canvas')
  canvas.className = 'world'
  world.append(canvas)
  document.body.prepend(world)

  const worker = compile('worker.wasm')
  // Quien lo usa ya avisa; sin esto, si falla antes, el navegador lo cuenta como un error suelto.
  worker.catch(() => {})
  const compiled = await compile('client.wasm')

  let module: Module | null = null
  const current = (): Module => {
    if (!module) throw new Error('el módulo todavía no está')
    return module
  }
  const blobs = new Blobs()
  const images = new Map<number, GlImage>()
  const audio = new Audio(download)
  const dom = new DomView(root, (handler, kind, value, x, y) => { module?.send('amon_ui_event', handler, kind, value, x, y) })
  const pace = new Pace(() => canvas.getContext('webgl2'))
  let gl: Record<string, Import> = {}
  let hasGl = true
  try {
    gl = createGl(canvas, () => current().memory, images, blobs)
  } catch (error) {
    // La entrada se ve igual y el juego dice por qué no se puede jugar.
    console.error(error)
    hasGl = false
  }
  // PRUEBA C-1413: `?sala=<código>` entra a esa sala; con `&anfitrion=<semilla>` además la arma acá.
  const room = query.get('sala')
  const signal = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/signal/${room}`
  let party: Party | null = null
  if (room !== null && query.has('anfitrion')) {
    party = new Party(await compile('hosting.wasm'), { seed: Number(query.get('anfitrion')), size: Number(query.get('metros') ?? 2048), players: 20 }, crashed)
    party.publish(signal)
    const awake = query.has('despierta') ? stayAwake() : null
    window.addEventListener('pointerdown', () => { void awake?.resume() })
    Object.assign(window, { __party: party, __awake: awake })
  }
  const rooms: Page['rooms'] = () => room === null ? null : (events) => party ? party.join(events) : joinRoom(signal, events)
  const host = pageHost(current, blobs, { canvas, dom, audio, images, pace, worker, hasGl, failed: crashed, rooms })
  const absent = new Set<string>()
  const imports = importsFor(compiled, { ...commonHost(current, blobs), ...host, ...gl }, (name) => {
    if (!absent.has(name) && (hasGl || !name.startsWith('gl_'))) console.error(`[puente] falta ${name}`)
    absent.add(name)
  })
  const app = new Module(await WebAssembly.instantiate(compiled, imports), crashed)
  module = app

  // En el programa instalado la página no viene de un servidor.
  const web = location.protocol.startsWith('http')
  const served = web ? `${location.hostname}:${location.port || (location.protocol === 'https:' ? '443' : '80')}` : ''
  const encoder = new TextEncoder()
  app.start('amon_init', encoder.encode(location.search), encoder.encode(served), innerWidth, innerHeight, devicePixelRatio)
  listen(app, canvas, dom, audio)
  exposeForTests(app, query.get('prueba') === '1')
  pace.start((now) => {
    app.send('amon_frame', now)
    return app.alive
  })
}

start().catch((error: unknown) => {
  console.error(error)
  tell(TEXTOS.unavailable, TEXTOS.unavailableHelp, error instanceof Error ? error.message : String(error))
})

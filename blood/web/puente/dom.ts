/**
 * Pone en la página el árbol que arma `ui/dom.blood`, tocando solo lo que cambió. El formato y los tipos de evento están
 * explicados ahí. Listas cerradas: lo que no está acá no se crea, y el texto va siempre como texto.
 */

export const TAGS = [
  'div', 'span', 'p', 'i', 'b', 'img', 'button', 'em', 'li', 'td', 'tr', 'small', 'strong', 'kbd', 'h1', 'h2', 'h3',
  'section', 'header', 'nav', 'main', 'form', 'label', 'input', 'select', 'option', 'ul', 'ol', 'table', 'tbody',
  'dl', 'dt', 'dd', 'a', 'u', 's', 'hr', 'br',
] as const
export const ATTRS = [
  'class', 'title', 'src', 'alt', 'draggable', 'type', 'aria-pressed', 'disabled', 'data-slot', 'data-box', 'role',
  'aria-label', 'aria-labelledby', 'aria-hidden', 'id', 'name', 'placeholder', 'maxlength', 'inputmode', 'autocomplete',
  'spellcheck', 'autofocus', 'value', 'min', 'max', 'step', 'data-wear', 'readonly',
] as const
export const STYLES = ['transform', 'left', 'top', 'opacity', 'animation-duration', '--v', 'width', 'height', '--x', '--y', '--draw', '--gap', '--fatigue'] as const
const VERSION = 1

export const On = {
  Click: 1, Input: 2, Change: 3, Submit: 4, Enter: 5, Back: 6, Press: 7, Grab: 8, Move: 9, Release: 10, Cancel: 11, Wheel: 12, Hover: 13,
} as const
const NO_SPOT = 0xffffffff

/** Qué teclas son del juego: 0 = ninguna, 1 = solo Tab (hay un panel), 2 = todas. */
export type Keys = 0 | 1 | 2
export type Send = (handler: number, kind: number, value: Uint8Array, x: number, y: number) => void

interface TextNode { is: 'text'; tag: -1; key: 0; node: Text; at: number; size: number; text: string }
interface ElementNode {
  is: 'element'
  tag: number
  key: number
  node: HTMLElement
  /** Dónde empieza dentro del padre, y cuánto ocupa, en el árbol que se aplicó. */
  at: number
  size: number
  attrs: Map<number, string>
  styles: Map<number, string>
  handlers: Map<number, number>
  spot: number | null
  zone: boolean
  value: { rev: number; text: string } | null
  focus: number | null
  picture: number | null
  children: DomNode[]
}
type DomNode = TextNode | ElementNode

type Field = HTMLInputElement | HTMLSelectElement
const isField = (node: EventTarget | null): node is Field => node instanceof HTMLInputElement || node instanceof HTMLSelectElement

/** Solo archivos propios, por ruta relativa. */
const OWN_FILE = /^[\w-]+(?:\/[\w-]+)*\.\w+$/

const NOTHING = new Uint8Array(0)

export class DomView {
  keys: Keys = 0
  private bytes = NOTHING
  private view = new DataView(NOTHING.buffer)
  private old = NOTHING
  private children: DomNode[] = []
  private readonly known = new WeakMap<Element, ElementNode>()
  private readonly pictures = new Map<number, HTMLCanvasElement>()
  private readonly decoder = new TextDecoder()
  private readonly encoder = new TextEncoder()
  /** Elementos que piden el foco en esta pasada: se les da cuando ya está todo en su lugar. */
  private wantsFocus: HTMLElement | null = null
  /** Lo apretado: hasta que suelten, el puntero le pertenece. */
  private pressed: { handler: number; grab: boolean } | null = null
  /** Último lugar avisado por `On.Hover`: solo se manda cuando cambia. */
  private hover: { handler: number; spot: number } | null = null

  constructor(private readonly root: HTMLElement, private readonly send: Send) { this.listen() }

  /** `tree` se copia. */
  apply(tree: Uint8Array): void {
    this.old = this.bytes
    this.bytes = tree.slice()
    this.view = new DataView(this.bytes.buffer)
    if (this.bytes[0] !== VERSION) throw new Error('árbol de interfaz de otra versión')
    this.keys = this.bytes[1] === 0 ? 0 : this.bytes[1] === 1 ? 1 : 2
    this.children = this.patchChildren(this.root, this.children, 2, this.bytes.length, 0, 0)
    this.old = NOTHING
    if (this.hover && !this.hasHandler(this.children, On.Hover, this.hover.handler)) this.hover = null
    const { wantsFocus } = this
    this.wantsFocus = null
    wantsFocus?.focus()
  }

  private text(at: number): string {
    const size = this.view.getUint32(at, true)
    return this.decoder.decode(this.bytes.subarray(at + 4, at + 4 + size))
  }

  /** ¿Son los mismos bytes que en el árbol anterior? */
  private same(at: number, before: number, size: number): boolean {
    const { bytes, old } = this
    for (let i = 0; i < size; i++) if (bytes[at + i] !== old[before + i]) return false
    return true
  }

  /** Los nodos de `at` a `end`. `start` y `before` = dónde empieza el padre en este árbol y en el anterior. */
  private patchChildren(parent: HTMLElement, old: DomNode[], at: number, end: number, start: number, before: number): DomNode[] {
    const next: DomNode[] = []
    const used = new Set<DomNode>()
    let first = 0
    while (at < end) {
      const isText = this.bytes[at] === 2
      if (!isText && this.bytes[at] !== 1) throw new Error('árbol de interfaz roto')
      const size = isText ? 5 + this.view.getUint32(at + 1, true) : this.view.getUint32(at + 1, true)
      const tag = isText ? -1 : this.bytes[at + 5]!
      const key = isText ? 0 : this.view.getUint32(at + 6, true)
      while (first < old.length && used.has(old[first]!)) first++
      let found: DomNode | null = null
      for (let i = first; i < old.length; i++) {
        const candidate = old[i]!
        if (candidate.tag === tag && candidate.key === key && !used.has(candidate)) {
          found = candidate
          break
        }
      }
      if (found) used.add(found)
      next.push(this.patch(found, tag, key, at, size, start, before))
      at += size
    }
    for (const gone of old) if (!used.has(gone)) gone.node.remove()
    let place = parent.firstChild
    for (const { node } of next) {
      if (node === place) place = place.nextSibling
      else parent.insertBefore(node, place)
    }
    return next
  }

  private patch(old: DomNode | null, tag: number, key: number, at: number, size: number, start: number, before: number): DomNode {
    const place = at - start
    if (old && old.size === size && this.same(at, before + old.at, size)) {
      old.at = place
      return old
    }
    if (tag === -1) {
      const text = this.text(at + 1)
      if (old?.is === 'text') {
        if (old.text !== text) old.node.data = text
        return { ...old, at: place, size, text }
      }
      return { is: 'text', tag: -1, key: 0, node: document.createTextNode(text), at: place, size, text }
    }
    const name = TAGS[tag]
    if (name === undefined) throw new Error(`etiqueta ${tag} fuera de la lista`)
    const was = old?.is === 'element' ? old : null
    const node = was?.node ?? document.createElement(name)
    const element: ElementNode = {
      is: 'element', tag, key, node, at: place, size, attrs: new Map(), styles: new Map(), handlers: new Map(), spot: null, zone: false,
      value: null, focus: null, picture: null, children: [],
    }
    this.known.set(node, element)
    const end = at + size
    let cursor = at + 10
    // Lo propio del elemento va antes o después de lo que tiene adentro: los hijos se juntan salteando lo demás.
    const inside: [number, number][] = []
    while (cursor < end) {
      const op = this.bytes[cursor]!
      if (op === 1 || op === 2) {
        const length = op === 1 ? this.view.getUint32(cursor + 1, true) : 5 + this.view.getUint32(cursor + 1, true)
        const last = inside.at(-1)
        if (last && last[1] === cursor) last[1] = cursor + length
        else inside.push([cursor, cursor + length])
        cursor += length
      } else cursor = this.readOwn(element, op, cursor)
    }
    if (inside.length > 1) throw new Error('árbol de interfaz roto: hijos separados')
    this.write(element, was)
    const [from, to] = inside[0] ?? [end, end]
    element.children = this.patchChildren(node, was?.children ?? [], from, to, at, was ? before + was.at : 0)
    this.writeField(element, was)
    // Quien muestra una lámina no tiene hijos: adentro va solo ella.
    if (element.picture !== null && element.picture !== was?.picture) node.replaceChildren(this.picture(element.picture))
    return element
  }

  /** La lámina de ese número, siempre la misma; la primera vez, vacía. */
  picture(id: number): HTMLCanvasElement {
    let found = this.pictures.get(id)
    if (!found) this.pictures.set(id, found = document.createElement('canvas'))
    return found
  }

  /** Lee algo propio del elemento; devuelve dónde sigue. */
  private readOwn(element: ElementNode, op: number, at: number): number {
    switch (op) {
      case 3: case 4: {
        const text = this.text(at + 2);
        (op === 3 ? element.attrs : element.styles).set(this.bytes[at + 1]!, text)
        return at + 6 + this.view.getUint32(at + 2, true)
      }
      case 5: element.handlers.set(this.bytes[at + 1]!, this.view.getUint32(at + 2, true)); return at + 6
      case 6: element.spot = this.view.getUint32(at + 1, true); return at + 5
      case 7: element.zone = true; return at + 1
      case 8:
        element.value = { rev: this.view.getUint32(at + 1, true), text: this.text(at + 5) }
        return at + 9 + this.view.getUint32(at + 5, true)
      case 9: element.focus = this.view.getUint32(at + 1, true); return at + 5
      case 10: element.picture = this.view.getUint32(at + 1, true); return at + 5
      default: throw new Error(`árbol de interfaz roto: ${op}`)
    }
  }

  private write({ node, attrs, styles }: ElementNode, was: ElementNode | null): void {
    for (const [id, text] of attrs) {
      if (was?.attrs.get(id) === text) continue
      const name = ATTRS[id]
      if (name === undefined || (name === 'src' && !OWN_FILE.test(text))) throw new Error(`atributo ${name ?? id} no permitido`)
      node.setAttribute(name, text)
    }
    for (const [id, text] of styles) {
      if (was?.styles.get(id) === text) continue
      const name = STYLES[id]
      if (name === undefined) throw new Error(`estilo ${id} fuera de la lista`)
      node.style.setProperty(name, text)
    }
    if (!was) return
    for (const id of was.attrs.keys()) if (!attrs.has(id)) node.removeAttribute(ATTRS[id]!)
    for (const id of was.styles.keys()) if (!styles.has(id)) node.style.removeProperty(STYLES[id]!)
  }

  /** Después de los hijos: una lista no puede elegir una opción que todavía no tiene. */
  private writeField({ node, value, focus }: ElementNode, was: ElementNode | null): void {
    if (value && isField(node)) {
      const changed = was?.value?.rev !== value.rev || was.value.text !== value.text
      // Si ya dice eso no se toca: escribirlo mueve el cursor.
      if (changed && node.value !== value.text) node.value = value.text
    }
    if (focus !== null && was?.focus !== focus) this.wantsFocus = node
  }

  // ——— Eventos: uno por tipo en la raíz ———

  /** El más cercano hacia arriba que espera ese evento. Un botón deshabilitado no deja pasar nada. */
  private handler(target: EventTarget | null, kind: number): number | null {
    for (let e = target instanceof Element ? target : null; e && e !== this.root; e = e.parentElement) {
      if (e instanceof HTMLButtonElement && e.disabled) return null
      const found = this.known.get(e)?.handlers.get(kind)
      if (found !== undefined) return found
    }
    return null
  }

  private listen(): void {
    const { root } = this
    root.addEventListener('click', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.readOnly) e.target.select()
      const handler = this.handler(e.target, On.Click)
      if (handler !== null) this.send(handler, On.Click, NOTHING, e.clientX, e.clientY)
    })
    const typed = (kind: number) => (e: Event): void => {
      const handler = this.handler(e.target, kind)
      if (handler !== null && isField(e.target)) this.send(handler, kind, this.encoder.encode(e.target.value), 0, 0)
    }
    root.addEventListener('input', typed(On.Input))
    root.addEventListener('change', typed(On.Change))
    root.addEventListener('submit', (e) => {
      e.preventDefault()
      const handler = this.handler(e.target, On.Submit)
      if (handler !== null) this.send(handler, On.Submit, NOTHING, 0, 0)
    })
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return
      const handler = this.handler(e.target, On.Enter)
      if (handler === null) return
      e.preventDefault()
      e.stopPropagation()
      this.send(handler, On.Enter, NOTHING, 0, 0)
    })
    root.addEventListener('wheel', (e) => {
      const handler = this.handler(e.target, On.Wheel)
      if (handler === null) return
      // Si no, pellizcar en un trackpad agranda la página entera.
      e.preventDefault()
      const value = new Uint8Array(4)
      // En píxeles, aunque el navegador cuente en renglones o en páginas.
      new DataView(value.buffer).setInt32(0, Math.round(e.deltaY * (e.deltaMode === 0 ? 1 : e.deltaMode === 1 ? 40 : 800)), true)
      this.send(handler, On.Wheel, value, e.clientX, e.clientY)
    }, { passive: false })
    root.addEventListener('contextmenu', (e) => { if (this.handler(e.target, On.Grab) !== null) e.preventDefault() })
    root.addEventListener('pointerdown', (e) => { this.down(e) })
    root.addEventListener('pointermove', (e) => { this.trackHover(e) })
    root.addEventListener('pointerleave', (e) => { this.leaveHover(e.clientX, e.clientY) })
    root.addEventListener('pointerout', (e) => {
      if (!this.pressed || this.pressed.grab) return
      const { handler } = this.pressed
      const into = e.relatedTarget
      if (this.handler(e.target, On.Press) === handler && this.handler(into, On.Press) !== handler) this.up(On.Cancel, e)
    })
    // En la ventana: se suelta en cualquier lado. Vale desde el momento de apretar, sin esperar a ningún cuadro.
    window.addEventListener('pointermove', (e) => {
      if (!this.pressed?.grab) return
      // Soltaron afuera de la ventana y nadie avisó.
      if (e.buttons === 0) this.up(On.Cancel, e)
      else this.send(this.pressed.handler, On.Move, this.below(e), e.clientX, e.clientY)
    })
    window.addEventListener('pointerup', (e) => { this.up(On.Release, e) })
    window.addEventListener('pointercancel', (e) => { this.up(On.Cancel, e) })
  }

  private down(e: PointerEvent): void {
    const back = e.target instanceof Element ? this.known.get(e.target)?.handlers.get(On.Back) : undefined
    if (back !== undefined) this.send(back, On.Back, NOTHING, e.clientX, e.clientY)
    const value = Uint8Array.of(e.button, e.shiftKey ? 1 : 0)
    const grab = this.handler(e.target, On.Grab)
    const handler = grab ?? this.handler(e.target, On.Press)
    if (handler === null) return
    if (grab !== null) e.preventDefault()
    this.pressed = { handler, grab: grab !== null }
    this.send(handler, grab !== null ? On.Grab : On.Press, value, e.clientX, e.clientY)
  }

  private up(kind: number, e: PointerEvent): void {
    const { pressed } = this
    if (!pressed) return
    this.pressed = null
    this.send(pressed.handler, kind, pressed.grab && kind === On.Release ? this.below(e) : NOTHING, e.clientX, e.clientY)
  }

  private hasHandler(nodes: readonly DomNode[], kind: number, handler: number): boolean {
    for (const n of nodes) {
      if (n.is === 'text') continue
      if (n.handlers.get(kind) === handler || this.hasHandler(n.children, kind, handler)) return true
    }
    return false
  }

  private sendHover(handler: number, spot: number, x: number, y: number): void {
    const out = new Uint8Array(4)
    new DataView(out.buffer).setUint32(0, spot, true)
    this.send(handler, On.Hover, out, x, y)
  }

  private trackHover(e: PointerEvent): void {
    let spot = NO_SPOT
    let handler: number | null = null
    for (let node = e.target instanceof Element ? e.target : null; node && node !== this.root; node = node.parentElement) {
      const info = this.known.get(node)
      if (spot === NO_SPOT && info?.spot !== null && info?.spot !== undefined) spot = info.spot
      if (handler === null) {
        const found = info?.handlers.get(On.Hover)
        if (found !== undefined) handler = found
      }
      if (spot !== NO_SPOT && handler !== null) break
    }
    const prev = this.hover
    if (handler === null) {
      if (prev) {
        this.hover = null
        if (prev.spot !== NO_SPOT) this.sendHover(prev.handler, NO_SPOT, e.clientX, e.clientY)
      }
      return
    }
    if (prev && prev.handler === handler && prev.spot === spot) return
    if (prev && prev.handler !== handler && prev.spot !== NO_SPOT) this.sendHover(prev.handler, NO_SPOT, e.clientX, e.clientY)
    this.hover = { handler, spot }
    if (prev === null && spot === NO_SPOT) return
    if (prev && prev.handler !== handler && spot === NO_SPOT) return
    this.sendHover(handler, spot, e.clientX, e.clientY)
  }

  private leaveHover(x: number, y: number): void {
    const prev = this.hover
    if (!prev) return
    this.hover = null
    if (prev.spot !== NO_SPOT) this.sendHover(prev.handler, NO_SPOT, x, y)
  }

  /** Qué lugar hay bajo el puntero (u32) y si está afuera de todas las zonas (u8). */
  private below({ clientX: x, clientY: y }: PointerEvent): Uint8Array {
    let spot = NO_SPOT
    for (let e = document.elementFromPoint(x, y); e && e !== this.root; e = e.parentElement) {
      const found = this.known.get(e)?.spot
      if (found !== null && found !== undefined) {
        spot = found
        break
      }
    }
    const out = new Uint8Array(5)
    new DataView(out.buffer).setUint32(0, spot, true)
    out[4] = this.isOutside(x, y) ? 1 : 0
    return out
  }

  /** El hueco entre dos zonas, y esa misma distancia alrededor, todavía es adentro. Sin zonas no hay afuera. */
  private isOutside(x: number, y: number): boolean {
    let zones = 0
    const visit = (nodes: readonly DomNode[]): boolean => nodes.every((n) => {
      if (n.is === 'text') return true
      if (!n.zone) return visit(n.children)
      zones++
      const parent = n.node.parentElement
      const gap = parent ? Number.parseFloat(getComputedStyle(parent).columnGap) || 0 : 0
      const r = n.node.getBoundingClientRect()
      return x < r.left - gap || x > r.right + gap || y < r.top - gap || y > r.bottom + gap
    })
    return visit(this.children) && zones > 0
  }
}

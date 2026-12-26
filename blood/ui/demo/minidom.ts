/** Un DOM mínimo en memoria, lo justo para que Preact y `dom.ts` pongan sus elementos y compararlos sin navegador. */
type Listener = (event: FakeEvent) => void
export interface FakeEvent {
  type: string; target: FakeElement; currentTarget: FakeNode; clientX: number; clientY: number; button: number; buttons: number; shiftKey: boolean
  key: string; isComposing: boolean; relatedTarget: null; deltaY: number; deltaMode: number; preventDefault(): void; stopPropagation(): void
}

const HANDLERS = ['click', 'input', 'change', 'submit', 'keydown', 'pointerdown', 'pointerup', 'pointerleave', 'pointercancel', 'contextmenu']

export class FakeNode {
  parentNode: FakeNode | null = null
  childNodes: FakeNode[] = []
  readonly listeners = new Map<string, Set<Listener>>()
  constructor(readonly nodeType: number, readonly localName: string) {
    for (const name of HANDLERS) Object.defineProperty(this, `on${name}`, { value: null, writable: true, enumerable: false })
  }
  get parentElement(): FakeNode | null { return this.parentNode }
  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null }
  get nextSibling(): FakeNode | null { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null }
  appendChild(child: FakeNode): FakeNode { return this.insertBefore(child, null) }
  insertBefore(child: FakeNode, before: FakeNode | null): FakeNode {
    child.remove()
    child.parentNode = this
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child)
    return child
  }
  removeChild(child: FakeNode): FakeNode {
    child.remove()
    return child
  }
  replaceChildren(...children: FakeNode[]): void {
    for (const old of [...this.childNodes]) old.remove()
    for (const child of children) this.appendChild(child)
  }
  remove(): void {
    if (this.parentNode) this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1)
    this.parentNode = null
  }
  addEventListener(type: string, listener: Listener): void { this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener)) }
  removeEventListener(type: string, listener: Listener): void { this.listeners.get(type)?.delete(listener) }
}

export class FakeText extends FakeNode {
  constructor(public data: string) { super(3, '#text') }
}

export class FakeElement extends FakeNode {
  readonly attributes = new Map<string, string>()
  readonly style: Record<string, unknown> = {
    setProperty: (name: string, value: string) => { this.style[name] = value },
    removeProperty: (name: string) => { delete this.style[name] },
  }
  focused = 0
  constructor(name: string) { super(1, name) }
  setAttribute(name: string, value: unknown): void { this.attributes.set(name.toLowerCase(), String(value)) }
  removeAttribute(name: string): void { this.attributes.delete(name.toLowerCase()) }
  // Estos dos se escriben como propiedad: `false` no es lo mismo que no ponerlos.
  get draggable(): unknown { return this.attributes.get('draggable') }
  set draggable(on: unknown) { this.setAttribute('draggable', on) }
  get spellcheck(): unknown { return this.attributes.get('spellcheck') }
  set spellcheck(on: unknown) { this.setAttribute('spellcheck', on) }
  focus(): void { this.focused++ }
}
export class FakeField extends FakeElement { value = '' }
export class FakeSelect extends FakeElement { value = '' }
export class FakeButton extends FakeElement {
  get disabled(): boolean { return this.attributes.has('disabled') }
  set disabled(on: boolean) {
    if (on) this.setAttribute('disabled', '')
    else this.removeAttribute('disabled')
  }
}

export function installFakeDom(): void {
  const make = (name: string): FakeElement => {
    if (name === 'input') return new FakeField(name)
    if (name === 'select') return new FakeSelect(name)
    return name === 'button' ? new FakeButton(name) : new FakeElement(name)
  }
  const nothing = { addEventListener: () => {}, removeEventListener: () => {} }
  Object.assign(globalThis, {
    document: {
      ...nothing, createElement: make, createElementNS: (_: string, name: string) => make(name), createTextNode: (text: string) => new FakeText(String(text)),
      baseURI: 'http://localhost/', pointerLockElement: null,
    },
    window: { ...nothing, localStorage: null },
    Element: FakeElement, HTMLElement: FakeElement, HTMLInputElement: FakeField, HTMLSelectElement: FakeSelect, HTMLButtonElement: FakeButton,
    // Preact lo usa para los efectos.
    requestAnimationFrame: (run: () => void) => setTimeout(run, 0), cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => { clearTimeout(id) },
  })
}

/** Sube desde `target` como en el navegador. */
export function dispatch(target: FakeElement, type: string): void {
  let stopped = false
  const event: FakeEvent = {
    type, target, currentTarget: target, clientX: 0, clientY: 0, button: 0, buttons: 0, shiftKey: false, key: '', isComposing: false, relatedTarget: null, deltaY: 0, deltaMode: 0,
    preventDefault: () => {}, stopPropagation: () => { stopped = true },
  }
  for (let node: FakeNode | null = target; node && !stopped; node = node.parentNode) {
    event.currentTarget = node
    for (const listener of [...node.listeners.get(type) ?? []]) listener.call(node, event)
  }
}

export function* walk(node: FakeNode): Generator<FakeElement> {
  for (const child of node.childNodes) {
    if (!(child instanceof FakeElement)) continue
    yield child
    yield* walk(child)
  }
}

/** Lo que alcanza para los selectores de `estados.ts`: etiqueta, clase, `[name=…]`, `:last-child` y `:nth-child`. */
export function find(root: FakeNode, selector: string): FakeElement | null {
  const parts = selector.split(' ')
  const fits = (e: FakeElement, part: string): boolean => {
    const tag = /^[a-z]+/.exec(part)?.[0]
    const siblings = (e.parentNode?.childNodes ?? []).filter((n) => n instanceof FakeElement)
    const nth = /:nth-child\((\d+)\)/.exec(part)?.[1]
    return (tag === undefined || e.localName === tag)
      && [...part.matchAll(/\.([\w-]+)/g)].every(([, name]) => (e.attributes.get('class') ?? '').split(' ').includes(name!))
      && [...part.matchAll(/\[(\w+)=(\w+)\]/g)].every(([, name, value]) => e.attributes.get(name!) === value)
      && (!part.includes(':last-child') || siblings.at(-1) === e) && (nth === undefined || siblings[Number(nth) - 1] === e)
  }
  for (const e of walk(root)) {
    if (!fits(e, parts.at(-1)!)) continue
    let left = parts.length - 2
    for (let up = e.parentNode; up instanceof FakeElement && left >= 0; up = up.parentNode) if (fits(up, parts[left]!)) left--
    if (left < 0) return e
  }
  return null
}

/** Renglones `etiqueta atributos`, uno por elemento, con los números a 3 decimales y los textos seguidos pegados. */
export function describe(node: FakeNode, depth = 0): string[] {
  const out: string[] = []
  const pad = '  '.repeat(depth)
  let text = ''
  const flush = (): void => {
    if (text !== '') out.push(`${pad}${JSON.stringify(text)}`)
    text = ''
  }
  const round = (value: string): string => value.replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n) * 1000) / 1000)).replace(/-0(?![.\d])/g, '0')
  for (const child of node.childNodes) {
    if (child instanceof FakeText) {
      text += child.data
      continue
    }
    if (!(child instanceof FakeElement)) continue
    flush()
    const attributes = [...child.attributes].filter(([name, value]) => name !== 'class' || value !== '')
      // `autofocus` y `disabled` están o no están.
      .map(([name, value]) => (['autofocus', 'disabled'].includes(name) ? name : `${name}=${JSON.stringify(value)}`))
    const styles = Object.entries(child.style).filter(([, value]) => typeof value !== 'function' && value !== '')
      .map(([name, value]) => `${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${round(String(value))}`)
    if (child instanceof FakeField || child instanceof FakeSelect) attributes.push(`valor=${JSON.stringify(child.value)}`)
    out.push(`${pad}<${[child.localName, ...attributes.sort(), ...styles.sort()].join(' ')}>`, ...describe(child, depth + 1))
  }
  flush()
  return out
}

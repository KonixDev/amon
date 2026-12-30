/** Aplicar árboles sobre un DOM de mentira. El formato lo escribe `ui/dom.blood`; acá, una versión mínima. */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { FakeElement, FakeField, FakeText, installFakeDom, walk } from '../../ui/demo/minidom.ts'
import type { FakeEvent } from '../../ui/demo/minidom.ts'
import { ATTRS, DomView, On, STYLES, TAGS } from './dom.ts'

const before = { ...globalThis }
installFakeDom()
const listeners = new Map<string, (event: FakeEvent) => void>()
Object.assign(globalThis.window, { addEventListener: (type: string, run: (event: FakeEvent) => void) => { listeners.set(type, run) } })
afterAll(() => {
  // Los demás archivos de prueba corren en el mismo proceso.
  for (const name of ['document', 'window', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLButtonElement', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'] as const) {
    if (name in before) Object.assign(globalThis, { [name]: (before as Record<string, unknown>)[name] })
    else delete (globalThis as Record<string, unknown>)[name]
  }
})

type Node = string | {
  tag?: (typeof TAGS)[number]; key?: number; attrs?: Partial<Record<(typeof ATTRS)[number], string>>; style?: Partial<Record<(typeof STYLES)[number], string>>
  on?: [number, number][]; spot?: number; zone?: boolean; value?: [string, number]; focus?: number; picture?: number; in?: Node[]
}
const u32 = (n: number): number[] => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24]
const text = (s: string): number[] => {
  const bytes = [...new TextEncoder().encode(s)]
  return [...u32(bytes.length), ...bytes]
}
function encode(node: Node): number[] {
  if (typeof node === 'string') return [2, ...text(node)]
  const body = [TAGS.indexOf(node.tag ?? 'div'), ...u32(node.key ?? 0)]
  for (const [name, value] of Object.entries(node.attrs ?? {})) body.push(3, ATTRS.indexOf(name as (typeof ATTRS)[number]), ...text(value))
  for (const [name, value] of Object.entries(node.style ?? {})) body.push(4, STYLES.indexOf(name as (typeof STYLES)[number]), ...text(value))
  for (const [kind, handler] of node.on ?? []) body.push(5, kind, ...u32(handler))
  if (node.spot !== undefined) body.push(6, ...u32(node.spot))
  if (node.zone) body.push(7)
  for (const child of node.in ?? []) body.push(...encode(child))
  if (node.value) body.push(8, ...u32(node.value[1]), ...text(node.value[0]))
  if (node.focus !== undefined) body.push(9, ...u32(node.focus))
  if (node.picture !== undefined) body.push(10, ...u32(node.picture))
  return [1, ...u32(body.length + 5), ...body]
}
const tree = (...nodes: Node[]): Uint8Array => Uint8Array.from([1, 2, ...nodes.flatMap(encode)])

let root: FakeElement
let view: DomView
const sent: unknown[][] = []
beforeEach(() => {
  sent.length = 0
  root = new FakeElement('div')
  view = new DomView(root as unknown as HTMLElement, (...event) => { sent.push(event) })
})
const elements = (): FakeElement[] => [...walk(root)]
const event = (type: string, target: FakeElement, more: Partial<FakeEvent> = {}): FakeEvent => ({
  type, target, currentTarget: root, clientX: 1, clientY: 2, button: 0, buttons: 1, shiftKey: false, key: '', isComposing: false, relatedTarget: null, deltaY: 0, deltaMode: 0,
  preventDefault: () => {}, stopPropagation: () => {}, ...more,
})
const fire = (type: string, target: FakeElement, more?: Partial<FakeEvent>): void => { for (const run of root.listeners.get(type) ?? []) run(event(type, target, more)) }

describe('aplicar', () => {
  test('crea, cambia solo lo que cambió y saca lo que no está', () => {
    view.apply(tree({ attrs: { class: 'a', title: 'x' }, style: { left: '1px' }, in: ['hola ', { tag: 'b', in: ['3'] }] }))
    const [box, bold] = elements()
    const words = box!.childNodes[0] as FakeText
    expect([box!.attributes.get('class'), box!.attributes.get('title'), box!.style['left'], words.data]).toEqual(['a', 'x', '1px', 'hola '])
    // Lo que puso otro (una prueba, por ejemplo) queda.
    box!.setAttribute('data-viejo', '')
    view.apply(tree({ attrs: { class: 'b' }, in: ['chau ', { tag: 'b', in: ['3'] }] }))
    expect(elements()).toEqual([box!, bold!])
    expect(box!.childNodes[0]).toBe(words)
    expect([words.data, box!.attributes.get('class'), box!.attributes.has('title'), box!.style['left'], box!.attributes.has('data-viejo')]).toEqual(['chau ', 'b', false, undefined, true])
    view.apply(tree())
    expect(root.childNodes).toHaveLength(0)
  })

  test('misma etiqueta y clave = mismo elemento, aunque aparezca o se vaya algo al lado', () => {
    const line = (key: number): Node => ({ tag: 'p', key, in: [String(key)] })
    view.apply(tree(line(1), line(2), line(3)))
    const [one, two, three] = elements()
    let moved = 0
    const insert = root.insertBefore.bind(root)
    root.insertBefore = (child, at) => {
      moved++
      return insert(child, at)
    }
    view.apply(tree(line(2), { tag: 'div' }, line(3), line(4)))
    const now = elements()
    expect([now[0], now[2]]).toEqual([two!, three!])
    // Mover un elemento reinicia su animación y le saca el foco: solo entran los nuevos.
    expect(moved).toBe(2)
    expect(one!.parentNode).toBeNull()
    view.apply(tree({ tag: 'p', key: 9, in: ['2'] }))
    expect(elements()[0]).not.toBe(two!)
  })

  test('un tramo igual se saltea, también si se corrió de lugar', () => {
    const list: Node = { tag: 'ul', in: Array.from({ length: 5 }, (_, i): Node => ({ tag: 'li', key: i + 1, attrs: { title: `t${i}` }, in: [`${i}`] })) }
    view.apply(tree({ in: ['corto'] }, list))
    let writes = 0
    for (const e of elements()) e.setAttribute = () => { writes++ }
    view.apply(tree({ in: ['bastante más largo'] }, list))
    view.apply(tree({ in: ['x'] }, { ...list as object, attrs: { class: 'c' } }))
    expect(writes).toBe(1)
    expect(elements().filter((e) => e.localName === 'li').map((e) => (e.childNodes[0] as FakeText).data)).toEqual(['0', '1', '2', '3', '4'])
  })

  test('un campo a medio escribir no se toca; subir la revisión sí lo pisa', () => {
    const field = (value: string, rev: number): Uint8Array => tree({ tag: 'input', value: [value, rev], attrs: { title: `${value}${rev}` } })
    view.apply(field('', 0))
    const input = elements()[0] as FakeField
    let writes = 0
    let current = ''
    Object.defineProperty(input, 'value', { get: () => current, set: (next: string) => { writes++; current = next } })
    // La persona escribe «12a» y la vista deja «12».
    current = '12a'
    view.apply(field('12a', 0))
    expect(writes).toBe(0)
    current = '12ab'
    view.apply(tree({ tag: 'input', value: ['12a', 0], attrs: { title: 'otra cosa' } }))
    expect([writes, current]).toEqual([0, '12ab'])
    view.apply(tree({ tag: 'input', value: ['12a', 1], attrs: { title: 'otra cosa' } }))
    expect([writes, current]).toEqual([1, '12a'])
  })

  test('una lámina es siempre el mismo canvas, también si el elemento se fue y volvió', () => {
    view.apply(tree({ picture: 3 }))
    const canvas = view.picture(3) as unknown as FakeElement
    expect(elements()[0]!.childNodes[0]).toBe(canvas)
    const box = elements()[0]!
    box.replaceChildren = () => { throw new Error('ya estaba puesta') }
    view.apply(tree({ picture: 3, attrs: { title: 'otra cosa' } }))
    view.apply(tree())
    view.apply(tree({ tag: 'p', picture: 3 }))
    expect(elements()[0]!.childNodes[0]).toBe(canvas)
  })

  test('la rueda llega en píxeles, con el lugar, y no agranda la página', () => {
    view.apply(tree({ on: [[On.Wheel, 9]] }, 'x'))
    let stopped = 0
    const wheel = (deltaY: number, deltaMode: number): void => { fire('wheel', elements()[0]!, { deltaY, deltaMode, preventDefault: () => { stopped++ } }) }
    wheel(-120, 0)
    wheel(3, 1)
    expect(sent.map(([, , value]) => new DataView((value as Uint8Array).buffer).getInt32(0, true))).toEqual([-120, 120])
    expect([stopped, sent[0]![0], sent[0]![1], ...sent[0]!.slice(3)]).toEqual([2, 9, On.Wheel, 1, 2])
  })

  test('soltar afuera de la ventana corta el arrastre al volver', () => {
    view.apply(tree({ on: [[On.Grab, 4]] }))
    fire('pointerdown', elements()[0]!)
    listeners.get('pointermove')!(event('pointermove', elements()[0]!, { buttons: 0 }))
    listeners.get('pointermove')!(event('pointermove', elements()[0]!, { buttons: 0 }))
    expect(sent.map(([, kind]) => kind)).toEqual([On.Grab, On.Cancel])
  })

  test('el foco: al aparecer y con cada revisión, no en cada pasada', () => {
    const pad = (focus: number, title: string): Uint8Array => tree({ in: [{ tag: 'input', focus, attrs: { title } }] })
    view.apply(pad(0, 'a'))
    view.apply(pad(0, 'b'))
    const input = elements()[1]!
    expect(input.focused).toBe(1)
    view.apply(pad(1, 'b'))
    expect(input.focused).toBe(2)
  })

  test('una lista elige después de tener sus opciones', () => {
    view.apply(tree({ tag: 'select', in: [{ tag: 'option', attrs: { value: '2048' }, in: ['2'] }], value: ['2048', 0] }))
    expect((elements()[0] as FakeField).value).toBe('2048')
  })

  test('el texto es texto, y nada sale de las listas cerradas', () => {
    view.apply(tree({ tag: 'p', in: ['<img src=x onerror=alert(1)>'] }))
    expect(elements()).toHaveLength(1)
    for (const src of ['javascript:alert(1)', 'https://malo.com/x.png', '//malo.com/x.png', '../x.png', 'data:image/png,']) {
      expect(() => { view.apply(tree({ tag: 'img', attrs: { src } })) }).toThrow()
    }
    view.apply(tree({ tag: 'img', attrs: { src: 'icons/ammo_762.webp' } }))
    expect(() => { view.apply(Uint8Array.from([1, 0, 1, 10, 0, 0, 0, 200, 0, 0, 0, 0])) }).toThrow('etiqueta')
    expect(() => { view.apply(Uint8Array.from([1, 0, 1, 16, 0, 0, 0, 0, 0, 0, 0, 0, 3, 99, 0, 0, 0, 0])) }).toThrow('atributo')
    for (const name of [...TAGS, ...ATTRS]) expect(name).not.toMatch(/^on|script|iframe|href|srcdoc|style/)
  })
})

describe('eventos', () => {
  test('el clic va al más cercano que lo espera, y un botón deshabilitado no deja pasar nada', () => {
    view.apply(tree({ on: [[On.Click, 7]], in: [{ tag: 'button', on: [[On.Click, 8]], in: [{ tag: 'span' }] }, { tag: 'button', attrs: { disabled: '' }, in: [{ tag: 'span' }] }, { tag: 'p' }] }))
    const [, , inside, , off, plain] = elements()
    fire('click', inside!)
    fire('click', plain!)
    fire('click', off!)
    expect(sent.map(([handler, kind]) => [handler, kind])).toEqual([[8, On.Click], [7, On.Click]])
  })

  test('tocar el fondo es tocar el fondo, no lo de adentro', () => {
    view.apply(tree({ on: [[On.Back, 5]], in: [{ tag: 'section' }] }))
    const [back, panel] = elements()
    fire('pointerdown', panel!)
    expect(sent).toHaveLength(0)
    fire('pointerdown', back!)
    expect(sent[0]!.slice(0, 2)).toEqual([5, On.Back])
  })

  test('arrastrar: aunque suelten antes de cualquier cuadro, el soltar llega', () => {
    view.apply(tree({ attrs: { class: 'workspace' }, in: [{ tag: 'section', zone: true, in: [{ spot: 6, on: [[On.Grab, 30]] }, { spot: 261 }] }] }))
    const [, , from, to] = elements()
    let under: FakeElement | null = to!
    Object.assign(globalThis.document, { elementFromPoint: () => under })
    Object.assign(globalThis, { getComputedStyle: () => ({ columnGap: '10px' }) })
    for (const e of elements()) Object.assign(e, { getBoundingClientRect: () => ({ left: 100, right: 200, top: 100, bottom: 200 }) })
    fire('pointerdown', from!, { button: 2, shiftKey: true })
    listeners.get('pointerup')!(event('pointerup', to!, { clientX: 150, clientY: 150 }))
    listeners.get('pointerup')!(event('pointerup', to!))
    expect(sent.map(([handler, kind, value]) => [handler, kind, [...value as Uint8Array]])).toEqual([[30, On.Grab, [2, 1]], [30, On.Release, [5, 1, 0, 0, 0]]])
    sent.length = 0
    under = null
    fire('pointerdown', from!)
    listeners.get('pointermove')!(event('pointermove', root, { clientX: 209, clientY: 150 }))
    listeners.get('pointermove')!(event('pointermove', root, { clientX: 211, clientY: 150 }))
    listeners.get('pointercancel')!(event('pointercancel', root))
    listeners.get('pointermove')!(event('pointermove', root))
    expect(sent.map(([, kind, value]) => [kind, [...value as Uint8Array]])).toEqual([
      [On.Grab, [0, 0]], [On.Move, [255, 255, 255, 255, 0]], [On.Move, [255, 255, 255, 255, 1]], [On.Cancel, []],
    ])
  })

  test('mantener apretado se corta al salir del botón, no al pasar por lo que tiene adentro', () => {
    view.apply(tree({ in: [{ tag: 'button', on: [[On.Press, 21]], in: [{ tag: 'span' }] }] }))
    const [outside, button, inside] = elements()
    fire('pointerdown', inside!)
    fire('pointerout', inside!, { relatedTarget: button as unknown as null })
    expect(sent).toHaveLength(1)
    fire('pointerout', button!, { relatedTarget: outside as unknown as null })
    expect(sent.map(([, kind]) => kind)).toEqual([On.Press, On.Cancel])
  })

  test('Enter en un campo, salvo que esté componiendo una letra; escribir manda todo el texto', () => {
    view.apply(tree({ tag: 'input', on: [[On.Input, 13], [On.Enter, 13]] }))
    const input = elements()[0] as FakeField
    input.value = 'ñandú'
    fire('input', input)
    fire('keydown', input, { key: 'Enter', isComposing: true })
    fire('keydown', input, { key: 'a' })
    fire('keydown', input, { key: 'Enter' })
    expect(sent.map(([, kind, value]) => [kind, new TextDecoder().decode(value as Uint8Array)])).toEqual([[On.Input, 'ñandú'], [On.Enter, '']])
  })

  test('hover: solo avisa al cambiar de casilla, manda NO_SPOT al salir o en pointerleave y limpia al cambiar el árbol', () => {
    const hoverTree = (): Uint8Array => tree({
      attrs: { class: 'panel-back' },
      on: [[On.Hover, 42]],
      in: [{ spot: 6, in: [{ tag: 'img' }] }, { spot: 261 }],
    })
    view.apply(hoverTree())
    const [back, slotA, iconA, slotB] = elements()
    const u32Of = (v: unknown): number => new DataView((v as Uint8Array).buffer).getUint32(0, true)

    // Mover dentro del fondo vacío antes de tocar una casilla no spamea.
    fire('pointermove', back!)
    expect(sent).toHaveLength(0)

    // Entrar a casilla A y moverse por adentro (o a su hijo) emite una sola vez.
    fire('pointermove', slotA!)
    fire('pointermove', slotA!)
    fire('pointermove', iconA!)
    // Pasar a casilla B emite una vez.
    fire('pointermove', slotB!)
    fire('pointermove', slotB!)
    // Salir al fondo vacío emite NO_SPOT una sola vez.
    fire('pointermove', back!)
    fire('pointermove', back!)
    // Volver a B y salir de root con pointerleave emite B y luego NO_SPOT.
    fire('pointermove', slotB!)
    fire('pointerleave', root)
    fire('pointerleave', root)

    expect(sent.map(([h, kind, v]) => [h, kind, u32Of(v)])).toEqual([
      [42, On.Hover, 6],
      [42, On.Hover, 261],
      [42, On.Hover, 0xffffffff],
      [42, On.Hover, 261],
      [42, On.Hover, 0xffffffff],
    ])

    // Si el árbol saca el manejador On.Hover y después vuelve, volver a la misma casilla emite de nuevo.
    sent.length = 0
    fire('pointermove', slotA!)
    expect(sent).toHaveLength(1)
    view.apply(tree({ attrs: { class: 'panel-back' }, in: [{ spot: 6 }] }))
    view.apply(hoverTree())
    const [, slotAAgain] = elements()
    fire('pointermove', slotAAgain!)
    expect(sent.map(([h, kind, v]) => [h, kind, u32Of(v)])).toEqual([
      [42, On.Hover, 6],
      [42, On.Hover, 6],
    ])
  })
})

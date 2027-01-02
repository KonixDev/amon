/**
 * Corre la demo de `gfx` contra un WebGL2 de mentira que revisa cada llamada: tamaños, objetos, texturas puestas,
 * bloques de uniforms y memoria pedida por cuadro. Si hay `glslangValidator` (variable `GLSLANG` o en el PATH),
 * también compila todos los shaders que arma. No abre un navegador ni usa la placa. Desde la raíz del repo:
 * `bun blood/gfx/pruebas/simulado.ts [carpeta donde dejar los .vert y .frag]`
 * `CALIDAD=0|1|2|3` elige los pases (1 si falta; 3 es la alta con MSAA); `SIN_FLOTANTES=1` es una placa que no dibuja en RGBA16F.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGl } from '../../web/puente/gl.ts'
import type { GlImage } from '../../web/puente/gl.ts'
import { assets, build } from '../demo/armar.ts'

const root = new URL('../../../', import.meta.url).pathname
const problems = new Set<string>()
const problem = (text: string): void => {
  if (problems.has(text)) return
  problems.add(text)
  console.error(`✗ ${text}`)
}
const dom = readFileSync(join(root, 'node_modules/typescript-js/lib/lib.dom.d.ts'), 'utf8')
const C: Record<string, number> = {}
for (const [, name, value] of dom.matchAll(/readonly (\w+): (0x[0-9A-Fa-f]+|\d+);/g)) C[name!] = Number(value)

interface Buf { bytes: number; element: boolean | null; again: number }
/** `stale`: se escribió y nadie rehizo los mapas chicos. Recién creada está toda en cero, mapas incluidos: se puede leer. */
interface Tex { target: number; width: number; height: number; layers: number; levels: number; format: number; stale: boolean; look: Look }
/** Cómo se lee: lo que cambian `texParameteri` en la textura y `samplerParameteri` en un sampler. */
type Look = Map<number, number>
interface Store { width: number; height: number; format: number; samples: number }
/** Lo enganchado en un framebuffer; `layer` = -1 si no es una capa de un arreglo. */
interface Side { on: Tex | Store; level: number; layer: number; width: number; height: number; samples: number }
interface Frame { color: Side | null; second: Side | null; depth: Side | null }
interface Attr { size: number; type: number; stride: number; offset: number; divisor: number; buffer: Buf }
interface Vao { attributes: Map<number, Attr>; element: Buf | null }
interface Shader { source: string; kind: number }
interface Prog { shaders: Shader[]; asked: number; samplers: Map<string, number>; blocks: Map<string, number>; name: string }
const sizeOf = (type: number): number => (type === C['BYTE'] || type === C['UNSIGNED_BYTE'] ? 1 : type === C['SHORT'] || type === C['UNSIGNED_SHORT'] || type === C['HALF_FLOAT'] ? 2 : 4)

/** Los valores con los que nace una textura o un sampler. */
const look = (): Look => new Map([
  [C['TEXTURE_MIN_FILTER']!, C['NEAREST_MIPMAP_LINEAR']!], [C['TEXTURE_MAG_FILTER']!, C['LINEAR']!],
  [C['TEXTURE_WRAP_S']!, C['REPEAT']!], [C['TEXTURE_WRAP_T']!, C['REPEAT']!], [C['TEXTURE_COMPARE_MODE']!, C['NONE']!], [C['TEXTURE_COMPARE_FUNC']!, C['LEQUAL']!],
])
const compares = (l: Look): boolean => l.get(C['TEXTURE_COMPARE_MODE']!) === C['COMPARE_REF_TO_TEXTURE']
const flat = (l: Look): boolean => [C['NEAREST'], C['LINEAR']].includes(l.get(C['TEXTURE_MIN_FILTER']!)!)
const nearest = (l: Look): boolean => l.get(C['TEXTURE_MAG_FILTER']!) === C['NEAREST'] && [C['NEAREST'], C['NEAREST_MIPMAP_NEAREST']].includes(l.get(C['TEXTURE_MIN_FILTER']!)!)
const deep = (format: number): boolean => [C['DEPTH_COMPONENT16'], C['DEPTH_COMPONENT24'], C['DEPTH_COMPONENT32F']].includes(format)

let drawCalls = 0
/** El programa que se está creando, para nombrarlo en los avisos. */
let making = ''
/** Cuadros con todo cargado. */
let ready = 0
let polygons = 0
const sources: { name: string; vertex: string; fragment: string }[] = []

/** Lo que declara un shader después de las condiciones: `#ifdef` resueltos a mano, sin macros con cuerpo. */
function active(source: string): string {
  const defined = new Set<string>()
  const stack: boolean[] = []
  const out: string[] = []
  for (const line of source.split('\n')) {
    const t = line.trim()
    const on = stack.every(Boolean)
    let m: RegExpMatchArray | null
    if ((m = t.match(/^#ifdef (\w+)/))) stack.push(defined.has(m[1]!))
    else if ((m = t.match(/^#ifndef (\w+)/))) stack.push(!defined.has(m[1]!))
    else if (t.startsWith('#if ')) stack.push(t.slice(4).split('&&').every((part) => (part.includes('!') ? !defined.has(part.match(/\( ?(\w+)/)![1]!) : defined.has(part.match(/\( ?(\w+)/)![1]!))))
    else if (t.startsWith('#else')) stack.push(!stack.pop())
    else if (t.startsWith('#endif')) stack.pop()
    else if (on) {
      if ((m = t.match(/^#define (\w+)/))) defined.add(m[1]!)
      out.push(line)
    }
  }
  if (stack.length > 0) problem('#if sin cerrar')
  return out.join('\n')
}

function fakeGl(canvas: { width: number; height: number }): WebGL2RenderingContext {
  let arrayBuffer: Buf | null = null
  let uniformBuffer: Buf | null = null
  const main: Vao = { attributes: new Map(), element: null }
  let vao: Vao | null = null
  let program: Prog | null = null
  let unit = 0
  const units = Array.from({ length: 32 }, () => new Map<number, Tex>())
  const samplers = new Map<number, Look>()
  let framebuffer: Frame | null = null
  let reading: Frame | null = null
  let renderbuffer: Store | null = null
  let range: { buffer: Buf; offset: number; size: number } | null = null
  const bound = (target: number): Buf | null => (target === C['ELEMENT_ARRAY_BUFFER'] ? (vao ?? main).element : target === C['UNIFORM_BUFFER'] ? uniformBuffer : arrayBuffer)
  const texture = (target: number): Tex | null => {
    const found = units[unit]!.get(target) ?? null
    if (!found) problem('se sube a una textura que no está puesta')
    return found
  }
  const frameAt = (target: number): Frame | null => (target === C['READ_FRAMEBUFFER'] ? reading : framebuffer)
  const holds = (f: Frame, t: Tex): boolean => f.color?.on === t || f.second?.on === t || f.depth?.on === t
  const attach = (target: number, attachment: number, side: Side): void => {
    const to = frameAt(target)
    if (!to) { problem('se engancha algo en el canvas'); return }
    const part = ({ [C['COLOR_ATTACHMENT0']!]: 'color', [C['COLOR_ATTACHMENT1']!]: 'second', [C['DEPTH_ATTACHMENT']!]: 'depth' } as Record<number, keyof Frame>)[attachment]
    if (!part) { problem(`enganche 0x${attachment.toString(16)} que nadie usa`); return }
    if (deep(side.on.format) !== (part === 'depth')) problem(`formato 0x${side.on.format.toString(16)} enganchado como ${part}`)
    to[part] = side
  }
  const attachTexture = (target: number, attachment: number, t: Tex | null, level: number, layer: number): void => {
    if (!t || t.width === 0) { problem('se engancha una textura que no existe'); return }
    if (level >= t.levels) problem(`se engancha el mapa ${level} de una textura con ${t.levels}`)
    attach(target, attachment, { on: t, level, layer, width: Math.max(t.width >> level, 1), height: Math.max(t.height >> level, 1), samples: 0 })
  }
  const checkData = (view: ArrayBufferView & { length?: number } | null, from: number, count: number, what: string): void => {
    if (view && 'length' in view && from + count > (view.length ?? 0)) problem(`${what}: lee ${from + count} de ${view.length}`)
    if (!Number.isInteger(from)) problem(`${what}: puntero desalineado`)
  }
  const channels = (format: number): number => (format === C['RGBA'] ? 4 : format === C['RG'] ? 2 : 1)
  const sub = (target: number, x: number, y: number, z: number, w: number, h: number, format: number, type: number, data: unknown, from: number): void => {
    const t = texture(target)
    if (!t) return
    if (x + w > t.width || y + h > t.height || z >= Math.max(t.layers, 1)) problem(`textura de ${t.width}×${t.height}×${t.layers}: se escribe ${x + w}×${y + h} en la capa ${z}`)
    t.stale = true
    if (ArrayBuffer.isView(data)) checkData(data, from, w * h * channels(format), 'texSubImage')
    const right: Record<number, [number, number]> = {
      [C['RGBA8']!]: [C['RGBA']!, C['UNSIGNED_BYTE']!], [C['SRGB8_ALPHA8']!]: [C['RGBA']!, C['UNSIGNED_BYTE']!], [C['RGBA16F']!]: [C['RGBA']!, C['HALF_FLOAT']!],
      [C['RG16F']!]: [C['RG']!, C['HALF_FLOAT']!], [C['R16F']!]: [C['RED']!, C['HALF_FLOAT']!], [C['RGBA32F']!]: [C['RGBA']!, C['FLOAT']!], [C['R32UI']!]: [C['RED_INTEGER']!, C['UNSIGNED_INT']!],
    }
    const want = right[t.format]
    if (!want || want[0] !== format || want[1] !== type) problem(`formato 0x${t.format.toString(16)} con datos 0x${format.toString(16)}/0x${type.toString(16)}`)
  }
  const checkDraw = (instances: number, vertices: number | null): void => {
    drawCalls++
    if (!program) { problem('se dibuja sin programa'); return }
    const { name } = program
    if (program.asked >= 0) problem(`${name}: se usa sin preguntar si terminó`)
    const text = program.shaders.map((s) => active(s.source)).join('\n')
    const v = vao ?? main
    if (!v.attributes.has(0)) problem(`${name}: la posición no está en el lugar 0`)
    for (const [at, a] of v.attributes) {
      const step = a.stride || a.size * sizeOf(a.type)
      const n = a.divisor > 0 ? instances : vertices
      if (n !== null && n > 0 && a.offset + (n - 1) * step + a.size * sizeOf(a.type) > a.buffer.bytes) problem(`${name}: el atributo ${at} se queda corto (${a.buffer.bytes} bytes, ${n} elementos)`)
    }
    const used = new Map<number, string>()
    for (const [, kind, sampler] of text.matchAll(/uniform (?:highp )?(\w*sampler\w+) (\w+)\s*;/g)) {
      // Declarado pero sin usar no cuenta: el compilador lo saca.
      if (text.split(new RegExp(`\\b${sampler}\\b`)).length <= 2) continue
      const at = program.samplers.get(sampler!)
      if (at === undefined) { problem(`${name}: nadie le puso unidad a ${sampler}`); continue }
      const want = kind!.includes('2DArray') ? C['TEXTURE_2D_ARRAY']! : C['TEXTURE_2D']!
      const known = used.get(at)
      if (known !== undefined && known !== kind) problem(`${name}: ${sampler} comparte la unidad ${at} con un ${known}`)
      used.set(at, kind!)
      const t = units[at]!.get(want)
      if (!t) problem(`${name}: ${sampler} no tiene textura en la unidad ${at}`)
      else {
        // Un sampler puesto en la unidad manda sobre lo que diga la textura.
        const own = samplers.get(at)
        const read = own ?? t.look
        if (kind!.includes('Shadow') !== compares(read)) problem(`${name}: ${sampler} y su textura no son del mismo tipo`)
        if (compares(read) && !deep(t.format)) problem(`${name}: ${sampler} compara contra una textura que no es de profundidad`)
        if ((deep(t.format) || t.format === C['R32UI']) && !compares(read) && !nearest(read)) problem(`${name}: ${sampler} mezcla puntos de un formato que no se puede mezclar`)
        if (t.levels > 1 && t.stale && !(own && flat(own))) problem(`${name}: ${sampler} no tiene sus mapas chicos`)
        if (sampler === 'shadowDepth' && name !== 'sombra para buscar') seekSide = t.width
        if (framebuffer && holds(framebuffer, t)) problem(`${name}: lee la textura en la que está dibujando`)
      }
    }
    if (text.includes('uniform Frame')) {
      if (!program.blocks.has('Frame')) problem(`${name}: sin bloque Frame`)
      if (!range || range.offset + range.size > range.buffer.bytes || range.offset % 256 !== 0) problem(`${name}: tramo de uniforms mal puesto`)
    }
  }
  const own: Record<string, unknown> = {
    canvas,
    getExtension: (name: string) => (name.startsWith('EXT_color_buffer') && process.env['SIN_FLOTANTES'] ? null : name === 'WEBGL_multi_draw' && process.env['SIN_MULTI'] ? null : name === 'WEBGL_multi_draw' ? {
      multiDrawElementsWEBGL: (_mode: number, counts: Int32Array, from: number, _type: number, offsets: Int32Array, start: number, count: number) => {
        checkData(counts, from, count, 'multi_draw')
        for (let i = 0; i < count; i++) {
          const end = offsets[start + i]! + counts[from + i]! * 4
          if (end > ((vao ?? main).element?.bytes ?? 0)) problem('multi_draw se pasa de los índices')
          polygons += counts[from + i]! / 3
        }
        checkDraw(1, null)
      },
    } : {}),
    getParameter: (what: number) => {
      if (what === 0x84ff) return 16
      if (what === C['MAX_TEXTURE_SIZE']) return 16384
      if (what === C['ACTIVE_TEXTURE']) return C['TEXTURE0']! + unit
      if (what === C['TEXTURE_BINDING_2D']) return units[unit]!.get(C['TEXTURE_2D']!) ?? null
      if (what === C['TEXTURE_BINDING_2D_ARRAY']) return units[unit]!.get(C['TEXTURE_2D_ARRAY']!) ?? null
      // `FRAMEBUFFER_BINDING` es el mismo número.
      if (what === C['DRAW_FRAMEBUFFER_BINDING']) return framebuffer
      if (what === C['READ_FRAMEBUFFER_BINDING']) return reading
      problem(`getParameter(0x${what.toString(16)}): el WebGL de mentira no lo sabe`)
      return null
    },
    getError: () => 0, finish: () => {}, isContextLost: () => false, pixelStorei: () => {},
    createProgram: (): Prog => ({ shaders: [], asked: 0, samplers: new Map(), blocks: new Map(), name: making }),
    createShader: (kind: number): Shader => ({ source: '', kind }),
    shaderSource: (s: Shader, source: string) => { s.source = source },
    compileShader: () => {}, deleteShader: () => {}, linkProgram: () => {}, deleteProgram: () => {},
    attachShader: (p: Prog, s: Shader) => { p.shaders.push(s) },
    bindAttribLocation: () => {},
    // Tarda unas preguntas en terminar, como el de verdad.
    getProgramParameter: (p: Prog, what: number) => {
      if (what === C['LINK_STATUS']) { p.asked = -1; return true }
      return ++p.asked > 3
    },
    getUniformLocation: (p: Prog, name: string) => (new RegExp(`uniform [^;{]*\\b${name}\\b`).test(p.shaders.map((s) => active(s.source)).join('\n')) ? { p, name } : null),
    getUniformBlockIndex: (p: Prog, name: string) => (p.shaders.some((s) => s.source.includes(`uniform ${name}`)) ? 0 : C['INVALID_INDEX']),
    uniformBlockBinding: (p: Prog, _index: number, binding: number) => { p.blocks.set('Frame', binding) },
    useProgram: (p: Prog | null) => { program = p },
    createBuffer: (): Buf => ({ bytes: 0, element: null, again: 0 }), deleteBuffer: () => {},
    bindBuffer: (target: number, b: Buf | null) => {
      if (target === C['ELEMENT_ARRAY_BUFFER']) (vao ?? main).element = b
      else if (target === C['UNIFORM_BUFFER']) uniformBuffer = b
      else arrayBuffer = b
      const element = target === C['ELEMENT_ARRAY_BUFFER']
      if (b && b.element !== null && b.element !== element) problem('un buffer se usa para índices y para vértices')
      if (b) b.element = element
    },
    bindBufferRange: (_t: number, _i: number, buffer: Buf, offset: number, size: number) => { range = { buffer, offset, size }; uniformBuffer = buffer },
    bufferData: (target: number, what: number | (ArrayBufferView & { BYTES_PER_ELEMENT: number }), usage: number, from = 0, count = 0) => {
      const b = bound(target)!
      b.again = 0
      if (typeof what === 'number') {
        // Leer una malla de un buffer dinámico es lentísimo en Windows. Lo que se rehace seguido pide memoria con los datos (`renew_f32`).
        if (target !== C['UNIFORM_BUFFER'] && usage !== C['STATIC_DRAW']) problem('un buffer de malla nace sin `STATIC_DRAW` (`usage_of`)')
        b.bytes = what
        return
      }
      checkData(what as never, from, count, 'bufferData')
      b.bytes = count * what.BYTES_PER_ELEMENT
    },
    bufferSubData: (target: number, offset: number, data: ArrayBufferView & { BYTES_PER_ELEMENT: number; byteLength: number }, from = 0, count?: number) => {
      const b = bound(target)
      if (!b) { problem('bufferSubData sin buffer'); return }
      if (count !== undefined) checkData(data as never, from, count, 'bufferSubData')
      const bytes = count === undefined ? data.byteLength : count * data.BYTES_PER_ELEMENT
      // Escribir encima en cada cuadro es lentísimo en Windows: para eso está `renew_f32`. Mientras carga, no cuenta.
      if (ready > 60 && target === C['ARRAY_BUFFER'] && offset === 0 && (b.again += 1) > 8) problem('un buffer de vértices se reescribe una y otra vez desde el principio sin pedir memoria nueva (`renew_f32`)')
      if (offset + bytes > b.bytes) problem(`buffer de ${b.bytes} bytes: se escriben ${offset + bytes}`)
    },
    createVertexArray: (): Vao => ({ attributes: new Map(), element: null }), deleteVertexArray: () => {},
    bindVertexArray: (v: Vao | null) => { vao = v },
    enableVertexAttribArray: () => {},
    vertexAttribPointer: (at: number, size: number, type: number, _n: boolean, stride: number, offset: number) => {
      if (!arrayBuffer) { problem('atributo sin buffer'); return }
      if (at > 15 || size < 1 || size > 4) problem(`atributo ${at} de ${size}`)
      if (offset % sizeOf(type) !== 0 || stride % sizeOf(type) !== 0) problem(`atributo ${at} desalineado`)
      ;(vao ?? main).attributes.set(at, { size, type, stride, offset, divisor: 0, buffer: arrayBuffer })
    },
    vertexAttribDivisor: (at: number, divisor: number) => { (vao ?? main).attributes.get(at)!.divisor = divisor },
    createTexture: (): Tex => ({ target: 0, width: 0, height: 0, layers: 0, levels: 1, format: 0, stale: false, look: look() }),
    // Lo que se borra deja de estar puesto.
    deleteTexture: (t: Tex | null) => { for (const u of units) for (const [target, on] of u) if (on === t) u.delete(target) },
    activeTexture: (u: number) => { unit = u - C['TEXTURE0']! },
    bindTexture: (target: number, t: Tex | null) => { if (t) { t.target = target; units[unit]!.set(target, t) } else units[unit]!.delete(target) },
    texParameteri: (target: number, what: number, value: number) => { texture(target)?.look.set(what, value) },
    texParameterf: () => {},
    texStorage2D: (target: number, levels: number, format: number, width: number, height: number) => { Object.assign(texture(target)!, { levels, format, width, height, layers: 0 }) },
    texStorage3D: (target: number, levels: number, format: number, width: number, height: number, layers: number) => { Object.assign(texture(target)!, { levels, format, width, height, layers }) },
    texImage2D: (target: number, level: number, inside: number, format: number, type: number, source: { width: number; height: number }) => {
      const t = texture(target)
      if (!t) return
      if (level !== 0) problem('texImage2D de un mapa chico')
      Object.assign(t, { levels: 1, format: inside, width: source.width, height: source.height, layers: 0 })
      sub(target, 0, 0, 0, source.width, source.height, format, type, source, 0)
    },
    texSubImage2D: (target: number, _l: number, x: number, y: number, w: number, h: number, format: number, type: number, data: unknown, from = 0) => { sub(target, x, y, 0, w, h, format, type, data, from) },
    texSubImage3D: (target: number, _l: number, x: number, y: number, z: number, w: number, h: number, _d: number, format: number, type: number, data: unknown, from = 0) => { sub(target, x, y, z, w, h, format, type, data, from) },
    generateMipmap: (target: number) => { texture(target)!.stale = false },
    createFramebuffer: (): Frame => ({ color: null, second: null, depth: null }),
    deleteFramebuffer: (f: Frame | null) => {
      if (f && framebuffer === f) framebuffer = null
      if (f && reading === f) reading = null
    },
    bindFramebuffer: (target: number, f: Frame | null) => {
      if (target !== C['READ_FRAMEBUFFER']) framebuffer = f
      if (target !== C['DRAW_FRAMEBUFFER']) reading = f
    },
    framebufferTexture2D: (target: number, attachment: number, _k: number, t: Tex | null, level: number) => {
      if (t && t.layers > 0) problem('un arreglo de texturas se engancha por capa')
      attachTexture(target, attachment, t, level, -1)
    },
    framebufferTextureLayer: (target: number, attachment: number, t: Tex | null, level: number, layer: number) => {
      if (t && layer >= t.layers) problem(`se engancha la capa ${layer} de una textura con ${t.layers}`)
      attachTexture(target, attachment, t, level, layer)
    },
    readPixels: (x: number, y: number, w: number, h: number, format: number, type: number, out: Uint8Array, from: number) => {
      const side = reading?.color
      if (!side) { problem('readPixels sin de dónde leer'); return }
      if (side.samples > 0) problem('readPixels de varias muestras')
      if (x < 0 || y < 0 || x + w > side.width || y + h > side.height) problem(`readPixels: se leen ${x + w}×${y + h} de ${side.width}×${side.height}`)
      if (format !== C['RGBA'] || type !== C['UNSIGNED_BYTE']) problem('readPixels con otro formato')
      checkData(out, from, w * h * 4, 'readPixels')
    },
    createRenderbuffer: (): Store => ({ width: 0, height: 0, format: 0, samples: 0 }), deleteRenderbuffer: () => {},
    bindRenderbuffer: (_t: number, b: Store | null) => { renderbuffer = b },
    renderbufferStorageMultisample: (_t: number, samples: number, format: number, width: number, height: number) => {
      if (samples > 4) problem(`${samples} muestras`)
      Object.assign(renderbuffer!, { samples, format, width, height })
    },
    framebufferRenderbuffer: (target: number, attachment: number, _k: number, b: Store | null) => {
      if (!b || b.width === 0) { problem('se engancha un renderbuffer que no existe'); return }
      attach(target, attachment, { on: b, level: 0, layer: -1, width: b.width, height: b.height, samples: b.samples })
    },
    getInternalformatParameter: () => new Int32Array([4, 2]),
    blitFramebuffer: (x0: number, y0: number, x1: number, y1: number, X0: number, Y0: number, X1: number, Y1: number, mask: number, filter: number) => {
      const parts = (['color', 'depth'] as const).filter((part) => mask & C[part === 'color' ? 'COLOR_BUFFER_BIT' : 'DEPTH_BUFFER_BIT']!)
      if (parts.length === 0) problem('blitFramebuffer que no copia nada')
      if (parts.includes('depth') && filter !== C['NEAREST']) problem('blitFramebuffer: la profundidad no se puede mezclar')
      for (const part of parts) {
        const [a, b] = [reading?.[part], framebuffer?.[part]]
        if (!a || !b) { problem(`blitFramebuffer sin ${part}`); continue }
        if (a.on === b.on && a.level === b.level && a.layer === b.layer) problem(`blitFramebuffer: ${part} se copia sobre sí mismo`)
        if (b.samples > 0) problem(`blitFramebuffer: ${part} va a parar a varias muestras`)
        if (x0 < 0 || y0 < 0 || x1 <= x0 || y1 <= y0 || x1 > a.width || y1 > a.height) problem(`blitFramebuffer: ${part} se lee de ${x0},${y0} a ${x1},${y1} y mide ${a.width}×${a.height}`)
        if (X0 < 0 || Y0 < 0 || X1 <= X0 || Y1 <= Y0 || X1 > b.width || Y1 > b.height) problem(`blitFramebuffer: ${part} se escribe de ${X0},${Y0} a ${X1},${Y1} y mide ${b.width}×${b.height}`)
        if ('stale' in b.on && b.level === 0) b.on.stale = true
        // Solo el color de una muestra puede cambiar de tamaño y de formato.
        if (part === 'color' && a.samples === 0) {
          if ((a.on.format === C['R32UI']) !== (b.on.format === C['R32UI'])) problem('blitFramebuffer entre enteros y decimales')
          continue
        }
        if (x0 !== X0 || y0 !== Y0 || x1 !== X1 || y1 !== Y1) problem(`blitFramebuffer: ${part} no puede cambiar de tamaño`)
        if (a.on.format !== b.on.format || a.width !== b.width || a.height !== b.height || x1 !== a.width || y1 !== a.height) problem(`blitFramebuffer: ${part} distinto en los dos lados`)
      }
    },
    drawBuffers: () => {}, readBuffer: () => {},
    createSampler: (): Look => look(),
    samplerParameteri: (l: Look | null, what: number, value: number) => { if (l) l.set(what, value); else problem('samplerParameteri sin sampler') },
    bindSampler: (u: number, l: Look | null) => {
      if (u < 0 || u >= units.length) problem(`sampler en la unidad ${u}`)
      if (l) samplers.set(u, l); else samplers.delete(u)
    },
    invalidateFramebuffer: (target: number) => { if (!frameAt(target)) problem('se invalida el canvas') },
    checkFramebufferStatus: (target: number) => {
      const f = frameAt(target)
      if (!f) { problem('se pregunta por el canvas'); return C['FRAMEBUFFER_COMPLETE'] }
      const { color, second, depth } = f
      // La sombra dibuja solo la profundidad, en una capa.
      if (!color && !second && depth && depth.layer >= 0) return C['FRAMEBUFFER_COMPLETE']
      if (!color || [second, depth].some((side) => side && (side.width !== color.width || side.height !== color.height || side.samples !== color.samples))) problem('framebuffer incompleto')
      return C['FRAMEBUFFER_COMPLETE']
    },
    drawElements: (_m: number, count: number, type: number, offset: number) => {
      if (offset + count * sizeOf(type) > ((vao ?? main).element?.bytes ?? 0)) problem('drawElements se pasa de los índices')
      polygons += count / 3
      checkDraw(1, null)
    },
    drawElementsInstanced: (_m: number, count: number, type: number, offset: number, instances: number) => {
      if (offset + count * sizeOf(type) > ((vao ?? main).element?.bytes ?? 0)) problem('drawElementsInstanced se pasa de los índices')
      polygons += (count / 3) * instances
      checkDraw(instances, null)
    },
    drawArrays: (_m: number, first: number, count: number) => { checkDraw(1, first + count) },
    drawArraysInstanced: (_m: number, first: number, count: number, instances: number) => { checkDraw(instances, first + count) },
    uniform1i: (at: { p: Prog; name: string }, value: number) => {
      if (at.p !== program) problem(`uniform ${at.name} de otro programa`)
      if (program!.shaders.some((s) => new RegExp(`sampler\\w* ${at.name}\\b`).test(s.source))) program!.samplers.set(at.name, value)
    },
  }
  for (const size of [1, 2, 3, 4]) {
    own[`uniform${size}fv`] = (at: { p: Prog; name: string }, data: Float32Array, from: number, count: number) => {
      if (at.p !== program) problem(`uniform ${at.name} de otro programa`)
      checkData(data, from, count, at.name)
      const type = size === 1 ? 'float' : `vec${size}`
      if (!program!.shaders.some((s) => new RegExp(`uniform ${type} [^;]*\\b${at.name}\\b`).test(s.source))) problem(`uniform ${at.name} no es ${type}`)
      for (let i = 0; i < count; i++) if (!Number.isFinite(data[from + i])) problem(`uniform ${at.name} con ${data[from + i]}`)
    }
  }
  for (const size of [3, 4]) {
    own[`uniformMatrix${size}fv`] = (at: { p: Prog; name: string }, _t: boolean, data: Float32Array, from: number, count: number) => {
      if (at.p !== program) problem(`uniform ${at.name} de otro programa`)
      checkData(data, from, count, at.name)
      for (let i = 0; i < count; i++) if (!Number.isFinite(data[from + i])) problem(`matriz ${at.name} con ${data[from + i]}`)
    }
  }
  const quiet = new Set(['enable', 'disable', 'blendFuncSeparate', 'depthFunc', 'depthMask', 'depthRange', 'colorMask', 'cullFace', 'frontFace', 'viewport', 'clearColor', 'clear'])
  return new Proxy(own, {
    get: (target, name: string) => {
      if (name in target) return target[name]
      if (quiet.has(name)) return (...args: number[]) => { if (args.some((a) => a === undefined || Number.isNaN(a))) problem(`${name}(${args.join()})`) }
      if (name in C) return C[name]
      throw new Error(`el WebGL de mentira no tiene ${name}`)
    },
  }) as unknown as WebGL2RenderingContext
}

/** Medidas de un webp sin decodificarlo. */
function webpSize(b: Uint8Array): [number, number] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const kind = String.fromCharCode(...b.subarray(12, 16))
  if (kind === 'VP8X') return [(v.getUint32(24, true) & 0xffffff) + 1, (v.getUint32(27, true) & 0xffffff) + 1]
  if (kind === 'VP8L') {
    const bits = v.getUint32(21, true)
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
  }
  if (kind === 'VP8 ') return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff]
  throw new Error(`no es webp: ${kind}`)
}

const folder = build()
const ctx2d = new Proxy({}, { get: () => () => {}, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) } })
const canvas = { width: 0, height: 0, addEventListener: () => {}, getContext: () => context }
const context = fakeGl(canvas)
const images = new Map<number, GlImage>()
const blobs = new Map<number, ArrayBuffer>()
let next = 0
interface Exports {
  memory: WebAssembly.Memory
  __wasm_call_ctors(): void
  demo_init(w: number, h: number, scale: number, quality: number): bigint
  demo_frame(h: bigint, now: number): void
  demo_fetched(h: bigint, id: number, ok: number, blob: number, bytes: number): void
  demo_image(h: bigint, id: number, image: number, w: number, hh: number): void
  demo_stat(h: bigint, what: number): number
}
let e: Exports
let handle = 0n
const events: (() => void)[] = []
const bytes = (p: number, n: number): Uint8Array => new Uint8Array(e.memory.buffer, p >>> 0, n >>> 0)
const string = (p: number, n: number): string => new TextDecoder().decode(bytes(p, n).slice())
let clock = 0
/** El primer `.glb` llega con la cola en cero, y el segundo no llega: el juego los tiene que pedir otra vez (I-719). */
const asked = new Map<string, number>()
const host = {
  web_now: () => performance.now(),
  web_log: (level: number, p: number, n: number) => { console.log(`[demo ${level}] ${string(p, n)}`); if (level > 0) problem(string(p, n)) },
  web_fetch: (id: number, p: number, n: number) => {
    const path = join(assets, string(p, n).replace(/\?.*$/, ''))
    const turn = (asked.get(path) ?? 0) + 1
    asked.set(path, turn)
    const broken = turn === 1 ? [...asked.keys()].filter((name) => name.endsWith('.glb')).indexOf(path) : -1
    events.push(() => {
      if (!existsSync(path) || broken === 1) { e.demo_fetched(handle, id, 0, 0, 0); return }
      const file = readFileSync(path)
      if (broken === 0) file.fill(0, file.length >> 1)
      blobs.set(++next, file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer)
      e.demo_fetched(handle, id, 1, next, file.length)
    })
  },
  web_blob_read: (blob: number, offset: number, p: number, n: number) => { bytes(p, n).set(new Uint8Array(blobs.get(blob)!, offset, n)) },
  web_blob_free: (blob: number) => { blobs.delete(blob) },
  web_image_decode: (id: number, blob: number, offset: number, size: number) => {
    const [width, height] = webpSize(new Uint8Array(blobs.get(blob)!, offset, size))
    events.push(() => {
      images.set(++next, { width, height } as GlImage)
      e.demo_image(handle, id, next, width, height)
    })
  },
  web_image_free: (id: number) => { images.delete(id) },
}
const gl = createGl(canvas as unknown as HTMLCanvasElement, () => e.memory, images, blobs)
const made = gl.gl_program_new
const imports: Record<string, Function> = { ...host, ...gl, gl_program_new: (...a: Parameters<typeof made>) => {
  making = string(a[0], a[1])
  sources.push({ name: string(a[0], a[1]), vertex: string(a[2], a[3]), fragment: string(a[4], a[5]) })
  return made(...a)
} }
const realError = console.error
console.error = (...a: unknown[]) => { if (String(a[0]).startsWith('[gl]')) problem(a.join(' ')); else realError(...a) }
// Cada función de `gl.blood` tiene la suya en `gl.ts`, con la misma cantidad de argumentos.
const declared = readFileSync(join(root, 'blood/web/gl.blood'), 'utf8')
let functions = 0
for (const [, params, symbol] of declared.matchAll(/^\s*fn \w+\((.*?)\)(?: -> \w+)? = "(\w+)";/gm)) {
  functions++
  const wanted = (params ?? '').split(', ').filter(Boolean).reduce((n, one) => n + (/\[\w+\]/.test(one) && !one.startsWith('@ptr') ? 2 : 1), 0)
  const have = (gl as Record<string, Function>)[symbol!]
  if (!have) problem(`gl.ts no tiene ${symbol}`)
  else if (have.length !== wanted) problem(`${symbol} recibe ${have.length} y se declara con ${wanted}`)
}
if (functions !== Object.keys(gl).length) problem(`gl.blood declara ${functions} funciones y gl.ts tiene ${Object.keys(gl).length}`)
const module = new WebAssembly.Module(readFileSync(join(folder, 'demo.wasm')))
for (const { name } of WebAssembly.Module.imports(module)) if (!(name in imports)) problem(`falta el import ${name}`)
e = new WebAssembly.Instance(module, { env: imports as WebAssembly.ModuleImports }).exports as unknown as Exports
e.__wasm_call_ctors()
handle = e.demo_init(1280, 720, 1, Number(process.env['CALIDAD'] ?? 1))

/** Lado del mapa en el que los materiales buscaron quién tapa la última vez; 0 = ninguno busca. */
let seekSide = 0
let worst = 0
let grew = 0
let total = 0
for (let i = 0; i < 4000 && ready < 240; i++) {
  for (const event of events.splice(0)) event()
  clock += 16.7
  drawCalls = 0
  polygons = 0
  const start = performance.now()
  e.demo_frame(handle, clock)
  const ms = performance.now() - start
  if (e.demo_stat(handle, 0) === 0 || e.demo_stat(handle, 1) > 0) continue
  ready++
  if (ready > 60) {
    worst = Math.max(worst, ms)
    total += ms
    if (e.demo_stat(handle, 5) > 0) grew++
  }
  if (e.demo_stat(handle, 6) > 0 && ready > 5) problem('quedan dibujos esperando su programa')
}
// Con sombras en alto se busca en la copia chica (`SeekMap`); en el mapa entero se ve igual, pero en Windows cuesta hasta medio milisegundo.
if (Number(process.env['CALIDAD'] ?? 1) >= 2 && seekSide !== 512) problem(`la sombra se busca en un mapa de ${seekSide}, no en la copia chica`)
if (ready < 240) problem(`no terminó de cargar: ${ready} cuadros listos`)
if (e.demo_stat(handle, 2) > 0) problem('hay programas rotos')
if (grew > 0) problem(`${grew} de 180 cuadros pidieron memoria`)
if (images.size > 0 || blobs.size > 0) problem(`quedaron ${images.size} imágenes y ${blobs.size} blobs sin soltar`)
console.log(`${sources.length} programas · último cuadro: ${e.demo_stat(handle, 3)} llamadas (${drawCalls} contadas afuera), ${e.demo_stat(handle, 4)} triángulos (${Math.round(polygons)})`)
console.log(`cuadro en CPU con WebGL de mentira: ${(total / 180).toFixed(2)} ms de media, ${worst.toFixed(2)} el peor · pedidos de memoria: ${grew}`)

// — GLSL con el compilador de Khronos —
const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'amon-glsl-'))
mkdirSync(out, { recursive: true })
const tool = process.env['GLSLANG'] ?? Bun.which('glslangValidator')
sources.forEach(({ name, vertex, fragment }, i) => {
  const base = join(out, `${String(i).padStart(2, '0')}-${name.replace(/\W+/g, '_')}`)
  // `gl_DrawID` es de una extensión que ese compilador no conoce.
  const plain = vertex.replace('#extension GL_ANGLE_multi_draw : require\n', '').replace('#define HAS_MULTI_DRAW\n', '')
  writeFileSync(`${base}.vert`, plain)
  writeFileSync(`${base}.frag`, fragment)
  if (!tool) return
  const run = Bun.spawnSync([tool, '-l', '-q', `${base}.vert`, `${base}.frag`])
  const said = run.stdout.toString()
  if (run.exitCode !== 0) problem(`GLSL «${name}»:\n${said.split('\n').filter((l) => /ERROR|WARNING/.test(l)).join('\n')}`)
  // Los lugares del bloque Frame tienen que ser los que escribe `fill_frame`.
  const places: Record<string, number> = { projectionMatrix: 0, viewMatrix: 64, shadowMatrix: 128, shadowLook: 384, cameraPosition: 448, time: 460, hemisphereSky: 464, fogNear: 476, hemisphereGround: 480, fogFar: 492, keyLightColor: 496, toneMappingExposure: 508, keyLightDirection: 512, viewportHeight: 524, fogColor: 528, pointLightCount: 540, hemisphereUp: 544, cascadeCount: 556, pointLightPosition: 560, pointLightColor: 944, pointLightAim: 1328, pointLightShade: 1712, weather: 2096, gradeTone: 2112, gradeShadow: 2128, gradeLight: 2144, gradeExtra: 2160, mist: 2176, shadowFx: 2192, screenFx: 2208, skySide: 2224, reproject: 2288 }
  for (const [, field, offset] of said.matchAll(/^(?:Frame\.)?(\w+)(?:\[0\])?: offset (-?\d+), .*index 0/gm)) {
    const want = places[field!]
    if (want !== undefined && Number(offset) !== -1 && Number(offset) !== want) problem(`${name}: ${field} está en ${offset} y no en ${want}`)
  }
})
console.log(tool ? `GLSL revisado con ${tool}` : 'GLSL sin revisar: falta glslangValidator (GLSLANG=ruta)')
console.log(`shaders en ${out}`)
console.log(problems.size === 0 ? 'todo bien' : `${problems.size} problemas`)
process.exit(problems.size === 0 ? 0 : 1)

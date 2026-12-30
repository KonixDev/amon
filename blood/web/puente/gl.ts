/**
 * WebGL2 para `amon.web.Gl` (`web/gl.blood`): traduce números a objetos y nada más. Las decisiones están en Blood.
 * Los avisos salen en la consola con `[gl]` adelante.
 */

/** Lo que hace falta de los mapas de imágenes y de blobs que lleva el puente principal: un `Map` sirve. */
export interface Lookup<T> { get(id: number): T | undefined }
export type GlImage = ImageBitmap | OffscreenCanvas | HTMLCanvasElement
/** Lectura directa de un framebuffer de este contexto (p. ej. retrato del jugador para una lámina 2D). */
export interface GlReader {
  readFramebuffer(id: number, width: number, height: number, out: Uint8Array): boolean
}
/** Un punto de memoria llega como i32: `>>> 0` antes de usarlo. */
type Pointer = number

/** Números que se reciclan; el 0 no se usa. */
class Table<T> {
  private readonly items: (T | null)[] = [null]
  private readonly free: number[] = []
  add(item: T): number {
    const id = this.free.pop() ?? this.items.length
    this.items[id] = item
    return id
  }
  get(id: number): T | null { return this.items[id] ?? null }
  take(id: number): T | null {
    const item = this.items[id] ?? null
    if (item !== null) {
      this.items[id] = null
      this.free.push(id)
    }
    return item
  }
}

interface Program {
  name: string
  program: WebGLProgram
  vertex: WebGLShader
  fragment: WebGLShader
  /** 0 = compilando, 1 = listo, 2 = falló. */
  state: 0 | 1 | 2
  locations: Map<string, number>
}

const COMPLETION_STATUS = 0x91b1
const MAX_ANISOTROPY = 0x84ff
const TEXTURE_MAX_ANISOTROPY = 0x84fe

/** El código con números de línea alrededor de cada error. */
function explain(log: string, source: string): string {
  const lines = source.split('\n')
  const wanted = new Set<number>()
  for (const match of log.matchAll(/ERROR: \d+:(\d+)/g)) for (let k = -3; k <= 3; k++) wanted.add(Number(match[1]) + k)
  const near = lines.flatMap((line, i) => (wanted.size === 0 || wanted.has(i + 1) ? [`${String(i + 1).padStart(5)}  ${line}`] : []))
  return `${log}\n${near.join('\n')}`
}

/** ¿La placa dibuja en RGBA16F? Se mira en un contexto aparte porque `antialias` se elige antes de poder preguntar. */
function drawsFloats(): boolean {
  if (typeof OffscreenCanvas === 'undefined') return false
  const probe = new OffscreenCanvas(1, 1).getContext('webgl2')
  const can = probe !== null && (probe.getExtension('EXT_color_buffer_float') ?? probe.getExtension('EXT_color_buffer_half_float')) !== null
  probe?.getExtension('WEBGL_lose_context')?.loseContext()
  return can
}

/** Las funciones que importa el módulo WASM. `memory` se pregunta en cada uso porque puede crecer. */
export function createGl(
  canvas: HTMLCanvasElement | OffscreenCanvas, memory: () => WebAssembly.Memory, images: Lookup<GlImage>, blobs: Lookup<ArrayBuffer>,
  onReader?: (reader: GlReader) => void,
) {
  // Con búfer de luz propio las muestras van ahí: las del canvas serían memoria tirada.
  const context = canvas.getContext('webgl2', {
    alpha: false, antialias: !drawsFloats(), depth: true, stencil: false, powerPreference: 'high-performance', premultipliedAlpha: false,
  }) as WebGL2RenderingContext | null
  if (!context) throw new Error('Este navegador no tiene WebGL2')
  const gl = context
  const parallel = gl.getExtension('KHR_parallel_shader_compile')
  const anisotropic = gl.getExtension('EXT_texture_filter_anisotropic')
  // Preguntarle algo a la placa espera a que termine toda la cola: jugando, un cuadro entero. Se pregunta una vez.
  const sharpest = anisotropic ? Number(gl.getParameter(MAX_ANISOTROPY)) : 1
  const multi = gl.getExtension('WEBGL_multi_draw')
  const wide = gl.getExtension('EXT_color_buffer_float')
  const floats = wide ?? gl.getExtension('EXT_color_buffer_half_float')
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    console.error('[gl] se perdió el contexto de WebGL')
  })

  let held: ArrayBuffer | null = null
  let u8 = new Uint8Array(0)
  let u16 = new Uint16Array(0)
  let u32 = new Uint32Array(0)
  let i32 = new Int32Array(0)
  let f32 = new Float32Array(0)
  /** Las vistas mueren cuando la memoria crece. */
  const refresh = (): void => {
    const { buffer } = memory()
    if (buffer === held) return
    held = buffer
    u8 = new Uint8Array(buffer)
    u16 = new Uint16Array(buffer)
    u32 = new Uint32Array(buffer)
    i32 = new Int32Array(buffer)
    f32 = new Float32Array(buffer)
  }
  const decoder = new TextDecoder()
  const text = (pointer: Pointer, bytes: number): string => {
    refresh()
    const from = pointer >>> 0
    // `slice`: TextDecoder no acepta memoria compartida ni vistas que puedan moverse.
    return decoder.decode(u8.slice(from, from + (bytes >>> 0)))
  }

  // Recién se pide al medir: jugando no hace falta.
  let timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null | undefined
  const timing: WebGLQuery[] = []
  let timed = false
  const findTimer = (): void => { if (timer === undefined) timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as typeof timer ?? null }

  const programs = new Table<Program>()
  const locations: WebGLUniformLocation[] = []
  const buffers = new Table<WebGLBuffer>()
  const vaos = new Table<WebGLVertexArrayObject>()
  const textures = new Table<WebGLTexture>()
  const framebuffers = new Table<WebGLFramebuffer>()
  const renderbuffers = new Table<WebGLRenderbuffer>()
  let boundFramebuffer: WebGLFramebuffer | null = null
  const multisampled = [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]
  let plain: WebGLSampler | null = null
  const warned = new Set<string>()
  const warn = (message: string): void => {
    if (warned.has(message)) return
    warned.add(message)
    console.error(`[gl] ${message}`)
  }

  const shader = (kind: number, source: string): WebGLShader => {
    const made = gl.createShader(kind)
    if (!made) throw new Error('[gl] no se pudo crear un shader')
    gl.shaderSource(made, source)
    gl.compileShader(made)
    return made
  }

  /** Pregunta el resultado: si todavía compila, espera. */
  const settle = (entry: Program): void => {
    const { program, vertex, fragment, name } = entry
    entry.state = gl.getProgramParameter(program, gl.LINK_STATUS) === true ? 1 : 2
    if (entry.state === 2 && !gl.isContextLost()) {
      const failed = [vertex, fragment].filter((s) => gl.getShaderParameter(s, gl.COMPILE_STATUS) !== true)
      const parts = failed.map((s) => `${s === vertex ? 'vértices' : 'fragmentos'}: ${explain(gl.getShaderInfoLog(s) ?? '', gl.getShaderSource(s) ?? '')}`)
      console.error(`[gl] el programa «${name}» no compila\n${gl.getProgramInfoLog(program) ?? ''}\n${parts.join('\n')}`)
    }
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
  }

  const image = (id: number): GlImage | null => {
    const found = images.get(id)
    if (!found) warn(`no existe la imagen ${id}`)
    return found ?? null
  }
  const blob = (id: number): ArrayBuffer | null => {
    const found = blobs.get(id)
    if (!found) warn(`no existe el blob ${id}`)
    return found ?? null
  }

  const write = (
    target: number, x: number, y: number, layer: number, width: number, height: number, format: number, kind: number,
    data: ArrayBufferView, from: number,
  ): void => {
    if (target === gl.TEXTURE_2D) gl.texSubImage2D(target, 0, x, y, width, height, format, kind, data, from)
    else gl.texSubImage3D(target, 0, x, y, layer, width, height, 1, format, kind, data, from)
  }
  const place = (target: number, layer: number, source: GlImage): void => {
    if (target === gl.TEXTURE_2D) gl.texSubImage2D(target, 0, 0, 0, source.width, source.height, gl.RGBA, gl.UNSIGNED_BYTE, source)
    else gl.texSubImage3D(target, 0, 0, 0, layer, source.width, source.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, source)
  }

  onReader?.({
    readFramebuffer(id: number, width: number, height: number, out: Uint8Array): boolean {
      if (gl.isContextLost() || width <= 0 || height <= 0 || out.byteLength < width * height * 4) return false
      const fb = framebuffers.get(id)
      if (!fb) return false
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, boundFramebuffer)
      return true
    },
  })

  return {
    gl_info(what: number): number {
      if (what === 0) return sharpest
      if (what === 1) return Number(gl.getParameter(gl.MAX_TEXTURE_SIZE))
      if (what === 2) return multi ? 1 : 0
      if (what === 3) return gl.isContextLost() ? 1 : 0
      if (!floats) return 0
      if (what === 4) return 1
      // R11F_G11F_B10F solo se dibuja con la extensión entera.
      if (what === 6) return wide ? 1 : 0
      const samples: unknown = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
      return samples instanceof Int32Array ? samples[0] ?? 0 : 0
    },
    gl_canvas_size(width: number, height: number): void {
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
    },
    gl_error(): number { return gl.getError() },
    gl_log(message: Pointer, bytes: number): void { warn(text(message, bytes)) },
    gl_finish(): void { gl.finish() },

    gl_program_new(name: Pointer, nameBytes: number, vs: Pointer, vsBytes: number, fs: Pointer, fsBytes: number, at: Pointer, atBytes: number): number {
      const program = gl.createProgram()
      const vertex = shader(gl.VERTEX_SHADER, text(vs, vsBytes))
      const fragment = shader(gl.FRAGMENT_SHADER, text(fs, fsBytes))
      gl.attachShader(program, vertex)
      gl.attachShader(program, fragment)
      for (const pair of text(at, atBytes).split(' ')) {
        const [attribute, location] = pair.split('=')
        if (attribute && location) gl.bindAttribLocation(program, Number(location), attribute)
      }
      gl.linkProgram(program)
      return programs.add({ name: text(name, nameBytes), program, vertex, fragment, state: 0, locations: new Map() })
    },
    gl_program_state(id: number, wait: number): number {
      const entry = programs.get(id)
      if (!entry) return 2
      if (entry.state === 0 && (wait !== 0 || !parallel || gl.getProgramParameter(entry.program, COMPLETION_STATUS) === true)) settle(entry)
      return entry.state
    },
    gl_program_free(id: number): void {
      const entry = programs.take(id)
      if (entry) gl.deleteProgram(entry.program)
    },
    gl_use_program(id: number): void { gl.useProgram(programs.get(id)?.program ?? null) },
    gl_uniform_location(id: number, name: Pointer, bytes: number): number {
      const entry = programs.get(id)
      if (!entry) return -1
      const key = text(name, bytes)
      const known = entry.locations.get(key)
      if (known !== undefined) return known
      const found = gl.getUniformLocation(entry.program, key)
      const at = found ? locations.push(found) - 1 : -1
      entry.locations.set(key, at)
      return at
    },
    gl_uniform_block(id: number, name: Pointer, bytes: number, binding: number): void {
      const entry = programs.get(id)
      if (!entry) return
      const index = gl.getUniformBlockIndex(entry.program, text(name, bytes))
      if (index !== gl.INVALID_INDEX) gl.uniformBlockBinding(entry.program, index, binding)
    },
    gl_uniform_int(at: number, value: number): void { if (at >= 0) gl.uniform1i(locations[at] ?? null, value) },
    gl_uniform_floats(at: number, size: number, data: Pointer, count: number): void {
      if (at < 0) return
      refresh()
      const where = locations[at] ?? null
      const from = (data >>> 0) / 4
      const length = size * count
      if (size === 1) gl.uniform1fv(where, f32, from, length)
      else if (size === 2) gl.uniform2fv(where, f32, from, length)
      else if (size === 3) gl.uniform3fv(where, f32, from, length)
      else gl.uniform4fv(where, f32, from, length)
    },
    gl_uniform_matrix(at: number, size: number, data: Pointer, count: number): void {
      if (at < 0) return
      refresh()
      const where = locations[at] ?? null
      const from = (data >>> 0) / 4
      if (size === 3) gl.uniformMatrix3fv(where, false, f32, from, 9 * count)
      else gl.uniformMatrix4fv(where, false, f32, from, 16 * count)
    },

    gl_buffer_new(): number { return buffers.add(gl.createBuffer()) },
    gl_buffer_free(id: number): void { gl.deleteBuffer(buffers.take(id)) },
    gl_bind_buffer(target: number, id: number): void { gl.bindBuffer(target, buffers.get(id)) },
    gl_bind_buffer_range(target: number, binding: number, id: number, offset: number, bytes: number): void {
      gl.bindBufferRange(target, binding, buffers.get(id), offset, bytes)
    },
    gl_buffer_alloc(target: number, bytes: number, usage: number): void { gl.bufferData(target, bytes >>> 0, usage) },
    gl_buffer_write(target: number, offset: number, data: Pointer, count: number): void {
      refresh()
      // Con largo 0, WebGL sube la vista entera.
      if (count !== 0) gl.bufferSubData(target, offset >>> 0, u8, data >>> 0, count >>> 0)
    },
    gl_buffer_write_f32(target: number, offset: number, data: Pointer, count: number): void {
      refresh()
      if (count !== 0) gl.bufferSubData(target, offset >>> 0, f32, (data >>> 0) / 4, count >>> 0)
    },
    gl_buffer_renew_f32(target: number, data: Pointer, count: number, usage: number): void {
      refresh()
      if (count !== 0) gl.bufferData(target, f32, usage, (data >>> 0) / 4, count >>> 0)
    },
    gl_buffer_write_u16(target: number, offset: number, data: Pointer, count: number): void {
      refresh()
      if (count !== 0) gl.bufferSubData(target, offset >>> 0, u16, (data >>> 0) / 2, count >>> 0)
    },
    gl_buffer_write_u32(target: number, offset: number, data: Pointer, count: number): void {
      refresh()
      if (count !== 0) gl.bufferSubData(target, offset >>> 0, u32, (data >>> 0) / 4, count >>> 0)
    },
    gl_buffer_write_blob(target: number, offset: number, id: number, from: number, bytes: number): void {
      const data = blob(id)
      if (!data || bytes === 0) return
      if (from + bytes > data.byteLength) {
        warn(`el blob ${id} tiene ${data.byteLength} bytes y se pidieron ${from + bytes}`)
        return
      }
      gl.bufferSubData(target, offset, new Uint8Array(data, from, bytes))
    },

    gl_vao_new(): number { return vaos.add(gl.createVertexArray()) },
    gl_vao_free(id: number): void { gl.deleteVertexArray(vaos.take(id)) },
    gl_bind_vao(id: number): void { gl.bindVertexArray(vaos.get(id)) },
    gl_attribute(location: number, size: number, kind: number, normalized: number, stride: number, offset: number, divisor: number): void {
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, kind, normalized !== 0, stride, offset)
      gl.vertexAttribDivisor(location, divisor)
    },

    gl_texture_new(): number { return textures.add(gl.createTexture()) },
    gl_texture_free(id: number): void { gl.deleteTexture(textures.take(id)) },
    gl_bind_texture(unit: number, target: number, id: number): void {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(target, textures.get(id))
    },
    gl_texture_params(target: number, min: number, mag: number, wrapS: number, wrapT: number, anisotropy: number, compare: number): void {
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min)
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag)
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrapS)
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrapT)
      if (anisotropic && anisotropy > 1) gl.texParameterf(target, TEXTURE_MAX_ANISOTROPY, Math.min(anisotropy, sharpest))
      if (compare !== 0) {
        gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
        gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)
      }
    },
    gl_texture_storage(target: number, levels: number, format: number, width: number, height: number, depth: number): void {
      if (depth === 0) gl.texStorage2D(target, levels, format, width, height)
      else gl.texStorage3D(target, levels, format, width, height, depth)
    },
    gl_texture_write(target: number, x: number, y: number, layer: number, width: number, height: number, format: number, data: Pointer): void {
      refresh()
      write(target, x, y, layer, width, height, format, gl.UNSIGNED_BYTE, u8, data >>> 0)
    },
    gl_texture_write_u16(target: number, x: number, y: number, layer: number, width: number, height: number, format: number, kind: number, data: Pointer): void {
      refresh()
      write(target, x, y, layer, width, height, format, kind, u16, (data >>> 0) / 2)
    },
    gl_texture_write_f32(target: number, x: number, y: number, layer: number, width: number, height: number, format: number, data: Pointer): void {
      refresh()
      write(target, x, y, layer, width, height, format, gl.FLOAT, f32, (data >>> 0) / 4)
    },
    gl_texture_write_u32(target: number, x: number, y: number, layer: number, width: number, height: number, format: number, data: Pointer): void {
      refresh()
      write(target, x, y, layer, width, height, format, gl.UNSIGNED_INT, u32, (data >>> 0) / 4)
    },
    gl_texture_write_blob(target: number, layer: number, width: number, height: number, format: number, kind: number, id: number, from: number): void {
      const data = blob(id)
      if (!data) return
      const view = kind === gl.UNSIGNED_BYTE ? new Uint8Array(data, from)
        : kind === gl.FLOAT ? new Float32Array(data, from)
          : kind === gl.UNSIGNED_INT ? new Uint32Array(data, from) : new Uint16Array(data, from)
      write(target, 0, 0, layer, width, height, format, kind, view, 0)
    },
    gl_texture_image_rows(target: number, layer: number, id: number, from: number, rows: number): void {
      const source = image(id)
      if (!source || from >= source.height) return
      const count = Math.min(rows, source.height - from)
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, from)
      if (target === gl.TEXTURE_2D) gl.texSubImage2D(target, 0, 0, from, source.width, count, gl.RGBA, gl.UNSIGNED_BYTE, source)
      else gl.texSubImage3D(target, 0, 0, from, layer, source.width, count, 1, gl.RGBA, gl.UNSIGNED_BYTE, source)
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)
    },
    gl_texture_fit(target: number, layer: number, id: number, width: number, height: number, srgb: number): void {
      const source = image(id)
      if (!source) return
      if (source.width === width && source.height === height) {
        place(target, layer, source)
        return
      }
      const [bound, read, drawn] = [gl.getParameter(gl.TEXTURE_BINDING_2D), gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)] as [WebGLTexture | null, WebGLFramebuffer | null, WebGLFramebuffer | null]
      const goal = gl.getParameter(target === gl.TEXTURE_2D ? gl.TEXTURE_BINDING_2D : gl.TEXTURE_BINDING_2D_ARRAY) as WebGLTexture | null
      // Se achica por mitades hasta el último mapa que todavía alcanza, y el resto lo hace el filtro del `blit`.
      const level = Math.max(0, Math.floor(Math.log2(Math.min(source.width / width, source.height / height))))
      const whole = gl.createTexture()
      const from = gl.createFramebuffer()
      const to = gl.createFramebuffer()
      gl.bindTexture(gl.TEXTURE_2D, whole)
      gl.texStorage2D(gl.TEXTURE_2D, level + 1, srgb !== 0 ? gl.SRGB8_ALPHA8 : gl.RGBA8, source.width, source.height)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, source.width, source.height, gl.RGBA, gl.UNSIGNED_BYTE, source)
      if (level > 0) gl.generateMipmap(gl.TEXTURE_2D)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from)
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, whole, level)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to)
      if (target === gl.TEXTURE_2D) gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, goal, 0)
      else gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, goal, 0, layer)
      gl.blitFramebuffer(0, 0, Math.max(source.width >> level, 1), Math.max(source.height >> level, 1), 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.LINEAR)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawn)
      gl.bindTexture(gl.TEXTURE_2D, bound)
      gl.deleteFramebuffer(from)
      gl.deleteFramebuffer(to)
      gl.deleteTexture(whole)
    },
    gl_texture_text(target: number, width: number, height: number, pixels: number, data: Pointer, bytes: number): void {
      const sheet = document.createElement('canvas')
      sheet.width = width
      sheet.height = height
      const ctx = sheet.getContext('2d')
      if (!ctx) return
      const words = text(data, bytes)
      ctx.font = `600 ${pixels}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 8
      ctx.lineJoin = 'round'
      ctx.strokeStyle = 'rgba(8, 12, 14, 0.75)'
      ctx.strokeText(words, width / 2, height / 2, width - 12)
      ctx.fillStyle = '#f2efe6'
      ctx.fillText(words, width / 2, height / 2, width - 12)
      place(target, 0, sheet)
    },
    gl_generate_mipmap(target: number): void { gl.generateMipmap(target) },
    gl_image_read(id: number, width: number, height: number, out: Pointer, bytes: number): number {
      const source = image(id)
      if (!source || source.width !== width || source.height !== height || bytes >>> 0 < width * height * 4) return 0
      // Por la GPU: un canvas 2D premultiplica y pierde el color donde el alfa es 0.
      const texture = gl.createTexture()
      const framebuffer = gl.createFramebuffer()
      const [unit, bound, target] = [gl.getParameter(gl.ACTIVE_TEXTURE), gl.getParameter(gl.TEXTURE_BINDING_2D), gl.getParameter(gl.FRAMEBUFFER_BINDING)] as [number, WebGLTexture | null, WebGLFramebuffer | null]
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      refresh()
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, u8, out >>> 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, target)
      gl.activeTexture(unit)
      gl.bindTexture(gl.TEXTURE_2D, bound)
      gl.deleteFramebuffer(framebuffer)
      gl.deleteTexture(texture)
      return 1
    },

    gl_framebuffer_new(): number { return framebuffers.add(gl.createFramebuffer()) },
    gl_framebuffer_free(id: number): void {
      const taken = framebuffers.take(id)
      if (taken === boundFramebuffer) boundFramebuffer = null
      gl.deleteFramebuffer(taken)
    },
    gl_bind_framebuffer(id: number): void {
      boundFramebuffer = framebuffers.get(id)
      gl.bindFramebuffer(gl.FRAMEBUFFER, boundFramebuffer)
    },
    gl_framebuffer_depth_layer(texture: number, layer: number): number {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, textures.get(texture), 0, layer)
      gl.drawBuffers([gl.NONE])
      gl.readBuffer(gl.NONE)
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
      if (status !== gl.FRAMEBUFFER_COMPLETE) warn(`framebuffer de sombra incompleto: 0x${status.toString(16)}`)
      return status === gl.FRAMEBUFFER_COMPLETE ? 1 : 0
    },

    gl_framebuffer_texture(attachment: number, texture: number): void {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, textures.get(texture), 0)
    },
    gl_framebuffer_renderbuffer(attachment: number, id: number): void {
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, renderbuffers.get(id))
    },
    gl_draw_targets(count: number): void { gl.drawBuffers(count > 1 ? [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1] : [gl.COLOR_ATTACHMENT0]) },
    gl_plain_unit(unit: number): void {
      if (!plain) {
        plain = gl.createSampler()
        gl.samplerParameteri(plain, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.samplerParameteri(plain, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        gl.samplerParameteri(plain, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.samplerParameteri(plain, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.samplerParameteri(plain, gl.TEXTURE_COMPARE_MODE, gl.NONE)
      }
      gl.bindSampler(unit, plain)
    },
    gl_framebuffer_forget(): void { gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0]) },
    gl_framebuffer_check(): number {
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
      if (status !== gl.FRAMEBUFFER_COMPLETE) warn(`framebuffer incompleto: 0x${status.toString(16)}`)
      return status === gl.FRAMEBUFFER_COMPLETE ? 1 : 0
    },
    gl_framebuffer_resolve(from: number, to: number, width: number, height: number): void {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffers.get(from))
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffers.get(to))
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST)
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, multisampled)
      boundFramebuffer = framebuffers.get(to)
      gl.bindFramebuffer(gl.FRAMEBUFFER, boundFramebuffer)
    },
    gl_renderbuffer_new(samples: number, format: number, width: number, height: number): number {
      const made = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, made)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height)
      gl.bindRenderbuffer(gl.RENDERBUFFER, null)
      return renderbuffers.add(made)
    },
    gl_renderbuffer_free(id: number): void { gl.deleteRenderbuffer(renderbuffers.take(id)) },

    gl_enable(what: number, on: number): void { if (on !== 0) gl.enable(what); else gl.disable(what) },
    gl_blend(source: number, target: number, sourceAlpha: number, targetAlpha: number): void { gl.blendFuncSeparate(source, target, sourceAlpha, targetAlpha) },
    gl_depth_func(func: number): void { gl.depthFunc(func) },
    gl_depth_mask(on: number): void { gl.depthMask(on !== 0) },
    gl_depth_range(near: number, far: number): void { gl.depthRange(near, far) },
    gl_color_mask(on: number): void { gl.colorMask(on !== 0, on !== 0, on !== 0, on !== 0) },
    gl_cull_face(face: number): void { gl.cullFace(face) },
    gl_front_face(winding: number): void { gl.frontFace(winding) },
    gl_viewport(x: number, y: number, width: number, height: number): void { gl.viewport(x, y, width, height) },
    gl_clear_color(r: number, g: number, b: number, a: number): void { gl.clearColor(r, g, b, a) },
    gl_clear(mask: number): void { gl.clear(mask) },

    gl_draw_elements(mode: number, count: number, kind: number, offset: number, instances: number): void {
      if (instances === 1) gl.drawElements(mode, count, kind, offset)
      else gl.drawElementsInstanced(mode, count, kind, offset, instances)
    },
    gl_draw_arrays(mode: number, first: number, count: number, instances: number): void {
      if (instances === 1) gl.drawArrays(mode, first, count)
      else gl.drawArraysInstanced(mode, first, count, instances)
    },
    gl_multi_draw(mode: number, counts: Pointer, offsets: Pointer, count: number, drawId: number): void {
      refresh()
      const from = (counts >>> 0) / 4
      const starts = (offsets >>> 0) / 4
      if (multi) {
        multi.multiDrawElementsWEBGL(mode, i32, from, gl.UNSIGNED_INT, i32, starts, count)
        return
      }
      const where = locations[drawId] ?? null
      for (let i = 0; i < count; i++) {
        gl.uniform1i(where, i)
        gl.drawElements(mode, i32[from + i] ?? 0, gl.UNSIGNED_INT, i32[starts + i] ?? 0)
      }
    },

    gl_timer_start(): void {
      findTimer()
      if (!timer || timed) return
      const query = gl.createQuery()
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
      timing.push(query)
      timed = true
    },
    gl_timer_stop(): void {
      if (!timer || !timed) return
      gl.endQuery(timer.TIME_ELAPSED_EXT)
      timed = false
    },
    gl_timer_take(): number {
      findTimer()
      const [query] = timing
      if (!timer || !query || (timed && timing.length === 1) || gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) !== true) return -2
      timing.shift()
      const ms = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6
      gl.deleteQuery(query)
      return gl.getParameter(timer.GPU_DISJOINT_EXT) === true ? -1 : ms
    },
  }
}
/** Imports `gl_*` del módulo. */
export type GlImports = ReturnType<typeof createGl>

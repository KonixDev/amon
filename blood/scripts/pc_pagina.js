/**
 * Lo que `pc.ts` mete en la página antes del juego, solo para medir: la pantalla del tamaño que se pida, los cuadros sin
 * esperar al monitor, el reloj de la placa por pasada y las capturas con la hora clavada. Manda todo a `pc.ts`.
 */
(() => {
  const query = new URLSearchParams(location.search)
  /** `benchmark=1&momentos=0.1,0.5`: esos momentos de cada tramo de la prueba de rendimiento, de 0 a 1, en lugar de las vistas. */
  const moments = query.has('benchmark') ? (query.get('momentos') || '0.1,0.3,0.5,0.7,0.9').split(',').map(Number) : null
  const plan = query.get('medir')
  if (plan === null) return
  const [wide, high] = (query.get('pantalla') ?? '1920x1080').split('x').map(Number)
  for (const [name, value] of [['innerWidth', wide], ['innerHeight', high], ['devicePixelRatio', 1]]) Object.defineProperty(window, name, { get: () => value, configurable: true })

  // — La placa —
  let gl = null
  let timer = null
  const names = new WeakMap()
  let naming = ''
  let spent = {}
  const slow = []
  const asked = new Map()
  const compiled = {}
  const primed = []
  let label = ''
  let program = ''
  let current = null
  let target = null
  let split = false
  /** Midiendo: lo que se sube antes es la carga. */
  let split0 = false
  let open = null
  let waiting = []
  let ledger = new Map()
  /** Lo que tardó la placa en cada cuadro: el promedio esconde los que rehacen un mapa de sombra grande. */
  let each = []
  let frames = 0
  const start = (name) => {
    open = { query: gl.createQuery(), name }
    gl.beginQuery(timer.TIME_ELAPSED_EXT, open.query)
  }
  const stop = () => {
    if (!open) return
    gl.endQuery(timer.TIME_ELAPSED_EXT)
    waiting.push(open)
    open = null
  }
  // — El techo: `skipped` son los sistemas que no se dibujan —
  /**
   * Qué programas son de cada sistema; el orden importa: gana el primero. Los materiales con el mismo shader comparten programa, y se
   * llama como el primero que lo compiló: todo lo de un edificio es «sitio chapa».
   */
  const SYSTEMS = [
    ['sombras', /^sombra /], ['arboles', /^(copa|tronco|impostor|encendido)/], ['pasto', /^(pasto|suelo suelto|suelo del bosque)/], ['suelo', /^suelo/],
    ['rocas', /^roca/], ['edificios', /^(sitio|wood|metal|cueva)/], ['cielo', /^(cielo|niebla|desenfoque de la niebla)/], ['agua', /^(agua|olas|resaca)/],
    ['pantalla', /^(suaviz|unión|oclus|final|calentar|desenfoque|reflejos|exposición|brillo|profundidad|rebote)/],
  ]
  const systemOf = (name) => SYSTEMS.find(([, test]) => test.test(name))?.[0] ?? 'otros'
  // `sin=vacio`, o un sistema: toda la medición va así.
  const always = query.get('sin') ?? ''
  let skipped = ''
  /** Cuántos dibujos hizo cada programa mientras se medía por partes. */
  let orders = {}
  const drawn = () => (target !== null && depthOnly.has(target) ? 'sombra ' : '') + program
  /** Uno o varios sistemas (`arboles+pasto`; la dirección trae el `+` como espacio), `nada`, o el principio del nombre de un material (`=roca`). */
  const covers = (what) => {
    if (what === '' || what === 'vacio' || what[0] === '@') return false
    if (what === 'nada') return true
    return what[0] === '=' ? drawn().startsWith(what.slice(1)) : what.split(/[+ ]/).includes(systemOf(drawn()))
  }
  /** Lo que `techo` prueba se suma a lo que ya sacó `sin`. */
  const hidden = () => covers(always) || covers(skipped)
  /**
   * `vacio`: las mismas órdenes con un solo triángulo cada una. Lo que tarda así casi no es de la placa sino del navegador y del driver,
   * menos los pases de pantalla, que ya eran un triángulo y siguen costando lo suyo: restarlos con `&sin=vacio&partes`.
   */
  const emptied = (name, args) => {
    if (skipped !== 'vacio' && always !== 'vacio') return args
    const small = [...args]
    if (name === 'multi') { small[1] = new Int32Array(args[6]).fill(3); small[2] = 0; return small }
    const arrays = name.startsWith('drawArrays')
    small[arrays ? 2 : 1] = 3
    if (name.endsWith('Instanced')) small[arrays ? 3 : 4] = 1
    return small
  }

  // — Píxeles pintados de más: cada dibujo contado deja el color a la mitad, y de cuánto quedó sale cuántas veces se pintó —
  let counted = null
  let sceneTarget = null
  let layers = null
  /** Los programas que dibujan en la escena, para contarlos de a uno. */
  let met3d = new Set()
  const count1 = (own, args) => {
    const old = [gl.isEnabled(gl.BLEND), gl.getParameter(gl.BLEND_SRC_RGB), gl.getParameter(gl.BLEND_DST_RGB), gl.getParameter(gl.BLEND_SRC_ALPHA), gl.getParameter(gl.BLEND_DST_ALPHA), gl.getParameter(gl.COLOR_WRITEMASK)]
    const on = old[5][0] && (counted === '*' || counted === program)
    if (old[5][0]) met3d.add(program)
    gl.colorMask(on, on, on, on)
    gl.enable(gl.BLEND); gl.blendColor(0.5, 0.5, 0.5, 0.5); gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR)
    own(...args)
    gl.colorMask(...old[5]); gl.blendFuncSeparate(old[1], old[2], old[3], old[4])
    if (!old[0]) gl.disable(gl.BLEND)
  }
  const readLayers = () => {
    // El de la escena, que puede ser más chico que el canvas.
    const [, , w, h] = gl.getParameter(gl.VIEWPORT)
    const data = new Float32Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, data)
    let sum = 0
    let most = 0
    for (let i = 0; i < data.length; i += 4) { const n = data[i] > 0 && data[i] <= 1 ? Math.round(-Math.log2(data[i])) : 0; sum += n; if (n > most) most = n }
    layers = { mean: sum / (w * h), most, error: gl.getError() }
  }

  /** Programas que dibujaron por primera vez en este cuadro: ahí la placa termina de prepararlos, y puede trabarse. */
  const met = new Set()
  let fresh = []
  /** Con `&niveles`, los triángulos de la malla van en el nombre: separa los niveles de detalle, que comparten programa. */
  const levels = query.has('niveles')
  let flushBones = () => {}
  const mark = (shape = 0) => {
    flushBones()
    const full = (target !== null && depthOnly.has(target) ? 'sombra · ' : '') + program
    if (!met.has(current)) { met.add(current); fresh.push(full) }
    if (!split || !timer) return
    const next = (target !== null && depthOnly.has(target) ? `sombra ${depthOnly.get(target)} · ` : '') + program + (levels && shape ? ` ${shape}` : '')
    orders[next] = (orders[next] ?? 0) + 1
    if (next === label && open) return
    stop()
    label = next
    start(next)
  }
  /** Los mapas de sombra, por capa: 0 a 3 son del sol. */
  const depthOnly = new WeakMap()
  const collect = () => {
    if (!timer) return
    const broken = gl.getParameter(timer.GPU_DISJOINT_EXT)
    waiting = waiting.filter((one) => {
      if (!gl.getQueryParameter(one.query, gl.QUERY_RESULT_AVAILABLE)) return true
      if (!broken && one.name === 'cuadro') each.push(gl.getQueryParameter(one.query, gl.QUERY_RESULT) / 1e6)
      if (!broken) ledger.set(one.name, (ledger.get(one.name) ?? 0) + gl.getQueryParameter(one.query, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(one.query)
      return false
    })
  }
  const original = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (kind, options) {
    const made = original.call(this, kind, options)
    if (kind !== 'webgl2' || gl || !made || !this.classList.contains('world')) return made
    gl = made
    timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const wrap = (name, before) => {
      const own = gl[name].bind(gl)
      gl[name] = (...args) => { before(...args); return own(...args) }
    }
    // Pruebas sin compilar el juego: `window.__cambios` = [parte del nombre del programa, texto, reemplazo].
    const source = gl.shaderSource.bind(gl)
    gl.shaderSource = (shader, text) => {
      for (const [which, from, to] of window.__cambios ?? []) {
        if (!naming.includes(which)) continue
        const next = text.replaceAll(from, to)
        if (next !== text) (window.__hechos ??= new Set()).add(`${naming}: ${from.slice(0, 50)}`)
        text = next
      }
      source(shader, text)
    }
    // `['@anisotropía', '', 4]`: el tope para los arreglos de texturas (el suelo).
    const sharp = (window.__cambios ?? []).find(([which]) => which === '@anisotropía')
    if (sharp) { const own = gl.texParameterf.bind(gl); gl.texParameterf = (t, name, v) => { own(t, name, t === gl.TEXTURE_2D_ARRAY && name === 0x84fe ? Math.min(v, sharp[2]) : v) } }
    // `uso=estatico`: todos los búferes como `STATIC_DRAW`. En Windows los `DYNAMIC_DRAW` se copian en cada dibujo.
    if (query.get('uso') === 'estatico') { const own = gl.bufferData.bind(gl); gl.bufferData = (t, what, _use, ...part) => { own(t, what, t === gl.UNIFORM_BUFFER ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW, ...part) } }
    // Cómo se suben las listas de copias mientras se mide. `no`: quedan como estaban (la imagen se rompe; solo dice cuánto cuesta subirlas).
    // `nuevo`: pide memoria nueva y escribe; `entero`, `chorro` y `fijo`: la pide con los datos, como DYNAMIC, STREAM y STATIC_DRAW.
    const upload = query.get('subir')
    if (upload) {
      const [write, alloc, bind] = ['bufferSubData', 'bufferData', 'bindBuffer'].map((name) => gl[name].bind(gl))
      const sizes = new WeakMap()
      let bound = null
      const uses = { entero: gl.DYNAMIC_DRAW, chorro: gl.STREAM_DRAW, fijo: gl.STATIC_DRAW }
      gl.bindBuffer = (t, b) => { if (t === gl.ARRAY_BUFFER) bound = b; bind(t, b) }
      const reserve = (t, bytes, use) => { if (t === gl.ARRAY_BUFFER && bound) sizes.set(bound, bytes); alloc(t, bytes, use) }
      /** ¿Es una lista que se rehace mientras se mide? Entonces va como se pidió. Los clientes de antes de la ronda 3 la escriben encima; los de después, con memoria nueva. */
      const redone = (t, data, from, count) => {
        if (t !== gl.ARRAY_BUFFER || !split0) return false
        if (upload === 'no') return true
        const bytes = count * data.BYTES_PER_ELEMENT
        if (uses[upload]) { if (bound) sizes.set(bound, bytes); alloc(t, data, uses[upload], from, count); return true }
        if (upload !== 'nuevo') return false
        reserve(t, Math.max(sizes.get(bound) ?? 0, bytes), gl.DYNAMIC_DRAW)
        write(t, 0, data, from, count)
        return true
      }
      gl.bufferData = (t, what, use, from = 0, count = what.length) => {
        if (typeof what === 'number') { reserve(t, what, use); return }
        if (redone(t, what, from, count)) return
        if (t === gl.ARRAY_BUFFER && bound) sizes.set(bound, count * what.BYTES_PER_ELEMENT)
        alloc(t, what, use, from, count)
      }
      gl.bufferSubData = (t, at, data, from = 0, count = data.length) => { if (at !== 0 || !redone(t, data, from, count)) write(t, at, data, from, count) }
    }
    // `huesos`: cómo se suben los huesos de los cuerpos mientras se mide, que son una fila de su textura por cuerpo. `no`: quedan como
    // estaban (solo dice cuánto cuesta subirlos); `juntos`: todas las filas del cuadro en una sola escritura, antes del primer dibujo.
    const bones = query.get('huesos')
    if (bones) {
      const [write, storage] = [gl.texSubImage2D.bind(gl), gl.texStorage2D.bind(gl)]
      const wide = 512
      let [sheet, rows, kept] = [null, 0, null]
      gl.texStorage2D = (t, levels, format, w, h) => { if (format === gl.RGBA32F && w === wide) { sheet = gl.getParameter(gl.TEXTURE_BINDING_2D); kept = new Float32Array(wide * 4 * h); rows = 0 } storage(t, levels, format, w, h) }
      gl.texSubImage2D = (...args) => {
        const [, , x, y, w, h, , kind, data, from] = args
        if (!split0 || kind !== gl.FLOAT || x !== 0 || h !== 1 || w > wide || sheet === null || gl.getParameter(gl.TEXTURE_BINDING_2D) !== sheet) { write(...args); return }
        if (bones === 'no') return
        kept.set(data.subarray(from, from + w * 4), y * wide * 4)
        rows = Math.max(rows, y + 1)
      }
      flushBones = () => {
        if (rows === 0) return
        const old = gl.getParameter(gl.TEXTURE_BINDING_2D)
        gl.bindTexture(gl.TEXTURE_2D, sheet)
        write(gl.TEXTURE_2D, 0, 0, 0, wide, rows, gl.RGBA, gl.FLOAT, kept, 0)
        gl.bindTexture(gl.TEXTURE_2D, old)
        rows = 0
      }
    }
    // `techo=@139=0`: ese número del bloque `Frame` de la cámara (los lugares están en `gfx/pruebas/simulado.ts`, en bytes: van de a 4), con otro valor.
    // Prende y apaga algo en la misma carga: entre dos cargas iguales hay hasta 0,3 ms de diferencia.
    const frame = gl.bufferSubData.bind(gl)
    gl.bufferSubData = (t, at, data, from = 0, count = data.length - from) => {
      if (t !== gl.UNIFORM_BUFFER || at !== 0 || skipped[0] !== '@') { frame(t, at, data, from, count); return }
      const copy = data.slice(from, from + count)
      for (const pair of skipped.replace(/#.*/, '').split('@').filter(Boolean)) { const [where, value] = pair.split('=').map(Number); copy[where] = value }
      frame(t, at, copy)
    }
    const make = gl.createProgram.bind(gl)
    gl.createProgram = () => { const p = make(); names.set(p, naming); asked.set(p, performance.now()); return p }
    // El estreno de cada programa termina en un `finish`, que en Chrome no espera; `getError`, sí: ahí se ve cuánto tarda en armarlo.
    const finish = gl.finish.bind(gl)
    gl.finish = () => { const from = performance.now(); finish(); gl.getError(); const ms = Math.round(performance.now() - from); if (ms > 20) primed.push([program, ms, Math.round(from)]) }
    const ask = gl.getProgramParameter.bind(gl)
    gl.getProgramParameter = (p, what) => {
      const answer = ask(p, what)
      // Cuánto tardó en compilar cada programa: en Windows es lo que más se espera la primera vez.
      if (answer === true && asked.has(p)) { compiled[names.get(p) ?? '?'] = [Math.round(performance.now() - asked.get(p)), Math.round(performance.now())]; asked.delete(p) }
      return answer
    }
    wrap('useProgram', (p) => { current = p; program = p ? names.get(p) ?? '?' : '' })
    // Al salir de la escena, con todo dibujado, se lee cuántas veces se pintó cada píxel.
    wrap('bindFramebuffer', (_, f) => { if (counted !== null && sceneTarget !== null && f !== sceneTarget) { readLayers(); sceneTarget = null; counted = null } target = f })
    const wipe = gl.clear.bind(gl)
    gl.clear = (bits) => { wipe(bits); if (counted !== null && bits === 0x4100) { sceneTarget = target; gl.clearColor(1, 1, 1, 1); wipe(0x4000); gl.clearColor(0, 0, 0, 1) } }
    wrap('framebufferTextureLayer', (_t, _a, _x, _l, layer) => { if (target) depthOnly.set(target, layer) })
    for (const name of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']) {
      const own = gl[name].bind(gl)
      gl[name] = (...args) => { if (hidden()) return; mark(name === 'drawElementsInstanced' ? args[1] / 3 : 0); if (counted !== null && target === sceneTarget && target !== null) count1(own, args); else own(...emptied(name, args)) }
    }
    const multi = gl.getExtension('WEBGL_multi_draw')
    if (multi) {
      const own = multi.multiDrawElementsWEBGL.bind(multi)
      const seen = gl.getExtension.bind(gl)
      const copy = { multiDrawElementsWEBGL: (...args) => { if (hidden()) return; mark(); if (counted !== null && target === sceneTarget && target !== null) count1(own, args); else own(...emptied('multi', args)) } }
      gl.getExtension = (name) => (name === 'WEBGL_multi_draw' ? copy : seen(name))
    }
    // `espia`: en los cuadros largos, cuánto se fue en cada función de WebGL. Lo que falta es del juego.
    if (query.has('espia')) for (const name in gl) {
      if (typeof gl[name] !== 'function') continue
      const own = gl[name].bind(gl)
      gl[name] = (...args) => { const from = performance.now(); const answer = own(...args); spent[name] = (spent[name] ?? 0) + performance.now() - from; return answer }
    }
    return made
  }
  // El nombre del programa llega como un puntero a la memoria del módulo.
  const instantiate = WebAssembly.instantiate.bind(WebAssembly)
  WebAssembly.instantiate = async (module, imports) => {
    const own = imports?.env?.gl_program_new
    let memory = null
    // La prueba de rendimiento pide sus cuadros sin esperar al monitor; acá ya salen así, y se los cuenta.
    if (moments && imports?.env?.web_frame_pace) imports.env.web_frame_pace = () => {}
    if (own) imports.env.gl_program_new = (at, size, ...rest) => {
      naming = new TextDecoder().decode(new Uint8Array(memory.buffer).slice(at >>> 0, (at >>> 0) + size))
      return own(at, size, ...rest)
    }
    const instance = await instantiate(module, imports)
    memory = instance.exports.memory
    return instance
  }

  // — Los cuadros: uno detrás del otro, con a lo sumo dos en la placa —
  const channel = new MessageChannel()
  const native = window.requestAnimationFrame.bind(window)
  let callback = null
  let fences = []
  let clock = null
  let busy = []
  let whole = false
  let due = 0
  channel.port1.onmessage = () => {
    if (!callback) return
    if (race && performance.now() < due) { channel.port2.postMessage(0); return }
    if (gl) {
      fences = fences.filter((f) => {
        const s = gl.clientWaitSync(f, 0, 0)
        if (s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) return true
        gl.deleteSync(f)
        return false
      })
      if (fences.length >= 2) { channel.port2.postMessage(0); return }
      collect()
    }
    const run = callback
    callback = null
    const from = performance.now()
    if (whole && timer) start('cuadro')
    run(clock ?? from)
    stop()
    label = ''
    busy.push(performance.now() - from)
    if (query.has('espia') && performance.now() - from > 6 && slow.length < 60 && document.title.includes('·')) slow.push([Math.round(performance.now() - from), ...Object.entries(spent).filter(([, ms]) => ms > 0.5).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, ms]) => `${k} ${ms.toFixed(1)}`)])
    spent = {}
    if (race) {
      // Si llegó tarde, el próximo sale enseguida: como con la sincronía del monitor, pero sin su redondeo.
      due = Math.max(due + beat, from)
      const run = window.__amon?.run?.()
      if (run?.frames > 0 && !run.done) {
        const gap = intervals.length ? from - intervals[intervals.length - 1] : 0
        if (gap > 25 && stalls.length < 40) stalls.push({ ms: Math.round(gap), metres: Math.round(run.metres), before: [...recent] })
        intervals.push(from); work.push(performance.now() - from)
      }
      recent = [...recent.slice(-2), fresh.join(', ')]
      fresh = []
    }
    frames++
    if (gl) { fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)); gl.flush() }
    for (const f of after) f()
  }
  const after = new Set()
  // `correr=metros`: corre derecho a un ritmo parejo (`ritmo`, en cuadros por segundo), para ver los tirones. No se usa el del
  // monitor: con la pantalla apagada el navegador lo baja a uno por segundo.
  const race = query.has('correr')
  const beat = 1000 / Number(query.get('ritmo') ?? 180)
  const intervals = []
  const work = []
  const stalls = []
  let recent = []
  window.requestAnimationFrame = (f) => { callback = f; channel.port2.postMessage(0); return 0 }

  const send = (name, body) => fetch(`${query.get('a') ?? ''}/__salida/${encodeURIComponent(name)}`, { method: 'POST', body, mode: query.has('a') ? 'no-cors' : 'same-origin' })
  const sleep = (ms) => new Promise((done) => { setTimeout(done, ms) })
  /** Dónde mira el ojo mientras se mide. Un momento de un tramo queda quieto. */
  /** `volando=0.5`: en vez de quietos, cada momento va y viene esos segundos por su tramo, a la velocidad de la prueba. */
  const sway = query.has('volando') ? Number(query.get('volando') || 0.5) : 0
  const face = (v, yaw, spent = 0) => {
    if (!moments) window.__amon.look(v.x, v.y, v.z, yaw, v.pitch)
    else if (sway > 0) { const turn = (spent / 1000 / sway) % 2; window.__amon.show(v.leg, Math.min(v.at + sway * (turn < 1 ? turn : 2 - turn), v.lasts)) }
  }
  const count = (n) => new Promise((done) => { let left = n; const f = () => { if (--left <= 0) { after.delete(f); done() } }; after.add(f) })
  const until = async (test, ms) => { const from = performance.now(); while (!test()) { if (performance.now() - from > ms) return false; await sleep(50) } return true }
  const pick = (list, part) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] ?? 0

  const measure = async (v, ms) => {
    split0 = true
    const from = performance.now()
    const turn = () => { face(v, v.yaw + Math.sin((performance.now() - from) / 400) * 0.25, performance.now() - from) }
    after.add(turn)
    await count(5)
    // El cuadro entero: tiempo de pared, procesador y placa.
    ledger = new Map(); busy = []; each = []; frames = 0; whole = true
    const begin = performance.now()
    await sleep(ms)
    const wall = (performance.now() - begin) / frames
    const [cpu, cpu95, n] = [busy.reduce((a, b) => a + b, 0) / busy.length, pick(busy, 0.95), frames]
    whole = false
    await count(6)
    const gpu = (ledger.get('cuadro') ?? 0) / n
    const row = { wall, cpu, cpu95, gpu, gpu95: pick(each, 0.95), frames: n }
    if (query.has('partes')) {
      // `partes=corte`: se pinta un solo píxel, así que lo que queda en cada parte son sus vértices.
      if (query.get('partes') === 'corte') { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1) }
      ledger = new Map(); frames = 0; orders = {}; split = true
      await count(Number(query.get('cuadros') ?? 40))
      split = false
      gl.disable(gl.SCISSOR_TEST)
      const m = frames
      await count(6)
      row.orders = Object.fromEntries(Object.entries(orders).map(([k, n]) => [k, n / m]))
      row.parts = Object.fromEntries([...ledger].map(([k, t]) => [k, t / m]).sort((a, b) => b[1] - a[1]))
    }
    after.delete(turn)
    split0 = false
    return row
  }
  /**
   * El techo: el cuadro entero sin cada sistema, y a menos resolución. Se alterna con el completo, para que no engañe el resto de la
   * máquina. Las sombras de los faroles se guardan: después de `corte` o `sombras`, en la vista `noche`, conviene recargar.
   */
  const ceiling = async (v, ms) => {
    const time = async () => {
      ledger = new Map(); frames = 0; whole = true
      const from = performance.now()
      await sleep(ms)
      const [n, wall] = [frames, (performance.now() - from) / frames]
      whole = false
      await count(6)
      return { gpu: (ledger.get('cuadro') ?? 0) / n, wall }
    }
    const amon = window.__amon
    const rows = {}
    // Mirando de un lado al otro, igual que en la medición.
    const began = performance.now()
    const turn = () => { face(v, v.yaw + Math.sin((performance.now() - began) / 400) * 0.25, performance.now() - began) }
    after.add(turn)
    for (const name of query.get('techo').split(',')) {
      const [what, part] = name.split(':')
      const before = await time()
      // `corte`: las mismas órdenes y los mismos vértices, pero se pinta un solo píxel.
      if (part) amon.share(Number(part)); else if (what === 'corte') { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1) } else skipped = what
      await count(12)
      const without = await time()
      if (part) amon.share(Number(query.get('parte') ?? 1)); else if (what === 'corte') gl.disable(gl.SCISSOR_TEST); else skipped = ''
      await count(12)
      rows[name] = { before: before.gpu, without: without.gpu, wallBefore: before.wall, wall: without.wall }
    }
    after.delete(turn)
    return rows
  }
  /** Cuántas veces se pintó cada píxel de la escena, en total y por programa (sin la pasada que solo deja profundidad). En baja no hay. */
  const overdraw = async () => {
    const ask = async (name) => { layers = null; counted = name; await until(() => layers !== null, 5000); counted = null; return layers }
    met3d = new Set()
    const out = { '*': await ask('*') }
    for (const name of [...met3d]) out[name] = await ask(name)
    return out
  }
  const shoot = async (v, name) => {
    face(v, v.yaw)
    // El reloj, siempre los mismos pasos: el viento y las nubes quedan igual en todas las versiones.
    for (let i = 0; i < 40; i++) { clock += 50; await count(1) }
    await count(33)
    let picture = null
    const grab = () => { picture ??= document.querySelector('canvas.world').toDataURL('image/png') }
    after.add(grab)
    await count(1)
    after.delete(grab)
    await send(`${name}.png`, await (await fetch(picture)).blob())
  }

  /** En una partida de verdad: entra con un nombre y camina en círculos, con la interfaz, la red y los demás. */
  const play = async () => {
    await until(() => document.querySelector('.entry input[name=name]'), 60000)
    const field = document.querySelector('.entry input[name=name]')
    field.value = `medidor${Math.floor(Math.random() * 1000)}`
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await sleep(300)
    const began = performance.now()
    document.querySelector('.entry button[type=submit]').click()
    if (!await until(() => document.querySelector('.belt'), 180000)) { await send(`${plan}.json`, JSON.stringify({ error: 'no entró', screen: document.body.innerText.slice(0, 300) })); return }
    const out = { load: performance.now() - began, card: '', rows: {}, stats: {} }
    await sleep(Number(query.get('espera') ?? 3000))
    const { test } = window.__amon
    let yaw = 0
    const turn = setInterval(() => { yaw += 0.03; test.look(yaw, -0.03) }, 40)
    void test.press(1, 60000)
    for (const [name, on] of [['caminando', false], ['inventario', true]]) {
      if (on) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab', bubbles: true }))
      ledger = new Map(); busy = []; each = []; frames = 0; whole = true
      const begin = performance.now()
      await sleep(Number(query.get('rato') ?? 6000))
      out.rows[name] = { wall: (performance.now() - begin) / frames, cpu: busy.reduce((a, b) => a + b, 0) / busy.length, cpu95: pick(busy, 0.95), cpu99: pick(busy, 0.99), worst: Math.max(...busy), gpu: (ledger.get('cuadro') ?? 0) / frames, gpu95: pick(each, 0.95), frames }
      out.stats[name] = window.__amon.stats()
      whole = false
      await count(6)
    }
    clearInterval(turn)
    await send(`${plan}.json`, JSON.stringify(out, null, 1))
    document.title = `${plan} · listo`
  }

  const go = async () => {
    if (!moments && !query.has('volar')) { await play(); return }
    const { views } = moments ? { views: [] } : await (await fetch(`/__vistas.json?${new URLSearchParams({ semilla: query.get('semilla') ?? '7', mapa: query.get('mapa') ?? '4096', vistas: query.get('vistas') ?? '' })}`)).json()
    const out = { agent: navigator.userAgent, screen: [screen.width, screen.height], load: 0, card: '', timer: false, rows: {}, stats: {} }
    const began = performance.now()
    if (!await until(() => (moments ? window.__amon?.bench()?.load?.playable != null : window.__amon?.marks?.playable), 180000)) { await send(`${plan}.json`, JSON.stringify({ error: 'no cargó', marks: window.__amon?.marks })); return }
    out.load = performance.now() - began
    out.timer = timer !== null
    out.changed = [...window.__hechos ?? []]
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    out.card = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ''
    if (race) {
      await until(() => window.__amon.run().done, 240000)
      const gaps = intervals.slice(1).map((t, i) => t - intervals[i])
      out.run = { ...window.__amon.run(), usual: pick(gaps, 0.5), p95: pick(gaps, 0.95), p99: pick(gaps, 0.99), p999: pick(gaps, 0.999), worst: Math.max(...gaps), over12: gaps.filter((g) => g > 12).length, over20: gaps.filter((g) => g > 20).length, over34: gaps.filter((g) => g > 34).length, work: pick(work, 0.5), work99: pick(work, 0.99), workWorst: Math.max(...work), count: gaps.length, stalls }
      await send(`${plan}.json`, JSON.stringify(out, null, 1))
      document.title = `${plan} · listo`
      return
    }
    const shots = query.has('fotos')
    // `ajustes=6:2`: opciones cambiadas jugando, por número (`Opt` en `ui/options.blood`).
    for (const pair of (query.get('ajustes') ?? '').split(',').filter(Boolean)) window.__amon.setting(...pair.split(':').map(Number))
    // `parte=0.77`: cuánto del lado se dibuja; el suavizado temporal completa el resto.
    if (query.has('parte')) window.__amon.share(Number(query.get('parte')))
    if (moments) for (const [leg, { name, lasts }] of window.__amon.bench().legs.entries()) for (const part of moments) views.push({ name: `${name} ${part}`, leg, at: lasts * part, lasts })
    const still = performance.now()
    let n = 0
    for (const v of views) {
      document.title = `${plan} · ${v.name}`
      if (shots) clock ??= still
      if (moments) window.__amon.show(v.leg, v.at)
      else {
        window.__amon.time(v.day ?? Number(query.get('hora') ?? 0.42))
        for (const piece of v.stand ?? []) window.__amon.stand(...piece)
        window.__amon.hold(v.hold ?? -1, 0)
        window.__amon.look(v.x, v.y, v.z, v.yaw, v.pitch)
      }
      await sleep(300)
      await until(() => (moments ? window.__amon.rest() : window.__amon.settled()), 15000)
      // El suelo con relieve termina de compilar jugando.
      if (n++ === 0) await sleep(Number(query.get('espera') ?? 1500))
      await count(20)
      if (shots) await shoot(v, `${plan}-${v.name}`)
      else {
        out.rows[v.name] = await measure(v, Number(query.get('rato') ?? 1200))
        out.stats[v.name] = window.__amon.stats() ?? { calls: 0, triangles: 0 }
        if (query.has('techo')) out.rows[v.name].ceiling = await ceiling(v, Number(query.get('rato') ?? 1200) / 2)
        if (query.has('capas')) out.rows[v.name].layers = await overdraw()
        if (query.has('reparto')) out.stats[v.name].tally = window.__amon.tally().text
      }
    }
    out.primed = primed
    out.slow = slow
    out.compiled = Object.fromEntries(Object.entries(compiled).sort((a, b) => b[1][1] - a[1][1]).slice(0, 60))
    await send(`${plan}${shots ? '-fotos' : ''}.json`, JSON.stringify(out, null, 1))
    document.title = `${plan} · listo`
    // `cola=a,b`: sigue solo con las otras pruebas, cada una con su `cambio` y su nombre.
    // El juego lee la dirección sin decodificar: las comas de `tramos` van tal cual.
    const plain = () => query.toString().replaceAll('%2C', ',').replaceAll('%3A', ':')
    const [next, ...later] = (query.get('cola') ?? '').split(',').filter(Boolean)
    if (next) {
      // `parte:0.77` en la cola cambia la resolución en lugar de un shader; `subir:no`, esa opción, y queda puesta para las que siguen.
      const [what, part] = next.split(':')
      // `version:ahora`: lo mismo en otra de las versiones servidas; el resultado lleva su nombre, y con `version:ahora:2`, `ahora-2`.
      if (what === 'version') {
        const [, , again] = next.split(':')
        query.set('medir', again ? `${part}-${again}` : part)
        query.set('cola', later.join())
        location.href = `/${part}/?${plain()}`
        return
      }
      for (const [key, value] of [['medir', part === undefined ? next : what === 'parte' ? `${plan.replace(/-\d+$/, '')}-${Math.round(Number(part) * 100)}` : `${what}-${part}`], part ? [what, part] : ['cambio', next], ['cola', later.join()]]) query.set(key, value)
      location.search = plain()
      return
    }
    // Terminó: que la placa descanse.
    window.requestAnimationFrame = native
    callback = null
  }
  addEventListener('load', () => { void go() })
})()

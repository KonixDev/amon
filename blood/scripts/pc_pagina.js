/**
 * Lo que `pc.ts` mete en la página antes del juego, solo para medir: la pantalla del tamaño que se pida, los cuadros sin
 * esperar al monitor, el reloj de la placa por pasada y las capturas con la hora clavada. Manda todo a `pc.ts`.
 */
(() => {
  const query = new URLSearchParams(location.search)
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
  /** Programas que dibujaron por primera vez en este cuadro: ahí la placa termina de prepararlos, y puede trabarse. */
  const met = new Set()
  let fresh = []
  const mark = () => {
    const full = (target !== null && depthOnly.has(target) ? 'sombra · ' : '') + program
    if (!met.has(current)) { met.add(current); fresh.push(full) }
    if (!split || !timer) return
    const next = (target !== null && depthOnly.has(target) ? `sombra ${depthOnly.get(target)} · ` : '') + program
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
    wrap('bindFramebuffer', (_, f) => { target = f })
    wrap('framebufferTextureLayer', (_t, _a, _x, _l, layer) => { if (target) depthOnly.set(target, layer) })
    for (const name of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']) wrap(name, mark)
    const multi = gl.getExtension('WEBGL_multi_draw')
    if (multi) {
      const own = multi.multiDrawElementsWEBGL.bind(multi)
      const seen = gl.getExtension.bind(gl)
      const copy = { multiDrawElementsWEBGL: (...args) => { mark(); own(...args) } }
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
  const count = (n) => new Promise((done) => { let left = n; const f = () => { if (--left <= 0) { after.delete(f); done() } }; after.add(f) })
  const until = async (test, ms) => { const from = performance.now(); while (!test()) { if (performance.now() - from > ms) return false; await sleep(50) } return true }
  const pick = (list, part) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] ?? 0

  const measure = async (v, ms) => {
    const amon = window.__amon
    const from = performance.now()
    const turn = () => { amon.look(v.x, v.y, v.z, v.yaw + Math.sin((performance.now() - from) / 400) * 0.25, v.pitch) }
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
      ledger = new Map(); frames = 0; split = true
      await count(40)
      split = false
      const m = frames
      await count(6)
      row.parts = Object.fromEntries([...ledger].map(([k, t]) => [k, t / m]).sort((a, b) => b[1] - a[1]))
    }
    after.delete(turn)
    return row
  }
  const shoot = async (v, name) => {
    const amon = window.__amon
    amon.look(v.x, v.y, v.z, v.yaw, v.pitch)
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
    if (!query.has('volar')) { await play(); return }
    const { views } = await (await fetch(`/__vistas.json?${new URLSearchParams({ semilla: query.get('semilla') ?? '7', mapa: query.get('mapa') ?? '4096', vistas: query.get('vistas') ?? '' })}`)).json()
    const out = { agent: navigator.userAgent, screen: [screen.width, screen.height], load: 0, card: '', timer: false, rows: {}, stats: {} }
    const began = performance.now()
    if (!await until(() => window.__amon?.marks?.playable, 180000)) { await send(`${plan}.json`, JSON.stringify({ error: 'no cargó', marks: window.__amon?.marks })); return }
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
    const still = performance.now()
    let n = 0
    for (const v of views) {
      document.title = `${plan} · ${v.name}`
      window.__amon.time(v.day ?? Number(query.get('hora') ?? 0.42))
      for (const piece of v.stand ?? []) window.__amon.stand(...piece)
      window.__amon.hold(v.hold ?? -1, 0)
      if (shots) clock ??= still
      window.__amon.look(v.x, v.y, v.z, v.yaw, v.pitch)
      await sleep(300)
      await until(() => window.__amon.settled(), 15000)
      // El suelo con relieve termina de compilar jugando.
      if (n++ === 0) await sleep(Number(query.get('espera') ?? 1500))
      await count(20)
      if (shots) await shoot(v, `${plan}-${v.name}`)
      else {
        out.rows[v.name] = await measure(v, Number(query.get('rato') ?? 1200))
        out.stats[v.name] = window.__amon.stats()
        if (query.has('reparto')) out.stats[v.name].tally = window.__amon.tally().text
      }
    }
    out.primed = primed
    out.slow = slow
    out.compiled = Object.fromEntries(Object.entries(compiled).sort((a, b) => b[1][1] - a[1][1]).slice(0, 60))
    await send(`${plan}${shots ? '-fotos' : ''}.json`, JSON.stringify(out, null, 1))
    document.title = `${plan} · listo`
    // `cola=a,b`: sigue solo con las otras pruebas, cada una con su `cambio` y su nombre.
    const [next, ...later] = (query.get('cola') ?? '').split(',').filter(Boolean)
    if (next) {
      // `parte:0.77` en la cola cambia la resolución en lugar de un shader.
      const [what, part] = next.split(':')
      for (const [key, value] of [['medir', part ? `${plan.replace(/-\d+$/, '')}-${Math.round(Number(part) * 100)}` : next], part ? [what, part] : ['cambio', next], ['cola', later.join()]]) query.set(key, value)
      location.search = query.toString()
      return
    }
    // Terminó: que la placa descanse.
    window.requestAnimationFrame = native
    callback = null
  }
  addEventListener('load', () => { void go() })
})()

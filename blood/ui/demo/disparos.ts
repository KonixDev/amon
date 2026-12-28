/**
 * Los disparos como los oye el jugador: servidor Blood y dos Chrome. Ana tira y recarga con las seis armas; Beto la escucha de lejos.
 * Se graba la pantalla de los dos con el sonido que de verdad sale del juego, y se mide.
 *
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<cliente>] bun blood/ui/demo/disparos.ts <carpeta> [--lejos=90] [--casa] [--medir] [pistola fusil …]
 *
 * Deja `cerca.mp4` y `lejos.mp4` (solo los .wav con `--medir`), y por arma: volumen de un tiro suelto y de toda la tanda (LUFS del
 * tramo más fuerte de 0,4 s; en una ráfaga entran tres o cuatro tiros), pico verdadero, muestras en el tope y decibeles que asoma sobre el viento. `--casa` encierra a Ana en un cuarto de piedra. Con una versión de antes saca lo mismo.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { createWorld, heightAt } = await import('../../../tools/mundo.ts')
const { TestServer, check, closeAll, look, lookAt, openChrome, scenario, select, submitEntry, use, waitForGame } = await import('../../../tools/e2e/src/lib.ts')
const { findPlace } = await import('../../../tools/e2e/src/lugar.ts')

const words = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const folder = resolve(words[0] ?? '/tmp/amon-disparos')
const only = words.slice(1)
const flag = (name: string): string | undefined => process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
const away = Number(flag('lejos')?.split('=')[1] ?? 90)
const silent = flag('medir') !== undefined
mkdirSync(folder, { recursive: true })

interface Gun { name: string; item: number; full: number; reload: number; auto?: number; gap: number }
/** `gap`: ms entre tiros sueltos; `auto`: ms de ráfaga. */
const GUNS: readonly Gun[] = [
  { name: 'pistola', item: 5, full: 12, reload: 2000, gap: 420 },
  { name: 'cano', item: 22, full: 1, reload: 2000, gap: 900 },
  { name: 'subfusil', item: 24, full: 24, reload: 2400, auto: 900, gap: 500 },
  { name: 'fusil', item: 52, full: 30, reload: 3000, auto: 900, gap: 500 },
  { name: 'escopeta', item: 23, full: 2, reload: 2800, gap: 950 },
  { name: 'cerrojo', item: 25, full: 5, reload: 3200, gap: 1700 },
]
const guns = GUNS.filter((g) => only.length === 0 || only.includes(g.name))

const RATE = 48_000
/** `PieceKind` de lo que se construye: cimiento, pared y piso, que hace de techo. */
const FOUNDATION = 1, WALL = 2, FLOOR = 7
interface Chunk { at: number; data: string }
interface Hooks { __audio: Chunk[]; __amon: { test: { reload: () => void; hold: (ms: number) => Promise<void> } } }

/** Guarda lo que el juego le manda al parlante, ya mezclado, con la hora de cada pedazo. */
const tap = (page: Page): Promise<void> => page.addInitScript(() => {
  const out: Chunk[] = []
  Object.assign(window, { __audio: out })
  const code = `registerProcessor('oido', class extends AudioWorkletProcessor {
    constructor() { super(); this.buf = new Float32Array(9600); this.n = 0 }
    process([input]) {
      if (this.n === 0) this.from = currentTime
      for (let i = 0; i < 128; i++) { this.buf[this.n++] = input[0]?.[i] ?? 0; this.buf[this.n++] = input[1]?.[i] ?? input[0]?.[i] ?? 0 }
      if (this.n >= 9600) { this.port.postMessage({ from: this.from, data: this.buf.slice() }); this.n = 0 }
      return true
    } })`
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode | AudioParam, ...rest: number[]) => AudioNode
  AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode | AudioParam, ...rest: number[]) {
    if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      const context = this.context
      void context.audioWorklet.addModule(url).then(() => {
        const ear = new AudioWorkletNode(context, 'oido', { channelCount: 2, channelCountMode: 'explicit', numberOfOutputs: 1 })
        ear.port.onmessage = ({ data }: MessageEvent<{ from: number; data: Float32Array }>) => {
          const bytes = new Uint8Array(data.data.buffer)
          let text = ''
          for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
          out.push({ at: Date.now() / 1000 - (context.currentTime - data.from), data: btoa(text) })
        }
        connect.call(this, ear)
        connect.call(ear, context.destination)
      })
    }
    return connect.call(this, to, ...rest)
  } as typeof AudioNode.prototype.connect
})

interface Film { name: string; start: number; frames: { data: string; at: number }[]; sound: Float32Array<ArrayBuffer> }
/** Graba una página y su sonido mientras pasa `act`. */
async function film(page: Page, name: string, act: () => Promise<void>): Promise<Film> {
  const frames: Film['frames'] = []
  const cdp = await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
    frames.push({ data: f.data, at: f.metadata.timestamp ?? 0 })
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
  })
  await page.evaluate(() => { (window as unknown as Hooks).__audio.length = 0 })
  if (!silent) await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: 960, maxHeight: 540, everyNthFrame: 1 })
  await act()
  if (!silent) await cdp.send('Page.stopScreencast')
  const chunks = await page.evaluate(() => (window as unknown as Hooks).__audio.splice(0))
  if (chunks.length === 0) throw new Error(`${name}: no salió ningún sonido`)
  const start = chunks[0]!.at
  const parts = chunks.map((c) => new Float32Array(new Uint8Array(Buffer.from(c.data, 'base64')).buffer))
  // Con la máquina cargada se pierden pedazos: el que llega corrido más de 25 ms va a su hora, y lo que falta queda en silencio.
  const places: number[] = []
  let at = 0
  for (const [k, c] of chunks.entries()) {
    const due = Math.round((c.at - start) * RATE) * 2
    if (due - at > RATE * 0.05) at = due
    places.push(at)
    at += parts[k]!.length
  }
  const sound = new Float32Array(at)
  for (const [k, p] of parts.entries()) sound.set(p, places[k]!)
  return { name, start, frames, sound }
}

function save({ name, start, frames, sound }: Film): void {
  const wav = join(folder, `${name}.wav`)
  Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', wav], { stdin: new Uint8Array(sound.buffer) })
  if (frames.length === 0) return
  const raw = join(folder, `cuadros-${name}`)
  rmSync(raw, { recursive: true, force: true })
  mkdirSync(raw, { recursive: true })
  const list: string[] = []
  for (const [k, f] of frames.entries()) {
    writeFileSync(join(raw, `${k}.jpg`), Buffer.from(f.data, 'base64'))
    list.push(`file '${k}.jpg'`, `duration ${Math.max((frames[k + 1]?.at ?? f.at + 0.033) - f.at, 0.001).toFixed(4)}`)
  }
  writeFileSync(join(raw, 'lista.txt'), list.join('\n'))
  const made = Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-i', join(raw, 'lista.txt'), '-itsoffset', (start - frames[0]!.at).toFixed(3), '-i', wav,
    '-vf', 'fps=30,scale=960:-2', '-c:v', 'libx264', '-crf', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', join(folder, `${name}.mp4`)])
  rmSync(raw, { recursive: true, force: true })
  check(`video de ${name}`, made.exitCode === 0, `${frames.length} cuadros`)
}

/** Volumen y pico de un tramo, con el medidor de ffmpeg (EBU R128). */
function measure(sound: Float32Array<ArrayBuffer>, from: number, to: number): { loud: number; peak: number; full: number } {
  const cut = sound.slice(Math.max(0, Math.round(from * RATE)) * 2, Math.round(to * RATE) * 2)
  // El medidor necesita 0,4 s antes de dar el primer número.
  const part = new Float32Array(cut.length + RATE)
  part.set(cut, RATE)
  const log = Bun.spawnSync(['ffmpeg', '-hide_banner', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', '-af', 'ebur128=peak=true:framelog=verbose', '-v', 'verbose', '-f', 'null', '-'], { stdin: new Uint8Array(part.buffer) }).stderr.toString()
  const loud = Math.max(...[...log.matchAll(/ M:\s*(-?[\d.]+)/g)].map((m) => Number(m[1])))
  const peak = Number(/Peak:\s*(-?[\d.]+) dBFS/.exec(log)?.[1] ?? NaN)
  return { loud, peak, full: part.reduce((n, v) => n + (Math.abs(v) >= 0.999 ? 1 : 0), 0) }
}

/** Cuánto asoma el tiro sobre el fondo, arriba de 300 Hz: el tramo de 50 ms más fuerte contra lo que suena la mitad del tiempo. */
function standOut(sound: Float32Array<ArrayBuffer>, from: number): number {
  const high = Bun.spawnSync(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', '-af', 'highpass=f=300,highpass=f=300', '-ac', '1', '-f', 'f32le', '-'], { stdin: new Uint8Array(sound.buffer) }).stdout
  const s = new Float32Array(new Uint8Array(high).buffer), step = RATE / 20
  const levels = Array.from({ length: Math.floor(s.length / step) }, (_, i) => 10 * Math.log10(s.subarray(i * step, (i + 1) * step).reduce((e, v) => e + v * v, 0) / step + 1e-12))
  const first = Math.max(0, Math.floor(from * 20))
  return Math.max(...levels.slice(first, first + 9)) - levels.toSorted((a, b) => a - b)[levels.length >> 1]!
}

const SEED = 7, SIZE = 2048
const server = new TestServer(SEED, SIZE)
await scenario('disparos', [server], async () => {
  const world = createWorld({ seed: SEED, size: SIZE })
  const place = findPlace(world)
  const outward = Math.atan2(-place.away.x, -place.away.z)
  const kit = createInventory(30)
  guns.forEach((g, i) => { kit[i] = { item: g.item as never, count: 1, extra: g.full } })
  for (const [k, [ammo, count]] of ([[7, 100], [27, 100], [26, 20]] as const).entries()) kit[10 + k] = { item: ammo, count, extra: 0 }
  // El que escucha, a un costado de la línea de tiro.
  const far = { x: place.x + place.away.x * away * 0.5 + place.away.z * away * 0.866, z: place.z + place.away.z * away * 0.5 - place.away.x * away * 0.866 }
  const floor = heightAt(world, place.x, place.z)
  server.seedPlayers([
    { name: 'Ana', at: { x: place.x, y: floor + (flag('casa') ? 0.75 : 0.3), z: place.z, yaw: outward }, inventory: kit },
    { name: 'Beto', at: { ...far, y: heightAt(world, far.x, far.z) + 0.5, yaw: outward }, inventory: createInventory(30) },
  ])
  if (flag('casa')) {
    await server.start()
    await server.stop('SIGTERM')
    const db = new Database(join(server.dir, 'world.sqlite'))
    const meta = (key: string): number => (db.query('SELECT value FROM meta WHERE key = ?').get(key) as { value: number }).value
    let next = meta('nextId')
    const add = (piece: number, x: number, y: number, z: number, yaw: number): void => {
      db.run('INSERT INTO pieces (id, piece, tier, x, y, z, yaw, hp, owner, state, placed_at, items, extra) VALUES (?, ?, 2, ?, ?, ?, ?, 500, 1, 0, ?, ?, ?)', [next++, piece, x, y, z, yaw, meta('worldMs'), '[]', '{}'])
    }
    // Dos por dos cimientos, cerrados y con techo.
    const y = floor + 0.1, top = y + 0.3
    for (const x of [-1.5, 1.5]) for (const z of [-1.5, 1.5]) { add(FOUNDATION, place.x + x, y, place.z + z, 0); add(FLOOR, place.x + x, top + 3, place.z + z, 0) }
    for (const k of [-1.5, 1.5]) for (const side of [-3, 3]) { add(WALL, place.x + k, top, place.z + side, 0); add(WALL, place.x + side, top, place.z + k, Math.PI / 2) }
    db.run("UPDATE meta SET value = ? WHERE key = 'nextId'", [next])
    db.close()
  }
  await server.start()
  server.command('time 12')
  const host = `localhost:${server.port}`
  const [ana, beto] = await Promise.all(['Ana', 'Beto'].map(async (name, k) => {
    const page = await openChrome(name, host, k + 1, { width: 960, height: 540 })
    await tap(page)
    await page.goto(`http://${host}/?prueba=1&calidad=media`)
    await submitEntry(page, name)
    await waitForGame(page, name, 90_000)
    await page.mouse.click(480, 150)
    return page
  })) as [Page, Page]
  // Las tomas de armas llegan después de entrar.
  await ana.waitForTimeout(4000)
  await lookAt(beto, place.x, floor + 1.2, place.z)
  const marks: { name: string; from: number; to: number }[] = []
  const play = async (): Promise<void> => {
    for (const [slot, gun] of guns.entries()) {
      await select(ana, slot)
      await look(ana, outward, 0.02)
      await ana.waitForTimeout(500)
      const from = Date.now() / 1000
      if (gun.auto) {
        await use(ana)
        await ana.waitForTimeout(gun.gap)
        await ana.evaluate((ms) => (window as unknown as Hooks).__amon.test.hold(ms), gun.auto)
      } else for (let k = 0; k < Math.min(3, gun.full); k++) { await use(ana); await ana.waitForTimeout(gun.gap) }
      await ana.waitForTimeout(300)
      marks.push({ name: gun.name, from, to: Date.now() / 1000 })
      await ana.waitForTimeout(1100)
      await ana.evaluate(() => { (window as unknown as Hooks).__amon.test.reload() })
      await ana.waitForTimeout(gun.reload + 350)
    }
  }
  let done: Promise<void> | null = null
  const films = await Promise.all([film(ana, 'cerca', () => (done ??= play())), film(beto, 'lejos', () => (done ??= play()))])
  await closeAll()
  const report: Record<string, Record<string, ReturnType<typeof measure> & { one: number; over: number }>> = {}
  for (const f of films) {
    save(f)
    const late = f.name === 'lejos' ? away / 343 : 0
    report[f.name] = Object.fromEntries(marks.map((m) => {
      const from = m.from - f.start + late - 0.03
      // El primer tiro va siempre suelto: es lo que se compara entre armas.
      return [m.name, { ...measure(f.sound, from, m.to - f.start + late + 0.5), one: measure(f.sound, from, from + 0.45).loud, over: standOut(f.sound, from) }]
    }))
    for (const [name, m] of Object.entries(report[f.name]!)) console.log(`${f.name.padEnd(6)} ${name.padEnd(9)} un tiro ${m.one.toFixed(1)}   tanda ${m.loud.toFixed(1)} LUFS   pico ${m.peak.toFixed(1)} dBFS   en el tope ${m.full}   sobre el viento ${m.over.toFixed(1)} dB`)
    const all = Object.values(report[f.name]!).map((m) => m.one)
    check(`${f.name}: un tiro de cada arma suena parejo (menos de 5 dB)`, Math.max(...all) - Math.min(...all) < 5, +(Math.max(...all) - Math.min(...all)).toFixed(1))
    check(`${f.name}: cada arma se oye sobre el viento (8 dB o más)`, Object.values(report[f.name]!).every((m) => m.over >= 8), +Math.min(...Object.values(report[f.name]!).map((m) => m.over)).toFixed(1))
    check(`${f.name}: sin saturar`, Object.values(report[f.name]!).every((m) => m.full === 0 && m.peak <= -0.1))
  }
  writeFileSync(join(folder, 'medidas.json'), JSON.stringify({ away, casa: flag('casa') !== undefined, marks: marks.map((m) => ({ ...m, from: m.from - films[0]!.start, to: m.to - films[0]!.start })), report }, null, 2))
})

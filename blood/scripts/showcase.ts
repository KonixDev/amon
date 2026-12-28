/**
 * Showcases reproducibles desde la terminal: arma videos MP4 listos para X y fotos fijas del mismo recorrido.
 * Se dibuja cuadro por cuadro con el reloj clavado, así ningún tirón de la máquina sale en el video.
 *
 *   bun blood/scripts/showcase.ts <nombre|todos> --formato 16:9|1:1|4:5|9:16 --salida <carpeta>
 *
 * Opciones:
 *   --formato 16:9        16:9, 1:1, 4:5 o 9:16 (varios separados por coma)
 *   --salida <carpeta>    adónde va todo (por defecto `showcases/`)
 *   --recorridos <json>   archivo de recorridos (por defecto `blood/scripts/showcases.json`)
 *   --calidad high        low, medium, high o ultra
 *   --fps 60
 *   --marca               marca «AMON» chica, con la tipografía del juego
 *   --sin-fotos           no guarda las fotos fijas
 *   --antes <cliente> --ahora <cliente>   compara dos versiones: mitad antes y mitad ahora (`--comparar mitad`) o
 *                                         por tramos alternados (`--comparar alternado`). Si falta `--ahora`, usa blood/dist/client.
 *
 * El archivo de recorridos tiene:
 *   { "seed": 7, "size": 4096, "routes": [
 *     { "name": "cueva", "weather": "auto", "cast": "torch", "seconds": 5, "hour": 0.42,
 *       "points": [[x, y, z, mirarX, mirarY, mirarZ], ...] },
 *     { "name": "biomas", "weather": "auto", "cast": "none", "scenes": [
 *       { "seconds": 1.5, "hour": 0.42, "points": [...] }, ... ] } ] }
 *   `hourEnd` hace que la hora cambie a lo largo del recorrido; `sound` agrega una pista AAC si el archivo existe.
 *   `cast`: none/nada, house/casa, fight/pelea, torch/antorcha. `weather`: auto, clear/despejado, cloudy/nublado, storm/tormenta.
 */
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

type Point = [number, number, number, number, number, number]
interface Scene { name?: string; seconds: number; hour: number; hourEnd?: number; points: Point[] }
interface Route {
  name: string
  weather?: string
  cast?: string
  sound?: string
  seconds?: number
  hour?: number
  hourEnd?: number
  points?: Point[]
  scenes?: Scene[]
}
interface RouteFile { seed: number; size: number; routes: Route[] }

const FORMATS: Record<string, { width: number; height: number; folder: string }> = {
  '16:9': { width: 1920, height: 1080, folder: '16x9' },
  '1:1': { width: 1080, height: 1080, folder: '1x1' },
  '4:5': { width: 1080, height: 1350, folder: '4x5' },
  '9:16': { width: 1080, height: 1920, folder: '9x16' },
}
const MAX_BYTES = 512 * 1024 * 1024
const MAX_SECONDS = 140

const rawArgs = process.argv.slice(2)
const opts = new Map<string, string | true>()
const positional: string[] = []
for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i]!
  if (!arg.startsWith('--')) { positional.push(arg); continue }
  const name = arg.slice(2)
  if (name === 'marca' || name === 'sin-fotos' || name === 'ayuda' || name === 'help') opts.set(name, true)
  else {
    const value = rawArgs[++i]
    if (value === undefined || value.startsWith('--')) throw new Error(`falta el valor de --${name}`)
    opts.set(name, value)
  }
}
const text = (name: string, fallback: string): string => { const v = opts.get(name); return typeof v === 'string' ? v : fallback }
const flag = (name: string): boolean => opts.get(name) === true

if (flag('ayuda') || flag('help')) {
  console.log(`Uso: bun blood/scripts/showcase.ts <nombre|todos> [--formato 16:9|1:1|4:5|9:16] [--salida <carpeta>]
  Opciones: --recorridos <json> --calidad low|medium|high|ultra --fps 60 --marca --sin-fotos
            --antes <carpeta de cliente> [--ahora <carpeta>] [--comparar mitad|alternado]`)
  process.exit(0)
}

const target = positional[0] ?? 'todos'
const formats = text('formato', '16:9').split(',').map((s) => s.trim())
for (const format of formats) if (!FORMATS[format]) throw new Error(`formato desconocido: ${format}. Hay: ${Object.keys(FORMATS).join(', ')}`)
const outDir = resolve(text('salida', 'showcases'))
const fps = Math.max(1, Math.floor(Number(text('fps', '60')) || 60))
const quality = text('calidad', 'high')
if (!['low', 'medium', 'high', 'ultra'].includes(quality)) throw new Error(`calidad desconocida: ${quality}`)
const dataFile = resolve(text('recorridos', join(import.meta.dir, 'showcases.json')))
const nowClient = resolve(text('ahora', join(import.meta.dir, '../dist/client')))
const beforeArg = opts.get('antes')
const beforeClient = typeof beforeArg === 'string' ? resolve(beforeArg) : null
const compareMode = text('comparar', 'mitad')
if (!['mitad', 'alternado'].includes(compareMode)) throw new Error(`--comparar: mitad o alternado (no ${compareMode})`)
const withMark = flag('marca')
const withPhotos = !flag('sin-fotos')

const data = JSON.parse(readFileSync(dataFile, 'utf8')) as RouteFile
if (!data || !Array.isArray(data.routes) || data.routes.length === 0) throw new Error(`no hay recorridos en ${dataFile}`)
const routes = target === 'todos' ? data.routes : data.routes.filter((r) => r.name === target)
if (routes.length === 0) throw new Error(`no hay recorrido ${target}. Hay: ${data.routes.map((r) => r.name).join(', ')}`)

function scenesOf(route: Route): Scene[] {
  if (route.scenes && route.scenes.length > 0) {
    return route.scenes.map((s) => {
      if (!(s.seconds > 0) || s.points === undefined || s.points.length < 2) throw new Error(`${route.name}: escena con segundos o puntos inválidos`)
      return s
    })
  }
  if (!(route.seconds !== undefined && route.seconds > 0) || route.points === undefined || route.points.length < 2) throw new Error(`${route.name}: faltan seconds y points`)
  return [{ seconds: route.seconds, hour: route.hour ?? 0.42, hourEnd: route.hourEnd, points: route.points }]
}

const mapCast = (value: string | undefined): string => {
  const v = (value ?? 'none').toLowerCase()
  if (v === 'house' || v === 'casa') return 'casa'
  if (v === 'fight' || v === 'pelea') return 'pelea'
  if (v === 'torch' || v === 'antorcha') return 'antorcha'
  return 'nada'
}
const mapWeather = (value: string | undefined): string => {
  const v = (value ?? 'auto').toLowerCase()
  if (v === 'clear' || v === 'despejado' || v === 'claro') return 'despejado'
  if (v === 'cloudy' || v === 'nublado') return 'nublado'
  if (v === 'storm' || v === 'tormenta') return 'tormenta'
  return 'auto'
}

const ffmpeg = Bun.which('ffmpeg')
if (ffmpeg === null) {
  console.error(`Falta ffmpeg para armar los MP4.
  macOS:        brew install ffmpeg
  Debian/Ubuntu: sudo apt install ffmpeg
  Fedora:       sudo dnf install ffmpeg
  Windows:      winget install Gyan.FFmpeg
Luego volvé a correr el comando.`)
  process.exit(1)
}
for (const [label, folder] of [['ahora', nowClient], ...(beforeClient ? [['antes', beforeClient] as const] : [])] as const) {
  if (!existsSync(join(folder, 'client.wasm'))) throw new Error(`${label}: en ${folder} no hay un cliente armado (bun blood/scripts/build.ts)`)
}

/** Catmull-Rom: pasa por todos los puntos sin quiebres. `t` de 0 a 1. */
function along(points: readonly Point[], t: number): Point {
  const last = points.length - 1
  if (last <= 0) return [...points[0]!] as Point
  const at = Math.min(Math.max(t, 0), 1) * last
  const i = Math.min(Math.floor(at), last - 1)
  const k = at - i
  const b = points[i]!
  const c = points[i + 1]!
  const a = i > 0 ? points[i - 1]! : b.map((v, j) => 2 * v - c[j]!) as Point
  const d = i + 2 <= last ? points[i + 2]! : c.map((v, j) => 2 * v - b[j]!) as Point
  const k2 = k * k, k3 = k2 * k
  const out: number[] = []
  for (let j = 0; j < 6; j++) {
    const av = a[j]!, bv = b[j]!, cv = c[j]!, dv = d[j]!
    out.push(0.5 * (2 * bv + (-av + cv) * k + (2 * av - 5 * bv + 4 * cv - dv) * k2 + (-av + 3 * bv - 3 * cv + dv) * k3))
  }
  return out as Point
}

interface Shot { x: number; y: number; z: number; yaw: number; pitch: number; hour: number; lookHour: boolean }
function shotAt(scenes: readonly Scene[], seconds: number): Shot {
  let left = Math.max(seconds, 0)
  let scene = scenes[scenes.length - 1]!
  for (const s of scenes) { if (left <= s.seconds) { scene = s; break } left -= s.seconds }
  const t = Math.min(Math.max(left / scene.seconds, 0), 1)
  const p = along(scene.points, t)
  const dx = p[3] - p[0], dy = p[4] - p[1], dz = p[5] - p[2]
  let hour = scene.hour
  if (scene.hourEnd !== undefined) {
    let delta = scene.hourEnd - scene.hour
    if (delta < 0) delta += 1
    hour = (scene.hour + delta * t) % 1
  }
  return {
    x: p[0], y: p[1], z: p[2],
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
    hour,
    lookHour: scene.hourEnd !== undefined,
  }
}
const totalSeconds = (scenes: readonly Scene[]): number => scenes.reduce((sum, s) => sum + s.seconds, 0)

interface Handle {
  look(x: number, y: number, z: number, yaw: number, pitch: number): void
  time(day: number): void
  settled(): boolean
}
type Win = { __amon: Handle; __clock: { freeze(): void; step(ms: number): void } }

function addMark(page: Page): Promise<void> {
  return page.evaluate(async () => {
    const fonts = (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts
    if (fonts) await fonts.ready
    const div = document.createElement('div')
    div.textContent = 'AMON'
    div.style.cssText = 'position:fixed;right:2.4vh;bottom:2vh;z-index:999;pointer-events:none;font-family:Estarcida,"Arial Narrow",sans-serif;font-weight:800;font-size:min(3.4vh,32px);line-height:1;letter-spacing:.06em;color:rgba(235,231,216,.82);text-shadow:0 1px 3px rgba(0,0,0,.8);'
    document.body.append(div)
  }).then(() => undefined)
}

async function runFfmpeg(args: string[]): Promise<void> {
  const child = Bun.spawn([ffmpeg!, ...args], { stdout: 'pipe', stderr: 'pipe' })
  const [code, err] = await Promise.all([child.exited, new Response(child.stderr).text()])
  if (code !== 0) throw new Error(`ffmpeg salió con ${code}: ${err.slice(-1200)}`)
}

async function encode(framesDir: string, output: string, count: number, sound: string | null): Promise<void> {
  const seconds = count / fps
  if (seconds > MAX_SECONDS) throw new Error(`${output}: dura ${seconds.toFixed(1)} s y el tope es ${MAX_SECONDS}`)
  const args = ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(framesDir, '%05d.jpg')]
  if (sound) args.push('-i', sound)
  args.push('-vf', 'scale=in_range=full:out_range=tv:in_color_matrix=bt470bg:out_color_matrix=bt709,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.2',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-r', String(fps), '-g', String(fps * 2), '-movflags', '+faststart')
  if (sound) args.push('-c:a', 'aac', '-b:a', '192k', '-shortest')
  args.push(output)
  await runFfmpeg(args)
  const size = statSync(output).size
  if (size > MAX_BYTES) throw new Error(`${output}: pesa ${(size / 1048576).toFixed(0)} MB y el tope es 512 MB`)
  console.log(`${output} · ${seconds.toFixed(1)} s · ${count} cuadros · ${fps} por segundo · ${(size / 1048576).toFixed(1)} MB`)
}

interface Rendered { framesDir: string; count: number; photos: string[] }
async function renderRoute(clientDir: string, label: string, route: Route, format: { width: number; height: number }, framesDir: string, photoDir: string, photoSuffix: string): Promise<Rendered> {
  process.env['AMON_CLIENT'] = clientDir
  const { withClient } = await import('../../tools/medir/src/correr.ts')
  const { hook } = await import('../ui/demo/reloj.ts')
  const scenes = scenesOf(route)
  const seconds = totalSeconds(scenes)
  const count = Math.max(1, Math.round(seconds * fps))
  const photoAt = new Map<number, number>()
  if (withPhotos) for (const [k, part] of [0.22, 0.5, 0.78].entries()) photoAt.set(Math.min(count - 1, Math.round((count - 1) * part)), k + 1)
  const photos: string[] = []
  let broken = 0
  await withClient(async (browser, origin) => {
    const page = await browser.newPage({ viewport: { width: format.width, height: format.height }, deviceScaleFactor: 1 })
    page.setDefaultTimeout(90_000)
    page.on('pageerror', (e) => { broken++; console.error(`  [${label}] ${e.message}`) })
    page.on('console', (m) => { if (m.type() === 'error') console.error(`  [${label} consola] ${m.text().slice(0, 400)}`) })
    await hook(page)
    const query = new URLSearchParams({
      volar: '1', semilla: String(data.seed), mapa: String(data.size), calidad: quality, limpio: '1',
      hora: String(scenes[0]!.hour), cast: mapCast(route.cast), clima: mapWeather(route.weather),
    })
    await page.goto(`${origin}/?${query}`)
    await page.waitForFunction(() => (window as unknown as { __amon?: { marks?: { playable?: number } } }).__amon?.marks?.playable !== undefined, undefined, { timeout: 90_000 })
    if (withMark) await addMark(page)
    // Reconocer todo el recorrido antes de congelar el reloj: nada aparece a mitad de camino.
    const samples: Shot[] = []
    for (const scene of scenes) for (const part of [0, 0.5, 1]) {
      let t = 0
      for (const s of scenes) { if (s === scene) { t += part * s.seconds; break } t += s.seconds }
      samples.push(shotAt(scenes, t))
    }
    const seen = new Set<string>()
    for (const sample of samples) {
      const key = `${sample.x.toFixed(0)},${sample.z.toFixed(0)}`
      if (seen.has(key)) continue
      seen.add(key)
      await page.evaluate(([x, y, z, yaw, pitch, hour]) => {
        const a = (window as unknown as Win).__amon
        a.look(x!, y!, z!, yaw!, pitch!)
        a.time(hour!)
      }, [sample.x, sample.y, sample.z, sample.yaw, sample.pitch, sample.hour] as const)
      await page.waitForTimeout(300)
      await page.waitForFunction(() => (window as unknown as Win).__amon.settled(), undefined, { timeout: 30_000 }).catch(() => { console.log(`  ${route.name}: la vista no terminó de cargar`) })
      await page.waitForTimeout(250)
    }
    await page.waitForTimeout(mapCast(route.cast) === 'nada' ? 1200 : 3500)
    const first = shotAt(scenes, 0)
    await page.evaluate(([x, y, z, yaw, pitch, hour]) => {
      const a = (window as unknown as Win).__amon
      a.look(x!, y!, z!, yaw!, pitch!)
      a.time(hour!)
    }, [first.x, first.y, first.z, first.yaw, first.pitch, first.hour] as const)
    // La tabla del cielo tarda unos cuadros en pasar a la hora nueva: si no, el primer cuadro sale con la anterior.
    await page.waitForTimeout(1800)
    await page.evaluate(() => { (window as unknown as Win).__clock.freeze() })
    let lastHour = first.hour
    for (let i = 0; i < count; i++) {
      const shot = shotAt(scenes, i / fps)
      const setHour = shot.lookHour || Math.abs(shot.hour - lastHour) > 0.002
      if (setHour) lastHour = shot.hour
      await page.evaluate(([x, y, z, yaw, pitch, hour, change]) => {
        const a = (window as unknown as Win).__amon
        a.look(x!, y!, z!, yaw!, pitch!)
        if (change) a.time(hour!)
      }, [shot.x, shot.y, shot.z, shot.yaw, shot.pitch, shot.hour, setHour] as const)
      await page.evaluate((ms) => { (window as unknown as Win).__clock.step(ms) }, 1000 / fps)
      await page.screenshot({ path: join(framesDir, `${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 })
      const photo = photoAt.get(i)
      if (photo !== undefined) {
        mkdirSync(photoDir, { recursive: true })
        const file = join(photoDir, `${route.name}-foto-${photo}${photoSuffix}.png`)
        await page.screenshot({ path: file, type: 'png' })
        photos.push(file)
      }
      if (i % (fps * 2) === 0) console.log(`  ${label} ${route.name}: ${i}/${count} cuadros`)
    }
    await page.close()
  })
  if (broken > 0) throw new Error(`${route.name} (${label}): ${broken} errores en la página`)
  return { framesDir, count, photos }
}

function linkOrCopy(from: string, to: string): void {
  try { linkSync(from, to) } catch { copyFileSync(from, to) }
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  for (const formatName of formats) {
    const format = FORMATS[formatName]!
    const formatDir = join(outDir, format.folder)
    mkdirSync(formatDir, { recursive: true })
    for (const route of routes) {
      const scenes = scenesOf(route)
      const seconds = totalSeconds(scenes)
      if (seconds > MAX_SECONDS) throw new Error(`${route.name}: ${seconds.toFixed(1)} s superan el tope de ${MAX_SECONDS}`)
      console.log(`\n${route.name} · ${formatName} · ${seconds.toFixed(1)} s · ${fps} cuadros por segundo`)
      const work = mkdtempSync(join(tmpdir(), 'amon-showcase-'))
      try {
        const soundArg = route.sound
        const sound = soundArg ? (soundArg.startsWith('/') ? soundArg : resolve(dataFile, '..', soundArg)) : null
        if (sound && !Bun.file(sound).size) throw new Error(`${route.name}: no existe el sonido ${sound}`)
        if (!beforeClient) {
          const frames = join(work, 'frames')
          mkdirSync(frames, { recursive: true })
          const rendered = await renderRoute(nowClient, 'ahora', route, format, frames, formatDir, '')
          await encode(rendered.framesDir, join(formatDir, `${route.name}.mp4`), rendered.count, sound)
          if (rendered.photos.length > 0) console.log(`  fotos: ${rendered.photos.map((p) => p.slice(formatDir.length + 1)).join(', ')}`)
        } else {
          const beforeFrames = join(work, 'antes')
          const afterFrames = join(work, 'ahora')
          mkdirSync(beforeFrames, { recursive: true })
          mkdirSync(afterFrames, { recursive: true })
          console.log('  antes:')
          const before = await renderRoute(beforeClient, 'antes', route, format, beforeFrames, formatDir, '-antes')
          console.log('  ahora:')
          const after = await renderRoute(nowClient, 'ahora', route, format, afterFrames, formatDir, '')
          if (before.count !== after.count) throw new Error(`${route.name}: antes y ahora no tienen la misma cantidad de cuadros`)
          const seq = join(work, 'secuencia')
          mkdirSync(seq, { recursive: true })
          const chunk = Math.max(1, Math.round(fps * 1.5))
          for (let i = 0; i < after.count; i++) {
            const useBefore = compareMode === 'mitad' ? i < after.count / 2 : Math.floor(i / chunk) % 2 === 0
            const from = join(useBefore ? beforeFrames : afterFrames, `${String(i).padStart(5, '0')}.jpg`)
            linkOrCopy(from, join(seq, `${String(i).padStart(5, '0')}.jpg`))
          }
          const out = join(formatDir, `${route.name}-comparativa-${compareMode}.mp4`)
          await encode(seq, out, after.count, sound)
          if (after.photos.length > 0) console.log(`  fotos: ${after.photos.map((p) => p.slice(formatDir.length + 1)).join(', ')} (y las de antes con -antes)`)
        }
      } finally {
        rmSync(work, { recursive: true, force: true })
      }
    }
  }
  console.log(`\nListo: ${outDir}`)
}

await main()

/**
 * El mar siempre desde los mismos lugares, en calma y con tormenta, en tiras de cuadros seguidos: para comparar antes y después.
 *
 *   bun blood/scripts/mar.ts <carpeta> [orilla,acantilado,alto,ras,espuma,rio] [--hora 0.42,0.675] [--calidad high] [--cuadros 6]
 *                            [--cada 700] [--video 6] [--cliente blood/dist/client] [--ancho 1920x1080]
 *
 * `orilla`: parado en la playa, a lo largo del agua. `espuma`: la misma, mirando adonde el agua sube y baja. `ras`: con los
 * ojos donde los tiene quien nada. `acantilado`: desde arriba de la pared más alta que da al mar. `alto`: a 120 m, para ver si
 * el dibujo se repite. `rio`: agua abajo desde el medio del tramo más ancho; no lleva las olas del mar. Con `--video`, en vez de cuadros sueltos, esos segundos en un `.mp4` por vista (hace falta `ffmpeg`).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { createWorld, heightAt, WORLDGEN_VERSION } from '../mundo/index.ts'
import type { World } from '../mundo/index.ts'
import type { Place } from './lugares.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const hours = option('hora', '0.42,0.675').split(',').map(Number)
const quality = option('calidad', 'high')
const frames = Number(option('cuadros', '6'))
const every = Number(option('cada', '700'))
const seconds = Number(option('video', '0'))
const [width = 1920, height = 1080] = option('ancho', '1920x1080').split('x').map(Number)
process.env['AMON_CLIENT'] = resolve(option('cliente', join(import.meta.dir, '../dist/client')))
const { openFly, withClient } = await import('../../tools/medir/src/correr.ts')
const folder = resolve(args[0] ?? '/tmp/amon-mar')
const only = args[1]?.split(',')
mkdirSync(folder, { recursive: true })

const SEED = 7
const SIZE = 4096

/** Rumbo hacia el agua más abierta desde un punto, y cuántos metros seguidos de mar hay para ese lado. */
function seaward(w: World, x: number, z: number): { yaw: number; open: number } {
  let best = { yaw: 0, open: -1 }
  for (let k = 0; k < 32; k++) {
    const yaw = k / 32 * Math.PI * 2
    let open = 0
    for (let d = 10; d <= 500; d += 10) if (heightAt(w, x - Math.sin(yaw) * d, z - Math.cos(yaw) * d) < 0) open += 10
    if (open > best.open) best = { yaw, open }
  }
  return best
}

function seaViews(w: World): Place[] {
  let beach = { score: -1e9, x: 0, z: 0, yaw: 0 }
  let cliff = { score: -1e9, x: 0, z: 0, yaw: 0 }
  const half = SIZE / 2 - 120
  for (let z = -half; z <= half; z += 32) for (let x = -half; x <= half; x += 32) {
    const y = heightAt(w, x, z)
    if (y < 0.5 || y > 70) continue
    if (y < 1.6) {
      const { yaw, open } = seaward(w, x, z)
      const slope = Math.hypot(heightAt(w, x + 6, z) - heightAt(w, x - 6, z), heightAt(w, x, z + 6) - heightAt(w, x, z - 6)) / 12
      const score = open - Math.abs(slope - 0.07) * 4000
      if (score > beach.score) beach = { score, x, z, yaw }
    } else if (y > 18) {
      const { yaw, open } = seaward(w, x, z)
      const drop = y - heightAt(w, x - Math.sin(yaw) * 30, z - Math.cos(yaw) * 30)
      const score = open + Math.min(drop, 40) * 25
      if (score > cliff.score) cliff = { score, x, z, yaw }
    }
  }
  // De la playa se camina hasta 7 m antes del agua.
  let [x, z] = [beach.x, beach.z]
  while (heightAt(w, x - Math.sin(beach.yaw) * 7, z - Math.cos(beach.yaw) * 7) > 0) { x -= Math.sin(beach.yaw); z -= Math.cos(beach.yaw) }
  const ground = heightAt(w, x, z)
  const out = (d: number): [number, number] => [x - Math.sin(beach.yaw) * d, z - Math.cos(beach.yaw) * d]
  const [sx, sz] = out(60)
  // Hasta el borde de la pared.
  let [cx, cz] = [cliff.x, cliff.z]
  const top = heightAt(w, cx, cz)
  while (heightAt(w, cx - Math.sin(cliff.yaw) * 2, cz - Math.cos(cliff.yaw) * 2) > top - 2.5) { cx -= Math.sin(cliff.yaw); cz -= Math.cos(cliff.yaw) }
  // El tramo de río más ancho que no llega al mar.
  const r = w.globals.rivers
  let wide = -1
  for (let i = 0; i + 7 < r.length; i += 8) if (r[i + 6]! > 2 && (wide < 0 || r[i + 3]! > r[wide + 3]!)) wide = i
  const [rx, rz, ry, , tx, tz] = [r[wide]!, r[wide + 1]!, r[wide + 2]!, 0, r[wide + 4]!, r[wide + 5]!]
  return [
    { name: 'rio', x: rx, y: ry + 1.9, z: rz, yaw: Math.atan2(rx - tx, rz - tz), pitch: -0.28 },
    { name: 'orilla', x, y: ground + 1.65, z, yaw: beach.yaw + 0.75, pitch: -0.1 },
    { name: 'espuma', x: out(3)[0], y: ground + 1.75, z: out(3)[1], yaw: beach.yaw + 0.35, pitch: -0.42 },
    { name: 'ras', x: sx, y: 0.75, z: sz, yaw: beach.yaw + 0.3, pitch: 0 },
    { name: 'acantilado', x: cx, y: heightAt(w, cx, cz) + 1.65, z: cz, yaw: cliff.yaw, pitch: -0.32 },
    { name: 'alto', x: sx, y: 120, z: sz, yaw: beach.yaw, pitch: -0.5 },
  ]
}

// Buscarlos tarda medio minuto y dan siempre lo mismo mientras no cambie el mundo.
const saved = join(tmpdir(), `amon-mar-${WORLDGEN_VERSION}-6.json`)
if (!existsSync(saved)) writeFileSync(saved, JSON.stringify(seaViews(createWorld({ seed: SEED, size: SIZE }))))
/** Graba lo que muestra la página, con el tiempo de cada cuadro. */
async function record(page: Page, name: string): Promise<void> {
  const shots = join(folder, `.${name}`)
  mkdirSync(shots, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  const list: { file: string; at: number }[] = []
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(shots, `${list.length}.jpg`)
    writeFileSync(file, Buffer.from(data, 'base64'))
    list.push({ file, at: metadata.timestamp ?? 0 })
    void cdp.send('Page.screencastFrameAck', { sessionId })
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1280, maxHeight: 720 })
  await page.waitForTimeout(seconds * 1000)
  await cdp.send('Page.stopScreencast')
  await cdp.detach()
  const lines = list.map(({ file, at }, i) => `file '${file}'\nduration ${Math.max((list[i + 1]?.at ?? at + 0.04) - at, 0.001).toFixed(4)}`)
  writeFileSync(join(shots, 'lista.txt'), lines.join('\n'))
  const run = Bun.spawnSync(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(shots, 'lista.txt'), '-vf', 'fps=30,scale=1280:-2', '-c:v', 'libx264', '-crf', '21', '-pix_fmt', 'yuv420p', join(folder, `${name}.mp4`)])
  if (!run.success) throw new Error(`ffmpeg: ${run.stderr.toString()}`)
  rmSync(shots, { recursive: true })
}

const views = (JSON.parse(readFileSync(saved, 'utf8')) as Place[]).filter((v) => !only || only.includes(v.name))
await withClient(async (browser, origin) => {
  const query = { semilla: String(SEED), mapa: String(SIZE), calidad: quality, limpio: '1', hora: String(hours[0]) }
  const page = await openFly(browser, origin, query)
  await page.setViewportSize({ width, height })
  for (const hour of hours) {
    await page.evaluate((h) => { (window.__amon as unknown as { time(h: number): void }).time(h) }, hour)
    for (const view of views) {
      await page.evaluate((v) => { window.__amon.look(v.x, v.y, v.z, v.yaw, v.pitch) }, view)
      await page.waitForTimeout(250)
      await page.waitForFunction(() => window.__amon.settled(), undefined, { timeout: 30_000 })
      await page.waitForTimeout(800)
      if (seconds > 0) await record(page, `${view.name}-${hour}`)
      else for (let i = 0; i < frames; i++) {
        if (i > 0) await page.waitForTimeout(every)
        await page.screenshot({ path: join(folder, `${view.name}-${hour}-${i}.jpg`), type: 'jpeg', quality: 88 })
      }
      const s = await page.evaluate(() => window.__amon.stats())
      console.log(`${view.name} ${hour} · ${s.fps.toFixed(0)} fps · ${view.x.toFixed(0)} ${view.y.toFixed(1)} ${view.z.toFixed(0)}`)
    }
  }
})
process.exit(0)

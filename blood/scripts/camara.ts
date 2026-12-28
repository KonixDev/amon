/**
 * Mira las opciones «Desenfoque al girar» y «Efecto de cámara», y el fondo blando al apuntar: la misma vista con cada una prendida y
 * apagada. Las que giran se sacan en medio del giro, siempre en el mismo cuadro.
 *
 *   bun blood/scripts/camara.ts <carpeta> [toma,toma…] [--calidad high] [--hora 0.36] [--cliente blood/dist/client] [--arma 52]
 *
 * `--medir [--vueltas 7]` no saca capturas: gira sin parar, sin el tope de la pantalla, y dice cuánto suma cada opción a un cuadro de
 * 1080p. Las alterna cada segundo en la misma página: lo que se frene la máquina les toca a todas.
 * `--video`: graba cuatro segundos girando y apuntando, con todo apagado (`apagado.webm`) y con todo prendido (`prendido.webm`).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import type { Page } from 'playwright'
import { createWorld } from '../mundo/index.ts'
import { road } from './lugares.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const measure = args.includes('--medir')
if (measure) args.splice(args.indexOf('--medir'), 1)
const video = args.includes('--video')
if (video) args.splice(args.indexOf('--video'), 1)
const rounds = Number(option('vueltas', '7'))
const quality = option('calidad', 'high')
const hour = option('hora', '0.36')
const gun = Number(option('arma', '52'))
process.env['AMON_CLIENT'] = resolve(option('cliente', join(import.meta.dir, '../dist/client')))
const { openFly, withClient } = await import('../../tools/medir/src/correr.ts')
const folder = resolve(args[0] ?? '/tmp/amon-camara')
const only = args[1]?.split(',')

/** Los números de `Opt` en `ui/options.blood`. */
const [BLUR, FILM, AUTO_RESOLUTION] = [14, 15, 25]
interface Shot { name: string; blur: number; film: number; aim: number; turn: number }
const SHOTS: readonly Shot[] = [
  { name: 'quieto-apagado', blur: 0, film: 0, aim: 0, turn: 0 },
  { name: 'quieto-efecto', blur: 0, film: 1, aim: 0, turn: 0 },
  { name: 'giro-apagado', blur: 0, film: 0, aim: 0, turn: 1 },
  { name: 'giro-desenfoque', blur: 1, film: 0, aim: 0, turn: 1 },
  { name: 'giro-todo', blur: 1, film: 1, aim: 0, turn: 1 },
  { name: 'apuntar-apagado', blur: 0, film: 0, aim: 1, turn: 0 },
  { name: 'apuntar-efecto', blur: 0, film: 1, aim: 1, turn: 0 },
]
/** Grados por cuadro: a 60 por segundo, media vuelta en algo más de un segundo. */
const TURN = 2.5

/** `against` = con cuál se compara: el que tiene lo mismo apagado. */
interface Cost { name: string; blur: number; film: number; aim: number; against: number }
const COSTS: readonly Cost[] = [
  { name: 'nada', blur: 0, film: 0, aim: 0, against: 0 },
  { name: 'efecto de cámara', blur: 0, film: 1, aim: 0, against: 0 },
  { name: 'desenfoque al girar', blur: 1, film: 0, aim: 0, against: 0 },
  { name: 'nada, apuntando', blur: 0, film: 0, aim: 1, against: 3 },
  { name: 'efecto, apuntando', blur: 0, film: 1, aim: 1, against: 3 },
]

interface Handle {
  settled(): boolean
  look(x: number, y: number, z: number, yaw: number, pitch: number): void
  hold(item: number, aiming: number): void
  setting(id: number, value: number): void
}
type Host = { __amon: Handle }
const at = road(createWorld({ seed: 7, size: 4096 }))
const query = { semilla: '7', mapa: '4096', calidad: quality, limpio: '1', hora: hour }

/**
 * Espera a que la vista deje de cambiar. `settled` no cuenta las texturas ni los modelos que siguen llegando: sin esto la primera toma
 * sale con el camino a medio cargar y parece culpa del efecto.
 */
async function still(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as unknown as Host).__amon.settled(), undefined, { timeout: 30_000 })
  const calm = await page.evaluate(() => new Promise<boolean>((done) => {
    const small = document.createElement('canvas')
    small.width = 96
    small.height = 54
    const paint = small.getContext('2d', { willReadFrequently: true })!
    let before: Uint8ClampedArray | null = null
    let same = 0
    const start = performance.now()
    const look = (): void => {
      paint.drawImage(document.querySelector('canvas')!, 0, 0, 96, 54)
      const now = paint.getImageData(0, 0, 96, 54).data
      // El peor bloque, no el promedio: una textura nueva cambia solo un pedazo. Medido: el viento mueve de 3 a 6 y lo que llega, más de 50.
      let worst = 0
      if (before) for (let by = 0; by < 54; by += 9) for (let bx = 0; bx < 96; bx += 8) {
        let sum = 0
        for (let y = by; y < by + 9; y++) for (let x = bx; x < bx + 8; x++) for (let c = 0; c < 3; c++) sum += now[(y * 96 + x) * 4 + c]! - before[(y * 96 + x) * 4 + c]!
        worst = Math.max(worst, Math.abs(sum) / 216)
      }
      same = before && worst < 12 ? same + 1 : 0
      before = now
      if (same >= 5) done(true)
      else if (performance.now() - start > 40_000) done(false)
      else setTimeout(() => { requestAnimationFrame(look) }, 1000)
    }
    requestAnimationFrame(look)
  }))
  if (!calm) throw new Error('la vista no terminó de cargar: las tomas no servirían para comparar')
}

async function shoot(): Promise<void> {
  mkdirSync(folder, { recursive: true })
  await withClient(async (browser, origin) => {
    const page = await openFly(browser, origin, query)
    let first = true
    for (const shot of SHOTS) {
      if (only && !only.includes(shot.name)) continue
      await page.evaluate(([s, eye, item, blur, film]) => {
        const amon = (window as unknown as Host).__amon
        amon.setting(blur, s.blur)
        amon.setting(film, s.film)
        amon.look(eye.x, eye.y, eye.z, eye.yaw, eye.pitch)
        amon.hold(item, s.aim)
      }, [shot, at, gun, BLUR, FILM] as const)
      await page.waitForTimeout(150)
      await page.waitForFunction(() => (window as unknown as Host).__amon.settled(), undefined, { timeout: 15_000 }).catch(() => { console.log('  sin terminar') })
      if (first) await still(page)
      else await page.waitForTimeout(1200)
      first = false
      const url = await page.evaluate(([s, eye, step]) => new Promise<string>((done) => {
        const amon = (window as unknown as Host).__amon
        const canvas = document.querySelector('canvas')!
        let left = 40
        const tick = (): void => {
          // El juego ya dibujó este cuadro: se copia antes de que el navegador lo suelte.
          if (left === 0) {
            done(canvas.toDataURL('image/png'))
            return
          }
          left--
          if (s.turn) amon.look(eye.x, eye.y, eye.z, eye.yaw + left * step * Math.PI / 180, eye.pitch)
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }), [shot, at, TURN] as const)
      writeFileSync(join(folder, `${quality}-${shot.name}.png`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
      console.log(`${quality}-${shot.name}`)
    }
  })
}

/** El que queda en `part` (de 0 a 1) de la lista ordenada. */
const ranked = (list: readonly number[], part: number): number => [...list].sort((a, b) => a - b)[Math.round((list.length - 1) * part)] ?? NaN

async function cost(): Promise<void> {
  await withClient(async (own, origin) => {
    // Hace falta uno sin el tope de cuadros.
    await own.close()
    const flags = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync']
    if (process.platform === 'darwin') flags.push('--use-angle=metal')
    const browser = await chromium.launch({ channel: 'chrome', args: flags })
    const page = await openFly(browser, origin, query)
    await page.evaluate(([eye]) => { (window as unknown as Host).__amon.look(eye.x, eye.y, eye.z, eye.yaw, eye.pitch) }, [at] as const)
    await page.waitForTimeout(150)
    await still(page)
    const taken = await page.evaluate(([eye, item, costs, turns, blur, film, auto]) => new Promise<number[][]>((done) => {
      const amon = (window as unknown as Host).__amon
      amon.setting(auto, 0)
      const out: number[][] = costs.map(() => [])
      // Una ida y vuelta entera por medición: todas ven lo mismo.
      const SWING = 600
      let start = performance.now()
      let turn = -1
      let begun = -Infinity
      let frames = 0
      let from = 0
      const step = (): void => {
        const now = performance.now()
        if (now - begun >= 1100) {
          if (turn >= 0) out[turn % costs.length]!.push((now - from) / frames)
          turn++
          if (turn === costs.length * turns) {
            done(out)
            return
          }
          const c = costs[turn % costs.length]!
          amon.setting(blur, c.blur)
          amon.setting(film, c.film)
          amon.hold(item, c.aim)
          begun = now
          frames = 0
          from = 0
        } else if (from > 0) frames++
        // El primer medio segundo se rehacen los búferes: no cuenta.
        else if (now - begun > 500) from = start = now
        amon.look(eye.x, eye.y, eye.z, eye.yaw + Math.sin((now - start) / SWING * Math.PI * 2) * 0.25, eye.pitch)
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    }), [at, gun, COSTS, rounds, BLUR, FILM, AUTO_RESOLUTION] as const)
    for (const [i, c] of COSTS.entries()) {
      // De a pares de la misma vuelta: la diferencia del medio, y entre qué valores cae la mitad de ellas.
      const more = taken[i]!.map((ms, k) => ms - taken[c.against]![k]!)
      const said = i === c.against ? '' : `suma ${ranked(more, 0.5).toFixed(2)} ms (${ranked(more, 0.25).toFixed(2)} a ${ranked(more, 0.75).toFixed(2)})`
      console.log(`${quality.padEnd(7)} ${c.name.padEnd(22)} ${ranked(taken[i]!, 0.5).toFixed(2)} ms  ${said}`)
    }
    await browser.close()
  })
}

async function record(): Promise<void> {
  mkdirSync(folder, { recursive: true })
  await withClient(async (browser, origin) => {
    const page = await openFly(browser, origin, query)
    await page.evaluate(([eye, item]) => {
      const amon = (window as unknown as Host).__amon
      amon.look(eye.x, eye.y, eye.z, eye.yaw, eye.pitch)
      amon.hold(item, 0)
    }, [at, gun] as const)
    await page.waitForTimeout(150)
    await still(page)
    for (const [name, on] of [['apagado', 0], ['prendido', 1]] as const) {
      const url = await page.evaluate(([eye, item, value, blur, film]) => new Promise<string>((done) => {
        const amon = (window as unknown as Host).__amon
        amon.setting(blur, value)
        amon.setting(film, value)
        amon.hold(item, 0)
        const parts: Blob[] = []
        const tape = new MediaRecorder(document.querySelector('canvas')!.captureStream(60), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 40_000_000 })
        tape.ondataavailable = (e) => { parts.push(e.data) }
        tape.onstop = () => {
          const reader = new FileReader()
          reader.onload = () => { done(String(reader.result)) }
          reader.readAsDataURL(new Blob(parts))
        }
        let start = 0
        let aimed = false
        const step = (now: number): void => {
          // Medio segundo para que se rehagan los búferes.
          if (start === 0) start = now + 500
          const t = (now - start) / 1000
          if (t >= 0 && tape.state === 'inactive') tape.start()
          if (t >= 4) {
            tape.stop()
            return
          }
          if (t > 2.6 && !aimed) {
            aimed = true
            amon.hold(item, 1)
          }
          amon.look(eye.x, eye.y, eye.z, eye.yaw + (t > 0 && t < 2.4 ? Math.sin(t / 1.2 * Math.PI * 2) * 0.55 : 0), eye.pitch)
          requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      }), [at, gun, on, BLUR, FILM] as const)
      writeFileSync(join(folder, `${name}.webm`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
      console.log(name)
    }
  })
}

await (measure ? cost() : video ? record() : shoot())
process.exit(0)

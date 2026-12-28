/** Graba una página del juego con lo que de verdad sale por el parlante, y lo mide. Lo usan `disparos.ts` y `sonidos.ts`. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { check } from '../../../tools/e2e/src/lib.ts'

export const RATE = 48_000
interface Chunk { at: number; data: string }
export interface Hooks { __audio: Chunk[] }

/** Guarda lo que el juego le manda al parlante, ya mezclado, con la hora de cada pedazo. */
export const tap = (page: Page): Promise<void> => page.addInitScript(() => {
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

export interface Film { name: string; start: number; frames: { data: string; at: number }[]; sound: Float32Array<ArrayBuffer> }
/** Graba una página y su sonido mientras pasa `act`. */
export async function film(page: Page, name: string, act: () => Promise<void>, silent = false): Promise<Film> {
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

export function save({ name, start, frames, sound }: Film, folder: string): void {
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
export function measure(sound: Float32Array<ArrayBuffer>, from: number, to: number): { loud: number; peak: number; full: number } {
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
export function standOut(sound: Float32Array<ArrayBuffer>, from: number): number {
  const high = Bun.spawnSync(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', '-af', 'highpass=f=300,highpass=f=300', '-ac', '1', '-f', 'f32le', '-'], { stdin: new Uint8Array(sound.buffer) }).stdout
  const s = new Float32Array(new Uint8Array(high).buffer), step = RATE / 20
  const levels = Array.from({ length: Math.floor(s.length / step) }, (_, i) => 10 * Math.log10(s.subarray(i * step, (i + 1) * step).reduce((e, v) => e + v * v, 0) / step + 1e-12))
  const first = Math.max(0, Math.floor(from * 20))
  return Math.max(...levels.slice(first, first + 9)) - levels.toSorted((a, b) => a - b)[levels.length >> 1]!
}

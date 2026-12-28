/** Modo foto: captura PNG del canvas y grabación de la vista con sonido. Sin clipboard ni APIs que pidan contexto seguro. */
import type { Audio } from './sonido.ts'

interface PendingCapture { width: number; height: number }

interface Recording {
  recorder: MediaRecorder
  stream: MediaStream
  /** Solo las pistas de este video; las de audio son del AudioContext y se reusan al grabar de nuevo. */
  ownTracks: MediaStreamTrack[]
  frame: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  chunks: Blob[]
  mime: string
  ext: string
  stopped: boolean
}

/** Marca de tiempo para el nombre del archivo: sin `crypto.randomUUID`, que pide contexto seguro. */
function stamp(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 10_000)
}

function dataUrlToBlob(url: string): Blob {
  const comma = url.indexOf(',')
  const binary = atob(url.slice(comma + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: 'image/png' })
}

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]

/** Lo que pide el juego (`web_photo_capture`, `web_photo_record`) y lo que hace al cerrar cada cuadro, ya dibujado. */
export class Photo {
  private pending: PendingCapture | null = null
  private recording: Recording | null = null

  constructor(private readonly canvas: HTMLCanvasElement, private readonly audio: Audio, private readonly note: (code: number) => void) {}

  capture(width: number, height: number): number {
    if (this.pending) return 1
    if (typeof this.canvas.toBlob !== 'function' && typeof this.canvas.toDataURL !== 'function') return 0
    this.pending = { width, height }
    return 1
  }

  record(on: boolean, width: number, height: number): number {
    if (!on) {
      this.stopRecording()
      return 1
    }
    if (this.recording) return 1
    if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return 0
    let frame: HTMLCanvasElement
    let ctx: CanvasRenderingContext2D | null
    try {
      frame = document.createElement('canvas')
      frame.width = Math.max(1, width)
      frame.height = Math.max(1, height)
      ctx = frame.getContext('2d')
    } catch {
      return 0
    }
    if (!ctx) return 0
    let ownTracks: MediaStreamTrack[]
    try {
      ownTracks = frame.captureStream(60).getTracks()
    } catch {
      return 0
    }
    const stream = new MediaStream([...ownTracks])
    const audio = this.audio.capture()
    if (audio) for (const track of audio.getAudioTracks()) stream.addTrack(track)
    let mime = ''
    for (const candidate of MIME_CANDIDATES) if (MediaRecorder.isTypeSupported(candidate)) { mime = candidate; break }
    if (!mime) {
      for (const track of ownTracks) track.stop()
      return 0
    }
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 14_000_000 })
    } catch {
      for (const track of ownTracks) track.stop()
      return 0
    }
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm'
    const chunks: Blob[] = []
    const held: Recording = { recorder, stream, ownTracks, frame, ctx, chunks, mime, ext, stopped: false }
    recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data) }
    recorder.onerror = () => {
      this.note(2)
      this.finishRecording(held, false)
    }
    recorder.onstop = () => { this.finishRecording(held, true) }
    try {
      recorder.start(1000)
    } catch {
      for (const track of ownTracks) track.stop()
      return 0
    }
    this.recording = held
    this.drawRecording()
    return 1
  }

  private finishRecording(held: Recording, save: boolean): void {
    if (held.stopped) return
    held.stopped = true
    if (this.recording === held) this.recording = null
    for (const track of held.ownTracks) track.stop()
    if (!save) return
    try {
      const blob = new Blob(held.chunks, { type: held.mime })
      if (blob.size > 0) download(blob, `amon-${stamp()}.${held.ext}`)
      else this.note(2)
    } catch {
      this.note(2)
    }
  }

  private stopRecording(): void {
    const held = this.recording
    if (!held) return
    this.recording = null
    try {
      if (held.recorder.state !== 'inactive') held.recorder.stop()
      else this.finishRecording(held, true)
    } catch {
      this.finishRecording(held, true)
    }
  }

  /** La parte del canvas que entra en el encuadre pedido, centrada y del mismo aspecto que el archivo. */
  private drawRecording(): void {
    const held = this.recording
    if (!held) return
    const source = this.canvas
    if (source.width <= 0 || source.height <= 0) return
    const aspect = held.frame.width / held.frame.height
    let sw = source.width
    let sh = Math.round(sw / aspect)
    if (sh > source.height) {
      sh = source.height
      sw = Math.round(sh * aspect)
    }
    const sx = Math.round((source.width - sw) / 2)
    const sy = Math.round((source.height - sh) / 2)
    try {
      held.ctx.drawImage(source, sx, sy, sw, sh, 0, 0, held.frame.width, held.frame.height)
    } catch {
      // Un cuadro perdido no corta la grabación.
    }
  }

  /** Después de dibujar el cuadro del juego, en el mismo `requestAnimationFrame`: copia la vista y la captura pedida. */
  afterFrame(): void {
    if (this.recording) this.drawRecording()
    if (this.pending) this.flushCapture()
  }

  private flushCapture(): void {
    const pending = this.pending
    if (!pending) return
    this.pending = null
    const name = `amon-${stamp()}.png`
    const viaDataUrl = (): boolean => {
      try {
        if (typeof this.canvas.toDataURL !== 'function') return false
        const url = this.canvas.toDataURL('image/png')
        if (!url || !url.startsWith('data:image/png')) return false
        download(dataUrlToBlob(url), name)
        return true
      } catch {
        return false
      }
    }
    try {
      if (typeof this.canvas.toBlob === 'function') {
        this.canvas.toBlob((blob) => {
          if (blob) download(blob, name)
          else if (!viaDataUrl()) this.note(1)
        }, 'image/png')
        return
      }
      if (!viaDataUrl()) this.note(1)
    } catch {
      if (!viaDataUrl()) this.note(1)
    }
  }
}

/** El ambiente: lechos de sonido largos, en estéreo, que giran sin costura y suben y bajan de a poco. Qué suena lo decide Blood. */

/** A cuántas muestras por segundo se guardan ya abiertos: la mitad de memoria que a la del parlante, y arriba de 14 kHz no hay nada. */
const BED_RATE = 32_000
/** Segundos en los que el final se funde con el principio, y lo que tarda un cambio de volumen en hacerse casi entero. */
const SEAM = 2
const GLIDE = 1.1
/** Callado este rato, el lecho deja de girar. */
const REST_MS = 6000
/** Corte de agudos a cielo abierto y encerrado, en hertz. */
const OPEN_AIR = 16_000
const INDOORS = 750

/** Un canal que gira sin costura: las puntas se cruzan con la misma energía, así no hay ni golpe ni pozo. */
export function knit(samples: Float32Array, seam: number): Float32Array<ArrayBuffer> {
  const fade = Math.min(seam, samples.length >> 1)
  const out = samples.slice(0, samples.length - fade) as Float32Array<ArrayBuffer>
  for (let i = 0; i < fade; i++) {
    const t = (i + 0.5) / fade * Math.PI / 2
    out[i] = samples[i]! * Math.sin(t) + samples[out.length + i]! * Math.cos(t)
  }
  return out
}

interface Bed {
  url: string
  level: number
  buffer: AudioBuffer | null
  asked: boolean
  playing: { source: AudioBufferSourceNode; gain: GainNode } | null
  rest: ReturnType<typeof setTimeout> | null
}

export class Beds {
  private readonly beds: Bed[] = []
  private context: AudioContext | null = null
  private roof: BiquadFilterNode | null = null
  private bus: GainNode | null = null
  private volume = 0
  private cover = 0

  constructor(private readonly download: (url: string) => Promise<ArrayBuffer>) {}

  /** Guarda lugar para un archivo; devuelve su número. No lo baja hasta que haga falta. */
  add(url: string): number { return this.beds.push({ url, level: 0, buffer: null, asked: false, playing: null, rest: null }) }

  /** Desde que el navegador deja sonar. */
  open(context: AudioContext, out: AudioNode): void {
    this.context = context
    this.roof = context.createBiquadFilter()
    this.roof.type = 'lowpass'
    this.bus = context.createGain()
    this.bus.gain.value = this.volume
    this.roof.connect(this.bus).connect(out)
    this.shelter(this.cover)
    for (const bed of this.beds) this.settle(bed)
  }

  setVolume(volume: number): void {
    this.volume = volume
    if (this.context) this.bus?.gain.setTargetAtTime(volume, this.context.currentTime, 0.3)
    for (const bed of this.beds) this.settle(bed)
  }

  /** Cuánto techo y paredes hay encima, de 0 a 1: lo de afuera llega sordo. */
  shelter(cover: number): void {
    this.cover = Math.min(Math.max(cover, 0), 1) || 0
    if (this.context) this.roof?.frequency.setTargetAtTime(OPEN_AIR * (INDOORS / OPEN_AIR) ** this.cover, this.context.currentTime, 0.25)
  }

  level(id: number, level: number): void {
    const bed = this.beds[id - 1]
    if (!bed) return
    bed.level = Math.min(Math.max(level, 0), 2) || 0
    this.settle(bed)
  }

  private settle(bed: Bed): void {
    const { context, roof } = this
    if (!context || !roof) return
    const wanted = bed.level > 0.004 && this.volume > 0
    if (wanted && !bed.asked) {
      bed.asked = true
      void this.fetch(bed)
    }
    if (wanted && bed.buffer && !bed.playing) {
      const source = context.createBufferSource()
      source.buffer = bed.buffer
      source.loop = true
      const gain = context.createGain()
      gain.gain.value = 0
      source.connect(gain).connect(roof)
      // Cada vez arranca en otra parte.
      source.start(0, Math.random() * bed.buffer.duration)
      bed.playing = { source, gain }
    }
    if (!bed.playing) return
    bed.playing.gain.gain.setTargetAtTime(wanted ? bed.level : 0, context.currentTime, GLIDE)
    if (wanted && bed.rest) {
      clearTimeout(bed.rest)
      bed.rest = null
    }
    if (!wanted && !bed.rest) {
      bed.rest = setTimeout(() => {
        bed.rest = null
        bed.playing?.source.stop()
        bed.playing?.gain.disconnect()
        bed.playing = null
      }, REST_MS)
    }
  }

  private async fetch(bed: Bed): Promise<void> {
    try {
      const data = await this.download(bed.url)
      const sheet = await new OfflineAudioContext(2, 1, BED_RATE).decodeAudioData(data)
      const sides = Array.from({ length: sheet.numberOfChannels }, (_, k) => knit(sheet.getChannelData(k), SEAM * BED_RATE))
      const buffer = new AudioBuffer({ length: Math.max(sides[0]?.length ?? 0, 1), sampleRate: BED_RATE, numberOfChannels: sides.length })
      for (const [k, samples] of sides.entries()) buffer.copyToChannel(samples, k)
      bed.buffer = buffer
      this.settle(bed)
    } catch {
      console.info(`sin ambiente: no se pudo cargar ${bed.url}`)
    }
  }
}

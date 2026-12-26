/** Sonidos provisorios hechos por código, ubicados en el espacio. */
export type SoundName =
  | 'step' | 'swing' | 'pistol' | 'shotgun' | 'rifle' | 'bow' | 'dirt' | 'wood' | 'stone' | 'metal' | 'flesh' | 'explosion' | 'beep'
  | 'build' | 'empty' | 'reload' | 'hurt' | 'hit' | 'pickup'

/** Ruido filtrado + tono que cae: con eso alcanza para distinguir cada cosa. */
interface Recipe {
  gain: number
  noise?: { type: BiquadFilterType; from: number; to: number; q: number; seconds: number }
  tone?: { type: OscillatorType; from: number; to: number; seconds: number; gain: number }
  /** Cola lejana (disparo). */
  tail?: number
  /** Metros a los que empieza a bajar. */
  near: number
  /** Alcance máximo en metros (opcional; por defecto `MAX_DISTANCE`). */
  maxDistance?: number
}
const RECIPES: Record<SoundName, Recipe> = {
  step: { gain: 0.16, noise: { type: 'lowpass', from: 900, to: 260, q: 0.6, seconds: 0.09 }, near: 1.5 },
  swing: { gain: 0.2, noise: { type: 'bandpass', from: 500, to: 1700, q: 1.4, seconds: 0.2 }, near: 2 },
  pistol: { gain: 0.95, noise: { type: 'lowpass', from: 7000, to: 500, q: 0.4, seconds: 0.16 }, tone: { type: 'triangle', from: 190, to: 45, seconds: 0.12, gain: 0.9 }, tail: 0.9, near: 9 },
  shotgun: { gain: 1, noise: { type: 'lowpass', from: 4200, to: 260, q: 0.4, seconds: 0.3 }, tone: { type: 'triangle', from: 130, to: 34, seconds: 0.2, gain: 1 }, tail: 1.2, near: 11 },
  rifle: { gain: 1, noise: { type: 'lowpass', from: 9000, to: 420, q: 0.4, seconds: 0.22 }, tone: { type: 'triangle', from: 240, to: 40, seconds: 0.16, gain: 1 }, tail: 1.6, near: 14 },
  bow: { gain: 0.42, noise: { type: 'bandpass', from: 1900, to: 500, q: 1.2, seconds: 0.12 }, tone: { type: 'sawtooth', from: 210, to: 95, seconds: 0.16, gain: 0.3 }, near: 3 },
  dirt: { gain: 0.35, noise: { type: 'lowpass', from: 700, to: 160, q: 0.7, seconds: 0.12 }, near: 3 },
  wood: { gain: 0.55, noise: { type: 'bandpass', from: 1100, to: 450, q: 1.6, seconds: 0.07 }, tone: { type: 'triangle', from: 260, to: 120, seconds: 0.1, gain: 0.8 }, near: 4 },
  stone: { gain: 0.5, noise: { type: 'bandpass', from: 3200, to: 1500, q: 2.2, seconds: 0.07 }, tone: { type: 'square', from: 900, to: 500, seconds: 0.03, gain: 0.25 }, near: 4 },
  metal: { gain: 0.45, noise: { type: 'highpass', from: 3500, to: 2600, q: 1, seconds: 0.06 }, tone: { type: 'sine', from: 1850, to: 1700, seconds: 0.35, gain: 0.5 }, near: 5 },
  flesh: { gain: 0.5, noise: { type: 'lowpass', from: 600, to: 180, q: 1, seconds: 0.1 }, tone: { type: 'sine', from: 120, to: 60, seconds: 0.09, gain: 0.8 }, near: 3 },
  explosion: {
    gain: 1.25,
    noise: { type: 'lowpass', from: 1100, to: 90, q: 0.5, seconds: 0.95 },
    tone: { type: 'triangle', from: 115, to: 26, seconds: 0.65, gain: 1.1 },
    tail: 2.2,
    near: 36,
    maxDistance: 420,
  },
  beep: { gain: 0.22, tone: { type: 'sine', from: 2400, to: 2350, seconds: 0.045, gain: 0.9 }, near: 4 },
  build: { gain: 0.65, noise: { type: 'bandpass', from: 800, to: 300, q: 1, seconds: 0.12 }, tone: { type: 'triangle', from: 170, to: 80, seconds: 0.18, gain: 0.9 }, near: 5 },
  empty: { gain: 0.25, noise: { type: 'highpass', from: 2600, to: 2600, q: 1, seconds: 0.025 }, near: 2 },
  reload: { gain: 0.3, noise: { type: 'bandpass', from: 2400, to: 1500, q: 2, seconds: 0.05 }, near: 2 },
  hurt: { gain: 0.5, noise: { type: 'lowpass', from: 500, to: 120, q: 0.8, seconds: 0.16 }, tone: { type: 'sine', from: 95, to: 48, seconds: 0.18, gain: 1 }, near: 2 },
  hit: { gain: 0.2, tone: { type: 'square', from: 1300, to: 900, seconds: 0.04, gain: 0.7 }, near: 2 },
  pickup: { gain: 0.18, tone: { type: 'triangle', from: 420, to: 640, seconds: 0.09, gain: 1 }, near: 2 },
}
const MAX_DISTANCE = 220
const MAX_VOICES = 32

export class Sounds {
  private ctx: AudioContext | null = null
  private out: AudioNode | null = null
  private noise: AudioBuffer | null = null
  private voices = 0
  private x = 0
  private y = 0
  private z = 0

  /** Llamar en un clic: sin eso el navegador no deja sonar nada. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume()
      return
    }
    try {
      const ctx = new AudioContext()
      const limiter = ctx.createDynamicsCompressor()
      const master = ctx.createGain()
      master.gain.value = 0.7
      master.connect(limiter).connect(ctx.destination)
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      this.ctx = ctx
      this.out = master
      this.noise = noise
    } catch {
      // Sin salida de audio se juega igual.
    }
  }

  listen(x: number, y: number, z: number, yaw: number): void {
    this.x = x
    this.y = y
    this.z = z
    const listener = this.ctx?.listener
    if (!listener?.positionX) return
    listener.positionX.value = x
    listener.positionY.value = y
    listener.positionZ.value = z
    listener.forwardX.value = -Math.sin(yaw)
    listener.forwardZ.value = -Math.cos(yaw)
  }

  /** Sin lugar = en la cabeza de uno. */
  play(name: SoundName, at?: { x: number; y: number; z: number }, volume = 1): void {
    const { ctx, out, noise } = this
    if (!ctx || !out || !noise || ctx.state !== 'running' || this.voices >= MAX_VOICES) return
    const recipe = RECIPES[name]
    const distance = at ? Math.hypot(at.x - this.x, at.y - this.y, at.z - this.z) : 0
    if (distance > (recipe.maxDistance ?? MAX_DISTANCE)) return
    // El sonido viaja a 343 m/s: de lejos el tiro se escucha después.
    const start = ctx.currentTime + distance / 343
    const pitch = 0.92 + Math.random() * 0.16
    const gain = ctx.createGain()
    gain.gain.value = recipe.gain * volume
    if (at && distance > 0.5) {
      const panner = new PannerNode(ctx, {
        panningModel: 'equalpower', distanceModel: 'inverse', refDistance: recipe.near, rolloffFactor: 1.1,
        positionX: at.x, positionY: at.y, positionZ: at.z,
      })
      gain.connect(panner).connect(out)
    } else gain.connect(out)
    let length = 0
    const envelope = (peak: number, seconds: number): GainNode => {
      const node = ctx.createGain()
      node.gain.setValueAtTime(peak, start)
      node.gain.exponentialRampToValueAtTime(0.001, start + seconds)
      node.connect(gain)
      length = Math.max(length, seconds)
      return node
    }
    const hiss = (type: BiquadFilterType, from: number, to: number, q: number, seconds: number, peak: number): void => {
      const source = ctx.createBufferSource()
      source.buffer = noise
      const filter = ctx.createBiquadFilter()
      filter.type = type
      filter.Q.value = q
      filter.frequency.setValueAtTime(from * pitch, start)
      filter.frequency.exponentialRampToValueAtTime(to * pitch, start + seconds)
      source.connect(filter).connect(envelope(peak, seconds))
      source.start(start, Math.random() * 0.5, seconds)
    }
    if (recipe.noise) hiss(recipe.noise.type, recipe.noise.from, recipe.noise.to, recipe.noise.q, recipe.noise.seconds, 1)
    if (recipe.tail) hiss('lowpass', 900, 120, 0.3, recipe.tail, 0.22)
    if (recipe.tone) {
      const osc = ctx.createOscillator()
      osc.type = recipe.tone.type
      osc.frequency.setValueAtTime(recipe.tone.from * pitch, start)
      osc.frequency.exponentialRampToValueAtTime(recipe.tone.to * pitch, start + recipe.tone.seconds)
      osc.connect(envelope(recipe.tone.gain, recipe.tone.seconds))
      osc.start(start)
      osc.stop(start + recipe.tone.seconds)
    }
    this.voices++
    setTimeout(() => {
      this.voices--
      gain.disconnect()
    }, (start - ctx.currentTime + length + 0.1) * 1000)
  }

  dispose(): void {
    void this.ctx?.close().catch(() => {})
    this.ctx = null
  }
}

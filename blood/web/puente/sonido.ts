/** Parlantes: reproduce los búferes que arma Blood, ubicados alrededor de la cabeza. */
const MASTER = 0.7
const MAX_VOICES = 32
const SPEED_OF_SOUND = 343

/** Volumen del viento con el ambiente al máximo. */
const WIND = 0.22
const WIND_SECONDS = 8

/** Viento de fondo: ruido grave en bucle con ráfagas lentas. Arranca callado. */
function blow(context: AudioContext, out: AudioNode): GainNode {
  const buffer = context.createBuffer(1, context.sampleRate * WIND_SECONDS, context.sampleRate)
  const samples = buffer.getChannelData(0)
  let low = 0
  for (let i = 0; i < samples.length; i++) {
    low = low * 0.985 + (Math.random() * 2 - 1) * 0.12
    samples[i] = low
  }
  // Las puntas se funden: en la vuelta no se escucha un golpe.
  const fade = Math.floor(context.sampleRate * 0.5)
  for (let i = 0; i < fade; i++) {
    const end = samples.length - fade + i
    samples[end] = samples[end]! * (1 - i / fade) + samples[i]! * (i / fade)
  }
  const source = context.createBufferSource()
  source.buffer = buffer
  source.loop = true
  source.loopStart = 0.5
  const tone = context.createBiquadFilter()
  tone.type = 'lowpass'
  tone.frequency.value = 520
  const gusts = context.createGain()
  gusts.gain.value = 0.7
  const level = context.createGain()
  level.gain.value = 0
  // Dos olas de distinto largo: las ráfagas no se repiten a simple oído.
  for (const [hertz, swing, sweep] of [[0.061, 0.28, 170], [0.143, 0.14, 90]] as const) {
    const wave = context.createOscillator()
    wave.frequency.value = hertz
    const toGain = context.createGain()
    toGain.gain.value = swing
    const toTone = context.createGain()
    toTone.gain.value = sweep
    wave.connect(toGain).connect(gusts.gain)
    wave.connect(toTone).connect(tone.frequency)
    wave.start()
  }
  source.connect(tone).connect(gusts).connect(level).connect(out)
  source.start()
  return level
}

export class Audio {
  private readonly sounds: AudioBuffer[] = []
  private context: AudioContext | null = null
  private out: AudioNode | null = null
  private wind: GainNode | null = null
  private voices = 0
  private effects = 1
  private ambience = 0

  /** Llamar en un clic o una tecla: sin eso el navegador no deja sonar nada. */
  unlock(): void {
    if (this.context) {
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {})
      return
    }
    try {
      const context = new AudioContext()
      const master = context.createGain()
      master.gain.value = MASTER
      master.connect(context.createDynamicsCompressor()).connect(context.destination)
      const effects = context.createGain()
      effects.gain.value = this.effects
      effects.connect(master)
      this.context = context
      this.out = effects
      this.wind = blow(context, master)
      this.setVolume(this.effects, this.ambience)
    } catch {
      // Sin salida de audio se juega igual.
    }
  }

  /** De 0 a 1. Se puede llamar antes de que el navegador deje sonar. */
  setVolume(effects: number, ambience: number): void {
    this.effects = Math.min(Math.max(effects, 0), 1) || 0
    this.ambience = Math.min(Math.max(ambience, 0), 1) || 0
    const { context, out, wind } = this
    if (!context) return
    if (out instanceof GainNode) out.gain.setTargetAtTime(this.effects, context.currentTime, 0.02)
    wind?.gain.setTargetAtTime(this.ambience * WIND, context.currentTime, 0.6)
  }

  /** Devuelve su número; 0 = el navegador no pudo guardarlo. */
  add(samples: Float32Array<ArrayBuffer>, rate: number): number {
    try {
      const buffer = new AudioBuffer({ length: Math.max(samples.length, 1), sampleRate: rate, numberOfChannels: 1 })
      buffer.copyToChannel(samples, 0)
      return this.sounds.push(buffer)
    } catch {
      return 0
    }
  }

  play(sound: number, volume: number, rate: number, x: number, y: number, z: number): void {
    const { context, out } = this
    const buffer = this.sounds[sound - 1]
    if (!context || !out || !buffer || context.state !== 'running' || this.voices >= MAX_VOICES) return
    const distance = Math.hypot(x, y, z)
    const gain = context.createGain()
    gain.gain.value = volume
    // Quien escucha está en el origen mirando a -z. La distancia ya vino contada en el volumen: acá solo de qué lado.
    if (distance > 0.5) {
      const panner = new PannerNode(context, { panningModel: 'equalpower', distanceModel: 'inverse', rolloffFactor: 0, positionX: x, positionY: y, positionZ: z })
      gain.connect(panner).connect(out)
    } else gain.connect(out)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    source.connect(gain)
    this.voices++
    source.onended = () => {
      this.voices--
      gain.disconnect()
    }
    // De lejos el tiro se escucha después.
    source.start(context.currentTime + distance / SPEED_OF_SOUND)
  }
}

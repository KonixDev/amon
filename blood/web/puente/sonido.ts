/** Parlantes: reproduce los búferes que arma Blood, ubicados alrededor de la cabeza. */
const MASTER = 0.8
/** Lo que queda después del freno de picos: seis armas tirando juntas con una explosión llegan a 0,85. */
const CEILING = 0.85
const MAX_VOICES = 40
const SPEED_OF_SOUND = 343

/** A cuántas muestras por segundo se guarda lo que viene en archivos. */
const FILE_RATE = 22_050
const QUIET = 0.004

/** Sin el silencio de las puntas. */
export function trim(samples: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  let start = 0
  let end = samples.length
  while (start < end && Math.abs(samples[start]!) < QUIET) start++
  while (end > start && Math.abs(samples[end - 1]!) < QUIET) end--
  return samples.slice(start, end)
}

/** Volumen del viento con el ambiente al máximo. Con 0,22 tapaba las pisadas. */
const WIND = 0.06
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
  /** `null` = todavía no llegó, o no llegó nunca: silencio. */
  private readonly sounds: Array<AudioBuffer | null> = []
  private context: AudioContext | null = null
  private out: AudioNode | null = null
  private wind: GainNode | null = null
  /** Lo que está sonando, con su volumen. */
  private readonly voices = new Set<{ volume: number; stop: () => void }>()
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
      // Frena los picos y deja lo bajo como está. Con los valores del navegador, varias armas a la vez saturaban.
      const brake = new DynamicsCompressorNode(context, { threshold: -10, knee: 8, ratio: 8, attack: 0.001, release: 0.1 })
      const last = context.createGain()
      last.gain.value = CEILING
      master.connect(brake).connect(last).connect(context.destination)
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

  /** Guarda lugar para `count` tomas y las llena cuando termina la bajada. Devuelve el número de la primera. */
  load(file: Promise<ArrayBuffer>, count: number, step: number): number {
    const first = this.sounds.length
    for (let i = 0; i < count; i++) this.sounds.push(null)
    void file
      // Decodificar no necesita un clic, y así las tomas quedan a la frecuencia del archivo, no a la del parlante.
      .then((data) => new OfflineAudioContext(1, 1, FILE_RATE).decodeAudioData(data))
      .then((sheet) => {
        const samples = sheet.getChannelData(0)
        for (let i = 0; i < count; i++) {
          const take = trim(samples.subarray(Math.floor(i * step * FILE_RATE), Math.floor((i + 1) * step * FILE_RATE)))
          if (take.length === 0) continue
          const buffer = new AudioBuffer({ length: take.length, sampleRate: FILE_RATE, numberOfChannels: 1 })
          buffer.copyToChannel(take, 0)
          this.sounds[first + i] = buffer
        }
      })
      .catch(() => { console.info('sin voces: no se pudo cargar el audio') })
    return first + 1
  }

  /** Con todo ocupado calla lo más bajo, si lo que llega es más fuerte: un tiro propio no se pierde por una hoja que cruje. */
  private makeRoom(volume: number): boolean {
    let quietest: { volume: number; stop: () => void } | null = null
    for (const voice of this.voices) if (!quietest || voice.volume < quietest.volume) quietest = voice
    if (!quietest || quietest.volume >= volume) return false
    this.voices.delete(quietest)
    quietest.stop()
    return true
  }

  play(sound: number, volume: number, rate: number, x: number, y: number, z: number): void {
    const { context, out } = this
    const buffer = this.sounds[sound - 1]
    if (!context || !out || !buffer || context.state !== 'running') return
    if (this.voices.size >= MAX_VOICES && !this.makeRoom(volume)) return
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
    const voice = {
      volume,
      stop: () => {
        // Sin el clic de un corte seco.
        gain.gain.setTargetAtTime(0, context.currentTime, 0.008)
        source.stop(context.currentTime + 0.04)
      },
    }
    this.voices.add(voice)
    source.onended = () => {
      this.voices.delete(voice)
      gain.disconnect()
    }
    // De lejos el tiro se escucha después.
    source.start(context.currentTime + distance / SPEED_OF_SOUND)
  }
}

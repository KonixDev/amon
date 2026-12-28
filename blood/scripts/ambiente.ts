/**
 * Arma los lechos de ambiente, `assets/sounds/ambiente/*.mp3`: viento, pájaros, grillos, mar, lluvia y cueva. Estéreo, de unos
 * veinte segundos; el puente les cose las puntas (`web/puente/ambiente.ts`), así que acá solo se elige el tramo y se lo nivela.
 *
 *   bun blood/scripts/ambiente.ts <carpeta de FSD50K> <carpeta de Yellowstone>
 *
 * Las carpetas, como en `animales.ts`. Una toma mono da dos tramos distintos, uno por oído: abre el campo sin inventar nada.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const [fsd, parks] = process.argv.slice(2)
if (!fsd || !parks) throw new Error('faltan las carpetas de FSD50K y de Yellowstone')
const OUT = join(import.meta.dir, '../../assets/sounds/ambiente')
mkdirSync(OUT, { recursive: true })

/** `at`: segundos donde empieza; con dos números, el de cada oído. `filters`: cadena de ffmpeg de esa capa. */
interface Layer { file: string; at: number | readonly [number, number]; gain?: number; filters?: string }
/** `loud`: LUFS. El viento va muy abajo: es lo que siempre está, y con diez decibeles más tapaba los pasos y a los pájaros. */
interface Bed { name: string; seconds: number; loud: number; rate: string; layers: readonly Layer[] }
const tape = (id: number): string => join(fsd, `${id}.wav`)
const park = (name: string): string => join(parks, `${name}.mp3`)
const PINES = park('yell-040201LowerGeyserBasinWindInTreesBinaural01011')

const BEDS: readonly Bed[] = [
  { name: 'arboles', seconds: 26, loud: -32, rate: '80k', layers: [{ file: PINES, at: 14, filters: 'highpass=f=90,highpass=f=90,equalizer=f=260:t=q:w=0.8:g=-7,equalizer=f=2600:t=q:w=0.7:g=7' }] },
  { name: 'viento', seconds: 26, loud: -33, rate: '64k', layers: [{ file: PINES, at: 104, filters: 'highpass=f=80,equalizer=f=200:t=q:w=0.9:g=-6,lowpass=f=2400' }] },
  { name: 'pajaros', seconds: 28, loud: -25, rate: '80k', layers: [{ file: park('yell-YELLDawnChorus'), at: [2, 31], filters: 'highpass=f=1100,highpass=f=1100,afftdn=nr=8:nf=-45' }] },
  { name: 'grillos', seconds: 21, loud: -26, rate: '64k', layers: [{ file: park('nri-Cricket'), at: 4.6, filters: 'highpass=f=2600,highpass=f=2600,highpass=f=2600' }] },
  // Olas sueltas adelante y la rompiente de lejos atrás.
  { name: 'mar', seconds: 24.5, loud: -27, rate: '80k', layers: [{ file: tape(363117), at: [0.1, 0.5], filters: 'highpass=f=130,highpass=f=130' }, { file: tape(245683), at: [0, 0], gain: 0.4, filters: 'aloop=loop=1:size=950000,highpass=f=90,lowpass=f=1800' }] },
  { name: 'lluvia', seconds: 22, loud: -24, rate: '80k', layers: [{ file: tape(380153), at: [1.6, 4.4], filters: 'highpass=f=140,equalizer=f=4200:t=q:w=0.8:g=5' }] },
  // El aire de adentro de la roca: solo lo grave del viento, y sus rebotes. Las gotas caen aparte.
  { name: 'cueva', seconds: 24, loud: -30, rate: '64k', layers: [{ file: PINES, at: 60, filters: 'highpass=f=55,lowpass=f=260,lowpass=f=420,aecho=0.8:0.7:90|170|310:0.5|0.4|0.3' }] },
]

const RATE = 44_100
/** Las muestras de los dos oídos, intercaladas. */
function read({ file, at, filters }: Layer, seconds: number): Float32Array<ArrayBuffer> {
  const side = (from: number, pan: string): Float32Array<ArrayBuffer> => {
    const { stdout, stderr } = Bun.spawnSync(['ffmpeg', '-v', 'error', '-i', file, '-af', [`${pan}aresample=${RATE}`, ...(filters ? [filters] : []), `atrim=start=${from}:duration=${seconds}`].join(','), '-f', 'f32le', '-'])
    if (stdout.length === 0) throw new Error(`no se pudo leer ${file}: ${stderr.toString()}`)
    return new Float32Array(new Uint8Array(stdout).buffer)
  }
  if (typeof at === 'number') return side(at, 'aformat=channel_layouts=stereo,')
  const [left, right] = at.map((from) => side(from, 'pan=mono|c0=0.5*c0+0.5*c1,'))
  const out = new Float32Array(Math.min(left!.length, right!.length) * 2)
  for (let i = 0; i < out.length; i++) out[i] = (i & 1 ? right! : left!)[i >> 1]!
  return out
}
const loudness = (x: Float32Array<ArrayBuffer>): number => {
  const log = Bun.spawnSync(['ffmpeg', '-hide_banner', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', '-af', 'ebur128', '-f', 'null', '-'], { stdin: new Uint8Array(x.buffer) }).stderr.toString()
  return Number(/Integrated loudness:\s+I:\s+(-?[\d.]+)/.exec(log)?.[1] ?? NaN)
}

for (const bed of BEDS) {
  const count = Math.round(bed.seconds * RATE) * 2
  const all = new Float32Array(count)
  for (const layer of bed.layers) {
    const x = read(layer, bed.seconds)
    if (x.length < count * 0.98) throw new Error(`${bed.name}: ${layer.file} es corto (${(x.length / 2 / RATE).toFixed(1)} s)`)
    // Cada capa entra pareja: `gain` dice cuánto pesa, no a qué volumen se la grabó.
    const even = 10 ** ((-24 - loudness(x)) / 20) * (layer.gain ?? 1)
    for (let i = 0; i < Math.min(count, x.length); i++) all[i]! += x[i]! * even
  }
  const scale = 10 ** ((bed.loud - loudness(all)) / 20)
  let peak = 0
  for (let i = 0; i < count; i++) { all[i]! *= scale; peak = Math.max(peak, Math.abs(all[i]!)) }
  const file = join(OUT, `${bed.name}.mp3`)
  Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', bed.rate, '-joint_stereo', '1', '-ar', '32000', file], { stdin: new Uint8Array(all.buffer) })
  console.log(`${bed.name.padEnd(9)} ${bed.seconds} s   ${bed.loud} LUFS   pico ${peak.toFixed(2)}   ${Math.round(Bun.file(file).size / 1024)} KB`)
}

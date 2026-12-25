/**
 * Mide el juego en esta PC, con Chrome y la GPU de verdad. Las mediciones van de a una: no correr nada más a la vez.
 *
 *   bun run medir                                entradas (5 en 4096 y 5 en 8192, cerca de un minuto) y 300 m corriendo
 *   bun run medir --metros 2000                  la corrida entera del documento: unos 6 minutos
 *   bun run medir --solo entrada|correr          una de las dos
 *   bun run medir --capturas /tmp/amon           playa, bosque, acantilado y vista alta a cuatro horas
 *
 * También: --mapas 4096,8192 · --mapas-correr 4096 · --veces 5 · --semilla 7 · --calidad low|medium|high ·
 * --vistas playa,bosque · --horas 0.30,0.76. Deja `medicion.json` y `medicion.md` en tools/medir/salida/.
 */
import { mkdirSync } from 'node:fs'
import { cpus, loadavg } from 'node:os'
import { join } from 'node:path'
import { WORLD_SIZES } from '@amon/shared/config'
import type { WorldSize } from '@amon/shared/config'
import type { Quality } from '../../../client/src/render/api.ts'
import { buildClient, clientIsStale } from '../../../server/src/client-build.ts'
import { capture } from './capturas.ts'
import { measureRun, openFly, withClient } from './correr.ts'
import { measureEntries } from './entrada.ts'
import type { RunMeasure } from './correr.ts'
import type { EntryReport } from './entrada.ts'

const ROOT = join(import.meta.dir, '../../..')
const OUT = join(import.meta.dir, '../salida')

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] ?? fallback : fallback
}
const sizes = (text: string): WorldSize[] => text.split(',').map((part) => {
  const size = WORLD_SIZES.find((s) => s === Number(part))
  if (size === undefined) throw new Error(`mapa desconocido: ${part}`)
  return size
})
const seed = Number(option('semilla', '7'))
const asked = option('calidad', 'medium')
const quality: Quality = asked === 'low' || asked === 'high' ? asked : 'medium'
const only = option('solo', '')
const shots = option('capturas', '')
if (clientIsStale(ROOT)) await buildClient(ROOT)

if (shots) {
  mkdirSync(shots, { recursive: true })
  await withClient(async (browser, origin) => {
    for (const size of sizes(option('mapas', '4096,8192'))) {
      const page = await openFly(browser, origin, { semilla: String(seed), mapa: String(size), calidad: quality, limpio: '1' })
      await capture(page, shots, String(size), option('vistas', ''), option('horas', '0.30,0.50,0.76,0.0').split(',').map(Number))
      await page.close()
    }
  })
  process.exit(0)
}

const loadBefore = loadavg()[0]!
const entries: EntryReport[] = []
const runs: RunMeasure[] = []
if (only !== 'correr') {
  for (const size of sizes(option('mapas', '4096,8192'))) entries.push(await measureEntries(seed, size, Number(option('veces', '5'))))
}
if (only !== 'entrada') {
  await withClient(async (browser, origin) => {
    for (const size of sizes(option('mapas-correr', '4096'))) runs.push(await measureRun(browser, origin, seed, size, quality, Number(option('metros', '300'))))
  })
}

const seconds = (ms: number): string => (ms / 1000).toFixed(2).replace('.', ',')
const one = (value: number): string => value.toFixed(1).replace('.', ',')
const load = `${one(loadBefore)} al empezar y ${one(loadavg()[0]!)} al terminar`
const lines = [`${cpus()[0]?.model ?? process.platform} · 1920×1080 · calidad ${quality} · semilla ${seed} · carga de la máquina ${load}`]
if (entries.length > 0) {
  lines.push('', '| Mapa | Entradas | De «Entrar» a jugable, mediana | Peor | KB al poder jugar, mediana | Peor | KB 3 s después, mediana |', '|---|---|---|---|---|---|---|')
  for (const e of entries) {
    lines.push(`| ${e.size} | ${e.entries.length} | ${seconds(e.playableMs.median)} s | ${seconds(e.playableMs.worst)} s | ${one(e.kb.median)} | ${one(e.kb.worst)} | ${one(e.kbAfter3s.median)} |`)
  }
}
if (runs.length > 0) {
  lines.push('', '| Mapa | Corrida | fps | fps del 1 % más lento | Peor cuadro | Más de 50 ms | Pasos sin suelo |', '|---|---|---|---|---|---|---|')
  for (const { size, run, lowFps } of runs) {
    lines.push(`| ${size} | ${Math.round(run.metres)} m en ${Math.round(run.seconds)} s | ${one(run.fps)} | ${one(lowFps)} | ${one(run.worstMs)} ms | ${run.over50} | ${run.groundNull} |`)
  }
}
mkdirSync(OUT, { recursive: true })
await Bun.write(join(OUT, 'medicion.json'), `${JSON.stringify({ seed, quality, load: { before: loadBefore, after: loadavg()[0] }, entries, runs }, null, 2)}\n`)
await Bun.write(join(OUT, 'medicion.md'), `${lines.join('\n')}\n`)
console.log(`\n${lines.join('\n')}`)
process.exit(0)

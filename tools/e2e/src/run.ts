/**
 * Pruebas con navegadores de verdad (Chrome instalado). Construye el cliente si hace falta.
 *
 *   bun run e2e                 todo, en filas que corren a la vez
 *   bun run e2e juego           una sola: juego, teclado, puerta, mundo, armas, fabricar, base o sitio
 *
 * Las capturas quedan en tools/e2e/salida/. Con AMON_VER=1 muestra también la consola del servidor.
 */
import { join } from 'node:path'
import { buildClient, clientIsStale } from '../../../server/src/client-build.ts'
import { ROOT } from './lib.ts'

const LANES = [['juego', 'mundo'], ['teclado', 'puerta', 'armas'], ['fabricar', 'base', 'sitio']] as const
const all: readonly string[] = LANES.flat()
const asked = process.argv.slice(2)
const unknown = asked.find((name) => !all.includes(name))
if (unknown !== undefined) {
  console.error(`No conozco «${unknown}». Hay: ${all.join(', ')}`)
  process.exit(2)
}
if (clientIsStale(ROOT)) await buildClient(ROOT)

const children = new Set<Bun.Subprocess>()
/** Código de salida si lo cortaron (128 + señal). Desde ahí no arranca ninguna prueba más. */
let interrupted: number | null = null
const stop = (code: number): void => {
  interrupted ??= code
  for (const child of children) child.kill('SIGTERM')
}
process.on('SIGINT', () => stop(130))
process.on('SIGTERM', () => stop(143))

async function runOne(name: string): Promise<{ name: string; ok: boolean; output: string }> {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, `${name}.ts`)], { stdout: 'pipe', stderr: 'pipe' })
  children.add(child)
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  children.delete(child)
  return { name, ok: code === 0, output: `── ${name}\n${out}${err}` }
}

const started = Date.now()
const results = (await Promise.all(LANES.map(async (lane) => {
  const done = []
  for (const name of lane) {
    if (interrupted !== null) break
    if (asked.length > 0 && !asked.includes(name)) continue
    const result = await runOne(name)
    console.log(result.output)
    done.push(result)
  }
  return done
}))).flat()
// Una prueba cortada puede salir con 0 si lo que llegó a mirar estaba bien: eso no es «todo bien».
if (interrupted !== null) {
  console.log('CORTADO: no corrieron todas las pruebas')
  process.exit(interrupted)
}
const bad = results.filter((r) => !r.ok).map((r) => r.name)
console.log(bad.length === 0 ? `TODO BIEN (${Math.round((Date.now() - started) / 1000)} s)` : `FALLÓ: ${bad.join(', ')}`)
process.exit(bad.length === 0 ? 0 : 1)

/**
 * Pruebas con navegadores de verdad (Chrome instalado). Construye el cliente si hace falta.
 *
 *   bun run e2e                 todo lo que corre contra el servidor TypeScript, en filas que corren a la vez
 *   bun run e2e juego           una sola: juego, teclado, puerta, mundo, armas, fabricar, base o sitio
 *
 * `sitio` recorre los edificios, que solo tiene el servidor Blood: sin AMON_SERVIDOR se saltea (y pedida a mano,
 * falla). Para correrla, con el cliente Blood armado (`bun blood/scripts/build.ts`) y el servidor compilado
 * (`blood/scripts/blood.sh build amon.server.main -o <binario>`):
 *
 *   AMON_SERVIDOR=<binario> AMON_CLIENT=<blood/dist/client> bun run e2e sitio juego
 *
 * Las capturas quedan en tools/e2e/salida/. Con AMON_VER=1 muestra también la consola del servidor.
 */
import { join } from 'node:path'
import { buildClient, clientIsStale } from '../../../server/src/client-build.ts'
import { ROOT } from './lib.ts'
import { planRun, summary } from './plan.ts'

const plan = planRun(process.argv.slice(2), process.env)
if ('error' in plan) {
  console.error(plan.error)
  process.exit(plan.code)
}
for (const note of plan.notes) console.log(note)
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
const results = (await Promise.all(plan.lanes.map(async (lane) => {
  const done = []
  for (const name of lane) {
    if (interrupted !== null) break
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
console.log(summary(bad, plan.skipped, Math.round((Date.now() - started) / 1000)))
process.exit(bad.length === 0 ? 0 : 1)

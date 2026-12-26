/**
 * Arma el cliente en `blood/dist/client/`: los dos módulos WASM, el puente, la página y `assets/` en la raíz, todo con
 * rutas relativas (también se abre desde Electron). `--rapido` no optimiza.
 *
 *   bun blood/scripts/build.ts [--rapido]
 */
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const BLOOD = join(import.meta.dir, '..')
const OUT = join(BLOOD, 'dist/client')
const ASSETS = process.env['AMON_ASSETS'] ?? join(BLOOD, '../assets')
const quick = process.argv.includes('--rapido')

export async function wasm(entry: string, file: string, dev: boolean): Promise<void> {
  const mode = dev ? ['--dev'] : []
  // Windows no arranca un .sh: ahí va el compilador directo.
  const own = process.platform === 'win32' ? process.env['AMON_BLOOD'] : undefined
  const run = Bun.spawn([own ?? join(BLOOD, 'scripts/blood.sh'), 'build', entry, ...mode, '--target', 'wasm32', '--emit', 'cdylib', '-o', file], { cwd: BLOOD, stdout: 'inherit', stderr: 'inherit' })
  if (await run.exited !== 0) throw new Error(`no compiló ${entry}`)
}

export async function bundle(entrypoints: string[], outdir: string, minify: boolean): Promise<void> {
  const built = await Bun.build({ entrypoints, outdir, target: 'browser', format: 'esm', minify, naming: '[name].js' })
  if (!built.success) throw new AggregateError(built.logs, 'no se pudo empaquetar el puente')
}

if (import.meta.main) {
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  cpSync(ASSETS, OUT, { recursive: true })
  cpSync(join(BLOOD, 'web/pagina'), OUT, { recursive: true })
  await bundle([join(BLOOD, 'web/puente/main.ts'), join(BLOOD, 'web/puente/worker.ts')], OUT, !quick)
  // De a uno: dos compilaciones a la vez sobre la misma carpeta se pisan y una se cancela.
  await wasm('amon.client.main', join(OUT, 'client.wasm'), quick)
  await wasm('amon.worker.main', join(OUT, 'worker.wasm'), quick)
  const sizes = ['client.wasm', 'worker.wasm', 'main.js', 'worker.js'].map((name) => `${name} ${Math.ceil(Bun.file(join(OUT, name)).size / 1024)} KB`)
  console.log(`blood/dist/client: ${sizes.join(' · ')}`)
}

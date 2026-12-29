/**
 * Arma el cliente en `blood/dist/client/`: los dos módulos WASM, el puente, la página y `assets/` en la raíz, todo con
 * rutas relativas (también se abre desde Electron). `--rapido` no optimiza.
 *
 *   bun blood/scripts/build.ts [--rapido]
 */
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BLOOD = join(import.meta.dir, '..')
const OUT = join(BLOOD, 'dist/client')
const ASSETS = process.env['AMON_ASSETS'] ?? join(BLOOD, '../assets')
const quick = process.argv.includes('--rapido')

export async function wasm(entry: string, file: string, dev: boolean): Promise<void> {
  const mode = dev ? ['--dev'] : []
  // Windows no arranca un .sh: ahí va el compilador directo.
  const own = process.platform === 'win32' ? process.env['AMON_BLOOD'] : undefined
  // Cada módulo con su propia base: dos compilaciones sobre la misma se pisan y una se cancela.
  const db = `${process.env['BLOOD_DB'] ?? join(tmpdir(), 'amon-build', Bun.hash(BLOOD).toString(36))}-${entry}`
  mkdirSync(db, { recursive: true })
  const run = Bun.spawn([own ?? join(BLOOD, 'scripts/blood.sh'), 'build', entry, ...mode, '--target', 'wasm32', '--emit', 'cdylib', '-o', file], { cwd: BLOOD, env: { ...process.env, BLOOD_DB: db }, stdout: 'inherit', stderr: 'inherit' })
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
  await bundle([join(BLOOD, 'web/puente/main.ts'), join(BLOOD, 'web/puente/worker.ts'), join(BLOOD, 'web/puente/partida.ts')], OUT, !quick)
  await Promise.all([wasm('amon.client.main', join(OUT, 'client.wasm'), quick), wasm('amon.worker.main', join(OUT, 'worker.wasm'), quick), wasm('amon.hosting.main', join(OUT, 'hosting.wasm'), quick)])
  const sizes = ['client.wasm', 'worker.wasm', 'hosting.wasm', 'main.js', 'worker.js', 'partida.js'].map((name) => `${name} ${Math.ceil(Bun.file(join(OUT, name)).size / 1024)} KB`)
  console.log(`blood/dist/client: ${sizes.join(' · ')}`)
}

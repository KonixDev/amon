/**
 * Arma `desktop/dist/stage/`: `app/` (el código del programa) y `resources/` (cliente y servidor).
 * Es lo que electron-builder empaqueta y también lo que abre Electron en desarrollo.
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { GAME_NAME, GAME_VERSION } from '@amon/shared/config'
import { compileServer, copyClient } from '../../server/build.ts'

export const ROOT = join(import.meta.dir, '../..')
export const STAGE = join(ROOT, 'desktop/dist/stage')

export async function buildPage(): Promise<void> {
  const child = Bun.spawn([process.execPath, 'run', 'build'], { cwd: ROOT, stdout: 'ignore', stderr: 'inherit' })
  if ((await child.exited) !== 0) throw new Error('No se pudo construir el cliente')
}

export async function stage(target: Bun.Build.CompileTarget): Promise<void> {
  rmSync(STAGE, { recursive: true, force: true })
  const app = join(STAGE, 'app')
  mkdirSync(app, { recursive: true })
  const result = await Bun.build({
    entrypoints: [join(ROOT, 'desktop/src/main.ts'), join(ROOT, 'desktop/src/preload.ts')],
    outdir: app, target: 'node', format: 'cjs', external: ['electron'], minify: true,
    naming: '[name].cjs',
  })
  if (!result.success) throw new AggregateError(result.logs, 'No se pudo empaquetar el programa')
  await Bun.write(join(app, 'package.json'), `${JSON.stringify({
    name: 'amon', productName: GAME_NAME, version: GAME_VERSION, description: GAME_NAME, author: GAME_NAME, main: 'main.cjs',
  }, null, 2)}\n`)
  await buildPage()
  copyClient(join(STAGE, 'resources/client'))
  await compileServer(target, join(STAGE, 'resources/server'))
}

/**
 * Compila el servidor en un ejecutable, con el cliente al lado.
 *
 *   bun server/build.ts [--target bun-windows-x64] [--out dist/amon-server]
 *
 * Pide el cliente ya construido (`bun run build`).
 */
import { cpSync, existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const ROOT = join(import.meta.dir, '..')
const SERVER_BINARIES = ['amon-server', 'amon-server.exe'] as const
const CLIENT_DIR = 'client'
export const WINDOWS = 'bun-windows-x64'

/** Borra los ejecutables previos y `client/`; conserva `data/` y rechaza borrar carpetas llamadas como un ejecutable o el código fuente de `client/`. */
export function clearBuild(outDir: string): void {
  for (const name of SERVER_BINARIES) {
    const target = join(outDir, name)
    if (lstatSync(target, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`${target} es una carpeta y ahí tiene que ir el ejecutable; elegí otra carpeta en --out (por ejemplo, dist/amon-server).`)
    }
  }
  const clientDir = join(outDir, CLIENT_DIR)
  if (existsSync(join(clientDir, 'package.json'))) {
    throw new Error(`${clientDir} es el código del cliente y no una compilación; elegí otra carpeta en --out (por ejemplo, dist/amon-server).`)
  }
  for (const name of SERVER_BINARIES) rmSync(join(outDir, name), { force: true })
  rmSync(clientDir, { recursive: true, force: true })
}

export function hostTarget(): Bun.Build.CompileTarget {
  const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'darwin' : 'linux'
  return `bun-${os}-${process.arch === 'arm64' ? 'arm64' : 'x64'}` as Bun.Build.CompileTarget
}

/** Devuelve la ruta del ejecutable. */
export async function compileServer(target: Bun.Build.CompileTarget, outDir: string): Promise<string> {
  mkdirSync(outDir, { recursive: true })
  const outfile = join(outDir, target.includes('windows') ? 'amon-server.exe' : 'amon-server')
  const result = await Bun.build({
    entrypoints: [join(ROOT, 'server/src/main.ts')],
    minify: true,
    define: { AMON_COMPILED: 'true' },
    // Sin `.env` ni `bunfig.toml`: el ejecutable no cambia según la carpeta desde donde se abre.
    compile: { target, outfile, autoloadDotenv: false, autoloadBunfig: false },
  })
  if (!result.success) throw new AggregateError(result.logs, 'No se pudo compilar el servidor')
  return outfile
}

export function copyClient(to: string): void {
  const from = join(ROOT, 'client/dist')
  if (!existsSync(join(from, 'index.html'))) throw new Error('Falta el cliente: corré `bun run build` antes.')
  rmSync(to, { recursive: true, force: true })
  cpSync(from, to, { recursive: true })
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { target: { type: 'string' }, out: { type: 'string' } } })
  const out = values.out ?? join(ROOT, 'dist/amon-server')
  clearBuild(out)
  const file = await compileServer((values.target ?? WINDOWS) as Bun.Build.CompileTarget, out)
  copyClient(join(out, 'client'))
  console.log(file)
}

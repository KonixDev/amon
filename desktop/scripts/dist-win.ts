/**
 * `bun run dist:win`: deja en `dist/` el instalador del juego y el servidor suelto, los dos para Windows x64.
 * Anda igual desde Windows, Mac o Linux: ni wine ni NSIS instalados, los baja electron-builder. No publica nada.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { GAME_NAME, GAME_VERSION } from '@amon/shared/config'
import { Arch, Platform, build } from 'electron-builder'
import { WINDOWS } from '../../server/build.ts'
import { INSTALLER_DIR, PACKAGING } from './packaging.ts'
import { ROOT, STAGE, stage } from './stage.ts'

const DIST = join(ROOT, 'dist')
const SERVER = join(DIST, 'amon-server')
const started = Date.now()

function sizeOf(path: string): number {
  const info = statSync(path)
  return info.isDirectory() ? readdirSync(path).reduce((sum, name) => sum + sizeOf(join(path, name)), 0) : info.size
}

/** `tar` de Windows 10 en adelante y de Mac es bsdtar: escribe zip. En Windows el de Git, que no sabe, puede estar antes en el PATH. */
async function zip(folder: string, file: string): Promise<boolean> {
  const system = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32\\tar.exe')
  const command = process.platform === 'linux' ? ['zip', '-qr', file, folder] : [process.platform === 'win32' ? system : 'tar', '-a', '-c', '-f', file, folder]
  try {
    return (await Bun.spawn(command, { cwd: DIST, stdout: 'ignore', stderr: 'inherit' }).exited) === 0
  } catch {
    return false
  }
}

// Con el nivel de fábrica tarda casi el triple y achica un 3 %.
process.env['ELECTRON_BUILDER_COMPRESSION_LEVEL'] ??= '5'

await stage(WINDOWS)
// Solo lo que se genera acá: en `dist/` puede haber una partida de prueba al lado del servidor.
mkdirSync(DIST, { recursive: true })
for (const name of ['amon-server.exe', 'client']) rmSync(join(SERVER, name), { recursive: true, force: true })
cpSync(join(STAGE, 'resources/server'), SERVER, { recursive: true })
cpSync(join(STAGE, 'resources/client'), join(SERVER, 'client'), { recursive: true })

const zipName = `amon-server-${GAME_VERSION}-win-x64.zip`
rmSync(join(DIST, zipName), { force: true })
const hasSave = existsSync(join(SERVER, 'data'))

const [zipped] = await Promise.all([
  hasSave ? false : zip('amon-server', zipName),
  build({
    targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
    publish: 'never',
    projectDir: ROOT,
    config: PACKAGING,
  }),
])

const installer = `${GAME_NAME}-Instalador-${GAME_VERSION}.exe`
cpSync(join(INSTALLER_DIR, installer), join(DIST, installer))
const mb = (path: string): string => `${(sizeOf(path) / 1e6).toFixed(1)} MB`
console.log(`\nListo en ${Math.round((Date.now() - started) / 1000)} s, en ${DIST}`)
console.log(`  ${installer}: ${mb(join(DIST, installer))} (instalado: ${mb(join(INSTALLER_DIR, 'win-unpacked'))})`)
console.log(`  amon-server/: ${mb(join(SERVER, 'amon-server.exe'))} el .exe y ${mb(join(SERVER, 'client'))} el cliente`)
console.log(zipped ? `  ${zipName}: ${mb(join(DIST, zipName))}` : `  Sin ${zipName}: ${hasSave ? 'hay una partida en amon-server/data' : 'no se pudo comprimir'}`)

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { CACHE_DIR, ensureDir } from './paths.ts'
import { download } from './polyhaven.ts'

/** MPFB 2.0.18 (octubre de 2026): la malla, las deformaciones y los pesos de MakeHuman, CC0. De acá no se usa su programa. */
const MPFB = 'https://github.com/makehumancommunity/mpfb2/archive/refs/tags/v2.0.18.tar.gz'
const PACKS = 'https://files.makehumancommunity.org/asset_packs'
const FILES = {
  sys: `${PACKS}/makehuman_system_assets/makehuman_system_assets_cc0.zip`,
  skins02: `${PACKS}/skins02/skins02_cc0.zip`,
  skins01: `${PACKS}/skins01/skins01_cc0.zip`,
} as const

function run(command: readonly string[]): void {
  const done = Bun.spawnSync([...command])
  if (done.exitCode !== 0) throw new Error(`${command[0]} falló: ${done.stderr.toString().slice(-500)}`)
}

let ready: Promise<string> | undefined
/** Baja y abre los originales (una vez por corrida). Devuelve la carpeta que espera `blender/makehuman.py`: `base/` y `packs/`. */
export const makeHuman = (): Promise<string> => (ready ??= open())

async function open(): Promise<string> {
  const root = ensureDir(join(CACHE_DIR, 'makehuman'))
  await Promise.all([
    download(MPFB, join(root, 'mpfb.tar.gz')),
    ...Object.entries(FILES).map(([name, url]) => download(url, join(root, `${name}.zip`))),
  ])
  // Se vuelven a abrir siempre: lo que se usa sale de los paquetes controlados.
  const base = ensureDir(join(root, 'base'))
  run(['tar', '-xzf', join(root, 'mpfb.tar.gz'), '-C', base, '--strip-components', '4', 'mpfb2-2.0.18/src/mpfb/data'])
  for (const name of Object.keys(FILES)) run(['unzip', '-qo', join(root, `${name}.zip`), '-d', ensureDir(join(root, 'packs', name))])
  if (!existsSync(join(base, '3dobjs/base.obj'))) throw new Error('El paquete de MPFB cambió: falta 3dobjs/base.obj')
  return root
}

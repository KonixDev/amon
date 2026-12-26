/** Compila la demo a `demo.wasm`: copia `blood/` a un temporal y le agrega un paquete con los `@export`. */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const blood = new URL('../../', import.meta.url).pathname
export const assets = new URL('../../../assets/', import.meta.url).pathname

const MANIFEST = `Package {
    name: "amon.demo"
    entry: "amon.demo.root"
    caps: []
    deps: [
        Dep { name: "amon.web", source: .Path { path: "../web" }, caps: [], allow_ffi: true }
        Dep { name: "amon.gfx", source: .Path { path: "../gfx" }, caps: [] }
    ]
    ffi: Ffi { symbols: ["demo_*"] }
}
`
const EXPORTS = `namespace amon.demo

pub fn root() {}

@export("demo_init")
pub fn init(width: u32, height: u32, scale: f64, quality: u32) -> u64 needs { amon.web.Gl, amon.web.Host } { amon.gfx.demo.init(width, height, scale, quality) }
@export("demo_frame")
pub fn frame(h: u64, now: f64) needs { amon.web.Gl, amon.web.Host } { amon.gfx.demo.frame(h, now) }
@export("demo_fetched")
pub fn fetched(h: u64, id: u32, ok: u32, blob: u32, bytes: u32) needs { amon.web.Host } { amon.gfx.demo.fetched(h, id, ok, blob, bytes) }
@export("demo_image")
pub fn image(h: u64, id: u32, image: u32, width: u32, height: u32) { amon.gfx.demo.image(h, id, image, width, height) }
@export("demo_stat")
pub fn stat(h: u64, what: u32) -> u32 needs { amon.web.Gl } { amon.gfx.demo.stat(h, what) }
`

/** Devuelve la carpeta con `demo.wasm`. Usa `blood.sh` de la copia, así no toca la caché de nadie. */
export function build(): string {
  // Siempre la misma: lo ya compilado se aprovecha y no queda una carpeta por corrida.
  const folder = join(tmpdir(), `amon-gfx-demo-${Bun.hash(blood).toString(36)}`)
  const copy = join(folder, 'blood')
  // Alcanza con lo que `gfx` necesita: lo que otros tengan a medio escribir no frena la demo.
  const members = ['config', 'worldgen', 'golden', 'web', 'gfx']
  for (const name of [...members, 'scripts', 'demo']) {
    rmSync(join(copy, name), { recursive: true, force: true })
    if (name !== 'demo' && existsSync(join(blood, name))) cpSync(join(blood, name), join(copy, name), { recursive: true })
  }
  mkdirSync(join(copy, 'demo'), { recursive: true })
  writeFileSync(join(copy, 'demo/package.blood'), MANIFEST)
  writeFileSync(join(copy, 'demo/main.blood'), EXPORTS)
  writeFileSync(join(copy, 'workspace.blood'), `Workspace { members: [${[...members, 'demo'].map((m) => `"${m}"`).join(', ')}] }\n`)
  const out = join(folder, 'demo.wasm')
  const run = Bun.spawnSync(['bash', join(copy, 'scripts/blood.sh'), 'build', 'amon.demo.root', '--target', 'wasm32', '--emit', 'cdylib', '-o', out], {
    env: { ...process.env, AISLADO: '' }, stdout: 'pipe', stderr: 'pipe',
  })
  if (run.exitCode !== 0) throw new Error(`no compila:\n${run.stdout.toString()}${run.stderr.toString()}`)
  console.log(`demo.wasm: ${(readFileSync(out).length / 1024).toFixed(0)} KB`)
  return folder
}

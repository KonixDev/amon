/** Compila la escena de las entidades a `demo.wasm`, con los mismos `@export` que la demo de `gfx`. */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** `AMON_COPIA` = otra copia de `blood/` (la de `AISLADO`), para no arrastrar lo que otro tiene a medio hacer. */
const blood = process.env['AMON_COPIA'] ?? new URL('../../', import.meta.url).pathname
export const assets = new URL('../../../assets/', import.meta.url).pathname

const MANIFEST = `Package {
    name: "amon.demo"
    entry: "amon.demo.root"
    caps: []
    deps: [
        Dep { name: "amon.web", source: .Path { path: "../web" }, caps: [], allow_ffi: true }
        Dep { name: "amon.gfx", source: .Path { path: "../gfx" }, caps: [] }
        Dep { name: "amon.entities", source: .Path { path: "../entities" }, caps: [] }
    ]
    ffi: Ffi { symbols: ["demo_*"] }
}
`
const EXPORTS = `namespace amon.demo

pub fn root() {}

@export("demo_init")
pub fn init(width: u32, height: u32, scale: f64) -> u64 needs { amon.web.Gl, amon.web.Host } { amon.entities.demo.init(width, height, scale) }
@export("demo_frame")
pub fn frame(h: u64, now: f64) needs { amon.web.Gl, amon.web.Host } { amon.entities.demo.frame(h, now) }
@export("demo_fetched")
pub fn fetched(h: u64, id: u32, ok: u32, blob: u32, bytes: u32) needs { amon.web.Host } { amon.entities.demo.fetched(h, id, ok, blob, bytes) }
@export("demo_image")
pub fn image(h: u64, id: u32, image: u32, width: u32, height: u32) { amon.entities.demo.image(h, id, image, width, height) }
@export("demo_stat")
pub fn stat(h: u64, what: u32) -> u32 needs { amon.web.Gl } { amon.entities.demo.stat(h, what) }
@export("demo_pin")
pub fn pin(h: u64, item: u32, aim: u32) { amon.entities.demo.pin(h, item, aim) }
@export("demo_look")
pub fn look(h: u64, which: u32) { amon.entities.demo.look(h, which) }
@export("demo_replay")
pub fn replay(h: u64, item: u32, ms: f64, kind: u32, aim: u32) { amon.entities.demo.replay(h, item, ms, kind, aim) }
@export("demo_pose")
pub fn pose(h: u64, item: u32, ax: f64, ay: f64, az: f64, ux: f64, uy: f64, uz: f64, ex: f64, ey: f64, ez: f64, reach: f64) {
    amon.entities.demo.pose(h, item, [ax, ay, az], [ux, uy, uz], [ex, ey, ez], reach)
}
@export("demo_gesture")
pub fn gesture(h: u64, item: u32, which: u32, ms: f64, end: f64, aim: u32, calm: u32, fov: f64) { amon.entities.demo.gesture(h, item, which, ms, end, aim, calm, fov) }
@export("demo_hand")
pub fn hand(h: u64, which: u32, slot: u32, pose: i32, ax: f64, ay: f64, az: f64, fx: f64, fy: f64, fz: f64, px: f64, py: f64, pz: f64, wx: f64, wy: f64, wz: f64) {
    amon.entities.demo.hand(h, which, slot, pose, [ax, ay, az], [fx, fy, fz], [px, py, pz], [wx, wy, wz])
}
@export("demo_doing")
pub fn doing(h: u64, item: u32, which: u32, ms: f64, hands: u32, person: u32) { amon.entities.demo.doing(h, item, which, ms, hands, person) }
@export("demo_crowd")
pub fn crowd(h: u64, frames: u32, busy: u32) { amon.entities.demo.crowd(h, frames, busy) }
@export("demo_reel")
pub fn reel(h: u64, act: u32, arg: u32, item: u32, from: f64, to: f64, flags: u32, turn: f64, side: f64, person: u32, dressed: u32, pitch: f64) {
    amon.entities.demo.reel(h, amon.entities.demo.Reel { act, arg: arg.to_u8(), item: item.to_u8(), from, to, flags: flags.to_u8(), turn, side, person: person.to_u8(), dressed: dressed != 0, pitch })
}
@export("demo_arm")
pub fn arm(h: u64, item: u32, what: u32, x: f64, y: f64, z: f64, rx: f64, ry: f64, rz: f64, eye: f64) { amon.entities.demo.arm(h, item, what, [x, y, z], [rx, ry, rz], eye) }
@export("demo_freeze")
pub fn freeze(h: u64, item: u32, ms: f64, end: u32) { amon.entities.demo.freeze(h, item, ms, end) }
`

/** Devuelve la carpeta con `demo.wasm`. */
export function build(): string {
  const folder = join(tmpdir(), `amon-entities-demo-${Bun.hash(blood).toString(36)}`)
  // Para sacar otra tanda, o probar otras poses, sin compilar de nuevo.
  if (process.argv.includes('--sin-armar') && existsSync(join(folder, 'demo.wasm'))) return folder
  const copy = join(folder, 'blood')
  const members = ['config', 'worldgen', 'protocol', 'sim', 'game', 'golden', 'web', 'gfx', 'entities']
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

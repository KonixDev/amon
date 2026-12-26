/**
 * Corre cielo, vegetación y pasto (`escena.txt`) contra el WebGL2 de mentira de `gfx/pruebas/simulado.ts`: revisa cada
 * llamada, los shaders (con `GLSLANG=ruta` o `glslangValidator`) y que un cuadro en régimen no pida memoria.
 * `CALIDAD` = 0, 1 o 2. `SIN_MODELOS=1` esconde `models/` y el manifiesto: prueba las formas simples. Desde la raíz del repo:
 * `bun blood/nature/pruebas/simulado.ts [carpeta para los shaders]`
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('../../../', import.meta.url).pathname
const blood = join(root, 'blood')
const folder = join(tmpdir(), `amon-nature-simulado-${Bun.hash(root).toString(36)}`)
const copy = join(folder, 'blood')
const members = ['config', 'worldgen', 'golden', 'web', 'gfx', 'nature']
for (const name of [...members, 'scripts']) {
  rmSync(join(copy, name), { recursive: true, force: true })
  cpSync(join(blood, name), join(copy, name), { recursive: true })
}
mkdirSync(join(copy, 'demo'), { recursive: true })
const dep = (name: string, ffi = ''): string => `        Dep { name: "amon.${name}", source: .Path { path: "../${name}" }, caps: []${ffi} }`
writeFileSync(join(copy, 'demo/package.blood'), `Package {
    name: "amon.demo"
    entry: "amon.demo.root"
    caps: []
    deps: [\n${[dep('web', ', allow_ffi: true'), dep('worldgen'), dep('gfx'), dep('nature')].join('\n')}\n    ]
    ffi: Ffi { symbols: ["demo_*"] }
}
`)
const scene = readFileSync(new URL('escena.txt', import.meta.url), 'utf8')
writeFileSync(join(copy, 'demo/main.blood'), scene.replace('const QUALITY: u8 = 1', `const QUALITY: u8 = ${Number(process.env['CALIDAD'] ?? 1)}`))
writeFileSync(join(copy, 'workspace.blood'), `Workspace { members: [${[...members, 'demo'].map((m) => `"${m}"`).join(', ')}] }\n`)
const built = Bun.spawnSync(['bash', join(copy, 'scripts/blood.sh'), 'build', 'amon.demo.root', '--target', 'wasm32', '--emit', 'cdylib', '-o', join(folder, 'demo.wasm')], {
  env: { ...process.env, AISLADO: '' }, stdout: 'pipe', stderr: 'pipe',
})
if (built.exitCode !== 0) throw new Error(`no compila:\n${built.stdout.toString()}${built.stderr.toString()}`)

// La prueba de `gfx` con esta escena en lugar de su demo.
const swap = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`gfx/pruebas/simulado.ts cambió: falta ${from}`)
  return text.replace(from, () => to)
}
let test = readFileSync(join(blood, 'gfx/pruebas/simulado.ts'), 'utf8')
test = swap(test, "import { assets, build } from '../demo/armar.ts'",
  `const assets = ${JSON.stringify(process.env['SIN_MODELOS'] ? join(folder, 'nada') : join(root, 'assets'))}\nconst build = (): string => ${JSON.stringify(folder)}`)
test = swap(test, "new URL('../../../', import.meta.url).pathname", JSON.stringify(root))
test = test.replaceAll("'../../web/puente/gl.ts'", JSON.stringify(join(blood, 'web/puente/gl.ts')))
// Leer una imagen pasa por la GPU, y la demo de `gfx` no lo usa.
test = swap(test, 'drawBuffers: () => {},', 'drawBuffers: () => {}, texImage2D: () => {}, framebufferTexture2D: () => {}, readPixels: () => {},')
test = swap(test, '(what === 0x84ff ? 16', "(what === C['ACTIVE_TEXTURE'] ? C['TEXTURE0']! + unit : what === C['TEXTURE_BINDING_2D'] ? units[unit]!.get(C['TEXTURE_2D']!) ?? null : what === 0x84ff ? 16")
if (process.env['SIN_MODELOS']) test = swap(test, 'if (level > 0) problem(', "if (level > 0 && !string(p, n).startsWith('falta el archivo')) problem(")
const file = join(folder, 'prueba.ts')
writeFileSync(file, test)
const run = Bun.spawnSync(['bun', file, ...process.argv.slice(2)], { stdout: 'inherit', stderr: 'inherit' })
process.exit(run.exitCode ?? 1)

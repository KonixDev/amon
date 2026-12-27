/**
 * Rehace todos los archivos de casos. Con `--comprobar` deja todo como estaba y falla si lo guardado no
 * coincide con lo que da hoy el generador; con `--detalle` dice cuántos casos tiene cada función.
 *
 * Los de `worldgen` y `sites-extra` salen del mundo de Blood (`blood/mundo`, que compila a WASM: hacen falta Blood y
 * `wasm-ld`); los demás, del TypeScript de `shared/`.
 */
import { basename, join } from 'node:path'
import type { Cases } from './formato.ts'

const check = process.argv.includes('--comprobar')
const detail = process.argv.includes('--detalle')
const casesPath = (name: string): string => join(import.meta.dir, `../casos/${name}.txt`)
const read = async (path: string): Promise<string | null> => (await Bun.file(path).exists() ? Bun.file(path).text() : null)
const fromBlood: readonly string[] = ['worldgen', 'sites-extra']
let failures = 0

function report(name: string, saved: string | null, text: string): void {
  if (check && saved !== text) {
    failures++
    console.error(`MAL ${name}.txt no coincide con lo que da hoy ${fromBlood.includes(name) ? 'el mundo de Blood' : 'el TypeScript'}: bun blood/golden/gen/todo.ts`)
  } else console.log(`OK  ${name}: ${text.split('\n').filter((line) => line !== '' && !line.startsWith('#')).length} renglones, ${text.length} bytes`)
}

for (const name of ['worldgen', 'protocol', 'sim', 'game']) {
  const { build } = await import(`./${name}.ts`) as { build: () => Cases }
  const cases = build()
  const text = cases.text()
  report(name, await read(casesPath(name)), text)
  if (!check) await Bun.write(casesPath(name), text)
  if (detail) for (const [fn, count] of cases.counts) console.log(`      ${fn} ${count}`)
}

// Los de quien escribe cada módulo: cada uno guarda su archivo al correrlo.
for (const file of Array.from(new Bun.Glob('{*-extra,interop-*}.ts').scanSync(import.meta.dir)).sort()) {
  const name = basename(file, '.ts')
  const path = casesPath(name)
  const saved = await read(path)
  const run = Bun.spawnSync(['bun', join(import.meta.dir, file)], { stdout: 'ignore', stderr: 'inherit' })
  const text = await read(path)
  if (run.exitCode !== 0 || text === null) {
    failures++
    console.error(`MAL ${file} salió con ${run.exitCode}`)
    continue
  }
  report(name, saved, text)
  if (check && saved !== null && saved !== text) await Bun.write(path, saved)
}
process.exit(failures === 0 ? 0 : 1)

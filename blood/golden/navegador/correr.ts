/**
 * El mundo de Blood tiene que dar lo mismo en todos lados: compila `amon.worldgen` nativo y para WebAssembly, saca
 * los hashes de 64 sectores y los compara con los de `golden/casos/sector-hashes.json`.
 *
 *   bun blood/golden/navegador/correr.ts                    nativo, WASM en Bun y WASM en Chromium
 *   bun blood/golden/navegador/correr.ts --sin-navegador    sin Chromium
 *   bun blood/golden/navegador/correr.ts --guardar          rehace los guardados, si todos dan lo mismo
 *
 * `--guardar` es solo para cuando el mundo cambió a propósito, con `WORLDGEN_VERSION` nueva en `config/config.blood`.
 */
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import saved from '../casos/sector-hashes.json'
import { sectorsOf, wasmHashes } from './hashes.ts'

const root = join(import.meta.dir, '../..')
const useBrowser = !process.argv.includes('--sin-navegador')
const save = process.argv.includes('--guardar')

function run(command: string[], what: string): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(command)
  if (exitCode !== 0) throw new Error(`${what} salió con ${exitCode}\n${stdout.toString()}${stderr.toString()}`)
  return stdout.toString()
}

async function inChromium(wasm: Uint8Array<ArrayBuffer>): Promise<{ name: string; hashes: number[][] }> {
  const { chromium } = await import('playwright')
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, 'pagina.ts')], target: 'browser' })
  const bundle = built.outputs[0]
  if (!built.success || !bundle) throw new AggregateError(built.logs, 'No se pudo armar la página de prueba')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.addScriptTag({ content: await bundle.text(), type: 'module' })
    await page.waitForFunction(() => window.hashesOf !== undefined, undefined, { timeout: 60_000 })
    const hashes = await page.evaluate(
      ([data, worlds]) => window.hashesOf(data, worlds),
      [Buffer.from(wasm).toString('base64'), saved.worlds.map(({ seed, size }) => ({ seed, size }))] as const,
    )
    return { name: `Chromium ${browser.version()}`, hashes }
  } finally {
    await browser.close()
  }
}

// Una copia con lo justo: así este programa no entra en el workspace del juego.
const copy = await mkdtemp(join(tmpdir(), 'amon-navegador-'))
let failures = 0
try {
  await mkdir(join(copy, 'golden'))
  for (const part of ['scripts', 'config', 'worldgen', 'golden/golden.blood', 'golden/package.blood', 'golden/navegador']) {
    await cp(join(root, part), join(copy, part), { recursive: true })
  }
  await Bun.write(join(copy, 'workspace.blood'), 'Workspace { members: ["config", "worldgen", "golden", "golden/navegador"] }\n')
  const env = { ...process.env }
  delete env['AISLADO']
  delete env['BLOOD_DB']
  const build = (what: string, ...args: string[]): void => {
    const { exitCode, stdout, stderr } = Bun.spawnSync([join(copy, 'scripts/blood.sh'), 'build', 'amon.navegador.main', ...args], { env })
    if (exitCode !== 0) throw new Error(`No compiló ${what}\n${stdout.toString()}${stderr.toString()}`)
  }
  const native = join(copy, 'hashes')
  const wasmPath = join(copy, 'hashes.wasm')
  build('el programa nativo', '-o', native)
  build('el .wasm', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', wasmPath)

  const wasm = new Uint8Array(await Bun.file(wasmPath).arrayBuffer())
  const results = [
    {
      name: `Blood nativo (${process.platform} ${process.arch})`,
      hashes: saved.worlds.map(({ seed, size }) => run([native, String(seed), String(size), ...sectorsOf(size).flat().map(String)], 'El programa nativo').trim().split('\n').map(Number)),
    },
    { name: `WASM en Bun ${Bun.version}`, hashes: await wasmHashes(wasm, saved.worlds) },
  ]
  if (useBrowser) results.push(await inChromium(wasm))

  const version = Number(/WORLDGEN_VERSION: u16 = (\d+)/.exec(await Bun.file(join(copy, 'config/config.blood')).text())?.[1])
  if (!save && saved.worldgenVersion !== version) {
    failures++
    console.error(`MAL lo guardado es de la versión ${saved.worldgenVersion} del mundo y config.blood dice ${version}: --guardar`)
  }
  // Al guardar, la vara es el nativo.
  const expected = save ? saved.worlds.map((world, w) => ({ ...world, hashes: results[0]!.hashes[w]! })) : saved.worlds
  expected.forEach(({ seed, size, hashes }, w) => {
    for (const result of results) {
      const got = result.hashes[w] ?? []
      const wrong = hashes.flatMap((hash, i) => (got[i] === hash ? [] : [i]))
      failures += wrong.length
      console.log(`${wrong.length === 0 ? 'OK ' : 'MAL'} semilla ${seed}, ${size} m: ${hashes.length - wrong.length}/${hashes.length} iguales ${save ? 'al nativo' : 'a lo guardado'} en ${result.name}`)
      for (const i of wrong.slice(0, 5)) console.error(`  sector ${i} (${sectorsOf(size)[i]!.join(', ')}): ${got[i]} · ${save ? 'nativo' : 'guardado'} ${hashes[i]}`)
    }
  })
  if (save && failures === 0) {
    const lines = expected.map((world) => `    ${JSON.stringify(world)}`).join(',\n')
    const path = join(root, 'golden/casos/sector-hashes.json')
    await Bun.write(path, `{\n  "worldgenVersion": ${version},\n  "worlds": [\n${lines}\n  ]\n}\n`)
    console.log(`Guardado ${path}`)
  }
} finally {
  await rm(copy, { recursive: true, force: true })
}
process.exit(failures === 0 ? 0 : 1)

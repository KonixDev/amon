/** Genera los mismos sectores en Chromium de verdad y los compara con Bun y con lo guardado. */
import { join } from 'node:path'
import { chromium } from 'playwright'
import { HASH_WORLDS, sectorHashes } from '../../shared/test/sector-hashes.ts'
import saved from '../../shared/test/sector-hashes.json'

const built = await Bun.build({ entrypoints: [join(import.meta.dir, 'page.ts')], target: 'browser' })
const bundle = built.outputs[0]
if (!built.success || !bundle) throw new AggregateError(built.logs, 'No se pudo armar la página de prueba')

const browser = await chromium.launch()
let failures = 0
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: await bundle.text(), type: 'module' })
  await page.waitForFunction(() => window.hashes !== undefined, undefined, { timeout: 60_000 })
  const inBrowser = await page.evaluate(() => window.hashes)
  HASH_WORLDS.forEach((params, w) => {
    const inBun = sectorHashes(params)
    const stored = saved.worlds[w]?.hashes ?? []
    let equal = 0
    for (let i = 0; i < 64; i++) {
      const values = [inBun[i], inBrowser[w]?.[i], stored[i]]
      if (values[0] !== undefined && values.every((v) => v === values[0])) equal++
      else console.error(`  sector ${i}: Bun ${values[0]} · Chromium ${values[1]} · guardado ${values[2]}`)
    }
    failures += 64 - equal
    console.log(`${equal === 64 ? 'OK ' : 'MAL'} semilla ${params.seed}, ${params.size} m: ${equal}/64 iguales en Bun, Chromium ${browser.version()} y el valor guardado`)
  })
} finally {
  await browser.close()
}
process.exit(failures === 0 ? 0 : 1)

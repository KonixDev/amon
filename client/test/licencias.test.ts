import { expect, test } from 'bun:test'
import { join } from 'node:path'
import config from '../vite.config.ts'

/** El aviso MIT tiene que viajar entero con lo que se distribuye: los dos clientes llevan el de Three.js. */
const NOTICE = [
  'Copyright © 2010-2026 three.js authors',
  'The above copyright notice and this permission notice shall be included in',
  'THE SOFTWARE IS PROVIDED "AS IS"',
]
const PATH = 'licencias/three-MIT.txt'

test('Blood: el aviso está en la carpeta de la página, que el build copia entera', async () => {
  const text = await Bun.file(join(import.meta.dir, '../../blood/web/pagina', PATH)).text()
  for (const line of NOTICE) expect(text).toContain(line)
})

test('cliente TypeScript: el build emite el aviso de la versión de Three.js que empaqueta', () => {
  const emitted: { fileName?: string; source?: unknown }[] = []
  for (const plugin of (config.plugins ?? []) as { generateBundle?: unknown }[]) {
    if (typeof plugin.generateBundle === 'function') plugin.generateBundle.call({ emitFile: (file: { fileName?: string; source?: unknown }) => emitted.push(file) })
  }
  const file = emitted.find((one) => one.fileName === PATH)
  expect(file).toBeDefined()
  for (const line of NOTICE) expect(String(file?.source)).toContain(line)
})

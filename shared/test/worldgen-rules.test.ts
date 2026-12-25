import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { findViolations } from './worldgen-rules.ts'

const folder = join(import.meta.dir, '../src/worldgen')
const configFile = join(import.meta.dir, '../src/config.ts')
const check = (code: string): string[] => findViolations(join(folder, 'x.ts'), code, folder, configFile)

describe('reglas de determinismo de worldgen', () => {
  test('el código real está limpio', async () => {
    const files = [...new Bun.Glob('**/*').scanSync(folder)]
    expect(files.length).toBeGreaterThan(8)
    expect(files.filter((f) => !f.endsWith('.ts'))).toEqual([])
    const found: string[] = []
    for (const f of files) {
      const path = join(folder, f)
      found.push(...findViolations(path, await Bun.file(path).text(), folder, configFile))
    }
    expect(found).toEqual([])
  })

  test.each([
    'Math.sin(1)', 'Math.random()', 'Math.pow(2, 3)', 'Math.round(1.5)', 'Math.PI', 'Math["sin"](1)',
    'const { sin } = Math', 'const m = Math', 'globalThis.Math.exp(1)', 'Date.now()', 'new Date()',
    '2 ** 3', 'let a = 2; a **= 2', 'new Intl.NumberFormat()', '(1).toLocaleString()',
    'performance.now()', 'crypto.getRandomValues(a)', 'import x from "three"',
    'import { a } from "../protocol/index.ts"', 'export * from "../sim/index.ts"',
    'const a = import("node:fs")', 'const a = import(name)', 'require("fs")', 'const o = { Math }',
    'navigator.hardwareConcurrency', '"a".localeCompare("b")', 'names.sort((a, b) => a.localeCompare(b))',
    'type A = import("three").Vector3', 'import.meta.url',
  ])('detecta: %s', (code) => {
    expect(check(code).length).toBeGreaterThan(0)
  })

  test.each([
    'Math.sqrt(2) + Math.floor(1.2) + Math.abs(-1) + Math.min(1, 2) + Math.max(1, 2) + Math.imul(3, 4)',
    'import { SECTOR_SIZE } from "../config.ts"', 'import { a } from "./noise.ts"', '// Math.sin en un comentario',
  ])('acepta: %s', (code) => {
    expect(check(code)).toEqual([])
  })
})

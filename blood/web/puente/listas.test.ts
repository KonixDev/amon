/** Lo que está escrito dos veces, de los dos lados del puente, dice lo mismo. */
import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ATTRS, On, STYLES, TAGS } from './dom.ts'

const BLOOD = join(import.meta.dir, '../..')
const read = (path: string): string => readFileSync(join(BLOOD, path), 'utf8')
const strings = (source: string, name: string): string[] => {
  const body = new RegExp(`const ${name}: \\[str; (\\d+)\\] = \\[([^\\]]*)\\]`).exec(source)
  const found = [...body?.[2]?.matchAll(/"([^"]*)"/g) ?? []].map(([, text]) => text!)
  expect(found).toHaveLength(Number(body?.[1]))
  return found
}

test('etiquetas, atributos, estilos y tipos de evento', () => {
  const dom = read('ui/dom.blood')
  expect(strings(dom, 'TAGS')).toEqual([...TAGS])
  expect(strings(dom, 'ATTRS')).toEqual([...ATTRS])
  expect(strings(dom, 'STYLES')).toEqual([...STYLES])
  const kinds = [...dom.matchAll(/pub const On\.(\w+): u8 = (\d+)/g)].map(([, name, value]) => [name!, Number(value)])
  expect(Object.fromEntries(kinds)).toEqual(Object.fromEntries(Object.entries(On).map(([name, value]) => [name.toUpperCase(), value])))
})

test('el puente implementa todo lo que declara host.blood, y nada más', () => {
  const declared = [...read('web/host.blood').matchAll(/= "(web_\w+)";/g)].map(([, name]) => name!)
  const written = [...read('web/puente/host.ts').matchAll(/^ {4}(web_\w+):/gm)].map(([, name]) => name!)
  expect(declared.length).toBeGreaterThan(20)
  expect(written.sort()).toEqual(declared.sort())
})

test('cada ícono está en assets', () => {
  // Vacío = número reservado sin objeto todavía. Que todo `ItemId` conocido tenga su ícono lo mira `ui/body_tests.blood`.
  for (const name of strings(read('ui/icons.blood'), 'ICONS').filter((icon) => icon !== '')) expect(existsSync(join(BLOOD, `../assets/icons/${name}.webp`))).toBe(true)
})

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

test('cada ícono está en assets, con su grabado', () => {
  // Vacío = número reservado sin objeto todavía. Que todo `ItemId` conocido tenga su ícono lo mira `ui/body_tests.blood`.
  for (const name of strings(read('ui/icons.blood'), 'ICONS').filter((icon) => icon !== '')) for (const folder of ['icons', 'ui/engravings']) expect(existsSync(join(BLOOD, `../assets/${folder}/${name}.webp`))).toBe(true)
})

test('los símbolos: uno por lugar de la tira, en el mismo orden', () => {
  const glyphs = [...read('ui/icons.blood').matchAll(/pub const Glyph\.\w+: u32 = (\d+)/g)].map(([, at]) => Number(at))
  const count = Number(/GLYPH_COUNT: u32 = (\d+)/.exec(read('ui/icons.blood'))?.[1])
  expect(glyphs).toEqual(Array.from({ length: count }, (_, i) => i))
  // WebP sin pérdida: el ancho menos uno va en 14 bits después de la firma. Cada símbolo mide 128.
  const strip = readFileSync(join(BLOOD, '../assets/ui/symbols.webp'))
  expect(strip.toString('latin1', 12, 16)).toBe('VP8L')
  expect((strip.readUInt32LE(21) & 0x3fff) + 1).toBe(count * 128)
  // La hoja de estilos corre la tira de a un lugar.
  expect(read('web/pagina/style.css')).toContain(`calc(var(--v) * 100% / ${count - 1}) 0 / ${count}00% 100%`)
})

import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'

const assets = join(import.meta.dir, '../../assets')
const HEADER = ['archivo', 'origen (URL)', 'autor', 'licencia', 'cambios']
/** Se cubre a sí mismo: puede tener fila (la tabla generada la trae), pero no la necesita. */
const CREDITS_FILE = 'CREDITOS.md'

/** `*` vale por cualquier nombre dentro de una carpeta; nunca cruza `/`. */
function matcher(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '[^/]+')
  return new RegExp(`^${escaped}$`)
}

/** La licencia con su enlace: CC BY pide decir cuál es y dónde leerla. */
const CC_BY = 'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)'

/** La fonoteca del Servicio de Parques de EE. UU. es de dominio público (lo dice su página), mezclada con tomas CC0. */
const NPS = 'Dominio público (NPS) y CC0 1.0'

/**
 * CC0 en todos lados. Las letras pueden ser OFL, y las imágenes propias de la interfaz (`ui/`, autor `AMON`), CC BY 4.0.
 * Los modelos de terceros y lo que se dibuja de ellos (íconos y grabados) también pueden ser CC BY 4.0 si el origen enlaza
 * al original: esos autores van además en los créditos del juego (`tools/assets/test`). Los sonidos, además, dominio público de `nps.gov`.
 */
function isAllowed(pattern: string, license: string, origin: string, author: string): boolean {
  if (license === CC_BY) {
    if (pattern.startsWith('ui/') && author === 'AMON') return true
    return /^(models|icons|ui\/engravings)\//.test(pattern) && /https:\/\/\S+/.test(origin)
  }
  if (license === NPS) return pattern.startsWith('sounds/') && /^https:\/\/www\.nps\.gov\//.test(origin)
  return /^CC0( 1\.0)?$/.test(license) || (pattern.startsWith('fonts/') && license === 'SIL OFL 1.1')
}

/** Todo lo que está mal entre los archivos de assets/ y la tabla (vacío = en regla). */
function creditProblems(files: readonly string[], markdown: string): string[] {
  const rows = markdown.split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map((line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()))
  const [header, separator, ...entries] = rows
  if (header?.join('|') !== HEADER.join('|') || !separator?.every((cell) => /^:?-+:?$/.test(cell))) {
    return [`la tabla no empieza con las columnas ${HEADER.join(' | ')}`]
  }
  const problems: string[] = []
  const covered = new Set<string>()
  for (const cells of entries) {
    const pattern = (cells[0] ?? '').replace(/^`(.*)`$/, '$1')
    if (cells.length !== HEADER.length || cells.some((cell) => cell === '')) {
      problems.push(`fila incompleta: ${pattern}`)
      continue
    }
    if (!isAllowed(pattern, cells[3] ?? '', cells[1] ?? '', cells[2] ?? '')) {
      problems.push(`licencia no admitida: ${pattern}`)
      continue
    }
    const regex = matcher(pattern)
    const matches = files.filter((file) => regex.test(file))
    if (matches.length === 0) problems.push(`fila que no cubre ningún archivo: ${pattern}`)
    for (const file of matches) covered.add(file)
  }
  for (const file of files) {
    if (file !== CREDITS_FILE && !covered.has(file)) problems.push(`archivo sin entrada: ${file}`)
  }
  return problems
}

test('todo archivo de assets/ tiene su entrada en CREDITOS.md y ninguna fila sobra', async () => {
  const files = [...new Bun.Glob('**/*').scanSync({ cwd: assets, dot: true })]
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !file.endsWith('.DS_Store'))
  expect(creditProblems(files, await Bun.file(join(assets, CREDITS_FILE)).text())).toEqual([])
})

describe('reglas de la tabla', () => {
  const table = (...rows: string[]): string =>
    ['# Créditos', '', `| ${HEADER.join(' | ')} |`, '| --- | --- | --- | --- | --- |', ...rows].join('\n')
  const row = (pattern: string, license = 'CC0 1.0'): string =>
    `| \`${pattern}\` | https://polyhaven.com/a/x | Alguien | ${license} | Reducida |`

  test('acepta archivos exactos, comodines y la fila propia de CREDITOS.md', () => {
    const files = [CREDITS_FILE, 'manifest.json', 'terrain/grass_color.webp', 'terrain/grass_orm.webp', 'models/trees/pine_a.glb']
    const rows = [row('terrain/grass_*.webp'), row('models/trees/*'), row('manifest.json', 'CC0'), row(CREDITS_FILE)]
    expect(creditProblems(files, table(...rows))).toEqual([])
    expect(creditProblems([CREDITS_FILE], table())).toEqual([])
  })

  test('OFL solo en las letras y CC BY 4.0 sin enlace externo solo en la interfaz propia de AMON', () => {
    const files = ['fonts/a.woff2', 'ui/a.webp']
    const ownUi = `| \`ui/a.webp\` | Imagen propia | AMON | ${CC_BY} | Reducida |`
    const ownOther = `| \`a.glb\` | Imagen propia | AMON | ${CC_BY} | Reducida |`
    expect(creditProblems(files, table(row('fonts/a.woff2', 'SIL OFL 1.1'), ownUi))).toEqual([])
    expect(creditProblems(['a.glb'], table(row('a.glb', 'SIL OFL 1.1')))).toContain('licencia no admitida: a.glb')
    expect(creditProblems(['a.glb'], table(ownOther))).toContain('licencia no admitida: a.glb')
    expect(creditProblems(['ui/a.webp'], table(row('ui/a.webp', 'Propia del proyecto')))).toContain('licencia no admitida: ui/a.webp')
  })

  test('CC BY 4.0 solo en modelos, íconos y grabados, con el enlace a la licencia y al original', () => {
    const license = 'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)'
    expect(creditProblems(['models/arma.glb'], table(row('models/arma.glb', license)))).toEqual([])
    expect(creditProblems(['ui/engravings/arma.webp'], table(row('ui/engravings/arma.webp', license)))).toEqual([])
    expect(creditProblems(['ui/fondo.webp'], table(row('ui/fondo.webp', license)))).toContain('licencia no admitida: ui/fondo.webp')
    expect(creditProblems(['terrain/a.webp'], table(row('terrain/a.webp', license)))).toContain('licencia no admitida: terrain/a.webp')
    for (const bad of [row('models/arma.glb', 'CC BY 4.0'), row('models/arma.glb', license.replace('/by/', '/by-nc/')), `| \`models/arma.glb\` | Sketchfab | Alguien | ${license} | Reducida |`]) {
      expect(creditProblems(['models/arma.glb'], table(bad))).toContain('licencia no admitida: models/arma.glb')
    }
  })

  test('dominio público solo en los sonidos y si el origen es la página del Servicio de Parques', () => {
    const line = (pattern: string, origin: string): string => `| \`${pattern}\` | ${origin} | NPS | Dominio público (NPS) y CC0 1.0 | Recortado |`
    expect(creditProblems(['sounds/a.bin'], table(line('sounds/a.bin', 'https://www.nps.gov/yell/a.htm')))).toEqual([])
    expect(creditProblems(['sounds/a.bin'], table(line('sounds/a.bin', 'https://otra.com/nps.gov')))).toContain('licencia no admitida: sounds/a.bin')
    expect(creditProblems(['models/a.glb'], table(line('models/a.glb', 'https://www.nps.gov/yell/a.htm')))).toContain('licencia no admitida: models/a.glb')
  })

  test('MIT no entra: lo ajeno es CC0 o CC BY', () => {
    expect(creditProblems(['models/player/player.glb'], table(row('models/player/player.glb', 'MIT')))).toContain('licencia no admitida: models/player/player.glb')
  })

  test('falla un archivo sin cubrir', () => {
    expect(creditProblems(['a.glb', 'b.glb'], table(row('a.glb')))).toEqual(['archivo sin entrada: b.glb'])
  })

  test('falla una fila que no cubre ningún archivo, exacta o con comodín', () => {
    expect(creditProblems(['a.glb'], table(row('a.glb'), row('viejo.glb'), row('terrain/*'))))
      .toEqual(['fila que no cubre ningún archivo: viejo.glb', 'fila que no cubre ningún archivo: terrain/*'])
  })

  test('el comodín no cruza carpetas y el resto del nombre es literal', () => {
    expect(creditProblems(['models/trees/pine.glb'], table(row('models/*')))).toHaveLength(2)
    expect(creditProblems(['models/trees/pine.glb'], table(row('**')))).toHaveLength(2)
    expect(creditProblems(['terrain/grassXwebp'], table(row('terrain/grass.webp')))).toHaveLength(2)
  })

  test('una fila incompleta o con otra licencia no cubre nada', () => {
    for (const bad of [
      '| `a.glb` | https://x.org | | CC0 1.0 | Reducida |',
      '| `a.glb` | https://x.org | Alguien | CC0 1.0 |',
      row('a.glb', 'CC-BY 4.0'), row('a.glb', 'No es CC0'),
    ]) {
      const problems = creditProblems(['a.glb'], table(bad))
      expect(problems).toHaveLength(2)
      expect(problems).toContain('archivo sin entrada: a.glb')
    }
  })

  test('exige las cinco columnas del encabezado', () => {
    expect(creditProblems([], '| Archivo | Origen | Autor | Licencia |\n|---|---|---|---|')).toHaveLength(1)
    expect(creditProblems([], '')).toHaveLength(1)
  })
})

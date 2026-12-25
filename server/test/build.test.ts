import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clearBuild } from '../build.ts'

test('clearBuild borra solo ejecutables y client/, dejando data/ y archivos ajenos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'amon-build-'))
  try {
    mkdirSync(join(dir, 'data'), { recursive: true })
    mkdirSync(join(dir, 'client'), { recursive: true })
    writeFileSync(join(dir, 'data/mundo.db'), 'partida-guardada')
    writeFileSync(join(dir, 'notas.txt'), 'no tocar')
    writeFileSync(join(dir, 'amon-server'), 'bin-unix')
    writeFileSync(join(dir, 'amon-server.exe'), 'bin-win')
    writeFileSync(join(dir, 'client/index.html'), '<h1>amon</h1>')

    clearBuild(dir)

    expect(existsSync(join(dir, 'amon-server'))).toBe(false)
    expect(existsSync(join(dir, 'amon-server.exe'))).toBe(false)
    expect(existsSync(join(dir, 'client'))).toBe(false)
    expect(readFileSync(join(dir, 'data/mundo.db'), 'utf8')).toBe('partida-guardada')
    expect(readFileSync(join(dir, 'notas.txt'), 'utf8')).toBe('no tocar')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('clearBuild no falla si la carpeta de salida no existe', () => {
  const missing = join(tmpdir(), `amon-missing-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  expect(existsSync(missing)).toBe(false)
  expect(() => clearBuild(missing)).not.toThrow()
})

test('clearBuild falla y no borra nada si amon-server es una carpeta (por ejemplo --out en la carpeta padre)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'amon-parent-'))
  try {
    const serverDir = join(dir, 'amon-server')
    mkdirSync(join(serverDir, 'data'), { recursive: true })
    mkdirSync(join(dir, 'client'), { recursive: true })
    writeFileSync(join(serverDir, 'data/mundo.db'), 'partida-intacta')
    writeFileSync(join(dir, 'client/index.html'), '<h1>amon</h1>')
    writeFileSync(join(dir, 'amon-server.exe'), 'bin-win')

    expect(() => clearBuild(dir)).toThrow(serverDir)
    expect(readFileSync(join(serverDir, 'data/mundo.db'), 'utf8')).toBe('partida-intacta')
    expect(readFileSync(join(dir, 'client/index.html'), 'utf8')).toBe('<h1>amon</h1>')
    expect(readFileSync(join(dir, 'amon-server.exe'), 'utf8')).toBe('bin-win')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('clearBuild falla y no borra nada si amon-server.exe es una carpeta', () => {
  const dir = mkdtempSync(join(tmpdir(), 'amon-parent-exe-'))
  try {
    const exeDir = join(dir, 'amon-server.exe')
    mkdirSync(exeDir, { recursive: true })
    mkdirSync(join(dir, 'client'), { recursive: true })
    writeFileSync(join(exeDir, 'archivo.txt'), 'no-borrar')
    writeFileSync(join(dir, 'client/index.html'), '<h1>amon</h1>')
    writeFileSync(join(dir, 'amon-server'), 'bin-unix')

    expect(() => clearBuild(dir)).toThrow(exeDir)
    expect(readFileSync(join(exeDir, 'archivo.txt'), 'utf8')).toBe('no-borrar')
    expect(readFileSync(join(dir, 'client/index.html'), 'utf8')).toBe('<h1>amon</h1>')
    expect(readFileSync(join(dir, 'amon-server'), 'utf8')).toBe('bin-unix')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('clearBuild falla y no borra nada si client/ contiene package.json (código fuente del cliente)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'amon-repo-root-'))
  try {
    const clientDir = join(dir, 'client')
    mkdirSync(join(clientDir, 'src'), { recursive: true })
    writeFileSync(join(clientDir, 'package.json'), '{"name":"@amon/client"}')
    writeFileSync(join(clientDir, 'src/main.ts'), 'export const app = 1')
    writeFileSync(join(dir, 'amon-server.exe'), 'bin-win')

    expect(() => clearBuild(dir)).toThrow(clientDir)
    expect(readFileSync(join(clientDir, 'package.json'), 'utf8')).toBe('{"name":"@amon/client"}')
    expect(readFileSync(join(clientDir, 'src/main.ts'), 'utf8')).toBe('export const app = 1')
    expect(readFileSync(join(dir, 'amon-server.exe'), 'utf8')).toBe('bin-win')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

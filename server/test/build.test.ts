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

import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const TOOL_DIR = resolve(import.meta.dir, '..')
export const REPO_DIR = resolve(TOOL_DIR, '../..')
export const ASSETS_DIR = join(REPO_DIR, 'assets')
/** Originales y archivos intermedios: siempre fuera del repo. */
export const CACHE_DIR = process.env.AMON_ASSETS_CACHE ?? join(tmpdir(), 'amon-assets')

export function ensureDir(path: string): string {
  mkdirSync(path, { recursive: true })
  return path
}

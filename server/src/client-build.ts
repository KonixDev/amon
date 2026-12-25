import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

function newest(path: string): number {
  if (!existsSync(path)) return 0
  const info = statSync(path)
  if (!info.isDirectory()) return info.mtimeMs
  let latest = 0
  for (const name of readdirSync(path)) latest = Math.max(latest, newest(join(path, name)))
  return latest
}

/** `true` si falta el cliente o si cambió algo de lo que sale. */
export function clientIsStale(root: string): boolean {
  const built = join(root, 'client/dist/index.html')
  if (!existsSync(built)) return true
  const sources = ['client/src', 'client/index.html', 'client/vite.config.ts', 'client/package.json', 'shared/src', 'bun.lock']
  const latest = Math.max(...sources.map((source) => newest(join(root, source))))
  return latest > statSync(built).mtimeMs
}

export async function buildClient(root: string): Promise<void> {
  const child = Bun.spawn([process.execPath, 'run', '--bun', 'build'], {
    cwd: join(root, 'client'), stdout: 'inherit', stderr: 'inherit',
  })
  if ((await child.exited) !== 0) throw new Error('No se pudo construir el cliente')
}

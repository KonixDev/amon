import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { CACHE_DIR, TOOL_DIR } from './paths.ts'

const CANDIDATES = [
  process.env.BLENDER,
  '/Applications/Blender.app/Contents/MacOS/Blender',
  Bun.which('blender') ?? undefined,
]

function blenderPath(): string {
  const found = CANDIDATES.find((path) => path && existsSync(path))
  if (!found) throw new Error('No encuentro Blender 4.5: indicá la ruta en la variable BLENDER')
  return found
}

/** Hasta tres Blender a la vez entre todos los grupos, con tres hilos cada uno: no ahoga una Mac de 10 núcleos. */
let free = 3
const waiting: Array<() => void> = []

/** Corre un script de Blender sin ventana. Falla si el script lanza o termina mal. */
export async function runBlender(script: string, args: readonly string[]): Promise<void> {
  if (free > 0) free--
  else await new Promise<void>((resume) => waiting.push(resume))
  try {
    await execute(script, args)
  } finally {
    const next = waiting.shift()
    if (next) next()
    else free++
  }
}

async function execute(script: string, args: readonly string[]): Promise<void> {
  const command = [
    blenderPath(), '-b', '--factory-startup', '-noaudio', '-t', '3', '--python-exit-code', '1',
    '-P', join(TOOL_DIR, 'blender', script), '--', ...args,
  ]
  const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (code !== 0) throw new Error(`Blender falló en ${script} ${args.slice(2).join(' ')}\n${out.slice(-1500)}\n${err.slice(-3000)}`)
  for (const line of out.split('\n')) if (/^(TRIS|PACE)/.test(line)) console.log(line)
}

export const SOURCE_DIR = join(CACHE_DIR, 'polyhaven')
export const rawDir = (group: string): string => join(CACHE_DIR, 'raw', group)

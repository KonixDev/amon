import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ASSETS_DIR, CACHE_DIR, TOOL_DIR, ensureDir } from './paths.ts'
import { download } from './polyhaven.ts'

/** Fijo en un commit, como el motor en una versión: lo que se baja es siempre lo mismo. */
const VOICES = 'https://huggingface.co/rhasspy/piper-voices/resolve/6992629d6fdfcf57cbf19cae34e747a532a390f6/es/es_ES'
const NAMES = ['davefx', 'carlfm'] as const
const ENGINE = 'piper-tts==1.9.2'

function run(command: string, ...args: string[]): void {
  const done = Bun.spawnSync([command, ...args], { stdout: 'inherit', stderr: 'pipe' })
  if (done.exitCode !== 0) throw new Error(`${command} ${args.join(' ')}\n${done.stderr.toString().slice(-3000)}`)
}

/** Lo que dicen los guardias: ver `voices/guards.py`. */
export async function buildVoices(): Promise<void> {
  const dir = ensureDir(join(CACHE_DIR, 'voices'))
  await Promise.all(NAMES.flatMap((name) => ['onnx', 'onnx.json'].map((kind) => {
    const file = `es_ES-${name}-medium.${kind}`
    return download(`${VOICES}/${name}/medium/${file}`, join(dir, file))
  })))
  const python = join(dir, 'python/bin/python')
  if (!existsSync(python)) {
    run(process.env['PYTHON'] ?? 'python3.14', '-m', 'venv', join(dir, 'python'))
    run(python, '-m', 'pip', 'install', '--quiet', ENGINE)
  }
  const raw = join(dir, 'guards.wav')
  const target = join(ASSETS_DIR, 'audio/guards.mp3')
  ensureDir(dirname(target))
  run(python, '-I', join(TOOL_DIR, 'voices/guards.py'), dir, raw)
  run('ffmpeg', '-y', '-loglevel', 'error', '-i', raw, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', '6', target)
}

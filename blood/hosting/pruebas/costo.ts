/**
 * Costo para el anfitrión en calidad media usando `blood/scripts/benchmark.ts`:
 * compara la misma ruta (`sin` vs `con`, bloques alternados) con 6 bots corriendo por WebRTC dentro de la pestaña del
 * anfitrión (`con`) frente a los mismos 6 bots contra el servidor nativo (`sin`).
 *
 *   bun blood/hosting/pruebas/costo.ts <amon-server> <amon-bots> [--vueltas 3] [--bots 6] [--salida /tmp/amon-costo]
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { roomOfSecret } from '../../signal/rooms.ts'
import { serve } from './servir.ts'

const args = process.argv.slice(2)
const positional = args.filter((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'))
const [serverBin = '', botsBin = ''] = positional
if (!serverBin || !botsBin) {
  console.error('uso: bun blood/hosting/pruebas/costo.ts <amon-server> <amon-bots> [--vueltas 3] [--bots 6] [--salida <dir>]')
  process.exit(2)
}
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  const val = at < 0 ? undefined : args[at + 1]
  return val === undefined || val.startsWith('--') ? fallback : val
}

const passes = option('vueltas', '3')
const botCount = option('bots', '6')
const outDir = resolve(option('salida', join(tmpdir(), 'amon-costo')))
const clientSrc = join(import.meta.dir, '../../dist/client')

const work = mkdtempSync(join(tmpdir(), 'amon-costo-work-'))
const dirSin = join(work, 'sin')
const dirCon = join(work, 'con')
const dataNat = join(work, 'data-nat')
cpSync(clientSrc, dirSin, { recursive: true })
cpSync(clientSrc, dirCon, { recursive: true })

const secret = '11'.repeat(32)
const room = roomOfSecret(secret)
const sig = serve(clientSrc, 0)

let currentBots: Bun.Subprocess | null = null
let activeMode: 'sin' | 'con' | null = null

const killBots = async (): Promise<void> => {
  const prev = currentBots
  currentBots = null
  if (prev) {
    prev.kill('SIGTERM')
    await prev.exited.catch(() => {})
  }
}

const nativePort = 39_100 + Math.floor(Math.random() * 500)
const nativeServer = Bun.spawn(
  [serverBin, '--port', String(nativePort), '--seed', '7', '--size', '2048', '--data', dataNat],
  { env: { ...process.env, AMON_NO_CLIENT: '1' }, stdout: 'ignore', stderr: 'inherit' },
)
for (let i = 0; i < 200; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${nativePort}/info`)
    if (r.ok) break
  } catch {
    await Bun.sleep(50)
  }
}

const spawnBots = (url: string): void => {
  currentBots = Bun.spawn(
    [botsBin, '--url', url, '--count', botCount, '--seconds', '3600'],
    { stdout: 'ignore', stderr: 'ignore' },
  )
}

const ctrl = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname } = new URL(req.url)
    const headers = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' }
    if (pathname === '/mode/sin') {
      if (activeMode !== 'sin') {
        activeMode = 'sin'
        await killBots()
        spawnBots(`ws://127.0.0.1:${nativePort}/ws`)
      }
      return new Response('ok', { headers })
    }
    if (pathname === '/mode/con') {
      activeMode = 'con'
      await killBots()
      spawnBots(`ws://127.0.0.1:${sig.port}/ws`)
      return new Response('ok', { headers })
    }
    return new Response('', { status: 404, headers })
  },
})

// Empaquetamos el arrancador de Party dentro de `con/host-bench.js`.
const hostBenchSrc = join(work, 'host-bench.src.ts')
writeFileSync(hostBenchSrc, `
import { Party, stayAwake } from ${JSON.stringify(join(import.meta.dir, '../../web/puente/salas.ts'))}
const awake = stayAwake()
const res = await fetch(new URL('hosting.wasm', document.baseURI))
const mod = await WebAssembly.compile(await res.arrayBuffer())
const party = new Party({
  module: mod,
  rules: { name: 'Bench', seed: 7, size: 2048, players: 8, pvp: true },
  onReady: () => {
    party.publish('ws://127.0.0.1:${sig.port}/signal/${room}', '${secret}', {
      onState: (state) => {
        if (state === 'open') void fetch('http://127.0.0.1:${ctrl.port}/mode/con').catch(() => {})
      },
    })
  },
  onFailed: (detail) => { console.error('[host-bench]', detail) },
})
window.addEventListener('pagehide', () => {
  party.close()
  awake?.close()
})
`)
const built = await Bun.build({ entrypoints: [hostBenchSrc], outdir: dirCon, target: 'browser', format: 'esm', naming: 'host-bench.js' })
if (!built.success) throw new AggregateError(built.logs, 'no se pudo armar host-bench.js')

const inject = (dir: string, tag: string): void => {
  const htmlPath = join(dir, 'index.html')
  const html = readFileSync(htmlPath, 'utf8')
  writeFileSync(htmlPath, html.replace('<script type="module" src="main.js"></script>', `${tag}\n    <script type="module" src="main.js"></script>`))
}
inject(dirSin, `<script>void fetch('http://127.0.0.1:${ctrl.port}/mode/sin').catch(() => {})</script>`)
inject(dirCon, `<script type="module" src="host-bench.js"></script>`)

const relayBrowser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
try {
  const relayPage = await relayBrowser.newPage()
  await relayPage.goto(`http://127.0.0.1:${sig.port}/bots.html?sala=${room}`)
  await relayPage.waitForFunction(() => document.title === 'lista', undefined, { timeout: 15_000 })

  const bench = Bun.spawn(
    [
      process.execPath,
      join(import.meta.dir, '../../scripts/benchmark.ts'),
      `sin=${dirSin}`,
      `con=${dirCon}`,
      '--calidad', 'medium',
      '--vueltas', passes,
      '--salida', outDir,
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  )
  const code = await bench.exited
  process.exitCode = code
} finally {
  await killBots()
  nativeServer.kill('SIGTERM')
  await nativeServer.exited.catch(() => {})
  await relayBrowser.close()
  await ctrl.stop(true)
  await sig.stop(true)
  rmSync(work, { recursive: true, force: true })
}

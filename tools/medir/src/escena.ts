/**
 * `bun tools/medir/src/escena.ts [--capturas carpeta] [--medir | --tirones | --memoria] [--entrar 5] [--calidad medium] [--entidades carpeta]`
 * Dibuja las piezas, los colocables y lo que va en la mano sin servidor, y mide una base de 500 piezas.
 * `--entidades` usa otra copia de `client/src/render/entities`: así se compara el antes y el después.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import type { Page } from 'playwright'
import { build } from 'vite'
import { PLACES } from '@amon/shared/game'
import { ItemId, PieceState } from '@amon/shared/protocol'
import type { SceneHandle } from '../escena/page.ts'

declare global { interface Window { __escena: SceneHandle } }

const { values } = parseArgs({
  options: {
    capturas: { type: 'string' }, medir: { type: 'boolean', default: false }, calidad: { type: 'string', default: 'medium' },
    entidades: { type: 'string' }, solo: { type: 'string', default: '' }, objetos: { type: 'string', default: '' }, entrar: { type: 'string', default: '0' }, tirones: { type: 'boolean', default: false }, memoria: { type: 'boolean', default: false },
  },
})
const picked = values.objetos.split(',').filter(Boolean).map(Number)
const root = resolve(import.meta.dir, '../../..')
const out = mkdtempSync(join(tmpdir(), 'amon-escena-'))
const HANDS = Object.values(ItemId).filter((i) => i >= ItemId.Hammer && i <= ItemId.BoltRifle || i === ItemId.Syringe || i === ItemId.Medkit || i === ItemId.Bow || i === ItemId.Pistol9mm || PLACES[i] !== undefined || i === ItemId.CodeLock)
  .filter((i) => picked.length === 0 || picked.includes(i))

await build({
  configFile: false, root: resolve(import.meta.dir, '../escena'), base: './', publicDir: false, logLevel: 'error',
  build: { target: 'es2022', outDir: out, emptyOutDir: true }, worker: { format: 'es' },
  resolve: { alias: [{ find: /^.*\/render\/entities\/api\.ts$/, replacement: resolve(values.entidades ?? join(root, 'client/src/render/entities'), 'api.ts') }] },
})
const server = Bun.serve({
  port: 30_000 + Math.floor(Math.random() * 9_999), hostname: '127.0.0.1',
  async fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname)
    if (path.includes('..')) return new Response(null, { status: 404 })
    for (const folder of [out, join(root, 'assets')]) {
      const file = Bun.file(join(folder, path === '/' ? 'index.html' : path))
      if (await file.exists()) return new Response(file)
    }
    return new Response(null, { status: 404 })
  },
})
const args = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio']
if (process.platform === 'darwin') args.push('--use-angle=metal')
// Sin el tope de la pantalla se ve cuánto sobra.
if (values.medir) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync')
const browser = await chromium.launch({ channel: 'chromium', args })

async function open(width: number, height: number, query = ''): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(`  [${m.type()}] ${m.text().slice(0, 600)}`) })
  page.on('pageerror', (e) => { console.error(`  [página] ${e.message}`) })
  await page.goto(`http://127.0.0.1:${server.port}/?calidad=${values.calidad}${query}`)
  await page.waitForFunction(() => window.__escena?.ready, undefined, { timeout: 60_000 })
  return page
}
const wanted = (name: string): boolean => values.solo === '' || values.solo.split(',').includes(name)

try {
  if (values.medir) {
    const page = await open(1920, 1080)
    console.log(`init ${(await page.evaluate(() => window.__escena.initMs)).toFixed(0)} ms`)
    const views = [['de frente', 0, 2, 16, 0, 0.05], ['de lejos', 0, 8, 60, 0, -0.08], ['de espaldas', 0, 2, 16, Math.PI, 0]] as const
    for (const scene of ['none', 'base'] as const) {
      await page.evaluate((s) => { window.__escena.show(s) }, scene)
      for (const [name, x, y, z, yaw, pitch] of views) {
        await page.evaluate((v) => { window.__escena.look(v[0], v[1], v[2], v[3], v[4]) }, [x, y, z, yaw, pitch] as const)
        await page.waitForTimeout(1500)
        const m = await page.evaluate(() => window.__escena.measure(3))
        console.log(`${scene === 'none' ? 'sin base' : 'base 500'} · ${name}: ${m.fps.toFixed(0)} fps (1 % lento ${m.lowFps.toFixed(0)}) · ${m.calls.toFixed(0)} llamadas · ${(m.triangles / 1e6).toFixed(2)} M triángulos · ${m.cpuMs.toFixed(2)} ms de procesador`)
      }
    }
    await page.close()
  }
  if (values.tirones) {
    // Tirones, con el tope de la pantalla: la base entera de golpe con los modelos todavía sin bajar, y después una mejora cada 50 ms.
    const fresh = await open(1920, 1080)
    const jolts = await fresh.evaluate(async () => {
      const e = window.__escena
      e.look(0, 2, 16, 0, 0.05)
      await new Promise((r) => setTimeout(r, 1500))
      const calm = await e.measure(2)
      const loading = e.measure(3)
      e.show('base')
      const arrived = await loading
      const upgrading = e.measure(3)
      for (let i = 0; i < 50; i++) {
        e.set({ id: 1 + i * 7, piece: 1, tier: i % 2 ? 3 : 4, x: (i % 8 - 3.5) * 3, y: 0, z: -1.5, yaw: 0, state: 0 })
        await new Promise((r) => setTimeout(r, 50))
      }
      return { calm: calm.worstMs, arrived: arrived.worstMs, upgrading: (await upgrading).worstMs }
    })
    console.log(`peor cuadro: quieto ${jolts.calm.toFixed(1)} ms · llega la base ${jolts.arrived.toFixed(1)} ms · mejorando ${jolts.upgrading.toFixed(1)} ms`)
    await fresh.close()
  }
  if (values.entrar !== '0') {
    const times: number[] = []
    for (let i = 0; i < Number(values.entrar); i++) {
      const page = await open(1280, 720)
      times.push(await page.evaluate(() => window.__escena.initMs))
      await page.close()
    }
    console.log(`entrada: ${times.map((t) => t.toFixed(0)).join(', ')} ms`)
  }
  if (values.memoria) {
    const read = async (query: string): Promise<{ geometries: number; textures: number }> => {
      const page = await open(960, 600, query)
      const left = await page.evaluate(async (empty) => {
        const e = window.__escena
        // Las dos esperan lo mismo: el mundo también sigue subiendo cosas.
        for (let i = 0; i < 2; i++) {
          if (!empty) {
            e.show('base')
            e.hold(24, false, i === 1)
          }
          await new Promise((r) => setTimeout(r, 2500))
          if (!empty) e.clear()
        }
        await new Promise((r) => setTimeout(r, 1000))
        e.drop()
        await new Promise((r) => setTimeout(r, 300))
        return e.memory()
      }, query !== '')
      await page.close()
      return left
    }
    const [empty, used] = await Promise.all([read('&vacio=1'), read('')])
    console.log(`en la placa sin entidades: ${JSON.stringify(empty)} · después de usarlas y soltarlas: ${JSON.stringify(used)}`)
  }
  if (values.capturas) {
    const folder = resolve(values.capturas)
    mkdirSync(folder, { recursive: true })
    type Shot = (name: string) => Promise<void>
    const inHand = (list: readonly ItemId[]) => async (page: Page, shot: Shot): Promise<void> => {
      for (const item of list) for (const aiming of [false, true]) {
        await page.evaluate((v) => { window.__escena.hold(v[0], v[1]); window.__escena.look(0, 1.6, 0, 0, 0.12, v[1] ? 52 : 75) }, [item, aiming] as const)
        await page.waitForTimeout(aiming ? 450 : 700)
        await shot(`mano-${item}-${aiming ? 'apunta' : 'cadera'}`)
      }
    }
    const half = Math.ceil(HANDS.length / 2)
    const groups: [string, number, number, (page: Page, shot: Shot) => Promise<void>][] = [
      ['casa', 1440, 900, async (page, shot) => {
        await page.evaluate(() => { window.__escena.show('house') })
        await page.waitForTimeout(2000)
        const views = [['casa', 1, 2.4, 9, 0.05, -0.08], ['casa-puerta', -0.4, 1.9, 4.2, 0.25, -0.05], ['casa-cerradura', 6.2, 1.9, 3.4, 0.35, -0.1], ['casa-atras', 0, 2, -7, Math.PI, 0]] as const
        for (const [name, ...at] of views) {
          await page.evaluate((v) => { window.__escena.look(v[0], v[1], v[2], v[3], v[4]) }, at)
          await page.waitForTimeout(500)
          await shot(name)
        }
      }],
      ['colocables', 1440, 900, async (page, shot) => {
        for (const [name, hour, state] of [['colocables-dia', 0.42, 0], ['colocables-noche', 0.98, PieceState.On]] as const) {
          await page.evaluate((v) => { window.__escena.time(v[0]); window.__escena.show('placeables', v[1]); window.__escena.look(0, 2.4, 6.4, 0, -0.2) }, [hour, state] as const)
          await page.waitForTimeout(2500)
          await shot(name)
        }
      }],
      ['mano', 960, 600, inHand(HANDS.slice(0, half))],
      ['mano', 960, 600, inHand(HANDS.slice(half))],
      ['otros', 960, 600, async (page, shot) => {
        await page.evaluate(() => { window.__escena.look(0, 1.6, 0, 0, -0.1, 60) })
        for (const item of HANDS) {
          await page.evaluate((v) => { window.__escena.hold(v, false, true) }, item)
          await page.waitForTimeout(600)
          await shot(`otro-${item}`)
        }
      }],
    ]
    // Las láminas no miden nada: cada grupo va en su página, a la vez.
    await Promise.all(groups.filter(([name]) => wanted(name)).map(async ([, width, height, draw]) => {
      const page = await open(width, height)
      await draw(page, async (name) => { await page.screenshot({ path: join(folder, `${name}.png`) }) })
      await page.close()
    }))
  }
} finally {
  await browser.close()
  await server.stop(true)
  rmSync(out, { recursive: true, force: true })
}

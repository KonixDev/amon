/**
 * Las armas de fuego en una partida de verdad: servidor Blood y dos Chrome. Ana apunta, tira y recarga con cada una, y Beto la mira;
 * deja una tira por acción de cada pantalla.
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<blood/dist/client>] bun blood/ui/demo/armas.ts <carpeta> [--armas 55,57,58] [--medida 1680x720]
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { createWorld, heightAt } = await import('../../../tools/mundo.ts')
const { TestServer, check, closeAll, lookAt, named, openChrome, scenario, stateOf, submitEntry, waitForGame } = await import('../../../tools/e2e/src/lib.ts')
const { findPlace } = await import('../../../tools/e2e/src/lugar.ts')

const flag = (name: string): string | undefined => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1] }
const folder = resolve(process.argv[2] ?? '/tmp/amon-armas'), [width = 1280, height = 720] = (flag('medida') ?? '1280x720').split('x').map(Number)
/** Objeto, munición, cargador, y milisegundos entre tiros y de recarga (`blood/game/weapons.blood`). */
const GUNS: Readonly<Record<number, readonly [name: string, ammo: number, magazine: number, interval: number, reload: number]>> = {
  55: ['sten', 7, 32, 105, 2400], 57: ['rifle', 27, 5, 1500, 3200], 58: ['sg553', 27, 30, 130, 3000],
}
const wanted = (flag('armas') ?? Object.keys(GUNS).join()).split(',').map(Number)
mkdirSync(folder, { recursive: true })

interface Frame { data: string; at: number }
async function film(page: Page): Promise<Frame[]> {
  const cdp = await page.context().newCDPSession(page), frames: Frame[] = []
  cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number }) => {
    frames.push({ data: f.data, at: Date.now() })
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: width, maxHeight: height, everyNthFrame: 1 })
  return frames
}

const world = createWorld({ seed: 7, size: 4096 }), place = findPlace(world), outward = Math.atan2(-place.away.x, -place.away.z)
const spot = (angle: number, far: number): { x: number; y: number; z: number; yaw: number } => {
  const x = place.x - Math.sin(outward) * 14 - Math.sin(outward + angle) * far, z = place.z - Math.cos(outward) * 14 - Math.cos(outward + angle) * far
  return { x, y: heightAt(world, x, z) + 0.3, z, yaw: outward }
}
const server = new TestServer(7, 4096)
await scenario('las armas de fuego', [server], async () => {
  const kit = createInventory(30)
  wanted.forEach((item, i) => {
    const gun = GUNS[item]
    if (!gun) throw new Error(`no sé nada del arma ${item}`)
    kit[i] = { item, count: 1, extra: item === 57 ? 2 : 4 }
    kit[10 + i] = { item: gun[1], count: 60, extra: 0 }
  })
  server.seedPlayers([{ name: 'Ana', at: spot(0, 0), inventory: kit }, { name: 'Beto', at: spot(-1.1, 2.3), inventory: createInventory(30) }])
  await server.start()
  server.command('time 11')
  const host = `localhost:${server.port}`, [ana, beto] = await Promise.all([openChrome('Ana', host, 1), openChrome('Beto', host, 2)])
  await ana.setViewportSize({ width, height })
  const enter = async (page: Page, name: string, query: string): Promise<void> => { await page.goto(`http://${host}/${query}`); await submitEntry(page, name) }
  await Promise.all([enter(beto, 'Beto', '?prueba=1&calidad=media').then(() => waitForGame(beto, 'Beto', 60_000)), enter(ana, 'Ana', '?calidad=media').then(() => ana.waitForSelector('.pause', { timeout: 60_000 }))])
  const seen = named(await stateOf(beto), 'Ana')
  if (!seen) throw new Error('Beto no ve a Ana')
  await lookAt(beto, seen.x, seen.y + 1.25, seen.z)
  await ana.bringToFront()
  await ana.mouse.click(width / 2, 200)
  await ana.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 })
  await ana.waitForTimeout(4000)

  const films = { ana: await film(ana), beto: await film(beto) }, marks: [string, number, number, number][] = []
  const act = async (name: string, tiles: number, body: () => Promise<unknown>): Promise<void> => { const from = Date.now(); await body(); marks.push([name, from, Date.now(), tiles]) }
  const wait = (ms: number): Promise<void> => ana.waitForTimeout(ms), right = { button: 'right' } as const
  for (const [i, item] of wanted.entries()) {
    const [name, , , interval, reload] = GUNS[item]!, shot = async (): Promise<void> => { await ana.mouse.down(); await wait(50); await ana.mouse.up() }
    await ana.keyboard.press(`Digit${i + 1}`)
    await wait(i === 0 ? 2500 : 4000)
    await act(`${name}-apuntar`, 8, async () => { await ana.mouse.down(right); await wait(700) })
    await act(`${name}-tiro`, 16, async () => { await shot(); await wait(Math.max(interval + 250, 500)) })
    await ana.mouse.up(right)
    await wait(400)
    await act(`${name}-recarga`, 20, async () => { await ana.keyboard.press('KeyR'); await wait(reload + 250) })
    if (item === 57) continue
    // Hasta vaciarla, sin soltar.
    await ana.mouse.down(); await wait(interval * (GUNS[item]![2] + 3)); await ana.mouse.up()
    await wait(300)
    await act(`${name}-recarga-vacia`, 20, async () => { await ana.keyboard.press('KeyR'); await wait(reload + 250) })
  }
  await wait(200)
  await closeAll()
  for (const [who, frames] of Object.entries(films)) {
    check(`se filmó a ${who}`, frames.length > 100, `${frames.length} cuadros`)
    for (const [name, from, to, tiles] of marks) {
      const raw = join(folder, `cuadros-${who}-${name}`)
      mkdirSync(raw, { recursive: true })
      for (let k = 0; k < tiles; k++) {
        const at = from + (to - from) * (k + 0.5) / tiles, nearest = frames.reduce((best, one) => Math.abs(one.at - at) < Math.abs(best.at - at) ? one : best)
        writeFileSync(join(raw, `${String(k).padStart(2, '0')}.jpg`), Buffer.from(nearest.data, 'base64'))
      }
      Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', join(raw, '%02d.jpg'), '-vf', `scale=640:-2,tile=4x${Math.ceil(tiles / 4)}:padding=3`, '-frames:v', '1', join(folder, `${who}-${name}.jpg`)])
      rmSync(raw, { recursive: true })
    }
  }
})

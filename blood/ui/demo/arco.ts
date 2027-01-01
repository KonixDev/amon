/**
 * El arco en una partida de verdad: servidor Blood y dos Chrome. Ana juega con el mouse (el derecho tensa, el izquierdo tira) y Beto la
 * mira; deja una tira por acción de cada pantalla. Menos de un minuto.
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<blood/dist/client>] bun blood/ui/demo/arco.ts <carpeta> [--de-frente]
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { createWorld, heightAt } = await import('../../../tools/mundo.ts')
const { TestServer, check, closeAll, lookAt, named, openChrome, scenario, stateOf, submitEntry, waitForGame } = await import('../../../tools/e2e/src/lib.ts')
const { findPlace } = await import('../../../tools/e2e/src/lugar.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-arco')
const front = process.argv.includes('--de-frente')
mkdirSync(folder, { recursive: true })

interface Frame { data: string; at: number }
/** Todo lo que muestra la página, con su hora. */
async function film(page: Page): Promise<Frame[]> {
  const cdp = await page.context().newCDPSession(page), frames: Frame[] = []
  cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number }) => {
    frames.push({ data: f.data, at: Date.now() })
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 })
  return frames
}

const world = createWorld({ seed: 7, size: 4096 }), place = findPlace(world), outward = Math.atan2(-place.away.x, -place.away.z)
const spot = (angle: number, far: number): { x: number; y: number; z: number; yaw: number } => {
  // En el campo, lejos de los árboles de donde se entra.
  const x = place.x - Math.sin(outward) * 14 - Math.sin(outward + angle) * far, z = place.z - Math.cos(outward) * 14 - Math.cos(outward + angle) * far
  return { x, y: heightAt(world, x, z) + 0.3, z, yaw: outward }
}
const server = new TestServer(7, 4096)
await scenario('el arco', [server], async () => {
  const kit = createInventory(30)
  kit[0] = { item: ItemId.Bow, count: 1, extra: 1 }
  kit[1] = { item: ItemId.Rock, count: 1, extra: 0 }
  kit[2] = { item: ItemId.Arrow, count: 2, extra: 0 }
  server.seedPlayers([{ name: 'Ana', at: spot(0, 0), inventory: kit }, { name: 'Beto', at: front ? spot(0.35, 2.6) : spot(-1.45, 2.3), inventory: createInventory(30) }])
  await server.start()
  server.command('time 11')
  const host = `localhost:${server.port}`, [ana, beto] = await Promise.all([openChrome('Ana', host, 1), openChrome('Beto', host, 2)])
  const enter = async (page: Page, name: string, query: string): Promise<void> => { await page.goto(`http://${host}/${query}`); await submitEntry(page, name) }
  await Promise.all([enter(beto, 'Beto', '?prueba=1&calidad=media').then(() => waitForGame(beto, 'Beto', 60_000)), enter(ana, 'Ana', '?calidad=media').then(() => ana.waitForSelector('.pause', { timeout: 60_000 }))])
  const seen = named(await stateOf(beto), 'Ana')
  if (!seen) throw new Error('Beto no ve a Ana')
  await lookAt(beto, seen.x, seen.y + 1.25, seen.z)
  await ana.bringToFront()
  await ana.mouse.click(640, 200)
  await ana.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 })
  await ana.waitForTimeout(4000)

  const films = { ana: await film(ana), beto: await film(beto) }, marks: [string, number, number, number][] = []
  const act = async (name: string, tiles: number, body: () => Promise<unknown>): Promise<void> => { const from = Date.now(); await body(); marks.push([name, from, Date.now(), tiles]) }
  const wait = (ms: number): Promise<void> => ana.waitForTimeout(ms), right = { button: 'right' } as const
  await act('reposo', 4, () => wait(500))
  await act('tensar', 8, async () => { await ana.mouse.down(right); await wait(1200) })
  await act('soltar-y-recargar', 16, async () => { await ana.mouse.click(640, 200); await wait(60); await ana.mouse.up(right); await wait(1500) })
  await act('aflojar', 8, async () => { await ana.mouse.down(right); await wait(600); await ana.mouse.up(right); await wait(500) })
  // Con el derecho apretado todo el tiempo: recarga y vuelve a tensar sola.
  await act('seguido', 16, async () => { await ana.mouse.down(right); await wait(1000); await ana.mouse.click(640, 200); await wait(2200) })
  await act('la-ultima', 12, async () => { await ana.mouse.click(640, 200); await wait(1600); await ana.mouse.up(right) })
  await act('correr', 8, async () => { await ana.keyboard.down('ShiftLeft'); await ana.keyboard.down('KeyW'); await wait(900); await ana.keyboard.up('KeyW'); await ana.keyboard.up('ShiftLeft') })
  await act('guardar-y-sacar', 12, async () => { await ana.keyboard.press('Digit2'); await wait(600); await ana.keyboard.press('Digit1'); await wait(700) })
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
      Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', join(raw, '%02d.jpg'), '-vf', `scale=640:-2,tile=4x${Math.ceil(tiles / 4)}:padding=3`, '-frames:v', '1', join(folder, `${who}-${name}${front && who === 'beto' ? '-de-frente' : ''}.jpg`)])
      rmSync(raw, { recursive: true })
    }
  }
})

/**
 * Un arma en primera persona filmada en una partida de verdad, como la ve quien juega: sacarla, quieto, caminar, correr, apuntar,
 * tirar, recargar con y sin bala, cortar una recarga y guardarla. Alrededor de un minuto.
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<blood/dist/client>] bun blood/ui/demo/primera.ts <carpeta> [ItemId]
 *
 * Deja `partida.webm` y una tira por acción. Con otro `AMON_CLIENT` filma lo mismo con
 * la versión de antes.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { addItem, createInventory } = await import('../../../shared/src/game/index.ts')
const { Button, ItemId } = await import('../../../shared/src/protocol/index.ts')
const { createWorld, heightAt } = await import('../../../tools/mundo.ts')
const { TestServer, check, closeAll, eventually, look, openChrome, press, scenario, select, stateOf, submitEntry, use, waitForGame } = await import('../../../tools/e2e/src/lib.ts')
const { findPlace } = await import('../../../tools/e2e/src/lugar.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-primera')
mkdirSync(folder, { recursive: true })
const item = Number(process.argv[3] ?? 52)
/** Munición, cargador, recarga en ms y lo que espera entre tiro y tiro la que no es automática (0 = lo es). */
const GUNS: Record<number, [number, number, number, number]> = {
  5: [ItemId.Ammo9mm, 12, 2000, 170], 21: [ItemId.Arrow, 1, 2600, 550], 22: [ItemId.Shell, 1, 2000, 550], 23: [ItemId.Shell, 2, 2800, 750],
  24: [ItemId.Ammo9mm, 24, 2400, 0], 25: [ItemId.Ammo762, 5, 3200, 1550], 52: [ItemId.Ammo762, 30, 3000, 0],
}
const gun = GUNS[item]
if (!gun) throw new Error(`no sé filmar el objeto ${item}`)
const [ammo, full, reload, rest] = gun

const world = createWorld({ seed: 7, size: 4096 })
const server = new TestServer(7, 4096)
const place = findPlace(world)
const outward = Math.atan2(-place.away.x, -place.away.z)
interface Hooks { __amon: { test: { reload: () => void; hold: (ms: number) => Promise<void> } }; __film: { stop: () => Promise<string>; at: number } }

await scenario('un arma en primera persona', [server], async () => {
  let kit = createInventory(30)
  kit[0] = { item, count: 1, extra: full }
  kit[1] = { item: ItemId.StoneHatchet, count: 1, extra: 0 }
  kit = addItem(kit, ammo, 100, 0).inventory
  server.seedPlayers([{ name: 'Ana', at: { x: place.x, y: heightAt(world, place.x, place.z) + 0.3, z: place.z, yaw: outward }, inventory: kit }])
  await server.start()
  server.command('time 11')
  const host = `localhost:${server.port}`
  const page = await openChrome('Ana', host, 1)
  await page.goto(`http://${host}/?prueba=1&calidad=media`)
  await submitEntry(page, 'Ana')
  await waitForGame(page, 'Ana', 60_000)
  await page.mouse.click(640, 200)
  // Se baja todo lo que va a salir, y recién ahí se filma.
  await select(page, 0)
  await page.waitForTimeout(4000)
  await select(page, 1)
  await look(page, outward, 0.02)
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    const canvas = [...document.querySelectorAll('canvas')].toSorted((a, b) => b.width * b.height - a.width * a.height)[0]!
    const recorder = new MediaRecorder(canvas.captureStream(60), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 24_000_000 })
    const parts: Blob[] = []
    recorder.addEventListener('dataavailable', (e) => { parts.push(e.data) })
    const stop = (): Promise<string> => new Promise((done) => {
      recorder.addEventListener('stop', () => {
        const reader = new FileReader()
        reader.addEventListener('load', () => { done(String(reader.result).split(',')[1]!) })
        reader.readAsDataURL(new Blob(parts))
      })
      recorder.stop()
    })
    recorder.start()
    Object.assign(window, { __film: { stop, at: performance.now() } })
  })
  const marks: [string, number, number][] = []
  const now = (): Promise<number> => page.evaluate(() => (performance.now() - (window as unknown as Hooks).__film.at) / 1000)
  const act = async (name: string, body: () => Promise<unknown>): Promise<void> => {
    const from = await now()
    await body()
    marks.push([name, from, await now()])
  }
  const loaded = async (): Promise<number> => (await stateOf(page)).inventory[0]?.extra ?? -1
  const wait = (ms: number): Promise<void> => page.waitForTimeout(ms)
  const load = (): Promise<void> => page.evaluate(() => { (window as unknown as Hooks).__amon.test.reload() })
  const fire = (ms: number): Promise<unknown> => rest === 0 ? page.evaluate((t) => (window as unknown as Hooks).__amon.test.hold(t), ms) : use(page).then(() => wait(rest))

  await wait(300)
  await act('sacar', async () => { await select(page, 0); await wait(1300) })
  await act('quieto', () => wait(900))
  await act('caminar', () => press(page, Button.Forward, 1600))
  await act('correr', () => press(page, Button.Forward | Button.Run, 1800))
  await wait(500)
  await look(page, outward, 0.02)
  await act('tirar', async () => { await fire(650); await fire(100); await wait(350) })
  await act('apuntar', () => press(page, Button.Aim, 900))
  await act('tirar-apuntando', async () => {
    const aiming = press(page, Button.Aim, 1500 + rest * 2)
    await wait(500)
    await fire(600)
    await aiming
  })
  await wait(400)
  await look(page, outward, 0.02)
  if (await loaded() < full) {
    await act('recarga', async () => {
      const from = Date.now()
      await load()
      await eventually('recarga con una bala', loaded, (n) => n === full, reload + 1500)
      check('dura lo que dice el servidor', Math.abs(Date.now() - from - reload) < 700, Date.now() - from)
      await wait(400)
    })
  }
  // De a poco: apretar con el arma vacía ya la recarga.
  for (let k = 0; k < 40 && await loaded() > 0; k++) await fire(Math.max(60, (await loaded() - 1) * 130))
  check('quedó vacía', await loaded() === 0, await loaded())
  await look(page, outward, 0.02)
  await wait(500)
  await act('recarga-vacia', async () => {
    await load()
    await eventually('recarga vacía', loaded, (n) => n === full, reload + 1500)
    await wait(400)
  })
  await fire(300)
  await wait(500)
  await act('recarga-cortada', async () => {
    await load()
    await wait(reload * 0.4)
    await select(page, 1)
    await wait(700)
  })
  await act('sacar-y-guardar', async () => { await select(page, 0); await wait(1300); await select(page, 1); await wait(600) })
  await wait(300)
  const film = join(folder, 'partida.webm')
  writeFileSync(film, Buffer.from(await page.evaluate(() => (window as unknown as Hooks).__film.stop()), 'base64'))
  writeFileSync(join(folder, 'marcas.json'), JSON.stringify(marks))
  await closeAll()
  for (const [name, from, to] of marks) {
    const count = name.startsWith('recarga') ? 16 : 8
    Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', film, '-vf', `trim=${from}:${to},setpts=PTS-STARTPTS,fps=${count / (to - from)},scale=640:-2,tile=4x${count / 4}:padding=3`, '-frames:v', '1', join(folder, `${name}.jpg`)])
  }
})

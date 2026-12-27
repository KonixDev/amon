/**
 * Los golpes en Chrome de verdad, contra un servidor Blood. Dos órdenes, de alrededor de un minuto cada una:
 *   tiras [objeto…]    el golpe de cada herramienta contra un árbol, una piedra y un mineral, cuadro por cuadro
 *   video [arbol|piedra|mineral]    juntarlo entero, siguiendo la marca si la hay, a 30 cuadros por segundo
 *   medir              dos jugadores y 100 ms de ida y vuelta: cuánto pasa del contacto al ruido, y el punto marcado
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/golpes.ts <carpeta> <tiras|video|medir> [hacha pico …]
 *
 * Con `AMON_CLIENT` de una versión vieja saca las mismas tiras de antes: el reloj lo maneja la página, no el juego.
 */
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import type { Spot } from '../../../tools/e2e/src/lib.ts'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { TestServer, check, closeAll, countOf, eventually, lookAt, openChrome, scenario, select, stateOf, submitEntry, use, waitForGame } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-golpes')
const mode = process.argv[3] ?? 'tiras'
const only = process.argv.slice(4)
mkdirSync(folder, { recursive: true })

interface Prop { resourceId: number; kind: number; x: number; y: number; z: number; scale: number }
type Hooks = { __amon: { props?: (reach: number) => Prop[]; test: { props?: (reach: number) => Prop[]; strikes?: () => Strikes | null } }; __clock: Clock; __heard: Heard[]; __sent: number[] }
interface Strikes { shown: number; shownAt: number; kind: number | null; spot: { resourceId: number; x: number; y: number; z: number; streak: number } | null }
interface Clock { freeze: () => void; step: (ms: number) => void; run: () => void }
interface Heard { at: number; length: number }

const server = new TestServer(7, 2048)
const near = (page: Page, reach: number): Promise<Prop[]> => page.evaluate((r) => {
  const { __amon: amon } = window as unknown as Hooks
  return (amon.test.props ?? amon.props)?.(r) ?? []
}, reach)

/** Radio de choque con `scale` 1, de `blood/sim/props.blood`. */
const RADIUS: Record<number, number> = { 0: 0.24, 1: 0.22, 2: 0.28, 5: 1.05, 6: 1.75, 7: 0.9, 8: 1.15, 9: 1.1 }
const kit = (): ReturnType<typeof createInventory> => {
  const bag = createInventory(30)
  ;[ItemId.Rock, ItemId.StoneHatchet, ItemId.StonePickaxe, ItemId.Machete, ItemId.Spear, ItemId.Torch].forEach((item, i) => { bag[i] = { item, count: 1, extra: 0 } })
  return bag
}

/** La página cuenta el tiempo: se la puede parar y adelantar de a un cuadro. De paso anota cada ruido y cada golpe mandado. */
async function hook(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = performance.now.bind(performance)
    const nextFrame = window.requestAnimationFrame.bind(window)
    let offset = 0, stopped: number | null = null
    let waiting: FrameRequestCallback[] = []
    const now = (): number => stopped ?? real() + offset
    performance.now = now
    window.requestAnimationFrame = (call) => {
      if (stopped !== null) { waiting.push(call); return 0 }
      return nextFrame(() => { if (stopped !== null) waiting.push(call); else call(now()) })
    }
    const flush = (): void => { const list = waiting; waiting = []; for (const call of list) call(now()) }
    const heard: Heard[] = [], sent: number[] = []
    Object.assign(window, { __heard: heard, __sent: sent, __clock: {
      freeze: () => { stopped = now() },
      step: (ms: number) => { stopped = now() + ms; flush() },
      run: () => { offset = now() - real(); stopped = null; const list = waiting; waiting = []; for (const call of list) window.requestAnimationFrame(call) },
    } })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) { heard.push({ at: now(), length: this.buffer?.length ?? 0 }); start.apply(this, args) }
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (data) {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array()
      if (bytes[0] === 4) sent.push(now())
      send.call(this, data)
    }
  })
}

async function enter(name: string, token: number, port = server.port): Promise<Page> {
  const page = await openChrome(name, `localhost:${port}`, token, { width: 1280, height: 720 })
  await hook(page)
  await page.goto(`http://localhost:${port}/?prueba=1&calidad=media`)
  await submitEntry(page, name)
  await waitForGame(page, name, 60_000)
  // Un clic de verdad: sin eso el navegador no deja sonar nada.
  await page.mouse.click(640, 200)
  return page
}

/** Un ejemplar suelto de cada cosa. Se busca una vez por versión del servidor. */
async function targets(): Promise<Record<string, Prop>> {
  const file = join(folder, 'lugares.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Record<string, Prop>
  await server.start()
  const page = await enter('Guia', 9)
  const all = await eventually('se ven árboles y piedras', () => near(page, 500), (list) => list.length > 200, 20_000)
  await page.waitForTimeout(3000)
  const now = (await near(page, 500)).concat(all)
  const alone = (p: Prop): boolean => !now.some((q) => q.resourceId !== p.resourceId && Math.hypot(p.x - q.x, p.z - q.z) < 3.4)
  const out: Record<string, Prop> = {}
  const { x, z } = await stateOf(page)
  for (const [key, kinds] of [['arbol', [0, 2, 1]], ['piedra', [7, 6, 5]], ['mineral', [8, 9]]] as const) {
    const found = now.filter((p) => (kinds as readonly number[]).includes(p.kind) && p.y > 1.5 && alone(p)).toSorted((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]
    if (found) out[key] = found
  }
  await closeAll()
  await server.stop('SIGTERM')
  writeFileSync(file, JSON.stringify(out))
  return out
}
const beside = (p: Prop, turn = 0): Spot => {
  const away = RADIUS[p.kind]! * p.scale + 0.8
  return { x: p.x + Math.sin(turn) * away, y: p.y + 0.6, z: p.z + Math.cos(turn) * away, yaw: 0 }
}
const chest = (p: Prop): [number, number, number] => [p.x, p.y + (p.kind <= 2 ? 1.25 : 0.6), p.z]

const TOOLS = [['piedra', 0, 'arbol'], ['hacha', 1, 'arbol'], ['pico', 2, 'piedra'], ['pico-mineral', 2, 'mineral'], ['machete', 3, 'arbol'], ['lanza', 4, 'arbol'], ['antorcha', 5, 'arbol']] as const
/** Milisegundos desde el clic. */
const FRAMES = [0, 60, 130, 200, 250, 290, 330, 370, 410, 470, 560, 700]

async function strips(found: Record<string, Prop>): Promise<void> {
  server.seedPlayers(['arbol', 'piedra', 'mineral'].filter((k) => found[k]).map((k) => ({ name: k, at: beside(found[k]!), inventory: kit() })))
  await server.start()
  server.command('time 11')
  let who = 0
  for (const place of ['arbol', 'piedra', 'mineral'].filter((k) => found[k])) {
    who++
    const wanted = TOOLS.filter(([name, , where]) => where === place && (only.length === 0 || only.includes(name)))
    if (wanted.length === 0) continue
    const page = await enter(place, who)
    await page.waitForTimeout(1500)
    for (const [name, slot] of wanted) {
      await select(page, slot)
      await lookAt(page, ...chest(found[place]!))
      await page.waitForTimeout(400)
      // El segundo golpe: con la marca ya puesta.
      await use(page)
      await page.waitForTimeout(1300)
      await page.evaluate(() => { (window as unknown as Hooks).__clock.freeze() })
      await use(page)
      let at = 0
      for (const [k, ms] of FRAMES.entries()) {
        while (at < ms) {
          await page.evaluate(() => { (window as unknown as Hooks).__clock.step(10) })
          at += 10
        }
        await page.screenshot({ path: join(folder, `${name}-${String(k).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 85 })
      }
      await page.evaluate(() => { (window as unknown as Hooks).__clock.run() })
      Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', join(folder, `${name}-%02d.jpg`), '-vf', 'scale=480:-1,tile=4x3:padding=3', '-frames:v', '1', join(folder, `tira-${name}.jpg`)])
      check(`tira de ${name}`, existsSync(join(folder, `tira-${name}.jpg`)))
      await page.waitForTimeout(900)
    }
    await closeAll()
  }
}

/** Junta uno entero con el reloj parado y arma el video: cada cuadro es de 33 ms aunque la máquina tarde más. */
async function film(found: Record<string, Prop>): Promise<void> {
  const place = only[0] ?? 'arbol'
  const target = found[place]!
  server.seedPlayers([{ name: 'Ana', at: beside(target), inventory: kit() }])
  await server.start()
  server.command('time 11')
  const page = await enter('Ana', 1)
  await page.waitForTimeout(1500)
  await select(page, place === 'arbol' ? 1 : 2)
  await lookAt(page, ...chest(target))
  await page.waitForTimeout(500)
  await page.evaluate(() => { (window as unknown as Hooks).__clock.freeze() })
  const angles = (): Promise<{ yaw: number; pitch: number; x: number; y: number; z: number }> => page.evaluate(() => (window as unknown as { __amon: { player: () => { yaw: number; pitch: number; x: number; y: number; z: number } } }).__amon.player())
  const FRAME = 1000 / 30, PERIOD = place === 'arbol' ? 840 : 940
  let sinceClick = PERIOD - 300, gone = 0
  for (let k = 0; k < 330 && gone < 75; k++) {
    const p = await angles()
    const spot = await page.evaluate(() => (window as unknown as Hooks).__amon.test.strikes?.()?.spot ?? null)
    const to = spot ? [spot.x, spot.y, spot.z] as const : chest(target)
    const [dx, dz] = [to[0] - p.x, to[2] - p.z]
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(to[1] - (p.y + 1.65), Math.hypot(dx, dz))
    const turn = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw))
    // La mira se acerca como la llevaría una mano, entre un golpe y el otro.
    const standing = gone === 0
    if (standing && sinceClick > 420) await page.evaluate(([y, q]) => { (window as unknown as { __amon: { test: { look: (y: number, p: number) => void } } }).__amon.test.look(y!, q!) }, [p.yaw + turn * 0.3, p.pitch + (pitch - p.pitch) * 0.3])
    if (standing && sinceClick >= PERIOD) { await use(page); sinceClick = 0 }
    await page.evaluate((ms) => { (window as unknown as Hooks).__clock.step(ms) }, FRAME)
    sinceClick += FRAME
    await page.screenshot({ path: join(folder, `cuadro-${String(k).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 88 })
    if (k % 6 === 0 || gone > 0) gone = gone > 0 || !(await near(page, 20)).some((q) => q.resourceId === target.resourceId) ? gone + 1 : 0
  }
  Bun.spawnSync(['bash', '-c', `ffmpeg -v error -y -framerate 30 -i '${folder}/cuadro-%03d.jpg' -c:v libx264 -crf 23 -pix_fmt yuv420p '${folder}/${place}.mp4' && rm '${folder}'/cuadro-*.jpg`])
  check(`video de ${place}`, existsSync(join(folder, `${place}.mp4`)))
}

/** Un cable que tarda: `ms` de ida y `ms` de vuelta entre el navegador y el servidor. */
async function slowWire(ms: number): Promise<number> {
  const wire = createServer((client) => {
    const up = connect(server.port, '127.0.0.1')
    for (const [from, to] of [[client, up], [up, client]] as const) {
      from.setNoDelay(true)
      from.on('data', (chunk) => { setTimeout(() => { if (!to.destroyed) to.write(chunk) }, ms) })
      from.on('close', () => { setTimeout(() => to.destroy(), ms) })
      from.on('error', () => { to.destroy() })
    }
  })
  await new Promise<void>((done) => { wire.listen(0, '127.0.0.1', done) })
  wire.unref()
  return (wire.address() as AddressInfo).port
}

const strikesOf = (page: Page): Promise<Strikes | null> => page.evaluate(() => (window as unknown as Hooks).__amon.test.strikes?.() ?? null)
/** ms entre cada golpe mandado y el primer ruido de más de 0,3 s que le sigue (los del choque duran eso o más). */
const delays = (page: Page): Promise<number[]> => page.evaluate(() => {
  const { __heard: heard, __sent: sent } = window as unknown as Hooks
  return sent.map((at) => (heard.find((h) => h.at >= at && h.length > 10_500)?.at ?? Infinity) - at)
})

async function measure(found: Record<string, Prop>): Promise<void> {
  const tree = found['arbol']!
  server.seedPlayers([{ name: 'Ana', at: beside(tree), inventory: kit() }, { name: 'Beto', at: beside(tree, 2.2), inventory: kit() }])
  await server.start()
  server.command('time 11')
  const ana = await enter('Ana', 1, await slowWire(50))
  const beto = await enter('Beto', 2)
  await ana.waitForTimeout(1500)
  for (const page of [ana, beto]) await select(page, 1)
  const wood = countOf(await stateOf(ana), ItemId.Wood)
  await lookAt(ana, ...chest(tree))
  await lookAt(beto, ...chest(tree))
  await ana.evaluate(() => { const w = window as unknown as Hooks; w.__heard.length = 0; w.__sent.length = 0 })
  await use(ana)
  const first = await eventually('Ana ve la marca después del primer golpe', () => strikesOf(ana), (s) => s?.spot != null, 3000, (s) => s)
  check('Beto no la ve', (await strikesOf(beto))?.spot == null)
  await ana.screenshot({ path: join(folder, 'marca.jpg'), type: 'jpeg', quality: 88 })
  let spot = first?.spot ?? null
  const gains: number[] = [20]
  for (let k = 0; k < 3 && spot; k++) {
    const before = countOf(await stateOf(ana), ItemId.Wood)
    await lookAt(ana, spot.x, spot.y, spot.z)
    await ana.waitForTimeout(450)
    await use(ana)
    const old = spot
    const next = await eventually(`acierto ${k + 1}: la marca se corre y la racha sube`, () => strikesOf(ana), (s) => s?.spot == null || (s.spot.streak === k + 1 && Math.hypot(s.spot.x - old.x, s.spot.y - old.y, s.spot.z - old.z) > 0.1), 3000, (s) => s?.spot)
    spot = next?.spot ?? null
    await ana.waitForTimeout(250)
    gains.push(countOf(await stateOf(ana), ItemId.Wood) - before)
    if (k === 1) await ana.screenshot({ path: join(folder, 'racha.jpg'), type: 'jpeg', quality: 88 })
  }
  // El último puede llevarse lo que quedaba.
  const total = { 0: 120, 1: 100, 2: 80 }[tree.kind]!
  const full = gains.slice(1).every((g, k) => g === Math.min(30, total - gains.slice(0, k + 1).reduce((sum, n) => sum + n, 0)))
  check('cada acierto rinde 30 en vez de 20', gains.length > 2 && full, gains)
  // Beto termina el árbol: entre los dos se juntó lo que tenía, ni una más.
  for (let k = 0; k < 4 && (await near(ana, 40)).some((p) => p.resourceId === tree.resourceId); k++) { await use(beto); await beto.waitForTimeout(1000) }
  const all = countOf(await stateOf(ana), ItemId.Wood) - wood + countOf(await stateOf(beto), ItemId.Wood)
  check(`entre los dos juntaron las ${total} del árbol`, all === total, all)
  const ms = (await delays(ana)).map((n) => Math.round(n * 10) / 10)
  const rtt = await ana.evaluate(() => (window as unknown as { __amon: { net: () => { rtt: number } } }).__amon.net().rtt)
  check('con 100 ms de ida y vuelta, del contacto al ruido hay menos de 50 ms', ms.length >= 4 && ms.every((n) => n < 50), { ms, rtt: Math.round(rtt) })
}

const found = await targets()
await scenario(`golpes ${mode}`, [server], async () => {
  check('hay de todo cerca', found['arbol'] !== undefined && found['piedra'] !== undefined, Object.fromEntries(Object.entries(found).map(([k, p]) => [k, p.kind])))
  if (mode === 'medir') await measure(found)
  else if (mode === 'video') await film(found)
  else await strips(found)
})

/** Prueba a mano: servidor real + tres Chrome; caminar, talar, construir, pelear, morir y reaparecer, con capturas. */
import { Database } from 'bun:sqlite'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import type { Page } from 'playwright'
import type { AmonHandle, AmonTest } from '../src/game/debug.ts'
import type { Marks } from '../src/game/session.ts'
import { PROP_SHAPES } from '@amon/shared/sim'
import { SECTOR_SIZE } from '@amon/shared/config'
import { createWorld, findSpawn, generateSector, heightAt, waterLevelAt } from '@amon/shared/worldgen'

type Amon = { __amon: AmonHandle }
type State = NonNullable<ReturnType<AmonTest['state']>>
type Net = NonNullable<ReturnType<AmonHandle['net']>>
type Me = NonNullable<ReturnType<AmonHandle['player']>>

const [serverRoot = join(import.meta.dir, '../..'), out = '/tmp/amon-shots'] = process.argv.slice(2)
const port = 30_000 + Math.floor(Math.random() * 9999)
const data = `/tmp/amon-data-${port}`
mkdirSync(out, { recursive: true })
const SEED = 7
const world = createWorld({ seed: SEED, size: 4096 })
const h = (x: number, z: number) => heightAt(world, x, z)

/** Un pino con un claro plano al lado, cerca de la primera costa. */
function findPlace() {
  const s = findSpawn(world, 0)
  const cx = Math.floor((s.x + 2048) / SECTOR_SIZE), cz = Math.floor((s.z + 2048) / SECTOR_SIZE)
  let best = { score: Infinity, x: 0, z: 0, tx: 0, tz: 0, yaw: 0 }
  for (let sz = cz - 5; sz <= cz + 5; sz++) for (let sx = cx - 5; sx <= cx + 5; sx++) {
    if (sx < 1 || sz < 1 || sx > 62 || sz > 62) continue
    const { props } = generateSector(world, sx, sz)
    for (let i = 0; i < props.count; i++) {
      if (props.kind[i]! > 2) continue
      const tx = props.x[i]!, tz = props.z[i]!
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4
        const x = tx + Math.sin(a) * 1.6, z = tz + Math.cos(a) * 1.6
        let low = Infinity, high = -Infinity, near = 0
        for (let d = 0; d <= 12; d += 3) for (const w of [-4, 0, 4]) {
          const y = h(x + Math.sin(a) * d + Math.cos(a) * w, z + Math.cos(a) * d - Math.sin(a) * w)
          low = Math.min(low, y); high = Math.max(high, y)
        }
        if (low < 3 || waterLevelAt(world, x, z) !== null) continue
        for (let j = 0; j < props.count; j++) {
          if (j === i || !PROP_SHAPES[props.kind[j] as 0]) continue
          const dx = props.x[j]! - x, dz = props.z[j]! - z
          const along = dx * Math.sin(a) + dz * Math.cos(a), side = Math.abs(dx * Math.cos(a) - dz * Math.sin(a))
          if (along > -1 && along < 13 && side < 5) near++
        }
        const score = high - low + near * 2
        if (score < best.score) best = { score, x, z, tx, tz, yaw: a }
      }
    }
  }
  return best
}
const place = findPlace()
console.log('lugar', place)
const away = { x: Math.sin(place.yaw), z: Math.cos(place.yaw) }
const start = (seed = SEED, dir = data) => Bun.spawn([process.execPath, `${serverRoot}/server/src/main.ts`, '--port', String(port), '--seed', String(seed), '--data', dir], {
  env: { ...process.env, AMON_NO_CLIENT: '1' }, stdin: 'pipe', stdout: 'pipe', stderr: 'inherit',
})
async function ready() { for (let i = 0; i < 100; i++) { try { return await (await fetch(`http://localhost:${port}/info`)).json() } catch { await Bun.sleep(50) } } }
let server = start()
await ready()
server.kill('SIGTERM')
await server.exited
const tokens = [1, 2, 3].map((n) => new Uint8Array(32).fill(n))
const db = new Database(new Bun.Glob('*.{db,sqlite,sqlite3}').scanSync(data).next().value ? `${data}/${new Bun.Glob('*.{db,sqlite,sqlite3}').scanSync(data).next().value}` : '')
const inventory = '[[0,1,1,0],[1,2,1,0],[2,3,1,0],[3,4,1,1],[4,5,1,12],[5,8,2,0],[6,6,19,0],[7,7,24,0]]'
// Caro va al costado, de espaldas y con poca vida: después le toca morir.
const side = { x: -away.z, z: away.x }
tokens.forEach((t, i) => {
  const x = place.x + (i === 1 ? away.x * 9 : i === 2 ? away.x * 5 + side.x * 14 : 0)
  const z = place.z + (i === 1 ? away.z * 9 : i === 2 ? away.z * 5 + side.z * 14 : 0)
  const yaw = i === 2 ? Math.atan2(-side.x, -side.z) : place.yaw
  db.run('INSERT INTO players VALUES (?,?,?,?,?,?,?,?,0,0,?)', [i + 1, new Bun.CryptoHasher('sha256').update(t).digest('hex'), ['Ana', 'Beto', 'Caro'][i]!, x, h(x, z) + 0.3, z, yaw, i === 2 ? 20 : 100, inventory])
})
db.run("INSERT OR REPLACE INTO meta VALUES ('nextId', 100)")
db.close()
server = start()
void (async () => { for await (const c of server.stdout) process.stdout.write(`  [srv] ${new TextDecoder().decode(c)}`) })()
await ready()
const say = (line: string) => { server.stdin.write(`${line}\n`); void server.stdin.flush() }

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] })
const errors: string[] = []
async function enter(name: string, n: number, viewport: { width: number; height: number }): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage()
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${name}: ${m.text()}`) })
  page.on('pageerror', (e) => { errors.push(`${name}: ${e.stack ?? e.message}`) })
  await page.addInitScript(([key, value]) => { localStorage.setItem(key!, value!) }, [`amon.token.localhost:${port}`, String(n).padStart(2, '0').repeat(32)])
  await page.goto(`http://localhost:${port}/?prueba=1`)
  await page.fill('input[name=name]', name)
  if (n === 1) { await page.waitForTimeout(600); await page.screenshot({ path: `${out}/0-entrada.png` }) }
  await page.click('button[type=submit]')
  await page.waitForFunction(() => (window as unknown as Amon).__amon.test?.state()?.screen === 'game', undefined, { timeout: 20_000 }).catch(async (error) => {
    await page.screenshot({ path: `${out}/trabado-${name}.png` })
    console.log(name, await page.evaluate(() => JSON.stringify([(window as unknown as Amon).__amon.marks, (window as unknown as Amon).__amon.net(), document.body.innerText])))
    throw error
  })
  return page
}
/** Proxy con 75 ms de ida y 75 de vuelta, y llegada a ráfagas. */
const slow = Bun.serve<{ up: WebSocket; queue: Uint8Array[] }>({
  port: 0,
  async fetch(request, s) {
    if (request.headers.get('upgrade')) {
      const up = new WebSocket(`ws://localhost:${port}/ws`)
      up.binaryType = 'arraybuffer'
      return s.upgrade(request, { data: { up, queue: [] } }) ? undefined : new Response('', { status: 400 })
    }
    const u = new URL(request.url)
    return fetch(`http://localhost:${port}${u.pathname}`)
  },
  websocket: {
    open(ws) {
      // Una cola: como en un WebSocket de verdad, nada se adelanta.
      ws.data.up.onmessage = (e) => {
        ws.data.queue.push(new Uint8Array(e.data as ArrayBuffer))
        const at = Date.now() + 75
        setTimeout(() => { const next = ws.data.queue.shift(); if (next) ws.send(next) }, Math.ceil(at / 100) * 100 - Date.now())
      }
    },
    message(ws, d) { const copy = new Uint8Array(d as Buffer); setTimeout(() => ws.data.up.send(copy), 75) },
    close(ws) { ws.data.up.close() },
  },
})
/** Teclado y mouse de verdad, sin `?prueba=1`, con mala red. */
async function keyboard(): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage()
  page.on('pageerror', (e) => { errors.push(`Caro: ${e.message}`) })
  await page.addInitScript(([key, value]) => { localStorage.setItem(key!, value!) }, [`amon.token.localhost:${slow.port}`, '03'.repeat(32)])
  await page.goto(`http://localhost:${slow.port}/`)
  await page.fill('input[name=name]', 'Caro')
  await page.click('button[type=submit]')
  await page.waitForSelector('.pause', { timeout: 40_000 })
  await page.screenshot({ path: `${out}/11-pausa.png` })
  await page.click('.pause')
  await page.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 })
  const p = () => page.evaluate(() => { const a = (window as unknown as Amon).__amon; return { ...a.player()!, net: a.net()! } })
  await Bun.sleep(1500)
  const p0 = await p()
  await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft')
  await page.mouse.move(700, 380); await page.mouse.move(640, 380)
  await Bun.sleep(1500)
  const p1 = await p()
  await page.evaluate(() => { window.dispatchEvent(new Event('blur')) })
  await Bun.sleep(600)
  const p2 = await p(); await Bun.sleep(300); const p3 = await p()
  check('teclado: corre', Math.hypot(p1.x - p0.x, p1.z - p0.z) > 3, Math.hypot(p1.x - p0.x, p1.z - p0.z))
  check('teclado: el mouse gira', p1.yaw !== p0.yaw)
  check('perder el foco frena', Math.hypot(p3.x - p2.x, p3.z - p2.z) < 0.01)
  check('150 ms y ráfagas: predicción exacta', p3.net.rtt >= 140 && p3.net.lastError < 0.01, p3.net)
  await page.keyboard.press('KeyT'); await page.keyboard.type('hola a todos'); await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('.chat')?.textContent?.includes('hola a todos'), undefined, { timeout: 3000 })
  check('chat', true)
  return page
}
const T = <R>(page: Page, body: string): Promise<R> => page.evaluate(`(async()=>{const a=window.__amon,t=a.test;${body}})()`) as Promise<R>
const named = (state: State, name: string) => state.players.find((p) => p.name === name)
let failed = 0
const check = (name: string, ok: unknown, extra: unknown = '') => { if (!ok) failed++; console.log(ok ? '✓' : '✗', name, typeof extra === 'string' ? extra : JSON.stringify(extra)) }

try {
  // De a uno: el tiempo de entrada se mide sin otro cargando al lado.
  const a = await enter('Ana', 1, { width: 1366, height: 768 })
  const b = await enter('Beto', 2, { width: 2560, height: 1440 })
  const m = await T<{ m: Marks; n: Net }>(a, 'return {m:a.marks, n:a.net()}')
  check('entró', true, { segundos: ((m.m.playable ?? NaN) - m.m.enter) / 1000, net: m.n })
  const typed = keyboard().catch((e) => { check('teclado', false, String(e)); return null })
  say('time 11'); say('give Ana Wood 400')
  await Bun.sleep(700)
  let s = await T<State>(a, 'return t.state()')
  check('A ve a B', named(s, 'Beto'), s.players)
  check('madera', s.inventory.some((i) => i.item === 9 && i.count === 400))
  // Talar: mira el árbol y pega.
  const lookAt = (x: number, y: number, z: number) => `{const p=a.player();const dx=${x}-p.x,dy=${y}-(p.y+1.65),dz=${z}-p.z;t.look(Math.atan2(-dx,-dz),Math.atan2(dy,Math.hypot(dx,dz)))}`
  await T(a, `${lookAt(place.tx, h(place.tx, place.tz) + 1.4, place.tz)}; t.select(1); await new Promise(r=>setTimeout(r,600)); t.use(); await new Promise(r=>setTimeout(r,180))`)
  await a.screenshot({ path: `${out}/1-talar.png` })
  await Bun.sleep(700)
  s = await T<State>(a, 'return t.state()')
  check('taló', s.inventory.some((i) => i.item === 9 && i.count > 400), s.resources)
  for (const slot of [0, 5]) { await T(a, `t.look(${Math.atan2(-away.x, -away.z)},0); t.select(${slot}); await new Promise(r=>setTimeout(r,600))`); await a.screenshot({ path: `${out}/mano-${slot}.png` }) }
  // Construir cimiento y pared, mirando hacia el claro.
  const outward = Math.atan2(-away.x, -away.z)
  await T(a, `t.look(${outward},-0.42); t.select(2); t.piece(1); await new Promise(r=>setTimeout(r,500))`)
  s = await T<State>(a, 'return t.state()')
  check('vista previa verde', s.build?.code === 0, s.build)
  await a.screenshot({ path: `${out}/2-cimiento.png` })
  await T(a, 't.use(); await new Promise(r=>setTimeout(r,500))')
  s = await T<State>(a, 'return t.state()')
  check('cimiento', s.pieces.length === 1, s.pieces)
  await T(a, `t.piece(2); t.look(${outward},-0.2); await new Promise(r=>setTimeout(r,300))`)
  s = await T<State>(a, 'return t.state()')
  check('pared verde', s.build?.code === 0, s.build)
  await T(a, 't.use(); await new Promise(r=>setTimeout(r,500))')
  await a.screenshot({ path: `${out}/3-pared.png` })
  const sb = await T<State>(b, 'return t.state()')
  check('B ve las dos piezas', sb.pieces.length === 2, sb.pieces.length)
  await b.screenshot({ path: `${out}/4-beto-ve.png` })
  // Correr de costado para salir de atrás de la pared, y comprobar la predicción.
  await T(a, `t.select(4); t.look(${outward + Math.PI / 2},0); await t.press(1|32,900); await new Promise(r=>setTimeout(r,300))`)
  const moved = await T<{ p: Me; n: Net; s: State }>(a, 'return {p:a.player(), n:a.net(), s:t.state()}')
  check('corrió y no hubo correcciones', moved.n.lastError < 0.01, moved.n)
  const seen = named(await T<State>(b, 'return t.state()'), 'Ana')!
  check('B lo ve donde está', Math.hypot(seen.x - moved.p.x, seen.z - moved.p.z) < 0.3, seen)
  await b.evaluate(`(()=>{const p=window.__amon.player();window.__amon.test.look(Math.atan2(-(${moved.p.x}-p.x),-(${moved.p.z}-p.z)),0)})()`)
  await T(b, 't.select(3); await new Promise(r=>setTimeout(r,700))')
  const target = named(moved.s, 'Beto')!
  await T(a, `${lookAt(target.x, target.y + 1.25, target.z)}; a.test.press(128,1500); await new Promise(r=>setTimeout(r,700))`)
  await a.screenshot({ path: `${out}/5-apuntando.png` })
  await b.screenshot({ path: `${out}/6-beto-ve-a-ana.png` })
  for (let i = 0; i < 9; i++) {
    const st = await T<State>(b, 'return t.state()')
    if (st.dead) break
    await T(a, `t.press(128,600); ${lookAt(target.x, target.y + 1.25, target.z)}; t.use(); await new Promise(r=>setTimeout(r,45))`)
    if (i === 1) await a.screenshot({ path: `${out}/7-disparo.png` })
    await Bun.sleep(260)
  }
  await Bun.sleep(900)
  const dead = await T<State>(b, 'return t.state()')
  check('B murió', dead.dead, dead.lastDeath)
  await Promise.all([a.screenshot({ path: `${out}/8-cuerpo.png` }), b.screenshot({ path: `${out}/9-muerte.png` })])
  const after = await T<State>(a, 'return t.state()')
  check('quedó una bolsa', after.bags.length === 1, after.bags)
  await b.click('.death button')
  await Bun.sleep(1200)
  const alive = await T<State>(b, 'return t.state()')
  check('B reapareció', !alive.dead && alive.hp === 100, { x: alive.x, y: alive.y, z: alive.z })
  await a.keyboard.press('Tab')
  await Bun.sleep(200)
  await a.screenshot({ path: `${out}/10-inventario.png` })
  const from = await a.locator('[data-slot="6"]').boundingBox(), to = await a.locator('[data-slot="20"]').boundingBox()
  await a.mouse.move(from!.x + 20, from!.y + 20); await a.mouse.down(); await a.mouse.move(to!.x + 20, to!.y + 20, { steps: 4 }); await a.mouse.up()
  await Bun.sleep(400)
  const inv = await T<State>(a, 'return t.state()')
  check('arrastrar mueve', inv.inventory[20].item === 6 && inv.inventory[6].item === 0)
  await a.keyboard.press('Tab')
  check('cuadros', true, await T<object>(a, 'const s=a.stats();return {fps:s.fps,ms:s.frameMs,calls:s.calls,tri:s.triangles}'))
  const caro = await typed
  if (caro) {
    // Como un trackpad: muchos eventos chicos seguidos.
    for (let i = 0; i < 40; i++) await caro.mouse.wheel(0, 4)
    await Bun.sleep(900)
    const slot = await caro.evaluate(() => [...document.querySelectorAll('.belt .slot')].findIndex((e) => e.classList.contains('selected')))
    const seenItem = named(await T<State>(a, 'return t.state()'), 'Caro')?.item
    check('tras la rueda, los dos lados tienen la misma arma', slot >= 0 && seenItem === [1, 2, 3, 4, 5, 8][slot], { slot, seenItem })
    let shots = 0
    for (; shots < 14 && !(await caro.locator('.death').isVisible()); shots++) {
      const c = named(await T<State>(a, 'return t.state()'), 'Caro')
      if (!c) break
      await T(a, `t.select(4); t.press(128,900); ${lookAt(c.x, c.y + 1.2, c.z)}; await new Promise(r=>setTimeout(r,250)); t.use(); await new Promise(r=>setTimeout(r,350))`)
      if (shots === 7) await T(a, 't.reload(); await new Promise(r=>setTimeout(r,2100))')
    }
    check('Caro murió y se soltó el mouse', await caro.locator('.death').isVisible() && await caro.evaluate(() => document.pointerLockElement === null), { shots })
    await caro.click('.death button')
    await caro.waitForSelector('.death', { state: 'detached', timeout: 5000 })
    await Bun.sleep(300)
    check('reaparecer retoma el mouse', await caro.evaluate(() => document.pointerLockElement !== null && document.querySelector('.pause') === null))
    await caro.context().close()
  }
  // Cortar y volver.
  server.kill('SIGKILL')
  await server.exited
  await Bun.sleep(700)
  check('avisa que se cortó', (await T<State>(a, 'return t.state()')).retry > 0)
  server = start(); await ready()
  await a.waitForFunction(() => (window as unknown as Amon).__amon.net()?.online, undefined, { timeout: 15_000 })
  check('volvió a entrar solo', true)
  // Mismo lugar, otro mundo: se carga de nuevo y las teclas siguen valiendo una vez.
  server.kill('SIGKILL')
  await server.exited
  server = start(8, `${data}-b`); await ready()
  await a.waitForFunction(() => { const s = (window as unknown as Amon).__amon.test?.state(); return s?.screen === 'game' && s.retry === 0 && s.pieces.length === 0 }, undefined, { timeout: 20_000 })
  await Bun.sleep(500)
  await a.keyboard.press('Tab')
  await Bun.sleep(200)
  check('otro mundo: Tab abre el inventario una sola vez', await a.locator('.inventory').isVisible())
  await a.keyboard.press('Tab')
  await a.screenshot({ path: `${out}/12-otro-mundo.png` })
} catch (error) { failed++; console.error(error) } finally {
  console.log('errores del navegador:', errors.slice(0, 12))
  await browser.close()
  void slow.stop(true)
  server.kill('SIGKILL')
  for (const dir of [data, `${data}-b`]) rmSync(dir, { recursive: true, force: true })
  console.log(failed === 0 ? 'TODO BIEN' : `${failed} FALLAS`)
}

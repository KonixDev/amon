/**
 * Los animales en Chrome de verdad, contra un servidor Blood. Una partida por corrida, de menos de un minuto; se pueden
 * correr de a dos o tres a la vez:
 *   con, sin              de noche y quieto contra cinco lobos, con la antorcha en la mano y sin ella
 *   ciervo, jabali, oso   de día: foto de cerca, a tiros y, si cae, se junta el cuerpo con el hacha
 *   nieve                 en la nieve: el oso blanco ruge y los lobos blancos muestran los dientes
 *   nado                  en la orilla: los que caen en el agua honda nadan y salen solos
 *   costo                 cuánto tarda un cuadro con seis lobos alrededor y sin ellos, sin el tope de la pantalla. Solo y con la máquina tranquila
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/animales.ts <carpeta> <con|sin|ciervo|jabali|oso|nieve|nado|costo>
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { createWorld, heightAt, waterLevelAt, forestAt, sitesOf, biomeAt } = await import('../../mundo/index.ts')
const { TestServer, check, eventually, lookAt, openChrome, press, scenario, select, stateOf, use, walkTo, waitForGame, submitEntry } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-animales')
const mode = process.argv[3] ?? 'ciervo'
mkdirSync(folder, { recursive: true })

interface Beast { id: number; kind: number; x: number; y: number; z: number; act: number; dead: boolean }
const beastsOf = async (page: Page): Promise<Beast[]> => ((await stateOf(page)) as unknown as { animals: Beast[] }).animals
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
/** Solo el medio de la pantalla, donde se está mirando. */
const close = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`), clip: { x: 440, y: 270, width: 560, height: 350 } })
/** m/s de la bala del rifle. */
const BULLET = 700
const RAW_MEAT = 72, LEATHER = 73

/** Un claro llano, seco y tierra adentro, lejos de los lugares. */
const world = createWorld({ seed: 7, size: 2048 })
function clearing(biome?: number): { x: number; y: number; z: number } {
  let best = { score: -Infinity, x: 0, y: 0, z: 0 }
  const step = biome === undefined ? 50 : 25
  for (let x = -700; x <= 700; x += step) for (let z = -700; z <= 700; z += step) {
    const h = heightAt(world, x, z)
    let score = -forestAt(world, x, z, h) * 6
    // Con un bioma pedido hay menos para elegir: que al menos no haya árboles en el medio.
    if (biome !== undefined) for (let k = 0; k < 8; k++) score -= forestAt(world, x + Math.cos(k) * 14, z + Math.sin(k) * 14, h) * 12
    for (const [dx, dz] of [[30, 0], [-30, 0], [0, 30], [0, -30], [15, 15], [-15, -15]] as const) {
      const at = heightAt(world, x + dx, z + dz)
      score -= Math.abs(at - h)
      if (at < 3 || waterLevelAt(world, x + dx, z + dz) !== null) score = -Infinity
    }
    if (biome !== undefined && (biomeAt(world, x, z)[biome] ?? 0) < 0.95) score = -Infinity
    if (sitesOf(world).some((s) => Math.hypot(s.x - x, s.z - z) < 160)) score = -Infinity
    if (score > best.score) best = { score, x, y: h, z }
  }
  return best
}
/** Una orilla con agua honda enfrente, a los 14 m donde la orden de administrador pone a los animales. */
function shore(): { x: number; y: number; z: number; yaw: number } {
  const wet = (x: number, z: number): number => (waterLevelAt(world, x, z) ?? -Infinity) - heightAt(world, x, z)
  let best = { depth: 1.2, x: 0, y: 0, z: 0, yaw: 0 }
  for (let x = -1000; x <= 1000; x += 10) for (let z = -1000; z <= 1000; z += 10) {
    if (wet(x, z) > -0.2) continue
    for (let k = 0; k < 8; k++) {
      const yaw = k * Math.PI / 4, dx = -Math.sin(yaw), dz = -Math.cos(yaw)
      const depth = Math.min(...[13, 15, 17].map((d) => wet(x + dx * d, z + dz * d)))
      if (depth > best.depth) best = { depth, x, y: heightAt(world, x, z), z, yaw }
    }
  }
  if (best.depth === 1.2) throw new Error('en esta semilla no hay una orilla así')
  return best
}
const spot = mode === 'nieve' ? clearing(3) : mode === 'nado' ? shore() : clearing()
const at = { x: spot.x, y: spot.y + 0.2, z: spot.z, yaw: 'yaw' in spot ? spot.yaw as number : 0 }
console.log('claro', spot)

function kit(): ReturnType<typeof createInventory> {
  const bag = createInventory(30)
  bag[0] = { item: ItemId.Torch, count: 1, extra: 0 }
  bag[1] = { item: ItemId.StoneHatchet, count: 1, extra: 0 }
  bag[2] = { item: ItemId.BoltRifle, count: 1, extra: 5 }
  bag[8] = { item: ItemId.Ammo762, count: 40, extra: 0 }
  return bag
}
const server = new TestServer(7, 2048)

async function enter(flags: readonly string[] = []): Promise<Page> {
  server.seedPlayers([{ name: 'Ana', at, inventory: kit() }])
  await server.start()
  const page = await openChrome('Ana', `localhost:${server.port}`, 1, { width: 1440, height: 900 }, flags)
  await page.goto(`http://localhost:${server.port}/?prueba=1`)
  await submitEntry(page, 'Ana')
  await waitForGame(page, 'Ana', 60_000)
  return page
}

/** Un minuto quieto y a oscuras contra cinco lobos. */
async function siege(torch: boolean): Promise<{ lost: number; near: number; died: boolean }> {
  const page = await enter()
  const label = torch ? 'con-antorcha' : 'sin-antorcha'
  server.command('time 0')
  if (torch) await lightTorch(page)
  else await select(page, 1)
  server.command('animal lobo 5')
  await eventually(`${label}: llegan los cinco lobos`, () => beastsOf(page), (all) => all.filter((b) => b.kind === 4).length >= 5, 8000)
  let hp = 100, lost = 0, near = Infinity, died = false
  const until = Date.now() + 45_000
  for (let k = 0; Date.now() < until && !died; k++) {
    const state = await stateOf(page)
    if (state.hp < hp) lost += hp - state.hp
    hp = state.hp
    died = hp <= 0
    const wolves = (await beastsOf(page)).filter((b) => b.kind === 4 && !b.dead)
    const close = wolves.toSorted((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0]
    if (close) {
      near = Math.min(near, Math.hypot(close.x - at.x, close.z - at.z))
      if (k % 8 === 0) await lookAt(page, close.x, close.y + 0.6, close.z)
    }
    if (k === 24 || k === 60) await shot(page, `${label}-${k}`)
    await page.waitForTimeout(250)
  }
  await shot(page, `${label}-fin`)
  return { lost, near, died }
}

/** Le tira adelantándose a lo que corre; la bala tarda. Devuelve si murió. */
async function hunt(page: Page, id: number, shots: number): Promise<boolean> {
  const find = async (): Promise<Beast | undefined> => (await beastsOf(page)).find((q) => q.id === id)
  for (let k = 0; k < shots; k++) {
    // Apuntando con la mira: desde la cadera la bala se abre.
    const aimed = press(page, 128, 900)
    await page.waitForTimeout(400)
    const a = await find()
    const from = performance.now()
    await page.waitForTimeout(90)
    const b = await find()
    if (!a || !b) return false
    if (b.dead) return true
    const lapse = (performance.now() - from) / 1000
    const me = await page.evaluate(() => (window as unknown as { __amon: { player: () => { x: number; z: number } } }).__amon.player())
    const away = Math.hypot(b.x - me.x, b.z - me.z)
    // Lo dibujado va 100 ms atrás, y eso lo rebobina el servidor: se adelanta solo el vuelo.
    const lead = away / BULLET + 0.03
    await lookAt(page, b.x + (b.x - a.x) / lapse * lead, b.y + 0.75, b.z + (b.z - a.z) / lapse * lead)
    await use(page)
    await aimed
    await page.waitForTimeout(k % 5 === 4 ? 3600 : 700)
  }
  return (await find())?.dead ?? false
}

/** Pone uno, le saca la foto y devuelve su número. */
async function call(page: Page, name: string, kind: number): Promise<number> {
  const before = new Set((await beastsOf(page)).map((b) => b.id))
  server.command(`animal ${name}`)
  const all = await eventually(`${name}: aparece`, () => beastsOf(page), (list) => list.some((b) => b.kind === kind && !before.has(b.id)), 8000)
  const one = all.find((b) => b.kind === kind && !before.has(b.id))!
  await lookAt(page, one.x, one.y + 0.6, one.z)
  await page.waitForTimeout(250)
  await shot(page, `dia-${name}`)
  return one.id
}

/** Junta el cuerpo a hachazos. */
async function harvest(page: Page, id: number): Promise<void> {
  const body = (await beastsOf(page)).find((q) => q.id === id)!
  await walkTo(page, body.x, body.z, 1.5, 20_000)
  await select(page, 1)
  for (let k = 0; k < 20; k++) {
    await lookAt(page, body.x, body.y + 0.2, body.z)
    if (k === 1) await shot(page, 'dia-juntando')
    await use(page)
    await page.waitForTimeout(950)
    if (!(await beastsOf(page)).some((q) => q.id === id)) break
  }
  const state = await stateOf(page)
  const has = (item: number): number => state.inventory.reduce((sum, s) => sum + (s.item === item ? s.count : 0), 0)
  check('del cuerpo sale carne y cuero', has(RAW_MEAT) > 0 && has(LEATHER) > 0, { carne: has(RAW_MEAT), cuero: has(LEATHER) })
  check('terminado de juntar, desaparece', !(await beastsOf(page)).some((q) => q.id === id))
}

/** Con solo tenerla en la mano no alcanza: hay que prenderla. */
const lightTorch = async (page: Page): Promise<void> => {
  await select(page, 0)
  await page.evaluate(() => { (window as unknown as { __amon: { test: { rightClick(): void } } }).__amon.test.rightClick() })
  await page.waitForTimeout(600)
}

/** El oso blanco ruge de cerca y los lobos blancos rodean. */
async function snow(): Promise<void> {
  const page = await enter()
  server.command('god Ana')
  server.command('time 11')
  await select(page, 1)
  await shot(page, 'nieve-lugar')
  server.command('animal osoblanco')
  // Los silvestres también son blancos: el que se pidió es el de al lado.
  const here = (b: Beast): boolean => b.kind === 7 && Math.hypot(b.x - at.x, b.z - at.z) < 30
  const bear = (await eventually('aparece el oso blanco', () => beastsOf(page), (all) => all.some(here), 8000)).find(here)
  let roared = false
  for (let k = 0; k < 60 && !(roared && k > 24); k++) {
    const one = (await beastsOf(page)).find((b) => b.id === bear!.id)
    if (!one) break
    await lookAt(page, one.x, one.y + (one.act === 3 ? 2 : 1), one.z)
    if (one.act === 3) { roared = true; await close(page, `nieve-oso-ruge-${k}`) } else await page.waitForTimeout(150)
  }
  check('el oso blanco avisa de pie antes de atacar', roared)
  // Encima: invencible, se lo deja venir y se le ve la boca.
  for (let k = 0, taken = 0; k < 60 && taken < 6; k++) {
    const one = (await beastsOf(page)).find((b) => b.id === bear!.id)
    if (!one) break
    await lookAt(page, one.x, one.y + 1.1, one.z)
    if (Math.hypot(one.x - at.x, one.z - at.z) < 5) { taken++; await close(page, `nieve-oso-cerca-${taken}`) } else await page.waitForTimeout(120)
  }
  server.command('time 0')
  await lightTorch(page)
  server.command('animal loboblanco 5')
  await eventually('aparecen los lobos blancos', () => beastsOf(page), (all) => all.filter((b) => b.kind === 6).length >= 5, 8000)
  for (let k = 0; k < 10; k++) {
    await page.waitForTimeout(1500)
    const nearest = (await beastsOf(page)).filter((b) => b.kind === 6).toSorted((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0]
    if (nearest) await lookAt(page, nearest.x, nearest.y + 0.6, nearest.z)
    if (k % 3 === 0) await shot(page, `nieve-lobos-${k}`)
    else await close(page, `nieve-lobo-${k}`)
  }
  const strangers = (await beastsOf(page)).filter((b) => b.kind !== 6 && b.kind !== 7)
  check('en la nieve no se ve ninguno que no sea blanco', strangers.length === 0, strangers)
}

/** Los pone en el agua honda: tienen que flotar, no caminar por el fondo, y salir. */
async function swimming(): Promise<void> {
  const page = await enter()
  server.command('god Ana')
  server.command('time 11')
  await select(page, 1)
  for (const [name, kind] of [['lobo', 4], ['oso', 5], ['ciervo', 1], ['jabali', 3]] as const) {
    await lookAt(page, at.x - Math.sin(at.yaw) * 14, at.y, at.z - Math.cos(at.yaw) * 14)
    await page.waitForTimeout(200)
    const before = new Set((await beastsOf(page)).map((b) => b.id))
    server.command(`animal ${name}`)
    const all = await eventually(`${name}: cae al agua`, () => beastsOf(page), (list) => list.some((b) => b.kind === kind && !before.has(b.id)), 8000)
    const { id } = all.find((b) => b.kind === kind && !before.has(b.id))!
    const find = async (): Promise<Beast | undefined> => (await beastsOf(page)).find((b) => b.id === id)
    let floated = 0, seen = 0
    for (let k = 0; k < 120; k++) {
      const one = await find()
      if (!one) break
      const level = waterLevelAt(world, one.x, one.z)
      const depth = level === null ? 0 : level - heightAt(world, one.x, one.z)
      if (depth < 0.6) break
      // A menos de esto el más alto todavía hace pie.
      if (depth > 1.1) {
        seen++
        if (one.y > heightAt(world, one.x, one.z) + 0.1) floated++
      }
      await lookAt(page, one.x, one.y + 0.9, one.z)
      if (k === 2) await shot(page, `nado-${name}`)
      else if (k < 9) await close(page, `nado-${name}-${k}`)
      else await page.waitForTimeout(300)
    }
    const last = await find()
    check(`${name}: nada a flote`, seen > 2 && floated >= seen - 2, { seen, floated })
    check(`${name}: sale del agua`, last === undefined || (waterLevelAt(world, last.x, last.z) ?? -9) - heightAt(world, last.x, last.z) < 0.6, last)
  }
}

/** Los mismos cuatro rumbos antes y después de que llegue la manada. La antorcha los tiene cerca y a raya. */
async function cost(): Promise<void> {
  const page = await enter(['--disable-frame-rate-limit', '--disable-gpu-vsync'])
  server.command('god Ana')
  server.command('time 0')
  await lightTorch(page)
  const round = async (): Promise<number> => {
    let total = 0
    for (let k = 0; k < 4; k++) {
      const yaw = k * Math.PI / 2
      await lookAt(page, at.x - Math.sin(yaw) * 9, at.y + 0.8, at.z - Math.cos(yaw) * 9)
      await page.waitForTimeout(300)
      total += await page.evaluate(() => new Promise<number>((done) => {
        const from = performance.now()
        let frames = 0
        const next = (): void => {
          frames++
          const spent = performance.now() - from
          if (spent > 2000) done(spent / frames)
          else requestAnimationFrame(next)
        }
        requestAnimationFrame(next)
      }))
    }
    return total / 4
  }
  await page.waitForTimeout(6000)
  const bare = [await round(), await round()]
  server.command('animal lobo 6')
  await eventually('llegan los seis lobos', () => beastsOf(page), (all) => all.filter((b) => b.kind === 4).length >= 6, 8000)
  await page.waitForTimeout(5000)
  const near = async (): Promise<number> => (await beastsOf(page)).filter((b) => b.kind === 4 && Math.hypot(b.x - at.x, b.z - at.z) < 18).length
  const close = [await near()]
  const pack = [await round(), await round()]
  close.push(await near())
  await shot(page, 'costo-manada')
  const mean = (list: number[]): number => list.reduce((a, b) => a + b, 0) / list.length
  console.log(`sin manada ${bare.map((n) => n.toFixed(2)).join(' y ')} ms · con ${close.join(' y ')} lobos a menos de 18 m ${pack.map((n) => n.toFixed(2)).join(' y ')} ms · cuesta ${((mean(pack) / mean(bare) - 1) * 100).toFixed(1)} %`)
  check('la manada estuvo cerca mientras se medía', Math.min(...close) >= 4, close)
}

await scenario(`animales ${mode}`, [server], async () => {
  if (mode === 'con' || mode === 'sin') {
    const got = await siege(mode === 'con')
    console.log(mode, got)
    if (mode === 'con') check('con antorcha casi no lo lastiman', !got.died && got.lost <= 20, got)
    else check('sin antorcha lo matan o casi', got.died || got.lost >= 60, got)
    return
  }
  if (mode === 'nieve') return snow()
  if (mode === 'nado') return swimming()
  if (mode === 'costo') return cost()
  const page = await enter()
  server.command('time 11')
  await select(page, 2)
  const kind = { ciervo: 1, jabali: 3, oso: 5 }[mode]!
  const id = await call(page, mode, kind)
  const dead = await hunt(page, id, 10)
  await shot(page, `dia-${mode}-tiros`)
  const { hp } = await stateOf(page)
  if (mode === 'oso') check('el oso cae a tiros o te mata: nadie sale gratis', dead || hp <= 0, { dead, hp })
  else check(`${mode}: se lo puede matar a tiros`, dead, { hp })
  if (dead && hp > 0) await harvest(page, id)
})

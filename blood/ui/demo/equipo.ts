/**
 * El equipo en tres Chrome de verdad contra un servidor Blood: Ana y Beto juntos, Caro afuera. Invitar mirando, aceptar con el panel,
 * nombre sobre el compañero, brújula, mapa, marcas, «mirá ahí» y peligro, chat, pegarle a un compañero, morir, desconectarse y
 * reiniciar el servidor. De Caro se mira cada mensaje que le llega: ninguno puede ser del equipo.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/equipo.ts <carpeta de capturas>
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createWorld, findSpawn, heightAt } = await import('../../../shared/src/worldgen/index.ts')
const { TestServer, check, eventually, openChrome, scenario } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-equipo')
mkdirSync(folder, { recursive: true })
const [seed, size] = [7, 4096] as const

interface Place { x: number; y: number; z: number }
interface TeamInfo {
  me: number; leader: number; invites: string[]; canInvite: boolean; notice: string
  mates: (Place & { id: number; name: string; flags: number; known: boolean })[]
  marks: (Place & { id: number; kind: number; by: string; leftMs: number })[]
  beacons: { id: number; kind: number; x: number; y: number; metres: number }[]
}
interface Handle { team: () => TeamInfo; player: () => Place & { yaw: number; pitch: number; dead: boolean }; map: () => { ready: number; scale: number; left: number; top: number; width: number; height: number; x: number; z: number } }
const ask = <K extends keyof Handle>(page: Page, name: K): Promise<ReturnType<Handle[K]>> =>
  page.evaluate((n) => (window as unknown as { __amon: Record<string, () => unknown> }).__amon[n]!(), name) as Promise<ReturnType<Handle[K]>>
const teamOf = (page: Page): Promise<TeamInfo> => ask(page, 'team')
/** Fuera de la partida no hay equipo que contar. */
const names = (t: TeamInfo | null): string => !t ? '' : t.mates.map((m) => m.id === t.leader ? `${m.name}*` : m.name).join(' ')
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })

/** Primer byte de cada mensaje que le llegó a esa página. */
function listen(page: Page): number[] {
  const kinds: number[] = []
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    if (typeof payload === 'string') return
    // El chat de equipo es un ChatMsg (80) que termina en 3.
    kinds.push(payload[0] === 80 && payload[payload.length - 1] === 3 ? 100 : payload[0]!)
  }))
  return kinds
}
const secret = (kinds: number[]): number => kinds.filter((k) => k >= 98 && k <= 100).length

async function enter(page: Page, port: number, who: string): Promise<void> {
  await page.goto(`http://localhost:${port}/?calidad=low`)
  await page.waitForSelector('.entry')
  await page.fill('input[name=name]', who)
  await page.click('button[type=submit]')
  await page.waitForSelector('.pause', { timeout: 60_000 })
}
async function play(page: Page): Promise<void> {
  await page.bringToFront()
  await page.mouse.click(1000, 300)
  await page.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 })
  // El juego se entera un instante después: hasta ahí las teclas son de la pausa.
  await page.waitForSelector('.pause', { state: 'detached', timeout: 5000 })
}
/** Gira con el mouse hasta mirar a un punto. */
async function aim(page: Page, to: Place): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const p = await ask(page, 'player')
    const yaw = Math.atan2(-(to.x - p.x), -(to.z - p.z))
    const pitch = Math.atan2(to.y - (p.y + 1.6), Math.hypot(to.x - p.x, to.z - p.z))
    const turn = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw))
    if (Math.abs(turn) < 0.01 && Math.abs(pitch - p.pitch) < 0.01) return
    await page.evaluate(([x, y]) => { document.dispatchEvent(new MouseEvent('mousemove', { movementX: x!, movementY: y! })) }, [-turn / 0.0022, -(pitch - p.pitch) / 0.0022].map((v) => Math.max(-500, Math.min(500, v))))
    await page.waitForTimeout(40)
  }
}

/** Clic del medio sin mover el puntero: con el mouse tomado, moverlo gira la vista. */
async function point(page: Page): Promise<void> {
  await page.mouse.down({ button: 'middle' })
  await page.mouse.up({ button: 'middle' })
}

const server = new TestServer(seed, size)
await scenario('equipo', [server], async () => {
  const world = createWorld({ seed, size })
  const spawn = findSpawn(world, 0)
  const ahead = (metres: number, side = 0): Place => {
    const x = spawn.x - Math.sin(spawn.yaw) * metres + Math.cos(spawn.yaw) * side
    const z = spawn.z - Math.cos(spawn.yaw) * metres - Math.sin(spawn.yaw) * side
    return { x, y: heightAt(world, x, z) + 0.2, z }
  }
  server.seedPlayers([{ name: 'Ana', at: { ...ahead(0), yaw: spawn.yaw } }, { name: 'Beto', at: { ...ahead(3), yaw: spawn.yaw + Math.PI }, hp: 40 }, { name: 'Caro', at: { ...ahead(2, 3), yaw: spawn.yaw } }])
  await server.start()
  const host = `localhost:${server.port}`
  const view = { width: 1440, height: 900 }
  const [ana, beto, caro] = await Promise.all([openChrome('Ana', host, 1, view), openChrome('Beto', host, 2, view), openChrome('Caro', host, 3, view)])
  const heardAna = listen(ana)
  const heardCaro = listen(caro)
  await Promise.all([enter(ana, server.port, 'Ana'), enter(beto, server.port, 'Beto'), enter(caro, server.port, 'Caro')])

  // Sin equipo no hay nombres, ni panel lleno; mirar a alguien de cerca ofrece invitarlo.
  await play(ana)
  const target = await ask(beto, 'player')
  await aim(ana, { x: target.x, y: target.y + 1.2, z: target.z })
  await eventually('mirando a Beto se ofrece invitarlo', () => teamOf(ana), (t) => t.canInvite)
  check('sin equipo no se ve ningún nombre', await ana.locator('.beacon').count() === 0)
  await shot(ana, '01-invitar-mirando')
  await ana.keyboard.press('KeyE')
  await eventually('le llega la invitación', () => teamOf(beto), (t) => t.invites.join() === 'Ana')
  await ana.keyboard.press('KeyE')
  await play(beto)
  await beto.waitForTimeout(300)
  check('invitar dos veces es una sola', (await teamOf(beto)).invites.length === 1 && await beto.locator('.invited').count() === 1)
  await shot(beto, '02-invitacion')
  await beto.keyboard.press('KeyU')
  await beto.waitForSelector('.team-menu')
  await shot(beto, '03-panel-invitacion')
  await beto.click('.team-invite .main')
  await eventually('los dos en el equipo, manda Ana', async () => [names(await teamOf(ana)), names(await teamOf(beto))], (t) => t.every((n) => n === 'Ana* Beto'))
  await beto.keyboard.press('KeyU')

  // Nombre sobre el compañero y nada sobre Caro.
  await eventually('el nombre de Beto está sobre él', () => ana.locator('.beacon.mate b').allTextContents(), (all) => all.join() === 'Beto')
  const third = await ask(caro, 'player')
  await aim(ana, { x: (target.x + third.x) / 2, y: target.y + 1, z: (target.z + third.z) / 2 })
  await ana.waitForTimeout(400)
  check('sobre Caro no hay nada', (await ana.locator('.beacon b').allTextContents()).join() === 'Beto')
  await shot(ana, '04-nombre-y-ajena')

  // Mirá ahí, peligro, y lo que ve el otro.
  const place = ahead(35, -8)
  await aim(ana, { ...place, y: place.y - 0.2 })
  await point(ana)
  const look = await eventually('la señal le llega a Beto', () => teamOf(beto), (t) => t.marks.some((m) => m.kind === 1))
  const mark = look.marks.find((m) => m.kind === 1)
  check('dura diez segundos y está apoyada en el suelo', !!mark && mark.leftMs > 8500 && mark.leftMs <= 10_000 && Math.abs(mark.y - heightAt(world, mark.x, mark.z)) < 1.5, mark)
  await play(beto)
  if (mark) await aim(beto, { x: mark.x, y: mark.y + 0.5, z: mark.z })
  await eventually('Beto la ve en el mundo con la distancia', () => beto.locator('.beacon.look small').allTextContents(), (all) => all.length === 1 && /^\d+ m$/.test(all[0]!) && parseInt(all[0]!) > 20)
  await beto.waitForTimeout(700)
  await shot(beto, '05-mira-ahi')
  await play(ana)
  await aim(ana, place)
  await point(ana)
  await point(ana)
  await eventually('dos clics seguidos son peligro, y es una sola señal', () => teamOf(beto), (t) => t.marks.length === 1 && t.marks[0]!.kind === 2)
  await beto.bringToFront()
  await beto.waitForTimeout(1300)
  await shot(beto, '06-peligro')

  // Chat de equipo.
  await play(ana)
  await ana.keyboard.press('KeyY')
  await ana.waitForSelector('.chat.open input')
  await ana.keyboard.type('nos vemos en el faro')
  await shot(ana, '07-chat-equipo')
  await ana.keyboard.press('Enter')
  await eventually('Beto lee el chat de equipo', () => beto.locator('.chat .team').allTextContents(), (all) => all.some((l) => l.includes('Ana') && l.includes('nos vemos en el faro')))
  await ana.keyboard.press('KeyT')
  await ana.waitForSelector('.chat.open input')
  await ana.keyboard.type('hola a todos')
  await ana.keyboard.press('Enter')
  await eventually('el de todos le llega a Caro', () => caro.locator('.chat').innerText(), (t) => t.includes('hola a todos'))
  check('y el del equipo no', !(await caro.locator('.chat').innerText()).includes('faro'))

  // Mapa: el compañero y una marca compartida.
  await eventually('el mapa está listo', () => ask(ana, 'map'), (m) => m.ready === 1, 20_000)
  await ana.keyboard.press('KeyG')
  await ana.waitForSelector('.atlas-mate', { state: 'attached' })
  await ana.click('.atlas-center')
  await ana.keyboard.down('Shift')
  await ana.mouse.click(860, 380, { button: 'right' })
  await ana.keyboard.up('Shift')
  await eventually('la marca del equipo le llega a Beto', () => teamOf(beto), (t) => t.marks.some((m) => m.kind === 3 && m.by === 'Ana'))
  // Bien de cerca: están a tres metros y la gota de una taparía al otro.
  await ana.mouse.move(720, 450)
  for (let i = 0; i < 12; i++) await ana.mouse.wheel(0, -240)
  await ana.waitForTimeout(1500)
  check('en el mapa está Beto y no Caro', (await ana.locator('.atlas-mate span').allTextContents()).join() === 'Beto')
  await shot(ana, '08-mapa')
  await ana.keyboard.press('KeyG')

  // Panel del líder.
  await ana.waitForTimeout(300)
  await ana.keyboard.press('KeyU')
  await ana.waitForSelector('.team-menu')
  await ana.fill('.team-add input', 'nadie')
  await ana.click('.team-add button')
  await eventually('invitar a quien no está avisa', () => teamOf(ana), (t) => t.notice.startsWith('No hay nadie'))
  await shot(ana, '09-panel-lider')
  await ana.setViewportSize({ width: 390, height: 844 })
  await ana.waitForTimeout(300)
  await shot(ana, '10-panel-390')
  await ana.setViewportSize(view)
  await ana.keyboard.press('Escape')

  // Pegarle a un compañero avisa; con otro golpe muere, y se nota.
  await play(ana)
  await ana.keyboard.press('Digit5')
  await ana.waitForTimeout(900)
  const shoot = async (): Promise<void> => {
    const at = await ask(beto, 'player')
    await aim(ana, { x: at.x, y: at.y + 1.1, z: at.z })
    await ana.mouse.down()
    await ana.mouse.up()
  }
  await shoot()
  await eventually('avisa que es del equipo', () => teamOf(ana), (t) => t.notice === '¡Es de tu equipo!', 2000)
  await shot(ana, '11-golpe-a-companero')
  for (let i = 0; i < 6 && !(await ask(beto, 'player')).dead; i++) { await shoot(); await ana.waitForTimeout(500) }
  await eventually('Beto muerto se distingue', () => teamOf(ana), (t) => (t.mates[1]!.flags & 3) === 3)
  await ana.waitForTimeout(400)
  await shot(ana, '12-companero-muerto')

  // Se desconecta: queda dónde estaba. Y vuelve después de reiniciar el servidor.
  await beto.close()
  await eventually('desconectado se distingue', () => teamOf(ana), (t) => (t.mates[1]!.flags & 1) === 0 && t.mates[1]!.known)
  await ana.keyboard.press('KeyG')
  await ana.waitForSelector('.atlas-mate.away', { state: 'attached' })
  for (let i = 0; i < 6; i++) await ana.mouse.wheel(0, -240)
  await ana.click('.atlas-center')
  await ana.waitForTimeout(1200)
  await shot(ana, '13-mapa-desconectado')
  await ana.keyboard.press('KeyG')
  const before = secret(heardCaro)
  await server.stop('SIGTERM')
  await server.start()
  // Un cierre prolijo devuelve a todos a la entrada.
  await Promise.all([enter(ana, server.port, 'Ana'), enter(caro, server.port, 'Caro')])
  await eventually('después de reiniciar, Ana sigue en su equipo y con la marca', () => teamOf(ana), (t) => names(t) === 'Ana* Beto' && t.mates[1]!.known && t.marks.filter((m) => m.kind === 3).length === 1, 15_000, names)
  const back = await openChrome('Beto', host, 2, view)
  await enter(back, server.port, 'Beto')
  await eventually('Beto vuelve al equipo', () => teamOf(back), (t) => names(t) === 'Ana* Beto')

  // Se va quien manda.
  await play(ana)
  await ana.keyboard.press('KeyU')
  await ana.click('.team-menu .leave')
  await ana.click('.team-menu .leave')
  await eventually('se va el líder y, con uno solo, no hay equipo', async () => [await teamOf(ana), await teamOf(back)], (all) => all.every((t) => t.mates.length === 0 && t.marks.length === 0))
  check('Ana recibió mensajes del equipo y Caro, ninguno', secret(heardAna) > 50 && before === 0 && secret(heardCaro) === 0, { ana: secret(heardAna), caro: secret(heardCaro), total: heardCaro.length })
})

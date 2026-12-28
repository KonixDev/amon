/**
 * Deslizarse, trepar y saltar recién salido de un borde, en una partida de verdad: servidor Blood y dos Chrome, los dos con
 * 100 ms de ida y vuelta. Ana se mueve y Beto la mira de costado; quedan un video y una tira de cada pantalla y se comprueba que
 * lo que predice Ana sea lo que dice el servidor (ninguna corrección).
 *
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<cliente>] bun blood/ui/demo/mover.ts <carpeta>
 *
 * Tarda menos de un minuto.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { TestServer, check, eventually, lookAt, netOf, scenario } = await import('../../../tools/e2e/src/lib.ts')
const { enter, slowWire } = await import('./reloj.ts')
const { createWorld, generateSector, heightAt, sitesOf, waterLevelAt } = await import('../../mundo/index.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-mover')
mkdirSync(folder, { recursive: true })
const SEED = 7, SIZE = 2048
const FORWARD = 1, JUMP = 16, RUN = 32, CROUCH = 64
const HALF_WALL = 4, FURNACE = 37, WALL = 2

interface Moved { x: number; y: number; z: number; vx: number; vz: number; grounded: boolean; sliding: boolean; climbing: boolean }
type Hooks = { __amon: { player: () => Moved; test: { press: (b: number, ms: number) => Promise<void>; look: (yaw: number, pitch: number) => void } } }

/** Un pasillo llano de 26 m hacia −z, con lugar a los costados y sin nada parado: se busca con el mundo de verdad. */
function corridor(): { x: number; z: number; y: number } {
  const world = createWorld({ seed: SEED, size: SIZE })
  const sites = sitesOf(world)
  const found: { x: number; z: number; y: number; off: number }[] = []
  for (let x = -900; x <= 900; x += 12) for (let z = -900; z <= 900; z += 12) {
    const y = heightAt(world, x, z)
    if (y < 3 || y > 60 || waterLevelAt(world, x, z) !== null || sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 60)) continue
    let off = 0
    for (let k = 0; k <= 26 && off < 1; k += 2) for (const side of [-5, -2, 0, 2, 5]) off = Math.max(off, Math.abs(heightAt(world, x + side, z - k) - y))
    if (off < 1) found.push({ x, z, y, off })
  }
  const props = new Map<string, readonly [number, number][]>()
  const near = (x: number, z: number): readonly [number, number][] => {
    // Los sectores se cuentan desde la esquina del mundo.
    const inside = (v: number): number => Math.max(0, Math.min(SIZE / 64 - 1, Math.floor((v + SIZE / 2) / 64)))
    const sx = inside(x), sz = inside(z), key = `${sx},${sz}`
    let list = props.get(key)
    if (!list) {
      const p = generateSector(world, sx, sz).props
      list = Array.from(p.x, (px, i) => [px, p.z[i]!] as [number, number])
      props.set(key, list)
    }
    return list
  }
  for (const one of found.toSorted((p, q) => p.off - q.off)) {
    const around = [-10, 10].flatMap((dx) => [-32, 6].map((dz) => near(one.x + dx, one.z + dz))).flat()
    if (around.some(([px, pz]) => Math.abs(px - one.x) < 7.5 && pz < one.z + 3 && pz > one.z - 28)) continue
    console.log(`pasillo en ${one.x}, ${one.z}: ${one.off.toFixed(2)} m de desnivel`)
    return one
  }
  throw new Error('no hay un pasillo llano y despejado')
}

const at = corridor()
const server = new TestServer(SEED, SIZE)
/** Junta el estado de Ana en cada cuadro mientras aprieta esas teclas. */
const go = (page: Page, steps: readonly (readonly [buttons: number, ms: number])[]): Promise<Moved[]> => page.evaluate(async (list) => {
  const { __amon: amon } = window as unknown as Hooks
  const seen: Moved[] = []
  let on = true
  const watch = (): void => { seen.push(amon.player()); if (on) requestAnimationFrame(watch) }
  watch()
  for (const [buttons, ms] of list) await amon.test.press(buttons!, ms!)
  on = false
  return seen
}, steps)
const look = (page: Page, yaw: number, pitch: number): Promise<void> => page.evaluate(([y, p]) => { (window as unknown as Hooks).__amon.test.look(y!, p!) }, [yaw, pitch])
const speed = (m: Moved): number => Math.hypot(m.vx, m.vz)
/** Graba una pantalla mientras dura `act`: `<nombre>.mp4` y una tira de dieciséis cuadros con la parte que importa. */
async function film<T>(page: Page, name: string, act: Promise<T>): Promise<T> {
  const cdp = await page.context().newCDPSession(page)
  const frames: { data: string; at: number }[] = []
  cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
    frames.push({ data: f.data, at: f.metadata.timestamp ?? 0 })
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 })
  const out = await act
  await cdp.send('Page.stopScreencast')
  await cdp.detach()
  const raw = join(folder, `cuadros-${name}`)
  mkdirSync(raw, { recursive: true })
  const list = frames.flatMap((f, k) => {
    writeFileSync(join(raw, `${k}.jpg`), Buffer.from(f.data, 'base64'))
    return [`file '${k}.jpg'`, `duration ${Math.max((frames[k + 1]?.at ?? f.at + 0.033) - f.at, 0.001).toFixed(4)}`]
  })
  writeFileSync(join(raw, 'lista.txt'), list.join('\n'))
  const input = ['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-i', join(raw, 'lista.txt')]
  Bun.spawnSync([...input, '-vf', 'fps=30,scale=1280:-2', '-c:v', 'libx264', '-crf', '23', '-pix_fmt', 'yuv420p', join(folder, `${name}.mp4`)])
  const strip = Bun.spawnSync([...input, '-vf', 'fps=15,crop=iw*0.7:ih*0.9:iw*0.15:0,scale=480:-2,tile=4x4', '-frames:v', '1', join(folder, `${name}.jpg`)])
  rmSync(raw, { recursive: true, force: true })
  check(`grabación de ${name}`, strip.exitCode === 0 && frames.length > 5, `${frames.length} cuadros`)
  return out
}
/** Las dos pantallas a la vez. */
const both = async (ana: Page, beto: Page, name: string, act: Promise<Moved[]>): Promise<Moved[]> => (await Promise.all([film(ana, `${name}-propio`, act), film(beto, `${name}-ajeno`, act)]))[0]

await scenario('mover', [server], async () => {
  const bag = createInventory(30)
  bag[0] = { item: 24 as never, count: 1, extra: 20 }
  server.seedPlayers([
    { name: 'Ana', at: { x: at.x, y: at.y + 0.3, z: at.z, yaw: 0 }, inventory: bag },
    { name: 'Beto', at: { x: at.x + 3.6, y: at.y + 0.3, z: at.z - 7, yaw: Math.PI / 2 }, inventory: createInventory(30) },
  ])
  await server.start()
  await server.stop('SIGTERM')
  // Media pared (1,5 m), un horno (1,5 m) y una pared entera (3 m), una al lado de la otra al fondo.
  const ground = at.y - 0.05
  const pieces = [[HALF_WALL, at.x, at.z - 20], [FURNACE, at.x - 3.4, at.z - 20], [WALL, at.x + 4, at.z - 20]] as const
  const d = new Database(join(server.dir, 'world.sqlite'))
  const value = (key: string): number => (d.query('SELECT value FROM meta WHERE key = ?').get(key) as { value: number }).value
  const next = value('nextId')
  pieces.forEach(([piece, x, z], i) => d.run('INSERT INTO pieces (id, piece, tier, x, y, z, yaw, hp, owner, state, placed_at, items, extra) VALUES (?, ?, 1, ?, ?, ?, 0, 200, 1, 0, ?, ?, ?)', [next + i, piece, x, ground, z, value('worldMs'), '[]', '{}']))
  d.run("UPDATE meta SET value = ? WHERE key = 'nextId'", [next + pieces.length])
  d.close()
  await server.start()
  server.command('time 12')
  const [ana, beto] = await Promise.all([['Ana', 1], ['Beto', 2]].map(async ([name, token]) => enter(name as string, token as number, await slowWire(server.port, 50)))) as [Page, Page]
  await ana.waitForTimeout(1500)
  const before = (await netOf(ana) as unknown as { corrections: number }).corrections

  // Corre, se desliza y, sin soltar, sigue agachada.
  await look(ana, 0, -0.08)
  await lookAt(beto, at.x, at.y + 0.7, at.z - 6.5)
  // Con la máquina cargada los segundos no dicen a qué velocidad va: se espera la carrera.
  void ana.evaluate((keys) => (window as unknown as Hooks).__amon.test.press(keys, 8000), FORWARD | RUN)
  await ana.waitForFunction(() => { const p = (window as unknown as Hooks).__amon.player(); return Math.hypot(p.vx, p.vz) > 5.6 }, undefined, { timeout: 7000, polling: 16 })
  const slide = await both(ana, beto, 'deslizarse', go(ana, [[FORWARD | RUN | CROUCH, 1000], [0, 200]]))
  const part = slide.filter((m) => m.sliding)
  const long = part.length === 0 ? 0 : Math.hypot(part.at(-1)!.x - part[0]!.x, part.at(-1)!.z - part[0]!.z)
  check('se desliza entre 2 y 7 m, y nunca más rápido que 8 m/s', long > 2 && long < 7 && part.every((m) => speed(m) < 8.01), { metros: Number(long.toFixed(2)), empieza: Number(speed(part[0] ?? slide[0]!).toFixed(2)) })

  // Trepa la media pared: salto y, en el aire, el borde.
  const reach = async (x: number): Promise<void> => {
    server.command(`tp Ana ${x} ${at.z - 19.4}`)
    await ana.waitForTimeout(700)
    await look(ana, 0, 0)
  }
  // Casi pegada: así la grabación arranca con el salto.
  await reach(at.x)
  server.command(`tp Beto ${at.x + 2.9} ${at.z - 18.6}`)
  await beto.waitForTimeout(700)
  await lookAt(beto, at.x, at.y + 1.2, at.z - 19.6)
  const climb = await both(ana, beto, 'trepar', go(ana, [[FORWARD | JUMP, 450], [FORWARD, 450], [0, 300]]))
  check('trepa la media pared y pasa del otro lado o queda arriba', climb.some((m) => m.climbing) && Math.max(...climb.map((m) => m.y)) > ground + 1.45 && climb.at(-1)!.z < at.z - 19.4, { alto: Number((Math.max(...climb.map((m) => m.y)) - ground).toFixed(2)) })

  await reach(at.x - 3.4)
  const oven = await go(ana, [[FORWARD | JUMP, 1300], [0, 300]])
  check('se sube al horno', oven.some((m) => m.climbing) && Math.max(...oven.map((m) => m.y)) > ground + 1.45)

  await reach(at.x + 4)
  const wall = await go(ana, [[FORWARD | JUMP, 2500], [0, 300]])
  check('la pared de 3 m no', !wall.some((m) => m.climbing) && wall.at(-1)!.z > at.z - 20, { alto: Number((Math.max(...wall.map((m) => m.y)) - ground).toFixed(2)) })

  const after = await eventually('todo confirmado', async () => netOf(ana) as unknown as { corrections: number }, (n) => n.corrections >= before, 1000)
  // Cada `tp` es una corrección de verdad: hubo tres.
  check('fuera de los tres traslados, el servidor nunca corrigió a Ana', after.corrections - before <= 3, after.corrections - before)
})

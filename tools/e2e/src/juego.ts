/**
 * Dos Chrome con perfiles separados contra un servidor real: Ana entra por localhost y Beto por la IP de la red local.
 * Nada de atajos: talar suma madera de verdad y nadie muere por un comando. Lo único que se acomoda desde
 * afuera, con el servidor apagado, es dónde está parado cada uno.
 */
import { PIECES } from '@amon/shared/game'
import { Button, ItemId, PieceKind } from '@amon/shared/protocol'
import { createWorld, heightAt } from '@amon/shared/worldgen'
import { TEXTOS } from '../../../client/src/textos.ts'
import {
  TestServer, check, countOf, eventually, lanAddress, look, lookAt, marksOf, named, openChrome, press, scenario, select, shot, stateOf,
  submitEntry, use, waitForGame, walkTo,
} from './lib.ts'
import type { State } from './lib.ts'
import { findPlace } from './lugar.ts'

const SEED = 7
const SIZE = 4096
const [HATCHET, PLAN, PISTOL, BANDAGE] = [1, 2, 4, 5]

const world = createWorld({ seed: SEED, size: SIZE })
const ground = (x: number, z: number): number => heightAt(world, x, z) + 0.3
const server = new TestServer(SEED, SIZE)
const place = findPlace(world)
const { away } = place
/** Un punto del claro: `forward` metros adelante de Ana y `side` hacia un costado. */
const clearing = (forward: number, side = 0) => {
  const x = place.x + away.x * forward - away.z * side
  const z = place.z + away.z * forward + away.x * side
  return { x, y: ground(x, z), z }
}
/** Lo construido, sin las cajas y recicladores que el servidor pone en los sitios. */
const builtIn = (s: State): State['pieces'] => s.pieces.filter((p) => PIECES[p.piece].group !== 'world')
const outward = Math.atan2(-away.x, -away.z)

await scenario('juego', [server], async () => {
  server.seedPlayers([{ name: 'Ana', at: { ...clearing(0), yaw: outward } }, { name: 'Beto', at: { ...clearing(9), yaw: place.yaw } }])
  await server.start()

  const ip = lanAddress()
  if (ip === null) console.log('· sin red local: Beto entra por 127.0.0.1')
  const hosts = [`localhost:${server.port}`, `${ip ?? '127.0.0.1'}:${server.port}`] as const
  const [a, b] = await Promise.all([openChrome('Ana', hosts[0], 1), openChrome('Beto', hosts[1], 2)])
  await Promise.all([a.goto(`http://${hosts[0]}/?prueba=1`), b.goto(`http://${hosts[1]}/?prueba=1`)])
  if (ip !== null) check('por la IP de la red no es contexto seguro', !await b.evaluate(() => isSecureContext), hosts[1])
  await Promise.all([submitEntry(a, 'Ana'), submitEntry(b, 'Beto')])
  await Promise.all([waitForGame(a, 'Ana'), waitForGame(b, 'Beto')])
  const marks = await marksOf(a)
  check('entraron los dos', true, { segundos: Math.round((marks.playable ?? NaN) - marks.enter) / 1000 })

  // ——— Verse moverse ———
  const before = await eventually('Ana ve a Beto', () => stateOf(a), (s) => named(s, 'Beto') !== undefined)
  await eventually('Beto ve a Ana', () => stateOf(b), (s) => named(s, 'Ana') !== undefined)
  await walkTo(b, clearing(9, 3.5).x, clearing(9, 3.5).z, 0.4, 6000)
  const from = named(before, 'Beto')!
  await Bun.sleep(400)
  const real = await stateOf(b)
  await eventually('Ana ve moverse a Beto, y lo ve donde está', () => stateOf(a), (s) => {
    const seen = named(s, 'Beto')
    return seen !== undefined && Math.hypot(seen.x - from.x, seen.z - from.z) > 2 && Math.hypot(seen.x - real.x, seen.z - real.z) < 0.1
  }, 3000, (s) => ({ antes: [from.x, from.z], ahora: [named(s, 'Beto')?.x, named(s, 'Beto')?.z] }))
  await lookAt(a, real.x, real.y + 1.2, real.z)
  await Bun.sleep(300)
  await shot(a, '1-ana-ve-a-beto')

  // ——— Cuerpo a cuerpo y venda ———
  await walkTo(b, place.x + away.x * 1.5, place.z + away.z * 1.5, 0.25, 8000)
  await select(a, HATCHET)
  const near = await stateOf(b)
  await lookAt(a, near.x, near.y + 1.1, near.z)
  await use(a)
  await Bun.sleep(150)
  await shot(b, '2-golpe-cuerpo-a-cuerpo')
  const hurt = await eventually('el hacha de Ana lastima a Beto', () => stateOf(b), (s) => s.hp < 100 && s.hp > 0, 3000, (s) => s.hp)
  await select(b, BANDAGE)
  await use(b)
  await Bun.sleep(700)
  await shot(b, '3-venda')
  await eventually('la venda cura y se gasta', () => stateOf(b), (s) => s.hp > hurt.hp && countOf(s, ItemId.Bandage) === 1, 4000, (s) => s.hp)

  // ——— Juntar madera y construir ———
  const leaving = walkTo(b, clearing(9.5).x, clearing(9.5).z, 0.4, 8000)
  await lookAt(a, place.tx, heightAt(world, place.tx, place.tz) + 1.4, place.tz)
  let wood = await stateOf(a)
  const enough = countOf(wood, ItemId.Wood) + 70
  for (let hit = 0; hit < 8 && countOf(wood, ItemId.Wood) < enough; hit++) {
    await use(a)
    if (hit === 1) {
      await Bun.sleep(200)
      await shot(a, '4-talar')
    }
    await Bun.sleep(900)
    wood = await stateOf(a)
  }
  check('Ana juntó madera talando', countOf(wood, ItemId.Wood) >= enough, countOf(wood, ItemId.Wood))
  await leaving
  await select(a, PLAN)
  for (const [piece, pitch, name] of [[PieceKind.Foundation, -0.42, 'el cimiento'], [PieceKind.Wall, -0.2, 'la pared'], [PieceKind.Floor, 0.5, 'el piso de arriba']] as const) {
    await a.evaluate((kind) => { (window as unknown as { __amon: { test: { piece(p: number): void } } }).__amon.test.piece(kind) }, piece)
    await look(a, outward, pitch)
    await eventually(`vista previa verde para ${name}`, () => stateOf(a), (s) => s.build?.piece === piece && s.build.code === 0, 3000, (s) => s.build)
    // El cliente deja pasar 300 ms entre dos piezas.
    await Bun.sleep(350)
    await use(a)
    await eventually(`Ana pone ${name}`, () => stateOf(a), (s) => s.pieces.some((p) => p.piece === piece), 3000)
  }
  const pieces = builtIn(await stateOf(a)).map((p) => p.id).sort()
  const same = (s: Awaited<ReturnType<typeof stateOf>>): boolean => JSON.stringify(builtIn(s).map((p) => p.id).sort()) === JSON.stringify(pieces)
  await eventually('Beto ve las tres piezas', () => stateOf(b), (s) => builtIn(s).length === 3 && same(s))
  await lookAt(b, clearing(3).x, clearing(3).y + 1.5, clearing(3).z)
  await Bun.sleep(300)
  await Promise.all([shot(a, '5-ana-pared'), shot(b, '6-beto-ve-la-pared')])

  // ——— Disparar y morir ———
  await walkTo(a, clearing(2, 5).x, clearing(2, 5).z, 0.5, 8000)
  await select(a, PISTOL)
  for (let i = 0; i < 11 && !(await stateOf(b)).dead; i++) {
    const target = named(await stateOf(a), 'Beto')
    if (!target) break
    await lookAt(a, target.x, target.y + 1.2, target.z)
    const aiming = press(a, Button.Aim, 500)
    await Bun.sleep(300)
    if (i === 0) await shot(a, '7-ana-apunta')
    await use(a)
    await aiming
  }
  const dead = await eventually('Beto murió de un tiro de Ana', () => stateOf(b), (s) => s.dead && s.lastDeath?.killerName === 'Ana' && s.lastDeath.item === ItemId.Pistol9mm, 3000, (s) => s.lastDeath)
  const withBag = await eventually('quedó su bolsa', () => stateOf(a), (s) => s.bags.length === 1)
  const bag = withBag.bags[0]!
  await lookAt(a, bag.x, bag.y, bag.z)
  await Bun.sleep(700)
  await Promise.all([shot(a, '8-bolsa'), shot(b, '9-beto-muerto')])
  await b.click('.death button')
  await eventually('Beto reapareció en otra parte', () => stateOf(b), (s) => !s.dead && s.hp === 100 && Math.hypot(s.x - dead.x, s.z - dead.z) > 5)

  // ——— Cierre normal ———
  const code = await server.stop('SIGTERM')
  check('el servidor cerró bien', code === 0, code)
  for (const page of [a, b]) await page.waitForSelector('.entry .error', { timeout: 5000 })
  check('los dos leen que se cerró', (await b.textContent('.entry .error') ?? '').includes('cerrando'), await b.textContent('.entry .error') ?? '')
  // Queda a unos metros de su bolsa, del otro lado del claro: el resto lo camina.
  server.moveSaved(2, { x: bag.x + away.x * 5, y: ground(bag.x + away.x * 5, bag.z + away.z * 5), z: bag.z + away.z * 5 })
  await server.start()
  await Promise.all([submitEntry(a, 'Ana'), submitEntry(b, 'Beto')])
  await Promise.all([waitForGame(a, 'Ana'), waitForGame(b, 'Beto')])
  for (const [page, name] of [[a, 'Ana'], [b, 'Beto']] as const) {
    await eventually(`tras el cierre normal ${name} ve la pared`, () => stateOf(page), (s) => builtIn(s).length === 3 && same(s))
  }

  // ——— Juntar la bolsa con E ———
  await eventually('la bolsa sigue ahí', () => stateOf(b), (s) => s.bags.length === 1)
  await walkTo(b, bag.x, bag.z, 1.6, 8000)
  await lookAt(b, bag.x, bag.y, bag.z)
  await eventually('aparece «Juntar la bolsa»', () => b.evaluate(() => document.body.innerText), (text) => text.includes(TEXTOS.hud.take))
  await shot(b, '11-juntar-bolsa')
  await b.keyboard.press('KeyE')
  await eventually('con E Beto recupera sus cosas', () => stateOf(b), (s) => countOf(s, ItemId.Pistol9mm) === 2, 3000, (s) => countOf(s, ItemId.Pistol9mm))
  await eventually('Ana ve desaparecer la bolsa', () => stateOf(a), (s) => s.bags.length === 0, 3000, (s) => s.bags)

  // ——— kill -9 después de un guardado ———
  server.command('save')
  await Bun.sleep(500)
  await server.stop('SIGKILL')
  await eventually('Ana ve que se cortó', () => stateOf(a), (s) => s.retry > 0)
  await shot(a, '12-se-corto')
  await server.start()
  await Promise.all([waitForGame(a, 'Ana'), waitForGame(b, 'Beto')])
  check('volvieron a entrar solos', true)
  for (const [page, name] of [[a, 'Ana'], [b, 'Beto']] as const) {
    await eventually(`tras kill -9 ${name} ve la pared`, () => stateOf(page), (s) => builtIn(s).length === 3 && same(s))
  }
  const kept = await stateOf(b)
  check('Beto conserva lo que juntó y la bolsa no volvió', countOf(kept, ItemId.Pistol9mm) === 2 && kept.bags.length === 0)
  await lookAt(b, clearing(3).x, clearing(3).y + 1.5, clearing(3).z)
  await Bun.sleep(400)
  await shot(b, '13-pared-tras-kill-9')
})

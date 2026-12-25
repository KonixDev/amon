/** Las armas y herramientas de la etapa 2 en el juego de verdad: hacha de metal, ballesta, subfusil, escopeta y jeringa. */
import { Button, ItemId } from '@amon/shared/protocol'
import { addItem, createInventory } from '@amon/shared/game'
import { createWorld, heightAt } from '@amon/shared/worldgen'
import type { Amon } from './lib.ts'
import {
  TestServer, check, countOf, eventually, look, lookAt, named, openChrome, press, scenario, select, shot, stateOf, submitEntry, use,
  waitForGame,
} from './lib.ts'
import { findPlace } from './lugar.ts'

const SEED = 7
const SIZE = 4096
const [HATCHET, CROSSBOW, SMG, SHOTGUN, SYRINGE, RIFLE] = [0, 1, 2, 3, 4, 5]

const world = createWorld({ seed: SEED, size: SIZE })
const server = new TestServer(SEED, SIZE)
const place = findPlace(world)
const { away } = place
const clearing = (forward: number) => {
  const x = place.x + away.x * forward
  const z = place.z + away.z * forward
  return { x, y: heightAt(world, x, z) + 0.3, z }
}
const outward = Math.atan2(-away.x, -away.z)

let kit = createInventory()
for (const [item, count, loaded] of [
  [ItemId.MetalHatchet, 1, 0], [ItemId.Crossbow, 1, 1], [ItemId.Smg, 1, 24], [ItemId.Shotgun, 1, 2], [ItemId.Syringe, 1, 0], [ItemId.BoltRifle, 1, 5],
  [ItemId.Arrow, 5, 0], [ItemId.Ammo9mm, 60, 0], [ItemId.Shell, 10, 0], [ItemId.Ammo762, 10, 0],
] as const) kit = addItem(kit, item, count, loaded).inventory

await scenario('armas', [server], async () => {
  server.seedPlayers([
    { name: 'Ana', at: { ...clearing(0), yaw: outward }, hp: 30, inventory: kit }, { name: 'Beto', at: { ...clearing(5), yaw: place.yaw } },
  ])
  await server.start()
  const host = `localhost:${server.port}`
  const [a, b] = await Promise.all([openChrome('Ana', host, 1), openChrome('Beto', host, 2)])
  await Promise.all([a.goto(`http://${host}/?prueba=1`), b.goto(`http://${host}/?prueba=1`)])
  await Promise.all([submitEntry(a, 'Ana'), submitEntry(b, 'Beto')])
  await Promise.all([waitForGame(a, 'Ana'), waitForGame(b, 'Beto')])
  await eventually('Ana ve a Beto', () => stateOf(a), (s) => named(s, 'Beto') !== undefined)
  const loadedIn = async (slot: number): Promise<number> => (await stateOf(a)).inventory[slot]?.extra ?? -1

  await select(a, SYRINGE)
  await Bun.sleep(500)
  await use(a)
  await Bun.sleep(400)
  await shot(a, 'armas-1-jeringa')
  await eventually('la jeringa cura 40 y se gasta', () => stateOf(a), (s) => s.hp === 70 && countOf(s, ItemId.Syringe) === 0, 3000, (s) => s.hp)

  await select(a, HATCHET)
  await lookAt(a, place.tx, heightAt(world, place.tx, place.tz) + 1.4, place.tz)
  await Bun.sleep(600)
  await use(a)
  await eventually('el hacha de metal saca 34 de madera por golpe', () => stateOf(a), (s) => countOf(s, ItemId.Wood) === 34, 3000, (s) => countOf(s, ItemId.Wood))
  await shot(a, 'armas-2-hacha')

  await look(a, outward, 0.5)
  await select(a, CROSSBOW)
  await Bun.sleep(900)
  await shot(a, 'armas-3-ballesta')
  await use(a)
  await eventually('la ballesta tira', () => stateOf(a), (s) => s.inventory[CROSSBOW]?.extra === 0)
  await a.evaluate(() => { (window as unknown as Amon).__amon.test.reload() })
  await eventually('y recarga una flecha', () => stateOf(a), (s) => s.inventory[CROSSBOW]?.extra === 1 && countOf(s, ItemId.Arrow) === 4, 4000)

  await select(a, SMG)
  await Bun.sleep(900)
  const burst = a.evaluate(() => (window as unknown as Amon).__amon.test.hold(1500))
  await Bun.sleep(500)
  await shot(a, 'armas-4-subfusil')
  await burst
  await Bun.sleep(400)
  const left = await loadedIn(SMG)
  // A 110 ms son 14 en 1,5 s; la captura puede frenar algún cuadro.
  check('el subfusil sigue tirando mientras se mantiene apretado', left >= 8 && left <= 14, { quedan: left })
  await look(a, outward, 0.5)
  await use(a)
  await Bun.sleep(400)
  check('y con un clic sale un solo tiro', await loadedIn(SMG) === left - 1, await loadedIn(SMG))

  await select(a, RIFLE)
  await Bun.sleep(1100)
  await shot(a, 'armas-5-fusil')
  await use(a)
  await eventually('el fusil tira', () => stateOf(a), (s) => s.inventory[RIFLE]?.extra === 4)

  // Cambiar de arma no saltea la espera del fusil (1,5 s).
  await select(a, SHOTGUN)
  await Bun.sleep(1700)
  for (let i = 0; i < 2 && !(await stateOf(b)).dead; i++) {
    const target = named(await stateOf(a), 'Beto')
    if (!target) break
    await lookAt(a, target.x, target.y + 1.15, target.z)
    const aiming = press(a, Button.Aim, 600)
    await Bun.sleep(300)
    if (i === 0) await Promise.all([shot(a, 'armas-6-escopeta'), shot(b, 'armas-7-ana-con-escopeta')])
    await use(a)
    await aiming
    // Si la captura tardó, `aiming` ya terminó: la espera entre tiros (700 ms) se cuenta desde acá.
    await Bun.sleep(800)
    const after = await stateOf(a)
    check(`sale el escopetazo ${i + 1}`, after.inventory[SHOTGUN]?.extra === 1 - i, after.inventory[SHOTGUN]?.extra)
  }
  await eventually('la escopeta mata a Beto a 5 m', () => stateOf(b), (s) => s.dead && s.lastDeath?.item === ItemId.Shotgun, 3000, (s) => ({ hp: s.hp, muerte: s.lastDeath }))
  const { projectiles } = await eventually('no quedan perdigones colgados', () => stateOf(a), (s) => s.projectiles <= 1, 3000, (s) => s.projectiles)
  check('la única que sigue es la flecha clavada', projectiles <= 1, projectiles)
})

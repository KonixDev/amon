/** Lo que se hace con el mundo sin pelear: Ana saca tela de un arbusto y Beto entra al mar y nada. */
import { Button, ItemId } from '@amon/shared/protocol'
import { createWorld, findSpawn, heightAt } from '@amon/shared/worldgen'
import {
  TestServer, check, countOf, eventually, look, lookAt, netOf, openChrome, press, scenario, select, shot, stateOf, submitEntry, use, waitForGame,
  walkTo,
} from './lib.ts'
import { findBush, findDeepWater } from './lugar.ts'

const SEED = 7
const SIZE = 2048
const HATCHET = 1

const world = createWorld({ seed: SEED, size: SIZE })
const server = new TestServer(SEED, SIZE)
const spot = (x: number, z: number) => ({ x, y: heightAt(world, x, z) + 0.3, z })

await scenario('mundo', [server], async () => {
  // De las primeras costas, la que tiene el agua honda más a mano.
  const coast = Array.from({ length: 12 }, (_, n) => findSpawn(world, n)).map((at) => ({ at, sea: findDeepWater(world, at.x, at.z) }))
    .reduce((a, b) => (b.sea.distance < a.sea.distance ? b : a))
  const { sea } = coast
  const bush = findBush(world, coast.at.x, coast.at.z)
  server.seedPlayers([{ name: 'Ana', at: spot(bush.x + 1.2, bush.z) }, { name: 'Beto', at: spot(coast.at.x, coast.at.z) }])
  await server.start()
  const host = `localhost:${server.port}`
  const [ana, beto] = await Promise.all([openChrome('Ana', host, 1), openChrome('Beto', host, 2)])
  await Promise.all([ana, beto].map((page) => page.goto(`http://${host}/?prueba=1`)))
  await Promise.all([submitEntry(ana, 'Ana'), submitEntry(beto, 'Beto')])
  await Promise.all([waitForGame(ana, 'Ana'), waitForGame(beto, 'Beto')])

  await lookAt(ana, bush.x, heightAt(world, bush.x, bush.z) + 0.4, bush.z)
  await select(ana, HATCHET)
  const cloth = countOf(await stateOf(ana), ItemId.Cloth)
  await use(ana)
  await Bun.sleep(200)
  await shot(ana, '40-arbusto')
  await eventually('el arbusto da tela', () => stateOf(ana), (s) => countOf(s, ItemId.Cloth) > cloth, 3000, (s) => countOf(s, ItemId.Cloth))

  await walkTo(beto, sea.x, sea.z, 1, 8000 + sea.distance * 500)
  const swim = await eventually('Beto entra al mar y nada', () => stateOf(beto), (s) => s.inWater, 2000, (s) => ({ y: s.y, metros: sea.distance }))
  await look(beto, Math.atan2(coast.at.x - sea.x, coast.at.z - sea.z), 0)
  await press(beto, Button.Forward, 1500)
  const after = await stateOf(beto)
  const moved = Math.hypot(after.x - swim.x, after.z - swim.z)
  check('avanza a paso de nado, sin hundirse', moved > 1.5 && moved < 4.5 && after.y > -1.6, { metros: moved, y: after.y })
  const { lastError } = await netOf(beto)
  check('nadando no hay correcciones', lastError < 0.05, lastError)
  await shot(beto, '41-nadar')
})

/**
 * La estación de tren y las pendientes: entrar por la escalera, abrir una caja adentro y salir sin trabarse ni saltar;
 * un cimiento no entra ni adentro ni al lado, y sí lejos del borde del lugar; correr cuesta arriba y abajo no pide correcciones. Con
 * `AMON_PARTIDA=<carpeta>` (una copia) y `AMON_PARTIDA_SEMILLA`, además abre, cierra y reabre una partida vieja de 4096 m.
 */
import { Database } from 'bun:sqlite'
import { cpSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { createInventory } from '@amon/shared/game'
import { ActionCode, Button, ItemId, PieceKind } from '@amon/shared/protocol'
import { createWorld, heightAt, sitesOf, waterLevelAt } from '../../mundo.ts'
import { TestServer, check, eventually, look, netOf, openChrome, openCrate, press, scenario, select, shot, stateOf, submitEntry, waitForGame } from './lib.ts'
import type { Amon } from './lib.ts'

/** La primera semilla desde la 7 en la que un camino llega a la estación: en algunas queda sola en una isla. */
function seedWithRoad(): number {
  for (let seed = 7; seed < 60; seed++) {
    const w = createWorld({ seed, size: 2048 })
    const at = sitesOf(w).find((s) => s.kind === 'RailStation')
    const { roads } = w.globals
    for (let i = 0; at && i < roads.length; i += 8) {
      if ((Math.hypot(roads[i]! - at.x, roads[i + 1]! - at.z) < at.radius) !== (Math.hypot(roads[i + 4]! - at.x, roads[i + 5]! - at.z) < at.radius)) return seed
    }
  }
  throw new Error('ninguna semilla tiene la estación con camino')
}
const SEED = seedWithRoad()
const world = createWorld({ seed: SEED, size: 2048 })
const server = new TestServer(SEED, 2048)
const old = new TestServer(Number(process.env['AMON_PARTIDA_SEMILLA'] ?? 1), 4096)
const station = sitesOf(world).find((s) => s.kind === 'RailStation')!

/** El mismo rumbo que `amon.sites`: por donde el primer camino cruza el borde, en pasos de 1/64 de vuelta. */
function headingOf(): number {
  const { roads } = world.globals
  for (let i = 0; i < roads.length; i += 8) {
    const [ax, az, bx, bz] = [roads[i]! - station.x, roads[i + 1]! - station.z, roads[i + 4]! - station.x, roads[i + 5]! - station.z]
    const [a, b] = [Math.hypot(ax, az), Math.hypot(bx, bz)]
    if ((a < station.radius) === (b < station.radius)) continue
    const t = (station.radius - a) / (b - a)
    const step = Math.PI / 32
    return Math.round(Math.atan2(-(ax + (bx - ax) * t), -(az + (bz - az) * t)) / step) * step
  }
  throw new Error('a la estación no llega ningún camino')
}
const yaw = headingOf()
/** De los metros del edificio (frente en −Z) al mundo. */
const spot = (x: number, z: number) => {
  const [wx, wz] = [station.x + x * Math.cos(yaw) + z * Math.sin(yaw), station.z + z * Math.cos(yaw) - x * Math.sin(yaw)]
  return { x: wx, y: heightAt(world, wx, wz) + 0.3, z: wz }
}

/** Camina derecho, sin saltar. Devuelve a cuánto quedó del lugar y cuántas veces no avanzó. */
const walk = (page: Page, to: { x: number; z: number }, ms = 9000) => page.evaluate(async ([tx, tz, limit]) => {
  const { __amon: amon } = window as unknown as Amon
  const until = performance.now() + limit!
  let stuck = 0
  for (;;) {
    const { x, z } = amon.player()!
    const distance = Math.hypot(tx! - x, tz! - z)
    if (distance < 0.35 || performance.now() > until) return { distance, stuck }
    amon.test.look(Math.atan2(x - tx!, z - tz!), 0)
    await amon.test.press(1, 90)
    const after = amon.player()!
    if (Math.hypot(after.x - x, after.z - z) < 0.03) stuck++
  }
}, [to.x, to.z, ms])

/** El claro más llano y seco justo afuera de lo que se reserva la estación (10 m desde el borde). */
function clearing(): { x: number; y: number; z: number } {
  let best = { x: 0, y: 0, z: 0, drop: Infinity }
  for (let k = 0; k < 64; k++) {
    const away = station.radius + 10 + 7
    const [x, z] = [station.x + Math.sin(k * Math.PI / 32) * away, station.z + Math.cos(k * Math.PI / 32) * away]
    let [low, high, dry] = [Infinity, -Infinity, true]
    for (let dx = -5; dx <= 5; dx += 2.5) {
      for (let dz = -5; dz <= 5; dz += 2.5) {
        const h = heightAt(world, x + dx, z + dz)
        low = Math.min(low, h)
        high = Math.max(high, h)
        if (waterLevelAt(world, x + dx, z + dz) !== null) dry = false
      }
    }
    if (dry && high - low < best.drop) best = { x, y: heightAt(world, x, z) + 0.3, z, drop: high - low }
  }
  if (best.drop === Infinity) throw new Error('la estación no tiene un claro seco alrededor')
  return best
}

/** Una ladera seca y larga, de las más empinadas que se caminan. */
function slope(): { x: number; z: number; yaw: number; grade: number } {
  let best = { x: 0, z: 0, yaw: 0, grade: 0 }
  for (let x = -700; x <= 700; x += 20) {
    for (let z = -700; z <= 700; z += 20) {
      for (let k = 0; k < 8; k++) {
        const way = k * Math.PI / 4
        let [low, last, dry] = [Infinity, heightAt(world, x, z), true]
        for (let d = 2; d <= 30 && dry; d += 2) {
          const [px, pz] = [x - Math.sin(way) * d, z - Math.cos(way) * d]
          const h = heightAt(world, px, pz)
          low = Math.min(low, (h - last) / 2)
          if ((h - last) / 2 > 0.65 || waterLevelAt(world, px, pz) !== null || h < 3) dry = false
          last = h
        }
        if (dry && low > best.grade) best = { x, z, yaw: way, grade: low }
      }
    }
  }
  return best
}

await scenario('sitio', [server, old], async () => {
  const kit = createInventory().slice()
  kit[0] = { item: ItemId.BuildingPlan, count: 1, extra: 0 }
  kit[1] = { item: ItemId.Wood, count: 600, extra: 0 }
  server.seedPlayers([{ name: 'Ana', at: spot(2.7, -15), inventory: kit }])
  await server.start()
  const host = `localhost:${server.port}`
  const ana = await openChrome('Ana', host, 1)
  const enter = async (): Promise<void> => {
    await ana.goto(`http://${host}/?prueba=1`)
    await submitEntry(ana, 'Ana')
    await waitForGame(ana, 'Ana')
  }
  await enter()

  const floor = heightAt(world, station.x, station.z)
  const inside: [number, number][] = [[2.7, -7.7], [3.7, -7.2], [3.7, -0.45], [7, -0.45], [9.9, -4]]
  for (const [x, z] of inside) {
    const got = await walk(ana, spot(x, z))
    check(`entra a la estación: llega a ${x}, ${z}`, got.distance < 0.35 && got.stuck < 4, got)
  }
  const there = await stateOf(ana)
  check('adentro pisa el andén, no la tierra', Math.abs(there.y - floor - 0.75) < 0.25, { alto: there.y - floor })
  await shot(ana, 'sitio-1-adentro')
  const crate = there.pieces.filter((p) => p.piece === PieceKind.ScrapCrate)
    .sort((a, b) => Math.hypot(a.pos.x - there.x, a.pos.z - there.z) - Math.hypot(b.pos.x - there.x, b.pos.z - there.z))[0]!
  await openCrate(ana, crate.id)
  await eventually('la caja de adentro se abre', () => stateOf(ana), (s) => s.container?.pieceId === crate.id, 4000)
  // El panel espera a que suba la tapa: un Tab antes lo abriría en vez de cerrarlo.
  await ana.waitForSelector('.container', { timeout: 4000 })
  await ana.keyboard.press('Tab')
  await Bun.sleep(400)
  await select(ana, 0)
  const codes: number[] = []
  for (let k = 0; k < 8; k++) {
    await look(ana, k * Math.PI / 4, -0.6)
    await Bun.sleep(200)
    codes.push((await stateOf(ana)).build?.code ?? -1)
  }
  check('adentro de la estación no entra un cimiento', codes.every((code) => code !== ActionCode.Ok), codes)
  for (const [x, z] of [...inside.slice(0, -1).reverse(), [2.7, -15] as [number, number]]) {
    const got = await walk(ana, spot(x, z))
    check(`sale de la estación: llega a ${x}, ${z}`, got.distance < 0.35 && got.stuck < 4, got)
  }
  check('entrar y salir no pide correcciones', (await netOf(ana)).corrections === 0, (await netOf(ana)).corrections)

  // Un lugar con tarjetas es de todos: no se construye en él ni a menos de 10 m de su borde.
  const around = async (): Promise<number[]> => {
    await select(ana, 0)
    const seen: number[] = []
    for (let k = 0; k < 16; k++) {
      await look(ana, k * Math.PI / 8, -0.6)
      await Bun.sleep(200)
      seen.push((await stateOf(ana)).build?.code ?? -1)
    }
    return seen
  }
  const beside = await around()
  check('al lado de la estación no se construye', beside.includes(ActionCode.NotAuthorized) && !beside.includes(ActionCode.Ok), beside)
  await look(ana, beside.indexOf(ActionCode.NotAuthorized) * Math.PI / 8, -0.6)
  await eventually('y dice por qué', () => ana.evaluate(() => document.body.innerText), (text) => text.includes('Este lugar es de todos: acá no se construye'), 3000)
  await shot(ana, 'sitio-3-de-todos')
  await server.stop('SIGTERM')
  server.moveSaved(1, clearing())
  await server.start()
  await enter()
  await Bun.sleep(800)
  const outside = await around()
  check('lejos del borde del lugar se construye', outside.includes(ActionCode.Ok), outside)
  await shot(ana, 'sitio-4-afuera')

  // Pendiente: subir y bajar corriendo, con saltos.
  const hill = slope()
  await server.stop('SIGTERM')
  server.moveSaved(1, { x: hill.x, y: heightAt(world, hill.x, hill.z) + 0.3, z: hill.z })
  await server.start()
  await enter()
  await Bun.sleep(800)
  const from = await stateOf(ana)
  await look(ana, hill.yaw, 0)
  await press(ana, Button.Forward | Button.Run, 3500)
  const up = await stateOf(ana)
  await look(ana, hill.yaw + Math.PI, 0)
  await press(ana, Button.Forward | Button.Run, 1500)
  await press(ana, Button.Forward | Button.Run | Button.Jump, 1500)
  await Bun.sleep(400)
  check('corre cuesta arriba', up.y - from.y > 2, { grado: hill.grade, sube: up.y - from.y, metros: Math.hypot(up.x - from.x, up.z - from.z) })
  check('en pendiente no hay correcciones', (await netOf(ana)).corrections === 0, await netOf(ana))
  await shot(ana, 'sitio-2-pendiente')

  const saved = process.env['AMON_PARTIDA']
  if (saved === undefined) { console.log('· sin AMON_PARTIDA: no se prueba una partida vieja'); return }
  const dir = join(old.dir, 'vieja')
  cpSync(saved, dir, { recursive: true })
  const oldHost = `localhost:${old.port}`
  const caro = await openChrome('Caro', oldHost, 77)
  const pieces = (): number => {
    const db = new Database(join(dir, 'world.sqlite'))
    try { return (db.query('SELECT count(*) AS n FROM pieces').get() as { n: number }).n } finally { db.close() }
  }
  const before = pieces()
  for (const round of ['abre', 'reabre']) {
    await old.start({ dir })
    await caro.goto(`http://${oldHost}/?prueba=1`)
    await submitEntry(caro, 'Caro')
    await waitForGame(caro, 'Caro')
    await Bun.sleep(1500)
    check(`${round} la partida vieja y se entra`, (await stateOf(caro)).hp > 0)
    check('la partida vieja cierra bien', await old.stop('SIGTERM') === 0)
    check('conserva todas sus piezas', pieces() >= before, { antes: before, ahora: pieces() })
  }
})

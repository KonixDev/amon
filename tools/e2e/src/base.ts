/**
 * Etapa 2, fase H (dos jugadores):
 * Ana arma base con armario y puerta con código; Beto no puede construir (vista previa roja) ni abrir,
 * escribe el código y pasa; Ana abre el armario y mejora una pared a piedra con el martillo; Beto la
 * tumba con una carga explosiva (550 contra 500 de vida). Además prueba caja de chatarra y reciclador reales.
 */
import { createInventory } from '@amon/shared/game'
import { ActionCode, Button, ClaimState, ItemId, PieceKind, PieceState, Tier } from '@amon/shared/protocol'
import { createWorld, heightAt, sitesOf } from '../../mundo.ts'
import {
  TestServer, check, countOf, eventually, look, lookAt, openChrome, press, scenario, select, shot, stateOf, submitEntry, use, waitForGame, walkTo,
} from './lib.ts'
import type { Amon } from './lib.ts'
import { findPlace } from './lugar.ts'

const SEED = 7
const SIZE = 2048
const [PLAN, HAMMER, CUPBOARD, LOCK, CHARGE, WOOD] = [0, 1, 2, 3, 4, 5]
const [STONE, METAL] = [6, 7]
const DOWN = -0.62

const world = createWorld({ seed: SEED, size: SIZE })
const server = new TestServer(SEED, SIZE)
const { x: px, z: pz, away } = findPlace(world)
const outward = Math.atan2(-away.x, -away.z)
const at = (forward: number, side = 0) => {
  const x = px + away.x * forward - away.z * side
  const z = pz + away.z * forward + away.x * side
  return { x, y: heightAt(world, x, z) + 0.3, z }
}

function makeKit(extra: readonly [number, ItemId, number][]) {
  const kit = createInventory().slice()
  for (const [slot, item, count] of extra) kit[slot] = { item, count, extra: 0 }
  return kit
}

const anaKit = makeKit([
  [PLAN, ItemId.BuildingPlan, 1],
  [HAMMER, ItemId.Hammer, 1],
  [CUPBOARD, ItemId.ToolCupboard, 1],
  [LOCK, ItemId.CodeLock, 1],
  [CHARGE, ItemId.MetalHatchet, 1],
  [WOOD, ItemId.Wood, 600],
  [STONE, ItemId.Stone, 200],
  [METAL, ItemId.Metal, 20],
])
const betoKit = makeKit([
  [PLAN, ItemId.BuildingPlan, 1],
  [HAMMER, ItemId.Hammer, 1],
  [CHARGE, ItemId.ExplosiveCharge, 2],
  [WOOD, ItemId.Wood, 300],
  [STONE, ItemId.Stone, 100],
])

await scenario('base', [server], async () => {
  server.seedPlayers([
    { name: 'Ana', at: { ...at(5, 0), yaw: outward }, inventory: anaKit },
    { name: 'Beto', at: { ...at(5, 3.2), yaw: outward }, inventory: betoKit },
  ])
  await server.start()
  const host = `localhost:${server.port}`
  const [ana, beto] = await Promise.all([
    openChrome('Ana', host, 1, { width: 1366, height: 768 }),
    openChrome('Beto', host, 2, { width: 1366, height: 768 }),
  ])
  for (const p of [ana, beto]) p.setDefaultTimeout(5000)
  await Promise.all([ana.goto(`http://${host}/?prueba=1`), beto.goto(`http://${host}/?prueba=1`)])
  await Promise.all([submitEntry(ana, 'Ana'), submitEntry(beto, 'Beto')])
  await Promise.all([waitForGame(ana, 'Ana'), waitForGame(beto, 'Beto')])

  // ——— 1. Ana construye cimiento, pared, marco y puerta ———
  await select(ana, PLAN)
  const buildPlanPiece = async (piece: PieceKind, yaw: number, pitch: number, label: string): Promise<number> => {
    await ana.evaluate((k) => { (window as unknown as Amon).__amon.test.piece(k) }, piece)
    await look(ana, yaw, pitch)
    await eventually(`vista previa ok (${label})`, () => stateOf(ana), (s) => s.build?.piece === piece && s.build.code === ActionCode.Ok, 3000, (s) => s.build)
    await Bun.sleep(350)
    await use(ana)
    const after = await eventually(`Ana pone ${label}`, () => stateOf(ana), (s) => s.pieces.some((p) => p.piece === piece), 3000)
    return after.pieces.find((p) => p.piece === piece)!.id
  }

  await buildPlanPiece(PieceKind.Foundation, outward, -0.45, 'cimiento')
  const wallId = await buildPlanPiece(PieceKind.Wall, outward, -0.25, 'pared')
  const frameId = await buildPlanPiece(PieceKind.DoorFrame, outward + 0.9, -0.58, 'marco')
  const frame = (await stateOf(ana)).pieces.find((p) => p.id === frameId)!
  await lookAt(ana, frame.pos.x, frame.pos.y + 1.1, frame.pos.z)
  const doorId = await buildPlanPiece(PieceKind.Door, (await stateOf(ana)).yaw, (await stateOf(ana)).pitch, 'puerta')

  // ——— 2. Ana pone armario y cerradura en la puerta ———
  await select(ana, CUPBOARD)
  await look(ana, outward - 1.2, DOWN)
  await eventually('vista previa armario', () => stateOf(ana), (s) => s.build?.piece === PieceKind.ToolCupboard && s.build.code === ActionCode.Ok, 3000, (s) => s.build)
  await Bun.sleep(350)
  await use(ana)
  const cupState = await eventually('Ana pone armario y entra a zona propia', () => stateOf(ana), (s) =>
    s.pieces.some((p) => p.piece === PieceKind.ToolCupboard) && s.claim.state === ClaimState.Own, 3000, (s) => s.claim)
  const cupboardId = cupState.pieces.find((p) => p.piece === PieceKind.ToolCupboard)!.id

  // Abre armario, guarda madera y saca captura (e2h-3-armario)
  await ana.bringToFront()
  await ana.evaluate((id) => { (window as unknown as Amon).__amon.test.open(id) }, cupboardId)
  await eventually('Ana abre el armario', () => stateOf(ana), (s) => s.container?.pieceId === cupboardId && s.panel === 'inventory', 3000)
  await ana.locator(`[data-slot="${WOOD}"]`).click({ modifiers: ['Shift'] })
  await eventually('armario recibe madera y marca mantenimiento > 0', () => stateOf(ana), (s) => s.claim.upkeepSec > 0, 3000, (s) => s.claim)
  await ana.locator('.cupboard-actions button', { hasText: 'Borrar a los demás' }).click()
  check('armario pide confirmación dentro del panel', await ana.locator('.cupboard-confirm').isVisible())
  await ana.locator('.cupboard-confirm button', { hasText: 'Cancelar' }).click()
  await shot(ana, 'e2h-3-armario')
  await ana.keyboard.press('Tab')

  /** Punto a `dist` metros frente a una cara de `p`, del lado más cercano a `(fromX, fromZ)`. */
  const faceSpot = (p: { pos: { x: number; z: number }; yaw: number }, fromX: number, fromZ: number, dist: number) => {
    const a = { x: p.pos.x - Math.sin(p.yaw) * dist, z: p.pos.z - Math.cos(p.yaw) * dist }
    const b = { x: p.pos.x + Math.sin(p.yaw) * dist, z: p.pos.z + Math.cos(p.yaw) * dist }
    return Math.hypot(a.x - fromX, a.z - fromZ) <= Math.hypot(b.x - fromX, b.z - fromZ) ? a : b
  }

  // Ana se para frente al centro de la hoja de la puerta, pone cerradura y fija código 4242
  const anaPos = await stateOf(ana)
  const doorFront = faceSpot(frame, anaPos.x, anaPos.z, 1.6)
  await walkTo(ana, doorFront.x, doorFront.z, 0.5, 6000)
  await select(ana, LOCK)
  await lookAt(ana, frame.pos.x, frame.pos.y + 1.1, frame.pos.z)
  await eventually('cerradura ofrecida en puerta', () => stateOf(ana), (s) => s.target?.id === doorId && s.target.tap === 'addLock', 3000, (s) => s.target)
  await ana.keyboard.press('KeyE')
  await eventually('pide código nuevo', () => stateOf(ana), (s) => s.panel === 'code', 3000)
  await ana.keyboard.type('4242')
  await ana.keyboard.press('Enter')
  await eventually('puerta queda trabada', () => stateOf(ana), (s) => ((s.pieces.find((p) => p.id === doorId)?.state ?? 0) & PieceState.Locked) !== 0, 3000)
  // Con la cerradura en la mano, la puerta que ya tiene cerradura ofrece abrir normal (no poner cerradura).
  await eventually('con cerradura ya puesta ofrece abrir normal', () => stateOf(ana), (s) => s.target?.id === doorId && s.target.tap === 'openDoor', 2000, (s) => s.target)

  // ——— 3. Beto está en zona ajena: vista previa roja y no puede abrir la puerta ———
  await eventually('Beto ve zona ajena', () => stateOf(beto), (s) => s.claim.state === ClaimState.Foreign, 3000, (s) => s.claim)
  await select(beto, PLAN)
  await beto.evaluate((k) => { (window as unknown as Amon).__amon.test.piece(k) }, PieceKind.Foundation)
  await look(beto, outward, -0.45)
  await eventually('vista previa roja con NotAuthorized en zona ajena', () => stateOf(beto), (s) => s.build?.code === ActionCode.NotAuthorized, 3000, (s) => s.build)
  await shot(beto, 'e2h-2-zona-ajena')

  // Beto intenta abrir puerta trabada → código malo (avisa y lastima) → código bueno → abre puerta
  await beto.bringToFront()
  const betoPos = await stateOf(beto)
  const betoDoor = faceSpot(frame, betoPos.x, betoPos.z, 1.7)
  await walkTo(beto, betoDoor.x, betoDoor.z, 0.6, 6000)
  await lookAt(beto, frame.pos.x, frame.pos.y + 1.1, frame.pos.z)
  const hpBeforeWrong = (await stateOf(beto)).hp
  await beto.evaluate((id) => { (window as unknown as Amon).__amon.test.toggle(id) }, doorId)
  await eventually('puerta trabada le pide código a Beto', () => stateOf(beto), (s) => s.panel === 'code', 3000)
  await beto.locator('.code input').fill('9999')
  await beto.locator('.code button[type=submit]').click()
  await eventually('código malo avisa', () => beto.locator('.notice').innerText(), (t) => t.includes('equivocado'), 3000, (t) => t)
  await eventually('código malo lastima 5 de vida', () => stateOf(beto), (s) => s.hp === hpBeforeWrong - 5, 3000, (s) => s.hp)
  await beto.evaluate((id) => { (window as unknown as Amon).__amon.test.toggle(id) }, doorId)
  await eventually('pide código de nuevo', () => stateOf(beto), (s) => s.panel === 'code', 3000)
  await beto.locator('.code input').fill('4242')
  await beto.locator('.code button[type=submit]').click()
  await eventually('código no queda en state()', () => stateOf(beto), (s) => s.panel === 'none' && !JSON.stringify(s).includes('4242'), 2000)
  await beto.evaluate((id) => { (window as unknown as Amon).__amon.test.toggle(id) }, doorId)
  await eventually('Beto abre la puerta con el código', () => stateOf(beto), (s) => ((s.pieces.find((p) => p.id === doorId)?.state ?? 0) & PieceState.Open) !== 0, 3000)

  // ——— 4. Ana abre el menú del martillo (falta metal) y mejora la pared a piedra ———
  const wall = (await stateOf(ana)).pieces.find((p) => p.id === wallId)!
  const anaWall = faceSpot(wall, (await stateOf(ana)).x, (await stateOf(ana)).z, 1.6)
  await walkTo(ana, anaWall.x, anaWall.z, 0.5, 6000)
  await select(ana, HAMMER)
  await lookAt(ana, wall.pos.x, wall.pos.y + 1.4, wall.pos.z)
  await Bun.sleep(250)
  await ana.keyboard.press('KeyQ')
  await eventually('menú del martillo abierto', () => stateOf(ana), (s) => s.panel === 'hammer', 3000)
  check('menú del martillo muestra lo que falta en rojo', await ana.locator('.hammer-menu .lacks').count() > 0)
  await Bun.sleep(150)
  await shot(ana, 'e2h-1-martillo')
  await ana.locator('.hammer-menu button', { hasText: 'Mejorar a piedra' }).click()
  await eventually('pared mejorada a piedra (500 de vida)', () => stateOf(ana), (s) => {
    const p = s.pieces.find((x) => x.id === wallId)
    return p?.tier === Tier.Stone && p.hp === 500
  }, 3000)
  await ana.keyboard.press('Escape')

  // Daña la pared recién mejorada y prueba «Reparar» con el menú del martillo abierto: se lee el aviso del servidor.
  await select(ana, CHARGE)
  await lookAt(ana, wall.pos.x, wall.pos.y + 1.4, wall.pos.z)
  await Bun.sleep(450)
  await use(ana)
  await eventually('el hacha daña la pared de piedra', () => stateOf(ana), (s) => {
    const p = s.pieces.find((x) => x.id === wallId)
    return p !== undefined && p.hp < 500
  }, 3000)
  await select(ana, HAMMER)
  await lookAt(ana, wall.pos.x, wall.pos.y + 1.4, wall.pos.z)
  await Bun.sleep(250)
  await ana.keyboard.press('KeyQ')
  await eventually('menú del martillo reabierto para reparar', () => stateOf(ana), (s) => s.panel === 'hammer', 3000)
  await ana.locator('.hammer-menu button', { hasText: 'Reparar' }).click()
  await eventually('aviso visible con el menú del martillo abierto', () => ana.locator('.panel-notice').innerText(), (t) =>
    t.includes('La dañaron hace poco'), 3000, (t) => t)
  check('el menú del martillo sigue abierto junto al aviso', await ana.locator('.hammer-menu').isVisible())
  await shot(ana, 'e2h-5-martillo-aviso')
  await ana.keyboard.press('Escape')

  // ——— 5. Beto pega una carga explosiva en la pared de piedra y la tumba (550 vs 500) ———
  await eventually('Beto ve la pared en piedra', () => stateOf(beto), (s) => s.pieces.find((p) => p.id === wallId)?.tier === Tier.Stone, 3000)
  const betoWall = faceSpot(wall, (await stateOf(beto)).x, (await stateOf(beto)).z, 2.2)
  await walkTo(beto, betoWall.x, betoWall.z, 0.7, 6000)
  await select(beto, CHARGE)
  await lookAt(beto, wall.pos.x, wall.pos.y + 1.4, wall.pos.z)
  await eventually('vista previa de carga pegada en la pared', () => stateOf(beto), (s) =>
    s.build?.piece === PieceKind.ExplosiveCharge && s.build.code === ActionCode.Ok, 3000, (s) => s.build)
  await Bun.sleep(350)
  await use(beto)
  await eventually('carga explosiva puesta', () => stateOf(beto), (s) => s.pieces.some((p) => p.piece === PieceKind.ExplosiveCharge), 3000)
  await press(beto, Button.Back, 900)
  await lookAt(beto, wall.pos.x, wall.pos.y + 1.4, wall.pos.z)
  // Esperar cerca de los 10 s y capturar justo al explotar (mecha de 10 s).
  await Bun.sleep(8800)
  const blasted = await eventually('la carga tumba la pared de piedra (550 vs 500)', () => stateOf(beto), (s) =>
    !s.pieces.some((p) => p.id === wallId), 3000)
  await shot(beto, 'e2h-4-explosion')
  check('la carga desapareció tras detonar', !blasted.pieces.some((p) => p.piece === PieceKind.ExplosiveCharge))

  await Promise.all([ana.context().close(), beto.context().close()])

  // ——— 6. Verificación pendiente de PR #24: caja de chatarra y reciclador reales ———
  const site = sitesOf(world).find((s) => s.kind === 'MeatPlant' || s.kind === 'Quarry' || s.kind === 'RadarBase')
  if (site) {
    await server.stop('SIGTERM')
    server.moveSaved(1, { x: site.x + 2, y: heightAt(world, site.x + 2, site.z + 2) + 0.3, z: site.z + 2 })
    await server.start()
    const realHost = `localhost:${server.port}`
    const checker = await openChrome('AnaSitio', realHost, 1, { width: 1366, height: 768 })
    checker.setDefaultTimeout(5000)
    await checker.goto(`http://${realHost}/?prueba=1`)
    await submitEntry(checker, 'Ana')
    await waitForGame(checker, 'AnaSitio')
    const found = await eventually('ve reciclador y caja de chatarra reales', () => stateOf(checker), (s) =>
      s.pieces.some((p) => p.piece === PieceKind.Recycler) && s.pieces.some((p) => p.piece === PieceKind.ScrapCrate), 5000)
    const crate = found.pieces.find((p) => p.piece === PieceKind.ScrapCrate)!
    const recycler = found.pieces.find((p) => p.piece === PieceKind.Recycler)!
    const moveChecker = async (pos: { x: number; y: number; z: number }): Promise<void> => {
      await server.stop('SIGTERM')
      server.moveSaved(1, pos)
      await server.start()
      // En POSIX SIGTERM manda Reject y vuelve a la entrada; en Windows corta el proceso y reconecta solo.
      const onEntry = await checker.locator('.entry').isVisible()
        || await checker.waitForSelector('.entry', { timeout: 1500 }).then(() => true, () => false)
      if (onEntry) await submitEntry(checker, 'Ana')
      await waitForGame(checker, 'AnaSitio')
    }
    // La caja está contra una pared o un mueble del edificio, según cómo quedó girado el sitio: se prueba de cada lado.
    for (let side = 0; side < 4; side++) {
      const turn = crate.yaw + side * Math.PI / 2
      await moveChecker({ x: crate.pos.x - Math.sin(turn) * 1.3, y: crate.pos.y + 0.3, z: crate.pos.z - Math.cos(turn) * 1.3 })
      await checker.evaluate((id) => { (window as unknown as Amon).__amon.test.open(id) }, crate.id)
      const opened = async (): Promise<boolean> => (await stateOf(checker)).container?.pieceId === crate.id
      for (let wait = 0; wait < 15 && !await opened(); wait++) await Bun.sleep(100)
      if (await opened()) break
    }
    const crateOpen = await eventually('abre caja de chatarra real', () => stateOf(checker), (s) => s.container?.pieceId === crate.id, 4000)
    const scrapIdx = crateOpen.container?.slots.findIndex((sl) => sl.item === ItemId.Scrap) ?? -1
    if (scrapIdx >= 0) {
      const beforeScrap = countOf(crateOpen, ItemId.Scrap)
      await checker.locator(`[data-box="${scrapIdx}"]`).click({ modifiers: ['Shift'] })
      await eventually('saca chatarra de la caja', () => stateOf(checker), (s) => countOf(s, ItemId.Scrap) > beforeScrap, 3000)
    }
    await checker.keyboard.press('Tab')

    // Reciclador real
    await moveChecker({ x: recycler.pos.x + 1.5, y: recycler.pos.y + 0.3, z: recycler.pos.z })
    await checker.evaluate((id) => { (window as unknown as Amon).__amon.test.open(id) }, recycler.id)
    await eventually('abre reciclador real', () => stateOf(checker), (s) => s.container?.pieceId === recycler.id, 4000)
    check('reciclador muestra entrada y salida', (await checker.locator('.container h3').allTextContents()).join(',').includes('Entrada'))
    await checker.keyboard.press('Tab')
  }
})

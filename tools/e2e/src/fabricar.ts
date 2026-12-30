/**
 * Colocar, abrir y llenar una caja, prender un horno, aprender y fabricar, levantar un farol, poner cerradura y bolsa de dormir.
 */
import type { Page } from 'playwright'
import { createInventory } from '@amon/shared/game'
import { ActionCode, ItemId, PieceKind, PieceState } from '@amon/shared/protocol'
import { createWorld, heightAt } from '../../mundo.ts'
import { TestServer, check, countOf, eventually, look, openChrome, scenario, select, shot, stateOf, submitEntry, use, waitForGame } from './lib.ts'
import type { State } from './lib.ts'
import { findPlace } from './lugar.ts'

const SEED = 7
const SIZE = 2048
const [BOX, FURNACE, BENCH, BED, LANTERN, LOCK] = [0, 1, 2, 3, 4, 5]
const [WOOD, STONE, ORE, METAL, SCRAP, CLOTH] = [6, 7, 8, 9, 10, 11]
/** Mira al piso a unos 2,3 m. */
const DOWN = -0.62

const world = createWorld({ seed: SEED, size: SIZE })
const server = new TestServer(SEED, SIZE)
const { x: px, z: pz, away } = findPlace(world)
const spot = { x: px + away.x * 5, z: pz + away.z * 5 }
const outward = Math.atan2(-away.x, -away.z)

const BLOOD = Boolean(process.env['AMON_CLIENT'])
const COAT_SLOT = 13
const COAT_ITEM = 68 as ItemId
const kit = createInventory().slice()
for (const [slot, item, count] of [
  [BOX, ItemId.SmallBox, 1], [FURNACE, ItemId.Furnace, 1], [BENCH, ItemId.Workbench1, 1], [BED, ItemId.SleepingBag, 1], [LANTERN, ItemId.Lantern, 2],
  [LOCK, ItemId.CodeLock, 1], [WOOD, ItemId.Wood, 340], [STONE, ItemId.Stone, 30], [ORE, ItemId.MetalOre, 80], [METAL, ItemId.Metal, 95],
  [SCRAP, ItemId.Scrap, 120], [CLOTH, ItemId.Cloth, 8],
] as const) kit[slot] = { item, count, extra: 0 }
if (BLOOD) kit[COAT_SLOT] = { item: COAT_ITEM, count: 1, extra: 0 }

const own = (slot: number): string => `[data-slot="${slot}"]`
const box = (slot: number): string => `[data-box="${slot}"]`
const wornOf = (state: State): readonly number[] => (state as State & { worn?: number[] }).worn ?? []

async function centerOf(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const at = await page.locator(selector).boundingBox()
  if (!at) throw new Error(`no se ve ${selector}`)
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 }
}

async function drag(page: Page, from: string, to: string | { x: number; y: number }, button: 'left' | 'right' = 'left'): Promise<void> {
  const start = await centerOf(page, from)
  const end = typeof to === 'string' ? await centerOf(page, to) : to
  await page.mouse.move(start.x, start.y)
  await page.mouse.down({ button })
  await page.mouse.move(end.x, end.y, { steps: 5 })
  await page.mouse.up({ button })
}

/** Pone lo de esa casilla mirando hacia ahí y devuelve el id de la pieza. */
async function put(page: Page, slot: number, piece: PieceKind, yaw: number, preview?: string): Promise<number> {
  await look(page, yaw, DOWN)
  await select(page, slot)
  await eventually(`vista previa de la pieza ${piece}`, () => stateOf(page), (s) => s.build?.piece === piece && s.build.code === ActionCode.Ok, 2000, (s) => s.build)
  if (preview !== undefined) await shot(page, preview)
  await use(page)
  const state = await eventually(`la pieza ${piece} quedó puesta`, () => stateOf(page), (s) => s.pieces.some((p) => p.piece === piece), 2000)
  const id = state.pieces.find((p) => p.piece === piece)?.id ?? 0
  await eventually('se la está mirando', () => stateOf(page), (s) => s.target?.id === id, 2000, (s) => s.target)
  return id
}

const has = (slots: State['inventory'] | undefined, item: ItemId, count: number): boolean => slots?.some((s) => s.item === item && s.count === count) ?? false

/** Entra entero en la pantalla y no hace desplazar la página. */
async function fits(page: Page, name: string): Promise<void> {
  const bad = await page.evaluate(() => {
    const out = [...document.querySelectorAll('.workspace > section')].map((e) => e.getBoundingClientRect())
      .filter((r) => r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
    const { scrollWidth, scrollHeight } = document.documentElement
    return { out: out.length, scroll: scrollWidth > innerWidth || scrollHeight > innerHeight }
  })
  check(`${name}: entra en la pantalla`, bad.out === 0 && !bad.scroll, bad)
}

await scenario('fabricar', [server], async () => {
  server.seedPlayers([{ name: 'Ana', at: { ...spot, y: heightAt(world, spot.x, spot.z) + 0.3, yaw: outward }, inventory: kit }])
  await server.start()
  const host = `localhost:${server.port}`
  const page = await openChrome('Ana', host, 1, { width: 1366, height: 768 })
  page.setDefaultTimeout(4000)
  await page.goto(`http://${host}/?prueba=1`)
  await submitEntry(page, 'Ana')
  await waitForGame(page, 'Ana')

  // ——— Caja ———
  const boxId = await put(page, BOX, PieceKind.SmallBox, outward, 'fabricar-1-vista-previa')
  await eventually('mirando la caja dice «Abrir»', () => page.locator('.use').first().innerText(), (text) => text.includes('Abrir'), 2000, (t) => t)
  await page.keyboard.press('KeyE')
  await eventually('E abre la caja', () => stateOf(page), (s) => s.container?.pieceId === boxId && s.panel === 'inventory', 2000)
  await drag(page, own(WOOD), box(0), 'right')
  await eventually('clic derecho pone la mitad', () => stateOf(page), (s) => has(s.container?.slots, ItemId.Wood, 170), 2000)
  await page.locator(own(STONE)).click({ modifiers: ['Shift'] })
  await eventually('Shift+clic manda al otro lado', () => stateOf(page), (s) => has(s.container?.slots, ItemId.Stone, 30) && countOf(s, ItemId.Stone) === 0, 2000)
  // Un clic izquierdo sin arrastrar no mueve nada ni se queja: si se mandara, el servidor contestaría «Eso no se puede».
  const before = JSON.stringify((await stateOf(page)).container?.slots)
  if (BLOOD) {
    await page.locator(box(0)).click({ button: 'left' })
    await Bun.sleep(400)
    const complaint = await page.locator('.panel-notice').innerText()
    check('clic izquierdo en la caja: ni aviso ni cambios', complaint === '' && JSON.stringify((await stateOf(page)).container?.slots) === before, complaint)
    await page.locator(box(1)).click({ button: 'right' })
    const afterTake = await eventually('clic derecho en la caja mueve al inventario', () => stateOf(page), (s) => countOf(s, ItemId.Stone) === 30 && !has(s.container?.slots, ItemId.Stone, 30), 2000)
    const stoneSlot = afterTake.inventory.findIndex((sl) => sl.item === ItemId.Stone)
    await Bun.sleep(220)
    await page.locator(own(stoneSlot)).click({ button: 'right' })
    const afterStore = await eventually('clic derecho en inventario guarda en la caja', () => stateOf(page), (s) => countOf(s, ItemId.Stone) === 0 && has(s.container?.slots, ItemId.Stone, 30), 2000)
    const boxStone = afterStore.container?.slots.findIndex((sl) => sl.item === ItemId.Stone) ?? 1
    await Bun.sleep(220)
    const first = await centerOf(page, box(0))
    const second = await centerOf(page, box(boxStone))
    await page.mouse.move(first.x, first.y)
    await page.keyboard.down('KeyH')
    await Bun.sleep(220)
    await page.mouse.move(second.x, second.y, { steps: 3 })
    await Bun.sleep(260)
    await page.keyboard.up('KeyH')
    await eventually('barrido con H mueve todo de la caja al inventario', () => stateOf(page), (s) =>
      countOf(s, ItemId.Wood) === 340 && countOf(s, ItemId.Stone) === 30 && (s.container?.slots.every((sl) => sl.item === 0) ?? false), 2000)
    await drag(page, own(WOOD), box(0), 'right')
    await eventually('arrastrar derecho sigue poniendo la mitad', () => stateOf(page), (s) => has(s.container?.slots, ItemId.Wood, 170), 2000)
  } else {
    let complaint = ''
    for (const button of ['left', 'right'] as const) {
      await page.locator(box(0)).click({ button })
      await Bun.sleep(400)
      complaint += await page.locator('.panel-notice').innerText()
    }
    check('clic simple y derecho en la caja: ni aviso ni cambios', complaint === '' && JSON.stringify((await stateOf(page)).container?.slots) === before, complaint)
  }
  await drag(page, box(0), own(12))
  await eventually('de la caja al inventario', () => stateOf(page), (s) => s.inventory[12]?.item === ItemId.Wood, 2000)
  // En Blood lo que se fabrica es otra página: el hueco es el que hay al lado de la mochila.
  const [left, right] = await Promise.all([page.locator('.crafting, .equipment').first().boundingBox(), page.locator('.inventory').boundingBox()])
  if (!left || !right) throw new Error('no se ve el panel')
  await drag(page, own(CLOTH), { x: (left.x + left.width + right.x) / 2, y: right.y + 80 })
  await Bun.sleep(400)
  check('soltar entre dos columnas no tira nada', countOf(await stateOf(page), ItemId.Cloth) === 8)
  await drag(page, own(CLOTH), { x: 1330, y: 740 })
  await eventually('soltar afuera tira', () => stateOf(page), (s) => countOf(s, ItemId.Cloth) === 0, 2000)
  await fits(page, '1366×768 con la caja')
  await shot(page, 'fabricar-2-caja')
  if (BLOOD) {
    await page.setViewportSize({ width: 900, height: 700 })
    await Bun.sleep(300)
    await fits(page, '900×700 con la caja')
    await page.setViewportSize({ width: 1366, height: 768 })
  }
  await page.keyboard.press('Tab')
  await eventually('Tab cierra todo', () => stateOf(page), (s) => s.container === null && s.panel === 'none', 2000)
  if (BLOOD) {
    await page.keyboard.press('Tab')
    await eventually('Tab abre inventario solo', () => stateOf(page), (s) => s.container === null && s.panel === 'inventory', 2000)
    await Bun.sleep(220)
    await page.locator(own(COAT_SLOT)).click({ button: 'right' })
    await eventually('clic derecho equipa ropa desde el inventario', () => stateOf(page), (s) => wornOf(s).includes(COAT_ITEM), 2000)
    await Bun.sleep(220)
    await page.locator('[data-wear="1"]').click({ button: 'right' })
    await eventually('clic derecho desequipa ropa al inventario', () => stateOf(page), (s) => !wornOf(s).includes(COAT_ITEM) && countOf(s, COAT_ITEM) === 1, 2000)
    await page.keyboard.press('Tab')
    await eventually('Tab cierra inventario', () => stateOf(page), (s) => s.panel === 'none', 2000)
  }

  // ——— Horno ———
  const furnace = await put(page, FURNACE, PieceKind.Furnace, outward + 1.3)
  await page.keyboard.press('KeyE')
  await eventually('E abre el horno', () => stateOf(page), (s) => s.container?.pieceId === furnace, 2000)
  check('sin madera no se puede prender y dice por qué', await page.locator('.power button').isDisabled() && (await page.locator('.power span').innerText()).includes('madera'))
  await page.locator(own(ORE)).click({ modifiers: ['Shift'] })
  await page.locator(own(WOOD)).click({ modifiers: ['Shift'] })
  await page.locator('.power button:enabled').click({ timeout: 3000 })
  await eventually('prendido, funde', () => stateOf(page), (s) => s.container?.on === true && s.container.slots.some((slot) => slot.item === ItemId.Metal), 6000)
  await fits(page, '1366×768 con el horno')
  await shot(page, 'fabricar-3-horno')
  await page.setViewportSize({ width: 2560, height: 1440 })
  await Bun.sleep(500)
  await fits(page, '2560×1440 con el horno')
  await shot(page, 'fabricar-3-horno-2560')
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.keyboard.press('Tab')

  // ——— Fabricar ———
  await put(page, BENCH, PieceKind.Workbench1, outward - 1.5)
  await page.keyboard.press('KeyE')
  await eventually('la E en la mesa abre el panel y ve la mesa', () => stateOf(page), (s) => s.panel === 'inventory' && s.workbench === 1, 2000)
  const recipe = (name: string) => page.locator('.recipes li button', { hasText: name }).first()
  await recipe('Cerradura').click()
  await page.locator('.make .main').click()
  await eventually('aprende al lado de la mesa', () => stateOf(page), (s) => s.learned.includes(ItemId.CodeLock) && countOf(s, ItemId.Scrap) === 100, 2000)
  await page.locator('.make .main').click()
  await page.fill('.crafting input', 'flecha')
  check('la búsqueda deja una sola', await page.locator('.recipes li button').count() === 1)
  await page.fill('.crafting input', '')
  await recipe('Farol').click()
  await eventually('la cerradura está en la cola', () => stateOf(page), (s) => s.queue[0]?.item === ItemId.CodeLock, 2000)
  await recipe('Hacha de metal').click()
  await Bun.sleep(300)
  await fits(page, '1366×768 fabricando')
  await shot(page, 'fabricar-4-falta')
  await page.setViewportSize({ width: 2560, height: 1440 })
  await Bun.sleep(500)
  await fits(page, '2560×1440 fabricando')
  await shot(page, 'fabricar-4-falta-2560')
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.locator('.queue li button').click()
  await eventually('cancelar devuelve el metal', () => stateOf(page), (s) => s.queue.length === 0 && countOf(s, ItemId.Metal) === 95, 2000)
  await page.keyboard.press('Tab')

  // ——— Farol: se prende con un toque y se levanta manteniendo ———
  await put(page, LANTERN, PieceKind.Lantern, outward - 0.7)
  await eventually('el farol dice «Prender»', () => stateOf(page), (s) => s.target?.tap === 'turnOn', 2000, (s) => s.target)
  await page.keyboard.press('KeyE')
  await eventually('un toque lo prende', () => stateOf(page), (s) => s.target?.tap === 'turnOff', 2000)
  await page.keyboard.down('KeyE')
  await Bun.sleep(400)
  await shot(page, 'fabricar-5-levantar')
  await eventually('manteniendo la E se levanta', () => stateOf(page), (s) => !s.pieces.some((p) => p.piece === PieceKind.Lantern) && countOf(s, ItemId.Lantern) === 2, 2000)
  await page.keyboard.up('KeyE')

  // ——— Cerradura contra el servidor real ———
  await look(page, outward, DOWN)
  await select(page, LOCK)
  await eventually('con la cerradura en la mano, la E la pone', () => stateOf(page), (s) => s.target?.tap === 'addLock', 2000, (s) => s.target)
  await page.keyboard.press('KeyE')
  await eventually('pide un código nuevo', () => stateOf(page), (s) => s.panel === 'code', 2000)
  await page.locator('.code input').fill('1234')
  await shot(page, 'fabricar-7-codigo')
  await page.locator('.code button[type=submit]').click()
  await eventually('se cierra y la caja queda trabada', () => stateOf(page), (s) =>
    s.panel === 'none' && ((s.pieces.find((p) => p.id === boxId)?.state ?? 0) & PieceState.Locked) !== 0, 2000)
  await page.keyboard.press('KeyE')
  await eventually('quien puso el código abre directo', () => stateOf(page), (s) => s.container?.pieceId === boxId, 2000)
  await page.keyboard.press('Tab')

  // ——— Bolsa de dormir ———
  const bed = await put(page, BED, PieceKind.SleepingBag, outward + 2.6)
  await eventually('la bolsa está en la lista', () => stateOf(page), (s) => s.beds.some((b) => b.pieceId === bed), 2000)
})

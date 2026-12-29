/**
 * Demo real en navegador del panel visual de administrador (C-1466 Fase 2):
 * dos Chrome contra servidor Blood real — Ana (admin) y Beto (jugador normal).
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/admin.ts <carpeta> [ancho]x[alto]
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createWorld, heightAt, sitesOf } = await import('../../mundo/index.ts')
const { TestServer, browserErrors, check, eventually, openChrome, scenario } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-c1466/admin')
const [width = 1440, height = 900] = (process.argv[3] ?? '1440x900').split('x').map(Number)
mkdirSync(folder, { recursive: true })

const SEED = 7
const SIZE = 2048
const Item = {
  Bandage: 8,
  Wood: 9,
  Stone: 10,
  Ammo762: 27,
  Medkit: 29,
  AssaultRifle: 52,
  MetalVest: 69,
} as const

interface View {
  panel: string
  crafting: boolean
  inventory: { item: number; count: number; extra: number }[]
  chat: { from: string; text: string }[]
}

const viewOf = (page: Page): Promise<View> =>
  page.evaluate(() => (window as unknown as { __amon: { test: { state: () => unknown } } }).__amon.test.state() as View)
const have = (v: View, item: number): number => v.inventory.reduce((sum, s) => sum + (s.item === item ? s.count : 0), 0)
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`), type: 'png' })
const feedbackText = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('.admin-feedback')?.textContent?.trim() ?? '')

const server = new TestServer(SEED, SIZE)
await scenario('admin', [server], async () => {
  const world = createWorld({ seed: SEED, size: SIZE })
  const places = sitesOf(world)
  const flat = (x: number, z: number): boolean =>
    places.every((s) => Math.hypot(s.x - x, s.z - z) > s.radius + 25) &&
    heightAt(world, x, z) > 4 &&
    [[4, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dz]) => Math.abs(heightAt(world, x + dx!, z + dz!) - heightAt(world, x, z)) < 0.25)

  let spot = { x: 0, z: 0 }
  for (let r = 0; r < 900 && !flat(spot.x, spot.z); r += 3) spot = { x: Math.cos(r) * r, z: Math.sin(r) * r }
  const y = heightAt(world, spot.x, spot.z) + 0.2
  const emptyInventory = () => Array.from({ length: 30 }, () => ({ item: 0, count: 0, extra: 0 }))

  const anaIdentity = createHash('sha256').update(new Uint8Array(32).fill(1)).digest('hex')
  writeFileSync(join(server.dir, 'server.json'), JSON.stringify({ seed: SEED, size: SIZE, admins: [anaIdentity] }, null, 2))

  server.seedPlayers([
    { name: 'Ana', at: { x: spot.x, y, z: spot.z, yaw: 0.4 }, inventory: emptyInventory() },
    { name: 'Beto', at: { x: spot.x + 3, y: heightAt(world, spot.x + 3, spot.z) + 0.2, z: spot.z, yaw: 0.4 }, inventory: emptyInventory() },
  ])
  await server.start()

  const ana = await openChrome('Ana', `localhost:${server.port}`, 1, { width, height })
  const beto = await openChrome('Beto', `localhost:${server.port}`, 2, { width, height })

  await Promise.all([
    ana.goto(`http://localhost:${server.port}/?prueba=1`),
    beto.goto(`http://localhost:${server.port}/?prueba=1`),
  ])
  await Promise.all([ana.waitForSelector('.entry'), beto.waitForSelector('.entry')])
  await ana.fill('input[name=name]', 'Ana')
  await beto.fill('input[name=name]', 'Beto')
  await Promise.all([ana.click('button[type=submit]'), beto.click('button[type=submit]')])
  await Promise.all([
    ana.waitForSelector('.belt', { timeout: 60_000 }),
    beto.waitForSelector('.belt', { timeout: 60_000 }),
  ])
  await ana.waitForTimeout(1200)

  // 1. No-admin (Beto): sin pestaña Admin, F2 no abre, chat con / sin hint.
  await beto.keyboard.press('Tab')
  await eventually('Beto abre inventario', () => viewOf(beto), (v) => v.panel === 'inventory', 3000)
  check('no-admin: sin pestaña Admin en topbar', await beto.locator('.topbar button', { hasText: 'Admin' }).count() === 0)
  await beto.keyboard.press('Tab')
  await eventually('Beto cierra inventario', () => viewOf(beto), (v) => v.panel === 'none', 3000)
  await beto.keyboard.press('F2')
  await beto.waitForTimeout(250)
  check('no-admin: F2 no abre el panel admin', await beto.locator('.admin').count() === 0 && (await viewOf(beto)).panel === 'none')
  await beto.keyboard.press('KeyT')
  await beto.waitForSelector('.chat.open input')
  await beto.fill('.chat.open input', '/give')
  await beto.waitForTimeout(150)
  check('no-admin: chat con / no muestra hint', await beto.locator('.chat-admin-hint').count() === 0)
  await beto.keyboard.press('Escape')
  await eventually('Beto cierra chat', () => viewOf(beto), (v) => v.panel === 'none', 3000)

  // 2. Admin (Ana): hint en chat con /, F2 abre .admin y pestaña Admin pressed.
  await ana.keyboard.press('KeyT')
  await ana.waitForSelector('.chat.open input')
  await ana.fill('.chat.open input', '/fly')
  await eventually('admin: hint aparece en chat con /', () => ana.locator('.chat-admin-hint').count(), (n) => n === 1, 2000)
  check('admin: hint menciona tecla F2', (await ana.locator('.chat-admin-hint').textContent() ?? '').includes('F2'))
  await ana.keyboard.press('Escape')
  await eventually('Ana cierra chat', () => viewOf(ana), (v) => v.panel === 'none', 3000)

  await ana.keyboard.press('F2')
  await eventually('admin: F2 abre panel .admin', () => viewOf(ana), (v) => v.panel === 'admin', 3000)
  await ana.waitForSelector('.admin')
  check('admin: pestaña Admin marcada en topbar', await ana.locator('.topbar button', { hasText: 'Admin' }).getAttribute('aria-pressed') === 'true')
  check('admin: 6 kits en 1 clic', await ana.locator('.admin-kit').count() === 6)
  check('admin: catálogo de 71 objetos', await ana.locator('.admin-item').count() === 71)
  await ana.waitForTimeout(200)
  await shot(ana, '01-objetos-kits')

  // 3. Filtro Armas (10) y búsqueda "fusil" -> Fusil de asalto + munición.
  await ana.locator('.admin-filters button', { hasText: 'Armas' }).click()
  await eventually('filtro Armas muestra 10 objetos', () => ana.locator('.admin-item').count(), (n) => n === 10, 2000)
  await ana.locator('.admin-filters button', { hasText: 'Todo' }).click()
  await ana.fill('.admin-search', 'fusil')
  await eventually('búsqueda fusil encuentra Fusil de asalto', () => ana.locator('.admin-item', { hasText: 'Fusil de asalto' }).count(), (n) => n === 1, 2000)
  await ana.locator('.admin-item', { hasText: 'Fusil de asalto' }).click()
  await ana.waitForTimeout(150)
  await shot(ana, '02-filtro-busqueda')
  await ana.locator('.admin-picked-actions button', { hasText: 'Dar + munición' }).click()
  await eventually(
    'Dar + munición entrega AssaultRifle (52) y Ammo762 (27) × 120',
    () => viewOf(ana),
    (v) => have(v, Item.AssaultRifle) === 1 && have(v, Item.Ammo762) === 120,
    4000,
    (v) => ({ rifle: have(v, Item.AssaultRifle), ammo: have(v, Item.Ammo762) }),
  )

  // 4. Kit Combate completo.
  await ana.locator('.admin-kit', { hasText: 'Combate completo' }).click()
  await eventually(
    'kit Combate entrega arma, munición, chaleco, botiquín y vendas',
    () => viewOf(ana),
    (v) =>
      have(v, Item.AssaultRifle) === 2 &&
      have(v, Item.Ammo762) === 240 &&
      have(v, Item.MetalVest) === 1 &&
      have(v, Item.Medkit) === 1 &&
      have(v, Item.Bandage) === 3,
    4000,
    (v) => ({
      rifle: have(v, Item.AssaultRifle),
      ammo: have(v, Item.Ammo762),
      vest: have(v, Item.MetalVest),
      medkit: have(v, Item.Medkit),
      bandage: have(v, Item.Bandage),
    }),
  )

  // 5. Destinatario Yo / Beto / Todos: Wood ×10 a Yo, Stone ×10 a Beto, Bandage ×3 a Todos.
  await ana.locator('.admin-target-list button', { hasText: 'Yo' }).click()
  await ana.fill('.admin-search', 'Wood')
  await ana.locator('.admin-item', { hasText: 'Madera' }).click()
  await ana.locator('.admin-qty button', { hasText: '×10' }).first().click()
  await ana.locator('.admin-picked-actions button.main').click()
  await eventually('Wood ×10 entregado a Yo', () => viewOf(ana), (v) => have(v, Item.Wood) === 10, 4000, (v) => have(v, Item.Wood))

  await ana.locator('.admin-target-list button', { hasText: 'Beto' }).click()
  await ana.fill('.admin-search', 'Stone')
  await ana.locator('.admin-item').filter({ hasText: /^Piedra$/ }).click()
  await ana.locator('.admin-picked-actions button.main').click()
  await eventually('Stone ×10 entregado a Beto', () => viewOf(beto), (v) => have(v, Item.Stone) === 10, 4000, (v) => have(v, Item.Stone))

  const anaBandagesBefore = have(await viewOf(ana), Item.Bandage)
  const betoBandagesBefore = have(await viewOf(beto), Item.Bandage)
  await ana.locator('.admin-target-list button', { hasText: 'Todos' }).click()
  await ana.fill('.admin-search', 'Bandage')
  await ana.locator('.admin-item', { hasText: 'Venda' }).click()
  await ana.locator('.admin-qty button').filter({ hasText: /^×1$/ }).click()
  for (let i = 0; i < 3; i++) {
    await ana.locator('.admin-picked-actions button.main').click()
    await ana.waitForTimeout(120)
  }
  await eventually('Bandage ×3 entregado a Ana (Todos)', () => viewOf(ana), (v) => have(v, Item.Bandage) === anaBandagesBefore + 3, 4000, (v) => have(v, Item.Bandage))
  await eventually('Bandage ×3 entregado a Beto (Todos)', () => viewOf(beto), (v) => have(v, Item.Bandage) === betoBandagesBefore + 3, 4000, (v) => have(v, Item.Bandage))

  // 6. Pestaña Jugadores y poderes: toggle Volar en Beto, Ir hasta él, Traer aquí.
  await ana.locator('.admin-tabs button', { hasText: 'Jugadores y poderes' }).click()
  await ana.waitForSelector('.admin-players')
  const betoRow = ana.locator('.admin-player', { hasText: 'Beto' })
  await betoRow.locator('button', { hasText: 'Volar' }).click()
  await eventually('toggle Volar en Beto muestra badge Vuela', () => betoRow.locator('.admin-badge', { hasText: 'Vuela' }).count(), (n) => n === 1, 4000)
  // Dejar a Beto invencible para que los lobos invocados después no lo maten antes de expulsarlo.
  await betoRow.locator('button', { hasText: 'Invencible' }).click()
  await eventually('toggle Invencible en Beto muestra badge Invencible', () => betoRow.locator('.admin-badge', { hasText: 'Invencible' }).count(), (n) => n === 1, 4000)
  await ana.waitForTimeout(150)
  await shot(ana, '03-jugadores-poderes')

  await betoRow.locator('button', { hasText: 'Ir hasta él' }).click()
  await eventually('Ir hasta él muestra feedback del servidor', () => feedbackText(ana), (t) => t.includes('Ana fue hasta Beto'), 4000, (t) => t)
  await betoRow.locator('button', { hasText: 'Traer aquí' }).click()
  await eventually('Traer aquí muestra feedback del servidor', () => feedbackText(ana), (t) => t.includes('Beto fue traído'), 4000, (t) => t)

  // 7. Pestaña Mundo, sitios y eventos.
  await ana.locator('.admin-tabs button', { hasText: 'Mundo, sitios y eventos' }).click()
  await ana.locator('.admin-target-list button', { hasText: 'Yo' }).click()
  await ana.waitForTimeout(150)
  await shot(ana, '04-mundo-eventos')

  await ana.locator('.admin-hours button', { hasText: 'Mediodía' }).click()
  await eventually('hora Mediodía 12:00 confirmada', () => feedbackText(ana), (t) => t.includes('12:00'), 4000, (t) => t)

  await ana.locator('.admin-sites button', { hasText: 'Faro' }).click()
  await eventually('teletransporte a Faro confirmado', () => feedbackText(ana), (t) => t.includes('Ana está en'), 4000, (t) => t)

  const coordX = String(Math.round(spot.x))
  const coordZ = String(Math.round(spot.z))
  await ana.locator('.admin-coords input[placeholder="X"]').fill(coordX)
  await ana.locator('.admin-coords input[placeholder="Z"]').fill(coordZ)
  await ana.locator('.admin-coords button', { hasText: 'Ir' }).click()
  await eventually('teletransporte por coords X/Z confirmado', () => feedbackText(ana), (t) => t.includes(`${coordX}, ${coordZ}`), 4000, (t) => t)

  await ana.locator('.admin-events button', { hasText: 'Caja con traba' }).click()
  await eventually('evento Caja con traba lanzado', () => feedbackText(ana), (t) => t.toLowerCase().includes('caja con traba'), 4000, (t) => t)
  await ana.locator('.admin-events button', { hasText: 'Limpiar eventos' }).click()
  await eventually('evento Limpiar eventos confirmado', () => feedbackText(ana), (t) => t.includes('Eventos terminados'), 4000, (t) => t)

  await ana.locator('.admin-target-list button', { hasText: 'Beto' }).click()
  await ana.locator('.admin-animals button').filter({ hasText: /^Lobo$/ }).click()
  await ana.locator('.admin-animal-row button').filter({ hasText: /^3$/ }).click()
  await ana.locator('.admin-animal-row button', { hasText: 'Invocar' }).click()
  await eventually('invocar 3 lobos junto a Beto confirmado', () => feedbackText(ana), (t) => t.includes('3 × lobo'), 4000, (t) => t)

  await ana.locator('.admin-util button', { hasText: 'Guardar partida' }).click()
  await eventually('Guardar partida devuelve «Partida guardada.»', () => feedbackText(ana), (t) => t.includes('Partida guardada.'), 5000, (t) => t)

  const noticeMsg = 'Anuncio de prueba C-1466'
  await ana.locator('.admin-say input').fill(noticeMsg)
  await ana.locator('.admin-say button[type="submit"]').click()
  await eventually(
    'anuncio global llega al chat de Beto',
    () => viewOf(beto),
    (v) => v.chat.some((line) => line.text.includes(noticeMsg)),
    4000,
    (v) => v.chat.slice(-3),
  )

  // 8. Vista móvil 390×844: sin desborde horizontal y .admin dentro del viewport.
  await ana.locator('.admin-tabs button', { hasText: 'Objetos y kits' }).click()
  await ana.fill('.admin-search', '')
  await ana.setViewportSize({ width: 390, height: 844 })
  await ana.waitForTimeout(250)
  const mobileBox = await ana.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('.admin')
    const r = panel?.getBoundingClientRect()
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      rect: r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null,
    }
  })
  check(
    'mobile 390×844: sin desborde horizontal y .admin dentro del viewport',
    mobileBox.scrollWidth <= mobileBox.innerWidth + 1 &&
      mobileBox.rect !== null &&
      mobileBox.rect.left >= -1 &&
      mobileBox.rect.right <= mobileBox.innerWidth + 1 &&
      mobileBox.rect.bottom <= mobileBox.innerHeight + 1,
    mobileBox,
  )
  await shot(ana, '05-mobile-390')
  await ana.setViewportSize({ width, height })
  await ana.waitForTimeout(200)

  // 9. Expulsar a Beto (2 clics con confirmación ¿Seguro?, al final).
  await ana.locator('.admin-tabs button', { hasText: 'Jugadores y poderes' }).click()
  await betoRow.locator('button', { hasText: 'Expulsar' }).click()
  await eventually('Expulsar pide confirmación ¿Seguro?', () => betoRow.locator('button', { hasText: '¿Seguro?' }).count(), (n) => n === 1, 2000)
  check('tras 1er clic Beto sigue en la lista', await ana.locator('.admin-player', { hasText: 'Beto' }).count() === 1)
  await betoRow.locator('button', { hasText: '¿Seguro?' }).click()
  await eventually('tras 2do clic Beto desaparece de la lista', () => ana.locator('.admin-player', { hasText: 'Beto' }).count(), (n) => n === 0, 5000)
  await eventually('feedback confirma expulsión de Beto', () => feedbackText(ana), (t) => t.includes('Beto fue sacado'), 4000, (t) => t)

  // El servidor dedicado devuelve 404 en /signal/info por contrato (oculta «Crear partida» en navegador).
  const unexpectedErrors = browserErrors.filter(
    (line) => !line.includes('/signal/info') && !line.includes('WebGL') && !line.includes('AudioContext'),
  )
  check('sin errores de consola ni página', unexpectedErrors.length === 0, unexpectedErrors.slice(0, 5))
})

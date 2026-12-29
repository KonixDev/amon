/**
 * Partida en el navegador: crear desde la interfaz, link y botón de copiar (sin `clipboard`), amigo entra por `/?sala=…`,
 * se ven, construye uno y lo ve el otro, cierre y reapertura con lo construido en su lugar, `/give` del anfitrión anda y el
 * del amigo no, segunda pestaña rechazada, sala vacía con su error, y reconexión cuando vuelve el anfitrión.
 * También por la IP de la red (`http://192.168.x.x`), sin contexto seguro.
 *
 *   AMON_CLIENT="$PWD/blood/dist/client" bun run e2e sala
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { ActionCode, Button, ItemId, PieceKind } from '@amon/shared/protocol'
import { startServer } from '../../../blood/signal/serve.ts'
import { ROOT, check, closeAll, countOf, eventually, lanAddress, look, named, openChrome, press, scenario, select, shot, stateOf, use, waitForGame } from './lib.ts'
import type { Amon } from './lib.ts'

type PartyAmon = {
  __amon: Amon['__amon'] & {
    test: Amon['__amon']['test'] & {
      party(action: number, args: unknown): void
      partyState(): { seq: number; answer: string; link: string; error: string; saveOk: boolean }
    }
  }
}

const CLIENT_DIR = process.env['AMON_CLIENT'] ?? join(ROOT, 'blood/dist/client')
if (!existsSync(join(CLIENT_DIR, 'hosting.wasm'))) {
  throw new Error(`falta hosting.wasm en ${CLIENT_DIR} (corré bun blood/scripts/build.ts)`)
}

const server = startServer({ client: CLIENT_DIR, port: 0, host: '0.0.0.0' })
// Segundo servicio con página pública configurada: ahí sí se puede publicar en la lista global.
const publicServer = startServer({ client: CLIENT_DIR, port: 0, host: '0.0.0.0', page: 'https://amon-7bk.pages.dev' })

async function waitPlayable(page: Page, timeout = 60_000): Promise<void> {
  await page.waitForFunction(
    () => Boolean((window as unknown as Amon).__amon?.marks?.playable),
    undefined,
    { timeout },
  )
}

async function openCreateTab(page: Page): Promise<void> {
  await page.waitForSelector('.tabs button', { timeout: 15_000 })
  await page.locator('.tabs button', { hasText: 'Crear partida' }).click()
  await page.waitForSelector('form.party-form', { timeout: 10_000 })
}

async function chat(page: Page, text: string): Promise<void> {
  await page.evaluate((line) => { (window as unknown as Amon).__amon.test.chat(line) }, text)
}

/** Busca un rumbo donde el cimiento entre (`ActionCode.Ok`); si hace falta camina unos pasos tierra adentro. */
async function findBuildSpot(page: Page): Promise<boolean> {
  for (let step = 0; step < 5; step++) {
    for (let k = 0; k < 16; k++) {
      await look(page, (k * Math.PI) / 8, -0.55)
      await Bun.sleep(160)
      const s = await stateOf(page)
      if (s.build?.code === ActionCode.Ok) return true
    }
    await look(page, step * 1.3, 0)
    await press(page, Button.Forward | Button.Run, 900)
  }
  return false
}

await scenario('sala', [], async () => {
  try {
    const base = `http://127.0.0.1:${server.port}`
    const host = await openChrome('Anfitrion', 'sala-host', 1, { width: 1440, height: 900 })
    const friend = await openChrome('Amigo', 'sala-friend', 2, { width: 1440, height: 900 })

    // 1. Sala vacía por `/?sala=…`: pide solo el nombre y muestra el error con qué hacer.
    await friend.goto(`${base}/?sala=aaaaaaaaaaaaaaaa&calidad=baja`)
    await friend.waitForSelector('form.invite-form input[name=name]', { timeout: 15_000 })
    const inviteOnlyName = await friend.evaluate(() => ({
      hasName: Boolean(document.querySelector('input[name=name]')),
      hasServer: Boolean(document.querySelector('input[name=server]')),
      hasTabs: Boolean(document.querySelector('.tabs')),
    }))
    check('con /?sala=… pide solo el nombre (sin servidor ni pestañas)', inviteOnlyName.hasName && !inviteOnlyName.hasServer && !inviteOnlyName.hasTabs, inviteOnlyName)
    await shot(friend, 'sala-1-invitacion-1440')
    await friend.fill('input[name=name]', 'Beto')
    await friend.click('button[type=submit]')
    const emptyError = await eventually(
      'sala vacía muestra su error claro',
      () => friend.evaluate(() => document.querySelector('.error')?.textContent ?? ''),
      (text) => text.includes('No hay nadie en esa sala') && text.includes('abrir primero'),
      15_000,
      (t) => t,
    )
    void emptyError

    // 2. Anfitrión abre la entrada: pestañas «Entrar» y «Crear partida», tamaños solo 2 y 4 km (no 8) y PvP.
    await host.goto(`${base}/?calidad=baja`)
    await openCreateTab(host)
    const sizes = await host.evaluate(() => [...document.querySelectorAll('select[name=size] option')].map((o) => (o as HTMLOptionElement).value))
    check('en el navegador solo ofrece 2 y 4 km (8 no)', sizes.join(',') === '2048,4096', sizes)
    check('ofrece PvP y «Abrir una copia»', await host.locator('select[name=pvp]').isVisible() && await host.locator('.party-import').isVisible())
    // En localhost o red local no se ofrece publicar: control deshabilitado, No por defecto y texto claro.
    const localPublicDisabled = await host.locator('select[name=public]').isDisabled()
    const localPublicValue = await host.locator('select[name=public]').inputValue()
    const localCreateText = await host.locator('form.party-form').innerText()
    check('en localhost «Pública» está deshabilitada, por defecto No y con texto claro',
      localPublicDisabled && localPublicValue === '0' && localCreateText.includes('No se puede publicar'),
      { localPublicDisabled, localPublicValue, localCreateText },
    )
    await host.fill('input[name=name]', 'Ana')
    await shot(host, 'sala-2-crear-1440')
    await host.setViewportSize({ width: 390, height: 844 })
    await Bun.sleep(150)
    const overflowCreate390 = await host.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    check('«Crear partida» entra a 390 px sin desborde horizontal', !overflowCreate390)
    await shot(host, 'sala-2-crear-390')
    await host.setViewportSize({ width: 1440, height: 900 })
    await Bun.sleep(150)

    // 3. Crear y entrar: aparece «listo» con link, botón de copiar, conteo, aviso de pestaña y aviso local.
    await host.click('button[type=submit]')
    await waitPlayable(host)
    await host.waitForSelector('.party-share input[name=party-link]', { timeout: 15_000 })
    const link = await host.locator('input[name=party-link]').inputValue()
    check('el link en «listo» tiene /?sala=<16>', /\/\?sala=[a-z2-7]{16}$/.test(link), link)
    const readyText = await host.locator('.party-share').innerText()
    check('«listo» muestra cuántos hay, el aviso de la pestaña y que el link es local',
      readyText.includes('1 de 8 jugando') &&
      readyText.includes('La partida vive en esta pestaña: si la cerrás, se corta para todos') &&
      readyText.includes('solo en esta PC'),
      readyText,
    )
    check('en localhost el panel de compartir no ofrece publicar',
      readyText.includes('No se puede publicar') && await host.locator('.party-share .public-toggle').count() === 0,
      readyText,
    )
    await host.locator('.party-share .copy-btn').click()
    await eventually(
      'el botón de copiar responde «Copiado» (sin clipboard)',
      () => host.locator('.party-share .copy-btn').innerText(),
      (t) => t.toLowerCase().includes('copiado'),
      3000,
      (t) => t,
    )
    await shot(host, 'sala-3-listo-1440')

    // Presionar Escape muestra la pausa con el mismo recuadro y «Guardar y cerrar la partida».
    await host.keyboard.press('Escape')
    await host.waitForSelector('.pause:not(.ready)', { timeout: 5000 })
    await Bun.sleep(300)
    const pauseText = await host.locator('.pause').textContent() ?? ''
    check('la pausa muestra «Guardar y cerrar la partida» y el link',
      pauseText.includes('Guardar y cerrar la partida') && pauseText.includes('La partida vive en esta pestaña'),
      pauseText.slice(0, 200),
    )
    await shot(host, 'sala-4-pausa-1440')
    await host.setViewportSize({ width: 390, height: 844 })
    await Bun.sleep(150)
    const overflowPause390 = await host.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    check('la pausa con link entra a 390 px sin desborde horizontal', !overflowPause390)
    await shot(host, 'sala-4-pausa-390')
    await host.setViewportSize({ width: 1440, height: 900 })
    await Bun.sleep(150)

    // 4. Amigo entra con el link: el conteo del anfitrión pasa a «2 de 8 jugando».
    await friend.goto(`${link}&calidad=baja`)
    await friend.waitForSelector('form.invite-form input[name=name]', { timeout: 15_000 })
    await friend.fill('input[name=name]', 'Beto')
    await friend.click('button[type=submit]')
    await waitPlayable(friend)
    await eventually(
      'al entrar el amigo, el anfitrión ve «2 de 8 jugando»',
      () => host.locator('.party-count').innerText(),
      (t) => t.includes('2 de 8 jugando'),
      10_000,
      (t) => t,
    )

    // 5. Segunda pestaña en el mismo navegador rechazada con su error.
    const tab2 = await host.context().newPage()
    await tab2.goto(`${base}/?calidad=baja`)
    await openCreateTab(tab2)
    await tab2.waitForSelector('.party-item', { timeout: 10_000 })
    await tab2.fill('input[name=name]', 'Ana')
    await tab2.locator('.party-item button', { hasText: 'Seguir' }).click()
    await eventually(
      'segunda pestaña rechazada con aviso claro',
      () => tab2.evaluate(() => document.querySelector('.error')?.textContent ?? ''),
      (t) => t.includes('otra pestaña'),
      10_000,
      (t) => t,
    )
    await tab2.close()

    // 6. «Guardar y cerrar la partida» guarda, avisa al amigo y vuelve a la entrada.
    await host.locator('.pause .menu button', { hasText: 'Guardar y cerrar la partida' }).click()
    await host.waitForSelector('.entry input[name=name]', { timeout: 15_000 })
    check('«Guardar y cerrar la partida» vuelve a la entrada', true)
    await eventually(
      'el amigo recibe el aviso de cierre y vuelve a la entrada',
      () => friend.evaluate(() => document.querySelector('.entry .error')?.textContent ?? ''),
      (t) => t.length > 0,
      10_000,
      (t) => t,
    )

    // 7. Reabrir con `?prueba=1` desde «Partidas guardadas»: /give, verse, construir y persistencia al reabrir.
    await host.goto(`${base}/?prueba=1&calidad=baja`)
    await openCreateTab(host)
    await host.waitForSelector('.party-item', { timeout: 10_000 })
    await host.fill('input[name=name]', 'Ana')
    await host.locator('.party-item button', { hasText: 'Seguir' }).click()
    await waitForGame(host, 'Ana', 60_000)

    await friend.goto(`${link}&prueba=1&calidad=baja`)
    await friend.waitForSelector('form.invite-form input[name=name]', { timeout: 15_000 })
    await friend.fill('input[name=name]', 'Beto')
    await friend.click('button[type=submit]')
    await waitForGame(friend, 'Beto', 60_000)

    // `/give` del anfitrión anda y el del amigo no.
    const hostWoodBefore = countOf(await stateOf(host), ItemId.Wood)
    const friendWoodBefore = countOf(await stateOf(friend), ItemId.Wood)
    await chat(host, '/give BuildingPlan 1')
    await chat(host, '/give Wood 500')
    await eventually(
      '/give del anfitrión entrega plano y madera',
      () => stateOf(host),
      (s) => countOf(s, ItemId.BuildingPlan) >= 1 && countOf(s, ItemId.Wood) >= hostWoodBefore + 500,
      6000,
    )
    await chat(friend, '/give Wood 500')
    await Bun.sleep(700)
    const friendWoodAfter = countOf(await stateOf(friend), ItemId.Wood)
    check('/give del amigo no funciona', friendWoodAfter === friendWoodBefore, { antes: friendWoodBefore, despues: friendWoodAfter })

    // Se ven: el anfitrión acerca al amigo con `/tp`.
    const hostPos = await stateOf(host)
    await chat(host, `/tp Beto ${Math.round(hostPos.x + 4)} ${Math.round(hostPos.z)}`)
    await eventually('el anfitrión ve al amigo', () => stateOf(host), (s) => Boolean(named(s, 'Beto')), 10_000)
    await eventually('el amigo ve al anfitrión', () => stateOf(friend), (s) => Boolean(named(s, 'Ana')), 10_000)

    // Construye el anfitrión y lo ve el amigo.
    const hostInv = (await stateOf(host)).inventory
    const planSlot = hostInv.findIndex((slot) => slot.item === ItemId.BuildingPlan)
    check('el anfitrión tiene el plano en la barra', planSlot >= 0 && planSlot < 6, planSlot)
    await select(host, planSlot)
    const canBuild = await findBuildSpot(host)
    check('encuentra lugar válido para construir', canBuild)
    const piecesBefore = (await stateOf(host)).pieces.length
    await use(host)
    const builtState = await eventually(
      'el anfitrión construye un cimiento',
      () => stateOf(host),
      (s) => s.pieces.length > piecesBefore,
      6000,
    )
    const builtPiece = builtState.pieces.find((p) => p.piece === PieceKind.Foundation) ?? builtState.pieces.at(-1)!
    await eventually(
      'el amigo ve el cimiento construido',
      () => stateOf(friend),
      (s) => s.pieces.some((p) => p.id === builtPiece.id),
      8000,
    )
    await shot(friend, 'sala-5-construido')

    // Cierre limpio y reapertura: lo construido sigue en su lugar.
    await host.evaluate(() => { (window as unknown as PartyAmon).__amon.test.party(2, {}) })
    await eventually(
      'cierre guarda la partida con lo construido',
      () => host.evaluate(() => (window as unknown as PartyAmon).__amon.test.partyState().answer),
      (ans) => ans.includes('"saved":true'),
      10_000,
      (a) => a,
    )
    await host.goto(`${base}/?prueba=1&calidad=baja`)
    await openCreateTab(host)
    await host.waitForSelector('.party-item', { timeout: 10_000 })
    await host.fill('input[name=name]', 'Ana')
    await host.locator('.party-item button', { hasText: 'Seguir' }).click()
    await waitForGame(host, 'Ana', 60_000)
    await eventually(
      'al reabrir la partida, el cimiento sigue en su lugar',
      () => stateOf(host),
      (s) => s.pieces.some((p) => p.id === builtPiece.id && Math.hypot(p.pos.x - builtPiece.pos.x, p.pos.z - builtPiece.pos.z) < 0.05),
      8000,
    )

    // Confirmación en la página para borrar una partida guardada (nunca `confirm()`).
    await host.evaluate(() => { (window as unknown as PartyAmon).__amon.test.party(2, {}) })
    await eventually(
      'cierre previo a borrar',
      () => host.evaluate(() => (window as unknown as PartyAmon).__amon.test.partyState().answer),
      (ans) => ans.includes('"saved":true'),
      10_000,
    )
    await host.goto(`${base}/?calidad=baja`)
    await openCreateTab(host)
    await host.waitForSelector('.party-item', { timeout: 10_000 })
    await host.locator('.party-item button', { hasText: 'Borrar' }).click()
    await host.waitForSelector('.party-confirm', { timeout: 5000 })
    check('borrar pide confirmación en la página', (await host.locator('.party-confirm').innerText()).includes('¿Borrar esta partida?'))
    await host.locator('.party-confirm button', { hasText: 'Sí, borrar' }).click()
    await eventually(
      'la partida borrada desaparece de la lista',
      () => host.locator('.party-item').count(),
      (n) => n === 0,
      5000,
    )

    // 8. Por la IP de la red (`http://192.168.x.x`), sin contexto seguro.
    const lanIp = lanAddress()
    if (!lanIp) {
      check('IP de red local disponible para prueba sin contexto seguro', false, 'sin interfaz LAN')
    } else {
      const lanBase = `http://${lanIp}:${server.port}`
      const lanHost = await openChrome('LanHost', 'sala-lan-host', 3, { width: 1280, height: 720 })
      const lanFriend = await openChrome('LanFriend', 'sala-lan-friend', 4, { width: 1280, height: 720 })

      await lanHost.goto(`${lanBase}/?calidad=baja`)
      const secure = await lanHost.evaluate(() => window.isSecureContext)
      check(`por IP de la red (${lanIp}) corre sin contexto seguro`, !secure, { url: lanBase, isSecureContext: secure })
      await openCreateTab(lanHost)
      await lanHost.fill('input[name=name]', 'LanAna')
      await lanHost.click('button[type=submit]')
      await waitPlayable(lanHost)
      await lanHost.waitForSelector('.party-share input[name=party-link]', { timeout: 15_000 })
      const lanLink = await lanHost.locator('input[name=party-link]').inputValue()
      const lanShareText = await lanHost.locator('.party-share').innerText()
      check('por IP de la red el link usa esa IP y avisa que sirve solo dentro de la red',
        lanLink.startsWith(`${lanBase}/?sala=`) && lanShareText.includes('dentro de tu red'),
        { lanLink, lanShareText },
      )
      await lanHost.locator('.party-share .copy-btn').click()
      await eventually(
        'copiar link funciona por IP sin contexto seguro',
        () => lanHost.locator('.party-share .copy-btn').innerText(),
        (t) => t.toLowerCase().includes('copiado'),
        3000,
      )

      await lanFriend.goto(`${lanLink}&calidad=baja`)
      await lanFriend.waitForSelector('form.invite-form input[name=name]', { timeout: 15_000 })
      await lanFriend.fill('input[name=name]', 'LanBeto')
      await lanFriend.click('button[type=submit]')
      await waitPlayable(lanFriend)
      await eventually(
        'el amigo entra por IP de la red y suma al contador',
        () => lanHost.locator('.party-count').innerText(),
        (t) => t.includes('2 de 8 jugando'),
        10_000,
      )

      // Corte abrupto del anfitrión: el amigo ve que se espera a que vuelva y entra solo cuando reabre.
      const lanHostCtx = lanHost.context()
      await lanHost.close()
      await eventually(
        'al cortarse el anfitrión, el amigo ve que se espera a que vuelva',
        () => lanFriend.evaluate(() => document.querySelector('.banner')?.textContent ?? ''),
        (t) => t.includes('Esperando a que vuelva'),
        15_000,
        (t) => t,
      )
      // Esperamos que venza el lease (15 s) de la pestaña cerrada de golpe y reabrimos en el mismo navegador.
      await Bun.sleep(15_500)
      const lanHost2 = await lanHostCtx.newPage()
      await lanHost2.goto(`${lanBase}/?calidad=baja`)
      await openCreateTab(lanHost2)
      await lanHost2.waitForSelector('.party-item', { timeout: 10_000 })
      await lanHost2.fill('input[name=name]', 'LanAna')
      await lanHost2.locator('.party-item button', { hasText: 'Seguir' }).click()
      await waitPlayable(lanHost2)
      await eventually(
        'cuando el anfitrión vuelve, el amigo reconecta solo',
        () => lanFriend.evaluate(() => ({
          online: (window as unknown as Amon).__amon?.net()?.online === true,
          banner: document.querySelector('.banner')?.textContent ?? '',
        })),
        (r) => r.online && r.banner === '',
        25_000,
        (r) => r,
      )
      await lanHost2.keyboard.press('Escape')
      await lanHost2.waitForSelector('.pause:not(.ready)', { timeout: 5000 })
      await lanHost2.locator('.pause .menu button', { hasText: 'Guardar y cerrar la partida' }).click()
      await lanHost2.waitForSelector('.entry input[name=name]', { timeout: 15_000 })
      check('cierre limpio en IP de red vuelve a la entrada', true)
    }

    // 9. Lista pública entre dos Chromium: el anfitrión publica desde la UI, el amigo la ve en «Públicas» y entra;
    //    al despublicar desaparece y al volver a publicar reaparece. Solo se ofrece cuando la página es global.
    await closeAll()
    const pubBase = `http://127.0.0.1:${publicServer.port}`
    const pubHost = await openChrome('PubHost', 'sala-pub-host', 5, { width: 1440, height: 900 })
    const pubFriend = await openChrome('PubFriend', 'sala-pub-friend', 6, { width: 1440, height: 900 })
    await pubHost.goto(`${pubBase}/?calidad=baja`)
    await openCreateTab(pubHost)
    const publicEnabled = await pubHost.locator('select[name=public]').isEnabled()
    check('con página global «Pública» se ofrece y arranca en No',
      publicEnabled && await pubHost.locator('select[name=public]').inputValue() === '0' && !(await pubHost.locator('form.party-form').innerText()).includes('No se puede publicar'),
      { publicEnabled },
    )
    await pubHost.fill('input[name=name]', 'Paula')
    await pubHost.selectOption('select[name=public]', '1')
    await pubHost.click('button[type=submit]')
    await waitPlayable(pubHost)
    await pubHost.waitForSelector('.party-share input[name=party-link]', { timeout: 15_000 })
    await eventually(
      'al crear pública, el panel de compartir la muestra en la lista',
      () => pubHost.locator('.party-share').innerText(),
      (t) => t.toLowerCase().includes('en la lista pública') && t.toLowerCase().includes('quitar de la lista'),
      10_000,
      (t) => t,
    )
    const listedOnServer = await eventually(
      'GET /signal/public lista la partida publicada desde la UI',
      async () => (await (await fetch(`${pubBase}/signal/public`)).json()) as { rooms?: { id?: string; name?: string; owner?: string; size?: number; pvp?: boolean; players?: number; max?: number }[] },
      (body) => Array.isArray(body.rooms) && body.rooms.length === 1 && body.rooms[0]?.name === 'Partida de Paula' && body.rooms[0]?.owner === 'Paula' && body.rooms[0]?.size === 2048 && body.rooms[0]?.pvp === true && body.rooms[0]?.players === 1 && body.rooms[0]?.max === 8,
      6000,
      (b) => b,
    )
    const pubRoom = listedOnServer.rooms![0]!.id!
    await shot(pubHost, 'sala-6-publica-anfitrion-1440')

    // La otra ventana la ve en «Públicas» y entra; sin nombre, pide nombre (camino /?sala=…).
    await pubFriend.goto(`${pubBase}/?calidad=baja`)
    await pubFriend.waitForSelector('.tabs button', { timeout: 15_000 })
    await pubFriend.locator('.tabs button', { hasText: 'Públicas' }).click()
    await pubFriend.waitForSelector('section.party-public', { timeout: 10_000 })
    await eventually(
      '«Públicas» muestra nombre, dueño, km, PvP y jugadores/max',
      () => pubFriend.locator('section.party-public').innerText(),
      (t) => {
        const low = t.toLowerCase()
        return low.includes('partida de paula') && low.includes('de paula') && low.includes('2 × 2 km') && low.includes('pvp') && low.includes('1/8 jugadores') && low.includes('entrar')
      },
      10_000,
      (t) => t,
    )
    await shot(pubFriend, 'sala-7-publicas-1440')
    await pubFriend.setViewportSize({ width: 390, height: 844 })
    await Bun.sleep(150)
    const overflowPublic390 = await pubFriend.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    check('«Públicas» entra a 390 px sin desborde horizontal', !overflowPublic390)
    await shot(pubFriend, 'sala-7-publicas-390')
    await pubFriend.setViewportSize({ width: 1440, height: 900 })
    await Bun.sleep(150)

    // Al despublicar desaparece de la lista; al volver a publicar reaparece.
    await pubHost.locator('.party-share .public-toggle').click()
    await eventually(
      'al despublicar, el panel del anfitrión dice que no está en la lista',
      () => pubHost.locator('.party-share').innerText(),
      (t) => {
        const low = t.toLowerCase()
        return low.includes('no está en la lista pública') && low.includes('hacer pública')
      },
      5000,
      (t) => t,
    )
    await pubFriend.locator('section.party-public .public-refresh').click()
    await eventually(
      'al despublicar, desaparece de «Públicas» y muestra el estado vacío',
      () => pubFriend.locator('section.party-public').innerText(),
      (t) => !t.includes('Partida de Paula') && t.includes('No hay partidas públicas abiertas ahora'),
      8000,
      (t) => t,
    )
    await pubHost.locator('.party-share .public-toggle').click()
    await eventually(
      'al volver a publicar, el panel del anfitrión lo refleja',
      () => pubHost.locator('.party-share').innerText(),
      (t) => t.toLowerCase().includes('en la lista pública'),
      5000,
      (t) => t,
    )
    await pubFriend.locator('section.party-public .public-refresh').click()
    await eventually(
      'al volver a publicar, reaparece en «Públicas»',
      () => pubFriend.locator('section.party-public').innerText(),
      (t) => {
        const low = t.toLowerCase()
        return low.includes('partida de paula') && low.includes('entrar')
      },
      8000,
      (t) => t,
    )
    await pubFriend.locator('.public-item button', { hasText: 'Entrar' }).click()
    await pubFriend.waitForSelector('form.invite-form input[name=name]', { timeout: 8000 })
    check('entrar a una pública sin nombre pide solo el nombre', await pubFriend.locator('input[name=server]').count() === 0)
    await pubFriend.fill('input[name=name]', 'Beto')
    await pubFriend.click('button[type=submit]')
    await waitPlayable(pubFriend)
    await eventually(
      'el amigo entra a la sala pública y el anfitrión lo ve jugando',
      () => pubHost.locator('.party-count').innerText(),
      (t) => t.includes('2 de 8 jugando'),
      10_000,
      (t) => t,
    )
    await eventually(
      'la sala pública sigue listada con el código correcto mientras hay dos jugando',
      async () => (await (await fetch(`${pubBase}/signal/public`)).json()) as { rooms: { id: string; players: number }[] },
      (body) => body.rooms.some((r) => r.id === pubRoom && r.players === 2),
      5000,
      (b) => b,
    )
  } finally {
    await Promise.all([server.stop(true), publicServer.stop(true)])
  }
})

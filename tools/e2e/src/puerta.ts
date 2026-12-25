/** La entrada de un servidor con clave y con un solo lugar: clave vacía, equivocada, buena, y el que llega tarde. */
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { RejectCode } from '@amon/shared/protocol'
import { TEXTOS } from '../../../client/src/textos.ts'
import { TestServer, check, openChrome, scenario, shot, submitEntry, waitForGame } from './lib.ts'
import type { Page } from 'playwright'

const server = new TestServer(7, 2048)
const PASSWORD = 'gaviota-42'

await scenario('puerta', [server], async () => {
  writeFileSync(join(server.dir, 'server.json'), JSON.stringify({ name: 'Con clave', seed: 7, size: 2048, password: PASSWORD, maxPlayers: 1 }))
  await server.start()
  const host = `localhost:${server.port}`
  const [a, b] = await Promise.all([openChrome('Ana', host, 1), openChrome('Beto', host, 2)])
  await Promise.all([a, b].map((page) => page.goto(`http://${host}/?prueba=1`)))
  await Promise.all([a, b].map((page) => page.waitForSelector('input[name=password]', { timeout: 10_000 })))
  check('pide la clave antes de entrar', true)

  const refused = async (page: Page, password: string): Promise<string> => {
    // El aviso del intento anterior queda marcado: se espera uno nuevo.
    await page.evaluate(() => { document.querySelector('.entry .error')?.setAttribute('data-viejo', '') })
    await submitEntry(page, page === a ? 'Ana' : 'Beto', password)
    const error = await page.waitForSelector('.entry .error:not([data-viejo])', { timeout: 10_000 })
    return await error.textContent() ?? ''
  }
  const empty = await refused(a, '')
  check('sin clave no entra', empty === TEXTOS.reject[RejectCode.Password], empty)
  const wrong = await refused(a, 'otra')
  check('con la clave equivocada no entra', wrong === TEXTOS.reject[RejectCode.Password], wrong)
  await shot(a, '20-clave-equivocada')
  await submitEntry(a, 'Ana', PASSWORD)
  await waitForGame(a, 'Ana')
  check('con la clave entra', true)
  const full = await refused(b, PASSWORD)
  check('el segundo lee que está lleno', full === TEXTOS.reject[RejectCode.Full], full)
  await shot(b, '21-servidor-lleno')
})

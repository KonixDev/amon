/**
 * Prueba de punta a punta con dos Chromium reales contra `blood/signal/serve.ts` y `blood/dist/client`:
 * el anfitrión abre la partida por `Host.party` (camino real), entra el amigo por `sala:<código>`,
 * ve moverse al anfitrión, recarga la página y vuelve al mismo lugar con la misma identidad.
 *
 *   bun blood/hosting/pruebas/sala.ts
 */
import { join } from 'node:path'
import { chromium } from 'playwright'
import type { Page } from 'playwright'
import { startServer } from '../../signal/serve.ts'

interface PlayerState {
  screen: string
  id: number
  x: number
  y: number
  z: number
  players: { id: number; name: string; x: number; y: number; z: number }[]
}

interface PartyState {
  seq: number
  answer: string
  link: string
  error: string
  saveOk: boolean
}

const CLIENT_DIR = join(import.meta.dir, '../../dist/client')
const [FORWARD, RUN] = [1, 32]
const LAUNCH_ARGS = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio']

let failed = 0
function check(what: string, ok: boolean, detail: unknown = ''): void {
  if (!ok) failed++
  const extra = ok && detail === '' ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`
  console.log(`${ok ? 'ok   ' : 'FALLA'} ${what}${extra}`)
}

async function fillAndEnter(page: Page, name: string, room: string): Promise<void> {
  await page.waitForSelector('input[name=name]', { timeout: 20_000 })
  await page.fill('input[name=name]', name)
  await page.fill('input[name=server]', `sala:${room}`)
  await page.click('button[type=submit]')
  await page.waitForFunction(
    () => Boolean((window as unknown as { __amon?: { marks?: { playable?: number } } }).__amon?.marks?.playable),
    undefined,
    { timeout: 60_000 },
  )
}

async function readState(page: Page): Promise<PlayerState> {
  return page.evaluate(() => (window as unknown as { __amon: { test: { state(): PlayerState } } }).__amon.test.state())
}

async function until<T>(label: string, read: () => Promise<T>, ok: (value: T) => boolean, ms = 15_000): Promise<T> {
  const limit = Date.now() + ms
  let last!: T
  while (Date.now() < limit) {
    last = await read()
    if (ok(last)) return last
    await Bun.sleep(150)
  }
  throw new Error(`venció esperando ${label}: ${JSON.stringify(last)}`)
}

const server = startServer({ client: CLIENT_DIR, port: 0 })
const base = `http://127.0.0.1:${server.port}`
const errors: string[] = []

const [browserHost, browserFriend] = await Promise.all([
  chromium.launch({ headless: true, args: LAUNCH_ARGS }),
  chromium.launch({ headless: true, args: LAUNCH_ARGS }),
])

try {
  const hostPage = await browserHost.newPage()
  const friendPage = await browserFriend.newPage()
  hostPage.on('pageerror', (e) => { errors.push(`[anfitrion] ${e.message}`) })
  friendPage.on('pageerror', (e) => { errors.push(`[amigo] ${e.message}`) })

  // 1. El anfitrión abre la partida por el camino real (`Host.party` → `web_party` → `hosting.wasm` + IndexedDB + `/signal/<sala>`).
  await hostPage.goto(`${base}/?prueba=1&calidad=baja`)
  await hostPage.waitForSelector('input[name=name]', { timeout: 20_000 })
  await hostPage.mouse.click(5, 5)
  await hostPage.evaluate(() => {
    const amon = (window as unknown as { __amon: { test: { party(action: number, args: unknown): void } } }).__amon
    amon.test.party(1, { name: 'Sala E2E', seed: 7, size: 2048, players: 8 })
  })
  const partyState = await until(
    'apertura de partida y link listo',
    () => hostPage.evaluate(() => (window as unknown as { __amon: { test: { partyState(): PartyState } } }).__amon.test.partyState()),
    (s) => s.seq >= 1 && s.link.includes('"open"'),
    30_000,
  )
  const opened = JSON.parse(partyState.answer) as { ok: boolean; room?: string; detail?: string }
  check('el anfitrión crea la partida y se presenta en la sala', opened.ok && typeof opened.room === 'string' && /^[a-z2-7]{16}$/.test(opened.room), opened)
  const room = opened.room!

  // 2. Entran los dos jugadores usando el formulario real con `sala:<código>`.
  await fillAndEnter(hostPage, 'Anfitrion', room)
  const hostToken = await hostPage.evaluate((r) => localStorage.getItem(`amon.token.sala:${r}`), room)
  check('identidad del anfitrión guardada en amon.token.sala:<sala>', typeof hostToken === 'string' && /^[0-9a-f]{64}$/.test(hostToken))

  await friendPage.goto(`${base}/?prueba=1&calidad=baja`)
  await fillAndEnter(friendPage, 'Amigo', room)
  const friendToken = await friendPage.evaluate((r) => localStorage.getItem(`amon.token.sala:${r}`), room)
  check('el amigo entra por WebRTC con identidad propia', typeof friendToken === 'string' && /^[0-9a-f]{64}$/.test(friendToken) && friendToken !== hostToken)

  // 3. El anfitrión (administrador por su `owner`) trae al amigo al lado para asegurar visibilidad directa.
  const hostStart = await readState(hostPage)
  await hostPage.evaluate(
    ({ x, z }) => {
      const amon = (window as unknown as { __amon: { test: { chat(text: string): void } } }).__amon
      amon.test.chat(`/tp Amigo ${Math.round(x + 3)} ${Math.round(z)}`)
    },
    { x: hostStart.x, z: hostStart.z },
  )

  const seenBefore = await until(
    'el amigo ve al anfitrión',
    () => readState(friendPage),
    (s) => s.players.some((p) => p.name === 'Anfitrion'),
    15_000,
  )
  const hostSeen1 = seenBefore.players.find((p) => p.name === 'Anfitrion')!
  check('el amigo ve al anfitrión en la sala', Boolean(hostSeen1), hostSeen1)

  // 4. El anfitrión camina y el amigo lo ve moverse.
  await hostPage.evaluate(
    (keys) => (window as unknown as { __amon: { test: { press(b: number, ms: number): Promise<void> } } }).__amon.test.press(keys, 1400),
    FORWARD | RUN,
  )
  const seenAfter = await until(
    'el amigo ve moverse al anfitrión',
    () => readState(friendPage),
    (s) => {
      const h = s.players.find((p) => p.name === 'Anfitrion')
      return Boolean(h && Math.hypot(h.x - hostSeen1.x, h.z - hostSeen1.z) > 2.0)
    },
    10_000,
  )
  const hostSeen2 = seenAfter.players.find((p) => p.name === 'Anfitrion')!
  const movedMetres = Math.hypot(hostSeen2.x - hostSeen1.x, hostSeen2.z - hostSeen1.z)
  check('el amigo ve moverse al anfitrión (> 2 m)', movedMetres > 2.0, `${movedMetres.toFixed(2)} m`)

  // 5. El amigo camina un poco, recarga la página y vuelve al mismo lugar con la misma identidad.
  await friendPage.evaluate(
    (keys) => (window as unknown as { __amon: { test: { press(b: number, ms: number): Promise<void> } } }).__amon.test.press(keys, 700),
    FORWARD,
  )
  await Bun.sleep(400)
  const beforeReload = await readState(friendPage)

  await friendPage.reload()
  await fillAndEnter(friendPage, 'Amigo', room)
  await Bun.sleep(400)
  const afterReload = await readState(friendPage)
  const drift = Math.hypot(afterReload.x - beforeReload.x, afterReload.z - beforeReload.z)
  check(
    'el amigo recarga y vuelve al mismo lugar con el mismo jugador',
    afterReload.id === beforeReload.id && drift < 0.75,
    `id ${beforeReload.id}→${afterReload.id}, diferencia ${drift.toFixed(3)} m`,
  )

  // 6. Cierre limpio de la partida por `Host.party` (`PARTY_CLOSE` = 2).
  const prevSeq = await hostPage.evaluate(() => (window as unknown as { __amon: { test: { partyState(): PartyState } } }).__amon.test.partyState().seq)
  await hostPage.evaluate(() => {
    (window as unknown as { __amon: { test: { party(action: number, args: unknown): void } } }).__amon.test.party(2, {})
  })
  const closedState = await until(
    'cierre y guardado de partida',
    () => hostPage.evaluate(() => (window as unknown as { __amon: { test: { partyState(): PartyState } } }).__amon.test.partyState()),
    (s) => s.seq > prevSeq,
    10_000,
  )
  const closedAnswer = JSON.parse(closedState.answer) as { ok: boolean; saved?: boolean }
  check('cerrar partida guarda y responde ok', closedAnswer.ok && closedAnswer.saved === true, closedAnswer)
  check('sin errores de página en ningún Chromium', errors.length === 0, errors)
} catch (error) {
  check('la prueba completa', false, error instanceof Error ? error.stack ?? error.message : String(error))
} finally {
  await Promise.all([browserHost.close(), browserFriend.close()])
  await server.stop(true)
}

console.log(failed === 0 ? 'todo bien' : `${failed} fallas`)
process.exit(failed === 0 ? 0 : 1)

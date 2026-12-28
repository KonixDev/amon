/** bun blood/hosting/pruebas/medir.ts <amon-bots> [bots=6] [segundos=20]: pasos, memoria y pestaña oculta. */
import { join } from 'node:path'
import { chromium } from 'playwright'
import { RealChrome } from './chrome.ts'
import { serve } from './servir.ts'

const [botsBin = '', count = '6', seconds = '20'] = process.argv.slice(2)
const wait = Number(seconds) * 1000
const server = serve(join(import.meta.dir, '../../dist/client'))
const base = `http://127.0.0.1:${server.port}`
const round = (value: unknown): string => JSON.stringify(value, (_, v: unknown) => typeof v === 'number' ? Math.round(v * 100) / 100 : v)
const ENTER = (name: string, room: string): string => `(() => {
  const n = document.querySelector('input[name=name]'); n.value = '${name}'; n.dispatchEvent(new Event('input', { bubbles: true }));
  const s = document.querySelector('input[name=server]'); s.value = 'sala:${room}'; s.dispatchEvent(new Event('input', { bubbles: true }));
  setTimeout(() => document.querySelector('button[type=submit]').click(), 200)
})()`
const STATS = '__amon.test.partyStats()'
const NET = '(({ received, rtt, online }) => ({ received, rtt, online }))(__amon.net())'

// El freno fuerte de las pestañas de atrás llega a los 5 minutos: acá, a los 5 segundos.
const hostChrome = await RealChrome.open(['--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/5'])
const friends = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--mute-audio'] })
try {
  const host = await hostChrome.tab(`${base}/?prueba=1&calidad=baja`)
  await host.until(`document.querySelector('input[name=name]') && window.__amon?.test?.party`)
  await host.click(5, 5)
  const rules = {
    seed: Number(process.env['SEMILLA'] ?? 7),
    size: Number(process.env['METROS'] ?? 2048),
    players: 8,
    awake: process.env['DESPIERTA'] !== '0',
  }
  await host.run(`__amon.test.party(1, ${JSON.stringify(rules)})`)
  await host.until(`__amon.test.partyState().seq >= 1`)
  const opened = await host.run<{ ok: boolean; room?: string; detail?: string }>(`JSON.parse(__amon.test.partyState().answer)`)
  if (!opened.ok || !opened.room) throw new Error(`no abrió la partida: ${opened.detail ?? 'error'}`)
  const room = opened.room
  await host.until(`__amon.test.partyState().link.includes('"open"')`)

  await host.run(ENTER('Anfitrion', room))
  await host.until('__amon.marks?.playable')
  console.log('arranque', round(await host.run(STATS)))

  const friend = await friends.newPage()
  const relay = await friends.newPage()
  friend.on('pageerror', (e) => { console.log('[amigo]', e.message) })
  await Promise.all([friend.goto(`${base}/?calidad=baja`), relay.goto(`${base}/bots.html?sala=${room}`)])
  await friend.waitForSelector('input[name=name]')
  const began = Date.now()
  await friend.evaluate(ENTER('Amigo', room))
  await friend.waitForFunction('__amon.marks?.playable', undefined, { timeout: 60_000 })
  console.log(`el amigo juega a los ${Date.now() - began} ms`)
  await relay.waitForFunction(() => document.title === 'lista')

  const bots = Bun.spawn([botsBin, '--url', `ws://127.0.0.1:${server.port}/ws`, '--count', count, '--seconds', String(Number(seconds) * 3 + 10)], { stdout: 'pipe', stderr: 'inherit' })
  await Bun.sleep(3000)
  const phase = async (name: string, ms: number): Promise<void> => {
    await host.run(STATS)
    const before = await host.run<number>('__amon.test.partySentBytes()')
    await Bun.sleep(ms)
    const sent = await host.run<number>('__amon.test.partySentBytes()')
    console.log(`${name} (oculta: ${await host.run('document.hidden')})`, round(await host.run(STATS)), `sube ${Math.round((sent - before) / ms)} KB/s`, 'amigo', round(await friend.evaluate(NET)))
  }
  console.log('sonido', await host.run('__amon.test.awakeState()'))
  await phase('adelante', wait)
  await (await hostChrome.tab(`${base}/vacia`)).front()
  await Bun.sleep(5500)
  await phase('atrás', wait)
  await host.minimize()
  await phase('minimizada', wait)
  const report = await new Response(bots.stdout).text()
  console.log(report.split('\n').filter((line) => /jugadores en|Latencia|Correcciones:/.test(line)).join('\n'))
} finally {
  await Promise.all([hostChrome.close(), friends.close()])
  await server.stop(true)
}
process.exit(0)

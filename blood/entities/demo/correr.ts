/**
 * Compila la escena, la sirve en un puerto libre y saca capturas en Chrome: una general y, con `--armas`, una por
 * objeto en la mano (en la cadera y apuntando; `--desde=48` saltea los anteriores). Con `--guardias`, los tres rangos de
 * cerca, a 30 y a 60 m, cada arma en las posturas difíciles, cuánto cuestan doce guardias contra doce jugadores, y las ocho
 * personas sin ropa y vestidas (`--vistas personas,soldado` elige).
 * Desde la raíz del repo:
 *   bun blood/entities/demo/correr.ts [carpeta] [--armas] [--guardias]     en /tmp/amon-c1172/entidades
 *   bun blood/entities/demo/correr.ts [carpeta] --armas 60,65            solo esos `ItemId`
 *   bun blood/entities/demo/correr.ts [carpeta] --lamina                 todo lo que entra en la barra, en la mano, en una sola imagen (30 s)
 *   bun blood/entities/demo/correr.ts [carpeta] --filas hacha,lata         lo que los demás ven: doce personas congeladas, cada una un momento
 *       después; `--giros=0.7,2.4` de qué lado, `--posturas=2` agachados, `--persona=4 --ropa=1`, `--lado=3.14` de dónde viene el golpe
 *   bun blood/entities/demo/correr.ts [carpeta] --usar 60,8,28             comer, tomar y curarse, cuadro por cuadro; `--que=1` mirarlo de cerca,
 *       2 sacarlo, 3 guardarlo, 4 que lo corten a la mitad; `--persona=4` de quién son los dedos
 *   bun blood/entities/demo/correr.ts [carpeta] --primera 52               un arma con esqueleto entera, en tiras, y en 4:3 y 21:9;
 *       `--sin-armar --cadera=0.12,-0.17,-0.3,0,0.02,0,0.32 --corriendo=…` prueba otro encuadre sin compilar; varios, separados por `;`;
 *       `--tiras=recarga,recarga-con-vaina` saca solo esas; `--medida=960x720` en otra pantalla
 *   bun blood/entities/demo/correr.ts [carpeta] --multitud                 cuánto cuesta animar veinte personas en cada cuadro
 *   bun blood/entities/demo/correr.ts [carpeta] --golpes 2,33            el golpe de esas herramientas, cuadro por cuadro
 *   bun blood/entities/demo/correr.ts [carpeta] --recargas 5,52          recargar y tirar con esas armas, cuadro por cuadro
 *   bun blood/entities/demo/correr.ts [carpeta] --gestos 0,2,5,28          los gestos de la mano libre con cada objeto (0 = vacía);
 *       `--cuales=forzar,tocar` elige, `--calma` los saca con menos movimiento, `--apuntando`, y `--bordes` los mira en 4:3 y 21:9
 *   bun blood/entities/demo/correr.ts --servir                la deja abierta para mirarla a mano
 * La página es la de la demo de `gfx`.
 */
import { cpSync, mkdirSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { assets, build } from './armar.ts'

const page0 = new URL('../../gfx/demo/', import.meta.url).pathname
const output = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '/tmp/amon-c1172/entidades'

const folder = build()
cpSync(join(page0, 'index.html'), join(folder, 'index.html'))
const bundle = await Bun.build({ entrypoints: [join(page0, 'pagina.ts')], outdir: folder, target: 'browser' })
if (!bundle.success) throw new Error(bundle.logs.join('\n'))
const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(request) {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname)).replace(/^(?:\.\.\/)+/, '')
    for (const base of [folder, assets]) {
      const file = Bun.file(join(base, path === '/' ? '/index.html' : path))
      if (await file.exists()) return new Response(file, { headers: { 'cache-control': 'no-store' } })
    }
    return new Response('no está', { status: 404 })
  },
})
console.log(`escena en ${server.url}`)

interface Shown { arm?: (...n: number[]) => void; gfx?: { failed?: string; ready?: boolean; frames?: number }; pin?: (item: number, aim: number) => void; look?: (which: number) => void; freeze?: (item: number, ms: number, end: number) => void; gesture?: (...n: number[]) => void; hand?: (...n: number[]) => void; replay?: (item: number, ms: number, kind: number, aim: number) => void; reel?: (...n: number[]) => void; doing?: (...n: number[]) => void; crowd?: (frames: number, busy: number) => void }

if (!process.argv.includes('--servir')) {
  const { chromium } = await import('playwright')
  const [width = 1280, height = 720] = process.argv.find((a) => a.startsWith('--medida='))?.slice(9).split('x').map(Number) ?? []
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
  const page = await browser.newPage({ viewport: { width, height } })
  let problems = 0
  page.on('console', (message) => {
    const bad = message.type() === 'error' || message.type() === 'warning'
    if (bad) problems++
    console.log(`${bad ? '✗' : ' '} [${message.type()}] ${message.text()}`)
  })
  page.on('pageerror', (error) => {
    problems++
    console.log(`✗ [error] ${error.stack ?? error.message}`)
  })
  // La página no muestra el módulo: se lo agarra al crearlo, para poder elegir qué hay en la mano.
  await page.addInitScript(() => {
    const real = WebAssembly.instantiate.bind(WebAssembly) as (m: WebAssembly.Module, i?: WebAssembly.Imports) => Promise<WebAssembly.Instance>
    Object.assign(WebAssembly, {
      instantiate: async (module: WebAssembly.Module, imports?: WebAssembly.Imports) => {
        const { exports } = await real(module, imports)
        const init = exports['demo_init'] as (...a: number[]) => bigint
        const pin = exports['demo_pin'] as (h: bigint, item: number, aim: number) => void
        const look = exports['demo_look'] as (h: bigint, which: number) => void
        const pose = exports['demo_pose'] as (h: bigint, item: number, ...n: number[]) => void
        const arm = exports['demo_arm'] as (h: bigint, ...n: number[]) => void
        const freeze = exports['demo_freeze'] as (h: bigint, item: number, ms: number, end: number) => void
        const replay = exports['demo_replay'] as (h: bigint, item: number, ms: number, kind: number, aim: number) => void
        const gesture = exports['demo_gesture'] as (h: bigint, ...n: number[]) => void
        const hand = exports['demo_hand'] as (h: bigint, ...n: number[]) => void
        const reel = exports['demo_reel'] as (h: bigint, ...n: number[]) => void
        const crowd = exports['demo_crowd'] as (h: bigint, frames: number, busy: number) => void
        const doing = exports['demo_doing'] as (h: bigint, ...n: number[]) => void
        return { exports: { ...exports, demo_init: (...a: number[]) => {
          const h = init(...a)
          Object.assign(window, { arm: (...n: number[]) => { arm(h, ...n) }, crowd: (frames: number, busy: number) => { crowd(h, frames, busy) }, doing: (...n: number[]) => { doing(h, ...n) }, reel: (...n: number[]) => { reel(h, ...n) }, pin: (item: number, aim: number) => { pin(h, item, aim) }, look: (which: number) => { look(h, which) }, freeze: (item: number, ms: number, end: number) => { freeze(h, item, ms, end) }, pose: (item: number, ...n: number[]) => { pose(h, item, ...n) }, gesture: (...n: number[]) => { gesture(h, ...n) }, hand: (...n: number[]) => { hand(h, ...n) }, replay: (item: number, ms: number, kind: number, aim: number) => { replay(h, item, ms, kind, aim) } })
          return h
        } } }
      },
    })
  })
  await page.goto(server.url.href)
  const ready = await page.waitForFunction(() => {
    const { gfx } = window as unknown as Shown
    return gfx !== undefined && (gfx.failed !== undefined || (gfx.ready === true && (gfx.frames ?? 0) > 120))
  }, null, { timeout: 90_000 }).then(() => true, () => false)
  if (!ready) {
    problems++
    console.log('✗ no terminó de cargar en 90 s')
  }
  console.log(JSON.stringify(await page.evaluate(() => (window as unknown as Shown).gfx)))
  mkdirSync(output, { recursive: true })
  await page.screenshot({ path: join(output, 'escena.png') })
  await page.evaluate(() => { (window as unknown as Shown).pin?.(254, 0) })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(output, 'sala.png') })
  if (process.argv.includes('--armas')) {
    const from = Number(process.argv.find((a) => a.startsWith('--desde='))?.slice(8) ?? 1)
    const wanted = process.argv[process.argv.indexOf('--armas') + 1]?.split(',').map(Number).filter(Boolean) ?? []
    for (let item = from; item <= 75; item++) {
      if (wanted.length > 0 ? !wanted.includes(item) : item > 53 && item < 60) continue
      // Lo que no tiene modelo propio se ve igual: alcanza con uno.
      if ((item >= 10 && item <= 13) || item === 6 || item === 7 || item === 26 || item === 27 || (item >= 30 && item <= 34)) continue
      for (const aim of [0, 1]) {
        await page.evaluate(([i, a]) => { (window as unknown as Shown).pin?.(i!, a!) }, [item, aim])
        await page.waitForTimeout(700)
        await page.screenshot({ path: join(output, `mano-${String(item).padStart(2, '0')}${aim ? '-apuntando' : ''}.png`) })
      }
    }
  }
  if (process.argv.includes('--primera')) {
    // Un arma con esqueleto entera: sacarla, tirar, recargar con y sin bala, guardarla, correr, apuntar y tocar algo, y cómo entra
    // en 4:3 y 21:9. `--cadera=x,y,z,rx,ry,rz,ojo` y `--corriendo=x,y,z,rx,ry,rz` prueban otro encuadre sin compilar (`ArmSpec`).
    const flag = (name: string): number[] | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).split(',').map(Number)
    const spans: Record<number, number> = { 4: 1000, 54: 2800, 55: 2400, 57: 3200, 58: 3000, 5: 2000, 21: 2600, 22: 2000, 23: 2800, 24: 2400, 25: 3200, 52: 3000 }
    const call = (name: 'arm' | 'pin' | 'replay' | 'doing' | 'gesture', n: number[]): Promise<void> => page.evaluate(([f, v]) => { (window as unknown as Record<string, (...a: number[]) => void>)[f]?.(...v) }, [name, n] as const)
    for (const item of (process.argv[process.argv.indexOf('--primera') + 1] ?? '').split(',').map(Number)) {
      const reload = spans[item] ?? 2000
      const frame = async (): Promise<void> => {
        await call('pin', [item, 0])
        await page.waitForTimeout(900)
        const hip = flag('cadera'), run = flag('corriendo')
        if (hip) await call('arm', [item, 0, ...hip])
        if (run) await call('arm', [item, 1, ...run, 0])
      }
      await frame()
      const strips: [string, number, (k: number) => Promise<void>][] = [
        ['sacar', 12, (k) => call('doing', [item, 2, 700 * (k + 0.5) / 12, 0])],
        ['guardar', 4, (k) => call('doing', [item, 3, 200 * (k + 0.5) / 4, 0])],
        ['mirar', 12, (k) => call('doing', [item, 1, 2600 * (k + 0.5) / 12, 0])],
        ['tiro', 8, (k) => call('replay', [item, [0, 12, 25, 45, 70, 110, 170, 260][k]!, 2, 0])],
        ['tiro-apuntando', 8, (k) => call('replay', [item, [0, 12, 25, 45, 70, 110, 170, 260][k]!, 2, 1])],
        // La mano que va al cerrojo, lo abre, lo cierra y vuelve: con mira telescópica, mientras el arma baja del ojo.
        ['cerrojo', 20, (k) => call('replay', [item, 200 + 1100 * k / 19, 2, 0])],
        ['cerrojo-apuntando', 20, (k) => call('replay', [item, 200 + 1100 * k / 19, 2, 1])],
        ['recarga', 16, (k) => call('replay', [item, reload * (k + 0.4) / 16, 0, 0])],
        ['recarga-vacia', 16, (k) => call('replay', [item, reload * (k + 0.4) / 16, 1, 0])],
        // Con la vaina adentro y balas en el cargador: el rato en que el viejo sale y el nuevo entra.
        ['recarga-con-vaina', 8, (k) => call('replay', [item, reload * (0.40 + 0.045 * k), 3, 0])],
      ]
      // El arco: cinco tensiones en la cadera (ahí solo pasa al arrancar) y cinco apuntando, y sin flechas en las dos.
      const pulls = [0, 0.25, 0.5, 0.75, 1]
      if (item === 4) strips.push(['tension', 12, (k) => (k % 6 === 5 ? call('replay', [4, 0, 5, k > 5 ? 1 : 0]) : call('replay', [4, 1000 * pulls[k % 6]!, 4, k > 5 ? 1 : 0]))])
      const take = async (name: string, count: number, go: (k: number) => Promise<void>, wait: number): Promise<void> => {
        for (let k = 0; k < count; k++) {
          await go(k)
          await page.waitForTimeout(wait)
          await page.screenshot({ path: join(output, `primera-${String(k).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 88 })
        }
        Bun.spawnSync(['bash', '-c', `ffmpeg -v error -y -i '${output}/primera-%02d.jpg' -vf 'scale=640:-2,tile=4x${Math.ceil(count / 4)}:padding=3' -frames:v 1 '${output}/${item}-${name}.jpg' && rm '${output}'/primera-[0-9][0-9].jpg`])
      }
      const release = async (): Promise<void> => {
        await call('gesture', [item, 0, -1, 0, 0, 0, 70])
        await call('replay', [item, -1, 0, 0])
        await call('doing', [item, 0, -1, 0])
      }
      const speed = (n: number): Promise<void> => call('arm', [item, 2, n, 0, 0, 0, 0, 0, 0])
      // Varios encuadres separados por `;`: cada uno, en la cadera, apuntando y corriendo, en una sola lámina.
      const list = (name: string): number[][] => (process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? '').split(';').filter(Boolean).map((v) => v.split(',').map(Number))
      const hips = list('cadera'), runs = list('corriendo')
      if (hips.length > 1 || runs.length > 1) {
        for (let k = 0; k < Math.max(hips.length, runs.length); k++) {
          const hip = hips[Math.min(k, hips.length - 1)], run = runs[Math.min(k, runs.length - 1)]
          if (hip) await call('arm', [item, 0, ...hip])
          if (run) await call('arm', [item, 1, ...run, 0])
          for (const [n, aim, pace] of [[0, 0, 0], [1, 1, 0], [2, 0, 6]] as const) {
            await speed(pace)
            await call('pin', [item, aim])
            await page.waitForTimeout(650)
            await page.screenshot({ path: join(output, `prueba-${String(k * 3 + n).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 90 })
          }
          await speed(0)
        }
        Bun.spawnSync(['bash', '-c', `ffmpeg -v error -y -i '${output}/prueba-%02d.jpg' -vf 'scale=640:-2,tile=3x${Math.max(hips.length, runs.length)}:padding=3' -frames:v 1 '${output}/${item}-pruebas.jpg' && rm '${output}'/prueba-[0-9][0-9].jpg`])
        continue
      }
      const only = process.argv.find((a) => a.startsWith('--tiras='))?.slice(8).split(',')
      for (const [name, count, go] of strips) {
        if (only && !only.includes(name)) continue
        await release()
        await take(name, count, go, name === 'tension' ? 420 : 60)
      }
      await release()
      if (only) continue
      for (const [name, which] of [['tocar', 0], ['empujar', 1], ['forzar', 3]] as const) await take(name, 8, (k) => call('gesture', [item, which, [25, 60, 95, 130, 175, 230, 290, 380][k]! * (which === 3 ? 2.2 : 1), 700, 0, 0, 70]), 60)
      await release()
      await speed(6)
      await call('pin', [item, 0])
      await page.waitForTimeout(700)
      await take('correr', 8, async () => {}, 90)
      await speed(0)
      for (const [name, width, height] of [['16x9', 1280, 720], ['4x3', 960, 720], ['21x9', 1680, 720]] as const) {
        await page.setViewportSize({ width, height })
        if (name !== '16x9') {
          // La página toma el tamaño al empezar.
          await page.reload()
          await page.waitForFunction(() => ((window as unknown as Shown).gfx?.frames ?? 0) > 60, null, { timeout: 90_000 })
          await frame()
        }
        for (const aim of [0, 1]) {
          await call('pin', [item, aim])
          await page.waitForTimeout(700)
          await page.screenshot({ path: join(output, `${item}-${name}${aim ? '-mira' : ''}.jpg`), type: 'jpeg', quality: 90 })
        }
        if (item === 4) {
          await call('replay', [item, 1000, 4, 1])
          await page.waitForTimeout(500)
          await page.screenshot({ path: join(output, `${item}-${name}-tensado.jpg`), type: 'jpeg', quality: 90 })
        }
        // El cargador afuera y el cerrojo: donde más se acercan las manos al ojo.
        for (const part of [0.55, 0.76]) {
          await call('replay', [item, reload * part, 1, 0])
          await page.waitForTimeout(80)
          await page.screenshot({ path: join(output, `${item}-${name}-recarga-${Math.round(part * 100)}.jpg`), type: 'jpeg', quality: 90 })
        }
        await call('replay', [item, -1, 0, 0])
      }
    }
  }
  if (process.argv.includes('--multitud')) {
    // ms por cuadro de animar veinte personas, quietas o caminando y haciendo cosas: la mediana de siete tandas.
    for (const busy of [0, 1]) {
      const ms = await page.evaluate((b) => Array.from({ length: 7 }, () => { const at = performance.now(); (window as unknown as Shown).crowd?.(240, b); return (performance.now() - at) / 240 }).toSorted((x, y) => x - y)[3]!, busy)
      console.log(`veinte personas ${busy ? 'ocupadas' : 'sin hacer nada'}: ${ms.toFixed(3)} ms por cuadro`)
    }
  }
  if (process.argv.includes('--usar')) {
    // `--usar 60,8` los usa; `--que=1` los mira de cerca, 2 los saca, 3 los guarda, 4 los usa y lo cortan a la mitad.
    const spans: Record<number, number> = { 8: 2000, 28: 1000, 29: 4000, 53: 1500, 60: 2500, 61: 2500, 62: 600, 63: 1500, 64: 1500, 65: 1200, 72: 2000, 75: 2000 }
    const what = Number(process.argv.find((a) => a.startsWith('--que='))?.slice(6) ?? 0)
    // `--manos=0` mitones, como de fábrica; 1, guantes. `--persona=4`: de quién son los dedos.
    const person = Number(process.argv.find((a) => a.startsWith('--persona='))?.slice(10) ?? 0)
    const hands = Number(process.argv.find((a) => a.startsWith('--manos='))?.slice(8) ?? 0)
    for (const item of (process.argv[process.argv.indexOf('--usar') + 1] ?? '').split(',').map(Number)) {
      const span = what === 1 ? 2600 : what === 2 ? 520 : what === 3 ? 160 : (spans[item] ?? 2000)
      for (let k = 0; k < 12; k++) {
        await page.evaluate((n) => { (window as unknown as Shown).doing?.(...n) }, [item, what, span * (k + 0.5) / 12, hands, person])
        await page.waitForTimeout(k === 0 ? 450 : 55)
        await page.screenshot({ path: join(output, `usar-${String(k).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 86, clip: { x: 160, y: 90, width: 1120, height: 630 } })
      }
      Bun.spawnSync(['bash', '-c', `ffmpeg -v error -y -i '${output}/usar-%02d.jpg' -vf 'scale=480:-1,tile=4x3:padding=3' -frames:v 1 '${output}/uso-${item}-${what}.jpg' && rm '${output}'/usar-[0-9][0-9].jpg`])
    }
  }
  if (process.argv.includes('--filas')) {
    // Cada fila: `[acto, dato, objeto, desde, hasta]`; los actos, los de `PlayerAct` y los de `reel.blood`.
    const rows: Record<string, number[]> = {
      hacha: [1, 2, 2, 0, 0.8], pico: [1, 3, 15, 0, 0.9], 'pico-metal': [1, 3, 17, 0, 0.9], piedra: [1, 3, 1, 0, 0.8], machete: [1, 5, 20, 0, 0.7], lanza: [1, 5, 19, 0, 0.95],
      martillo: [1, 2, 14, 0, 0.6], 'hacha-metal': [1, 2, 16, 0, 0.8], antorcha: [1, 2, 18, 0, 0.8], 'hacha-aire': [1, 0, 2, 0, 0.8],
      lata: [3, 0, 60, 0, 2], carne: [3, 0, 75, 0, 2], cantimplora: [3, 0, 65, 0, 2], venda: [3, 0, 8, 0, 3], jeringa: [3, 0, 28, 0, 2], botiquin: [3, 0, 29, 0, 3], yodo: [3, 0, 53, 0, 2],
      tocar: [5, 0, 2, 0, 0.6], empujar: [6, 0, 52, 0, 0.6], levantar: [7, 0, 2, 0, 0.8], forzar: [8, 0, 15, 0, 1.2], asentar: [9, 0, 14, 0, 0.5], cortar: [3, 0, 60, 0, 1],
      morir: [20, 0, 2, 0, 1.6], herido: [21, 0, 2, 0, 0.6], correr: [22, 0, 2, 0, 1.6], saltar: [23, 0, 2, 0, 1.2], quieto: [22, 0, 2, -0.1, 0],
      // Doce momentos de la recarga entera; `dato` 1 = vacía.
      'cargar-pistola': [10, 1, 5, 0.04, 1.96], 'cargar-escopeta': [10, 1, 23, 0.04, 2.76], 'cargar-subfusil': [10, 1, 24, 0.04, 2.36], 'cargar-cerrojo': [10, 1, 25, 0.04, 3.16],
      'cargar-fusil': [10, 0, 52, 0.04, 2.96], 'cargar-ballesta': [10, 1, 21, 0.04, 2.56], 'cargar-cano': [10, 1, 22, 0.04, 1.96], 'cargar-arco': [10, 1, 4, 0.04, 1.1],
      'cargar-dos-canos': [10, 1, 54, 0.04, 2.76], 'cargar-sten': [10, 1, 55, 0.04, 2.36], 'cargar-caza': [10, 1, 57, 0.04, 3.16], 'cargar-sg553': [10, 1, 58, 0.04, 2.96],
      // Tensa, sostiene, suelta y recarga; se arrepiente; y tira la última.
      arco: [24, 0, 4, 0, 2.2], 'arco-afloja': [24, 1, 4, 0.5, 1.1], 'arco-ultima': [24, 2, 4, 0.9, 2],
    }
    const flag = (name: string, other: number): number => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? other)
    const some = process.argv[process.argv.indexOf('--filas') + 1]?.split(',').filter((name) => name in rows) ?? []
    const turns = (process.argv.find((a) => a.startsWith('--giros='))?.slice(8) ?? '0.7').split(',').map(Number)
    for (const name of some.length > 0 ? some : Object.keys(rows)) {
      const row = rows[name]!
      for (const [k, turn] of turns.entries()) {
        await page.evaluate((n) => { (window as unknown as Shown).reel?.(...n) }, [...row, flag('posturas', 0), turn, flag('lado', 0), flag('persona', 0), flag('ropa', 0), flag('mira', 0)])
        await page.waitForTimeout(450)
        await page.screenshot({ path: join(output, `fila-${name}${turns.length > 1 ? `-${k}` : ''}.jpg`), type: 'jpeg', quality: 86 })
      }
    }
  }
  if (process.argv.includes('--lamina')) {
    const some = process.argv[process.argv.indexOf('--lamina') + 1]?.split(',').map(Number).filter(Boolean) ?? []
    const all = Array.from({ length: 75 }, (_, k) => k + 1).filter((item) => (item <= 53 || item >= 60) && (some.length === 0 || some.includes(item)))
    // La primera vuelta los baja; la segunda los mira.
    for (const wait of [some.length > 0 ? 200 : 40, 130]) {
      for (const [k, item] of all.entries()) {
        await page.evaluate((i) => { (window as unknown as Shown).pin?.(i, 0) }, item)
        await page.waitForTimeout(wait)
        // Las manos ocupan el cuarto de abajo a la derecha.
        if (wait === 130) await page.screenshot({ path: join(output, `lamina-${String(k).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 88, clip: { x: 560, y: 220, width: 660, height: 500 } })
      }
    }
    const wide = Math.min(all.length, 9)
    Bun.spawnSync(['bash', '-c', `ffmpeg -v error -y -i '${output}/lamina-%02d.jpg' -vf 'scale=330:-1,tile=${wide}x${Math.ceil(all.length / wide)}:padding=3' -frames:v 1 '${output}/lamina.jpg' && rm '${output}'/lamina-[0-9]*.jpg`])
    console.log('en la lámina, por renglón:', all.join(' '))
  }
  if (process.argv.includes('--guardias')) {
    const views = ['vigia', 'soldado', 'pesado', 'a-30-m', 'a-60-m', 'armas', 'armas-de-costado', 'doce-jugadores', 'doce-guardias', 'personas', 'personas-vestidas', 'vendedores']
    // `--vistas personas,soldado`: solo esas.
    const some = process.argv.includes('--vistas') ? process.argv[process.argv.indexOf('--vistas') + 1]?.split(',') : undefined
    for (const [i, name] of views.entries()) {
      if (some && !some.includes(name)) continue
      await page.evaluate((which) => { (window as unknown as Shown).look?.(which) }, i + 1)
      await page.waitForTimeout(i < 3 ? 6000 : 3500)
      // Tres momentos: la mano que recarga y las piernas que corren no paran quietas.
      for (const moment of [1, 2, 3]) {
        await page.screenshot({ path: join(output, `guardias-${name}-${moment}.png`) })
        await page.waitForTimeout(350)
      }
      console.log(name, JSON.stringify(await page.evaluate(() => (window as unknown as Shown).gfx)))
    }
  }
  if (process.argv.includes('--golpes')) {
    // Contacto y cadencia de `amon.game.swing_of`; `ends`: 0 sigue de largo, 1 clavado, 2 rebota, 11 el revés del machete.
    const tools: Record<number, [string, number, number, number[]]> = {
      1: ['piedra', 240, 900, [2]], 2: ['hacha', 290, 800, [0, 1]], 14: ['martillo', 230, 600, [2]], 15: ['pico', 370, 900, [2]],
      16: ['hacha-metal', 280, 800, [1]], 17: ['pico-metal', 370, 900, [2]], 18: ['antorcha', 250, 900, [2]], 19: ['lanza', 280, 1000, [0]],
      20: ['machete', 180, 700, [1, 10]],
    }
    const chosen = process.argv[process.argv.indexOf('--golpes') + 1]?.split(',').map(Number).filter(Boolean) ?? []
    for (const [id, tool] of Object.entries(tools)) {
      if (chosen.length > 0 && !chosen.includes(Number(id))) continue
      const [name, contact, total, ends] = tool
      for (const end of ends) {
        const times = [0, contact * 0.3, contact * 0.62, contact * 0.8, contact * 0.92, contact, contact + 35, contact + 85, contact + 150, contact + 230, contact + 320, total - 30]
        const files: string[] = []
        for (const [k, ms] of times.entries()) {
          await page.evaluate(([i, t, e]) => { (window as unknown as Shown).freeze?.(i!, t!, e!) }, [Number(id), ms, end])
          await page.waitForTimeout(k === 0 ? 600 : 90)
          const path = join(output, `golpe-${name}-${end}-${String(k).padStart(2, '0')}.png`)
          await page.screenshot({ path })
          files.push(path)
        }
        Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', join(output, `golpe-${name}-${end}-%02d.png`), '-vf', 'scale=480:-1,tile=4x3:padding=4', '-frames:v', '1', join(output, `tira-${name}-${end}.png`)])
        for (const file of files) await Bun.file(file).delete()
      }
    }
  }
  if (process.argv.includes('--recargas')) {
    // `reload_ms` de `amon.game.weapon_of`. Clase 0 = con balas adentro, 1 = vacía, 2 = un tiro.
    const guns: Record<number, [string, number]> = { 4: ['arco', 1000], 5: ['pistola', 2000], 21: ['ballesta', 2600], 22: ['cano', 2000], 23: ['escopeta', 2800], 24: ['subfusil', 2400], 25: ['cerrojo', 3200], 52: ['fusil', 3000] }
    const chosen = process.argv[process.argv.indexOf('--recargas') + 1]?.split(',').map(Number).filter(Boolean) ?? []
    const kinds = process.argv.find((a) => a.startsWith('--clases='))?.slice(9).split(',').map(Number) ?? [0, 1, 2]
    const box = { x: 320, y: 180, width: 960, height: 540 }
    for (const [id, [name, reload]] of Object.entries(guns)) {
      if (chosen.length > 0 && !chosen.includes(Number(id))) continue
      for (const kind of kinds) {
        const shot = kind === 2
        const times = shot ? (Number(id) === 25 ? [0, 20, 60, 200, 350, 450, 560, 640, 760, 850, 1000, 1200] : [0, 10, 20, 35, 50, 70, 90, 115, 140, 180, 230, 300])
          : Array.from({ length: 16 }, (_, k) => Math.round(reload * (k * 0.0645 + 0.02)))
        await page.evaluate(([i, k]) => { (window as unknown as Shown).replay?.(i!, 0, k!, 0) }, [Number(id), kind])
        await page.waitForTimeout(500)
        for (const [k, ms] of times.entries()) {
          await page.evaluate(([i, t, c]) => { (window as unknown as Shown).replay?.(i!, t!, c!, 0) }, [Number(id), ms, kind])
          await page.waitForTimeout(60)
          await page.screenshot({ path: join(output, `accion-${String(k).padStart(2, '0')}.png`), clip: box })
        }
        Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', join(output, 'accion-%02d.png'), '-vf', `scale=480:-1,tile=4x${times.length / 4}:padding=4`, '-frames:v', '1', join(output, `recarga-${name}-${kind}.png`)])
        for (const k of times.keys()) await Bun.file(join(output, `accion-${String(k).padStart(2, '0')}.png`)).delete()
      }
    }
  }
  if (process.argv.includes('--gestos')) {
    // En el orden del enum `Gesture`, con los momentos a mirar; `forzar` suelta la tapa a los 800 ms.
    const gestures: [string, number[]][] = [
      ['tocar', [15, 35, 60, 85, 110, 140, 170, 205, 240, 275, 310, 345]],
      ['empujar', [15, 40, 65, 90, 125, 165, 205, 250, 285, 320, 360, 400]],
      ['levantar', [20, 50, 80, 105, 135, 170, 210, 240, 280, 350, 400, 450]],
      ['forzar', [40, 90, 130, 155, 185, 245, 330, 370, 405, 460, 575, 640, 790, 825, 860, 900, 940, 985, 1030, 1090]],
      ['asentar', [15, 35, 60, 85, 110, 135, 160, 185, 210, 235, 260, 285]],
    ]
    const flag = (name: string): string | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
    const items = (process.argv[process.argv.indexOf('--gestos') + 1] ?? '').split(',').filter((v) => /^\d+$/.test(v)).map(Number)
    const only = flag('cuales')?.split(',')
    const aim = process.argv.includes('--apuntando') ? 1 : 0
    const calm = process.argv.includes('--calma') ? 1 : 0
    // El campo de visión del mundo no cambia el de las manos, pero hay que verlo.
    const shapes: [string, number, number, number][] = process.argv.includes('--bordes') ? [['4x3', 960, 720, 60], ['21x9', 1680, 720, 110]] : [['', 1280, 720, 75]]
    // Las poses que se están probando: `[gesto, momento, pose, mano, dedos, palma, antebrazo]`, como `keys_of`.
    const trying = flag('poses')
    const tried = trying === undefined ? [] : await Bun.file(trying).json() as [number, number, number, ...number[][]][]
    for (const [shape, width, height, fov] of shapes) {
      await page.setViewportSize({ width, height })
      if (shape) {
        // La página toma el tamaño al empezar.
        await page.reload()
        await page.waitForFunction(() => ((window as unknown as Shown).gfx?.frames ?? 0) > 120, null, { timeout: 90_000 })
      }
      for (const item of items.length > 0 ? items : [0, 2, 5, 28]) {
        for (const [which, [name, times]] of gestures.entries()) {
          if (only && !only.includes(name)) continue
          await page.evaluate(() => { (window as unknown as Shown).hand?.(0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0) })
          for (const [gesture, slot, pose, ...rest] of tried) {
            if (gesture === which) await page.evaluate((n) => { (window as unknown as Shown).hand?.(...n) }, [gesture, slot, pose, ...rest.flat()])
          }
          const base = `${name}-${item}${shape && `-${shape}`}${aim ? '-apuntando' : ''}${calm ? '-calma' : ''}`
          const files: string[] = []
          for (const [k, ms] of times.entries()) {
            await page.evaluate((n) => { (window as unknown as Shown).gesture?.(...n) }, [item, which, ms, 800, aim, calm, fov])
            await page.waitForTimeout(k === 0 ? 500 : 70)
            const path = join(output, `${base}-${String(k).padStart(2, '0')}.png`)
            await page.screenshot({ path })
            files.push(path)
          }
          Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', join(output, `${base}-%02d.png`), '-vf', `scale=480:-1,tile=4x${times.length / 4}:padding=4`, '-frames:v', '1', join(output, `tira-${base}.png`)])
          for (const file of files) await Bun.file(file).delete()
        }
      }
    }
  }
  console.log(`capturas en ${output} · ${problems} problemas`)
  await browser.close()
  await server.stop(true)
  process.exit(problems === 0 ? 0 : 1)
}

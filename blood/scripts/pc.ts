/**
 * Mide el juego en otra computadora de la red, con su placa: acá se sirve y allá se abre un enlace. En Windows anda el
 * reloj de la placa, así que dice cuánto tarda cada pasada; en una Mac, no.
 *
 *   bun blood/scripts/pc.ts antes=/tmp/antes ahora=blood/dist/client [--puerto 28950] [--salida /tmp/amon-pc]
 *
 * Después, en la otra: `http://<esta>:28950/ahora/?volar=1&calidad=high&limpio=1&medir=ahora`. Se le puede sumar
 *   &partes        el tiempo de cada material y de cada pase        &fotos     capturas con el reloj clavado, sin medir
 *                  `&partes=corte`, solo sus vértices (se pinta un píxel); `&niveles` separa las copias por triángulos de la malla, o sea por
 *                  nivel de detalle; `&cuadros=200`, más cuadros para promediar
 *   &vistas=noche  un patio con faroles y antorcha; `sitio`, un edificio
 *   &benchmark=1&tramos=noche&momentos=0.1,0.5    en lugar de `&volar=1`: esos momentos, de 0 a 1, de los tramos de la prueba de rendimiento, quietos
 *                  `&volando=0.5`: en vez de quietos, van y vienen medio segundo por el tramo. Hace falta para lo que solo cuesta al moverse
 *   &subir=no      las listas de copias no se suben mientras se mide (la imagen se rompe); `nuevo`, `entero`, `chorro` y `fijo` son otras formas
 *                  de subirlas. En la cola, `subir:no`
 *   &huesos=no     lo mismo con los huesos de los cuerpos; `juntos`, todos en una sola escritura por cuadro
 *   &uso=estatico  todos los búferes de vértices como `STATIC_DRAW`, para las versiones de antes de la ronda 4
 *   &reparto       los triángulos de cada material                  &pantalla=2560x1440   &vistas=camino,nieve   &rato=1200
 *   &parte=0.77    dibuja a esa parte del lado (en la cola: `parte:0.77`)
 *   &ajustes=6:2   cambia opciones ya adentro, por número (`Opt`)
 *   &techo=sombras,arboles,lado:0.5    cuánto baja el cuadro sin cada sistema (`SYSTEMS` en `pc_pagina.js`; juntos, `arboles+pasto`; un
 *                  programa, `=roca`) o a menos resolución. `corte`: se pinta un píxel, queda lo que cuestan los vértices. `vacio`: cada
 *                  dibujo con un solo triángulo, queda lo que cuesta mandar las órdenes (y los pases de pantalla). `&sin=` deja toda la medición así
 *                  `@139=0`: con otro valor en ese número del bloque `Frame` (su lugar en bytes, en `gfx/pruebas/simulado.ts`, dividido por 4). 139 = 0,
 *                  sin leer la sombra del sol; 549 = 0, sin buscar quién tapa. `#` separa repeticiones: `@139=0%231,@139=0%232`. Al alternar en
 *                  la misma carga se distinguen 0,05 ms; entre dos cargas iguales hay hasta 0,3
 *   &capas         cuántas veces se pinta cada píxel, en total y por programa
 *   &correr=300    corre 300 m con el ritmo del monitor y cuenta los tirones, en vez de medir vistas
 *   &cambio=nombre prueba un cambio de shader sin compilar: `--cambios carpeta` tiene un `nombre.json` con ternas
 *                  [parte del nombre del programa, texto, reemplazo]; con &cola=otra,otra sigue solo con las demás
 *                  `&cola=version:ahora,version:antes:2` sigue con otra versión; el resultado se llama `ahora` y `antes-2`
 * Con `&partes`, el `.json` dice en `orders` cuántos dibujos hizo cada programa. Trae también `compiled`: de cada programa, cuánto tardó en compilar y en qué momento estuvo.
 * Los números y las capturas quedan en `--salida`; `--ver nombre,nombre` los compara.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { staticPath } from '../../server/src/http.ts'
import type { World } from '../mundo/index.ts'
import type { Place } from './lugares.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args[at + 1] ?? fallback
}
const out = resolve(option('salida', '/tmp/amon-pc'))
mkdirSync(out, { recursive: true })

interface Row { wall: number; cpu: number; cpu95: number; gpu: number; gpu95?: number; frames: number; parts?: Record<string, number> }
interface Report { card: string; load: number; rows: Record<string, Row>; stats: Record<string, { calls: number; triangles: number }> }

/** Dos o más mediciones, vista por vista; con `--partes`, también pasada por pasada. */
async function compare(asked: readonly string[]): Promise<void> {
  // Lo que todavía no llegó se saltea.
  const names = (await Promise.all(asked.map(async (name) => await Bun.file(join(out, `${name}.json`)).exists() ? [name] : []))).flat()
  const reports = await Promise.all(names.map(async (name) => await Bun.file(join(out, `${name}.json`)).json() as Report))
  console.log(names.join(' | '))
  console.log(reports[0]?.card ?? '')
  const totals = new Map<string, number[]>()
  for (const view of Object.keys(reports[0]?.rows ?? {})) {
    const rows = reports.map((r) => r.rows[view])
    console.log(`${view.padEnd(12)} ${rows.map((r, i) => r ? `${(1000 / r.wall).toFixed(0).padStart(4)} fps · placa ${r.gpu.toFixed(2)} (${(r.gpu95 ?? 0).toFixed(1)}) · proc ${r.cpu.toFixed(2)} (${r.cpu95.toFixed(1)}) · ${reports[i]?.stats[view]?.calls ?? 0} dib · ${((reports[i]?.stats[view]?.triangles ?? 0) / 1e6).toFixed(2)} M` : '—').join('   |   ')}`)
    rows.forEach((r, i) => { for (const [part, ms] of Object.entries(r?.parts ?? {})) { const line = totals.get(part) ?? names.map(() => 0); line[i] = (line[i] ?? 0) + ms / Object.keys(reports[i]?.rows ?? {}).length; totals.set(part, line) } })
  }
  for (const [part, line] of [...totals].sort((a, b) => Math.max(...b[1]) - Math.max(...a[1])).slice(0, Number(option('cuantas', '40')))) console.log(`   ${line.map((ms) => ms.toFixed(3).padStart(7)).join(' ')}  ${part}`)
}

if (args.includes('--ver')) {
  await compare(option('ver', '').split(','))
  process.exit(0)
}

const versions = new Map(args.filter((a) => /^[\w-]+=/.test(a)).map((a) => [a.slice(0, a.indexOf('=')), resolve(a.slice(a.indexOf('=') + 1))]))
const first = [...versions.values()][0]
if (!first) throw new Error('falta qué servir: nombre=carpeta')
process.env['AMON_CLIENT'] = first
const { createWorld, heightAt, sitesOf } = await import('../mundo/index.ts')
const { findViews } = await import('../../tools/medir/src/capturas.ts')
const { biomeViews, isBiome, road, sizeOf } = await import('./lugares.ts')

/** Una vista con hora propia, piezas puestas (`stand`) y algo en la mano. */
interface Scene extends Place { day?: number; stand?: number[][]; hold?: number }
/** Lo más caro de noche: un patio con paredes y ocho faroles con sombra, y la antorcha en la mano. */
function nightYard(world: World): Scene {
  const place = biomeViews(world, 'templado')[0]!
  const [ahead, side] = [[-Math.sin(place.yaw), -Math.cos(place.yaw)], [Math.cos(place.yaw), -Math.sin(place.yaw)]] as const
  const stand: number[][] = []
  for (let i = 0; i < 12; i++) {
    const [far, across] = [4 + Math.floor(i / 4) * 3.4, (i % 4 - 1.5) * 3.2]
    const [x, z] = [place.x + ahead[0] * far + side[0] * across, place.z + ahead[1] * far + side[1] * across]
    // Farol prendido (41, estado 8) o pared de piedra (2, nivel 3).
    stand.push(i % 3 === 2 ? [700 + i, 2, 3, x, heightAt(world, x, z), z, place.yaw, 0] : [700 + i, 41, 0, x, heightAt(world, x, z), z, 0, 8])
  }
  return { ...place, name: 'noche', day: 0.98, stand, hold: 18 }
}
/** Un edificio grande, de cerca y de día. */
function building(world: World): Scene {
  const site = sitesOf(world).find((s) => s.kind === 2) ?? sitesOf(world)[0]!
  const at = (yaw: number): Scene => {
    const [x, z] = [site.x + Math.sin(yaw) * (site.radius + 6), site.z + Math.cos(yaw) * (site.radius + 6)]
    return { name: 'sitio', x, y: Math.max(heightAt(world, x, z), 0) + 1.65, z, yaw, pitch: 0.02 }
  }
  return at(0.6)
}

const known = new Map<string, Scene[]>()
/** Buscar las vistas tarda; se guardan por mundo. */
function viewsOf(seed: number, map: string, wanted: readonly string[]): Scene[] {
  const key = `${seed}:${map}:${wanted.join()}`
  const found = known.get(key)
  if (found) return found
  const world = createWorld({ seed, size: sizeOf(map) })
  const fixed = [road(world), ...findViews(world)]
  const views: Scene[] = wanted.flatMap((name) => name === 'noche' ? [nightYard(world)] : name === 'sitio' ? [building(world)] : isBiome(name) ? biomeViews(world, name).slice(0, 1) : fixed.filter((v) => v.name === name))
  known.set(key, views)
  return views
}
const USUAL = 'camino,bosque,pradera,playa,templado,arido,tundra,nieve'
viewsOf(7, '4096', USUAL.split(','))

const LARGEST = 32 * 1024 * 1024
/** Escucha en la red: que nadie pueda llenar el disco. */
let room = 400
const server = Bun.serve({
  port: Number(option('puerto', '28950')), hostname: '0.0.0.0', maxRequestBodySize: LARGEST,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/__vistas.json') {
      const wanted = (url.searchParams.get('vistas') || USUAL).split(',').slice(0, 20)
      return Response.json({ views: viewsOf(Number(url.searchParams.get('semilla') ?? 7) >>> 0, url.searchParams.get('mapa') ?? '4096', wanted) })
    }
    const kept = /^\/__salida\/([\w.-]+)$/.exec(decodeURIComponent(url.pathname))?.[1]
    if (kept && request.method === 'POST' && room-- > 0 && /^\w[\w-]*\.(?:json|png)$/.test(kept)) {
      await Bun.write(join(out, kept), await request.arrayBuffer())
      console.log(`llegó ${kept}`)
      return new Response('ok')
    }
    if (url.pathname === '/__medir.js') return new Response(Bun.file(join(import.meta.dir, 'pc_pagina.js')), { headers: { 'cache-control': 'no-store' } })
    const [, name = '', rest = ''] = /^\/([\w-]+)(\/.*)$/.exec(url.pathname) ?? []
    const folder = versions.get(name)
    const path = folder ? staticPath(folder, rest) : null
    const file = path === null ? null : Bun.file(path)
    if (!file || !await file.exists()) return new Response('No existe', { status: 404 })
    if (rest !== '/') return new Response(file, { headers: { 'cache-control': 'no-cache' } })
    const change = url.searchParams.get('cambio') ?? ''
    const list = /^[\w-]+$/.test(change) && args.includes('--cambios') ? await Bun.file(join(resolve(option('cambios', '')), `${change}.json`)).json() as unknown : []
    const extra = `<script>window.__cambios = ${JSON.stringify(list).replaceAll('<', '\\u003c')}</script><script src="/__medir.js"></script>`
    return new Response((await file.text()).replace('<div id="app">', () => `${extra}<div id="app">`), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
  },
})
console.log(`http://localhost:${server.port}/{${[...versions.keys()].join()}}/?volar=1&calidad=high&limpio=1&medir=<nombre>`)

/**
 * Dónde pone el servidor de TypeScript las cajas de chatarra y los recicladores de cada sitio, para dos semillas, si se lo
 * hace correr sobre el mundo de Blood: todo lo que él pide a `@amon/shared/worldgen` lo contesta `blood/mundo`.
 * Desde la raíz del repo: `bun blood/golden/gen/sites-extra.ts [salida]`.
 *
 * `place_site_pieces semilla lado = cantidad` y, por cada pieza, `lugar pieza nivel vida x y z yaw`.
 */
import * as mundo from '../../mundo/index.ts'
import { f } from './formato.ts'

// Antes de cargar el servidor: así genera sectores, alturas y agua con las mismas funciones que el mundo que recibe. De los
// lugares ve solo los monumentos: los parajes no existen en TypeScript, y van después en la lista.
const sitesOf = (world: mundo.World): mundo.Site[] => mundo.sitesOf(world).filter(({ kind }) => mundo.SITE_KINDS.indexOf(kind) < 6)
Bun.plugin({ name: 'mundo de Blood', setup(build) { build.module('@amon/shared/worldgen', () => ({ exports: { ...mundo, sitesOf }, loader: 'object' })) } })
const { GameServer } = await import('../../../server/src/game/server.ts')

const output = process.argv[2] ?? new URL('../casos/sites-extra.txt', import.meta.url).pathname
const lines: string[] = ['# Lo escribe golden/gen/sites-extra.ts: ahí dice qué es cada caso.']

for (const seed of [7, 2024]) {
  const size = 2048
  const { core } = new GameServer(
    { name: '', maxPlayers: 5, password: '', pvp: true, gatherRate: 1, dayLength: 60, kit: 'normal', admins: [] },
    { world: mundo.createWorld({ seed, size }), store: null, now: 0, random: () => 0.5 },
  )
  const placed = [...core.pieces.values()].flatMap(({ piece, tier, hp, pos, yaw, extra }) =>
    extra.spot === undefined ? [] : [[extra.spot, piece, tier, hp, f(pos.x), f(pos.y), f(pos.z), f(yaw)].join(' ')])
  lines.push(`place_site_pieces ${seed} ${size} = ${placed.length} ${placed.join(' ')}`)
}
await Bun.write(output, `${lines.join('\n')}\n`)

/**
 * Dónde pone hoy el servidor las cajas de chatarra y los recicladores de cada sitio, para dos semillas.
 * Desde la raíz del repo: `bun blood/golden/gen/sites-extra.ts [salida]`.
 *
 * `place_site_pieces semilla lado = cantidad` y, por cada pieza, `lugar pieza nivel vida x y z yaw`.
 */
import { createWorld } from '../../../shared/src/worldgen/index.ts'
import { GameServer } from '../../../server/src/game/server.ts'
import { f } from './formato.ts'

const output = process.argv[2] ?? new URL('../casos/sites-extra.txt', import.meta.url).pathname
const lines: string[] = ['# Lo escribe golden/gen/sites-extra.ts: ahí dice qué es cada caso.']

for (const seed of [7, 2024]) {
  const size = 2048
  const { core } = new GameServer(
    { name: '', maxPlayers: 5, password: '', pvp: true, gatherRate: 1, dayLength: 60, kit: 'normal', admins: [] },
    { world: createWorld({ seed, size }), store: null, now: 0, random: () => 0.5 },
  )
  const placed = [...core.pieces.values()].flatMap(({ piece, tier, hp, pos, yaw, extra }) =>
    extra.spot === undefined ? [] : [[extra.spot, piece, tier, hp, f(pos.x), f(pos.y), f(pos.z), f(yaw)].join(' ')])
  lines.push(`place_site_pieces ${seed} ${size} = ${placed.length} ${placed.join(' ')}`)
}
await Bun.write(output, `${lines.join('\n')}\n`)

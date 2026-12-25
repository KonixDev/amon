# AMON

Supervivencia multijugador en primera persona, en un archipiélago frío del Atlántico Sur. En construcción: hay mundo determinista, reglas compartidas y servidor de juego; la página todavía muestra solo el mapa.

```sh
bun install
bun start          # http://localhost:28900 y las IP de la red local
```

La primera vez se crea `data/server.json` con una semilla al azar; la partida queda al lado, en `data/world.sqlite`, y sus copias en `data/backups/` (una por hora, quedan 5).

| En `server.json` | Qué es |
|---|---|
| `name`, `port`, `maxPlayers`, `password` | nombre, puerto (28900), tope de jugadores y clave (vacía = sin clave) |
| `seed`, `size` | el mundo; tamaño 2048, 4096 u 8192. No se cambian en una partida empezada: el servidor avisa y no abre |
| `pvp`, `gatherRate`, `dayLength` | daño entre jugadores, multiplicador de recursos y minutos que dura un día |
| `admins` | identidades de los administradores: las muestra la consola cuando alguien entra |
| `bots` | reservado para la etapa 3 |

Banderas: `--port --data --name --seed --size --day-length`. También `AMON_SEED`, `AMON_SIZE`, `AMON_PORT`, `AMON_NAME`, `AMON_MAX_PLAYERS` y `AMON_DATA`; `AMON_NO_CLIENT=1` no construye la página. Al crear la partida, lo que se pida así queda en `server.json`.

Órdenes en la consola, o en el chat con `/` si sos administrador: `players`, `say <mensaje>`, `save`, `time <hora>`, `give <jugador> <objeto> [cantidad]`, `kick <jugador> [motivo]`, `ban <jugador> [motivo]`. En la consola, además, `stop`.

| Comando | Qué hace |
|---|---|
| `bun run dev` | servidor con recarga |
| `bun test` | tests |
| `bun run typecheck` | tipos |
| `bun run build` | construye el cliente |
| `bun run test:browser` | compara el mundo en Bun y en Chromium (una vez: `bunx playwright install chromium`) |

Qué es el juego: [docs/DISENO.md](docs/DISENO.md). Contratos entre módulos: [docs/CONTRATOS.md](docs/CONTRATOS.md).

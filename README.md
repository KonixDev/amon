# AMON

Supervivencia multijugador en primera persona, en un archipiélago frío del Atlántico Sur. En construcción: se entra, se junta madera, se construye y se pelea; faltan la fabricación, los animales y los monumentos.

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
| `kit` | con qué se entra: `normal` (piedra, antorcha y una venda) o `prueba` (armas, plano y materiales) |
| `upkeep` | si lo construido pide mantenimiento (`true`); se guarda, las reglas llegan con el armario |
| `admins` | identidades de los administradores: las muestra la consola cuando alguien entra |
| `guards` | guardias en los sitios (`true`); solo en el servidor de Blood, que también los apaga con `--guards false` o `AMON_GUARDS=false` |
| `bots` | reservado para la etapa 3 |

Con muchos jugadores y mapa grande (8192) el terreno cargado ocupa hasta ~510 MB.

Banderas: `--port --data --name --seed --size --day-length --kit`. También `AMON_SEED`, `AMON_SIZE`, `AMON_PORT`, `AMON_NAME`, `AMON_MAX_PLAYERS`, `AMON_KIT` y `AMON_DATA`; `AMON_NO_CLIENT=1` no construye la página. Al crear la partida, lo que se pida así queda en `server.json`.

Órdenes en la consola, o en el chat con `/` si sos administrador: `players`, `say <mensaje>`, `save`, `time <hora>`, `give <jugador> <objeto> [cantidad]`, `kick <jugador> [motivo]`, `ban <jugador> [motivo]`; en el servidor de Blood, también `tp <jugador> <x> <z>`, `tp <jugador> <sitio> [metros]` y `guards [sitio]` (cuántos hay en pie y despiertos). En la consola, además, `stop`.

| Comando | Qué hace |
|---|---|
| `bun run dev` | servidor con recarga |
| `bun run dist:win` | instalador de Windows y `amon-server.exe`, en `dist/`. Ver [desktop/README.md](desktop/README.md) |
| `bun run desktop` | el programa de escritorio en esta máquina, sin empaquetar |
| `bun test` | tests |
| `bun run typecheck` | tipos |
| `bun run build` | construye el cliente |
| `bun run test:browser` | compara el mundo en Bun y en Chromium (una vez: `bunx playwright install chromium`) |
| `bun run e2e` | servidor real y dos Chrome con perfiles separados: verse, talar, construir, pelear, morir, juntar la bolsa, reiniciar el servidor (cierre normal y `kill -9`), clave, servidor lleno y entrar por la IP de la red. Menos de un minuto; `bun run e2e puerta` corre una sola |
| `bun run medir` | de «Entrar» a jugable y KB recibidos en 4096 y 8192, y cuadros por segundo corriendo. `--metros 2000` hace la corrida entera, unos 6 minutos |

`e2e` y `medir` necesitan Google Chrome y una placa de video, así que se corren a mano y no en CI, donde no hay GPU. `medir` va solo: cualquier otra cosa andando ensucia el número. Dejan capturas y resultados en `tools/e2e/salida/` y `tools/medir/salida/` (fuera de git).

Qué es el juego: [docs/DISENO.md](docs/DISENO.md). Contratos entre módulos: [docs/CONTRATOS.md](docs/CONTRATOS.md).

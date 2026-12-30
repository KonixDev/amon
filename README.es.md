# AMON

[English](README.md)

Supervivencia multijugador en primera persona, de código abierto, en un archipiélago frío del Atlántico Sur.

El juego activo está escrito en [Blood](https://github.com/anomalyco/blood) (`blood/`): compila a un servidor nativo autoritativo y a un cliente en WebAssembly + WebGL2 sin motor gráfico externo. Genera mundos deterministas de 2 a 8 km por sectores de 64 × 64 m con cuatro biomas (templado, árido, tundra y nieve), monumentos y parajes, cuevas, fauna, guardias armados, tarjetas y eventos, supervivencia por temperatura/hambre/sed, fabricación con mesas y planos, construcción modular con estabilidad y armario, equipos, audio posicional grabado e iluminación con rebotes en tiempo real.

El TypeScript de `shared/`, `server/` y `client/` queda congelado como referencia de las etapas 1 y 2.

![Vista del archipiélago en AMON](docs/capturas/world-vista.webp)

| Exploración en primera persona | Estación de tren |
| --- | --- |
| ![Fusil en primera persona frente al avión caído](docs/capturas/plane-crash.webp) | ![Monumento estación de tren](docs/capturas/rail-station.webp) |

| Base de noche con luz de rebote | Cuevas subterráneas |
| --- | --- |
| ![Interior de base de piedra y madera de noche](docs/capturas/base-night.webp) | ![Cueva iluminada con antorcha](docs/capturas/cave-torch.webp) |

![Mapa del archipiélago 4×4 km](docs/capturas/map-overview.webp)

## Jugar en local (versión Blood, el juego completo)

Hace falta [Bun](https://bun.sh/) `1.5.0`, **Blood `0.0.23`** ([releases de anomalyco/blood](https://github.com/anomalyco/blood/releases), en `PATH`, en `~/.blood/toolchains/0.0.23/blood` o con `AMON_BLOOD=/ruta/a/blood`), Clang 16 o más nuevo y `wasm-ld` (`brew install lld` en macOS, `clang-18` + `lld-18` en Ubuntu).

```sh
bun install
bun blood/scripts/build.ts                                    # arma el cliente WASM + WebGL2 en blood/dist/client/
blood/scripts/blood.sh build amon.server.main -o dist/amon-server
AMON_CLIENT=blood/dist/client ./dist/amon-server --data ./data
```

Abrí `http://localhost:28900/` (o la IP de la red local) en Chrome/Chromium. Parámetros útiles: `/?volar=1` para volar libre y `/?benchmark=1` para la prueba de rendimiento.

Más detalles de Blood, pruebas visuales y herramientas: [blood/README.md](blood/README.md).

## Jugar en local (referencia TypeScript, solo Bun)

Para probar sin instalar Blood ni LLVM el prototipo congelado de las etapas 1 y 2 (sin biomas, fauna, guardias, cuevas ni monumentos):

```sh
bun install
bun start          # http://localhost:28900 y las IP de la red local
```

## Configuración del servidor y órdenes

La primera vez se crea `data/server.json` con una semilla al azar; la partida queda al lado, en `data/world.sqlite`, y sus copias en `data/backups/` (una por hora, quedan 5).

| En `server.json` | Qué es |
|---|---|
| `name`, `port`, `maxPlayers`, `password` | nombre, puerto (`28900`), tope de jugadores y clave (vacía = sin clave) |
| `seed`, `size` | el mundo; tamaño `2048`, `4096` u `8192`. No se cambian en una partida empezada: el servidor avisa y no abre |
| `pvp`, `gatherRate`, `dayLength` | daño entre jugadores, multiplicador de recursos y minutos que dura un día |
| `kit` | con qué se entra: `normal` (piedra, antorcha y una venda) o `prueba` (armas, plano y materiales) |
| `upkeep` | si lo construido pide mantenimiento (`true`); se gestiona con el armario de herramientas |
| `admins` | identidades de los administradores: las muestra la consola cuando alguien entra |
| `guards` | guardias en los sitios (`true`); solo en el servidor de Blood, que también los apaga con `--guards false` o `AMON_GUARDS=false` |
| `events`, `dropMin`, `dropMax`, `crateMin`, `crateMax`, `eventSpeed` | calendario y ritmo de eventos (solo servidor Blood) |

Con muchos jugadores y mapa grande (`8192`) el terreno cargado ocupa hasta ~510 MB.

Banderas: `--port --data --name --seed --size --day-length --kit` (y `--guards` en Blood). También `AMON_SEED`, `AMON_SIZE`, `AMON_PORT`, `AMON_NAME`, `AMON_MAX_PLAYERS`, `AMON_KIT`, `AMON_DATA`, `AMON_GUARDS` y `AMON_CLIENT` (Blood); `AMON_NO_CLIENT=1` no construye la página en el servidor TypeScript. Al crear la partida, lo que se pida así queda en `server.json`.

Órdenes en la consola, o en el chat con `/` si sos administrador: `players`, `say <mensaje>`, `save`, `time <hora>`, `give <jugador> <objeto> [cantidad]`, `kick <jugador> [motivo]`, `ban <jugador> [motivo]`; en el servidor de Blood, también `tp <jugador> <x> <z>`, `tp <jugador> <sitio> [metros]`, `guards [sitio]` (cuántos hay en pie y despiertos) y `event drop <jugador>`. En la consola, además, `stop`.

## Comandos

| Comando | Qué hace |
|---|---|
| `blood/scripts/blood.sh check` | tipos de Blood |
| `blood/scripts/blood.sh test` | pruebas de Blood |
| `bun blood/scripts/build.ts` | compila el cliente Blood (`blood/dist/client/`) |
| `bun run test:browser:blood` | compara el mundo Blood en nativo, WASM y Chromium |
| `bash scripts/ci-local.sh fast` | verificación local por diff (por defecto); `bash scripts/ci-local.sh full` corre todos los pasos del CI |
| `bun run dev` | servidor TypeScript de referencia con recarga |
| `bun run dist:win` | instalador de Windows y `amon-server.exe` (referencia TS), en `dist/`. Ver [desktop/README.md](desktop/README.md) |
| `bun run desktop` | el programa de escritorio sin empaquetar |
| `bun test` | tests TypeScript |
| `bun run typecheck` | tipos TypeScript |
| `bun run build` | construye el cliente TypeScript de referencia |
| `bun run test:browser` | compara el mundo TypeScript en Bun y en Chromium (una vez: `bunx playwright install chromium`) |
| `bun run e2e` | servidor real y dos Chrome con perfiles separados; contra Blood con `AMON_SERVIDOR` y `AMON_CLIENT` |
| `bun run medir` | tiempos de entrada, KB recibidos y cuadros por segundo (`--metros 2000` hace la corrida entera) |

`e2e` y `medir` necesitan Google Chrome y una placa de video, así que se corren a mano y no en CI. Dejan capturas y resultados en `tools/e2e/salida/` y `tools/medir/salida/` (fuera de git).

## Estado actual y documentación

- **Interfaz**: todos los textos visibles están hoy en español rioplatense, reunidos en `blood/ui/textos.blood` y `blood/server/texts.blood`.
- **Red**: se juega en local, por red local o por IP directa (puerto `28900`); todavía no hay directorio público de servidores, cuentas, chat de voz ni vehículos.
- Qué es el juego: [docs/DISENO.md](docs/DISENO.md).
- Contratos entre módulos: [docs/CONTRATOS.md](docs/CONTRATOS.md) y [blood/CONTRATOS.md](blood/CONTRATOS.md).
- Cómo contribuir: [CONTRIBUTING.md](CONTRIBUTING.md).

## Licencia

- **Código fuente**: Copyright © AMON contributors, bajo **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**. Ver [LICENSE](LICENSE).
- **Recursos (`assets/`)**: **no** van bajo AGPL-3.0; cada archivo lleva la licencia de su fila en [assets/CREDITOS.md](assets/CREDITOS.md) (CC0 1.0, CC BY 4.0, SIL OFL 1.1 y grabaciones de dominio público del Servicio de Parques de EE. UU.). Las imágenes de interfaz propias del proyecto en `assets/ui/` van bajo **CC BY 4.0**.

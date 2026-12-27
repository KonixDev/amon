# AMON en Blood

El juego. Todo lo nuevo se hace solo acá; el TypeScript de `shared/`, `server/` y `client/` queda congelado como referencia de las etapas 1 y 2 (`docs/DISENO.md` §3). Lo que viene es la etapa 3, «mundo vivo», en fases de la A a la J: `docs/DISENO.md` §10. Contratos: `CONTRATOS.md`.

Donde Blood se aparte a propósito del TypeScript (mundo, protocolo), el caso de `golden/` se reemplaza por uno propio; no se afloja ninguno por otra razón.

Hace falta Blood **0.0.23** (`AMON_BLOOD=/ruta/a/blood`, o en `~/.blood/toolchains/0.0.23/`), Clang 16 o más nuevo y, para WebAssembly, `wasm-ld` (`brew install lld`).

```sh
blood/scripts/blood.sh check          # tipos
blood/scripts/blood.sh test           # pruebas
```

## Rendimiento

- `bun blood/scripts/gpu.ts`: cuánto tarda un cuadro sin el tope de la pantalla, por vista y resolución. `--reparto` dice en qué se van los triángulos y `--partes`, cuánto ahorra apagar cada efecto. `bun blood/scripts/vistas.ts` saca las mismas vistas para comparar cómo se ve.
- En una Mac lo que ahoga son los bytes por píxel que escribe la escena y los triángulos, no las cuentas de los shaders: antes de sumar un destino o agrandar un formato en `gfx/post.blood`, medir.
- `world/pace.blood` baja y sube sola la resolución para llegar a 60 cuadros por segundo (Opciones → Resolución automática). En `/?volar=1` está apagada, para poder comparar.

## El mapa

La G abre `ui/map.blood`. Los píxeles los pinta el Worker (`world/map_paint.blood`) con `generate_tile` y `forest_at`, y **el color del suelo sale de un solo lugar**, `map_color`: un material o un bioma nuevo se agrega ahí. `world/map_sheet.blood` decide qué trozos se piden: el mundo entero después de entrar, de a uno y detrás de todo lo demás; el detalle, al acercar. De la gente muestra solo al equipo.

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/mapa.ts /tmp/amon-mapa 7:4096
```

Lo recorre en Chrome (abrir caminando, acercar, marcar, morir, volver a entrar), mide y deja capturas.

## Las tarjetas

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/tarjetas.ts /tmp/amon-tarjetas cadena      # también: tren, reinicio
```

Dos Chrome en una partida real: verde → azul → roja → caja élite, las trampas, el servidor apagado a mitad del puzzle y, con el reloj adelantado, el cierre de una sala. De a una tanda por vez: la placa es una sola.

## El equipo

Reglas en `server/game/players/team.blood`, lo que se ve en `ui/team.blood`. La U abre el panel, la Y habla solo con el equipo, el clic del medio señala (dos seguidos: peligro) y Shift + clic derecho en el mapa marca para todos. Contratos: `CONTRATOS.md`, «Equipo».

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/equipo.ts /tmp/amon-equipo
```

Dos Chrome en equipo y uno afuera, del que se mira cada mensaje que le llega. Reinicia el servidor y deja capturas.

## Animales

`fauna` decide y `server/game/life` aplica. Cinco escenas en Chrome, de menos de un minuto cada una y de a dos o tres a la vez (`con` y `sin` antorcha de noche contra cinco lobos; `ciervo`, `jabali` y `oso` de día), y lo que cuestan 60 despiertos con 20 jugadores simulados:

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/animales.ts /tmp/amon-animales con
bun blood/bots/pruebas/animales.ts --servidor /tmp/amon-server --bots /tmp/amon-bots      # --sin: lo mismo sin animales
```

## Las cuevas

El paquete es `caves/` y el dibujo, `world/caves.blood`. `plan.blood` arma el plano, `carve.blood` lo talla y comprueba que de cada rincón se pueda volver a la salida; si no, prueba con otro. Para mirarlas y medirlas volando, con y sin antorcha:

```sh
bun blood/scripts/cuevas.ts /tmp/amon-cuevas --semilla 7 --cuantas 2
```

`caves/walk_tests.blood` las recorre enteras con la física del juego: de afuera a cada sala, de vuelta, por las dos bocas y minutos a los golpes, en cinco semillas.

## La supervivencia en Chrome

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/cuerpo.ts /tmp/amon-cuerpo
```

Tarda unos tres minutos: abre una partida de antes de la supervivencia, toma agua, llena la cantimplora, se viste, pasa frío y reinicia el servidor. La ropa y lo que va en la mano se miran con `bun blood/entities/demo/correr.ts <carpeta> --armas 60,65`.

## Pruebas con navegador contra Blood

`bun run e2e` corre contra el servidor TypeScript y saltea la tanda `sitio`, que necesita los edificios. Contra Blood (las rutas, absolutas):

```sh
bun blood/scripts/build.ts
blood/scripts/blood.sh build amon.server.main -o /tmp/amon-server
AMON_SERVIDOR=/tmp/amon-server AMON_CLIENT="$PWD/blood/dist/client" bun run e2e sitio juego
```

# AMON en Blood

El juego. Todo lo nuevo se hace solo acá; el TypeScript de `shared/`, `server/` y `client/` queda congelado como referencia de las etapas 1 y 2 (`docs/DISENO.md` §3). Lo que viene es la etapa 3, «mundo vivo», en fases de la A a la J: `docs/DISENO.md` §10. Contratos: `CONTRATOS.md`.

Donde Blood se aparte a propósito del TypeScript (mundo, protocolo), el caso de `golden/` se reemplaza por uno propio; no se afloja ninguno por otra razón.

Hace falta Blood **0.0.23** (`AMON_BLOOD=/ruta/a/blood`, o en `~/.blood/toolchains/0.0.23/`), Clang 16 o más nuevo y, para WebAssembly, `wasm-ld` (`brew install lld`).

```sh
blood/scripts/blood.sh check          # tipos
blood/scripts/blood.sh test           # pruebas
```

## Rendimiento

- **En la PC de quien juega:** `bun blood/scripts/pc.ts antes=<carpeta> ahora=blood/dist/client` sirve el juego en la red y la otra máquina abre el enlace. En Windows dice cuánto tarda la placa en cada material y en cada pase (`&partes`), saca capturas con el reloj clavado (`&fotos`), corre y cuenta los tirones (`&correr=200`) y prueba un cambio de shader sin compilar (`&cambio=`). `--ver antes,ahora` compara. No mira el monitor: sirve con la pantalla apagada.
- `bun blood/scripts/gpu.ts`: lo mismo en esta máquina, sin el reloj de la placa. `--reparto` dice en qué se van los triángulos y `--partes`, cuánto ahorra apagar cada efecto. `bun blood/scripts/vistas.ts` saca las mismas vistas para comparar cómo se ve.
- En una Mac lo que ahoga son los bytes por píxel que escribe la escena y los triángulos, no las cuentas de los shaders: antes de sumar un destino o agrandar un formato en `gfx/post.blood`, medir.
- **Los bucles de un shader, con el tope en un uniforme** cuando el cuerpo es largo (`terrain.blood`, las luces en `shader.blood`). Con un número fijo el compilador de Windows repite el cuerpo: el suelo tardaba 25 s en compilar y un tercio más en cada cuadro.
- **Lo recortado que se tapa a sí mismo** (copas, carteles de árboles) va con `Material.prepass`: primero su profundidad y después la luz, una vez por píxel.
- **Un programa se estrena en la carga:** la placa lo termina en su primer dibujo, y el suelo congelaba el juego 6 s. Lo que se pide con `Renderer.prepare` antes de jugar lo estrena `Renderer.prime`. Las texturas que llegan jugando suben de a franjas (`write_image_rows`).
- `world/pace.blood` baja y sube sola la parte del lado que se dibuja (Opciones → Resolución automática) para llegar a 60 cuadros por segundo; en una pantalla rápida, a 90 mientras no se note. El canvas no cambia: el suavizado temporal completa lo que falta (`TEMPORAL_FRAGMENT`). En `/?volar=1` está apagada, para poder comparar.

## Los biomas

Cuatro: templado, árido, tundra y nieve. Salen de `worldgen/biomes.blood`: un clima (ruido grande, altura y norte frío) cortado para que cada semilla tenga siempre los cuatro, entre 15 y 39 % de la tierra en 4 km (800 semillas), con el borde fundido en unos 150 m. `biome_at` da los cuatro pesos.

- **Qué cambia en cada uno:** suelo, `paint`; recursos, las tablas de `worldgen/sector.blood` (`NODE_CHANCE`, `LONE_TREE`…); bosque, `FOREST_KEEP` en `sample.blood`. Medido por sector: metal 0,2 en el templado y 0,9 en la nieve; azufre 0,1 y 0,5 en el árido; árboles, 79 contra 8 en el árido.
- **El dibujo** lee `biomeOf( xz )`, que está en todos los shaders (`Renderer.set_biomes`): suelo en `world/terrain.blood`, qué árbol se ve en `nature/species.blood`, nieve en copas y piedras en `nature/trees.blood`, pasto en `nature/grass.blood`, luz y niebla en `BIOME_*` de `nature/sky.blood`. En la nieve, la lluvia cae en copos.
- **Lugares reservados** (`reserved_sites_of`): 6 cueva chica, 7 cueva grande y 8 puesto. Ya cuentan para los caminos y para que nada se les ponga encima. Mientras no estén en `has_building` no salen por `sites_of`: ni edificio, ni cueva, ni nombre en el mapa. Las cuevas de `caves/` se prenden sumando ahí 6 y 7.
- **Cambiar el mundo que sale de una semilla** muda los lugares y parte del terreno: una partida de antes abre, con aviso, pero conviene empezar otra. Subir `WORLDGEN_VERSION` y rehacer los casos:

```sh
bun blood/golden/gen/todo.ts && bun blood/world/pruebas/casos.ts && bun blood/nature/pruebas/casos.ts
bun blood/golden/navegador/correr.ts --guardar     # nativo, WASM y Chromium tienen que dar los mismos bits
```

La fase global tarda 45 ms en 4 km y 320 en 8. Para mirarlos: `bun blood/scripts/vistas.ts /tmp/vistas --bioma templado,arido,tundra,nieve --semilla 7`.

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

## Las luces y la antorcha

```sh
bun blood/scripts/luces.ts /tmp/amon-luces --hora 0.98                 # 19 vistas; --medir: cuánto cuestan a 1080p
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/antorcha.ts /tmp/amon-antorcha
```

Lo primero, volando y sin servidor: cuartos con farol, horno y fogata, los mismos del otro lado de la pared, una base con ocho faroles y la antorcha propia y ajena. Lo segundo, dos Chrome en una partida: prender y apagar con el mouse, cambiar de objeto y meterse al agua. Al tocar una luz, mirar de noche **y** de día: la exposición cambia siete veces.

## Las cuevas

El paquete es `caves/` y el dibujo, `world/caves.blood`. `plan.blood` arma el plano, `carve.blood` lo talla y comprueba que de cada rincón se pueda volver a la salida; si no, prueba con otro. Para mirarlas y medirlas volando, con y sin antorcha:

```sh
bun blood/scripts/cuevas.ts /tmp/amon-cuevas --semilla 7 --cuantas 2
```

`caves/walk_tests.blood` las recorre enteras con la física del juego: de afuera a cada sala, de vuelta, por las dos bocas y minutos a los golpes, en cinco semillas.

Dos navegadores contra un servidor Blood: la recorren entera (cuatro minutos) o, con `manada`, van derecho a los lobos (uno):

```sh
AMON_SERVIDOR=/tmp/amon-server AMON_CLIENT=blood/dist/client bun blood/caves/pruebas/dos.ts /tmp/amon-dos 7 manada
```

## La supervivencia en Chrome

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/cuerpo.ts /tmp/amon-cuerpo
```

Tarda unos tres minutos: abre una partida de antes de la supervivencia, toma agua, llena la cantimplora, se viste, pasa frío y reinicia el servidor. La ropa y lo que va en la mano se miran con `bun blood/entities/demo/correr.ts <carpeta> --armas 60,65`.

## Las personas

Ocho cuerpos en ropa interior. Cuál le toca a cada uno sale de su número de jugador, que la partida guarda (`person_of`, en `entities/people.blood`): siempre el mismo, sin mensaje de red. La ropa va encima y `covered` dice qué parte del cuerpo tapa cada prenda; una prenda nueva se agrega ahí y en `wardrobe.blood`. Los guardias son cuerpos enteros por el mismo camino. Se baja cada uno la primera vez que aparece.

```sh
bun blood/entities/demo/correr.ts /tmp/amon-personas --guardias --vistas personas,personas-vestidas,vigia,soldado,pesado
```

## Los golpes

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/golpes.ts /tmp/amon-golpes tiras hacha pico     # sin nombres, todas
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/golpes.ts /tmp/amon-golpes medir
bun blood/entities/demo/correr.ts /tmp/amon-golpes --golpes 2,15                                  # sin partida
```

`tiras` saca el golpe de cada herramienta cuadro por cuadro con el reloj de la página parado; con el `AMON_CLIENT` y el servidor de otra versión, las de antes. `medir` pone dos jugadores y 100 ms de ida y vuelta: del contacto al ruido, la marca y lo que rinde. Las poses están en `entities/swings.blood`, escritas como se las ve.

Los ruidos de golpes y pasos los mezcla `bun blood/scripts/sonidos.ts <Audio de Impact Sounds de Kenney> --escuchar <carpeta>`.

## Las armas

Los modelos vienen en una malla sola; `entities/gun_parts.blood` les separa corredera, cerrojo, cargador y caños al cargarlos, por dónde está cada isla de triángulos. Qué hace cada pieza y cada mano al recargar, cuánto patea y cuánto tarda en apuntar cada arma está en `entities/gunplay.blood`; de dónde salieron las ideas, en `docs/FPS-ABIERTOS.md`. **Si se cambia un modelo de arma**, `gunplay_tests.blood` avisa si una pieza dejó de salir.

```sh
bun blood/entities/demo/correr.ts /tmp/amon-armas --recargas 5,52                 # tiras cuadro por cuadro, sin partida; --clases=0,1,2
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/armas.ts /tmp/amon-armas fusil    # sin nombres, todas
```

Lo segundo, en una partida: los tiros que cuenta el servidor, cuánto sube la mira y cuánto vuelve, y la recarga a tiempo con sus ruidos.

## Pruebas con navegador contra Blood

Las herramientas en TypeScript le preguntan el mundo al juego con `blood/mundo/index.ts`: las mismas funciones que `shared/src/worldgen`, más `biomeAt` y `reservedSitesOf`, contestadas por `blood/worldgen` compilado a WASM. Compila solo la primera vez después de un cambio. Las que sirven para los dos juegos (`e2e`, `bots`, `medir`) importan `tools/mundo.ts`, que elige según `AMON_SERVIDOR` o el cliente de `AMON_CLIENT`.

`bun run e2e` corre contra el servidor TypeScript y saltea la tanda `sitio`, que necesita los edificios. Contra Blood (las rutas, absolutas):

```sh
bun blood/scripts/build.ts
blood/scripts/blood.sh build amon.server.main -o /tmp/amon-server
AMON_SERVIDOR=/tmp/amon-server AMON_CLIENT="$PWD/blood/dist/client" bun run e2e sitio juego
```

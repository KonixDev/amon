# AMON en Blood

El juego. Todo lo nuevo se hace solo acá; el TypeScript de `shared/`, `server/` y `client/` queda congelado como referencia de las etapas 1 y 2 (`docs/DISENO.md` §3). Lo que viene es la etapa 3, «mundo vivo», en fases de la A a la J: `docs/DISENO.md` §10. Contratos: `CONTRATOS.md`.

Donde Blood se aparte a propósito del TypeScript (mundo, protocolo), el caso de `golden/` se reemplaza por uno propio; no se afloja ninguno por otra razón.

Hace falta Blood **0.0.23** (`AMON_BLOOD=/ruta/a/blood`, o en `~/.blood/toolchains/0.0.23/`), Clang 16 o más nuevo y, para WebAssembly, `wasm-ld` (`brew install lld`).

```sh
blood/scripts/blood.sh check          # tipos
blood/scripts/blood.sh test           # pruebas
```

## Rendimiento

**La prueba de rendimiento** (`/?benchmark=1`, o el botón de la entrada) vuela doce tramos fijos por la semilla 7 (unos dos minutos) y da un puntaje: vuelo alto, bosque, pradera, costa, estación, árido, nevada, tormenta, base de noche, cueva, pelea y carrera. Es la vara para decir «esto anda más rápido»:

```sh
bun blood/scripts/benchmark.ts                                               # una vuelta de blood/dist/client
bun blood/scripts/benchmark.ts antes=/tmp/antes ahora=blood/dist/client      # cuatro vueltas de cada una, alternadas, y qué cambió de verdad
bun blood/scripts/benchmark.ts antes=… ahora=… --tramos bosque,noche --vueltas 3     # para iterar
bun blood/scripts/benchmark.ts antes=… ahora=… --red                         # en otra máquina de la red: abre el enlace y corre sola
bun blood/scripts/benchmark.ts --fotos /tmp/fotos                            # tres capturas por tramo, siempre del mismo momento
```

- **Se repite igual porque** la cámara, la hora, el clima, el viento y los personajes dependen solo de los segundos del tramo (`world/bench_route.blood`); la imagen mide 1920 × 1080 sea cual sea la ventana; la resolución automática está apagada; los cuadros no esperan al monitor (`web/puente/ritmo.ts`), y cada tramo larga con todo cargado.
- **Qué mirar:** `ms` es el promedio por cuadro; `p99` y «1 % más lento», lo que se siente; `tirones`, los cuadros del doble del normal y 8 ms más; `proc`, el hilo principal (el cuadro y lo que mandan los Workers); `placa`, solo donde el navegador lo deja medir (en una Mac no); `en cola`, cuánto mundo esperaba para cargarse. Si avisa que «no dibuja lo mismo» es que cambiaron los triángulos o los dibujos de la cámara: además de más rápido puede verse distinto, y ahí van las fotos.
- **MEJOR o PEOR:** el ruido grande no es de cada cuadro sino de la máquina, que por ratos anda 2 o 3 % más lenta. Por eso, comparando, la ruta se parte en bloques de tres tramos y las versiones se alternan en cada uno: lo que se compara se midió con medio minuto de diferencia. El ruido se estima entre todas las rondas; al lado de cada cambio va, entre paréntesis, lo mínimo que se distingue con esas vueltas. Si lo que se busca es más chico, más `--vueltas`. Hacen falta tres. En una M4 con otras cosas andando, con tres vueltas, dos copias de la misma versión dieron 393 y 394 puntos y ningún tramo se separó más de 0,8 %; dibujar 10 % menos de píxeles se vio en los doce. Entre corridas distintas (`--ver` con lo de otro día) van los números sin veredicto. Manda el puntaje; con doce tramos y varias medidas, alguno suelto puede dar distinto por azar.
- **Si se cambia la ruta, o algo de lo que se mide,** subir `BENCH_VERSION`: los resultados viejos dejan de compararse solos. Si un cambio del mundo la hace chocar con el suelo, un tronco, un edificio o la roca de la cueva, lo dice `world/bench_tests.blood`.

Para mirar una parte de cerca:

- **En la PC de quien juega:** `bun blood/scripts/pc.ts antes=<carpeta> ahora=blood/dist/client` sirve el juego en la red y la otra máquina abre el enlace. En Windows dice cuánto tarda la placa en cada material y en cada pase (`&partes`), saca capturas con el reloj clavado (`&fotos`), corre y cuenta los tirones (`&correr=200`) y prueba un cambio de shader sin compilar (`&cambio=`). `--ver antes,ahora` compara. No mira el monitor: sirve con la pantalla apagada.
- `bun blood/scripts/gpu.ts`: lo mismo en esta máquina, sin el reloj de la placa. `--reparto` dice en qué se van los triángulos y `--partes`, cuánto ahorra apagar cada efecto. `bun blood/scripts/vistas.ts` saca las mismas vistas para comparar cómo se ve: `--hora 0.3,0.5,0.742` las saca a varias horas de una, y `--cambios` prueba un shader sin compilar. `bun blood/scripts/camara.ts` muestra el desenfoque al girar, el efecto de cámara y el fondo blando al apuntar, prendidos y apagados; con `--medir`, cuánto suma cada uno.
- En una Mac lo que ahoga son los bytes por píxel que escribe la escena y los triángulos, no las cuentas de los shaders: antes de sumar un destino o agrandar un formato en `gfx/post.blood`, medir.
- **En Windows los dibujos ponen un piso** (GTX 1080 Ti: unos 4 µs cada uno; 1150 a 1350 dibujos de un solo triángulo tardaban 5 ms sin contar los pases de pantalla: `pc.ts` con `&sin=vacio&partes`). Corre a la vez que la placa: mientras ella tarda más no se nota, pero por debajo de eso ya no se baja, y el reloj de la placa cuenta esa espera como suya. Por eso un edificio entero a más de 170 m (190 en ultra) va unido, un dibujo por material (`gfx/join.blood`, `Building.joined`): los mismos triángulos y la misma imagen con 35 a 45 % menos de dibujos en el cuadro.
- **Pintar de más ya es poco:** 1,1 a 1,3 veces cada píxel (`&capas`). Descartar lo tapado ahorra vértices y dibujos, no pintura.
- **Los bucles de un shader, con el tope en un uniforme** cuando el cuerpo es largo (`terrain.blood`, las luces en `shader.blood`). Con un número fijo el compilador de Windows repite el cuerpo: el suelo tardaba 25 s en compilar y un tercio más en cada cuadro.
- **Lo recortado que se tapa a sí mismo** (copas, carteles de árboles) va con `Material.prepass`: primero su profundidad y después la luz, una vez por píxel.
- **Lo que tapa, primero.** Dentro de una casa el pasto de afuera se pintaba entero, con la luz de cada farol, y después lo tapaba la pared: un cuarto de la noche. El alma maciza de paredes y pisos (`core_look`, `entities/pieces.blood`) deja su profundidad antes que todo lo que lleva luz, y el pasto va después de los edificios, las piedras y los árboles de cerca (`GRASS_ORDER`). La misma imagen: solo cambia el orden. Hacerlo con las piezas enteras no sirve: cuesta más de lo que ahorra.
- **No subir lo que no cambió:** escribir una textura en cada cuadro le cuesta a la placa unos 0,03 ms por lote, aunque sean pocos números. `send_batch` (`gfx/batch.blood`) compara antes.
- **Las mallas, en búferes `STATIC_DRAW`** (`usage_of`, `gfx/renderer.blood`): como `DYNAMIC_DRAW`, Windows los lee por un camino lento, y donde más se paga es en los lotes de piezas, que son cientos de dibujos sueltos. Los vértices de una casa costaban 1,6 de los 8,3 ms de la noche; así, 0,15. Lo que se rehace seguido va con `renew_f32`, que pide memoria nueva como `DYNAMIC_DRAW`.
- **La sombra de las hojas usa su propia malla** (`SHADE1`, de `tools/assets/src/trim.ts`): las hojas de `LOD1` recortadas a su contorno, porque una tarjeta está vacía entre un 64 y un 87 % y en un mapa de sombra eso es casi todo lo que cuesta. En la cámara no sirve: los vértices de más se comen lo ganado. Las copias van desde el sol hacia abajo, así lo de atrás se descarta. Si cambian las hojas, `LEAF_FILL` o `LEAF_SHADOW_CUT`: `bun tools/assets/src/trim.ts`, el manifiesto y `gfx/pruebas/casos.ts`.
- **Lecturas salteadas, en una textura chica.** Buscar quién hace sombra son lecturas al azar en casi un metro a la redonda, en cada píxel de todo lo que lleva luz: en un mapa de 16 MB cada una va hasta la memoria de la placa. Se hacen en una copia de 1 MB (`SeekMap`, `gfx/renderer.blood`). Achicar las cuentas de ese shader no sirvió: lo caro era dónde se lee.
- **Ningún atributo de tres enteros chicos:** Direct3D no tiene ese formato y el navegador arma una copia que la placa puede terminar leyendo por el bus: la misma pasada de copas daba 0,8 ms o 1,7 según la carga. `whole_size` en `gfx/renderer.blood` los pide de a cuatro cuando el modelo trae el relleno.
- **Un programa se estrena en la carga:** la placa lo termina en su primer dibujo, y el suelo congelaba el juego 6 s. Lo que se pide con `Renderer.prepare` antes de jugar lo estrena `Renderer.prime`. La placa arma además una versión por formato de vértices: la malla de muestra tiene que tener el de los modelos (`Renderer.blank` y `prepare_format`). Los de los edificios están en `OWN_LOOKS` y `site_format` (`world/sites.blood`); si un modelo nuevo trae otro, lo dice una prueba. Las texturas que llegan jugando suben de a franjas (`write_image_rows`).
- `world/pace.blood` baja y sube sola la parte del lado que se dibuja (Opciones → Resolución automática) para llegar a 60 cuadros por segundo; en una pantalla rápida, a 90 mientras no se note. El canvas no cambia: el suavizado temporal completa lo que falta (`TEMPORAL_FRAGMENT`). En `/?volar=1` está apagada, para poder comparar.

## Modo foto y showcases

Dentro de la partida, la tecla `P` (cambiable en Opciones → Controles) o **Modo foto** en la pausa abre el modo foto. Desaparecen HUD, arma y manos, y la cámara vuela con WASD, Espacio/C, Shift y el mouse; el cuerpo queda donde está y se ve. `H` muestra u oculta los controles; Escape (con el mouse suelto), la misma tecla o **Salir** cierran el modo. El servidor sigue igual y el personaje puede recibir daño: un golpe o la muerte cierran el modo solos. Con otros jugadores la cámara no se aleja más de 4,5 m del cuerpo ni atraviesa paredes; de administrador volando (`/fly`) o en una partida sin otros jugadores vuela libre. El panel elige encuadre (16:9, 1:1, 4:5, 9:16), campo visual, inclinación, hora y clima solo de esta pantalla, desenfoque de fondo con foco en metros, resolución 1080p o 4K, **Capturar** (PNG dibujado a ese tamaño) y **Grabar** (MP4/WebM con el sonido de la partida). Funciona también en `http://192.168.x.x:28900`, sin clipboard ni APIs de contexto seguro.

Los showcases se arman desde la terminal, cuadro por cuadro con el reloj clavado, y salen en MP4 (H.264, yuv420p, 1080p, 60 cuadros por segundo, menos de 140 s y 512 MB) más fotos fijas del mismo recorrido:

```sh
bun blood/scripts/showcase.ts todos --formato 16:9 --salida showcases
bun blood/scripts/showcase.ts cueva --formato 9:16 --salida showcases --marca
bun blood/scripts/showcase.ts tormenta --formato 16:9 --salida comparacion \
  --antes /ruta/cliente-viejo --ahora blood/dist/client --comparar mitad   # o alternado
```

- `--formato` acepta `16:9`, `1:1`, `4:5` y `9:16` (varios separados por coma). `--marca` agrega una marca «AMON» chica con la tipografía del juego; `--sin-fotos` no guarda las fijas.
- Los recorridos están en `blood/scripts/showcases.json`: cada uno tiene `seconds`, `hour` (y `hourEnd` para que cambie, p. ej. de la noche al amanecer), `weather` (`auto`, `clear`, `cloudy`, `storm`), `cast` (`none`, `house`, `fight`, `torch`) y `points` `[x, y, z, mirarX, mirarY, mirarZ]` que se suavizan con Catmull-Rom. `biomas` usa `scenes` para mostrar los cuatro; de entrada vienen `biomas`, `amanecer`, `tormenta`, `pelea`, `base-noche` y `cueva`.
- `--antes` y `--ahora` comparan dos clientes con el mismo recorrido: `--comparar mitad` muestra la primera mitad de antes y la segunda de ahora; `--comparar alternado` alterna tramos de 1,5 s. Si falta ffmpeg, el comando dice cómo instalarlo (`brew install ffmpeg`, `sudo apt install ffmpeg`, `winget install Gyan.FFmpeg`).
- `/?volar=1` acepta también `&cast=casa|pelea|antorcha` y `&clima=despejado|nublado|tormenta` para armar la escena de cada recorrido.

## Los biomas

Cuatro: templado, árido, tundra y nieve. Salen de `worldgen/biomes.blood`: un clima (ruido grande, altura y norte frío) cortado para que cada semilla tenga siempre los cuatro, entre 15 y 39 % de la tierra en 4 km (800 semillas), con el borde fundido en unos 150 m. `biome_at` da los cuatro pesos.

- **Qué cambia en cada uno:** suelo, `paint`; recursos, las tablas de `worldgen/sector.blood` (`NODE_CHANCE`, `LONE_TREE`…); bosque, `FOREST_KEEP` en `sample.blood`. Medido por sector: metal 0,2 en el templado y 0,9 en la nieve; azufre 0,1 y 0,5 en el árido; árboles, 79 contra 8 en el árido.
- **El dibujo** lee `biomeOf( xz )`, que está en todos los shaders (`Renderer.set_biomes`): suelo en `world/terrain.blood`, qué árbol se ve en `nature/species.blood`, nieve en copas y piedras en `nature/trees.blood`, pasto en `nature/grass.blood`, luz y niebla en `BIOME_*` de `nature/sky.blood`. En la nieve, la lluvia cae en copos.
- **Lugares reservados** (`reserved_sites_of`): 6 cueva chica y 7 cueva grande. Cuentan para los caminos y para que nada se les ponga encima; no están en `has_building`, así que no salen por `sites_of`. El 8, el puesto, sí.
- **Cambiar el mundo que sale de una semilla** muda los lugares y parte del terreno: una partida de antes abre, con aviso, pero conviene empezar otra. Subir `WORLDGEN_VERSION` y rehacer los casos:

```sh
bun blood/golden/gen/todo.ts && bun blood/world/pruebas/casos.ts && bun blood/nature/pruebas/casos.ts
bun blood/golden/navegador/correr.ts --guardar     # nativo, WASM y Chromium tienen que dar los mismos bits
```

La fase global tarda unos 20 ms más que en la versión 2 en 4 km. Para mirarlos: `bun blood/scripts/vistas.ts /tmp/vistas --bioma templado,arido,tundra,nieve --semilla 7`; `--azar 8` para lo que se encuentra caminando, sin elegir, y `--cosa 11,16` para los objetos sueltos.

## El relieve, los objetos sueltos y los parajes

- **Relieve a escala de persona**, `worldgen/lay.blood`: lomas, escalones de roca, cañadas y médanos encima del relieve grueso. `Globals.lay` dice por nodo cuánto hay de cada cosa (ahí ya están apagados la costa, los ríos y los llanos donde se construye) y `lay_height` pone la forma. Los cortes se apagan a lo largo: siempre hay por dónde subir. Uno de cada cinco lugares sigue siendo llano (menos de 1,5 m de desnivel en 12).
- **Peñascos** (`PropKind` 11 a 13), en `scatter_crags`: campos de piedras, laderas y cumbres. **Lo que dejó la gente** (14 a 19), en `worldgen/roadside.blood`: sale del número de tramo del camino; poste cada tres tramos, un auto o camioneta cada 300 m, barriles o chatarra cada 80, y botes en las playas.
- **Acantilados** (`PropKind` 20 a 27), en `worldgen/cliffs.blood`: el terreno es una sábana y no puede volar ni quebrarse, así que donde sube más de 0,8 m por metro lleva piezas de roca clavadas en la ladera, en filas a la misma altura cada 5,2 m. Lo más parado (1,5 m por metro o más, casi toda la costa brava) va cubierto entero; en las laderas aflora por manchas y una fila de cada dos, y entre ellas se sube. Al pie van los bloques que se cayeron. También alrededor de la cantera, en las bocas de cueva (jambas y dintel, `caves/fill.blood`) y, frente a la costa brava, algún arco. La base va por debajo del suelo más bajo que pisan (una prueba lo mira). Para verlos: `bun blood/scripts/riscos.ts /tmp/riscos`; `--tira 12` camina de costado frente a cada pared.
- **Parajes** (`SiteKind` 9 a 17), en `worldgen/landmarks.blood`: 12 por cuadrante de 2 × 2 km, elegidos con todo lo demás ya puesto y al final de la lista, así que el número de los otros sitios no cambia. No tienen camino propio. El naufragio y la caleta van en la orilla, con el piso a 1,2 m del mar, y miran al agua (`seaward`).
- **El llano de las pruebas del servidor** (`server/game/core/flat_tests.blood`) depende de la semilla: si un cambio lo arruina, hay que buscar otro.

## El suelo del bosque

Lo que hay tirado y lo que crece al ras: `nature/ground_scatter.blood` decide dónde (los colchones de hojas y los de agujas salen del árbol que se dibuja al lado, `look_at`; ramas, musgo y hongos son una sola especie, `NOOK`, para no sumar dibujos), `nature/ground_cards.blood` da la forma y `nature/grass.blood` lo dibuja. Todo lo que lleva textura sale de una sola lámina recortada, `assets/terrain/litter.webp`; la arma `bun tools/assets/src/build.ts litter`, y si se mueve un recorte (`REGIONS`) hay que copiarlo en `nature/ground_sheet.blood`.

```sh
bun blood/scripts/suelo.ts /tmp/amon-suelo antes=/tmp/antes ahora=blood/dist/client --calidad medium,ultra --caminar 8 --bolsa
```

Las mismas vistas de cerca en los cuatro biomas para cada versión, una caminata cuadro por cuadro y una bolsa tirada entre las hojas: algo que cayó al piso se tiene que seguir viendo.

- Los colchones son planos y siguen la pendiente; para que un pozo no se los coma se acercan 3,5 cm al ojo (`MAT_PULL`), y por eso no puede ser más: taparían lo que está apoyado.
- **Manchas negras en el suelo** = todos los materiales de un punto con peso cero. El ruido que rompe los bordes (`GROUND_RAGGED`, `GROUND_FRAYED`) puede borrar a la vez a los dos que se funden; `GROUND_LEAST` los devuelve.

## El mar

- **Las olas se pintan en texturas** (`world/sea.blood`): en cada cuadro, cuatro cuadrados de 128 × 128, de 181 m a 2,7 m de lado, con 32 olas cada uno. Por texel queda la pendiente, el alto y la espuma, que nace donde la cresta se pliega y se deshace de a poco. Cambiar cómo es el mar es cambiar `SEA_SIZES` (cuánto de cada tamaño, en calma y con tormenta).
- **Que no se repita a la vista** depende de tres cosas: cada cuadrado va con otro paso y otro giro, los dos más grandes se leen dos veces y `seaDrift` los tuerce. La espuma saca las manchas de `noiseMap` y no de su propia textura.
- **Es solo dibujo.** La altura del agua es la del servidor. Pegada al ojo la ola se aplasta (`SWELL_NEAR`), para no tapar a quien nada.
- **La orilla** la hacen el agua y la arena con la misma cuenta (`SURF`): la ola se para, rompe, trepa por la playa y al irse deja brillo y un hilo de espuma. Lo de la arena es una capa transparente sobre las baldosas de la costa (`world/surf.blood`): metido en el material del suelo encarecía todo el mapa, hasta el bosque (+10 %).
- **Lo que no se ve no se pinta:** `sea_in_sight` busca el mar más cercano a la vista. Tierra adentro no se pinta nada, y con el mar lejos, solo las olas grandes. Los ríos no usan estas olas: su rizo es ruido que corre con el agua. Se pintan dos cuadrados por cuadro.
- `Renderer.canvas` y `Renderer.paint` (`gfx/painting.blood`) sirven para cualquier otra textura que pinte la placa.

```sh
bun blood/scripts/mar.ts /tmp/mar                          # orilla, espuma, a ras, acantilado y desde lo alto, en calma y con tormenta
bun blood/scripts/mar.ts /tmp/mar orilla --cuadros 8 --cada 1000      # una vuelta entera de la ola en la playa
```

## El mapa

La G abre `ui/map.blood`. Los píxeles los pinta el Worker (`world/map_paint.blood`) con `generate_tile` y `forest_at`, y **el color del suelo sale de un solo lugar**, `map_color`: un material o un bioma nuevo se agrega ahí. `world/map_sheet.blood` decide qué trozos se piden: el mundo entero después de entrar, de a uno y detrás de todo lo demás; el detalle, al acercar. De la gente muestra solo al equipo.

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/mapa.ts /tmp/amon-mapa 7:4096
```

Lo recorre en Chrome (abrir caminando, acercar, marcar, morir, volver a entrar), mide y deja capturas.

## Los parajes y las cosas sueltas

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/parajes.ts /tmp/amon-parajes 7:2048
bun blood/scripts/vistas.ts /tmp/vistas --sitio shipwreck,quarry --semilla 7      # desde el aire, de afuera y de cerca
```

Lo primero, una partida de verdad: rompe un barril, choca con un auto, va a cada paraje y mira sus cajas. Todas las cajas de un sitio salen de su tabla `SPOTS`; la quinta columna es la calidad (0 chatarra, 1 buena, 2 militar) y el botín está en `game/loot.blood`.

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

`fauna` decide y `server/game/life` aplica. Escenas en Chrome, de un minuto cada una y de a dos a la vez (`con` y `sin` antorcha de noche contra cinco lobos; `ciervo`, `jabali` y `oso` de día; `nieve`, los blancos; `nado`), lo que cuesta un cuadro con una manada al lado (`costo`, sola y con la máquina tranquila) y lo que cuestan al servidor 60 animales y los guardias, todos despiertos, con 20 jugadores simulados:

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/animales.ts /tmp/amon-animales con
bun blood/bots/pruebas/animales.ts --servidor /tmp/amon-server --bots /tmp/amon-bots      # --sin: sin animales; --sin-guardias
```

## Las luces y la antorcha

```sh
bun blood/scripts/luces.ts /tmp/amon-luces --hora 0.98                 # 19 vistas; --medir: cuánto cuestan a 1080p
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/antorcha.ts /tmp/amon-antorcha
```

Lo primero, volando y sin servidor: cuartos con farol, horno y fogata, los mismos del otro lado de la pared, una base con ocho faroles y la antorcha propia y ajena. Lo segundo, dos Chrome en una partida: prender y apagar con el mouse, cambiar de objeto y meterse al agua. Al tocar una luz, mirar de noche **y** de día: la exposición cambia siete veces.

**La luz que rebota** (`bounce/`). Una lámpara no es solo lo que alumbra derecho: la mitad de lo que se ve en un cuarto es luz que devolvieron las paredes. Eso, y cuánto cielo entra por las puertas, sale de una grilla de 40 × 14 × 40 celdas de un metro alrededor del ojo:

- `bounce/grid.blood` dice qué caras tapan, con las formas de choque de piezas, edificios, suelo y cuevas. La grilla se cuelga de la casa más cercana, con su giro: las paredes caen entre dos celdas y no hay fugas.
- `bounce/solve.blood` tira 40 rayos por celda y por vuelta; cada vuelta suma un rebote. Corre en el último Worker (`world/bounce_messages.blood`), unos 25 ms por vuelta, y solo mientras algo cambia.
- `world/bounce.blood` decide dónde va y cuándo se recalcula. `gfx/bounce.blood` la sube, la funde de una vuelta a otra y tiene la cuenta del shader (`BOUNCE_LOOKUP`).
- Una pieza nueva que tape la luz se agrega en `screens`; un material nuevo, en `Tint`. Una luz nueva rebota sola: basta con `r.point_light`. Los destellos llevan `brief: true`.
- Las paredes, pisos y cimientos llevan un alma maciza (`core_of` en `entities/shapes.blood`): los modelos son piedras y tablas sueltas, y el sol pasaba por las juntas.

De dónde sale la idea: los volúmenes de irradiancia de Enlisted (Gaijin, GDC 2019) y DDGI (Majercik y otros, 2019). Costo en una Mac, con ocho faroles a la vista en alta: 40,6 contra 37,9 ms por cuadro.

## Deslizarse y trepar

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/mover.ts /tmp/amon-mover
```

Dos Chrome con 100 ms de red: Ana se desliza, trepa una media pared y un horno y no puede con una pared entera; Beto la mira. Deja un video y una tira de cada pantalla, y comprueba que el servidor no corrija nunca. Reglas y números: `CONTRATOS.md`, «Movimiento».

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
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/cuerpo-biomas.ts /tmp/amon-biomas
```

El primero tarda unos tres minutos: abre una partida de antes de la supervivencia, toma agua, llena la cantimplora, se viste, pasa frío y reinicia el servidor. El segundo, unos dos: de noche en la nieve, sin ropa y con las cuatro prendas, y al mediodía en el árido, con y sin sombrero, con las capturas de cada aviso. La ropa y lo que va en la mano se miran con `bun blood/entities/demo/correr.ts <carpeta> --armas 60,65`.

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

`marcas [vuelta]` sigue el punto marcado en un árbol, una piedra y un mineral, y arma una lámina con dónde cayó cada uno.

Todos los ruidos grabados los mezcla `bun blood/scripts/sonidos.ts <Audio de Impact Sounds> <Audio de RPG Audio> --escuchar <carpeta>` (los dos paquetes, de Kenney).

## Lo que se le ve hacer al otro

Todo por código sobre el esqueleto, encima del ciclo que esté andando: golpes por herramienta, comer, curarse y tocar en `entities/deeds.blood`; arrancar, frenar, caer y el empujón de un golpe, en `entities/heft.blood`; para dónde cae el que muere, en `client/game/falls.blood`. El servidor avisa qué empieza y cómo termina (`CONTRATOS.md`, «Lo que se le ve hacer a cada uno»); los tiempos son los de los gestos propios. La recarga está en `entities/reloads.blood` y se apoya en la planilla de `gunplay.blood`: un arma nueva con sus pasos ya se ve recargar de afuera.

```sh
bun blood/entities/demo/correr.ts /tmp/amon-filas --filas hacha,lata,morir,cargar-fusil       # doce personas congeladas, una por momento; --persona, --ropa=1, --posturas=2
bun blood/entities/demo/correr.ts /tmp/amon-filas --multitud                     # cuánto cuesta animar veinte por cuadro
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/otros.ts /tmp/amon-otros golpes  # también usar, tocar, pelea, recargas, caer, armas y medir; --propio, --ropa, --agachada
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/partida.ts /tmp/amon-partida --minutos 60      # dos jugadores, diez armas y cuatro biomas; --biomas nieve --armas arco --minutos 2, para probar corto
bun blood/scripts/recorrido.ts /tmp/amon-recorrido bosque antes=/tmp/antes ahora=blood/dist/client      # el mismo movimiento de cámara con dos clientes, lado a lado
```

Lo segundo, dos Chrome con 100 ms de ida y vuelta: graba lo que ve el que mira, y `medir` compara cuándo cae el brazo con cuándo suena el golpe.

## Las armas de afuera

Un arma es la misma en la mano propia, en la de otro, en la de un guardia, en el piso y en su ícono: todo sale de `assets/models/firstperson/<arma>.glb`. Si ese archivo cambia, `bun tools/assets/src/build.ts world armicons` rehace lo demás en segundos (`tools/assets/src/worldarms.ts`): tres niveles sin brazos ni huesos, las piezas sueltas, dónde van las manos y las recargas. Los `models/weapons/<arma>.glb` de estas armas son las viejas: los conserva el cliente TypeScript y Blood no los pide. El agarre de afuera no se ajusta a mano: es el de las palmas de la animación. `otros.ts <carpeta> armas` (y `--resto`) graba a dos jugadores frente a frente con cada una.

## Lo que va en la mano

Todo lo que entra en la barra tiene modelo: un archivo (`item_path`) o formas por código (`simple_item`); una prueba no deja que falte ninguno. Los recursos, la munición y los polvos los arma `tools/assets/blender/arms.py` (`bun tools/assets/src/build.ts handfuls`). Comer, tomar y curarse está en `entities/uses.blood`, con lo que tarda cada cosa en salir y guardarse (`carry_of`) y la X, que la muestra de cerca.

```sh
bun blood/entities/demo/correr.ts /tmp/amon-manos --lamina                        # todos los objetos en una imagen
bun blood/entities/demo/correr.ts /tmp/amon-manos --usar 60,8,28 --que=0          # 1 mirarlo, 2 sacarlo, 3 guardarlo, 4 que lo corten
```

**Las manos** (`hands.blood`) son los brazos con esqueleto de las armas (`assets/models/firstperson/arms*.glb`, mitones o guantes, a elección) también con herramientas, comida, tarjetas y colocables. `View` dice dónde va el objeto, igual que siempre; `HeldArms` apoya la palma, pone los dedos que ya vienen resueltos sobre ese modelo (`hold_data.blood`, que escribe `bun tools/assets/src/build.ts holds`), saca el antebrazo hacia el hombro y mueve la otra mano con los gestos de `touches.blood` y `uses.blood`. Un objeto nuevo sin renglón propio va sobre la palma; su agarre se agrega en `tools/assets/src/firstperson/holds.ts`.

**Curarse** (`uses.blood`): la jeringa, la venda y el botiquín son modelos de verdad, con piezas que se mueven (`part_of`, en `gun_parts.blood`): émbolo y líquido, tapa, y el rollo que sale en la mano. Los dedos de la jeringa y el pulgar que empuja son sus dos renglones de `hold_data.blood`. La venda puesta y la tira hasta el rollo las dibuja `draw_wrap`, con la tela del mismo modelo. En una partida, con video:

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/otros.ts /tmp/amon-otros curarse --propio      # sin --propio, visto por otro
```

## Cajas, puertas y bolsas

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/tocar.ts /tmp/amon-tocar tiras militar puerta      # sin nombres, todas
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/tocar.ts /tmp/amon-tocar video elite
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/tocar.ts /tmp/amon-tocar medir
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/tocar.ts /tmp/amon-tocar fps
bun blood/ui/demo/cajas.ts /tmp/amon-cajas                     # la interfaz sola, con botín a mitad de aparecer
bun blood/entities/demo/correr.ts /tmp/amon-gestos --gestos 0,2,5,25
```

`medir` pone dos jugadores y 100 ms de ida y vuelta: quién ve la tapa y hasta cuándo, forzar y sus trampas, cuánto espera el panel, tomar todo y el reinicio. `fps`, los cuadros por segundo quieto y talando.

## Las armas

Los modelos vienen en una malla sola; `entities/gun_parts.blood` les separa corredera, cerrojo, cargador y caños al cargarlos, por dónde está cada isla de triángulos. Qué hace cada pieza y cada mano al recargar, cuánto patea y cuánto tarda en apuntar cada arma está en `entities/gunplay.blood`; de dónde salieron las ideas, en `docs/FPS-ABIERTOS.md`. **Si se cambia un modelo de arma**, `gunplay_tests.blood` avisa si una pieza dejó de salir.

```sh
bun blood/entities/demo/correr.ts /tmp/amon-armas --recargas 5,52                 # tiras cuadro por cuadro, sin partida; --clases=0,1,2
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/armas.ts /tmp/amon-armas fusil    # sin nombres, todas
```

Lo segundo, en una partida: los tiros que cuenta el servidor, cuánto sube la mira y cuánto vuelve, y la recarga a tiempo con sus ruidos.

**El tiro** (`entities/gunfire.blood`): fogonazo, su luz, humo que queda en el caño, chispas, marcas de bala y agua. Lo de cada arma está en `blaze_of`, y sale de la boca que dicen `Hold.muzzle` y `Hold.bore`: un arma nueva con esos dos números ya lo tiene. Lo que salta y las vainas, en `debris.blood` (`Debris.bullet`, `eject`). Qué se muestra y cuándo, en `client/game/bullets.blood`; lo que sacude, en `Body.blast`, que no corre el centro de la pantalla. Todo lo transparente de los tiros va en el orden 21 (`OVER_WATER`): el agua se dibuja en el 20 y taparía lo de antes.

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/tiros.ts /tmp/amon-tiros video escopeta      # contra madera, piedra, metal, tierra y agua; --noche, --mira
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/tiros.ts /tmp/amon-tiros calma               # con «menos movimiento» nada sacude; blanco: acertarle a otro
AMON_SERVIDOR=/tmp/amon-server AMON_BOTS=/tmp/amon-bots bun blood/ui/demo/tiros.ts /tmp/amon-tiros rafaga
```

## Las armas con esqueleto

El camino nuevo de la primera persona, con todas las armas de fuego y la ballesta: `entities/first_person.blood`. Los brazos (`models/firstperson/arms.glb`) y el arma comparten un esqueleto y los mueven clips de un artista; `View` pone encima balanceo, inercia, retroceso y apuntado, igual que antes. Un arma sin planilla sigue por el camino viejo («Las armas», arriba).

- **Sumar un arma:** devolver su modelo y su `ArmSpec` en `entities/fp_<arma>.blood`. Nada más: las miras y la boca salen de los marcadores del modelo. Si al apuntar el guion no asoma por la muesca del alza, `ArmSpec.notch` levanta la línea de tiro sobre el marcador.
- **Clips de más, si el arma los trae:** `fire_last` es el tiro que la deja vacía, e `idle_empty`, cómo queda (la corredera atrás). Sin ellos van `fire` e `idle`.
- **El cerrojo se abre dentro del tiro** (`ArmSpec.bolted`): el clip `fire` trae los dos movimientos y termina antes de que el servidor deje tirar otra vez; la vaina salta cuando suena `Cue.BOLT_BACK` de `cues_fire`. Con la última bala no se abre, y se empieza por ahí al recargar.
- **El `hip` de la planilla está también en el armado** del cerrojo (`enfield.ts`) y de las demás, menos el fusil automático (`tools/assets/src/firstperson/weapons.ts`): de ahí salen los hombros. Si se cambia uno, se cambia el otro y se rehace el modelo; si no, una manga se puede cruzar delante del ojo.
- **Las que vienen sin manos** (pistola de caño y subfusil) las arma `tools/assets/src/firstperson/homemade.ts`: toma el cuerpo y las manos de otra, cierra cada dedo hasta tocar este modelo y hace la recarga con marcas. El óxido, la soldadura y el alambre de las caseras salen de `workshop.ts` y `looks.ts`; `tools/assets/test/homemade.test.ts` mide en milímetros si una mano flota o atraviesa.
- **`Cue.SHELLS_OUT`** tira las vainas sin otro ruido: en la escopeta salen con la mano, un rato después de que se abre.
- **El clip sale del estado del juego**, no de un reloj propio (`ArmRig.wanted`): la recarga dura lo que dice el servidor y `ArmSpec.pace` reparte ese tiempo. Lo que se corta a la mitad se funde desde donde estaba.
- **Apuntando**, brazos y arma se corren juntos para que la línea de tiro no se mueva, haga lo que haga el clip.
- **Tocar, empujar o forzar algo** lo hace la izquierda del mismo esqueleto, que dobla el codo hasta donde va la mano libre (`ArmRig.reach_out`).
- **La opción «Manos»** (mitones o guantes) cambia estos brazos y los de todo lo demás: son los mismos.
- **El arco** se arma por código en `tools/assets/src/firstperson/bow.ts` (`bun tools/assets/src/build.ts firstbow world`; los dos, porque el de afuera sale del propio). La cuerda va siempre en el plano del arco, en dos mitades rígidas que se juntan en la flecha, y no cambia de largo: las palas se doblan lo que haga falta. Esa cuenta está dos veces, en `bow.ts` y en `entities/archery.blood` (el de los demás), y una prueba compara los clips con ella. `ArmRig.tension` es lo que se ve tensado; la flecha se ve con una cargada o, recargando, desde `ArmSpec.fetched`.
- **Armas adaptadas** (`tools/assets/src/firstperson/adapt.ts`): el modelo de un autor con los huesos y los clips de otra arma. Se parte en sus cáscaras sueltas, cada una va a su hueso, y lo que no le calza (la perilla, el cargador de costado de la STEN) se corrige en `retakes.ts`.
- **Mira telescópica:** con `Feel.scope` mayor que 0, al llegar el arma al ojo (`in_scope`) el juego aumenta la vista, deja de dibujar lo que va en la mano y la interfaz pone el tubo y los hilos (`.scope`). Entre tiro y tiro baja, para que se vea mover el cerrojo.
- **Para mirar el arco:** `demo/correr.ts <carpeta> --primera 4 --tiras=tension` (cinco tensiones, en la cadera y apuntando), `--filas arco,arco-afloja,arco-ultima --giros=0,1.57` (el de otro) y, en una partida con el mouse, `bun blood/ui/demo/arco.ts <carpeta>`.

```sh
bun blood/entities/demo/correr.ts /tmp/armas --primera 52        # todo en tiras, y en 4:3 y 21:9
bun blood/entities/demo/correr.ts /tmp/armas --primera 52 --sin-armar --cadera=0.1,-0.17,-0.3,0,0.02,0,0.32     # otro encuadre, sin compilar
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/primera.ts /tmp/primera 52     # filmada en una partida
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/armas.ts /tmp/armas --armas 55,57,58 --medida 1680x720     # apuntar, tirar y recargar varias, propias y vistas por otro
```

## Eventos

Avión con caja, señal de humo y caja con traba: `CONTRATOS.md` (Eventos). Para verlos sin esperar, `event drop Ana` en la consola del servidor, o `"eventSpeed": 60` en `server.json`.

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/eventos.ts /tmp/amon-eventos            # avion,senal,caja
```

Los tres con dos Chrome, el servidor reiniciado a mitad de cada uno y capturas.

## Las pisadas

```sh
bun blood/scripts/pasos.ts <carpeta con los .wav> --medir --escuchar /tmp/oir            # rehace pasos.bin
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/sonidos.ts /tmp/amon-sonidos pasos      # recorre los nueve suelos y lo graba; --solo=nieve,madera, --medir
```

Salen de caminatas grabadas: el guion separa cada paso, descarta los que no se parecen al resto y elige los que más se despegan del fondo. Los .wav son los de FSD50K (Zenodo) con el número que figura en el guion. Que asomen sobre el viento importa más que la toma: con el viento de antes no se oían.

## Animales y ambiente

```sh
bun blood/scripts/animales.ts <FSD50K> <Yellowstone> --medir --escuchar /tmp/oir      # también cosas.ts; ambiente.ts rehace los lechos
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/sonidos.ts /tmp/amon-sonidos animales  # o ambiente: bosque de día y de noche, costa, nieve, tormenta
```

La segunda carpeta son los .mp3 de la fonoteca de Yellowstone, con su nombre. Los lechos no se bajan al entrar: cada uno, la primera vez que hace falta.

## El sonido de las armas

Disparos, recargas, impactos de bala y vainas son grabaciones CC0 mezcladas y niveladas por `blood/scripts/disparos.ts` (de dónde salió cada una, en `assets/CREDITOS.md`). Qué suena y cuándo, en `client/game/shots.blood`.

```sh
bun blood/scripts/disparos.ts <carpeta con las fuentes> --medir --escuchar /tmp/oir       # rehace armas.bin; volumen y pico de cada toma
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/disparos.ts /tmp/amon-disparos --lejos=90   # video con sonido, de cerca y de lejos; --casa, --medir
```

Lo segundo graba lo que sale por el parlante, ya mezclado, y mide volumen y pico por arma. Para un arma nueva: una fila al final de `GUNS` en `disparos.ts` y de `gun_row`, y correr cinco lugares lo que viene después (`HANDS`, `HARD` y las vainas ahí; de `PISTOL_MAG_OUT` en adelante, `GUN_ROWS` y `stand_in_of` en `shots.blood`; `SOUND_COUNT` y `Sound.VOICE`). Su recarga ya suena si su planilla tiene los momentos.

## Pruebas con navegador contra Blood

Las herramientas en TypeScript le preguntan el mundo al juego con `blood/mundo/index.ts`: las mismas funciones que `shared/src/worldgen`, más `biomeAt` y `reservedSitesOf`, contestadas por `blood/worldgen` compilado a WASM. Compila solo la primera vez después de un cambio. Las que sirven para los dos juegos (`e2e`, `bots`, `medir`) importan `tools/mundo.ts`, que elige según `AMON_SERVIDOR` o el cliente de `AMON_CLIENT`.

`bun run e2e` corre contra el servidor TypeScript y saltea la tanda `sitio`, que necesita los edificios. Contra Blood (las rutas, absolutas):

```sh
bun blood/scripts/build.ts
blood/scripts/blood.sh build amon.server.main -o /tmp/amon-server
AMON_SERVIDOR=/tmp/amon-server AMON_CLIENT="$PWD/blood/dist/client" bun run e2e sitio juego
```

El puesto, los encargos y la cantera, con Chrome y capturas (`puesto`, `cantera` o `caza`; las trampas también):

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/puesto.ts /tmp/amon-puesto 7:4096 puesto
```

## Partida en el navegador

Cualquiera arma una partida desde la página sin instalar servidor: `hosting.wasm` corre en un Worker del navegador del anfitrión, guarda en IndexedDB y los amigos entran con un link `/?sala=…` por WebRTC. La pestaña «Crear partida» aparece solo si `/signal/info` contesta (en el servidor de siempre en el 28900 no se ve). Contrato: `CONTRATOS.md`, «Partida en el navegador».

Para correr la página junto con el servicio de presentación en Bun (local o en la red de la casa):

```sh
bun blood/scripts/build.ts
bun blood/signal/serve.ts --client blood/dist/client --port 28920            # opcional: --page https://… --host 0.0.0.0
```

Para separar página estática y presentación (Cloudflare Pages + Worker con Durable Object en `blood/signal/worker.ts` y `blood/signal/wrangler.toml`), se fija `<meta name="amon-signal" content="https://…/signal" />` en `index.html` y `PAGE` en el Worker.

Pruebas y mediciones de la partida en el navegador:

```sh
AMON_CLIENT="$PWD/blood/dist/client" bun run e2e sala                       # flujo entero (localhost e IP de red, sin contexto seguro)
bun blood/hosting/pruebas/medir.ts /tmp/amon-bots 6 20                      # pestaña adelante, atrás y minimizada
bun blood/hosting/pruebas/costo.ts /tmp/amon-server /tmp/amon-bots          # costo para el anfitrión en calidad media (benchmark.ts)
```

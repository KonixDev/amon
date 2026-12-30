# AMON en Blood · Contratos

`docs/DISENO.md` y `docs/CONTRATOS.md` siguen mandando: mismo juego, mismos números, mismo protocolo, mismo mundo. Acá va solo lo propio de Blood. El TypeScript de `shared/`, `server/` y `client/` está congelado y es la referencia de las etapas 1 y 2: ante una duda, se lee y se corre. Lo de la etapa 3 existe solo acá.

## Paquetes
| Carpeta | Paquete | Qué tiene | Reemplaza a |
|---|---|---|---|
| `config` | `amon.config` | constantes | `shared/src/config.ts` |
| `worldgen` | `amon.worldgen` | generación del mundo | `shared/src/worldgen/` |
| `protocol` | `amon.protocol` | enumerados, mensajes y códec | `shared/src/protocol/` |
| `sim` | `amon.sim` | movimiento, choques, rayos, proyectiles | `shared/src/sim/` |
| `game` | `amon.game` | reglas, recetas, construcción | `shared/src/game/` |
| `server` | `amon.server` | servidor | `server/src/` |
| `sites` | `amon.sites` | edificios de los sitios: rumbo, cajas de choque, faroles y lugares de botín; un archivo de datos por edificio, que escribe Blender | – |
| `caves` | `amon.caves` | cuevas: plano por módulos según la semilla, grilla de piso y techo, luz, vetas y lugares de adentro | – |
| `bounce` | `amon.bounce` | la luz que rebota y el cielo que se ve desde adentro, en una grilla alrededor del ojo; corre en un Worker | – |
| `web` | `amon.web` | puente con el navegador: declaraciones en Blood y `puente/*.ts` | lo que toca el DOM |
| `gfx` | `amon.gfx` | WebGL2: shaders, sombras, `.glb`, texturas | Three.js |
| `ui` | `amon.ui` | interfaz: estado → árbol de elementos | `client/src/ui/`, `textos.ts` |
| `nature` | `amon.nature` | cielo, luz, vegetación y pasto | `client/src/render/world/{sky,scattering,vegetation,grass,models}.ts` |
| `entities` | `amon.entities` | jugadores, piezas, bolsas, proyectiles, arma en mano, efectos | `client/src/render/entities/` |
| `world` | `amon.world` | terreno, agua, Workers; junta todo lo dibujado | el resto de `client/src/render/world/`, `client/src/workers/` |
| `client` | `amon.client` | `client.wasm`: juego, red, sonido y las funciones que exporta | `client/src/game`, `client/src/net` |
| `guards` | `amon.guards` | guardias de los sitios: mapa de pasos, sentidos, memoria, escuadra, coberturas y puntería; sin red ni dibujo | – |
| `fauna` | `amon.fauna` | animales: sentidos, conducta, manadas, población y lo que deja un cuerpo; sin red ni dibujo | – |
| `worker` | `amon.worker` | `worker.wasm`: una instancia por Worker, sobre `amon.world` | – |
| `hosting` | `amon.hosting` | `hosting.wasm`: el juego de `server` en un Worker del navegador de quien arma la partida | – |
| `bots` | `amon.bots` | jugadores simulados | `tools/bots/` |
| `golden` | `amon.golden` | lector de casos y casos generados con el TypeScript | – |

Un paquete no usa a otro que no esté en su `package.blood`. `caps: []` en todo salvo `server`, `bots` y `hosting` (depende de `server`, y Blood pide declarar lo que declara él; no usa ninguna).

## Reglas
- Blood 0.0.23, fijada. Antes de escribir: `share/skill/SKILL.md` y sus `references/` dentro del toolchain instalado (por defecto, `~/.blood/toolchains/0.0.23/share/skill/`). Las firmas de `std` están en `std.sig` y las de los paquetes, en `pkg.sig`, al lado.
- Se compila con `blood/scripts/blood.sh`. Con más gente trabajando a la vez, `AISLADO="<mis paquetes>"`: copia propia, donde lo de los demás está como en el último commit.
- `firmas.blood` tiene las firmas públicas sin cuerpo. Al implementar una se la borra de ahí; el archivo desaparece cuando queda vacío. Una firma no se cambia por cuenta propia: se avisa a quien integra. Sumar funciones propias, sí.
- **Números:** en TypeScript todo es f64. Acá también: se calcula en `f64`, en el mismo orden de operaciones, y `f32` aparece solo donde allá hay `Float32Array` o `Math.fround` (`.to_f32()`). `Math.imul`, `>>>` y compañía van en `u32`/`i32` con `@overflow(wrap)` o `wrapping_*`. `Math.round(x)` no es `(x + 0.5).floor()` en los bordes: ver `js_round` en `protocol/codec.blood`. En `worldgen`, solo `+ - * /`, enteros, `sqrt`, `floor`, `abs`, `min` y `max`: ni `mul_add` ni trigonometría.
- Enumerados de red: `u8` con constantes (`amon.protocol.ItemId.WOOD`). `null` es `Option`. Inventarios: `mut` + `bool`, todo o nada.
- Lo que llega por red es hostil: tamaño, rango y finitud antes de usarlo, sin `[i]` que pueda pasarse ni aritmética que pueda desbordar (en Blood las dos cosas frenan el programa). Tablas con claves que elige un cliente: `std.SecureMap`.
- Código e identificadores en inglés; comentarios y textos visibles en español rioplatense. Los textos, solo en `ui/textos.blood` y `server/texts.blood`. La excepción es `web/puente/textos.ts`: lo que dice el puente cuando el juego no puede hablar (todavía no arrancó o se cayó).
- Sin copias escondidas en lo que corre por paso o por cuadro: búferes reutilizados, `get_view`, `v[i]`.
- Tests en `*_tests.blood` al lado del código. Cada caso de las pruebas de TypeScript del módulo tiene el suyo.

## Servidor de juego
`server/game/` se reparte en `core` (estado y avisos), `players` (jugadores, combate, recursos, bucle), `build` (construcción, armario, cerraduras, explosivos) y `craft` (fabricación, contenedores, bolsas, sitios). El estado es un solo `Core`; se pasa él y el número de lo que se toca. Las filas se editan en su lugar: `if g.players.at(id) is .Some(i) { g.players.rows[i].hp -= 5 }`; `i` no se guarda de una llamada a otra.

## Casos generados
`golden/gen/<modulo>.ts` corre el TypeScript actual (los del mundo, el `.wasm` de `mundo/`, que las pruebas comparan con el nativo) y escribe `golden/casos/<modulo>.txt` (formato en `golden/golden.blood`). Cada módulo tiene un `golden_tests.blood` que los recorre: `std.sys.Fs.read_text("golden/casos/<modulo>.txt")` (la raíz es `blood/`). El nombre de cada caso es el de la función en Blood y los argumentos van en el orden de su firma.

## Estado en WASM
Blood no tiene variables globales: el estado vive en una caja (`std.hot.box_new`) y cada `@export` recibe su número. Se saca con `box_take`, se usa y se devuelve con `box_put`. Por eso JavaScript nunca llama a un `@export` mientras corre otro: el puente encola.

### Lo que exportan `client.wasm` y `worker.wasm`
`h` es la caja de estado. `[u8]` llega como puntero + largo, en memoria pedida con `blood_alloc` y liberada por el puente al volver. Los `u32` llamados `on`, `ok` o `down` son 0 o 1.
```
amon_init(query: [u8], served: [u8], width: u32, height: u32, dpr: f64) -> u64     served = host:puerto de la página, vacío en el programa instalado
amon_frame(h, now: f64)                      un cuadro (requestAnimationFrame)
amon_resize(h, width: u32, height: u32, dpr: f64)
amon_key(h, code: [u8], down: u32, repeat: u32)          code = KeyboardEvent.code
amon_pointer_move(h, dx: f64, dy: f64)       con el mouse tomado
amon_pointer_button(h, button: u32, down: u32)
amon_wheel(h, dy: f64)
amon_lock_changed(h, on: u32)                pointer lock
amon_blur(h)
amon_fetched(h, id: u32, ok: u32, blob: u32, bytes: u32)
amon_image(h, id: u32, image: u32, width: u32, height: u32)     image 0 = falló
amon_worker_message(h, worker: u32, data: [u8], blob: u32)
amon_socket_open(h, id: u32) · amon_socket_message(h, id: u32, data: [u8]) · amon_socket_close(h, id: u32)
amon_timer(h, id: u32)
amon_ui_event(h, handler: u32, kind: u32, value: [u8], x: f64, y: f64)     lo que declaró `ui`
amon_query(h, name: [u8], args: [u8], mut out: [u8]) -> u32     `window.__amon`: JSON; devuelve el largo (si no entra, se repite con más lugar)

worker.wasm:  amon_worker_init() -> u64 · amon_worker_message(h, data: [u8], blob: u32)
```

## Partida en el navegador
Cualquiera arma una partida desde la página, sin instalar nada: el mismo `Game` corre en un Worker suyo y los amigos entran con un link, directo de navegador a navegador (WebRTC). El servidor de siempre no cambia. Medido en `hosting/pruebas/medir.ts`.

### Direcciones e identidad
- **Sala:** 16 letras o cifras `a-z2-7`: base32 sin relleno de los primeros 10 bytes de SHA-256 del **secreto** (32 bytes al azar, de `crypto.getRandomValues` en `guardado.ts:randomHex`). El secreto queda en el navegador del anfitrión: con él, y solo con él, se vuelve a abrir la misma sala otro día. Lo calcula TypeScript en `guardado.ts:roomOfSecret` y `signal/rooms.ts:roomOfSecret` (con SHA-256 puro sin `crypto.subtle`, así anda también en `http://192.168.x.x`), con los mismos casos fijos que `ui/address.blood`.
- **Creación en el navegador:** la pestaña «Crear partida» ofrece mundos de 2 × 2 km y 4 × 4 km (más PvP sí/no); 8 × 8 km queda para el servidor dedicado o de escritorio.
- **Link:** `<página>/?sala=<sala>`. `<página>` es la que diga la presentación; si no dice, la de esta pestaña.
- **Para el cliente es un servidor más:** `host` = `sala:<sala>`, `socket_url` = `amon-room:<sala>`, clave guardada en `amon.token.sala:<sala>`. Los mensajes son los mismos bytes. El puente decide: si la sala es la de esta página, va al Worker; si no, por WebRTC.
- **Administrador:** la identidad del anfitrión (`identity_of` de su clave para esa sala) es la única en `Config.admins`.

### `hosting.wasm`
```
amon_hosting_init(rules: [u8], owner: [u8], rows: [u8], salt: [u8], now: f64) -> u64    rules = JSON {name,seed,size,players,pvp}; owner = clave del anfitrión (32 bytes); rows = filas guardadas, vacío = mundo nuevo
amon_hosting_event(h, kind: u32, conn: u32, data: [u8], now: f64)      0 se conectó · 1 mensaje · 2 se cortó
amon_hosting_backlog(h, conn: u32, bytes: u32)      lo que esa conexión tiene sin salir; vale para el próximo paso
amon_hosting_step(h, now: f64) · amon_hosting_left(h, now: f64) -> f64      da los pasos que toquen; ms hasta el próximo
amon_hosting_save(h) · amon_hosting_stop(h)      guardar ya · avisar, cortar a todos y dejar lo último para guardar
```
Contesta por `Host.reply`; el primer byte dice qué es: 1 envíos `[conexión u32, largo u32, bytes]…` (largo `0xffffffff` = cortar) · 2 filas para guardar · 3 conexión que saludó (u32) · 4 no se puede abrir lo guardado (texto para mostrar).
- **Sin reloj propio:** `std.perf.now_ns` no anda en WASM. Los topes por paso van por cantidad: `Terrain.per_turn` y `Core.prepare_turns` (1 acá; sin tope en el servidor). La duración de los pasos la mide el puente.
- `salt` (32 bytes al azar) se mezcla en la clave de las tablas con claves ajenas, que acá no puede salir del reloj.

### Guardado
Base `amon` de IndexedDB: `parties` (una fila por sala: secreto, nombre, semilla, tamaño, PvP, `worldgen`, `format`, creada, jugada, `lease`) y `rows` (`[sala, clave]` → texto). Claves: `world`, `player/<identidad>`, `piece/<id>`, `bag/<id>`, `resource/<id>`, `team/<id>`, `ban/<identidad>`, `trade`, `events`; el valor es JSON hecho con los mismos `pack_*` de `server/store.blood`. En bytes: `[largo u16, clave, largo u32, valor]…`, largo `0xffffffff` = borrar.
- El juego entrega solo lo que cambió, cada 30 s, al ocultarse la pestaña y al cerrar. El puente lo escribe en una transacción; lo que no se pudo escribir queda pendiente, se junta con lo próximo y se avisa en pantalla.
- **Una pestaña por partida:** `lease` es un número al azar con hora, renovado cada 5 s. Otra pestaña no abre con uno de menos de 15 s, y cada guardado comprueba que siga siendo el suyo.
- Otra versión del mundo: igual que `check_params` del servidor. `format` más nuevo que el conocido: no se abre ni se toca.
- **El navegador guarda por dirección:** si la página cambia de dirección (el túnel sin cuenta), lo guardado queda en la anterior. Por eso se puede bajar una copia y abrirla en otra página. El archivo es ajeno: se valida entero antes de escribir nada.

### Red
- Un `RTCDataChannel` ordenado y confiable por amigo. Cada envío lleva un byte adelante: 1 = sigue, 0 = último pedazo; pedazos de 16.000 bytes. Del amigo, hasta `MAX_MESSAGE_BYTES`; del anfitrión, hasta 4 MB. Algo mal formado corta.
- Lo que hacía `net.blood` lo hace el puente: hasta 8 jugadores, 8 sin saludar a la vez, y se corta a quien junta más de 4 MB sin leer. Los ritmos y los 10 s para saludar ya los cuida `Game`.
- **Pestaña atrás:** Chrome le baja la prioridad al proceso y los pasos pasan de 0,6 a 131 ms. No lo hace con una salida de sonido andando: mientras la partida está abierta suena una constante de -100 dB, que no se oye. Se prende en el clic de «Crear».

### Presentación (`blood/signal/`)
Solo pasa las señas de WebRTC: no ve la partida. `rooms.ts` es el núcleo sin nada del entorno (incluye el directorio de salas públicas); `serve.ts` lo corre en Bun junto con la página (`bun blood/signal/serve.ts --client blood/dist/client --port 28920`) y `worker.ts` + `wrangler.toml`, en Cloudflare con un Durable Object por sala y un `DirectoryObject` global para la lista. En Cloudflare, `RoomObject` usa la WebSocket Hibernation API (`state.acceptWebSocket` y handlers `webSocketMessage`/`webSocketClose`/`webSocketError`/`alarm`), persiste el rol y el estado mínimo de cada conexión en su attachment (`serializeAttachment`) y reconstruye `Rooms` al despertar sin usar timers (`setInterval`/`setTimeout`); los vencimientos (socket ocioso e invitado pendiente) se atienden con una alarma del Durable Object agendada únicamente cuando hay vencimientos pendientes, de modo que una sala con solo el anfitrión conectado hiberna sin consumir cuota de duración. El contrato de mensajes no cambia. La página usa `<meta name="amon-signal">`; vacío = `/signal` de donde vino.
```
GET /signal/info → {"signal":1,"page":string|null,"ice":[urls stun/turn]}      sin esto (el servidor de siempre da 404) no se ofrece «Crear partida»
GET /signal/public → {"signal":1,"rooms":[{"id","name","owner","size","pvp","players","max"}]}   CORS `*` y `no-store`, como `/signal/info`; `size` 2048 o 4096
WebSocket /signal/<sala>, mensajes JSON:
  anfitrión → {t:"host",secret} · {t:"to",id,data} · {t:"drop",id} · {t:"public",secret,name,owner,size,pvp,players,max} · {t:"unpublic",secret}
  anfitrión ← {t:"ready"} · {t:"from",id,data} · {t:"gone",id} · {t:"taken"} · {t:"listed",ok:true|false,on:true|false,code?:"full"|"invalid"}
  amigo → {t:"join"} · {t:"data",data}      amigo ← {t:"data",data} · {t:"error",code:"no-room"|"full"|"busy"}
```
`secret` en hexadecimal; se acepta si da esa sala. Ofrece el amigo y contesta el anfitrión. El amigo cierra al abrirse el canal; el anfitrión queda y, si se corta, reintenta sin frenar la partida. Topes: 16 KB y 64 mensajes por amigo, 60 s para conectarse, 16 amigos esperando por sala, 5 entradas por segundo por sala.
- **Lista pública:** solo el anfitrión de la sala, con su mismo `secret`, publica, actualiza o da de baja (`public` / `unpublic`); el directorio nunca guarda ni expone el secreto. `name` (partida) y `owner` (anfitrión) se sanean (sin caracteres de control, espacios colapsados, máximo 24); `pvp` booleano, `max` y `players` enteros de 1 a 8 con `players <= max`; `size` 2048 o 4096. Un mensaje inválido o de un amigo corta el enchufe (1008). Tope 150 salas; vencen a los 40 s sin latido (el anfitrión manda `public` cada 12 s y al cambiar los jugadores). Salen de la lista al despublicar, al cerrarse la sala, al cortarse el anfitrión o cuando otro toma la sala (`taken`). Orden: más jugadores primero y luego por código de sala. En Bun el directorio vive en `serve.ts`; en Cloudflare `RoomObject` reporta a `DirectoryObject` (binding `PUBLIC`, migración `v2`) y `GET /signal/public` se lo pide.

### Puente
- `Host.party(id, action, args)`, contesta por `amon_fetched` con JSON: `PARTY_LIST` 0 · `PARTY_OPEN` 1 · `PARTY_CLOSE` 2 (guarda y avisa antes de cortar a los amigos) · `PARTY_DELETE` 3 · `PARTY_EXPORT` 4 · `PARTY_IMPORT` 5 (abre el selector de archivos) · `PARTY_INFO` 6 (consulta `/signal/info` y dice si la página es local o de red local) · `PARTY_COPY` 7 (copia el link sincrónicamente con `execCommand` sin usar `navigator.clipboard`) · `PARTY_PUBLIC_LIST` 8 (consulta `/signal/public` con timeout y JSON validado: `{ok:true,rooms}` o `{ok:false,error:"service"|"invalid"}`, sin cortar si no contesta) · `PARTY_PUBLIC` 9 (`{on}` publica o saca de la lista la partida abierta; `{ok:false,error:"local"|"not_open"}` si no se puede). `PARTY_OPEN` acepta `ownerName` y `public` (pública al crear; se ignora si la página es local), y contesta `public`.
- `amon_party(h, kind: u32, data: [u8])` a `client.wasm`: 1 link (`{state:"open"|"lost"|"taken",page,link,local}`) · 2 la partida se cayó (`{code:"lease_lost"|"failed",detail}`) · 3 no se pudo guardar · 4 volvió a guardar · 5 jugadores conectados (`{count,max}`) · 6 pública (`{on,ok,code?:"full"|"invalid"}`).
- La lista pública solo se ofrece en navegador cuando `/signal/info` contesta y la página no es `localhost` ni red local (`localKindOf`); se refresca cada 10 s mientras la pestaña «Públicas» está visible y al tocar «Refrescar». Entrar usa `sala:<sala>` / `/?sala=`.
- `amon_socket_failed(h, id: u32, reason: u32)`, antes de `amon_socket_close`: 1 no hay nadie en esa sala · 2 las dos redes no se pudieron conectar · 3 no contesta la presentación · 4 llena.
- Se registra `beforeunload` mientras haya una partida abierta en la pestaña o una conexión activa como invitado/cliente (WebRTC o WebSocket), salvo con `?prueba=1`; si hay partida abierta, además guarda al salir y avisa en «listo» y en la pausa (con el link, botón de copiar, conteo y si el link sirve solo en esta PC o en la red local).
- Con una sala el saludo se espera 25 s, no 8: armar la conexión puede tardar. Con `/?sala=<código>` la entrada pide solo el nombre. Si el anfitrión se corta sin cerrar, el amigo ve que se espera a que vuelva y entra solo cuando reabre.

## Mundo v4
`WORLDGEN_VERSION` 4 (2 = biomas; 3 = relieve a escala de persona, objetos nuevos y parajes; 4 = acantilados); el TypeScript se quedó en la 1. Lo que se aparta de `docs/CONTRATOS.md` §4:
- **`biome_at(w, x, z) -> [f64; 4]`:** pesos que suman 1, en el orden de `Biome`: 0 templado, 1 árido, 2 tundra, 3 nieve. `Globals.biome` los guarda por nodo de 16 m, 4 bytes que suman 255; en `globals_to_bytes` va después de `moisture`.
- **`Globals.lay`:** después de `biome`, 4 bytes por nodo: cuánto hay de lomas, escalones, cañadas y médanos (0 a 255).
- **`Globals.sites`:** primero los tipos 0–5, después 8 `TRADING_POST` (radio 40, llano, con camino), y al final 7 `LARGE_CAVE` (radio 72; un camino llega hasta el borde) y 6 `SMALL_CAVE` (radio 36). Las cuevas no aplanan ni limpian: `y` es la altura natural del centro. Después de las cuevas, los parajes: 9 naufragio (radio 16), 10 caleta (15), 11 avión caído (17), 12 torre de vigía (9), 13 puesto de estancia (18), 14 capilla (14), 15 retén (15), 16 antena (10) y 17 aserradero (18). Los de radio menor a 20 deforman hasta `radio · 1,25 + 9` m; los demás, hasta `radio · 1,5 + 24`. En 9 y 10 `y` es 1,2 y se aplana solo del lado de tierra: `seaward(w, x, z)` da la dirección al mar. `sites_of` da los que tienen edificio (`has_building`) y `reserved_sites_of`, los demás.
- **Aparición:** playas templadas o de tundra de la isla principal.
- **`PropKind` nuevos:** 11 peñasco (radio 3,1 m, alto 4,2), 12 aguja (2,8 y 8), 13 laja (3,5 y 1), 14 barril, 15 chatarra, 16 auto, 17 camioneta, 18 poste y 19 bote; `yaw` del poste y de los autos sigue al camino. Los peñascos pueden ir hasta 1,4 m hundidos en la ladera. `MATERIALS` no cambia: cardones, espinillos y matas secas son aspecto de los pinos y arbustos de siempre (`nature/species.blood`); el brezo y el desierto, capas que son solo del dibujo.
- **Hitboxes y follaje reales de objetos naturales (`sim/props.blood`):** `prop_collider` y `prop_collider_at` conservan el envolvente y los valores del TypeScript congelado (compatibilidad golden), mientras el choque efectivo de servidor (`server/game/core/terrain.blood`), cliente (`client/game/world.blood`) y bots (`bots/world.blood`) usa `prop_colliders_in` / `prop_colliders_placed` (con `biome` y `slope` medidos con `sector_slope` / `prop_slope_reach`): `CAR`, `VAN` y `BOAT` se descomponen en cajas sólidas y zonas vidriadas/vanos abiertos con `see_through: true` (frenan cuerpo, dejan pasar balas), hundidos en ladera igual que `nature/workers.blood`; `CRAG` usa 3 cilindros escalonados (`r = 2,55 / 1,75 / 1,00`) hundidos por `slope`; `ROCK_SMALL` mantiene base pisable hasta `0,32 m` y suma cresta `passable: true` hasta `0,42 m` para frenar balas sin trabar pasos; y en el bioma árido los pinos (`kind <= PINE_C`) usan `arid_tree_kind` (bit a bit igual a `nature/species.blood`) para chocar como `CACTUS` (`r = 0,27`, `h = 4,9`, sin follaje en `prop_foliage_in`) o `ACACIA` (`r = 0,21`, `h = 5,9`, copa propia en `prop_foliage_in`).
- **Acantilados** (`PropKind` 20 a 27, en `worldgen/cliffs.blood`): 20 bloques, 21 capas, 22 pizarra, 23 alcoba, 24 pilar, 25 bloque caído, 26 escombro y 27 arco de mar. Son terreno: `resource_def` les da total 0, no se pican ni se agotan. `y` es la base, por debajo del suelo más bajo que pisan; el frente mira cuesta abajo. Chocan con **varias cajas** por objeto (`amon.sim.prop_colliders_at`, tabla generada `sim/cliff_boxes.blood`), todas con el `resource_id` del objeto; `prop_collider` da solo lo que ocupan enteros. En cada boca de cueva `caves` agrega, con las vetas, un dintel detrás del borde y una jamba por lado, donde entran sin tapar el paso.

## Mapa y bolsas de dormir
- **Celda:** 128 m. Columna de oeste a este con letras (A…Z, AA…) y fila de norte a sur desde la 1: `amon.ui.cell_name`.
- **Láminas:** `Host.picture_open/put/from_gl` escriben píxeles en un `<canvas>` con número y `Dom.picture` lo pone en la página. Las de los niveles enteros del mapa son la 1 y la 2; las de detalle, de la 3 en adelante; el retrato 3D del jugador en el inventario usa la `100000` (`PORTRAIT_PICTURE_ID`).
- **`localStorage`:** `amon.map.<servidor>.<semilla>.<tamaño>` = `m x z,…,d x z` (marcas y última muerte, en metros). `amon.options` sin `key.map` es de antes del mapa: al leerlo, rotar deja la G.
- Recargar y rotar pueden tener la misma tecla: rota con el plano o un colocable en la mano.
- **Bolsas de dormir (`MAX_BEDS = 3`):** Blood baja el tope de 8 (TypeScript congelado) a **3 por jugador dentro de cada servidor** (límite por dueño, no global del servidor; la cuarta devuelve `ActionCode.NO_SPACE`, y `encode_server`/`decode_server` rechazan listas `Beds` de más de 3). En partidas guardadas con más de 3 bolsas del mismo dueño, `beds_of` entrega hasta 3 y no deja colocar otra hasta bajar de 3.
- **Elegir cama desde el mapa al morir (`ui/death.blood`, `ui/map.blood`, `ui/view.blood`, `client/game/game.blood`):** estando muerto con al menos una bolsa propia, la pantalla de muerte ofrece «Elegir en el mapa» (`Act.DEATH_MAP`), que abre el mapa mostrando la capa de bolsas y la marca de muerte (aun si estaban ocultas), con cada bolsa como botón seleccionable (deshabilitado si `ready_in_ms > 0`, distinguido por número y estado) y lista lateral clicable; tocar una manda `RespawnAt { piece_id }`, «Volver» o `Escape` regresan a la pantalla de muerte sin tomar el mouse, y revivir o perder todas las bolsas cierra el mapa solo. Estando vivo o sin bolsas el mapa no entra en modo selector.

## Puesto de intercambio, encargos y cantera
**Protocolo 16.** El puesto es el lugar 8 de `sites_of`: sumarlo a `has_building` no cambia el terreno, así que `WORLDGEN_VERSION` sigue igual.
- **Números:** piezas 84 defensa, 85 motor de la cantera, 86 tolva, 87 paquete, 88 mesa del puesto (nivel 2) y 89 fogón, todas `.World`: ni se rompen ni se levantan. Objetos 80 bidón de combustible (pila 5) y 81 paquete (pila 1; `extra` = la serie del encargo). Entidad 8 = quien atiende: `item` es su `VendorKind` y viaja en la lista de jugadores del `Snapshot`.
- **Dónde van:** `sites/fittings.blood`, en los ejes del edificio. `Placed.fittings` da las piezas y `Placed.keepers`, quienes atienden. Son piezas con `extra.spot` desde `0x0100_0000` (32 por sitio): se ponen al arrancar y, si cambia el lugar, se mudan. Quienes atienden no se guardan.
- **Zona sin pelea:** radio del sitio + 14 m. Un golpe adentro, o tirado desde adentro, no lastima y deja **marcado** al que pega por 5 min: las defensas le tiran, cualquiera le puede pegar y nadie le vende. Excepción: a quien lastimaste hace menos de 45 s te puede contestar en cualquier lado. Un guardia nunca lastima a quien está adentro ni lo ve (`may_hurt`, `gather_bodies`). Pegarle a quien atiende avisa una vez y marca la segunda. No se construye hasta 16 m más allá de la zona.
- **Animales:** la zona es un `amon.fauna.Haven`. Para ellos es una pared redonda (entra en `gather` como un sólido más, así que chocar, elegir rumbo y buscar camino la respetan solos), a quien está adentro no lo ven, no lo oyen ni lo muerden, y el que quedó adentro sale caminando.
- **Nadie se guarda ahí:** volver a entrar después de 60 s, o 10 min sin moverse, deja afuera, en el camino (`Placed.gate`).
- **Precios:** `game/trade.blood`. El lugar en `OFFERS` viaja y se guarda: se agrega al final. De cada oferta se guarda solo hasta cuándo tarda en volver lo vendido (`meta`, `trade.<n>`). Las pruebas no dejan pasar un precio con el que se gane revendiendo, reciclando, fabricando o cumpliendo encargos con lo comprado.
- **Botica y tarjetas:** la botica vende latas, papas, yodo y la cantimplora llena. De las tarjetas se vende solo la verde (con el fusible, en la ferretería): la azul y la roja se ganan adentro de las salas. La señal de humo no se vende.
- **Fogón** (`POST_FIRE`): `Use` con `TOGGLE` empieza a asar lo crudo que se lleva encima, una unidad de cada pila (hasta cuatro) cada 8 s y sin madera (`post/fire.blood`). Se corta a más de 1 m del alcance de la mano; repetir la orden no reinicia nada. Calienta como una fogata.
- **Encargos:** `game/jobs.blood`. Uno por jugador; el tablero sale de la semilla y de `world_ms` y cambia cada 20 min, con uno por renglón: traer, recuperar, cazar (`HUNT`, con su `Prey`: animales, lobos o guardias) y aguantar (la pala o una caja con traba, `HOLD_CRATE`). Lo que baja alguien les cuenta a los de su equipo a menos de 100 m (`note_kill`); lo herido alguna vez desde la zona sin pelea no cuenta (`Wound.fair`), y desde ahí el oso y el jabalí huyen en vez de embestir. La caja cuenta para quien está vivo a menos de 40 m cuando se abre (`note_crate`). Se guarda en la tabla `errands`.
- **Cantera:** un bidón = 3 min = 900 de piedra, 600 de metal y 240 de azufre. El bidón se gasta al arrancar. El motor hace ruido al prender y cada 75 s: 130 m para los guardias (`NoiseKind.ENGINE`), 55 para los animales.
- **Quienes atienden** son siempre las mismas cinco personas con su ropa (`entities/vendors.blood`); no viaja nada.

| Id | Cliente → servidor | Campos | Ritmo (ráfaga) |
|---|---|---|---|
| 34 | Talk | vendor u32 | 4 (6) |
| 35 | Trade | vendor u32, offer u8, count u8 (1–10) | 6 (10) |
| 36 | TakeJob | vendor u32, job u8 | 2 (6) |
| 37 | FinishJob | vendor u32 | 2 (6) |
| 38 | DropJob | – | 2 (4) |

| Id | Servidor → cliente | Campos |
|---|---|---|
| 105 | Shop | vendor u32, kind u8, offers lista (≤ 64) {offer u8, left u8}, jobs lista (≤ 8) {def u8, done bool}, nextMs u32 |
| 106 | Job | state u8 (0 nada, 1 en curso, 2 cobrado, 3 vencido), def u8, progress u32, leftMs u32, placed bool, x f32, z f32 |
| 107 | Post | inside bool, markedMs u32 |
| 108 | Pits | sites lista (≤ 64) u8: lugar en `SiteMap.placed`. A todos, estén donde estén |

`Shop` se repite solo a quien está hablando cuando cambia lo que queda; el cliente abre el mostrador únicamente si acaba de mandar `Talk`. Códigos nuevos: 60 se terminó, 61 marcado, 62 zona sin construir.
**Protocolo 6** (`amon.config`): sube con cada fase de la etapa 3 que cambia mensajes. El TypeScript se quedó en el 2.

## Salas y tarjetas
Todo esto existe solo en Blood; los números son de `protocol/enums.blood`.
- **Objetos:** 48 verde, 49 azul, 50 roja (`extra` = usos que le quedan; 0 = nueva), 51 fusible, 52 fusil de asalto, 53 yodo.
- **Piezas del mundo:** 66 caja militar, 67 élite, 68 lector, 69 puerta (bisagra en `pos`, abre hacia +z), 70 tablero, 71 interruptor, 72 botón de salida, 73 algo suelto, 74 luz de la puerta. `tier` = color: 1 verde, 2 azul, 3 roja (4 = fusible, solo en 73). `state`: `ON` = con corriente o abierta; `OPEN` = abierta, o ya se lo llevaron; `LOCKED` en la luz = alarma.
- **`UseAction`:** 11 pasar la tarjeta, 12 poner el fusible, 13 accionar, 14 salir; lo suelto se agarra con 9. Rechazos: `LOCKED` sin corriente, `NO_RESOURCES` sin tarjeta o fusible, `INVALID` ya abierta, puesto o llevado, `NOT_AUTHORIZED` el botón desde afuera y construir donde no se puede (abajo).
- **Construir:** nada a menos de 5 m de estas piezas, ni en un lugar que tenga alguna (estación de servicio, faro, tren, frigorífico, cantera y radar) o a menos de 10 m de su borde (`Site.radius`; `BuildWorld.card_site_distance`). En el lugar, a más de 5 m de las piezas, sí van fogón, farol y bolsa de dormir, en el suelo y sin apilar; los explosivos, siempre. Lo construido antes queda, y el martillo lo mejora y repara como siempre.
- **Mensajes:** 93 `Radiation { rate: u8 décimas por segundo, dose: u8 0–100, shielded: bool }`, cuando cambia; 94 `PieceTimer { piece_id: u32, left_ms: u32, total_ms: u32 }`, al prenderse, al apagarse (0) y al entrar en el radio.
- **Datos:** cada `sites/<sitio>.blood` trae `_FIXTURES` (pieza, color, x, y, z, giro, segundos) y `_ROOMS` (caja, giro, radiación por segundo; la primera es la que se cierra). Los escribe Blender. El número de renglón es el de la pieza guardada (`extra.spot` = 1 000 000 + sitio × 32 + renglón): se agrega al final.
- **Guardado** en `extra` de la pieza: `until` (hasta qué hora del mundo está prendida o abierta), `lootAt` (en la puerta: primer saqueo) y `refillAt`.
- **Botín:** todas las tablas, en `game/loot.blood`; los números de tarjetas, ciclo y radiación, en `game/cards.blood`.
- **Luces de un modelo:** el material `go` brilla con `ON` y `stop`, sin; una malla con material `on_…` u `off_…` existe solo en ese estado.

## Equipo
- Cliente → servidor: 25 `TeamInvite` (número de quien se mira, o 0 y el nombre), 26 `TeamAnswer`, 27 `TeamOrder` (salir, sacar, pasar el mando), 28 `TeamChat`, 29 `TeamMark`. Servidor → cliente: 98 `Team` (lista, líder e invitaciones), 99 `TeamPlaces` (dónde están los demás, 5 veces por segundo), 100 `TeamMarks`. Además `ChatKind.TEAM` = 3 y `ActionCode` 40 a 47; del 22 al 39 quedan para otras fases. Los números nuevos que el TypeScript congelado no conoce se anotan en `is_stage3` (`protocol/golden_tests.blood`).
- **Quién recibe qué:** 98 a 100 y el chat 3 salen solo de `server/game/players/team.blood`, y solo a los del equipo. A quien no tiene equipo ni invitaciones no le llega ninguno; a quien sale, uno vacío para que borre lo que sabía.
- **Reglas:** hasta 8, contando a los desconectados. Invita, saca y pasa el mando quien lidera; suelto, cualquiera, y el equipo nace cuando alguien acepta. Una invitación por par, 60 s; un «no» también dura 60 s. Si sale quien lidera, o si se desconecta y no vuelve en 5 minutos, sigue el que entró primero de los conectados. Con uno solo se deshace.
- **Marcas:** 8 del mapa por equipo (`PLACE`, quedan) y un «mirá ahí» por persona (`LOOK` o `DANGER`, 10 s): el nuevo pisa al anterior.
- **Partida:** tabla `teams` (`mates` y `marks` en JSON), creada al abrir y sin subir `user_version`: el `Store` de TypeScript, con el que se preparan las pruebas, no abre una versión más nueva que la suya.
- Sobre la gente no se dibuja ningún nombre: el de los compañeros es de la interfaz (`UiState.team.beacons`, que arma `client/game/team.blood` con `WorldView.project`).

## Administrador
- **`/fly [jugador]` y `/god [jugador]`** prenden y apagan, por el chat de quien está en `admins` o por la consola (ahí, con nombre). Ninguno se guarda: al salir de la partida se apagan. Por el chat, `/give` y `/tp` sin nombre son para quien los escribe.
- **Protocolo 11.** Volar es `PlayerState.flying`. Servidor → cliente: 110 `Flying { on: bool }`, solo a quien vuela y cada vez que cambia, así predice lo mismo que el servidor. Ningún mensaje del cliente lo pide. 12 m/s, 36 con correr; saltar sube y agacharse baja; atraviesa todo menos el suelo y no pasa de 400 m de alto.
- **Invencible** es `Player.god`: corta en `hurt_zone`, y `step_survival` lo deja como nuevo cada segundo, sin hambre, frío, sangrado ni radiación. Todo daño nuevo a un jugador pasa por ahí o mira `god`.

### Panel de administrador (Protocolo 18)
El servidor valida siempre si la identidad conectada figura en `Config.admins` (en partidas en el navegador, el anfitrión ya está en `Config.admins`). Los comandos de texto `/...` y la consola siguen funcionando igual sin cambios de compatibilidad.

| Id | Sentido | Mensaje | Campos | Ritmo (ráfaga) |
|---|---|---|---|---|
| 41 | Cliente → servidor | `Admin` | `action: u8` (`AdminAction`, 1–15), `target: u32`, `a: u32`, `b: u32`, `x: f32`, `z: f32`, `text: str` (≤ 200 UTF-16) | 10 (20) |
| 113 | Servidor → cliente | `AdminState` | `is_admin: bool`, `god: bool`, `flying: bool`, `players` lista (≤ 250 `MAX_ADMIN_PLAYERS`) `{ id: u32, flags: u8 (AdminFlag: 1 flying, 2 god), name: str ≤ 24 }` | – |

- **`AdminState` (113):** se envía al entrar (`Game.enter`, después de `Worn`) a todos los jugadores —a los no-administradores con `is_admin: false, god: false, flying: false, players: []`— y al cierre del paso a los administradores conectados cada vez que cambia la lista (entrar, desconectarse, `kick`/`ban`) o el estado `flying`/`god` (por `Admin`, `/fly`, `/god` o consola). La lista viaja ordenada por `id` ascendente.
- **Respuesta a `Admin` (41):** `ActionResult { action: 41 (ActionKind.ADMIN), code }` más el aviso correspondiente por `ChatMsg` (`ChatKind.SYSTEM`, salvo `SAVE` que avisa cuando termina el guardado). Un cliente que no es administrador recibe `ActionCode.NOT_AUTHORIZED` + `ChatMsg` con `Texts.NOT_ADMIN` y no modifica nada.
- **Destinatarios especiales:** `ADMIN_ALL = 0xFFFF_FFFF` solo vale en `GIVE`, `GIVE_ARM` y `GIVE_KIT` (y en `EVENT`, igual que `ADMIN_NONE = 0`, significa «sin jugador»). En `KICK` y `BAN`, `target == 0`, `ADMIN_ALL` o el propio jugador devuelven `ActionCode.INVALID` + `Texts.CANNOT_KICK_SELF` (sin cerrar la conexión; `/kick` y `/ban` del chat/consola conservan el comportamiento previo).

| `AdminAction` | Id | Parámetros y efecto |
|---|---|---|
| `GIVE` | 1 | `a` = `ItemId` válido (`max_stack > 0`, ≠ `NONE`/`PARCEL`), `b` = 1–30000; `target` = id concreto o `ADMIN_ALL`. |
| `GIVE_ARM` | 2 | `a` = `ItemId` de arma a distancia (`ranged_of`), `b` = munición (0 = defecto, o 1–30000); `target` = id concreto o `ADMIN_ALL`. Munición por defecto: `ARROW` 64, `SHELL` 48, `AMMO_9MM` 120, `AMMO_762` 120 (otra: 60). |
| `GIVE_KIT` | 3 | `a` = `AdminKit` (0–5); `target` = id concreto o `ADMIN_ALL`. |
| `FLY` | 4 | `target` = id concreto; invierte `state.flying`, manda `Flying` y actualiza `AdminState`. |
| `GOD` | 5 | `target` = id concreto; invierte `god` (si prende vivo: `make_whole` + `Notice.BODY`) y actualiza `AdminState`. |
| `TELEPORT` | 6 | `target` = id concreto; `b = 0` → coordenadas `x, z`; `b = 1` → `a` = `SiteKind` (0–17), al edificio más cercano por el frente a `radius + 10` m probando 16 giros. |
| `KICK` | 7 | `target` = id concreto distinto del emisor (`game.kick`). |
| `BAN` | 8 | `target` = id concreto distinto del emisor (`game.ban`). |
| `TIME` | 9 | `a` = minutos del día 0–1439 (`game.set_day_time(a / 1440.0)`). |
| `EVENT` | 10 | `a` = `AdminEvent` (0 `drop`, 1 `signal`, 2 `crate`, 3 `start`, 4 `clear`); `target` = 0/`ADMIN_ALL` o id concreto existente. |
| `ANIMAL` | 11 | `target` = id concreto; `a` = `AnimalKind` (1–7), `b` = 1–60 (`MAX_CALLED`). |
| `SAVE` | 12 | `game.ask_save()` y agrega al emisor a `save_asked_by` (sin aviso inmediato; llega `Texts.SAVED` al guardar). |
| `SAY` | 13 | `text.trim()` no vacío y ≤ 200 UTF-16; difunde `game.core.say`. |
| `TP_TO_PLAYER` | 14 | `target` = id concreto distinto del emisor; lleva al emisor a la posición del target. |
| `BRING_PLAYER` | 15 | `target` = id concreto distinto del emisor; trae al target a la posición del emisor. |

- **Kits (`AdminKit`):**
  - `0` Combate (`COMBAT`): `AssaultRifle` ×1, `Ammo762` ×120, `MetalVest` ×1, `Medkit` ×1, `Bandage` ×3.
  - `1` Cercano (`MELEE`): `Shotgun` ×1, `Shell` ×24, `Pistol9mm` ×1, `Ammo9mm` ×60, `Bandage` ×3.
  - `2` Francotirador (`SNIPER`): `BoltRifle` ×1, `Ammo762` ×40.
  - `3` Construcción (`BUILD`): `BuildingPlan` ×1, `Hammer` ×1, `Wood` ×500, `Stone` ×300, `Metal` ×200, `ToolCupboard` ×1, `CodeLock` ×1, `SleepingBag` ×1.
  - `4` Asalto (`ASSAULT`): `ExplosiveCharge` ×3, `HomemadeBomb` ×2, `AssaultRifle` ×1, `Ammo762` ×120.
  - `5` Exploración (`EXPLORE`): `GreenCard` ×1, `BlueCard` ×1, `RedCard` ×1, `Fuse` ×3, `Torch` ×1, `Can` ×3, `Canteen` ×1.
- **Panel visual (`blood/ui/admin.blood`):** visible únicamente cuando el servidor informa `AdminState.is_admin == true` (`UiState.admin.active`); para jugadores normales no existe pestaña, botón en pausa, atajo ni hint en el chat. Se abre con la pestaña **Admin** en la barra superior (`Page.Admin`), el botón **Panel de Admin** en la pausa, o la tecla `Key.ADMIN` (`F2` de fábrica, configurable en Opciones → Controles); en el chat abierto, al escribir `/` muestra un hint discreto con la tecla configurada. Incluye barra de destinatario (**Yo**, cualquier jugador conectado o **Todos**), pestaña **Objetos y kits** (6 kits en 1 clic, catálogo de 71 objetos entregables con búsqueda por nombre o ID de `/give`, 10 filtros de categoría, selector de cantidad Auto/×1/×10/×50/×100/×500/×1000 y botón «Dar + munición» para armas a distancia), pestaña **Jugadores y poderes** (toggles de Volar e Invencible reflejando el estado real, lista viva con Seleccionar, Ir hasta él, Traer aquí, Volar, Invencible, y Expulsar/Bloquear en 2 clics con auto-protección para no expulsarse ni bloquearse a uno mismo) y pestaña **Mundo, sitios y eventos** (4 presets de hora, teletransporte a sitios con edificio y coordenadas X/Z, 5 eventos, invocación de animales por tipo y cantidad 1/3/5, guardar partida, anuncio global y pie de último resultado del servidor).

## Movimiento
Lo que Blood suma al punto 6 de `docs/CONTRATOS.md`; las reglas y sus números, en `sim/player.blood`.
- **Protocolo 17**, sin mensajes ni campos nuevos: posición, velocidad y `flags` siguen alcanzando para retomar. Los ocho bits están en uso, así que lo nuevo son combinaciones que antes no salían, y se leen con `amon.protocol.motion_of`: `RUNNING|CROUCHING` = se desliza; `RUNNING|IN_WATER` = trepa; con `GROUNDED` además, recién salido de un borde (solo en el estado propio). Quien mire `RUNNING` o `IN_WATER` sueltos tiene que descartar primero esos tres.
- **Deslizarse:** agacharse viniendo a más de 4,8 m/s. Frena a 3,6 m/s² y termina a 3: 0,78 s y 3,4 m en llano, y nunca más rápido que corriendo. Cuesta abajo acelera, hasta 8 m/s. Dobla apenas; la cortan soltar la tecla, saltar, el agua y quedarse sin piso. Para guardias y animales se oye y se ve como correr; los guardias no se deslizan.
- **Salto (`sim/types.blood`):** `JUMP_HEIGHT = 1,55` m (gravedad 18 m/s², duración ~0,83 s, `jump_speed ≈ 7,47` m/s), suficiente para subirse de un salto común encima de una media pared (`HALF_WALL`, 1,5 m) o un horno (`FURNACE`, 1,5 m) y usarlos de apoyo para saltar a una pared o piso de 3 m; desde el piso, una pared entera de 3 m sigue sin poder saltarse ni treparse (2,65 m) y las ventanas siguen cerradas.
- **Trepar:** con saltar apretado, yendo hacia adelante, sin agacharse y pegado a algo cuyo borde esté hasta `CLIMB_HEIGHT` (1,1 m) por encima de los pies; con el salto (1,55 m), 2,65 m desde el piso (por debajo de una pared de 3 m; subido a un horno propio de 1,5 m llega a 3 m de un salto común y a 4,15 m trepando: cerca de una base ajena no se puede poner). Sube a 2,7 m/s y arriba tiene que entrar parado: ni por una ventana ni a una pared de 3 m. El terreno no se trepa. No se agarra cayendo a más de 4 m/s. Agacharse o ir para atrás lo suelta. Mientras tanto `Fire` contesta `INVALID`. El cliente deja de mandar `JUMP` hasta que se suelta la barra: si no, al llegar arriba saltaría de nuevo.
- **Borde:** al quedarse sin piso sin haber saltado, el salto vale mientras no caiga a más de 2,5 m/s: cuatro pasos, 0,13 s.
- **Inercia lateral mínima (`sim/player.blood`, `drive_strafe`):** en suelo seco (`grounded`, sin `sliding`, sin `swimming` ni vadeo `wading`), cuando hay entrada lateral (`side ≠ 0`) o no se pide avance frontal (`ahead = 0`), la velocidad se proyecta sobre el eje frontal `(-sin, -cos)` y el derecho `(cos, -sin)` según `yaw`: el eje frontal conserva `GROUND_ACCEL` (16 m/s²), `RUN_ACCEL` (6 m/s²) y `GROUND_FRICTION` (14 m/s²), mientras el eje lateral usa `STRAFE_ACCEL = 128` m/s² y `STRAFE_FRICTION = 128` m/s² (arranca y frena a 3,2 m/s en 1 paso de 1/30 s; cambio A↔D en 2 pasos) con tope de magnitud `max(prev_speed, wish_speed)` para no superar `RUN_SPEED` (5,8 m/s) al sumar un costado corriendo. El deslizamiento, el agua, el aire, el vuelo y el roce de frente contra paredes/troncos (`side = 0, ahead ≠ 0`) no cambian, ni el protocolo.
- **Casos del TypeScript:** se apartan a propósito y contados los 24 `flags` de `restore_player`, `jump_speed`, los pasos que salen de un borde (`off_edge`), los pasos en suelo seco que entran en `drive_strafe` y los pasos que inician un salto en `step_player` (`took_jump_path`) (`sim/golden_tests.blood` y `sim/golden_gen_tests.blood`; pruebas propias en `sim/player_tests.blood`).
- **Para probar:** `blood/ui/demo/mover.ts`.

## Guardias
- **Protocolo 8.** `EntityKind.GUARD` = 4: viaja en la lista de `Snapshot` como un jugador. Servidor → cliente: 91 `GuardLook` (número u32, `GuardRank` u8), justo después de su `EntityEnter`; 92 `GuardSpeak` (número u32, `GuardCall` u8 de 1 a 11, lugar). `PlayerFlag.RELOADING` = 64, también en jugadores. En un rayo un guardia es `HitKind.PLAYER`: qué es lo dice el número.
- **Números:** desde `0x7f00_0000` (`FIRST_GUARD`), y nunca se guardan en la partida; su bolsa, sí.
- **Quién decide:** la conducta es toda de `amon.guards`. El servidor (`server/game/guards/`) arma cada puesto con alguien a 450 m, lo despierta a 160 m de un guardia o con un tiro cerca, le cuenta `Body` y `Noise`, y resuelve sus `Order`. Solo `senses.blood` mira dónde está alguien de verdad; lo demás decide con `Contact`, lo que recuerda. Todo lugar que va o viene son los pies; la altura de los ojos la suma quien la usa.
- **Ruidos:** lo que se oye pasa por `Core.noise` (guardias) y `make_noise` (animales). Lo que hacen los guardias en un paso lo oyen en el siguiente.
- **Dotación:** `roster_of` en `guards/post.blood`: faro y estación de servicio, uno o ninguno; tren 3, cantera 4, frigorífico 5, radar 6. Vuelven a los 6 a 9 minutos, lejos y fuera de la vista de todos.
- **Voces:** `assets/audio/guards.mp3`, una frase cada `VOICE_STEP`; se numeran después de todos los demás sonidos (`Sound.VOICE` = `SOUND_COUNT`).
- **Para probar:** `/tp <jugador> <sitio> [metros]` y `/guards [sitio]`; `guards: false` en la configuración los apaga. Peleas medidas: `bun blood/bots/pruebas/asalto.ts`.

## Animales
- **Protocolo 5.** `EntityKind.ANIMAL` = 5: viaja en la lista de `Snapshot` como un jugador, con `item` = `AnimalAct` (0 a 9: 0–7 base, 8 `HURT`, 9 `FLEE`) y `pitch` = pendiente (positivo, la cabeza más arriba); el tipo (`AnimalKind`, 1 a 7) va en el `item` de su `EntityEnter`, sin nombre. Los 250 lugares de la lista son primero de los jugadores y después de los animales más cercanos. Servidor → cliente: 103 `AnimalCall` (número u32, `AnimalCall` u8, lugar): el aullido llega a 450 m, el rugido a 200 y lo demás a 60 u 80. `HitKind.ANIMAL` = 6 (5 queda para los guardias).
- **Reacción al impacto y huida (`fauna/`, `entities/animals.blood`, `server/game/life/animals.blood`):** al herir un animal vivo, retrocede ~`1,27` m alejándose de `from_x/from_z` durante `0,30` s (`STAGGER_SECONDS`) con `AnimalAct.HURT` (sin empujarlo a agua honda ni atravesar sólidos) y luego muestra `AnimalAct.FLEE` al huir (`Mode.Flee` → `FLEE`) o mantiene la amenaza/ataque según familia (`THREAT`/`ATTACK`). En `entities/animals.blood`, `HURT` y `Wildlife.struck` activan clip de flinch/hurt, destello rojo breve (`hurt_flash`) y tinte de herida persistente (`wound`) sobre piel y pelo sin asignaciones por cuadro; `FLEE` corre el ciclo de carrera. Al morir un animal por explosión de un jugador (`hurt_blasted`), el servidor envía `HitConfirm { zone: TORSO, killed: true }`.
- **Objetos:** 72 `RAW_MEAT`, 73 `LEATHER`, 74 `ANIMAL_FAT`, 75 `ROAST_MEAT` (la 72 en la fogata). Se juntan golpeando el cuerpo con hacha o machete; dura 5 minutos.
- **Números:** los de los animales arrancan en `0x6000_0000` (`fauna.FIRST_ID`). No se guardan en la partida: la población sale sola, por zonas de 256 m.
- **Nadar:** en `Snapshot`, `IN_WATER` en vez de `GROUNDED` cuando el agua le pasa el pecho; `y` queda a la altura en que el pecho está a flor de agua, no en el fondo. Con más de 1,05 m de agua (`fauna.DEEP`) se meten solo huyendo, persiguiendo o volviendo, y si para ese lado hay orilla a menos de 48 m; ahí nadie muerde, y a quien nada no lo siguen: lo esperan en la orilla. Un cuerpo muerto en el agua flota.
- **Boca:** hueso `jawbone` en los siete modelos; el verde de `COLOR_0` marca lo de adentro y el azul dice qué es (0 garganta, 0,5 lengua y encía, 1 diente). No hay nada nuevo en la red: la abren los clips.
- **Quién decide:** la conducta es toda de `amon.fauna`, que recibe `Surroundings` (personas vivas, ruidos, fuegos, hora y viento) y contesta con `Event`. `server/game/life/animals.blood` resuelve daño, sonidos y avisos. Todo lo que hace ruido llama a `make_noise`; el bioma entra solo por `Land.biome`.
- **Frente** −Z; velocidades naturales de cada ciclo en `entities/animals.blood`. Para probar: `animal <tipo> [cantidad] [jugador]` en la consola o el chat de administrador, y `blood/ui/demo/animales.ts`.

## Cuevas
- **Dónde:** los sitios 6 (chica) y 7 (grande) de la fase global reservan un disco; la boca, su rumbo y el plano los calcula `amon.caves` con la misma semilla, solo con `+ - * /`, `sqrt`, `floor`, `abs`, `min` y `max`. Servidor, Worker y bots llegan al mismo resultado.
- **Qué es:** una segunda capa de suelo. En cada punto del mapa hay a lo sumo una cueva (`amon.sim.CaveGap`: piso, techo, agua), plana en triángulos de medio metro que parten justos los del terreno. Donde el piso queda sobre el techo hay roca. El hueco se le resta al terreno: donde el techo sale por arriba no hay suelo, y eso es la boca.
- **Quién la pregunta:** `CollisionWorld.under`, `has_cave` y `mouth_distance` (sin cuevas no hace falta escribirlas). El suelo de alguien es `amon.sim.floor_at(w, x, y, z)` y el agua, `water_at`: `ground(x, z)` es siempre el terreno de arriba.
- **Vetas y piedras:** se agregan al final de los objetos de su sector (`CaveMap.edit_sector`), que también entierra lo que flotaría sobre la boca: nadie se saca, así no se corre ningún número. Todo el que genere un sector pasa por ahí.
- **Construir:** nada a menos de 16 m de una boca (5 m para lo que se apoya), ni en la franja de 26 m que llega a ella, más angosta (`CaveMap.mouth_distance`). Adentro, solo fogón, farol y bolsa de dormir, sobre el piso y sin apilar. Ni desde adentro se construye arriba ni al revés.
- **Cuerpo:** con roca arriba abriga como un techo y no moja la lluvia; el agua de la cueva se toma (`water_at`).
- **Número:** el de una cueva es su puesto en `amon.caves.sites_of(w)` (los reservados 7 y 6, sin contar otros). Es parte de la semilla de su plano.
- **Cajas:** lugares `0x10000 + número · 16 + n`. Si el plano cambia de una versión a otra, las cajas guardadas se mudan.
- **Manada:** hasta cinco lobos en el fondo de cada grande (`server/game/life/packs.blood`). Están siempre, no cuentan entre lo silvestre, no pisan afuera de la roca (`Herd.lair`, `Animal.den`) y las bajas vuelven 20 minutos después de la última, con nadie adentro. Con antorcha rondan; al que la guarda, lo muerden.
- **Animales:** olfato, oído y miedo al fuego no cruzan la roca: `Person.depth` y `Noise.depth` son `amon.sim.cave_depth`.
- **Luz:** `CAVE_LOOKUP` en `gfx/shader.blood`. Todo material con luz pregunta cuánta luz del día llega a cada punto; una luz puntual no cruza la roca. La antorcha propia entra primero en la lista de luces, que tiene tope.

## Supervivencia
Las reglas están en `game/survival.blood` (puras, con todos los números para ajustar arriba de todo) y el servidor las corre una vez por segundo por jugador (`server/game/players/survival.blood`). El cliente solo muestra lo que llega.

- **Necesidades:** hambre y sed de 0 a 250; se entra y se reaparece con 200. De lleno a vacío, quieto: 75 y 60 minutos. En cero sacan vida.
- **Temperatura:** `air_at` (bioma, hora, altura) más ropa, fuego, techo y mojado da los grados que siente el cuerpo (la ropa y el fuego calientan hasta estar bien, nunca de más; el abrigo sobra solo con calor); fuera de 12–30 empieza a enfriarse o insolarse de a poco. `BodyState.heat` va de −1 a 1 y lastima desde 0,5. El bioma entra por un solo lugar: `amon.server.biomes_at`.
- **Lluvia:** `amon.game.rain_at` es la de `amon.nature.weather_at`; una prueba del cliente las compara.
- **Heridas:** si se muere desangrado, la muerte es de quien la abrió. Eso no se guarda: al volver de otra sesión la herida sigue, sin autor.
- **Agua:** se toma la que está por encima de 0 (ríos); en 0 es mar. `water_in_reach` corre igual en los dos lados.
- **Personas:** no viajan por la red: `person_of(número de jugador)`, sobre `PEOPLE` = 8, da lo mismo en todos los clientes, y el número se guarda en la partida. Cambiar la cuenta o el orden de `PEOPLE_MODELS` le cambia la cara a todo el mundo: se agrega al final sabiendo eso.
- **Ropa:** cuatro lugares (`WearPlace`) fuera de las 30 casillas. `guard` baja el daño de su `HitZone`. Al morir va a la bolsa.
- **Fogata:** cocina una unidad de cada pila (`cooked`) cada 8 s, junto con una madera que se quema.
- **Cantimplora:** los tragos van en `extra`, como las balas de un arma.

**Protocolo 6** (cada fase con mensajes suma uno a la versión y su renglón en `config/config_tests.blood`):

| id | Mensaje | Campos |
|---|---|---|
| 32 | Drink | `slot: u8` (`ANY_SLOT` = con las manos; si no, llena la cantimplora de esa casilla). `TooFar` = no hay agua; `Water` = es de mar |
| 33 | Wear | `place: u8`, `slot: u8` (cambia lo puesto por lo de la casilla; `ANY_SLOT` = sacárselo) |
| 101 | Body | `heat: u8` (0–200, 100 cómodo), `wet: u8` (0–100), `bleed: u8`, `why: u8` (`Why`), `harm: u8` (`Harm`). Solo al propio, cuando cambia; antes de `Death` si no lo mató nadie |
| 102 | Worn | `id: u32`, 4 × `ItemId`. A quien lo ve, al aparecer (si lleva algo) y al cambiar; al propio, al entrar |

`ItemId` 60–71: lata, lata caliente, bayas, papa, papa asada, cantimplora, gorro de lana, sombrero de paja, campera, pechera de chapa, pantalón grueso y botas. **Toda tabla por `ItemId` mide `amon.game.ITEM_COUNT`** (los que vienen después van por `later_*`); los números reservados sin objeto son `vacant` y no los deja pasar `ItemId.known`.

**Protocolo 7.** Sin mensajes nuevos: `ItemId` 75, carne asada, que un cliente de antes no conoce. Sale de la carne cruda (72) en la fogata y se come.

**Guardado:** tabla `bodies` (JSON con las necesidades y `worn`), aparte como la de los equipos. Una partida de antes abre con todos como recién llegados.

## Antorcha y luces
- **Protocolo 9.** `PlayerFlag.TORCH_LIT` = 128: la antorcha que lleva en la mano está prendida, en `Snapshot.me` y en los demás. Con el 64 de los guardias (`RELOADING`) ya no queda ningún bit libre. No hay mensaje nuevo: `UseItem { slot }` con la antorcha en la mano la prende o la apaga. `Invalid` = no la tiene en la mano; `Water` = está nadando.
- **Manda el servidor** (`Player.torch` y `torch_lit`, en `players/actions.blood`). Apagada no calienta ni la ven los animales y los guardias. La apagan nadar, morir y quedarse sin ninguna; guardada no alumbra y al sacarla sigue prendida. No se guarda en la partida: quien vuelve a entrar la tiene apagada.
- **En la pantalla:** clic derecho; con ella en la mano no se apunta, y `AIM` no se manda.
- **Luces de las piezas:** los números, en `entities/lamps.blood`. Lo que rebota en las paredes va aparte, en todas las calidades (`README.md`, «Las luces y la antorcha»). A la vez alumbran 6, 8, 10 o 14 según la calidad de las sombras, las más cercanas; desde media, cada una con su sombra. En baja no hay sombra y la luz pasa las paredes. Los edificios de los sitios también les hacen sombra, y sus faroles tienen la suya.

## Golpes y punto marcado
- **El golpe sale en el contacto.** El clic arranca el brazo; `Swing` se manda `contact_ms` después (`game/swings.blood`), con la mira de ese momento. Cambiar de objeto, morir o cortarse la conexión lo cancelan. El servidor no conoce esos tiempos: para él la cadencia sigue siendo `interval_ms`, contada de golpe a golpe.
- **Se muestra acá, se decide allá.** `client/game/strike.blood` resuelve el choque con las mismas reglas que `server/game/players/combat.blood` y en ese cuadro pone ruido, astillas, freno y temblor. El `ImpactFx` propio que llega después se descarta (mismo tipo, a menos de 0,9 m y 1,5 s; con algo vivo, 1,8 m). Daño, recolección y marca son solo del servidor. El tronco dibujado puede apartarse de su cilindro de choque (`trunk_of`): se apunta a lo que se ve, y `Swing` lleva la mira al punto que le corresponde en el cilindro, que es lo que valida el servidor. **Si cambia a qué le pega un golpe en uno de los dos, cambia en el otro.**
- **Qué suena y qué salta** según lo golpeado: `amon.game.impact_of_resource` e `impact_of_piece`, en los dos lados.
- **Punto marcado.** Servidor → cliente, 109 `SweetSpot { resource_id: u32, pos: Vec3, streak: u8, left_ms: u16 }`, solo a quien golpea: después de cada golpe que junta algo de un árbol, piedra o mineral (no arbustos). `left_ms` 0 = ya no está. Acertarle (el rayo del golpe a menos de `spot_reach` de `pos`) rinde `SPOT_YIELD` = 1,5 veces por golpe y la corre; el total del recurso es el mismo. Errarle la deja y pone `streak` en 0. Vence a los 10 s sin golpes. En árboles y postes, la marca (cruz) nace desplazada lateralmente y con cada acierto gira progresivamente rodeando el tronco en un sentido constante (invirtiendo si un obstáculo tapa desde afuera); en piedras y minerales se elige alcanzable desde el lugar. No se guarda.
- **Lo que se ve de un recurso empezado** (hachazos en cada punto golpeado del tronco —hasta 8 por árbol y 64 en total—, piedra gastada en cuatro etapas) sale de los golpes y `ResourceState.hp`, es solo dibujo y vive en `nature/struck.blood`. El choque no cambia.
- **Tomas de sonido:** `assets/sounds/golpes.bin`, formato en `blood/scripts/sonidos.ts`. Números de `Sound` 44 a 46, y del 47 al 68 los de tapas, puertas, palanca, botín, piezas e inventario. El archivo guarda el número de cada toma: si se corren, se corren en los dos lados. Los del 69 al 73, del arma en las manos (cargador, cerrojo y cartucho), son por código y no están ahí: hacen de reemplazo de los grabados (`armas.bin`).

**Protocolo 10.**

## Armas en las manos
- **Todo es dibujo del que las tiene.** Las piezas que se mueven, los pasos de la recarga, el retroceso y el tiempo de apuntado (`entities/gun_parts.blood`, `entities/gunplay.blood`, `client/game/recoil.blood`) no viajan por la red. Mandan `reload_ms`, `interval_ms` y `spread_*` de `game/weapons.blood`, iguales en los dos lados: la recarga dibujada dura `reload_ms` y el cerrojo, menos que `interval_ms`.
- **La precisión de mira vale desde que se aprieta el botón**, no desde que el arma llega al ojo.
- **Dónde pega una bala** (`client/game/bullets.blood`). La propia se muestra en el paso en que llega, contra lo que hay quieto; si en el camino había una persona o un animal, se espera al servidor. Su `ImpactFx` se descarta igual que el de un golpe. Si llega antes que la bala dibujada, se muestra él y la bala se saca. El de otro se toma por bala si cae en el camino de un `ShotFx` reciente y a la hora en que la bala llegaría (`Bullets.shot_to`). Lo que entra al agua salpica en la superficie y no se ve pegar en el fondo. Si el servidor lo resuelve antes de que se lo vea volar, el chorro sale del `ImpactFx`. En una pared, la marca va en la cara que se ve y no en el borde del choque (`skin_depth`, medido en `models/build`: si cambia un modelo, se mide de nuevo). **Todo es dibujo: no hay mensajes nuevos, y a quién le dio lo decide el servidor.**
- **La sacudida de un tiro (`Body.blast`) no corre el centro de la pantalla:** ladea, echa para atrás y abre la vista; apuntando, la mitad. Lo único que lo corre es el cabezazo de `Body.recoil`, menos de un grado desde la cadera y la quinta parte apuntando. Con «menos movimiento», nada de las dos cosas.

## Primera persona animada
Archivos en `assets/models/firstperson`: `arms.glb` (guantes) y `arms_bare.glb` (mitones), y uno por arma con el nombre de `models/weapons`, más `knife.glb`, que guía al machete. Los arma `tools/assets/src/firstperson.ts`.
- Metros, `+Y` arriba, el arma apunta a `-Z` y **el origen es el ojo**. Con el arma derecha, el giro del hueso `gun` es la identidad.
- **Un esqueleto por archivo.** Sus primeros 38 huesos son los de los brazos, siempre los mismos, en el mismo orden y con el mismo reposo (`ARM_BONES` en `rig.ts`); después van `gun` y las piezas. Por eso los brazos se dibujan con la fila de huesos del arma: una sola `Renderer.bones` para las dos mallas. Los huesos no se estiran: solo giran, salvo los dos hombros y las piezas.
- Una malla (`LOD0`) y un material por archivo: `arms` o `gun`. Cada pieza rígida pesa entera en su hueso; el cuerpo del arma, en `gun` (en la ballesta, en `bowbase`, que se dobla con el arco).
- Hijos de `gun` sin peso: `sight_rear`, `sight_front` y `muzzle`. En `bolt_rifle`, además, `knob`, hijo de `bolt`: la perilla.
- Clips: `idle` (se repite), `fire`, `reload`, `stow`, `draw`, y donde corresponde `reload_empty`, `melee`, `fire_last` e `idle_empty`. Empiezan y terminan en el reposo de `idle`; los de arma vacía, en el de `idle_empty`; `stow` termina y `draw` empieza fuera del cuadro. Duran lo que hizo el autor: el juego los ajusta a los tiempos del servidor.
- `knife` no dispara: trae `slash`, `slash_back`, `stab` y `thrust`, sin marcadores, y su hoja va hacia `+Y` de `gun`.
- **`bow.glb`** (arco y flecha propios, `tools/assets/src/firstperson/bow.ts`): una malla con el material `gun` y los huesos del arco `gun`, `limb_up`, `limb_down`, `string_up`, `string_down` y `arrow`; palas y cuerda se doblan con el tensado y la flecha viaja con la cuerda. Marcadores `sight_rear`/`sight_front` en la línea de la flecha y `muzzle` debajo; clips `idle`, `idle_empty`, `draw`, `stow`, `fire`, `reload`, `reload_empty` (= nock), `pull` (0→1), `hold` (bucle) y `cancel`. `fp_bow.blood` fija su cadera, ojo, tiempos y cue de nock; `first_person.blood` elige `pull`/`hold`/`cancel` según `View.bow_draw` y `bow_fatigue`. El arma de mundo (`models/weapons/world/bow.glb`) sale del mismo archivo con el origen en la palma izquierda.
- **Lo que hay que esconder con el arma vacía:** la flecha de la ballesta (`bolt`) queda volando adelante en `fire`, `idle_empty` y el principio de `reload`, hasta que la mano la busca; en la pistola, `round` queda en la recámara en `idle_empty`, y las del cargador, en el que cae. Lo hace `ArmRig.spent_round` en las que tienen `ArmSpec.fetched`.
- `extras` de cada clip: `seconds` y `events`, los segundos en que pasa cada cosa (`mag_out`, `mag_in`, `bolt_back`, `bolt_home`, `hit`…).

## Las pisadas
- **`assets/sounds/pasos.bin`**, del mismo formato que las armas; lo arma `blood/scripts/pasos.ts`. Números de `Sound` 150 a 177, en `client/game/steps.blood`: `foot_sound(suelo, andar)` y el cuerpo que cae (`LAND`). Mientras no llega suenan las de `golpes.bin` (0, 45 y 46).
- **Qué se pisa** lo dice `Game.floor_under`, igual para uno, los demás y los guardias: agua, lo construido por su material, la cueva (grava) y, si no, el material que manda en ese punto del terreno (`amon.worldgen.ground_at`). `Floor` no se reordena: es la fila del archivo.
- **La caída de otro** se deduce de lo que ya manda el servidor: la marca de estar en el piso y la altura que perdió. No hay mensaje nuevo.

## Animales y ambiente
- **`assets/sounds/animales.bin`** (`blood/scripts/animales.ts`): `Sound` 32 a 40, las voces, y 178 y 179, la pezuña y la zarpa que se suman a la pisada en su suelo (`tread`, `client/game/animals.blood`). Ya no hay voces hechas por código: sin el archivo, los animales se callan.
- **`assets/sounds/cosas.bin`** (`blood/scripts/cosas.ts`): 180 a 184, trueno, lechuza, cuervo, madera que cruje y fuego (fogatas, hornos y la antorcha propia). Lleva además las tomas de sonidos de siempre que antes eran por código: talar, árbol que cae, piedra, explosión, dolor, puertas de acero y motor.
- **Lechos** (`assets/sounds/ambiente/*.mp3`, `blood/scripts/ambiente.ts`): siete, en estéreo. `bed_levels` (`client/game/ambience.blood`) dice cuánto suena cada uno según hora, clima, bosque, bioma, metros al mar y cueva; el puente (`web/puente/ambiente.ts`) baja el archivo la primera vez que tiene volumen, le cose las puntas y cruza en unos tres segundos. Bajo techo se les van los agudos (`sound_shelter`). `Opt.AMBIENCE` es su volumen.
- **El trueno** sale del mismo relámpago que se ve (`amon.nature.flash_at`), entre 1,4 y 6 segundos después.

## El sonido de las armas
- **`assets/sounds/armas.bin`**, formato en `blood/scripts/disparos.ts`; se pide recién jugando y se abre de a poco (`PackedFile`; la lista es `PACK_FILES`, en `takes.blood`). Sin él suena `stand_in_of`. Números de `Sound` 78 a 141, en `client/game/shots.blood` y en `disparos.ts`; 185 es `Sound.UPGRADE` (chime ascendente sintetizado por código, sin archivo grabado, al recibir por primera vez en la sesión un arma o herramienta), 186 es `Sound.HEART` (latido cardíaco grave de doble pulso «lub-dub» sintetizado por código, sin eco de cueva ni jitter, con salud baja `< 35` HP), 187 a 194 son el arco grabado (`arco.bin`: `BOW_DRAW`, `BOW_NOCK`, `BOW_RELEASE`, `BOW_WHOOSH`, `BOW_DIRT`, `BOW_WOOD`, `BOW_STONE`, `BOW_FLESH`), y las voces de los guardias arrancan en `SOUND_COUNT` = 195, después de las pisadas, las patas, lo suelto del ambiente, `UPGRADE`, `HEART` y el arco. **Uno nuevo va al final, desde el 195,** y corre solo `SOUND_COUNT` y `Sound.VOICE` (los números son de un byte: después de las 50 voces quedan 11); uno grabado suma su reemplazo en `stand_in_of` y su fila en el guion que arma su archivo. Una toma de un archivo que llega después reemplaza a las que hubiera de ese sonido.
- **`assets/sounds/arco.bin`** (`blood/scripts/arco.ts`): tomas CC0 de Freesound recortadas, niveladas y por capas. El crujido se dispara al cruzar `BOW_CREAK_AT` mientras se tensa (1P propio y `BowDraw` remoto), la flecha en la cuerda suena con el paso `ROUND_IN` del clip (`cue_sound(BOW, ROUND_IN)`), la suelta y el silbido salen de `hear_bow_shot` con volumen y tono según `draw`, y `bullet_sound`/`bow_sound` distinguen los cuatro impactos del arco (`BOW_DIRT`, `BOW_WOOD`, `BOW_STONE`, `BOW_FLESH`).
- **Un tiro son capas,** cinco números por arma (78 + 5 × fila de `gun_row`): cerca, media distancia, lejos, cola afuera y cola adentro. `shot_mix` las cruza con la distancia y el encierro (`Game.enclosure`: techo a menos de 9 m y paredes a menos de 11, donde está el arma y donde está quien escucha) y con si hay una pared entre los dos. Todas salen del `ShotFx` de siempre: no hay mensaje nuevo.
- **Una recarga suena por momentos con nombre** (`amon.entities.Cue`): `MAG_OUT` sale el cargador, `MAG_IN` entra, `BOLT_BACK` cerrojo o corredera atrás, `BOLT_HOME` adelante, `OPEN` y `CLOSE` se abre y se cierra, `ROUND_IN` entra un cartucho, `STRING` engancha la cuerda, `SHELLS_OUT` tira las vainas y no suena. Quien cambie una animación solo pone en `Act.cues` en qué parte (0 a 1) pasa cada uno: `cue_sound(arma, momento)` elige el ruido, para la mano propia, los demás y los guardias.
- **Qué impacto es de una bala** lo decide el cliente (`Bullets.shot_to`): `ImpactFx` no lo dice, así que cuenta si cae en la línea de un `ShotFx` reciente y a la hora en que la bala llegaría. Decide el ruido y la marca. Un tiro de más de `RADIUS_ENTITIES` no avisa: su impacto suena como un golpe.

## Cajas, tapas y manos
- **Tapa.** `PieceState.OPEN` en lo que tiene tapa (`amon.game.has_lid`: cofres y cajas del mundo) = alguien lo está usando; el mismo bit que ya usaban puertas y cosas sueltas, que no tienen tapa. Lo pone `settle_lid` con el primero y lo saca con el último: al cerrar, alejarse, desconectarse, morir o abrir otra. Guardado con la tapa abierta, entra cerrado (`shut_lid`). **Toda escritura de `Player.open` pasa por `open_piece`, `close_container` o `hands_off`.**
- **Forzar.** Las cajas del mundo nacen selladas: sin `PieceState.FORCED` = 16, `OPEN` se rechaza con `TOO_FAST`. `UseAction.FORCE` = 15 arranca la cuenta (`amon.game.force_ms`: 600, 1200 y 2000 ms) y `LET_GO` = 16 la corta; también la cortan alejarse, perderla de vista, un golpe, morir y usar las manos. Al cumplirse, el servidor la abre solo y queda forzada, guardada y para todos, hasta que se repone (`reseal`). Servidor → cliente, 111 `Forcing { piece_id: u32, left_ms: u16, total_ms: u16 }`, solo a quien fuerza; 0 = se cortó o ya está. El 110 es de otra fase.
- **Tomar todo.** Cliente → servidor, 39 `TakeAll`: de lo que se tiene abierto, si `can_take_all`. `NO_SPACE` = algo quedó. Para la reposición cuenta igual que `Transfer`.
- **El panel espera a la tapa** (`amon.game.lid_ms`), pero lo de adentro ya se conoce y se puede tomar (`StashState.lifting_lid`). En las cajas del mundo cada cosa aparece a los `reveal[i]` ms: es solo dibujo, la casilla funciona desde el primer cuadro.
- **Bisagras** (`entities/hinges.blood`): la hoja acelera, golpea y rebota; el golpe deja un `Knock` y el ruido sale ahí, no con el mensaje. El choque de una puerta sigue siendo el del servidor, en el acto.
- **Modelos con tapa:** nodos `LOD0..2` (el cajón) y `LID0..2` (la tapa, en su lugar de cerrada) y `hinge`, el eje. Quien dibuje la caja entera suma los dos.
- **Gestos** (`entities/touches.blood`): la mano libre toca, empuja, levanta, fuerza y asienta. Un golpe, un tiro o una recarga los cortan en el acto.

**Protocolo 12.**

## Lo que se le ve hacer a cada uno
- **Servidor → cliente, 112 `Doing { id: u32, act: u8, arg: u8 }`**, a los que están a menos de `RADIUS_ENTITIES`, nunca a quien lo hace. `PlayerAct`: 1 `SWING`, 2 `STRIKE` (`arg` = `ImpactKind`, 0 = aire), 3 `USE` (`arg` = `ItemId`), 4 `STOP`, 5 `TOUCH`, 6 `PUSH`, 7 `LIFT`, 8 `FORCE` (hasta `STOP`), 9 `PLACE`. Es solo dibujo: perderse uno no cambia nada, y quien entra a mitad de un gesto no lo ve. Los tiros siguen siendo `ShotFx`.
- **Cliente → servidor, 40 `SwingStart`**: arrancó el brazo. Sale con el clic; `Swing` sigue saliendo en el contacto y es el único que golpea, así que ni la cadencia ni el daño cambian. El servidor lo muestra solo si ese golpe puede salir a tiempo (`wind_up`) y no más seguido que la cadencia. **Quien no lo manda no esconde el golpe:** `STRIKE` sale con cada uno que cuenta y los demás ven el brazo caer igual, aunque sin verlo subir. No lleva `ActionResult`.
- **Los tiempos salen de las mismas tablas en los dos lados:** `amon.game.swing_of` para el golpe y `use_ms_of` para comer, tomar y curarse. El gesto propio y el ajeno terminan cuando llega el efecto.
- **Qué gesto va con cada `Use`:** `act_of_use` en el servidor y `gesture_of` en el cliente dicen lo mismo; si cambia uno, cambia el otro.
- **Un gesto propio nunca frena a la persona.** Guardar lo de antes y sacar lo nuevo entra en el `deploy_ms` del arma; un golpe, un tiro, una recarga o usar algo terminan de guardar en el acto, y cualquier cosa corta la mirada de cerca (X). El efecto de comer o curarse sigue siendo del servidor.
- **Dónde cae un muerto es solo dibujo:** cada pantalla elige el lado libre más parecido a para donde lo empujaron. La bolsa y el lugar de la muerte son los del servidor.
- **Sonidos 74 a 77** (`CHEW`, `GULP`, `WRAP`, `INJECT`), por código. Del 78 al 141 va lo grabado de las armas; después, por código, los de los eventos (142 a 145) y los del puesto (146 a 149), y las voces de los guardias arrancan en `SOUND_COUNT`.
- **Cortes de `LET_GO`:** el servidor contesta cada `Use` en orden, y su `Forcing` 0 sale antes que esa respuesta. Un `Forcing` 0 cuenta como corte de verdad apenas llegó la respuesta del `LET_GO` anterior.

**Protocolo 13.**

## La recarga de los demás
- **`PlayerAct` 10 `RELOAD` y 11 `HALT`** en el mismo `Doing` (112). `RELOAD` sale cuando empieza una carga, la haya empezado la R, un tiro (el arco) o sacar un arma vacía que se carga sola. En `arg`, el bit 0 dice si no le quedaba ninguna y los otros siete, de a 20 ms, lo que espera antes de los `reload_ms` de la tabla (`PlayerAct.reload_arg` y `reload_of`). `HALT` sale solo si se corta: otra casilla o la muerte; la que termina no avisa. No cambia ningún tiempo del juego: el servidor mira `reload_at` después de cada orden y una vez por paso (`settle_loading`).
- **Qué arma es lo dice lo que lleva en la mano,** que se ve cambiar un rato después que el aviso; el cliente lo espera 350 ms.
- **El dibujo sale de los clips de la primera persona** (`entities/world_arms.blood`): las piezas y las dos palmas, y lo que en la pantalla del dueño sale del cuadro va al cinturón. Los ruidos, de `load_noise`. El arco usa su modelo de mundo (`world/bow.glb`, origen en la palma izquierda): la izquierda lo sostiene, la derecha tensa la cuerda según `ServerMessage.BowDraw` (`Player.bow_draw`), las palas y la cuerda se doblan con ese valor y la mano derecha toma la flecha en el cinturón para apoyarla en la cuerda al 65 % (`ARROW_NOCKED`); la flecha cargada se ve y se va con el `ShotFx`; los clips `reload`/`reload_empty` son el nock. `SelectSlot` entre dos arcos cancela el tensado del servidor (`cancel_bow_draw`) y del cliente (`Game.cancel_bow`).
- **`PlayerFlag.RELOADING` sigue igual:** es lo que muestran los guardias, que no mandan `Doing`, y quien aparece a mitad de una recarga. El cliente empieza la recarga vacía al verla y la corta cuando se va.
- **`item` en el `EntityEnter` de una bolsa** es `BagOrigin`: 0 la soltaron o quedó de algo que se rompió (se la ve caer), 1 la dejó un jugador o un guardia al morir (aparece apoyada, cuando el cuerpo ya se está cayendo). Otro número, la soltaron y adentro hay solo un arma: es su `ItemId`, y se la dibuja a ella (el códec solo deja pasar objetos que existen). Si lo de adentro cambia y ya no se ve igual, el servidor manda `EntityLeave` y `EntityEnter` con el mismo número. Es solo dibujo: el lugar, el alcance y desde cuándo se puede juntar no dependen de eso, y no se guarda. No subió el protocolo: un cliente que no lo conoce ve la bolsa.
- **Martillo:** `Upgrade`, `Repair` y `Demolish` miran el alcance antes que la clase de pieza. Lejos o tapada contestan `TooFar` u `Obstructed` sea lo que sea, y no se ve ningún martillazo.

**Protocolo 14.**

## Eventos
El avión que tira una caja, la señal que lo llama y la caja con traba. Reglas en `server/game/events/`, dibujo en `entities/skies.blood`, avisos en `client/game/events.blood`.

- **Números:** objeto 56 señal; piezas 76 caja con traba, 77 caja del avión, 78 señal encendida; `EntityKind` 6 avión y 7 paracaídas (viajan en `Flight`, nunca en `EntityEnter`).
- **Mensajes (servidor → cliente):**
```
95 Events      count:u16 × { id:u32, kind:u8, phase:u8, x:f32, z:f32, radius:f32, leftMs:u32 }   la lista entera; la primera, al entrar
96 Flight      id:u32, kind:u8, from:3×f32, to:3×f32, elapsedMs:u32, durationMs:u32               en línea recta
```
  Cuánto falta para abrir una caja va en el `PieceTimer` (94) de las salas.
  La recta del avión pasa hasta a 110 m del lugar y va de borde a borde: tampoco lo señala.
  Activar la caja es `Use` con `TOGGLE`; tirar la señal, `UseItem`. `kind`: 1 caja del avión, 2 caja con traba. `phase`: 1 viene, 2 cae, 3 sin activar, 4 cuenta, 5 abierta.
- **Qué no se manda:** `Events` trae el centro de una zona corrido hasta 120 m del lugar; el lugar justo se ve en `Flight` del paracaídas, que va solo a quien está a menos de 2600 m. Una caja pedida con señal no aparece en `Events`.
- **Una caja trabada** tiene `state` = `LOCKED | ON` (la con traba sin activar, solo `LOCKED`) y no hay código que la abra.
- **Calendario** (`Agenda`): uno solo, en milisegundos con gente conectada. Sale un evento por vez y después hay 5 minutos de respiro; el próximo se sortea desde el que salió, así los atrasados no se juntan. Una caja sin activar no frena a los demás.
- **Dónde cae** (`landing.blood`): en tierra a la que se llega caminando desde una playa, llano, a cielo abierto, a más de 60 m de algo construido y fuera de los sitios. Si alguien construye ahí mientras baja, se corre al lugar libre más cercano. La de una señal cae a menos de 120 m; si no hay dónde, la señal vuelve al piso sin gastarse. Cada persona puede tener dos encendidas; entre todos, doce.
- **Partida:** la agenda va en JSON en la tabla `notes` (clave `events`), en la misma transacción que las piezas. La tabla no sube `user_version`: las herramientas de TypeScript la ignoran. Al cargar, una caja que la agenda no nombra se borra.
- **`server.json`:** `events` (false = sin calendario), `dropMin` y `dropMax` (40 y 60 minutos), `crateMin` y `crateMax` (60 y 90), `eventSpeed` (cuántas veces más rápido corren las esperas; el vuelo y la caída, no). Se escriben solo si no son los de fábrica.
- **Refuerzos** (`server/game/guards/reinforcements.blood`): con la cuenta de la caja con traba en marcha llegan dos oleadas, a un quinto (4 soldados) y a tres quintos (2 pesados y 3 soldados). Entra uno por segundo por el borde del sitio, a más de 45 m de cualquiera y donde nadie lo vea (si en 15 segundos no hay por dónde, alcanza con la distancia), y ocupan lugares después de la dotación (`Ward.staff`): si mueren no vuelven y, cuando ya no hay caja, se van recién con todos a más de 70 m y sin que se los vea. Sin nadie cerca del sitio la oleada espera, y sale igual con la caja ya abierta. No se guardan: después de un reinicio vuelve entera la última que había salido. No suman mensajes: son guardias como los demás.
- **Administrador:** `event drop [jugador]`, `event signal <jugador>`, `event crate`, `event start` (activa la caja), `event list`, `event clear`; `give <jugador> Signal`.

**Protocolo 15.**

## Lo que queda en TypeScript, y por qué
- `web/puente/`: WebGL2, WebSocket, mouse, audio, imágenes y DOM solo existen en JavaScript.
- `desktop/` (Electron), `tools/assets/` (Blender) y `tools/e2e`, `tools/medir` (Playwright).
- `golden/gen/`: saca los casos del código TypeScript; se va con él.

## Modo foto
Dentro de la partida, sin tocar el protocolo. Tecla `Key.PHOTO` (de fábrica `P`, cambiable en Opciones) o el botón de la pausa; `H` muestra u oculta los controles y Escape (con el mouse suelto) o la tecla de nuevo salen. Mientras está abierto no se dibujan HUD, arma ni manos, y el cuerpo se ve quieto en su lugar; el servidor sigue igual y el personaje puede recibir daño: cualquier golpe o la muerte cierran el modo.
- **Límites:** con otros jugadores la cámara no se aleja más de `PHOTO_REACH` (4,5 m) del cuerpo ni atraviesa paredes ni alambrados (`raycast_all` contra `ClientWorld`). De administrador volando (`/fly`) o en una partida sin otros jugadores, vuela libre.
- **Controles:** encuadre 16:9, 1:1, 4:5 o 9:16 (máscara afuera), campo visual, inclinación (`roll`), hora y clima (0 según la hora, 1 despejado, 2 nublado, 3 tormenta) solo de esta pantalla, desenfoque de fondo con foco en metros (`Renderer.set_photo_blur`), resolución 1080p o 4K, capturar y grabar.
- **Captura y grabación:** en el cuadro pedido el `WorldView` se dibuja a `width` × `height` píxeles (`begin_capture`/`end_capture`), sin estirar; el puente lee el canvas en el mismo `requestAnimationFrame` (`web_photo_capture`, `web_photo_record` en `web/puente/foto.ts`). `toBlob` cae a `toDataURL` si falla; la grabación usa `MediaRecorder` con la pista de sonido del AudioContext y sale en MP4/WebM; si el navegador no puede, avisa en el panel. Sin `clipboard` ni APIs de contexto seguro.

## Combate, balística y zonas
Blood se aparta a propósito del TypeScript congelado en hitbox de jugadores, multiplicadores por zona, caída de balas y equilibrio de daño (sin tocar el protocolo; los casos propios están en `sim/ray_tests.blood` y `game/weapons_tests.blood`).
- **Hitbox de jugadores (`sim/ray.blood`):** silueta por zona sin cambiar `HitZone` (`HEAD` 1, `TORSO` 2, `LEGS` 3). Parado (1,80 m): piernas `0–0,84` m (radio `0,26`), cintura `0,84–1,18` m (`0,31`), pecho/hombros `1,18–1,48` m (`0,34`), cabeza esférica en `y = 1,66` m (radio `0,18`). Agachado (1,20 m): piernas `0–0,46` m (`0,28`), torso `0,46–0,92` m (`0,34`), cabeza esférica en `y = 1,06` m (radio `0,18`, no se achica).
- **Colliders `see_through` y `OPEN_BOXES` (`sim/types.blood`, `sim/ray.blood`, `sites/sites.blood`):** `Collider.see_through` (falso por defecto) frena cuerpos, navegación de guardias (`guards/map.blood`) y rayos puramente físicos (`raycast_all`: colocación, apoyo, bolsas, caídas, pisadas, vainas, cámara foto, alcance de mano/martillo y sensor de obstáculos de bots), pero deja pasar balas, visión, explosiones y luz (`raycast_world`, `guards/cover.blood`, `world/bounce_messages.blood`, `world/map_paint.blood` y `world/sites.blood:floors_of`). Cada sitio de `blood/sites/*.blood` exporta `*_BOXES` (sólidos) y `*_OPEN_BOXES` (permeables, cargados en `SiteMap.add` con `see_through = true`), generados por Blender desde `tools/assets/blender/sites/*.py` (`Site.solid(..., open=True)` y modo rápido `AMON_SOLO_DATOS=1`).
- **Daño por zona (`game/damage.blood`):** cabeza ×`2,2`, torso ×`1,0`, extremidades/piernas ×`0,65`.
- **Equilibrio de armas y balística (`game/weapons.blood`, vida 100):**
  - Cuerpo a cuerpo: `Rock` 15/900 ms, `Torch` 10/900 ms, `StoneHatchet` 24/800 ms, `StonePickaxe` 24/900 ms, `MetalHatchet` 30/800 ms, `MetalPickaxe` 28/900 ms, `Spear` 32/1000 ms (alcance 2,8 m), `Machete` 38/700 ms.
  - A distancia (daño torso · cadencia · vel. m/s · gravedad / drag · falloff inicio–fin / mín.): `Bow` 50 (tensión plena; escala 0,30–1,00) · 500 ms · 30–74 · 9,81/0,0018 · 35–95 m/0,75; `Crossbow` 60 · 500 ms · 80 · 9,81/0,0018 · 45–115 m/0,75; `PipePistol` 8×12 · 500 ms · 220 · 13,5/0,009 · 6–28 m/0,25; `Shotgun` 9×12 · 700 ms · 260 · 12,5/0,008 · 10–36 m/0,25; `Pistol9mm` 25 · 150 ms · 260 · 12,5/0,0028 · 22–95 m/0,55; `Smg` 21 · 110 ms · 245 · 13,0/0,0032 · 18–85 m/0,50; `AssaultRifle` 34 · 135 ms · 375 · 11,5/0,0018 · 55–220 m/0,60; `BoltRifle` 80 · 1500 ms · 450 · 10,5/0,0011 · 120–400 m/0,80.
- **Trazadora, fogonazo y SFX (`entities/entities.blood`, `entities/gunfire.blood`, `client/game/sounds.blood`, `shots.blood`, `receive.blood`):** las balas se dibujan con trazadora aditiva sin niebla ni tone mapping escalada por velocidad y distancia; la luz del fogonazo es breve y acotada (`GLARE_POWER = 3,8`, `GLARE_REACH = 5,5` m, `0,055` s) con doble lengua de fuego y chispas de pólvora; `HitConfirm` reproduce un tick seco tipo hitmarker (`Sound.HIT`, ~48 ms, sin eco de cueva) diferenciado en cuerpo (`1,0`), cabeza (`1,38`), baja (`0,82`) y cabeza+baja (`1,15`), escalado en ráfaga por `2^(min(streak - 1, 7) / 12)` con ventana de reinicio de `900` ms (`HIT_STREAK_WINDOW_MS`, anti-spam `SAME_HIT_MS = 40` ms).
- **HUD de impacto escalonado y micro-progresión (`ui/state.blood`, `ui/hud.blood`, `ui/pulses.blood`, `ui/workspace.blood`, `ui/textos.blood`, `web/pagina/style.css`, `client/game/receive.blood`, `strike.blood`, `game.blood`):** sin cambios de protocolo de mensajes. `HitMark` lleva `{ key, until, killed, head, damage, streak }`: cuerpo blanco, cabeza dorada y agrandada con número de daño crítico (`.dmg`, solo cuando `zone == HEAD`), baja con marcador rojo y aviso `.killmsg` (`HudText.KILLED_MARK`) arriba de la cruz sin taparla, y racha visible (`.hit-streak`, `x2`, `x3`… desde `streak >= 2`). `UiState.xp_floats` (`XpFloat { key, until, points, kind: XpKind }`, tope 6, `1200` ms) encola XP determinística del cliente (`+5` acierto, `+20` baja de jugador/animal/guardia por `HitConfirm` o respaldo por `KillFeed` propio deduplicado `250` ms, `+30` baja en cabeza). Al recibir `.Inventory`, tras la sincronización inicial, cualquier arma o herramienta nueva (`weapon_of` o `swing_of`, nunca materiales ni consumibles) que pase de 0 a presente dispara una sola vez por tipo en la sesión `Sound.UPGRADE` (185) y `UiState.tool_upgrade` (`ToolUpgrade { key, until, item }`, `3000` ms, `HudText.TOOL_UPGRADE` + `item_name(item)`).
- **Herida visible, recolección voladora, chispas y pulso rítmico (`entities/players.blood`, `heft.blood`, `effects.blood`, `client/game/receive.blood`, `strike.blood`, `ui/state.blood`, `hud.blood`, `pulses.blood`, `style.css`):** jugadores remotos muestran destello rojo breve (`0,42` s), tinte de herida persistente (`wound`) y desplazamiento visual de stagger (`0,28` s, hasta `0,18` m) sin alterar física ni `Hurt` (0 allocs/frame); el jugador propio mantiene `jolt`/`buffet` y suma destello breve `.hurt-wound` (`UiState.hurt_flash`, `320` ms). Al recibir `.Gathered`, además del renglón `UiState.gathered`, se encola `UiState.gather_flies` (`GatherFly { key, until, item, count, origin_x, origin_y }`, tope 8, `750` ms) que anima el ícono + conteo volando al HUD. Al talar o minar recursos (`WOOD`/`STONE`/`METAL`, `carves` o acierto en marca), `Effects.harvest_sparks` emite chispas/astillas brillantes y destello en cupos fijos (0 allocs/frame), y `UiState.rhythm` (`RhythmBeat { key, until, slot, streak, odd }`, `280` ms, anti-spam `80` ms) pulsa la casilla en mano (`.slot.beat.even/odd`) y `.gathered` en sincronía con el pitch ascendente de `Sound.SPOT`. Todo expira en `Game.expire`.
- **Peligro legible (`ui/state.blood`, `ui/hud.blood`, `web/pagina/style.css`, `client/game/sounds.blood`, `bullets.blood`, `game.blood`, `receive.blood`, `photo.blood`):** sin cambios de protocolo ni en WebGL/shaders (0 allocs/frame intacto). Cada `HurtMark` (`angle = from_yaw - yaw`, hasta 4 apilables, `1200` ms) dibuja una viñeta roja de pantalla completa (`.hurt` + cuadrante `.hurt-front`/`.hurt-right`/`.hurt-back`/`.hurt-left`) orientada continuamente 360° mediante `--x`/`--y` (`hurt_edge`) con intensidad/profundidad `--v` escalada por daño (`hurt_strength`, `0,35..1,0`) más arco fino `<i>` rotado al ángulo exacto; respeta `prefers-reduced-motion` y convive con `.hurt-wound`. Con salud baja (`hp < LOW_HP_THRESHOLD = 35`), `UiState.low_hp` (`low_hp_factor`, `0..1`) impulsa la desaturación progresiva del mundo vía `.low-desat` (`backdrop-filter: saturate(...) grayscale(...)` detrás del HUD, sin afectar modo foto ni capturas) junto a `.low`, y `Game.step_heartbeat` dispara `Sound.HEART` (186, `SOUND_COUNT`/`Sound.VOICE` = 195, ~340 ms sin eco de cueva) con período determinístico decreciente (`heartbeat_interval_ms`, `1100` ms → `450` ms) y anti-spam natural. Todo se limpia al curar (`hp >= 35`), morir (`die`), entrar en modo foto (`photo_enter`) o reconectar (`welcome`).

## Equilibrio de recursos, primera persona e ítems en mano
Blood se aparta a propósito del TypeScript congelado en costos de fabricación/construcción, visibilidad de ítems en mano, tamaño/agarre de la roca inicial y reposo/gestos en primera persona (casos propios en `game/crafting_tests.blood`, `game/pieces_tests.blood`, `game/items_tests.blood`, `entities/first_person_tests.blood`, `entities/hands_tests.blood`, `entities/touches_tests.blood` y `entities/entities_tests.blood`).
- **Construcción (`game/pieces.blood`, `game/building.blood`):** costo base por nivel — Twig `15 Wood` · Wood `80 Wood` · Stone `120 Stone` · Metal `80 Metal` (mismos factores de tamaño `1 / 0,8 / 0,5 / 0,25` con redondeo hacia arriba). Puerta: Wood `50 Wood` / Metal `60 Metal`. Encastre: `FLOOR` y `FLOOR_TRI` encastran también sobre una `HALF_WALL` sola (a media altura, `+1,5 m`, sockets 4 y 5), heredando estabilidad `80 %` de su apoyo superior (72 sobre media pared en cimiento) y cayendo si se elimina el apoyo; el TypeScript congelado exigía dos medias paredes apiladas. Además (`game/stability.blood`), un `FLOOR` o `FLOOR_TRI` se apoya también en una pared vertical (`WALL`, `HALF_WALL`, `DOOR_FRAME` o `WINDOW_FRAME`) que toque su borde a la altura del piso (80 %, p. ej. 72 sobre una pared en cimiento), aunque se quite la media pared de abajo; si no lo toca ninguna pared, cae.
- **Fabricación (`game/recipes.blood`, item: rinde · costo · s · mesa · chatarra):**
  - Mesa 0: `BuildingPlan` 1 · 15 Wood · 2s · 0 · 0; `Hammer` 1 · 40 Wood · 4s · 0 · 0; `StoneHatchet`/`StonePickaxe` 1 · 60 Wood 40 Stone · 8s · 0 · 0; `Torch` 1 · 20 Wood 2 Cloth · 3s · 0 · 0; `Spear` 1 · 120 Wood · 8s · 0 · 0; `Bow` 1 · 120 Wood 20 Cloth · 10s · 0 · 0; `Arrow` 4 · 20 Wood 10 Stone · 3s · 0 · 0; `Bandage` 1 · 4 Cloth · 3s · 0 · 0; `Campfire` 1 · 60 Wood · 4s · 0 · 0; `SmallBox` 1 · 80 Wood · 4s · 0 · 0; `SleepingBag` 1 · 20 Cloth · 6s · 0 · 0; `ToolCupboard` 1 · 250 Wood · 8s · 0 · 0; `Furnace` 1 · 120 Stone 60 Wood · 10s · 0 · 0; `Workbench1` 1 · 200 Wood 40 Scrap · 15s · 0 · 0; `Canteen` 1 · 15 Cloth 25 Wood · 5s · 0 · 0; `WoolHat` 1 · 10 Cloth · 4s · 0 · 0; `StrawHat` 1 · 8 Cloth 15 Wood · 4s · 0 · 0; `Coat` 1 · 35 Cloth · 10s · 0 · 0; `Pants` 1 · 25 Cloth · 8s · 0 · 0; `Boots` 1 · 20 Cloth 15 Wood · 6s · 0 · 0.
  - Mesa 1: `CodeLock` 1 · 40 Metal · 8s · 1 · 15; `Lantern` 1 · 30 Metal · 6s · 1 · 0; `LargeBox` 1 · 160 Wood 35 Metal · 6s · 1 · 15; `MetalHatchet` 1 · 70 Wood 50 Metal · 10s · 1 · 30; `MetalPickaxe` 1 · 70 Wood 65 Metal · 10s · 1 · 30; `Machete` 1 · 60 Metal · 10s · 1 · 25; `Gunpowder` 10 · 15 Charcoal 15 SulfurPowder · 3s · 1 · 0; `PipePistol` 1 · 45 Metal 30 Wood · 12s · 1 · 25; `Shell` 4 · 10 Metal 8 Gunpowder · 3s · 1 · 0; `Crossbow` 1 · 140 Wood 50 Metal 15 Cloth · 12s · 1 · 40; `Syringe` 1 · 12 Cloth 10 Metal 10 Scrap · 6s · 1 · 45; `Ammo9mm` 6 · 12 Metal 6 Gunpowder · 3s · 1 · 30; `Fuse` 1 · 20 Metal 10 Scrap · 5s · 1 · 0; `MetalVest` 1 · 80 Metal 25 Cloth · 15s · 1 · 45; `Workbench2` 1 · 280 Wood 140 Metal 140 Scrap · 25s · 1 · 0.
  - Mesa 2: `Pistol9mm` 1 · 120 Metal 25 Scrap · 20s · 2 · 75; `Shotgun` 1 · 110 Metal 70 Wood 25 Scrap · 20s · 2 · 75; `HomemadeBomb` 1 · 45 Gunpowder 30 Metal 10 Cloth · 12s · 2 · 75; `Medkit` 1 · 15 Cloth 2 Syringe 20 Scrap · 10s · 2 · 60; `Ammo762` 6 · 18 Metal 10 Gunpowder · 4s · 2 · 60; `Workbench3` 1 · 350 Metal 350 Scrap · 30s · 2 · 0.
  - Mesa 3: `Smg` 1 · 200 Metal 60 Scrap · 25s · 3 · 150; `BoltRifle` 1 · 240 Metal 80 Wood 75 Scrap · 25s · 3 · 175; `ExplosiveCharge` 1 · 140 Gunpowder 70 Metal 50 Scrap · 25s · 3 · 200.
- **Reposo estable en armas (`entities/first_person.blood`):** `ArmRig.wanted` mantiene `FP_IDLE` y `FP_BARE` en `t = 0,0` sin repetir en bucle los clips de retoque del modelo; el movimiento natural en reposo lo aportan el balanceo, la respiración y la inercia de `View`.
- **Roca inicial (`entities/viewmodel.blood`, `hands.blood`, `swings.blood`, `shapes.blood`, `entities.blood`, `deeds.blood`):** `ROCK_SCALE = 2,5` (~0,37 m de lado), centrada en primera persona `(0,015, -0,215, -0,58)` y sostenida con ambas manos (`hand_on(ROCK, 0/1)` y `support_of(ROCK)`); en tercera persona se escala ×`2,4` (`simple_item` radio `0,15` m) y el golpe usa ambas manos.
- **Ítems visibles en mano (`game/items.blood`, `entities/viewmodel.blood`, `entities/players.blood`, `entities/entities.blood`):** el helper único `amon.game.shown_in_hand(item)` habilita en reposo únicamente las categorías `.Weapon` y `.Tool` (armas y herramientas, incluidas `Hammer`, `Torch` y `Signal`). Ropa, tarjetas, fusible, chatarra, recursos, munición, colocables, planos, comida y medicinas no se dibujan en mano en reposo (en 1ª ni en 3ª persona); los consumibles se muestran únicamente mientras dura su uso activo (`View.using.busy()` en 1ª persona, `Deed.kind == .Use` en 3ª).
- **Mano izquierda al abrir/forzar cofres (`entities/first_person.blood`, `viewmodel.blood`, `touches.blood`, `client/game/receive.blood`):** cada `ArmRig` calcula su `left_palm` real desde `L_wrist` + `left_palm_in_wrist()`, `ArmRig.reach_out` convierte la palma pedida a muñeca sin error de giro y adopta la forma de dedos del gesto (`FLAT`/`HOOK`/`FIST`) con codo orientado hacia abajo/afuera; `Force` respeta el tope de muñeca (`WRIST_LIMIT`) y `Hurt` corta el forcejeo en el acto.
- **Rueda radial de plano y martillo (`ui/state.blood`, `ui/hammer.blood`, `ui/hammer_menu.blood`, `ui/app.blood`, `ui/hud.blood`, `ui/textos.blood`, `client/game/game.blood`, `client/app.blood`, `web/pagina/style.css`):** sin cambios de protocolo ni del formato binario de `Dom`. Mantener clic derecho con `BUILDING_PLAN` o con `HAMMER` mirando una pieza construible abre `.Plan` / `.Hammer` en modo `RadialState.hold = true` **sin soltar Pointer Lock** (caminar WASD sigue activo, la mira se oculta, la cámara no gira y el mouse mueve el cursor virtual acotado a `RADIAL_MAX_RADIUS = 120` px con zona muerta central `RADIAL_DEADZONE = 24` px). Soltar clic derecho sobre una opción habilitada elige la pieza (`PLAN_PIECES`) o manda `.Upgrade` / `.Repair` / `.Demolish` según el orden unificado `hammer_radial_options`; soltar en el centro, sobre una opción bloqueada, o salir por `blur`/`lock_changed(false)`/`Escape`/muerte/cambio de ítem cancela sin ejecutar nada. La tecla `Q` (`Key.PIECE`) se conserva como respaldo accesible con el mismo layout radial en modo clic.

## Arco tensado (Protocolo 19)
Módulo puro `game/bow.blood` y daño escalado en `game/damage.blood` (`compute_bow_damage`), movimiento escalado en `sim/player.blood` (`step_player_scaled`), validación autoritativa en `server/game/players/{combat,game}.blood` y estado/predicción en `client/game/{game,prediction,projectiles,receive,shots}.blood`.

| Id | Sentido | Mensaje | Campos | Ritmo (ráfaga) |
|---|---|---|---|---|
| 42 | Cliente → servidor | `BowLoose` | `shot_id: u32`, `origin: Vec3`, `dir: Vec3` (unitario), `time: u32`, `draw: u8` (0–255) | 12 (12) |
| 114 | Servidor → cliente | `BowDraw` | `id: u32`, `draw: u8` (0–255; 0 = soltó o canceló) | – |

- **Reglas (`game/bow.blood`, `game/damage.blood`):** `BOW_DRAW_MS = 800`, `BOW_MIN_DRAW = 0,15`, `BOW_HOLD_MS = 2500`, `BOW_FATIGUE_MS = 4000`, `BOW_MOVE_FACTOR = 0,62`, `BOW_SPEED_MIN = 30`, `BOW_SPEED_MAX = 74`, `BOW_FULL_SPREAD = 0,004`, `BOW_FATIGUE_SPREAD = 0,010`, `BOW_DAMAGE_MIN_FACTOR = 0,30`. `bow_speed(draw) = 30 + 44·draw`, `bow_damage_factor(draw) = 0,30 + 0,70·draw`, `bow_spread(def, draw, fatigue) = lerp(spread_hip, spread_aim, draw) + 0,010·fatigue·draw`. El daño escalado usa la misma fórmula `floor(base · zone_mult + 0,5)` que `compute_damage`: por ejemplo, `compute_bow_damage(LEGS, 20, 1,0) == 33` (`floor(50 · 0,65 + 0,5)`).
- **Movimiento:** mientras tensa (AIM + arco cargado y vivo sin trepar ni recargar), cliente y servidor corren `step_player_scaled` con `0,62` sin agregar bits a `Button` (`BUTTONS_MASK = 255`); no se puede correr, aplica en agua/aire y no corta `sliding`.
- **Red autoritativa:** el servidor deriva `bow_aim_started` desde `Input` y difunde `BowDraw` a vecinos cuando cambia ≥ `8/255` (cada ≥ 50 ms) y `0` al cancelar o tras `ShotFx`. En `BowLoose`, `used = min(draw/255, min(1, server_draw + 0,10))`; si `used < BOW_MIN_DRAW` rechaza con `ActionCode.TOO_FAST` (`NO_AMMO` si no hay flecha cargada y no recarga). `ClientMessage.Fire` con `ItemId.BOW` en mano se rechaza con `ActionCode.INVALID` sin consumir flecha. `ActionKind.BOW_LOOSE = 42`.
- **HUD, cámara y estela (`ui/hud.blood`, `ui/dom.blood`, `web/puente/dom.ts`, `web/pagina/style.css`, `entities/gunplay.blood`, `entities/entities.blood`, `client/game/game.blood`):**
  - El arco no usa `.crosshair.dot`; al tensar (`s.bow.draw > 0`, sin inventario ni rueda radial abiertos) oculta `.crosshair` y muestra `.bow-reticle` (clave 25) con variables inline `--draw`, `--gap` (`22 − 17·draw + 9·fatigue` px) y `--fatigue`, clase `ready` desde `draw ≥ 0,85` y `tired` cuando `fatigue > 0` (con micro-pulso desactivado en `prefers-reduced-motion: reduce`), oculta también con `.topbar`.
  - `feel_of(BOW)` fija `{ back: 0,025, climb: 0,05, roll: 0,02, ads: 0,20, zoom: 0,78 }`. En `Game.frame`, `g.sight` sigue suavemente a `g.bow_draw` para zoom progresivo de `g.fov`/`g.controls.zoom`, y con `g.bow_fatigue > 0` aplica micro-temblor orgánico a `pose.{pitch,yaw,roll}` (sin mutar `g.controls.{yaw,pitch}`, anulado con `g.calm`).
  - Las flechas en vuelo (`s.speed > 5,0` y distancia ≥ `0,8` m) dibujan una estela translúcida fina (`arrow_streak`, `0xeef2f5`, opacidad `0,22`, reutilizando `e.streak[0]`, sin sombras ni allocaciones por cuadro); clavadas (`s.speed == 0`) quedan limpias.
- **Modelo, rig y sonido (Fases 2 y 3, `models/firstperson/bow.glb`, `models/weapons/bow.glb`, `models/weapons/arrow.glb`, `models/weapons/world/bow.glb`, `assets/sounds/arco.bin`):** el arco de caza y la flecha salen de `tools/assets/blender/gear.py` (madera con brida, agarre de cuero cosido, refuerzos y ataduras, cuerda con vuelta central; flecha con punta tallada atada, culote y tres plumas). En 1P, `fp_bow.blood` usa el esqueleto de los brazos y los huesos propios del arco; `View.bow_draw`/`bow_fatigue` (de `Entities.set_bow`, cada cuadro desde `Game.frame`) llevan los clips de tensar/sostener/cancelar/soltar/nock, con la mano derecha en la cuerda y la izquierda en la empuñadura. En 3P, `WorldArm` del arco (origen en `hand_l`) se dibuja por piezas: las palas y la cuerda se doblan con `bow_draw` (el nock real de `part_arrow`), `Reloading.bow_arms` mueve la mano derecha con `BowDraw`, la flecha visible se apoya en ese nock y al 65 % queda puesta. En sonido, `arco.bin` (187–194, `blood/scripts/arco.ts`, tomas CC0 de Freesound) se carga como quinto `PACK_FILES`; el crujido escala con `bow_draw` al cruzar `BOW_CREAK_AT` (propio y remoto por `BowDraw`, un crujido por cada tramo cruzado), el nock sale de la cue `ROUND_IN` del arma (`cue_sound(BOW)` en 1P, `load_noise` en 3P), `hear_bow_shot` suma `BOW_RELEASE` + `BOW_WHOOSH` con volumen/tono por `draw` también para el `ShotFx` remoto usando `remote_bow_draw`, y `bow_sound`/`bullet_sound` eligen el impacto del arco (`BOW_DIRT`/`BOW_WOOD`/`BOW_STONE`/`BOW_FLESH`); el aviso remoto de impacto de flecha se reconoce siguiendo su trayectoria con gravedad y rozamiento (`shot_to` prueba las velocidades de tensión posibles y conserva el recuerdo hasta 9 s). Sin tomas, `stand_in_of` cae a `CREAK`, `ROUND_IN`, `BOW`, `SWING`, `DIRT`/`WOOD`/`STONE`/`FLESH`.
- **Bots (`bots/bot.blood`, `bots/behaviors.blood`):** al pelear con `ItemId.BOW`, mantienen `Button.AIM` hasta acumular ≥ `BOW_DRAW_MS` (800 ms) antes de enviar `ClientMessage.BowLoose` con `draw = 255` (nunca `.Fire`), limpiando el tensado si cambian de arma, pierden rango/visión o mueren.

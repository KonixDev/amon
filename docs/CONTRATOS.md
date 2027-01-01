# AMON · Contratos técnicos

`DISENO.md` manda. Este documento fija nombres, unidades, mensajes y límites entre módulos para que varias personas construyan a la vez. Si un PR cambia un contrato, lo cambia acá en el mismo PR. Los puntos 1 a 9 son lo común; del 10 al 16, lo que suma la etapa 2.

## 0. Reglas para todos
- Bun siempre (`bun install`, `bun test`, `bun run`). TypeScript `strict`, sin `any` ni `@ts-ignore`. ESM. Textos visibles en español rioplatense: los del cliente solo en `client/src/textos.ts` y los del servidor (rechazos, avisos del chat y consola) solo en `server/src/texts.ts`; en ningún otro lado. Código e identificadores en inglés.
- El cliente se abre también por `http://192.168.x.x:28900`, que **no es contexto seguro**: prohibido depender de `SharedArrayBuffer`, `crypto.subtle`, `crypto.randomUUID`, `navigator.gpu`, `clipboard`. `crypto.getRandomValues` sí.
- Nada de contenido de terceros sin entrada en `assets/CREDITOS.md`. Nada de Rust (el juego).
- Todo valor recibido por red es hostil: se valida tamaño, rango y finitud antes de usarlo. Texto ajeno se muestra con `textContent`/JSX, nunca como HTML.

## 1. Carpetas y dueños
```
shared/src/config.ts        constantes (nombre del juego, puerto, ritmos, radios)
shared/src/worldgen/        generación determinista (solo + - * / y las Math permitidas)
shared/src/protocol/        esquema binario único
shared/src/sim/             movimiento, colisiones, proyectiles, rayos (los usan cliente y servidor)
shared/src/game/            objetos, armas, daño, inventario, recursos, construcción
server/src/                 servidor
client/src/render/          TODO lo que toca Three.js. api.ts es la frontera
client/src/render/world/    terreno, vegetación, agua, cielo
client/src/render/entities/ jugadores, bolsas, piezas, proyectiles, arma en mano, vista previa
client/src/workers/         Web Workers de mundo
client/src/game/            predicción, interpolación, controles, estado
client/src/net/             conexión y reloj
client/src/ui/              HUD, chat, muerte, entrada (Preact)
desktop/                    Electron: programa instalable e instalador de Windows (`desktop/README.md`)
server/build.ts             `amon-server` compilado, con el cliente al lado
tools/bots/                 jugador simulado y pruebas de punta a punta
tools/e2e/                  dos Chrome contra un servidor real (`bun run e2e`)
tools/medir/                entrada, KB y cuadros por segundo (`bun run medir`)
tools/assets/               bajada y proceso de recursos
assets/                     recursos ya procesados + CREDITOS.md
```
`game/`, `net/` y `ui/` no importan `three`. `shared/` no importa nada de afuera.

## 2. Unidades y coordenadas
- Metros, segundos, radianes. `y` arriba. Nivel del mar `y = 0`. Yaw 0 mira a `-z`, crece hacia la izquierda (convención de Three.js); pitch positivo mira arriba.
- El mundo va de `-size/2` a `size/2` en `x` y `z`. Sector `sx = floor((x + size/2) / 64)`, de `0` a `size/64 - 1`; índice `sz * n + sx`.
- `resourceId = (sectorIndex << 10) | propIndex` (uint32). Máximo 1024 objetos por sector.

## 3. config.ts
`GAME_NAME='AMON'`, `GAME_VERSION`, `DEFAULT_PORT=28900`, `PROTOCOL_VERSION=2` (en Blood, 19: `blood/CONTRATOS.md`), `WORLDGEN_VERSION=1` (en Blood, 6: «Mundo v6» en `blood/CONTRATOS.md`), `SECTOR_SIZE=64`, `WORLD_SIZES=[2048,4096,8192]`, `DEFAULT_WORLD_SIZE=4096`, `TICK_HZ=30`, `SNAPSHOT_HZ=20`, `INPUT_HZ=30`, `INTERP_DELAY_MS=100`, `REWIND_MAX_MS=200`, `RADIUS_SIM=160`, `RADIUS_ENTITIES=256`, `RADIUS_BUILDINGS=384`, `MAX_MESSAGE_BYTES=4096` (de cliente a servidor).

## 4. worldgen
```ts
interface WorldParams { seed: number /* uint32 */; size: 2048 | 4096 | 8192 }
interface World { params: WorldParams; globals: WorldGlobals /* arrays tipados, transferibles o clonables */ }
createWorld(params): World                       // fase global: relieve grueso, ríos, sitios y caminos
worldFromGlobals(params, globals): World         // para Workers: no recalcula nada
heightAt(world, x, z): number                    // función continua, evaluada en metros enteros por el resto
generateSector(world, sx, sz): SectorData
interface SectorData {
  sx: number; sz: number
  heights: Float32Array        // 65*65, a 1 m, fila z y columna x; el borde coincide bit a bit con el vecino
  materials: Uint8Array        // 65*65*8: dos bloques RGBA seguidos (dos texturas), materiales 0–3 y 4–7 de MATERIALS; suman 255
  props: PropArrays            // kind: Uint8Array; x,y,z,yaw,scale: Float32Array; count
}
generateTile(world, x0, z0, step): TileData      // 65 × 65 a `step` metros para el relieve lejano: heights 67*67 (un vértice de margen por lado, para normales) y materials 65*65*8; con step 1 coincide con el sector
groundFromHeights(heights, lx, lz): number       // interpola sobre los DOS triángulos del cuadro de 1 m; la malla usa la misma diagonal: de (x+1, z) a (x, z+1)
waterLevelAt(world, x, z): number | null         // superficie del agua: 0 en el mar, el nivel del río en su cauce, null en seco
sitesOf(world): Site[]                           // kind, x, y, z, radius (lugares de monumentos, ya planos)
findSpawn(world, n): { x, y, z, yaw }            // costa caminable de la isla principal, mirando tierra adentro
forestAt(world, x, z, h): number                 // bosque 0–1; para el mapa y el relieve lejano
hashSector(data): number                         // FNV-1a de 32 bits sobre los bytes
```
- `PropKind`: `PineA, PineB, PineC, DeadTree, RockSmall, RockMedium, RockLarge, StoneNode, MetalNode, SulfurNode, Bush`. El orden de la lista es parte del contrato.
- `MATERIALS`: `grass, dryGrass, dirt, forestFloor, gravel, rock, sand, snow`.
- `SITE_KINDS`: `Lighthouse, FuelStop, RailStation, MeatPlant, Quarry, RadarBase`.
- `globals.rivers` y `globals.roads` son tramos de 8 números (`x0 z0 altura0 semiancho0 x1 z1 altura1 semiancho1`); en los ríos la altura es la del agua y siempre baja. Sirven para dibujar agua y calzada. En Blood (Mundo v5) `globals.roads` suma el camino de cintura de 4 y 8 km y senderos de tierra de media calzada 1,2 m (contra 3 m del ripio), con suelo de tierra y dibujo más angosto; los detalles, en `blood/CONTRATOS.md`.
- Tiempos objetivo en la M4: fase global 4 km < 200 ms, 8 km < 600 ms; sector < 5 ms.
- El pasto y las piedritas decorativas son solo del cliente: no están en `props`.

## 5. Protocolo (binario, little-endian, primer byte = tipo)
Un único esquema declarativo del que salen `encode`, `decode` y los tipos de TypeScript. `decode` nunca lee fuera del buffer, rechaza bytes de más, `NaN`/infinito, strings y listas más largas que su tope, y enums desconocidos: devuelve `null`, no lanza.

Los enumerados viven en `shared/src/protocol/enums.ts` (también `ItemId`, `PieceKind` y `Tier`: `game` los importa de ahí). `str≤N` cuenta `.length`; viaja como u16 de bytes + UTF-8. Las listas llevan u16 de cantidad, con tope 1024 (jugadores: 250). `encode` recibe y `decode` devuelve metros y radianes también en `Snapshot`; la cuantización es interna. `encode` lanza `RangeError` si un valor no entra.

`time` es siempre ms del servidor desde que arrancó (u32): a los 49,7 días da la vuelta, así que se compara con resta de 32 bits (`unwrapTime` en el cliente, `lagOf` en el servidor), nunca con `<`. `pos` = 3×f32. `angle` = f32.

El cliente abre el WebSocket en `ws://<host>/ws`; el servidor lo acepta en cualquier ruta. `Hurt.fromYaw` es el yaw del mundo hacia donde está el que pegó.

### Cliente → servidor
| id | nombre | campos |
|---|---|---|
| 1 | Hello | protocol u16, worldgen u16, name str≤24, token bytes32, password str≤64 |
| 2 | Input | seq u32, buttons u16, yaw, pitch |
| 3 | Fire | shotId u32, origin pos, dir pos (unitario), time u32 (instante que el tirador estaba viendo) |
| 4 | Swing | yaw, pitch, time u32 |
| 5 | Reload | – |
| 6 | SelectSlot | slot u8 |
| 7 | MoveItem | from u8, to u8, count u16 |
| 8 | Build | piece u8, targetId u32 (0 = libre), socket u8 (255 = apoyada sobre la superficie en `pos`), pos, yaw |
| 9 | Interact | entityId u32 |
| 10 | Chat | text str≤200 |
| 11 | Respawn | – |
| 12 | Ping | clientTime f64 |
| 13 | UseItem | slot u8 |

Los mensajes 14 a 24 están en el punto 11.

Botones: 1 adelante, 2 atrás, 4 izquierda, 8 derecha, 16 saltar, 32 correr, 64 agacharse, 128 apuntar.

### Servidor → cliente
| id | nombre | campos |
|---|---|---|
| 64 | Welcome | protocol u16, worldgen u16, playerId u32, seed u32, size u16, time u32, dayTime f32 (0–1, 0,5 = mediodía), dayLengthSec u32, serverName str≤64, pos, yaw |
| 65 | Reject | code u8 (versión, clave, lleno, nombre, expulsado, otro), detail str≤200 |
| 66 | Snapshot | time u32, ackSeq u32, self {pos, vel, flags u8, hp u8, hunger u8, thirst u8}, players[] {id u32, x y z en i32 cm, yaw u16, pitch i16, flags u8, item u8} |
| 67 | EntityEnter | id u32, kind u8 (jugador, bolsa, proyectil), name str≤24, pos, vel pos, item u8 |
| 68 | EntityLeave | id u32 |
| 69 | BuildAdd | list `BuildPiece` {id u32, piece u8, tier u8, pos, yaw, hp u16, owner u32, state u8} |
| 70 | BuildUpdate | id u32, hp u16, tier u8, state u8 |
| 71 | BuildRemove | id u32 |
| 72 | ResourceState | list {resourceId u32, hp u8 (0 = agotado, 255 = entero)} |
| 73 | Inventory | slots {item u8, count u16, extra u16}[30], selected u8 |
| 74 | ShotFx | shooterId u32, item u8, origin pos, dir pos |
| 75 | ImpactFx | kind u8 (tierra, madera, piedra, metal, carne, explosión), pos |
| 76 | HitConfirm | zone u8, damage u8, killed bool (en Blood alimenta hitmarker escalonado, daño crítico en cabeza, racha, XP flotante +5/+20/+30 para jugadores/animales/guardias y pitch creciente: `blood/CONTRATOS.md`) |
| 77 | Hurt | damage u8, fromYaw f32 (en Blood, además de `jolt`/`buffet` y destello `.hurt-wound`, alimenta viñeta roja direccional 360°/4 bordes escalada por daño apilable hasta 4; jugadores remotos muestran tinte de herida y stagger visual sin cambiar física; con salud baja `< 35` HP se activan desaturación progresiva `UiState.low_hp` y latido `Sound.HEART` = 186, `SOUND_COUNT`/`Sound.VOICE` = 195: `blood/CONTRATOS.md`) |
| 78 | Death | killerId u32, killerName str≤24, item u8, distance f32 |
| 79 | KillFeed | killer str≤24, victim str≤24, item u8 (en Blood respalda +20 XP en bajas propias sin `HitConfirm` reciente, deduplicado) |
| 80 | ChatMsg | from str≤24, text str≤200, kind u8 (jugador, sistema) |
| 81 | ActionResult | action u8 (id del mensaje de cliente que contesta), code u8 (ok, sin recursos, no encastra, ocupado, pendiente, lejos, sin munición, muy rápido, agua, sin lugar, inválido, muerto, 12 choca con árbol o roca, 13 jugador en el medio; de 14 a 21, punto 10) |
| 82 | Pong | clientTime f64, time u32 |
| 83 | Gathered | item u8, count u16 (en Blood además dispara ícono volador `GatherFly` hacia el HUD y pulso rítmico `RhythmBeat` al talar/minar: `blood/CONTRATOS.md`) |
| 84 | DayTime | dayTime f32 |

Los mensajes 85 a 90 están en el punto 11.

`flags`: 1 en piso, 2 agachado, 4 corriendo, 8 apuntando, 16 muerto, 32 en agua. En Blood, 64 recargando y 128 antorcha prendida; las combinaciones que dicen deslizarse y trepar están en `blood/CONTRATOS.md`, «Movimiento».
Los proyectiles viajan por `EntityEnter`/`EntityLeave`; el cliente los simula con la misma función compartida.

### Reglas del servidor
- **Conexión:** WebSocket binario en cualquier ruta del puerto (el cliente usa `/ws`). El primer mensaje es `Hello`, antes de 10 s. Un `Reject` siempre va seguido del cierre, también después de haber entrado (expulsión, otra conexión con el mismo token, mala red, cierre del servidor). Al entrar llegan `Welcome` y enseguida `Inventory`. Si el nombre está en uso, el servidor le suma un número.
- **`Fire.shotId`** arranca en 1 en cada conexión y sube de a 1 por cada `Fire` mandado, también si el servidor lo rechaza. Cualquier otro valor se descarta con `Invalid` y no hace avanzar la cuenta: nadie elige un `shotId` sin desvío.
- **`Fire`:** `origin` a más de 1 m de los ojos que ve el servidor es `TooFar`; con algo en el medio, `Invalid`. La dispersión es la de apuntar si la última `Input` tenía `Aim`. `time` rebobina 200 ms como mucho.
- **`ActionResult`:** toda acción (3 a 11 y 13 a 24) recibe exactamente uno, también si salió bien y también si se descartó por ritmo (`TooFast`). `Input` descartada no se contesta: `ackSeq` avanza igual.
- **Orden:** las acciones y entradas de un cliente se resuelven en el orden en que llegaron, dentro del paso siguiente; también los rechazos por ritmo (`TooFast`) o por `shotId` (`Invalid`) salen en su lugar. `Ping` se contesta en el momento.
- **Bolsa:** al morir con inventario no vacío queda en el piso (o en la pieza debajo) o flotando 0,3 m bajo la superficie del agua si es más honda, y dura 20 minutos.
- **Tirador:** también recibe su `ShotFx` y, enseguida, el `EntityEnter` de su proyectil (salvo que haya pegado dentro de lo rebobinado). `ShotFx` e `ImpactFx` van a los que están a menos de 256 m; `KillFeed` va a todos.
- **`Build`** pide el plano de construcción en la mano para estructuras, o el objeto en la mano para colocables y explosivos (si no, `Invalid`). Para cualquier colocable (explosivos incluidos; no estructuras), el servidor exige línea de vista libre desde los ojos del jugador (`eyeHeight`, también agachado) hasta la posición resultante (`Obstructed`, rechazando la cara interior incluso de una puerta de 0,08 m; orden: motivos de `validatePlacement`, línea de vista, zona `NotAuthorized`, `NoResources`). `SelectSlot` solo acepta la barra rápida (`< BELT_SLOTS`). `Interact` con una pieza en el medio es `Obstructed`.
- **Radio:** jugadores, bolsas y proyectiles 256 m; piezas y recursos cambiados 384 m; se sale con 16 m de margen. Una pieza que queda fuera de radio también se avisa con `BuildRemove`: puede volver con `BuildAdd`. Un recurso que volvió a crecer llega con `hp` 255.
- **Reaparecer:** el servidor cambia la posición en el próximo `Snapshot`; los demás reciben `EntityLeave` y, si sigue cerca, `EntityEnter`. Quien se va muerto vuelve a entrar vivo en una costa, con el equipo inicial.
- **Sin entradas** por 0,5 s el servidor mueve el cuerpo con los botones sueltos (cae y frena).
- **Ritmos** por segundo (ráfaga): `Input` 30 (6), `Fire` 12 (12), `Swing` 5 (5), `Reload` 5 (5), `SelectSlot` 15 (15), `MoveItem` 20 (30), `Build` 6 (10), `Interact` 6 (6), `Chat` 1 (4), `Respawn` 2 (2), `Ping` 5 (10), `UseItem` 5 (5). Más de 200 mensajes por segundo (ráfaga 400) o 10 mensajes rotos cortan la conexión.
- **Contrapresión:** con más de 64 KB sin salir se saltean estados; a los 10 s o a los 2 MB se corta.
- **Etapa 2, servidor completo:** todas las acciones 14 a 24 (`Craft`, `CancelCraft`, `Upgrade`, `Repair`, `Demolish`, `Use` incluidas cerraduras y armario, `CloseContainer`, `Transfer`, `Learn`, `DropItem`, `RespawnAt`) y la colocación de explosivos están implementadas. `Dead` si está muerto, salvo `Chat`, `Respawn` y `RespawnAt`.
- **`GET /info`:** `game, version, protocol, worldgen, name, players, maxPlayers, seed, size, password, pvp` y `step {avgMs, p95Ms, maxMs, skipped}` de los últimos 30 s.
- **Conexiones HTTP:** TypeScript contesta un pedido por conexión (`Connection: close`); Blood mantiene la conexión y no junta más de 32 KB de pedidos sin atender.

### Servidor como proceso
- Compilado, los datos van en `data/` y el cliente se busca en `client/`, los dos al lado del ejecutable. `AMON_CLIENT` cambia la carpeta del cliente (acepta ruta relativa a la carpeta desde donde se abre, y no lo construye); `--data` o `AMON_DATA`, la de la partida.
- `AMON_CHILD=1`: lo levantó otro programa. `stop` por la entrada guarda y cierra, como siempre; además, si la entrada se corta, hace lo mismo.
- `--kit` o `AMON_KIT` eligen el equipo inicial (punto 15): `normal` o `prueba`.
- Código de salida 3: el puerto está ocupado. 1: cualquier otra falla; el motivo es la última línea que escribió.

## 6. sim
Se importa de `@amon/shared/sim`. No asigna memoria por paso y no es reentrante.
```ts
interface CollisionWorld {
  readonly size: number                                  // lado del mundo: nadie pasa de ±size/2
  ground(x: number, z: number): number | null            // null = sector sin cargar: el jugador espera, nunca cae
  water(x: number, z: number): number | null             // waterLevelAt de worldgen
  forEachCollider(minX, minZ, maxX, maxZ, cb: (c: Collider) => void): void   // el objeto se puede reutilizar: cb copia
}
type Collider =
  | { kind:'cylinder', x,y,z, radius, height, id }       // y = BASE; id = resourceId (0 si no es recurso)
  | { kind:'box', x,y,z, yaw, hx,hy,hz, id, passable? }  // x,y,z = CENTRO; id = pieza construida; passable = no frena el cuerpo, sí un rayo
  | { kind:'prism', x,y,z, yaw, inner, hy, id }          // triángulo equilátero; CENTRO; inner = distancia a cada lado
createPlayerState(x, y, z): PlayerState                  // x y z = pies; vx vy vz; grounded crouching running inWater
stepPlayer(state, input: { buttons, yaw, pitch }, dt, world): void   // muta el estado
playerFlags(state, aiming, dead): number                 // flags del Snapshot
restorePlayer(state, snapshot.self): void                // vuelve al estado del servidor para reaplicar entradas
eyeHeight(state), playerHeight(state): number

createRay(), createRayHit(), resetHit(hit)
setRayBetween(ray, x0,y0,z0, x1,y1,z1), setRayFromView(ray, x,y,z, yaw, pitch, max)
raycastWorld(world, ray, hit): boolean                   // terreno, cilindros, cajas y prismas
raycastPlayer(pose: {x,y,z,crouching}, id, ray, hit): boolean        // hit.zone: cabeza / torso / piernas
createProjectile(x,y,z, vx,vy,vz): ProjectileState
stepProjectile(p, def, dt): void                         // solo el vuelo
sweepProjectile(p, def, dt, world, ray, hit): boolean    // paso + barrido; ray queda con el tramo para raycastPlayer
propCollider(kind, scale): { radius, height } | null     // null = no choca (arbusto)
propColliderAt(props, index, resourceId): CylinderCollider | null    // se calcula una vez por sector y se guarda
```
- **Rayos:** `hit` solo se pisa con algo más cercano. Se hace `resetHit`, después el mundo y después cada jugador: queda el primero. `hit.kind` + `hit.id` dicen qué se tocó; toda pieza construida da `box`, también si su forma es un prisma.
- **Estado = Snapshot:** cada paso redondea posición y velocidad a f32, así que `pos`, `vel` y `flags` alcanzan para retomar sin error. El cliente predice con el mismo yaw f32 que manda.
- `running` e `inWater` (nadando) son salidas del último paso. Con `Aim` no se corre; para atrás tampoco.
- `PROP_SHAPES` son las medidas de choque con `scale` 1, a la medida de `assets/models`.

Jugador: radio 0,35, alto 1,8 (1,2 agachado), ojos a 1,65 (1,05), escalón 0,45 (solo desde el piso). Caminar 3,2 m/s, correr 5,8, agachado 1,6, nadar 2. Salto que sube cerca de 1,1 m y dura 0,7 s en TypeScript (en Blood: 1,55 m y ~0,83 s, `blood/CONTRATOS.md`, «Movimiento»; gravedad del jugador 18; la de los proyectiles, 9,81). Pendiente máxima caminable 50°: más parado resbala, y con envión tampoco se trepa. Se nada con más de 1,25 m de agua.
El cuerpo pesa: arranca y dobla a 16 m/s² (caminar, 0,2 s), pasa de caminar a correr a 6 (correr, 0,63 s), frena a 14 (corriendo, 1,1 m), en el aire corrige a 3 y nadando a 6. Cuesta arriba la velocidad baja 40 % por cada metro de subida por metro de avance; con agua se camina más lento desde 0,1 m. Al caer a más de 4 m/s pierde envión, hasta 70 % a 16 m/s. Ninguna regla pasa de 5,8 m/s fuera del resbalón (tope 10). No hay estado nuevo: posición, velocidad y `flags` siguen alcanzando para retomar. Blood suma deslizarse, trepar, un margen para saltar al dejar un borde e inercia lateral mínima en suelo seco (`STRAFE_ACCEL`/`STRAFE_FRICTION = 128` m/s²): `blood/CONTRATOS.md`, «Movimiento».
Una entrada = un paso de 1/30 s. El servidor acepta 30 por segundo más una ráfaga de 6; el resto se descarta. Eso hace imposible ir más rápido.

## 7. game
Se importa de `@amon/shared/game`. Funciones puras: devuelven objetos nuevos.
- **Inventario** (`inventory.ts`): `Inventory` = 30 casillas `{item, count, extra}`, `0–5` barra rápida. `extra` = balas cargadas. `addItem` → `{inventory, added}`; `takeItem`, `takeFromSlot` y `moveItem` → inventario nuevo o `null` si no se puede; `transferAll(from, to)` para la bolsa; `countItem`, `isEmpty`. Un contenedor es la misma lista con otra cantidad de casillas (`createInventory(slots)`), y todas estas funciones le sirven. `addAll(inventario, lista)` → `{inventory, rest}` guarda lo fabricado o devuelto; `rest` va a una bolsa. `MoveItem` mueve, parte, apila o intercambia (esto último solo con la pila entera).
- **Archivos:** de objetos, `items`, `recipes`, `weapons`, `damage`, `resources`, `inventory`, `kit`, `fireControl`, `crafting`, `containers` y `machines`; de piezas, `pieces` (la tabla), `pieceShapes` (formas de choque), `stability`, `building` (encastre y validación), `pieceDamage` y `claims` (armario y desgaste). Unos no tocan a los otros, salvo `pieces`, que lee `PLACES` y `RECIPES`; `pieceDamage`, `WEAPONS`; y `building` y `claims`, el inventario.
- **Objetos** (`items.ts`): `ITEMS` (categoría y pila), `PLACES` (qué pieza pone cada colocable) y `Cost` = `{item, count}`. **Recetas** (`recipes.ts`): `RECIPES` y `recipeOf(item)` → `{item, yields, cost, craftMs, workbench, learnCost}` o `null`.
- **Equipo inicial** (`kit.ts`): `createStarterInventory(kit)`, con `kit` `normal` o `prueba` (punto 15).
- **Contenedores** (`containers.ts`): `CONTAINER_SLOTS`, `createContainer(pieza)` (vacío, o `null` si no guarda nada) y `applyTransfer(own, container, pieza, mensaje)` → `{own, container}` o `null`: es todo lo que pide `Transfer`. Con `ANY_SLOT` va donde entre, sin intercambiar; del mismo lado, `ANY_SLOT` no vale. `openSlots(pieza)`: a la salida del reciclador y a la caja de chatarra no se les puede poner nada, solo sacar (intercambiar cuenta como poner). `transfer` es lo mismo sin mirar la pieza. `fillScrapCrate(random)` da el contenido nuevo.
- **Fabricación** (`crafting.ts`): `CraftQueue` = lista de `{item, count, leftMs}`; `enqueue(queue, inventory, learned, item, count, mesa)` → `{queue, inventory, code}`, `stepCraft(queue, ms)` → `{queue, made}`, `cancel(queue, index)` → `{queue, refund}` o `null`, `cancelAll(queue)` → lista. `learn(learned, inventory, item, mesa)` → `{learned, inventory, code}` y `knowsRecipe(learned, item)`. Si el código no es `Ok`, no cambió nada. `mesa` es el nivel de la mejor al alcance (`workbenchLevelOf`, `WORKBENCH_RANGE`); encontrarla es del servidor. `totalMs` del mensaje es `recipeOf(item).craftMs`.
- **Hornos y reciclador** (`machines.ts`): `stepOven(pieza, slots, on, elapsedMs)` y `stepRecycler(slots, on, elapsedMs)` → `{slots, on}`, una vez por segundo mientras estén encendidos. `elapsedMs` **no** es la diferencia con el paso anterior: es lo que llevan encendidos contando ese segundo (1000, 2000, 3000…) y vuelve a empezar al prender. `recycle(item)` → lo que devuelve una unidad, o `null` si no se recicla.
- **Armas** (`weapons.ts`): `weaponOf(item)`, `rangedOf(item)`, `isFirearm(item)`; `applySpread(dir, spread, shotId, out, perdigón = 0)` desvía igual en los dos lados, así que `Fire.dir` y `ShotFx.dir` son la dirección **apuntada**, sin desvío.
- **Daño** (`damage.ts`): `computeDamage(item, zona, distancia)` y, en `pieceDamage.ts`, `computePieceDamage(item, tier, roll)`. Cabeza ×2, piernas ×0,6 (en Blood: cabeza ×2,2, torso ×1,0, extremidades/piernas ×0,65; ver `blood/CONTRATOS.md`, «Combate, balística y zonas»).
- **Recursos** (`resources.ts`): la vida son las unidades que quedan; entero = `RESOURCES[kind].total`. `gatherHit(kind, tool, remaining)` → `{item, gained, remaining}`; `resourceHpByte(kind, remaining)` para `ResourceState`. El arbusto da tela pero no tiene choque: ningún rayo lo toca, hay que buscarlo por cercanía.
- **Curar** (`items.ts`): `healOf(item)` → `{hp, useMs}` o `null`. Se gasta al terminar; tirar, golpear, cambiar de casilla o recibir daño lo cortan.
- **Disparo** (`fireControl.ts`): `createFireState(inventory, slot, now)`, `selectSlot`, `tickFire` (cada tick: termina la recarga), `startReload`, `tryFire` y `trySwing` → `{state, inventory, code}`. Tiempos en ms; `toleranceMs` perdona el vaivén de la red sin subir la cadencia media. El arma que se recarga sola (`autoReload`) y sale vacía empieza a cargarse al elegirla, si hay munición.
- **Piezas** (`pieces.ts`): `PIECES[pieza]` = `{group, hx, hy, hz, centerX, centerY, centerZ, onTerrain, sockets, cost, maxHp}`. `group` es `structure`, `placeable` o `world`; la caja es la que contiene a la pieza. `cost` y `maxHp` tienen solo los niveles que existen: se leen con `pieceCost(pieza, nivel)` (`null` = no hay) y `pieceMaxHp(pieza, nivel)` (0 = no hay). `TIER_ORDER` ordena los niveles. `buildTierOf(pieza)` es el nivel con el que se pone.
- **Niveles** (`pieces.ts`): `buildTierOf` da `Twig`, salvo la puerta y los colocables (`Wood`). `canUpgrade(pieza, de, a)`, `repairCost(pieza, nivel, vida)` (vacío si está entera; en un colocable, los materiales de su receta), `REPAIR_DELAY_MS`, `DEMOLISH_WINDOW_MS`.
- **Formas** (`pieceShapes.ts`): `forEachPieceCollider(pieza, cb)` y `pieceColliders(pieza)` dan lo que choca, con `state` para la puerta abierta: se guardan por pieza y se rehacen si cambia `state`. `pieceVolumes` es lo que ocupa para las demás (los marcos, llenos). `distanceToPiece(pieza, x, y, z)`. `PIECE_REACH` es lo que hay que agrandar una búsqueda por `pos`.
- **Estabilidad** (`stability.ts`): `Structures` tiene al día qué sostiene a qué: `add(pieza)`, `of(id)`, `at(pieza, lugar)` y `remove(ids)`, que devuelve lo que se queda sin apoyo **sin sacarlo** (se la llama otra vez con eso). La tienen el servidor (`core.structures`; `core.removePiece` ya saca lo que cae) y el cliente. Para una lista suelta, `stabilityOf(piezas)` y `collapseAfter(piezas, id)`.
- **Daño a piezas** (`pieceDamage.ts`): la vida es entera, así que la fracción del daño se sortea con `roll` (0–1, uno por impacto o perdigón). `EXPLOSIVES`, `explosionPieceDamage(explosivo, pieza, distancia, tocada)` y `explosionPlayerDamage(explosivo, distancia)`: a lo cercano, parejo hasta el radio; a jugadores, en línea recta hasta 0 en el radio.
- **Armario** (`claims.ts`): `claimAt(lugar, quién, armarios)` → `{state, cupboard}`; donde se cruzan varios hay que estar autorizado en todos. `canPlaceCupboard`, `upkeepPerHour(piezas)`, `payUpkeep(casillas, porHora, fracción)` (cada hora; el material que falta sale en `unpaid`), `isKept(pieza, nivel, unpaid)`, `upkeepSeconds` y `decayDamage(pieza, nivel, ms)`. Un colocable gasta los materiales de su receta.
- `payFor(inventory, piece, tier?)` descuenta o da `null`. `pos` es el **origen del modelo**: en el cimiento, el centro de la base del marco (el piso queda 0,3 m más arriba y los pilotes bajan 1,5 m); en la pared, el centro de la base; las demás, en el punto 14. `placedCollider(pieza)` da la caja que la contiene.
- **Modelos de las piezas** (`assets/models/build/<pieza>_<nivel>.glb`): `foundation, wall, foundation_tri, half_wall, door_frame, window_frame, floor, floor_tri, roof, stairs` × `twig, wood, stone, metal`, más `door_wood` y `door_metal`. Mallas `LOD0`, `LOD1`, `LOD2`; materiales y texturas compartidos por nombre.
  - Techo: la cara de arriba va de `y = 0` en `z = +1,5` a `y = 1,5` en `z = -1,5`. Los costados del techo a dos aguas quedan abiertos.
  - Escalera: recta, sube de `+z` a `-z` en 8 escalones de 0,375 × 0,375, con baranda de los dos lados.
  - Puerta: de `x = 0` (bisagra) a `x = 1,1`, centrada en `z`; en el marco va en `x = -0,55`. Nodo `lock`: lugar de la cerradura, en la cara de afuera.
- **Encastre:** el cimiento va libre sobre el terreno (desnivel máximo 1,2 m entre esquinas, medios de los lados y centro; fuera del agua; el marco apoya en el punto más alto) o pegado a otro cimiento, a su misma altura (sockets 0–3 = lados). Socket 0 = adelante (`-z` local), 1 = izquierda, 2 = atrás, 3 = derecha. Los demás encastres, en el punto 14. `nearestSocket(piece, target, point)` elige el socket al apuntar.
- `validatePlacement(req, ctx)` devuelve `{ok:true, transform}` o `{ok:false, code, transform | null}` (el lugar, para la vista previa en rojo) y la usan igual la vista previa y el servidor. Gana el primer motivo: `Invalid`, `NoSnap` (sin apoyo), `TooFar`, `Water`, `Slope`, `Occupied`, `Obstructed` (árbol o roca), `PlayerInWay`, `Unstable`, `NoResources`. `ctx` pide además `forEachPiece(x, z, reach, cb)` y `structures`. De quién es la zona lo mira quien llama.
- Distancia máxima: construir 6 m (`BUILD_RANGE`, de los pies a `pos`), golpear 2,2 m (`MELEE_RANGE`), juntar bolsa 3 m (`INTERACT_RANGE`).

## 8. Frontera del dibujo (`client/src/render/api.ts`)
```ts
interface GameRenderer {
  init(canvas, params: WorldParams, quality: Quality, onProgress?): Promise<void>   // resuelve en «jugable»: suelo propio listo y shaders compilados
  setCamera(x, y, z, yaw, pitch, fovDeg): void   // se puede llamar antes de init: carga primero lo que rodea al jugador
  setDayTime(t: number): void
  ground(x, z): number | null                    // sirve a CollisionWorld del cliente
  propsNear(minX, minZ, maxX, maxZ, cb): void    // sin los agotados; el objeto que recibe cb se reutiliza
  setResource(resourceId, hp): void              // vale aunque el sector no haya llegado
  resize(): void                                 // al cambiar el tamaño de la ventana
  world: World | null                            // fase global ya calculada
  entities: EntityLayer | null                   // se asigna antes de init; jugadores, bolsas, piezas, proyectiles, arma en mano, vista previa
  frame(dtSec: number): void
  stats(): RenderStats                           // cuadros, ms, llamadas, triángulos, sectores listos/pendientes
  dispose(): void
}
interface EntityLayer { init(host: EntityHost): Promise<void> | void; frame(dtSec): void; dispose(): void }
interface EntityHost { scene; camera; quality; add(object): void; remove(object): void; ground(x, z): number | null }
```
- `createRenderer()` devuelve el `GameRenderer`; `Quality` es `low | medium | high`.
- Niebla, sol, sombras en cascada y luz ambiente llegan solos a cualquier material de la escena (se cambian los trozos de shader de Three.js en `render/world/atmosphere.ts`). Las entidades no crean `DirectionalLight` propias: todas las que haya se tratan como cascadas del sol.
- `stats().marks`: ms desde `init` hasta `world`, `island` (relieve de toda la isla), `sector` (el propio) y `playable`.
- Los recursos se piden por ruta relativa (`manifest.json`, `terrain/…`, `models/…`, `icons/…`): Vite copia `assets/` a la raíz del cliente. Si faltan, el mundo se ve con formas y colores generados.
- Objetos de la etapa 2: `models/weapons/<nombre>.glb` en la mano, `models/props/<nombre>.glb` lo que se coloca e `icons/<nombre>.webp`, con el nombre de `ItemId` en `snake_case` (`Workbench1` → `workbench_1`, `Ammo762` → `ammo_762`). Conservan el suyo los íconos `pistol`, `ammo`, `pickaxe` (StonePickaxe) y `rifle` (BoltRifle), y los modelos `pistol`, `hatchet` (StoneHatchet) y `rock_tool` (Rock). Munición, polvos, curación y `Scrap`, `Metal` y `Charcoal` tienen solo ícono. Cómo se usan: `tools/assets/README.md`.
- `/?volar=1&semilla=…&mapa=4096|8192` vuela sin servidor; `&correr=<metros>` corre solo a 5,8 m/s; `&calidad=`, `&hora=`, `&fov=` y `&limpio=1` ajustan. `bun run medir` lo mide y saca capturas (`--capturas <carpeta>`).
- `/?benchmark=1` (solo Blood) corre la prueba de rendimiento sin servidor; `&calidad=low|medium|high|ultra`, `&pantalla=1920x1080`, `&tramos=bosque,noche`, `&vueltas=3` y `&ajustes=<Opt>:<valor>,…` ajustan, sin codificar las comas. `window.__amon` pasa a tener `bench()` (por dónde va y, al terminar, los resultados), `frames(n)` (los cuadros del tramo volado `n`), `show(tramo, segundos)` y `rest()` (no queda nada por cargar). Leerlos mientras vuela ensucia lo que se mide.

`window.__amon` expone (siempre) `stats()`, `net()` (bytes `received` y `sent`, `rtt`, `online`, entradas sin confirmar, última corrección en metros), `marks` (`enter`, `world`, `sector`, `playable`, en ms de `performance.now()`) y `player()`; lo usan las pruebas y las mediciones. Antes de entrar a una partida devuelven `null`.

Con `?prueba=1` no se pide el mouse y se suma `window.__amon.test`:
- `look(yaw, pitch)`, `press(botones, ms)` (promesa que termina al soltar), `use()` (un clic), `hold(ms)` (mantiene el clic), `select(slot)`, `reload()`, `interact()`, `piece(pieza)`, `move(de, a, cantidad)`, `chat(texto)`, `respawn()`.
- Etapa 2: `craft(objeto, cantidad)`, `cancelCraft(índice)`, `learn(objeto)`, `open(pieza)` y `toggle(pieza)` (id de la pieza), `upgrade(pieza, nivel)`, `repair(pieza)`, `demolish(pieza)`, `authorize(pieza)`, `lock(pieza)`, `unlock(pieza)`, `transfer(ladoDe, de, ladoA, a, cantidad)`, `place()` (pone lo que muestra la vista previa) y `drop(casilla, cantidad)`. `interact()` es un toque de E.
- `props(radio)`: árboles y rocas en pie alrededor, con su `resourceId`.
- `state()`: `screen`, `id`, `hp`, `dead`, `inventory`, `selected`, `players` (los que se dibujan, con posición), `pieces`, `bags`, `resources` cambiados, `build` (pieza, código y lugar de la vista previa), `lastDeath`, `chat`, `feed`, `retry`, `panel` (`none`, `inventory`, `chat`, `code`, `hammer`, `plan`, `lock`, y en Blood `map` y `team`), `crafting` (solo Blood: con `inventory`, se está en la página de fabricar), `target` (pieza que se mira y qué hace la E), `busy`, `container` abierto (o `null`), `queue`, `learned`, `beds`, `workbench` (nivel de la mesa cercana; se mira con el panel abierto) y `claim` (`{ state, upkeepSec }`: zona actual y segundos restantes de mantenimiento).

`client/src/render/entities/api.ts` (`GameEntities`) es lo que el juego le pide a la capa de entidades; tampoco tiene tipos de Three.js.
- `setPiece(id, pieza, x, y, z, yaw, nivel = Tier.Wood, state = 0)`, con `state` = bits de `PieceState`. Se la llama al llegar la pieza **y en cada `BuildUpdate`**: con el mismo `id` actualiza (la puerta gira, la cerradura aparece, lo encendido alumbra).
- Las piezas se dibujan en un lote por material (`BatchedMesh`), con un solo lote para todas las sombras: poner o sacar una no rehace nada. Los modelos bajan la primera vez que hacen falta; si uno no está, se ve su forma de choque.
- Las luces de lo encendido son 2, 3 o 4 según la calidad, siempre las mismas, y se mudan a lo más cercano: cambiar cuántas hay recompila todos los shaders.
- `pos` de un explosivo es el punto de la cara tocada y su `-z` mira hacia afuera: el dibujo lo separa de la pared.
- `bun tools/medir/src/escena.ts` dibuja sin servidor una casa, los colocables y lo que va en la mano (`--capturas carpeta`), y mide una base de 500 piezas (`--medir`, `--tirones`, `--entrar 5`).

## 9. Programa de escritorio
`window.amonDesktop` existe solo ahí (`DesktopBridge` en `client/src/net/desktop.ts`); en el navegador el cliente ve `null` y muestra la entrada de siempre.
```ts
status(): Promise<{ game: HostGame; saved: boolean; addresses: string[] }>   // última partida o valores por defecto; IP de esta PC
host(game: { name, port, password, size }): Promise<{ ok: true } | { ok: false; error: 'port' | 'timeout' | 'failed' | 'invalid'; detail: string }>
stop(): Promise<void>                                                         // guarda y cierra el servidor incluido
```
- `host` resuelve cuando `/info` contesta. Acepta exactamente esas cuatro claves: `name` 1–64, `port` 1024–65535, `password` ≤ 64, `size` de `WORLD_SIZES`. Semilla y tamaño de un mundo ya creado no cambian.
- La página es `amon://app/index.html`. No hay navegación ni ventanas a otro lado, y la CSP no deja código de afuera: un recurso nuevo del cliente tiene que salir de sus propios archivos.
- En la partida propia la identidad se guarda aparte (`partida-propia`): cambiar el puerto no cambia de personaje.

# Etapa 2: inventario, fabricación y construcción completos

Suma a lo de arriba; lo que no se nombra sigue igual. `WORLDGEN_VERSION` no cambia. Fuera de esta etapa (van en la 3): ropa, comida, hambre, sed, frío, animales, guardias, monumentos dibujados y drops.

## 10. Enumerados nuevos (se agregan al final, con estos números)
- `ItemId`: 14 Hammer, 15 StonePickaxe, 16 MetalHatchet, 17 MetalPickaxe, 18 Torch, 19 Spear, 20 Machete, 21 Crossbow, 22 PipePistol, 23 Shotgun, 24 Smg, 25 BoltRifle, 26 Shell, 27 Ammo762, 28 Syringe, 29 Medkit, 30 Scrap, 31 Metal, 32 SulfurPowder, 33 Charcoal, 34 Gunpowder, 35 SmallBox, 36 LargeBox, 37 SleepingBag, 38 ToolCupboard, 39 CodeLock, 40 Campfire, 41 Furnace, 42 Workbench1, 43 Workbench2, 44 Workbench3, 45 Lantern, 46 HomemadeBomb, 47 ExplosiveCharge. En Blood, C-1739 suma además 54 DoubleBarrel, 55 StenMk5, 57 HuntingRifle y 58 SG553 (56 sigue siendo Signal); ver `blood/CONTRATOS.md`.
- `PieceKind`. Estructura: 1 Foundation, 2 Wall, 3 FoundationTri, 4 HalfWall, 5 DoorFrame, 6 WindowFrame, 7 Floor, 8 FloorTri, 9 Roof, 10 Stairs, 11 Door. Objetos colocables: 32 SmallBox, 33 LargeBox, 34 SleepingBag, 35 ToolCupboard, 36 Campfire, 37 Furnace, 38 Workbench1, 39 Workbench2, 40 Workbench3, 41 Lantern, 42 HomemadeBomb, 43 ExplosiveCharge. Del mundo (no se construyen ni se rompen): 64 Recycler, 65 ScrapCrate.
  **Un objeto colocable ES una pieza**: mismo id, misma caja de choque, mismo radio, mismo guardado, mismos `BuildAdd/Update/Remove`.
- `Tier`: 1 Wood, 2 Twig, 3 Stone, 4 Metal. El número no es el orden: `TIER_ORDER = [Twig, Wood, Stone, Metal]`. Colocables y del mundo viajan con `Tier.Wood` y no se mejoran.
- `PieceState` (bits): 1 Open, 2 HasLock, 4 Locked, 8 On.
- `UseAction`: 1 Toggle (puerta; fogata, horno, farol y reciclador), 2 Open (contenedor), 3 Authorize, 4 ClearAuthorized, 5 SetCode, 6 EnterCode, 7 Lock, 8 Unlock, 9 PickUp, 10 AddLock.
- `ClaimState`: 0 None, 1 Own (autorizado), 2 Foreign. `Side` (lados de `Transfer`): 0 Own, 1 Container.
- `ActionKind` suma los ids de los mensajes nuevos de cliente. `ActionCode`: 14 NotAuthorized, 15 NeedsWorkbench, 16 NotLearned, 17 WrongCode, 18 QueueFull, 19 Unstable, 20 Locked, 21 NotEmpty. `ImpactKind` suma `6 Explosion`.

## 11. Mensajes nuevos
Topes en `messages.ts`: `MAX_CONTAINER_SLOTS` 48, `MAX_CRAFT_JOBS` 8, `MAX_CRAFT_COUNT` 20, `MAX_BEDS` 8 (en Blood: 3, `blood/CONTRATOS.md`), `CODE_LENGTH` 4. `ANY_SLOT` y `FREE_SOCKET` son el 255 de `Transfer.to` y de `Build.socket`. `Use.code` va vacío si la acción no lo pide; que sean cifras lo mira el servidor.
El cliente no muestra un `Container` que no pidió con `Use`/`Open`, ni lo que llega entre que manda `CloseContainer` y recibe su `ActionResult`.

Cliente → servidor (ritmo por segundo, ráfaga)
| id | nombre | campos | ritmo |
|---|---|---|---|
| 14 | Craft | item u8, count u8 (1–20) | 5 (10) |
| 15 | CancelCraft | index u8 | 5 (10) |
| 16 | Upgrade | pieceId u32, tier u8 | 6 (10) |
| 17 | Repair | pieceId u32 | 4 (4) |
| 18 | Demolish | pieceId u32 | 4 (4) |
| 19 | Use | pieceId u32, action u8, code str≤4 | 5 (8) |
| 20 | CloseContainer | – | 5 (5) |
| 21 | Transfer | fromSide u8, from u8, toSide u8, to u8 (255 = donde entre), count u16. Lado 0 = lo mío, 1 = el contenedor abierto | 20 (30) |
| 22 | Learn | item u8 | 2 (4) |
| 23 | DropItem | slot u8, count u16 | 5 (10) |
| 24 | RespawnAt | pieceId u32 | 2 (2) |

`Build` con `socket = 255`: apoyado sobre la superficie en `pos` con `yaw`; `targetId` = pieza de abajo o 0 = terreno. Es la forma de poner colocables; el servidor exige línea de vista libre desde los ojos del jugador hasta `placement.transform` (`Obstructed`, sin cobrar ni crear nada; después de `validatePlacement`, antes de `NotAuthorized` y `NoResources`).

Servidor → cliente
| id | nombre | campos |
|---|---|---|
| 85 | Container | pieceId u32, piece u8, on bool, slots lista de {item, count, extra} (≤ 48) |
| 86 | ContainerClosed | – (se alejó, se rompió o lo cerró) |
| 87 | CraftQueue | jobs lista (≤ 8) {item u8, count u8, leftMs u32, totalMs u32}; los tiempos son de la unidad en curso y solo corre la primera |
| 88 | Blueprints | items lista de u8 aprendidos (sin los de fábrica) |
| 89 | Claim | state u8, upkeepSec u32 (lo que dura el mantenimiento; 0 si no es propio) |
| 90 | Beds | beds lista (≤ 8; en Blood ≤ 3) {pieceId u32, pos, readyInMs u32} |

**`Use`:** a 3 m como mucho (`TooFar`), medidos a lo más cercano de la pieza, y viendo su centro o su parte de arriba sin otra pieza en el medio (`Obstructed`); una acción que la pieza no tiene es `Invalid`. `Toggle` de fogata, horno o reciclador sin nada que quemar o reciclar, `NoResources`. `PickUp`: `NotAuthorized` si no es de quien la puso (los autorizados llegan con el armario), `NotEmpty`, `NoSpace`. La novena `SleepingBag`, `NoSpace` (en Blood, la cuarta).
**`Transfer`** sin un contenedor abierto y **`CloseContainer`** sin nada que cerrar, `Invalid`. `Container`, `CraftQueue`, `Blueprints` y `Beds` salen al final del paso, después del `ActionResult`, y una sola vez aunque haya varios cambios. `CraftQueue` va al encolar, al cancelar y cada vez que sale algo: entre medio, el cliente descuenta solo.
**`DropItem`** deja una bolsa a los pies; si a 1,5 m ya hay una suya (mismo nombre), se suma a esa y vuelve a durar 20 minutos. Lo mismo lo fabricado que no entra. Tope de 30 bolsas dejadas tirando por jugador (al pasarlo se borra la más vieja); las de muerte y las de cajas rotas no cuentan ni se tocan. Lo que se rompe o cae con cosas adentro deja una bolsa sin nombre.

`Welcome` va seguido de `Inventory`, `Blueprints`, `CraftQueue`, `Beds` y `Claim`. `Claim` se revisa una vez por segundo (y al cambiar zona, autorización o mantenimiento del armario) y se manda solo al entrar, al cambiar el estado o si `upkeepSec` se corrió más de 60 s respecto de lo que el cliente ya descuenta solo. `Beds` también al morir y al cambiar, con el `readyInMs` real de cada bolsa. `Container` va al abrir y ante cada cambio, a todos los que lo tengan abierto (varios a la vez se puede). El servidor cierra a más de 3,5 m. Nunca viajan códigos ni quién está autorizado.

## 12. Objetos (`ITEMS`: categoría, pila)
Herramientas y armas 1; Hammer es `tool`; Shell 64, Ammo762 128; Syringe 2, Medkit 1; Scrap, Metal, SulfurPowder, Charcoal, Gunpowder 1000; colocables (categoría nueva `placeable`) 1, salvo Lantern 5, HomemadeBomb 5, ExplosiveCharge 5, CodeLock 5 (`lock`).
`PLACES: Partial<Record<ItemId, PieceKind>>`: cada colocable, su pieza. Se pone con el objeto en la mano y cuesta ese objeto.

**Juntar por golpe** (madera / mineral / planta): Rock 8/8/5, StoneHatchet 20/4/5, StonePickaxe 4/18/5, MetalHatchet 34/5/8, MetalPickaxe 5/32/8, Machete 8/0/10. El resto nada.

**Armas** (daño al torso, ms entre usos; en Blood se rebalancearon daño, falloff y balística: ver tabla completa en `blood/CONTRATOS.md`, «Combate, balística y zonas»)
Torch 10/900, Rock 15/900, StoneHatchet 24/800, StonePickaxe 24/900, MetalHatchet 30/800, MetalPickaxe 28/900, Spear 32/1000 alcance 2,8, Machete 38/700. Bow: Arrow, 46, 1 tiro, recarga 1000, 55 m/s. Crossbow: Arrow, 60, 1 tiro, recarga 2600, 80 m/s. PipePistol: Shell, 12 perdigones de 8, 1 tiro, recarga 2000, 220 m/s. Shotgun: Shell, 12 de 9, 2 tiros, recarga 2800, 700, 260 m/s. Pistol9mm: Ammo9mm, 25, 12 tiros, 150, 260 m/s. Smg: Ammo9mm, 21, 24 tiros, 110 automática, 245 m/s. AssaultRifle: Ammo762, 34, 30 tiros, 135 automática, 375 m/s. BoltRifle: Ammo762, 80, 5 tiros, 1500, 450 m/s.
`RangedDef` suma `pellets` (1 en las demás) y `automatic`. Un `Fire` = un `shotId` = todos los perdigones: el desvío del perdigón `i` sale de `(shotId, i)` igual en los dos lados. Proyectiles vivos por jugador: 48 como mucho; si sale otro, se borran los más viejos. Solo la Smg es automática: el cliente manda un `Fire` por tiro mientras se mantiene apretado.

**Curar:** Bandage 20 en 2 s; Syringe 40 en 1 s; Medkit 100 en 4 s.

## 13. Fabricación
Cola de 8. Se paga al encolar; cancelar devuelve lo no fabricado. La mesa (nivel ≥ el pedido, a menos de 4 m, sin pared en el medio) se exige al encolar. Lo terminado va al inventario; si no entra, a una bolsa a los pies. Al morir se cancela y lo devuelto va a la bolsa; al desconectarse, al inventario (si no entra, bolsa).
Aprender: parado junto a una mesa de nivel ≥ el del objeto, pagando chatarra. Se guarda por jugador y no se pierde al morir.

`RECIPES` (item: rinde · costo · segundos · nivel de mesa · chatarra para aprender, 0 = de fábrica; en Blood se equilibraron costos, rindes y tiempos — ver detalle completo en `blood/CONTRATOS.md`, «Equilibrio de recursos, primera persona e ítems en mano»)
```
BuildingPlan 1 · 15 Wood · 2 · 0 · 0            Hammer 1 · 40 Wood · 4 · 0 · 0
StoneHatchet 1 · 60 Wood 40 Stone · 8 · 0 · 0    StonePickaxe 1 · 60 Wood 40 Stone · 8 · 0 · 0
Torch 1 · 20 Wood 2 Cloth · 3 · 0 · 0            Spear 1 · 120 Wood · 8 · 0 · 0
Bow 1 · 120 Wood 20 Cloth · 10 · 0 · 0           Arrow 4 · 20 Wood 10 Stone · 3 · 0 · 0
Bandage 1 · 4 Cloth · 3 · 0 · 0                  Campfire 1 · 60 Wood · 4 · 0 · 0
SmallBox 1 · 80 Wood · 4 · 0 · 0                 SleepingBag 1 · 20 Cloth · 6 · 0 · 0
ToolCupboard 1 · 250 Wood · 8 · 0 · 0            Furnace 1 · 120 Stone 60 Wood · 10 · 0 · 0
Workbench1 1 · 200 Wood 40 Scrap · 15 · 0 · 0    Metal y SulfurPowder: no se fabrican, salen del horno
CodeLock 1 · 40 Metal · 8 · 1 · 15               Lantern 1 · 30 Metal · 6 · 1 · 0
LargeBox 1 · 160 Wood 35 Metal · 6 · 1 · 15      MetalHatchet 1 · 70 Wood 50 Metal · 10 · 1 · 30
MetalPickaxe 1 · 70 Wood 65 Metal · 10 · 1 · 30  Machete 1 · 60 Metal · 10 · 1 · 25
Gunpowder 10 · 15 Charcoal 15 SulfurPowder · 3 · 1 · 0  PipePistol 1 · 45 Metal 30 Wood · 12 · 1 · 25
Shell 4 · 10 Metal 8 Gunpowder · 3 · 1 · 0       Crossbow 1 · 140 Wood 50 Metal 15 Cloth · 12 · 1 · 40
Syringe 1 · 12 Cloth 10 Metal 10 Scrap · 6 · 1 · 45
Workbench2 1 · 280 Wood 140 Metal 140 Scrap · 25 · 1 · 0
Pistol9mm 1 · 120 Metal 25 Scrap · 20 · 2 · 75   Ammo9mm 6 · 12 Metal 6 Gunpowder · 3 · 1 · 30
Shotgun 1 · 110 Metal 70 Wood 25 Scrap · 20 · 2 · 75  HomemadeBomb 1 · 45 Gunpowder 30 Metal 10 Cloth · 12 · 2 · 75
Medkit 1 · 15 Cloth 2 Syringe 20 Scrap · 10 · 2 · 60  Ammo762 6 · 18 Metal 10 Gunpowder · 4 · 2 · 60
Workbench3 1 · 350 Metal 350 Scrap · 30 · 2 · 0
Smg 1 · 200 Metal 60 Scrap · 25 · 3 · 150        BoltRifle 1 · 240 Metal 80 Wood 75 Scrap · 25 · 3 · 175
ExplosiveCharge 1 · 140 Gunpowder 70 Metal 50 Scrap · 25 · 3 · 200
```
**Hornos** (`stepOven(piece, slots, on, elapsedMs)` puro, llamado una vez por segundo): Campfire 4 casillas, Furnace 6. Encendido gasta 1 Wood cada 2 s y da 0,7 Charcoal de promedio (determinista). Furnace: cada 2 s, 1 MetalOre → 1 Metal y 1 Sulfur → 1 SulfurPowder por cada pila distinta. Campfire solo quema (calor y luz). Sin madera o sin lugar para la salida, se apaga; la tanda que no entra no gasta nada.
**Contenedores:** SmallBox 12, LargeBox 30, ToolCupboard 24, Campfire 4, Furnace 6, Recycler 12 (0–5 entrada, 6–11 salida), ScrapCrate 6. El inventario propio sigue en 30.
**Reciclador:** encendido, cada 5 s toma 1 unidad de la primera entrada con receta y devuelve la mitad del costo más chatarra: 3 si es de nivel 1, 8 de nivel 2, 20 de nivel 3, 0 de nivel 0. Las dos cosas se dividen por lo que rinde la receta, hacia abajo (una Ammo9mm no da chatarra). Las balas cargadas de un arma también salen. No recicla recursos. Sin lugar en la salida, o sin nada para reciclar, se apaga.
**De dónde sale la chatarra en esta etapa:** en cada sitio de `sitesOf` el servidor pone 3 `ScrapCrate` (20–40 Scrap y a veces Cloth o Metal; se vuelve a llenar a los 10 minutos de vaciarse, sin nadie a 20 m) y en MeatPlant, Quarry y RadarBase, un `Recycler`. La etapa 3 los reemplaza por monumentos.
**Edificios de los sitios (solo en Blood, `blood/sites`):** cada sitio puede tener modelo (`assets/models/sites/<sitio>.glb`: trozos `cNN_LOD0` y `cNN_LOD1`, origen en el centro, `y = 0` en el suelo, frente a `-Z`) y datos (`blood/sites/<sitio>.blood`: `_BOXES`, `_LAMPS`, `_SPOTS`). El frente mira a donde el primer camino de `globals.roads` cruza el radio del sitio, redondeado a 64 rumbos de tabla. Sus cajas chocan como las piezas, con `id` `0xffffffff`: no se rompen, no se les apoya nada y construir encima da `Obstructed`. Si hay `_SPOTS`, las tres cajas van ahí; en una partida vieja se mudan con lo que guardan. Las texturas se ponen por el nombre del material (`assets/models/sites/textures`, 1 unidad de UV = 2 m).
El lugar sale de la semilla (en seco, a nivel, sin árboles, rocas ni construcciones encima) y se guardan como cualquier pieza, con `owner` 0: no se rompen ni se levantan. Fogata, horno y reciclador cuentan sus segundos desde que se prenden, con la hora del mundo; eso se guarda, así que un reinicio no regala ni quita un ciclo.

## 14. Construcción
Se construye con BuildingPlan en la mano, siempre en Twig (la puerta, en Wood). El martillo mejora, repara y demuele. Mejorar va a cualquier nivel superior pagando el costo entero del nuevo.
Costo base por nivel en Blood (en TypeScript congelado: 20 / 120 / 180 / 120 y puerta 60 / 80): Twig 15 Wood · Wood 80 Wood · Stone 120 Stone · Metal 80 Metal. Vida: 10 / 250 / 500 / 1000. Factor de costo: Foundation 1, FoundationTri 0,5, Wall 1, HalfWall 0,5, DoorFrame 0,8, WindowFrame 0,8, Floor 0,5, FloorTri 0,25, Roof 1, Stairs 1 (redondeo hacia arriba). Puerta: Wood 50 Wood / 200 de vida, Metal 60 Metal / 800; no tiene otros niveles.
Vida de colocables: SmallBox 150, LargeBox 300, SleepingBag 100, ToolCupboard 200, Campfire 100, Furnace 300, mesas 400, Lantern 50, explosivos 100. Las del mundo no se rompen.
**Reparar** cuesta la mitad del costo del nivel por la proporción de vida que falta, no antes de 30 s del último daño. **Demoler** (martillo): solo autorizados y durante 10 minutos desde que se puso; no devuelve nada. **Levantar** (`PickUp`): colocables vacíos, autorizados o dueño; vuelve al inventario.

**Medidas** (`pos` = origen del modelo, como en la etapa 1). Pared 3 × 3 × 0,2. HalfWall alto 1,5. DoorFrame: hueco de 1,1 × 2,2 centrado. WindowFrame: hueco 1,2 × 1,1 con antepecho a 1,1. Floor 3 × 3, espesor 0,2, cara de arriba en `y = 0`. Tri = triángulo equilátero de lado 3; `pos` en el centro del lado 0 (el de adelante, `-z` local) y el cuerpo hacia `+z`. FoundationTri, piso a 0,3 y pilotes a 1,5, igual que el cuadrado. Roof: 3 × 3 en planta, sube 1,5 de `+z` a `-z`. Stairs: 3 × 3 en planta, sube 3 en U o recta, con baranda; hueco libre arriba. Door 1,1 × 2,2 × 0,08, bisagra en `-x`; abierta gira 90° hacia `+z`. `pos` de la puerta es la base de la bisagra.
Colocables, ancho × alto × fondo, con `pos` en el centro de la base: SmallBox 0,9 × 0,5 × 0,5; LargeBox 1,7 × 0,8 × 0,8; SleepingBag 0,8 × 0,15 × 2; ToolCupboard 1 × 2 × 0,5; Campfire 0,9 × 0,35 × 0,9; Furnace 1,1 × 1,5 × 1,1; mesas 2 × 1 × 0,9; Lantern 0,2 × 0,35 × 0,2; HomemadeBomb 0,3 × 0,2 × 0,2; ExplosiveCharge 0,35 × 0,25 × 0,15; Recycler 1,6 × 1,6 × 1; ScrapCrate 1 × 0,6 × 0,6. Si el modelo final mide otra cosa, se corrige acá y en `PIECES`.
**Encastres:** los pisos van a la altura del borde de arriba de pared, marco o media pared (sola a 1,5 m o apilada a 3 m; en el TypeScript congelado solo sobre dos medias paredes); piso con piso por los lados; techo sobre borde de arriba de pared o media pared; escalera sobre cimiento o piso; puerta solo en DoorFrame; paredes, medias y marcos en borde de cimiento o piso, o sobre otra vertical. Triángulos y cuadrados comparten lados de 3 m. Sockets 0–3 = lados (0–2 en los triángulos), 4 = arriba; los nuevos se suman después. En lo vertical, 4 es lo que sigue para arriba y los pisos y el techo hacia atrás (`+z`), 5 los mismos hacia adelante, y 6 la puerta en su marco. En cimiento y piso cuadrados, 4 a 7 son la escalera subiendo hacia el lado 0 a 3. El techo apoya el borde bajo y sube alejándose; va también sobre una media pared sola, igual que los pisos.
**Superficie libre** (`socket` 255): un colocable va parado en el terreno (desnivel de hasta 0,5 m, en seco) o en una cara plana de `targetId`, con las cuatro esquinas apoyadas; la altura la pone la superficie. No va sobre puertas ni explosivos. Un explosivo va pegado a cualquier cara de cualquier pieza, con `pos` en esa cara, y nunca da `Occupied`.
**Choque:** `forEachPieceCollider(pieza, cb)` da todas las formas de una pieza (el marco, tres cajas; la ventana, cuatro; escalera, 8 escalones de 0,375 m; techo, 8 de 0,1875 m; la baranda no choca). `sim` suma el choque `prism` (triángulo equilátero con altura) para cuerpo, rayo y proyectil. Puerta abierta: caja girada. Farol y bolsa de dormir no frenan el cuerpo, sí el rayo.

**Estabilidad**, entera de 0 a 100. Cimiento 100. Cada pieza toma el mejor apoyo: `floor(apoyo × k / 100)`; k 90 para lo vertical, la puerta y la escalera; 80 para piso o techo sobre vertical (y para el piso que toca el costado de una pared vertical a su altura); 60 de piso a piso. Con menos de 20 no se puede poner (`Unstable`) y lo que baja de 20 cae. No se guarda ni viaja: se deduce de los encastres. Un colocable vive mientras viva la pieza en la que se apoya.

**Armario de herramientas:** reclama 25 m a la redonda (distancia en 3D a `pos`). Quien lo pone queda autorizado (`Authorize` suma hasta 32, después `NoSpace`; `ClearAuthorized` exige estar autorizado y deja solo a quien lo usa). En zona reclamada, solo los autorizados construyen, mejoran, reparan, demuelen o levantan: `NotAuthorized` (fuera de zona: cualquiera mejora y repara, solo quien puso la pieza demuele o levanta). Dos armarios no se pueden poner a menos de 50 m salvo que quien lo pone esté autorizado en el otro. Contenedor de 24; cada hora de mundo desde que se puso gasta el 10 % diario del costo de todo lo que cubre (cada pieza la paga el armario más cercano que la cubra, de quien sea; ÷ 24, acumulando fracciones). Al cambiar el contenido de un armario con materiales impagos (`unpaid`), se cobra en el momento la hora de los que estaban en `unpaid` y ahora alcanzan (al menos 1 unidad, sin volver a cobrar lo ya pago ni mover `upkeepAt`), salen de `unpaid` y frenan el desgaste en el barrido siguiente. **Desgaste:** lo no cubierto o sin materiales pierde toda su vida en 1 h (Twig), 12 h (Wood), 24 h (Stone), 48 h (Metal); colocables como Wood; no se desgastan piezas del mundo ni explosivos. `server.json`: `upkeep: true`. Con `upkeep: false` no se guardan ni escriben relojes (`decayAt` y `upkeepAt` se quitan al cargar); al volver a encenderlo, arrancan desde ese momento (el armario cobra una hora después) sin cobrar el tiempo apagado. Con `upkeep: true` continuo, los relojes se conservan al reiniciar.

**Puertas y cerraduras.** Sin cerradura, abre cualquiera. `AddLock` gasta un CodeLock (de cualquier casilla; solo autorizados o dueño) y queda sin trabar; `SetCode` pide 4 dígitos, traba y recuerda a quien lo puso (el primero quien pueda poner la cerradura; después solo un recordado, olvidando a los demás); `EnterCode` correcto recuerda al que lo escribió (hasta cambiar el código). Código que no sean 4 dígitos: `Invalid` sin castigo. Mal código: 5 de daño (si mata, `killerId` 0 y objeto `CodeLock`) y, a los 5 errores en un minuto, 60 s de `TooFast` por persona y pieza en memoria (reconectarse no lo borra). Trabada solo abren, traban, destraban, autorizan o levantan los recordados: `Locked` (al trabar se cierra a quien tenía abierta la caja y no está recordado). Levantar una caja/armario con cerradura devuelve ambos o `NoSpace`. También se pone en cajas y armarios. Solo se pide código a ≤ 3 m y con línea de vista.

**Romper.** Multiplicador del daño del arma por nivel: golpe — Twig 1, Wood 0,3, Stone 0,05, Metal 0,02; bala o flecha — 1, 0,1, 0,03, 0,02. La puerta y los colocables valen como su nivel (colocable = Wood). Explosivos (se ponen con el objeto en la mano sobre una cara, también pared: `socket = 255`, exigiendo línea de vista libre desde los ojos del jugador hasta la cara — también rechaza la cara interior de una pared o puerta de 0,08 m con `Obstructed`; explotan a los 6 s la casera y 10 s la carga, con mecha en hora del mundo guardada): HomemadeBomb 220 a la pieza tocada, 80 a 3 m; ExplosiveCharge 550 y 200 a 4 m, igual para todo nivel; a jugadores 100 en el centro y baja con la distancia si hay línea de vista (`pvp: false` daña solo al dueño; si el dueño no está conectado, `killerId` 0 y nombre vacío). Si cae lo que los sostiene o los rompe otra explosión, explotan en cadena; si los rompen a golpes o tiros, desaparecen sin explotar. No se levantan. En zona ajena sí se pueden poner.

**Bolsa de dormir:** 8 por jugador en TypeScript (en Blood: 3 por jugador y por servidor, elegibles también desde el mapa al morir: `blood/CONTRATOS.md`), solo del que la puso, espera de 120 s después de cada uso (persistida). `RespawnAt` muerto (`Invalid` si está vivo, `NotAuthorized` si es ajena, `TooFast` si está en espera, `Obstructed` si no hay espacio para el cuerpo parado encima); sin elegir, la costa de siempre.

## 15. Equipo inicial
`kit: "normal"`, el de siempre: Rock, Torch y 1 Bandage. El de la etapa 1 queda como `kit: "prueba"` en `server.json` (`--kit prueba`, `AMON_KIT=prueba`), más 1000 Wood, 1000 Stone, 1000 Metal, 500 Scrap, 200 Cloth, Hammer, mesa 1 y armario: lo usan `tools/e2e`, `tools/bots` y los tests. El programa nunca lo pide.

## 16. Guardado (migración 2)
`pieces` suma `state`, `placed_at`, `items` (JSON como el inventario) y `extra` (JSON: código, recordados, autorizados, hora de disponibilidad, fracción de gasto). `players` suma `blueprints`. Una partida de la etapa 1 abre y conserva todo: sus piezas ya son Wood, y se le suman las cajas y recicladores de los sitios. `items` va vacío en lo que no guarda nada. Hoy `extra` tiene `litAt` y `ranMs` (máquina encendida), `refillAt` (caja vacía) y `spot` (qué lugar de qué sitio ocupa: así no se duplican). Si cambia `WORLDGEN_VERSION`, las piezas del mundo se vuelven a poner. Lo pagado y no fabricado se guarda como si se cancelara la cola.

# AMON · Contratos técnicos de la etapa 1

`DISENO.md` manda. Este documento fija nombres, unidades, mensajes y límites entre módulos para que varias personas construyan a la vez. Si un PR cambia un contrato, lo cambia acá en el mismo PR.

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
`GAME_NAME='AMON'`, `GAME_VERSION`, `DEFAULT_PORT=28900`, `PROTOCOL_VERSION=1`, `WORLDGEN_VERSION=1`, `SECTOR_SIZE=64`, `WORLD_SIZES=[2048,4096,8192]`, `DEFAULT_WORLD_SIZE=4096`, `TICK_HZ=30`, `SNAPSHOT_HZ=20`, `INPUT_HZ=30`, `INTERP_DELAY_MS=100`, `REWIND_MAX_MS=200`, `RADIUS_SIM=160`, `RADIUS_ENTITIES=256`, `RADIUS_BUILDINGS=384`, `MAX_MESSAGE_BYTES=4096` (de cliente a servidor).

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
- `globals.rivers` y `globals.roads` son tramos de 8 números (`x0 z0 altura0 semiancho0 x1 z1 altura1 semiancho1`); en los ríos la altura es la del agua y siempre baja. Sirven para dibujar agua y calzada.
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
| 8 | Build | piece u8, targetId u32 (0 = libre), socket u8, pos, yaw |
| 9 | Interact | entityId u32 |
| 10 | Chat | text str≤200 |
| 11 | Respawn | – |
| 12 | Ping | clientTime f64 |
| 13 | UseItem | slot u8 |

Botones: 1 adelante, 2 atrás, 4 izquierda, 8 derecha, 16 saltar, 32 correr, 64 agacharse, 128 apuntar.

### Servidor → cliente
| id | nombre | campos |
|---|---|---|
| 64 | Welcome | protocol u16, worldgen u16, playerId u32, seed u32, size u16, time u32, dayTime f32 (0–1, 0,5 = mediodía), dayLengthSec u32, serverName str≤64, pos, yaw |
| 65 | Reject | code u8 (versión, clave, lleno, nombre, expulsado, otro), detail str≤200 |
| 66 | Snapshot | time u32, ackSeq u32, self {pos, vel, flags u8, hp u8, hunger u8, thirst u8}, players[] {id u32, x y z en i32 cm, yaw u16, pitch i16, flags u8, item u8} |
| 67 | EntityEnter | id u32, kind u8 (jugador, bolsa, proyectil), name str≤24, pos, vel pos, item u8 |
| 68 | EntityLeave | id u32 |
| 69 | BuildAdd | list {id u32, piece u8, tier u8, pos, yaw, hp u16, owner u32} |
| 70 | BuildUpdate | id u32, hp u16, tier u8 |
| 71 | BuildRemove | id u32 |
| 72 | ResourceState | list {resourceId u32, hp u8 (0 = agotado, 255 = entero)} |
| 73 | Inventory | slots {item u8, count u16, extra u16}[30], selected u8 |
| 74 | ShotFx | shooterId u32, item u8, origin pos, dir pos |
| 75 | ImpactFx | kind u8 (tierra, madera, piedra, metal, carne), pos |
| 76 | HitConfirm | zone u8, damage u8, killed bool |
| 77 | Hurt | damage u8, fromYaw f32 |
| 78 | Death | killerId u32, killerName str≤24, item u8, distance f32 |
| 79 | KillFeed | killer str≤24, victim str≤24, item u8 |
| 80 | ChatMsg | from str≤24, text str≤200, kind u8 (jugador, sistema) |
| 81 | ActionResult | action u8 (id del mensaje de cliente que contesta), code u8 (ok, sin recursos, no encastra, ocupado, pendiente, lejos, sin munición, muy rápido, agua, sin lugar, inválido, muerto, 12 choca con árbol o roca, 13 jugador en el medio) |
| 82 | Pong | clientTime f64, time u32 |
| 83 | Gathered | item u8, count u16 |
| 84 | DayTime | dayTime f32 |

`flags`: 1 en piso, 2 agachado, 4 corriendo, 8 apuntando, 16 muerto, 32 en agua.
Los proyectiles viajan por `EntityEnter`/`EntityLeave`; el cliente los simula con la misma función compartida.

### Reglas del servidor
- **Conexión:** WebSocket binario en cualquier ruta del puerto (el cliente usa `/ws`). El primer mensaje es `Hello`, antes de 10 s. Un `Reject` siempre va seguido del cierre, también después de haber entrado (expulsión, otra conexión con el mismo token, mala red, cierre del servidor). Al entrar llegan `Welcome` y enseguida `Inventory`. Si el nombre está en uso, el servidor le suma un número.
- **`Fire.shotId`** arranca en 1 en cada conexión y sube de a 1 por cada `Fire` mandado, también si el servidor lo rechaza. Cualquier otro valor se descarta con `Invalid` y no hace avanzar la cuenta: nadie elige un `shotId` sin desvío.
- **`Fire`:** `origin` a más de 1 m de los ojos que ve el servidor es `TooFar`; con algo en el medio, `Invalid`. La dispersión es la de apuntar si la última `Input` tenía `Aim`. `time` rebobina 200 ms como mucho.
- **`ActionResult`:** toda acción (3 a 11 y 13) recibe exactamente uno, también si salió bien y también si se descartó por ritmo (`TooFast`). `Input` descartada no se contesta: `ackSeq` avanza igual.
- **Orden:** las acciones y entradas de un cliente se resuelven en el orden en que llegaron, dentro del paso siguiente; también los rechazos por ritmo (`TooFast`) o por `shotId` (`Invalid`) salen en su lugar. `Ping` se contesta en el momento.
- **Bolsa:** al morir con inventario no vacío queda en el piso (o en la pieza debajo) o flotando 0,3 m bajo la superficie del agua si es más honda, y dura 20 minutos.
- **Tirador:** también recibe su `ShotFx` y, enseguida, el `EntityEnter` de su proyectil (salvo que haya pegado dentro de lo rebobinado). `ShotFx` e `ImpactFx` van a los que están a menos de 256 m; `KillFeed` va a todos.
- **`Build`** pide el plano de construcción en la mano (si no, `Invalid`). `SelectSlot` solo acepta la barra rápida (`< BELT_SLOTS`). `Interact` con una pieza en el medio es `Obstructed`.
- **Radio:** jugadores, bolsas y proyectiles 256 m; piezas y recursos cambiados 384 m; se sale con 16 m de margen. Una pieza que queda fuera de radio también se avisa con `BuildRemove`: puede volver con `BuildAdd`. Un recurso que volvió a crecer llega con `hp` 255.
- **Reaparecer:** el servidor cambia la posición en el próximo `Snapshot`; los demás reciben `EntityLeave` y, si sigue cerca, `EntityEnter`. Quien se va muerto vuelve a entrar vivo en una costa, con el equipo inicial.
- **Sin entradas** por 0,5 s el servidor mueve el cuerpo con los botones sueltos (cae y frena).
- **Ritmos** por segundo (ráfaga): `Input` 30 (6), `Fire` 12 (12), `Swing` 5 (5), `Reload` 5 (5), `SelectSlot` 15 (15), `MoveItem` 20 (30), `Build` 6 (10), `Interact` 6 (6), `Chat` 1 (4), `Respawn` 2 (2), `Ping` 5 (10), `UseItem` 5 (5). Más de 200 mensajes por segundo (ráfaga 400) o 10 mensajes rotos cortan la conexión.
- **Contrapresión:** con más de 64 KB sin salir se saltean estados; a los 10 s o a los 2 MB se corta.
- **`GET /info`:** `game, version, protocol, worldgen, name, players, maxPlayers, seed, size, password, pvp` y `step {avgMs, p95Ms, maxMs, skipped}` de los últimos 30 s.

### Servidor como proceso
- Compilado, los datos van en `data/` y el cliente se busca en `client/`, los dos al lado del ejecutable. `AMON_CLIENT` cambia la carpeta del cliente (acepta ruta relativa a la carpeta desde donde se abre, y no lo construye); `--data` o `AMON_DATA`, la de la partida.
- `AMON_CHILD=1`: lo levantó otro programa. `stop` por la entrada guarda y cierra, como siempre; además, si la entrada se corta, hace lo mismo.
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
  | { kind:'box', x,y,z, yaw, hx,hy,hz, id }             // x,y,z = CENTRO; id = pieza construida
createPlayerState(x, y, z): PlayerState                  // x y z = pies; vx vy vz; grounded crouching running inWater
stepPlayer(state, input: { buttons, yaw, pitch }, dt, world): void   // muta el estado
playerFlags(state, aiming, dead): number                 // flags del Snapshot
restorePlayer(state, snapshot.self): void                // vuelve al estado del servidor para reaplicar entradas
eyeHeight(state), playerHeight(state): number

createRay(), createRayHit(), resetHit(hit)
setRayBetween(ray, x0,y0,z0, x1,y1,z1), setRayFromView(ray, x,y,z, yaw, pitch, max)
raycastWorld(world, ray, hit): boolean                   // terreno, cilindros y cajas
raycastPlayer(pose: {x,y,z,crouching}, id, ray, hit): boolean        // hit.zone: cabeza / torso / piernas
createProjectile(x,y,z, vx,vy,vz): ProjectileState
stepProjectile(p, def, dt): void                         // solo el vuelo
sweepProjectile(p, def, dt, world, ray, hit): boolean    // paso + barrido; ray queda con el tramo para raycastPlayer
propCollider(kind, scale): { radius, height } | null     // null = no choca (arbusto)
propColliderAt(props, index, resourceId): CylinderCollider | null    // se calcula una vez por sector y se guarda
```
- **Rayos:** `hit` solo se pisa con algo más cercano. Se hace `resetHit`, después el mundo y después cada jugador: queda el primero. `hit.kind` + `hit.id` dicen qué se tocó.
- **Estado = Snapshot:** cada paso redondea posición y velocidad a f32, así que `pos`, `vel` y `flags` alcanzan para retomar sin error. El cliente predice con el mismo yaw f32 que manda.
- `running` e `inWater` (nadando) son salidas del último paso. Con `Aim` no se corre; para atrás tampoco.
- `PROP_SHAPES` son las medidas de choque con `scale` 1, a la medida de `assets/models`.

Jugador: radio 0,35, alto 1,8 (1,2 agachado), ojos a 1,65 (1,05), escalón 0,45 (solo desde el piso). Caminar 3,2 m/s, correr 5,8, agachado 1,6, nadar 2. Salto que sube cerca de 1,1 m y dura 0,7 s (gravedad del jugador 18; la de los proyectiles, 9,81). Pendiente máxima caminable 50°: más parado resbala. Se nada con más de 1,25 m de agua.
Una entrada = un paso de 1/30 s. El servidor acepta 30 por segundo más una ráfaga de 6; el resto se descarta. Eso hace imposible ir más rápido.

## 7. game
Se importa de `@amon/shared/game`. Funciones puras: devuelven objetos nuevos.
- **Inventario** (`inventory.ts`): `Inventory` = 30 casillas `{item, count, extra}`, `0–5` barra rápida. `extra` = balas cargadas. `addItem` → `{inventory, added}`; `takeItem`, `takeFromSlot` y `moveItem` → inventario nuevo o `null` si no se puede; `transferAll(from, to)` para la bolsa; `countItem`, `isEmpty`. `MoveItem` mueve, parte, apila o intercambia (esto último solo con la pila entera).
- Objetos de la etapa 1: `None, Rock, StoneHatchet, BuildingPlan, Bow, Pistol9mm, Arrow, Ammo9mm, Bandage, Wood, Stone, MetalOre, Sulfur, Cloth`. Como la fabricación llega en la etapa 2, se entra con un **equipo inicial** de prueba (`createStarterInventory()`): piedra, hacha, plano, arco con 20 flechas, pistola con 36 balas, 2 vendas. Las cargadas (1 y 12) son parte de ese total. No trae madera: la pared se paga juntando.
- **Armas** (`weapons.ts`): `weaponOf(item)`, `rangedOf(item)`; `applySpread(dir, spread, shotId, out)` desvía igual en los dos lados, así que `Fire.dir` y `ShotFx.dir` son la dirección **apuntada**, sin desvío.
- **Daño** (`damage.ts`): `computeDamage(item, zona, distancia)` y `computePieceDamage(item, tier)`. Cabeza ×2, piernas ×0,6.
- **Recursos** (`resources.ts`): la vida son las unidades que quedan; entero = `RESOURCES[kind].total`. `gatherHit(kind, tool, remaining)` → `{item, gained, remaining}`; `resourceHpByte(kind, remaining)` para `ResourceState`. El arbusto da tela pero no tiene choque: ningún rayo lo toca, hay que buscarlo por cercanía.
- **Disparo** (`fireControl.ts`): `createFireState(inventory, slot, now)`, `selectSlot`, `tickFire` (cada tick: termina la recarga), `startReload`, `tryFire` y `trySwing` → `{state, inventory, code}`. Tiempos en ms; `toleranceMs` perdona el vaivén de la red sin subir la cadencia media. El arma que se recarga sola (`autoReload`) y sale vacía empieza a cargarse al elegirla, si hay munición.
- **Piezas** (`building.ts`): `Foundation` (3×3 m) y `Wall` (3 m de ancho, 3 de alto, 0,2 de espesor), nivel `wood`. Costo: cimiento 40 de madera, pared 30. Vida: 250. `payFor(inventory, piece)` descuenta o da `null`. `pos` es el **origen del modelo**: en el cimiento, el centro de la base del marco (el piso queda 0,3 m más arriba y los pilotes bajan 1,5 m); en la pared, el centro de la base. `placedCollider(pieza)` da su caja.
- **Encastre:** el cimiento va libre sobre el terreno (desnivel máximo 1,2 m entre esquinas, medios de los lados y centro; fuera del agua; el marco apoya en el punto más alto) o pegado a otro cimiento, a su misma altura (sockets 0–3 = lados). Socket 0 = adelante (`-z` local), 1 = izquierda, 2 = atrás, 3 = derecha. La pared **solo** va en un borde de cimiento (0–3) o arriba de otra pared (socket 4). `nearestSocket(piece, target, point)` elige el socket al apuntar.
- `validatePlacement(req, ctx)` devuelve `{ok:true, transform}` o `{ok:false, code, transform | null}` (el lugar, para la vista previa en rojo) y la usan igual la vista previa y el servidor. Gana el primer motivo: `Invalid`, `NoSnap` (sin apoyo), `TooFar`, `Water`, `Slope`, `Occupied`, `Obstructed` (árbol o roca), `PlayerInWay`, `NoResources`.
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
- `/?volar=1&semilla=…&mapa=4096|8192` vuela sin servidor; `&correr=<metros>` corre solo a 5,8 m/s; `&calidad=`, `&hora=`, `&fov=` y `&limpio=1` ajustan. `bun run medir` lo mide y saca capturas (`--capturas <carpeta>`).

`window.__amon` expone (siempre) `stats()`, `net()` (bytes `received` y `sent`, `rtt`, `online`, entradas sin confirmar, última corrección en metros), `marks` (`enter`, `world`, `sector`, `playable`, en ms de `performance.now()`) y `player()`; lo usan las pruebas y las mediciones. Antes de entrar a una partida devuelven `null`.

Con `?prueba=1` no se pide el mouse y se suma `window.__amon.test`:
- `look(yaw, pitch)`, `press(botones, ms)` (promesa que termina al soltar), `use()` (un clic), `select(slot)`, `reload()`, `interact()`, `piece(pieza)`, `move(de, a, cantidad)`, `chat(texto)`, `respawn()`.
- `props(radio)`: árboles y rocas en pie alrededor, con su `resourceId`.
- `state()`: `screen`, `id`, `hp`, `dead`, `inventory`, `selected`, `players` (los que se dibujan, con posición), `pieces`, `bags`, `resources` cambiados, `build` (pieza, código y lugar de la vista previa), `lastDeath`, `chat`, `feed`, `retry`.

`client/src/render/entities/api.ts` (`GameEntities`) es lo que el juego le pide a la capa de entidades; tampoco tiene tipos de Three.js.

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

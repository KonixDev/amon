# AMON · Contratos técnicos de la etapa 1

`DISENO.md` manda. Este documento fija nombres, unidades, mensajes y límites entre módulos para que varias personas construyan a la vez. Si un PR cambia un contrato, lo cambia acá en el mismo PR.

## 0. Reglas para todos
- Bun siempre (`bun install`, `bun test`, `bun run`). TypeScript `strict`, sin `any` ni `@ts-ignore`. ESM. Textos visibles en español rioplatense y en un solo archivo (`client/src/textos.ts`). Código e identificadores en inglés.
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
desktop/                    Electron
tools/bots/                 jugador simulado y pruebas de punta a punta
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

`time` es siempre ms del servidor desde que arrancó (u32). `pos` = 3×f32. `angle` = f32.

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
| 81 | ActionResult | action u8 (id del mensaje de cliente que contesta), code u8 (ok, sin recursos, no encastra, ocupado, pendiente, lejos, sin munición, muy rápido, agua, sin lugar, inválido, muerto) |
| 82 | Pong | clientTime f64, time u32 |
| 83 | Gathered | item u8, count u16 |
| 84 | DayTime | dayTime f32 |

`flags`: 1 en piso, 2 agachado, 4 corriendo, 8 apuntando, 16 muerto, 32 en agua.
Los proyectiles viajan por `EntityEnter`/`EntityLeave`; el cliente los simula con la misma función compartida.

## 6. sim
```ts
interface CollisionWorld {
  ground(x: number, z: number): number | null            // null = sector sin cargar: el jugador espera, nunca cae
  forEachCollider(minX, minZ, maxX, maxZ, cb: (c: Collider) => void): void
}
type Collider = { kind:'cylinder', x,y,z,radius,height } | { kind:'box', x,y,z, yaw, hx,hy,hz, id }
stepPlayer(state: PlayerState, input: { buttons, yaw, pitch }, dt, world): void   // muta el estado, sin asignar memoria
stepProjectile(p, def, dt): void
raycastWorld(...), raycastPlayer(...): zona cabeza / torso / piernas
```
Jugador: radio 0,35, alto 1,8 (1,2 agachado), ojos a 1,65 (1,05), escalón 0,45. Caminar 3,2 m/s, correr 5,8, agachado 1,6, nadar 2. Salto que sube cerca de 1,1 m. Pendiente máxima caminable 50°.
Una entrada = un paso de 1/30 s. El servidor acepta 30 por segundo más una ráfaga de 6; el resto se descarta. Eso hace imposible ir más rápido.

## 7. game
- Inventario: 30 casillas, `0–5` barra rápida. `extra` = balas cargadas. Todo cambio pasa por funciones puras que conservan cantidades.
- Objetos de la etapa 1: `None, Rock, StoneHatchet, BuildingPlan, Bow, Pistol9mm, Arrow, Ammo9mm, Bandage, Wood, Stone, MetalOre, Sulfur, Cloth`. Como la fabricación llega en la etapa 2, se entra con un **equipo inicial** de prueba: piedra, hacha, plano, arco con 20 flechas, pistola con 36 balas, 2 vendas. No trae madera: la pared se paga juntando.
- Piezas de la etapa 1: `Foundation` (3×3 m) y `Wall` (3 m de ancho, 3 de alto, 0,2 de espesor), nivel `wood`. Costo: cimiento 40 de madera, pared 30. Vida: 250.
- Encastre: el cimiento va libre sobre el terreno (desnivel máximo entre esquinas 1,2 m, fuera del agua) o pegado a otro cimiento (sockets 0–3 = lados). La pared **solo** va en un borde de cimiento (0–3) o arriba de otra pared (socket 4). `validatePlacement(req, ctx)` devuelve `{ok:true, transform}` o `{ok:false, code}` y la usan igual la vista previa y el servidor.
- Distancia máxima: construir 6 m, golpear 2,2 m, juntar bolsa 3 m.

## 8. Frontera del dibujo (`client/src/render/api.ts`)
```ts
interface GameRenderer {
  init(canvas, params: WorldParams, quality: Quality, onProgress): Promise<void>
  setCamera(x, y, z, yaw, pitch, fovDeg): void
  setDayTime(t: number): void
  ground(x, z): number | null                    // sirve a CollisionWorld del cliente
  propsNear(minX, minZ, maxX, maxZ, cb): void
  setResource(resourceId, hp): void              // vale aunque el sector no haya llegado
  entities: EntityLayer                          // jugadores, bolsas, piezas, proyectiles, arma en mano, vista previa
  frame(dtSec: number): void
  stats(): RenderStats                           // cuadros, ms, llamadas, triángulos, sectores listos/pendientes
  dispose(): void
}
```
`window.__amon` expone (siempre) `stats()`, `net()` (bytes recibidos y enviados), `marks` (instantes de «Entrar», «mundo global», «sector propio», «jugable») y `player()`; lo usan las pruebas y las mediciones.

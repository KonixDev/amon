# `amon.ui`

Estado → árbol de elementos. No conoce el puente ni la red: el cliente llena un `UiState`, la interfaz arma el árbol y, cuando la persona toca algo, deja una lista de `UiCommand` que ejecuta el cliente.

## Cómo se usa
```blood
let u = amon.ui.Ui.new(amon.ui.Boot { name, host, served, desktop, secure })   // en amon_init
let s = amon.ui.UiState.new()

// En cada cuadro, y también al final de `amon_key`, `amon_ui_event`, `amon_fetched` y `amon_socket_message`:
u.update(s, now)
for command in u.take_commands() { … }                                         // cambian `s`, mandan mensajes
if u.draw(s, now) { amon.web.Host.dom_apply(u.tree()) }                        // solo si el árbol cambió
```
- `Boot`: `name` y `host` salen de `localStorage` (`NAME_KEY`, `HOST_KEY`); `desktop` y `secure`, de `Host.page_flags()`.
- **No esperar al próximo cuadro después de una tecla o un evento.** Quien aprieta T y escribe rápido pierde las primeras letras si el campo todavía no está. Dibujar de más no cuesta: sin cambios no se cruza a JavaScript, y arma el HUD en 8 µs y el inventario en 30.
- `amon_key`: primero `if u.key(s, code, repeat) { … }`. Si devuelve `true` (la Q con el plano o el martillo abierto, la H, que cambia de manos, y con una caja abierta la F, que toma todo, y la E, que la cierra) el juego no la ve. El resto es del cliente, Escape incluido; con la invitación de recién entrado (`is_waiting`), la pausa u Opciones a la vista, todas son de la interfaz.
- `amon_ui_event(handler, kind, value, x, y)`: tal cual a `u.event(s, handler, kind, value, x, y, now)`.
- `now` es siempre `Host.now()` o el de `amon_frame`: los `until`, `at`, `queue_at` y `beds_at` van en esa hora.

## `UiState`
El de `client/src/game/state.ts`, campo por campo, más lo que las vistas le pedían a `GameSession`:

| Campo | De dónde sale |
|---|---|
| `stash` | contenedor abierto, cola, aprendidos, mesa cercana y bolsas de dormir (`Stash`) |
| `claim` | último mensaje `Claim` y cuándo llegó |
| `piece` | pieza elegida en el plano |
| `yaw` | hacia dónde se mira: gira la brújula |
| `at` | dónde está parado; al morir la interfaz guarda ese lugar para medir a las bolsas |
| `radiation`, `clocks` | último `Radiation`, y los `PieceTimer` de las salas cerradas que están cerca (`client/game/rooms.blood`) |
| `forcing` | la E apretada sobre una caja del mundo (`target.tap` = `.Force`): `key` nueva por intento y cuánto lleva. El latido del final y el corte los pone la interfaz cuando pasa a `.None` |
| `stash.lifting_lid`, `reveal`, `reveal_at` | la tapa sube y el panel no entró; a los cuántos ms aparece cada casilla. El dibujo dura hasta 300 ms más que el último `reveal` |
| `map` | tamaño del mundo, lugares y, con el mapa abierto, las láminas listas (`client/map.blood`) |
| `team`, `chat_team`, `can_invite` | el equipo, si el chat abierto es solo para él y si se está mirando a alguien a quien invitar (`client/game/team.blood`) |

`DeathInfo.own` es `self`. `inventory` tiene siempre 30 casillas. Las `key` de avisos, golpes y renglones no se repiten y van de 1 a 2²⁸. Los vencidos (`until`) los saca el cliente, salvo los del chat.

## `UiCommand`
| Comando | Qué hace el cliente |
|---|---|
| `Enter` | guarda `name` (y `host`, si no es `own`), busca la identidad por `host` o por `OWN_GAME` y se conecta a `socket_url(host, secure)` |
| `SetError` | escribe `UiState.error` |
| `FetchInfo { seq, url }` | `Host.fetch`; la respuesta, a `u.info_arrived(seq, ok, datos)` |
| `AskStatus` | `Host.desktop(id, DESKTOP_STATUS, "")`; a `u.status_arrived(datos)` |
| `StartHost { json }` | `Host.desktop(id, DESKTOP_HOST, json)`; a `u.host_arrived(datos)` (vacío si `ok` = 0) |
| `Leave` | cierra la partida, `DESKTOP_STOP` y, cuando contesta, `Host.reload_page` |
| `Resume` | toma el mouse, salvo con `scripted` |
| `ClosePanel` | cierra el panel y toma el mouse |
| `SendCode`, `AskCode`, `SetPiece`, `Respawn`, `RespawnAt` | como los métodos de `GameSession` con ese nombre |
| `Use { piece_id, action }` | mensaje `Use` sin código (`Stash.use`) |
| `Go { panel, crafting }` | pasa a otra página sin volver al juego; irse del inventario cierra lo abierto |
| `SetOption { id, value }`, `BindKey { which, code }`, `ResetOptions { tab }` | cambia `u.view.options`, lo aplica (`client/options.blood`) y guarda `Options.to_text()` en `OPTIONS_KEY` |
| `ChatTo { team }` | el chat abierto pasa a ser para todos o para el equipo |
| `TeamChat`, `TeamInvite`, `TeamAnswer`, `TeamOrder`, `TeamPlace`, `TeamUnplace` | el mensaje de equipo que corresponde |
| `SaveNotes` | guarda `u.view.notes.to_text()` en `MARKS_KEY` + servidor, semilla y tamaño |
| `TakeAll` | el mensaje de ese nombre; no sale con la caja vacía |
| `Feel { what }` | solo el ruido: agarró, soltó, partió o ahí no va |
| `Move`, `Transfer`, `Drop`, `Craft`, `CancelCraft`, `Learn`, `Upgrade`, `Repair`, `Demolish`, `Chat` | el mensaje de ese nombre. Ya vienen revisados |

Para `__amon.test.transfer`: `plan_transfer(s, pedido)`. También sirven al cliente `target_of`, `UseLabel.action`, `PICK_UP_MS`, `LOCK_MENU_MS`, `action_notice`, `busy_after_hurt`, `upkeep_remaining_sec` y `PLAN_PIECES`.

## Opciones
`options.blood`: un número por ajuste (`Opt`) y un `KeyboardEvent.code` por acción (`Key`, incluida `Key.ADMIN`, `F2` de fábrica), siempre dentro de su rango. Son de la persona y no de la partida: están en `u.view.options`, no en `UiState`. Se abre desde la entrada y desde la pausa (`is_paused`); mientras se ve, `Ui.key` se queda con todas las teclas. Un ajuste nuevo: `Opt`, `OPTION_NAMES`, `range_of`, su texto en `OPTION_LABELS` y dónde se dibuja en `draw_options`; si es gráfico, también `settings_from` y `put_settings` del cliente.

## Lo que responde
`pulses.blood`. En cada `sync` se compara el inventario, la ropa y la caja con lo de la vez anterior: la casilla que sumó lleva una clase por 0,3 s (`got`), la que recibe `land` y la que rechaza `shake`, con `even` y `odd` alternados para que el mismo movimiento arranque de nuevo. No late lo que llega al entrar, al reconectar o al reaparecer, lo que baja, ni lo que vuelve a la casilla de origen en un intercambio. El movimiento es de `style.css`: el árbol cambia una vez al empezar y otra al terminar.

## Mapa
`map.blood`. El tamaño de la ventana (`u.view.page_width` y `page_height`) lo escribe el cliente al cambiar. `Ui.map_window` dice qué se está mirando; el cliente pide con eso las láminas y las deja en `UiState.map`. Las marcas y la última muerte (`MapNotes`) son de la persona: están en `u.view.notes`.

## Las páginas y el aspecto
`pages.blood`: inventario, fabricación, mapa, equipo y (solo para administradores activos) `.Admin` (`admin.blood`) comparten la barra de arriba (`draw_topbar`); pasar de una a otra es `UiCommand.Go`, que ejecuta `Game.go_to`. Fabricar es el mismo panel que el inventario con `UiState.crafting`, así que la caja abierta sigue abierta. La F y la R fabrican solo ahí; en el inventario, la F viste.
- **La ficha de un objeto** sale de las tablas de `amon.game` (`facts_of`); lo escrito, de `ItemText.about`. Un objeto nuevo necesita su ícono, su grabado y su texto: lo controla `pages_tests.blood`.
- **Aspecto** (`web/pagina/style.css`): negro oliva translúcido, renglón fino y esquinas marcadas (`--esquinas`); el dorado es solo para lo elegido y lo principal. Un dato que el juego no tiene no se inventa.
- **Símbolos:** `glyph(d, Glyph.X)`, de la tira `assets/ui/symbols.webp`. **Grabados:** `engraving(d, item)`, para lo grande y las listas; en las casillas va el ícono a color, que se distingue de reojo. Todo se arma con `bun tools/assets/src/interface.ts <carpeta de originales>`.

```sh
AMON_SERVIDOR=/tmp/amon-server bun blood/ui/demo/paginas.ts /tmp/amon-paginas 1366x768     # una partida, todas las páginas, con teclado y mouse
```

## `amon_query`
Lo que pide `web/puente/pruebas.ts`, con los argumentos como lista JSON. Contestan: `stats`, `net`, `marks`, `player`, `map` (qué se mira, cuánto está pintado y lo anotado), `team` (compañeros, invitaciones, señales y lo que cae en pantalla), `state`, `props [radio]`. Órdenes, sin respuesta: `press [botones, ms]`, `click`, `release` y `look`, `select`, `reload`, `interact`, `piece`, `move`, `craft`, `cancelCraft`, `learn`, `open`, `toggle`, `upgrade`, `repair`, `demolish`, `authorize`, `lock`, `unlock`, `transfer`, `place`, `drop`, `chat`, `respawn`, con los argumentos de `docs/CONTRATOS.md` §8.

## Vistas nuevas
Todo pasa por `Dom` (`dom.blood`). Lo que aparece y desaparece al lado de otro elemento de la misma etiqueta lleva `open_key`. Etiquetas y atributos salen de listas cerradas, repetidas en `web/puente/dom.ts`.

```sh
bun blood/ui/demo/armar.ts --servir     # cada vista con un estado inventado: /?vista=hud, y con &actual=1 la de Preact
bun blood/ui/demo/estructura.ts         # las compara con las de Preact elemento por elemento: hoy casi todas son otras
bun blood/ui/demo/pantallas.ts <carpeta>  # las de verdad, con servidor y Chrome: menú, opciones en vivo, carga, HUD, pausa y muerte
bun blood/ui/demo/cajas.ts <carpeta>      # forzar, botín que aparece e inventario que responde, cada uno detenido en su instante
bun blood/ui/demo/capturas.ts           # y con capturas a 1440 y 390 px, en /tmp/amon-c1172/ui/
```

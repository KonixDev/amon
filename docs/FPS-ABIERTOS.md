# FPS abiertos: qué miramos y qué sacamos

Del 27/12/2026 (C-1267). Juegos en primera persona con el código a la vista, buscados para mejorar manos, armas, apuntado y movimiento. Acá quedan los que sirven, qué se tomó de cada uno y qué no se puede usar.

**No se copió código ni recursos**: se tomaron técnicas y proporciones de tiempo, y se escribieron de nuevo en Blood. Los números de AMON salieron de mirarlos en pantalla.

## Los que usan tecnología como la nuestra (navegador, WebGL)

| Proyecto | Licencia | Qué tiene de bueno |
| --- | --- | --- |
| [claude-of-duty](https://github.com/Leonxlnx/claude-of-duty) | MIT | Un resorte aparte para cada cosa del arma; retroceso con dibujo que se aprende; cámara que devuelve una parte |
| [turfwar](https://github.com/madeyexz/turfwar) | MIT | La mano sigue al cargador; sensibilidad por tangente al apuntar; movimiento compartido con el servidor |
| [openstrike](https://github.com/pocket-nexus/openstrike) | MIT | Arma por partes; tiempo de apuntado por arma, más rápido al bajar que al subir |
| [tinystrike](https://github.com/guyz/tinystrike) | ISC | Recarga y cerrojo por fases |
| [zombies-game](https://github.com/bridge-mind/claude-opus-5.5-zombies-game) | MIT | Escopeta: bombeo y cartucho por cartucho |

Son proyectos chicos y nuevos: valen por lo que se lee en el código, no por trayectoria.

## De otros motores

| Proyecto | Licencia | Para qué |
| --- | --- | --- |
| [Simple FPS Weapon](https://github.com/Jeh3no/Godot-simple-FPS-weapon-system) y [Advanced FP Controller](https://github.com/Jeh3no/Godot-Advanced-State-Machine-First-Person-Controller) | MIT | Movimiento por estados: deslizarse, trepar, salto con gracia |
| [Chaff Games](https://github.com/chafmere/Godot4-FPS-Template) | MIT | Dibujo del retroceso hecho a mano, con ruido encima |
| [bevy_fps_controller](https://github.com/qhdwight/bevy_fps_controller) | Apache-2.0 o MIT | Movimiento tipo Source |

## Qué entró en AMON

| Idea | Dónde |
| --- | --- |
| Piezas que se mueven: corredera, cerrojo, cargador, caños, cuerda | `blood/entities/gun_parts.blood` |
| Recarga por planilla: arma, piezas, manos y ruidos, con o sin bala en la recámara | `blood/entities/gunplay.blood` |
| Retroceso del arma con resortes, distinto por arma y más firme apuntando | `Feel` y `Kick`, ahí mismo |
| Retroceso de la puntería: sube en cuadros, sigue un dibujo y devuelve el 55 % al dejar de tirar; agachado patea 15 % menos | `blood/client/game/recoil.blood` |
| Tiempo y aumento de la mira por arma, y sensibilidad por tangente | `Feel.ads` y `Feel.zoom` |
| Un toque de salto vale 120 ms | `Controls.take_buttons` |
| Deslizarse (0,78 s), trepar bordes y saltar hasta 0,13 s después de quedarse sin piso | `blood/sim/player.blood`; cámara y ruidos en `Game.feel_moves`; el cuerpo de los demás, `blood/entities/feats.blood` |

## Qué quedó afuera

- **Solo ideas, nunca código:** Quake III, ioquake3, OpenArena, Xonotic, Veloren (GPL). Los que no traen licencia, ni eso.
- **Modelos:** las manos propias son mejores que las libres que encontramos. La jeringa y la venda de Sketchfab (CC BY: piden nombrar al autor) y el botiquín de Poly Haven (CC0) ya están en el juego (C-1297). Hay que desconfiar de los que copian juegos comerciales con licencia libre puesta encima.

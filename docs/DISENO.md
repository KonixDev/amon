# AMON · Definición del juego y arquitectura

Versión 1 · 25/12/2026 · Caso C-1131. Este documento manda sobre cualquier otro. Si el código tiene que apartarse, se cambia acá en el mismo PR.

## 1. Qué es
Supervivencia multijugador en primera persona, PvE y PvP, con mundo grande y persistente. Se instala en Windows. Cada uno puede levantar su servidor y los demás entran por IP o desde la lista.

**Identidad propia.** Nombre provisorio: AMON (está en un solo lugar del código para poder cambiarlo). Lugar: un archipiélago frío del Atlántico Sur, abandonado de golpe. Frigoríficos, un ramal de tren, un faro, una base de radar. Nada de Rust: ni nombre, ni logo, ni modelos, ni sonidos, ni mapas, ni textos, ni sus nombres de monumentos u objetos propios. La moneda de progreso se llama **chatarra**.

## 2. Qué cambia respecto del primer pedido
| Tema | Antes | Ahora | Por qué |
|---|---|---|---|
| Dónde corre | Navegador, sin instalar | **Programa instalable en Windows**; el navegador queda para desarrollo, pruebas y entrar por la red local | Lo pide el pedido nuevo. Con Electron es el mismo código, no dos juegos |
| Mundo | Una isla | **4 × 4 km por defecto (2, 4 u 8)**, cargado por sectores | «Mundos muy grandes que carguen rápido» |
| Arte | Código o CC0 | CC0 escaneado + modelos CC BY con su autor en los créditos + generado con código + imágenes de Nano Banana 3 | Autorizado en el pedido nuevo |
| Contenido | Un enemigo simple | Animales, bots armados, monumentos, drops, mesa de trabajo, reciclador | Pedido nuevo |

Todo lo demás del primer pedido sigue vigente, también el orden de etapas y los criterios de «está terminado».

## 3. Tecnología
- **TypeScript en todo**, monorepo con workspaces de Bun: `shared/`, `server/`, `client/`, `desktop/`, `tools/`, `assets/`.
- **Cliente:** Three.js con WebGL2, Vite, UI en HTML/CSS sobre el canvas (Preact, sin framework pesado). El dibujo queda detrás de `client/src/render/` para poder pasar a WebGPU después sin tocar el juego.
- **Servidor:** Bun, `Bun.serve` con WebSocket binario, `bun:sqlite` en modo WAL. Compila a un `.exe` único con `bun build --compile --target=bun-windows-x64` (probado desde la Mac: 163 MB).
- **Escritorio:** Electron + electron-builder (NSIS). Se elige Electron y no Tauri porque trae siempre el mismo Chromium: mismo rendimiento y mismos shaders en todas las PC.
- **Desde la etapa 3, Blood (C-1172 y C-1247).** El juego se pasó a Blood, en `blood/`, y **todo lo nuevo va solo ahí**. El TypeScript de `shared/`, `server/` y `client/` queda congelado: es la referencia de las etapas 1 y 2 y de ahí salen los casos de `blood/golden/`. Donde Blood se aparta a propósito (otro mundo, otro protocolo), su caso se reemplaza por uno propio de Blood; no se afloja ninguno por otra razón. `blood-world` **no tiene licencia**: se puede mirar como idea, no copiar código ni imágenes.

## 4. Mundo grande que carga rápido

### Qué hace Minecraft y qué tomamos
| Minecraft | AMON |
|---|---|
| Parte el mundo en chunks de 16×16 y carga solo los cercanos al jugador | **Sectores de 64 × 64 m**, por anillos alrededor del jugador |
| Genera desde una semilla: la misma semilla da el mismo mundo | Igual, y **también genera el cliente** |
| El servidor le manda al cliente los chunks enteros | **Mejora:** mandamos la semilla y solo lo que cambió (árbol talado, pared puesta). Un sector virgen cuesta 0 bytes |
| Generación por etapas, en varios hilos | Fase global chica al arrancar (relieve grueso, ríos, caminos, lugares de monumentos) y detalle por sector en Web Workers |
| Distancia de simulación menor que la de dibujo | Tres radios: simular, informar y dibujar |
| Guarda por regiones de 32×32 chunks, y solo escribe lo que cambió | SQLite indexado por sector, marcando sectores sucios |
| Lo lejano se ve recién al llegar | **Mejora:** relieve lejano de toda la isla en baja resolución desde el primer segundo |

### Reglas
1. **La generación es idéntica en cliente y servidor.** Medido el 25/12/2026: `Math.sin`, `cos`, `exp` y `tanh` dan bits distintos en Bun y en Chromium; `sqrt` da igual. Por eso `shared/worldgen/` usa **solo** `+ - * / Math.sqrt Math.floor Math.abs Math.min Math.max Math.imul` y tablas propias. Prohibido `Math.random` y el resto de `Math`. Un test recorre el código y falla si aparece otra cosa, y otro compara el hash de 64 sectores en Bun y en Chromium. En Blood rige lo mismo en `blood/worldgen/`, y se comparan el nativo, el `.wasm` en Bun y en Chromium.
2. **Anillos de detalle del terreno:** 0–128 m a 1 m por vértice, –384 m a 2 m, –1 km a 4 m, el resto a 16 m. Uniones sin grietas (faldones o costura).
3. **Orden de carga:** de cerca a lejos, primero lo que está delante de la cámara. Lo que ya no hace falta se cancela.
4. **Presupuesto en el hilo principal: 3 ms por cuadro** para subir geometría. Todo lo demás en Workers, con buffers transferibles y reutilizados.
5. **Vegetación y rocas:** instanciadas por sector, 3 niveles de detalle e imagen plana (impostor) a lo lejos.
6. **Servidor:** la altura sale de la misma función, con caché LRU de sectores. Los árboles y piedras se identifican por `(sector, índice)`; solo se guarda el que cambió.
7. **Interés por grilla:** cada jugador recibe entidades a menos de 256 m (construcciones 384 m). Se simula a menos de 160 m de algún jugador; el resto duerme.

### Metas, a medir en la Mac M4 y en la PC con Windows
- De tocar «Entrar» a poder moverse: **menos de 5 s** en un mundo de 4 km, y no más de 1 s extra en uno de 8 km.
- Datos al entrar a un mundo virgen: menos de 200 KB (sin los recursos, que ya están instalados).
- Correr en línea recta 2 km sin tirones de más de 50 ms y sin caer por un sector que no llegó. Si el sector propio falta, el jugador espera; nunca cae.

## 5. Red
- El servidor manda. Simulación a **30 por segundo**, estados a **20 por segundo**, entradas del cliente a 30 por segundo y numeradas.
- `shared/sim/` tiene el movimiento y las colisiones, y lo usan los dos lados. El cliente predice lo propio y corrige; a los demás los interpola 100 ms atrás.
- **Disparos:** el cliente manda origen, dirección y tiempo. El servidor rebobina hasta 200 ms, valida cadencia, munición, recarga, distancia al arma y línea de vista. La flecha y la bala son proyectiles simulados en el servidor (la flecha cae mucho, la bala poco).
- Mensajes binarios con un esquema único en `shared/protocol/`, versión de protocolo en el saludo y mensaje claro si no coincide.
- **Defensas básicas:** velocidad y salto imposibles, distancia de uso, ritmo de mensajes por tipo, tamaño máximo, valores no finitos. El inventario se cambia por intención («mover de A a B»), nunca mandando el resultado. No se envían a un cliente entidades fuera de su radio.
- **Identidad:** nombre + clave aleatoria guardada en la PC, distinta para cada servidor. Sin cuentas por ahora. El servidor guarda solo el hash.

## 6. Servidores
- **Puerto 28900** para todo: juego (WebSocket), datos (`GET /info`: nombre, jugadores, tope, mapa, versión, si pide clave) y el cliente web.
- **Tres formas de tener servidor:** botón «Crear partida» en el juego (levanta el servidor incluido y entra), `amon-server.exe` para dejarlo prendido, o `bun start` desde el código.
- **Partida desde el navegador (C-1413):** quien abre la página arma la partida ahí mismo (2 o 4 km, PvP sí/no), sin instalar nada, y pasa un link `/?sala=…`. El juego del servidor corre en un Worker (`hosting.wasm`) y los amigos se conectan directo a su navegador por WebRTC. Vive mientras esa pestaña esté abierta (la pantalla lo avisa, con `beforeunload`) y queda guardada en IndexedDB de ese navegador (con bajar/abrir copia y borrado confirmado). Hasta 8 jugadores: el que sube los datos es el internet de su casa. Para una partida siempre prendida, mundos de 8 km o más gente sigue estando el servidor.
  - Hace falta un servicio chico que presente a los jugadores (`blood/signal/`); no ve la partida. Corre en Bun (`serve.ts`) o en un Worker de Cloudflare con un Durable Object por sala (`worker.ts`), junto con la página estática en Cloudflare Pages. Si `/signal/info` no contesta, «Crear partida» no aparece.
  - Los jugadores ven la IP de los otros, como en cualquier conexión directa. Sin un repetidor (TURN, que se paga por tráfico) algunas redes de trabajo o de celular no conectan: se avisa y no se insiste.
  - El anfitrión manda sobre su partida y podría hacer trampa: es para jugar entre amigos.
- `server.json`: nombre, puerto, tope de jugadores, semilla, tamaño, clave, PvP sí/no, multiplicador de recursos, duración del día, cantidad de bots, lista de administradores.
- Consola y chat de administrador: `kick`, `ban`, `save`, `say`, `time`, `give`.
- **Lista de servidores:** pestañas *Red local* (búsqueda automática por UDP), *Favoritos*, *Recientes* y *Conectar por IP*; con ping, jugadores, mapa, candado, búsqueda y orden. *Internet* necesita un directorio alojado por nosotros: la pestaña no se muestra hasta la etapa 5.
- Para entrar desde internet hay que abrir el puerto 28900 en el router; la pantalla de «Crear partida» muestra la IP local y lo explica.
- **Seguridad del cliente:** nunca ejecuta ni carga código o páginas del servidor al que entra; solo datos con esquema. En Electron, `contextIsolation` y `sandbox` prendidos y `nodeIntegration` apagado. Los textos de otros jugadores y servidores se muestran como texto, nunca como HTML.

## 7. Jugar

### Personaje
Vida 100, hambre 250, sed 250. Con hambre o sed en 0 se pierde vida; bien comido, con agua y cómodo, se cura solo de a poco. Frío y calor según el bioma, la hora, la altura, estar mojado, el fuego, el techo y la ropa: la nieve de noche mata sin preparación y el árido pide agua. Un recién llegado en templado pasa los primeros 20 minutos sin tocar nada. Se toma agua de los ríos, no del mar. Sangrado por bala, flecha, filo o mordida, que corta la venda. Correr, agacharse, deslizarse, saltar, trepar bordes bajos, nadar. Al morir queda una **bolsa** con todo durante 20 minutos y se reaparece en una costa al azar o en la bolsa de dormir propia.

### Recursos
Madera, piedra, mineral de metal, azufre, tela, cuero, grasa, carne, chatarra. Se juntan golpeando; la herramienta correcta rinde más, y acertar al punto marcado también. Vuelven a aparecer a los 20–40 minutos, nunca cerca de una construcción.

### Fabricación
Cola de fabricación con tiempo. **Mesa de trabajo de nivel 1, 2 y 3**: hay que estar cerca para fabricar lo de cada nivel. Los planos se aprenden gastando chatarra en la mesa. **Horno** para fundir y **fogata** para cocinar y dar calor. **Reciclador** en los monumentos: convierte objetos en materiales y chatarra.

### Lista inicial de objetos (se puede recortar variedad, no categorías)
- **Herramientas:** piedra, antorcha, hacha y pico de piedra, hacha y pico de metal, martillo, plano de construcción.
- **Armas:** lanza, machete, arco, ballesta, pistola casera, pistola 9 mm, escopeta de caño, subfusil, rifle de cerrojo.
- **Munición:** flecha, 9 mm, cartucho, 7,62.
- **Curación y comida:** venda, jeringa, botiquín, latas, carne cruda y cocida, bayas, cantimplora.
- **Ropa:** tela, cuero, chapa; cada una con protección y abrigo, en cuatro lugares (cabeza, torso, piernas y pies), y se ve puesta.
- **Base:** cofre chico y grande, bolsa de dormir, armario de herramientas, cerradura con código, fogata, horno, mesas 1–3, farol.
- **Romper bases:** bomba casera y carga explosiva.

### Construcción
Piezas: cimiento cuadrado y triangular, pared, media pared, marco de puerta, marco de ventana, piso, techo inclinado, escalera, puerta. Encastre con vista previa en verde o rojo y el motivo si no se puede. Niveles: **paja → madera → piedra → metal**, con vida y resistencia propias. **Estabilidad:** cada pieza la hereda del cimiento; lo que queda sin apoyo cae. **Armario de herramientas:** solo los autorizados construyen en 25 m, y consume materiales de mantenimiento; sin ellos la base se deteriora. Puerta con dueño y cerradura con código.

### Enemigos
- **Animales:** ciervo y jabalí (huye / ataca si lo lastiman), lobo en manada de noche, oso. Los animales chicos dan poca carne.
- **Bots humanos («guardias»):** patrullan monumentos, se cubren, disparan con error humano, se llaman entre ellos y sueltan botín. Máquina de estados con caminos sobre grilla.
- **Bots pobladores:** opcionales por configuración, para que un servidor vacío tenga vida: juntan, hacen una choza y pelean.

### Monumentos (ubicados por semilla, uno de cada tipo por cada 4 km²)
Faro, estación de servicio, estación de tren, frigorífico, cantera, base de radar (el más difícil: radiación, guardias y botín de nivel 3). Todos con cajas de botín por nivel que se renuevan, y reciclador en los tres más grandes. Caminos de ripio los unen. En mapas de 4 y 8 km un camino de cintura de ripio rodea la isla principal y pasa cerca de los monumentos grandes; senderos de tierra más angostos salen de la red hacia los parajes de tierra adentro. Entre ellos hay **parajes** (unos doce cada 4 km²): naufragio, caleta, avión caído, torre de vigía, puesto de estancia, capilla, retén militar (con dos guardias), antena y aserradero. En todos, lo mejor está donde más cuesta llegar: arriba, al fondo o tras un salto. Las cajas sueltas traen menos que las de una sala con tarjeta y nunca explosivos.

### Drops
Cada 40–60 minutos pasa un avión y suelta una caja con paracaídas, visible desde lejos y anunciada en el mapa de todos. Tarda en abrirse, así que se pelea por ella.

### Interfaz
HUD mínimo (vida, sed, hambre, brújula, barra rápida, munición, recolección). Con una barra arriba se pasa de una página a otra: inventario con arrastrar y soltar, fabricación, mapa y equipo. Además, menú circular de construcción, mapa (G) con cuadrícula de 128 m —letras de oeste a este, números de norte a sur— y marcas propias, chat, tabla de jugadores, pantalla de muerte. Menú principal, servidores, crear partida y opciones (gráficos, sonido, sensibilidad, teclas, FOV). Todo en español, con los textos en un solo archivo para traducir.

## 8. Que se vea realista
- PBR con texturas escaneadas, luz de sol con sombras en cascada, cielo físico, niebla con altura, oclusión ambiental, corrección de color de cine, antialiasing temporal, viento en la vegetación, agua con reflejo y espuma en la orilla. Clima: despejado, nublado, lluvia y niebla.
- **Terreno:** 6 a 8 materiales mezclados por altura y pendiente, triplanar en acantilados y variación para que no se note la repetición.
- **Fuentes:** Poly Haven (CC0: 522 modelos y 878 texturas) y ambientCG (CC0). Ya verificado que están `bolt_action_rifle_7_62`, `service_pistol`, `machete`, `hatchet`, `wooden_axe*`, `modular_factory_facade`, `overhead_crane`, `modular_chainlink_fence`, `modular_industrial_pipes_01`, `Barrel_*`, `wooden_military_crate`, `ammo_box`, `medical_box`, `portable_generator`, `rock_face_*`, `namaqualand_boulder_*`, `coast_rocks_*`.
- **Todo modelo pasa por `tools/assets`** (Blender sin ventana, instalado en la Mac + glTF-Transform): se baja, se reduce, se generan 3 niveles e impostor, Meshopt y texturas comprimidas. Los escaneos vienen con cientos de miles de caras y los árboles con millones: **nunca se usa el original en el juego**. Topes en el nivel cercano: arma en mano 25 mil, roca 5 mil, árbol 12 mil, objeto 3 mil.
- **Árboles:** no se usan los de Poly Haven tal cual. Se arman con un generador propio (tronco con corteza escaneada y ramas planas dibujadas con Blender a partir de esos modelos).
- **Nano Banana 3:** íconos de objetos, fondo del menú y de carga, carteles, afiches y manchas de los monumentos, y láminas de referencia. **No** para texturas que se repiten ni para modelos: no da mapas de relieve y se notan las uniones.
- **Armas y brazos de la primera persona:** modelos animados de DJMaesen y otros, de Sketchfab, CC BY 4.0 (C-1291). Piden nombrar al autor: están en `assets/CREDITOS.md` y en los créditos del juego, y un test controla los dos.
- `assets/CREDITOS.md`: origen, autor y licencia de cada archivo. Un test falla si hay un archivo sin entrada.
- **Personas:** ocho cuerpos de MakeHuman/MPFB 2.0.18 en ropa interior, a los que se les va poniendo la ropa; a cada jugador le toca uno, siempre el mismo. Guardias y prendas, de modelos de grab3d.com. Animaciones de Universal Animation Library. Todo CC0. **Animales:** no se encontró una fuente CC0 realista; se modelan en Blender por código. Es el riesgo visual más grande.
- **Sonido:** por código o CC0, posicional, con pasos por superficie y disparos con cola según la distancia.
- **Calidades** baja, media, alta y ultra, con ajuste automático. Meta: 60 cuadros por segundo a 1080p en calidad media en una GTX 1060 o similar.

## 9. Guardado
SQLite con WAL: jugadores, piezas, contenedores, recursos cambiados y mundo. Se escribe cada 30 s lo sucio, en una transacción, y al cerrar. Perder la luz pierde como mucho 30 s. Copia automática rotativa cada hora, 5 copias. Migraciones de esquema versionadas. La partida armada en el navegador guarda lo mismo en IndexedDB, y se puede bajar una copia.

## 10. Etapas
Cada una termina jugable, probada con dos clientes y en `main` antes de seguir.

1. **Recorrido mínimo.** Monorepo, CI, mundo por sectores de 4 km con carga por anillos, dos jugadores que se ven moverse, juntar madera, poner una pared, disparar, morir y reaparecer. El arte puede ser provisorio; la arquitectura de los puntos 4 y 5, no.
2. **Inventario, fabricación y construcción completos.** Mesas, planos, horno, todas las piezas, niveles, estabilidad, armario, puertas y cerraduras.
3. **Mundo vivo.** Solo en Blood, por fases. Cada una es una rama y un PR; se copian mecánicas del género, nunca nombres, modelos, textos ni planos ajenos (§1).

   | Fase | Qué suma | Necesita |
   |---|---|---|
   | A | Mapa con la G: de la semilla, con cuadrícula, lugares, marcas y el personaje | – |
   | B | Biomas: templado, árido, tundra y nieve (`WORLDGEN_VERSION` 2). El mundo cambia esta única vez y ya reserva lugar para cuevas y puesto de intercambio | – |
   | C | Guardias en los lugares: ven, oyen, se cubren y rodean | – |
   | D | Tarjetas verde, azul y roja, puertas con pasos para hacer entre varios y botín militar | A |
   | E | Equipo: invitar, verse en el mapa y en pantalla | A |
   | F | Animales | B, C |
   | G | Cuevas chicas y grandes | B |
   | H | Eventos: drop, caja con traba y refuerzos | C, D |
   | I | Supervivencia: hambre, sed, frío y calor según el bioma | B |
   | J | Puesto de intercambio, encargos y cantera a combustible | D, H |
4. **Que parezca real.** Arte, luz, clima, sonido, íconos, menú, lista de servidores, opciones y rendimiento.
5. **Instalar y jugar por internet.** Instalador de Windows, servidor `.exe`, 20 jugadores simulados y, con esos números, dónde alojar el servidor público y el directorio.

El instalador se arma por primera vez al final de la etapa 1, aunque sea feo: así los problemas de empaquetado aparecen temprano.

## 11. Pruebas
- `bun test` en `shared` y `server`: daño, costos, encastre, estabilidad, inventario sin duplicar objetos, y trampas (velocidad imposible, disparar sin munición, construir sin recursos o sin permiso, mensajes rotos).
- **Jugador simulado** (`tools/bots`): cliente sin gráficos que habla el protocolo real. Sirve para tests de punta a punta y para la carga de 20.
- **Dos navegadores a la vez** con capturas: A ve moverse a B, ve lo que construye, le dispara y B muere.
- Reiniciar el servidor (con cierre normal y con `kill -9`) y comprobar que lo construido sigue.
- En CI (GitHub Actions): tipos, tests y hash del mundo en Bun y Chromium.

## 12. Supuestos tomados
- Solo Windows por ahora. En Mac y Linux se juega desde el navegador contra un servidor de la red.
- Tope inicial de 50 jugadores por servidor; lo real lo dice la medición.
- Sin cuentas, sin tienda, sin voz y sin vehículos en esta versión.
- Instalador sin firma digital: Windows va a mostrar un aviso la primera vez. El certificado es un gasto y se decide antes de repartirlo a desconocidos.
- El mapa se reinicia solo si el dueño del servidor lo decide.
- No se publica nada en internet antes de medir con 20 jugadores.

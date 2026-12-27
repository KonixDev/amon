# Recursos gráficos

`bun run --cwd tools/assets build` baja los originales, los procesa y escribe `assets/`. Con uno o más grupos rehace solo eso: `terrain`, `trees`, `rocks`, `weapons`, `props`, `arms`, `placeables`, `build`, `player`, `hands`, `icons`.

- **Blender 4.5** en `/Applications`, o su ruta en `BLENDER` (sirve el del .dmg sin instalar). Corre sin ventana, hasta tres a la vez.
- Los originales quedan en una carpeta temporal (`AMON_ASSETS_CACHE` para elegirla), nunca en el repo.
- **Cada original tiene su SHA-256** en `descargas.json` (`url: hash`), y se controla al bajar y también lo que ya está en el caché. Si no coincide, o la dirección no está anotada, falla. Las listas de archivos de `api.polyhaven.com` cambian y no se anotan; los archivos que nombran, sí.
  - Para sumar un original nuevo: corré lo que lo usa con `AMON_ASSETS_ANOTAR=1` (por ejemplo `AMON_ASSETS_ANOTAR=1 bun tools/assets/src/build.ts hands`). Lo vuelve a bajar, anota lo que falte y nunca pisa un hash ya anotado. Revisá el diff antes de commitearlo.
  - Si un original cambió de verdad del otro lado, borrá su renglón y anotalo de nuevo, después de mirar qué cambió.
  - Rocketbox y MakeHuman se piden por SHA de commit, no por `master`.
- **Objetos de la etapa 2** (`src/items.ts`): `blender/arms.py` lo que va en la mano, `blender/placeables.py` lo que se apoya, con las piezas de `blender/kit.py`. Agregar uno: su función en el script, su receta en `RECIPES` (de ahí salen los créditos) y su tope en `limits.ts`.
- **Salas cerradas** (`placeables` también las arma): `blender/security.py`, con un modelo por color de la misma función. Existen solo en Blood: su caja va a mano en `limits.ts` y es la de `blood/game/pieces.blood`. El juego maneja por nombre los materiales lisos: `stop` alumbra apagado, `go` prendido, y `on_…`/`off_…` solo existen en su estado; tienen que seguir en los tres niveles (hay test). `bun src/review.ts salida.jpg 365 fuse_box+on beacon@2` los muestra prendidos o de lejos.
- `AMON_ASSETS_SOLO=beacon,fuse_box` rehace solo esos, sin tocar los demás.
- Íconos: `icons/sheet.webp` se recorta con sharp y los que no trae, o no coinciden con el modelo, se dibujan en el Chromium de Playwright. Los `icon_*` de `arms.py` (munición, polvos, curación) existen solo para su ícono. `icons` necesita los modelos ya armados.
- `bun test` controla créditos, topes de triángulos, pesos y que `assets/manifest.json` coincida con el disco.
- **Manos** (`hands`): la forma es la mano esculpida de Blender Studio (`hands_body.py`) y la piel, una foto de MakeHuman (`hands_skin.py`); la manga es tela simulada (`hands_sleeve.py`). `blender/hands.py` la viste, la pinta y le pone un clip quieto por agarre (`hands_grips.py`, `hands_rig.py`; el mango es el eje Y del origen). Hay cuatro versiones (`HAND_LOOKS` en `src/hands.ts`), cada una en su archivo: se eligen jugando, y `bun src/hands.ts vendas /tmp/vendas.glb` arma una suelta para mirarla. Qué agarre usa cada objeto y dónde va está en `blood/entities/hands.blood`; `blender/hands_view.py` lee esa tabla y los dibuja desde la cámara del juego.
- **Piezas de construcción** (`build`): `blender/pieces.py` arma la geometría y `src/pieces-bake.ts` las texturas (`AMON_PIEZAS=texturas` o `=modelos` rehace solo una mitad). Para mirarlas con el Three.js del juego: `bun src/pieces-sheet.ts <carpeta> [nivel...]` (lámina y casita armada, de afuera y de adentro; `VISTAS=front,inside` y `LODS=0,1,2` eligen). `test/pieces.test.ts` controla medidas, huecos libres y que dos piezas vecinas no tengan caras encimadas.
- Para mirar el resto: `blender/sheet.py` (cada modelo con LOD0 y su nivel más lejano) y `blender/poses.py` (clips del jugador), sobre los `.view.glb` de la carpeta temporal. Los objetos de la etapa 2, con Three.js: `bun src/review.ts salida.jpg 365 crossbow furnace@2…` (`@2` = LOD2); con `--icons` y 48, los íconos sobre el fondo de la barra.

## Lo que tiene que saber quien los dibuja

- **Todo `.glb`** necesita `MeshoptDecoder` y soporte de WebP. Mallas `LOD0`, `LOD1`, `LOD2`. Posiciones en metros y coma flotante: la geometría se puede instanciar sin la matriz del nodo. El frente es `-Z`.
- **Color de vértice de los árboles** (`COLOR_0`): R = cuánto se mueve con el viento, G = fase de la rama, B = oclusión. **No es un tinte**: `GLTFLoader` prende `vertexColors` solo y hay que apagarlo (`material.vertexColors = false`) y leer el atributo en el shader.
- **Follaje**: normales infladas y doble cara. Three.js invierte la normal en el reverso; para luz pareja conviene anular ese giro en el shader (`faceDirection`).
- **Impostores**: 8 vistas en una tira; la vista `i` es la que se ve parado a `i * 45°` del árbol, medido desde `+Z` hacia `+X`. Ancho, alto y base en metros en el manifiesto. Normales en espacio de la vista (x derecha, y arriba, z hacia la cámara); el color ya trae la oclusión.
- **Rocas**: `y = 0` es el piso y una parte queda enterrada a propósito.
- **Terreno**: 8 capas de 1024 en el orden de `terrain.order`; `meters` es lo que cubre una repetición. En `_orm`: R oclusión, G rugosidad, **B altura**. En los `.glb`, B es metal, como manda glTF.
- **Armas**: origen en la empuñadura; en la flecha, en la cola. Las herramientas van paradas (mango en Y) con el filo o la punta hacia `-Z`; armas de fuego, ballesta y lanza apuntan a `-Z`. Las de la etapa 2, como los colocables, traen `LOD1` y `LOD2` con escala 0, igual que las piezas.
- **Colocables**: origen en el centro de la base y frente en `-Z`. `collider` del manifiesto es la caja de choque de `@amon/shared/game` (`hx`, `hy`, `hz` y `center`, en metros), y los modelos están hechos a esa medida; `box` es lo dibujado, que en las mesas y el cajón sobresale por arriba.
- **`explosive_charge` y `homemade_bomb` en una pared**: el dorso de su caja es `+Z`; hay que separar el modelo `hz` de la cara tocada. **`code_lock`** no es una pieza: su origen es el centro del dorso, para apoyarlo en la cara de la puerta.
- **Materiales para encender** con `On`: `m_Lantern_01_glass` en `lantern`, `embers` en `campfire` y `furnace`, `glass` en la lámpara de `workbench_3`; `light` y `go` en `recycler`, `light` y `screen` en `code_lock`. Son lisos, sin textura.
- **Piezas** (`models/build/<pieza>_<nivel>.glb`): afuera es `-Z`; adentro (bastidor, perfiles o revoque) es `+Z`. Medidas y orígenes, en `docs/CONTRATOS.md`.
  - Las texturas son archivos aparte, en `models/build/textures`, y se repiten entre piezas. El material se llama igual en todos los `.glb` (`brush`, `straw`, `planks`, `stone`, `masonry`, `iron`, `plate`): **hay que quedarse con el primero de cada nombre** y usarlo en todas; si no, cada archivo sube su copia a la placa.
  - `COLOR_0` acá **sí es un tinte** (tono de cada tabla, bloque o chapa): `vertexColors` queda prendido.
  - Los nodos `LOD1` y `LOD2` traen escala 0, para que quien dibuje la escena entera vea solo `LOD0`. Se usa su geometría, o se les pone escala 1.
  - Puerta: el origen es la bisagra. El nodo `lock` marca el lugar de la cerradura en la cara de afuera; adentro es el mismo punto con `z` cambiada de signo.
- **Jugador**: `jump` termina en la pose del aire (dejarlo fijo en el último cuadro); `aim` es una pose; `death` va una sola vez; el resto se repite.

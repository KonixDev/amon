# Recursos gráficos

`bun run --cwd tools/assets build` baja los originales, los procesa y escribe `assets/`. Con uno o más grupos rehace solo eso: `terrain`, `trees`, `rocks`, `weapons`, `props`, `build`, `player`, `icons`.

- **Blender 4.5** en `/Applications`, o su ruta en `BLENDER`. Corre sin ventana, hasta tres a la vez.
- Los originales quedan en una carpeta temporal (`AMON_ASSETS_CACHE` para elegirla), nunca en el repo.
- Los íconos no usan Blender: `icons/sheet.webp` se recorta con sharp y los que no trae se dibujan en el Chromium de Playwright con los modelos del juego. `pickaxe`, `hammer`, `rifle` y `scrap` esperan a la etapa 2: el cliente todavía no los pide.
- `bun test` controla créditos, topes de triángulos, pesos y que `assets/manifest.json` coincida con el disco.
- **Piezas de construcción** (`build`): `blender/pieces.py` arma la geometría y `src/pieces.ts` las texturas. Para mirarlas con el Three.js del juego: `bun src/pieces-sheet.ts <carpeta> [nivel...]` (lámina y casita armada, de afuera y de adentro; `VISTAS=front,inside` y `LODS=0,1,2` eligen). `test/pieces.test.ts` controla medidas, huecos libres y que dos piezas vecinas no tengan caras encimadas.
- Para mirar el resto: `blender/sheet.py` (cada modelo con LOD0 y su nivel más lejano) y `blender/poses.py` (clips del jugador), sobre los `.view.glb` de la carpeta temporal.

## Lo que tiene que saber quien los dibuja

- **Todo `.glb`** necesita `MeshoptDecoder` y soporte de WebP. Mallas `LOD0`, `LOD1`, `LOD2`. Posiciones en metros y coma flotante: la geometría se puede instanciar sin la matriz del nodo. El frente es `-Z`.
- **Color de vértice de los árboles** (`COLOR_0`): R = cuánto se mueve con el viento, G = fase de la rama, B = oclusión. **No es un tinte**: `GLTFLoader` prende `vertexColors` solo y hay que apagarlo (`material.vertexColors = false`) y leer el atributo en el shader.
- **Follaje**: normales infladas y doble cara. Three.js invierte la normal en el reverso; para luz pareja conviene anular ese giro en el shader (`faceDirection`).
- **Impostores**: 8 vistas en una tira; la vista `i` es la que se ve parado a `i * 45°` del árbol, medido desde `+Z` hacia `+X`. Ancho, alto y base en metros en el manifiesto. Normales en espacio de la vista (x derecha, y arriba, z hacia la cámara); el color ya trae la oclusión.
- **Rocas**: `y = 0` es el piso y una parte queda enterrada a propósito.
- **Terreno**: 8 capas de 1024 en el orden de `terrain.order`; `meters` es lo que cubre una repetición. En `_orm`: R oclusión, G rugosidad, **B altura**. En los `.glb`, B es metal, como manda glTF.
- **Armas**: origen en la empuñadura; en la flecha, en la cola.
- **Piezas** (`models/build/<pieza>_<nivel>.glb`): afuera es `-Z`; adentro (bastidor, perfiles o revoque) es `+Z`. Medidas y orígenes, en `docs/CONTRATOS.md`.
  - Las texturas son archivos aparte, en `models/build/textures`, y se repiten entre piezas. El material se llama igual en todos los `.glb` (`twig`, `rope`, `planks`, `stone`, `plate`): **hay que quedarse con el primero de cada nombre** y usarlo en todas; si no, cada archivo sube su copia a la placa.
  - `COLOR_0` acá **sí es un tinte** (tono de cada tabla, bloque o chapa): `vertexColors` queda prendido.
  - Los nodos `LOD1` y `LOD2` traen escala 0, para que quien dibuje la escena entera vea solo `LOD0`. Se usa su geometría, o se les pone escala 1.
  - Puerta: el origen es la bisagra. El nodo `lock` marca el lugar de la cerradura en la cara de afuera; adentro es el mismo punto con `z` cambiada de signo.
- **Jugador**: `jump` termina en la pose del aire (dejarlo fijo en el último cuadro); `aim` es una pose; `death` va una sola vez; el resto se repite.

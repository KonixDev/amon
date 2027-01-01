# Reemplazo de modelos por originales (C-1739)

Selección del cliente (nota «Selección final C-1739»): 68 props del mundo y 15 herramientas/armas, todos CC0 1.0
o CC BY 4.0. El catálogo completo, con autor, licencia, página y fuente, vive en
`tools/assets/src/elegidos.ts`; no se reemplaza ningún elegido por otro sin consultar.

## Cómo se baja y se procesa

- `tools/assets/src/externo.ts` (`packExterno`) convierte un GLB/glTF de afuera sin Blender: aplana nodos, aplica el
  mapeo de ejes, normaliza a la caja pedida, suelda por posición, simplifica a LOD0..LOD2 con `meshoptimizer`,
  recalcula normales, recorta texturas a WebP y escribe Meshopt. También puede añadir un núcleo interno (`core`) o
  hinchar la forma (`bulge`) para que las marcas de golpe sigan cayendo sobre la roca; saltea primitivos que no sean
  triángulos.
- `tools/assets/src/reemplazos.ts` baja los originales (Poly Haven por la API actual, Sketchfab desde Objaverse 1.0
  con URL anotada en `descargas.json`) y escribe los slots del juego y las variantes de `variantes.ts`.
  - Rehacer todo: `AMON_ASSETS_ANOTAR=1 bun tools/assets/src/build.ts reemplazos variantes`.
  - Rehacer uno: `AMON_REEMPLAZOS=car` o `AMON_VARIANTES=models/wild/variants/barrel_2.glb` (o el slot base).
- Los slots y las variantes conservan nombre, caja de choque y topes: el mundo generado y sus hashes no cambian.
  Créditos y manifiesto se regeneran con `bun tools/assets/src/build.ts listas`.

## Disponibilidad de originales

- **Poly Haven:** 18 de 18 elegidos disponibles por el pipeline actual.
- **Sketchfab (65):** 47 están en Objaverse 1.0 (`allenai/objaverse`, `object-paths.json.gz`) y se bajan por el
  pipeline. Uno es el **Time Bomb**: el UID del pedido tenía un carácter de más
  (`0f5deb2dcbd9416dacb3b72a3fd85d054` de 33 caracteres); el correcto es
  `0f5deb2dcbd9416dac3b72a3fd85d054` y sí está en Objaverse.
- **18 bloqueados** (no figuran en Objaverse 1.0 ni en Objaverse-XL `sketchfab/sketchfab.parquet`, y Sketchfab exige
  cuenta/OAuth para descargar):
  - Autos: `efc4dfe2c7284a64bc9281eb4f61d402` (Destroyed Car 03), `66ef51a84c9843dda53bf0b4b9020011` (Crashed
    Abandoned Car), `3a15481d9da9486a8f8e3b5165b66e2d` (Hudson Hornet).
  - Barriles: `583d04e7cef645d88f4cb850167c35ce` (Plastic Barrel).
  - Chatarra: `5f4c354cf4474c58bad147b346399a5f` (Cans), `2a00a391cf0e43a3bd4a45c3ad3238aa` (Tires trash heap).
  - Rocas: `75fb6b34dc0d46259dedc8c7cd94e7b7` (Free_cliff_rock), `26d9808f1ff64dc2a7e2d27bc9ab6ffe` (Mossy
    Beach Boulder), `e7778771c06d4705a80cccb23a471d5c` (Rock 17 de mohamedhussien).
  - Árboles: `f58e8b6d733e4b0586e5b7db847b89e7` (fir trees pack), `e1e9c07b8e2e445c943fec660beefba2` (pine trees
    pack), `240ce9cf0ad3474f809a59f9446e63cd` (Coniferous Forest Assets Pack).
  - Acantilados: `f26cc0629f9f42729a78de81f2489230` (Cliff Face), `2692c35f76a14832993c88fa2273c153` (Modular
    Coastal Cliff Wall), `39e29fec9cf040dd925b804f5040ca04` (Alaskan Cliff Rock 9).
  - Armas: `1ba18e262c054f8687502f2ef98da9c3` (Sledge Hammer), `a73b61932a0e4eecb5db5c63c158aa24` (MP5),
    `d8d5419ba49c41bbbbb3ee45cfcad019` (AKM old).

## Fase 1 — 18 slots reemplazados

| Slot | Original | Origen |
| --- | --- | --- |
| `models/wild/car.glb` | Abandoned Euro Car (Raw Scan), Renafox | Objaverse |
| `models/wild/van.glb` | RUSTY TRUCK, randombug | Objaverse |
| `models/wild/boat.glb` | Old Rowboat, TooManyDemons | Objaverse |
| `models/wild/pole.glb` | Electrical Powerline Pole (Free Asset), tiedtke | Objaverse |
| `models/wild/barrel.glb` | Oil barrel, farsmok | Objaverse |
| `models/wild/junk.glb` | Trash Pile, Digital Aquarium / IntARMedia | Objaverse |
| `models/rocks/rock_small.glb` | Rock 07, Jenelle van Heerden | Poly Haven |
| `models/rocks/rock_medium.glb` | Rock 09, Jenelle van Heerden | Poly Haven |
| `models/rocks/rock_large.glb` | Namaqualand Boulder 05, Jenelle van Heerden y Dario Barresi | Poly Haven |
| `models/wild/boulder.glb` | Namaqualand Boulder 06, Greg Zaal y Jenelle van Heerden | Poly Haven |
| `models/wild/crag.glb` | Rock, Siesta | Objaverse |
| `models/wild/slab.glb` | Stone 01, Dario Barresi y Rico Cilliers | Poly Haven |
| `models/weapons/hammer.glb` | Stone hammer Axe (Free), wolfgar74 | Objaverse |
| `models/weapons/metal_hatchet.glb` | Viking Axe, re1monsen | Objaverse |
| `models/weapons/stone_pickaxe.glb` | Survival Pickaxe, Charlie Tinley | Objaverse |
| `models/weapons/torch.glb` | Torch, Milacetious | Objaverse |
| `models/weapons/spear.glb` | Medieval Spear, iedalton | Objaverse |
| `models/weapons/machete.glb` | M9 Bayonet knife, Michael Karel | Objaverse |

## Fase 2 — variantes visuales deterministas (21 modelos)

Se separó «tipo de juego» de «modelo dibujado» sin tocar `worldgen` ni sus hashes:

- `blood/nature/trees.blood`: `MODEL_PATHS` pasó de 33 a 54 entradas (las 21 variantes al final, agrupadas por tipo
  base). `base_of(kind)` devuelve el tipo de juego de una variante y `variant_look(base, dice)` elige el modelo
  visual con un dado determinista por `(x, z)` desde `species.blood` (`choose_looks`); los árboles siguen con su
  mecánica de especies. `KINDS`, `LOG`, `STUMP` y `DRAWN` se calcularon desde ahí.
- `blood/nature/vegetation.blood`: el número de lista ya no vive en 8 bits de `pick`: el empaquetado de 64 bits ahora
  guarda índice (10), decoración (1), sector (16), distancia en 1/64 m (16) y lista (el resto, hasta ~2M listas).
  Las tablas fijas de esferas y modelos listos subieron a 64 kinds. `moss_of`, `stump_of`, `is_tree`, `is_stone`,
  `reach_of`, `card_layer`, `leaf_fill`, `collect_shade` y el fallback `use_simple` mapean la variante a su base.
- `tools/assets/src/variantes.ts` define los 21 archivos (`models/wild/variants/*` y `models/rocks/variants/*`) con
  la misma caja y topes que su slot base; comparten material y presupuesto de triángulos. Los de roca llevan
  `bulge`/`core` como sus bases.
- Variantes: 2 autos (bus destruido, conjunto de autos), 1 camioneta (Żuk), 2 botes, 1 poste, 4 barriles, 2
  peñascos, 2 riscos, 2 lajas, 2 piedras chicas, 2 medianas y 1 grande.
- Créditos en `assets/CREDITOS.md` y `CreditsText.LINES` (los CC BY 4.0 nuevos incluidos). `descargas.json` con sus
  SHA-256. Golden de `gfx` regenerado (`modelos.txt`), tests de `assets` (373), `nature` (61), `gfx`, `ui` y
  `entities` en verde.
- Total de `assets/` tras la fase 2: 265,6 MB.

## Fase 3 — árboles y arbustos (7 modelos adaptados)

Se adaptaron 7 de los 9 árboles/arbustos disponibles como variantes deterministas de los 5 árboles/arbustos base
(`pine_a`, `pine_b`, `dead_tree`, `bush`):

- `packExterno` conserva el alfa del follaje como `MASK` a doble cara, escribe `COLOR_0` (vaivén por altura, fase
  0,5, oclusión llena) y renombra los materiales a `arbol_N` para no disparar reglas de los árboles armados.
- Variantes: `pine_a_1` (Spruce, evolveduk), `pine_a_2` (Pine Tree, evolveduk), `pine_b_1` (Fir tree, evolveduk),
  `dead_tree_1` (Dead Tree Trunk 02, Poly Haven), `dead_tree_2` (Dead Trees Demo, Quadra3D), `bush_1` (Shrub 03,
  Poly Haven) y `bush_2` (Photorealistic Bush, Adrian Sheremet).
- `MODEL_PATHS` pasa a 61 kinds (`VARIANT_COUNT = 28`); `base_of` mapea las variantes de árbol a su base, y
  `species.choose_looks` elige la variante con el mismo dado determinista por `(x,z)` que los props. `trunk_of`,
  `knots_of`, `bark_of`, `leaf_mark`, `simple_height` y `simple_card` mapean a la base para conservar choque y
  marcas. Las variantes reutilizan la capa de tarjeta/impostor de su especie base (no generan `SHADE1` ni impostor
  propio por variante; la sombra usa la malla `LOD1`).
- No se pudieron adaptar en este turno los dos pinos de Poly Haven: `pine_tree_01` tiene 17,2 M de triángulos y
  `fir_tree_01` 7,0 M; bajarlos, simplificarlos y hornearlos excede el turno. Quedan documentados.
- `MAX_TOTAL_BYTES` subió de 266 a 280 MB: el total medido es 268,4 MB (C-1739 fase 1+2+3); las 7 variantes de
  árbol sumaron ~2,8 MB usando texturas de 512 px (768 el tronco muerto) y topes de 24k/4k/0,8k triángulos para
  pinos, 12k/2,5k/0,6k para el árbol muerto y 6k/1,5k/0,4k para arbustos.

## Fase 4 — acantilados (10 modelos adaptados)

Se adaptaron los 10 acantilados disponibles: 7 reemplazan los modelos base y 3 son variantes visuales deterministas.

- `cliff_blocks` ← Rock Face 01 (Poly Haven), `cliff_beds` ← Rock Face 02 (PH), `cliff_slate` ←
  Coastal Cliff 01 (PH), `cliff_alcove` ← Mountainside (PH), `cliff_pillar` ← Cliff (DJMaesen),
  `fallen_block` ← Cliffs (DJMaesen), `rubble` ← Projet Aaron - Rock Wall collection (Meleagors).
- **`sea_arch` conserva el modelo GeoloJS**: la malla de Azure Window no tiene hueco pasante y no permite cruzar el
  arco (`sim` exige `por el hueco del arco se pasa`), así que Azure Window pasó a ser variante visual de
  `cliff_alcove`. Variantes: `cliff_slate_1` ← White Cliffs of Dover, `cliff_beds_1` ← Rock Wall Scan y
  `cliff_alcove_1` ← Azure Window.
- `packExterno` ganó `thickness` (duplica la superficie corrida en +Z y comprime Z para que el volumen entre en la
  caja; `fitBoxes` necesita más de 0,15 m de espesor), `map` por eje (frente en -Z) y `bulge` para llenar el choque.
- `cliff_boxes.blood` se regenera con `writeCliffBoxes` usando `gltfIO()` (con Meshopt) y `fitBoxes`: 6–16 cajas
  por tipo, frente ≤0,23 m, sin choque ≤0,7 %, choque de más ≤3,7 %; al escribirlas se achican 2 cm en ancho/fondo
  para que el roce del jugador no supere la tolerancia de `world_tests`. `sim` (102 tests) y `nature` en verde.
- `MODEL_PATHS` pasa a 64 kinds (`VARIANT_COUNT = 31`). Total de `assets/` tras fase 4: 264,7 MB (tope 280 MB).

## Fase 5 — Step Van y armas/pinos pendientes

- **Step Van (2,5 M triángulos):** adaptada como variante determinista de `van` (`models/wild/variants/van_2.glb`,
  136 KB, textura 512) con `packExterno+meshopt`; el pipeline la redujo en ~10 s a los topes del van
  (`9000/2200/450`). `MODEL_PATHS` pasa a 65 kinds (`VARIANT_COUNT = 32`). Total de `assets/`: 264,9 MB.
- **Pinos altos de Poly Haven (no adaptados):** `pine_tree_01` descarga un `.bin` de 949 MB (17,2 M triángulos) y
  `fir_tree_01` 478 MB (7,0 M): decimarlos con Blender o el pipeline TS exige memoria/tiempo fuera de presupuesto;
  quedan documentados sin bloquear el resto.
- **Alternativas livianas sumadas (fase 5, autorizadas por Martín):** `island_tree_02` (Island Tree 02, Poly Haven)
  como variante de `broadleaf` (`models/trees/variants/broadleaf_1.glb`, kind 65) y `shrub_02` (Shrub 02, Poly Haven)
  como variante de `bush` (`models/trees/variants/bush_3.glb`, kind 66), ambas CC0. `MODEL_PATHS` pasa a 67 kinds
  (`VARIANT_COUNT = 34`), con `variant_at` resolviendo índices no contiguos. `ELEGIDOS` suma 2 entradas (85 total,
  67 disponibles). Total de `assets/`: 266,4 MB (tope 280 MB).
- **Explosivos adaptados (fase 6):** Time Bomb (barism09) reemplaza el modelo de `homemade_bomb` y Makeshift C-4
  Explosive (lion.gelders) el de `explosive_charge`, con la misma caja, choque, origen y mecánica de colocable;
  `MODELS` los toma como colocables externos (sin script de Blender), íconos regenerados desde los modelos nuevos,
  créditos y `CreditsText.LINES` actualizados. Cambios de nombre/mecánica e ItemId nuevos no hicieron falta porque
  el pedido los plantea como reemplazo/complemento de esos dos colocables.
- **Armas de fuego nuevas (fase 7, hechas):** Shotgun (Artem Goyko) → `DOUBLE_BARREL` (54, escopeta de dos caños,
  `models/firstperson/double_barrel.glb`), STEN Mk5 (Alexander Kirby) → `STEN_MK5` (55, `sten_mk5.glb`), Hunting
  Rifle (Charlie Tinley) → `HUNTING_RIFLE` (57, `hunting_rifle.glb`) y SG553 (wburton) → `SG553` (58, `sg553.glb`).
  Son armas **sumadas** en los números libres 54, 55, 57 y 58 (el AK actual sigue y los bloqueados no se tocan).
  `tools/assets/src/firstperson/adapt.ts` toma el modelo estático de Objaverse, lo escala y alinea a la
  empuñadura/mirilla/boca del donante, lo parte en las piezas móviles (caños, cargador) y copia esqueleto, marcadores
  y clips del arma animada de su tipo (`double_barrel`←sawnoff, `sten_mk5`←SMG casero, `hunting_rifle`←fusil de
  cerrojo, `sg553`←AK). Planillas `fp_*.blood` (mira telescópica con `eye 0.22` en el rifle de caza), `sight_line`/
  `holds`/`gunplay`/`gunfire`/`debris`/`shots`, íconos y grabados, modelos de mundo, créditos CC BY y Créditos
  actualizados. Reglas del servidor: `weapons.blood`, `items.blood`, `recipes.blood` (3 recetas: dos caños en mesa 2;
  STEN y rifle de caza en mesa 3; SG553 se encuentra), `trade.blood` (tres ofertas en Armas), `loot.blood` (común,
  militar, campo y `ELITE_GUNS` con SG553 al 15 %), `lids.blood` y textos de admin/catálogo. Total de `assets/`:
  268,9 MB (tope 280 MB); `TEST`: assets 398, shared, protocol, game, ui, client, server, entities y simulados en
  verde. **Sigue pendiente sólo lo bloqueado de Sketchfab** (Sledge Hammer, MP5 y AKM old entre los 18 de la lista).
- **18 modelos bloqueados de Sketchfab** siguen sin descarga lícita disponible (lista exacta arriba).

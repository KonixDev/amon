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
- Total de `assets/`: 265,6 MB (el tope `MAX_TOTAL_BYTES` es 266 MB; la próxima tanda conviene subirlo o ajustar
  texturas).

## Pendiente (fase 3)

1. **Árboles y arbustos:** 9 modelos elegidos disponibles (4 de Poly Haven: Pine Tree 01, Fir Tree 01, Dead Tree
   Trunk 02, Shrub 03; 5 de Sketchfab: Pine Tree, Dead Trees Demo, Photorealistic Bush, Spruce, Fir tree). No se
   adaptaron: `packExterno` no conserva alfa ni genera `COLOR_0` de viento/fase/AO, `SHADE1` recortado, impostores
   de 8 vistas ni el `manifest.impostor`; hace falta un camino de árboles con recorte de hojas e impostores.
2. **Acantilados y arco marino:** 10 modelos elegidos disponibles (4 Poly Haven: Rock Face 01/02, Coastal Cliff 01,
   Mountainside; 6 Sketchfab: Azure Window, Cliff y Cliffs de DJMaesen, Rock Wall Scan, White Cliffs of Dover,
   Projet Aaron). No se adaptaron: sus mallas deben entrar en `cliff_size` fijo, medirse con `fitBoxes` en
   `cliff_boxes.blood` (≤16 cajas, frente ≤0,25 m, roca sin choque ≤8 %, choque de más ≤12 %) y regenerar golden.
3. **Armas nuevas:** 6 modelos elegidos disponibles (Shotgun, STEN Mk5, Hunting Rifle, SG553, Time Bomb y Makeshift
   C-4). Requieren `ItemId`/protocolo, reglas del servidor, íconos, planillas de `gunplay`, holds y primera persona
   con animaciones/huesos adaptados. El AK actual se conserva.
4. **Camioneta Step Van (2,5 M triángulos):** disponible pero muy pesada para simplificar en este turno; se dejó
   sin cablear como variante de `van`.
5. **Sledge Hammer, MP5 y AKM (old)** y los demás 15 bloqueados siguen sin reemplazo por falta de descarga; no se
   sustituyeron por otros modelos.

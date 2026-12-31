# Reemplazo de modelos por originales (C-1739)

Selección del cliente (nota «Selección final C-1739»): 68 props del mundo y 15 herramientas/armas, todos CC0 1.0
o CC BY 4.0. El catálogo completo, con autor, licencia, página y fuente, vive en
`tools/assets/src/elegidos.ts`; no se reemplaza ningún elegido por otro sin consultar.

## Cómo se baja y se procesa

- `tools/assets/src/externo.ts` (`packExterno`) convierte un GLB/glTF de afuera sin Blender: aplana nodos, aplica el
  mapeo de ejes, normaliza a la caja pedida, suelda por posición, simplifica a LOD0..LOD2 con `meshoptimizer`,
  recalcula normales, recorta texturas a WebP y escribe Meshopt. También puede añadir un núcleo interno (`core`)
  para que las marcas de golpe sigan cayendo sobre la roca.
- `tools/assets/src/reemplazos.ts` baja los originales (Poly Haven por la API actual, Sketchfab desde Objaverse 1.0
  con URL anotada en `descargas.json`) y escribe los slots del juego.
  - Rehacer todo: `AMON_ASSETS_ANOTAR=1 bun tools/assets/src/build.ts reemplazos` (la primera vez anota SHA-256).
  - Rehacer uno: `AMON_REEMPLAZOS=car bun tools/assets/src/build.ts reemplazos`.
- Los slots conservan nombre, caja de choque y topes: el mundo generado y sus hashes no cambian. Los créditos y el
  manifiesto se regeneran con `bun tools/assets/src/build.ts listas`.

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

## Hecho en esta fase (18 slots)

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

Los 18 tienen fila en `assets/CREDITOS.md` y los CC BY 4.0 figuran también en `CreditsText.LINES`
(`blood/ui/textos.blood`). `descargas.json` guarda el SHA-256 de cada original bajado. Los golden de `gfx` y
`entities`, `hold_data.blood` y los tests de `assets`, `gfx`, `entities`, `ui` y `nature` quedaron actualizados.

## Pendiente (siguiente fase)

1. **Variantes deterministas por prop.** El cliente eligió entre 2 y 13 modelos por prop (68 props del mundo).
   Los otros 41 modelos disponibles del mundo (rocas, árboles, acantilados y piezas de camino/costa) todavía no
   están cableados. `blood/nature/vegetation.blood` guarda el índice de lista (`kind * LISTS + nivel`) en 8 bits
   dentro de `pick()` y `v.lists` tiene una lista por `kind`; sumar variantes exige separar «tipo de juego» de
   «modelo dibujado» y ampliar/rediseñar ese empaquetado, manteniendo intacto `worldgen` y sus hashes.
2. **Árboles y arbustos** (8 elegidos disponibles): requieren impostores de 8 vistas, atributo de viento/fase/AO en
   `COLOR_0`, `SHADE1` recortado y material de hoja con recorte alfa; no pasan por `packExterno` tal cual.
3. **Acantilados** (10 elegidos disponibles): usan `cliff_boxes.blood` con cajas medidas sobre el LOD0 y `cliff_size`
   fijo en `worldgen/cliffs.blood`; hay que verificar el ajuste de cajas (≤16, error ≤0,25 m) y regenerar cajas y
   golden antes de cambiarlos.
4. **Armas nuevas** (6 modelos disponibles: Shotgun, STEN Mk5, Hunting Rifle, SG553, Time Bomb y Makeshift C-4; 3
   bloqueadas). El AK actual se conserva. Sumar armas requiere `ItemId`/protocolo, reglas del servidor, iconos,
   planillas de `gunplay` y adaptar brazos/animaciones de primera persona (`models/firstperson/<arma>.glb`).
5. **Sledge Hammer, MP5 y AKM (old)** están entre los 18 bloqueados; no se reemplazaron por otro modelo.

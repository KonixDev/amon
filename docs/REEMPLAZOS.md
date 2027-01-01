# Originales de afuera (C-1739)

Selección del cliente (nota «Selección final C-1739»): props del mundo, herramientas y armas, todos CC0 1.0 o CC BY 4.0.
El catálogo completo, con autor, licencia, página y fuente, vive en `tools/assets/src/elegidos.ts`; no se reemplaza
ningún elegido por otro sin consultar.

## Qué usa hoy el juego

- `models/rocks/variants/rock_small_2.glb`: otro dibujo de la piedra chica (Rock 17, de Kless).
- Las cuatro armas de fuego nuevas (abajo).

Todo lo demás se retiró y volvió al modelo anterior.

## Qué se retiró y por qué

Los PR 42 y 43 metieron unos 60 modelos sin mirarlos en el juego: las pruebas medían cajas y topes, no aspecto. Vistos de cerca,
lo que sale de `tools/assets/src/externo.ts` tiene cinco problemas:

1. `simplify()` suelda los vértices solo por posición y se queda con la UV del primero: rompe las costuras y la textura
   queda derretida, en vetas concéntricas.
2. Cada eje se estira por separado hasta la caja del modelo anterior: todo queda deformado.
3. `bulge` infla la roca hasta volverla un cajón, `thickness` duplica la malla y `core` deja a la vista un elipsoide gris.
4. Originales que son conjuntos (barriles, piedras, autos) entraron enteros en la caja de un solo objeto.
5. Los ejes se eligieron sin mirar: herramientas cabeza abajo.

| Retirado | Qué se veía |
| --- | --- |
| Los 7 acantilados y sus 3 variantes | Cajones inflados con la textura derretida. Vuelven con sus cajas de choque (`blood/sim/cliff_boxes.blood`) |
| `boulder`, `boulder_1`, `boulder_2` | Parches lisos; las variantes, una bola gris |
| `crag`, `crag_1`, `crag_2`, `slab`, `slab_1`, `slab_2` | Estirados, con planos blancos sueltos, o conjuntos de piedras en la caja de una |
| `rock_small`, `rock_small_1`, `rock_medium`, `rock_medium_1`, `rock_medium_2`, `rock_large`, `rock_large_1` | Vetas y laberintos en la textura, astillas, o un color que no va con la roca del mundo |
| `car`, `car_1`, `car_2`, `van`, `van_1`, `van_2` | Chapa derretida, un colectivo del tamaño de un auto, un montón de astillas, una camioneta blanca sin textura |
| `pole`, `pole_1` | Dos hilos casi invisibles; cables curvos con un tablero flotando |
| `barrel` y sus 4 variantes, `junk` | Tres barriles en la caja de uno, pintura corrida en los bordes, planos blancos |
| `boat`, `boat_1`, `boat_2` | Espejo de popa roto, agujeros en el casco, un remolcador de juguete |
| Las 9 variantes de árboles y arbustos | No siguen el tinte, la nieve ni la luz de las copas, y de lejos usan la imagen de otra especie |
| `hammer`, `metal_hatchet`, `torch` | Cabeza abajo en la mano |
| `stone_pickaxe`, `spear`, `machete` | Un bulto que tapa la pantalla, una lanza sin punta, una bayoneta estirada |
| `homemade_bomb`, `explosive_charge` (y sus íconos) | Textura derretida |

## Para volver a sumar uno

1. Arreglar antes el conversor: simplificar respetando las costuras de UV y escalar parejo, sin estirar por eje.
2. Mirarlo de cerca en el juego: `bun blood/scripts/vistas.ts <carpeta> --cosa <PropKind>`, `--mano <ItemId>` para lo que va
   en la mano, y `bun blood/scripts/riscos.ts` para los acantilados. Comparar con las mismas vistas de antes.
3. Una variante (otro dibujo del mismo objeto) se anota en `VARIANTS` de `blood/nature/trees.blood` y en `VARIANTES` de
   `tools/assets/src/variantes.ts`; una prueba compara las dos. El número de dibujo, el reparto y la base salen de esa lista.
   El mundo generado y sus hashes no cambian.
4. `bun tools/assets/src/build.ts variantes` (con `AMON_ASSETS_ANOTAR=1` la primera vez), `bun blood/gfx/pruebas/casos.ts` y
   la cuenta de `blood/gfx/glb_tests.blood`.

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

## Armas de fuego nuevas

Shotgun (Artem Goyko) → `DOUBLE_BARREL` (54, escopeta de dos caños,
`models/firstperson/double_barrel.glb`), STEN Mk5 (Alexander Kirby) → `STEN_MK5` (55, `sten_mk5.glb`), Hunting
Rifle (Charlie Tinley) → `HUNTING_RIFLE` (57, `hunting_rifle.glb`) y SG553 (wburton) → `SG553` (58, `sg553.glb`).
Son armas **sumadas** en los números libres 54, 55, 57 y 58 (el AK actual sigue y los bloqueados no se tocan).
`tools/assets/src/firstperson/adapt.ts` toma el modelo estático de Objaverse, lo escala y alinea a la
empuñadura/mirilla/boca del donante, lo parte en las piezas móviles (caños, cargador) y copia esqueleto, marcadores
y clips del arma animada de su tipo (`double_barrel`←sawnoff, `sten_mk5`←SMG casero, `hunting_rifle`←fusil de
cerrojo, `sg553`←AK). Planillas `fp_*.blood` (el rifle de caza se mira por adentro de su mira telescópica, `in_scope`), `sight_line`/
`holds`/`gunplay`/`gunfire`/`debris`/`shots`, íconos y grabados, modelos de mundo, créditos CC BY y Créditos
actualizados. Reglas del servidor: `weapons.blood`, `items.blood`, `recipes.blood` (3 recetas: dos caños en mesa 2;
STEN y rifle de caza en mesa 3; SG553 se encuentra), `trade.blood` (tres ofertas en Armas), `loot.blood` (común,
militar, campo y `ELITE_GUNS` con SG553 al 15 %), `lids.blood` y textos de admin/catálogo.

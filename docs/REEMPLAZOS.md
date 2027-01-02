# Originales de afuera (C-1739)

Selección del cliente (nota «Selección final C-1739»): props del mundo, herramientas y armas, todos CC0 1.0 o CC BY 4.0.
El catálogo completo, con autor, licencia, página y fuente, vive en `tools/assets/src/elegidos.ts`; no se reemplaza
ningún elegido por otro sin consultar.

## Qué usa hoy el juego

Cada uno es **otro dibujo** del mismo objeto: el de siempre sigue, y el lugar del mundo decide cuál toca, en partes iguales. El mundo
generado, los `PropKind` y el protocolo no cambian.

| Objeto | Variantes | Medida | Choque |
| --- | --- | --- | --- |
| Auto | `car_1` Abandoned Euro Car | 4,46 m (4,7 con las ramas) | propio |
| Camioneta | `van_1` Żuk · `van_2` Rusty Truck · `van_3` Step Van | 4,35 · 4,5 · 5 m | propio |
| Bote | `boat_1` Old Rowboat, sin remos · `boat_2` «Venus» | 3,9 · 5,4 m | propio |
| Barril | `barrel_1` Oil barrel · `barrel_2` Old rusted Metal Barrel · `barrel_3` Barrel_01 · `barrel_4` Barrel_02 | 0,87 a 0,89 m | el del barril |
| Peñasco | `boulder_1` Cloughmore Stone · `boulder_2` Rock (Siesta) | 5,1 · 5,4 m | propio |
| Aguja | `crag_1` Namaqualand Boulder 06 · `crag_2` Rock Stone 11, parados | 7,7 · 6,9 m de alto | propio |
| Laja | `slab_1` Rock_Salines_2, sin la punta ni la arena | 6,2 m, en parte enterrada | propio |
| Piedra grande | `rock_large_1` Gray Big Rock · `rock_large_2` Namaqualand Boulder 02 · `rock_large_3` Boulder 01 | 3,3 a 3,5 m | propio |
| Piedra mediana | `rock_medium_1` Rock Stone 11 · `_2` Namaqualand Boulder 05 · `_3` Namaqualand Boulder 06 · `_4` Rock Moss Set 02 (la pieza que no usaba otra piedra) · `_5` y `_6` Rocks Set Stone Collection, dos de sus cinco | 1,7 a 2 m | propio |
| Piedra chica | `rock_small_1` Rock 07 · `_2` Rock 17 · `_3` Rock 09 · `_4` Stone 01 | 1 m | el de la piedra |
| Acantilado de pizarra | `cliff_slate_1` y `_2` Mountainside, dos recortes | 7,6 m de ancho | propio |
| Acantilado de capas | `cliff_beds_1` Rock Face 01 · `_2` Rock Face 02 · `_3` Rock Wall Scan · `_4` Coastal Cliff 01 | 7,6 m | propio |
| Lomo de bloques | `cliff_blocks_1` Cliffs, de DJMaesen: la torre | 4,8 m de alto | propio |
| Hueco en la pared | `cliff_alcove_1` la misma torre, de otro lado y más grande | 5,4 m | propio |
| Árbol seco | `dead_tree_1`, una de las cuatro formas de Dead Trees Demo | 7 m de alto | el del árbol seco |

Las piedras van a una sola escala, pero no siempre a la del original: Rock 07, Rock 09 y Stone 01 son cascotes de 15 a 32 cm y el mundo no
tiene un objeto tan chico; las agujas son peñascos de 1,2 y 1,5 m. El grano fino lo repone la veta del terreno (`StoneLook`).

A menos de 13 m, piedras y acantilados suman el relieve de la roca del terreno (`StoneGrain` en `blood/nature/trees.blood`, sin archivos
nuevos): una lámina de 1536 repartida en 8 m de pared da un centímetro por punto, y a dos metros se veía borrosa. En la calidad baja, no.
Las seis fachadas se rehacen desde el volumen que encierran antes de bajarlas (`remesh`): reducidas del escaneo recortado y doblado, de
cerca eran astillas con el borde dentado. Mirarlas a 2, 4 y 8 m, no solo desde las vistas de `riscos.ts`.

Y las cuatro armas de fuego nuevas (abajo).

### Herramientas y explosivos

Estos sí **reemplazan** al de siempre: un objeto de la mano tiene un solo dibujo. Salen de `tools/assets/src/herramientas.ts`
(`bun tools/assets/src/build.ts herramientas`), con una sola escala. Daño, tiempos, `ItemId`, choque y protocolo, sin tocar.

| Objeto | Original | Medida | Cómo va |
| --- | --- | --- | --- |
| Hacha de metal | Viking Axe | 50 cm | Filo adelante. Sin la etiqueta del mango, y con el recuadro negro que tenía pintado debajo tapado con madera |
| Martillo | Stone hammer Axe | 40 cm | Golpea con la cara chata; la cuña queda del lado de quien lo empuña |
| Pico **de metal** | Survival Pickaxe | 52 cm | Punta adelante. Su cabeza es de acero: en el pico de piedra mentía sobre el material |
| Lanza | Medieval Spear | 1,95 m | La de siempre medía lo mismo |
| Antorcha | Torch | 56 cm | La llama sale de la corona de metal (`TORCH_HEAD`) |
| Bomba casera | Time Bomb | 29 cm con sus cables | En una pared, los cartuchos se apoyan y el reloj queda hacia afuera; en el piso gira con quien la pone, como todo colocable. La mecha alumbra en la pantalla (`BOMB_FUSE`) |
| Carga explosiva | Makeshift C-4 | 27 cm, el largo de un pan M112 | Parada, con el teléfono derecho y el centro en el de su caja. Sin el vidrio de la pantalla. La mecha alumbra en el teléfono (`CHARGE_FUSE`) |

No entró **M9 Bayonet knife**: es un cuchillo de 31 cm y el juego no tiene ningún cuchillo. El único objeto parecido es el machete, de
75 cm: ahí habría que estirarlo, que es lo que se retiró, o dejar un «Machete» que es un cuchillo. Sumar un cuchillo pide un `ItemId` nuevo.

Para sumar otro: `aim` dice qué direcciones del original van arriba y adelante; `grip`, a qué distancia del extremo lo toma la mano, y el
medio del mango se mide ahí mismo. Después, su agarre en `firstperson/holds.ts`, `build.ts holds`, `AMON_ICONOS=<nombre> build.ts icons`
y `bun blood/gfx/pruebas/casos.ts`.

### Peñascos y piedras que no entraron

| Original | Por qué |
| --- | --- |
| Cliff Rock Boulder Field | Un anfiteatro entero con una sola lámina de 1024: a cada bloque le tocan unos pocos píxeles |
| Rock Pile Scan Dry 1 | Montones de 30 cm de alto: en una ladera quedan enterrados, y levantados se les ve el corte. Horneado iba bien de color |
| Free_cliff_rock, Mossy Beach Boulder, Rock (17) de mohamedhussien | No se pueden bajar (abajo) |

### Acantilados que no entraron

| Original | Por qué |
| --- | --- |
| Azure Window | El cliente quiere un arco con hueco y este escaneo no lo tiene: `sea_arch` sigue como estaba. Como pared tampoco sirve: 340 m en una lámina de 1024 |
| Cliff, de DJMaesen | Una sola pieza de 25 × 27 m y 10 de alto, en S: entera queda de 2,6 m de alto, y cortada deja caras abiertas que en la cantera se ven |
| White Cliffs of Dover | 37 m de costa en una lámina de 1024: un recorte de 8 m queda liso, con el mar pegado al pie |
| Projet Aaron, Rock Wall collection | Módulos de 1,7 m con los bordes pintados de claro; a los 7,6 m de una pieza se ven dibujados, no de piedra |
| Cliff Face, Modular Coastal Cliff Wall, Alaskan Cliff Rock 9 | No se pueden bajar (abajo) |

### Árboles y arbustos

Los árboles no pasan por `externo.ts`: los arma `trees.ts` (`found` en `trees.py`), con la corteza, el viento, la nieve, los niveles y la
imagen de lejos de los demás, y van en `ARBOLES` (`variantes.ts`) y al final de `VARIANTS`. El choque es un cilindro derecho: el tronco se
endereza (`bend`), y su perfil para el corte del hacha está en `knots_of` (`blood/nature/struck.blood`). Los
niveles lejanos se rehacen como tubos desde el eje de cada rama; reducidos, pegan una rama con otra. La imagen de lejos sale del último
nivel, engordado 3 cm: mirar la tira de ocho vistas (`*_impostor.webp`), que tienen que ser distintas, y el árbol a 200 m.

| Original que no entró | Por qué |
| --- | --- |
| Dead Trees Demo, las otras tres formas | El hacha y el punto marcado llegan, en el árbol más chico, a lo que en el modelo son 3,2 m: ahí tiene que haber un solo tronco, parado donde choca. Una se abre al pie, otra a 1,9 m y la tercera se arquea hasta 3 m del pie |
| Fir Tree 01, Pine Tree 01 | De 0,5 a 7 millones de triángulos, casi todo en ramitas sueltas: no se reducen, hay que armar la copa de nuevo con tarjetas. Crudos, son más ralos que los pinos de hoy, que ya usan ramas escaneadas de los mismos autores |
| Pine Tree, Spruce y Fir tree, de evolveduk | Copas de 500 a 2.600 triángulos con hojas enormes: peores que los de hoy a cualquier distancia |
| Photorealistic Bush | Una bola de cerco con hojas de 256 px; en el campo parece podada |
| Shrub 02, Shrub 03 | Yuyos ralos, de 0,3 a 1,5 m: no tapan a nadie, y el arbusto del mundo es para esconderse |
| Island Tree 02 | 3,4 m de alto con un tronco de un metro: no entra en el choque de ningún árbol del mundo |
| Dead Tree Trunk 02 | Ya es el tronco caído (`fallen_log`) |
| Realistic fir trees pack, Pine trees pack, Coniferous Forest Assets Pack | No se pueden bajar (abajo) |

### Elegidos de autos, camionetas, botes, barriles, postes y chatarra que no entraron

| Original | Por qué |
| --- | --- |
| destroyed Bus 01 | 12 a 14 m de largo (10 achicado). El mundo le deja a un auto 2,4 m libres alrededor y a una camioneta 2,9: pisaría árboles, rocas y el camino. Entrar pide cambiar la generación del mundo |
| Destroyed cars | Un depósito de 60 × 26 m en una sola malla con una lámina de 1024: a cada auto le tocan unos 8 cm por píxel |
| Svitzer Gelliswick | Un remolcador de 30 m |
| Electricity Pole | A los 9,3 m de los postes de la línea, el palo mide 45 cm de ancho y la cruceta 5 m; a su grosor real, queda de 6 m |
| Electrical Powerline Pole | De lejos tiene mejor silueta, pero de cerca el palo es más flaco y liso que el de siempre, y de lejos no baja de 2.500 triángulos (el actual, 40) sin romper la lámina. Horneado, lo largo y fino deja la lámina casi vacía |
| Trash Pile | Un tablero eléctrico de calle con cajas y bolsas: en el campo desentona, y se ve peor que la chatarra de siempre |
| Destroyed Car 03, Crashed Abandoned Car, Hudson Hornet, Plastic Barrel, Cans, Tires trash heap | No se pueden bajar (abajo) |

## Qué se retiró y por qué

Los PR 42 y 43 metieron unos 60 modelos sin mirarlos en el juego: las pruebas medían cajas y topes, no aspecto. El conversor de
entonces tenía cinco problemas, que el de hoy no repite (`tools/assets/test/externo.test.ts`):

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
| `hammer`, `metal_hatchet`, `torch` | Cabeza abajo en la mano. Volvieron bien puestos (arriba) |
| `stone_pickaxe`, `spear`, `machete` | Un bulto que tapa la pantalla, una lanza sin punta, una bayoneta estirada |
| `homemade_bomb`, `explosive_charge` (y sus íconos) | Textura derretida. Volvieron sanos (arriba) |

## Para sumar uno

1. Una entrada en `VARIANTES` de `tools/assets/src/variantes.ts` y, en el mismo orden, en `VARIANTS` de `blood/nature/trees.blood`: una
   prueba compara las dos.
   - `size`: la medida **real** en un eje. Es la única escala; nada se estira.
   - `turn`: giros hasta dejar el frente hacia -Z. `pick`: nodos, materiales o piezas sueltas, para sacar uno de un conjunto.
     `trim`: recorta el piso de un escaneo. `sink`: cuánto se entierra.
   - `bake`: para un escaneo crudo o con varios materiales. Si hace falta y no está, el conversor falla y lo dice.
   - Piedras: `bake: { stone: {} }` las lleva al gris, el liquen, la humedad y la veta de las del mundo. `skirt` les cierra el fondo; `open`,
     el lado que al escaneo le falta; `even` las centra por lo que asoma. Su choque (cilindros), la bola donde se apoyan las marcas de golpe
     y la zona del punto marcado se miden solos en la malla (`stones.ts` → `blood/sim/variant_rocks.blood` y `blood/nature/variant_balls.blood`).
   - Acantilados: `facade` toma un escaneo de una sola cara, le dobla las puntas y la cima hacia la ladera y le cierra los costados y el dorso;
     `cliff_size` (`blood/worldgen/cliffs.blood`) dice cuánto tiene que medir. Sus cajas salen a `blood/sim/variant_cliffs.blood`.
     Siempre con `remesh` (metros: 0,06, y 0,085 si el original es muy áspero).
   - `boxes`: su choque, si no entra en el de su base. Sale a `blood/sim/variant_boxes.blood`, y una prueba mide que las cajas sigan a la
     malla. Cambia el choque: cliente y servidor se actualizan juntos.
2. `AMON_ASSETS_SOLO=<nombre> bun tools/assets/src/build.ts variantes` (con `AMON_ASSETS_ANOTAR=1` la primera vez),
   `bun blood/gfx/pruebas/casos.ts` y la cuenta de `blood/gfx/glb_tests.blood`.
3. Mirarlo en el juego, de cerca, de lejos y en los cuatro biomas: `bun blood/scripts/vistas.ts <carpeta> --cosa <PropKind> --metros 3.5
   --bioma templado,arido,tundra,nieve`; `bun blood/scripts/riscos.ts` para los acantilados. Sin compilar: se copia un cliente armado, se
   pisa el `.glb` de la base con el nuevo y se pasa `--cliente <copia>`. Si no se ve mejor que el de siempre, no entra.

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

# `amon.gfx` · dibujo WebGL2

Reemplaza a Three.js. Está hecho a la medida de `client/src/render/`: lo que ese código no usa, acá no está.

| Archivo | Qué tiene |
|---|---|
| `math.blood` | `Vec3`, `Quat`, `Mat4`, `Frustum`, `Sphere`, `Box3`, `color(0xff8a3c)` |
| `geometry.blood` | formas simples y `Geometry` en CPU: unir, mover, pintar; `half` |
| `glb.blood`, `meshopt.blood` | lector de `.glb` → `Model` |
| `anim.blood` | `Figure` + `Action`: mezcla de animaciones |
| `shader.blood` | GLSL por trozos y `Piece` |
| `renderer.blood` | `Renderer`: texturas, buffers, mallas, materiales, sombras y el cuadro |
| `post.blood` | lo que va después de la escena: oclusión, niebla con volumen, reflejos, suavizado temporal, exposición, brillo, corrección de color (`Grade`) y números de la niebla baja (`Mist`) |
| `batch.blood` | lotes (`BatchedMesh`) |
| `shades.blood` | la sombra de las luces puntuales: seis mapas por luz, guardados de un cuadro al otro |
| `painting.blood` | texturas que pinta la placa antes de la escena (`canvas`, `paint`): el mar |
| `bounce.blood` | la grilla de luz que rebota: la sube, la funde y la cuenta que hacen los materiales |
| `assets.blood` | `Assets`: pedir y subir archivos de a poco |
| `demo/` | todo lo anterior junto, en una página |

Todo objeto de la GPU es un `u32`; 0 = ninguno. Las funciones que tocan la GPU piden `needs { amon.web.Gl }`. **Nadie llama a `amon.web.Gl` por su cuenta**: `Renderer` recuerda qué está puesto y una llamada suelta lo desincroniza.
En CPU las matrices son f64, como en Three.js (con el jugador a 4000 m del origen, en f32 el arma tiembla); a la GPU van en f32, ya restada la cámara.

## Un cuadro: quién llama a qué
```
integrador   assets.pump(mut r, 3.0)              pide, decodifica y sube hasta 3 ms
integrador   r.time = …; r.begin_frame(camera)    desde acá valen r.frustum, r.view y el recorte
cielo        r.light = Lighting { … }             sol, ambiente, niebla y exposición
cielo        r.aim_cascade(i)                     SOLO las cascadas que se redibujan en este cuadro
entidades    r.point_light(…)                     8 con las sombras en bajo, 14 en medio, 24 en alto o ultra
todos        r.push(Draw { … })                   en cualquier orden
integrador   r.end_frame()                        sombras → opaco → transparente → pases finales
```
**Luces puntuales.** `size` es el radio de la fuente: sin él, 1/d² quema en blanco lo que está pegado. `aim` la inclina para un lado. Con `shade` (un número propio) hace sombra: no pasa paredes, ni en la escena ni en el halo de la niebla. Les hacen sombra los `Draw` con `lamps: true`; el mapa se guarda y se rehace solo si la luz se corre o si alguien avisa con `r.stir_shades(lugar, radio)` que ahí cerca algo apareció, se fue o se movió. Potencias pensadas para la noche: de día hay que subirlas (`amon.entities.lamp_lift`).

`push` recorta por la esfera de la malla contra la cámara y contra cada cascada pedida, así que las cascadas se piden **antes** que cualquier `push`. Una cascada sin pedir conserva su mapa anterior.
Orden: primero lo opaco (por `order`, después por programa y material, de cerca a lejos), después lo transparente (por `order`, de lejos a cerca). Los números de hoy: cielo 10, río 19, mar 20, arma 50.
Un dibujo cuyo programa todavía se compila se saltea en ese cuadro (`r.waiting`). Para que no pase jugando, en la carga: `r.prepare(draw)` de todo lo que vaya a aparecer y `r.prime(ms)` en cada cuadro hasta que `r.unused_programs() == 0`; si no avanza, `r.finish_one()`. `prime` estrena cada programa con un triángulo que no pinta nada: en Windows el primer dibujo lo compila otra vez, para dos destinos, y traba medio segundo por material.
Las texturas que llegan jugando suben con `write_image_rows` y los `.glb` se leen de a una lista por paso (`GlbReader`). Jugando no se le pregunta nada a la placa (`getParameter`, `getError`): espera a que termine la cola.

`r.resize(ancho, alto, escala, parte)`: `parte` es cuánto del lado del canvas se dibuja de verdad. `r.width` y `r.height` son los de la escena; `r.out_width` y `r.out_height`, los del canvas.

## Imagen final
`r.set_quality(0 | 1 | 2)` antes de crear materiales (o `r.set_post(Post { … })`, para elegir pase por pase). Sin llamarla, en baja o si la placa no dibuja en RGBA16F, los materiales escriben el color terminado en el canvas.

| Pase | Qué hace | Cómo se apaga | GTX 1080 Ti a 1080p |
|---|---|---|---|
| escena | luz lineal en RGBA16F; MSAA 4× solo con `antialias` 2 | `samples: 0` | – |
| oclusión + 2 desenfoques | nivel 1: contacto simple a media resolución; 2: horizontes (GTAO) a media; 3: entera. Los dos últimos suman la sombra corta del sol | `contact_samples: 0`, `horizons: 0` | 0,24 ms |
| niebla con volumen + 2 desenfoques | a media resolución, 8 pasos en alta y 14 en ultra, contra el mapa de sombra; suma el halo de las luces puntuales con dos muestras de sombra y descarta las de aporte despreciable | `volume: 0` | 0,34 ms |
| reflejos | a media resolución, un rayo por punto liso (rugosidad menor a 0,5) | `reflections: 0` | 0,05 ms |
| unión | escena × oclusión + reflejos + niebla | sola, si no hay ninguno de los de arriba | 0,12 ms |
| suavizado temporal | proyección corrida, historia buscada con la profundidad y recortada por los vecinos; si la escena tiene menos píxeles que el canvas, los completa | `temporal: false` | 0,23 ms |
| exposición | un píxel que se acostumbra de a poco, de 0,78 a 1,18; con el cuadro lleno de luz baja hasta 0,3. En alta y ultra, no con `volumetrics` | `adapt: false` | 0,03 ms |
| desenfoque de fondo | al apuntar (`r.aim`), lo que está bastante más lejos que lo apuntado se ablanda; el centro, el arma y lo cercano quedan nítidos. Solo con el efecto de cámara en alta y ultra, no con `volumetrics` | `backdrop: false` | – |
| desenfoque al girar | promedia a lo largo de lo que se corrió la cámara en `SHUTTER` segundos, buscado con la profundidad como el suavizado temporal. Lo que va en la mano no entra. Con la cámara quieta no se dibuja | `motion: false` | – |
| brillo | de 1/4 a 1/64 | `bloom: false` | 0,04 ms |
| final (+ FXAA) | nitidez, viñeta, curva ACES, `Grade`, sRGB | `fxaa: false` | 0,08 ms |
| efecto de cámara | otro programa del pase final (`FILM`): grano, colores que se separan en las esquinas y más viñeta. Apagado corre el de siempre | `film: false` | – |

`post_of(settings)` traduce `r.settings` a estos pases y `set_settings` los cambia en vivo: se sueltan los búferes y se rehacen en el cuadro siguiente. Los programas de los materiales no se rearman (los niveles van en el bloque `Frame`: `shadowFx`, `screenFx`), salvo al pasar a la calidad baja o salir de ella. `volumetrics` solo enciende la niebla con volumen (`volume`): la exposición y el fondo dependen de la calidad general (`high_tier`: alta/ultra; en personalizada, sombras, oclusión o reflejos en 2 o más). Las nubes también siguen la calidad general (`sky_steps`: 4, 6, 8 y 12 tramos; en personalizada manda `shadows`), con una sola muestra de luz y la octava más fina solo en ultra.

**Segundo destino (`surface`).** Con `antialias` distinto de 2, la escena escribe además normal, rugosidad y cuánto es sol y cuánto espeja. Lo llena solo todo `.Standard`. Un `.Raw` tiene que terminar con `tonemapping_fragment` (si no, WebGL rechaza el dibujo); si es transparente y quiere reflejos, llama antes a `setSurface( normalDeLaCámara, rugosidad )` y escribe profundidad, como el agua. Con MSAA no hay reflejos en pantalla ni sombra corta: queda el cielo.

**Recorte de hojas.** `alpha_to_coverage` sirve igual sin MSAA: el alfa se toma como probabilidad de pintar y lo junta el suavizado temporal. Con `prepass`, además, primero se dibuja solo la profundidad con ese mismo recorte y después la luz con `EQUAL`, una vez por píxel: en un bosque es la tercera parte. Los dos programas comparten los vértices letra por letra (`invariant gl_Position`); lo que recorte un material tiene que estar en los trozos del fragmento de los dos (`PREPASS_DEPTH`).

- `r.grade` y `r.mist` son los números del aspecto; valen desde el próximo cuadro. `r.ground` es la altura del suelo alrededor de la cámara: ahí se apoyan los bancos de niebla.
- La bruma de lejos (`FOG_PARS_FRAGMENT`) se come más el azul que el rojo (`AIR_BITE`) y brilla hacia el sol (`airGlow`); de muy lejos da el color del cielo en esa dirección. Cuánta hay sale de `nature/sky.blood` (`FAIR_AIR`); `nature_tests.blood` cuida que a 300 m se siga viendo a una persona.
- Los materiales entregan luz lineal: nada de curva ni sRGB propios. Un `.Raw` termina con `tonemapping_fragment` y `colorspace_fragment`, que ya saben si hay pase final.
- `tone_mapped: false` (carteles, brillos) conserva su color: se le aplica la inversa de la curva.
- El alfa que escribe lo opaco es la parte de la luz que es ambiente (`ambientShare`, 0 a 1). Un `.Raw` que quiera sombras de contacto la asigna antes de `tonemapping_fragment`.
- `skyReflection(vec3 dir, float roughness)`: el cielo que refleja una superficie, con `dir` en el mundo. Está en todo material `.Standard`; en un `.Raw`, con `#include <sky_lookup>`. Lo liso (rugosidad menor a 0,7) ya lo usa solo.

## Material con trozos propios
```blood
let m = r.material(Material {
    name: "suelo", roughness: 0.95, sky_fog: true
    textures: [ExtraTexture { name: "groundColor", texture: t }]
    uniforms: [Uniform { name: "groundTint", size: 3, values: tint }]      // 24 números = vec3[ 8 ]
    pieces: [
        replace_piece("pars_vertex", "attribute vec4 matA; varying vec4 vMatA;"),
        after_piece("begin_vertex", "vMatA = matA;"),
        replace_piece("pars_fragment", "varying vec4 vMatA; uniform sampler2DArray groundColor; uniform vec3 groundTint[ 8 ];"),
        replace_piece("map_fragment", "diffuseColor.rgb = …;"),
    ]
})
r.set_uniform(m, "groundTint", tint)
```
Los trozos se llaman como en Three.js, así que un `patch(v, '#include <x>', …)` de hoy es un `Piece` con `at: "x"`:
- **Declaraciones** (vacíos, para uso propio): `pars_vertex` y `pars_fragment`. Reemplazan a los cambios sobre `common` y `clipping_planes_pars_fragment`; `pars_fragment` va después de la niebla y la luz, puede usar `vFogRay`, `skyColor()` y demás.
- **Vértices**, en este orden: `uv_vertex`, `color_vertex`, `batching_vertex`, `beginnormal_vertex` (define `objectNormal`), `morphnormal_vertex`, `skinbase_vertex`, `skinnormal_vertex`, `defaultnormal_vertex`, `normal_vertex`, `begin_vertex` (define `transformed`), `morphtarget_vertex`, `skinning_vertex`, `project_vertex` (define `mvPosition`), `worldpos_vertex`, `shadowmap_vertex`, `fog_vertex`.
- **Fragmentos**: `map_fragment`, `color_fragment`, `alphatest_fragment`, `roughnessmap_fragment` (define `roughnessFactor`), `metalnessmap_fragment` (`metalnessFactor`), `normal_fragment_begin` (`normal`), `normal_fragment_maps`, `emissivemap_fragment`, `lights_physical_fragment`, `lamp_shadow_pars_fragment` (`getLampShadow`), `lights_fragment_begin`, `lights_fragment_end`, `aomap_fragment`, `opaque_fragment`, `tonemapping_fragment`, `colorspace_fragment`.
- **Sombra**: usa los mismos cambios de vértices (el viento mueve también la sombra), con `DEPTH_PASS` definido, y ninguno de fragmentos. Para recortarla con algo propio: `depth_pars_fragment` y `depth_fragment`.

Un nombre mal escrito deja el material sin dibujar y sale en la consola; `material_source(m, 0, false)?` lo prueba en un test.

Ya están declarados en los dos shaders, **no hay que repetirlos**: `time`, `noiseMap`, `cameraPosition`, `viewMatrix`, `projectionMatrix`, `drawColor`, `drawExtra`, `viewportHeight`; en vértices, además, `modelMatrix`, `modelViewMatrix`, `normalMatrix`, `position`, `normal`, `uv`, `instanceMatrix`. Diferencias con lo de hoy: `directionalLights[ 0 ].color` y `.direction` son `keyLightColor` y `keyLightDirection` (espacio de la cámara); `cascadeShadow` sigue; los mapas de rugosidad, metal y oclusión son uno, `ormMap`; `FOLIAGE_NORMAL` es `soft_normal: true`. Valen `attribute`, `varying`, `texture2D` y `gl_FragColor`. GLSL ES 3.00 no mezcla `int` con `float`: `1.0`, no `1`.

`kind: .Raw` = shaders enteros propios (cúpula, agua), con `#include` de cualquier trozo: para la salida (ver «Imagen final»), `tonemapping_pars_fragment` arriba y `tonemapping_fragment` + `colorspace_fragment` al final; para la niebla, `fog_pars_vertex`/`fog_vertex` y `fog_pars_fragment` (trae `skyColor()` con `sky_fog: true`; sin niebla, `sky_lookup`).

## Mallas y copias
```blood
let mesh = r.geometry(box_geometry(1.0, 1.0, 1.0), TRIANGLES)
let many = r.instanced(mesh, 256)                 // una matriz por copia
matrix.push(mut data)                             // 16 f32 al final de la lista
r.set_matrices(many, data)                        // memoria nueva cada vez; si no cambió nada, no llamarla
r.push(Draw { mesh: many, material: m, cull: false, cast: CAST_ALL })
r.push(Draw { mesh: near_list, material: m, visible: false, cast: 3 })   // solo sombra, cascadas 0 y 1

let place = r.vertices_f32(data)                  // datos propios por copia
let grass = r.with_copies(blade, [Attribute { location: attribute_location("place") ?? 0, buffer: place, size: 4, divisor: 1 }])
r.set_copies(grass, count)
```
Atributos con lugar: `position normal uv color skinIndex skinWeight sway instanceMatrix morphPosition morphNormal matA matB place tint kindYaw bank extraA extraB extraC` (la tabla `ATTRIBUTES`; uno nuevo se avisa a quien integra). `matA` y `place` comparten el 11, `matB`, `tint` y `kindYaw`, el 12: no pueden ir juntos.

Terreno que llega de un Worker, sin copiarlo a WASM: `r.vertex_space(bytes)` por atributo una sola vez, `r.mesh(MeshSpec { … })`, y en cada baldosa `r.write_blob(buffer, 0, blob, from, bytes)` + `r.set_sphere(mesh, …)`.

Lotes (piezas): `r.batch(false)` por material y `r.batch(true)` (solo posición) para la sombra → `batch_shape`, `batch_add`, `batch_move`, `batch_show(…, None)` para esconder, `batch_remove` → `Draw { batch, material, cast }`. El material del lote de sombra es un `.Basic` cualquiera, con `visible: false`.

Carteles y puntos: `kind: .Sprite` sobre `quad_geometry()`; tamaño en la escala de `matrix`, giro en `extra[0]`, opacidad en `color[3]`, textura en `map`. `kind: .Points` con malla `POINTS` y tamaño en metros en `extra[0]`. Líneas: `kind: .Basic` con malla `LINES`.

El arma en la mano: `Draw { front: true, receive: false, cull: false, order: 50 }`. Una segunda forma de la misma malla: `r.with_morph(mesh, position, normal)` y `Draw.morph`. La cuerda del arco: `r.renew_f32(r.buffer_of(mesh, 0), data)`.

Lo que cambia seguido va con `renew_f32` (o `set_matrices`), nunca con `write_f32` encima: en Windows el navegador da por quieto al buffer que se usó tres veces sin cambios, y desde ahí cada escritura pasa por una copia que la placa espera. En el bosque eran 3 de los 10 ms. `write_f32` y `write_blob` son para lo que se carga una vez. `simulado.ts` avisa si uno se reescribe en cada cuadro.

## Sombras
```blood
r.set_cascades(2048, [CascadeSpec { half: 14.0, radius: 2.2, bias: -0.00006, normal_bias: 0.03 }, …])   // una vez
r.aim_cascade(0)                                                  // cada cuadro que toque, después de `begin_frame`
r.push(Draw { mesh, material, cast: CAST_ALL })                   // bit i = cascada i
```
`shadows` 0 y 1: borde fijo de 5 muestras. 2 y 3: cuatro cascadas y penumbra según la distancia a lo que tapa (`shadowDepth`, la unidad 20: una copia de las cascadas cercanas a un cuarto de lado, `SeekMap`, que se rehace con cada una). Leer salteado en el mapa entero, que no entra en la caché de la placa, costaba 1 de los 7,5 ms del bosque. El bit 2 de `cast` vale de la tercera cascada en adelante. `cascades_of` está en `nature/sky.blood`.
Todas van en un arreglo de texturas de profundidad. Se dibujan las caras de atrás, salvo `shadow_side`.

## Cargar un modelo
```blood
let id = assets.model("models/trees/pine_a.glb", ModelOptions {})
// más adelante, cuando `assets.stage(id) == .Ready` (o `.Failed`: poner una forma simple)
let tree = assets.take(id)
let lod = tree.model.node("LOD0") ?? 0
for part in tree.model.parts(lod) {
    let p = tree.model.meshes[part.mesh].primitives[part.primitive].clone()
    let look = tree.materials[p.material ?? 0].clone()            // con sus texturas; acá se le suman `pieces`
    let mesh = r.instanced(tree.meshes[part.mesh][part.primitive], 256)
    let material = r.material(move look)
}
```
`ModelOptions`: `gpu: false, keep: true` para lotes y para el brazo (geometría en CPU con `Model.geometry`); `shared: true` para armas y piezas, que comparten texturas (las que se llaman igual y pesan lo mismo). En los árboles `COLOR_0` es el atributo `sway`. `assets.picture(path, size)` + `Picture.pixels()` da los píxeles de una imagen; `assets.file("manifest.json")`, los bytes.
Quien recibe `amon_fetched` y `amon_image` pregunta `assets.owns(id)` y se los pasa a `assets.fetched` y `assets.image`.

## Animar un esqueleto
```blood
let f = Figure.new(model)                                          // uno por jugador; el `Model` es de todos
let walk = f.add(Action { clip: model.clip("walk") ?? 0, weight: 0.0, playing: true })
f.actions[walk].weight = 1.0                                       // cada cuadro: pesos y velocidades
f.update(model, dt)                                                // mezcla en `f.local`
f.local[spine].rotation = lean.mul(f.local[spine].rotation)        // retoques a mano, antes de `solve`
f.solve(model)                                                     // `f.world`, respecto del cuerpo
let bones = r.bones(f, model, skin)
r.push(Draw { mesh, material, matrix: Mat4.at(position, yaw), bones, cull: false, cast: CAST_ALL })
```
`Clip.only` recorta un clip a algunos nodos (`aim` de la cintura para arriba). Algo en la mano: `Mat4.at(position, yaw).mul(f.world[hand]).mul(grip)`.

## Pruebas
- `AMON_ASSETS=$PWD/assets AISLADO="gfx web" blood/scripts/blood.sh test gfx` compara la matemática, los 87 modelos y la mezcla de animaciones con valores de Three.js. `AMON_ASSETS` hace falta en la copia aislada. Los valores se rehacen con `bun blood/gfx/pruebas/casos.ts`.
- `bun blood/gfx/pruebas/simulado.ts` corre la demo contra un WebGL2 de mentira que revisa cada llamada, y compila todos los shaders si encuentra `glslangValidator` (`GLSLANG=ruta`). Falla si un cuadro en régimen pide memoria. `CALIDAD=0|1|2|3` elige los pases (3 = la alta con MSAA) y `SIN_FLOTANTES=1` prueba la vuelta atrás. `ci-local` corre las cuatro calidades; al tocar un pase o `web/puente/gl.ts`, corrélo antes.
- `bun blood/nature/pruebas/simulado.ts` (cielo, árboles, pasto y lluvia sobre un mundo de verdad: `escena.txt`) y `bun blood/entities/demo/simulado.ts` usan ese mismo WebGL. Van en `ci-local` con la calidad de siempre; al tocar `nature/`, corrélo también con `CALIDAD=0`, `CALIDAD=2` y `SIN_MODELOS=1`. Si cambia la firma de algo que la escena llama, se cambia ahí en el mismo PR.
- `bun blood/gfx/demo/correr.ts` abre la demo en Chrome y deja la captura; con `--servir`, solo la sirve (`?calidad=0|1|2`).
- En la consola, todo lo de acá empieza con `[gl]`; un shader que no compila muestra las líneas alrededor del error.

La parte de luz de `shader.blood` y la tabla `dfg.blood` son adaptaciones de Three.js r188 (licencia MIT, © three.js authors).

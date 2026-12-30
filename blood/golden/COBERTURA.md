# Qué cubren los casos generados

`bun blood/golden/gen/todo.ts` los rehace, `--comprobar` falla si no coinciden con lo que da hoy el generador y `--detalle` cuenta los de cada función. Van aparte los de cada autor (`*-extra`, `interop-*`).

Contra quién se compara:
- `protocol`, `sim`, `game` y los demás: el TypeScript congelado de `shared/`.
- `worldgen`: el mundo ya no es el del TypeScript. Los casos los da el mismo código de Blood compilado a WebAssembly (`blood/mundo`) y las pruebas los comparan con el nativo: dicen que da igual en las dos máquinas y que nadie lo cambió sin querer, no que esté bien. Que esté bien lo miran `worldgen/*_tests.blood`.
- `sites-extra`: el servidor de TypeScript puesto sobre el mundo de Blood. Hoy todos los sitios tienen edificio, así que coinciden cuántas cajas y recicladores hay y su vida, no el lugar.
- `sector-hashes.json`: 64 sectores de dos mundos en nativo, WASM y Chromium. Los rehace `bun blood/golden/navegador/correr.ts --guardar`.

| Módulo | Casos | Por función |
|---|---|---|
| `worldgen` | 7875 | create_world 5 · sites_of 5 · height_at 2045 · water_level_at 2025 · forest_at 2425 · find_spawn 185 · generate_sector 289 · generate_tile 50 · ground_from_heights 822 · hash_sector 24 |
| `protocol` | 8347 | encode_client 533 · decode_client 2506 · ClientMessage.id 44 · encode_server 1292 · decode_server 3920 · utf16_len 52 |
| `sim` | 4342 | jump_speed 1 · player_height 2 · eye_height 2 · player_flags 64 · restore_player 64 · step_player 2277 · ray_between 40 · ray_from_view 40 · raycast_world 725 · raycast_player 320 · reset_hit 2 · create_projectile 12 · step_projectile 223 · projectile_ray 70 · sweep_projectile 424 · prop_collider 65 · prop_collider_at 11 |
| `game` | 11476 | item_def 48 · places 50 · heal_of 50 · recipe_of 50 · recycle 48 · weapon_of 50 · ranged_of 50 · is_firearm 50 · piece_def 25 · build_tier_of 25 · explosive_def 25 · piece_max_hp 100 · piece_cost 100 · material_cost 100 · can_upgrade 400 · repair_cost 536 · decay_damage 200 · container_slots 29 · open_slots 29 · workbench_level_of 29 · tier_rank 4 · is_slot 9 · create_inventory 5 · create_starter_inventory 2 · resource_def 11 · gather_hit 440 · resource_hp_byte 88 · count_item 58 · is_empty 53 · add_item 60 · add_all 60 · take_item 109 · take_from_slot 57 · set_loaded 25 · move_item 170 · transfer 190 · transfer_all 59 · apply_transfer 254 · Random.next 40 · fill_scrap_crate 40 · step_oven 130 · step_recycler 109 · knows_recipe 40 · enqueue 170 · learn 169 · step_craft 81 · cancel_craft 78 · cancel_all 76 · compute_damage 192 · compute_piece_damage 432 · apply_spread 150 · create_fire_state 90 · select_slot 165 · tick_fire 165 · start_reload 165 · try_fire 165 · try_swing 165 · explosion_player_damage 27 · explosion_piece_damage 270 · piece_colliders 191 · piece_collider 125 · distance_to_piece 125 · piece_volumes 75 · shapes_overlap 125 · flat_distance_to 111 · socket_transform 386 · nearest_socket 201 · can_afford 184 · pay_for 184 · Structures.of 172 · Structures.rests_on 688 · Structures.add 160 · Structures.remove 232 · Structures.at 265 · validate_placement 992 · claim_at 134 · can_place_cupboard 134 · upkeep_per_hour 53 · upkeep_seconds 92 · pay_upkeep 145 · is_kept 135 |

## Sin casos
- `globals_to_bytes` y `world_from_bytes`: el formato es propio de Blood. La prueba manda cada mundo ida y vuelta y repite sobre la copia los casos de `create_world` y `generate_sector`.
- `Structures.new` y `Structures.legacy`: las usan todos los de `Structures`; los casos de golden usan `legacy` (reglas del TypeScript congelado, sin apoyo lateral).
- Lo que TypeScript rechaza con una excepción y la firma de Blood no puede decir: sector fuera del mundo, tamaño de mundo desconocido, pieza u objeto que no existe en funciones que devuelven una definición.
- Mensajes de servidor de más de 1 MB: el archivo pasaría su tope.
- El único `x` donde `Math.round(x)` y `(x + 0.5).floor()` no coinciden (0,49999999999999994): CONTRATOS.md fija la segunda forma.

## Donde Blood se aparta a propósito
El TypeScript quedó congelado en la etapa 2. Los archivos de `casos/` no cambian: siguen diciendo qué hace él. Lo que acá es distinto se cuenta justo y tiene prueba propia:
- **Protocolo 4** (`config_tests`): TypeScript sigue en el 2.
- **Objetos 48 a 53, piezas 66 a 74 y acciones 11 a 14** (tarjetas y botín militar): 20 casos de `protocol` decían que esos números se rechazan (4 de `encode_client`, 11 de `encode_server`, 2 y 3 de las lecturas). Se reconocen por el número (`is_new_client`, `is_new_server`) y se exige que sean esos y ninguno más. Lo que valen, con los mensajes 93 y 94, en `protocol/departures_tests.blood`.
- **Bit 128 de `PlayerFlag`** (antorcha prendida): 3 casos de `protocol` decían que un estado con ese bit y sin el 64 se rechaza (2 de `encode_server` y 1 de `decode_server`). Se reconocen igual, y lo que vale está en `departures_tests.blood`.
- **`fill_scrap_crate`**: después de lo de siempre puede salir un fusible. Los casos se corren contra esa primera parte (`scrap_and_bonus`), y la caja entera, en `game/loot_tests.blood`.
- **`validate_placement`**: cerca de una sala cerrada contesta `NOT_AUTHORIZED` (ningún caso tiene una sala: se prueba en `game/cards_tests.blood`). Además, en Blood un piso (`FLOOR` o `FLOOR_TRI`) encastra sobre una `HALF_WALL` sola en sockets 4 y 5 (el TypeScript congelado devolvía `NO_SNAP`); los casos correspondientes de `game.txt` y `game-extra.txt` verifican que TS esperaba `NO_SNAP` y que Blood devuelve un encastre válido, y el comportamiento completo está en `game/building_tests.blood`, `client/placement_tests.blood` y `server/game/build/build_tests.blood`.
- **`Structures`**: en Blood un `FLOOR` o `FLOOR_TRI` también se apoya en el costado de una pared vertical que toque su borde a la altura del piso (`80 %`), además de los encastres de punta; el TypeScript congelado solo miraba los encastres. Los casos de `game.txt` y `game-extra.txt` se siguen comparando con las reglas de TypeScript usando `Structures.legacy()`, y el apoyo lateral se prueba en `game/building_tests.blood` y `server/game/build/build_tests.blood`.

## Con qué precisión
- Sin seno, coseno, tangente ni `hypot` de por medio: f64 exacto. Es todo `worldgen` (biomas incluidos) y `protocol`, los proyectiles y las cuentas de `game`.
- Con ellos (pasos del jugador, rayos contra el mundo, formas, encastres, dispersión): igual después de redondear a f32, y 0 si da menos de 1e-9. La biblioteca de Blood y la de JavaScript difieren en 1 o 2 ulp: 83 de 545 senos probados.
- `Structures.remove`: qué cae, sin mirar el orden. `pay_upkeep` y `upkeep_per_hour`: una cantidad 0 es lo mismo que nada.

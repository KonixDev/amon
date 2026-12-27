# Jugadores simulados

Clientes sin gráficos que hablan el protocolo real y predicen su cuerpo con `stepPlayer`, igual que el juego. Sirven para probar de punta a punta y para medir el servidor. Juegan con las reglas y no usan comandos de administrador.

```sh
AMON_NO_CLIENT=1 bun server/src/main.ts --port 31234 --seed 7 --kit prueba --data /tmp/amon-bots   # en una terminal
bun run bots --url ws://127.0.0.1:31234/ws --count 20 --seconds 60 --mode mixto --pid <pid> --json salida.json
```

Contra el servidor Blood, los bots tienen que saberlo (su mundo es otro): `AMON_SERVIDOR=<binario> bun run bots --url …`.

| Opción | Por defecto | |
|---|---|---|
| `--url` | `ws://127.0.0.1:28900/ws` | |
| `--count`, `--seconds` | 20, 60 | |
| `--mode` | `mixto` | `quieto`, `caminar`, `juntar`, `construir`, `pelear`, o `mixto`: de cada cinco bots, uno de cada uno |
| `--json` | – | guarda el informe entero |
| `--pid` | – | proceso del servidor: memoria y CPU (`ps`; en Windows, `Get-Process`) |
| `--password`, `--seed` | vacía, 1 | clave del servidor; semilla de las decisiones de los bots |

Sale con 0 si entraron todos y no se cortó ninguno. Con Ctrl+C termina antes e informa igual.

## Cómo leer el informe
- **Bytes/s:** contenido de los mensajes, sin las cabeceras de WebSocket ni TCP.
- **Correcciones:** veces que un `Snapshot` no coincidió con lo predicho por más de 0,1 mm, como las cuenta el cliente. No se cuentan la espera del suelo al entrar ni la reaparición. Una pieza que aparece encima de un bot sí puede sumar una.
- **Latencia:** ida y vuelta de `Ping`, uno por segundo. El servidor lo contesta sin esperar al paso.
- **Acciones:** respuestas (`ActionResult`) por tipo y código. No se emparejan con el pedido, porque un rechazo puede llegar antes que acciones anteriores; los bots deciden por el efecto (`Inventory`, `BuildAdd`, `ResourceState`).
- **Servidor:** el `step` de `GET /info`. Lo que no se puede saber es `null` («sin dato»), nunca 0.
- **Llegaron tarde (`lateSteps`):** pasos que el proceso de los bots no dio a tiempo. Si no es cerca de 0, el límite es la máquina de los bots y no el servidor.

## Lo que hay que saber
- El servidor va con `--kit prueba`: con el equipo normal nadie tiene plano ni pistola, y `construir` y `pelear` no hacen nada. Ese equipo trae 1000 de madera, así que se construye desde el arranque.
- Todos los bots corren en un proceso y comparten el terreno generado; las piezas y los árboles talados son de cada uno.
- En un mapa grande aparecen repartidos por la costa, que es el caso liviano para el servidor: cada uno ve a pocos. `pelear` camina hacia el bot más cercano del proceso cuando no ve a nadie; es lo único que saben por fuera del protocolo.
- El test (`bun test tools/bots`) levanta el servidor real con una partida guardada que ubica a cada jugador, así no depende de en qué costa aparecen.

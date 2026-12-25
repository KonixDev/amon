# AMON

Supervivencia multijugador en primera persona, en un archipiélago frío del Atlántico Sur. En construcción: por ahora hay mundo determinista, protocolo y un servidor que muestra el mapa.

```sh
bun install
bun start          # http://localhost:28900 y las IP de la red local
```

`AMON_SEED`, `AMON_SIZE` (2048, 4096 u 8192), `AMON_PORT`, `AMON_NAME` y `AMON_MAX_PLAYERS` cambian la partida.

| Comando | Qué hace |
|---|---|
| `bun run dev` | servidor con recarga |
| `bun test` | tests |
| `bun run typecheck` | tipos |
| `bun run build` | construye el cliente |
| `bun run test:browser` | compara el mundo en Bun y en Chromium (una vez: `bunx playwright install chromium`) |

Qué es el juego: [docs/DISENO.md](docs/DISENO.md). Contratos entre módulos: [docs/CONTRATOS.md](docs/CONTRATOS.md).

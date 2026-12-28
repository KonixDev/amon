# AMON

[Español](README.es.md)

**AMON** is an open-source, first-person multiplayer survival game set in a cold, abandoned archipelago in the South Atlantic.

Built in [Blood](https://github.com/anomalyco/blood) — compiling to a native authoritative server and a WebAssembly + WebGL2 client with zero external rendering engine — it streams deterministic 2–8 km procedural worlds in 64×64 m sectors, complete with four biomes, monuments, caves, wildlife, armed AI guards, crafting, modular base building, and real-time bounce lighting.

![AMON archipelago vista](docs/capturas/world-vista.webp)

## Screenshots

| First-person exploration & landmarks | Abandoned rail station monument |
| --- | --- |
| ![First-person rifle at plane crash landmark](docs/capturas/plane-crash.webp) | ![Rail station monument](docs/capturas/rail-station.webp) |

| Base interior & real-time bounce lighting | Procedural caves |
| --- | --- |
| ![Player base at night with furnaces and lantern](docs/capturas/base-night.webp) | ![Exploring a cave by torchlight](docs/capturas/cave-torch.webp) |

![Procedural 4×4 km archipelago map](docs/capturas/map-overview.webp)

## What's implemented today

All active development lives in [`blood/`](blood/README.md). The game currently includes:

- **Deterministic procedural worlds** (`2048`, `4096`, or `8192` m) generated identically on the native server, WASM, and Chromium from a single seed. Unchanged 64×64 m sectors cost zero bytes over the network.
- **Four biomes**: temperate, arid, tundra, and snow — each with distinct terrain materials, vegetation species, weather, lighting, and resource distribution.
- **Monuments, landmarks & caves**: lighthouse, fuel stop, rail station, meat plant, quarry, radar base (radiation + high-tier loot), trading post (with contracts), nine smaller landmarks (shipwreck, plane crash, fishing cove, watchtower, homestead, chapel, checkpoint, radio mast, sawmill), and carved underground caves.
- **Keycard puzzles & world events**: green, blue, and red card rooms with fuses and timed switches; supply-drop aircraft, smoke signals, and locked crates.
- **Wildlife & armed guards**: deer, boars, wolf packs, and bears (`blood/fauna/`); monument guards that patrol, hear, take cover, and call squads (`blood/guards/`).
- **Survival, gathering & crafting**: health, hunger, thirst, bleeding, radiation, and body temperature (biome, weather, wetness, clothing, shelter, fire); tools, hit-marker gathering, campfires, furnaces, tier 1–3 workbenches, blueprints learned with scrap, and recyclers.
- **Base building & raiding**: modular pieces (square/triangular foundations, walls, half-walls, frames, floors, roofs, stairs, doors) across four tiers (`twig → wood → stone → metal`), structural stability, tool cupboard authorization and upkeep, code locks, storage crates, sleeping bags, lanterns, and explosives.
- **First-person combat, teams & audio**: melee tools, bow, crossbow, homemade pipe pistol & SMG, 9 mm pistol, shotgun, bolt-action rifle, and assault rifle with rigged first-person animations; sliding and mantling; teams with shared map markers (`G`) and pings; recorded positional audio (surface-aware footsteps, wildlife, ambient beds, gunshots, impacts).
- **Custom WebGL2 renderer in WASM**: PBR materials, cascaded sun shadows, physical sky, rain/snow/fog, animated ocean and shoreline surf, real-time voxel bounce lighting (`blood/bounce/`), and automatic resolution scaling with temporal antialiasing.
- **Persistence & LAN play**: 30 Hz authoritative server with SQLite (WAL + hourly rotating backups), binary WebSocket protocol, and plain HTTP LAN access on port `28900`.

### Current limitations

- **In-game UI language**: all visible in-game strings are currently in Rioplatense Spanish, centralized in `blood/ui/textos.blood` and `blood/server/texts.blood` to make future localization straightforward.
- **Networking**: play locally or over LAN / direct IP (`28900`); there is no public server directory yet, no accounts (local per-server identity key), no voice chat, and no vehicles.
- **Desktop installer**: `desktop/` currently wraps the frozen TypeScript reference build for Windows x64 (unsigned).

## Quick start (Blood — full game)

### Prerequisites

- [Bun](https://bun.sh/) `1.5.0`
- **Blood `0.0.23`** from [anomalyco/blood releases](https://github.com/anomalyco/blood/releases) (put the binary on `PATH`, at `~/.blood/toolchains/0.0.23/blood`, or point `AMON_BLOOD=/path/to/blood`)
- **Clang 16+** and **`wasm-ld`** (e.g. `brew install lld` on macOS, `apt install clang-18 lld-18` on Ubuntu — see [`.github/workflows/ci.yml`](.github/workflows/ci.yml))

### Build and run locally

```sh
bun install

# 1. Build the WebAssembly + WebGL2 client into blood/dist/client/
bun blood/scripts/build.ts

# 2. Compile the native server
blood/scripts/blood.sh build amon.server.main -o dist/amon-server

# 3. Start the server (serves the client at http://localhost:28900 and LAN IPs)
AMON_CLIENT=blood/dist/client ./dist/amon-server --data ./data
```

Open `http://localhost:28900/` in a WebGL2-capable browser (Chrome/Chromium recommended).

Useful URL parameters while exploring:
- `/?volar=1` — free-fly camera mode
- `/?benchmark=1` — deterministic 12-segment rendering benchmark

Typecheck and run the Blood test suite:

```sh
blood/scripts/blood.sh check
blood/scripts/blood.sh test
```

See [`blood/README.md`](blood/README.md) for rendering details, benchmarks, visual demos, and asset workflows.

## Quick start (TypeScript reference — Bun only)

If you want to try the earlier stages 1–2 prototype without installing Blood or LLVM:

```sh
bun install
bun start          # http://localhost:28900 (and LAN IPs)
```

> Note: `shared/`, `server/`, and `client/` are **frozen** as the stages 1–2 reference (gathering, crafting, building, combat, SQLite saves) and serve as the golden-test baseline for Blood. They do not include stage 3 features (biomes, monuments, caves, wildlife, guards, survival temperature, or the custom Blood WebGL2 renderer).

## Server configuration & admin commands

On first start, the server creates `data/server.json` with a random seed, `data/world.sqlite`, and hourly rotating backups in `data/backups/` (5 kept).

Key options in `server.json`:
- `name`, `port` (`28900`), `maxPlayers` (`50`), `password`
- `seed`, `size` (`2048`, `4096`, or `8192` — cannot be changed for an existing save)
- `pvp`, `gatherRate`, `dayLength` (minutes per in-game day), `kit` (`normal` or `prueba`), `upkeep`, `admins`
- Blood server extras: `guards` (`true`/`false`), `events`, `dropMin`/`dropMax`, `crateMin`/`crateMax`, `eventSpeed`

Flags: `--port`, `--data`, `--name`, `--seed`, `--size`, `--day-length`, `--kit`, `--guards` (Blood).
Environment variables: `AMON_SEED`, `AMON_SIZE`, `AMON_PORT`, `AMON_NAME`, `AMON_MAX_PLAYERS`, `AMON_KIT`, `AMON_DATA`, `AMON_GUARDS` (Blood), `AMON_CLIENT` (Blood).

Console commands (or in chat prefixed with `/` for admins): `players`, `say <message>`, `save`, `time <hour>`, `give <player> <item> [amount]`, `kick <player> [reason]`, `ban <player> [reason]`; on the Blood server also `tp <player> <x> <z>`, `tp <player> <site> [meters]`, `guards [site]`, and `event drop <player>`. Console also supports `stop`.

## Repository structure

```text
blood/          Active game in Blood: worldgen, sim, game, server, client (WASM), WebGL2 renderer, UI, fauna, guards, caves, bounce lighting, golden tests
assets/         Processed models, textures, audio, fonts, UI, manifest.json, and CREDITOS.md
tools/          Asset pipeline (Blender + glTF-Transform), E2E suite, benchmarks, worldgen browser hash checks, simulated bots
docs/           Design specification (DISENO.md), module contracts (CONTRATOS.md), and README screenshots
shared/         Frozen TypeScript reference (stages 1–2): config, worldgen, protocol, sim, game
server/         Frozen TypeScript reference server (Bun + SQLite)
client/         Frozen TypeScript reference client (Three.js + Preact)
desktop/        Windows Electron wrapper for the TypeScript reference build
scripts/        Local CI runner (scripts/ci-local.sh)
```

For architecture and module contracts, see [`docs/DISENO.md`](docs/DISENO.md), [`docs/CONTRATOS.md`](docs/CONTRATOS.md), and [`blood/CONTRATOS.md`](blood/CONTRATOS.md).

## Contributing

Contributions are welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md) for testing instructions, coding rules, and asset licensing requirements.

## License

- **Source code**: Copyright © AMON contributors. Licensed under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)** — see [`LICENSE`](LICENSE).
- **Assets (`assets/`)**: **Not** covered by AGPL-3.0. Every asset file is licensed individually as documented in [`assets/CREDITOS.md`](assets/CREDITOS.md) (CC0 1.0, CC BY 4.0, SIL OFL 1.1, and U.S. National Park Service public domain recordings). Project-created UI artwork in `assets/ui/` is licensed under **CC BY 4.0**.

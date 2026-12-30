# Contributing to AMON

Thanks for your interest in contributing to AMON!

## Where new code goes

- **All new game features and fixes go in [`blood/`](blood/README.md).**
- The TypeScript packages (`shared/`, `server/`, `client/`) are frozen as the stages 1–2 reference and golden-test baseline. Only update them when maintaining shared tests, tooling, or contracts.
- Design goals and module contracts live in [`docs/DISENO.md`](docs/DISENO.md), [`docs/CONTRATOS.md`](docs/CONTRATOS.md), and [`blood/CONTRATOS.md`](blood/CONTRATOS.md). If your change alters a contract, update the corresponding doc in the same PR.

## Running tests & checks

Install dependencies with Bun (`1.5.0`):

```sh
bun install --frozen-lockfile
```

### TypeScript & asset checks

```sh
bun run typecheck
bun test
bun run build
bun run test:browser          # requires `bunx playwright install chromium` once
```

### Blood checks (requires Blood `0.0.23`, Clang 16+, `wasm-ld`)

```sh
blood/scripts/blood.sh check
blood/scripts/blood.sh test
bun blood/scripts/build.ts
bun run test:browser:blood
```

When touching `blood/gfx/`, `blood/nature/`, `blood/entities/`, or `blood/web/puente/gl.ts`, the simulated WebGL checks (verifying GL calls and zero per-frame allocations) must pass. `ci-local.sh fast` runs the ones matching your diff; to run them by hand:

```sh
for q in 0 1 2 3; do CALIDAD=$q bun blood/gfx/pruebas/simulado.ts; done
bun blood/nature/pruebas/simulado.ts
bun blood/entities/demo/simulado.ts
```

### Local checks (fast by default)

Before opening a PR, with everything committed:

```sh
bash scripts/ci-local.sh fast
```

`fast` (also the default with no argument) looks at the diff against `origin/main` and runs only what it can break: types, tests of the touched Blood package or TypeScript app, and the matching WebGL mock when `gfx/`, `nature/`, `entities/` or `web/puente/gl.ts` changed. It writes a `<sha> fast` receipt. GitHub Actions still runs the entire pipeline on every PR and that green CI is the merge gate, so do not duplicate it locally.

`full` runs every step of [`.github/workflows/ci.yml`](.github/workflows/ci.yml) locally. On the Mac it takes the single exclusive heavy slot and blocks other sessions for minutes: reserve it for config/dependency/CI changes or when GitHub CI is unavailable. `fast` switches to `full` by itself when the diff touches `package.json`, `bun.lock`, `tsconfig.json`, `.github/` or `blood/workspace.blood`.

## Project rules

- **Runtime & TypeScript**: use Bun (`bun test`, `bun run ...`), strict TypeScript with no `any` or `@ts-ignore`, ESM with `.ts` extensions on relative imports.
- **Language conventions**: code and identifiers in English; player-facing strings are currently in Rioplatense Spanish and must live only in `blood/ui/textos.blood` (client) and `blood/server/texts.blood` (server).
- **Plain HTTP / LAN compatibility**: the client must run over insecure `http://192.168.x.x:28900`. Do not depend on `SharedArrayBuffer`, `crypto.subtle`, `crypto.randomUUID`, `navigator.gpu`, or the Clipboard API (`crypto.getRandomValues` is fine).
- **Untrusted network input**: validate packet size, numeric ranges, and finiteness on every message. Render player-supplied strings as plain text (`textContent`), never HTML.
- **Deterministic worldgen**: `worldgen` only allows `+ - * /`, integers, `sqrt`, `floor`, `abs`, `min`, `max` (and integer wrapping ops) so native, WASM, and Chromium produce bit-identical worlds. Never reorder protocol enums, `PROP_KINDS`, `MATERIALS`, or `SITE_KINDS` — append new entries at the end. If you intentionally change world generation, bump `WORLDGEN_VERSION` and regenerate golden cases as documented in [`blood/README.md`](blood/README.md).
- **Original identity**: do not copy assets, names, text, layouts, or code from proprietary survival games.

## Assets & licensing

**Every file in `assets/` must have a matching entry in [`assets/CREDITOS.md`](assets/CREDITOS.md)** with its origin, author, license, and modifications.

- Allowed licenses in `assets/`: `CC0 1.0`, `CC BY 4.0` (with attribution link and in-game credit entry for third-party works), `SIL OFL 1.1` (fonts only), and U.S. NPS public domain recordings (sounds only). Do not commit assets with incompatible or non-redistributable licenses.
- `assets/CREDITOS.md` is generated from `tools/assets/src/credits.ts` — edit `credits.ts` and regenerate with `bun tools/assets/src/build.ts listas`.
- Automated tests (`shared/test/credits.test.ts` and `tools/assets/test/assets.test.ts`) enforce complete coverage and valid licenses.

By contributing code to AMON, you agree that your code contributions are licensed under `AGPL-3.0-only` (see [`LICENSE`](LICENSE)).

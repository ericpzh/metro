# Station Designer — the Web Game (`game/`)

React 19 + Three.js + Web Worker implementation of Station Designer, deployed as `metro-game` at `https://stationdesigner.com/game/` (`/game/en/` for English). `game/src/unity-ui/` also provides the shared React 19 UI shell embedded in the Unity 6 Windows desktop player.

## Commands

Run from `game/` (or from repo root with `--prefix game`):

```bash
npm run dev              # Vite dev server on http://localhost:5174
npm run build            # Typecheck + production bundle -> game/dist/
npm run build:unity-ui   # Standalone Unity desktop React UI -> game/dist-unity-ui/
npm test                 # Node test suite (test/**/*.test.mjs)
npm run typecheck        # tsc --noEmit
```

From the repository root: `npm run test:game`, `npm run test:perf`, `npm run bench:sim`, `npm run bench:browser`, `npm run deploy:game`.

## Architecture & Directory Layout

```text
game/
  src/
    sim/          Pure TypeScript (no DOM, no worker, no Three.js — runs directly in Node):
                  5 m grid & custom floors, inverted z=0 street plane, walking graph,
                  sparse hierarchical crowd routing, rolling stock (A/B/C/D/L),
                  vertical circulation, fare gates, activities, staffing, clock/demand,
                  road network & ambient traffic, and Walk Mode physics.
    build/        Station document, immutable edit commands, paint, rail, undo,
                  and the single placement verdict (validation.ts).
    persistence/  metro-save v1 serialize / parse / repair & migration.
    render/       Three.js SceneRenderer, chunk mesher, procedural & Blender Draco models,
                  3-tier LODs (High/Balanced/Low), batching, PanelAtlas, signage,
                  brushed 304 stainless & finish relief shaders, skies/backdrop, exploded view.
    app/          React 19 shell, Zustand slices, builder tools, bilingual i18n,
                  12 city styles, Web Audio SFX/ambience/music, demo routes, tutorial.
    unity-ui/     Shared React 19 desktop shell & Bridge v2 host adapters for Unity.
    data/         Shipped demo saves (zoo, tanwei, tianhe) & palettes.
    assets/       Posters, pictograms, line maps, station thumbnails, PASSENGERS.md.
  worker/         Cloudflare Worker (metro-game) handling /game and /game/en/ rewrites.
  test/           Deterministic Node test suite (see test/README.md).
  wasm/           Opt-in local Rust/WASM A* routing prototype (excluded from normal builds).
```

**Dependency rule:** One-way `app/ → render/ → sim/` and `app/ → build/ → sim/`; `sim/` imports nothing outside `sim/`.

**Single placement verdict:** Every builder check (`sim/placement.ts` + `build/validation.ts`) answers both hover preview and commit release through one function, so the ghost preview, refusal notice, and committed edit cannot disagree (`test/validation.test.mjs`).

## Key Systems

- **12 City Styles:** Guangzhou (default), Shenzhen, Shanghai, Beijing, Chengdu, Chongqing, Wuhan, Nanjing, Tianjin, Hangzhou, Xi'an, and Zhengzhou — controlling new-line palettes, exit canopies/headers, guideposts, wayfinding signs, PIDS TVs, PSD decals, TVMs, turnstiles, street bus stops, network maps, in-train screens, and staff uniforms.
- **Crowd Routing & Activities:** Sparse hierarchical routing (`sim/sparse*.ts`) over 16×16 sectors with rolling 16-step local walking, live congestion pricing, soft tile claims, and full passenger journeys (ticketing, vending, retail, seating, restrooms, lifts, escalators/walkways, security screening, and station staff patrols).
- **First-Person Walk Mode:** Pegman drop-in (`sim/walkMode.ts`) traversing solid floors, virtual street, stairs, escalators/walkways, interactive elevators, and live moving train interiors.
- **Independent 3-Tier LODs:** `High`, `Balanced`, and `Low` model tiers with single-tier residency (switching tiers disposes the old tier and loads only the selected tier).
- **Audio:** Four local volume channels (SFX, ambient spatial crowd/train/traffic beds with speed-aware sample skipping, and streaming music) backed by `public/audio/` (`node tools/prepare-game-audio.mjs`).

## Simulation Time Base & Calendar

- **1 simulated second per tick** (`SIM_SECONDS_PER_TICK` in `src/sim/constants.ts`); `1×` runs at real time (1 tick/s), and `4×`/`16×`/`64×` multiply tick rate without changing step size, preserving bit-for-bit determinism.
- **Clock & Calendar (`src/sim/clock.ts`):** Default epoch is **`2027-01-01`** with the 29 official 2027 holiday dates (`国办发明电〔2026〕10号`). The floating **客流** window (`TimePanel.tsx`) edits operating hours (`06:30–23:30`), AM/PM peak spans (`07:30–09:00`, `17:30–19:00`), demand curve knobs, active calendar date, and custom time-of-day scrubbing (`00:00..23:59`).
- **Custom Floor Elevations:** Stations support up to 15 editable floor elevations (`floors: FloorDef[]`, default `B8:-40 .. 1F:0 .. 7F:+30`), edited via the `ViewCube` ruler.

## Performance Benchmarks & Testing

- Run `npm run bench:sim` and `npm run bench:browser` from the repo root (reports write to `.preview/perf/`).
- Measured baselines and contracts live in [performance.md](../.agents/skills/metro-repo/references/performance.md) and [perf-web.md](../.agents/skills/metro-repo/references/perf-web.md).
- For unit/regression testing and browser verification, see [`test/README.md`](test/README.md) and [metro-game-test](../.agents/skills/metro-game-test/SKILL.md).

## Deployment & Bilingual Routes

- Deployed as Worker `metro-game` (`game/wrangler.jsonc`) on `stationdesigner.com/game` and `/game/*` (`npm run deploy:game`).
- Chinese is default at `/game/`; English is pinned at `/game/en/` via `game/worker/index.js`. Demo routes (`/game/zoo`, `/game/tanwei`, `/game/tianhe` and `/game/en/*`) load the named station and rewrite the URL back to the plain game root.
- Every emitted file under `game/dist/` is verified `< 25 MiB` (Cloudflare Workers static asset limit).

## Local WebAssembly Routing Prototype (`game/wasm/`)

An opt-in Rust/WASM A* prototype (`--mode wasm-experiment`) is available for local `/benchmark` comparison (`npm --prefix game run dev:wasm`, `test:wasm`, `build:game:wasm`). Normal builds and Cloudflare deploys exclude all routing WASM assets. See [wasm-experiment.md](../.agents/skills/metro-game-sim/references/wasm-experiment.md).

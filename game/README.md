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

## 快速建造 / Quick Build (web)

Create a line under **线路** in the right inspector and choose a train type and car count. Open **站台**, **隧道** or **轨道** in the rail folder and click **快速建造** inside the tile’s panel. If there is no line, the editor highlights the new-line button on the right.

**站台** uses the line’s train length and bed width. Choose a layout, dimensions and finish. Platforms include perimeter walls and a ceiling, with portals for active extensions. Full-height screen doors include fixed returns and header covers. **自动布置设施** adds thick columns, seats, signs, tactile strips, wall ads, lights and equipment. Add stairs, escalators and lifts separately.

Drag the prefab to move it or click an empty spot to centre it there. Drag the circular arrow to turn by degrees, or click it for a 15° step. Drag the upper handle vertically for storey height, the left handle vertically for elevation, and the lower handle horizontally for width. All dimensions use metre steps. The framing button brings the prefab back into view. The handles stay visible in photo mode. **显示顶板** toggles the preview roof. Both views commit the complete enclosure.

**确认建造** adds regular cells, tracks, platform doors and equipment to the current station in one undo step. Use the regular tools for individual edits and tunnel extensions. Cancel or right-click to discard the unplaced preview.

The **建造轴角度** slider under the view cube sets the global construction grid from 0° through 89° in one-degree steps. The grid keeps its angle across tools and view modes. New prefabs start at that angle. Turning a prefab and snapping to existing rails leave the global angle unchanged. Full blocks, cut pieces, half walls, wall runs, wall-mounted fixtures, freestanding and ceiling furnishings, outdoor surfaces, fences, tactiles, and station tracks all align to the active orientation and join cleanly across different angles.

The standard **线路** tiles select the line for manual and quick placement. Clear **铺设轨道** to keep just the platform deck and furnishings. To extend the platform, open **隧道** or **轨道** → **快速建造** at the same elevation. A nearby free pair on the selected line snaps automatically. Click a magnet at a free end or drag within 7 m of the portal or aligned centre to snap. **换端** switches to the other free end. Drag away or use **解除吸附** for free placement. Previewing a join opens the generated wall panels temporarily. Confirmation opens the portal and builds the rails in one undo step.

Choose parallel tracks, a merge to either side or a scissors crossover and set the run length. Snapped tracks inherit the direction and spacing of both beds. Independent pairs have adjustable spacing and heading. Below street level the builder adds tunnel linings with shared chambers at station portals and junctions. At street level it uses open track. Above street level it uses bridge decks and the regular pier placement rules.

Drag a floor through another floor on the same level to join them. The new blocks fill the exposed area up to the old edge. The existing floor keeps its finish. Equipment, track clearances and reserved openings still block placement. The cursor, paint, erase, zone and delete tools follow the saved tile footprints. The starting tile sets the measurement axes for an edit even after +X changes.

An oriented cell saves its own `axis` and four relative `plan` corners. The renderer picks the actual triangle owner. Walking nodes, editing addresses and occupancy checks still use the metre grid. An angled rail stores its heading in fractional quarter turns and its grid offset in `railOffset`. A turnout saves a `diversion` with its signed lateral displacement, end and optional straight lead through the portal. Its rails, sleepers and collision footprint follow the same curve. This is a build-mode feature. Train dispatch and animation still use straight service runs and do not switch between tracks.

Run `node --test game/test/quick-build.test.mjs` from the repo root.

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

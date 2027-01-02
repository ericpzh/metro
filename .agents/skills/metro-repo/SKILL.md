---
name: metro-repo
description: Entry point and router for the Station Designer repo — top-level layout, root npm commands, bilingual i18n, shared branding, Cloudflare Workers deploys, performance workflow, cross-platform parity index, and tools/ index. Use for repo-wide work or to route into the 16 domain skills covering game/, unity/, steam/, model/, blender/, web/, stats/, and video/.
---

# Station Designer — Repo Entry Point

Station Designer is a 3D metro-station building sandbox (1 block = 1 m, 5 m
storey profile, procedural models, rolling stock, real passenger flow) with a
React 19 + Three.js + Web Worker web app (`game/`), a Unity 6 URP Windows
desktop port (`unity/`), a bilingual concept-art site (`web/`), a Studio web app
& offline asset lab (`model/`), Blender 5.3 asset pipelines (`blender/`), an
anonymous stats/feedback Worker (`stats/`), and a demo-video pipeline (`video/`).

**Load the domain skill that owns the area you are changing.**

## Skill Routing

| Skill | Scope |
| --- | --- |
| [metro-game](../metro-game/SKILL.md) | `game/` architecture & dependency rule, `build/`, `persistence/` saves, shipped demos, `data/`, `assets/`, `app/` shell/tools/city styles/audio, `game/worker/` |
| [metro-game-sim](../metro-game-sim/SKILL.md) | Pure simulation (`game/src/sim/`): 5 m grid, walking graph, sparse hierarchical routing, trains/headway/rails, vertical circulation, gates/exits, demand, road traffic, opt-in WASM routing prototype (`game/wasm/`) |
| [metro-game-render](../metro-game-render/SKILL.md) | Three.js renderer (`game/src/render/`): `SceneRenderer`, scene systems, procedural models, snapping/picking, LODs, batching, `PanelAtlas`, signage, materials, exploded view |
| [metro-game-test](../metro-game-test/SKILL.md) | `game/test/` Node test suite (`npm run test:game`, `test:perf`) and headless Chrome verification scripts (`tools/check-*.mjs`) |
| [metro-unity](../metro-unity/SKILL.md) | Unity 6 URP C# runtime (`unity/Assets/StationDesigner/`), assemblies, finish/fixture/glass reflections & glazing, live Editor (`metro-editor.ps1`), isolated batches (`metro-unity.ps1`), EditMode/PlayMode tests, `tools/unity-parity/` |
| [metro-unity-ui](../metro-unity-ui/SKILL.md) | Shared React/Unity desktop UI shell (`game/src/unity-ui/`), Bridge v2, WebView2 (`tools/unity-editor-ui/`), Windows IME, Windows `.exe`/MSIX packaging (`tools/unity-desktop/`, `tools/unity-windows-bundle/`), `unity/tests/` |
| [metro-unity-steam](../metro-unity-steam/SKILL.md) | Steam Windows x64 release (`steam/`, `tools/unity-desktop/{pack-windows-steam,deploy-steam}.mjs`), Steamworks SDK 1.65 flat C ABI (`StationSteamHost`), Steam Overlay input pause, Steam Auto-Cloud & SteamCMD uploads |
| [metro-unity-assets](../metro-unity-assets/SKILL.md) | Three.js/model → Unity URP asset pipeline (`tools/unity-assets/`, `unity/asset-recipes/`), finishes & glazing textures, glTFast proofs, independent 4-tier model prefab builds (`Resources/ModelTiers/{Ultra,High,Balanced,Low}/`, lossless `Ultra` never auto-selected), procedural anime people library (`Resources/AnimePeople/`) |
| [metro-studio](../metro-studio/SKILL.md) | `model/` standalone Studio web app (`trains.html` default — lighting/shadows/PSD/Station Run/4-LOD defaulting to `Ultra`, `vehicles.html` — 16 Blender street-fleet models / 30 variants / 12-city plates & buses / night lighting, `anime-people.html`, `sounds.html`), shared bilingual i18n/audio chrome, `Space` pause/resume & `#controls-hint`, `build:studio` / `sync:studio:r2` / `deploy:studio` Worker + R2 |
| [metro-model](../metro-model/SKILL.md) | Offline anime-people & audio baking pipelines (`model/src/anime-people/` rig/garment/contact modules, `npm run sync:anime-people`, `tools/bake-anime-game-pack.mjs`, CLI 4K Unity URP capture, `prepare-game-audio.mjs`, `npm run art:models`) |
| [metro-blender-human](../metro-blender-human/SKILL.md) | Blender 5.3 anime human pipeline (`blender/anime-people/`, `tools/blender-anime/`): 20 hairstyles, 35 passenger outfits, 12-city × 7-role staff uniforms (168 variants), canonical 50-bone mannequin templates, headless `bpy` export/inspection, and live promotion to Unity + Web |
| [metro-blender-trains](../metro-blender-trains/SKILL.md) | Blender 5.3 rolling-stock train modeling pipeline (`blender/trains/`, `tools/blender-trains/`): all 36 train modules (Types A/B/C/D/L × 6 parts + `pantograph` + `collector-shoe` + 4 city marks), doors, driver cabs, 4-tier LOD export (`Ultra` lossless + `High`/`Balanced`/`Low`), walkthrough checks, web Draco sync, and GUID-safe Unity promotion |
| [metro-blender-exits](../metro-blender-exits/SKILL.md) | Blender 5.3 station exit canopy & head-house pipeline (`blender/exits/`, `tools/blender-exits/`): all 30 exit models across 12 cities (`standard/`, `cities/`, `reference/`), `upgrade_exits.py`, 3-tier LOD export, GUID-safe Unity promotion, and Web Z-up Draco sync |
| [metro-web](../metro-web/SKILL.md) | `web/` art site, `worker/` + root `wrangler.jsonc`, bilingual Unity capture sheets (`art/*.svg` and `art/4k/`) |
| [metro-stats](../metro-stats/SKILL.md) | `stats/` Cloudflare Worker + D1 anonymous global telemetry & public bug/feature/save-share board, `stats/test/`, `tools/check-stats-reports.mjs` |
| [metro-video](../metro-video/SKILL.md) | `video/` deliverables, `tools/demo-video*` gameplay demo, `tools/studio-video/` 4K Train Studio showcase, and `tools/xilang-video/` Xilang walkthrough (`npm run video:xilang`) |

## Top-Level Layout

| Path | Role |
| --- | --- |
| `GAME-SPEC.md`, `AGENTS.md`, `README.md`, `package.json`, `wrangler.jsonc` | Behavioral spec, repo rules, root docs, cross-app npm scripts, and site Worker (`metro`) config. |
| `game/` | Standalone React 19 + Three.js + Web Worker game (`test/`, `worker/`, `wrangler.jsonc`, shared Unity desktop UI in `src/unity-ui/`, opt-in Rust/WASM prototype in `wasm/`). |
| `unity/` | Unity 6 URP Windows desktop port (`Assets/StationDesigner/`, `scripts/metro-{editor,unity}.ps1`, `asset-recipes/`, `tests/`). |
| `blender/` | Blender 5.3 authoring sources (`anime-people/`, `trains/`, `exits/`, `vehicles/`). |
| `steam/` | Steam Windows x64 unpacked depot & SteamPipe config templates. |
| `web/`, `worker/`, `art/`, `png/` | Bilingual showcase site (`stationdesigner.com/`), `/en/` Worker, and 11 × 2 bilingual Unity capture sheets + 4K PNGs. |
| `model/` | Standalone Vite Studio (`127.0.0.1:5175`; `trains.html` default, `vehicles.html`, `anime-people.html`, `sounds.html`; deployed to `/studio/` via `model/wrangler.jsonc` + R2) and offline anime/audio baking library (never imported by `game/` runtime). |
| `stats/` | Cloudflare Worker (`metro-stats`) + D1 for `/stats/` totals and `/stats/report` public board. |
| `video/`, `design/`, `tools/` | Demo MP4s & authored recording station; brand icon & routing design notes; cross-repo scripts ([references/tools-index.md](references/tools-index.md)). |

## Cross-Platform Web ↔ Unity Parity References

**Every game feature and bug fix must be kept strictly in sync across both Web (`game/`) and Unity (`unity/`)** — a fix made in one runtime must be mirrored in the other (including geometry, snapping, teardown/undo, picking, preview highlights, and tests) unless explicitly scoped to a single runtime. Load only the parity reference that matches your task:

- [references/parity-structure-walls-paint.md](references/parity-structure-walls-paint.md) — thin-wall cuts & edge/center align, shaped-wall mounting, emergency exit lights, custom floors & `0 m` ground, storey slicing, chunk/ceiling depth priority, ceiling-hung mounts, flat thin roof batching, whole-face paint flood, concrete/ceiling/tile/marble/roof/stainless finishes, oriented zone coloring (`zoneTiles`).
- [references/parity-rails-trains-psd.md](references/parity-rails-trains-psd.md) — platform placement, open track, track beds & bridge decks, stub-end two-way tracks, platform door sides, fence/sound-barrier caps, tunnels & tunnel lighting, PSD modeling/covers/markings, Type D & liveries, double-sided glTFs, in-train screens.
- [references/parity-roads-sky-backdrop.md](references/parity-roads-sky-backdrop.md) — Hide UI skies, automatic `CityBlocks` and placeable Guangzhou buildings, station frontage & track extensions, planted border & backdrop haze, dusk/night lighting, roads & auto-fixtures, roadside shoulders (`bike-lane`/`parking`), parking lots & parking gates, street lamps, road vehicles & car drag-sweep deletion, 3D lawns and forest brush.
- **Landscape buildings** share geometry between manual placement and automatic Apartments/CBD backdrops. The one-story convenience store (`store`, 9 × 10 m) and two-story shops (`shopfront`, 14 × 12 m) belong in both districts.
  - After editing `GuangzhouBuildings.ts` or the lot mix, run `node tools/city-blocks.mjs` and include the regenerated `CityBlocks.json`. For geometry changes, also refresh thumbnails and Unity model tiers using the [building workflow](references/parity-roads-sky-backdrop.md).
  - Run `node --test game/test/building-and-asphalt.test.mjs game/test/sky.test.mjs` to check for overlapping faces, rotated footprints, district coverage and night lighting. Inspect column bases at street level and terrace slabs from above for flicker.
- [references/parity-crowd-and-walk.md](references/parity-crowd-and-walk.md) — Walk Mode drop highlights, anime crowd/staff contacts, turnstile queueing, wide escalators/ramps/stairs, sparse routing & PSD edge costs, security screening, station staffing, camera pan speed, time-of-day slider, 2027 calendar, pause-on-load, build-outcome notices.
- [references/parity-fixtures-and-city-props.md](references/parity-fixtures-and-city-props.md) — swing doors & curtain stacking, tile & span alignment, drag axis alignment, 2 m/3 m escalators, stairs & lifts, hangers, cabinets/AC/fire/signals, seating/retail/restrooms/booths/desks, Unity screen surface lights, per-city exits/guideposts/TVMs/turnstiles/bus stops/billboards/line maps, CCTV monitors, lower-LOD authoring.

## Repo-Wide Engineering Rules

- **Elevated station roofs** — Keep the vault, wave and solar profiles and attachment heights in `game/src/sim/structures.ts` and Unity's `StationRoofPlanning.cs` in sync. Mirror geometry in `StationRoof.ts` and `StationStructureModuleViews.cs`. Give trim, ribs and panels distinct exposed faces to prevent z-fighting. Run `node --test --test-name-pattern="station roof" game/test/overground.test.mjs` for the 4, 8 and 12 m widths at every Web detail level. Inspect the eaves and adjoining bays at a shallow angle in both players and regenerate affected menu thumbnails.
- **Single pick & preview isolation (`AGENTS.md`):** Resolve at most one scene pick per pointer event and keep interactive preview work separate from document commits, undo history, and worker rebuilds.
- **Deterministic regressions & Unity workflows:** Pair every behavior change with deterministic regressions, run owning Web + Unity suites, use `unity/scripts/metro-editor.ps1` for live Editor checks and `unity/scripts/metro-unity.ps1` for isolated batches/Windows builds, and review `git diff --check`. On Windows PowerShell 5.1, separate commands with `;` (never `&&`).
- **Bilingual URL-pinned i18n:** Chinese is default at `/`, `/game/`, `/stats/`, `/studio/`; English is pinned under `/en/`, `/game/en/`, `/stats/en/`, `/studio/en/`. All built-in player-facing strings live in their owning catalogue (`game/src/sim/i18n/messages.ts`, `web/src/i18n.js`, `web/src/artworks.js`, `tools/sheet-i18n.mjs`) — never add inline language ternaries. On Unity bridge selections, adopt raw module types through `moduleLabel()` in `game/src/unity-ui/main.tsx`. Verify with `npm run audit:i18n`.
- **UI size tiles & calligraphy ink colour:** Every 2–7 option builder size tile (`width`, `length`, `height`, and 7-rung `间隔`) uses `sizeScaleLabel` in `game/src/sim/scaleLabels.ts`; keep `<SpacingTile />` last in `ActionRow.tsx`. Keep optional calligraphy `cfg.colour` (`normalizeCalligraphyColour` / `StationCalligraphy.NormalizeColour`, `|ink=<hex>` cache key) in sync across Web and Unity (`calligraphy.test.mjs`, `StationCalligraphyBridgeTests`).
- **Shared branding:** Single source `design/icon/station-designer-blue-bold.png`; run `node tools/prepare-brand-icon.mjs` to regenerate `web/`, `game/`, `model/`, and `stats/` icons in sync. The standalone Windows launcher embeds `tools/unity-windows-bundle/StationDesigner.ico`.

## Performance Reference Workflow

The `references/performance.md` family is the **single measured-state record** for performance work — do not create parallel performance docs. Always rebuild `game/dist` before measuring, suspect `PanelAtlas` static-page re-uploads (missing `userData.livePanel = true`) on flat ~90 ms stalls, and keep raw captures under `.preview/perf/` or `.preview/unity/`.

- [references/performance.md](references/performance.md) — measurement rules & web per-model geometry inventories
- [references/perf-web.md](references/perf-web.md) — Three.js / Web Worker performance contracts
- [references/perf-unity.md](references/perf-unity.md) — Unity 6 URP performance contracts
- [references/perf-benchmarks.md](references/perf-benchmarks.md) — verified Web & Unity Desktop benchmark/profiling commands
- [references/perf-benchmark-matrix.md](references/perf-benchmark-matrix.md) — serial cross-engine benchmark matrix
- [references/perf-tianhe-object-latency.md](references/perf-tianhe-object-latency.md) — 108-object Tianhe Park placement/move/pick latency matrix
- [references/tools-index.md](references/tools-index.md) — categorized index of `tools/` directories and scripts

## Root Commands

Run from the repository root (`package.json`):

| Task | Command |
| --- | --- |
| Install deps (root / all sub-apps) | `npm install` · `npm run setup:all` (`setup`, `setup:game`, `setup:model`) |
| Dev stack (`web` :5173 + `game` :5174 + `model` :5175 + `stats` :5176) | `npm start` or `npm run dev:all` (reuses listening ports) |
| Individual dev servers | `npm run dev` (`:5173`) · `npm run dev:game` (`:5174`) · `npm run dev:model` (`:5175`) · `npm run dev:stats` (`:5176`) |
| Unity Windows `.exe`, MSIX & Steam | `npm run build:unity:windows` · `npm run build:unity:msix` · `npm run build:unity:steam` · `npm run deploy:unity:steam` |
| Production builds & local preview | `npm run build` (`web`) · `npm run build:game` · `npm run build:model` · `npm run build:studio` · `npm run build:stats` · `npm run preview:local` (`:4173`) |
| Tests & audits | `npm run test:game` · `npm run test:perf` · `npm run test:unity` · `npm run test:stats` · `npm run audit:i18n` |
| Browser checks (site, UI & stats) | `npm run check:demos` · `npm run check:tutorial` · `npm run check:start-settings` · `npm run check:roads` · `npm run check:info-panel` · `npm run check:stats:reports` |
| Browser checks (render, LOD & perf) | `npm run check:render-batching` · `npm run check:equipment-lod` · `npm run check:geometry-detail` · `npm run check:perf-tools` · `node tools/bench-passenger-lod.mjs` |
| Bakes, art & demo video | `npm run sync:anime-people` · `npm run capture:anime-showcase` · `npm run capture:anime-unity` · `npm run bake:anime-game` · `npm run art:models` · `npm run video:plan` · `npm run video:demo` |
| Blender 5.3 pipelines | `npm run blender:status` · `npm run blender:export-{hair,outfit,staff}` · `npm run blender:trains:{status,inspect,export,render,promote,sync-web}` · `npm run blender:exits:{status,export,promote,sync-web}` |
| Benchmarks & profiles | `npm run bench:sim` · `npm run profile:sim` · `npm run bench:browser` · `npm run profile:browser` · `npm run bench:sim-stalls` · `npm run bench:demo-load` ([references/perf-benchmarks.md](references/perf-benchmarks.md)) |

## Cloudflare Workers Deploy Map

Four independent Workers share `stationdesigner.com` via proxied **routes** (never Custom Domains; always declare both bare `/x` and `/x/*`, never `/x*`):

| Worker | Config | Entry / Assets | Routes | Deploy Command |
| --- | --- | --- | --- | --- |
| `metro` | `wrangler.jsonc` | `worker/index.js` + `web/dist` | `stationdesigner.com/*` | `npm run deploy` |
| `metro-game` | `game/wrangler.jsonc` | `game/worker/index.js` + `game/dist` (`< 25 MiB` per file) | `stationdesigner.com/game`, `/game/*` | `npm run deploy:game` |
| `metro-studio` | `model/wrangler.jsonc` | `model/worker/index.js` + `model/dist-studio` + R2 `stationdesigner-studio-assets` | `stationdesigner.com/studio`, `/studio/*` | `npm run sync:studio:r2` + `npm run deploy:studio` |
| `metro-stats` | `stats/wrangler.jsonc` | `stats/worker.js` + D1 `metro-stats` (`env.dev` local-only) | `stationdesigner.com/stats`, `/stats/*` | `npm run deploy:stats` |

Run `npm run sync:studio:r2` whenever People, Train, or Vehicle models/previews change, then commit `model/worker/r2-versions.json` and push so Cloudflare Workers Builds auto-publishes with `?v=<12-char-sha256>` cache keys.

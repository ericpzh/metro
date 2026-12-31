# Station Designer

**A 3D sandbox about moving crowds through a metro station you build yourself.**

Block-based construction (1 block = 1 m, 5 m storey profile, editable custom floor elevations) with procedural architecture, 12 Chinese city styles, 5 rolling-stock classes (`A`/`B`/`C`/`D`/`L`), real passenger flow, and First-Person Walk Mode. No money, no staff hiring, no upkeep: you build, the crowds arrive, and the station either copes or it does not.

| Path | What it is |
| --- | --- |
| [`GAME-SPEC.md`](GAME-SPEC.md) | The behavioral design specification. |
| [`game/`](game/README.md) | **Web game** — React 19 + Three.js + Web Worker sim (`game/src/unity-ui/` also hosts the shared Unity desktop UI shell). |
| [`unity/`](unity/README.md) | **Unity 6 URP Windows desktop port** (`6000.6.12f1`) — C# runtime, WebView2 UI shell, EditMode/PlayMode tests, and asset recipes. |
| [`blender/`](blender/) | Blender 5.3 authoring sources for anime people ([`anime-people/`](blender/anime-people/README.md)), rolling stock ([`trains/`](blender/trains/README.md)), and station exits (`exits/`). |
| [`steam/`](steam/) | Steam Windows x64 unpacked depot and SteamPipe templates (release artifacts gitignored). |
| [`web/`](web/) | Concept-art showcase site — React 19 + Vite (`worker/index.js`, root `wrangler.jsonc`). |
| [`art/`](art/), [`png/`](png/) | Eleven bilingual Unity gameplay sheets (`art/*.svg`, `art/4k/`, `png/`). |
| [`model/`](model/README.md) | **Station Designer Studio** (`trains.html` default, `anime-people.html`, `sounds.html`) + offline anime-people/audio baking library (`model/wrangler.jsonc`, `/studio/` Worker + R2). |
| [`stats/`](stats/README.md) | Global stats and public bug/feature/save-share board — Cloudflare Worker + D1 (`stationdesigner.com/stats/`). |
| [`video/`](video/README.md) | Demo-video deliverables and editable recording station (`tools/demo-video/`, `tools/studio-video/`, `tools/xilang-video/`). |
| [`design/`](design/), [`tools/`](tools/) | Brand icon source (`design/icon/station-designer-blue-bold.png`) and cross-repo build/asset/test/video scripts. |

## Quick Start & Common Commands

```bash
npm install                   # root deps (wrangler)
npm run setup:all             # install web/, game/, and model/ deps
npm start                     # web :5173 + game :5174 + model :5175 + stats :5176
```

Individual dev servers and verification commands (run from the repo root):

```bash
npm run dev                   # concept-art site at http://localhost:5173
npm run dev:game              # web game at http://localhost:5174
npm run dev:model             # Studio (Trains/People/Sound) at http://127.0.0.1:5175
npm run dev:stats             # local stats Worker + local D1 at http://localhost:5176/

npm run test:game             # game/ Node test suite
npm run test:unity            # Unity shell, bridge & packaging Node contract tests
npm run test:stats            # stats Worker routing/validation suite
npm run audit:i18n            # bilingual catalogue & sink audit
npm run check:demos           # builds web + game and verifies demo picker & all 6 demo URLs in Chrome
```

## The Web Game (`game/`)

`game/` is an independent React 19 + Three.js + Web Worker app deployed at **https://stationdesigner.com/game/** (English at **/game/en/**) via `game/wrangler.jsonc`. Demo stations open directly from the URL and rewrite back to `/game/` (or `/game/en/`) so reloads preserve edits:

| URL | Station |
| --- | --- |
| `/game/zoo`, `/game/en/zoo` | 动物园, 广州地铁 5号线 — five-level station with surface plaza |
| `/game/tanwei`, `/game/en/tanwei` | 坦尾, 广州地铁 5/6号线 — elevated interchange |
| `/game/tianhe`, `/game/en/tianhe` | 天河公园, 广州地铁 11/13/21号线 — three-line surface interchange |

An opt-in Rust/WASM A* routing prototype lives under [`game/wasm/`](game/wasm/) and is excluded from normal builds and deploys (see [wasm-experiment.md](.agents/skills/metro-game-sim/references/wasm-experiment.md)). See [`game/README.md`](game/README.md) for architecture, time base, benchmarks, and deployment details.

## Unity Desktop Port & Steam (`unity/`, `steam/`)

[`unity/`](unity/README.md) is the Unity 6 URP (`6000.6.12f1`) Windows desktop port sharing the React 19 UI shell in `game/src/unity-ui/` over WebView2.

```powershell
# Live Unity Editor workflow (when unity/ is open in Unity 6000.6.12f1)
./unity/scripts/metro-editor.ps1 status
./unity/scripts/metro-editor.ps1 compile
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter StationClockTests
./unity/scripts/metro-editor.ps1 smoke -Demo zoo

# Isolated Windows, MSIX & Steam builds
npm run build:unity:windows   # portable .preview/unity/StationDesigner.exe
npm run build:unity:msix      # Store-ready .preview/unity/StationDesigner-<ver>-x64.msix
npm run build:unity:steam     # unpacked steam/depot/ (+ SteamPipe VDFs in steam/pipe/)
npm run deploy:unity:steam    # upload steam/depot/ via SteamCMD
```

## Studio & Blender 5.3 Pipelines (`model/`, `blender/`)

[`model/`](model/README.md) runs **Station Designer Studio** at `http://127.0.0.1:5175` and **https://stationdesigner.com/studio/** (**Trains** default with 4-LOD viewer defaulting to `Ultra`, **People**, and **Sound Studio**).

Blender 5.3 sources live under `blender/anime-people/` (20 hairstyles, 35 passenger outfits, 168 city/role staff uniforms), `blender/trains/` (36 rolling-stock modules across Types A/B/C/D/L), and `blender/exits/` (30 station exits across 12 cities). Exports stage into `.preview/` and promote into Unity/Web only via explicit commands:

```bash
npm run blender:status                 # Blender 5.3 anime human status
npm run blender:trains:status          # 36 train .blend sources & staged tiers
npm run blender:trains:export -- train-a-cab-lead --render
npm run blender:trains:promote         # GUID-safe Unity promotion
npm run blender:trains:sync-web        # Web Draco GLBs -> game/public/trains/
npm run blender:exits:status           # 30 exit .blend sources & staged tiers
npm run sync:anime-people              # Unity anime library -> model/ + game crowd pack
```

## Showcase Site (`web/`), Stats (`stats/`) & Demo Video (`video/`)

- **Site (`web/`):** Dark scrolling gallery presenting 11 bilingual Unity 4K gameplay sheets (`art/*.svg`, `art/4k/`) and the three-card **示例车站** demo picker (`web/src/components/DemoPicker.jsx`). See [metro-web](.agents/skills/metro-web/SKILL.md#unity-art-capture) for the Unity capture workflow.
- **Stats (`stats/`):** Independent Worker + D1 database serving anonymous global totals (`/stats/`, `/stats/en/`) and the public bug/feature/save-share board (`/stats/report`, `/stats/en/report`). See [`stats/README.md`](stats/README.md).
- **Video (`video/`):** Regenerate the 72 s 2560×1440 gameplay demo with `npm run video:demo` (`npm run video:plan` to inspect the schedule). See [`tools/demo-video/README.md`](tools/demo-video/README.md) and [`video/README.md`](video/README.md).

## Cloudflare Workers Deployment

Four Workers share **`https://stationdesigner.com`** via proxied **routes** (never Custom Domains; every sub-path Worker declares both bare `/x` and `/x/*`):

| URL | Worker | Config | Deploy Command |
| --- | --- | --- | --- |
| `/`, `/en/` | `metro` (site) | [`wrangler.jsonc`](wrangler.jsonc) | `npm run deploy` |
| `/game/`, `/game/en/` | `metro-game` | [`game/wrangler.jsonc`](game/wrangler.jsonc) | `npm run deploy:game` |
| `/studio/`, `/studio/en/` | `metro-studio` (+ R2 `stationdesigner-studio-assets`) | [`model/wrangler.jsonc`](model/wrangler.jsonc) | `npm run sync:studio:r2` + `npm run deploy:studio` |
| `/stats/`, `/stats/en/`, `/stats/report`, `/stats/api/v1/*` | `metro-stats` (+ D1 `metro-stats`) | [`stats/wrangler.jsonc`](stats/wrangler.jsonc) | `npm run deploy:stats` |

For offline combined preview without Wrangler: `npm run build && npm run build:game && npm run preview:local` (`http://127.0.0.1:4173/`).

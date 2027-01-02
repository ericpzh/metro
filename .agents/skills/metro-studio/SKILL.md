---
name: metro-studio
description: Work on the Station Designer Studio web app (model/ Vite + Three.js showcase at 127.0.0.1:5175 and https://stationdesigner.com/studio/) — Train Studio (trains.html, lighting/shadows, PSD, Station Run, 4-LOD viewer, Model Library), Vehicle Studio (vehicles.html, 16 Blender street-fleet models / 30 variants, 12-city plates & bus liveries, night lighting + lens bloom), People tab (anime-people.html), Sound Studio (sounds.html, live mixer, spatial ambience), shared bilingual i18n, and Cloudflare Worker + R2 deployment (model/worker/, sync:studio:r2, deploy:studio). Route anime-people baking/rigging pipelines to metro-model.
---

# Station Designer Studio (`model/`)

`model/` is a standalone Vite + Three.js web app hosting four aligned studio tabs
in order **Trains → Vehicles → People → Sound Studio** (`model/vite.config.js`, dev
`127.0.0.1:5175`, preview `127.0.0.1:4175`, with `/` routed to `trains.html`,
`/en/` mirrored for English, `/trains` → `/`, `/vehicles` → `/vehicles.html`,
`/people` → `/anime-people.html`, started by `npm start` or standalone via
`npm run dev:model`) and deployed as a public read-only showcase at
`https://stationdesigner.com/studio/` (Chinese) and
`https://stationdesigner.com/studio/en/` (English) via `model/wrangler.jsonc` +
`model/worker/index.js` + `model/worker/r2-versions.json` + Cloudflare Edge Cache
(`caches.default`) + R2 bucket `stationdesigner-studio-assets`.

## Shared Studio Chrome, Branding & Bilingual i18n

- All Studio UI, catalogue, and display strings live in `model/src/i18n/messages.js`
  (mirroring `game/src/sim/i18n/messages.ts` with `{ zh, en }` entries).
- `model/src/studio-i18n.js` provides route detection, the `中文 | EN` switcher
  (`/studio/` ↔ `/studio/en/`, preserving language across tabs, normalizing
  `trains.html` to `/`), `msg(key, vars)`, `setMsg`, `setMsgAttr`,
  `markStudioLocaleReady()`, and `localeCompare` (guarding `location` for Node
  tests).
- All three 3D tabs (`trains.html`, `vehicles.html`, `anime-people.html`) show a persistent
  bottom-right `#controls-hint` (`WASD / QE` movement + `Space` pause/resume,
  hidden on mobile) independent of transient `#status` messages, and bind
  `Space` (ignoring key repeat and text inputs; working with range scrubbers
  focused) to pause/resume playback (`togglePlay()` in People; pausing an active
  door cycle or toggling Station Run in Trains; toggling turntable spin in Vehicles).
- Static HTML in all four tabs (`anime-people.html`, `trains.html`, `vehicles.html`,
  `sounds.html`) defaults to `zh-CN` Chinese markup so default `/studio/` routes paint Chinese
  immediately with zero English flash; a synchronous `<head>` script sets
  `data-i18n-pending="1"` (hiding `body`) only on `/en/` or `?lang=en` until
  `apply*Locale()` + `markStudioLocaleReady()` run before any `await`.
- All four tabs link their stylesheet directly in `<head>` (including
  `sounds.html` → `/src/sound-preview/style.css`; never import CSS only from JS)
  to prevent Vite dev-mode FOUC on the default Chinese route.
- Shared **L4 floating architectural wayfinding theme** lives in
  `model/src/studio-theme.css` (imported by all three tab stylesheets alongside
  `studio-audio.css`): soft slate-teal ink hierarchy (no harsh pure black),
  frosted floating topbar (`.topbar`), full-viewport 3D stages with floating
  frosted sidebars/HUDs on Trains & People, and matching frosted cards + right
  mixer (`aside#settings` at `right: 12px`) on Sound Studio (UI chrome stays
  consistent in light frosted style regardless of 3D lighting/backdrop options).
  Mobile breakpoints keep zero horizontal overflow with
  `grid-template-columns: minmax(0, 1fr)`, `min-width: 0` scrollable strips
  (`.cam-dock`, single-row `nowrap` `.views`), and `78px` bottom padding on
  Trains/People to clear the fixed `.studio-audio-dock`.
- All three tabs share `favicon.png` (64 px), `apple-touch-icon.png` (180 px),
  and the masked silhouette `station-designer-mark.png` (rendered inside
  `.topbar .brand .brand-mark`, keeping `<nav><a>` plain text for
  `studio-worker.test.mjs`) under `model/src/assets/brand/`, with strict
  single-language ZH/EN separation across all UI controls, dropdowns, tooltips,
  `aria-label`s, status readouts, sound-studio prose, and SVG map labels (no
  bilingual `EN / 中文` slashes).
- `model/src/studio-audio.js` provides the shared floating audio dock, cancels
  in-flight async effect decodes on `stopEffects()` via `effectEpoch`, and syncs
  sound tuning changes from `sounds.html` to `trains.html` / `anime-people.html`
  via `storage` events on `metro-station-sound-tuning-v3`.
- `model/src/studio-stats.js` reports anonymous 3D model views (`hair`, `outfit`,
  `staff`, `train`) to `/stats/api/v1/studio/view` (debounced and deduplicated
  per slot; verified by `model/test/studio-stats.test.mjs`). Both People and
  Train Studio bind `Space` to pause/resume the active animation (including when
  focus is on a timeline scrubber).

## 1. People Tab (`model/anime-people.html`)

Dedicated **Blender 5.3** anime human showcase for Station Designer's promoted
50-bone character library (`model/src/anime-people/main.js`, `blender-compare.js`,
`actions.js`, `capture-filter.js`, `sound-events.js`):

- Always displays the Blender model — using local `/blender-staging/*` overrides
  when available in dev and falling back per-slot to the promoted
  `model/public/anime-people/` Blender library at full `2048×2048` mipmapped /
  anisotropic texture quality with `GarmentContact`, `HairContact`, `BagContact`,
  `BagArmContact`, and `createContactInkPass` (no source switcher, side-by-side
  comparison viewport, or export buttons in the UI).
- Inspection-first UI with `Passenger | Staff` switch, body pills, locale-sorted
  dropdowns, all 36 passenger & staff actions (46 baked Unity clips + Stairs
  Up/Down IK + Escalator Up/Down + all 14 staff work occupations + 28-bone live
  hand/contact IK), 7 hair dye swatches, 12 city staff packs, camera focus presets,
  turntable spin & `WASD`/`QE` (+ `Shift` boost) camera movement.
- **Model Library** (`模型库` / `blender-compare.js`) showcases Hairstyles (20),
  Outfits (35), Staff Uniforms (84), and Details with 4-angle turnarounds and
  one-click `View in 3D`.
- Audio cues via `studio-audio.js` + `src/anime-people/sound-events.js` (turnstile
  beep on `QR`/`Card` gate tap; `Lift` open/close mechanical cues and looped
  closing alarm from `1.85 s` until the `4.20 s` slam; city-aware Cantonese trim
  via `cityUsesCantoneseBroadcast` / `BROADCAST_MANDARIN_DURATION_S = 5.72 s`).

## 2. Train Studio (`model/trains.html`)

Dedicated **Blender 5.3** rolling-stock train studio (`model/src/trains/`):

- **Models & 4-LOD selector (defaults to `Ultra`):** Renders all 36 train modules (`Types A/B/C/D/L` × 6
  parts + `pantograph` + `collector-shoe` + 4 city marks) from local staging
  `/train-blender-staging/{tier}/` when available in dev, falling back to
  `/train-unity-tiers/{tier}/` for `ultra`/`balanced`/`low` and promoted
  `train-unity-models/` for `high`, with `#tier-block`/`#tier-seg` (`Ultra` / `High` /
  `Balanced` / `Low`, defaulting to `Ultra` / `超高`) plus `?tier=`/`?lod=` URL overrides in both local dev and
  hosted `/studio/` via R2 `train-unity-tiers/{ultra,balanced,low}/*` (verified by
  `model/test/train-lod-ui.test.mjs` and `model/test/studio-worker.test.mjs`).
- **Assemblies & track:** Defaults to live 3-Car Consist (`consist`, `overview`
  camera) alongside Single Module (`single`) and 6-Car Consist (`consist6`,
  `?cars=6`/`?assembly=consist6`, deduplicating repeated GLB fetches in
  `loadAssembly()` via `parseAsync`), on a `560 m` open track (`±280 m`, dynamic
  `84 m` / `148 m` platform via `setPlatformCars`, span-scaled fog `210–440 m`,
  `far = 900`, `maxDistance = 320`) with `Catenary` / `Third Rail` power toggle.
- **City styles & cabin screens:** 12-city style toggle updating cab/side marks
  (`CanvasTexture`, `flipY = true`), bespoke 12-city interior cabin screens
  (`cabinRouteArtwork`/`cabinTvArtwork`/`cabinGangwayArtwork`/`cabinNetworkMap`
  via `game/src/render/trainScreenArt.ts`, `flipY = false`), dynamic per-city
  line livery swatches (`cityLineColourPresets`), and live `lineLivery` / Type B
  `bCabAccent` recoloring.
- **Doors, PSD & Station Run:** Left-sidebar **Door controls** (`#door-block`:
  `OpenPlus`/`OpenMinus` plug-and-slide scrubbing, default-off `#chk-door-sound`,
  **PSD** `None`/`Full`/`Half` via `model/src/trains/psd.js` sharing `buildPsd` +
  `batchStaticModule` + `batchPlatformDoors`, verified by
  `model/test/train-psd.test.mjs`) and floating bottom **Station run** (`进出站演示`,
  `#run-playback-bar`: unified single-rail line-colored DRM progress track with
  transparent-track `#run-scrub` playhead over duration-aligned `54.8 s`
  clickable phase nodes, live `km/h` readout, compact VI 2.0 `#line-badge` +
  live `--studio-line` accent sync, sequenced driver exit/return via
  `driver.js`, and flashing interior/exterior doorway beacons via
  `evaluateDoorWarningLights` + `TrainViewport.setDoorWarningState`).
- **Lighting & real-time shadows (`model/src/trains/lighting.js`, `viewer.js`):**
  - `logarithmicDepthBuffer: true` + `RoomEnvironment` IBL + 4 presets (`studio` /
    `daylight` / `station` / `night`), **Shadows** toggle `#chk-shadows`,
    `0°–360°` key azimuth `#sun-angle-slider`, URL overrides `?light=`/`?shadows=`/`?sun=`.
  - `shadowMap.autoUpdate = false` with `markShadowsDirty()` (fired on frustum,
    sun, preset, cutaway, guide, train offset, PSD, door pose, and active Station
    Run driver changes) so static idle frames skip redundant shadow passes.
  - **Zero-recompile shadow toggle:** `setShadowsEnabled()` keeps
    `renderer.shadowMap.enabled = true` and `castShadow = true` on `keyLight` and
    `_interiorShadowSpots`, toggling `light.shadow.intensity` (`1.0` / `0.0`) and
    `_underSeatAoStrength` without setting `material.needsUpdate = true` or
    recompiling WebGL shaders (priming uninitialized depth maps once on cold
    `?shadows=0` loads). See [performance.md](../metro-repo/references/performance.md#train-studio-real-time-shadows-toggle).
  - Camera-independent full-length `RectAreaLight` ceiling light bars extracted
    from `cabin-light-strip` meshes tilted `~14°` outward, 3 fixed shadow-casting
    per-car ceiling `SpotLight`s (or 6 centered saloon spots with 3 distributed
    shadow casters + 3 fills on 6-car consists), outward-only headlamp/taillamp
    spotlights, and `applyUnderSeatOcclusion` cavity shading (verified by
    `model/test/train-lighting.test.mjs`).
- **Camera & Model Library:** Single-row 11-button camera dock (`Cab`, `Overview`,
  `Side`, `Crew Door`, `Driver Cab`, `Doorway`, `Interior`, `Bogie`, `Pantograph`,
  `Gangway`, `Coupler`), `WASD`/`QE` (+ `Shift`) flight, `15°–90°` FoV slider,
  cutaway roof & track/platform guides, mobile-responsive layout, and the
  **Model Library (36)** board (`model/src/trains/workbench.js`).

## 3. Vehicle Studio (`model/vehicles.html`)

Dedicated **Blender 5.3** street-vehicle showcase (`model/src/vehicles/main.js`,
`catalog.js`, `viewer.js`, `lighting.js`, `style.css`):

- **Models & 4-LOD selector (defaults to `Ultra`):** Showcases all 16 Blender
  street-fleet base models across 30 variants (passenger sedans/SUVs/MPVs/off-road/minivans,
  taxis, 3 transit bus liveries, box/flatbed/mixer trucks, and unoccupied + rider
  mopeds & bicycles) loaded from `/vehicle-models/{tier}/` (locally staged from
  `game/public/vehicles/` / `blender/vehicles/` in dev and served from R2
  `vehicle-models/*` on hosted `/studio/`).
- **12-city plates & bus liveries:** Live 12-city style switcher applying
  GA 36-2018 EV/PHEV/Gas/Large-EV/Diesel license plates (`generateCityPlate`
  from `game/src/sim/parkedVehicles.ts`, with one-click plate reroll) and
  12-city researched transit bus liveries (`busLiveryForCity`).
- **Lighting & Night mode (`model/src/vehicles/lighting.js`, `viewer.js`):**
  4 presets (`studio` / `daylight` / `dusk` / `night`), real-time Shadows toggle,
  and vehicle headlamps/taillamps. In `night`/`dusk` lighting, active headlight
  and taillight lenses switch emissives to `toneMapped = false` (preventing
  ACES Filmic peach desaturation), mount additive radial lens bloom halo sprites
  directly on the physical lamp housings, project visible volumetric headlight
  cones, and balance front/rear floor spotlights (`tailSpotIntensity: 5.5`) so
  ground illumination clearly originates from glowing vehicle lenses. Verified
  by `model/test/vehicle-studio.test.mjs`.

## 4. Sound Studio (`model/sounds.html` & `model/src/sound-preview/`)

- **01 Interactions (`effects.js`):** Six selected cues (`Place`, `Pick`, `Move`,
  `Select`, `Delete`, `Refused`) with cached filter/envelope/pitch/RMS tuning.
- **02 Station & Train Sound Mixer (`stationSounds.js`):** 11 live-tunable cards
  over unmasked real-source stems in `public/sounds/station/manifest.json` +
  `street-traffic` (`traffic.mp3`), with Gain, Pitch (`-18..+6 st`), Low-cut,
  High-cut, Treble Soften, Loop, Raw A/B bypass, draggable seek scrubbers,
  `localStorage` persistence, and `Copy tuning JSON` export. Never expose local
  machine paths in HTML, messages, scripts, or manifests (guarded by
  `model/test/sound-station.test.mjs`).
- **03 Ambience (`ambient.js`, `spatial.js`, `audio.js`, `trainSequence.js`):**
  Camera-aware spatial map, `1×`/`4×`/`16×`/`64×` speed lab importing
  `ambientTactic`/`AmbientVoice`/`CuePlaybackVoice` from
  `game/src/app/ambientPlayback.ts`, and shared `进出站演示` sequence.
- **04 Sound Sources & 05 Background Music (`music.js`):** Eight local `90 s`
  audition excerpts (`public/sounds/music/manifest.json`), with a floating
  scroll-following Mixer (`aside#settings`).

## Hosted `/studio/` Worker & R2 Versioning

- `npm run build:studio` builds `model/dist-studio/` with `VITE_STUDIO_HOSTED=1`,
  generating `r2-versions.json` and static `train-catalog.json` (deriving
  `hasUnityBalanced`/`hasUnityLow` from tracked `model/worker/r2-versions.json`
  and appending `?v=<12-char-sha256>` for immutable Cloudflare Edge + browser
  caching).
- `npm run sync:studio:r2` uploads changed `anime-people/*`,
  `train-unity-models/*`, `train-unity-tiers/{ultra,balanced,low}/*`,
  `train-previews/*`, and `vehicle-models/*` (65 files across 4 tiers + manifest)
  to R2 `stationdesigner-studio-assets` and updates tracked
  `model/worker/r2-versions.json`. Commit `model/worker/r2-versions.json` + push
  for Cloudflare Workers Builds auto-deploy, or run `npm run deploy:studio`.

## Commands & Validation

Run from the repository root:

| Task | Command |
| --- | --- |
| Install / dev / build / preview | `npm run setup:model` · `npm run dev:model` · `npm run build:model` · `npm run preview:model` |
| Build / sync R2 / deploy `/studio` | `npm run build:studio` · `npm run sync:studio:r2` · `npm run deploy:studio` |
| Run all `model/` unit tests | `npm --prefix model test` |
| Focused Train & Vehicle Studio tests | `node --test model/test/train-*.test.mjs model/test/vehicle-studio.test.mjs model/test/studio-worker.test.mjs` |
| Sound Studio browser check (needs `build:model`) | `node tools/check-sound-preview.mjs` |

## Sibling Skill Routing

- [`metro-model`](../metro-model/SKILL.md) — anime-people runtime library (`generator`, `material`, `loader`, garment/bag/contact rig), `npm run sync:anime-people`, `npm run bake:anime-game`, CLI Unity URP 4K capture, `prepare-game-audio.mjs`, and `npm run art:models`.
- [`metro-blender-trains`](../metro-blender-trains/SKILL.md) — Blender 5.3 train modeling, 3-tier LOD export, and Unity/Web promotion.
- [`metro-blender-human`](../metro-blender-human/SKILL.md) — Blender 5.3 anime human modeling and headless `bpy` authoring.
- [`metro-repo`](../metro-repo/SKILL.md) — repo layout, root scripts, and shared performance inventory.

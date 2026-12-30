---
name: metro-video
description: Generate, edit, retake, and verify the Station Designer gameplay demo video using tools/demo-video and video/. Use for scene planning, real browser recordings, camera choreography, Studio graphics, audio mixes, or video retakes.
---

# Station Designer Demo Video

Own the repeatable gameplay demo pipeline in `tools/demo-video.mjs`, `tools/demo-video/`,
and `video/`. Run all commands from the repository root. Read
[editing and retakes](references/editing.md) for partial regeneration and cache rules, and
[the demo-video runbook](../../../tools/demo-video/README.md) for the Chinese runbook.
Route game runtime/renderer changes to [metro-game](../metro-game/SKILL.md), website copy
or brand asset changes to [metro-web](../metro-web/SKILL.md), and repo-wide conventions to
[metro-repo](../metro-repo/SKILL.md).

## Xilang station walkthrough (draft)

Use [the camera script and runbook](../../../video/xilang.md) for the separate
60 s Unity tour. Run `npm run video:xilang -- --plan` for the schedule,
`--proof` for five stills per shot and `npm run video:xilang` for both exports.
Defaults read `~/Downloads/西塱.metro.json` and `.preview/unity/StationDesigner.exe`.
Override with `--save` and `--exe`. Keep the working save external and unchanged.

- Edit `tools/xilang-video/plan.mjs` for the 13 shots. Pre-roll 264 s once,
  then maintain one continuous 1× simulation through all cuts. Change camera
  travel speed for glides. Check clock and passenger state in `capture.json`.
- For changes confined to `plates.mjs` or `video/xilang-bgm.wav` (Through Xilang),
  run `npm run video:xilang -- --edit`. Recapture after camera, player or save edits.
- Inspect `video/xilang-tour.mp4` and `.preview/xilang-video/{xilang-no-titles.mp4,contact-sheet.jpg,delivery.json}`.
  Keep MP4s ignored. Run `node --test tools/xilang-video/plan.test.mjs` for
  30/60 fps timing and walking speed regressions.

## Gameplay Demo Film Contract

The deliverable is **71.8 s**, **2560 × 1440**, H.264 (`yuv420p`, BT.709) / AAC (`--lang zh`
default; `--lang en` supported) at **60 fps** with `--engine unity` (deterministic offline
Windows Unity 6 URP capture, recommended for final MP4 delivery) or **30 fps** with
`--engine web` (Chrome CDP screencast). Editorial overlays use the light Studio theme while
recorded editor UI keeps the default Blueprint theme at Ultra (lossless) / native quality.

- **Main tour (`plan.mjs`):** Follows the website's four sections across Tanwei, Zoo, and
  Tianhe Park — exterior reveal, Zoo & Tanwei exploded views (walls kept; hides −5/0 m at
  Zoo and −5 m at Tanwei), Zoo/Tanwei platform boarding, Tianhe Line 11 platform (`4 s`,
  `-10`) and concourse (`4.1 s`, `-5`) fly-throughs (`1×` sim retimed `4×` with FFmpeg MCI
  interpolation), sole moving cutaway (`08-section-tianhe`, `6 s` at `4×`), perspective
  ViewCube drag (`08-cube`, walls kept, no ghosted levels), and demand preview
  (`09-demand`, waits for `06:34:00` and ≥ 45 concourse passengers, records `8.8 s` at
  `1×`, retimes `4×`, slider drag is preview-only).
- **Closing montages & outro:** One continuous build (`montage-placement`, `22.5 s` at
  `8×`, `180 s` raw capture, `trimStart: 1`), 12 city styles (`city-*`, `0.4 s` each,
  continuous `72°` front-3/4 sweep `-36° → +36°` loaded from `video/city-showcase.metro.json`
  with `hideUi: true`, per-city `lineColourFor` line colours, and unpaused `2×` sim stepping
  `+0.8 s` per cut so road traffic and escalators flow continuously while the elevated train
  dwells with open doors), 5 rolling stock classes (`stock-A/B/C/D/L`, `0.8 s` each,
  continuous `50°` front-3/4 nose-tracking sweep on a `1200 m` bridge starting at
  `bridgeStartX = 140` at `1.0×` sim speed, Guangzhou line 1–5 colours, third rail for
  A/B/C and catenary for D/L), and a `3.6 s` CTA outro (`10-play`) crediting music.

## Architecture & Source of Truth

- **`tools/demo-video.mjs`:** CLI orchestrator — runs either `--engine unity`
  (`unity-capture.mjs` talking loopback JSON-RPC to `StationVideoCaptureHost.cs` in
  `MetroStation.exe` launched with `-metroVideoPort <port> -metroSimSync`, piping exact
  `AsyncGPUReadback` frames + WebView2 UI composite via `StationVideoUiComposite.shader` to
  `ffmpeg`) or `--engine web` (builds `game/dist`, serves locally, records isolated Chrome
  CDP screencast takes via `record.mjs`), then composites graphics and audio, validates
  delivery, and writes `manifest.json`, `review.html`, `poster.jpg`, and
  `contact-sheet.jpg`.
- **`tools/demo-video/unity-capture.mjs` & `StationVideoCaptureHost.cs`:** Deterministic
  Unity capture driver for all 29 scenes, including native cell/module preview-ghost replay
  for `montage-placement`, locked sub-second simulation stepping (`AdvanceSimSeconds`),
  WebView2 `evalJs`/`captureFrame` overlay compositing (`StationVideoUiComposite.shader`)
  for `08-cube` and `09-demand`, and artwork readiness barriers across all 5 Unity artwork
  providers. Load-bearing capture invariants:
  - `-metroVideoPort <port> -metroSimSync` activates `StationVideoCaptureHost.cs` (inert
    otherwise) and calls `ForceCaptureRenderQuality()` (`renderScale = 1.0`,
    `upscalingFilter = Auto`, `4× MSAA` URP + `VideoCaptureSceneRT`, `cam.allowHDR = false`,
    `anisotropicFiltering = ForceEnable`, `globalTextureMipmapLimit = 0`, `lodBias = 4`,
    `meshLodThreshold = 0.5`; reported via `query`).
  - Because capture coroutines resume between `Update()` and `LateUpdate()`,
    `SubmitInstancedDrawers(cam, inExploded)` explicitly submits
    `StationInstancedSurfaceDrawer` (matching exploded state),
    `EscalatorStepInstancedDrawer`, and `PassengerCrowdView.DrawContactShadowsNow()`
    immediately before manual `Camera.Render()`.
  - `HandleSetExploded` calls `UncapCrowdView()` after `exploded.Open(...)` +
    `CompleteAllPropsNow()`, then ticks frame sinks and calls
    `exploded.Builder.RefreshPausedPoses()` so exploded trays are never capped to 32 actors.
    Because `StationExplodedView.Open(...)` pauses simulation, `unity-capture.mjs`
    sends `bridge { type: 'sim.play', payload: { playing: true } }` right after
    `setExploded({ open: true })` so `AdvanceOffline` animates exploded crowds,
    escalators, and trains.
  - Non-UI scenes pass `publishToUi: false` (default) to `openDemo`/`openDocument` so async
    WebView2 `adopt()` cannot clobber `activeLevel`; UI scenes (`08-cube`, `09-demand`) pass
    `publishToUi: true`, scale the React UI proportionally (`uiScale = Math.max(1, width / 2560)`),
    multiply `getBoundingClientRect()` CSS mouse coordinates by `uiScale` for `ui.mouse`
    (matching `MetroEditorWebView.BuildCdpMouseJson`'s division by `rasterScale`), and wait
    for WebView2 adoption before interacting. `demo-video.mjs` also passes
    `fullscreen4k: settings.width >= 3840` for native 4K60 (`--width 3840 --height 2160`) runs.
  - `05-rolling` (Tanwei elevated `3F`) uses `activeLevel: 11` and `hideWalls: false` so the
    `3F` platform and its wall-tagged `tri-lower` stairwell wedge floor blocks stay visible.
  - `05-tianhe-flythrough` waits for `openDoorMinDwell: 16` (3 s before `TRAIN_DWELL = 19 s`
    closes) so the fly-through catches doors closing and the train departing.
  - Live in-game audio is muted during both Unity and Web capture (`metro-game.audio`
    `master: 0`).
  - `08-section-tianhe` passes `azimuth: 180` + `offsetSign: -1` because Unity's
    `StationSectionPlane` keeps `dot(n, p - point) <= 0` (opposite Web's `>= 0`).
  - `montage-placement` builds bare concrete walls and carves openings first
    (`7.0–23.6 s`), adds bare concrete doorway lintels and the upper landing deck
    (`24.8 s`, `deck` card), and then paints saved wall & deck finishes in
    sequence (`27.2 / 28.3 / 29.4 s`, `materials` card: west → north → east +
    deck) before placing exterior frame modules (`31–47 s`); keep both
    `unity-capture.mjs` and `authored-shot.mjs` aligned on this order.
  - Raw Windows players used by `--engine unity` must carry a self-contained
    `MetroEditorWebView.exe` in `StreamingAssets/MetroUi/bin/` (published by
    `build-windows.mjs --no-bundle`, whereas bundled `win-workspace` builds keep
    a framework-dependent binary there).
- **`tools/demo-video/plan.mjs` & `plan.test.mjs`:** Bilingual timeline (`VIDEO_SECONDS =
  71.8`, 30 fps aligned), sweep angles, and contract tests for schedule, replay, fixtures,
  copy, and closing credits.
- **`video/demo-station.metro.json`, `video/demo-camera.json` & `video/city-showcase.metro.json`:**
  User-owned working saves (`montage-placement` and the 12-city `city-*` showcase) and
  low-angle P1→P2 camera/timing config (`fov: 30`, `frameSeconds: 48`,
  `endingHoldSeconds: 16`). Recording writes its own snapshot and never overwrites an
  existing working save.
- **`tools/demo-video/authored-layout.mjs` & `authored-shot.mjs`:** Drives
  `montage-placement` directly from the working save — validates with
  `checkModulePlacements`, builds the frame (Wall tool `G` runs + right-click openings,
  single-drag exterior paving + lawn overrides), places grouped equipment
  (`roadside-fence`, `tactile`, `gate`, east equipment, `tvm`, interior glass `fence`,
  west equipment), and performs native two-stage lift extension. Do not edit
  `interior.mjs`, `check-save.mjs`, or `video/demo-station-layout.json` for active
  placement work.
- **`tools/demo-video/capture.mjs`, `tianhe.mjs`, `views.mjs`, `fixtures.mjs`,
  `montage.mjs`:** Scene setup, native gestures, exploded framing, bridge nose tracking,
  and `verifyBridgeCuts` continuity enforcement.
- **`tools/demo-video/design.mjs`:** Renders transparent Studio overlays, route rail, and
  placement phase cards using `web/src/i18n.js` (`video`),
  `web/src/assets/brand/station-designer-mark.png`, and game i18n labels; outputs
  `graphics/layout-audit.json`.
- **`tools/demo-video/audio.mjs` & `media.mjs`:** Selects `sunset-plains` (**Sunset
  Plains** by Yoiyami, CC0) from `game/public/audio/music/manifest.json`, mixes only the
  soundtrack and pitch-preserved placement/UI cues (`place.wav`, `select.wav` — in-game
  train/crowd ambient beds stay muted), encodes MP4, exports `CREDITS.md` and
  `audio-credits.json`, and validates output specs.
- **`tools/demo-video/catalogue.mjs`:** Parses the `| Equipment / decor model name |`
  table in [performance.md](../metro-repo/references/performance.md) (`inventorySource`)
  and `game/src/app/store/catalog.ts` to sort showcase items by High-LOD triangle count.
  `tools/demo-video.mjs` also hashes `performance.md` into `sourceHash`, so preserve that
  table header and column format when updating performance docs.
- **Outputs in `video/`:** Git tracks `demo-station.metro.json`, `demo-camera.json`,
  `city-showcase.metro.json`, `station-designer-thumbnail-zh.jpg`,
  `station-designer-thumbnail-en.jpg`, `station-studio-thumbnail-zh.png`, and
  `station-studio-bgm.wav`. Rendered `*.mp4` deliverables and `.preview/` directories
  are gitignored.

## Train Studio 4K Showcase Video (`tools/studio-video/`)

Alongside the 71.8 s gameplay tour, `tools/studio-video/render.py` (+ `camera.js`,
`overlay.css`, exposed via `npm run video:studio`) renders the **56.0 s**, **3840 × 2160**,
**30 fps** H.264 (`yuv420p`, BT.709, NVENC) / AAC 48 kHz Train Studio showcase to
`video/station-studio-zh.mp4` directly from a running Train Studio server
(`npm run dev:model` on `127.0.0.1:5175`), caching intermediate frames in
`.preview/studio-video/`:

- **15-shot structure (`56.0 s` exact):**
  - `title` (`0.0–3.5 s`): Option 1 Open-Air Daylight hero (`[羊] | [5 款车型] [12 座城市] [Train] →`, `用 GPT-6.3 Astra` / `复刻羊角列车`) read dynamically from `title` in `render.py`.
  - `A`, `B`, `C`, `D`, `L` (`3.5–23.0 s`, `3.9 s` each): Continuous matched-cut exterior relay — `A` (front → mid `-Z`) → `B` (mid → rear `-Z`) → `C` (rear → mid `-Z`) → `D` (mid `-Z` → symmetric Bezier wrap to dead-center front nose) → `L` (dead-center nose match-cut → symmetric Bezier wrap onto right `+Z` flank → mid `+Z`), using C¹ velocity-matched `easeFromCab` / `easeToCab` curves that linger slowly on cab faces and accelerate through the mid-train flanks.
  - `six` (`23.0–27.5 s`, `4.5 s`): **Night** lighting (`data-lighting="night"`) front-to-rear 6-car fly-along with a slow-start → fast mid-pass → slow-settle speed ramp (`s = 0.28·q + 0.72·smoothstep(q)` on quintic `q`), showcasing headlamps, lit saloon windows, and crimson taillights with white ink (`ink="light"`).
  - `cabin-A` & `cabin-D` (`27.5–33.5 s`, `3.0 s` each): Type A longitudinal benches and Type D transverse 2+2 express seats with a continuous sub-degree sun-angle sweep (`0° → 45°` then `45° → 90°` via `v.sunAzimuthDeg` + `v._updateKeyShadowFrustum()`).
  - `arrive` (`2.6 s`) → `driver` (`2.2 s`) → **exact `1.0×` real-time** single-stroke moving middle-car PSD (`half` **OPEN** `20.0 → 23.0` for `3.0 s` with `1.0×` `door-open-movement` + looped `door-closing-warning` opening alarm, → `full` **WARN + CLOSE** `29.0 → 33.8` for `4.8 s` with `1.0×` looped `door-closing-warning` + `door-close-movement` slam at `46.10 s`, right-aligned bottom-right text).
  - `ui` (`46.1–52.1 s`, `6.0 s`): 12 real clicks on the compact native Train Studio `城市风格` + `线路配色` card (`bottom: auto !important;`, enlarged city selector text) with train framed forward (`front(205, 0.94)`), restoring Line 12 olive (`#59621d`) on the 12th click for seamless handoff.
  - `end` (`52.1–56.0 s`, `3.9 s`): Departure + matching Option 1 CTA (`立即开始探索`, `stationdesigner.com/studio/`).
- **UI & capture invariants:** Adaptive empty-space text zones (`top-left`, `bottom-left`, `bottom-right`) with dark/light ink polarity, top-right 4-stop Guangzhou Over-Door Dynamic Route Map LCD (`01 车型`, `02 客室`, `03 进站`, `04 城市`, no line number, hidden on `title`/`end`), and a Playwright route stub on `**/@vite/client*` so Vite HMR never reloads the page mid-capture.
- **Audio (`mix()`):** Mixes `video/station-studio-bgm.wav` (custom 56 s AI-generated track) with Train Studio SFX (`model/public/sounds/`) synced to cuts, arrival brake, driver door, single-stroke PSD open/warning/close, 12 city clicks, and departure.
- **Commands:**
  ```powershell
  # 1080p keyframe proof (all shots or selected cams)
  npm run video:studio -- --proof
  python tools/studio-video/render.py --proof --only A,D,six,ui

  # Full 4K30 render + audio mix + NVENC MP4 encode (writes video/station-studio-zh.mp4)
  npm run video:studio

  # Retake selected 4K shots and re-encode from cached frames
  python tools/studio-video/render.py --only full,ui,end
  python tools/studio-video/render.py --mix
  ```

## Commands

Requires Node with native TypeScript loading, Chrome/Edge, `ffmpeg` and `ffprobe` on
`PATH`, and installed `game/` and `web/` dependencies. Keep `--gpu hardware` (default) for
delivered footage; `--gpu software` is diagnostic only.

```powershell
# Inspect current schedule (writes storyboard.md and timeline.json, then exits)
npm run video:plan

# Run schedule, authored-save replay, fixture, copy, and credit contract tests
node --test tools/demo-video/plan.test.mjs

# Full Unity offline 2560×1440 60 fps build + capture (recommended for lag-free delivery)
node tools/unity-desktop/build-windows.mjs --no-bundle --out .preview/unity/video-player
node tools/demo-video.mjs --engine unity --lang zh --output .preview/demo-video/zh-unity-2k60
node tools/demo-video.mjs --engine unity --lang en --output .preview/demo-video/en-unity-2k60

# Full web Chrome capture, graphics, audio mix, and delivery checks in a clean folder
npm run video:demo -- --output .preview/demo-video/<run>

# After save/camera edits (with current game/dist): native load, P1/mid/P2 stills, gestures
node tools/demo-video/check-authored.mjs --gestures

# Decode the delivered MP4 in Chrome and seek every scene midpoint
node tools/demo-video/check-playback.mjs .preview/demo-video/<run>

# Standalone native save serialize/parse round-trip check
node tools/demo-video/export-save.mjs .preview/demo-video/<run>
```

**CLI flags (`tools/demo-video.mjs`):** `--plan`, `--engine web|unity` (default `web`),
`--fps <15..120>` (default `30` for `web`, `60` for `unity`), `--unity-exe <path>`,
`--lang zh|en`, `--output <dir>`, `--width <even, ≥ 640>` (default `2560`),
`--height <even, ≥ 360>` (default `1440`), `--gpu hardware|software`,
`--scene <id[,id...]>`, `--stills`, `--capture-only`, `--skip-build`, `--resume`,
`--edit-only`, `--design-only`. Always pass `--output` explicitly for new revisions rather
than relying on the built-in default path.

## Verification & Delivery

- **Automated checks:** `validateVideo` (`media.mjs`) checks `71.8 s` (±0.08 s),
  configured dimensions and target `fps` (`30` for web, `60` for unity), H.264 `yuv420p` +
  AAC, integrated loudness `−18 ± 2 LUFS`, and true peak `≤ −1 dBTP`. `verifyBridgeCuts` (`montage.mjs`) enforces
  locked nose tracking and cut continuity across `stock-A`–`stock-L`. `renderGraphics`
  rejects any overflow or broken image in `graphics/layout-audit.json` during full/edit
  runs, and `captureOne` aborts on any `window.__videoErrors`.
- **Manual review:** Inspect the final MP4, `review.html`, and `contact-sheet.jpg` for
  build start/middle/end, all city/train cuts, camera continuity, zero caption overlap,
  and readable credits. Verify `takes/montage-placement/after-stage.json` matches
  `video/demo-station.metro.json` and `take.json` records clean native gestures and lift
  extension.
- **Boundaries:** Deliver the local MP4 path (plus save/review page when helpful). Never
  overwrite an existing `video/demo-station.metro.json` and never publish or deploy the
  website from this workflow.

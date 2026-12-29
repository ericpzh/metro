---
name: metro-model
description: Work on the anime-people runtime library & baking pipelines (model/src/anime-people/ rig/garment/contact modules, tools/sync-anime-people-web.mjs, tools/bake-anime-game-pack.mjs), CLI Unity URP 4K captures, game audio baking (tools/prepare-game-audio.mjs), and passenger concept-art refreshes (npm run art:models). Route Studio web UI (People/Trains/Sounds tabs), Train Studio lighting/PSD/Station Run, and /studio Worker/R2 deploys to metro-studio.
---

# Metro Model Library & Baking Pipelines

Owns the anime-people Three.js runtime library (`model/src/anime-people/`),
Unity-to-web sync (`tools/sync-anime-people-web.mjs`), game crowd pack baking
(`tools/bake-anime-game-pack.mjs`), offline Unity URP 4K captures
(`tools/unity-anime-capture.mjs`), game audio baking (`tools/prepare-game-audio.mjs`),
and passenger concept-art refreshes (`npm run art:models`).

For the interactive **Studio web app** (`model/anime-people.html`,
`model/trains.html`, `model/sounds.html`), shared Studio i18n/audio chrome,
Train Studio lighting/shadows/PSD/Station Run, Sound Studio UI, and hosted
`https://stationdesigner.com/studio/` Worker/R2 deploys, use
[`metro-studio`](../metro-studio/SKILL.md).

Read [`model/README.md`](../../../model/README.md) and
[`game/src/assets/PASSENGERS.md`](../../../game/src/assets/PASSENGERS.md) before
changing character geometry, posture, or crowd pack schemas.

## Hard Isolation & Provenance Rules

- **Strict runtime boundary:** Offline tooling (`tools/bake-anime-game-pack.mjs`,
  `tools/prepare-game-audio.mjs`, `tools/sync-anime-people-web.mjs`) may
  import `model/src/` directly. Game runtime (`game/src/`) NEVER imports `model/`
  — it consumes only baked assets under `game/public/anime-crowd/`,
  `game/src/assets/anime-crowd-meta.ts`, and `game/public/audio/`.
- **Procedural provenance:** All passenger and staff models are `ORIGINAL_PROCEDURAL`
  assets authored in Unity C# (`unity/Assets/StationDesigner/Editor/AnimePeople*`,
  `Resources/AnimePeople/AnimePeopleCatalogue.asset`) and exported cleanly to web.
- **No hand-edited outputs:** Never hand-edit generated binaries/atlases under
  `model/public/anime-people/`, `game/public/anime-crowd/`, or
  `game/src/assets/anime-crowd-meta.ts`.

## Anime People Web Library & Unity Sync (`model/src/anime-people/`)

The `ORIGINAL_PROCEDURAL` Unity anime character catalogue (`Resources/AnimePeople/`)
syncs directly into **both** `model/public/anime-people/` (`http://localhost:5175/anime-people.html`)
**and** `game/public/anime-crowd/` (`http://localhost:5174/` and Cloudflare
Worker `/game/`) via one command:

```powershell
# Sync Unity baked AnimePeopleCatalogue + 24 1024px 4x-MSAA Unity URP compare snapshots
# -> model/public/anime-people/ AND bake game/public/anime-crowd/ + anime-crowd-meta.ts
npm run sync:anime-people

# Also rebake Unity Resources/AnimePeople/ first after editing Unity C# procedural builders
npm run sync:anime-people -- --rebuild-unity

# Rebake only the game pack from existing model/public/anime-people/ (~19 s)
npm run bake:anime-game   # alias: npm run bake:passengers
```

`tools/sync-anime-people-web.mjs` detects whether a live Unity Editor is open on `unity/`
(compiling via `metro-editor.ps1 compile` and calling `metro export_anime_people_web` +
`metro export_anime_compare_snapshots`), or falls back to a single Unity batchmode launch
(`-force-d3d11` when rendering snapshots: `AnimePeopleWebExporter.ExportAllAndCompareBatch` /
`RebuildAndExportAllBatch`), then runs `tools/bake-anime-game-pack.mjs` (3 independent
`High`/`Balanced`/`Low` LOD mesh packs split into `crowd` `[outfits]`, `hairs` `[hairs, bags]`,
and `staff` binaries each strictly below Cloudflare's 25 MiB per-file limit, `clips.bin`, and
4×4 `2048×2048` PNG sheets for `outfits-0..6`, `hairs-0..1`, `staff-<city>`, plus `512×512`
`bag-atlas.png` built by exact non-premultiplied `4×4` box-downsampling of the `2048×2048`
studio PNGs so every Web character texture is `512×512` under `game/public/anime-crowd/` +
`game/src/assets/anime-crowd-meta.ts`), `model/test/anime-people.test.mjs`, and `npm run build:model`.
Follow with `node tools/sync-anime-unity-lods.mjs` to stage all 6 Unity runtime LOD packs
(`{balanced,low}-{crowd,hairs,staff}.bytes` + `lod-index.txt`). Options: `--skip-compare`,
`--skip-game-bake`, `--skip-build`, `--batch`.

| Module | Ownership |
| --- | --- |
| `generator.js` | Exact JS port of `AnimePeopleGenerator.cs`: passengers (40% Man / 40% Woman / 10% Boy / 10% Girl, independent uniform hair & outfit + Daywear bag, 5% Woman / 1% Man / 0% Child dyed across 6 shades) and staff (60% Man / 40% Woman, 100% black hair, 12 cities × 7 roles). |
| `material.js` | Three.js `ShaderMaterial` port of `StationAnimePerson.shader`: linear-sampled sRGB atlases (`NoColorSpace`, `generateMipmaps = false` to avoid 2 px gutter bleeding on the face centerline UV seam), `DoubleSide` + `gl_FrontFacing` normal flip for double-sided garment panels, hairline-safe `applyAnimeHairDye`, `1 - uv1.y` atlas-tinted `AnimeOutline`, and `createContactInkPass` (depth-tested single-channel `clothLayer` mask that inks visible boundaries between clothes, hands, and luggage even at identical depth). |
| `loader.js` | Reads `ANPM` v1 meshes and v2 meshes with sparse seated skirt position and normal deltas, loads per-cut `2048×2048` hair atlases (`hairEntry?.atlas`), enables `LinearMipmapNearestFilter` + `16×` anisotropy for all shipped `2048×2048` Blender atlases (keeping mipmaps off only for legacy `AnimeHairRamp.png`), and runs `GarmentContact`, `SeatedGarment`, `HairContact`, `BagContact`, and `BagArmContact` on both Shipped and Staging rigs while preserving bind-pose inverses during outfit swaps. |
| `garment-layers.js`, `garment-contact.js`, `seated-garment.js`, `elbow-smooth.js`, `bag-contact.js` | Cloth-construction layer splitting (`garmentLayers`, rejoining UV splits by bind position to separate hems from waistbands instead of dominant-bone heuristics), watertight adaptive elbow subdivision & C¹ bent-cylinder elbow arc (`refineElbows`, `ElbowBender`), posed skirt/coat/trouser clearance and bone-only seated arm clearance during walk/stairs/sit (`GarmentContact`, `SeatedGarment`), and posed bag/strap surface clearance (`BagContact`, run after garment contact and before `BagArmContact`). Verified via `model/scripts/check-garment-contact.mjs`, `model/scripts/check-seated-quality.mjs`, `model/scripts/check-texel-density.mjs`, `model/scripts/capture-seated.mjs`, and `model/test/anime-people.test.mjs`. |
| `actions.js` | Canonical 36-action registry across 4 groups (`locomotion`, `vertical` Stairs Up/Down & Escalator Up/Down, `activity`, and all 14 `staff` work occupations). |
| `capture-filter.js` | Pure matching (`findBestCapture`, `resolveFilteredCapture`) and inventory summarization (`summarizeCapturedInventory`) powering the **Unity captured only** cascading filter and auto-match in `/anime-people`. |
| `contact-rig.js` | Faithful Three.js RH port of Unity's `AnimeContactRig.cs` + `AnimeContact.cs` + `StationStaffWorkPoser.cs`: 28-bone articulated fingers (relaxed curl + wrist swing, pointing index button press, arm-only gate reader reach with wrist alignment, escalator up/down handrail palm rest, `applyStairs` direct `X - 1 → X + 1` single-arc stair gait with upright tread-level pelvis, soft stance knee, ball-of-foot pitch, `stairWalkTime` 1:1 contralateral arm-swing sync, and layered upper-body stair weight transfer on `Chest`/`Head`/upper arms, `applyStaffWork` across all 14 staff occupations + seated keyboard typing for `office`, `screeningDesk`, `ticketBooth`, and `helpDesk`) and live equipment contact targets (`resolveLabContact`, keeping `QR`/`Card` gate legs in static `Idle` whenever the body is stationary and driving `Walk` strictly from `3.8–7.2 s` root travel in parity with `AnimePeopleStudioCapture.cs`, and standing `Lift` riders on the `0.1015 m` cabin granite floor to press the `+X` main COP or `-X` tilted accessible panel). |
| `main.js`, `blender-compare.js` | Interactive `/anime-people.html` studio that always renders the Blender model (local staging override when available, else promoted `model/public/anime-people/` Blender library — no source switcher or side-by-side comparison viewport), reading all UI/catalogue strings from `model/src/i18n/messages.js`, quick `↻` re-export for hair/outfit/staff, and the legacy-free **Catalogue & Workbench** 5-tab board backed by `/api/blender/*` and `/blender-staging/*` (`resolveBlenderOverridesForSpec` kept exported for `model/test/blender-pipeline.test.mjs`). |
| `../animation/staff-work.js`, `../animation/interactions.js`, `../interaction-equipment.js` | Shared staff occupation clip table (consumed by `tools/bake-anime-game-pack.mjs`), interaction timing helpers, and equipment preview props for `/anime-people` (including full `4 × 3` ticket booth & help desk models with keyboard worktops and swivel chairs aligned to workstation 0, and the glazed `LiftModel` with `style: 'glass'`, `rises: [3, 3]` rooted at `z = 0`, `preview: false` to hide the placement arrow, and synchronized telescoping landing + cabin glass doors driven by `setDoors`/`setDoorsSides` + `animateLift`). |

### CLI Unity URP 4K Batch Capture (`tools/unity-anime-capture.mjs` & `AnimePeopleStudioCapture.cs`)

Direct Unity URP capture UI has been removed from `/anime-people.html` (which is
now dedicated to the Blender 5.3 model workbench), while the headless CLI capture
pipeline (`tools/unity-anime-capture.mjs` + `AnimePeopleStudioCapture.cs`) remains
available for offline 4K Unity URP still/MP4 renders into `.preview/anime-people-unity/`:

- **CLI batch commands:** `npm run capture:anime-orbit` (12-item 4K `orbit360`),
  `npm run capture:anime-showcase` (99-item `2160×2160` 4×-MSAA CRF 14 MP4), or
  custom `npm run capture:anime-unity -- ...`.
- **Stability invariants:**
  - `AnimePeopleStudioCapture.cs` reuses one `RenderSurfacePool` (`msaaRt`,
    `resolveRt`, `readback`) across a whole batch, loads uncompressed
    `2048×2048` source PNGs directly via `LoadFullResolutionLinearAtlas` (keeping
    Unity in-game `TextureImporter.maxTextureSize = 512`), calls `GL.Flush()`
    between jobs, and calls `Resources.UnloadUnusedAssets()` + `GC.Collect()`
    between `orbit360` jobs so Unity 6 never trips D3D12 barrier crashes or OOM.
  - Refresh every `SkinnedMeshRenderer` (`forceMatrixRecalculationPerRender`,
    `updateWhenOffscreen`, mesh rebind) per frame so EditMode manual `cam.Render()`
    never freezes limbs, and validate a 2D `64×64` pixel grid (never 1D stride
    that can alias onto column `x = 0` at `4096 px`).
  - Write `ffmpeg` stdin raw RGBA frames in 64 KB chunks with `-threads 4` and
    `-x264-params rc-lookahead=20` (prevents Windows anonymous-pipe `Win32 Error 1450`
    and `x264` high-core 4K OOMs) and persist per-job `.meta.json` sidecars
    immediately for resumable batches.
  - `detectLiveUnityEditor()` checks `unity status --json` (never trusting a
    potentially stale `Temp/UnityLockfile`), falling back cleanly to
    `Unity.exe -batchmode -force-d3d11 -quit`.

### Character review after a rebake

Keep `contact-rig.js` grip angles aligned with Unity's `AnimeContactRig`,
including the `rail` forward-reaching palm-on-crown solver (24-frame 4-band
`Escalator`/`EscalatorLeft` clips baked from `Idle` frame 0 in
`tools/bake-anime-game-pack.mjs` at `0.360/0.365 m` spacing and `1.03 / cos(30°)`
belt crown height, paired with Web `alignRail()` per-instance scale compensation).
The model lab poses fingers live. The game samples one grip frame per body
at the end of the palette and applies it relative to the animated wrist.
`animeTile.w` selects left (+1), right (-1) or no grip (0). After changing
the pose, run `node tools/bake-anime-game-pack.mjs` and keep `clips.bin` and
`anime-crowd-meta.ts` together. Inspect both hands in the game and lab during
walking and sitting, including a swap from handbag to purse to empty hands.

Run `node --test model/test/anime-people.test.mjs model/test/blender-pipeline.test.mjs`
to check triangle indices, finite positions, skin weights, and Blender staging contracts
across the exported library. In `/anime-people.html` inspect the dyed trench ponytail,
commuter crop and Guangzhou store clerk neckline across orbit angles and compare against
staged Blender candidates. Check `girl-skirt-sit` at 4 seconds for knee clearance,
lap contact and a hanging hem. The game pack stores the final drape delta and a
clip weight curve, while the model lab interpolates all three frames. Check
the game separately with `node --test game/test/passenger-*.test.mjs game/test/station-staff.test.mjs game/test/capture-passengers.test.mjs`.

## Sound Studio (`model/sounds.html` & `model/src/sound-preview/`)

- **Interaction cues (`effects.js`):** Six selected cues (`Place`, `Pick`, `Move`,
  `Select`, `Delete`, `Refused`) with cached filter/envelope/pitch/RMS tuning
  (`TUNING`, `shapeEffect`). Keep the UI focused on this six-cue set without
  alternative-candidate dropdowns.
- **Spatial ambience & speed lab (`ambient.js`, `spatial.js`, `audio.js`, `trainSequence.js`):**
  Two continuous loops (`crowd` → `station/station-base-noise.mp3`, `traffic` → `traffic.mp3`) routed
  through `SoundEngine.ambient` with a live `highpass → lowpass → highshelf → trim` Web Audio chain and
  pitch scaling across `loop` and `skip` modes; `train` runs the shared `46.8 s` `进出站演示` sequence
  from `src/trains/sound-events.js` (`createStationRunController()`, `STATION_RUN_PHASES`) followed by a
  `17.2 s` silent gap (`64.0 s` cycle), routing all 6 cues (`train-slow-down`, `door-open-movement`,
  `station-broadcast`, `door-closing-warning` looped across `4.8 s`, `door-close-movement`,
  `train-speed-up`) through a shared spatial train bus with live per-cue tuning, timed-loop support
  (`loop`/`loopStart`/`loopEnd` + `maxDuration` in `audio.js` & `studio-audio.js`), and an SVG train
  marker featuring 3-stage `trainApproachRemaining` braking, 2-stage VVVF `trainDepartProgress` departure, and a
  `doorPhase`-scaled door-open ring. Includes `4` camera scenarios,
  `1×`/`4×`/`16×`/`64×` tactics (`natural`, `cap2`, `rate`, `skip`, `mute`) with soloing, and imports
  `ambientTactic`, `AmbientVoice`, and `CuePlaybackVoice` directly from `game/src/app/ambientPlayback.ts`
  so defaults and speed-aware playback match the game policy (granular natural-pitch sample-skipping
  in `skip` mode, stale-phase cue pruning on phase transitions, and multi-phase fast-forward replay
  so `door-closing-warning` and `door-close-movement` are never skipped). Playback/train position stays
  per-tab; tuning changes sync from `sounds.html` to `trains.html`/`anime-people.html` via `storage`
  events on `metro-station-sound-tuning-v3` in `src/studio-audio.js`.
- **Music auditions (`music.js`):** Eight local `90`-second excerpts with `3` s
  fade-outs (`public/sounds/music/manifest.json`), audition-only (not shipped in
  game soundtrack).
- **Station & Train Live Tuner (`stationSounds.js`, `public/sounds/station/`):**
  Eight clean, unmasked real-source Guangzhou Metro stems in `public/sounds/station/manifest.json`
  (`station-base-noise.mp3` base bed on `ambience`; `train-slow-down.mp3` braking and
  `train-speed-up.mp3` departing motor from `BV1rS4y1L73J` on `train`; plus five additive stems on
  `effects`: `station-broadcast.mp3` voice-only Mandarin/Cantonese PA, `door-closing-warning.mp3`
  Line 21 pulsed warning, `door-open-movement.mp3` & `door-close-movement.mp3` from `BV1i1421y7Ar`
  loudness-matched at `-18.5 LUFS`, and `turnstile-tap-open.mp3` single fare-gate beep from
  `BV1zz2FBUE8i`, with light `6 dB` noise-floor cleanup only on `door-open-movement` &
  `station-broadcast` to avoid audible room-tone steps against `station-base-noise`, and
  documented `default_tuning` presets) **plus** `EXTRA_TRAFFIC_ITEM` (`street-traffic`, `traffic.mp3`,
  `bus: 'traffic'`, loop) appended in `stationSounds.js` for 9 live-tunable cards total without
  altering `public/sounds/station/manifest.json`. Exposes `getTuning(id)` and
  `onTuningChange(id, tuning)` so `#ambience-section` reflects live slider, `Raw`, and `Reset`
  changes immediately. Ship unmasked source audio (never apply heavy destructive `afftdn` denoising, brickwall
  `3 kHz` lowpass blankets, or artificial reverb) and let the user dial **Gain**, **Pitch (`-18..+6 st`)**,
  **Low-cut (HP)**, **High-cut (LP)**, and **Treble Soften (`-18..0 dB`)** live in Web
  Audio (`SoundEngine.play(..., { tuning })` / `SoundEngine.ambient(..., tuning)`) while overlaying clips over Base Noise,
  with per-clip `Loop` and `Raw` A/B bypass toggles, draggable pitch-aware seek scrubbers,
  `localStorage` persistence, one-click `Copy tuning JSON` export, and a floating
  scroll-following Mixer (`aside#settings`). Never expose personal local machine paths
  in HTML, messages, scripts, or manifests (guarded by `model/test/sound-station.test.mjs`).
- **Source provenance & game audio bake:**
  - Refresh CC0 samples/licenses (`public/sounds/manifest.json`):
    `python model/scripts/collect-sounds.py`
  - Regenerate procedural soft WAVs (`public/sounds/soft-manifest.json`):
    `python model/scripts/make-soft-sounds.py`
  - Regenerate music excerpts: `python model/scripts/collect-music.py`
  - Regenerate unmasked station & train source MP3s (`public/sounds/station/manifest.json`):
    `python model/scripts/make-station-soft-sounds.py --source-dir <field-recordings-dir> --bili-dir <bili-refs-dir>`
    (or set `GZ_FIELD_RECORDINGS_DIR` & `GZ_BILI_REFS_DIR`)
  - Bake approved cues + `traffic.mp3` + 8 station/train stems into `game/public/audio/`:
    `node tools/prepare-game-audio.mjs`
- Sound-only changes do not require GLB exports, passenger atlas bakes, or
  `npm run art:models`.

## Commands & Validation

Run from the repository root:

| Task | Command |
| --- | --- |
| Install / run / build `model/` | `npm run setup:model` · `npm run dev:model` · `npm run build:model` · `npm run preview:model` |
| Build / sync R2 / deploy `/studio` | `npm run build:studio` (`model/dist-studio/` + `r2-versions.json` + `train-catalog.json` with `VITE_STUDIO_HOSTED=1`) · `npm run sync:studio:r2` (uploads changed `anime-people/*`, `train-unity-models/*`, `train-unity-tiers/{balanced,low}/*`, & `train-previews/*` to R2 `stationdesigner-studio-assets` and updates tracked `model/worker/r2-versions.json`) · commit `model/worker/r2-versions.json` + `git push` for Cloudflare Workers Builds auto-deploy (or manual `npm run deploy:studio` on `stationdesigner.com/studio*`) |
| Sync Unity anime people → `model/` + `game/` | `npm run sync:anime-people` (add `-- --rebuild-unity` after C# model edits; `-- --skip-game-bake` for `model/` only) |
| Pre-capture 4K Unity 360° orbit / showcase / custom batch | `npm run capture:anime-orbit` · `npm run capture:anime-showcase` · `npm run capture:anime-unity -- --all-animations --mode video --resolution 2160x2160` |
| Bake game anime crowd pack from `model/` | `npm run bake:anime-game` (alias: `npm run bake:passengers`) |
| Run all `model/` unit tests | `npm --prefix model test` (focused: `node --test model/test/anime-people.test.mjs` or `sound-*.test.mjs`) |
| Sound studio browser check (needs `build:model`) | `node tools/check-sound-preview.mjs` |
| Verify baked game crowd (need `game` build) | `node --test game/test/passenger-*.test.mjs game/test/exploded-passengers.test.mjs game/test/station-staff.test.mjs` · `node tools/check-game-ramp-animation.mjs` |
| Refresh concept-art sheets (no deploy) | `npm run art:models` (add `-- --from-game` to skip `bake:passengers`) |

All browser captures write to ignored `.preview/` paths. `npm run art:models`
uses dedicated `.preview/model-art/` folders and ephemeral free ports, so it
coexists with local dev servers; inspect rendered previews under
`.preview/sheets/` at `8` s.

## Sibling Skill Routing

- [`metro-studio`](../metro-studio/SKILL.md) — standalone Studio web app (`model/anime-people.html`, `model/trains.html`, `model/sounds.html`), Train Studio lighting/PSD/Station Run, Sound Studio UI, shared i18n, and `/studio` Cloudflare Worker + R2 deploys.
- [`metro-blender-human`](../metro-blender-human/SKILL.md) — Blender 5.3 Phase 1
  (hairstyles), Phase 2 (35 outfits & 12-city × 7-role staff uniforms), and
  Phase 3 (seated drape, bag decoupling & footwear upgrades) hybrid authoring,
  headless `bpy` tooling (`tools/blender-anime/`), and live comparison inside `/anime-people.html`.
- [`metro-game`](../metro-game/SKILL.md) — game audio runtime (`game/src/app/`),
  app shell, and asset/save contracts outside `model/`.
- [`metro-game-render`](../metro-game-render/SKILL.md) — Three.js crowd shaders,
  instanced LOD rendering, and `CrowdSystem` / `passengerModel.ts`.
- [`metro-game-test`](../metro-game-test/SKILL.md) — `game/test/` suite and
  game browser verification harness.
- [`metro-unity-assets`](../metro-unity-assets/SKILL.md) — Unity procedural
  anime people asset generation (`AnimePeopleLibraryBuilder.cs`, `Resources/AnimePeople/`).
- [`metro-web`](../metro-web/SKILL.md) — concept-art sheet generation (`art/`,
  `tools/gen-art.mjs`) and site deployment after `npm run art:models`.
- [`metro-repo`](../metro-repo/SKILL.md) — top-level layout, root scripts, and
  shared performance inventory.

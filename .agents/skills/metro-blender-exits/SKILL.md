---
name: metro-blender-exits
description: Author, upgrade, inspect, export, and promote Blender 5.3 station exit canopies and uncovered head-houses (all 30 exit models across 12 cities — 6 standard Guangzhou covered/uncovered, 8 single-bay city canopies, and 16 multi-bay reference city canopies) into Unity 6 URP and Web Draco GLBs via blender/exits/, tools/blender-exits/, game/public/exits/, and game/src/render/blenderExits.ts. Use whenever modeling, upgrading, or troubleshooting exit canopies, roof-to-eave fit, uncovered exit rear signage, sign plate UVs, or exit LOD tiers.
---

# Blender 5.3 Exit Modeling Pipeline (`metro-blender-exits`)

Blender 5.3 authoring, idempotent geometry upgrade, 3-tier LOD export (`High`/`Balanced`/`Low`), GUID-safe Unity 6 URP promotion, and Web Z-up Draco sync for all **30** Station Designer station-exit models (`6` standard Guangzhou covered/uncovered + `8` single-bay city canopies + `16` multi-bay reference city canopies for Hangzhou, Tianjin, Xi'an, and Zhengzhou).

- Related skills: [`metro-unity-assets`](../metro-unity-assets/SKILL.md), [`metro-game-render`](../metro-game-render/SKILL.md), [`metro-blender-trains`](../metro-blender-trains/SKILL.md), [`metro-repo`](../metro-repo/SKILL.md).

## Source, Staging & Live Boundaries

- **Canonical Blender source project (tracked in git):** `blender/exits/`
  - `standard/` — `exit.blend` (2-bay covered Guangzhou), `exit-covered-{1,3}.blend`, `exit-uncovered-{1,2,3}.blend`
  - `cities/` — `city-exit-{beijing,chengdu,chongqing,guangzhou,nanjing,shanghai,shenzhen,wuhan}.blend`
  - `reference/` — `city-exit-{hangzhou,tianjin,xian,zhengzhou}-{1,2,3,4}.blend`
- **Staged export output (gitignored):** `.preview/blender-exits/`
  - `{high,balanced,low}/<slug>.glb` + `<slug>.validation.json` (Khronos `gltf-validator`: `0` errors / `0` warnings)
  - `renders/<slug>/{three-quarter,side,portal}.png` (Eevee 5.3 studio views)
- **Live promotion & web sync:**
  - `npm run blender:exits:promote` overwrites `unity/Assets/StationDesigner/Generated/Models/<file>.glb` **without touching `.glb.meta` GUIDs**, stages `balanced/` and `low/` under `unity/Build/model-tiers/`, and registers all 30 entries in `unity/asset-recipes/blender-exits-promoted.json` so `tools/unity-assets/export-model-tiers.mjs` preserves Blender-authored exit LODs during full tier rebuilds.
  - `npm run blender:exits:sync-web` exports pure Z-up, material-merged, Draco-compressed GLBs into `game/public/exits/{high,balanced,low}/` + `game/public/exits/manifest.json` (`~1.23 / 1.12 / 0.82 MiB` totals across all 30 exits), merging subset runs cleanly into `manifest.json` without dropping untouched slugs.

## Direct Agentic CLI Commands

All commands run from the repo root, auto-detect Blender 5.3 (`METRO_BLENDER_EXE` override), and accept optional positional slugs (e.g. `exit-uncovered-1 exit-uncovered-2 exit-uncovered-3`) or `--city <city>`:

| Command | Purpose |
| --- | --- |
| `npm run blender:exits:status` | Check Blender 5.3 availability, `.blend` count (`30/30`), staged tier counts, and promoted count. |
| `npm run blender:exits:import -- [--overwrite] [--jobs 4]` | Re-import promoted Unity exit GLBs into clean upright Z-up `.blend` files. Never pass `--overwrite` on hand-edited `.blend`s. |
| `npm run blender:exits:upgrade -- [<slug>...] [--jobs 4]` | Run idempotent `tools/blender-exits/py/upgrade_exits.py` (roof-to-eave fit across Chongqing/Nanjing/Hangzhou/Xi'an/Shanghai, uncovered exit front-frame removal & rear-railing sign mount, flat-roof standing-seam collapse, architectural drain-grate rebuild, smooth step handrails, guardrail mesh compaction, and `metro_lod_min` tier tags). |
| `npm run blender:exits:export -- [<slug>...] [--tiers high,balanced,low] [--render] [--jobs 4]` | Export Unity `High`/`Balanced`/`Low` GLBs with Khronos `gltf-validator` checks and optional Eevee renders (`--render`). |
| `npm run blender:exits:promote -- [<slug>...] [--dry-run]` | Promote validated Blender exit GLBs to Unity (`Generated/Models/` + `unity/Build/model-tiers/{balanced,low}/` + `unity/asset-recipes/blender-exits-promoted.json`). |
| `npm run blender:exits:sync-web -- [<slug>...] [--tiers high,balanced,low] [--jobs 4]` | Export Z-up material-merged Draco GLBs to `game/public/exits/` and merge into `game/public/exits/manifest.json`. |

## Technical Contracts (Must Preserve)

1. **Unity & Web Hierarchy:**
   - **Unity (`export_part.py`):** `AuxScene` → `<PartId>` (`-90° X`, `export_yup=False`) → `exit-threshold` (at `metro_threshold_origin`, counter-scaled along Y on stretched exits by `FitExitPrefab`), body/signage meshes, and basis anchors (`AxisX`, `Front`, `Up`, `Approach`).
   - **Web (`export_web_part.py` & `game/src/render/blenderExits.ts`):** Pure Z-up (`export_yup=False`, no `-90° X` wrapper), strips `exit-concrete-base` (Web `ExitModel.ts` builds dynamic wellway-cutout pads), preserves `exit-threshold` for unstretched tread depth, keeps signage/logo nodes independent, strips baked primary header PNGs, and merges remaining static opaque/glass body meshes by material slot. In headless Node tests (`typeof window === 'undefined'`), `tryBuildBlenderExitShell` returns `null` so procedural `ExitModel.ts` remains the synchronous fallback.
2. **Sign Plate UV Orientation (`vTop = 1, vBot = 0`):**
   - All primary entrance/rooftop/portal sign meshes (`*-entrance-sign`, `beijing-rooftop-{front,side}-sign`, `nanjing-portal-live-label*`) export glTF UVs with `v = 1` at physical top (`+Z`) and `v = 0` at physical bottom (`-Z`).
   - **Web (`blenderExits.ts`) MUST keep Three.js `CanvasTexture` default `flipY = true`** (never set `map.flipY = false` on live canvas headers or `nanjing-portal-live-label`), so `v = 1` samples canvas `y = 0` (top). Baked secondary logo PNGs (Shanghai/Shenzhen/Nanjing/Tianjin emblems) are stored inverted per glTF spec so `GLTFLoader`'s `flipY = false` displays them upright.
   - **Unity (`StationExitArtwork.BuildUprightPlate`)** inspects `bakedTopV` against world up and self-corrects V orientation identically across all 30 models.
3. **Uncovered Exits (`exit-uncovered-{1,2,3}`):**
   - Omit the tall freestanding front portal frame (`exit-open-portal-*`, `exit-column-cladding`, `exit-shutter-*`, `exit-flood-channel*`); keep granite flood steps, nosing, drain grate, step handrails, and low stone `exit-step-cheek`.
   - Mount `exit-sign-board` (`darkSteel`, `W - 0.16 × 0.12 × 0.62 m`) and `exit-entrance-sign` (`+Y` facing the wellway/steps) centered in the rear guardrail glass at `y = -5.50`, `z = 1.10` (house-local `z = 0.65`). Keep procedural `ExitPortal.ts` / `ExitModel.ts` in lockstep.
4. **LOD Budgets & Tier Rebuilds:**
   - Every exit must satisfy `Low / High <= 50%` triangles (guarded by `game/test/blender-exits.test.mjs`).
   - After `npm run blender:exits:promote`, rebuild Unity tier prefabs via live Editor (`unity command --project-path unity --timeout 300 metro build_model_tiers_cli --only "Exit*,CityExit*"`) or isolated batch (`unity/scripts/metro-unity.ps1 build-model-tiers -Manifest unity/Build/model-tiers -Only "Exit*,CityExit*"`).

## Verification

```powershell
node --test game/test/blender-exits.test.mjs
powershell -ExecutionPolicy Bypass -File unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter "StationExit"
```

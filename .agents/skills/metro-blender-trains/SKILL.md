---
name: metro-blender-trains
description: Author, modify, inspect, export, and promote Blender 5.3 rolling-stock train models (Types A, B, C, D, L modular car bodies, grooved passenger doors, non-flat recessed driver doors, detailed driver cabs, interiors, bogies/couplers, gangways, roof wells, pantograph, collector shoe, and city marks) into Unity 6 URP and Web via blender/trains/, tools/blender-trains/, and .preview/blender-trains/. Use whenever modeling, upgrading, or troubleshooting train geometry, door recesses, driver cabs, train LOD tiers, or promoting Blender train GLBs to Unity/Web.
---

# Blender 5.3 Train Modeling Pipeline (`metro-blender-trains`)

Blender 5.3 authoring, 4-tier LOD export (`Ultra` lossless + `High`/`Balanced`/`Low`), and Unity 6 URP + Web Draco promotion pipeline for all **36** rolling-stock assets (`5` stock classes × `6` modular car parts + `pantograph` + `collector-shoe` + `4` city cab marks).

- Live 3D Train Studio: `http://localhost:5175/trains.html` (`npm run dev:model`, 4-LOD switcher defaulting to `Ultra` — see [metro-studio](../metro-studio/SKILL.md)).
- Reference guides:
  - [references/contracts-and-lod.md](references/contracts-and-lod.md) — High car 1% triangle budget (`high.mjs`), lossless staged GLB optimization (`train_indices.py`), and technical contracts (coordinates, collections, door clips, materials, gangways, bogies).
  - [references/doors-cabs-and-walkthrough.md](references/doors-cabs-and-walkthrough.md) — Automated hero upgrade pass (`upgrade_train_models.py`), grooved passenger doors, driver doors, Chinese driver cabs, city cab fronts/liveries, and walkthrough/crew-door clearance checks.
- Related skills: [`metro-unity-assets`](../metro-unity-assets/SKILL.md), [`metro-unity`](../metro-unity/SKILL.md), [`metro-studio`](../metro-studio/SKILL.md), [`metro-game-sim`](../metro-game-sim/SKILL.md).

## Source, Staging & Live Promotion Boundary

- **Canonical Blender sources (tracked in git, `blender/trains/`):**
  - `type-a/` (`3.0 × 22.0 m`, 5 doors/side), `type-b/` (`2.8 × 19.5 m`, 4 doors/side), `type-c/` (`2.6 × 19.0 m`, 4 doors/side), `type-d/` (`3.3 × 20.1 m`, `4.6 m` cab, `0.8 m` single crew end door + `1.4 m` passenger doors), `type-l/` (`2.8 × 16.8 m`, 3 doors/side) — each with `{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend`.
  - `shared/` — `pantograph.blend`, `collector-shoe.blend` (`build_collector_shoe.py`, mounted on third-rail consists via `metro install_collector_shoes_cli`), and `train-mark-{beijing,chongqing,guangzhou,nanjing}.blend`.
- **Staged exports (gitignored, `.preview/blender-trains/`):** `ultra/`, `high/`, `balanced/`, `low/` `.glb` + `.validation.json` (`0` errors, `0` warnings), Eevee renders, `manifest.json`, and `index.html`.
- **Promotion:** Edits stay staged until `npm run blender:trains:promote` overwrites `unity/Assets/StationDesigner/Generated/Models/<file>.glb` **preserving `.glb.meta` GUIDs**, stages `ultra/`/`balanced/`/`low/` into `unity/Build/model-tiers/`, and registers them in `unity/asset-recipes/blender-trains-promoted.json`.

## Direct Agentic CLI Commands

All commands run from the repo root, auto-detect Blender 5.3 (`METRO_BLENDER_EXE` overrides), and emit `METRO_BLENDER_JSON:`:

| Command | Purpose |
| --- | --- |
| `npm run blender:trains:status` | Check Blender 5.3, `.blend` count (`36/36`), staged tier counts, and promoted count. |
| `npm run blender:trains:import -- [--stock A] [--overwrite] [--jobs 4]` | Re-import Unity train GLBs into Z-up `.blend` files (never `--overwrite` remodeled parts). |
| `npm run blender:trains:inspect -- <slug-or-blend>` | Headless JSON audit of collections, tris, bounds, door leaves, and material slots. |
| `npm run blender:trains:export -- (<slug> \| --cars \| --stock A \| --formations \| --all) [--tiers high,balanced,low] [--lossless-high] [--render] [--jobs 4]` | Export tiers with `OpenPlus`/`OpenMinus` clips, `gltf-validator`, optional Eevee renders (use `--jobs 1` with `--render` on Windows NVIDIA), and update `index.html`. |
| `npm run blender:trains:render -- (<slug> \| --stock A \| --all) [--jobs 4]` | Export + render multi-angle Eevee previews into `.preview/blender-trains/renders/<slug>/`. |
| `npm run blender:trains:promote -- [<slug>...] [--stock A] [--dry-run]` | Promote validated formation GLBs to Unity (GUID-safe) and register in `blender-trains-promoted.json`. |
| `npm run blender:trains:sync-web -- [--stock A] [--tiers high,balanced,low] [--jobs 4]` | Export Z-up material-merged Draco 3-tier GLBs to `game/public/trains/` + Draco decoder to `game/public/draco/`. |
| `npm run blender:trains:exec -- <slug-or-blend> (--script <py> \| --expr "<py>") [--save]` | Run headless `bpy` scripts/expressions against a train `.blend`. |
| `npm run blender:trains:cull-hidden -- (<slug> \| --cars \| --stock A) [--dry-run] [--jobs 4]` | Animation-safe global visibility hidden-face culler (`py/cull_hidden_faces.py`). |
| `npm run blender:trains:optimize -- (<slug> \| --cars \| --stock A) [--lossless-only] [--dry-run] [--jobs 4]` | Mesh reduction (`py/optimize_train_meshes.py`; `--lossless-only` for coplanar `0.1°` flat dissolve). |
| `npm run blender:trains:shape:baseline` / `shape:check` | Deterministic CPU `BVHTree` canonical shape signature capture and regression check (`py/shape_check.py`). |

## Export, Review & Promote Workflow

```powershell
# 1. Audit geometry, bounds, doors, and material slots
npm run blender:trains:inspect -- train-a-cab-lead

# 2. Export Ultra/High/Balanced/Low GLBs + gltf-validator + walkthrough checks
npm run blender:trains:export -- --cars --tiers high,balanced,low --jobs 4
node tools/blender-trains/check-walkthrough.mjs
node tools/blender-trains/check-crew-doors.mjs

# 3. Promote validated GLBs into Unity (preserves .glb.meta GUIDs)
npm run blender:trains:promote

# 4. Rebuild Unity independent 4-tier train prefabs
# Live Editor:
unity command --project-path (Resolve-Path .\unity).Path --timeout 600 metro build_model_tiers_cli --only "Formation*"
# Isolated batch:
powershell -NoProfile -ExecutionPolicy Bypass -File unity/scripts/metro-unity.ps1 build-model-tiers -Manifest unity/Build/model-tiers -Only "Formation*"

# 5. Export Web Z-up Draco GLBs into game/public/trains/
npm run blender:trains:sync-web -- --jobs 4
npm --prefix game run build

# 6. Verify Unity EditMode train & LOD contracts
powershell -NoProfile -ExecutionPolicy Bypass -File unity/scripts/metro-unity.ps1 test -Mode EditMode -TestFilter "StationModelLodTests|TrainFormationTests|TrainConsistTests|AllTwentyFiveOverheadFormationsCarryPantographsAndAllTwentyFiveThirdRailCarryNone|PromotedFormationsCarryCarsMinusOneGangwaysSpanningCarGap"
```

> [!IMPORTANT]
> Never delete or regenerate `.glb.meta` files under `unity/Assets/StationDesigner/Generated/Models/` when promoting Blender trains — all 50 `Formation*.prefab` assets bind to the existing `.glb` GUIDs. `npm run blender:trains:promote` enforces this automatically.

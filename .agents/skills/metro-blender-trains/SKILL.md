---
name: metro-blender-trains
description: Author, modify, inspect, export, and promote Blender 5.3 rolling-stock train models (Types A, B, C, D, L modular car bodies, grooved passenger doors, non-flat recessed driver doors, detailed driver cabs, interiors, bogies/couplers, gangways, roof wells, pantograph, and city marks) into Unity 6 URP via blender/trains/, tools/blender-trains/, and .preview/blender-trains/. Use whenever modeling, upgrading, or troubleshooting train geometry, door recesses, driver cabs, train LOD tiers, or promoting Blender train GLBs to Unity.
---

# Blender 5.3 Train Modeling Pipeline (`metro-blender-trains`)

Blender 5.3 authoring, 3-tier LOD export, and Unity 6 URP promotion pipeline for all **35** Station Designer rolling-stock assets (`5` stock classes × `6` modular car parts + `1` shared pantograph + `4` city cab marks).

- Live 3D Train Studio & Workbench: `http://localhost:5175/trains.html` (`npm run dev:model` — **Live 3D Studio** + **Catalogue & Workbench (35)** supporting single-module & 3-car consist assembly, `Staging (Blender) | Shipped (Unity) | Side-by-Side 3D` lockstep compare, `OpenPlus`/`OpenMinus` door scrubbing, 11 inspection camera presets including `Driver Cab`, `Crew Door`, `Doorway`, `Interior`, `Bogie`, live livery swatches, cutaway roof, and one-click Blender Export/Audit/Promote via `/api/blender-trains/*`).
- Local reference photo archive (gitignored, optional): `.preview/wiki-train-ref/index.html`
- Related skills: [`metro-unity-assets`](../metro-unity-assets/SKILL.md), [`metro-unity`](../metro-unity/SKILL.md), [`metro-blender-human`](../metro-blender-human/SKILL.md), [`metro-game-sim`](../metro-game-sim/SKILL.md).

## Hard Staging Boundary (Not In-Game Until Promoted)

- **Canonical Blender source project (tracked in git):** `blender/trains/`
  - `type-a/` — `train-a-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`3.0 m × 22.0 m`, 5 doors/side, `1.4 m` door width)
  - `type-b/` — `train-b-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`2.8 m × 19.5 m`, 4 doors/side, `1.3 m` door width)
  - `type-c/` — `train-c-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`2.6 m × 19.0 m`, 4 doors/side, `1.2 m` door width)
  - `type-d/` — `train-d-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`3.3 m × 20.1 m`, `4.6 m` streamlined cab, `0.8 m` single end door + `1.4 m` double doors)
  - `type-l/` — `train-l-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`2.8 m × 16.8 m`, 3 doors/side, `1.4 m` door width)
  - `shared/` — `pantograph.blend` + `train-mark-{beijing,chongqing,guangzhou,nanjing}.blend`
- **Staged export output (gitignored):** `.preview/blender-trains/`
  - `high/<file>.glb`, `balanced/<file>.glb`, `low/<file>.glb` + `<file>.validation.json` (Khronos `gltf-validator` reports — must be `0` errors, `0` warnings)
  - `renders/<slug>/{three-quarter,side,cab-front,doorway}.png` (Eevee 5.3 studio previews)
  - `manifest.json` + interactive gallery `index.html`
- **Live promotion boundary:** Edits stay in `blender/trains/` and `.preview/blender-trains/` until you run `npm run blender:trains:promote`, which overwrites `unity/Assets/StationDesigner/Generated/Models/<file>.glb` **without touching `.glb.meta` GUIDs**, stages `balanced/` and `low/` under `.preview/unity/model-tiers/`, and records promoted parts in `unity/asset-recipes/blender-trains-promoted.json` so `tools/unity-assets/export-model-tiers.mjs` preserves Blender-authored train LODs instead of overwriting them with legacy Three.js procedural geometry.

## Direct Agentic CLI Commands

All commands run from the repo root, auto-detect Blender 5.3 (`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`, overridable via `METRO_BLENDER_EXE`), and emit structured JSON (`METRO_BLENDER_JSON:`):

| Command | Purpose |
| --- | --- |
| `npm run blender:trains:status` | Check Blender 5.3 detection, migrated `.blend` count (`35/35`), staged tier counts, promoted count, and local reference photo count. |
| `npm run blender:trains:import -- [--stock A] [--overwrite] [--jobs 4]` | Re-import promoted Unity train GLBs into clean upright Z-up `.blend` files under `blender/trains/`. Never pass `--overwrite` on parts you have already remodeled in Blender! |
| `npm run blender:trains:inspect -- <slug-or-blend>` | Headless JSON audit of collections, triangle counts, world bounds, door leaf counts (`DoorsPlus`/`DoorsMinus`), material slots, and contract warnings. |
| `npm run blender:trains:export -- (<slug> \| --stock A \| --formations \| --all) [--tiers high,balanced,low] [--render] [--jobs 4]` | Export `High`/`Balanced`/`Low` `.glb`s with auto-generated `OpenPlus`/`OpenMinus` door clips, run Khronos `gltf-validator` (`0` errors / `0` warnings), optionally render Eevee studio views, and update `.preview/blender-trains/index.html`. |
| `npm run blender:trains:render -- (<slug> \| --stock A \| --all) [--jobs 4]` | Export + render multi-angle Eevee 5.3 previews (`three-quarter`, `side`, `cab-front`, `doorway`) into `.preview/blender-trains/renders/<slug>/`. |
| `npm run blender:trains:promote -- [<slug>...] [--stock A] [--dry-run]` | Promote validated Blender GLBs to Unity (`Generated/Models/` + `.preview/unity/model-tiers/{balanced,low}/`) and register them in `unity/asset-recipes/blender-trains-promoted.json`. |
| `npm run blender:trains:exec -- <slug-or-blend> (--script <py> \| --expr "<py>") [--save]` | Run headless `bpy` modeling, UV, bevel, or cleanup scripts directly against a train `.blend` in Blender 5.3. |

## Technical Contracts (Must Preserve)

Every Unity formation (`50` formations + `@zoo`), `TrainDoorRig.cs`, `TrainLiveryBinder.cs`, `TrainLampRig.cs`, and `ModelTierPrefabBuilder.cs` relies on these invariants:

1. **Coordinate System & Root Hierarchy:**
   - **Inside Blender `.blend`:** Pure upright **Z-up** in metres (`+X` = toward leading cab nose, `+Y` = `+` door bank / platform side, `+Z` = up, track-top origin `Z = 0`).
   - **On Export (`export_part.py`):** Objects are wrapped under `<PartId>` → `<PartId>Part` (e.g., `TrainACabLead` → `TrainACabLeadPart`) and exported with `export_yup=True`, which maps `(x, y, z)_blender -> (x, z, -y)_gltf` — identical to `export-formations.mjs` and `glTFast`'s deterministic prefab fileIDs.
   - **Never rename** the scene custom properties (`metro_train_id`, `metro_train_slug`, `metro_train_kind`, `metro_train_stock`, `metro_train_lamp`, `metro_train_file`).
2. **Dimensional Hardpoints (`game/src/sim/stock.ts` & `TrainConsist.cs`):**
   - `CABIN_FLOOR_Z = 0.62 m` (riders stand here; aligns flush with platform `+1.0 m` at `TRAIN_ORIGIN_Z = 0.38 m`).
   - `DOOR_SILL_Z = 0.57 m`, `DOOR_HEAD_Z = 2.63 m`, `CABIN_CEILING_Z = 2.99 m`.
   - `CAR_GAP = 0.55 m` → inboard car body face must sit cleanly at `±(stock.length - 0.55) / 2` so inter-car gangways seal without gaps or Z-fighting.
   - **Roof well gap:** `2.24 m` span (`±1.12 m`) centered at `Ref_RoofWell_Centre`, floor at `PANTOGRAPH_MOUNT_Z = 2.85 m`; plain roof crown at `3.15 m` (A/B/C/L) or `3.25 m` (D); pantograph carbon contact at `PANTOGRAPH_CONTACT_Z = 3.57 m`.
   - Use the non-exported `Hardpoints` collection empties (`Ref_DoorCentre_NN_Plus/Minus`, `Ref_CabinFloor_Z062`, `Ref_DoorSill_Z057`, `Ref_DoorHead_Z263`, `Ref_PlatformEdge_PlusY/MinusY`, `Ref_RoofWell_Centre`) as visual snap guides when modeling.
3. **Collection Conventions:**
   - **Exported collections:**
     - `TrainBody` — exterior shell, roof runs, glazing, door pocket jambs/grooves, livery bands, exterior marks, lamps.
     - `DriverCab` — driver cab interior, wrap-around console, MFD screens, switches, seat, cab bulkhead, recessed driver crew doors, wipers.
     - `PassengerInterior` — cabin floor, ceiling, seats, stanchions, grab poles, straps, LCD route maps, gangway end walls.
     - `DoorsPlus` — sliding passenger door leaves on the `+Y` bank.
     - `DoorsMinus` — sliding passenger door leaves on the `-Y` bank.
     - `BogiesUnderframe` — bogies, wheels, axles, couplers, inverters, HV boxes, battery boxes, skirts.
     - `RoofEquipment` — HVAC units, roof conduits, pantograph assembly.
   - **Non-exported collections (stripped automatically on export):** `Hardpoints`, `StudioRig`.
4. **Passenger Door Leaves & Auto-Generated Clips (`TrainDoorRig.cs`):**
   - Each movable passenger door leaf **must** remain a separate mesh object in `DoorsPlus` or `DoorsMinus` named `<PartId>Door<NN>` (matches Unity's `Regex(@"Door\d+$")`), with its **object origin at its closed position** (`rotation = (0, 0, 0)`, `scale = (1, 1, 1)`).
   - Keep custom properties on each door leaf: `metro_side` (`+1` or `-1`), `metro_open_sign` (`+1.0` or `-1.0`), `metro_travel` (`doorWidth / 2` for double doors; `0.8` for Type D single end doors), `metro_plug_travel` (`0.06`).
   - **You never have to hand-keyframe doors in Blender.** `export_part.py` reads each door leaf's closed origin + custom properties and automatically generates linear `OpenPlus` and `OpenMinus` 1.0-second clips (`0.00 s` closed → `0.18 s` plug out `±0.06 m` in Y → `1.00 s` slide `openSign * travel` in X).
5. **Required Material Slot Names (`TrainLiveryBinder.cs` & `TrainLampRig.cs`):**
   - Keep these exact material names (no `.001` suffixes!) wherever dynamic runtime binding applies:
     - `lineLivery` — dynamic per-line exterior colour band (recolored at runtime per metro line).
     - `bCabAccent` — Type B harmonised lower cab accent strip.
     - `trainMark`, `chongqingTrainMark`, `nanjingTrainMark` — dynamic city nose/side emblem quads.
     - `headlight` (on `cab-lead`) and `taillight` (on `cab-trail`) — measured by `TrainLampRig` to anchor volumetric headlight/taillight beam cones and flares.
     - `trainGlass` / `glass` — transparent glazing (keep `Alpha` / `BLEND` material setting so `glTFast` assigns transparent queue).
     - `cabinFloor`, `cabinLight`, `driverCabDisplay`, `cabinRouteArtwork`, `cabinTvArtwork` — interior surfaces & emissives.
      - Pack any new image textures (`File → External Data → Pack Resources` or `bpy.ops.file.pack_all()`) so every `.blend` stays self-contained.
   - **Zero coplanar seams:** Never leave interior partitions (`*-driver-cab-partition`), floor slabs (`cabin-floor`), or interior linings coplanar with the outer shell (`cab-shell`, `d-cab-shell`, `car-end-bulkhead`). Keep partitions inset `≥ 25 mm`, floor slabs trimmed `≥ 20 mm` inside outer bulkhead faces, and any separate exterior livery/trim overlays offset cleanly (`≥ 4 mm`) — or prefer assigning `lineLivery` directly to face material slots on one continuous bodyside mesh. (`tools/blender-trains/py/fix_coplanar_seams.py` holds the idempotent baseline cleanup pass.)
6. **3-Tier LOD Rules (`High` / `Balanced` / `Low`):**
   - `export_part.py` exports all 3 tiers from the same `.blend`:
     - **Micro-detail culling:** Tag fine close-up geometry (individual cab pushbuttons, rotary knobs, louvers, interior straps, bogie bolts) with custom property `metro_lod_min = "high"` (or place in a sub-collection named `DetailHighOnly`) so `Balanced` and `Low` drop it cleanly. Use `metro_lod_min = "balanced"` (or `DetailBalancedUp`) to keep in `High`/`Balanced` and omit in `Low`.
     - **Artist-authored LOD overrides:** If you add collections named `LOD_Balanced` or `LOD_Low`, `export_part.py` exports those directly instead of auto-decimating.
     - **Default auto-LOD:** When no override collection is present, `export_part.py` applies UV/material/seam-delimited `DECIMATE` (`~50%` Balanced, `~25%` Low) to dense meshes while preserving low-poly flat planes and door silhouettes.

## How to Modify Train Models in Blender

### 1. Grooved & Recessed Passenger Doors
1. Open `blender/trains/type-<a>/train-a-cab-lead.blend` (or `train-a-mid.blend`) in Blender 5.3.
2. Turn on `Hardpoints` in the viewport so `Ref_DoorCentre_*`, `Ref_DoorSill_Z057`, `Ref_DoorHead_Z263`, and `Ref_PlatformEdge_*` are visible.
3. **Door pocket recess (`TrainBody`):** Cut/inset the doorway opening in the bodyside shell `30–50 mm` inward with chamfered/beveled jambs, top rain-gutter drip rail, stepped threshold sill, and dark rubber pocket seal (`rubber` material) so doorways read as real recessed grooves rather than flat painted lines.
4. **Curved/beveled plug-door leaves (`DoorsPlus` / `DoorsMinus`):** Edit or replace each `<PartId>Door<NN>` mesh geometry *in Edit Mode* (or copy mesh data onto the existing door object) so the leaf's object name, closed origin, and `metro_*` custom properties stay intact:
   - Match the bodyside curvature profile cleanly, add a `10–15 mm` chamfered perimeter reveal, recessed vertical window frame with rubber gasket (`rubber`), central meeting-edge rubber nosing, and interior grab recess.
   - Keep outward projection within `Ref_PlatformEdge_*` (`≤ +0.06 m` plug travel must clear the platform screen door!).

### 2. Non-Flat Recessed Driver Doors
1. Work in `TrainBody` (outer bodyside recess) and `DriverCab` (driver crew door panel & frame) on `train-<stock>-cab-lead.blend`.
2. Cut a real `35–45 mm` stepped door surround recess into the cab side shell instead of sticking a flat plate onto the exterior skin.
3. Model the driver door inset flush inside the groove with:
   - Chamfered perimeter reveal seam (`6–8 mm` dark shadow gap),
   - Recessed exterior vertical grab-handle pocket & push-latch handle,
   - Recessed drop-window frame with rounded rubber seal (`rubber`) and real glazed pane (`trainGlass`),
   - Interior trim panel & kick-plate visible from inside the driver cab.

### 3. High-Detail Driver Cab Interior (Class 700 / Guangzhou A8 Standard)
1. Work in `DriverCab` on `train-<stock>-cab-lead.blend` (reference `.preview/wiki-train-ref/index.html` → filter `Driver Cab`).
2. Author clean layered cab architecture:
   - **Wrap-around angled console** following the cab nose curve, with separate recessed hoods for 3–5 MFD displays (`driverCabDisplay` emissive texture atlas) and angled side auxiliary wings.
   - **Physical controls (`DetailHighOnly`):** Master traction/brake controller lever, red mushroom emergency stop button with yellow collar, illuminated pushbuttons, rotary selectors, analog air-brake gauge, horn/AWS switches.
   - **Cab envelope:** Curved A-pillars framing the windscreen, dark anti-glare glare-shield brow, recessed green/blue grab handles, louvered side HVAC vents, tread-plate/ribbed floor deck at `CABIN_FLOOR_Z = 0.62 m`, sculpted ergonomic driver seat with armrests, and rear cab partition with glazed observation door.
3. Put small switches/fasteners/louvers into `DetailHighOnly` so `High` looks hero-grade up close while `Balanced` & `Low` stay within frame-time budgets.

### 4. Keeping `cab-lead` and `cab-trail` Synchronized
- Author cab shell, driver doors, driver cab interior, and passenger doors on `train-<stock>-cab-lead.blend` first.
- When `cab-lead` is approved, update `train-<stock>-cab-trail.blend` by mirroring/rotating the updated cab geometry `180°` around Z (so the nose faces `-X`), swapping `headlight` material assignments to `taillight`, verifying `Train<Stock>CabTrailDoor<NN>` names & `metro_*` properties, and running `npm run blender:trains:inspect -- train-<stock>-cab-trail`.

## Export, Review & Promote to Unity

```powershell
# 1. Audit geometry, bounds, doors, and required material slots
npm run blender:trains:inspect -- train-a-cab-lead

# 2. Export High/Balanced/Low GLBs + validate with gltf-validator + render Eevee previews
npm run blender:trains:export -- train-a-cab-lead --render
# Open .preview/blender-trains/index.html to inspect renders & tri budgets

# 3. Promote validated GLBs into Unity (preserves .glb.meta GUIDs & registers in blender-trains-promoted.json)
npm run blender:trains:promote -- train-a-cab-lead

# 4. Rebuild Unity independent 3-tier train prefabs (High/Balanced/Low)
# Option A (live Unity Editor running):
./unity/scripts/metro-editor.ps1 command metro build_model_tiers --only "Formation*"
# Option B (isolated batch build):
./unity/scripts/metro-unity.ps1 build-model-tiers -Manifest .preview/unity/model-tiers

# 5. Verify Unity EditMode train contracts (door alignment, livery, lamps, rail parity)
./unity/scripts/metro-editor.ps1 test editmode --filter "StationTrain"
```

> [!IMPORTANT]
> Never delete or regenerate `.glb.meta` files under `unity/Assets/StationDesigner/Generated/Models/` when promoting Blender trains — all 50 `Formation*.prefab` assets bind to the existing `.glb` GUIDs. `npm run blender:trains:promote` enforces this automatically.

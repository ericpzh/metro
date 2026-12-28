---
name: metro-blender-trains
description: Author, modify, inspect, export, and promote Blender 5.3 rolling-stock train models (Types A, B, C, D, L modular car bodies, grooved passenger doors, non-flat recessed driver doors, detailed driver cabs, interiors, bogies/couplers, gangways, roof wells, pantograph, and city marks) into Unity 6 URP via blender/trains/, tools/blender-trains/, and .preview/blender-trains/. Use whenever modeling, upgrading, or troubleshooting train geometry, door recesses, driver cabs, train LOD tiers, or promoting Blender train GLBs to Unity.
---

# Blender 5.3 Train Modeling Pipeline (`metro-blender-trains`)

Blender 5.3 authoring, 3-tier LOD export, and Unity 6 URP promotion pipeline for all **35** Station Designer rolling-stock assets (`5` stock classes × `6` modular car parts + `1` shared pantograph + `4` city cab marks).

- Live 3D Train Studio & Workbench: `http://localhost:5175/trains.html` (`npm run dev:model` — **Live 3D Studio** + **Catalogue & Workbench (35)** with strict ZH/EN i18n separation backed by `model/src/i18n/messages.js` and `studio-i18n.js`, always rendering the Blender model — local staging tier GLB when present, else Unity tier / promoted Blender GLB, with a 3-LOD tier switcher `High`/`Balanced`/`Low` `#tier-seg` (`?tier=` / `?lod=`) in both local dev and hosted `/studio/` via R2 `train-unity-tiers/{balanced,low}/*` and no source switcher or side-by-side comparison viewport — supporting single-module & 3-car consist assembly, `OpenPlus`/`OpenMinus` door scrubbing, single-row 11-preset camera dock including `Driver Cab`, `Crew Door`, `Doorway`, `Interior`, `Bogie`, live livery swatches, cutaway roof, and one-click Blender Export/Audit/Promote via `/api/blender-trains/*`).
- Local reference photo archive (gitignored, optional): `.preview/wiki-train-ref/index.html`
- Related skills: [`metro-unity-assets`](../metro-unity-assets/SKILL.md), [`metro-unity`](../metro-unity/SKILL.md), [`metro-blender-human`](../metro-blender-human/SKILL.md), [`metro-game-sim`](../metro-game-sim/SKILL.md).

## Hard Staging Boundary (Not In-Game Until Promoted)

- **Canonical Blender source project (tracked in git):** `blender/trains/`
  - `type-a/` — `train-a-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`3.0 m × 22.0 m`, 5 doors/side, `1.4 m` door width)
  - `type-b/` — `train-b-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`2.8 m × 19.5 m`, 4 doors/side, `1.3 m` door width)
  - `type-c/` — `train-c-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`2.6 m × 19.0 m`, 4 doors/side, `1.2 m` door width)
  - `type-d/` — `train-d-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`3.3 m × 20.1 m`, `4.6 m` streamlined cab, `0.8 m` single crew end door inside the cab vestibule + `1.4 m` double passenger doors)
  - `type-l/` — `train-l-{cab-lead,cab-trail,mid,roof-plain,roof-well,gangway}.blend` (`2.8 m × 16.8 m`, 3 doors/side, `1.4 m` door width)
  - `shared/` — `pantograph.blend` + `train-mark-{beijing,chongqing,guangzhou,nanjing}.blend`
- **Staged export output (gitignored):** `.preview/blender-trains/`
  - `high/<file>.glb`, `balanced/<file>.glb`, `low/<file>.glb` + `<file>.validation.json` (Khronos `gltf-validator` reports — must be `0` errors, `0` warnings)
  - `renders/<slug>/{three-quarter,side,cab-front,doorway}.png` (Eevee 5.3 studio previews)
  - `manifest.json` + interactive gallery `index.html`
- **Live promotion boundary:** Edits stay in `blender/trains/` and `.preview/blender-trains/` until you run `npm run blender:trains:promote`, which overwrites `unity/Assets/StationDesigner/Generated/Models/<file>.glb` **without touching `.glb.meta` GUIDs**, stages `balanced/` and `low/` under `unity/Build/model-tiers/`, and records promoted parts in `unity/asset-recipes/blender-trains-promoted.json` so `tools/unity-assets/export-model-tiers.mjs` preserves Blender-authored train LODs instead of overwriting them with legacy Three.js procedural geometry.

## Direct Agentic CLI Commands

All commands run from the repo root, auto-detect Blender 5.3 (`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`, overridable via `METRO_BLENDER_EXE`), and emit structured JSON (`METRO_BLENDER_JSON:`):

| Command | Purpose |
| --- | --- |
| `npm run blender:trains:status` | Check Blender 5.3 detection, migrated `.blend` count (`35/35`), staged tier counts, promoted count, and local reference photo count. |
| `npm run blender:trains:import -- [--stock A] [--overwrite] [--jobs 4]` | Re-import promoted Unity train GLBs into clean upright Z-up `.blend` files under `blender/trains/`. Never pass `--overwrite` on parts you have already remodeled in Blender! |
| `npm run blender:trains:inspect -- <slug-or-blend>` | Headless JSON audit of collections, triangle counts, world bounds, door leaf counts (`DoorsPlus`/`DoorsMinus`), material slots, and contract warnings. |
| `npm run blender:trains:export -- (<slug> \| --stock A \| --formations \| --all) [--tiers high,balanced,low] [--render] [--jobs 4]` | Export `High`/`Balanced`/`Low` `.glb`s with auto-generated `OpenPlus`/`OpenMinus` door clips, run Khronos `gltf-validator` (`0` errors / `0` warnings), optionally render Eevee studio views (use `--jobs 1` with `--render` on Windows NVIDIA to avoid `nvoglv64.dll` OpenGL context contention), and update `.preview/blender-trains/index.html`. |
| `npm run blender:trains:render -- (<slug> \| --stock A \| --all) [--jobs 4]` | Export + render multi-angle Eevee 5.3 previews (`three-quarter`, `side`, `cab-front`, `doorway`) into `.preview/blender-trains/renders/<slug>/`. |
| `npm run blender:trains:promote -- [<slug>...] [--stock A] [--dry-run]` | Promote validated Blender formation GLBs to Unity (`Generated/Models/` + `unity/Build/model-tiers/{balanced,low}/`) and register them in `unity/asset-recipes/blender-trains-promoted.json`. |
| `npm run blender:trains:sync-web -- [--stock A] [--tiers high,balanced,low] [--jobs 4]` | Export Z-up, material-merged, Draco-compressed 3-tier GLBs (`high`/`balanced`/`low`) into `game/public/trains/` and copy Three.js's local Draco WASM decoder into `game/public/draco/` for `game/src/render/blenderTrains.ts`. |
| `npm run blender:trains:exec -- <slug-or-blend> (--script <py> \| --expr "<py>") [--save]` | Run headless `bpy` modeling, UV, bevel, or cleanup scripts directly against a train `.blend` in Blender 5.3. |

## Technical Contracts (Must Preserve)

Every Unity formation (`50` formations + `@zoo`), `TrainDoorRig.cs`, `TrainLiveryBinder.cs`, `TrainLampRig.cs`, and `ModelTierPrefabBuilder.cs` relies on these invariants:

1. **Coordinate System & Root Hierarchy:**
   - **Inside Blender `.blend`:** Pure upright **Z-up** in metres (`+X` = toward leading cab nose, `+Y` = `+` door bank / platform side, `+Z` = up, track-top origin `Z = 0`).
   - **On Export (`export_part.py`):** Objects are wrapped under `<PartId>` → `<PartId>Part` (e.g., `TrainACabLead` → `TrainACabLeadPart`) inside `scene.name = "AuxScene"` with `root.rotation_euler.x = -math.pi / 2` and `export_yup=False` across **all** formation parts (cars, roofs, gangways, and pantograph), preserving exact `glTFast` sub-asset fileIDs in Unity's `Formation*.prefab` assets.
- **On Web Sync (`export_web_part.py` / `sync-web.mjs`):** Exports all 31 formation parts across `High`/`Balanced`/`Low` directly in Z-up (`export_yup=False`), merges static non-door meshes by material slot (`~1,245 → ~50` meshes), strips the four baked interior screen PNGs (`cabinRouteArtwork`, `cabinTvArtwork`, `cabinGangwayArtwork`, `cabinNetworkMap`) because `game/src/render/blenderTrains.ts` paints them dynamically at runtime, keeps `Train*DoorNN` leaves independent with `metro_*` glTF extras (`export_extras=True`), and applies Draco mesh compression (`~21.2 / 17.9 / 13.5 MiB` per tier across all 5 stocks) under `game/public/trains/`. `game/src/render/blenderTrains.ts` loads the active tier lazily in browsers (falling back to procedural `TrainModel` in headless Node tests), binds shared `ModelMaterials` / `trainCabinRefitFor` / per-consist `lineLivery`, `chongqingTrainMark`, and live station/city-adaptive screen textures (`flipY = false` on both `map` and `emissiveMap`), and hot-swaps any placeholder consists once ready.
   - **Never rename** the scene custom properties (`metro_train_id`, `metro_train_slug`, `metro_train_kind`, `metro_train_stock`, `metro_train_lamp`, `metro_train_file`).
2. **Dimensional Hardpoints (`game/src/sim/stock.ts` & `TrainConsist.cs`):**
   - `CABIN_FLOOR_Z = 0.62 m` (riders stand here; aligns flush with platform `+1.0 m` at `TRAIN_ORIGIN_Z = 0.38 m`).
   - `DOOR_SILL_Z = 0.57 m`, `DOOR_HEAD_Z = 2.63 m`, `CABIN_CEILING_Z = 2.99 m`.
   - `CAR_GAP = 0.25 m` → inboard car body face must sit cleanly at `±(stock.length - 0.25) / 2` so inter-car gangways seal without gaps or Z-fighting.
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
   - Keep custom properties on each door leaf: `metro_side` (`+1` or `-1`), `metro_open_sign` (`+1.0` or `-1.0`), `metro_travel` (`doorWidth / 2` for double doors; `0.8` for Type D single crew end doors, exported with `+0.03 m` → `0.83 m` travel vs `0.72 m` on paired D doors), `metro_plug_travel` (`0.06`, or `0.09` on Type D), and `metro_crew_only = True` on Type D single end leaves.
   - **You never have to hand-keyframe doors in Blender.** `export_part.py` reads each door leaf's closed origin + custom properties and automatically generates linear `OpenPlus` and `OpenMinus` 1.0-second clips (`0.00 s` closed → `0.18 s` plug out `±0.06 m` in Y → `1.00 s` slide `openSign * travel` in X) plus `d-door-motion` markers on Type D. Type D's crew-only single end leaves (`metro_crew_only = True`) are skipped from `OpenPlus`/`OpenMinus` clips so they remain closed in all runtime/studio door animations (while keeping their `0.83 m` `d-door-motion` markers so Unity `TrainDoorRig.cs` zeroes travel/plug cleanly, and `model/src/trains/viewer.js` `_attachExteriorDoorLamps` skips unpaired single leaves so no exterior alarm lamp renders above Type D's driver door).
5. **Required Material Slot Names (`TrainLiveryBinder.cs` & `TrainLampRig.cs`):**
   - Keep these exact material names (no `.001` suffixes!) wherever dynamic runtime binding applies:
     - `lineLivery` — dynamic per-line exterior colour band (recolored at runtime per metro line).
     - `bCabAccent` — Type B harmonised lower cab accent strip.
     - `trainMark`, `chongqingTrainMark`, `nanjingTrainMark` — dynamic city nose/side emblem quads.
     - `headlight` (on `cab-lead`) and `taillight` (on `cab-trail`) — measured by `TrainLampRig` to anchor volumetric headlight/taillight beam cones and flares.
     - `trainGlass` / `glass` — transparent glazing (keep `Alpha` / `BLEND` material setting so `glTFast` assigns transparent queue).
     - `cabinFloor`, `cabinLight`, `driverCabDisplay`, `cabinRouteArtwork`, `cabinTvArtwork`, `cabinGangwayArtwork`, `cabinNetworkMap` — interior surfaces & emissives. Note UV orientation: exterior nose marks (`trainMark`, `chongqingTrainMark`, `nanjingTrainMark`) require vertical flip (`flipY = true` in Three.js, `FlipVertical` in Unity), whereas the four interior cabin screens use upright Blender UVs (`v = 1` at physical top → `flipY = false` in Three.js, no vertical flip in Unity) and bind to both albedo and emissive texture slots. Run `node tools/blender-trains/render-default-screens.mjs` before `upgrade_train_models.py` to refresh packed default screen PNGs in `.preview/blender-trains/screens/`.
     - `floor.hardwood` / `floor.softwood` — direct in-game station finish slots (used on Type D cab end caps `d-driver-cab-partition` and `driver-cab-crew-door*` with `1 m/tile` world-metre box UVs via `_ensure_station_finish_mat` + `_apply_world_metre_box_uvs`, bound live to `MaterialSet.finish(id)` in Web `game/src/render/blenderTrains.ts` / `TrainSystem.ts` / `TrainCabinRefit.ts` and to pooled `StationCellRenderer.CurrentFinishes.For(id)` clones with `_VertexColorWeight = 0f` in Unity `TrainLiveryBinder.cs`).
      - Pack any new image textures (`File → External Data → Pack Resources` or `bpy.ops.file.pack_all()`) so every `.blend` stays self-contained.
   - **Zero coplanar seams:** Never leave interior partitions (`*-driver-cab-partition`), floor slabs (`cabin-floor`), or interior linings coplanar with the outer shell (`cab-shell`, `d-cab-shell`, `car-end-bulkhead`). Keep partitions inset `≥ 25 mm`, floor slabs trimmed `≥ 20 mm` inside outer bulkhead faces, and any separate exterior livery/trim overlays offset cleanly (`≥ 4 mm`) — or prefer assigning `lineLivery` directly to face material slots on one continuous bodyside mesh. (`tools/blender-trains/py/fix_coplanar_seams.py` holds the idempotent baseline cleanup pass.)
6. **3-Tier LOD Rules (`High` / `Balanced` / `Low`):**
   - `export_part.py` exports all 3 tiers from the same `.blend`:
     - **Micro-detail culling:** Tag fine close-up geometry (individual cab pushbuttons, rotary knobs, louvers, bogie bolts) with custom property `metro_lod_min = "high"` (or place in a sub-collection named `DetailHighOnly`) so `Balanced` and `Low` drop it cleanly. Use `metro_lod_min = "balanced"` (or `DetailBalancedUp`) to keep in `High`/`Balanced` and omit in `Low`.
     - **Artist-authored LOD overrides:** If you add collections named `LOD_Balanced` or `LOD_Low`, `export_part.py` exports those directly instead of auto-decimating.
     - **Default auto-LOD:** When no override collection is present, `export_part.py` applies UV/material/seam-delimited `DECIMATE` (`~50%` Balanced, `~25%` Low) to dense meshes while preserving low-poly flat planes, door silhouettes, and protected precision assemblies (including `metro-door-guides`, `metro-d-sidewall-finishes`, `metro-driver-cab-console`, and `metro-crew-door`).

## How to Modify Train Models in Blender

### Automated Hero Upgrade Pass (`tools/blender-trains/py/upgrade_train_models.py`)
Run `tools/blender-trains/py/upgrade_train_models.py` on the affected Blender sources. The fleet pass covers 15 car bodies and five gangways. The script replaces generated fittings tagged `metro_upgrade_v1` and preserves door rig names. Edit the generator for repeatable changes. The following example updates one cab and validates the full export.

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --factory-startup blender/trains/type-a/train-a-cab-lead.blend --python tools/blender-trains/py/upgrade_train_models.py -- --save
npm run blender:trains:export -- --formations --jobs 4
```

### 1. Grooved & Recessed Passenger Doors
1. Open `blender/trains/type-<a>/train-a-cab-lead.blend` (or `train-a-mid.blend`) in Blender 5.3 and turn on `Hardpoints` (`Ref_DoorCentre_*`, `Ref_DoorSill_Z057`, `Ref_DoorHead_Z263`, `Ref_PlatformEdge_*`).
2. **Unified multi-material door leaves (`DoorsPlus` / `DoorsMinus`):** Rebuild or edit each `<PartId>Door<NN>` mesh *in place* as **one unified multi-material mesh** (outer `trainBody`, interior `cabinLining`, `rubber` seals/gaskets, `glass`, `cabinBrushedMetal` kickplates/pulls/lock plates, `trainDark` grooves) so its object name, closed origin, and `metro_*` custom properties stay intact and the entire door leaf (including glass & seals) plugs out and slides cleanly in `OpenPlus`/`OpenMinus`. Never leave orphaned legacy sub-meshes (`train-door-window*`, `train-door-perimeter-seal*`, `d-door-window-*`) detached in `TrainBody`.
3. **Curvature, widened base & guide journals:** `widen_base` (guarded by `scene["metro_wide_sill_v1"]`, matched by `form_gangway`) recovers floor width from the lower tumblehome without altering waist/platform/roof envelopes. Use the canonical extended bodyside profile (`sample_bodyside_profile(stock_cls)`) rather than re-sampling meshes with window cutouts. Subdivide straight edges around the window ring so lower tumblehome (`A/B/C/L`) and full drum (`D`) curves stay silky-smooth, end the leaf skin at `z = 0.637..2.591 m`, recess paired-leaf metal meeting stiles `> 5 mm` inside the meeting rubber seal (preventing flickering vertical lines when open), attach upper/lower `door_followers` guide journals at `z = 0.626` / `2.621 m`, and keep outward plug travel (`0.06 m` for A/B/C/L and `0.09 m` for D) strictly inside `Ref_PlatformEdge_*`.
4. **Doorway guides, service portals, operator fascia & Type D sidewall finishes:** Author milled upper/lower plug-and-slide tracks (`metro-door-guides` in `TrainBody`), a fixed curved lower skirt closing `z = 0.57..0.620 m` in `metro-doorway-pockets-grooved`, recessed grab-well service columns (`metro-door-portal` in `PassengerInterior`, replacing obsolete surface-mounted `cabin-door-jamb-handle`, `cabin-door-threshold-groove`, and `d-door-interior-{jamb,sill}`), and a continuous sloping operator access cover (`metro-operator-fascia`) carrying re-seated `cabin-route-display-*` LCDs and recessed `metro-door-indicators` (passenger bays only; Type A shifts TV-side window edges via `metro_a_tv_bay_v1`). On Type D, `_add_d_sidewall_finishes` builds `metro-d-sidewall-finishes` (protected from decimation) as a flat vertical upper interior plane at `|Y| = 1.524 m` flush with `metro-door-portal` (`1.5244 m`, sealing the curved drum cavity and mounting plumb spandrel `cabin-tv-housing` units flat at `z = 2.478 m`), exact corner-snapped rounded white FRP window reveals with closed 4-ring watertight black `rubber` gaskets, molded sill + horizontal `cabinBrushedMetal` separation bar, `dLowerWallGrey` lower dado, vertical center panel seam, and `metro-d-sidewall-vents` (`metro_lod_min = "balanced"`) floor-level louver grilles.

### 2. Non-Flat Recessed Driver Doors
1. Work in `TrainBody` (outer bodyside pocket & steps) and `DriverCab` (inset crew door leaf) on `A`, `B`, `L` `cab-lead` / `cab-trail` (`C` has a front emergency door + side cab windows; `D` has single end doors).
2. Cut a real rectangular opening via `bmesh.ops.bisect_plane` through `cab-shell`, `driver-cab-lining`, and any overlapping cab paint layers (`cab-face-paint`, `cab-livery-paint`), guarded by `scene["metro_crew_cut_v1"]` so re-runs stay idempotent.
3. Seal the opening with a stepped `48 mm` recessed rounded-corner pocket surround, top drip eyebrow, recessed aft vertical stainless boarding handrail inside a dark bezel slot, and twin recessed under-door boarding footstep stirrups.
4. Set the sculpted crew door panel `18 mm` recessed inside the groove with beveled perimeter reveal, a true pierced drop-window framed by stepped `rubber` gaskets and clear `glass` (revealing the driver seat & cab interior from outside), recessed exterior flush latch cup + paddle handle, and interior grab bar + kick-plate.

### 3. High-Detail Driver Cab Interior (Class 700 / Guangzhou A8 Standard)
1. Work in `DriverCab` on `train-<stock>-cab-lead.blend` and `cab-trail.blend` (anchored to the stock's console/seat/floor bounds — note Type D sits on a raised cab platform at `Z = 1.09 m` vs `0.62 m` for `A/B/C/L`).
2. Author layered wrap-around cockpit architecture:
   - **Wrap-around horseshoe console (`cabConsoleWhite`)** with ergonomic knee-well cutout, twin pedestals, and dark anti-glare glare-shield brow (`trainDark`).
   - **5 angled recessed instrument pods** with packed procedural textures (`MetroCabMFDAtlas` 4-screen atlas on `driverCabDisplay`, `MetroCabGaugeFace` dual-needle analog air-brake gauge, `MetroCabHazardPlacard`, `MetroCabChecklist`), plus a prominent red mushroom emergency stop with yellow collar and centered T-handle master power/brake controller.
   - **Normal orientation guard:** Always run `bmesh.ops.recalc_face_normals` on solid console/pod meshes *before* appending single-sided UV-mapped MFD screens, gauge dials, checklists, and placards with explicit driver-facing normals so screens never flip backward.
   - **Cab envelope & `DetailHighOnly`:** Put fine micro-controls (F-keys, illuminated pushbuttons, rotary switches, laminated checklist, louvered HVAC vents, left-cheek green recessed grab handle, yellow HV placard, blue crew rail) in the `DetailHighOnly` sub-collection (`metro_lod_min = "high"`) so `High` is showcase-grade while `Balanced` and `Low` stay lightweight.

### 4. Keeping `cab-lead` and `cab-trail` Synchronized
- `upgrade_train_models.py` reads `metro_train_lamp` (`head` → `+X`, `tail` → `-X` rotated `180°` around Z) so running it on both `train-<stock>-cab-lead.blend` and `train-<stock>-cab-trail.blend` keeps both ends 100% synchronized.
- For manual edits in Blender, mirror/rotate cab edits `180°` around Z onto `cab-trail`, swap `headlight` → `taillight`, verify `Train<Stock>CabTrailDoor<NN>` names & `metro_*` properties, and run `npm run blender:trains:inspect -- train-<stock>-cab-trail`.

### 5. Drop-in clearance and interior checks

- Use the Guangzhou photos under `.preview/wiki-train-ref/images/guangzhou/` for proportions. Inspect an assembled three-car train in Train Studio from the aisle, platform, cab seat and gangway. Check both door poses.
- Keep the ceiling cassette at Z = 2.80 m under the 2.85 m pantograph bed. Mirror the roof well centre on the trailing cab. The 0.25 m gap between bodies is narrower than the 0.412 m bellows assembly because its clamps cover both body edges.
- Keep the rounded grips and `metro-handle-pivots` together on High and Balanced. Low omits both. The grip bottom is at Z = 2.225 m. The red and amber `metro-door-indicators` are static fittings.
- Preserve `driver-cab-seat` for Unity and Train Studio. The web exporter saves the cushion centre in `metro_driver_seat` before merging meshes. Verify the driver sits behind the wiper in both directions. Type A has a lateral offset of −0.745 m in the leading cab.
- Adjust A/B crew openings through `metro_crew_setback` and check the nose paint, gutter and rear rail against the platform screen ends. Keep passenger door centres fixed. On D, `fit_d_bulkhead` places `d-driver-cab-partition` at `D_CAB_WALL = 4.10 m` so the `4.35–5.15 m` `0.8 m` single crew door (`metro_crew_only = True`) sits inside the cab vestibule, applies the live `floor.hardwood` finish with continuous `1 m/tile` box UVs to `d-driver-cab-partition` and `driver-cab-crew-door*`, removes passenger hardware forward of `4.10 m`, seats uninterrupted `overhead-handrail` tubes into partition sockets at `4.091 m`, carries the forked stripe across the moving single leaf, and trims the raised cab floor against the shell.
- Keep circular/curved interior and underbody fittings genuinely smooth across all 15 car bodies (`turned_part` default 36 steps, `add_cylinder_to_bm` 32 segments, 48-segment end-rail wall flanges / `cabin-pole-foot` / ceiling flanges, 36-segment `cabin-rail-hanger` / `seat-end-handrail` mounts with `<= 0.025 m` lower boss radius staying strictly inside the `60 mm` `seat-end-panel`, welded smooth `seat-end-panel`, full-aperture `form_windscreens` glass tracing the curved handrail & panel rim with rail-hugging clamp collars, canonical Bezier `form_d_seat` with 5-segment rounded bullnose loft and `0.50` decimation floor in `export_part.py` so the rolled front edge never folds across the seat pan, `form_d_armrest` returning both ends of the Type D aisle rail into `d-seat-pair-base`, Catmull-Clark level-1 subdivided `d-seatback-grab-handle`, curved-back `door_portal` lower column & dark toe plinth lofted flush into the curved doorway pocket jamb inside `plinth_cap`, lowered CRRC-profile Type D nose (`drop_d_nose`, guarded by `metro_d_nose_drop_v2`) with slim hull-conforming `metro-d-undertray` chin spoiler to `9.82 m` and airtight molded rubber return skirts (`metro-d-quarter-seals`, protected in `export_part.py` and kept separate from `metro-d-flank` so `polish_surfaces.fit_d_inserts()` never touches it) sealing both the cab quarter-window gasket and headlight/taillight housing into `d-cab-livery` / `d-cab-shell`, flush roof-shoulder Type D exterior door warning lamps (`z = 2.71 m`, `28°` tilt in `viewer.js` & `doorWarningLights.ts`), empty `"bands": []` on Guangzhou/Beijing/Nanjing Type D in `TrainCityLiveries.json`, 48-segment domed `underframe-air-reservoir` + contoured circular `underframe-tank-strap*`, `24–48`-segment bogie/conduit/coupler cylinders via `smooth_underframe_circles`, and `high`-tier `metro-underframe-piping`, `metro-coupler-details`, and `metro-bogie-hardware` brake actuators / bump stops).
- Keep interior doorway stickers flush (`0.8 mm` proud, zero floating or z-fighting): `cabin-door-leaf-warnings` at `depth = 0.0488` against the `0.048 m` `cabinLining` door face, `cabin-door-jamb-stripe` centered at `u = 0.0405` strictly inside the `metro-door-portal` cheek flat face `[0.013, 0.068]` at `jamb_face - 0.063 - 0.0008`, and `cabin-door-emergency-label` split in place into two flush quads (upper red intercom faceplate at `jamb_face - 0.084 - 0.0008` on `cabin-door-emergency-cover`, lower yellow "Emergency use" sticker at `jamb_face - 0.062 - 0.0008` on the white portal wall below). On Type A cabs, strip `a-cab-bumper-panel-seam`, and on Type A/B cabs run `fit_bumper_grille_slats` so bumper grille slats embed `4 mm` into both recess side walls and sweep back cleanly inside the outer bevel.
- **City-specific cab fronts (`blender/trains/city-details.md`):** `game/src/render/models/pieces/CityCabFace.ts` and `CityCabLights.ts` author the 20 photographed non-Guangzhou `A`/`B`/`C`/`L` cab faces (shared by Web `trainCityFront.ts` / `trainCityLivery.ts` and Train Studio `model/src/trains/viewer.js`, which re-anchors headlight beams to `city-cab-head` lenses and skips `cabFront` meshes during roof cutaway). `unity/Assets/StationDesigner/Resources/TrainDetailSlots.json` marks swappable stock front meshes with `"front"` so `export_web_part.py` isolates `front_<mat>` on `A`/`B`/`C`/`L` (re-export Web cars via `npm run blender:trains:sync-web` after editing `TrainDetailSlots.json`; targeted exports preserve untouched entries in `manifest.json`). After editing `CityCabFace.ts`, `CityCabLights.ts`, or `TrainCityLiveries.json` dividers, run `node tools/blender-trains/bake-city-fronts.mjs` to regenerate Unity's `unity/Assets/StationDesigner/Resources/TrainCabFaces.bytes` consumed by `TrainCityFront.cs` + `TrainConsistViews.cs` + `TrainLiveryBinder.cs`. In Unity, `TrainDoorRig.PickObserved()` skips static `travel <= 0` Type D crew leaves so `rig.Movement` always measures an animated passenger leaf.
- After a full formation export, run `node tools/blender-trains/check-walkthrough.mjs`. It checks all three tiers, including 232 animated passenger leaves per tier (verifying Type D's 4 static cab crew doors stay decoupled from `OpenPlus`/`OpenMinus` while retaining `d-door-motion`), `metro-door-guides` (including high-tier journal-to-cross-slot and full-slide guide-lip registration), `metro-door-portal`, `metro-operator-fascia`, `floor.hardwood` on Type D end caps, `metro-d-sidewall-finishes` + `metro-d-sidewall-vents`, `d-transverse-seat` diagonal-cap absence, recessed meeting stiles, plinth skirt clearance, flush sticker offsets (`0.4–1.2 mm` on `cabin-door-jamb-stripe`, split `cabin-door-emergency-label`, and `cabin-door-leaf-warnings`), Type A bumper seam removal + Type A/B bumper grille slat wall span, route LCD count/setback, TV housing depth, Type D bulkhead/handrail bounds, overhead gangway displays (`metro-gangway-display-*`), framed network maps (`metro-network-map-*`), glass seat-end windscreens (`metro-seat-windscreen`), doorway pillar louver/cant-rail fittings (`metro-pillar-fittings`), and all four cabin screen materials. Run `node --test game/test/train-screen-art.test.mjs game/test/train-cab.test.mjs game/test/train-lod.test.mjs game/test/stock.test.mjs game/test/trains.test.mjs game/test/train-interior.test.mjs game/test/draw-batching.test.mjs` after web sync. Include changed gangways in Unity tier rebuilds.

## Export, Review & Promote to Unity

```powershell
# 1. Audit geometry, bounds, doors, and required material slots
npm run blender:trains:inspect -- train-a-cab-lead

# 2. Export High/Balanced/Low GLBs + validate with gltf-validator + render Eevee previews
npm run blender:trains:export -- train-a-cab-lead --render
# Open .preview/blender-trains/index.html to inspect renders & tri budgets

# 3. Promote validated GLBs into Unity (preserves .glb.meta GUIDs & registers in blender-trains-promoted.json)
npm run blender:trains:promote

# 4. Rebuild Unity independent 3-tier train prefabs (High/Balanced/Low)
# Option A (live Unity Editor running):
unity command --project-path (Resolve-Path .\unity).Path --timeout 600 metro build_model_tiers_cli --only "Formation*"
# Option B (isolated batch build):
powershell -NoProfile -ExecutionPolicy Bypass -File unity/scripts/metro-unity.ps1 build-model-tiers -Manifest unity/Build/model-tiers -Only "Formation*"

# 5. Export Web Z-up Draco GLBs into game/public/trains/ + game/public/draco/
npm run blender:trains:sync-web -- --jobs 4
npm --prefix game run build

# 6. Verify Unity EditMode train & LOD contracts
powershell -NoProfile -ExecutionPolicy Bypass -File unity/scripts/metro-unity.ps1 test -Mode EditMode -TestFilter "StationModelLodTests|TrainFormationTests|TrainConsistTests|AllTwentyFiveOverheadFormationsCarryPantographsAndAllTwentyFiveThirdRailCarryNone|PromotedFormationsCarryCarsMinusOneGangwaysSpanningCarGap"
```

> [!IMPORTANT]
> Never delete or regenerate `.glb.meta` files under `unity/Assets/StationDesigner/Generated/Models/` when promoting Blender trains — all 50 `Formation*.prefab` assets bind to the existing `.glb` GUIDs. `npm run blender:trains:promote` enforces this automatically.

---
name: metro-blender-human
description: Author, inspect, export, and visually compare Blender 5.3 anime human models (Phase 1 hairstyles & Phase 2 outfits) against Station Designer's procedural character catalogue via blender/anime-people/, tools/blender-anime/, and http://localhost:5175/anime-people.html. Use for Blender mannequin templates, curve-to-mesh anime hair, layered garments, headless bpy automation, weight transfer, and staged side-by-side comparison before promoting models in-game.
---

# Blender 5.3 Anime Human Pipeline (`metro-blender-human`)

Hybrid authoring pipeline that offloads **Phase 1 (Hairstyles)** and **Phase 2 (Layered Clothing / Outfits)** to **Blender 5.3** while preserving Station Designer's canonical **50-bone skeleton**, **46 baked animations**, **28-bone `AnimeContactRig` IK**, **`StationAnimePerson.shader`** (cel shading + hairline-safe 7-color hair dye + outlines), and **3-tier Web/Unity LOD packing**.

## Hard Staging Boundary (Not In-Game Until Promoted)

- **Source `.blend` project:** `blender/anime-people/`
  - `templates/` — Canonical 50-bone mannequins (`mannequin-{woman,man,boy,girl}.blend` + `mannequins-all.blend`) generated from `model/public/anime-people/manifest.json`.
  - `hair/` — Phase 1 hairstyle source files (`F01.blend`..`F10.blend`, `M01.blend`..`M10.blend`, `<CODE>_hair_atlas.png`, plus `build_f01.py` & `build_all_hairs.py`).
  - `outfits/` — Phase 2 outfit source files (`<outfitId>.blend` + `2048×2048` `<outfitId>_atlas.png`, plus `build_all_outfits.py` for the 12 proposed swaps).
- **Staged export output (gitignored):** `.preview/blender-anime/`
  - `manifest.json` — Live registry of staged Blender hair & outfit candidates (`updatedAt` drives `?v=<timestamp>` cache-busting on all renders, meshes, and atlases in `/anime-people.html`).
  - `hair/*.mesh.bin` (`ANPM` v1) + `*.atlas.png` + `*.glb` + `1024×1024` `renders/hair/<cut-body>/{front,three-quarter,side,back}.png`.
  - `outfits/*.mesh.bin` (`ANPM` v1) + `*.atlas.png` + `*.glb` + `1024×1024` `renders/outfits/<id-body>/{front,three-quarter,side,back}.png`.
- **In-game isolation:** Nothing in `tools/blender-anime/` modifies `unity/Assets/StationDesigner/Resources/AnimePeople/`, `model/public/anime-people/`, or `game/public/anime-crowd/`. All candidates stage under `.preview/blender-anime/` and load live in `http://localhost:5175/anime-people.html` for direct comparison.

## Direct Agentic CLI Commands

All commands run from the repo root, auto-detect Blender 5.3 (`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`, overridable via `METRO_BLENDER_EXE`), and emit structured JSON (`METRO_BLENDER_JSON:` parsed automatically):

| Command | Purpose |
| --- | --- |
| `npm run blender:status` | Check Blender 5.3 detection, template readiness, `.blend` counts, staged counts, and local reference availability. |
| `npm run blender:init-templates` | Regenerate all 4 canonical 50-bone mannequin `.blend` templates + `mannequins-all.blend` from `model/public/anime-people/`. |
| `npm run blender:new-hair -- --cut F01 [--body woman] [--from-current] [--overwrite]` | Scaffold `blender/anime-people/hair/F01.blend` from canonical mannequin with `Hair` collection, starter tapered Bezier strand, `AnimeHairMat`, and `CurrentReference` overlay. |
| `npm run blender:new-outfit -- --outfit burgundy-sand [--body woman] [--from-current] [--overwrite]` | Scaffold `blender/anime-people/outfits/<id>.blend` with `Outfit` collection, 50-bone `Armature`, `MannequinBody`, and `CurrentReference` overlay. |
| `npm run blender:export-hair -- --cut F01 [--bodies woman,girl] [--no-render]` (or `--all`) | Evaluate curves/meshes in `Hair`, auto-fit target bodies, generate `hatCompressed`, assign/validate 3-bone weights (`Head`/`Fringe`/`HairBack`), map `AnimeHairRamp` UVs, write `ANPM` + `.glb` + 4-angle Eevee renders to `.preview/blender-anime/`. |
| `npm run blender:export-outfit -- --outfit <id> [--bodies ...] [--no-render]` (or `--all`) | Evaluate `Outfit`, auto-transfer 50-bone weights from `MannequinBody` (`DATA_TRANSFER` `POLYINTERP_NEAREST`) if unweighted, refit across target bodies, copy/save `2048×2048` atlas PNG, write `ANPM` + `.glb` + 4-angle Eevee renders to `.preview/blender-anime/`. |
| `npm run blender:inspect -- <file.blend>` | Headless JSON audit of collections, objects, evaluated vertex/tri counts, world bounds, 50-bone armature completeness, UV maps, vertex groups, and readiness warnings. |
| `npm run blender:exec -- <file.blend> (--script <py> \| --expr "<py>") [--save]` | Run arbitrary headless `bpy` scripts/expressions on a `.blend` file directly in Blender 5.3 for agentic modeling, cleanup, UV fixes, or weight tweaks. |

## Technical Contracts (Must Preserve)

1. **Coordinate Transform (`det = +1`, winding preserved):**
   - `model/public/anime-people/` (`ANPM` / Three.js): Right-handed Y-up (`+X` = char left, `+Y` = up, `+Z` = forward).
   - Blender scene: Right-handed Z-up (`+X` = char left, `-Y` = forward facing Numpad 1 Front, `+Z` = up).
   - Mapping: `(x, y, z)_three -> (x, -z, y)_blender` and `(bx, by, bz)_blender -> (bx, bz, -by)_three`.
   - UV vertical axis: `v_blender = 1.0 - v_three` (Three.js loads atlases with `tex.flipY = false`).
2. **Collection Conventions:**
   - `Reference` (non-exported): `Armature` (50 canonical bones), `MannequinBody`, `ScalpGuide`, `HatCompressCage`.
   - `CurrentReference` (non-exported): imported current procedural mesh for direct silhouette comparison.
   - `StudioRig` (non-exported): `StudioTarget`, `StudioKeyLight`, `StudioFillLight`, `StudioCamera`.
   - **`Hair`** (Phase 1 exported): curves (`CURVE`) or meshes (`MESH`) — curves are evaluated to triangulated meshes automatically on export.
   - **`Outfit`** (Phase 2 exported): garment + exposed skin/head/hand meshes.
3. **Rigging & Bone Weights:**
   - **Phase 1 Hair:** Only 3 bones of the 50-bone rig are used (`2:Head`, `3:Fringe`, `4:HairBack`). If an object has no `Head`/`Fringe`/`HairBack` vertex groups, `export_hair.py` automatically computes smooth head/fringe/back weights. If you paint weights manually, only those 3 groups are exported and normalized.
   - **Phase 2 Outfits:** Uses the full 50-bone rig (`RuntimeBoneNames` indices `0..49`), max 4 weights per vertex normalized to `1.0`. Any mesh in `Outfit` without canonical vertex groups automatically receives transferred weights from `MannequinBody` via `DATA_TRANSFER` (`POLYINTERP_NEAREST`).
4. **Shaders, Hair Dye, 2D-Anime Ink Lines & Outlines:**
   - **2D-Anime Cel Hair Technique (Genshin / HoYo style):** To avoid bulky "too 3D" tube shading, `export_hair.py` applies smooth head-ellipsoid normal transfer (`scene["metro_hair_normal_smooth"]`, default `0.82`, `0.90` for flat 2D anime cel) and supports an optional per-hair `1024×1024` dye-compatible ink-line atlas (`<CODE>_hair_atlas.png` beside `<CODE>.blend`, encoded in `StationAnimePerson.shader`'s exact `c.r ∈ [0.044, 0.255]` + `alpha = 0.5` format so drawn center-parting lines, interior strand dividers, and ribbon edge ink borders dye cleanly across all 7 hair colors). When no custom atlas is present, `export_hair.py` falls back to `AnimeHairRamp.png`.
   - **Eevee Studio Preview (`1024×1024`):** `common.py` restores custom `ANPM` vertex normals (`mesh.normals_split_custom_set`), sets `filter_size = 0.75`, and renders crisp `1024×1024` 4-angle turnarounds using a luminous wrap cel shader matching `StationAnimePerson.shader` (`0.94..1.14`) + inverted-hull `SOLIDIFY` ink outlines (`attach_inverted_hull_outline`). Phase 2 outfit renders automatically wear staged Blender hair (`F01` / `M02`) when available.
   - **Outfit Atlas (`2048×2048` sRGB PNG):** Place as `<outfitId>_atlas.png` beside `<outfitId>.blend` OR assign to a `ShaderNodeTexImage` node in the `Outfit` material. `build_all_outfits.py` uses a 2-zone composite layout (left half `u ∈ [0, 0.5]` preserves `MannequinBody` face/scalp `alpha = 0.5`/hands; right half `u ∈ [0.5, 1]` paints cel garments, seams, patterns, and a matching skin swatch) and culls covered `MannequinBody` cloth/limb faces so base garments never poke through.
   - **Outline Taper (`OutlineTaper` / `uv1`):** Optional second UV layer where `uv1.y` (`0` = full outline, `1` = no outline; `export_hair.py` defaults to `0.05`, `export_outfit.py` defaults to `0.0`).
5. **Blender 5.3 Specifics:**
   - Render engine identifier is `BLENDER_EEVEE` (not `BLENDER_EEVEE_NEXT`).
   - Always pass `--background --factory-startup` when running headless pipeline scripts so user add-ons never alter scene defaults.

## Phase 1 & Phase 2 Authoring Loops

### Phase 1: Hairstyles (Curve-to-Mesh Workflow)
1. Scaffold: `npm run blender:new-hair -- --cut F01` (add `--from-current` to start from a copy of the existing mesh instead of a fresh curve strand).
2. Author in Blender GUI or via `npm run blender:exec`:
   - Build layered hair clumps with Bezier curves using `HairStrandProfile` as `bevel_object` (`radius` tapers root → mid → tip; tilt rotates lock flat against the head).
   - Keep `ScalpGuide` visible to ensure zero skull poke-through, and toggle `CurrentReference` to compare silhouette volume.
   - Target poly budget: ~`1,200–3,500` triangles for `High` (downsampled automatically by `bake-anime-game-pack.mjs` later).
3. Export to staging: `npm run blender:export-hair -- --cut F01` (automatically fits `woman`+`girl` or `man`+`boy`, generates `-hat` compressed variants, exports `.mesh.bin` + `.glb`, and renders 4 studio angles).
4. Inspect & compare in `http://localhost:5175/anime-people.html`:
   - Open **Blender & Ref Compare → Phase 1 · Hairstyles** to view Current vs. Blender 4-angle renders vs. Reference targets.
   - Click **Side-by-Side 3D** to animate Current (left) vs. Blender (right) in lockstep across `Walk`, `Sit`, `Escalator`, and all 7 hair dye swatches!

### Phase 2: Outfits (Layered Garments)
1. Pick a target slot from **Blender & Ref Compare → Phase 2 · Outfit Swaps** (e.g. `burgundy-sand` → *Autumn Academia*).
2. Scaffold: `npm run blender:new-outfit -- --outfit burgundy-sand`.
3. Author garment meshes inside `Outfit` collection over `MannequinBody` (layered collars, lapels, V-necks, pleats, cuffs, shoes). Keep `MannequinBody` in `Reference` intact so auto weight-transfer works cleanly.
4. Paint or place a `2048×2048` flat cel + subtle AO PNG atlas as `blender/anime-people/outfits/<id>_atlas.png` (or pack it in the material image node). Keep scalp hair pixels at `alpha = 0.5`.
5. Export to staging: `npm run blender:export-outfit -- --outfit burgundy-sand`.
6. Review in `http://localhost:5175/anime-people.html` (**Side-by-Side 3D** + **Phase 2 · Outfit Swaps** tab) and record Approve / Keep decisions.

## Verification & Model Studio Wiring

- Studio UI (`http://localhost:5175/anime-people.html`) is dedicated to the Blender 5.3 workbench (direct Unity URP capture UI and `anime-compare.html` were removed):
  - `Character studio` sidebar preserves all body, hair, 7 dye swatches, outfit, bag, city/role, 36 actions, playback, equipment, outline, skeleton, and GLB download controls, adding `✦` staged Blender markers and quick `↻ <Hair>` / `↻ <Outfit>` re-export buttons.
  - Switching to **Blender & Ref Compare** or refocusing the browser tab automatically re-fetches `/api/blender/catalog` and busts image/mesh/atlas caches via `?v=<stagingUpdatedAt>`.
- Studio endpoints in `model/vite.config.js`:
  - `GET /api/blender/status` — Blender 5.3 detection, templates, staged counts.
  - `GET /api/blender/catalog` — unified Hair (20) + Outfit (35) + Outfit Swaps + Diagnostics catalog merging `model/public/anime-people/manifest.json`, `.preview/blender-anime/manifest.json`, and optional `.preview/genshin-human-ref/compare-data.js`.
  - `POST /api/blender/export` — trigger headless re-export for `{ kind: 'hair' | 'outfit', id }` directly from the studio UI.
  - `GET /blender-staging/*` (`no-store`) and `GET /ref-assets/*`.
- Run tests: `node --test model/test/blender-pipeline.test.mjs` and `npm --prefix model test`.
- Build check: `npm run build:model`.

## Future In-Game Promotion (When Ready)

When approved candidates are ready to ship in-game:
1. Promote approved `.glb` / `.atlas.png` files from `.preview/blender-anime/` into a tracked Unity source directory (e.g. `unity/Assets/StationDesigner/Source/AnimeBlender/`).
2. Add an override check in `AnimePeopleLibraryBuilder.cs` to prefer the promoted Blender mesh/atlas over `TurnaroundPassenger.cs` for that slot.
3. Run `npm run sync:anime-people -- --rebuild-unity` + `node tools/sync-anime-unity-lods.mjs` so both Unity and Web (`High`/`Balanced`/`Low` LOD packs) rebuild cleanly from the updated catalogue.

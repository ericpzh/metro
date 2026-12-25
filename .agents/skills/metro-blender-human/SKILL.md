---
name: metro-blender-human
description: Author, inspect, export, and visually compare Blender 5.3 anime human models (Phase 1 hairstyles, Phase 2 outfits, and Phase 3 polish & upgrades) against Station Designer's procedural character catalogue via blender/anime-people/, tools/blender-anime/, and http://localhost:5175/anime-people.html. Use for Blender mannequin templates, curve-to-mesh anime hair, layered garments, ANPM v2 seated skirt drape, footwear variety, bag decoupling, headless bpy automation, weight transfer, and staged side-by-side comparison before promoting models in-game.
---

# Blender 5.3 Anime Human Pipeline (`metro-blender-human`)

Hybrid authoring pipeline that offloads **Phase 1 (Hairstyles)** and **Phase 2 (Layered Clothing / Outfits)** to **Blender 5.3** while preserving Station Designer's canonical **50-bone skeleton**, **46 baked animations**, **28-bone `AnimeContactRig` IK**, **`StationAnimePerson.shader`** (cel shading + hairline-safe 7-color hair dye + outlines), and **3-tier Web/Unity LOD packing**.

## Hard Staging Boundary (Not In-Game Until Promoted)

- **Source `.blend` project:** `blender/anime-people/`
  - `templates/` — Canonical 50-bone mannequins (`mannequin-{woman,man,boy,girl}.blend`, `mannequin-{body}_atlas.png`, + `mannequins-all.blend`) generated from `model/public/anime-people/manifest.json` and refined by `tools/blender-anime/py/anime_face.py` with reference-matched **Manekina (female)** and **Manekin (male)** anime face shapes (plus youthful `girl`/`boy` variants), sculpted anime ears (mapped to the guaranteed-empty upper-left atlas zone `u ∈ [0.06, 0.22], v_bl ∈ [0.52, 0.66]`), subtle anime nose-shadow ticks, smooth ellipsoid-blended front normals, and preserved upper cranium + `alpha = 0.5` hairline masks.
  - `hair/` — Phase 1 hairstyle source files (`F01.blend`..`F10.blend`, `M01.blend`..`M10.blend`, `2048×2048` `<CODE>_hair_atlas.png`, plus `build_f01.py`..`build_m10.py` & `build_all_hairs.py`).
  - `outfits/` — Phase 2 outfit source files for **all 35 outfits** (12 Phase 2 Genshin-referenced swaps + all 23 existing outfits upgraded to the same Phase 2 standard): dedicated deterministic builders (`build_<slug>.py`), `<outfitId>.blend` + `2048×2048` `<outfitId>_atlas.png`, plus sex-matched companions `<outfitId>-man.blend` / `<outfitId>-man_atlas.png` for unisex sets (`61` total `.blend`/atlas pairs). `export_outfit.py` merges `inBodies` from `.preview/genshin-human-ref/compare-data.js`, auto-loads companion sex-matched blends for `man`/`boy` or `woman`/`girl`, uses piecewise landmark fitting (`0 -> knee -> hip -> shoulder -> chin -> crown`), swaps in each target body's reference anime face/ears (`anime_face.py` preserves `NeckSkin` by deleting only `Head > 0.92` inside `u <= 0.50`), and renders 4-angle `1024×1024` Eevee turnarounds for each source body. Reusable Phase 2 Python modules live in `tools/blender-anime/py/`: `anime_body.py` (anatomical S-curve body profile), `anime_cloth.py` (vectorized HoYoverse cel-fold & soft-weave painter), and `anime_garment_mesh.py` (welded manifold top+sleeves, bifurcated pelvis+legs, and `skirt_contact_weights`).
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
   - **2D-Anime Cel Hair Technique (Genshin / HoYo style):** To avoid bulky "too 3D" tube shading, `export_hair.py` applies smooth head-ellipsoid normal transfer (`scene["metro_hair_normal_smooth"]`, default `0.82`, `0.90` for flat 2D anime cel) and supports an optional per-hair `2048×2048` dye-compatible ink-line atlas (`<CODE>_hair_atlas.png` beside `<CODE>.blend`, encoded in `StationAnimePerson.shader`'s exact `c.r ∈ [0.044, 0.255]` + `alpha = 0.5` format so drawn center-parting lines, interior strand dividers, and ribbon edge ink borders dye cleanly across all 7 hair colors). When no custom atlas is present, `export_hair.py` falls back to `AnimeHairRamp.png`.
   - **Eevee Studio Preview (`1024×1024`):** `common.py` restores custom `ANPM` vertex normals (`mesh.normals_split_custom_set`), sets `filter_size = 0.75`, and renders crisp `1024×1024` 4-angle turnarounds using a luminous wrap cel shader matching `StationAnimePerson.shader` (`0.94..1.14`) + inverted-hull `SOLIDIFY` ink outlines (`attach_inverted_hull_outline`). Phase 2 outfit renders automatically wear staged Blender hair (`F01` / `M02`) when available.
   - **Outfit Atlas (`2048×2048` sRGB PNG):** Place as `<outfitId>_atlas.png` beside `<outfitId>.blend` OR assign to a `ShaderNodeTexImage` node in the `Outfit` material. Dedicated outfit builders (`blender/anime-people/outfits/build_*.py`) use a 2-zone composite layout (left half `u ∈ [0, 0.5]` preserves `MannequinBody` face/scalp `alpha = 0.5`/hands; right half `u ∈ [0.5, 1]` paints cel garments, seams, subtle weaves, and a matching skin swatch) and cull covered `MannequinBody` cloth/limb faces so base garments never poke through. WebGL studio (`model/src/anime-people/loader.js`) loads staged `2048×2048` atlases with `LinearMipmapNearestFilter` + up to `16×` anisotropic filtering for crisp lines.
   - **Outline Taper (`OutlineTaper` / `uv1`):** Optional second UV layer where `uv1.y` (`0` = full outline, `1` = no outline; `export_hair.py` defaults to `0.05`, `export_outfit.py` defaults to `0.0`).
5. **Blender 5.3 Specifics:**
   - Render engine identifier is `BLENDER_EEVEE` (not `BLENDER_EEVEE_NEXT`).
   - Always pass `--background --factory-startup` when running headless pipeline scripts so user add-ons never alter scene defaults.

## Phase 1 & Phase 2 Authoring Loops

### Phase 1: Hairstyles (Curve-to-Mesh Workflow)
1. Scaffold: `npm run blender:new-hair -- --cut F01` (add `--from-current` to start from a copy of the existing mesh instead of a fresh curve strand).
2. Author in Blender GUI or via `npm run blender:exec`:
   - Build continuous crown-to-tip multi-layer sculpted hair strands/trunks (reference implementation: `blender/anime-people/hair/build_f01.py`, `v9.2`).
   - Keep `ScalpGuide` visible to ensure zero skull poke-through, and toggle `CurrentReference` to compare silhouette volume.
   - Target poly budget: ~`1,200–12,500` triangles for `High` (downsampled automatically by `bake-anime-game-pack.mjs` later).
3. Export to staging: `npm run blender:export-hair -- --cut F01` (automatically fits `woman`+`girl` or `man`+`boy`, generates `-hat` compressed variants, exports `.mesh.bin` + `.glb`, and renders 4 studio angles).
4. Inspect & compare in `http://localhost:5175/anime-people.html`:
   - Open **Blender & Ref Compare → Phase 1 · Hairstyles** to view Current vs. Blender 4-angle renders vs. Reference targets.
   - Click **Side-by-Side 3D** / **Blender** to verify in light dyes (**Ash brown**, **Chestnut**, **Honey blonde**) across `Medium walk` and chunky outfits (`burgundy-sand`) before approving.

### Phase 1 Hairstyle Acceptance Criteria & Proven Recipe (`F01 v9.2` Standard)

Use `blender/anime-people/hair/build_f01.py` as the reference blueprint when authoring or refining Phase 1 hairstyles. Every candidate must pass all five criteria:

1. **Continuous Multi-Layer Crown-to-Tip Flow (Zero Base Slab + Floating Strips):**
   - *Criteria:* Every visible strand originates unbroken along the center parting / rear crown whorl (`s = 0.0`) and flows continuously to tapered tips (`s = 1.0`). Zero monolithic outer dome slab with unrelated straight painted lines behind mid-back floating ribbons, and zero disconnected floating ear splinters.
   - *How:* Stack 3 flush radial depth tiers (`Layers 0..2` wide seam-seal under-cascade, `Layers 3..5` mid-strand fill, `Layers 6..9` parallel sculpted outer strands + multi-strand front clusters) over a compact hidden `InnerScalpCore` that stops high at the forehead hairline and nape (`z ≈ 1.44 m`, `OutlineTaper = 1.0`).
2. **Unified Top-to-Bottom Strand Detail & Smooth Transition (Zero Upper/Lower Split or Paddles):**
   - *Criteria:* Lower hair lengths match the upper crown's strand width, multi-strand detail, and silky highlight sheen with an unbroken transition from crown to tips—no wide featureless front/side paddles sweeping diagonally over detailed upper strands and no abrupt mid-head/nape bend.
   - *How:* Use medium-width parallel outer back/side strands (`half_width ≈ 0.026–0.033`, `az_drift_deg ≤ 6°`) and 3-strand flush front-shoulder clusters (`FrontRear`, `FrontDrape`, `CheekMid`, `hw ≈ 0.022–0.026`) tapering to fine points. Start the analytic shoulder/sleeve clearance glide gently higher (`z = 1.48 → 1.20`) so long back hair parts cleanly around shoulders and chunky sweaters (`burgundy-sand`, `street-cardigan`) without a sudden kink or sleeve poke-through. Paint continuous sub-strand ribbing, two gently curving interior strand lines (`v = 0.06..0.94`), consistent luminous base tone, and upper/mid/lower specular sheen bands across the full height of `<CODE>_hair_atlas.png` (`1024×1024`, `alpha = 0.5`).
3. **Physically Grounded Flush Fit & Gravity-Obeying Hanging Lengths (Zero Floating Gaps, Crown Chord Dips, or Anti-Gravity Bows):**
   - *Criteria:* Hair rests physically flush against the skull, forehead, cheeks, and underlying hair mass from side, front-3/4, and back-3/4 profiles—zero background sky/air tunnel behind bangs, zero dark crown-temple parting notch, and zero outfit clipping during `Medium walk`. Hanging tails, braids, and front-draped lengths must obey gravity: no stiff diagonal forward launch through empty air off the nape, no floating air gap off the side of the chest, and no C-curve forward bow or backward-hooking tip below the chest crest.
   - *How:* Ground front bangs/parting directly to measured canonical woman head coordinates (`z = 1.63: y = -0.058`, `z = 1.61: y = -0.077`, `z = 1.57: y = -0.107`, `z = 1.52 at x = 0.10: y = -0.052`) with `~3.5 mm` flush contact and tight radial tier spacing (`0.65–1.0 mm`). Always include an explicit convex mid-crown control point (`x ≈ ±0.070, z ≈ 1.610`) on front-side/cheek splines so curves stay outside `InnerScalpCore` instead of cutting a chord underneath it. For front-shoulder braids/drapes (reference: `blender/anime-people/hair/build_f10.py`), tuck the gather low beneath/behind the ear (`x ≈ ±0.080, y ≈ +0.026..+0.030, z ≈ 1.418..1.426`), drop steeply alongside the neck directly onto the trapezius/shoulder top (`x ≈ ±0.096, z ≈ 1.355`), roll cleanly over the collarbone/upper-chest crest (`x ≈ ±0.102..0.105, y ≈ -0.068 → -0.101, z ≈ 1.330 → 1.294`, clearing `tee-shorts`, `burgundy-sand`, and chunky knits like `street-cardigan` via 3D BVH check), then hang **plumb vertical (`-Z`)** from the chest crest (`y ≈ -0.105`) through a smooth cinch (`0.84..1.0`) into the hair tie and straight-down tassel tips.
4. **Bold Stylized Anime Trunk Outlines (Zero Inner-Layer Crown Zebra Striping):**
   - *Criteria:* Outer trunks, bangs, front drapes, and peeking lower tips show crisp, bold stylized 3D & 2D anime ink outlines across all 7 hair dyes (including light **Honey blonde** and **Ash brown**), with zero dark vertical outline bars poking through the upper crown.
   - *How:* Give outer strands (`Layers 6..9`) full bold 3D outlines (`taper_outline = 0.0`, `root_outline_fade_t = 0.10–0.14`) on outward crescent faces (`k < 4`) and deep anime ink borders (`ink tone ≈ 0.048`, `edge_ink = 0.88`, `border_w = 0.023`). Disable inverted-hull outlines (`uv1.y = 1.0` / `v_blender = 0.0`) on **all ribbon undersides (`k >= 4`)** and **sandwiched inner layers (`Layers 0..5` above `s = 0.78`)** so the WebGL/Unity shader's `~3 mm` extrusion along smoothed head normals never stabs through outer strands spaced `0.7–1.0 mm` above them; allow inner tips (`s > 0.78`) to ramp back to bold outlines at the lower hem. Use `metro_hair_normal_smooth = 0.85`.
5. **Mandatory Multi-Angle & Light-Dye Live Verification:**
   - *Criteria:* Never sign off on dark-navy Blender renders alone (dark dye masks crown striping, inner-hull poke-through, and flat lower shading). Always inspect all four `1024×1024` Eevee renders AND live WebGL in `http://localhost:5175/anime-people.html` in a **light dye** (**Ash brown**, **Chestnut**, or **Honey blonde**) wearing a chunky outfit (`burgundy-sand`) during `Medium walk` across side-front forehead profile, right/left side profile, front-3/4, and back-3/4 views, plus confirm **Blender & Ref Compare** renders auto-refresh with `0` console/network errors.

### Phase 2: Outfits (All 35 Layered Garments — Build & Rebuild Workflow)
All **35 outfits** (the 12 Phase 2 Genshin-referenced outfit swaps + all 23 existing outfits upgraded to the same Phase 2 standard) are authored via dedicated deterministic Python builders in `blender/anime-people/outfits/build_<slug>.py` (e.g., `build_evening_seabreeze.py` for `trail`, `build_beach.py`, `build_sage_stone.py`, `build_street_rain.py`, `build_sport_shorts.py`, etc.), producing `61` `.blend` + `2048×2048` `_atlas.png` pairs (`woman` and companion `-man` variants for unisex sets).

1. **Edit or author an outfit builder:** Modify `blender/anime-people/outfits/build_<slug>.py` using `anime_body.py`, `anime_cloth.py`, and `anime_garment_mesh.py` (reference blueprint: `build_evening_seabreeze.py`). Keep `MannequinBody` in `Reference` intact so auto weight-transfer works for any unweighted meshes.
2. **Rebuild the `.blend` + `2048×2048` atlas headlessly in Blender 5.3:**
   ```powershell
   & 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --python blender/anime-people/outfits/build_<slug>.py
   ```
   (When rebuilding multiple outfits in parallel, run separate Blender `.blend` build processes safely per script, then run `export-outfit` **sequentially** so `.preview/blender-anime/manifest.json` is never raced.)
3. **Export to staging & refresh studio previews:**
   - Single outfit: `npm run blender:export-outfit -- --outfit <id>` (exports all eligible bodies `woman`/`man`/`boy`/`girl`, copies `2048×2048` atlas PNGs, renders 4-angle `1024×1024` Eevee turnarounds, and bumps `updatedAt` in `.preview/blender-anime/manifest.json`).
   - All 35 outfits / 20 hairstyles: `npm run blender:export-outfit -- --all` / `npm run blender:export-hair -- --all`.
4. **Review in `http://localhost:5175/anime-people.html`:** Click **Refresh Blender** (or switch tabs) to bust caches and inspect across all 4 bodies in **Live 3D Studio** (`Idle`, `WalkSlow`, `Walk`, `WalkFast`, `handbag-left`, `Sit on bench`, `Climb stairs`) and all **Blender & Ref Compare** tabs (`Phase 1 · Hairstyles`, `Phase 2 · Outfit Swaps`, `All 35 Outfits`, `Staff Uniforms`, `Phase 3 · Polish & Upgrades`, `Model Upgrades`).

### Phase 3: Model Upgrades & Polish (Before In-Game Promotion)

Phase 3 hardens the staged Blender passenger catalogue across four structural upgrade pillars, showcased in the dedicated **Phase 3 · Polish & Upgrades** tab of `http://localhost:5175/anime-people.html`:

1. **`ANPM` v2 Seated Skirt Drape (`tools/blender-anime/py/anime_seated_drape.py` + `export_outfit.py`):**
   - *Criteria:* Every closed-front skirted Blender outfit (`10` outfits across `woman` and `girl`: `blouse-skirt`, `street-cardigan`, `street-rain`, `sage-stone`, `rose-slate-skirt`, `burgundy-sand`, `tee-skirt`, `blue-navy-skirt`, `navy-sand`, `olive-charcoal`) automatically exports as **`ANPM` v2** with 3 sparse `SeatedDrape` morph frames (`stops = [1/3, 2/3, 1.0]`, thigh pitch `30° / 60° / 90°`). Midi skirts wrap smoothly over the kneecap and hang below the knees in front of the shins; short/mid skirts preserve their true fabric length and rest flush across the thighs without jutting out; back skirt panels tuck cleanly onto the bench; inner linings and knife pleats remain separated; and morph weights reset cleanly to `[0, 0, 0]` on `Walk`. Open-front coats (`street-trench`, `sage-stone` man) stay `ANPM` v1.
   - *How:* `export_outfit.py` runs `compute_seated_skirt_morphs(...)` on both primary and refitted (`girl`) meshes, measures per-body thigh/knee radii directly from leg vertices, applies gravity relaxation near free hems of short/mid skirts, and records `hasSeatedDrape: true` in `.preview/blender-anime/manifest.json`.
2. **Bag Decoupling + Layer-5 Surface Clearance (`catalog.mjs`, `generator.js`, `main.js`, `loader.js`):**
   - *Criteria:* All **35** Blender outfits (including all 10 `street-*` outfits, which have zero baked bags) support all **11** modular bags with harmonized non-white leather/canvas `blenderBagColorHex` tints (`STREETWEAR_BAG_COLORS`), and torso-mounted straps (`daypack`, `hiking`, `shoulder-*`, `crossbody-*`) sit cleanly outside chunky Layer 3/4 outerwear (trench lapels, knit coats, hoodies, puffer vests, scarves) obeying **`L0 Skin → L1 Pants → L2 Inner Shirt/Skirt → L3 Outer Coat → L4 Scarf/Hood → L5 Bags`**.
   - *How:* `loader.js` clones torso-mounted bag geometry (`_fitBagGeometryToOutfit`, disposed cleanly on swap) and smoothly seats strap/pack vertices outside the outfit's measured torso/shoulder shell (`+8.5 mm` clearance, `dot >= 0.90`, `|dy| <= 0.044 * s`) without mutating cached base bag meshes.
3. **Age-Gated Adult Suits (`export_outfit.py`, `catalog.mjs`, `generator.js`):**
   - *Criteria:* Formal business suits and adult tailored trenches (`ADULT_ONLY_OUTFITS = {navy-suit, charcoal-suit, beige-blazer, street-suit, street-trench}`) are restricted strictly to adults (`woman`, `man`); `export_outfit.py` prunes stale child variants and `eligibleOutfitsForBody` / `generateAnimePerson(..., { blenderCatalog })` exclude them from `boy` and `girl`.
4. **Footwear & Sock Silhouette Variety + Phase 3 Preview Renders:**
   - *Criteria:* Commuter footwear spans distinct low-poly 3D silhouettes (suede Derby loafers, Mary Jane strap loafers, outdoor lug-sole trail boots, wheat nubuck work boots, oxblood Chelsea ankle boots, Oxfords, summer sandals, and athletic/court sneakers) rather than repeating one white sneaker.
   - *Preview refresh command:* Regenerate all 23 Phase 3 showcase renders (`12` seated bench shots, `5` footwear close-ups, `6` tinted streetwear+bag shots under `.preview/blender-anime/renders/phase3/`) via:
     ```powershell
     & 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --python-exit-code 1 --python tools/blender-anime/py/render_phase3_previews.py
     ```

### Phase 2 Outfit Acceptance Criteria & Proven Recipe (All 35 Outfits Standard)

Use `blender/anime-people/outfits/build_evening_seabreeze.py` together with `tools/blender-anime/py/{anime_body,anime_cloth,anime_garment_mesh}.py` as the reference blueprint when authoring or refining any of the 35 outfits. Every outfit must pass all eight criteria:

1. **Anatomical S-Curve Body Profile & Arm-Torso Separation (Zero Cardboard Trunk or Sleeve-Torso Clipping):**
   - *Criteria:* Outfits drape over a curved anatomical side profile (forward chest/bust, lumbar waist hollow, curved seat/glute, forward quads, tucked knees, backward calf taper) rather than symmetric `y = 0` straight cylinders. During `Idle` and `Medium walk` (when arms drop from the `19°` bind A-pose to `~5°` at the sides), sleeves stay cleanly outside the torso with a crisp inverted-hull outline along the arm-torso crease.
   - *How:* Evaluate garment rings through `AnimeBodyProfile` (`anime_body.py`), keeping ribcage and waist lateral half-widths `rx` strictly narrower than `LeftArm.x` (`man` ribcage `0.130 * s` vs. `LeftArm.x = 0.152 * s`; `woman` ribcage `0.104 * s` vs. `LeftArm.x = 0.118 * s`) while preserving full front-to-back S-curve depth. Match pelvis outer `rx` tangentially to the top thigh's outer X (`x_outer_top_leg`) and keep outer hems (`+4–6 mm`) cleanly over the hip so there is no sharp inward hip corner or waistband poke-through.
2. **Continuous Welded Manifold Cloth & Exact Bone-Weight Symmetry (Zero Intersecting Tubes, Detached Limbs, or Pattern Steps):**
   - *Criteria:* Connected fabric pieces (torso + sleeves; pelvis + crotch + legs) are single continuous welded manifold meshes with smooth joints, exact `Left == Right` limb weights (never floating hands or shoes mid-stride), and razor-straight continuous side stripes/patterns across the pelvis-to-leg weld.
   - *How:* Use `build_welded_top_with_sleeves` (24-vert quad armholes welded 1-to-1 to 24-seg sleeves) and `build_welded_bottoms` (`n_pw = 24, M = 12` pelvis + `K = 11` crotch saddle points -> two exact 24-vert leg loops with `Δu_pelvis == Δu_leg == 1/24` and outer hip pinned deterministically to `u = 0.50`, sharing identical stripe widths across `ZONE_PELVIS` and `ZONE_BOTTOM`). Store per-vertex region tags in a C-backed `bm.verts.layers.int` layer—**NEVER** a Python dict keyed by ephemeral `id(BMVert)` (whose reused wrapper addresses drop all Left-side weights!)—and assert `Left == Right > 0` on every build.
3. **Concentric Bone-Wrapped Sleeves, Snug Forearm-Anchored Cuffs & Rounded Raglan Shoulders:**
   - *Criteria:* Sleeves wrap concentrically around the arm and wrist bone centerlines (no lopsided sideways wings), wrist cuffs sit snugly around the bare wrist without flaring/twisting when carrying a handbag, wrist/ankle openings never expose gaps mid-stride, and shoulders curve smoothly downward from the collar without 90° boxy corners.
   - *How:* Center sleeve rings on the bone axis (`out_shift = 0`), size ribbed cuffs realistically around bare wrist radii (`~0.028–0.032 m` vs. bare `0.017–0.023 m`), and weight cuffs primarily to `Forearm` (`65% Forearm / 35% Wrist` at the bottom rim) while keeping `2.8 cm` of `BaseSkin` forearm tucked inside the cuff and `-1.4 cm` of jogger cuff / crew sock tucked inside the sneaker collar at `100% Foot`. Build shoulders as a **3-ring rounded anime deltoid dome** curving monotonically down and out from `v_levels[14]` with progressive `Chest → Arm` weights (`82%` at the armhole seam down to `0%` by `tu = 0.34`).
4. **Strict 5-Layer Priority, Single-Color Interiors & Connected 4-Body Necks (Zero Layer Collisions):**
   - *Criteria:* Every garment must strictly obey the **5-layer priority stack** across `Idle`, `WalkSlow`, `Walk`, `WalkFast`, and `handbag-left` with zero poke-through or Z-fighting:
     > **`Skin (L0) → Pants / Under-shorts (L1) → Inner Shirt / Skirt (L2) → Outer Coat / Hoodie (L3) → Scarf / Hood / Collar (L4)`**
     Each higher layer must sit cleanly on top of / outside all lower layers. Zero double inner/outer necks, seamlessly connected necks across all four bodies (`woman`, `man`, `boy`, `girl`), smooth curved neck-to-shirt and waist-to-belt transitions (zero zigzag), clean single-color garment interiors with zero Z-fighting/zebra striping, and zero fragile/broken complex collars colliding with the arm crease (simplify complex trim features like oversized camp collars or dangling side tabs rather than letting them clip arms or break the outer silhouette).
   - *How:*
     - **L0 vs L1 (Bare Skin vs Shorts/Pants):** Cull 100% of covered `Chest`/limb faces from `BaseSkin`; build one `36`-seg `NeckSkin` capped at `0.88 Head` extending deep into the jaw (`anime_face.py` deletes only `Head > 0.92` inside `u <= 0.50`). For shorts over bare legs (`slate-suit`, `sport-shorts`), match `BareLeg`'s upper-thigh `Hips → Thigh` weight ramp to `BottomsWhole` and terminate `BareLeg` `3–4 cm` inside the shorts hem so skin never shears through shorts mid-stride.
     - **L1 vs L2 vs L3 (Pants/Under-shorts vs Inner Shirt/Skirt vs Outer Coat):** Tuck inner shirts strictly inside waistbands or match lower `Hips → Thigh` weights when worn untucked over trousers (`street-rain`); keep inner shirt sides/backs strictly inset (`>= 14–18 mm`) behind outer jackets/hoodies (`rx <= 0.068–0.076 * s` on woman) so nothing pokes near armholes, drawstrings, or chest plackets (`street-hoodie`, `street-denim`). Keep compression under-shorts strictly inside outer skirts (`sage-stone`, `olive-charcoal`, `blouse-skirt`, `street-cardigan`).
     - **L3 vs L4 (Outer Coat/Dropped Shoulders vs Hoods/Scarves/Collars):** When arms drop `16°` from bind A-pose, `Arm`-weighted deltoids lift `~1.5 cm` up/out. Slope shoulders naturally, dip outer jacket necklines cleanly beneath Layer 4 hoods/scarves, and seat hoods/scarves cleanly ON TOP of shoulders and collars (`z >= sh_z + 0.044..0.052 * s` on sides, flush with zero floating halo; `trail`, `street-rain`, `street-denim`). Build hoods/collars as closed double-walled shells (`>= 14 mm` wall thickness, single-color inner wall with `OutlineTaper = 1.0`, broad back plateau `_sstep(0.06, 0.56, cb)`), keep collars compact and inboard of shoulders (`black-khaki`), and verify `0` outer-shell vertices inside hood/collar openings.
5. **Natural Contact-Driven Skirt Physics & Walking Cloth Drape (Zero Premature Skirt Kickout & Zero Leg Poke-Through):**
   - *Criteria:* Skirts and long coat-tails hang naturally at rest until the advancing leg physically touches them, then ride flush with the leg and retract smoothly with inertia—**never** kicking out prematurely into empty air ahead of the leg and **never** letting legs/knees/under-shorts poke through during `Walk` or `WalkFast`. Pants/shorts stay close to the advancing front thigh with relaxed rear slack, smooth C1 hip bends (no sharp V-hinge), and surface-locked waist cords/belts/trims.
   - *How:*
     - **Runtime skirt physics (`model/src/anime-people/loader.js`):** Detect per-side front curtain rest depths (`hasFrontL/R`, `zFrontRestL/R`) using the **median (`percentile 0.50`)**, `atan2`, `rScale = sqrt(cos(θ))`, `xEffFront = 0.048 * s`, and rest-clamped `margin = 0.0085 * s` with inertia decay. **NEVER** use `percentile(0.25)` or `1/cos(θ)` in `loader.js`—those cause premature 45° skirt kickout.
     - **Skirt & coat-tail rigging (`tools/blender-anime/py/anime_garment_mesh.py`):** Weight skirts and long open coats via `skirt_contact_weights(co, hips_z=hips_z, z_hem=..., s=s, z_waist_anchor=hips_z, max_drop=0.95..0.96, fb_half_span=0.045, ramp_len=0.12..0.14)`. Always anchor `z_waist_anchor` near `hips_z` (never down at a low tee hem, or upper skirt rings stay stuck to `Hips` during stride).
     - **Geometry clearance:** Solve leg-skirt poke-through in Blender geometry—give skirts sufficient upper-to-mid thigh A-line front/lateral flare (accounting for ellipse falloff at leg axis `x = ±0.09..0.10 m`), moderate inward pleat trough depth, snug compression under-shorts, and wide front openings on open trenches/coat-tails (`street-trench`, `sage-stone`). For pants/shorts, use trim front ease (`ef = 0.005–0.010 * s`), generous rear slack (`eb = 0.014–0.042 * s`), dense `~1.8 cm` upper-hip rings, shared `lat_eff` across `z_crotch`, and surface-snapped trims (`closest_point_on_mesh` + `DATA_TRANSFER`).
6. **Understated Everyday Commuter Styling (Big Logo / Graphic Redaction):**
   - *Criteria:* All outfits (especially the 12 Genshin-referenced Phase 2 swaps) must blend naturally into a station commuter crowd without loud standout branding—**redact large text, character mascots, oversized chest/back/flank logos, and loud emblem graphics**, replacing those areas with clean base cloth shading, subtle weaves, and tailored seams/stripes.
7. **Crisp `2048×2048` Textures, Matched UV Aspect Ratio & Clean Outlines (Zero Blurry Stripes or Jagged Lines):**
   - *Criteria:* Stripes, hems, seams, belts, buckles, and pockets must render razor-sharp with clean continuous lines and smooth anime outlines across all viewing angles—no pixelated blurs, jagged hem transitions, or blurred sub-panels next to crisp torso panels.
   - *How:*
     - Paint and export every outfit & hair atlas at **`2048×2048`** (`model/src/anime-people/loader.js` uses `LinearMipmapNearestFilter` + up to `16×` anisotropy for Blender high-res atlases).
     - **Match UV zone proportions to 3D panel dimensions:** Never map a tall narrow vertical panel carrying fine horizontal stripes (e.g., a `4×45 cm` varsity lapel/placket) into a short landscape UV strip (`204 px` tall) beside a `737 px` torso—the extreme aspect mismatch causes mipmap/bilinear blurring. Allocate portrait UV strips matching the adjacent torso's vertical resolution (e.g., `build_beach.py`: `ZONE_LAPEL = ((0.82, 1.00), (0.64, 1.00))` = `184×737 px` beside `ZONE_TORSO`), sharpen `smoothstep` edge widths (`~1.5 px`), and align horizontal stripe centers 1:1 across seams.
     - Give belts, buckles, collars, and layered seams clean 3D separation + appropriate `OutlineTaper` (`0.0` on outer edges, `1.0` on hidden inner returns).
8. **HoYoverse Soft-Cloth Cel Texturing & Mandatory Multi-Pose Verification:**
   - *Criteria:* Fabrics read as soft brushed jersey/cotton/fleece with natural curved cel folds and matte micro-weave rather than shiny plastic, and every modified outfit passes automated and visual verification with `0` console/network errors.
   - *How:* Paint folds and weave with `anime_cloth.py` (`paint_cel_fold`, `paint_gathered_drape_zone`, `paint_seam_line`, `apply_soft_fabric_weave`, keeping `np.maximum(0.0, sin(...))` to prevent `NaN` black patches). Before sign-off, verify: (a) Blender bone-weight symmetry + `0` hood/collar intrusion audits, (b) posed multi-angle renders (dropped arms `16°` + full walk stride) + `1024×1024` 4-angle Eevee turnarounds, (c) multi-frame Three.js `Walk`/`WalkFast` skirt clearance checks across skirted/coat-tail outfits, (d) `2048×2048` atlas resolution check (`0` non-2048), (e) `npm --prefix model test` and `npm run build:model`, and (f) live WebGL inspection in `http://localhost:5175/anime-people.html` across `woman`, `man`, `boy`, and `girl`.

## Verification & Model Studio Wiring

- Studio UI (`http://localhost:5175/anime-people.html`) is dedicated to the Blender 5.3 workbench (direct Unity URP capture UI and `anime-compare.html` were removed):
  - `Character studio` sidebar preserves all body, hair, 7 dye swatches, outfit, bag, city/role, 36 actions, playback, equipment, outline, skeleton, and GLB download controls, adding `✦` staged Blender markers and quick `↻ <Hair>` / `↻ <Outfit>` re-export buttons.
  - Switching to **Blender & Ref Compare** or refocusing the browser tab automatically re-fetches `/api/blender/catalog` and busts image/mesh/atlas caches via `?v=<stagingUpdatedAt>`.
- Studio endpoints in `model/vite.config.js`:
  - `GET /api/blender/status` — Blender 5.3 detection, templates, staged counts.
  - `GET /api/blender/catalog` — unified Hair (20) + Outfit (35) + Outfit Swaps + Staff Uniforms + Phase 3 Showcase (`seatedDrape`, `footwearUpgrades`, `bagDecoupling`, `adultOnlySuits`) + Diagnostics catalog merging `model/public/anime-people/manifest.json`, `.preview/blender-anime/manifest.json`, and optional `.preview/genshin-human-ref/compare-data.js`.
  - `POST /api/blender/export` — trigger headless re-export for `{ kind: 'hair' | 'outfit', id }` directly from the studio UI.
  - `GET /blender-staging/*` (`no-store`) and `GET /ref-assets/*`.
- Run tests: `node --test model/test/blender-pipeline.test.mjs` and `npm --prefix model test`.
- Build check: `npm run build:model`.

## Future In-Game Promotion (When Ready)

When approved candidates are ready to ship in-game:
1. Promote approved `.glb` / `.atlas.png` files from `.preview/blender-anime/` into a tracked Unity source directory (e.g. `unity/Assets/StationDesigner/Source/AnimeBlender/`).
2. Add an override check in `AnimePeopleLibraryBuilder.cs` to prefer the promoted Blender mesh/atlas over `TurnaroundPassenger.cs` for that slot.
3. Run `npm run sync:anime-people -- --rebuild-unity` + `node tools/sync-anime-unity-lods.mjs` so both Unity and Web (`High`/`Balanced`/`Low` LOD packs) rebuild cleanly from the updated catalogue.

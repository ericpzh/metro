---
name: metro-unity-assets
description: Convert Station Designer Three.js builders, finishes, posters, line maps, trains, and soft-human passengers into Unity 6 URP assets, build independent 3-tier model prefabs (High/Balanced/Low), and enforce public vs local passenger profiles. Use for tools/unity-assets/, unity/asset-recipes/, Unity Editor asset/tier/catalogue scripts, and model promotion.
---

# Station Designer Unity asset pipeline (`tools/unity-assets/`)

Converts `game/src/` Three.js procedural builders, canvas-painted finishes, static artwork,
rolling stock, and `model/` soft-human characters into deterministic Unity 6 URP assets under
`unity/Assets/StationDesigner/{Generated,Resources}/`, with Khronos `gltf-validator` checks,
repeatable `glTFast` imports, WebGL pixel proofs, and independent 3-tier (`High`/`Balanced`/`Low`) prefab generation.

- Conversion, basis, material, compaction, and LOD-budget contracts: [references/conversion-rules.md](references/conversion-rules.md)
- Per-model Unity triangle inventory: [unity-model-lod-inventory.md](../metro-repo/references/unity-model-lod-inventory.md)
- Measured tier triangle inventories & methodology: [performance.md](../metro-repo/references/performance.md#independent-3-tier-model-architecture-web--unity)
- Related skills: [`metro-unity`](../metro-unity/SKILL.md), [`metro-unity-ui`](../metro-unity-ui/SKILL.md), [`metro-game-render`](../metro-game-render/SKILL.md), [`metro-model`](../metro-model/SKILL.md).

## Toolchain prerequisites

Pinned in `unity/ProjectSettings/ProjectVersion.txt`, `unity/Packages/manifest.json`,
`unity/scripts/node-version.txt`, and `tools/unity-assets/package.json`:

- **Unity Editor:** `6000.6.12f1 (ab2f669eaf9f)` with WebGL Build Support (`-Editor <Unity.exe>` or
  `METRO_UNITY_EDITOR` overrides Unity Hub).
- **Unity packages:** `com.unity.cloud.gltfast@6.19.0`,
  `com.unity.render-pipelines.universal@17.6.0`, `com.unity.pipeline@1.0.0`,
  `com.unity.nuget.newtonsoft-json@3.2.1`.
- **Node & asset tools:** Node `24.15.0`, `@napi-rs/canvas@1.1.0`, `gltf-validator@2.0.0-dev.3.10`,
  and Chrome or Edge for WebGL pixel proofs.

```powershell
npm.cmd --prefix game ci
npm.cmd --prefix tools/unity-assets ci
```

Proof scripts copy `unity/` into an isolated scratch project so the live Editor on `unity/` can
stay open.

## Family proof & promotion (`prove-model.ps1`)

Each production model family under `tools/unity-assets/` (`advert`, `barrier`, `canopy`, `cctv`,
`civic`, `concourse`, `crowd`, `display`, `exit`, `fitout`, `fixture`, `formations`, `glass`,
`hanger`, `lawns`, `light`, `monitor`, `opening`, `passenger`, `printed`, `retail`, `rolling`, `script`,
`shelf`, `sidewalks`, `signals`, `stair`, `structure`, `transit`, `trees`, `vehicle`, `wayfinding`, `wayside`) owns two files:

- `export-<family>.mjs` — builds variants from `game/src/`, validates zero errors/warnings with
  `gltf-validator`, writes `<variant>.glb`, `manifest.json`, and `validation.json`.
- `Review<Family>.cs` — `Metro.AssetExample.Review<Family>.Import()` verifies bounds,
  material slots, queues, anchors, and clips, saves wrapper prefabs and review scenes, and logs
  `<FAMILY>_IMPORT_OK`.

```powershell
# Export x2 (SHA-256 identical) -> import x2 (.glb/.prefab/.meta identical) -> promote -> clean
./tools/unity-assets/prove-model.ps1 -Family cctv

# Keep scratch (default D:\metro-unity-scratch\<family>-*; override via -ScratchRoot) without promoting
./tools/unity-assets/prove-model.ps1 -Family opening -SkipPromote
./tools/unity-assets/prove-model.ps1 -Family shelf -KeepEvidence
```

`prove-model.ps1` invokes `promote-family.ps1` to copy verified `.glb`, `.prefab`, review `.unity`,
and paired `.meta` files into `unity/Assets/StationDesigner/Generated/{Models,Prefabs,Review}/`
while refusing GUID conflicts or silent overwrites. When updating already-promoted GLBs (such as
`shelf`, `retail`, or `concourse` families sharing `RetailArt.ts` via `register-retail-font.mjs`
and sequential canvas encode/read queues), run `prove-model.ps1 -Family <family> -SkipPromote`,
copy only the changed `.glb` files over `Generated/Models/` without touching existing `.glb.meta`
or `.prefab`/`.prefab.meta` GUIDs, update matching rows in `unity/asset-recipes/catalogue.json`
(or via `node tools/unity-assets/catalogue-add.mjs <row.json>`), re-export Balanced/Low
GLBs via `node tools/unity-assets/export-model-tiers.mjs`, and rebuild the independent
tier prefabs via `./unity/scripts/metro-unity.ps1 build-model-tiers -Manifest .preview/unity/model-tiers`
(in particular, `noise-barrier-railing.glb` is the 5-mesh uncapped interior tile
while `OutdoorModuleViews.AddRailingPost` builds capped ground-railing ends procedurally).
Delete `-SkipPromote` or `-KeepEvidence` scratch folders before finishing.

After promoting prefabs or changing recipes, refresh and verify catalogues:

```powershell
node tools/unity-assets/build-runtime-views.mjs   # updates unity/asset-recipes/runtime-views.json (--check verifies)
node tools/unity-assets/audit-runtime-models.mjs  # checks MODULE_OPTIONS + 3 shipped demos -> 0 unresolved
node tools/unity-assets/ensure-meta.mjs           # writes/repairs .meta files (2D TextureImporter on images)
npm run test:unity                                # runtime-views, runtime-model-inventory, asset-meta, passenger-profile
```

Inside Unity (`Metro/Station Game/Generate Scene`, `metro-unity.ps1 catalogue`, or
`metro-unity.ps1 bootstrap`), `Metro.Editor.RuntimeCatalogue.Generate` builds
`Generated/RuntimeCatalogue.asset` (`runtime-views.json` plus the six `RoadVehicleViewKeys`
prefabs) and `Metro.Editor.TrainCatalogueBuilder.Generate` builds `Generated/TrainCatalogue.asset`
(all 50 menu formations across `A`/`B`/`C`/`D`/`L` × `2`/`3`/`4`/`6`/`8` cars ×
`third-rail`/`overhead` plus the `@zoo` livery slot).

## Reference fixture walkthroughs (`prove-bench.ps1`)

`./tools/unity-assets/prove-bench.ps1 -Asset <bench|bin|train>` builds an isolated
project under `.preview/unity/<asset>-*/` and exercises the three core conversion patterns:

| `-Asset` | Files | Verified contract | Promoted target (`Generated/`) |
| --- | --- | --- | --- |
| `bench` | `export-bench.mjs`, `ReviewBench.cs` | Three-seat upholstered `station.bench.seat-2`, shared brushed stainless and textured vinyl, `AxisX`/`Front`/`Up` anchors at 4 facings, `BENCH_IMPORT_OK` | `Models/bench.glb`, `Prefabs/Bench.prefab`, `Review/Bench.unity` |
| `bin` | `export-bin.mjs`, `ReviewBin.cs` | Canvas-textured `station.bin.double-stream`, 204 tris, 4 materials, 1 embedded canvas (`1024×768` stickers at queue `>= 3000`; opaque `binSteel` upgraded by `StationCommonMaterials`), `Approach` on `-y`, `BIN_IMPORT_OK` | `Models/bin.glb`, `Prefabs/Bin.prefab`, `Review/Bin.unity` |
| `train` | `export-train.mjs`, `ReviewTrain.cs` | 2-car Type A catenary fixture, 40 door leaves (`TypeADoor00`–`39`), 4 textures, `OpenPlus`/`OpenMinus` 1 s clips within 1 mm of `setDoorsSides`, transparent `glass`, `TRAIN_IMPORT_OK` | Shipped consists use `export-rolling.mjs` / `export-formations.mjs`; manifests in `unity/asset-recipes/{fixture-manifest,train-A-motion}.json` |

Transactional import rollback for `fixture-manifest.json` (`ImportAssets.Run` via
`metro-unity.ps1 import-assets`) is verified by
`node tools/unity-assets/test-import-transaction.mjs <scratch-project> <evidence-dir>`.

For all eight public benches, run
`node tools/unity-assets/export-fixture.mjs .preview/unity/public-bench-export --public-benches`.
This includes the established `bench.glb` filename for `seat-2`. Use the export manifest to stage
GLBs with their existing Unity GUIDs, refresh the bench recipe rows (including the `seat-2` digest
in `fixture-manifest.json`), and rebake the affected rigid LOD sidecars. For a new variant, link its
prefab in `runtime-views.json` through `build-runtime-views.mjs` and regenerate the live runtime catalogue.

## Finishes, posters, city line maps & train marks

- **Station finishes (`export-station-finishes.mjs`).** The seeded exporter uses
  `game/src/render/materials.ts` to generate albedo textures and place neutral
  tint variants in `detail/`. Optional `surface/<base-id>.png` maps contain signed normal slopes
  in RG (neutral byte 128) and perceptual roughness in B. Tint variants share the
  base finish's surface map. The manifest pairs these maps with the UV repeat and
  `metresPerTile`. Regenerate both the stock player files and the recipe with the
  Zoo finish inventory using these commands in order.

  Concrete and granite use the renderer's 2048 × 2048 canvas directly over a four-metre repeat. Preserve the linear import for their packed surface maps and 8× anisotropy with trilinear filtering on both maps. The Unity stair prefab binds the finish library's concrete to its `stairFinish` slot at runtime.
  ```powershell
  node tools/unity-assets/export-station-finishes.mjs --stage unity/Assets/StationDesigner/Resources/StationFinishes
  node tools/unity-assets/export-station-finishes.mjs --station unity/Assets/StationDesigner/Zoo/ZooSave.json
  node tools/unity-assets/export-station-finishes.mjs --check --station unity/Assets/StationDesigner/Zoo/ZooSave.json
  ```
- **Station stainless textures (`export-stainless-textures.mjs`):** Generates the
  deterministic `1024×1024` `#4` hairline-brushed 304 stainless steel maps
  (`brushed-albedo.png` sRGB, `brushed-surface.png` linear RG slopes / B roughness / A
  cavity, uncompressed) under `unity/Assets/StationDesigner/Resources/StationStainless/`
  consumed by `StationCommonMaterials.cs` and `StationStainless.hlsl`. Verify with
  `node tools/unity-assets/export-stainless-textures.mjs --check`.
- **Station glazing textures (`export-glazing-textures.mjs`):** Generates the
  deterministic `128×128` UV-space `pane.png` and `brushed-steel.png` maps under
  `unity/Assets/StationDesigner/Resources/StationGlazing/` shared by
  `StationGlazing` (`Pane` / `Steel`). Both `.meta` files keep sRGB, Clamp wrap
  (`wrapU/V/W: 1`), and uncompressed import (`textureCompression: 0`).
- **Billboard posters (`export-posters.mjs`):** Decodes `game/src/assets/posters/*.webp` into PNGs
  capped at `512 px` plus `posters.json` under `unity/Assets/StationDesigner/Resources/Posters/`.
- **City line maps (`export-linemaps.mjs`):** Decodes `game/src/assets/linemaps/*` (all 12 cities)
  into opaque-backed PNGs capped at `1024 px` (`--edge`) plus `linemaps.json` (with source SHA-256)
  under `unity/Assets/StationDesigner/Resources/LineMaps/`.
- **Reference-city train marks (`export-city-train-marks.mjs`):** Renders `drawCityTrainAtlas`
  for `REFERENCE_CITY_STYLES` (`tianjin`, `hangzhou`, `xian`, `zhengzhou`) vertically flipped for
  glTFast UVs (`384×150` PNGs) under `unity/Assets/StationDesigner/Resources/CityTrainMarks/` for
  immediate no-WebView loading in `TrainLiveryBinder`.
- **Reference-city canopies & guideposts (`ImportCityWayfinding.cs`):** Imports per-bay
  `city-exit-<city>-<1..4>.glb` and `city-guidepost-<city>.glb` exports into `Generated/{Models,Prefabs}/`
  (then rebuild tiers via `export-model-tiers.mjs` + `metro-unity.ps1 build-model-tiers`).
- **12-city street bus stops (`export-canopy.mjs`, `export-city-busstops.mjs`, `CityBusstopImporter.cs`):**
  All 12 cities share `CityBusstopModel.ts` (bolted steel fabrication details, segmented
  transom beams, exact-aspect `306×768` route boards). Guangzhou exports to its canonical
  `busstop-short.glb` / `busstop-long.glb` (`export-canopy.mjs`, preserving existing
  `.glb.meta` / `BusstopShort.prefab` / `BusstopLong.prefab` GUIDs). The 22 non-Guangzhou
  shelters (`city-busstop-<city>-<short|long>.glb`) export deterministically via
  `node tools/unity-assets/export-city-busstops.mjs`, then in the live Unity Editor run
  `metro import_city_busstops --export-path "$PWD/.preview/unity/city-busstops"` (imports GLBs
  and creates 180°-Y `CityBusstop<City><Short|Long>.prefab` with `≤ 0.02 m` bounds checks),
  refresh `runtime-views.json` via `node tools/unity-assets/build-runtime-views.mjs`, and
  rebuild tiers via `export-model-tiers.mjs` + `metro-unity.ps1 build-model-tiers`.

Run `node tools/unity-assets/ensure-meta.mjs` after staging textures outside Unity to pair each
image with a `TextureImporter` `.meta`. Color artwork uses sRGB; `StationStainless/brushed-albedo.png`
uses trilinear filtering (`filterMode: 2`) and `8×` anisotropy (`aniso: 8`), while packed finish
surface maps (`StationFinishes/surface/`) and `StationStainless/brushed-surface.png` use linear
data, trilinear filtering, `8×` anisotropy, and uncompressed texture import (`unity/tests/asset-meta.test.mjs`).

## Anime people runtime library (`metro build_anime_people`)

Production runtime characters (`ORIGINAL_PROCEDURAL`, zero `Generated/Passengers/` or external FBX dependency) are driven by `AnimePeopleGenerator` (`Metro.View`, `Runtime/View/AnimePeopleGenerator.cs`) and baked into a modular catalogue under `Generated/AnimePeople/` + `Resources/AnimePeople/`:

- **Universal generator rules (`AnimePeopleGenerator.cs`):**
  - **Passenger:** body split **40% Man / 40% Woman / 10% Boy / 10% Girl** (`IsChild` matches `PassengerAppearance.IsChild`); hairstyle (10 cuts/sex) and outfit (equal weight per eligible design across 25 Daywear + 10 Streetwear, plus independent uniform draw over 11 bags for Daywear) sampled from two independent uniform distributions; **5% Woman / 1% Man / 0% Child** receive a uniformly sampled realistic dyed shade (`Chestnut`, `AshBrown`, `HoneyBlonde`, `Auburn`, `Burgundy`, `SilverAsh`).
  - **Staff:** adult **60% Man / 40% Woman**, **100% black hair** (`AnimeHairCatalog.EligibleStaffCuts`), uniform determined by city (12 cities) and `StaffRole` (7 occupations) via `StationStaffUniforms.For`.
- **Modular runtime baker (`AnimePeopleLibraryBuilder.cs`, `AnimePeopleRuntimeBuilder.cs`, `AnimePeopleClipBaker.cs`):**
  - Run **Metro → Passengers → Build Anime People Runtime Library** or `unity command --project-path unity --timeout 300 metro build_anime_people` (preview generator: **Metro → Passengers → Anime people generator**).
  - Produces 4 shared 50-bone rig prefabs (`Generated/AnimePeople/Bodies/anime-rig-{woman,man,boy,girl}.prefab`), 46 procedural legacy clips per body binding the first 22 joints (note `TurnaroundPassenger.World` negates X, so `Left` is `-X` and `Right` is `+X`), 80 hair meshes sharing `AnimeHairRamp.png`, 40 bag meshes sharing neutral tinted `AnimeBagAtlas.png`, 110 body+outfit meshes + 512² linear atlases, and 12 lazy-loaded `Resources/AnimePeople/Staff/<city>.asset` packs with bit-exact staff mesh deduplication across cities.
  - Preserve the order in `AnimePeopleCatalogue.RuntimeBoneNames`. The baker keys only `ClipBoneCount` core joints. The remaining 14 joints per hand retain their skin weights for live finger poses. Rebuild the rigs, modular meshes and catalogue together after bind-pose or hand topology changes. For pose-only changes, run the [animation contact checks](../metro-unity/SKILL.md#anime-animation-contacts) directly.
  - All baked PNG atlases must import with `sRGBTexture = false` and `alphaIsTransparency = false` so the `alpha = 0.5` hair mask stays intact for `Resources/StationAnimePerson.shader` (`Metro/Station Anime Person`, double-sided `ForwardLit` with `FRONT_FACE_TYPE` normal flip for mirrored collar/lapel patches, per-instance `MaterialPropertyBlock` hair dye + `_TintColor` + cutaway `_SectionPlane`).
- **Unity → Web export & parity snapshots (`AnimePeopleWebExporter.cs`, `AnimePeopleCompareSnapshots.cs`):**
  - Run `npm run sync:anime-people` (add `-- --rebuild-unity` after editing Unity C# procedural builders) to compile/rebuild in Unity, export the right-handed modular binary meshes, 46 clips/body, and 280 PNG atlases to `model/public/anime-people/` (`metro export_anime_people_web`), render 24 `1024 × 1024` 4×-MSAA Unity URP comparison snapshots to `model/public/anime-people/compare/` (`metro export_anime_compare_snapshots`), run `model/test/anime-people.test.mjs`, and build `model/` (view at `/anime-people` and `/anime-compare`).
- **Verification:** run `AnimePeopleGeneratorTests` in EditMode, `metro-editor.ps1 smoke -Demo zoo` in PlayMode, `node --test model/test/anime-people.test.mjs`, and `npm run test:unity` (`passenger-profile.test.mjs`, `asset-meta.test.mjs`, `runtime-layering.test.mjs`).

## Anime passenger experiment

For the [base models](../../../tools/unity-assets/anime-passenger-study.md#base-models)
open **Metro → Passengers → Anime base models**. Use `PassengerBases.cs`
for landmark proportions and fitting layers. All four use the articulated
rig and default black hair. Verify the deterministic 5% station exception,
child scaling and seated clearance with `AnimePassengerTests.BaseModels`.
Use the `ExportBases` marker and `--bases` to regenerate the local GLBs.
For the [complete animation review](../../../tools/unity-assets/anime-passenger-study.md#complete-animation-review)
use the `RecordCatalogue` marker and `review-anime-animations.mjs`. Keep
the version 4 translation tracks for the knee, lap and skirt helpers.
This mode needs the passenger catalogue but no private stills.

For [shoulder fit](../../../tools/unity-assets/anime-passenger-study.md#shoulder-fit),
pair `ShirtPanel` with `SetInSleeve` in `PassengerShoulders.cs`. Keep positions,
normals and weights identical across the armhole UV split. Preserve the grid
stride for `BindCloth` and fit shoulder boards to the finished sleeve rows.
Run `AnimePassengerTests.StaffShoulders`, `StaffUniforms`, `Streetwear` and
`BaseModels` in Edit Mode. Check jacket lining clearance during arm swing.

For [staff uniforms](../../../tools/unity-assets/anime-passenger-study.md#staff-uniforms),
open **Metro → Passengers → Anime staff uniforms**. Keep the adult and
black hairstyle selection in `AnimePassengerStaff.cs` deterministic by city,
role and roster seed. Seed 0 reproduces the gallery. Fit garments in
`PassengerUniforms.cs` using `StationStaffUniforms.For` and check cap clearance,
glove coverage and the open apron panels in `PassengerDrape.cs`.
Run `AnimePassengerTests.StaffUniforms` through the live Editor in Edit Mode.
The default sample covers seven jobs. Add `StaffCatalogue` under
`unity/Library/AnimePassengers/` for all 84 combinations and `StaffMotion`
for the seven walking turnarounds. Remove the markers after capture.
Verify a fresh 84-row `staff/staff.tsv` before running
`node tools/unity-assets/review-anime-staff.mjs` with optional `--movie`.
Keep the gallery and motion files local.

For [passenger clothing](../../../tools/unity-assets/anime-passenger-study.md#passenger-clothing),
open **Metro → Passengers → Anime passenger clothing**. Regenerate
`PassengerOutfits.cs` from soft-human wardrobe metadata with
`node tools/unity-assets/export-anime-wardrobe.mjs`. Add `--check` to verify.
Keep the 440 recipe IDs and eligibility in sync through `AnimePassengerWardrobe.cs`.
Fit clothing in `PassengerDaywear.cs`, accessories in `PassengerLuggage.cs`
and shared straps and suits in `PassengerStreetwear.cs`. Inspect collar
clearance, carrying hands and seated hems on all four bodies.

Run the Edit Mode filter `AnimePassengerTests.PassengerClothing` for catalogue
parity and the 49-clip lineup. For all 80 fittings and the walking turnaround,
create `ClothingCatalogue` and `ClothingMotion` in `unity/Library/AnimePassengers/`
before testing and remove them afterwards. Check for 80 fresh rows in
`clothing/clothing.tsv` and frame `clothing/turn111.png` before running
`node tools/unity-assets/review-anime-wardrobe.mjs --movie`. Keep the gallery
local. Verify one-time recipe copying in Play Mode with
`AnimePassengerPlayTests.BaseModelsFollowStationActivities`.

For the ten streetwear outfits, edit `PassengerStreetwear.cs` for garment
shapes and `PassengerDrape.cs` for walking and seated folds. Run
`AnimePassengerTests.Streetwear` and `node tools/unity-assets/review-anime-outfits.mjs`.
Check the seated hems, hand contact and cap clearance. Keep the hairstyle
as the last geometry in each base mesh so switching cuts preserves clothing.

For [black anime hairstyles](../../../tools/unity-assets/anime-passenger-study.md#black-anime-hairstyles)
edit the shared guides and palette in `PassengerHair.cs`. Keep the F and M
menu IDs stable across the adult and child rigs. Preserve the height and
lighting UVs, half-alpha dye mask, outline taper in UV channel 1 and
fringe and lock weights. Check the crown, temple seams and moving tips
from all sides. For the twenty cuts use `AnimePassengerTests.HairStyles`
and `node tools/unity-assets/review-anime-cuts.mjs`. The optional
`CutMotion` marker and `--movie` flag produce four walking turnarounds.
For fresh default base captures create `ExportBases` and `HairMotion` in `unity/Library/AnimePassengers/`,
run the full `AnimePassengerTests` Edit Mode suite, then remove both markers.
Verify fresh `bases.bin` and `hair-167.png` before running
`node tools/unity-assets/export-anime-study.mjs --bases --movies --hair`.
Review `hair/Turnaround.mp4` and `bases/Walk.mp4` under
`.preview/unity/anime-passengers/`. The complete animation review is separate.

Use the [experiment guide](../../../tools/unity-assets/anime-passenger-study.md)
for the faceless skinned passenger prototype. Restore the private inputs before
reviewing Lin. Missing views select a procedural fallback that can also pass
the animation tests. Check the Reference toggle and a freshly rendered
`fitted.png` at 328 × 777. Edit `TurnaroundPassenger.cs` for the cross sections,
base layers and weights, `TurnaroundWardrobe.cs` for garment artwork,
`AnimePassengerMotion.cs` for gait, clearance and spring curves,
`AnimePassengerMesh.cs` for procedural variants, and
`AnimePassengerStudy.cs` for retargeting and preview cameras. Keep the
`AnimePassengerTests.RecordSkins` binary layout and `export-anime-study.mjs`
reader in sync. Use the `Wardrobe` marker and `--movies` for v3 review.
Confirm all `AnimePassengerTests` passed and `study.bin` was regenerated.
For [station actions](../../../tools/unity-assets/anime-passenger-study.md#station-actions),
check `AnimePassengerActivities.cs`, `AnimePassengerStation.cs` and the
Editor-only presentation hook. Run `AnimePassengerPlayTests` in Play Mode too.
Keep the live replacement opt-in and local to one passenger.
Inspect `Lin-atlas.png` at 4096 × 4096 and `detail.png` at 1536 × 3072.
Adjust patch dimensions independently of mesh subdivisions. Generate strands
and trim in surface coordinates using the stills only for palette samples.
Check the Hand toggle, `Hands.mp4` at half speed and `nose.png` for the profile.
Keep captures, inputs and sampled motion exports local.

## Passenger library & three passenger profiles

The 440-recipe soft-human library (`220` male / `220` female, 16 bones, 49 legacy clips) under
`unity/Assets/StationDesigner/Generated/Passengers/` is derived from `HumanBody_Alt.fbx` with **no
redistribution licence**: every manifest and asset carries `INTERNAL_REVIEW_ONLY` and
`production: BLOCKED`. **Never ship it publicly or create a `Resources/` folder inside it.**

- **Build & verify:** `export-passenger-library.mjs` exports the 440 GLBs (or
  `--lod-meshes [--stage-local-lods]` for the 880 skinned LOD1/LOD2 meshes under
  `Generated/Passengers/Lods/`), `ImportPassengerLibrary.cs` imports with glTFast `Legacy` clips and
  builds wrapper prefabs, `promote-passenger-library.ps1` copies them GUID-safely, and
  `node tools/unity-assets/check-passenger-library.mjs` checks all 440 GUIDs and hashes.
- **Three runtime profiles** (`node --test unity/tests/passenger-profile.test.mjs` and
  `--pack <public-pack-dir>`):
  1. **Public batchmode / release (`Scenes/StationGameLocal.unity`):** Serializes
     `PassengerCatalogueAnchor` with `catalogue = null`. Public builds
  1. **Public build (`StationGameLocal.unity`):** Shipped public Windows builds
     (`npm run build:unity:windows -- --no-passengers`, `npm run build:unity:msix`,
     `npm run build:unity:steam`) spawn zero 3D actors
     (`passenger-catalogue-missing`), keep `Generated/Models/passenger-adult.glb` outside
     `Generated/Passengers/`, and serialize zero internal GUIDs.
  2. **Local Editor Play Mode (`StationGameLocal.unity` + `LocalPassengerInjection.cs`):**
     `PassengerCatalogueBuilder` (`Metro/Passengers/*`) builds
     `Generated/Passengers/passenger-catalogue.asset` (440 rows + LOD1/LOD2 skins).
     `LocalPassengerInjection` injects it in memory on Play Mode entry (`metro station_local_scene`).
  3. **Local Windows cohort (`Scenes/StationGameLocalCohort.unity`):**
     `PassengerCatalogueBuilder.BuildLocalCohort()` builds the 15-recipe
     `Generated/Passengers/passenger-catalogue-cohort.asset`; `StationLocalProfile.PrepareLocalCohortBuild`
     / `metro station_local_cohort_scene` binds it in gitignored `StationGameLocalCohort.unity` (never in
     `EditorBuildSettings.asset`; used by local `npm run build:unity:windows` builds without
     `--no-passengers`).

## Independent 3-tier model prefab build & inventory

Model detail (`High` / `Balanced` / `Low`, configured under **Project Settings → Station Designer →
Graphics** via `StationGraphicsProjectSettings`) serves **independent single-tier prefabs** under
`unity/Assets/StationDesigner/Resources/ModelTiers/{High,Balanced,Low}/<PrefabName>.prefab`
referencing mesh-only libraries under `Generated/ModelTierMeshes/{Balanced,Low}/` and sharing
canonical High URP materials/textures (zero texture duplication). `RuntimeCatalogue` and
`TrainCatalogue` serialize only `resourceName` and unload/reload on tier switches. Low targets
`Low × 2 ≤ High` before rounding; see
[references/conversion-rules.md](references/conversion-rules.md#lod-triangle-budget-policy-and-retention-exceptions).

- **Export & build all 3 tiers (`export-model-tiers.mjs` + `ModelTierPrefabBuilder.cs`):**
  ```powershell
  node tools/unity-assets/export-model-tiers.mjs
  ./unity/scripts/metro-unity.ps1 build-model-tiers -Manifest .preview/unity/model-tiers
  node tools/unity-assets/ensure-meta.mjs
  ```
  `export-model-tiers.mjs` runs all 37 exporter configurations with `METRO_MODEL_DETAIL=balanced`
  and `low` (`365` GLBs per tier covering all active rigid & train models, including all 9
  `Tree*` variants with embedded `512×512` alpha-cutout leaf PNGs and all 50 `Formation*`
  trains). `build-model-tiers` extracts mesh-only `ModelTierMeshLibrary` + nested `<stem>.prefab`
  assets into `Generated/ModelTierMeshes/{Balanced,Low}/`, writes compact nested tier prefabs
  into `Resources/ModelTiers/{High,Balanced,Low}/` (clamping to High if a reduced build ever
  exceeds a promoted High prefab), splits local soft-human passengers into
  `passenger-catalogue-{high,balanced,low}.asset` (strictly inside `Generated/Passengers/`),
  regenerates `RuntimeCatalogue` & `TrainCatalogue`, and writes `.preview/unity/model-lod-inventory.json`
  and `.preview/unity/model-lod-rigid-coverage.csv`.
- **Local passenger tiers:**
  ```powershell
  node tools/unity-assets/export-passenger-library.mjs .preview/unity/passenger-lod-library --lod-meshes --stage-local-lods
  ```
  Stages Balanced/Low skins and `passenger-lods.json` inside `Generated/Passengers/Lods/` for
  `PassengerCatalogueBuilder.BuildTierCatalogues()`.
- **Regenerate `unity-model-lod-inventory.md`:**
  ```powershell
  ./unity/scripts/metro-unity.ps1 lod-inventory
  ./unity/scripts/metro-unity.ps1 lod-coverage
  node tools/unity-assets/audit-runtime-models.mjs .preview/unity/model-inventory/runtime-model-inventory.json
  node tools/unity-assets/audit-model-lod-coverage.mjs .preview/unity/model-inventory/runtime-model-inventory.json .preview/unity/model-lod-rigid-coverage.csv .preview/unity/model-lod-coverage.json
  node tools/unity-assets/write-model-lod-inventory.mjs
  ```
  Verify runtime tier behavior with
  `./unity/scripts/metro-unity.ps1 test -Mode EditMode -TestFilter StationModelLodTests` and
  `./unity/scripts/metro-unity.ps1 test -Mode PlayMode -TestFilter StationModelTierSwitchPlayTests`.

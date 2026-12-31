---
name: metro-unity-assets
description: Convert Station Designer Three.js builders, finishes, posters, line maps, and trains into Unity 6 URP assets, bake the procedural anime people runtime library (Resources/AnimePeople/), and build independent 4-tier model prefabs (Ultra/High/Balanced/Low). Use for tools/unity-assets/, unity/asset-recipes/, Unity Editor asset/tier/catalogue scripts, and model promotion.
---

# Station Designer Unity asset pipeline (`tools/unity-assets/`)

Converts `game/src/` Three.js procedural builders, canvas-painted finishes, static artwork,
and rolling stock into deterministic Unity 6 URP assets under
`unity/Assets/StationDesigner/{Generated,Resources}/`, with Khronos `gltf-validator` checks,
repeatable `glTFast` imports, WebGL pixel proofs, and independent 4-tier (`Ultra`/`High`/`Balanced`/`Low`) prefab generation.

- Conversion, basis, material, compaction, and LOD-budget contracts: [references/conversion-rules.md](references/conversion-rules.md)
- Per-model Unity triangle inventory: [references/unity-model-lod-inventory.md](references/unity-model-lod-inventory.md)
- Measured tier triangle inventories & methodology: [performance.md](../metro-repo/references/performance.md#independent-3-tier-model-architecture-web--unity)
- Related skills: [`metro-unity`](../metro-unity/SKILL.md), [`metro-unity-ui`](../metro-unity-ui/SKILL.md), [`metro-game-render`](../metro-game-render/SKILL.md), [`metro-model`](../metro-model/SKILL.md), [`metro-blender-trains`](../metro-blender-trains/SKILL.md), [`metro-blender-exits`](../metro-blender-exits/SKILL.md).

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
`hanger`, `lawns`, `light`, `monitor`, `opening`, `printed`, `retail`, `rolling`, `script`,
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
tier prefabs via `./unity/scripts/metro-unity.ps1 build-model-tiers -Manifest unity/Build/model-tiers`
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
- **Elevator signage & round button atlas (`export-lift-art.mjs`):** Renders
  `drawLiftAtlas` from `game/src/render/models/pieces/LiftDetail.ts` onto a
  deterministic `2048×2048` sRGB PNG under
  `unity/Assets/StationDesigner/Resources/LiftArt/lift-atlas.png` (proper
  Chinese/English indoor & outdoor lift stickers, LEDs, square header plates,
  and dedicated round button faces at `y >= 768`, loaded by `LiftArt.Atlas()`).
  Verify with `node tools/unity-assets/export-lift-art.mjs --check`.
- **TVM touchscreen UI & marquee art (`export-tvm-art.mjs`):** Renders
  `drawTvmScreen` (`896×812`, LHS city line map + RHS `¥2`–`¥20` fare grid) and
  `drawTvmMarquee` (`512×128`) from `game/src/render/models/pieces/TvmScreenArt.ts`
  for all 12 cities × 2 languages (`zh`/`en`, vertically flipped for glTFast UVs)
  into `unity/Assets/StationDesigner/Resources/TvmArt/` (`48` PNGs, crisp
  uncompressed trilinear Clamp `nPOTScale: 0` sRGB via `ensure-meta.mjs`, loaded
  by `StationTvmStyle`). Verify with `node tools/unity-assets/export-tvm-art.mjs --check`.
- **Billboard posters (`export-posters.mjs`):** Decodes `game/src/assets/posters/*.webp` (`74`
  posters: `67` commercial parody-brand ads + `7` civic/public posters, no real commercial logos,
  QR codes, or third-party IP characters) into PNGs capped at `512 px` plus `posters.json` under
  `unity/Assets/StationDesigner/Resources/Posters/`. Preserve existing slugs/filenames so saved
  `cfg.poster` values and Unity `.meta` GUIDs stay intact; verify with
  `node --test game/test/billboard.test.mjs` and `node --test unity/tests/asset-meta.test.mjs`.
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
uses trilinear filtering (`filterMode: 2`) and `8×` anisotropy (`aniso: 8`), `LiftArt/lift-atlas.png`
uses trilinear filtering, `8×` anisotropy, Clamp wrap, and uncompressed import (`textureCompression: 0`), while packed finish
surface maps (`StationFinishes/surface/`) and `StationStainless/brushed-surface.png` use linear
data, trilinear filtering, `8×` anisotropy, and uncompressed texture import (`unity/tests/asset-meta.test.mjs`).

## Anime people runtime library (`metro build_anime_people`)

Production runtime characters (`ORIGINAL_PROCEDURAL`, zero external FBX dependency) are driven by `AnimePeopleGenerator` (`Metro.View`, `Runtime/View/AnimePeopleGenerator.cs`) and baked into a modular catalogue under `Generated/AnimePeople/` + `Resources/AnimePeople/`:

- **Universal generator rules (`AnimePeopleGenerator.cs`):**
  - **Passenger:** body split **40% Man / 40% Woman / 10% Boy / 10% Girl** (`IsChild` matches `PassengerAppearance.IsChild`); hairstyle (10 cuts/sex) and outfit (equal weight per eligible design across 35 outfits / **112** body variants — Phase 2 unisex swaps enabled on all 4 bodies, Phase 3 formal suits `navy-suit`, `charcoal-suit`, `beige-blazer`, `street-suit`, `street-trench` adult-only, and all 35 outfits including streetwear decoupled for all 11 modular bags with harmonized tints) sampled from two independent uniform distributions; **5% Woman / 1% Man / 0% Child** receive a uniformly sampled realistic dyed shade (`Chestnut`, `AshBrown`, `HoneyBlonde`, `Auburn`, `Burgundy`, `SilverAsh`).
  - **Staff:** adult **60% Man / 40% Woman**, **100% black hair** (`AnimeHairCatalog.EligibleStaffCuts`), uniform determined by city (12 cities) and `StaffRole` (7 occupations) via `StationStaffUniforms.For`.
- **Modular runtime baker (`AnimePeopleLibraryBuilder.cs`, `AnimePeopleRuntimeBuilder.cs`, `AnimePeopleClipBaker.cs`):**
  - Run **Metro → Passengers → Build Anime People Runtime Library** or `unity command --project-path unity --timeout 300 metro build_anime_people` (preview generator: **Metro → Passengers → Anime people generator**).
  - `AnimePeopleLibraryBuilder.TryLoadBlenderPromotion()` defaults to the git-tracked `model/public/anime-people/manifest.json` library and accepts an explicit `--manifest <path>` / `-metroAnimeManifest <path>` override for fresh Blender exports (`node tools/promote-blender-anime.mjs`, supporting `ANPM` v1 & v2 with 3-frame `SeatedDrape` blendshapes and RH→LH transform), falling back to the C# procedural builders only when a slot is absent.
  - Produces 4 shared 50-bone rig prefabs (`Generated/AnimePeople/Bodies/anime-rig-{woman,man,boy,girl}.prefab`), 46 procedural legacy clips per body binding the first 22 joints (note `Left` is `-X` and `Right` is `+X`, with contact-deadzone walking skirt motion in `AnimePeopleClipBaker.FollowThrough`), 80 hair meshes with **20** per-cut `2048×2048` dye-compatible ink-line atlases (`Generated/AnimePeople/Textures/Hair/{f01..m10}.png`, bound per-atlas via `AnimePeopleCatalogue.TryGetHairAtlas`), 40 sculpted soft-fabric bag meshes sharing `2048×2048` `AnimeBagAtlas.png`, **112** body+outfit meshes + `2048×2048` linear PNG atlases, and 12 lazy-loaded `Resources/AnimePeople/Staff/<city>.asset` packs (`168` `2048×2048` PNGs, deduplicated to `98` meshes).
  - **Unity graphics-tier texture scaling (`301 / 301` `2048×2048` PNGs):** Every character PNG (`112` outfits + `168` staff + `20` per-cut hair atlases + `1` `AnimeBagAtlas.png`) imports with `maxTextureSize = 2048`, `enableMipMap = 1`, `mipmapLimitGroupName = AnimePeople`, `ignoreMipmapLimit = 0`, `sRGBTexture = false`, and `alphaIsTransparency = false` (preserving the `alpha = 0.5` hair mask for `Resources/StationAnimePerson.shader`). `ProjectSettings/QualitySettings.asset` registers `AnimePeople`, and `StationGraphicsSettings.ApplyAnimeTextureMipmapLimit` drives exact tier resolution via `OverrideGlobalLimit`: **High = `2048×2048` (`0`)**, **Balanced = `1024×1024` (`1`)**, **Low = `512×512` (`2`)**. Runtime mesh LODs (`{balanced,low}-{crowd,hairs,staff}.bytes` + `lod-index.txt`) load via `AnimeLodPackLoader.cs` (`CrowdPools`, `HairsPools`, `StaffPool`).
  - Preserve the order in `AnimePeopleCatalogue.RuntimeBoneNames`. The baker keys only `ClipBoneCount` core joints. The remaining 14 joints per hand retain their skin weights for live finger poses (`AnimeContactRig.cs` handles layered upper-body stair transfer, short-child descending escalator elbow clearance, walking outside-of-bag arm carry, and `ApplySeatedBag` bench placement). Rebuild the rigs, modular meshes and catalogue together after bind-pose or hand topology changes. For pose-only changes, run the [animation contact checks](../metro-unity/references/anime-contacts.md#anime-animation-contacts) directly.
- **Character surface checks at runtime detail**
  - In `PassengerHair.cs`, keep at least three samples per guide span and eight around each lock (twelve on round locks). Preserve root and tip positions, matching seam normals and the stylized highlight ramp. Check both hat fits.
  - Keep the neckline on the continuous torso panel. Use fabric shading for pressed shirt folds and lapels. Leave plain tops and apron shirts free of raised collar panels. Check the rear neck in profile and the apron straps at both shoulders. Keep trouser hip and thigh vertices continuous across the rise, including mirrored UV seams.
  - Bake the three `SeatedDrape` frames before mesh optimization. The waist stays pinned, the back tucks under the seat and the free hem falls past the knee. Sample by thigh pitch after posing, then clear the weight on walk. Test both body sizes and all three long skirts with `LongSkirtsDrapePastTheKneeAndReleaseOnWalk`.
- **Unity → Web export, parity snapshots & 4K studio capture (`AnimePeopleWebExporter.cs`, `AnimePeopleCompareSnapshots.cs`, `AnimePeopleStudioCapture.cs`):**
  - Run `npm run sync:anime-people` (add `-- --rebuild-unity` after editing Unity C# procedural builders) to compile/rebuild in Unity, export the right-handed modular binary meshes, 46 clips/body, and 280 PNG atlases to `model/public/anime-people/` (`metro export_anime_people_web`), render 24 `1024 × 1024` 4×-MSAA Unity URP comparison snapshots to `model/public/anime-people/compare/` (`metro export_anime_compare_snapshots`), run `model/test/anime-people.test.mjs`, and build `model/` (view at `/anime-people.html`).
  - For high-resolution on-demand or batch Unity URP stills (up to `4096×4096` 4×-MSAA PNG or 12-angle `orbit360-still`) and MP4 animations (`2160×2160` / `3840×2160`, 30/60 fps, CRF 14, single-angle or `orbit360`) across all models and all 36 actions (including Stairs Up/Down IK, Escalator Up/Down, and all 14 `StationStaffWorkPoser` occupations), use `metro capture_anime_studio --request <json>` or `npm run capture:anime-orbit` / `npm run capture:anime-showcase` / `npm run capture:anime-unity` (`tools/unity-anime-capture.mjs`, caching under `.preview/anime-people-unity/`). Keep `LoadFullResolutionLinearAtlas` (`2048×2048` uncompressed linear PNGs), `RenderSurfacePool` RT reuse, per-frame skin matrix refresh, 2D `64×64` pixel validation, 64 KB chunked `ffmpeg` stdin writes (`-threads 4 -x264-params rc-lookahead=20`), `Resources.UnloadUnusedAssets()` between `orbit360` jobs, and `-force-d3d11` batchmode fallback intact.
- **Verification:** run `AnimePeopleGeneratorTests` and `AnimeContactTests` in EditMode, `metro-editor.ps1 smoke -Demo zoo` in PlayMode, `node --test model/test/anime-people.test.mjs`, and `npm run test:unity` (`passenger-profile.test.mjs`, `asset-meta.test.mjs`, `runtime-layering.test.mjs`).

## Independent 4-tier model prefab build & inventory

Model detail (`Ultra` / `High` / `Balanced` / `Low`, configured under **Project Settings → Station Designer →
Graphics** via `StationGraphicsProjectSettings`; `Ultra` = `ModelDetailTier.Ultra = 3`, `"Ultra"` / `"超高"`,
lossless and **never** auto-selected by `Auto`, which caps at `High` in `StationHardwareProfile`) serves
**independent single-tier prefabs** under
`unity/Assets/StationDesigner/Resources/ModelTiers/{Ultra,High,Balanced,Low}/<PrefabName>.prefab`
referencing mesh-only libraries under `Generated/ModelTierMeshes/{Ultra,High,Balanced,Low}/` and sharing
canonical High URP materials/textures (zero texture duplication). `RuntimeCatalogue` and
`TrainCatalogue` serialize only `resourceName` and unload/reload on tier switches. Low targets
`Low × 2 ≤ High` before rounding; see
[references/conversion-rules.md](references/conversion-rules.md#lod-triangle-budget-policy-and-retention-exceptions).

- **Export & build all 4 tiers (`export-model-tiers.mjs` + `ModelTierPrefabBuilder.cs`):**
  ```powershell
  node tools/unity-assets/export-model-tiers.mjs unity/Build/model-tiers --tiers high,balanced,low
  ./unity/scripts/metro-unity.ps1 build-model-tiers -Manifest unity/Build/model-tiers
  node tools/unity-assets/ensure-meta.mjs
  ```
  `export-model-tiers.mjs` runs all exporter configurations with `METRO_MODEL_DETAIL=high|balanced|low`
  (up to `368/368` canonical GLBs per tier covering all active rigid & train models, including all 9
  `Tree*` variants with embedded `512×512` alpha-cutout leaf PNGs and all 50 `Formation*`
  trains), then overlays any Blender-promoted train (`ultra`/`high`/`balanced`/`low`) and exit LODs registered in
  `unity/asset-recipes/blender-trains-promoted.json` (see [`metro-blender-trains`](../metro-blender-trains/SKILL.md)) and
  `unity/asset-recipes/blender-exits-promoted.json` (see [`metro-blender-exits`](../metro-blender-exits/SKILL.md)) so full tier rebuilds never clobber Blender-authored train or exit models. `build-model-tiers` imports `ultra/` unclamped (preserving lossless Blender train cars in `Generated/ModelTierMeshes/Ultra/` while letting unchanged rigid prefabs share canonical lossless `Generated/Prefabs/`), imports `high/`/`balanced/`/`low/` clamped to canonical (putting reduced procedural High overrides in `Generated/ModelTierMeshes/High/` and `Balanced`/`Low` meshes in `Generated/ModelTierMeshes/{Balanced,Low}/`), writes compact nested tier prefabs
  into `Resources/ModelTiers/{Ultra,High,Balanced,Low}/`, regenerates `RuntimeCatalogue` & `TrainCatalogue`, and writes `.preview/unity/model-lod-inventory.json`
  and `.preview/unity/model-lod-rigid-coverage.csv`.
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

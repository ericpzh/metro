# Anime passenger study

Open **Metro → Passengers → Anime passenger study** in the Unity Editor with the local passenger catalogue installed. Lin opens in Reference pose when the three private source stills are available. Press Play to switch to the animated model. Select Lineup or a passenger, choose a clip, pause Play and scrub Cycle. Turn rotates the models. Portrait follows the selected head. The default preview lives in a disposable scene.

## Base models

Open **Metro → Passengers → Anime base models** for the fitting lineup. This mode requires the local catalogue and works without the private source stills. Choose a single passenger to inspect a portrait or enable **Fixtures**. The four characters wear a simple T-shirt, shorts, socks and sneakers. Each has an articulated hand rig and a small nose with no eyes, mouth or ears.

| Model | Standing height | Hair | Shirt |
| --- | ---: | --- | --- |
| Lin · woman | 1.644 m | Long layers | Teal |
| Jun · man | 1.776 m | Side part | Blue |
| Haru · boy | 1.294 m | Tousled crop | Amber |
| Yui · girl | 1.246 m | Bob with fringe | Coral |

`PassengerBases.cs` maps the same canonical coordinates to mesh vertices and bone anchors using knee, hip, shoulder, chin and crown heights. Arm reach, head size and shoulder breadth vary separately. Author additional pieces against these landmarks. The opaque fitting layers replace covered surfaces. Only the separate Lin wardrobe study has garment selectors. Seated poses use the measured leg segments so children's feet can hang above the floor.

**In station** follows one visible passenger, including children. The passenger's catalogue sex and age select the mesh independently of the studio dropdown. The child meshes already include their own proportions, so the replacement cancels the parent’s uniform age factors while preserving individual variation. The default atlas and GLBs use black hair. In the station preview, `RareHair` picks one stable gold-haired ID per block of twenty by hashing the block number. The share in a visible group can vary. A renderer property switches only the hair pixels identified by atlas alpha. Render the material as opaque.

To regenerate the local review, create an empty `unity/Library/AnimePassengers/ExportBases` marker, run `./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePassengerTests.BaseModels` and remove the marker afterwards. Check that the test passed and `bases.bin` is fresh. Run `node tools/unity-assets/export-anime-study.mjs --bases --movies` to render the walk loop, validate and reload the four GLBs in `.preview/unity/anime-passengers/bases/`. The Unity captures in `unity/Library/AnimePassengers` include `bases-front.png`, `bases-side.png`, `bases-back.png`, `bases-seat0.png` through `bases-seat3.png` and a 56-frame `bases-cycle%02d.png` sequence for playback at 50 fps. Keep the sampled motion and review files local.

### Complete animation review

The local review at `.preview/unity/anime-passengers/animation-review/index.html` switches between all four subjects and a single model while preserving playback time. `All.mp4` contains the complete lineup. The other four MP4s have the same chapter order. Each matching folder holds one looping MP4 per clip. All 49 names come from the Unity catalogue, including all default, left and right variants. The review preserves full catalogue timing to the nearest frame at 24 fps. Gate taps in the live station use a shorter action clock. The comparative camera leaves fixtures out to keep the hands and legs visible.

1. With the local catalogue installed, create the empty marker `unity/Library/AnimePassengers/RecordCatalogue`. Use `RecordPilot` instead for a short camera and encoder check. FFmpeg and FFprobe must be on PATH. The default encoder uses NVIDIA NVENC. Set `METRO_REVIEW_ENCODER` before opening Unity and in the export shell to override it, for example `-c:v libx264 -preset veryfast -crf 15`.
2. Run `./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePassengerTests.BaseModels -TimeoutSeconds 2400`. Remove the marker after the run. `AnimePassengerRecording.cs` streams the four poses in parallel columns from one Unity camera. Check for a fresh `catalogue.mp4` and 49 rows in `catalogue.tsv` in the marker folder.
3. Run `node tools/unity-assets/review-anime-animations.mjs`. For the short check use `--pilot`. The script adds labels and chapters, splits at frame boundaries and verifies the frame count of every output with FFprobe. Review files stay local.

### Joint and fabric contact

`TurnaroundPassenger.Knee` blends the kneecap toward half the thigh-to-shin rotation. Two additional joints gather the inside of the knee as it bends. The seated hand target follows the hip-to-knee segment. The lap joints compress the upper surface of shorts and trousers. The dress uses separate pleat and hem offsets to settle onto the thighs under each palm. These are pose-driven deformations. They do not provide general collision handling for new garments.

`AnimePassengerActivities.Reach` guides the elbow toward the rail tangent and limits hand flexion against the solved forearm. Check both directions of travel. The version 4 local recording adds named translation tracks for the knee folds, lap, pleats and hems to preserve these motions in GLB exports. Older recordings remain readable.

## Station actions

Choose **Lin · wardrobe** and enable **Fixtures** to inspect Sit, Card, QR and Escalator clips with the High steel bench, classic fare gate and narrow escalator prefabs. The preview centres the camera on the passenger. The gate moves past Lin at the medium walking speed. The escalator uses a fixed mid-flight section. Its four consecutive six-sample bands cover up and down travel in one and two columns. Use the first and third bands for the narrow prefab.

In a local station with passengers running in Unity Play Mode, enable **In station** in the same window. Set **Sim ID** to a visible passenger, or leave −1 to track one visible adult automatically. The studio clip selector still controls the separate preview. The station uses the passenger's own simulation state. Disable **In station** or close the window to restore the passenger. The temporary renderer is Editor-only. The simulation, saved scenes, catalogue and builds keep their existing passengers.

`AnimePassengerStation.cs` listens to the interpolated frame after `PassengerCrowdView.Render`. It uses the selected passenger's transform, scale, resolved clip, hand and sample time. A 0.18 s pose blend uses presentation time, with a reset on seeks and identity changes. `AnimePassengerActivities.cs` adapts the source motion to Lin's joint lengths. The inventory follows `StationServiceRuntime`, `SessionPassengerFeed.Map` and `PassengerAppearance`.

| Activity | How the study plays it |
| --- | --- |
| Walk | Idle or WalkSlow, Walk, WalkFast by weight and identity. Stairs, walkways, train thresholds and alighting use the published gait or stand state. |
| Wait, Queue | Loop with weight shifts. WalkWait remains available in the catalogue. |
| Sit, Toilet | Use source thigh flexion to lower the pelvis, fold the skirt, rest hands on the lap and stand at release. The simulation loops the middle during long stops. |
| Shop, Ticket, Vending, Lift, Wash, Door | Drive the chosen arm or both hands from the source reach envelope. Door is a catalogue gesture. Train boarding uses the state's chosen clip. |
| QR, Card | Layer the chosen hand over walking. Admission can end after 0.65 m. The two-second station take concentrates the gesture in its first 0.4 s. Lineup and GLB export retain the eight-second catalogue clock. |
| Escalator, EscalatorLeft | Preserve accessory and hand selection plus the rail timeline, including entry and release. Use approximate wrist targets for the selected slope and column. |

The catalogue contains Idle, three gait profiles and 15 action families with default, right and left variants. Some combinations are only available for manual inspection. The study uses nominal fixture dimensions and bounded arm reach. Check hand clearance, soles, hair, the seated hem and body width visually. Contact with arbitrary fixtures, extreme scales and accessories can differ. The local model does not reproduce the source passenger's carried items or station cutaway shader.

Run `./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePassengerTests` and `./unity/scripts/metro-editor.ps1 test -Mode PlayMode -TestFilter AnimePassengerPlayTests`. The checks use deterministic passenger frames and real catalogue actors. `StationActions` samples 24 phases of 49 clips across nine outfits and saves `action-*.png` under `unity/Library/AnimePassengers`. For a contact reel create an empty `StationMotion` marker in that folder before running StationActions, remove it afterwards and encode the resulting sequence with FFmpeg at 24 fps, `station%03d.png`, 336 frames. The reel shortens the seated hold.

## Art direction

The four passengers have featureless faces apart from Lin’s subtle nose relief. Lin is the focus of this iteration. Restrained line work, painted bands of light on the hair and layered cloth give a graphic appearance while preserving a continuous turn in the Editor. The preview uses Unity skinning and custom motion curves. It needs no Cubism runtime.

The three supplied screenshots are local inputs under `.preview/unity/anime-passengers/source/`. They are `front.png` (328 × 777), `back.png` (455 × 803) and `side.png` (307 × 828). The front is the neutral standing view. The other two come from the earlier turnaround. Keep this material local. With all three present, `TurnaroundPassenger.cs` builds a skinned passenger from cross sections authored in front-view pixels and packs a 4096² colour atlas. The three views supply palette samples. Hair, garments, skin, trims and boot laces use independent parametric artwork. Lin has no eyes, mouth or ears. Side seams, hidden surfaces and cloth motion are estimates. Without those inputs, the study uses the earlier procedural design.

`fitted.png` is the native 328 × 777 Unity capture with the bind pose and zero yaw. Compare it to the front still for alignment. The background belongs to the preview scene and the source face is deliberately excluded.

Approximate design targets measured down from the crown are 19–22% of standing height at the shoulder, 35% at the waistcoat hem, 45–49% at the wrist, 58–60% at the skirt lining and 66–69% at the knee. The mesh and joints share the same coordinate system. Compare the bind pose for proportions since a lifted arm, tilted head or bent knee changes the projected distances.

| Model | Silhouette | Costume |
| --- | --- | --- |
| Lin | Young woman, long swept hair | Jade dress, fitted vest, gathered sleeves, striped hem and lace-up boots |
| Jun | Tall adult man, broad shoulders | Blue jacket, hood, crossbody pouch and sneakers |
| Haru | Boy with proportionally larger head | Cap, yellow jacket, shorts and backpack |
| Mei | Short older woman, fuller build | Black bun, embroidered stand collar and wide trousers |

The other three meshes and their skeletons are authored in `AnimePassengerMesh.cs`. The original dummy is invisible. `AnimePassengerStudy.cs` samples its catalogue clips, converts arm directions from the source A pose, and adapts the leg lengths and ankle rolls to the three walk profiles. Walking is in place. Displacement per cycle is catalogue stride multiplied by stature scale. The source idle is a held pose with a four-second breathing and weight shift cycle added for this preview. Lin's idle also includes an arm lift with finger curl. The fringe, long hair, bow and skirt follow the movement with different phase offsets.

## Texture and capture detail

Each character has a 4096² atlas with a five-texel gutter around each patch. Specify the UV dimensions in the `Wrap`, `Loft` or `Patch` call separately from the mesh subdivisions. The head uses 2144 × 736 texels, the hair backing 1000 × 716, the waistcoat 1640 × 748 and the outer skirt 2816 × 770. The allocator checks available space and throws on overflow. Recheck the entire wardrobe when adding new pieces.

`PassengerHair.cs` uses tapered curves to shape the cut. Eight 352 × 640 strand swatches share atlas space across the locks. Each uses root-to-tip coordinates and its own highlight position. The forehead and crown use the same fibre palette. Keep the hair mask at half alpha for the station colour override. The fringe and back use the existing animated joints. `TurnaroundWardrobe.cs` paints piping and stitches in cloth coordinates.

For a close review, create empty `ExportBases` and `HairMotion` markers in `unity/Library/AnimePassengers`. Run `./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePassengerTests -TimeoutSeconds 900` and remove both markers after the run. Run `node tools/unity-assets/export-anime-study.mjs --bases --movies --hair` to export the GLBs, four views and a 168-frame turn at 25 fps. Look under `.preview/unity/anime-passengers/hair/` for the close-ups. The camera aligns head pivots to compare hair at equal scale. The full-body walk in the sibling `bases/` folder preserves stature differences.

## Hand and profile study (v3)

Choose **Lin · wardrobe**, select **Walk**, and enable **Hand**. The close-up follows the nearer wrist as you rotate the view through positive or negative angles. Pause and scrub the passing step, forward reach and backswing. Disable **Hand** and enable **Portrait** for the head profile.

`TurnaroundPassenger.Hand` defines the palm arch and neutral digit directions in the shared bind pose. `HandJoints` sets the three pivots per finger and two per thumb. Keep their offsets and the finger lengths in sync with the skin weights. `AnimePassengerMotion.RelaxHands` aligns the resting hand to the forearm, rolls it about its long axis and curls the fingers progressively toward the little finger. Check the walking and raised idle poses when adjusting those curves. `ClearSkirt` probes all four fingertips.

The head loft concentrates vertices around the centreline. A smooth displacement creates a small bridge and tip in the surface. Check `nose.png` and `frontFace.png` for the silhouette and any unwanted features. The tests measure nasal projection, forearm alignment, finger curl and loop closure.

## Wardrobe study

Select **Lin · wardrobe**. Pick the top and bottom independently. **Base** in both slots exposes the fitted training layer. The boots, head and hairstyle stay on. Use **Build** to change the width of the body. Select **Walk** and set **Turn** to 90° to inspect the hand during the passing step. Check the front, rear and three-quarter views too.

- `TurnaroundPassenger.cs` builds the body and one shared skeleton. Cross sections use front-view pixels in the neutral pose. `Fit` applies one shape transform to the surface, anchors and joints, then switches the visible triangles. It hides covered regions to avoid skin breaking through cloth. All nine combinations share the same atlas. The working mesh includes inactive outfit vertices.
- Add new tops or bottoms to the appropriate enum, give each a `Part`, generate its geometry in `TurnaroundWardrobe.cs` and select its coverage in `Fit`. Use `Waist` for fitted waistbands and torso layers, the arm chain for sleeves and the leg chain for trousers. Add new motion joints before the geometry pass. Garments must be authored to these landmarks. The other three passengers still use their existing procedural outfits.
- `AnimePassengerMotion.cs` builds the three 1.12 s walk cycles with toe roll, measured sole support for Lin, two-bone leg IK, weight transfer and opposite arm swing. The skirt uses twelve pairs of joints with a pinned waistband. Seven hair locks each have a root and tip. Damped springs are driven by head and hip acceleration and thigh position. Cache 64 samples after five passes through a cycle. Refit invalidates this cache. Analytic thigh and hand clearance approximate contact. Other poses use separate curves.
- `AnimePassengerTests.FittedWardrobeAndGait` requires the three local views. It checks garment switches, bind transforms, build changes, loop continuity, floor contact and flat-stance slide. Review `step0.png` through `step7.png` for visual clipping. These tests do not qualify arbitrary clothing or prove collision-free motion in all clips.

### Rebuild the wardrobe review

With the local catalogue and dependencies installed, run from the repository root. Use one recording marker at a time.

```powershell
New-Item -ItemType Directory -Force unity/Library/AnimePassengers | Out-Null
New-Item -ItemType File unity/Library/AnimePassengers/Wardrobe
try {
    ./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePassengerTests
    if ($LASTEXITCODE -eq 0) { node tools/unity-assets/export-anime-study.mjs --movies }
} finally {
    Remove-Item -LiteralPath unity/Library/AnimePassengers/Wardrobe
}
```

The Wardrobe marker records eight synchronized 56-frame sequences. FFmpeg generates the full-speed walk and clothing comparison at 50 fps and a half-speed hand study at 25 fps. The v3 binary includes four weights and named index buffers. The exporter compacts each visible outfit into a separate skinned GLB and writes to `.preview/unity/anime-passengers/v3/`. All three Lin GLBs share the dress take, including its slightly wider arm path. The live Editor and the comparison movie narrow the arm path with trousers and the base layer. Use the GLBs for individual inspection. In a crowd, share the atlas and sampled animation across compatible rigs and reduce these review meshes before deployment.

## Local review

Run from the repository root with Unity open.

```powershell
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePassengerTests
```

This checks the skins, samples all 49 clips on the four rigs, checks the proportions, hair sway, wrist gesture, ticket reach, walk loop and foot contact, and renders stills under `unity/Library/AnimePassengers`. The tests skip without the internal catalogue.

For GLBs and the 25 fps frame sequence, install the existing dependencies in `model` and `tools/unity-assets`. After the first test has created the folder, run the following.

```powershell
New-Item -ItemType File unity/Library/AnimePassengers/Record
try {
    ./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePassengerTests
    if ($LASTEXITCODE -eq 0) { node tools/unity-assets/export-anime-study.mjs }
} finally {
    Remove-Item -LiteralPath unity/Library/AnimePassengers/Record
}
```

The `linMotion` frames show Lin's idle and a walking turn. The `motion` frames show the full cast. The exporter validates and reloads each current GLB under `.preview/unity/anime-passengers/v2`. The files contain bones and 49 sampled clips. The fitted model includes an embedded texture. The procedural models use unlit vertex colours. Outlines, highlights and contact shadows require the Unity preview shader. The motion source is the local `HumanBody_Alt.fbx` passenger catalogue. Keep these exports and captures **internal review only**. The existing distribution restriction still applies.

Garment weights approximate fabric motion and can overlap during large bends. Production work would require cleared motion data, broader station contact tests and reduced meshes for crowd rendering.

## Restoring the fitted experiment

The hand study is preserved in `Documents/MetroExperiments/AnimePassengers-v3.zip`. The previous wardrobe remains in `AnimePassengers-v2.zip`. Its entries use paths relative to the repo root. Extract it into an empty folder to inspect the source, `unity/Library/AnimePassengers/study.bin`, review media and test result. To restore only the art inputs in a clean checkout, copy its `.preview/unity/anime-passengers/source/` directory to the corresponding path. The private motion catalogue remains a separate prerequisite for Editor playback.

The local snapshot is stored under `Documents/MetroExperiments/AnimePassengers-v1.zip` in the original user's home directory. It includes the supplied PNGs, fitted views, comparison, movies, four animated GLBs and the intermediate version 2 `study.bin`. Keep this archive private. Git contains the generators and input hashes. To restore the original inputs from the snapshot in a clean checkout, run from the repo root.

```powershell
$review = '.preview/unity/anime-passengers'
Expand-Archive "$HOME/Documents/MetroExperiments/AnimePassengers-v1.zip" -DestinationPath $review
Get-Content tools/unity-assets/anime-turnaround.sha256 | ForEach-Object {
    $hash, $file = $_ -split '  '
    if ((Get-FileHash "$review/source/$file" -ErrorAction Stop).Hash -ne $hash) { throw "Unexpected $file" }
}
npm ci --prefix model
npm ci --prefix tools/unity-assets
```

To repeat just the GLB export without Unity, copy the archived `study.bin` into an empty `unity/Library/AnimePassengers/` and run the Node exporter above. For a fresh mesh, build the local catalogue using the [passenger profile instructions](../../.agents/skills/metro-unity-assets/SKILL.md#passenger-library--three-passenger-profiles) and run the recording steps. Verify all EditMode cases passed and the binary was freshly written. A skipped test can leave an older binary in place.

The archived v1 run produced 35,699 Lin vertices, an embedded atlas and 49 clips per character. In the neutral front view the hands, hem and hair contour differ from the reference. Check the side seams and skirt at full stride before evaluating new weights. For review movies use FFmpeg at 25 fps on the numbered PNGs.

```powershell
ffmpeg -framerate 25 -i unity/Library/AnimePassengers/linMotion%03d.png -frames:v 318 -c:v libx264 -pix_fmt yuv420p -crf 15 Lin-turnaround.mp4
ffmpeg -framerate 25 -i unity/Library/AnimePassengers/motion%03d.png -frames:v 343 -c:v libx264 -pix_fmt yuv420p -crf 16 AnimePassengers.mp4
```

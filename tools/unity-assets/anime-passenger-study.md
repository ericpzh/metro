# Anime passenger study

Open **Metro → Passengers → Anime passenger study** in the Unity Editor with the local passenger catalogue installed. Lin opens in Reference pose when the three private source stills are available. Press Play to switch to the animated model. Select Lineup or a passenger, choose a clip, pause Play and scrub Cycle. Turn rotates the models. Portrait follows the selected head. All objects live in a disposable preview scene. This study leaves station scenes, passenger selection, saves and player builds unchanged.

## Art direction

The four passengers have blank faces. Lin is the focus of this iteration. Restrained line work, painted bands of light on the hair and layered cloth give a graphic appearance while preserving a continuous turn in the Editor. The preview uses Unity skinning and custom motion curves. It needs no Cubism runtime.

The three supplied screenshots are local inputs under `.preview/unity/anime-passengers/source/`. They are `front.png` (328 × 777), `back.png` (455 × 803) and `side.png` (307 × 828). The front is the neutral standing view. The other two come from the earlier turnaround. Keep this material local. With all three present, `TurnaroundPassenger.cs` builds a skinned passenger from cross sections authored in front-view pixels and packs a 2048² colour atlas using the views. It leaves the face blank. Side seams, hidden surfaces and cloth motion are estimates. Without those inputs, the study uses the earlier procedural design.

`fitted.png` is the native 328 × 777 Unity capture with the bind pose and zero yaw. Compare it to the front still for alignment. The background belongs to the preview scene and the source face is deliberately excluded.

Approximate design targets measured down from the crown are 19–22% of standing height at the shoulder, 35% at the waistcoat hem, 45–49% at the wrist, 58–60% at the skirt lining and 66–69% at the knee. The mesh and joints share the same coordinate system. Compare the bind pose for proportions since a lifted arm, tilted head or bent knee changes the projected distances.

| Model | Silhouette | Costume |
| --- | --- | --- |
| Lin | Young woman, long swept hair | Jade dress, fitted vest, gathered sleeves, striped hem and lace-up boots |
| Jun | Tall adult man, broad shoulders | Blue jacket, hood, crossbody pouch and sneakers |
| Haru | Boy with proportionally larger head | Cap, yellow jacket, shorts and backpack |
| Mei | Short older woman, fuller build | Silver bun, embroidered stand collar and wide trousers |

The other three meshes and their skeletons are authored in `AnimePassengerMesh.cs`. The original dummy is invisible. `AnimePassengerStudy.cs` samples its catalogue clips, converts arm directions from the source A pose, and adapts the leg lengths and ankle rolls to the three walk profiles. Walking is in place. Displacement per cycle is catalogue stride multiplied by stature scale. The source idle is a held pose with a four-second breathing and weight shift cycle added for this preview. Lin's idle also includes an arm lift with finger curl. The fringe, long hair, bow and skirt follow the movement with different phase offsets.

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

The `linMotion` frames show Lin's idle and a walking turn. The `motion` frames show the full cast. The exporter validates and reloads each GLB under `.preview/unity/anime-passengers`. The files contain bones and 49 sampled clips. The fitted model includes an embedded texture. The procedural models use unlit vertex colours. Outlines, highlights and contact shadows require the Unity preview shader. The motion source is the local `HumanBody_Alt.fbx` passenger catalogue. Keep these exports and captures **internal review only**. The existing distribution restriction still applies.

This is a character and motion study. The poses have no seat, ticket machine or handrail targets in the preview scene. Garment weights approximate fabric motion and can overlap during large bends. Production work would require cleared motion data, station contact tests and reduced meshes for crowd rendering.
## Restoring the fitted experiment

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

To repeat just the GLB export without Unity, copy the archived `study.bin` into an empty `unity/Library/AnimePassengers/` and run the Node exporter above. For a fresh mesh, build the local catalogue using the [passenger profile instructions](../../.agents/skills/metro-unity-assets/SKILL.md#passenger-library--three-passenger-profiles) and run the recording steps. Verify both EditMode cases passed and the binary was freshly written. A skipped test can leave an older binary in place.

The fitted run produced 35,699 Lin vertices, an embedded atlas and 49 clips per character. In the neutral front view the hands, hem and hair contour differ from the reference. Check the side seams and skirt at full stride before evaluating new weights. For review movies use FFmpeg at 25 fps on the numbered PNGs.

```powershell
ffmpeg -framerate 25 -i unity/Library/AnimePassengers/linMotion%03d.png -frames:v 318 -c:v libx264 -pix_fmt yuv420p -crf 15 Lin-turnaround.mp4
ffmpeg -framerate 25 -i unity/Library/AnimePassengers/motion%03d.png -frames:v 343 -c:v libx264 -pix_fmt yuv420p -crf 16 AnimePassengers.mp4
```

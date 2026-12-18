# Concept 01 · Faceless commuter experiment (v3)

This Unity Editor study explores a single 1.64 m passenger with a bob, open trench, white tee, loose jeans, sneakers and a canvas tote. [Concept art](concept-01.png) sets the visual target. [The recorded Unity walk](walk-v3.mp4) shows the actual model from the front and side, one cycle at 25 fps.

## Open the saved version

Run the following from the repository root. This extracts the [rigged mesh snapshot](trench-v3.bin.gz) offline. Both extraction and regeneration replace the local preview mesh. Save any local variations first.

```powershell
python -c "from pathlib import Path; import gzip; out=Path('.preview/people/makehuman/trench.bin'); out.parent.mkdir(parents=True,exist_ok=True); out.write_bytes(gzip.decompress(Path('tools/commuter-study/trench-v3.bin.gz').read_bytes()))"
```

Open unity/ in the Unity Editor with the local passenger catalogue installed. Use **Metro → Passengers → Build Catalogue** if the local source library is available and the catalogue is missing. The internal catalogue supplies the animation driver and stays out of the snapshot. Open **Metro → Passengers → Commuter study** and use Play, Cycle and Turn. Close and reopen the window after rebaking.

## Regenerate from source

1. Use Python 3 with NumPy. The verified environment used Python 3.13.5 and NumPy 2.5.3.
2. Run `python tools/commuter-study/bake.py`. On a cache miss it downloads the base OBJ, Asian female young target, default skeleton and [CC0 asset license](MakeHuman-CC0.md) from [MakeHuman revision a8bc2d5](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482). Inputs and output live in .preview/people/makehuman/. For a clean comparison, copy bake.py into an empty workspace under tools/commuter-study/ and run that copy.
3. Compare `Get-FileHash .preview/people/makehuman/trench.bin` against the v3 SHA-256 below. The clean bake and the archived mesh matched byte for byte in the verified environment.

```text
E5E19452151B5CF573DC8226DDABC443EC5F38D0B23C49138C324FF9B6311594
```

The generator morphs and scales the base to locate joints, adjusts the rest pose, then builds the visible head, hair, grip, clothing and accessories as custom surfaces with explicit skin weights. It omits hidden body geometry. The little-endian binary stores bone names, parents, joint positions, vertices with shading and four joint influences, then material-indexed quads. The matching reader in unity/Assets/StationDesigner/Editor/CommuterStudy.cs creates the skinned mesh in an isolated preview scene. TrenchStudy.shader and ContactStudy.shader provide the studio appearance.

Walk samples the catalogue arm tracks and timing, with a two-bone leg solve, heel and toe pivots, weight transfer and counter-rotation. V3 fits the lapels and pocket welts to the coat, rounds the elbow and weights the strap to the bag rim, grip and shoulder. The upright tote swings with a small delay. This is an approximation of gravity. There is no cloth solver or collision system. Other clips use exploratory rotation transfer without seat or prop alignment.

## Verify and record

Run `./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter CommuterStudyTests` against the open Editor. Confirm one test passed. A skipped test means the local inputs are missing. The bake checks strap anchors. The test checks ankle displacement and stance height, and writes stills to unity/Library. Inspect the carrying elbow, strap, lapels, pocket and hem over a full cycle.

To reproduce the review clip with FFmpeg on PATH, run from the repository root.

```powershell
New-Item -ItemType File -Path unity/Library/RecordTrench -ErrorAction Stop | Out-Null
try {
    ./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter CommuterStudyTests
    if ($LASTEXITCODE -ne 0) { throw "Unity test failed" }
} finally {
    Remove-Item -LiteralPath unity/Library/RecordTrench
}
ffmpeg -framerate 25 -i 'unity/Library/TrenchWalk/0-%02d.png' -framerate 25 -i 'unity/Library/TrenchWalk/1-%02d.png' -filter_complex hstack -frames:v 28 -c:v libx264 -pix_fmt yuv420p -crf 16 -movflags +faststart .preview/people/walk-review.mp4
```

Keep this experiment separate from runtime crowd assets. The v3 mesh has 107,594 vertices and 99,216 quads, no LODs and no production animation validation. Preserve the reference, snapshot and matching generation process together when recording a new version.

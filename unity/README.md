# Station Designer Unity desktop runtime

The project is pinned by `ProjectSettings/ProjectVersion.txt` to Unity
6000.6.12f1 (ab2f669eaf9f) with Node 24.15.0.
`Packages/manifest.json` and `packages-lock.json` record the package pins.
`METRO_UNITY_EDITOR` can point at the matching Editor executable. The wrapper
otherwise looks in the standard Windows Unity Hub installation directory.

## Live Editor test workflow

The Unity CLI and the project's `com.unity.pipeline@1.0.0` package drive the
already-open Editor for day-to-day C# and scene work. The CLI is `1.0.0-beta.17`
on this workstation; the Editor stays pinned to `6000.6.12f1`. Every command
passes `--project-path` so another open project cannot receive Station Designer's
actions.

```powershell
./unity/scripts/metro-editor.ps1 status
./unity/scripts/metro-editor.ps1 compile
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter StationClockTests
./unity/scripts/metro-editor.ps1 test -Mode PlayMode -TestFilter StationExplodedViewPlayTests
./unity/scripts/metro-editor.ps1 smoke -Demo zoo
./unity/scripts/metro-editor.ps1 verify -TestFilter StationClockTests -Demo zoo
```

`smoke` loads the Zoo demo through `StationGameHost` and its command router,
proves Play Mode frames advance, steps fixed simulation ticks, applies the
evidence cutaway, captures the Game view and restores the camera and time scale.
It repeats in the same Play Mode session and requires both runs to produce the
same state fingerprint. `compile` and `test` stop Play Mode first; `smoke` leaves
it running. Evidence lands under `.preview/unity/editor/<run-id>/`.

## Windows `.exe` builds & isolated batch tasks

For portable Windows standalone builds (safe while the live Editor is open on `unity/`):

```powershell
npm run build:unity:windows      # isolated Win64 build + portable .preview/unity/StationDesigner.exe
npm run build:unity:msix         # isolated public Win64 build + Microsoft Store .msix
npm run build:unity:steam        # isolated public Win64 build + unpacked steam/depot/
```

For direct `metro-unity.ps1` tasks, close the Editor for the selected
project or make a separate copy of `Assets`, `Packages` and `ProjectSettings`;
a second Unity process cannot open the same project. Output must be a fresh
folder under `.preview/unity`.

```powershell
./unity/scripts/metro-unity.ps1 doctor -ProjectPath <project-copy>
./unity/scripts/metro-unity.ps1 bootstrap -ProjectPath <project-copy> -OutputDirectory .preview/unity/my-run
./unity/scripts/metro-unity.ps1 test -Mode EditMode -ProjectPath <project-copy> -OutputDirectory .preview/unity/my-run
./unity/scripts/metro-unity.ps1 test -Mode PlayMode -ProjectPath <project-copy> -OutputDirectory .preview/unity/my-run
./unity/scripts/metro-unity.ps1 build-windows -Configuration Release -ProjectPath <project-copy> -OutputDirectory .preview/unity/my-run
```

`StationGameLocal` is the project's single scene; it is the default for
`bootstrap` and `build-windows`. `-Help` lists flags. `doctor` does not prove
licensing; the Editor invocations do. The test task requires a nonzero test
count and passing XML.

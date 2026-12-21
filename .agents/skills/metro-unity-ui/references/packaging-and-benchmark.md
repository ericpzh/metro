# Windows Packaging, In-App Benchmark & Contract Tests

Reference for `tools/unity-desktop/` (Windows build/packaging scripts), `tools/unity-windows-bundle/`,
in-app desktop benchmark UI, and `unity/tests/*.test.mjs`.

## Tooling map (`tools/unity-desktop/` & `tools/unity-windows-bundle/`)

| Path | Responsibility |
| --- | --- |
| `tools/unity-desktop/build-windows.mjs` | Isolated `StandaloneWindows64` builder (`--configuration Release\|Development`, `--out <dir>`, `--no-passengers`, `--no-bundle`, `--msix`, `--steam`). |
| `tools/unity-desktop/pack-windows-exe.mjs` | Portable single-file `.exe` packager (`.preview/unity/StationDesigner.exe`). |
| `tools/unity-desktop/pack-windows-msix.mjs` / `msix-identity.example.json` | Microsoft Store `.msix` packager (`.preview/unity/StationDesigner-<version>-x64.msix`). |
| `tools/unity-desktop/pack-windows-steam.mjs` / `deploy-steam.mjs` | Unpacked Steam depot (`steam/depot/`) + SteamPipe VDF packager and SteamCMD uploader (see [metro-unity-steam](../../metro-unity-steam/SKILL.md)). |
| `tools/unity-windows-bundle/` | Self-contained `net10.0-windows` single-file launcher (`StationDesignerLauncher.csproj`, `Program.cs`, `StationDesigner.ico`) that verifies/extracts the appended `METRO_BUNDLE_V1` zip payload and launches `MetroStation.exe`. |

## Portable single-file Windows `.exe` (`npm run build:unity:windows`)

1. `build-windows.mjs` builds `MetroEditorWebView.exe` and `game/dist-unity-ui/`, syncs
   `unity/` into `.preview/unity/win-workspace/project`, patches
   `productName: Station Designer` and resizable `1600 × 900` windowed mode
   (`fullscreenMode: 3`) inside the isolated copy, pre-normalizes
   `UnityConnectSettings.asset`, prepares `StationGameLocalWeb.unity` unless
   `--no-passengers` is passed, and runs `metro-unity.ps1 build-windows`
   (`Metro.Editor.BuildWindows.Run` with LZ4HC compression, deferred train staging, and
   `StationEditorReactOverlay`'s `StreamingAssets/MetroUi/` postprocessor).
2. `pack-windows-exe.mjs` publishes a self-contained `win-x64` `MetroEditorWebView.exe` and
   the trimmed single-file `StationDesignerLauncher.csproj` stub, zips the staged player tree
   (excluding `*_BackUpThisFolder_ButDontShipItWithYourGame`), concatenates
   `[launcher stub] + [payload.zip] + [56-byte METRO_BUNDLE_V1 footer]` into
   `.preview/unity/StationDesigner.exe`, applies `icacls /setintegritylevel Medium`, and
   verifies the bundle via `--bundle-verify` (falling back to
   `dotnet StationDesigner.dll --bundle-verify --bundle-file` on non-interactive `0xC0000142`
   shells).
3. At runtime, `StationDesigner.exe` extracts once (serialized by named mutex
   `Local\MetroStationDesignerExtract_<bundleId>`) into the first writable cache root
   (`METRO_BUNDLE_CACHE_DIR` → `%TEMP%\StationDesigner\runtime` →
   `%LOCALAPPDATA%\StationDesigner\runtime` → `<exeDir>\.station-designer-runtime`), checks
   for Microsoft Edge WebView2 Evergreen Runtime, and launches `MetroStation.exe` (defaulting
   to `-screen-fullscreen 0 -screen-width 1600 -screen-height 900`). Supported CLI flags:
   `-benchmark`, `--en` / `-en` / `-lang en`, `-metroRoute <path>`, `--bundle-verify`,
   `--bundle-extract-only`.

## Microsoft Store MSIX (`npm run build:unity:msix`)

1. `npm run build:unity:msix` invokes `build-windows.mjs --msix`, which enforces `--no-passengers`
   (stripping `Generated/Passengers/` and `StationGameLocalWeb.unity` from the isolated
   `.preview/unity/win-workspace/project` copy so only the public `StationGameLocal.unity` scene
   is built) and skips the portable SFX wrapper (`--no-bundle`).
2. `pack-windows-msix.mjs` resolves `makeappx.exe`, `makepri.exe`, and `signtool.exe` from the
   Windows SDK (`C:\Program Files (x86)\Windows Kits\10\bin`) or auto-restores
   `Microsoft.Windows.SDK.BuildTools` into the NuGet cache via `dotnet restore` (no admin needed),
   publishes self-contained `win-x64` `MetroEditorWebView.exe`, strips `.pdb`/`.xml`, and gates
   the staged tree with `node unity/tests/passenger-profile.test.mjs --pack <stageDir>`.
3. Partner Center identity (`name`, `publisher`, `publisherDisplayName`, `version`) is kept out
   of Git in `.preview/unity/msix-identity.local.json` (template:
   `tools/unity-desktop/msix-identity.example.json`; overridable via `--identity`, `--version`, or
   `METRO_MSIX_*` env vars).
4. Tile PNGs (`StoreLogo`, `Square44x44Logo` plated & unplated `targetsize-16..256`,
   `Square150x150Logo`, `Wide310x150Logo`, `Square310x310Logo` across scales `100`/`200`/`400`)
   are resampled from `design/icon/station-designer-blue-bold.png`, indexed into a single unified
   `resources.pri` (`<packaging>` auto-split removed so no stray `resources.scale-*.pri` files
   enter the single `.msix`), paired with an `x64` `Windows.FullTrustApplication` (`runFullTrust`)
   `AppxManifest.xml`, and packed into unsigned `.preview/unity/StationDesigner-<version>-x64.msix`
   (and `.preview/unity/StationDesigner.msix`) for Microsoft Store upload (the Store re-signs it
   automatically). Pass `--dev-sign` to also produce a locally self-signed `.dev-signed.msix` +
   `.preview/unity/win-workspace/msix-dev-cert/dev-sign.cer` for local sideload testing.

## Steam Unpacked Windows Depot (`npm run build:unity:steam`)

See [metro-unity-steam](../../metro-unity-steam/SKILL.md) for the complete Steamworks SDK 1.65
and SteamPipe workflow (`build-windows.mjs --steam`, `pack-windows-steam.mjs`, `deploy-steam.mjs`).

## Interactive Desktop Benchmark (`UnityBenchmarkRoute.tsx`)

- **Entry points:** Settings menu `<PiSpeedometerBold />` button (`StationHost.openBenchmark`
  in-place on desktop/Editor), Start Screen benchmark action, or Windows CLI
  `StationDesigner.exe -benchmark [--en]`.
- **Locale & tutorial isolation:**
  - `initialLanguageForRoute` (`game/src/app/languageRoute.ts`) returns
    `{ language: routeLanguage, storageKey: null }` on benchmark paths so saved game language
    prefs never override `/benchmark` vs `/benchmark/en`.
  - `Program.cs` hides `#game-loading` immediately on benchmark routes.
  - `UnityBenchmarkRoute.tsx` sets `document.body.dataset.metroBenchmarkActive = 'true'`,
    dispatches `metro:benchmark-mode`, and sends `benchmark.mode { active: true }` so
    `Tutorial.tsx` never opens and desktop autosave pauses.
- **Presets, graphics & measurement:**
  - Selectors: pure-DOM station toggle buttons (`benchmarkChoices benchmarkStations`,
    `data-station="zoo|tanwei|tianhe"`, avoiding native `<select>` popups invisible to offscreen
    WebView2 capture), 3-tier model detail (`low`, `balanced`, `high`), 5 FSR 1.0 upscaling
    presets (`ultra` `1/1.3`, `quality` `1/1.5`, `balanced` `1/1.7`, `performance` `0.5`,
    `native` `1.0`), 5 anti-aliasing modes (`off`/`fxaa`/`smaa`/`msaa2`/`msaa4`), and 4 views
    (`regular` | `explode` | LOD0 close-up `tour` | `night` via `benchmarkCameraTour.ts`).
  - Before opening the station, `UnityBenchmarkRoute.tsx` snapshots saved `PlayerPrefs` via
    `graphics.get`, applies the chosen profile + upscaling + anti-aliasing via `graphics.set`,
    and restores saved `PlayerPrefs` in `finally`.
  - During `preparing` and `running`, all pointer/wheel/key events are capture-blocked
    (`data-metro-benchmark-locked="true"`). The 30 s `16×` run invokes `benchmark.start` /
    `benchmark.stop` (`StationBenchmarkRecorder.cs` collects native `Time.unscaledDeltaTime`,
    ticks, `ProfilerRecorder("Total Used Memory")`, and `SystemInfo` hardware) and renders
    three time-series charts: FPS (scaled ceiling via `fpsCeilingFor`), shared frame generation
    time in ms (`FrameTimeChart` in `game/src/app/benchmark/FrameTimeChart.tsx`), and system
    resource usage.

## Node contract test suite (`unity/tests/*.test.mjs`)

Run with `npm run test:unity` (no Unity Editor required):

- **Bridge, UI shell & input:** `station-bridge.test.mjs`, `start-screen.test.mjs`,
  `camera-cadence.test.mjs`, `pointer-input.test.mjs`, `pointer-measure.test.mjs`,
  `ui-pointer-drag.test.mjs`, `keyboard-navigation.test.mjs`, `tool-adapter.test.mjs`,
  `edit-notices.test.mjs`, `simulation-playback.test.mjs`, `station-statistics-adapter.test.mjs`,
  `exploded-view.test.mjs`, `custom-floors-bridge.test.mjs`, `plan39-shell-parity.test.mjs`,
  `ui-error-boundary.test.mjs`, `unsaved-close.test.mjs`, `viewport-cursor.test.mjs`,
  `desktop-files.test.mjs`, `desktop-ime.test.mjs`, `desktop-tooltip.test.mjs`.
- **Desktop/Editor WebView2 host:** `editor-react-overlay.test.mjs` (verifies
  `StationDesktopUiPresenter`, `StationEditorReactOverlay`, `MetroEditorWebView`
  build/self-test, single-canvas & single-shell invariants).
- **Artwork & audio providers:** `exit-face.test.mjs`, `calligraphy-face.test.mjs`,
  `unity-audio.test.mjs`, `unity-providers-and-verbs.test.mjs`.
- **UI bundle, benchmark, packaging & safety guards:** `unity-preview-pipeline.test.mjs`,
  `unity-benchmark.test.mjs`, `unity-routes-and-loading.test.mjs`, `windows-msix.test.mjs`,
  `windows-steam.test.mjs`, `passenger-profile.test.mjs` (also supports
  `node unity/tests/passenger-profile.test.mjs --pack <stage-dir>`).
- **Runtime/asset structure guards:** `runtime-layering.test.mjs`, `asset-meta.test.mjs`,
  `edge-placement.test.mjs`, `renderer-audit.test.mjs`, `retail-textiles.test.mjs`,
  `runtime-model-inventory.test.mjs`, `runtime-views.test.mjs`.

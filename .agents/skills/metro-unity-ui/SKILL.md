---
name: metro-unity-ui
description: Work on the Unity desktop shared React 19 UI shell (game/src/unity-ui/), Bridge v2 protocol, Windows/Editor WebView2 offscreen host (tools/unity-editor-ui/), Windows .exe/MSIX packaging (tools/unity-desktop/, tools/unity-windows-bundle/), in-app benchmark, and Node contract tests (unity/tests/). Use for stationBridge, MetroEditorWebView, UnityBenchmarkRoute, or Windows player packaging changes.
---

# Unity Desktop UI Shell, Bridge v2 & Windows Packaging (`metro-unity-ui`)

This skill covers the desktop presentation and packaging layer around the Unity 6 URP Windows runtime:
the shared React 19 UI shell in `game/src/unity-ui/`, the Bridge v2 command/reply protocol,
the Windows/Editor WebView2 offscreen host (`MetroEditorWebView.exe`), Windows `.exe`/MSIX packaging,
in-app benchmark UI, and the Node contract suite in `unity/tests/`.

> Only two game builds are maintained in this repository: the Three.js web app (`game/`) and the
> Unity Windows `.exe` desktop player (`unity/`). Unity WebGL builds and the `/game/unity` Worker have
> been removed.

## References and sibling skills

- [Bridge v2, WebView2 Host & UI Shell](references/bridge-v2.md) — `game/src/unity-ui/`
  module map, Bridge v2 envelopes & delta adoption, `StationDesktopUiPresenter`,
  `StationEditorReactOverlay`, `MetroEditorWebView.exe`, out-of-band artwork providers,
  Windows IME, desktop tooltips, exploded view, statistics paging, audio, and `#game-loading` handoff.
- [Windows Packaging, Benchmark & Tests](references/packaging-and-benchmark.md) —
  `tools/unity-desktop/` Windows script map, portable Windows `.exe` bundler
  (`tools/unity-windows-bundle/`), Microsoft Store MSIX packaging, in-app benchmark &
  graphics controls, and `unity/tests/*.test.mjs`.
- Sibling skills:
  - [metro-unity](../metro-unity/SKILL.md) — Unity C# sim/build/persistence/view/app/editor
    runtime, `metro-editor.ps1`, `metro-unity.ps1`, and Unity EditMode/PlayMode tests.
  - [metro-unity-steam](../metro-unity-steam/SKILL.md) — Steam Windows x64 depot, Steamworks
    SDK 1.65 flat C ABI, and SteamCMD uploads.
  - [metro-unity-assets](../metro-unity-assets/SKILL.md) — GLB conversion, finishes,
    passenger profiles, and Mesh LOD asset pipeline.
  - [metro-game](../metro-game/SKILL.md) — shared React 19 UI (`game/src/app/`), store
    slices, audio players, and TypeScript game contracts.
  - [metro-repo](../metro-repo/SKILL.md) — repo layout, root scripts, and the shared
    [performance reference](../metro-repo/references/performance.md).

## Architecture overview

The Unity runtime (`StationGameHost` on GameObject `StationGame`) is the sole authority for
the committed station document, revision, camera, simulation clock, statistics history,
exploded viewer, and edit session. The shared React 19 UI (`game/src/unity-ui/main.tsx`)
mounts over the Unity viewport via the desktop/Editor WebView2 transport speaking the Bridge v2 JSON protocol:

- **JS → C#:** `chrome.webview.postMessage` → TCP `{ kind: "cmd" }` → `StationDesktopUiPresenter` → `StationGameHost.BrowserCommand(json)`
- **C# → JS:** `StationGameHost.ReplyPublished` → TCP `{ kind: "bridge" }` → `PostWebMessageAsString` → `CustomEvent('metro:station-state')`

In desktop and Editor mode (`UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN`),
`MetroEditorWebView.exe` (`tools/unity-editor-ui/`, `net10.0-windows`) runs completely
offscreen on a `1×1` click-through `HWND_BOTTOM` anchor (never `HWND_TOPMOST`). It captures
`CoreWebView2CompositionController` frames via `Windows.Graphics.Capture` into a
double-buffered `MUI2` shared-memory BGRA32 buffer (waiting for `navigationStarted` and at
least one non-transparent pixel before publishing the first frame), which
`StationDesktopUiPresenter` uploads onto an in-canvas `ScreenSpaceOverlay` `RawImage`
(`StationDesktopUiCanvas`, `sortingOrder = 32000`) while forwarding Unity `InputSystem`
pointer/wheel/keyboard events to CDP. Because Chromium renders native `<select>` and `<input type="color">` popups in a
separate top-level OS HWND invisible to offscreen visual capture, interactive selectors and
pickers in overlay/benchmark UI must use pure-DOM controls (e.g., button toggle groups or
`popover="auto"` panels such as `LineColourPicker`, `SignBgPicker`, and `ColourTile` with `beginPointerDrag`) rather than
native `<select>` or `<input type="color">`.

## Commands

Run from the repository root (Node version pinned in `unity/scripts/node-version.txt`):

```powershell
# 1. Node contract, transport, benchmark & packaging tests
npm run test:unity

# 2. Typecheck game/ and build the standalone Unity React UI bundle (game/dist-unity-ui/)
npm --prefix game run typecheck
npm --prefix game run build:unity-ui

# 3. Portable single-file Windows standalone executable (.preview/unity/StationDesigner.exe)
npm run build:unity:windows
# Raw Windows player (no single-file bundle; stages MetroEditorWebView.exe into StreamingAssets/MetroUi/bin/ for video capture)
node tools/unity-desktop/build-windows.mjs --no-bundle --out .preview/unity/video-player

# 4. Microsoft Store MSIX package (.preview/unity/StationDesigner-<version>-x64.msix; public scene, unsigned for Store signing)
npm run build:unity:msix -- [--version 1.0.0.0] [--dev-sign]

# 5. Steam unpacked Windows x64 depot (steam/depot/; public scene + optional SteamPipe VDFs in steam/pipe/)
npm run build:unity:steam -- [--version 0.1.0] [--app-id <id> --depot-id <id>] [--set-live <branch>]
```

## Load-bearing contracts

### 1. Bridge v2, correlation & single-layer invariants

- **Envelope, FIFO load queue & adoption gating:** Every JS → C# command uses
  `{ schemaVersion: 2, id: "c-<n>", sessionId, expectedRevision?, type, payload }`.
  `stationBridge.register` mints a fresh `sessionId` and drains queued startup commands;
  replies from stale sessions are dropped. Station loads (`station.open`, `station.openDemo`,
  `station.new`, `station.resync`) drain strictly FIFO with at most one active load; dependent
  document edits (`edit.*`, `face.*`, `road.*`, `sign.*`) retain their target load ID,
  wait until the shell signals matching `(commandId, sessionId, stationEpoch, revision)`
  adoption via `stationBridge.noteAdopted` (or cancel only that load's dependents on
  `noteAdoptionFailed`/reject), and bind intent + revision guard right before `SendMessage`
  via `beforeSend`/`beforeDispatch`/`onCancel` hooks while preserving caller `expectedRevision`
  verbatim on edits authored against an already loaded document.
- **Commits vs deltas:** `commit` replies carry full v1 `document` JSON on open, new, and
  resync, and a versioned `delta` (`schemaVersion: 1`) on sequential local edits and
  undo/redo carrying verbatim host raw JSON (`changedCellsJson`, `changedModulesJson`,
  `linesJson`) and target indices (`changedCellIndices`, `changedModuleIndices`, omitting
  duplicate parsed record bodies), plus optional `floors` / `levelBase` metadata on
  `edit.floors` (`stationHostCommit().commitFloors` → `StationHostEdits.TryPlanFloors`)
  and `edit.levelBase` structural commits. Any `baseRevision` gap or invalid delta
  triggers an automatic `station.resync`; file export calls
  `stationBridge.readCommittedDocument({ fresh: true })` (`station.save { includeDocument: true }`
  so Unity stamps the live `activeLevel` even when the user switched floors without editing).
- **Correlated `request`, immediate `ack` edit-state folding & side channels:**
  `stationBridge.request<TPayload>` matches non-commit `ack`/`reject` replies by
  `id` (cancelling cleanly on session change or timeout without touching
  `snapshot.revision`) for `stats.history`, `graphics.get`/`graphics.set`,
  `prefs.get`/`prefs.setLanguage`, `benchmark.*`, `station.save`, and `edit.cancel`; `reduce()` folds `payload.edit`
  immediately on `kind === "ack"` so Move/Select/Eyedropper UI adoption does not
  wait for the next 10 Hz `state` heartbeat, and returns `current` unchanged for
  empty revision-unchanged `ack` frames (so continuous `camera.orbit`/`pan`/`zoom`
  fast-path minimal `{ revision }` acks never wake React subscribers).
  `pointerInput.ts` suppresses `pointer.move` during middle-drag orbit and
  unclaimed right-drag pan (cancelling queued hover rAF on middle-down),
  `StationDesktopUiPresenter` caps `UploadLatestSharedFrame()` to once per
  `Time.frameCount` with zero-`JObject` reply streaming, and high-frequency
  `kind: "camera"` poses and `kind: "audio"` cues/ambience bypass the snapshot
  reducer entirely.
- **One React tree, error-boundary canvas retention & one overlay canvas:** `mountUnityUI` tears down any prior `activeShell`
  before mounting, and wraps `UnityShellRoot` in `UiErrorBoundary` (`game/src/app/UiErrorBoundary.tsx`, pinned by `unity/tests/ui-error-boundary.test.mjs`) with `FallbackCanvasHost` so any unexpected React render error keeps the WebView2 hit-test `canvas` mounted in the DOM (preventing pointer/camera input lockup) and offers one-click UI recovery (`edit.cancel` + tool reset to `select`); `StationDesktopUiPresenter` owns the single `StationDesktopUiCanvas`
  (`DestroyOtherCanvases`, `OverlayCanvasCount()`). Because `StationModuleEdits.ToSaveRecord` omits `w`/`d`/`h` when `<= 1`, shared pick/tool adoption (`PickTool.adoptPickedModule`, `ToolSlice`, `RailSlice`) must normalize omitted dimensions and optional `cfg` fields instead of passing `undefined` into `Math.min`/`Math.max` or `sim/i18n.ts`.
- **Walk Mode (`UnityWalkView.tsx` + `walkHostState.ts` + `StationDesktopUiPresenter`):** `UnityApp` mounts `<UnityWalkView canvas={canvas} />` beside `<UnityExplodedView>`, sharing `WalkPegmanOverlay.tsx` and `WalkViewShell.tsx` from `game/src/app/windows/`. `walk.dropStart`/`walk.dropHover`/`walk.dropCommit`/`walk.dropCancel`/`walk.enter`/`walk.exit`/`walk.input`/`walk.look`/`walk.interact`/`walk.liftFloor`/`walk.liftStep`/`walk.liftHover`/`walk.liftConfirm`/`walk.liftCancel`/`walk.cursorLock` synchronize with `state.walk`. While `StationWalkMode.ActiveIsWalking` is true, `StationDesktopUiPresenter.HandleWalkModeNativeInput()` locks `Cursor.lockState` automatically for native zero-latency FPS mouse-look and keyboard (`WASD`+`Shift`, `E`, `1`–`9`, `Space` via `ApplySimCommand("sim.play", { playing })`, `Esc` exit); holding `Alt` or entering elevator floor selection (`walk.IsLiftSelecting`) automatically frees the cursor and forwards pointer events (stripping the Alt modifier bit) to WebView2 UI while repurposing `WASD`/Arrows as floor selector (`Enter`/`E`/click confirms and teleports into the cabin; `Esc` cancels menu), and releasing `Alt` or choosing a floor automatically re-locks camera control with no prompt. `main.tsx` blocks editor tool clicks during `walkPhase !== 'off'` while preserving orbit/zoom/Q/E during `dropping`.

### 2. Outbound publishing, artwork recapture & `#game-loading`

- **Host-bound outbound publishing:** Host-initiated browser-canvas artwork requests
  (`signRequest`, `psdHeaderRequest`, `exitFaceRequest`, `calligraphyRequest`,
  `trainMarkRequest`, `floorMarkRequest`) publish via `StationGameHost.PublishOutbound`
  (`ReplyPublished`). `main.tsx` intercepts all six streams before `stationBridge.receive`
  so PNG chunks never enter the state reducer.
  `exitFaceProvider.ts` (`exitHeader`, `exitPortalLabel`, `guideCityFace`, `guideStationUpper`,
  `guideStationRear`, `guideExitLetter`, `busstopRouteBoard`, `busstopHeaderSign`) and
  `StationExitArtwork.cs` paint live canopy/portal, guidepost, and bus-stop shelter artwork
  across all 12 city styles (including Shenzhen, Beijing, Chengdu, Wuhan, Nanjing, the
  reference-wayfinding cities, and live bus-stop route boards + rooftop station-name headers
  on load, station rename, city switch, and locale change). `calligraphyFaceProvider.ts` awaits
  `loadCalligraphyFont` across all 18 hands (`calligraphy-fonts/2`, including the 12 bundled
  SIL OFL `.ttf` fonts emitted to `dist-unity-ui/assets/*.ttf`, checked in
  `unity-preview-pipeline.test.mjs`), `toolAdapter.ts` forwards `calligraphyAxis`, and
  `build-runtime-views.mjs` maps merged `calligraphy-<style>` palette rows alongside the 12
  promoted `calligraphy-*-<h|v>` supplemental quad views.
- **Authoritative history, unsaved-close prompt, line selection, carried moves, theme sync & WebView2 links/files:**
  `StationGameHost` publishes `canUndo`, `canRedo`, `unsaved` (state-token tracked across
  edits/undo/redo and cleared only on confirmed `station.save { markSaved: true, savedRevision }`,
  not read-only `includeDocument` reads), and monotonic `stationEpoch` (on every
  non-edit station load, `StationGameHost.OnCommitted` calls
  `StationToolSelection.ResetForNewStation()` and clears `Picked`/`PaintPick`/`Notice`,
  `StationViewFeature.OnCommitted` unconditionally resets camera framing, `OpeningLevel`,
  section plane, and all `StationVisibilityState` toggles on `!info.IsEdit`,
  while `main.tsx` `adopt()` detects `stationEpoch` switches or Start Screen re-entry,
  applies `resetToolsForStation` + `resetViewForStation` inside
  `attachViewStateBridge`'s `runSuppressed` (adopting the host's fresh `section` and
  `activeZ` without echoing stale `view.set` commands back to C#), clears transient
  selection/pick/notice/eye-drag state, updates `stationEpoch`, and re-syncs fresh defaults
  via `toolAdapter.reset()`, preserving tools/views on same-epoch resyncs) so `TopBar.tsx` undo/redo buttons stay authoritative and desktop `StationDesktopUiPresenter` intercepts
  `Application.wantsToQuit` (`ShouldBlockQuitForUnsavedChanges`) to show the top-layer
  `CloseConfirmDialog` (`closePrompt` → `app.close.{cancel,quit}`); `lineSelection.ts` activates host-created lines (`reserveAdd`/`bindAdd`/`trackAdd`)
  and reconciles fallback selection on removal/undo/replacement; `carriedMoveAdapter.ts`
  surfaces carried-move targets and localized refusal reasons to `InfoCard.tsx`; `main.tsx`
  syncs `view.set { key: "theme" }` into `StationSkySystem`, `MetroEditorWebView` forwards only allowlisted
  `/stats/report` & `/stats/en/report` popups (`NewWindowRequested`) to the system browser,
  and `MetroEditorWebView` + `desktopFiles.ts` expose `window.__metroDesktopFiles`
  (native WinForms `OpenFileDialog`/`SaveFileDialog` on a dedicated STA thread owned by Unity's
  HWND, with `AllowSetForegroundWindow` and `modalDialog` input gating in
  `StationDesktopUiPresenter`; `MetroEditorWebView` still forwards `"up"` key events while
  `nativeDialogActive != 0`, `StationDesktopUiPresenter.ReleaseHeldInput()` calls
  `StationViewRig.CameraController.ClearHeld()`, and `keyboardNavigation.ts` ignores
  `event.repeat` on `PLANAR_KEYS` so `Ctrl+S` / focus-loss transitions never leave WASD pan stuck)
  because Chromium's `<input type="file">` / `<a download>` cannot
  surface OS file pickers from the offscreen `1×1` `HWND_BOTTOM` composition host (`files.pickOpen`
  in `TopBar.tsx`).
- **Artwork recapture:** Whenever runtime code binds or swaps textures/materials after world
  registration (signs, PSD headers, street exits, calligraphy, billboards, TVs, line maps,
  digital clocks, road signals, floor marks), it must call `world.RecaptureArtwork(renderer)`
  (`StationVisibilityTarget.Recapture` → `SyncDerived`) so ghosted and cleared storeys display
  live artwork.
- **UI bundle stubs, Start Screen & `#game-loading`:** `game/vite.unity-ui.config.ts` (`unityHostStubs`,
  `cssCodeSplit: false`) excludes Three.js viewport/scene/exploded code and large station JSONs
  from `dist-unity-ui`. Plain game roots (`/game/`, `/game/en/`) boot into
  `UnityStartScreen.tsx` (bypassed on demo deep links, benchmarks, `-metroBenchOut`,
  `-metroVideoPort`, `editor_ui_prepare`, `--self-test`, and `?skipStartScreen=1`) over a live
  3D showcase cycling 4 `HideUi` shots (`START_SCREEN_SHOTS`, `StationStartScreenFlythrough`,
  `startScreen.set` with `shotId`): Tanwei south-side morning (`tanwei-day`, 08:00), Tanwei
  north-side night (`tanwei-night`, 21:00), and Tianhe Park's demo-video Line 11 platform
  (`tianhe-platform`, `-10 m`) and concourse (`tianhe-concourse`, `-5 m`) flythroughs.
  `station.preloadDemo` parses/sim-builds and frame-yields the upcoming station's inactive
  `StationWorldView` while Tanwei plays, `StationLoadCoordinator.SwapToResident` parks/swaps both
  resident worlds in one frame (all multi-world renderers prefer `World.IsActivated`; parked worlds
  dispose on menu exit or model-detail switch), and `station.openDemo { showcase: true }` omits
  the multi-MiB `document` JSON while skipping editor picker/tool warmups. On first launch when
  no saved language exists in `Application.persistentDataPath/preferences.json`
  (`StationPreferencesStore`, `prefs.get`/`prefs.setLanguage`),
  a bilingual language picker gates the main menu (`Continue`, `Start New Station`, `Load Station`,
  `View Demo Station`, expanded pure-DOM `app/StartScreenSettings.tsx` with Confirm & Back — keep
  its unmount-only revert callback ref-guarded so parent re-renders on live language/theme preview
  never trigger `revertToSnapshot()`, mount `gameMusic` on `WebStartScreen`, and verify both Web and
  Unity shells with `npm run check:start-settings` / `tools/check-start-settings.mjs` — plus
  `Credits` / `制作名单` via `app/StartScreenCredits.tsx`, re-exported from
  `unity-ui/StartScreenCredits.tsx`, with static `.webp` imports from `game/src/assets/credits/`
  because `publicDir: false`), styled
  across all three themes (`blueprint`, `site`, `studio`) via shared `app/start-screen.css` (re-exported
  alongside `app/startScreenState.ts` and `app/CloseConfirmDialog.tsx` for Web parity). In-game, `TopBar.tsx` exposes a back-to-main
  button and `Esc` runs a non-leaking fallback chain (`edit.cancel` → `cancelPick` → `select` tool
  → clear selection via `edit.select { moduleId: "" }` → save-first `CloseConfirmDialog` back to
  the Start Screen). `unityLoading.ts` drives `#game-loading` across all menu-entry, menu-exit,
  new/open/demo/autosave, and benchmark transitions with command-ID commit fencing so stale
  showcase commits never dismiss an active load; when leaving the Start Screen, `leaveStartScreen`
  sends only `sim.play`/`sim.speed`/`startScreen.set { active: false }` (never echoing stale
  Zustand `view.set` flags), and `main.tsx` keeps `previousLevel = useStore.getState().activeZ`
  (never `Number.NaN`) and gates `unsubscribeLevel` (`view.set level`) and `toolAdapter.send`
  (`tool.set`) on `startScreenActive || adoptedStoreEpoch < 0` so pre-adoption store state cannot
  queue behind an in-flight yielded `station.open` and overwrite the loaded station's `OpeningLevel`
  (guarded by `unity/tests/start-screen.test.mjs`).

### 3. In-app benchmark, graphics & public-pack separation

- **Benchmark & graphics controls:** Reachable in-place on desktop via `SettingsMenu` or
  `StationDesigner.exe -benchmark` (`UnityBenchmarkRoute.tsx`). Benchmark routes stay locale-isolated from saved game preferences
  (`languageRoute.ts`), suppress `Tutorial.tsx` (`data-metro-benchmark-active` /
  `metro:benchmark-mode`), use pure-DOM station toggle buttons (`benchmarkStations`, no
  native `<select>`), expose 3-tier model detail (`low`/`balanced`/`high`), 5 FSR 1.0
  upscaling presets (`ultra`/`quality`/`balanced`/`performance`/`native`), and 5
  anti-aliasing modes (`off`/`fxaa`/`smaa`/`msaa2`/`msaa4`) via
  `graphics.get`/`graphics.set` (restoring `PlayerPrefs` afterward, including `auto`; in-game
  `SettingsMenu.tsx` pairs `UiScaleSetting` and `AntiAliasingSetting` (5-step slider + `Auto` toggle beside it) in a 2-column
  `.settingsSliderPair` above `ModelDetailSlider` (3-step slider + `Auto` toggle beside it) + `UpscalingSlider`, and `StartScreenSettings.tsx`
  exposes the same modes with resolved `Auto` badges in the Graphics section), and 4 views
  (`regular` | `explode` | LOD0 close-up `tour` | `night` via `benchmarkCameraTour.ts`), record native
  C# frames/memory/hardware via `StationBenchmarkRecorder`, and plot FPS,
  shared `FrameTimeChart` (ms), and resource usage charts.
- **Public-pack hygiene:** Store builds (`--msix`, `--steam`) ship the clean
  `StationGameLocal.unity` scene with `ORIGINAL_PROCEDURAL` anime people, and
  `unity/tests/passenger-profile.test.mjs --pack <dir>` guards source files and staged trees
  against retired legacy asset leaks.

## Verification checklist

1. Run `npm run test:unity` and `npm --prefix game run typecheck` after any change in
   `game/src/unity-ui/`, `tools/unity-desktop/`, or `tools/unity-editor-ui/`.
2. Verify desktop/Editor WebView2 changes via
   `unity --no-banner --no-pager --format json command --project-path "$PWD/unity" metro editor_ui_selftest`
   (and relevant `editor_ui_*` checks in the open Editor) and **always rebuild the
   portable Windows `.exe`** (`npm run build:unity:windows`) after Unity desktop/UI
   fixes.
3. For Store/Steam releases, verify the staged directory passes
   `node unity/tests/passenger-profile.test.mjs --pack <stage-dir>`.

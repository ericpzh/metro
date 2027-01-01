# Bridge v2, WebView2 Host & Shared React UI Shell

Reference for `game/src/unity-ui/`, `game/vite.unity-ui.config.ts`, `tools/unity-editor-ui/`,
and the Unity bridge/presenter classes in `unity/Assets/StationDesigner/`.

## Module map (`game/src/unity-ui/` & shared seams)

| File | Responsibility |
| --- | --- |
| `main.tsx` | Single-tree shell entry (`mountUnityUI`), registers `StationHost` (including authoritative `undo`/`redo`/`getHistory`/`subscribeHistory` & `returnToStartScreen`) + `stationHostCommit`, intercepts all 6 artwork streams before `stationBridge.receive`, syncs UI theme (`view.set { key: "theme" }`) & explicit in-game language changes (`prefs.setLanguage`), adopts `state.edit.selection{Kind,Key,Label}` into the shared store (module types through `moduleLabel()`, staff roles/passengers through catalogue `msg`, so `InfoCard` translates live with the player's language), mounts `UnityStartScreen` / `UnityApp` / `UnityShellRoot` / `UnityExplodedView` / `UnityBenchmarkRoute`, wires `unityLoading.ts`, `.metro-measure-chip`, audio, eye drag, save-first return/close dialogs, the `Esc` fallback chain, and reject notices. Exposes `window.__metroStationBridge`. |
| `UnityStartScreen.tsx` / `StartScreenSettings.tsx` | Live 3D Tanwei/Tianhe flythrough start screen (`startScreen.set`) with first-run bilingual language selection backed by `prefs.get`/`prefs.setLanguage` (`preferences.json`), main menu (`Continue` when autosave exists, `Start New Station`, `Load Station`, `View Demo Station`, `Settings`), and an expanded vertical pure-DOM Settings list with live visual/audio preview and transactional Confirm & Back buttons across all three UI themes (`blueprint`, `site`, `studio`). |
| `startScreenState.ts` | Re-exports `game/src/app/startScreenState.ts` pure helpers (`shouldShowStartScreen`, `START_SCREEN_SHOTS`, `START_SCREEN_DEMOS`, `parseHostPreferencesPayload`, `hasSettingsChanged`, `resolveUnityEscapeAction`). |
| `unityLoading.ts` | Shared `#game-loading` controller (`showUnityLoading`, `runWithUnityLoading`, `dismissUnityLoadingSoon`, `bindUnityLoadingCommand`, `shouldDismissLoadingForCommit`, `dismissUnityLoadingForReject`) with monotonic token & Bridge v2 command-ID fencing across all menu, station, and benchmark transitions. |
| `stationBridge.ts` | Bridge v2 transport (`SCHEMA_VERSION = 2`), FIFO station-load queue (at most one active load), dependent-edit `targetLoadId` + revision/epoch binding, `beforeSend`/`beforeDispatch`/`onCancel` hooks, shell adoption gating (`noteAdopted` / `noteAdoptionFailed`), `sessionId` fencing, pure `reduce()` (tracking `stationEpoch`, `readHostHistory`, `readHostUnsaved`, `ack` folding of `unsaved`, raw delta `*Json`/`*Indices`, and returning `current` unchanged for empty revision-unchanged `ack` frames), `onCommit`, out-of-reducer `onCameraPose`, `onAudio`, & `onClosePrompt`, correlated `request<TPayload>()` (`BridgeRequestError`, 5 s default timeout), `readCommittedDocument()`, and `resync()`. |
| `stationDelta.ts` | O(\|delta\|) in-place application of `StationCommitDelta` (`STATION_DELTA_SCHEMA_VERSION = 1`, including `lines` and `floors`) via `WeakMap`-cached cell index (`seedStationCellIndex`, `applyStationDelta`) preserving untouched object identities. |
| `lineSelection.ts` | Authoritative rail-line selection tracker (`createLineSelectionTracker`: `reserveAdd`, `bindAdd`, `trackAdd`, `noteReject`, `syncFence`, `reconcile`) activating newly created host lines on correlated `edit.line.add` commits and falling back cleanly on remove/undo/redo/replacement. |
| `carriedMoveAdapter.ts` | Memoized carried-move state bridge (`createCarriedMoveAdapter`, `readHostCarriedMove`) exposing host `state.edit.{carried,plan,moveReason}` and localized refusal strings to `InfoCard.tsx` for Confirm/Cancel controls. |
| `cameraAdapter.ts` | `createStationCameraPort`, `createUnityViewCubeAdapter` (rAF-coalesced `camera.orbit` & sequenced `onCameraPose`), `attachViewStateBridge` (`view.set`), and `attachCanvasCameraGestures` (middle orbit, unclaimed right pan, wheel zoom, build-button chord guard). |
| `pointerButtons.ts` | Canonical DOM mouse button (`0`/`1`/`2`) to `MouseEvent.buttons` bit (`1`/`4`/`2`) table, `MOVE_BUTTON = -1` sentinel, `holdsButton`, `hasBuildChord`. |
| `pointerInput.ts` | Canvas tool pointer stream (`pointer.down`, rAF-coalesced `pointer.move` suppressed during middle-drag orbit and unclaimed right-drag pan with middle-down hover rAF cancellation, `pointer.up`, `pointer.rightTap`, `pointer.cancel`, `pointer.leave`), build-button chord cancel, and full-swapchain coordinate normalization under `html.metro-overlay`. |
| `viewportCursor.ts` | Web-parity viewport cursor resolver (`customToolCursorFor`, `readSectionHot`, `toolPointerPosition`, `syncViewportCanvasClasses`) toggling `#unity-canvas` `.selectCursor` (normal OS arrow for Select), `.grab` (from immediate `state.edit.sectionHot` or `view.sectionHandle`), and `.toolPointer` classes plus `--ui-scale`-scaled floating SVG `move`/`delete`/`pick` icons while yielding to Exploded View, eye view, benchmark mode, and section-cut handles (`unity/tests/viewport-cursor.test.mjs`). |
| `pointerMeasure.ts` | Formats and positions the drag-size badge (`.metro-measure-chip`) from `state.edit.cells.measure` / `state.edit.surface.measure` (`wantsMeasure`, `measureText`, `surfaceMeasureText`, `measurePosition`). |
| `keyboardNavigation.ts` | Held `WASD` (`camera.panPlanarHeld`) and `Ctrl+Q/E` (`camera.panHeld`) with `Shift` boost (`3×`) and `Alt` slow (`1/3×`); clears held state on blur, tab hide, dialog block, or unmount. |
| `toolAdapter.ts` | Bidirectional sync between shared store tool/rail/paint/`buildAxis`/`currentBoards` (`signBoards`, including optional `frontBg`/`backBg`) settings and C# `tool.set` / `state.tool` (`applyingHostTool` echo guard, `rightClaimedByTool`). |
| `pickAdoption.ts` | Parses Unity `state.edit.pick` (`parseHostPick`) into typed `module`, `ceiling`, `face`, or `none` targets with monotonic `seq` deduplication so `main.tsx` delegates placed-module, suspended-ceiling (`suspended-ceiling` → `block` tool in `suspendedCeiling` mode), and block/wall/cut/wedge/ground finish picks to shared `PickTool.ts` (`adoptPickedModule`, `adoptPickedSuspendedCeiling`, `adoptPickedFace`) and re-adopts repeated picks cleanly. |
| `editNotices.ts` | Localizes `state.edit.notice` (`blocked` / `no-op` / `stale` + refusal codes, including room refusals `min-size` with live `width`/`height`, `clash`, `no-floor`, `too-large`, `track`, and `not-floor`) with tool-scoped overrides (`noticeText`, `noticeKey`). |
| `simulationAdapter.ts` / `playbackControls.ts` | Mirrors `state.clock` and 14 `state.simulationCapabilities` flags atomically (`receiveHostState`, reset on `sessionId` change); routes `sim.{play,speed,seek,restart}`; gates TopBar buttons via `useSimulationAvailability`. |
| `statisticsAdapter.ts` | Syncs `state.statistics` (`18`-field `Metrics` deduplicated without `tickMs`) and paginates `stats.history` (`MAX_HISTORY_PAGE_ROWS = 128`, 13-stride `Float32Array`) with `sessionId` + `runId` fencing. |
| `UnityExplodedView.tsx` / `explodedInput.ts` | Reparents `#unity-canvas` into `ExplodedViewShell` over Layer 8 `ExplodedViewerCamera`, handles `exploded.*` commands, generation-fenced open/close sync, tray drag, camera gestures, and floating floor panel clamping. |
| `UnityBenchmarkRoute.tsx` | Interactive 30 s 16× desktop benchmark UI (in-place from Settings or `-benchmark`), LOD/FSR/AA selection, `benchmark.{mode,start,stop}`, FPS, frame-time, and resource charts. |
| `signFaceProvider.ts` / `signCommitAdapter.ts` | `signRequest` → `drawSignPanel` (`512 px/m`, forwarding `cityStyle` and per-face `bg`) → `sign.faceChunk` + `sign.faceReady`; `sign.commit` with `expectedRevision` and `frontBg`/`backBg` (`null` resets to city default). |
| `psdHeaderProvider.ts` | `psdHeaderRequest` → `drawPsdHeader` (`1024`/`2048 × PSD_HEADER_PIXELS`, forwarding `cityStyle`, `lineName`, `stationCode`) and 4 vinyl decal painters (`PsdDecals.ts`) → `psd.headerChunk` + `psd.headerReady`. |
| `exitFaceProvider.ts` | `exitFaceRequest` → `paintExitHeaderPlate` / `drawNanjingPortalLabel` (`exitPortalLabel`) / `guideFace` / `guideEnglishFace` / `guideExitLetterFace` / per-city guidepost painters / bus-stop painters → `exit.faceChunk` + `exit.faceReady`; pushes `exit.locale` on boot and language switches. |
| `calligraphyFaceProvider.ts` | `calligraphyRequest` → `drawCalligraphyPanel` (`sim/calligraphyFonts.ts` manifest + DOM font advance probe, UV orientation `mirrorU`/`flipV`) → `calligraphy.faceChunk` + `calligraphy.faceReady`. |
| `trainMarkProvider.ts` | `trainMarkRequest` → city cab emblems, Chongqing line-numbered cab badge, and Nanjing side mark → `train.markChunk` + `train.markReady`. |
| `floorMarkProvider.ts` | `floorMarkRequest` → line-coloured direction ground arrow plates → `floorMark.chunk` + `floorMark.ready`. |
| `desktopFiles.ts` | Desktop WebView2 native file picker bridge (`getDesktopFileBridge`, `buildSaveFileName`, `openDesktopSaveFile`, `saveDesktopSaveFile`) wrapping `window.__metroDesktopFiles` so Unity Editor and standalone Windows open native `OpenFileDialog`/`SaveFileDialog` (`unity/tests/desktop-files.test.mjs`). |
| `CloseConfirmDialog.tsx` | Re-exports `game/src/app/CloseConfirmDialog.tsx` top-layer `<dialog>` (`showModal()`) save-first confirmation prompt shared by desktop unsaved window close (`close-confirm`) and returning to the Main Menu (`return-to-start`). |
| `unityAudio.ts` | Mounts shared `gameAudio` & `gameMusic` on `stationBridge.onAudio` for edit cues (`place`, `select`, `pick`, `delete`, `move`, `refused`) and camera-relative crowd/train/traffic ambience frames. |
| `unity-ui.css` | Full-viewport layout, hides `#unity-loading-container`/`#unity-footer`, layers `.explodedViewer[data-unity-host="true"]`, hides `.app` when `html.metro-overlay body:has(.explodedViewer[open])`, styles `.metro-measure-chip`, sets `.viewport.selectCursor` to `default`, scales `.movePointer`/`.deletePointer`/`.pickerPointer` by `calc(32px * var(--ui-scale, 1))`, and styles the Start Screen (`UnityStartScreen`/`StartScreenSettings`) across all three themes (`blueprint`, `site`, `studio`). |

Key shared seams in `game/src/app/`: `windows/StationHost.tsx` (`StationHost` context
including optional `undo`/`redo`/`getHistory`/`subscribeHistory`),
`stationHostBridge.ts` (`registerStationHostCommit`), `pointerDrag.ts` (`beginPointerDrag`,
`attachScrollbarDragFallback`, `attachTextboxBlurOnOutsidePointerDown`), `ViewCubeAdapter.ts`,
`windows/ExplodedViewShell.tsx`, `windows/topbar/SettingsMenu.tsx`, `windows/tutorial/Tutorial.tsx`,
and `languageRoute.ts`.

`game/vite.unity-ui.config.ts` (`unityHostStubs`, `cssCodeSplit: false`,
`assetsInlineLimit: 0`, `manifest: true`) stubs `Viewport.tsx`, `ExplodedView.tsx`,
`render/scene.ts`, `CameraSystem.ts`, and `data/{tanwei,tianhe}-station.json` at build time
so Three.js scene buffers and large station saves stay out of `game/dist-unity-ui/` while
producing one stylesheet shared by the player and benchmark UI.

## Bridge v2 wire contract

### Command & reply envelopes (`StationCommandRouter.cs`, `StationGameHost.cs`)

- **JS → C# (`BrowserCommand`):**
  `{ schemaVersion: 2, id: "c-<n>", sessionId, expectedRevision?, type, payload }`.
  - Document-mutating commands carry `expectedRevision` (checked by `StationCommandRouter` →
    `revision-mismatch` on drift) or commit through `StationEditSession` with
    `documentRevision` fencing. `edit.rail.switch` (`commitCrossoverSwitch` in `main.tsx`,
    driven by `RailFolder.tsx` crossover buttons while `SHOW_QUICK_BUILD = false` stays hidden)
    throws both paired crossover branches atomically via `StationHostEdits.PlanCrossoverSwitch`.
    `edit.undo`, `edit.redo`, and `edit.exit` (`commitExit` in
    `main.tsx`) intentionally omit strict `expectedRevision` (while remaining session-fenced and
    load-queued via `targetsStationDocument`) so rapid undo/redo bursts, back-to-back exit renames,
    open toggles, 60 Hz `inRate` slider drags, and blur-on-canvas-click transitions pipeline
    cleanly without tripping `revision-mismatch` resync storms. Height-basis switches (`ViewSlice.setLevelBase`) delegate
    through `commitLevelBase` → revisioned `edit.levelBase` without mutating local
    `station.levelBase` or `activeZ` ahead of the host commit (which publishes the updated
    `delta.levelBase` and shifted `state.level`, and preserves undo/redo on the local delta path).
  - Session-scoped commands (`camera.*`, `view.*`, `startScreen.set`, `prefs.{get,setLanguage}`,
    `exploded.*`, `stats.history`, `sim.*`, `tool.*`, `graphics.*`, `benchmark.*`, hover
    `pointer.*`, `edit.select { moduleId: "" }` to clear selection + 3D highlight, artwork
    chunk/ready replies) never increment `revision`. `station.restoreAutosave` restores the
    standalone autosave from the Start Screen Continue action.
- **C# → JS (`ReplyKind`):**
  `{ schemaVersion: 2, kind, id, sessionId, revision, accepted, code, payload }`:
  - `commit`: Carries `document` + `documentRevision` + `sourceId` + `sourceHash` +
    `sourceHashRevision` + `capabilities` + state on full opens/new/resync, or `delta`
    (`schemaVersion: 1`, `baseRevision`, `revision`, `removedCells`, `changedCellsJson`,
    `changedCellIndices`, `removedModules`, `changedModulesJson`, `changedModuleIndices`,
    `linesJson`, editable header fields; gated on `StationLocalEdit.CanRepresentHeaderInDelta`
    and `!HasReorderedRecords`) on sequential local edits and undo/redo.
  - `state`: Coalesced runtime snapshot published on `StationGameHost.stateIntervalSeconds`
    (`0.1 s` default, immediate on `sim.*`), never carrying `document` or
    `stats.history.values`. Merges `level`, `buildAxis` (adopted by `main.tsx` on station switch,
    exposed by `ViewCube.tsx` `<BuildAxis/>` and `AppShell.tsx` `Backquote` cycling without `!host`
    gating, synced via `toolAdapter.ts`), `name`, `speed`, `playing`, `tool`,
    `toolGeneration`, `rightClaim`, `settingsGeneration`, `queued`, `boarded`, `clock`,
    `simulationCapabilities`, and all registered `IStationStateContributor` payloads (`camera`,
    `view`, `render`, `exploded`, `edit`, `statistics`, `displays`, `overlays`, `roads`,
    `crowd`, `sign`, `exit`, `psd`, `graphics`), with raw-JSON caching for `crowd`,
    `statistics`, `displays`, `render`, `psd`, `exit`, `roads`, `overlays`, and `sign`
    (plus zero-`JObject` streaming for `crowd` via `StationCrowdStateContributor.BuildJson`).
  - `ack`: Carries command result payload; `camera`/`view` acks also merge `payload.camera`,
    `payload.view`, and `payload.level` directly into `snapshot.state`. Continuous
    `camera.orbit`/`pan`/`zoom` commands take a zero-reparse fast path in `StationSectionView`
    with minimal `{ revision }` acks that `reduce()` treats as identity no-ops.
  - `reject`: Records `{ id, type, code, reason? }` in `snapshot.rejects` (last 8) without
    changing `revision`. `main.tsx` dismisses `#game-loading` and shows localized notices for
    `station.*` and `sim.*` rejects, shows `payload.reason` for player-driven
    `sign.*`/`road.*`/`face.*`/`tool.*` rejects, and keeps early startup `camera.*`/`view.*`
    rejects silent.
  - `camera`: Session-fenced per-frame sequenced pose (`{ camera, sequence }`, streamed
    zero-`JObject` via `StationViewRig.FastCameraPosePublished`) delivered to
    `stationBridge.onCameraPose` outside the snapshot reducer so ViewCube stays at camera
    cadence without waking React subscribers.
  - `audio`: Session-fenced edit cue (`{ cue }`) or ambience frame
    (`{ position, right, sources, passengers, sampleWeight, speed }`) delivered to `stationBridge.onAudio`.
  - `closePrompt`: Session-fenced desktop close confirmation (`{ open, unsaved }`, published via
    `StationGameHost.PublishClosePrompt`) delivered to `stationBridge.onClosePrompt` outside the
    snapshot reducer; answered by `app.close.cancel` or `app.close.quit`.

### Correlated requests & yielded opens

- `stationBridge.request<TPayload>(type, payload, { id?, expectedRevision?, timeoutMs = 5000 })`
  registers its pending promise before `SendMessage`, resolves or rejects on matching
  `reply.id` (`BridgeRequestError`), cancels cleanly on `session-changed`, `disconnected`, or
  `timeout`, retires timed-out IDs, and skips `reduce()` for non-commit replies so late reads
  cannot roll back `snapshot.revision`.
- **Yielded opens:** When a command passes `payload.yielded: true` (such as Start Screen
  background showcase opens or deferred standalone autosave restores),
  `StationGameHost.BrowserCommand` runs `station.open` and `station.openDemo` via the
  `RunYieldedOpen` coroutine (`coordinator.OpenYielded`), queuing incoming commands in
  `queuedBrowserCommands` until the commit completes.

## Self-registration, per-world lifecycle & artwork recapture

- Features self-register via `[RuntimeInitializeOnLoadMethod]` into `StationRenderers`,
  `StationCommandHandlers`, `StationFrameSinks`, and `host.RegisterStateContributor(...)`.
  `StationGameHost` holds no per-family branches.
- `StationLoadCoordinator` stages the incoming `StationWorldView` before disposing the
  outgoing world, firing `BeforePreviousDispose` immediately before old-world teardown (used
  by `StationExplodedView` to close cleanly on station switches while staying open on rejected
  opens).
- **Six out-of-band PNG artwork streams:** Host requests (`signRequest`, `psdHeaderRequest`,
  `exitFaceRequest`, `calligraphyRequest`, `trainMarkRequest`, `floorMarkRequest`) publish via
  `StationGameHost.PublishOutbound`. Each provider caps batches at `32` keys, chunks PNG base64
  at `48 KiB`, fences by `sessionId` + `revision`, gates on browser font/pictogram readiness,
  and never touches the snapshot reducer.
- **Artwork recapture:** After binding or replacing any runtime texture/material
  (`StationSignView`, `PsdHeaderArtwork`, `StationExitArtwork`,
  `StationCalligraphyArtwork`/`FaceCache`, `StationDisplayArtwork`, `StationDisplayTvArtwork`,
  `StationLineMapArtwork`, `StationClockArtwork`, `StationRoadView`, `StationFloorMarkArtwork`),
  C# calls `world.RecaptureArtwork(renderer)` → `StationVisibilityTarget.Recapture(renderer)` →
  `StationVisibilityPalette.SyncDerived`, updating cached `Ghost`, `Clear`, and section-shader
  clones in place so non-active storeys reflect live artwork.

## Desktop & Editor WebView2 transport (`StationDesktopUiPresenter` & `tools/unity-editor-ui/`)

- **Offscreen compositing (`MetroEditorWebView.exe`, `net10.0-windows`):** Creates a `1×1`
  invisible click-through `HWND_BOTTOM` toolwindow anchor (`WS_EX_TOOLWINDOW |
  WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_LAYERED`, never `HWND_TOPMOST`). Hosts
  `CoreWebView2CompositionController` (`DefaultBackgroundColor = Color.Transparent`,
  `Emulation.setFocusEmulationEnabled`, `Emulation.setDefaultBackgroundColorOverride`) on a
  `Windows.UI.Composition` `ContainerVisual`, capturing `DXGI_FORMAT_B8G8R8A8_UNORM` frames
  via `GraphicsCaptureItem.CreateFromVisual` + `Direct3D11CaptureFramePool.CreateFreeThreaded`.
- **Shared memory (`MUI2`, `0x4D554932`) & startup backdrop:** Premultiplied DComp pixels
  are unpremultiplied to straight sRGB BGRA32 into a lock-free double-buffered
  `MemoryMappedFile` (max `3840 × 2160`, `rasterScale = 1.0` so the shared React UI's
  `--ui-scale` owns `75%–150%` resolution-aware scaling without double-scaling). Capture waits for
  `navigationStarted` and refuses to publish an all-transparent initial frame (`sequence == 0 && !hasVisiblePixel`).
  `StationDesktopUiPresenter` launches WebView2 eagerly in `Awake()` (`TryBindAndStartWorker`)
  and shows a native themed `StartupBackdrop` loading card (colors/copy synced via
  `PlayerPrefs` from `view.set` `"theme"` and `exit.locale`, animated sweeping bar; hidden on
  `-benchmark` and smoke runs) over the 3D viewport until the first visible WebView2 frame
  arrives, then uploads dirty sequences at most once per `Time.frameCount` into a
  `Texture2D(BGRA32)` via `LoadRawTextureData(IntPtr, int)` on a UV-flipped (`(0, 1, 1, -1)`)
  `RawImage` inside `StationDesktopUiCanvas` (`ScreenSpaceOverlay`, `sortingOrder = 32000`,
  `pixelPerfect = true`), streaming host replies via reusable `JsonTextWriter`/`StringBuilder`.
  Avoid native `<select>` and `<input type="color">` popups in overlay UI — Chromium renders
  them in a separate OS HWND outside `CoreWebView2CompositionController` capture (use pure-DOM
  controls such as button toggle groups or `popover="auto"` panels like `LineColourPicker`
  and `SignBgPicker` with `beginPointerDrag` instead).
- **Virtual origin, feedback links & overlay CSS:** Intercepts `https://app.metro.local/*`
  (`WebResourceRequested`) serving `dist-unity-ui` at `/game/_unity/UI/`,
  `public/module-thumbnails/` at `/game/_unity/UI/module-thumbnails/`, and `public/audio/` at
  `/audio/` and `/game/audio/`. Handles `NewWindowRequested` by setting `e.Handled = true` and
  launching only allowlisted `/stats/report` and `/stats/en/report` URLs on
  `https://stationdesigner.com` in the user's system browser. Injects `<html class="metro-overlay">` with transparent
  `.stage`/`#unity-canvas`/`.explodedViewer[data-ready="true"]` and sets
  `window.__metroDesktopOverlay = true` + `window.metroUnityAudioBase = '/audio/'`.
- **Loopback TCP IPC & input forwarding:** JSON lines over `127.0.0.1` ephemeral port
  (`connected`, `ready`, `cmd`, `bridge`, `resize`, `mouse`, `key`, `cursor`, `modalDialog`,
  `navigate`, `capturePreview`, `previewCaptured`, `evalJs`, `evalJsResult`, `captureFrame`,
  `frameCaptured`, `log`, `quit`). Offscreen CSS cursor and
  `--ui-scale` changes stream as `{ kind: "cursor", cursor, scale }` notifications to
  `StationDesktopUiPresenter`, which hides the OS cursor (`Cursor.visible = false`) for
  `none` and applies quantized `24–64 px` (4 px steps from 32 px base) hardware textures and
  hotspots via `StationDesktopCursors` (`StationDesktopCursorsTests`), resetting on leave,
  focus loss, modal dialogs, smoke suppression, and teardown.
  - **Native desktop file dialogs:** `MetroEditorWebView.exe` injects `window.__metroDesktopFiles`
    (`openSave`, `saveFile`) backed by `__metro_file_{open,save,reply}__:` WebView2 messages
    intercepted before `metro:station-state`. Requests run WinForms `OpenFileDialog` /
    `SaveFileDialog` (64 MiB open cap, `.metro.json`/`.json` filters, remembered directory) on a
    dedicated STA thread owned by Unity's foreground/main HWND (`ResolveUnityOwnerHwnd()`), while
    `StationDesktopUiPresenter` grants `AllowSetForegroundWindow` on worker launch/focus and gates
    mouse, keyboard, text, and custom cursor handling while `{ kind: "modalDialog", open: true }`
    is active (`MetroEditorWebView` also drops CDP mouse/key events during `nativeDialogActive`).
  - Mouse button edges capture InputSystem event coordinates (`OnMouseButtonEvent`) and
    deliver final drag motion before button-up; `mouseMoved` carries the active held button
    (`HeldButtonName` / `ResolveCdpMouseButton`) so Blink preserves native scrollbars, range
    sliders, and `setPointerCapture` drags alongside `pointerDrag.ts` (`beginPointerDrag`,
    `attachScrollbarDragFallback`).
  - Keyboard forwarding polls `KeyBindings` using Windows `SystemParametersInfo` repeat
    delay/rate, releases held keys on focus loss (`OnApplicationFocus(false)`), forwards
    `Keyboard.onTextInput` (`char`/`insertText`), and exposes
    `SendSyntheticMouse`/`SendSyntheticKey` for automated checks without OS cursor hijacking.
  - `SmokeSuppressed` hides the overlay canvas and pauses input forwarding for 3D-only smokes;
    `SuppressPhysicalInput` freezes physical polling during automated benchmarks;
    `SuppressOverlayDisplay`, `ViewportSizeOverride`, `ViewportScaleOverride`, and
    `ForceUploadSharedFrameNow()` let `StationVideoCaptureHost` keep WebView2 alive for
    artwork/overlay compositing at exact capture dimensions while hiding the on-screen
    overlay canvas.
- **Shutdown, unsaved-close prompt & standalone autosave:** `StationGameHost` tracks
  authoritative `HasUnsavedChanges` via monotonic `DocumentStateToken` (restored across
  `StationEditSession` undo/redo frames, reset clean on non-edit loads, cleared only on confirmed
  `station.save` with `markSaved: true` and matching `savedRevision` — never by read-only
  `station.save { includeDocument: true }`). On standalone Windows, `StationDesktopUiPresenter`
  intercepts `Application.wantsToQuit` (`ShouldBlockQuitForUnsavedChanges`), cancels the close
  when unsaved edits exist and the WebView2 UI is live (or a native `SaveFileDialog` is open),
  and opens `CloseConfirmDialog` via `PublishClosePrompt(true)` (`StationClosePromptTests`,
  `unity/tests/unsaved-close.test.mjs`). `StopWorker` sends `{"kind":"quit"}` and waits up to
  `1000 ms` before `Kill()` so Chromium flushes `localStorage`. Standalone Windows builds
  atomically autosave to `Application.persistentDataPath/autosave.metro.json` every 15 s
  (when revision advances) and on destroy/quit — clearing any cached startup
  `autosaveReadTask` so returning to the start screen peeks and restores the newly written
  autosave instead of a stale pre-read — skipping benchmark runs and restoring the
  pre-benchmark station (preserving unsaved status) + `station.resync` when returning from
  benchmark mode. On startup, standalone autosave restore is deferred past WebView2 launch:
  `ReadStandaloneAutosaveInBackground` parses the document and builds
  `StationSimulationSession` off the main thread, then `RunStandaloneAutosaveInstall` drives
  frame-yielded `OpenPreReadDocumentYielded` (holding incoming `station.resync` until commit)
  so large stations keep `#game-loading` animating smoothly without freezing startup or
  flashing the 3D scene early.
- **Editor integration (`StationEditorReactOverlay.cs`):** Overrides
  `StationDesktopUiPresenter.PathResolver` to build
  `tools/unity-editor-ui/bin/MetroEditorWebView.exe` and `game/dist-unity-ui` on
  demand; stages `<Player>_Data/StreamingAssets/MetroUi/{bin,ui,public}` on
  `BuildTarget.StandaloneWindows64` (`IPostprocessBuildWithReport`); exposes
  `Metro/Station Game/*` menus and 9 `metro` Pipeline CLI commands: `editor_ui_selftest`,
  `player_benchmark_start`, `editor_ui_prepare`, `editor_ui_wait`, `editor_ui_capture`,
  `editor_ui_exploded_check`, `editor_ui_statistics_check`, `editor_ui_sky_check`, and
  `editor_ui_picker_check`.

### Desktop tooltips

WebView2's native `title` popups are outside the captured surface. The desktop
overlay mounts one DOM tooltip from `desktopTooltip.ts` and disposes it when the
shell unmounts. Keep `title` as the text source, including empty titles that block
ancestor inheritance. Use the manual popover so the tooltip appears over dialogs
and menus. Run `node --test unity/tests/desktop-tooltip.test.mjs` and check hover in
the rebuilt Windows player.

### Windows IME

The standalone player sets `UnityEngine.Input.imeCompositionMode` to `On` before the
splash because Unity's Windows message handler uses that setting to keep the native
IME context attached. The Input System command enables composition callbacks separately.
Windows owns the selected input mode and the Microsoft Pinyin Shift toggle.

The offscreen WebView2 host reports focused editable fields and their candidate-window
anchor to Unity. Unity positions the native candidate window and forwards committed text
to WebView2. Run `node --test unity/tests/desktop-ime.test.mjs` for the bridge contract.
In the rebuilt Windows player, check focus and refocus, press Shift to toggle between
中 and 英, then compose and commit Pinyin in a station name field.

## `#game-loading`, Exploded View & Statistics handoffs

- **`#game-loading` (`unityLoading.ts`, `main.tsx`, `Program.cs`):** `Program.cs` renders
  the shared `blueprint`/`site`/`studio` themed bilingual loader and hides it immediately on
  `/benchmark` and `/benchmark/en`. `unityLoading.ts` coordinates `#game-loading` across
  initial Start Screen boot, returning to the Main Menu, entering New/Open/Demo/Continue
  stations (covering the Start Screen synchronously before unmount and waiting two frames /
  `80 ms` before sending the bridge command), and entering/exiting Benchmark, fencing
  dismissal on Bridge v2 command IDs so stale showcase commits never hide an active load.
- **Standalone Exploded View (`UnityExplodedView.tsx`, `StationExplodedView.cs`):** Reparents
  `#unity-canvas` into `<dialog class="explodedViewer">` over isolated User Layer 8
  (`ExplodedPresentation`), sending
  `exploded.{open,close,theme,select,floorVisibility,reset,pointerDown,pointerMove,pointerUp,pointerCancel,camera}`.
  Generation numbers fence late replies and synchronize external open/close transitions
  (`BeforePreviousDispose`).
- **Statistics (`statisticsAdapter.ts`, `StationStatisticsFeature.cs`):** Mirrors
  `state.statistics.metrics` into `SimSlice.metrics` and drains `stats.history` in pages of
  `<= 128` rows (13-stride `Float32Array`), resetting cleanly on `runId` or `sessionId` change
  and retrying from `cursor` after transient failures.

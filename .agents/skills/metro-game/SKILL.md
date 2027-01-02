---
name: metro-game
description: Work in game/ — Station Designer's React 19 + Three.js + Web Worker sandbox. Use for game/ architecture, dependency rules, build/ commands, persistence/ saves, shipped demos, app/ React shell and tools, city styles, audio, assets, or game/worker/. Routes sim/, render/, test/, unity-ui/, wasm/, and stats/ to sibling skills.
---

# Station Designer Game (`game/`)

In `轨行区` (`rail`), `屏蔽端门` (`psd-end`), `屏蔽门盖板` (`psd-end-cover`), the Train countdown (`clock-countdown`), and the four tunnel fixtures (`tunnel-wall-light`, `tunnel-cable-rack`, `tunnel-floor-conduit`, `tunnel-junction-box`) are standalone top-level tiles (`RAIL_ORDER.rail`). `clock-countdown` saves as `clock` with `cfg.variant: countdown`, reusing the digital clock housing and ceiling/hanger placement rules. In `通道` (`access`), `楼梯块` (`stair-block`) is a standalone top-level tile (`RAIL_ORDER.access`, beside `楼梯`) excluded from the `stair` variant family (`isStairFamilyType`) while keeping `isStairType('stair-block') === true` for shared Web and Unity placement, builder attributes, and previews.

In the RHS `视图` folder (`ViewFolder.tsx`), the 12th tile is **Walk Mode** (`walk`, `漫步`, baked 3D Pegman thumbnail `view-walk.png`, replacing the old `demand` tile while keeping `TimePanel` reachable from `ClockCard.tsx`). `ViewSlice.ts` owns `walkPhase: 'off' | 'dropping' | 'walking'`, `walkDropDragging`, `walkSpawn`, and `walkViewBefore` (cleared on station load/new and when entering Exploded View). Dragging or clicking the tile launches a Google Maps-style Pegman drop-in (`WalkPegmanOverlay.tsx`: 60 fps collar-pivoted spring-damper pendulum, articulated kicking legs/waving hand, rotating dashed ring, and `WalkPegmanPlunge` squash-landing shockwave; highlights walkable flat ground across the entire active storey band (including raised platforms like `-20 m` inside `-21 m` and modules placed onto `z = 0` virtual ground, greedily merged into scaled `PlaneGeometry(1, 1)` rects and cached per band) while picking strictly on the active floor in level-sliced view, highlights all walkable floors with 3D multi-floor picking when Camera Mode `hideUI` is active, and cancels drop-in immediately (clearing both Pegman and the blue tint, including `walk.dropCancel` cleanup in `UnityWalkView.tsx`) on re-clicking the Walk tile or pressing any non-camera shortcut key (`isWalkDropCameraKey` in `AppShell.tsx`)) and dives into a standalone fullscreen first-person walkthrough (`WalkModeOverlay.tsx` on Web, `UnityWalkView.tsx` on Unity, sharing `WalkViewShell.tsx`) with `WASD` + `Shift` sprint, mouse look, hold `Alt` to free the cursor to click UI with automatic camera return on release (no re-lock prompt), `Space` play/pause, stairs (including uncarved-slab shafts and block stairs), escalators/walkways, gaze-gated interactive doors (`E` opens/closes swing doors and fence gates even while paused, carving doorways through co-located glass curtain walls), and modal multi-floor elevators (gaze-gated centered `E` prompt only when camera points at the elevator door; pressing `E` freezes movement and opens a centered floor picker with auto free-cursor + `WASD`/Arrows/click/`1`–`9` selection, `Enter`/`E`/click teleports to fixed cabin center facing the door and rides with free mouse look until arrival; `Esc` cancels menu), live train-interior boarding and riding (walk through open train doors across the platform gap into the cabin, traverse inter-car gangways between cars, ride moving trains, and return safely to the boarding platform on despawn, with `walk_riding_train` HUD pill), and `Esc` to exit (`walk-mode.test.mjs`, `load-reset-tools.test.mjs`, `rail-folders.test.mjs`).

`game/` is a standalone React 19 + Three.js + Web Worker application with its own
`package.json`, Vite build, Node test suite, and Cloudflare Worker (`metro-game`).
It imports nothing from `web/`, `art/`, `model/`, or `stats/` at runtime.

The shared Web and Unity sky picker (`SkyStyleSelect.tsx`) shows photo credits
beside the individual CBD and apartment options on hover or keyboard focus.
Follow `MusicSetting.tsx` for the card text order and line breaks. Use the
localized photo credits heading, then the current photo label and linked
“title — creator”, followed by “title by creator.” and the license on its own
line. Keep the full panorama attribution linked from the credit sentence.
Clouds and trees have no photo credit card. Keep the four sky options as the
only rows in the picker.

## Routing to References and Sibling Skills

| Area | Owner |
| --- | --- |
| `build/`, `persistence/`, `data/`, `assets/`, `app/`, `worker/` map | [references/app-and-build-map.md](references/app-and-build-map.md) |
| City styles (12 cities, branding, canopies, signs, TVs, PSDs, TVMs, turnstiles, maps, thumbnails) | [references/city-styles.md](references/city-styles.md) |
| Game SFX, spatial ambience, speed scaling & music | [references/audio.md](references/audio.md) |
| Pure simulation (`game/src/sim/`, 5 m profile, routing, trains) | [`metro-game-sim`](../metro-game-sim/SKILL.md) |
| Three.js renderer (`game/src/render/`, models, batching, LOD) | [`metro-game-render`](../metro-game-render/SKILL.md) |
| Node test suite (`game/test/`) & `tools/check-*.mjs` | [`metro-game-test`](../metro-game-test/SKILL.md) |
| Shared Unity React shell (`game/src/unity-ui/`, `vite.unity-ui.config.ts`) | [`metro-unity-ui`](../metro-unity-ui/SKILL.md) |
| Opt-in Rust/WASM A* prototype (`game/wasm/`) | [`wasm-experiment.md`](../metro-game-sim/references/wasm-experiment.md) |
| Anonymous stats Worker (`stats/`) & `app/globalStats.ts` | [`metro-stats`](../metro-stats/SKILL.md) |
| Studio web app (`model/` People/Trains/Sound tabs, `/studio`) | [`metro-studio`](../metro-studio/SKILL.md) |
| Offline anime-people & audio baking (`model/`, `tools/prepare-game-audio.mjs`) | [`metro-model`](../metro-model/SKILL.md) |
| Repo layout, root scripts & measured performance record | [`metro-repo`](../metro-repo/SKILL.md) · [performance.md](../metro-repo/references/performance.md) |

## Commands

Run from the repository root (or inside `game/` where shown):

```powershell
npm run dev:game                        # Vite dev server on http://localhost:5174 (/ and /en/)
npm --prefix game run typecheck         # tsc --noEmit (4096 MB heap)
npm run build:game                      # npm --prefix game ci && typecheck + vite build -> game/dist/
npm run test:game                       # node --test "test/**/*.test.mjs"
npm run test:perf                       # Curated perf/geometry/LOD/preview suites + coverage
npm run audit:i18n                      # AST check for inline UI/decal copy in game/src and web/src
npm --prefix game run render:menu-thumbnails  # Bake 132 px LHS palette PNGs (build -> render -> build)
npx wrangler dev -c game/wrangler.jsonc # Local Cloudflare Worker preview for /game/ routes
npm run deploy:game                     # Build + wrangler deploy -c game/wrangler.jsonc
```

The Vite build (`scripts/passenger-assets.ts`) enforces the Cloudflare Workers
`25 MiB` per-asset cap across every emitted bundle chunk/asset and all baked
`game/public/anime-crowd/` binaries and texture sheets (`game/test/passenger-assets.test.mjs`).

## Layout, Dependency Rule, and Coding Conventions

`game/test/layering.test.mjs` enforces the one-way dependency boundary:

```text
app/    ->  render/  ->  sim/
app/    ->  build/, persistence/, data/
build/  ->  sim/                     (imports neither render/ nor app/)
sim/    ->  sim/ only                (zero external packages, DOM, three, or react)
```

- `render/` never imports `app/`. Two narrow facility-wall helpers (`facilityWallCells`
  and `SHOP_WALL_H`) are imported from `build/model.ts` by `ChunkSystem.ts` and
  `RoomModel.ts`.
- **One unit per file with compatibility barrels:** Windows, tools, rail folders, store
  slices, build domains, models, and scene systems live in dedicated files; barrels
  (`app/App.tsx`, `app/LeftRail.tsx`, `app/SignEditor.tsx`, `app/store.ts`,
  `build/model.ts`, `render/models.ts`, `render/scene.ts`, `sim/world.ts`) preserve
  existing deep imports.
- **Strict TypeScript (`game/tsconfig.json`):** Explicit `.ts`/`.tsx` extensions on
  relative imports, `import type` (`verbatimModuleSyntax`), and `as const` objects
  instead of `enum` (`erasableSyntaxOnly`).
- **Coordinate packing & axes:** `+z` is up, `n` is `+y`, `e` is `+x`; pack cell
  coordinates with `packKey(x, y, z)` (numeric arithmetic, never bit shifts).

## Load-Bearing Architectural Invariants

### 1. Single-Verdict Placement, Previews, and Immutable History

- **One verdict, asked twice:** Placement rules live in `sim/placement.ts`
  (`blockReason`, `cutCourseReason`, `equipmentReason`, `moveDropReason`), and
  `build/validation.ts` (`checkBlockCells`, `checkCutCells`, `checkModulePlacements`,
  `previewNotice`) aggregates candidate sets for previews and releases. Never duplicate
  or inline placement rules inside `app/tools/*`.
- **Occlusion-safe cell fallbacks (`app/tools/moduleTarget.ts`):** When a raycast hits a
  solid block rather than a drawn module mesh (`pickedId === null`), top-of-cell (`z + 1`)
  coordinate fallbacks (`moduleTarget`/`deletionTarget`, `railModuleAt`, and
  `ToolController.bulldoze` across `SelectTool`, `PickTool`, `DeleteTool`, `EquipmentTool`,
  and `PlatformTool`) require an upward-facing surface (`facesCellTop(hit)`, i.e.
  `!hit.solid || hit.normal[2] > 0`). Looking up at a ceiling underside (`normal[2] < 0`,
  e.g. B1 `-5 m` in photo mode) or at a vertical side face (`normal[2] === 0`) never
  resurrects occluded ground-floor grass, equipment, or tracks standing on top of the slab;
  it selects/picks the hit block and underside finish instead (`tool-picking.test.mjs`).
- **Preview isolation:** Hover, drag, roof, road, fence, and move previews mutate only
  renderer preview state (`GhostSystem`) and never touch `StationState`, history, or
  the simulation worker.
- **Grade-level (`z = 0`) rules:** Street cells are stored inverted (only dug `void`
  holes are recorded). `addWalls` replaces `void` records with solids; delete commits
  gate on `sameCells` rather than `cells.length`; stations have no minimum block count.
- **Drag budgets & gestures:**
  - Block/cut/tactile/road multi-cell drags cap at `MAX_BLOCK_DRAG_CELLS = 10_000`
    (`sim/constants.ts`). Over-budget drags refuse whole (never clipped) and defer
    large preview rebuilds via `StablePreviewDelay` (`100 ms`).
  - Loose equipment and decor support single-axis line placement
    (`supportsLinePlacement` in `app/store/catalog.ts`, spacing `0–6` blocks in
    `sim/lineSpacing.ts`, pitch arithmetic in `app/tools/geometry/linePlacement.ts`).
    Both `DeleteTool` (`B`) and `EquipmentTool` right-click/drag delete route all
    `isLineDeletable` pieces (`sim/lineDeletion.ts`, including `urinal`, `mirror`,
    `tunnel-fixture`, `tree`, `hanger`, `pillar`, `court`, `sign-bracket`, and
    `psd-end-cover`) through one shared straight-line teardown
    (`EquipmentTool.beginDeleteLine` / `startLineRemove`, matching Unity's
    `StationCellTool.BeginGenericLineRemove` and `StationModuleRuns.PlanGenericRemove`),
    fence/divider right-drag uses red 3D model previews (`setModulePreview`), starts
    dragging immediately on move without `LONG_PRESS_MS`, and locks to the clicked
    fence's cell/variant at step `1`, and `escalator`/`walkway`/`lift` right-click/drag
    reuse `DeleteTool.beginModuleSweep` (sweeping same-family banks in one undo frame
    while keeping single-click outer lift extension trims), while `sweep.ts` keeps
    full family parity (`delete-tool.test.mjs`, `sweep.test.mjs`).
  - Pressing `DeleteTool` (`B`) on a vertical face (`e`/`w`/`n`/`s`) of a solid
    structural cell (blocks, walls, half-walls, corners, wedges) locks the drag to
    that vertical section plane (`verticalRectCells` / `verticalDragCellCount` in
    `app/tools/geometry/cells.ts`, `CameraSystem.pickVerticalPlane`, `DeleteTool.ts`,
    `Viewport.tsx` off-wall move forwarding; Unity `StationCellPlanner.VerticalRectCells`
    / `VerticalDragCellCount` and `StationCellTool.cs` `TryRayVerticalCell` / `PlanDelete`),
    supporting `Shift` vertical diagonal lines, ray-plane projection across gaps or
    empty sky, `width × height` measure badges, and single-undo-frame commits
    (`delete-tool.test.mjs`, `StationCellToolTests`).
  - `PaintTool` treats `roof` modules as press–drag–release gestures (`RoofPaint.ts`
    `connectedRoofs` / `roofsInRect` / `paintRoofModules`): dragging projects onto the roof's horizontal
    plane (`z + 0.125` / `0.875` / `6.125` for thin plates), matches `z`, thin/variant
    family, and `plateSnap`, previews via `setModulePreview` (normalized so mixed
    finishes still batch, including full same-plane `surface` flood previews on hover,
    `refreshHover`, and press), and commits paint or right-drag erase in one undo frame
    while keeping click, `surface` flood, `pick`, and touch tap intact. Flat thin roofs
    also support independent underside materialization (`cfg.bottomFinish`, defaulting to
    `cfg.finish ?? DEFAULT_ROOF_FINISH`) when aiming at `-z` (`RoofModel.ts` splits
    top+sides and `roof-flat-bottom` into two single-material meshes only when they
    differ, keeping a closed 12-triangle 6-face volume across all tiers including Low).
  - Material painting exposes one collapsed `Tab`-cycling mode tile (`PaintFolder.tsx`
    with isometric `PaintModeArt` in `AttributeArt.tsx`) cycling `single` (`单块`) →
    `surface` (`整面`) → `volume` (`整块`). `LeftRail.tsx` derives the open nested submenu
    through `subMenuForTool(tool, moduleType, paintBase)` (`app/rail/helpers.ts`) so
    picking or switching a material finish (in both Web and Unity) collapses the prior
    finish's drawer and opens `paint:<baseFinishId>` while still letting a second click on
    the active tile toggle it closed (`PaintFolder.tsx`, guarded by `rail-families.test.mjs`). Horizontal and vertical `surfaceRegion`/`surfaceRegionProgressive`/`fillSurface`
    (`build/model/Paint.ts` `sharedFaceEdgeOpen`) and Unity `StationFinishEdits.FloodRegion`/
    `FloodRegionProgressive` (`SharedFaceEdgeOpen`) require an open shared cell edge
    (`shapeContains` / `StationCellRules.Contains`, honoring stair/escalator slope cuts and
    inset thin-wall T-junctions) so ceiling, floor, and wall floods never cross sealed 45°
    `tri-plan`, `half-wall`, corner, or compound-cut partitions; when rotated `plan` cells
    exist on `cz` or the occluding course `cz + step[2]` (e.g., `z = 0` virtual street
    ceilings over 1 m-thick angled `z = -1` underground walls), horizontal floods track
    clipped exposed polygon fragments (`HorizontalFragment` / `horizontalFragmentsShareEdge`)
    per cell and accept optional `hitPoint` (`hitWorldX`/`hitWorldY` via `PaintTool`,
    `paintPreviewWorker`, and Unity `StationPaintTool.ResolveHitXY`) so straddling-wall
    anchors seed only the pointed side without leaking across angled walls (`custom-orientation.test.mjs`,
    `StationCustomOrientationTests`). `EquipmentTool` forwards `st.buildAxis`/`axis` to
    `scene.setGhost` so blocked-cell red ghosts rotate with angled fence drags. `volumeFaces` /
    `fillVolume` (Unity `VolumeFaces` / `StationPaintMode.Volume`) greedily extrude the
    nearest full-block rectangular cuboid vertically (stopping at air, slabs, or stepped
    layers), painting only exposed exterior faces and refusing non-rectangular XY
    footprints, virtual ground, suspended ceilings, and cut pieces. Both Web
    (`PaintTool.refreshHover` + `Viewport.tsx` `paintMode`/`paintFinish` effect +
    `GhostSystem.setMultiFaceGhost`) and Unity (`StationPaintTool` hover caches +
    `StationPlacementPreview.ShowFaces`) preview full `整面` and `整块` targets on hover
    and refresh immediately on `Tab`. All paint gestures (drag rectangles, `整面` floods,
    and `整块` volumes) enforce the shared `MAX_PAINT_CELLS = 30_000` (`MaxPaintCells`,
    large enough to cover the entire Tianhe Park `-5 m` floor) hard cap and refuse whole
    (`over-limit` / `drag_area_too_large`) when exceeded, while `整面` over-limit refusals
    return/flush and color every explored cell (`limit + 1`) red instead of a single cell.
  - `store`, `toilet`, and `office` are room-purpose zone paints (`Cell.room`) applied
    via `ZoneTool`; buildable `ticket` / `info` booth counters live in the Concourse
    folder (`ConcourseFolder.tsx`) and stand on the pointed block's floor (`facilityStandZ`).
    `isFloorCell` (`build/model/Zones.ts`) matches `render/ceilingCells.ts`: `suspended-ceiling`
    is never floor, while `opening-ceiling` only excludes overhead plates (`z - floorBand(z) >= 3`)
    so upper-storey floor slabs above carved shafts stay zoneable; sloped `tri-upper` wedges are
    excluded while exposed flat-top `tri-lower` wedges remain zoneable; `openAbove` treats
    untouched virtual street at `GROUND_Z` (`!groundHoleReader`) as solid so buried `z = -1`
    basement wall tops stay non-floor; `zoneMapFloors` filters out `isUndergroundArtifactAtGround`
    (`painted-ground`, `finish.bottom`, or unshaped `wall`/`auto-wall` cells at `z = 0` with no
    explicit non-street zone or room) so B1 ceiling paint and wall courses do not project onto
    the `0 m` zone map; `zoneSurfaceLift`
    (`sim/zones.ts`) lifts zone overlay quads (`Viewport.tsx`), labels (`zoneRegionLabels`), and
    `ZoneTool` top-face ghosts (`GhostSystem.setFaceGhost(..., true)`) above raised/flat
    sidewalks, lawns, and road decks.
- **Immutable commits & undo:** Every document edit passes through
  `StationSlice.commit`, keeping up to `UNDO_MAX_FRAMES = 40` immutable snapshots
  sharing untouched records, clearing contact finishes (`clearContactFinishes`),
  syncing bridge piers (`syncBridgePillars`), and releasing retired `WeakMap` caches
  (`forgetDocumentCaches`). Presentation-only edits (`populationEdit`) keep
  `geometryVersion` unchanged and send `{ type: 'population' }` to the worker;
  structural edits on stations with `>= 20_000` records (`LARGE_WORKER_DOCUMENT`) send
  bounded `{ type: 'build-edit' }` deltas (`stationEdit`) when possible.

### 2. Persistence, Shipped Demos, Startup, and Tutorial

- **Save envelope (`persistence/save.ts`, `build/model/State.ts`):** `metro-save` v1
  (`SAVE_FORMAT`, `SAVE_VERSION = 1`, `GAME_VERSION = '0.2.0'`). `serialize` writes
  top-level `city`, optional `floors` (`FloorDef[]` when customized; omitted on default
  5 m ladders, while legacy saves without `floors` derive `1F = levelBase`), optional
  `activeLevel` (clamped integer metre open at save), and runs `repairGrid`; `parse`
  validates the envelope strictly (never
  partially loads), normalizes `d.city ?? d.cityStyle` (defaulting to `guangzhou`),
  `d.floors` (falling back to legacy `levelBase`), and
  optional `d.activeLevel` (`normalizeSavedLevel`),
  repairs off-grid coordinates via `toStateRepairing`, and reports `droppedCells` /
  `droppedModules`. `toStateFrom` also normalizes legacy numeric/string-typed module
  `cfg` scalars (coercing string-schema keys such as `line`, `name`, and module IDs to
  strings, `lines[].id` to strings, and numeric `track` `bridge`/`tunnel` flags to
  booleans before `syncBridgePillars`; guarded by `game/test/save.test.mjs`).
- **Shipped demos (`data/reference-station.ts`):** `EXAMPLE_STATION_IDS = ['zoo',
  'tanwei', 'tianhe']` (`demo-station.json`, `tanwei-station.json` — shipping custom
  `floors` with `B2:-11, B1:-5, 1F:1, 2F:6, 3F:11, 4F:15` and `activeLevel: 1` — and
  `tianhe-station.json`), returned via `structuredClone` and booted cold at
  `DEFAULT_SIM_TIME` (`06:30`, `warmup: 0`, `REFERENCE_BOOT`). Refresh saves with
  `node tools/bake-demo-station.mjs <file.metro.json> [out.json]` (which preserves each
  save's authored `floors` and `activeLevel` on `StationData` for both
  `StationSlice.loadReference` and `tools/unity-parity/export-station-documents.mjs`).
- **Floor height editor (`app/ViewCube.tsx`):** Drag-only full-range `-40..+30 m`
  vertical ruler showing all 15 floor labels at uniform width/height (no scrollbar),
  with 1 m minimum push/squeeze (`moveFloorWithPush`, partitioning underground `<= -1 m`
  and above-ground `>= 0 m` at `0 m`) and one-time station commit on Apply or menu close.
- **Startup, Start Screen & autosave (`main.tsx`, `WebStartScreen.tsx`, `boot.tsx`, `autosave.ts`, `demoRoute.ts`):**
  - Query flags `?capture-*` boot minimal capture modules for concept art and menu
    thumbnails without loading the full game.
  - Phone/tablet viewports (`isMobileMode`) mount `MobileNotice` without downloading
    the Three.js bundle until the user opts in.
  - Plain game roots (`/game/`, `/game/en/`, dev `/` and `/en/`) mount the lightweight
    `WebStartScreen.tsx` (bypassed on demo deep links, `/lab`, `/benchmark`, and
    `?skipStartScreen=1`) over a model-free theme-matched `.webStartBackdrop`
    (`blueprint`, `site`, `studio`) and dismiss `#game-loading` immediately—keeping
    Three.js, `SceneRenderer`, the worker, `store.ts`, and `reference-station.ts`
    deferred in `boot.tsx` (`exampleStationIds.ts` + `exampleStationMeta.ts` keep
    route/demo metadata lightweight, and `readWebAutosaveSummary` checks
    `metro-game.autosave.v1` (`SaveFileV1`: `format: 'metro-save'`, `formatVersion <= 1`,
    `static.cells`, top-level `name`/`nameEn`) without importing `persistence/save.ts`). Shares
    `startScreenState.ts`, `StartScreenSettings.tsx`, `StartScreenCredits.tsx`,
    `CloseConfirmDialog.tsx`, and `start-screen.css` with Unity (`game/test/start-screen.test.mjs`).
    `StartScreenCredits.tsx` stays lightweight (zero Three.js/`store.ts`/station JSON imports)
    and adds the `制作名单` / `Credits` menu action (`start_credits`), listing creator `Erikaze`,
    `制作协力` / `Production Assistance` (`Claude`, `DeepSeek` [including `V4.1 Flash`, `1017`, `1214`],
    `Gemini`, `GPT` sorted alphabetically with matching 256×256 MIT WebP portraits statically imported
    from `game/src/assets/credits/` alongside `ATTRIBUTION.txt` — no `xx娘` / `-chan` labels
    or `角色立绘` row in UI), and `MUSIC_TRACKS`. In-game,
    `TopBar.tsx` exposes a back-to-main button (`onReturnToStartScreen`) and `Escape`
    runs the non-leaking chain (`cancelActiveDrag` → `moveDraft` → `pickDraft` →
    `select` tool → clear selection → save-first `CloseConfirmDialog` back to
    `WebStartScreen`).
  - Demo links (`/game/zoo`, `/game/tanwei`, `/game/tianhe`, plus `/en/` twins) bypass
    the start screen, load directly before autosave, replace the URL to `/game/` or
    `/game/en/`, and initialize the worker once.
  - Continuing an autosave (or direct boot via `?skipStartScreen=1`) restores
    `metro-game.autosave.v1` if valid (via `readAutosaveEntry`),
    otherwise opens an empty station; loads, demos, and autosave restores open at
    `openingLevel(station, savedLevel)` — the depth level recorded in `activeLevel` at
    save, defaulting to `0 m` when absent. Autosave
    flushes committed `version` changes and level-only `activeZ` switches on an existing
    stored autosave (recording the live `activeZ`) every
    `AUTOSAVE_INTERVAL_MS` (`300_000 ms`,
    5 min) plus `pagehide`/`visibilitychange`, and invalidates immediately on
    `stationEpoch` changes. Every station load (`loadFromText`, `newStation`,
    `loadReference`, and Web autosave restore) applies `resetStateForStation`
    (`StationSlice.ts` + `INITIAL_TOOL_STATE`/`INITIAL_RAIL_STATE`/`INITIAL_PAINT_STATE`/
    `INITIAL_VIEW_STATE`/`INITIAL_SIM_STATE`), resetting `tool`/`previousTool` to `select`,
    clearing `moveDraft`/`pickDraft`/sign-editor state/selection/notice, resetting every
    per-station view toggle, overlay, cutaway, section azimuth/offset, exploded mode,
    passenger eye-view, floating panel, simulation playback/speed/metrics/history, and
    `CameraSystem.resetForStation()` (discarding `savedEditorView`/eye-view/`orthoZoom`/keys
    before `goHomeView` + `zoomBy(2/3)` in `Viewport.tsx`), while resetting `LeftRail.tsx`,
    `Inspector.tsx`, `ViewCube.tsx`/`DepthRail`, and `AppShell.tsx` panel state on
    `stationEpoch` changes while preserving player preferences
    (`game/test/load-reset-tools.test.mjs`).
- **Interactive tutorial (`app/windows/tutorial/`):** Persists step/hidden state in
  `metro-game.tutorial.v1` and auto-disables on `/benchmark` routes. The dimming
  overlay leaves pointer, wheel, orbit, and keyboard shortcuts live; practice steps
  (`block`, `delete`, `rail`) reveal the canvas only after the tool is selected during
  that step.

### 3. React 19 Shell, Bilingual i18n, and `metro-game` Worker

- **App shell & worker seam:** `app/store/Store.ts` composes 12 Zustand slices with
  zero sim logic. High-frequency worker frames flow through `setFrameHandler`,
  `subscribeFrame`, `setDensityHandler`/`replayDensityHandler`, and `setRouteHandler`
  directly into `Viewport` / `ExplodedView` without re-rendering React panels.
  `StationHost` / `stationHostBridge.ts` let the shared React UI delegate document
  ownership to Unity (`metro-unity-ui`).
- **Shortcuts & dialogs (`AppShell.tsx`, `rail/helpers.ts`, `topbar/`):**
  - `B` (delete), `P` (pick), and `M` (move) toggle back to `previousTool`.
  - Build-rail folders are grouped into 5 non-clickable sections (`RAIL_SECTIONS`:
    Core/基础, Facilities/设施, Rooms/房间, Exterior/站外, Brushes/笔刷) covering 18
    single-concept folders bound to `Shift+1..0,-=,Q..Y` (`RAIL_FOLDERS` /
    `RAIL_SHIFT_LADDER` via `shiftKeyFromEvent` in `app/rail/helpers.ts`, rendered
    directly through `RAIL_SECTION_LABEL_KEYS` / `RAIL_FOLDER_LABEL_KEYS` so dedicated
    `rail_*` keys never collide with zone/room/item labels, with store-grouped `Shops`
    families, standard/giant `Advertising` billboards, collapsed `.inlineRow`
    expansion stacks, and portal `TileHoverCard` ground/wall/ceiling (`地面`/`墙面`/`天花板`,
    via `surface_*` keys) + snap hints from `app/rail/placementInfo.ts`); inspector folders use
    `Alt+1..4` (`INSPECTOR_FOLDERS`). `PickTool` (`adoptPickedSuspendedCeiling`) also arms the
    `block` tool in `suspendedCeiling` (`吊顶`) mode when picking a suspended-ceiling cell.
  - Structure folder (`roof`, `pillar`) parent tiles in `TileGrid.tsx` keep blueprint
    line icons (matching `__tunnel` in `RailFolder.tsx`), while `VariantMenu.tsx` renders
    real 132 px 3D PNG thumbnails (`moduleThumbnail(m.id, city)`) for every variant
    family including roof and pillar variants. In `moduleThumbnails.ts`, menu-thumbnail
    mode (`!elevations`) samples pillars at a compact `3 m` section height (keeping
    `STOREY_HEIGHT` for concept-art views) and frames roof, pillar, and tunnel-lining
    thumbnails tightly at `r * 0.99`. Whenever adding new palette variants (e.g.
    `electrical-cabinet-*`), run `npm --prefix game run build`,
    `node tools/render-menu-thumbnails.mjs`, `npm --prefix game run build`, and
    `npm --prefix game run build:unity-ui` so `game/public/module-thumbnails/` and
    `index.json` stay in sync (verified by `menu-thumbnails.test.mjs` and
    `unity-preview-pipeline.test.mjs`). Unity inherits these previews automatically via the
    shared React UI shell (`game/dist-unity-ui`).
  - Station-name calligraphy (`站名`) exposes 18 hands regardless of city style (6
    classic hands plus 12 bundled SIL OFL 1.1 `.ttf` fonts under
    `src/assets/fonts/calligraphy/` wired via `src/calligraphyFonts.css` and
    `sim/calligraphyFonts.ts` `calligraphy-fonts/2`) as single font tiles
    (`calligraphy-<style>`) with a merged `Tab`-toggled `横排`/`竖排` orientation tile
    (`calligraphyAxis`, `CalligraphyAxisArt` cross-bar glyph) in `ActionRow.tsx`;
    `parseCalligraphyPaletteId` preserves legacy `calligraphy-<style>-<h|v>` IDs and
    saved `cfg.style`/`cfg.axis`.
  - Turnstiles (`gate`, `gate-new`) expose two `ActionRow.tsx` attribute tiles in
    `builderAttributes.ts`: `Tab`-cycled travel direction (`gateDir`: `both` 双向 /
    `in` 正向 / `out` 逆向, `DirectionArt`) and `Shift+Tab`-toggled lane vs fence
    style (`gateDoor`: `lane` 门扇 / `fence` 围栏) rendered with real 12-city 132 px
    3D PNG thumbnails (`gate`, `gate-new`, `gate-fence`, `gate-new-fence` via
    `GATE_FENCE_THUMBNAILS` in `moduleThumbnailAssets.ts`, `moduleThumbnails.ts`,
    and `tools/render-menu-thumbnails.mjs`). `PickTool` and `toolAdapter.ts`
    preserve both `gateDoor` and `gateDir`.
  - Escalators (`escalator`) and moving walkways (`walkway`) expose their `玻璃`/`钢板`
    balustrade style tile (`balustradeStyle`) in `builderAttributes.ts` with
    `visual: 'balustrade-style'`, rendered in `ActionRow.tsx` via `BalustradeStyleArt`
    (`app/rail/shared/AttributeArt.tsx`) as distinct sloped vs level side-elevation
    glass/steel glyphs matching `LiftStyleArt`.
  - Staircases (except `stair-block`) render their `升降椅` (`stairLift`: `none`/`left`/`right`)
    action tile in `ActionRow.tsx` with baked 132 px 3D PNG thumbnails
    (`stair-lift-none`, `stair-lift-left`, `stair-lift-right` via `STAIR_LIFT_THUMBNAILS`
    in `moduleThumbnailAssets.ts`, `moduleThumbnails.ts`, and `tools/render-menu-thumbnails.mjs`).
  - Structure has eight top-level tiles. The Block tool places individual cut
    courses, and the Wall tool exposes full blocks, thin walls, thin corners,
    and wedges for storey-height columns and runs. Use the shared `CUT_MODES`
    and `ActionRow` controls. R rotates the cut and Tab cycles wedge variants
    or positions a thin corner. Keep Web `WallTool` and Unity `StationCellTool`
    preview and commit in sync.
  - `triKind` cycles upper, lower and plan wedges. The `tri-plan:<side>` save
    tag describes a vertical prism with triangular X–Y caps. Its diagonal uses
    the east/west finish slot from the picker's X-axis tie rule. Keep picking,
    paint overlays, contact cleanup and both meshers in agreement.
  - Bake Structure, Rail, View, Tool, and Zone thumbnails through `moduleThumbnails.ts` (`viewThumbnails.ts` for the 12 RHS `视图` tiles `VIEW_THUMBNAILS`, `toolZoneThumbnails.ts` for the 4 `工具` tiles `TOOL_THUMBNAILS` and 9 `分区` tiles `ZONE_THUMBNAILS` composing real in-game `buildModule` props on zone-tinted slabs) and
    `tools/render-menu-thumbnails.mjs`. Render a single block for each wedge,
    use the thin roof plate and thick pillar for family tiles, and use a platform
    section with screen doors, the circular tunnel, and a bridge track section
    for the three Rail parent tiles. Verify the generated PNG index with
    `menu-thumbnails.test.mjs` and package the same assets with the Unity UI.
  - Builder size tiles are one shared ladder: `moduleBuilderAttributes` in
    `app/store/builderAttributes.ts` names every 2–7-option width/length/height
    with `sizeScaleLabel` from `sim/scaleLabels.ts` (窄/宽, 短/长, 矮/高 plus the
    超/极 rungs; clamps non-finite indices safely to `0`), and the 7-rung 间隔 tile in `sim/lineSpacing.ts` reads the same
    ladder. Never hand-write a scale or append metres to a tile; the
    dimension mark carries the exact size. Guard it with
    `builder-attributes.test.mjs`, `decor-line.test.mjs`, and `pick-tool.test.mjs`
    (which also verifies `PickTool.adoptPickedModule` normalizes omitted `w`/`d`/`cfg` fields from Unity saves without producing `NaN` or invalid i18n keys).
  - Both the standalone web shell (`app/boot.tsx`) and Unity shell (`unity-ui/main.tsx`) wrap their root trees in `app/UiErrorBoundary.tsx` so a render exception shows a bilingual recovery banner instead of unmounting the app.
  - All station-replacement flows — New Station (`NewStationButton` / `Ctrl+N`),
    Example Stations (`ExampleStationsButton` card click / `Ctrl+Shift+N`), and
    Open Save (`TopBar` / `FileButtons` / `Ctrl+L`) — open the shared
    `ReplaceStationDialog` save-first confirmation modal before replacing the
    current station (across both Three.js and Unity builds).
  - `SettingsMenu.tsx` houses the continuous `75%–150%` UI scale slider
    (`UiScaleSetting.tsx` + `uiScale.ts`, resolution-based auto defaults with one-click
    reset, live `--ui-scale` zoom on UI chrome only while keeping 3D canvases 1:1 and
    counter-scaling `.settingsDropdown` during drag; paired with `AntiAliasingSetting`
    on Unity), a paired slider row directly beneath UI scale for **Model Detail**
    (`Low` / `Balanced` / `High`, drag-preview + commit-on-release with `#game-loading`
    unload/reload) and **FSR 1.0 upscaling** (`Off` / `Ultra` / `Quality` / `Balanced` /
    `Performance`), 4 audio sliders, 4 square tiles (Tutorial — moved from `TopBar.tsx`,
    Benchmark — moved from the settings heading, Edge Scrolling, Anonymous Stats Sharing),
    and 4 action tiles (restart, report issue to `/stats[/en]/report`, language toggle via
    `switchLanguageWithLoading` in `gameLoading.ts`—shared with step-0 `Tutorial.tsx` so
    `#game-loading` paints before React re-renders and localized 3D signage rebuilds, UI
    theme cycling `blueprint`/`site`/`studio`).
- **Bilingual i18n (`sim/i18n.ts`, `sim/i18n/messages.ts`, `app/i18n.ts`,
  `app/languageRoute.ts`):**
  - All built-in UI, notice, and decal strings live in `sim/i18n/messages.ts`
    (verified by `npm run audit:i18n`). Use `msg()` for canonical Chinese data/notices,
    `t()` for active UI, `translate()` at presentation boundaries, `tForLanguage()` for
    fixed-locale output (guarded via `Object.hasOwn` so unknown or undefined keys fall back safely instead of throwing), and `printed_*` keys for fixed English captions on bilingual
    signs.
  - Locale stays out of saves and worker state; `/game/` defaults to `zh-CN`,
    `/game/en/` defaults to `en`, each route persists its own override in
    `metro-game.language.<routeLocale>`, and `/benchmark[/en]` stays isolated from
    main-game storage.
  - English station-name and sign-text inputs use Primary/Secondary labels without
    swapping authored fields (`SIGN_TEXT_MAX = SIGN_TEXT_EN_MAX = 24`). Ensure
    translated labels wrap cleanly without hidden overflow.
- **Cloudflare Worker (`game/worker/index.js`, `game/wrangler.jsonc`):** Claims
  `stationdesigner.com/game` and `/game/*` (`ASSET_PREFIX = "/game"`), strips the
  prefix before `env.ASSETS.fetch`, issues canonical `308` redirects for directory vs
  client routes (`/lab`, `/zoo`, `/tanwei`, `/tianhe`, `/benchmark`, `/benchmark/en`),
  aliases `/en/` and `/benchmark/` relative assets back to root assets, and falls back
  to `/` for extensionless client routes.

### 4. Custom Orientation (`buildAxis`), Multi-Angle Joins, and Quick Build

- **Global build axis & direction switcher (`ViewCube.tsx`, `AppShell.tsx`, `ToolSlice.ts`, `sim/blockAxis.ts`, `sim/buildDirections.ts`, `sim/blockPlans.ts`):**
  The `ViewCube` **建造方向** slider rotates the construction grid around the tile corner
  at `(0, 0)` (`gridPoint(u, v)`) across `0°..89°` in 1° steps across all tools and view
  modes. `stationDirections` collects active grid angles from solid cells and modules,
  exposed as quick-select angle chips and `<`/`>` cycle buttons in `ViewCube.tsx` plus the
  `` ` `` / `` Shift+` `` (`Backquote`) shortcut (`ToolSlice.cycleAxis`, zero undo frames).
  `persistence/save.ts`, `autosave.ts`, `StationSlice.ts`, and `boot.tsx` persist optional
  `SaveFileV1.buildAxis` only when that angle is in use by the station. Oriented cells
  store exact world footprints on `Cell.plan` (preserving legacy centre-pivot saves on
  reload) and trimmed fragments on `Cell.patches` via reversible 3-shear integer addressing
  (`axisAddress`), while oriented modules store `cfg.axis` (and `cfg.wallFace` /
  `cfg.bracketFace` for wall-mounted pieces). `app/tools/geometry/editFrame.ts`
  (`editFrame`) preserves an existing oriented cell's local axes during subsequent
  drags even after `buildAxis` changes.
- **Full orientation parity, mitred walls & grid-scoped erasure:** Every structure, cut
  shape (`half`, `corner`, `cuts`, `tri-upper`, `tri-lower`, `tri-plan`), auto-wall ring
  (`build/model/WallProfiles.ts` offsetting exact perimeters with mitred concave corners and
  beveled acute notches; `floorPreviewDelta` in `Floors.ts` previewing newly exposed
  threshold floors while hiding old walls), manual `G` wall runs (`build/model/ManualWall.ts`
  mitring free ends around centreline intersections and stopping flush against through
  walls, shared by preview and commit), paint/roof-paint flood, pick/move/undo,
  wall-mounted/freestanding/ceiling/hanger/fence/tactile/curtain/door/roof/outdoor-surface
  prop, vertical equipment (`escalator`, `walkway`, multi-flight `stair`, `lift`, and `booth`
  using `orientedModuleCell`/`orientedModulePoint`, premultiplied world-+Z yaw in
  `render/models.ts` for pitched belts, `SlopeCut` meshing inside `chunkMesher.ts`
  `emitPlanCell`, and `RampJoinModel.ts` same-axis caps), world-center track-bed stripping
  for oriented platform-edge cells (`clearTrackBedCells` in `State.ts`, `commitTrackRaw` in
  `rail.ts`), SAT OBB collider, walking graph, angled gate/queue, staff/activity stop, Walk Mode
  collision/riding, rotated contact shadow, CCTV, audio occlusion, and night light works
  identically at any angle (`0°..89°`) and joins seamlessly across angle boundaries with
  zero internal seams or street gaps (`custom-orientation.test.mjs`,
  `diagonal-joins.test.mjs`, `build-directions.test.mjs`). Erasure stays scoped to the
  pressed grid (`removalAxis` in `Cells.ts`, axis-matched `sameSweepFamily`/`sweepThrough`
  in `sweep.ts`, `eraseAxis` across `DeleteTool`/`BlockTool`/`WallTool`/`EquipmentTool`/
  `ForestTool`/`TactileTool`/`TileEquipmentTool`), and clicking a split wall column removes
  only the connected island on the pressed side (`app/tools/geometry/erase.ts`
  `eraseSelection`).
- **Quick Build & crossover switch (`build/quick{Platform,Snap,Template}.ts`, `app/quick/*`, `app/tools/QuickTool.ts`):**
  The prefab platform/extension/passage generator, tangent turnouts, portal snapping,
  handles, and `quick-build.test.mjs` remain in the codebase, while the `快速建造`
  palette button in `app/rail/folders/RailFolder.tsx` is hidden behind
  `const SHOW_QUICK_BUILD = false` (`showQuickBuild = SHOW_QUICK_BUILD && !host`). When a
  track with `crossoverBranches` is selected, `RailFolder.tsx` displays the straight/cross
  switch controls (`switchActions`) above the rail tile grid.

### 5. City Identity and Audio

- **City styles:** Twelve cities (`guangzhou` default, `shenzhen`, `shanghai`,
  `beijing`, `chengdu`, `chongqing`, `wuhan`, `nanjing`, plus reference-wayfinding
  cities `tianjin`, `hangzhou`, `xian`, `zhengzhou`) control new-line palettes,
  new-exit naming, train marks, entrance canopies/headers, guideposts, wayfinding
  signs (plus per-face background colours via `SignBgPicker`), platform TVs (PIDS),
  PSD panels, TVMs, classic/modern turnstiles (with primary-line colour coupling on
  designated cities), lazy-decoded network maps, and 17 cached city menu PNGs per
  non-Guangzhou city. See [references/city-styles.md](references/city-styles.md).
- **Audio:** `app/gameAudio.ts` (Web Audio SFX + speed-scaled spatial ambient beds),
  `app/ambientPlayback.ts`, `app/gameMusic.ts` (single-element streaming music), and
  `app/audioSettings.ts` manage four local volume channels outside station state and
  undo history. See [references/audio.md](references/audio.md).

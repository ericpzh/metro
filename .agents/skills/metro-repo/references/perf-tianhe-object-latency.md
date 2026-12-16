# Tianhe Park Object Placement, Movement & Pick Latency Matrix

Real-click end-to-end **placement**, **movement** (Move pickup + +1 m Move commit/relocation), and **pick** latency measured on **Tianhe Park (`tianhe`, 149,635–151,852 cells, 76,435–76,438 modules, 3 lines, 4 booths)** across every placeable object family (including all 5 rooms, 3 fare zones, 8 structural/cut modes, rail/tunnel/bridge, security screening, reflective wall mirror, vending/ATM, lawns, and all equipment & decor variants — **108 canonical cases**) under both **Paused (`0×`)** and **Live Peak Rush (`1×`, Mon 08:00 AM)** simulation speeds.

> All runs execute serially on hardware GPU (`NVIDIA GeForce RTX 4080 SUPER`, `Intel Core i7-14700KF`, `64 GB RAM`, `1600×900`, `high` detail/quality, `native` FSR, `1.0` render scale, default `4×` MSAA desktop) using real pointer events (`CDP Input.dispatchMouseEvent`) and undo cleanup between every object so each measurement hits untouched Tianhe Park. Raw captures live in `.preview/perf/tianhe-object-latency/raw/` alongside `summary.json` and `matrix.csv`. **Unity WebGL is deprecated from performance analysis.**

## Test Environment & Baseline

| Build | Speed | Commit | Runtime / Scripting / GPU | Canvas | Baseline FPS | Frame ms | OK / 108 | Local / Fallback | Unsupported / OOM |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| **Unity Desktop (.exe)** | Paused (0×) | `b08858a8` (`build-20261215073825262`) | Unity 6000.6.8f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 138.1 | 7.24 | 106 / 108 | 106 / 0 | 0 / 0 |
| **Unity Desktop (.exe)** | Live (1×) | `b08858a8` (`build-20261215073825262`) | Unity 6000.6.8f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 137.5 | 7.27 | 106 / 108 | 106 / 0 | 0 / 0 |
| **Web (Three.js)** | Paused (0×) | `018daec0` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 13.8 | 72.28 | 108 / 108 | 62 / 46 | 0 / 0 |
| **Web (Three.js)** | Live (1×) | `018daec0` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 11.9 | 84.33 | 108 / 108 | 64 / 44 | 0 / 0 |

## Timing Boundaries

- **Trigger anchor (`t0`)**: Anchored to the exact input event that triggers the commit — `pointerdown` for single-press tools (e.g. gates, benches, ramps, rails, signs) or `pointerup` for drag/run/surface tools (e.g. rooms, zones, blocks, walls, fences, tactile, floor marks, roofs, roads, sidewalk/lawn) — so synthetic drag hold time is never charged as latency.
- **Unity Desktop (`.exe`)**:
  - **Place Present (`ms`)**: Native C# `Stopwatch` elapsed time from `StationGameHost.BrowserCommand` entry to `first-frame-presented` (`WaitForEndOfFrame` after URP `endCameraRendering`). This is the exact host click-to-rendered duration.
  - **Place Click→Reply (`ms`)**: Browser/WebView2 `pointerdown`/`pointerup` to `commit` message received in React shell (includes IPC round-trip + JSON serialization; noticeably exceeds `Place Present` only when `delta: false` sends a full-save payload over IPC).
  - **Pick (`Ack / UI`)**: Two numbers separated by `/` — **Host Ack (`ms`)** (`pointerdown` → Unity `ack` reply; Unity updates the 3D selection highlight / lifted ghost on the next frame) and **UI Adopt (`ms`)** (`pointerdown` → React shell reflects `carried` / `pick` / `selectionKey`; `stationBridge.ts` `reduce()` folds `payload.edit` immediately on `kind === "ack"`).
- **Web (Three.js)**:
  - **Place Render / Present (`ms`)**: `pointerdown`/`pointerup` → completion of the first post-commit `WebGLRenderer.render()` call (includes synchronous Zustand commit, `useLayoutEffect`, `SceneRenderer.setStation` chunk/module/batch update, and WebGL draw submission) and the subsequent `requestAnimationFrame` swap (`Present`).
  - **Pick (`Render / Present`)**: `pointerdown` → first post-pick `WebGLRenderer.render()` completion (includes synchronous Zustand state adoption + `setMovingModule` / `setSelection`) and subsequent `requestAnimationFrame` swap.

## Overall Latency Summary (All Supported Objects)

_Target SLA: **P50 ≤ 100 ms**, **P90 ≤ 500 ms**, **Max ≤ 1,000 ms**._

| Build | Speed | Place P50 (ms) | Place Mean (ms) | Place P90 (ms) | Place P95 (ms) | Place Max (ms) | SLA | Local-Only P50 (ms) | Fallback P50 (ms) | Move Pick P50 (ms) | Move Drop P50 / P90 / Max (ms) | Eye/Sel Pick P50 (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| **Unity Desktop (.exe)** | Paused (0×) | 16.4 | 27.6 | 51.0 | 64.6 | 223.9 | PASS (106/106) | 16.4 | — | 11.7 | 26.1 / 52.5 / 71.3 | 8.5 |
| **Unity Desktop (.exe)** | Live (1×) | 22.4 | 30.6 | 52.5 | 68.0 | 173.9 | PASS (106/106) | 22.4 | — | 12.1 | 32.4 / 56.7 / 71.6 | 10.3 |
| **Web (Three.js)** | Paused (0×) | 317.5 | 432.9 | 875.9 | 1176.8 | 1455.2 | MISS | 280.5 | 603.8 | 266.1 | 220.5 / 534.6 / 942.3 | 50.8 |
| **Web (Three.js)** | Live (1×) | 321.5 | 411.6 | 890.6 | 1274.5 | 1488.0 | MISS | 257.8 | 604.5 | 227.6 | 298.1 / 562.6 / 973.4 | 54.4 |

## Key Findings & Bottleneck Diagnosis

1. **Unity Desktop (`.exe`) local delta coverage & tail**: **106/106** supported objects stay on the local retained-view path (**0** full fallbacks) with P50 **16.4 ms** (0×) / **22.4 ms** (1×), P90 **51.0 ms** / **52.5 ms**, and Max **223.9 ms** / **173.9 ms**.
2. **Move & pick latency (Unity Desktop)**: Real-click host `ack` is **8.5 ms** (0×) / **10.3 ms** (1×) median for Eyedropper/Select and **11.7 ms** / **12.1 ms** for Move pickup (React UI adoption: **47.4–47.4 ms**). Actual **+1 m Move commit/drop** across **76** movable objects (**76** local / **0** fallback) achieves P50 **26.1 ms** (0×) / **32.4 ms** (1×), P90 **52.5 ms** / **56.7 ms**, and Max **71.3 ms** / **71.6 ms**.
3. **Unity placement refusals & parity**: `exit-doorway-1` (refused: exit-below-ground), `psd-end-cover` (refused: floor).
4. **Web (Three.js, `018daec0`)**: **108/108** objects succeed with click→render P50 **317.5 ms** (0×) / **321.5 ms** (1×) — down **49× / 47×** from `15,478.7 / 15,077.8 ms` in `b8f775b1` after the independent 3-tier LOD architecture eliminated the `CctvMonitorSystem` `hideUI` double-rebuild regression — P90 **875.9 ms** / **890.6 ms**, P95 **1,176.8 ms** / **1,274.5 ms**, and Max **1,455.2 ms** / **1,488.0 ms** (slowest cases: `road` `1,455 / 1,275 ms`, `room:toilet` `1,432 / 1,435 ms`, `room:office` `1,369 / 1,414 ms`, `zone:unpaid` `1,367 / 1,401 ms`, `bridge` `1,221 / 1,315 ms`, `room:store` `1,177 / 1,488 ms`). Move pickup is **266.1 ms** (0×) / **227.6 ms** (1×), **+1 m Move commit/drop** across **77** movable objects is P50 **220.5 ms** (0×) / **298.1 ms** (1×) (down **72× / 52×** from `15,859 / 15,584 ms`; P90 **534.6 / 562.6 ms**, Max **942.3 / 973.4 ms**), and Eyedropper/Select pick is **50.8 ms** (0×) / **54.4 ms** (1×).
   - **Remaining Web bottleneck**: Concourse/platform edits no longer trigger `~16 s` full-station `BatchedMesh` rebuilds (`300 / 299 ms` P50 vs `359 / 407 ms` away from monitors), and multi-level vertical modules (`escalator` / `lift` / `stair-*`) dropped from `4.5–6.0 s` to `665–883 ms`. Remaining `~300–1,488 ms` latency is dominated by Web `setStation` chunk/module diffing (`~20–530 ms`) plus the slower `018daec0` baseline WebGL frame time (`72–84 ms/frame` on Tianhe High).

## Category Summary (Median Place / Median Eye-Sel Pick, ms)

| Category | Cases | Unity Exe 0× Place P50 | Unity Exe 0× Place Max | Unity Exe 0× Pick P50 | Unity Exe 1× Place P50 | Unity Exe 1× Place Max | Unity Exe 1× Pick P50 | Web 0× Place P50 | Web 0× Place Max | Web 0× Pick P50 | Web 1× Place P50 | Web 1× Place Max | Web 1× Pick P50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rooms (房间/亭) | 5 | 37.8 | 117.5 | 11.2 | 42.0 | 119.3 | 12.9 | 1176.8 | 1431.6 | 64.6 | 1414.4 | 1488.0 | 114.1 |
| Fare Zones (分区) | 3 | 37.4 | 43.7 | 10.1 | 41.3 | 47.3 | 14.9 | 1141.4 | 1367.4 | 145.5 | 1197.2 | 1401.1 | 146.3 |
| Structural & Roofs (结构/屋顶) | 15 | 43.1 | 50.9 | 11.8 | 46.1 | 57.3 | 10.6 | 564.0 | 875.9 | 127.1 | 408.8 | 897.7 | 90.9 |
| Rail / Tunnel / Bridge (轨道) | 3 | 126.4 | 170.4 | 9.0 | 131.1 | 173.1 | 16.2 | 765.1 | 1221.4 | 67.5 | 792.3 | 1315.3 | 57.1 |
| Equipment & Vertical (设备/扶梯/电梯/出入口) | 15 | 28.4 | 64.6 | 8.2 | 30.8 | 68.0 | 9.0 | 554.2 | 916.7 | 50.8 | 573.8 | 924.4 | 54.8 |
| Decor — Ceiling (吊顶装饰) | 13 | 9.9 | 51.5 | 9.3 | 11.3 | 53.7 | 9.8 | 286.8 | 771.4 | 43.4 | 296.6 | 605.7 | 91.2 |
| Decor — Wall (壁挂装饰) | 9 | 4.2 | 27.7 | 8.2 | 5.8 | 28.7 | 8.4 | 78.4 | 297.8 | 45.1 | 249.4 | 325.0 | 46.5 |
| Decor — Floor (地面装饰) | 33 | 14.8 | 18.4 | 8.1 | 20.9 | 27.3 | 10.7 | 290.0 | 603.8 | 47.2 | 292.2 | 571.0 | 48.6 |
| Decor — Outdoor (室外设施) | 12 | 12.4 | 223.9 | 6.5 | 18.2 | 173.9 | 12.0 | 342.7 | 1455.2 | 51.5 | 350.0 | 1274.5 | 53.9 |

## Complete 108-Object Placement Latency Matrix (ms, Click → Rendered)

_Unity columns show native C# `first-frame-presented` (`hostPresentMs`); Web columns show click → first post-commit `WebGLRenderer.render()` completion (`clickToFirstRenderEndMs`)._

| # | Object ID | Label | Category | Gesture | Unity Exe 0× | Unity Exe 1× | Web 0× | Web 1× | Unity Path / Fallback | Unity Top Stage (Paused) |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `room:ticket` | Ticket Booth (售票亭) | room | drag | 117.5 | 119.3 | 503.0 | 501.3 | `local` | `StationEdit.StageLocalWorld` (38 ms) |
| 2 | `room:info` | Info Desk (客服中心) | room | drag | 22.4 | 23.1 | 322.5 | 91.9 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 3 | `room:store` | Store Room Zone (商铺) | room | drag | 45.1 | 47.6 | 1176.8 | 1488.0 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 4 | `room:toilet` | Restroom Zone (卫生间) | room | drag | 37.8 | 42.0 | 1431.6 | 1435.3 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 5 | `room:office` | Office Room Zone (办公区) | room | drag | 37.7 | 41.9 | 1368.8 | 1414.4 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 6 | `zone:unpaid` | Unpaid Zone (非付费区) | zone | drag | 43.7 | 47.3 | 1367.4 | 1401.1 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 7 | `zone:paid` | Paid Zone (付费区) | zone | drag | 37.4 | 41.0 | 1141.4 | 1197.2 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 8 | `zone:none` | Erase Zone (无分区) | zone | drag | 36.8 | 41.3 | 1087.5 | 1109.6 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 9 | `block` | Block (方块) | structural | tap | 50.9 | 57.3 | 875.9 | 669.0 | `local` | `StationEdit.CellFinish` (25 ms) |
| 10 | `block/auto-walls` | Floor + Auto-Walls (自动墙) | structural | tap-hold | 43.3 | 46.1 | 860.8 | 637.1 | `local` | `StationEdit.CellFinish` (20 ms) |
| 11 | `wall` | Wall Column 4m (墙) | structural | tap | 44.9 | 48.3 | 857.4 | 897.7 | `local` | `StationEdit.CellFinish` (21 ms) |
| 12 | `half-wall` | Half Wall (半墙) | structural | tap | 43.9 | 47.0 | 564.0 | 341.4 | `local` | `StationEdit.CellFinish` (20 ms) |
| 13 | `half-corner` | Half Wall Corner (半墙角) | structural | tap | 43.1 | 46.9 | 339.6 | 336.1 | `local` | `StationEdit.CellFinish` (19 ms) |
| 14 | `tri-upper` | Upper Wedge (三角上) | structural | tap | 44.7 | 48.2 | 649.6 | 851.0 | `local` | `StationEdit.CellFinish` (21 ms) |
| 15 | `tri-lower` | Lower Wedge (三角下) | structural | tap | 43.5 | 47.0 | 318.1 | 330.5 | `local` | `StationEdit.CellFinish` (19 ms) |
| 16 | `suspended-ceiling` | Suspended Ceiling (吊顶) | structural | tap | 44.3 | 46.9 | 581.1 | 573.8 | `local` | `StationEdit.CellFinish` (20 ms) |
| 17 | `platform` | Platform Track (站台轨道) | rail | tap | 170.4 | 173.1 | 763.1 | 792.3 | `local` | `StationEdit.StageLocalWorld` (81 ms) |
| 18 | `tunnel` | Tunnel Extension (隧道) | rail | tap | 126.4 | 131.1 | 765.1 | 748.3 | `local` | `StationEdit.CommitLocalWorld` (47 ms) |
| 19 | `bridge` | Railway Bridge (轨道桥) | rail | tap | 106.4 | 107.1 | 1221.4 | 1315.3 | `local` | `StationEdit.CommitLocalWorld` (46 ms) |
| 20 | `pillar-slim` | Slim Pillar (细柱) | structural | tap | 17.8 | 21.3 | 310.6 | 296.4 | `local` | `StationEdit.CellFinish` (14 ms) |
| 21 | `pillar-thick` | Thick Pillar (粗柱) | structural | tap | 15.0 | 18.2 | 538.2 | 289.1 | `local` | `StationEdit.CellFinish` (11 ms) |
| 22 | `roof` | Roof Slab (屋顶板) | structural | tap | 26.4 | 29.6 | 147.6 | 369.7 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 23 | `roof-shell` | Roof Shell (无桁架屋顶) | structural | tap | 25.4 | 28.7 | 571.9 | 426.8 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 24 | `roof-truss` | Roof Truss (桁架屋顶) | structural | tap | 25.8 | 28.5 | 660.7 | 641.6 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 25 | `roof-tapered` | Roof Tapered Truss (锥形桁架) | structural | tap | 26.1 | 29.0 | 394.8 | 406.8 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 26 | `roof-canopy` | Roof Column Canopy (雨棚) | structural | tap | 26.5 | 29.6 | 358.8 | 408.8 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 27 | `gate` | Fare Gate Old (旧闸机) | equipment | tap | 28.4 | 30.8 | 554.2 | 573.8 | `local` | `StationEdit.CellFinish` (23 ms) |
| 28 | `gate-new` | Fare Gate New (新闸机) | equipment | tap | 20.2 | 23.3 | 311.6 | 366.3 | `local` | `StationEdit.CellFinish` (15 ms) |
| 29 | `fence` | Glass Fence (玻璃围栏) | equipment | tap | 16.3 | 20.1 | 65.9 | 74.1 | `local` | `StationEdit.CellFinish` (13 ms) |
| 30 | `fence-gate` | Fence Door (围栏门) | equipment | tap | 14.7 | 18.6 | 278.9 | 74.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 31 | `fence-steel-blue` | Blue Steel Fence (蓝钢围栏) | equipment | tap | 15.2 | 19.4 | 66.6 | 63.8 | `local` | `StationEdit.CellFinish` (11 ms) |
| 32 | `fence-iron` | Iron Fence (铁艺围栏) | equipment | tap | 19.6 | 22.7 | 279.6 | 73.6 | `local` | `StationEdit.CellFinish` (15 ms) |
| 33 | `escalator` | Escalator (扶梯) | equipment | tap | 64.6 | 68.0 | 710.6 | 703.9 | `local` | `StationEdit.StageLocalWorld` (28 ms) |
| 34 | `walkway` | Moving Walkway (自动步道) | equipment | tap | 39.3 | 50.6 | 83.3 | 84.6 | `local` | `StationEdit.StageLocalWorld` (16 ms) |
| 35 | `lift` | Lift / Elevator (电梯) | equipment | tap | 53.1 | 56.6 | 861.5 | 632.6 | `local` | `StationEdit.StageLocalWorld` (21 ms) |
| 36 | `stair-straight` | Straight Stairs (直跑楼梯) | equipment | tap | 45.3 | 54.9 | 883.4 | 924.4 | `local` | `StationEdit.StageLocalWorld` (25 ms) |
| 37 | `stair-block` | Stair Block (楼梯块) | equipment | tap | 44.7 | 48.8 | 542.5 | 344.2 | `local` | `StationEdit.StageLocalWorld` (22 ms) |
| 38 | `stair-left90` | Turning Stairs 90° (左转楼梯) | equipment | tap | 52.9 | 49.0 | 664.9 | 684.5 | `local` | `StationEdit.StageLocalWorld` (25 ms) |
| 39 | `exit` | Covered Exit (有棚出入口) | equipment | tap | 46.0 | 49.2 | 690.7 | 713.5 | `local` | `StationEdit.StageLocalWorld` (22 ms) |
| 40 | `exit-doorway-1` | Ground Doorway Exit (地面出入口) | equipment | tap | _refused_ | _refused_ | 649.8 | 671.5 | `refused` | — |
| 41 | `exit-virtual` | Virtual Exit (虚拟出入口) | equipment | tap | 24.4 | 28.6 | 916.7 | 890.6 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 42 | `sign-ceiling` | Overhead Sign (吊挂指示牌) | decor-ceiling | tap | 33.7 | 37.1 | 284.9 | 292.5 | `local` | `StationEdit.CellFinish` (12 ms) |
| 43 | `tv` | Single Ceiling TV (单面电视) | decor-ceiling | tap | 9.6 | 11.3 | 771.4 | 605.7 | `local` | `StationEdit.CellFinish` (5 ms) |
| 44 | `tv-double` | Double Ceiling TV (双面电视) | decor-ceiling | tap | 9.9 | 8.4 | 579.5 | 310.2 | `local` | `StationEdit.CellFinish` (4 ms) |
| 45 | `monitor-ceiling` | Ceiling Monitor (吊顶显示器) | decor-ceiling | tap | 22.9 | 24.4 | 277.5 | 76.3 | `local` | `StationEdit.CellFinish` (5 ms) |
| 46 | `clock` | Analogue Clock (指针时钟) | decor-ceiling | tap | 51.2 | 53.7 | 286.8 | 378.0 | `local` | `StationEdit.CellFinish` (46 ms) |
| 47 | `clock-digital` | Digital Clock (数字时钟) | decor-ceiling | tap | 47.1 | 49.0 | 286.9 | 296.6 | `local` | `StationEdit.CellFinish` (43 ms) |
| 48 | `cctv` | Bullet CCTV (枪机监控) | decor-ceiling | tap | 9.1 | 8.8 | 509.2 | 66.6 | `local` | `StationEdit.CellFinish` (5 ms) |
| 49 | `cctv-ptz` | PTZ CCTV (球机监控) | decor-ceiling | tap | 8.0 | 9.3 | 355.3 | 78.8 | `local` | `StationEdit.CellFinish` (4 ms) |
| 50 | `cctv-dome` | Dome CCTV (半球监控) | decor-ceiling | tap | 7.7 | 9.3 | 280.5 | 559.6 | `local` | `StationEdit.CellFinish` (4 ms) |
| 51 | `light-circular` | Circular Light (圆灯) | decor-ceiling | tap | 51.0 | 51.8 | 54.2 | 287.2 | `local` | `StationEdit.CellFinish` (9 ms) |
| 52 | `light-rectangular` | Strip Light (条灯) | decor-ceiling | tap | 51.5 | 52.5 | 53.6 | 56.2 | `local` | `StationEdit.CellFinish` (10 ms) |
| 53 | `vent` | Ceiling Vent (通风口) | decor-ceiling | tap | 5.4 | 7.2 | 273.4 | 346.6 | `local` | `StationEdit.CellFinish` (2 ms) |
| 54 | `hanger-roof` | Roof Hanger (吊顶挂架) | decor-ceiling | tap | 7.6 | 9.1 | 289.1 | 525.0 | `local` | `StationEdit.CellFinish` (4 ms) |
| 55 | `sign-wall` | Wall Sign (壁挂指示牌) | decor-wall | tap | 27.7 | 28.7 | 53.2 | 55.2 | `local` | `StationEdit.CellFinish` (6 ms) |
| 56 | `billboard-wide` | Billboard 16:9 (广告牌) | decor-wall | tap | 4.2 | 5.6 | 245.4 | 257.8 | `local` | `StationEdit.CellFinish` (1 ms) |
| 57 | `billboard-16x9-4m` | Large Billboard 4m (大型广告牌) | decor-wall | tap | 4.2 | 5.5 | 297.8 | 325.0 | `local` | `StationEdit.CellFinish` (1 ms) |
| 58 | `glass-2x2` | Wall Glass 2×2 (玻璃板) | decor-wall | tap | 5.4 | 6.5 | 78.4 | 86.7 | `local` | `StationEdit.CellFinish` (2 ms) |
| 59 | `calligraphy-wei-h` | Station Name Calligraphy (站名书法) | decor-wall | tap | 3.9 | 5.5 | 62.4 | 68.6 | `local` | `StationEdit.CellFinish` (1 ms) |
| 60 | `linemap-wall` | Wall Network Map (壁挂线网图) | decor-wall | tap | 4.2 | 5.5 | 241.3 | 249.4 | `local` | `StationEdit.CellFinish` (1 ms) |
| 61 | `monitor-wall` | Wall Monitor (壁挂显示器) | decor-wall | tap | 18.2 | 19.6 | 250.9 | 264.1 | `local` | `StationEdit.CellFinish` (5 ms) |
| 62 | `urinal` | Urinal (小便池) | decor-wall | tap | 3.8 | 5.8 | 62.7 | 69.5 | `local` | `StationEdit.CellFinish` (1 ms) |
| 63 | `mirror` | Wall Mirror 2×2 (壁挂镜) | decor-wall | tap | 6.7 | 9.2 | 52.9 | 271.4 | `local` | `StationEdit.CellFinish` (1 ms) |
| 64 | `tvm` | Ticket Machine (售票机) | decor-floor | tap | 15.2 | 20.7 | 340.1 | 74.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 65 | `vending` | Vending Machine (自动售货机) | decor-floor | tap | 16.1 | 20.9 | 572.5 | 571.0 | `local` | `StationEdit.CellFinish` (12 ms) |
| 66 | `vending-wide` | Wide Vending Machine (宽幅售货机) | decor-floor | tap | 16.9 | 22.5 | 603.8 | 400.0 | `local` | `StationEdit.CellFinish` (13 ms) |
| 67 | `atm` | ATM Machine (自动取款机) | decor-floor | tap | 15.2 | 21.1 | 338.3 | 73.3 | `local` | `StationEdit.CellFinish` (11 ms) |
| 68 | `xray-scanner` | X-Ray Baggage Scanner (安检机) | decor-floor | tap | 16.4 | 21.9 | 295.2 | 538.7 | `local` | `StationEdit.CellFinish` (11 ms) |
| 69 | `metal-detector` | Metal Detector Arch (安检门) | decor-floor | tap | 17.6 | 23.4 | 283.3 | 293.2 | `local` | `StationEdit.CellFinish` (12 ms) |
| 70 | `hanger-post` | Post Hanger (立柱挂架) | decor-floor | tap | 16.8 | 22.0 | 536.1 | 312.9 | `local` | `StationEdit.CellFinish` (13 ms) |
| 71 | `electrical-cabinet` | Equipment Cabinet (设备柜) | decor-floor | tap | 15.3 | 20.4 | 289.5 | 301.0 | `local` | `StationEdit.CellFinish` (10 ms) |
| 72 | `tactile-guide` | Tactile Guide (行进盲道) | decor-floor | tap | 8.6 | 9.9 | 65.3 | 72.6 | `local` | `StationEdit.CellFinish` (5 ms) |
| 73 | `tactile-warning` | Tactile Warning (提示盲道) | decor-floor | tap | 8.3 | 9.3 | 77.1 | 83.8 | `local` | `StationEdit.CellFinish` (5 ms) |
| 74 | `tactile-warning-strip` | Tactile Warning Strip (条状盲道) | decor-floor | tap | 8.0 | 9.3 | 72.5 | 83.6 | `local` | `StationEdit.CellFinish` (4 ms) |
| 75 | `floor-mark-boarding` | Boarding Arrows (候车箭头) | decor-floor | tap | 8.3 | 9.7 | 273.7 | 71.2 | `local` | `StationEdit.CellFinish` (5 ms) |
| 76 | `floor-mark-waiting` | Queue Lines (排队线) | decor-floor | tap | 8.0 | 9.2 | 286.3 | 68.5 | `local` | `StationEdit.CellFinish` (4 ms) |
| 77 | `floor-mark-direction` | Direction Guide (方向指引) | decor-floor | tap | 8.2 | 9.4 | 67.2 | 290.0 | `local` | `StationEdit.CellFinish` (4 ms) |
| 78 | `bench-steel-1` | Steel Bench (不锈钢座椅) | decor-floor | tap | 15.0 | 21.5 | 64.6 | 292.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 79 | `bench-wood-1` | Wooden Bench (木座椅) | decor-floor | tap | 15.2 | 21.6 | 70.8 | 71.8 | `local` | `StationEdit.CellFinish` (11 ms) |
| 80 | `shelf-dark-tall` | Tall Retail Shelf (高货架) | decor-floor | tap | 15.4 | 20.7 | 334.6 | 347.7 | `local` | `StationEdit.CellFinish` (11 ms) |
| 81 | `shelf-cooler` | Cooler Shelf (冷柜货架) | decor-floor | tap | 16.4 | 22.4 | 539.6 | 558.6 | `local` | `StationEdit.CellFinish` (12 ms) |
| 82 | `desk` | Office Desk (办公桌) | decor-floor | tap | 4.7 | 6.0 | 73.3 | 69.7 | `local` | `StationEdit.CellFinish` (1 ms) |
| 83 | `checkout` | Shop Checkout (收银台) | decor-floor | tap | 14.8 | 21.1 | 312.2 | 313.9 | `local` | `StationEdit.CellFinish` (11 ms) |
| 84 | `checkout-cafe-pastry` | Cafe Pastry Counter (烘焙柜台) | decor-floor | tap | 14.8 | 22.5 | 317.5 | 553.9 | `local` | `StationEdit.CellFinish` (11 ms) |
| 85 | `cubicle` | Toilet Cubicle (厕所隔间) | decor-floor | tap | 15.2 | 23.1 | 289.7 | 299.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 86 | `cubicle-toilet` | Standalone Toilet (独立马桶) | decor-floor | tap | 14.8 | 24.8 | 288.8 | 69.6 | `local` | `StationEdit.CellFinish` (11 ms) |
| 87 | `sink` | Restroom Sink (洗手池) | decor-floor | tap | 14.6 | 23.5 | 290.7 | 298.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 88 | `bin` | Trash Bin (垃圾桶) | decor-floor | tap | 5.2 | 6.9 | 292.7 | 67.6 | `local` | `StationEdit.CellFinish` (2 ms) |
| 89 | `extinguisher` | Fire Cabinet (灭火器箱) | decor-floor | tap | 4.9 | 6.8 | 290.0 | 299.0 | `local` | `StationEdit.CellFinish` (1 ms) |
| 90 | `curtain-wall` | Glass Curtain Wall (玻璃幕墙) | decor-floor | tap | 5.6 | 7.5 | 300.4 | 77.5 | `local` | `StationEdit.CellFinish` (2 ms) |
| 91 | `psd-end` | PSD End Door (屏蔽端门) | decor-floor | tap | 17.7 | 23.8 | 68.1 | 67.6 | `local` | `StationEdit.CellFinish` (14 ms) |
| 92 | `psd-end-cover` | PSD Screen Cover (屏蔽门盖板) | decor-floor | tap | _refused_ | _refused_ | 112.9 | 64.8 | `refused` | — |
| 93 | `rail-signal` | Rail Signal (信号机) | decor-floor | tap | 6.1 | 8.2 | 299.0 | 551.7 | `local` | `StationEdit.CellFinish` (1 ms) |
| 94 | `linemap-stand` | Standing Network Map (立式线网图) | decor-floor | tap | 4.9 | 6.9 | 299.8 | 292.6 | `local` | `StationEdit.CellFinish` (1 ms) |
| 95 | `door-steel-1` | Steel Doorway (不锈钢门) | decor-floor | tap | 18.4 | 27.3 | 64.6 | 285.9 | `local` | `StationEdit.CellFinish` (15 ms) |
| 96 | `noise-barrier` | Noise Barrier (全高声屏障) | decor-floor | tap | 15.1 | 23.6 | 552.7 | 304.5 | `local` | `StationEdit.CellFinish` (12 ms) |
| 97 | `sidewalk` | Sidewalk Tile (人行道) | decor-outdoor | tap | 19.9 | 22.1 | 577.4 | 350.0 | `local` | `StationEdit.StageLocalWorld` (8 ms) |
| 98 | `lawn` | Lawn Tile (草坪) | decor-outdoor | tap | 16.5 | 18.7 | 329.4 | 357.7 | `local` | `StationEdit.StageLocalWorld` (8 ms) |
| 99 | `lawn-striped` | Striped Lawn Tile (条纹草坪) | decor-outdoor | tap | 16.4 | 18.2 | 350.8 | 442.5 | `local` | `StationEdit.StageLocalWorld` (7 ms) |
| 100 | `tree` | Street Tree (行道树) | decor-outdoor | tap | 5.3 | 7.2 | 324.8 | 320.3 | `local` | `StationEdit.CellFinish` (3 ms) |
| 101 | `road` | Road Segment 14m (道路) | decor-outdoor | drag | 223.9 | 173.9 | 1455.2 | 1274.5 | `local` | `StationEdit.StageLocalWorld` (99 ms) |
| 102 | `traffic-light` | Traffic Light (红绿灯) | decor-outdoor | tap | 7.1 | 8.6 | 301.2 | 324.6 | `local` | `StationEdit.CellFinish` (3 ms) |
| 103 | `ac-unit` | Outdoor AC Unit (空调外机) | decor-outdoor | tap | 12.7 | 21.2 | 342.7 | 321.5 | `local` | `StationEdit.CellFinish` (10 ms) |
| 104 | `guidepost` | Wayfinding Post (导向柱) | decor-outdoor | tap | 4.9 | 7.3 | 560.8 | 604.5 | `local` | `StationEdit.CellFinish` (2 ms) |
| 105 | `busstop-short` | Bus Stop Shelter (公交站) | decor-outdoor | tap | 4.7 | 7.1 | 455.6 | 461.3 | `local` | `StationEdit.CellFinish` (2 ms) |
| 106 | `cctv-post` | Outdoor Post CCTV (立柱监控) | decor-outdoor | tap | 6.8 | 8.8 | 294.5 | 74.2 | `local` | `StationEdit.CellFinish` (4 ms) |
| 107 | `court-pickleball` | Pickleball Court (匹克球场) | decor-outdoor | tap | 19.0 | 27.9 | 345.7 | 351.4 | `local` | `StationEdit.CellFinish` (16 ms) |
| 108 | `court-divider` | Court Divider Net (球场分隔网) | decor-outdoor | tap | 12.4 | 20.9 | 70.5 | 74.0 | `local` | `StationEdit.CellFinish` (10 ms) |

## Complete 108-Object Movement & Pick Latency Matrix (ms, Click → Picked / Relocated / Rendered)

_Format: `Move Pick` = Unity `Host Ack / React UI Adopt` or Web `Render End / Presented`; `Move Drop` = +1 m east relocation commit (`hostPresentMs` on Unity, `clickToFirstRenderEndMs` on Web; `n/a` when non-movable); `Eye/Sel` = Eyedropper/Select pick._

| # | Object ID | Category | Unity Exe 0× Move Pick | Unity Exe 0× Move Drop | Unity Exe 0× Eye/Sel | Unity Exe 1× Move Pick | Unity Exe 1× Move Drop | Unity Exe 1× Eye/Sel | Web 0× Move Pick | Web 0× Move Drop | Web 0× Eye/Sel | Web 1× Move Pick | Web 1× Move Drop | Web 1× Eye/Sel |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `room:ticket` | room | n/a | n/a | 11.2 / 47.7 | n/a | n/a | 11.6 / 47.6 | n/a | n/a | 50.2 / 118.4 | n/a | n/a | 49.2 / 133.3 |
| 2 | `room:info` | room | n/a | n/a | 7.7 / 40.3 | n/a | n/a | 8.7 / 46.4 | n/a | n/a | 53.7 / 148.6 | n/a | n/a | 43.2 / 113.8 |
| 3 | `room:store` | room | n/a | n/a | 10.1 / 47.2 | n/a | n/a | 15.2 / 48.7 | n/a | n/a | 64.6 / 119.6 | n/a | n/a | 133.0 / 205.0 |
| 4 | `room:toilet` | room | n/a | n/a | 12.8 / 47.4 | n/a | n/a | 12.9 / 48.3 | n/a | n/a | 94.5 / 228.0 | n/a | n/a | 114.1 / 182.5 |
| 5 | `room:office` | room | n/a | n/a | 12.9 / 47.5 | n/a | n/a | 13.9 / 46.3 | n/a | n/a | 65.6 / 133.8 | n/a | n/a | 289.9 / 367.1 |
| 6 | `zone:unpaid` | zone | n/a | n/a | 14.4 / 47.9 | n/a | n/a | 18.0 / 40.8 | n/a | n/a | 145.5 / 303.8 | n/a | n/a | 146.3 / 257.4 |
| 7 | `zone:paid` | zone | n/a | n/a | 6.1 / 44.9 | n/a | n/a | 14.9 / 47.4 | n/a | n/a | 129.5 / 184.3 | n/a | n/a | 172.0 / 239.0 |
| 8 | `zone:none` | zone | n/a | n/a | 10.1 / 46.9 | n/a | n/a | 12.7 / 45.0 | n/a | n/a | 278.9 / 338.1 | n/a | n/a | 81.6 / 191.4 |
| 9 | `block` | structural | n/a | n/a | 10.6 / 47.4 | n/a | n/a | 6.1 / 46.0 | n/a | n/a | 273.6 / 337.8 | n/a | n/a | 133.9 / 200.9 |
| 10 | `block/auto-walls` | structural | n/a | n/a | 11.6 / 45.0 | n/a | n/a | 14.7 / 40.2 | n/a | n/a | 76.6 / 188.6 | n/a | n/a | 113.5 / 175.6 |
| 11 | `wall` | structural | n/a | n/a | 16.6 / 41.3 | n/a | n/a | 9.8 / 46.3 | n/a | n/a | 137.2 / 235.0 | n/a | n/a | 64.8 / 135.1 |
| 12 | `half-wall` | structural | n/a | n/a | 9.5 / 47.9 | n/a | n/a | 6.4 / 31.7 | n/a | n/a | 78.5 / 218.3 | n/a | n/a | 136.0 / 216.0 |
| 13 | `half-corner` | structural | n/a | n/a | 14.1 / 47.7 | n/a | n/a | 15.0 / 41.8 | n/a | n/a | 127.4 / 204.0 | n/a | n/a | 132.8 / 204.2 |
| 14 | `tri-upper` | structural | n/a | n/a | 8.3 / 46.2 | n/a | n/a | 14.1 / 47.2 | n/a | n/a | 128.2 / 216.6 | n/a | n/a | 90.9 / 224.7 |
| 15 | `tri-lower` | structural | n/a | n/a | 11.8 / 46.9 | n/a | n/a | 5.2 / 47.0 | n/a | n/a | 159.0 / 241.8 | n/a | n/a | 94.1 / 198.7 |
| 16 | `suspended-ceiling` | structural | n/a | n/a | 11.9 / 46.9 | n/a | n/a | 7.6 / 47.0 | n/a | n/a | 124.9 / 184.2 | n/a | n/a | 133.0 / 190.2 |
| 17 | `platform` | rail | n/a | n/a | 11.5 / 50.3 | n/a | n/a | 16.2 / 46.3 | n/a | n/a | 67.5 / 211.2 | n/a | n/a | 287.5 / 395.7 |
| 18 | `tunnel` | rail | n/a | n/a | 8.1 / 46.7 | n/a | n/a | 8.1 / 46.3 | n/a | n/a | 221.2 / 294.2 | n/a | n/a | 55.3 / 151.2 |
| 19 | `bridge` | rail | n/a | n/a | 9.0 / 48.0 | n/a | n/a | 16.7 / 46.1 | n/a | n/a | 35.5 / 78.0 | n/a | n/a | 57.1 / 144.1 |
| 20 | `pillar-slim` | structural | 16.2 / 48.4 | 28.6 | 7.9 / 47.1 | 16.6 / 51.5 | 32.9 | 10.6 / 51.8 | 195.6 / 276.1 | 126.7 | 42.9 / 191.6 | 165.2 / 288.6 | 298.2 | 70.5 / 151.7 |
| 21 | `pillar-thick` | structural | 14.3 / 60.3 | 25.8 | 16.2 / 45.5 | 10.4 / 45.7 | 29.0 | 15.2 / 44.7 | 159.5 / 325.3 | 297.2 | 54.1 / 116.7 | 169.3 / 456.8 | 557.8 | 54.6 / 150.8 |
| 22 | `roof` | structural | n/a | n/a | 8.7 / 49.2 | n/a | n/a | 8.3 / 47.2 | n/a | n/a | 79.6 / 260.7 | n/a | n/a | 73.9 / 407.1 |
| 23 | `roof-shell` | structural | n/a | n/a | 22.3 / 47.2 | n/a | n/a | 23.8 / 52.0 | n/a | n/a | 127.1 / 184.1 | n/a | n/a | 85.6 / 217.0 |
| 24 | `roof-truss` | structural | n/a | n/a | 21.9 / 49.2 | n/a | n/a | 22.3 / 33.8 | n/a | n/a | 180.9 / 234.2 | n/a | n/a | 302.0 / 588.0 |
| 25 | `roof-tapered` | structural | n/a | n/a | 17.8 / 44.8 | n/a | n/a | 7.5 / 47.6 | n/a | n/a | 72.1 / 159.4 | n/a | n/a | 54.4 / 185.0 |
| 26 | `roof-canopy` | structural | n/a | n/a | 7.3 / 31.9 | n/a | n/a | 16.8 / 55.3 | n/a | n/a | 299.3 / 352.5 | n/a | n/a | 72.9 / 372.2 |
| 27 | `gate` | equipment | 12.1 / 47.8 | 33.3 | 7.9 / 58.0 | 11.4 / 36.8 | 36.1 | 8.8 / 53.6 | 602.7 / 643.1 | 327.5 | 73.3 / 156.8 | 509.8 / 588.8 | 337.3 | 69.2 / 155.8 |
| 28 | `gate-new` | equipment | 11.2 / 46.8 | 31.9 | 8.6 / 46.3 | 15.9 / 47.2 | 34.6 | 13.8 / 50.9 | 552.6 / 633.2 | 321.0 | 78.8 / 162.8 | 506.2 / 568.2 | 312.3 | 78.4 / 162.9 |
| 29 | `fence` | equipment | 14.3 / 77.3 | 26.6 | 7.6 / 46.0 | 9.6 / 47.6 | 30.9 | 6.7 / 45.3 | 182.2 / 250.7 | 273.8 | 42.1 / 132.7 | 192.9 / 266.7 | 295.3 | 44.9 / 219.6 |
| 30 | `fence-gate` | equipment | 11.0 / 47.9 | 26.0 | 13.9 / 53.6 | 11.7 / 46.5 | 30.6 | 8.0 / 47.6 | 159.8 / 287.6 | 157.1 | 136.3 / 205.7 | 184.5 / 496.2 | 307.7 | 147.1 / 236.1 |
| 31 | `fence-steel-blue` | equipment | 13.4 / 39.5 | 26.7 | 8.3 / 50.6 | 11.9 / 45.2 | 30.2 | 13.8 / 53.4 | 104.3 / 408.3 | 74.4 | 47.1 / 142.2 | 206.4 / 287.5 | 125.2 | 51.2 / 264.8 |
| 32 | `fence-iron` | equipment | 10.2 / 46.8 | 26.0 | 6.4 / 45.0 | 13.6 / 46.9 | 30.1 | 10.0 / 46.7 | 320.3 / 383.3 | 71.1 | 42.3 / 168.5 | 177.8 / 465.9 | 298.1 | 44.4 / 186.9 |
| 33 | `escalator` | equipment | 13.8 / 48.2 | 65.8 | 8.4 / 45.7 | 15.2 / 48.1 | 71.6 | 14.2 / 51.6 | 417.4 / 498.3 | 932.8 | 50.8 / 193.6 | 366.2 / 664.4 | 973.4 | 67.3 / 161.3 |
| 34 | `walkway` | equipment | 12.4 / 46.8 | 52.5 | 10.3 / 55.5 | 14.2 / 43.9 | 59.1 | 13.6 / 54.1 | 460.3 / 738.8 | 408.2 | 138.0 / 209.0 | 247.9 / 578.1 | 226.5 | 61.5 / 233.1 |
| 35 | `lift` | equipment | n/a | n/a | 8.1 / 47.4 | n/a | n/a | 7.2 / 54.6 | n/a | n/a | 51.2 / 118.9 | n/a | n/a | 250.1 / 342.9 |
| 36 | `stair-straight` | equipment | 15.5 / 45.9 | 51.3 | 6.7 / 47.0 | 17.1 / 46.7 | 56.7 | 8.4 / 46.0 | 320.1 / 389.3 | 562.5 | 57.0 / 203.5 | 331.5 / 442.2 | 693.6 | 45.6 / 129.0 |
| 37 | `stair-block` | equipment | 8.8 / 46.2 | 50.5 | 8.5 / 44.2 | 10.2 / 48.7 | 58.8 | 9.4 / 51.7 | 106.4 / 403.2 | 315.6 | 35.9 / 369.5 | 185.7 / 505.8 | 317.4 | 56.3 / 160.9 |
| 38 | `stair-left90` | equipment | 13.7 / 39.6 | 71.3 | 16.5 / 46.5 | 12.4 / 47.6 | 56.7 | 19.0 / 46.7 | 146.5 / 286.9 | 534.6 | 50.6 / 193.1 | 99.4 / 190.5 | 599.2 | 48.1 / 146.3 |
| 39 | `exit` | equipment | 15.7 / 46.4 | 52.5 | 8.2 / 45.5 | 15.2 / 47.4 | 55.8 | 7.6 / 46.6 | 838.5 / 922.6 | 453.5 | 60.3 / 158.6 | 843.4 / 926.5 | 463.9 | 51.8 / 151.5 |
| 40 | `exit-doorway-1` | equipment | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 479.4 / 545.1 | 687.5 | 50.2 / 132.6 | 536.4 / 600.3 | 666.1 | 54.8 / 124.5 |
| 41 | `exit-virtual` | equipment | 13.4 / 45.8 | 31.1 | 6.8 / 44.9 | 14.3 / 64.9 | 34.7 | 9.0 / 45.6 | 1315.5 / 1402.1 | 942.3 | 43.6 / 138.7 | 1448.3 / 1525.7 | 751.9 | 43.7 / 127.0 |
| 42 | `sign-ceiling` | decor-ceiling | n/a | n/a | 22.4 / 45.2 | n/a | n/a | 23.0 / 46.5 | 504.8 / 575.1 | 296.9 | 52.4 / 117.2 | 509.1 / 564.0 | 302.9 | 60.1 / 293.9 |
| 43 | `tv` | decor-ceiling | 10.0 / 45.4 | 13.2 | 16.8 / 47.9 | 10.9 / 47.7 | 15.2 | 7.4 / 46.8 | 783.4 / 873.6 | 81.5 | 38.5 / 382.0 | 743.3 / 833.5 | 87.2 | 49.9 / 256.4 |
| 44 | `tv-double` | decor-ceiling | 16.1 / 46.2 | 14.4 | 8.1 / 32.1 | 15.9 / 42.1 | 16.0 | 7.1 / 46.9 | 787.9 / 870.7 | 77.7 | 41.6 / 395.0 | 1064.7 / 1163.3 | 244.9 | 266.0 / 366.5 |
| 45 | `monitor-ceiling` | decor-ceiling | 8.5 / 44.3 | 20.3 | 6.2 / 45.7 | 9.9 / 32.4 | 22.3 | 13.5 / 50.1 | 210.6 / 261.1 | 191.0 | 37.6 / 123.1 | 191.2 / 557.7 | 489.5 | 91.2 / 160.3 |
| 46 | `clock` | decor-ceiling | 9.6 / 47.6 | 55.1 | 16.4 / 46.1 | 13.8 / 48.8 | 57.8 | 10.3 / 53.4 | 159.2 / 233.6 | 161.2 | 44.2 / 163.4 | 161.6 / 216.2 | 303.9 | 261.1 / 334.9 |
| 47 | `clock-digital` | decor-ceiling | 13.0 / 51.3 | 55.5 | 8.3 / 45.0 | 9.4 / 47.7 | 55.1 | 7.2 / 44.8 | 536.8 / 635.4 | 310.2 | 56.1 / 147.7 | 542.8 / 859.7 | 303.4 | 54.9 / 234.6 |
| 48 | `cctv` | decor-ceiling | 9.6 / 45.8 | 15.4 | 16.6 / 47.5 | 9.3 / 46.8 | 16.2 | 14.8 / 57.8 | 149.9 / 217.8 | 300.4 | 44.4 / 175.2 | 185.6 / 268.8 | 295.3 | 98.7 / 181.9 |
| 49 | `cctv-ptz` | decor-ceiling | 13.3 / 46.8 | 15.1 | 14.8 / 54.8 | 12.2 / 46.8 | 15.9 | 7.3 / 47.9 | 149.1 / 221.7 | 577.4 | 42.1 / 166.0 | 305.4 / 402.4 | 81.6 | 126.1 / 204.7 |
| 50 | `cctv-dome` | decor-ceiling | 10.4 / 45.6 | 14.8 | 8.5 / 49.7 | 13.8 / 48.1 | 16.1 | 9.7 / 49.3 | 293.8 / 364.3 | 300.8 | 43.1 / 161.4 | 166.8 / 263.1 | 305.7 | 131.4 / 445.0 |
| 51 | `light-circular` | decor-ceiling | 11.4 / 45.3 | 58.0 | 16.9 / 47.6 | 11.2 / 46.4 | 58.0 | 9.9 / 48.9 | 178.6 / 241.1 | 220.5 | 43.2 / 172.2 | 162.3 / 256.7 | 303.7 | 44.2 / 356.9 |
| 52 | `light-rectangular` | decor-ceiling | 14.2 / 39.2 | 56.5 | 9.3 / 54.2 | 12.6 / 47.3 | 58.5 | 6.3 / 47.2 | 185.3 / 476.3 | 281.1 | 44.2 / 183.7 | 204.6 / 282.2 | 168.4 | 47.8 / 209.9 |
| 53 | `vent` | decor-ceiling | 16.1 / 50.5 | 18.7 | 7.6 / 50.1 | 11.3 / 46.0 | 12.7 | 9.8 / 46.8 | 297.7 / 367.3 | 139.0 | 43.4 / 167.2 | 156.8 / 253.5 | 301.6 | 46.0 / 201.9 |
| 54 | `hanger-roof` | decor-ceiling | 17.1 / 48.3 | 22.1 | 6.9 / 33.2 | 15.4 / 46.7 | 23.4 | 9.8 / 48.6 | 185.5 / 250.9 | 315.8 | 64.6 / 143.6 | 138.0 / 275.3 | 83.2 | 112.3 / 193.6 |
| 55 | `sign-wall` | decor-wall | 9.8 / 45.7 | 33.7 | 15.0 / 60.2 | 11.9 / 45.9 | 35.3 | 8.0 / 46.8 | 693.7 / 753.5 | 67.6 | 50.8 / 103.3 | 722.7 / 781.4 | 68.2 | 50.4 / 119.8 |
| 56 | `billboard-wide` | decor-wall | 12.6 / 46.8 | 10.7 | 6.1 / 45.8 | 10.6 / 45.2 | 11.7 | 18.4 / 44.1 | 354.4 / 424.5 | 156.7 | 38.7 / 143.5 | 297.5 / 359.9 | 143.6 | 53.7 / 118.1 |
| 57 | `billboard-16x9-4m` | decor-wall | 9.4 / 47.1 | 10.8 | 8.2 / 59.8 | 15.2 / 37.5 | 11.8 | 8.1 / 46.4 | 568.9 / 632.8 | 132.0 | 48.7 / 118.1 | 285.8 / 364.0 | 97.6 | 41.7 / 137.9 |
| 58 | `glass-2x2` | decor-wall | 14.6 / 48.0 | 16.3 | 6.4 / 47.8 | 11.1 / 46.9 | 17.2 | 12.7 / 50.2 | 154.6 / 218.0 | 144.6 | 45.1 / 113.9 | 100.6 / 365.7 | 124.6 | 38.1 / 149.3 |
| 59 | `calligraphy-wei-h` | decor-wall | 14.6 / 47.8 | 10.8 | 16.5 / 53.9 | 13.5 / 48.5 | 12.2 | 7.9 / 47.3 | 325.0 / 393.7 | 61.8 | 141.3 / 197.2 | 508.2 / 569.7 | 67.3 | 46.5 / 146.3 |
| 60 | `linemap-wall` | decor-wall | 14.4 / 50.5 | 10.9 | 7.5 / 48.4 | 9.5 / 45.2 | 12.1 | 8.4 / 46.3 | 165.3 / 406.5 | 60.6 | 31.8 / 94.6 | 185.7 / 440.4 | 253.9 | 53.0 / 106.1 |
| 61 | `monitor-wall` | decor-wall | 12.2 / 46.8 | 26.3 | 17.2 / 45.7 | 12.9 / 48.4 | 28.2 | 8.4 / 47.6 | 290.8 / 356.8 | _refused_ | 86.2 / 193.5 | 231.1 / 284.5 | _refused_ | 119.3 / 241.9 |
| 62 | `urinal` | decor-wall | 17.5 / 50.3 | 10.5 | 7.7 / 47.0 | 8.8 / 46.8 | 11.9 | 11.4 / 50.8 | 197.5 / 270.9 | 136.9 | 38.9 / 161.8 | 197.6 / 266.6 | 137.1 | 32.5 / 98.1 |
| 63 | `mirror` | decor-wall | 10.5 / 46.0 | 11.1 | 8.7 / 46.4 | 9.7 / 46.2 | 12.4 | 6.3 / 47.5 | 206.2 / 252.5 | 110.8 | 31.7 / 112.2 | 182.6 / 235.3 | 77.0 | 40.7 / 187.7 |
| 64 | `tvm` | decor-floor | 10.3 / 46.1 | 26.1 | 13.5 / 74.0 | 11.2 / 48.1 | 32.8 | 15.2 / 77.5 | 545.5 / 665.7 | 308.3 | 39.9 / 142.2 | 543.4 / 925.3 | 93.8 | 44.6 / 130.4 |
| 65 | `vending` | decor-floor | 15.6 / 55.0 | 28.1 | 8.4 / 47.7 | 14.4 / 52.5 | 33.0 | 17.1 / 46.5 | 580.0 / 710.1 | 570.2 | 53.8 / 134.9 | 493.7 / 616.0 | 602.4 | 41.5 / 378.2 |
| 66 | `vending-wide` | decor-floor | 11.9 / 47.8 | 30.4 | 9.4 / 48.0 | 13.4 / 47.8 | 35.4 | 17.7 / 46.0 | 797.2 / 927.3 | 562.2 | 48.5 / 153.1 | 554.8 / 914.8 | 562.6 | 44.3 / 420.3 |
| 67 | `atm` | decor-floor | 9.5 / 44.9 | 27.5 | 15.2 / 54.8 | 9.5 / 46.0 | 32.1 | 8.6 / 50.3 | 572.2 / 632.0 | 295.2 | 57.2 / 133.9 | 827.3 / 957.0 | 291.2 | 50.9 / 156.4 |
| 68 | `xray-scanner` | decor-floor | 9.5 / 45.0 | 29.2 | 7.2 / 46.9 | 13.5 / 44.2 | 34.6 | 10.8 / 50.9 | 173.7 / 247.3 | 295.1 | 46.2 / 161.1 | 160.3 / 457.2 | 308.2 | 51.9 / 198.4 |
| 69 | `metal-detector` | decor-floor | 10.0 / 46.9 | 27.3 | 8.1 / 48.4 | 10.2 / 48.1 | 32.9 | 13.4 / 55.5 | 179.3 / 245.7 | 135.4 | 143.8 / 209.3 | 189.6 / 510.8 | 77.4 | 44.8 / 156.6 |
| 70 | `hanger-post` | decor-floor | 10.9 / 44.4 | 27.4 | 6.8 / 44.8 | 10.3 / 31.0 | 33.3 | 19.8 / 52.4 | 163.4 / 253.8 | 155.5 | 50.9 / 112.9 | 162.9 / 232.5 | 312.1 | 44.8 / 88.3 |
| 71 | `electrical-cabinet` | decor-floor | 15.3 / 39.5 | 27.0 | 6.8 / 50.3 | 15.0 / 39.4 | 32.5 | 15.4 / 54.0 | 203.0 / 283.7 | 277.3 | 45.1 / 214.8 | 302.7 / 416.9 | 79.8 | 123.8 / 209.3 |
| 72 | `tactile-guide` | decor-floor | 11.1 / 34.6 | 14.3 | 8.1 / 49.8 | 11.0 / 46.9 | 15.8 | 9.9 / 46.3 | 164.9 / 232.9 | 302.7 | 43.3 / 115.7 | 167.3 / 244.3 | 79.3 | 45.8 / 193.5 |
| 73 | `tactile-warning` | decor-floor | 9.1 / 44.5 | 14.6 | 7.6 / 49.0 | 8.7 / 43.9 | 15.5 | 9.4 / 45.5 | 193.3 / 256.3 | 163.5 | 49.1 / 189.0 | 349.5 / 426.6 | 79.9 | 51.6 / 219.8 |
| 74 | `tactile-warning-strip` | decor-floor | 9.9 / 43.6 | 14.2 | 14.3 / 71.5 | 8.8 / 45.0 | 16.6 | 15.7 / 54.3 | 266.1 / 329.9 | 83.5 | 43.1 / 124.3 | 423.9 / 505.2 | 140.7 | 49.0 / 104.5 |
| 75 | `floor-mark-boarding` | decor-floor | 16.8 / 49.0 | 14.4 | 7.5 / 45.7 | 12.6 / 39.0 | 15.8 | 9.1 / 45.2 | 168.9 / 340.2 | 65.8 | 44.2 / 180.6 | 227.6 / 474.4 | 152.8 | 56.0 / 138.1 |
| 76 | `floor-mark-waiting` | decor-floor | 8.7 / 46.0 | 14.4 | 15.9 / 46.7 | 11.9 / 47.1 | 15.1 | 8.1 / 47.0 | 317.3 / 433.3 | 303.7 | 158.6 / 253.9 | 183.3 / 312.8 | 298.3 | 46.0 / 164.0 |
| 77 | `floor-mark-direction` | decor-floor | 17.1 / 51.8 | 14.2 | 6.7 / 50.4 | 9.4 / 46.1 | 15.5 | 6.8 / 45.2 | 174.1 / 297.2 | 290.4 | 49.3 / 193.5 | 254.6 / 561.9 | 291.1 | 50.8 / 120.2 |
| 78 | `bench-steel-1` | decor-floor | 11.2 / 47.1 | 26.9 | 7.3 / 46.7 | 11.2 / 45.1 | 32.4 | 12.6 / 49.9 | 256.3 / 362.9 | 125.5 | 138.4 / 199.5 | 378.3 / 452.3 | 172.5 | 51.8 / 178.8 |
| 79 | `bench-wood-1` | decor-floor | 11.1 / 46.5 | 26.6 | 10.0 / 51.0 | 15.9 / 49.0 | 32.5 | 9.4 / 33.4 | 336.0 / 395.7 | 76.9 | 44.2 / 152.4 | 344.8 / 402.9 | 304.1 | 43.6 / 124.1 |
| 80 | `shelf-dark-tall` | decor-floor | 11.0 / 47.9 | 27.5 | 8.0 / 48.0 | 12.1 / 45.3 | 34.5 | 14.5 / 57.6 | 457.9 / 577.8 | 335.4 | 104.3 / 270.4 | 236.6 / 608.7 | 567.1 | 173.8 / 262.2 |
| 81 | `shelf-cooler` | decor-floor | 9.3 / 46.2 | 28.8 | 9.0 / 63.4 | 9.8 / 45.3 | 52.6 | 18.1 / 47.8 | 415.8 / 504.9 | 328.0 | 137.6 / 228.4 | 169.6 / 312.9 | 332.3 | 150.8 / 243.2 |
| 82 | `desk` | decor-floor | 13.3 / 47.5 | 16.6 | 7.2 / 46.5 | 10.4 / 45.4 | 18.4 | 7.7 / 53.9 | 490.7 / 619.0 | 72.9 | 39.7 / 384.1 | 508.0 / 649.8 | 77.5 | 54.3 / 159.1 |
| 83 | `checkout` | decor-floor | 11.1 / 46.9 | 33.1 | 6.8 / 45.7 | 12.1 / 48.3 | 38.3 | 7.9 / 50.1 | 509.6 / 576.9 | 318.7 | 50.4 / 142.9 | 584.9 / 715.8 | 321.6 | 64.8 / 152.5 |
| 84 | `checkout-cafe-pastry` | decor-floor | 11.2 / 47.0 | 26.8 | 8.5 / 45.0 | 10.5 / 50.5 | 37.3 | 12.4 / 46.4 | 506.0 / 571.0 | 314.9 | 53.3 / 138.2 | 584.2 / 666.9 | 340.0 | 39.9 / 418.3 |
| 85 | `cubicle` | decor-floor | 13.3 / 54.2 | 26.7 | 6.8 / 49.8 | 11.5 / 49.9 | 35.7 | 10.2 / 45.8 | 332.8 / 437.4 | 143.6 | 43.5 / 132.4 | 170.9 / 304.2 | 308.4 | 46.7 / 208.2 |
| 86 | `cubicle-toilet` | decor-floor | 11.0 / 47.9 | 25.9 | 8.6 / 46.0 | 11.9 / 44.4 | 39.9 | 8.0 / 45.5 | 314.7 / 389.3 | 299.9 | 56.5 / 218.9 | 172.9 / 240.4 | 80.7 | 98.3 / 162.9 |
| 87 | `sink` | decor-floor | 9.8 / 46.5 | 26.6 | 6.4 / 45.3 | 12.1 / 46.4 | 35.1 | 9.2 / 45.3 | 167.8 / 263.9 | 84.4 | 46.9 / 188.6 | 327.1 / 383.7 | 303.9 | 40.9 / 132.2 |
| 88 | `bin` | decor-floor | 9.9 / 49.7 | 15.7 | 7.3 / 45.2 | 14.3 / 46.7 | 18.5 | 7.1 / 49.1 | 165.2 / 247.4 | 181.4 | 47.2 / 168.7 | 175.8 / 258.3 | 100.0 | 314.0 / 391.6 |
| 89 | `extinguisher` | decor-floor | 11.2 / 47.2 | 11.9 | 14.4 / 55.2 | 11.9 / 49.1 | 13.8 | 14.1 / 52.1 | 163.0 / 459.2 | 308.4 | 46.0 / 164.5 | 107.8 / 300.4 | 150.2 | 48.6 / 198.6 |
| 90 | `curtain-wall` | decor-floor | 11.7 / 46.7 | 17.9 | 7.2 / 43.9 | 15.6 / 49.5 | 18.2 | 9.4 / 47.7 | 402.6 / 557.3 | 83.9 | 44.4 / 200.9 | 172.4 / 471.2 | 86.6 | 43.8 / 213.7 |
| 91 | `psd-end` | decor-floor | 12.2 / 46.9 | 27.1 | 8.6 / 46.6 | 16.0 / 55.3 | 35.9 | 9.6 / 45.5 | 190.4 / 266.5 | 138.3 | 43.9 / 208.4 | 198.4 / 505.7 | 303.3 | 48.6 / 201.2 |
| 92 | `psd-end-cover` | decor-floor | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 136.8 / 200.9 | — | 97.0 / 162.3 | 187.1 / 447.6 | — | 40.9 / 97.6 |
| 93 | `rail-signal` | decor-floor | 9.8 / 46.0 | 12.3 | 17.2 / 58.4 | n/a | n/a | 11.3 / 47.8 | 166.9 / 344.3 | 180.7 | 57.3 / 230.0 | 193.2 / 255.5 | 299.1 | 45.0 / 183.6 |
| 94 | `linemap-stand` | decor-floor | 16.4 / 52.3 | 11.7 | 9.0 / 51.2 | 20.7 / 64.9 | 14.0 | 17.2 / 58.5 | 182.2 / 530.1 | 149.3 | 45.6 / 110.5 | 183.1 / 478.4 | 317.7 | 43.1 / 124.3 |
| 95 | `door-steel-1` | decor-floor | 10.5 / 46.8 | 30.1 | 7.5 / 61.0 | 17.1 / 40.1 | 39.2 | 10.7 / 38.5 | 106.1 / 481.1 | 72.7 | 43.2 / 193.1 | 205.4 / 524.8 | 70.9 | 48.9 / 122.6 |
| 96 | `noise-barrier` | decor-floor | 9.9 / 46.9 | 26.2 | 14.1 / 56.8 | 13.4 / 55.5 | 35.3 | 10.7 / 52.7 | 172.3 / 483.1 | 247.1 | 46.4 / 175.9 | 160.3 / 286.3 | 243.0 | 44.1 / 188.8 |
| 97 | `sidewalk` | decor-outdoor | n/a | n/a | 7.8 / 49.4 | n/a | n/a | 17.8 / 55.8 | n/a | n/a | 59.5 / 178.9 | n/a | n/a | 53.1 / 145.7 |
| 98 | `lawn` | decor-outdoor | n/a | n/a | 15.7 / 56.6 | n/a | n/a | 14.4 / 51.2 | n/a | n/a | 66.8 / 165.2 | n/a | n/a | 65.8 / 207.0 |
| 99 | `lawn-striped` | decor-outdoor | n/a | n/a | 8.7 / 48.8 | n/a | n/a | 19.2 / 49.2 | n/a | n/a | 51.6 / 120.3 | n/a | n/a | 61.3 / 200.1 |
| 100 | `tree` | decor-outdoor | 9.9 / 46.7 | 12.7 | 8.1 / 46.3 | 12.5 / 44.8 | 14.9 | 10.9 / 45.3 | 246.9 / 308.6 | 319.3 | 140.5 / 229.5 | 364.3 / 424.6 | 317.8 | 78.2 / 269.0 |
| 101 | `road` | decor-outdoor | n/a | n/a | 13.5 / 54.8 | n/a | n/a | 7.7 / 54.2 | n/a | n/a | 40.0 / 116.3 | n/a | n/a | 46.8 / 111.8 |
| 102 | `traffic-light` | decor-outdoor | 15.1 / 49.0 | 11.8 | 5.7 / 48.3 | 8.6 / 46.8 | 13.5 | 12.0 / 52.0 | 357.7 / 421.9 | 94.2 | 247.3 / 346.2 | 242.4 / 317.0 | 298.8 | 192.9 / 273.1 |
| 103 | `ac-unit` | decor-outdoor | 13.9 / 52.2 | 26.8 | 6.5 / 56.0 | 16.7 / 42.8 | 32.6 | 18.9 / 48.7 | 280.5 / 343.4 | 83.1 | 56.1 / 206.2 | 300.3 / 398.2 | 84.3 | 53.9 / 204.6 |
| 104 | `guidepost` | decor-outdoor | 59.4 / 66.4 | 11.1 | 6.3 / 45.8 | 12.1 / 47.1 | 36.6 | 6.9 / 46.3 | 1388.2 / 1478.2 | 367.6 | 40.9 / 142.1 | 1386.8 / 1470.2 | 360.5 | 44.1 / 157.6 |
| 105 | `busstop-short` | decor-outdoor | 13.5 / 38.7 | 11.5 | 6.2 / 48.4 | 10.1 / 46.0 | 13.2 | 19.3 / 48.2 | 529.7 / 625.3 | 187.5 | 45.4 / 143.0 | 563.0 / 906.6 | 105.0 | 45.7 / 431.2 |
| 106 | `cctv-post` | decor-outdoor | 10.7 / 47.6 | 14.2 | 17.0 / 58.6 | 15.3 / 40.4 | 17.0 | 8.8 / 47.4 | 172.9 / 305.0 | 73.5 | 50.6 / 134.3 | 206.8 / 537.0 | 79.9 | 53.6 / 200.0 |
| 107 | `court-pickleball` | decor-outdoor | 13.1 / 47.3 | 26.9 | 6.4 / 48.6 | 11.2 / 46.1 | 35.5 | 18.6 / 58.1 | 398.2 / 465.0 | 70.8 | 49.8 / 193.4 | 403.5 / 495.1 | 78.4 | 63.3 / 149.4 |
| 108 | `court-divider` | decor-outdoor | 14.1 / 41.5 | 23.8 | 6.0 / 45.3 | 19.2 / 46.0 | 33.6 | 6.6 / 47.7 | 202.5 / 263.0 | 301.8 | 51.5 / 179.0 | 112.2 / 442.9 | 324.7 | 55.4 / 244.5 |


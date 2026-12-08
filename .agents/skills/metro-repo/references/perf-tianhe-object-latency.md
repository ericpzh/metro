# Tianhe Park Object Placement, Movement & Pick Latency Matrix

Real-click end-to-end **placement**, **movement** (Move pickup + +1 m Move commit/relocation), and **pick** latency measured on **Tianhe Park (`tianhe`, 149,635–151,852 cells, 76,435–76,438 modules, 3 lines, 4 booths)** across every placeable object family (including all 5 rooms, 3 fare zones, 8 structural/cut modes, rail/tunnel/bridge, security screening, reflective wall mirror, vending/ATM, lawns, and all equipment & decor variants — **108 canonical cases**) under both **Paused (`0×`)** and **Live Peak Rush (`1×`, Mon 08:00 AM)** simulation speeds.

> All runs execute serially on hardware GPU (`NVIDIA GeForce RTX 4080 SUPER`, `Intel Core i7-14700KF`, `64 GB RAM`, `1600×900`, `high` detail/quality, `native` FSR, `1.0` render scale, default AA: 4× MSAA desktop / 2× MSAA Unity WebGL) using real pointer events (`CDP Input.dispatchMouseEvent`) and undo cleanup between every object so each measurement hits untouched Tianhe Park. Raw captures live in `.preview/perf/tianhe-object-latency/raw/` alongside `summary.json` and `matrix.csv`.

## Test Environment & Baseline

| Build | Speed | Commit | Runtime / Scripting / GPU | Canvas | Baseline FPS | Frame ms | OK / 108 | Local / Fallback | Unsupported / OOM |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| **Unity Desktop (.exe)** | Paused (0×) | `b8f775b1` | Unity 6000.6.8f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 159.8 | 6.26 | 106 / 108 | 105 / 1 | 0 / 0 |
| **Unity Desktop (.exe)** | Live (1×) | `b8f775b1` | Unity 6000.6.8f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 158.3 | 6.32 | 106 / 108 | 105 / 1 | 0 / 0 |
| **Unity WebGL** | Paused (0×) | `b8f775b1` | Unity 6000.6.8f1 / IL2CPP WASM / OpenGLES3 (ANGLE D3D11 RTX 4080 SUPER) | 1121×819 (in 1600×900) | 34.8 | 28.72 | 105 / 108 | 105 / 0 | 0 / 1 |
| **Unity WebGL** | Live (1×) | `b8f775b1` | Unity 6000.6.8f1 / IL2CPP WASM / OpenGLES3 (ANGLE D3D11 RTX 4080 SUPER) | 1121×819 (in 1600×900) | 27.4 | 36.51 | 105 / 108 | 105 / 0 | 0 / 1 |
| **Web (Three.js)** | Paused (0×) | `b8f775b1` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 20.9 | 47.95 | 108 / 108 | 41 / 67 | 0 / 0 |
| **Web (Three.js)** | Live (1×) | `b8f775b1` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 20.9 | 47.95 | 108 / 108 | 40 / 68 | 0 / 0 |

## Timing Boundaries

- **Trigger anchor (`t0`)**: Anchored to the exact input event that triggers the commit — `pointerdown` for single-press tools (e.g. gates, benches, ramps, rails, signs) or `pointerup` for drag/run/surface tools (e.g. rooms, zones, blocks, walls, fences, tactile, floor marks, roofs, roads, sidewalk/lawn) — so synthetic drag hold time is never charged as latency.
- **Unity Desktop (`.exe`) & Unity WebGL**:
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
| **Unity Desktop (.exe)** | Paused (0×) | 44.6 | 189.4 | 195.9 | 260.7 | 11369.4 | MISS | 44.6 | 11369.4 | 22.0 | 54.1 / 154.7 / 258.9 | 10.4 |
| **Unity Desktop (.exe)** | Live (1×) | 51.9 | 199.5 | 207.7 | 257.3 | 11657.9 | MISS | 51.9 | 11657.9 | 24.9 | 65.5 / 146.6 / 230.0 | 12.4 |
| **Unity WebGL** | Paused (0×) | 176.2 | 235.7 | 282.9 | 326.7 | 3085.4 | MISS | 176.2 | — | 13.5 | 176.3 / 215.0 / 386.4 | 5.0 |
| **Unity WebGL** | Live (1×) | 201.2 | 249.8 | 327.4 | 359.0 | 2902.6 | MISS | 201.2 | — | 14.2 | 182.5 / 224.3 / 398.1 | 5.3 |
| **Web (Three.js)** | Paused (0×) | 15478.7 | 11115.0 | 18110.4 | 19079.4 | 22327.0 | MISS | 16138.8 | 14561.9 | 167.1 | 15859.4 / 18170.2 / 20087.2 | 55.9 |
| **Web (Three.js)** | Live (1×) | 15077.8 | 10881.7 | 18074.1 | 19291.2 | 22382.1 | MISS | 15938.5 | 14593.2 | 200.1 | 15584.4 / 18455.2 / 20883.0 | 64.6 |

## Key Findings & Bottleneck Diagnosis

1. **Unity Desktop (`.exe`) local delta coverage & tail**: **105/106** supported objects stay on the local retained-view path (**1** full fallback) with P50 **44.6 ms** (0×) / **51.9 ms** (1×), P90 **195.9 ms** / **207.7 ms**, and Max **11369.4 ms** / **11657.9 ms**.
   - **Slowest local cases (≥ 250 ms, Paused)**: `exit` 284 ms, `traffic-light` 280 ms, `exit-virtual` 275 ms, `busstop-short` 272 ms, `platform` 261 ms.
   - **Remaining fallback `local-bridge-pillars + full-stage-install`** (1 case, median **11369 ms**): `bridge`.
2. **Move & pick latency (Unity Desktop)**: Real-click host `ack` is **10.4 ms** (0×) / **12.4 ms** (1×) median for Eyedropper/Select and **22.0 ms** / **24.9 ms** for Move pickup (React UI adoption: **46.3–46.5 ms**). Actual **+1 m Move commit/drop** across **75** movable objects (**75** local / **0** fallback) achieves P50 **54.1 ms** (0×) / **65.5 ms** (1×), P90 **154.7 ms** / **146.6 ms**, and Max **258.9 ms** / **230.0 ms**.
3. **Unity placement refusals & parity**: `exit-doorway-1` (refused: exit-below-ground), `psd-end-cover` (refused: floor).
4. **Web (Three.js)**: **108/108** objects succeed with click→render P50 **15478.7 ms** (0×) / **15077.8 ms** (1×), P90 **18110.4 ms** / **18074.1 ms**, P95 **19079.4 ms** / **19291.2 ms**, and Max **22327.0 ms** / **22382.1 ms** (slowest ≥ 250 ms: `room:info` 22327/21072 ms, `room:store` 22145/22263 ms, `room:ticket` 22083/22382 ms, `xray-scanner` 19526/22205 ms, `sign-ceiling` 19135/16440 ms, `wall` 19079/17801 ms). Move pickup is **167.1 ms** (0×) / **200.1 ms** (1×), **+1 m Move commit/drop** across **77** movable objects is P50 **15859.4 ms** (0×) / **15584.4 ms** (1×) (P90 **18170.2 / 18455.2 ms**, Max **20087.2 / 20883.0 ms**), and Eyedropper/Select pick is **55.9 ms** (0×) / **64.6 ms** (1×).
   - **Root cause of the bimodal Web regression (`CctvMonitorSystem` `hideUI` double-rebuild)**: On every station edit, `CctvMonitorSystem.syncMonitors()` marks all monitor panes dirty; when any placed monitor lies within `42 m` in the camera frustum (Tianhe's `monitor-ceiling-91` sits `22 m` from the concourse spot `[-14, -121, -5]`, and placing `monitor-wall` puts one directly in front of the camera), `withCaptureEnvironment(renderer, true)` toggles `ctx.hideUI = true → false` and calls `level.applyLevel()` twice. Because `EquipmentBatches` keys its view cache generation on `hideUI`, each edit/move triggers **two full 76k-module `BatchedMesh` rebuilds** (`~7.8 s + 5.7 s` + V8 GC) even though the edit's own delta `batches.sync` takes `~17 ms`.
   - **Bimodal split**: **70** near-monitor concourse/platform cases hit **16618 ms** (0×) / **16362 ms** (1×) place P50 (**16806 / 16407 ms** +1 m Move Drop P50); the **37** cases away from monitors (`wall`, `outdoor`, `rail`, `block/auto-walls`) achieve **710.0 ms** (0×) / **755.0 ms** (1×) place P50 (P90 **5054 / 4542 ms**, multi-level `escalator`/`lift`/`stair-*` `4.5–6.0 s`) and **415.4 / 599.1 ms** +1 m Move Drop P50 across **23** movable objects. Repeated unrecycled near-monitor rebuilds also accumulate retired `BatchedMesh` memory until ~10 sequential concourse edits throw inside `withCaptureEnvironment()` before `toggledVisibility = true`, leaving `ctx.hideUI = true` stuck; `run-web.mjs` recycles Chrome every 8 heavy rebuilds to measure each case cleanly.
5. **Unity WebGL (IL2CPP WASM)**: **105/108** objects succeed (**105** local / **0** fallback, **1** WASM OOM: `bridge`) with host-present P50 **176.2 ms** (0×) / **201.2 ms** (1×), P90 **282.9 ms** / **327.4 ms**, P95 **326.7 ms** / **359.0 ms**, and Max **3085.4 ms** / **2902.6 ms**. Actual **+1 m Move commit/drop** across **77** movable objects achieves P50 **176.3 ms** (0×) / **182.5 ms** (1×), P90 **215.0 / 224.3 ms**, and Max **386.4 / 398.1 ms**.

## Category Summary (Median Place / Median Eye-Sel Pick, ms)

| Category | Cases | Unity Exe 0× Place P50 | Unity Exe 0× Place Max | Unity Exe 0× Pick P50 | Unity Exe 1× Place P50 | Unity Exe 1× Place Max | Unity Exe 1× Pick P50 | Unity WebGL 0× Place P50 | Unity WebGL 0× Place Max | Unity WebGL 0× Pick P50 | Unity WebGL 1× Place P50 | Unity WebGL 1× Place Max | Unity WebGL 1× Pick P50 | Web 0× Place P50 | Web 0× Place Max | Web 0× Pick P50 | Web 1× Place P50 | Web 1× Place Max | Web 1× Pick P50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rooms (房间/亭) | 5 | 65.1 | 132.5 | 11.6 | 44.7 | 148.2 | 12.2 | 148.4 | 198.4 | 1.7 | 165.2 | 203.6 | 1.8 | 22083.3 | 22327.0 | 90.3 | 21072.1 | 22382.1 | 72.7 |
| Fare Zones (分区) | 3 | 42.0 | 54.3 | 5.0 | 46.5 | 96.1 | 6.9 | 147.0 | 149.8 | 1.3 | 153.6 | 174.2 | 1.3 | 18140.1 | 18151.7 | 59.3 | 15687.8 | 15968.3 | 98.1 |
| Structural & Roofs (结构/屋顶) | 15 | 36.6 | 241.3 | 10.3 | 41.5 | 207.7 | 10.6 | 168.8 | 254.6 | 1.6 | 168.8 | 286.7 | 1.4 | 16003.6 | 19079.4 | 75.9 | 15938.5 | 20071.8 | 74.3 |
| Rail / Tunnel / Bridge (轨道) | 3 | 260.7 | 11369.4 | 9.8 | 278.5 | 11657.9 | 10.4 | 227.8 | 326.7 | 5.1 | 238.4 | 331.4 | 5.7 | 1090.3 | 1270.9 | 70.8 | 1268.6 | 1316.8 | 88.7 |
| Equipment & Vertical (设备/扶梯/电梯/出入口) | 15 | 101.7 | 284.2 | 10.5 | 86.0 | 352.4 | 12.5 | 205.9 | 382.8 | 5.0 | 236.1 | 379.6 | 5.2 | 5807.3 | 18074.4 | 60.3 | 5671.0 | 15516.0 | 53.8 |
| Decor — Ceiling (吊顶装饰) | 13 | 37.7 | 98.0 | 11.1 | 51.3 | 111.3 | 12.6 | 180.8 | 348.0 | 4.9 | 202.8 | 341.5 | 5.6 | 16272.6 | 19134.6 | 53.2 | 15776.7 | 16977.5 | 69.8 |
| Decor — Wall (壁挂装饰) | 9 | 24.2 | 62.6 | 9.3 | 36.0 | 62.2 | 16.0 | 166.6 | 3085.4 | 4.8 | 182.4 | 2902.6 | 5.3 | 318.1 | 854.5 | 47.5 | 417.6 | 2129.1 | 65.4 |
| Decor — Floor (地面装饰) | 33 | 33.6 | 190.9 | 10.3 | 45.8 | 158.5 | 12.4 | 173.8 | 443.2 | 5.1 | 181.4 | 436.3 | 5.3 | 16054.5 | 19525.7 | 48.4 | 16829.7 | 22205.4 | 60.8 |
| Decor — Outdoor (室外设施) | 12 | 174.9 | 279.9 | 9.6 | 191.4 | 268.9 | 11.7 | 270.4 | 324.9 | 5.0 | 276.9 | 376.5 | 5.3 | 710.0 | 1453.0 | 63.3 | 760.3 | 1154.5 | 55.6 |

## Complete 108-Object Placement Latency Matrix (ms, Click → Rendered)

_Unity columns show native C# `first-frame-presented` (`hostPresentMs`); Web columns show click → first post-commit `WebGLRenderer.render()` completion (`clickToFirstRenderEndMs`)._

| # | Object ID | Label | Category | Gesture | Unity Exe 0× | Unity Exe 1× | Unity WebGL 0× | Unity WebGL 1× | Web 0× | Web 1× | Unity Path / Fallback | Unity Top Stage (Paused) |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `room:ticket` | Ticket Booth (售票亭) | room | drag | 132.5 | 148.2 | 198.4 | 203.6 | 22083.3 | 22382.1 | `local` | `StationEdit.StageLocalWorld` (41 ms) |
| 2 | `room:info` | Info Desk (客服中心) | room | drag | 70.9 | 39.8 | 164.3 | 165.2 | 22327.0 | 21072.1 | `local` | `StationEdit.StageLocalInstall` (16 ms) |
| 3 | `room:store` | Store Room Zone (商铺) | room | drag | 65.1 | 51.7 | 148.4 | 152.7 | 22144.9 | 22263.1 | `local` | `StationEdit.StageLocalWorld` (19 ms) |
| 4 | `room:toilet` | Restroom Zone (卫生间) | room | drag | 38.9 | 44.7 | 147.3 | 146.4 | 16259.1 | 11366.5 | `local` | `StationEdit.StageLocalWorld` (14 ms) |
| 5 | `room:office` | Office Room Zone (办公区) | room | drag | 39.0 | 43.0 | 144.4 | 168.9 | 16796.6 | 15403.0 | `local` | `StationEdit.StageLocalWorld` (14 ms) |
| 6 | `zone:unpaid` | Unpaid Zone (非付费区) | zone | drag | 42.0 | 46.5 | 149.8 | 174.2 | 17407.5 | 15687.8 | `local` | `StationEdit.StageLocalWorld` (17 ms) |
| 7 | `zone:paid` | Paid Zone (付费区) | zone | drag | 54.3 | 42.5 | 147.0 | 151.6 | 18151.7 | 15262.4 | `local` | `StationEdit.StageLocalWorld` (14 ms) |
| 8 | `zone:none` | Erase Zone (无分区) | zone | drag | 39.4 | 96.1 | 146.8 | 153.6 | 18140.1 | 15968.3 | `local` | `StationEdit.StageLocalWorld` (14 ms) |
| 9 | `block` | Block (方块) | structural | tap | 35.4 | 40.6 | 142.0 | 150.4 | 18110.4 | 16678.0 | `local` | `StationEdit.CellFinish` (24 ms) |
| 10 | `block/auto-walls` | Floor + Auto-Walls (自动墙) | structural | tap-hold | 133.7 | 144.5 | 200.6 | 212.2 | 675.2 | 715.3 | `local` | `StationEdit.CellFinish` (124 ms) |
| 11 | `wall` | Wall Column 4m (墙) | structural | tap | 55.8 | 41.5 | 148.4 | 151.8 | 19079.4 | 17800.7 | `local` | `StationEdit.CellFinish` (45 ms) |
| 12 | `half-wall` | Half Wall (半墙) | structural | tap | 36.2 | 37.8 | 142.5 | 150.9 | 18719.9 | 17206.0 | `local` | `StationEdit.CellFinish` (23 ms) |
| 13 | `half-corner` | Half Wall Corner (半墙角) | structural | tap | 32.7 | 36.5 | 143.8 | 147.6 | 14617.6 | 14537.9 | `local` | `StationEdit.CellFinish` (23 ms) |
| 14 | `tri-upper` | Upper Wedge (三角上) | structural | tap | 34.9 | 61.0 | 142.3 | 148.2 | 16003.6 | 15938.5 | `local` | `StationEdit.CellFinish` (24 ms) |
| 15 | `tri-lower` | Lower Wedge (三角下) | structural | tap | 33.2 | 37.0 | 142.9 | 150.3 | 16244.1 | 17369.7 | `local` | `StationEdit.CellFinish` (23 ms) |
| 16 | `suspended-ceiling` | Suspended Ceiling (吊顶) | structural | tap | 33.2 | 37.1 | 141.2 | 149.6 | 17129.9 | 17035.5 | `local` | `StationEdit.CellFinish` (23 ms) |
| 17 | `platform` | Platform Track (站台轨道) | rail | tap | 260.7 | 278.5 | 326.7 | 331.4 | 1270.9 | 1268.6 | `local` | `StationEdit.StageLocalWorld` (144 ms) |
| 18 | `tunnel` | Tunnel Extension (隧道) | rail | tap | 147.7 | 142.4 | 227.8 | 238.4 | 1090.3 | 1001.1 | `local` | `StationEdit.CommitLocalWorld` (45 ms) |
| 19 | `bridge` | Railway Bridge (轨道桥) | rail | tap | 11369.4 | 11657.9 | **WASM OOM** | **WASM OOM** | 1023.5 | 1316.8 | `local-bridge-pillars + full-stage-install` | `StationEdit.Build` (4617 ms) |
| 20 | `pillar-slim` | Slim Pillar (细柱) | structural | tap | 36.6 | 40.7 | 205.5 | 203.5 | 17525.6 | 18654.2 | `local` | `StationEdit.CellFinish` (29 ms) |
| 21 | `pillar-thick` | Thick Pillar (粗柱) | structural | tap | 33.2 | 37.4 | 168.8 | 168.8 | 19013.2 | 20071.8 | `local` | `StationEdit.CellFinish` (26 ms) |
| 22 | `roof` | Roof Slab (屋顶板) | structural | tap | 151.6 | 207.7 | 254.6 | 286.7 | 759.3 | 549.3 | `local` | `StationEdit.StageLocalWorld` (84 ms) |
| 23 | `roof-shell` | Roof Shell (无桁架屋顶) | structural | tap | 181.6 | 176.2 | 250.8 | 243.0 | 216.9 | 243.3 | `local` | `StationEdit.StageLocalWorld` (77 ms) |
| 24 | `roof-truss` | Roof Truss (桁架屋顶) | structural | tap | 241.3 | 147.1 | 236.9 | 241.4 | 469.1 | 216.0 | `local` | `StationEdit.StageLocalWorld` (78 ms) |
| 25 | `roof-tapered` | Roof Tapered Truss (锥形桁架) | structural | tap | 141.2 | 148.8 | 239.3 | 249.7 | 674.8 | 223.6 | `local` | `StationEdit.StageLocalWorld` (77 ms) |
| 26 | `roof-canopy` | Roof Column Canopy (雨棚) | structural | tap | 143.8 | 189.3 | 243.5 | 245.9 | 536.9 | 280.7 | `local` | `StationEdit.StageLocalWorld` (79 ms) |
| 27 | `gate` | Fare Gate Old (旧闸机) | equipment | tap | 47.9 | 86.0 | 205.9 | 236.1 | 15370.1 | 10750.3 | `local` | `StationEdit.CellFinish` (41 ms) |
| 28 | `gate-new` | Fare Gate New (新闸机) | equipment | tap | 38.5 | 42.3 | 181.2 | 176.0 | 16912.6 | 15084.1 | `local` | `StationEdit.CellFinish` (31 ms) |
| 29 | `fence` | Glass Fence (玻璃围栏) | equipment | tap | 33.4 | 37.8 | 175.4 | 176.2 | 17521.7 | 15077.8 | `local` | `StationEdit.CellFinish` (26 ms) |
| 30 | `fence-gate` | Fence Door (围栏门) | equipment | tap | 33.2 | 36.4 | 176.2 | 216.8 | 18074.4 | 15516.0 | `local` | `StationEdit.CellFinish` (26 ms) |
| 31 | `fence-steel-blue` | Blue Steel Fence (蓝钢围栏) | equipment | tap | 48.8 | 36.5 | 172.0 | 181.2 | 14584.5 | 10364.1 | `local` | `StationEdit.CellFinish` (40 ms) |
| 32 | `fence-iron` | Iron Fence (铁艺围栏) | equipment | tap | 49.9 | 37.0 | 177.3 | 219.4 | 17081.8 | 14861.0 | `local` | `StationEdit.CellFinish` (43 ms) |
| 33 | `escalator` | Escalator (扶梯) | equipment | tap | 174.5 | 176.7 | 382.8 | 379.6 | 5399.5 | 5159.7 | `local` | `StationEdit.StageLocalWorld` (89 ms) |
| 34 | `walkway` | Moving Walkway (自动步道) | equipment | tap | 188.5 | 159.5 | 244.3 | 249.7 | 742.9 | 1138.7 | `local` | `StationEdit.StageLocalWorld` (82 ms) |
| 35 | `lift` | Lift / Elevator (电梯) | equipment | tap | 195.9 | 220.5 | 257.7 | 260.6 | 5053.6 | 5339.7 | `local` | `StationEdit.StageLocalWorld` (89 ms) |
| 36 | `stair-straight` | Straight Stairs (直跑楼梯) | equipment | tap | 182.1 | 194.4 | 246.5 | 274.0 | 5443.9 | 4542.3 | `local` | `StationEdit.StageLocalWorld` (86 ms) |
| 37 | `stair-block` | Stair Block (楼梯块) | equipment | tap | 101.7 | 67.8 | 184.4 | 218.4 | 17882.6 | 15300.4 | `local` | `StationEdit.StageLocalInstall` (23 ms) |
| 38 | `stair-left90` | Turning Stairs 90° (左转楼梯) | equipment | tap | 156.5 | 164.7 | 248.9 | 258.6 | 5807.3 | 5671.0 | `local` | `StationEdit.StageLocalWorld` (86 ms) |
| 39 | `exit` | Covered Exit (有棚出入口) | equipment | tap | 284.2 | 352.4 | 316.4 | 331.4 | 1343.7 | 755.0 | `local` | `StationEdit.StageLocalWorld` (129 ms) |
| 40 | `exit-doorway-1` | Ground Doorway Exit (地面出入口) | equipment | tap | _refused_ | _refused_ | _refused_ | _refused_ | 789.5 | 786.6 | `refused` | — |
| 41 | `exit-virtual` | Virtual Exit (虚拟出入口) | equipment | tap | 275.4 | 285.3 | 324.9 | 359.0 | 1372.1 | 1793.1 | `local` | `StationEdit.StageLocalWorld` (127 ms) |
| 42 | `sign-ceiling` | Overhead Sign (吊挂指示牌) | decor-ceiling | tap | 56.3 | 55.8 | 222.4 | 239.2 | 19134.6 | 16440.4 | `local` | `StationEdit.CellFinish` (23 ms) |
| 43 | `tv` | Single Ceiling TV (单面电视) | decor-ceiling | tap | 98.0 | 111.3 | 209.3 | 213.7 | 14035.0 | 14192.8 | `local` | `StationEdit.CellFinish` (87 ms) |
| 44 | `tv-double` | Double Ceiling TV (双面电视) | decor-ceiling | tap | 64.0 | 99.4 | 206.7 | 206.5 | 15615.1 | 15092.2 | `local` | `StationEdit.CellFinish` (53 ms) |
| 45 | `monitor-ceiling` | Ceiling Monitor (吊顶显示器) | decor-ceiling | tap | 37.7 | 42.3 | 348.0 | 341.5 | 890.5 | 899.1 | `local` | `StationEdit.CellFinish` (14 ms) |
| 46 | `clock` | Analogue Clock (指针时钟) | decor-ceiling | tap | 29.3 | 31.4 | 170.2 | 202.8 | 18004.0 | 15569.2 | `local` | `StationEdit.CellFinish` (18 ms) |
| 47 | `clock-digital` | Digital Clock (数字时钟) | decor-ceiling | tap | 25.4 | 29.7 | 168.9 | 167.9 | 17338.8 | 16777.1 | `local` | `StationEdit.CellFinish` (15 ms) |
| 48 | `cctv` | Bullet CCTV (枪机监控) | decor-ceiling | tap | 27.4 | 59.2 | 166.6 | 172.2 | 16053.5 | 14870.9 | `local` | `StationEdit.CellFinish` (13 ms) |
| 49 | `cctv-ptz` | PTZ CCTV (球机监控) | decor-ceiling | tap | 25.3 | 29.0 | 171.9 | 170.2 | 17966.1 | 15776.7 | `local` | `StationEdit.CellFinish` (13 ms) |
| 50 | `cctv-dome` | Dome CCTV (半球监控) | decor-ceiling | tap | 24.6 | 28.2 | 167.6 | 172.4 | 16350.4 | 16454.5 | `local` | `StationEdit.CellFinish` (14 ms) |
| 51 | `light-circular` | Circular Light (圆灯) | decor-ceiling | tap | 48.6 | 51.3 | 180.8 | 190.8 | 17903.1 | 16977.5 | `local` | `StationEdit.CellFinish` (19 ms) |
| 52 | `light-rectangular` | Strip Light (条灯) | decor-ceiling | tap | 48.9 | 51.9 | 184.5 | 227.7 | 14620.7 | 14588.3 | `local` | `StationEdit.CellFinish` (19 ms) |
| 53 | `vent` | Ceiling Vent (通风口) | decor-ceiling | tap | 65.0 | 66.6 | 208.1 | 219.0 | 15440.5 | 15884.7 | `local` | `StationEdit.CellFinish` (53 ms) |
| 54 | `hanger-roof` | Roof Hanger (吊顶挂架) | decor-ceiling | tap | 37.6 | 29.5 | 166.6 | 187.3 | 16272.6 | 16898.8 | `local` | `StationEdit.CellFinish` (27 ms) |
| 55 | `sign-wall` | Wall Sign (壁挂指示牌) | decor-wall | tap | 62.6 | 48.9 | 182.5 | 182.4 | 318.1 | 354.6 | `local` | `StationEdit.CellFinish` (33 ms) |
| 56 | `billboard-wide` | Billboard 16:9 (广告牌) | decor-wall | tap | 24.0 | 60.2 | 170.2 | 172.9 | 368.3 | 138.1 | `local` | `StationEdit.CellFinish` (17 ms) |
| 57 | `billboard-16x9-4m` | Large Billboard 4m (大型广告牌) | decor-wall | tap | 23.4 | 50.2 | 166.6 | 204.6 | 383.3 | 475.9 | `local` | `StationEdit.CellFinish` (17 ms) |
| 58 | `glass-2x2` | Wall Glass 2×2 (玻璃板) | decor-wall | tap | 24.2 | 27.2 | 164.2 | 180.6 | 366.9 | 827.4 | `local` | `StationEdit.CellFinish` (14 ms) |
| 59 | `calligraphy-wei-h` | Station Name Calligraphy (站名书法) | decor-wall | tap | 23.6 | 25.6 | 3085.4 | 2902.6 | 118.1 | 447.1 | `local` | `StationEdit.CellFinish` (17 ms) |
| 60 | `linemap-wall` | Wall Network Map (壁挂线网图) | decor-wall | tap | 22.8 | 26.4 | 166.5 | 170.9 | 149.9 | 417.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 61 | `monitor-wall` | Wall Monitor (壁挂显示器) | decor-wall | tap | 33.0 | 36.0 | 948.9 | 1209.1 | 854.5 | 2129.1 | `local` | `StationEdit.CellFinish` (18 ms) |
| 62 | `urinal` | Urinal (小便池) | decor-wall | tap | 37.9 | 26.3 | 165.2 | 167.5 | 121.4 | 366.9 | `local` | `StationEdit.CellFinish` (28 ms) |
| 63 | `mirror` | Wall Mirror 2×2 (壁挂镜) | decor-wall | tap | 30.1 | 62.2 | 166.0 | 206.5 | 301.7 | 121.7 | `local` | `StationEdit.CellFinish` (13 ms) |
| 64 | `tvm` | Ticket Machine (售票机) | decor-floor | tap | 56.6 | 42.6 | 173.7 | 196.4 | 17608.8 | 18102.4 | `local` | `StationEdit.CellFinish` (49 ms) |
| 65 | `vending` | Vending Machine (自动售货机) | decor-floor | tap | 33.3 | 43.6 | 173.5 | 178.0 | 14561.9 | 14752.8 | `local` | `StationEdit.CellFinish` (26 ms) |
| 66 | `vending-wide` | Wide Vending Machine (宽幅售货机) | decor-floor | tap | 36.7 | 75.4 | 177.7 | 184.0 | 16270.7 | 17037.4 | `local` | `StationEdit.CellFinish` (29 ms) |
| 67 | `atm` | ATM Machine (自动取款机) | decor-floor | tap | 33.4 | 42.9 | 173.8 | 181.8 | 16054.5 | 16623.0 | `local` | `StationEdit.CellFinish` (27 ms) |
| 68 | `xray-scanner` | X-Ray Baggage Scanner (安检机) | decor-floor | tap | 34.1 | 60.0 | 176.6 | 179.1 | 19525.7 | 22205.4 | `local` | `StationEdit.CellFinish` (27 ms) |
| 69 | `metal-detector` | Metal Detector Arch (安检门) | decor-floor | tap | 35.0 | 44.2 | 179.9 | 213.6 | 17332.8 | 17918.5 | `local` | `StationEdit.CellFinish` (27 ms) |
| 70 | `hanger-post` | Post Hanger (立柱挂架) | decor-floor | tap | 35.0 | 46.5 | 173.8 | 176.7 | 15652.4 | 16283.1 | `local` | `StationEdit.CellFinish` (28 ms) |
| 71 | `electrical-cabinet` | Equipment Cabinet (设备柜) | decor-floor | tap | 65.6 | 42.2 | 170.0 | 201.2 | 17151.8 | 17145.6 | `local` | `StationEdit.CellFinish` (58 ms) |
| 72 | `tactile-guide` | Tactile Guide (行进盲道) | decor-floor | tap | 55.3 | 29.8 | 168.9 | 172.9 | 17897.3 | 18390.5 | `local` | `StationEdit.CellFinish` (48 ms) |
| 73 | `tactile-warning` | Tactile Warning (提示盲道) | decor-floor | tap | 59.4 | 117.3 | 170.1 | 173.3 | 14114.8 | 14653.3 | `local` | `StationEdit.CellFinish` (52 ms) |
| 74 | `tactile-warning-strip` | Tactile Warning Strip (条状盲道) | decor-floor | tap | 47.6 | 51.3 | 169.5 | 169.8 | 15543.8 | 16829.7 | `local` | `StationEdit.CellFinish` (37 ms) |
| 75 | `floor-mark-boarding` | Boarding Arrows (候车箭头) | decor-floor | tap | 26.8 | 45.6 | 167.4 | 216.5 | 16837.2 | 16712.1 | `local` | `StationEdit.CellFinish` (20 ms) |
| 76 | `floor-mark-waiting` | Queue Lines (排队线) | decor-floor | tap | 26.8 | 29.9 | 166.8 | 173.6 | 17642.2 | 17147.9 | `local` | `StationEdit.CellFinish` (19 ms) |
| 77 | `floor-mark-direction` | Direction Guide (方向指引) | decor-floor | tap | 27.2 | 29.1 | 169.7 | 176.6 | 15001.0 | 14527.9 | `local` | `StationEdit.CellFinish` (20 ms) |
| 78 | `bench-steel-1` | Steel Bench (不锈钢座椅) | decor-floor | tap | 32.9 | 68.8 | 176.6 | 190.4 | 15914.8 | 15485.7 | `local` | `StationEdit.CellFinish` (26 ms) |
| 79 | `bench-wood-1` | Wooden Bench (木座椅) | decor-floor | tap | 32.9 | 76.5 | 175.0 | 181.3 | 16297.6 | 16361.9 | `local` | `StationEdit.CellFinish` (26 ms) |
| 80 | `shelf-dark-tall` | Tall Retail Shelf (高货架) | decor-floor | tap | 44.6 | 85.5 | 175.8 | 228.3 | 17801.7 | 16941.0 | `local` | `StationEdit.CellFinish` (33 ms) |
| 81 | `shelf-cooler` | Cooler Shelf (冷柜货架) | decor-floor | tap | 114.1 | 74.8 | 176.0 | 178.5 | 14744.3 | 10248.9 | `local` | `StationEdit.CellFinish` (107 ms) |
| 82 | `desk` | Office Desk (办公桌) | decor-floor | tap | 24.7 | 28.5 | 172.9 | 180.0 | 15478.7 | 14751.6 | `local` | `StationEdit.CellFinish` (18 ms) |
| 83 | `checkout` | Shop Checkout (收银台) | decor-floor | tap | 32.8 | 113.3 | 174.0 | 181.4 | 16898.1 | 15809.5 | `local` | `StationEdit.CellFinish` (25 ms) |
| 84 | `checkout-cafe-pastry` | Cafe Pastry Counter (烘焙柜台) | decor-floor | tap | 33.3 | 67.7 | 173.9 | 183.2 | 17961.2 | 16608.2 | `local` | `StationEdit.CellFinish` (26 ms) |
| 85 | `cubicle` | Toilet Cubicle (厕所隔间) | decor-floor | tap | 34.9 | 45.5 | 180.7 | 229.7 | 14738.2 | 15157.7 | `local` | `StationEdit.CellFinish` (28 ms) |
| 86 | `cubicle-toilet` | Standalone Toilet (独立马桶) | decor-floor | tap | 70.9 | 45.8 | 178.4 | 179.5 | 16138.8 | 17279.1 | `local` | `StationEdit.CellFinish` (64 ms) |
| 87 | `sink` | Restroom Sink (洗手池) | decor-floor | tap | 33.6 | 99.2 | 176.6 | 191.1 | 16618.1 | 18074.1 | `local` | `StationEdit.CellFinish` (26 ms) |
| 88 | `bin` | Trash Bin (垃圾桶) | decor-floor | tap | 24.7 | 28.2 | 170.5 | 204.3 | 17339.9 | 19291.2 | `local` | `StationEdit.CellFinish` (18 ms) |
| 89 | `extinguisher` | Fire Cabinet (灭火器箱) | decor-floor | tap | 25.8 | 59.9 | 171.4 | 172.9 | 9783.1 | 15279.9 | `local` | `StationEdit.CellFinish` (18 ms) |
| 90 | `curtain-wall` | Glass Curtain Wall (玻璃幕墙) | decor-floor | tap | 23.9 | 27.8 | 166.6 | 169.4 | 14609.5 | 17229.1 | `local` | `StationEdit.CellFinish` (17 ms) |
| 91 | `psd-end` | PSD End Door (屏蔽端门) | decor-floor | tap | 190.9 | 158.5 | 443.2 | 436.3 | 15700.4 | 17659.9 | `local` | `StationEdit.CellFinish` (176 ms) |
| 92 | `psd-end-cover` | PSD Screen Cover (屏蔽门盖板) | decor-floor | tap | _refused_ | _refused_ | _refused_ | _refused_ | 15565.0 | 17355.9 | `refused` | — |
| 93 | `rail-signal` | Rail Signal (信号机) | decor-floor | tap | 92.4 | 67.3 | 203.0 | 217.8 | 15482.7 | 18603.7 | `local` | `StationEdit.CellFinish` (85 ms) |
| 94 | `linemap-stand` | Standing Network Map (立式线网图) | decor-floor | tap | 24.1 | 27.3 | 167.5 | 209.5 | 14631.0 | 14593.2 | `local` | `StationEdit.CellFinish` (17 ms) |
| 95 | `door-steel-1` | Steel Doorway (不锈钢门) | decor-floor | tap | 35.0 | 45.9 | 175.0 | 198.3 | 15623.3 | 15943.2 | `local` | `StationEdit.CellFinish` (28 ms) |
| 96 | `noise-barrier` | Noise Barrier (全高声屏障) | decor-floor | tap | 31.7 | 43.5 | 173.3 | 180.7 | 16722.2 | 17360.6 | `local` | `StationEdit.CellFinish` (25 ms) |
| 97 | `sidewalk` | Sidewalk Tile (人行道) | decor-outdoor | tap | 175.2 | 155.6 | 273.5 | 288.5 | 348.8 | 849.4 | `local` | `StationEdit.StageLocalWorld` (92 ms) |
| 98 | `lawn` | Lawn Tile (草坪) | decor-outdoor | tap | 173.5 | 191.4 | 270.4 | 327.4 | 478.5 | 450.1 | `local` | `StationEdit.StageLocalWorld` (106 ms) |
| 99 | `lawn-striped` | Striped Lawn Tile (条纹草坪) | decor-outdoor | tap | 174.9 | 268.9 | 272.6 | 273.2 | 273.1 | 506.8 | `local` | `StationEdit.StageLocalWorld` (109 ms) |
| 100 | `tree` | Street Tree (行道树) | decor-outdoor | tap | 165.4 | 146.0 | 324.9 | 376.5 | 771.6 | 1008.0 | `local` | `StationEdit.CellFinish` (159 ms) |
| 101 | `road` | Road Segment 14m (道路) | decor-outdoor | drag | 216.5 | 243.8 | 261.2 | 276.9 | 1453.0 | 905.0 | `local` | `StationEdit.StageLocalWorld` (101 ms) |
| 102 | `traffic-light` | Traffic Light (红绿灯) | decor-outdoor | tap | 279.9 | 257.3 | 278.1 | 301.4 | 708.6 | 171.9 | `local` | `StationEdit.CellFinish` (274 ms) |
| 103 | `ac-unit` | Outdoor AC Unit (空调外机) | decor-outdoor | tap | 167.1 | 193.4 | 247.2 | 257.2 | 715.8 | 511.3 | `local` | `StationEdit.CellFinish` (161 ms) |
| 104 | `guidepost` | Wayfinding Post (导向柱) | decor-outdoor | tap | 206.0 | 230.9 | 282.9 | 291.0 | 1387.1 | 1154.5 | `local` | `StationEdit.CellFinish` (199 ms) |
| 105 | `busstop-short` | Bus Stop Shelter (公交站) | decor-outdoor | tap | 271.8 | 224.4 | 289.2 | 333.9 | 842.3 | 895.4 | `local` | `StationEdit.CellFinish` (263 ms) |
| 106 | `cctv-post` | Outdoor Post CCTV (立柱监控) | decor-outdoor | tap | 226.4 | 156.9 | 240.6 | 251.3 | 710.0 | 760.3 | `local` | `StationEdit.CellFinish` (221 ms) |
| 107 | `court-pickleball` | Pickleball Court (匹克球场) | decor-outdoor | tap | 133.7 | 142.8 | 237.3 | 260.6 | 784.3 | 848.9 | `local` | `StationEdit.CellFinish` (128 ms) |
| 108 | `court-divider` | Court Divider Net (球场分隔网) | decor-outdoor | tap | 147.2 | 149.7 | 239.8 | 251.9 | 245.4 | 450.1 | `local` | `StationEdit.CellFinish` (141 ms) |

## Complete 108-Object Movement & Pick Latency Matrix (ms, Click → Picked / Relocated / Rendered)

_Format: `Move Pick` = Unity `Host Ack / React UI Adopt` or Web `Render End / Presented`; `Move Drop` = +1 m east relocation commit (`hostPresentMs` on Unity, `clickToFirstRenderEndMs` on Web; `n/a` when non-movable); `Eye/Sel` = Eyedropper/Select pick._

| # | Object ID | Category | Unity Exe 0× Move Pick | Unity Exe 0× Move Drop | Unity Exe 0× Eye/Sel | Unity Exe 1× Move Pick | Unity Exe 1× Move Drop | Unity Exe 1× Eye/Sel | Unity WebGL 0× Move Pick | Unity WebGL 0× Move Drop | Unity WebGL 0× Eye/Sel | Unity WebGL 1× Move Pick | Unity WebGL 1× Move Drop | Unity WebGL 1× Eye/Sel | Web 0× Move Pick | Web 0× Move Drop | Web 0× Eye/Sel | Web 1× Move Pick | Web 1× Move Drop | Web 1× Eye/Sel |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `room:ticket` | room | n/a | n/a | 11.6 / 45.3 | n/a | n/a | 12.2 / 46.0 | n/a | n/a | 5.8 / 82.0 | n/a | n/a | 5.3 / 80.6 | n/a | n/a | 55.0 / 112.2 | n/a | n/a | 47.7 / 416.1 |
| 2 | `room:info` | room | n/a | n/a | 8.3 / 46.3 | n/a | n/a | 14.3 / 45.7 | n/a | n/a | 4.9 / 85.7 | n/a | n/a | 5.2 / 83.7 | n/a | n/a | 43.6 / 113.3 | n/a | n/a | 48.8 / 370.9 |
| 3 | `room:store` | room | n/a | n/a | 14.0 / 41.9 | n/a | n/a | 15.0 / 48.6 | n/a | n/a | 1.7 / 47.7 | n/a | n/a | 1.8 / 60.9 | n/a | n/a | 93.2 / 183.9 | n/a | n/a | 72.7 / 163.0 |
| 4 | `room:toilet` | room | n/a | n/a | 14.5 / 35.1 | n/a | n/a | 4.6 / 46.3 | n/a | n/a | 1.3 / 49.0 | n/a | n/a | 1.5 / 50.6 | n/a | n/a | 93.2 / 186.6 | n/a | n/a | 253.6 / 312.5 |
| 5 | `room:office` | room | n/a | n/a | 5.4 / 46.2 | n/a | n/a | 6.6 / 31.7 | n/a | n/a | 1.3 / 47.0 | n/a | n/a | 1.7 / 59.6 | n/a | n/a | 90.3 / 193.0 | n/a | n/a | 108.5 / 398.0 |
| 6 | `zone:unpaid` | zone | n/a | n/a | 5.0 / 45.8 | n/a | n/a | 6.9 / 47.0 | n/a | n/a | 1.3 / 52.6 | n/a | n/a | 1.3 / 50.3 | n/a | n/a | 111.6 / 174.9 | n/a | n/a | 116.7 / 227.7 |
| 7 | `zone:paid` | zone | n/a | n/a | 4.4 / 46.1 | n/a | n/a | 4.2 / 46.1 | n/a | n/a | 1.4 / 48.9 | n/a | n/a | 1.3 / 66.2 | n/a | n/a | 58.3 / 126.0 | n/a | n/a | 65.7 / 149.5 |
| 8 | `zone:none` | zone | n/a | n/a | 13.1 / 47.4 | n/a | n/a | 12.8 / 46.6 | n/a | n/a | 1.2 / 49.3 | n/a | n/a | 1.3 / 48.2 | n/a | n/a | 59.3 / 125.1 | n/a | n/a | 98.1 / 185.7 |
| 9 | `block` | structural | n/a | n/a | 13.0 / 46.3 | n/a | n/a | 14.0 / 48.2 | n/a | n/a | 1.3 / 46.8 | n/a | n/a | 1.4 / 38.8 | n/a | n/a | 57.9 / 349.2 | n/a | n/a | 133.1 / 206.8 |
| 10 | `block/auto-walls` | structural | n/a | n/a | 5.5 / 46.0 | n/a | n/a | 7.5 / 45.8 | n/a | n/a | 1.3 / 49.6 | n/a | n/a | 1.4 / 49.1 | n/a | n/a | 75.9 / 211.9 | n/a | n/a | 61.2 / 343.4 |
| 11 | `wall` | structural | n/a | n/a | 4.2 / 45.1 | n/a | n/a | 12.9 / 46.2 | n/a | n/a | 1.3 / 43.9 | n/a | n/a | 1.3 / 50.8 | n/a | n/a | 89.0 / 161.2 | n/a | n/a | 128.4 / 186.8 |
| 12 | `half-wall` | structural | n/a | n/a | 11.0 / 31.4 | n/a | n/a | 10.4 / 46.8 | n/a | n/a | 1.6 / 58.7 | n/a | n/a | 1.3 / 48.0 | n/a | n/a | 94.5 / 191.3 | n/a | n/a | 61.3 / 130.0 |
| 13 | `half-corner` | structural | n/a | n/a | 7.2 / 46.3 | n/a | n/a | 15.3 / 42.8 | n/a | n/a | 1.3 / 49.7 | n/a | n/a | 1.4 / 50.3 | n/a | n/a | 121.8 / 224.0 | n/a | n/a | 71.3 / 365.5 |
| 14 | `tri-upper` | structural | n/a | n/a | 10.3 / 46.2 | n/a | n/a | 10.6 / 47.0 | n/a | n/a | 1.5 / 60.0 | n/a | n/a | 1.3 / 51.2 | n/a | n/a | 94.7 / 187.2 | n/a | n/a | 138.1 / 207.4 |
| 15 | `tri-lower` | structural | n/a | n/a | 15.2 / 42.8 | n/a | n/a | 7.5 / 45.9 | n/a | n/a | 1.3 / 47.4 | n/a | n/a | 1.3 / 50.2 | n/a | n/a | 137.8 / 220.7 | n/a | n/a | 123.7 / 279.8 |
| 16 | `suspended-ceiling` | structural | n/a | n/a | 8.3 / 46.2 | n/a | n/a | 10.6 / 47.2 | n/a | n/a | 1.3 / 39.8 | n/a | n/a | 1.3 / 50.5 | n/a | n/a | 88.3 / 188.7 | n/a | n/a | 142.2 / 204.7 |
| 17 | `platform` | rail | n/a | n/a | 8.8 / 46.8 | n/a | n/a | 10.4 / 46.1 | n/a | n/a | 5.1 / 60.6 | n/a | n/a | 5.7 / 87.2 | n/a | n/a | 70.8 / 183.8 | n/a | n/a | 88.7 / 285.8 |
| 18 | `tunnel` | rail | n/a | n/a | 9.8 / 46.8 | n/a | n/a | 9.4 / 47.8 | n/a | n/a | 5.1 / 61.5 | n/a | n/a | 6.2 / 78.4 | n/a | n/a | 162.3 / 239.3 | n/a | n/a | 128.9 / 252.5 |
| 19 | `bridge` | rail | n/a | n/a | 32.0 / 66.5 | n/a | n/a | 24.0 / 46.1 | **WASM OOM** | **WASM OOM** | **WASM OOM** | **WASM OOM** | **WASM OOM** | **WASM OOM** | n/a | n/a | 55.5 / 118.0 | n/a | n/a | 51.3 / 147.1 |
| 20 | `pillar-slim` | structural | 23.5 / 46.5 | 54.1 | 9.8 / 45.9 | 27.7 / 47.9 | 116.9 | 17.8 / 46.3 | 13.2 / 67.3 | 184.2 | 5.2 / 65.0 | 13.4 / 67.9 | 183.2 | 4.9 / 75.1 | 181.9 / 253.9 | 18695.7 | 52.4 / 153.1 | 263.0 / 374.5 | 18937.4 | 58.0 / 218.5 |
| 21 | `pillar-thick` | structural | 18.7 / 46.6 | 54.8 | 17.0 / 46.5 | 20.8 / 48.0 | 116.1 | 8.3 / 47.5 | 12.8 / 80.8 | 178.6 | 5.4 / 62.9 | 12.4 / 61.5 | 174.9 | 5.1 / 72.4 | 274.2 / 368.6 | 19986.4 | 63.7 / 187.5 | 185.5 / 257.9 | 19679.7 | 76.2 / 212.7 |
| 22 | `roof` | structural | n/a | n/a | 22.2 / 50.4 | n/a | n/a | 9.0 / 48.7 | n/a | n/a | 4.7 / 72.0 | n/a | n/a | 5.4 / 65.9 | n/a | n/a | 78.0 / 239.6 | n/a | n/a | 160.1 / 242.1 |
| 23 | `roof-shell` | structural | n/a | n/a | 19.5 / 45.6 | n/a | n/a | 30.3 / 45.9 | n/a | n/a | 13.1 / 74.4 | n/a | n/a | 12.9 / 79.3 | n/a | n/a | 50.8 / 113.9 | n/a | n/a | 65.4 / 225.1 |
| 24 | `roof-truss` | structural | n/a | n/a | 18.5 / 46.5 | n/a | n/a | 18.4 / 46.1 | n/a | n/a | 10.1 / 79.2 | n/a | n/a | 10.2 / 82.0 | n/a | n/a | 52.9 / 119.3 | n/a | n/a | 57.7 / 158.1 |
| 25 | `roof-tapered` | structural | n/a | n/a | 8.3 / 47.3 | n/a | n/a | 8.8 / 48.2 | n/a | n/a | 10.1 / 76.2 | n/a | n/a | 11.7 / 92.1 | n/a | n/a | 51.4 / 115.4 | n/a | n/a | 64.6 / 199.8 |
| 26 | `roof-canopy` | structural | n/a | n/a | 8.6 / 49.2 | n/a | n/a | 58.1 / 70.7 | n/a | n/a | 5.2 / 82.6 | n/a | n/a | 5.4 / 72.5 | n/a | n/a | 52.3 / 126.0 | n/a | n/a | 74.3 / 152.4 |
| 27 | `gate` | equipment | 24.1 / 46.0 | 58.8 | 10.7 / 50.8 | 26.4 / 46.5 | 87.2 | 15.9 / 52.7 | 15.6 / 65.9 | 187.4 | 5.3 / 96.1 | 16.7 / 67.5 | 184.8 | 5.2 / 80.9 | 599.0 / 879.4 | 16409.7 | 60.5 / 119.4 | 569.8 / 613.3 | 15441.6 | 65.4 / 154.6 |
| 28 | `gate-new` | equipment | 27.6 / 49.2 | 57.5 | 9.4 / 51.8 | 25.9 / 41.2 | 63.4 | 13.2 / 47.1 | 14.8 / 64.6 | 182.4 | 5.1 / 78.4 | 15.4 / 66.9 | 177.9 | 5.7 / 83.2 | 542.1 / 848.7 | 17126.0 | 75.8 / 173.7 | 508.5 / 769.4 | 15355.9 | 56.8 / 134.4 |
| 29 | `fence` | equipment | 22.9 / 38.9 | 50.4 | 8.6 / 46.0 | 23.3 / 46.5 | 57.0 | 8.5 / 48.4 | 12.9 / 68.6 | 174.7 | 4.6 / 74.5 | 12.9 / 78.6 | 193.4 | 5.1 / 83.2 | 121.9 / 247.0 | 17900.8 | 60.3 / 181.9 | 79.5 / 179.7 | 14742.5 | 42.7 / 147.7 |
| 30 | `fence-gate` | equipment | 27.2 / 48.4 | 48.4 | 9.6 / 48.1 | 23.5 / 46.5 | 55.1 | 9.7 / 44.2 | 12.3 / 67.4 | 173.7 | 4.7 / 72.7 | 13.3 / 66.6 | 179.5 | 5.2 / 93.1 | 170.7 / 231.5 | 18758.1 | 54.0 / 194.0 | 116.0 / 243.9 | 16153.9 | 43.0 / 133.7 |
| 31 | `fence-steel-blue` | equipment | 20.7 / 45.9 | 49.7 | 10.0 / 48.8 | 25.1 / 45.9 | 56.2 | 8.6 / 45.7 | 12.9 / 55.4 | 178.8 | 4.8 / 73.9 | 13.9 / 55.9 | 172.7 | 5.1 / 74.8 | 171.4 / 254.4 | 16375.2 | 125.4 / 243.3 | 138.1 / 248.1 | 14400.3 | 53.1 / 169.8 |
| 32 | `fence-iron` | equipment | 20.7 / 41.7 | 98.4 | 10.0 / 47.1 | 22.3 / 42.7 | 57.6 | 12.5 / 46.1 | 13.1 / 62.2 | 179.1 | 4.4 / 71.7 | 13.8 / 64.9 | 178.2 | 5.6 / 81.6 | 117.3 / 234.9 | 16806.2 | 49.4 / 171.9 | 119.6 / 400.7 | 15073.4 | 47.7 / 174.2 |
| 33 | `escalator` | equipment | 24.9 / 47.6 | 189.7 | 11.7 / 47.8 | 29.8 / 52.7 | 158.3 | 13.1 / 46.0 | 17.6 / 67.8 | 241.7 | 6.5 / 77.7 | 17.7 / 72.1 | 244.5 | 7.5 / 84.3 | 348.3 / 684.1 | 1044.7 | 52.4 / 148.4 | 156.9 / 278.9 | 998.2 | 64.3 / 222.0 |
| 34 | `walkway` | equipment | n/a | n/a | 14.7 / 46.1 | 27.1 / 49.8 | 145.2 | 18.8 / 46.1 | 17.4 / 56.7 | 215.0 | 6.9 / 80.5 | 18.5 / 72.8 | 214.7 | 7.8 / 72.3 | 184.7 / 298.5 | 516.0 | 54.1 / 165.5 | 265.7 / 368.0 | 737.9 | 64.7 / 178.6 |
| 35 | `lift` | equipment | n/a | n/a | 11.1 / 45.2 | n/a | n/a | 10.9 / 30.8 | n/a | n/a | 5.8 / 83.7 | n/a | n/a | 6.7 / 93.9 | n/a | n/a | 63.5 / 165.0 | n/a | n/a | 52.1 / 147.3 |
| 36 | `stair-straight` | equipment | 24.1 / 39.0 | 155.2 | 14.7 / 53.7 | 26.6 / 50.3 | 113.6 | 16.1 / 46.2 | 15.7 / 67.6 | 206.1 | 5.0 / 94.3 | 16.7 / 56.8 | 224.3 | 5.1 / 87.8 | 267.2 / 337.8 | 1088.7 | 49.0 / 157.4 | 389.6 / 491.1 | 897.0 | 46.5 / 148.1 |
| 37 | `stair-block` | equipment | 23.2 / 39.2 | 89.6 | 10.6 / 45.8 | 24.5 / 49.2 | 72.1 | 10.7 / 45.9 | 16.0 / 64.1 | 185.7 | 4.6 / 74.4 | 16.3 / 68.9 | 184.0 | 4.9 / 63.8 | 157.7 / 220.1 | 18431.1 | 149.1 / 208.1 | 81.9 / 160.1 | 15581.4 | 52.7 / 131.0 |
| 38 | `stair-left90` | equipment | 24.6 / 49.3 | 107.6 | 14.1 / 52.6 | 24.8 / 43.5 | 115.6 | 15.4 / 52.3 | 16.6 / 55.4 | 211.4 | 5.0 / 79.3 | 16.4 / 66.0 | 220.3 | 4.9 / 86.7 | 129.3 / 263.3 | 961.8 | 50.2 / 154.4 | 258.7 / 347.1 | 871.3 | 199.0 / 284.1 |
| 39 | `exit` | equipment | 28.8 / 47.1 | 258.9 | 10.5 / 46.5 | 24.9 / 46.2 | 230.0 | 11.1 / 49.8 | 13.7 / 67.5 | 274.3 | 5.6 / 64.3 | 14.6 / 67.5 | 279.1 | 5.6 / 65.5 | 611.0 / 692.7 | 846.9 | 66.5 / 136.6 | 1023.6 / 1106.4 | 937.0 | 53.8 / 143.7 |
| 40 | `exit-doorway-1` | equipment | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 501.2 / 566.6 | 781.3 | 41.2 / 109.4 | 558.8 / 859.3 | 838.1 | 72.9 / 165.4 |
| 41 | `exit-virtual` | equipment | 20.7 / 46.5 | 230.6 | 9.6 / 48.5 | 23.5 / 34.0 | 227.5 | 19.0 / 45.3 | 13.5 / 64.2 | 267.5 | 5.1 / 74.9 | 14.5 / 78.3 | 275.6 | 5.5 / 78.6 | 1280.9 / 1363.3 | 1495.5 | 70.9 / 171.5 | 1394.4 / 1474.7 | 1544.1 | 70.0 / 154.8 |
| 42 | `sign-ceiling` | decor-ceiling | n/a | n/a | 16.2 / 47.5 | n/a | n/a | 17.6 / 46.2 | 11.3 / 65.9 | 183.7 | 4.8 / 75.3 | 12.0 / 55.3 | 187.8 | 5.6 / 92.1 | 569.5 / 627.4 | 19007.5 | 40.1 / 101.5 | 550.4 / 838.8 | 16508.5 | 80.3 / 320.7 |
| 43 | `tv` | decor-ceiling | 20.0 / 48.8 | 117.0 | 8.6 / 47.6 | 20.2 / 41.8 | 85.2 | 12.1 / 46.5 | 12.8 / 63.6 | 203.7 | 4.8 / 85.0 | 14.2 / 63.3 | 213.2 | 5.4 / 87.6 | 966.3 / 1033.9 | 15124.0 | 53.2 / 342.8 | 798.8 / 976.0 | 14554.5 | 227.7 / 322.7 |
| 44 | `tv-double` | decor-ceiling | 24.2 / 46.3 | 113.8 | 11.1 / 46.0 | 21.3 / 37.2 | 86.5 | 13.1 / 46.1 | 14.2 / 67.1 | 208.8 | 5.7 / 67.2 | 14.1 / 65.9 | 213.4 | 5.2 / 72.0 | 768.7 / 847.5 | 15414.8 | 56.4 / 284.6 | 764.4 / 834.8 | 14799.5 | 270.9 / 355.1 |
| 45 | `monitor-ceiling` | decor-ceiling | 20.4 / 42.8 | 45.2 | 8.1 / 46.5 | 25.3 / 36.1 | 48.4 | 12.6 / 49.9 | 11.3 / 59.2 | 178.3 | 4.9 / 81.4 | 13.5 / 55.3 | 178.6 | 5.4 / 80.8 | 476.0 / 541.1 | 1316.8 | 48.4 / 112.9 | 501.4 / 842.6 | 1285.6 | 69.8 / 362.6 |
| 46 | `clock` | decor-ceiling | 19.3 / 48.9 | 42.3 | 10.6 / 47.0 | 22.4 / 46.7 | 45.4 | 17.8 / 44.6 | 13.2 / 53.1 | 171.1 | 5.8 / 72.1 | 13.8 / 65.8 | 173.4 | 5.6 / 94.2 | 205.7 / 266.7 | 17315.4 | 44.5 / 162.3 | 103.5 / 175.3 | 16061.1 | 155.0 / 213.9 |
| 47 | `clock-digital` | decor-ceiling | 18.9 / 44.2 | 40.0 | 9.8 / 45.6 | 18.9 / 40.4 | 44.2 | 11.6 / 45.2 | 12.4 / 65.0 | 165.8 | 4.7 / 75.7 | 11.8 / 58.6 | 165.9 | 5.0 / 75.1 | 574.8 / 664.4 | 18698.7 | 41.7 / 136.1 | 542.2 / 868.0 | 17032.9 | 60.4 / 304.7 |
| 48 | `cctv` | decor-ceiling | 20.1 / 42.9 | 41.9 | 17.6 / 46.7 | 21.2 / 43.0 | 46.1 | 11.2 / 46.2 | 12.7 / 66.9 | 167.6 | 5.2 / 76.2 | 13.4 / 65.3 | 172.0 | 5.6 / 69.3 | 160.5 / 289.1 | 17362.9 | 149.9 / 226.3 | 295.0 / 363.5 | 15626.2 | 47.5 / 359.1 |
| 49 | `cctv-ptz` | decor-ceiling | 21.7 / 47.2 | 42.8 | 11.5 / 46.2 | 24.8 / 46.9 | 45.1 | 11.9 / 47.3 | 12.2 / 64.3 | 169.7 | 5.0 / 63.2 | 12.2 / 63.2 | 174.0 | 5.6 / 84.4 | 194.9 / 560.6 | 16440.3 | 64.9 / 156.8 | 92.0 / 380.9 | 15606.8 | 43.6 / 328.8 |
| 50 | `cctv-dome` | decor-ceiling | 21.1 / 50.0 | 41.9 | 11.8 / 45.2 | 24.8 / 46.6 | 45.7 | 16.8 / 46.3 | 12.3 / 63.6 | 167.9 | 5.4 / 67.1 | 13.1 / 55.6 | 181.7 | 11.1 / 81.8 | 148.8 / 220.2 | 16830.7 | 59.6 / 216.3 | 121.3 / 267.1 | 16366.0 | 43.7 / 125.9 |
| 51 | `light-circular` | decor-ceiling | 24.1 / 45.8 | 67.5 | 9.1 / 45.4 | 29.1 / 46.9 | 71.2 | 11.8 / 46.6 | 14.4 / 55.2 | 181.0 | 4.7 / 91.0 | 15.7 / 55.0 | 192.1 | 5.6 / 82.9 | 151.9 / 231.0 | 18000.4 | 48.7 / 138.5 | 80.3 / 368.2 | 18455.2 | 173.1 / 244.1 |
| 52 | `light-rectangular` | decor-ceiling | 25.8 / 47.2 | 109.8 | 8.7 / 46.0 | 42.1 / 48.1 | 70.5 | 9.3 / 46.2 | 14.5 / 66.9 | 184.0 | 4.7 / 72.7 | 15.0 / 66.7 | 183.9 | 4.8 / 86.3 | 92.7 / 345.4 | 15078.0 | 41.2 / 121.3 | 189.2 / 290.0 | 15018.3 | 46.4 / 333.7 |
| 53 | `vent` | decor-ceiling | 24.6 / 46.2 | 83.6 | 15.8 / 51.6 | 26.3 / 49.1 | 85.9 | 13.3 / 46.7 | 14.3 / 67.1 | 205.9 | 5.0 / 77.4 | 14.7 / 72.5 | 203.6 | 5.7 / 95.7 | 81.3 / 144.8 | 15865.0 | 56.2 / 177.7 | 88.9 / 386.0 | 15760.6 | 40.8 / 347.3 |
| 54 | `hanger-roof` | decor-ceiling | 27.8 / 50.6 | 53.7 | 17.8 / 47.6 | 55.6 / 62.2 | 57.4 | 13.0 / 50.3 | 19.6 / 63.7 | 176.6 | 4.7 / 81.2 | 18.4 / 69.6 | 178.1 | 5.0 / 77.3 | 163.9 / 235.0 | 16998.9 | 91.6 / 221.3 | 189.6 / 306.1 | 17032.4 | 113.2 / 251.3 |
| 55 | `sign-wall` | decor-wall | 22.1 / 45.8 | 125.0 | 10.4 / 46.9 | 22.6 / 45.3 | 98.4 | 13.5 / 34.2 | 12.8 / 56.2 | 181.2 | 5.1 / 77.7 | 12.4 / 62.7 | 182.9 | 5.2 / 91.3 | 576.3 / 646.3 | 117.6 | 62.7 / 149.4 | 598.4 / 933.8 | 148.1 | 45.7 / 363.3 |
| 56 | `billboard-wide` | decor-wall | 20.6 / 39.7 | 40.0 | 10.6 / 45.7 | 27.3 / 47.9 | 45.1 | 16.0 / 46.3 | 13.1 / 55.3 | 166.0 | 4.8 / 86.6 | 14.2 / 66.1 | 172.8 | 5.5 / 79.6 | 127.3 / 245.8 | 190.7 | 59.3 / 146.9 | 235.0 / 324.2 | 268.0 | 72.9 / 215.9 |
| 57 | `billboard-16x9-4m` | decor-wall | 22.1 / 45.5 | 39.7 | 9.3 / 45.6 | 24.9 / 46.9 | 43.7 | 16.1 / 46.1 | 13.8 / 67.6 | 166.5 | 4.7 / 77.5 | 14.7 / 56.4 | 171.5 | 4.9 / 73.9 | 254.3 / 323.3 | 205.9 | 47.5 / 146.6 | 299.3 / 638.0 | 523.8 | 65.8 / 153.4 |
| 58 | `glass-2x2` | decor-wall | 32.9 / 54.9 | 41.2 | 7.7 / 45.7 | 22.6 / 44.8 | 45.8 | 14.6 / 52.6 | 12.6 / 66.9 | 167.0 | 5.5 / 78.6 | 12.8 / 65.9 | 168.1 | 5.0 / 65.9 | 120.8 / 176.2 | 415.4 | 39.4 / 102.9 | 150.7 / 296.8 | 472.5 | 63.7 / 164.6 |
| 59 | `calligraphy-wei-h` | decor-wall | 20.8 / 39.4 | 41.1 | 7.7 / 44.9 | 22.9 / 46.2 | 46.1 | 17.0 / 45.5 | 12.9 / 61.0 | 171.3 | 4.7 / 76.8 | 13.4 / 64.8 | 180.7 | 5.0 / 81.9 | 153.8 / 415.5 | 188.1 | 43.9 / 161.3 | 233.8 / 652.7 | 498.3 | 75.3 / 146.1 |
| 60 | `linemap-wall` | decor-wall | 24.5 / 46.0 | 40.9 | 7.6 / 46.2 | 30.2 / 49.0 | 44.6 | 10.9 / 46.0 | 13.4 / 62.9 | 167.6 | 4.5 / 77.3 | 14.4 / 54.3 | 174.3 | 5.9 / 66.6 | 121.3 / 189.6 | 106.6 | 48.2 / 147.0 | 201.9 / 274.2 | 268.5 | 65.4 / 181.9 |
| 61 | `monitor-wall` | decor-wall | 22.0 / 42.3 | 50.9 | 12.4 / 32.4 | 23.7 / 45.6 | 55.0 | 19.2 / 40.9 | 14.5 / 65.5 | 183.6 | 5.9 / 82.0 | 15.3 / 71.0 | 186.4 | 6.1 / 78.6 | 444.2 / 521.4 | _refused_ | 41.6 / 119.4 | 548.4 / 882.1 | _refused_ | 53.6 / 202.6 |
| 62 | `urinal` | decor-wall | 20.4 / 46.6 | 40.0 | 9.0 / 45.5 | 28.4 / 49.9 | 45.4 | 107.0 / 122.8 | 13.2 / 75.2 | 170.1 | 5.1 / 67.7 | 14.2 / 66.7 | 168.1 | 5.3 / 75.3 | 96.2 / 341.0 | 174.4 | 152.2 / 202.9 | 213.0 / 303.8 | 131.8 | 66.0 / 228.2 |
| 63 | `mirror` | decor-wall | 18.6 / 45.6 | 40.9 | 12.3 / 49.2 | 24.0 / 45.6 | 46.0 | 8.6 / 32.6 | 11.7 / 66.9 | 166.8 | 4.8 / 77.0 | 13.3 / 68.0 | 172.7 | 5.5 / 81.9 | 116.2 / 186.7 | 174.5 | 38.3 / 137.3 | 112.3 / 228.6 | 133.0 | 59.5 / 139.9 |
| 64 | `tvm` | decor-floor | 21.8 / 45.7 | 71.4 | 8.9 / 45.4 | 24.7 / 42.7 | 61.0 | 11.6 / 45.3 | 13.1 / 53.5 | 172.0 | 4.9 / 80.3 | 13.7 / 63.5 | 173.8 | 5.2 / 80.2 | 535.8 / 597.3 | 17864.1 | 54.5 / 143.5 | 514.6 / 795.5 | 18617.1 | 185.1 / 259.4 |
| 65 | `vending` | decor-floor | 22.1 / 41.4 | 53.0 | 10.9 / 47.3 | 24.3 / 46.3 | 128.2 | 11.3 / 45.5 | 13.4 / 67.2 | 175.2 | 5.2 / 89.9 | 14.5 / 66.8 | 179.4 | 5.8 / 76.0 | 447.9 / 718.4 | 15701.0 | 46.3 / 124.6 | 530.7 / 819.4 | 15584.4 | 46.0 / 136.1 |
| 66 | `vending-wide` | decor-floor | 22.1 / 48.5 | 54.5 | 10.2 / 46.1 | 23.6 / 45.8 | 64.2 | 11.5 / 48.5 | 13.4 / 63.9 | 178.9 | 5.5 / 72.6 | 15.4 / 70.0 | 185.3 | 6.1 / 71.5 | 511.2 / 784.4 | 16139.1 | 90.4 / 175.2 | 492.8 / 781.8 | 16563.2 | 59.6 / 171.6 |
| 67 | `atm` | decor-floor | 21.3 / 37.3 | 52.5 | 10.3 / 46.7 | 29.3 / 51.0 | 61.7 | 13.8 / 46.4 | 12.8 / 61.7 | 175.1 | 4.9 / 68.1 | 13.3 / 60.5 | 180.4 | 5.2 / 74.1 | 506.8 / 585.7 | 16877.7 | 43.9 / 105.7 | 511.3 / 824.4 | 17420.5 | 56.2 / 191.9 |
| 68 | `xray-scanner` | decor-floor | 21.6 / 40.6 | 113.2 | 11.0 / 46.9 | 27.5 / 49.1 | 63.0 | 14.7 / 50.8 | 13.8 / 67.0 | 175.6 | 5.1 / 74.2 | 15.2 / 77.9 | 190.9 | 6.0 / 82.1 | 115.0 / 211.2 | 20087.2 | 53.1 / 153.7 | 91.0 / 185.0 | 20883.0 | 48.6 / 153.8 |
| 69 | `metal-detector` | decor-floor | 21.1 / 46.5 | 51.1 | 18.5 / 46.5 | 28.2 / 44.1 | 117.5 | 15.3 / 50.6 | 13.9 / 66.6 | 178.1 | 5.1 / 77.9 | 23.7 / 65.0 | 183.0 | 5.3 / 72.6 | 225.7 / 303.9 | 17798.6 | 55.9 / 185.5 | 306.6 / 395.4 | 18816.3 | 45.4 / 146.5 |
| 70 | `hanger-post` | decor-floor | 19.8 / 42.0 | 53.6 | 9.5 / 43.8 | 23.3 / 47.7 | 65.0 | 11.5 / 45.1 | 12.8 / 66.4 | 178.3 | 5.2 / 78.2 | 12.4 / 62.4 | 175.6 | 4.9 / 70.0 | 152.8 / 234.5 | 15884.2 | 62.4 / 158.0 | 223.9 / 307.2 | 16725.9 | 60.8 / 247.3 |
| 71 | `electrical-cabinet` | decor-floor | 19.9 / 47.2 | 82.4 | 10.2 / 45.1 | 20.9 / 40.0 | 122.9 | 14.4 / 51.3 | 13.3 / 62.7 | 173.9 | 5.5 / 82.6 | 14.1 / 66.3 | 178.7 | 5.6 / 64.4 | 167.1 / 236.1 | 17378.3 | 42.4 / 164.4 | 149.8 / 211.9 | 17663.8 | 163.6 / 242.2 |
| 72 | `tactile-guide` | decor-floor | 20.5 / 45.4 | 43.9 | 9.7 / 46.7 | 27.5 / 49.0 | 48.6 | 16.6 / 46.0 | 13.1 / 65.7 | 166.8 | 5.2 / 83.6 | 14.1 / 66.2 | 172.6 | 4.9 / 73.7 | 141.1 / 199.8 | 18170.2 | 42.1 / 160.7 | 78.0 / 163.5 | 17772.8 | 45.6 / 139.2 |
| 73 | `tactile-warning` | decor-floor | 21.9 / 42.9 | 70.5 | 18.2 / 45.6 | 25.2 / 47.6 | 64.3 | 11.5 / 48.6 | 14.1 / 67.0 | 167.9 | 4.8 / 75.7 | 14.0 / 69.3 | 172.2 | 5.1 / 74.8 | 204.4 / 488.5 | 15637.2 | 147.1 / 234.2 | 121.8 / 388.0 | 15382.0 | 118.9 / 376.3 |
| 74 | `tactile-warning-strip` | decor-floor | 22.1 / 47.2 | 44.1 | 10.5 / 47.0 | 26.6 / 48.7 | 95.4 | 13.6 / 51.6 | 13.6 / 64.8 | 170.7 | 5.6 / 83.6 | 13.2 / 65.2 | 180.4 | 5.0 / 84.9 | 87.7 / 173.1 | 15645.1 | 48.2 / 185.9 | 139.5 / 261.0 | 16395.7 | 46.6 / 176.7 |
| 75 | `floor-mark-boarding` | decor-floor | 21.4 / 37.9 | 43.2 | 10.0 / 49.1 | 25.4 / 46.8 | 46.9 | 10.5 / 46.2 | 12.8 / 61.8 | 170.7 | 5.1 / 78.5 | 14.6 / 67.0 | 177.0 | 5.3 / 82.1 | 168.5 / 239.2 | 17163.7 | 38.0 / 110.7 | 103.7 / 218.8 | 16321.8 | 72.2 / 159.6 |
| 76 | `floor-mark-waiting` | decor-floor | 22.5 / 49.2 | 43.3 | 8.6 / 46.3 | 23.2 / 46.4 | 48.6 | 9.9 / 46.7 | 13.2 / 66.2 | 169.4 | 4.6 / 72.4 | 13.2 / 75.4 | 167.9 | 5.3 / 66.4 | 152.9 / 208.5 | 17769.0 | 37.3 / 108.2 | 157.7 / 218.6 | 16942.3 | 50.5 / 193.1 |
| 77 | `floor-mark-direction` | decor-floor | 18.8 / 49.4 | 128.7 | 7.9 / 45.7 | 108.1 / 120.8 | 67.6 | 11.4 / 47.2 | 13.4 / 64.1 | 169.1 | 4.8 / 78.7 | 13.6 / 76.6 | 188.7 | 5.3 / 78.4 | 81.3 / 151.9 | 15084.7 | 47.1 / 187.0 | 99.8 / 388.3 | 15743.0 | 47.1 / 138.5 |
| 78 | `bench-steel-1` | decor-floor | 26.9 / 49.0 | 50.9 | 15.7 / 45.5 | 23.5 / 49.6 | 62.7 | 9.0 / 46.5 | 13.8 / 66.1 | 174.8 | 5.0 / 89.3 | 15.5 / 77.8 | 185.5 | 5.6 / 79.8 | 163.1 / 251.1 | 15847.6 | 49.0 / 155.7 | 178.4 / 269.9 | 15567.5 | 89.9 / 164.9 |
| 79 | `bench-wood-1` | decor-floor | 19.8 / 46.5 | 51.2 | 10.6 / 45.9 | 27.0 / 48.0 | 120.7 | 20.1 / 34.2 | 13.6 / 66.6 | 173.8 | 5.0 / 74.4 | 14.2 / 62.1 | 188.4 | 6.1 / 78.2 | 166.4 / 257.7 | 16546.8 | 43.4 / 171.3 | 222.4 / 309.7 | 16407.4 | 43.8 / 141.4 |
| 80 | `shelf-dark-tall` | decor-floor | 24.1 / 46.3 | 52.4 | 9.4 / 49.2 | 28.6 / 51.1 | 104.8 | 10.4 / 47.4 | 13.4 / 53.4 | 175.2 | 6.1 / 95.6 | 14.7 / 65.3 | 180.4 | 5.6 / 74.3 | 110.5 / 250.2 | 17664.6 | 62.3 / 184.6 | 200.1 / 287.3 | 18072.9 | 119.9 / 208.8 |
| 81 | `shelf-cooler` | decor-floor | 25.0 / 47.4 | 95.0 | 18.5 / 44.0 | 26.1 / 49.1 | 106.8 | 12.4 / 45.2 | 13.1 / 77.9 | 173.5 | 5.4 / 70.5 | 14.0 / 67.5 | 176.4 | 5.6 / 85.9 | 190.1 / 267.1 | 15640.8 | 63.4 / 150.3 | 92.8 / 157.2 | 15151.3 | 64.7 / 238.8 |
| 82 | `desk` | decor-floor | 21.3 / 45.8 | 91.1 | 11.0 / 47.1 | 24.3 / 47.4 | 95.9 | 14.0 / 48.4 | 14.1 / 53.9 | 175.4 | 4.9 / 74.9 | 14.7 / 68.9 | 184.9 | 5.5 / 81.2 | 455.9 / 713.6 | 16519.9 | 56.6 / 139.1 | 515.3 / 796.3 | 15307.6 | 58.8 / 225.8 |
| 83 | `checkout` | decor-floor | 22.1 / 46.1 | 51.6 | 11.0 / 45.5 | 25.9 / 48.8 | 62.1 | 11.3 / 47.1 | 14.0 / 64.2 | 177.4 | 5.1 / 90.3 | 14.2 / 62.7 | 183.2 | 5.3 / 72.3 | 473.4 / 531.8 | 17459.0 | 53.8 / 130.3 | 136.8 / 272.4 | 16515.2 | 54.3 / 147.4 |
| 84 | `checkout-cafe-pastry` | decor-floor | 25.6 / 47.9 | 51.0 | 10.4 / 48.2 | 25.9 / 48.9 | 99.2 | 15.5 / 46.7 | 14.0 / 63.8 | 175.7 | 5.8 / 81.5 | 14.7 / 64.2 | 182.5 | 5.5 / 88.4 | 541.3 / 615.3 | 18141.0 | 61.3 / 159.5 | 783.8 / 1066.7 | 16578.8 | 57.7 / 162.2 |
| 85 | `cubicle` | decor-floor | 28.2 / 48.5 | 52.7 | 10.4 / 48.2 | 23.0 / 45.8 | 64.0 | 15.1 / 52.5 | 13.7 / 63.5 | 175.6 | 5.1 / 86.2 | 14.6 / 65.8 | 184.0 | 6.1 / 83.1 | 93.0 / 154.9 | 15873.1 | 45.7 / 108.3 | 102.3 / 181.6 | 16725.6 | 171.9 / 259.1 |
| 86 | `cubicle-toilet` | decor-floor | 19.8 / 47.3 | 65.6 | 16.9 / 46.1 | 24.9 / 46.2 | 63.9 | 12.4 / 47.4 | 13.9 / 68.6 | 177.4 | 5.4 / 82.5 | 14.0 / 56.0 | 179.4 | 5.1 / 66.7 | 130.0 / 200.4 | 15938.6 | 57.6 / 151.6 | 108.8 / 241.9 | 17901.6 | 48.2 / 178.9 |
| 87 | `sink` | decor-floor | 24.9 / 44.4 | 111.6 | 10.0 / 45.7 | 30.9 / 48.8 | 65.5 | 11.8 / 46.7 | 14.5 / 66.0 | 176.3 | 4.9 / 76.1 | 13.9 / 62.4 | 185.5 | 5.7 / 82.0 | 163.2 / 253.5 | 17505.2 | 61.7 / 185.5 | 90.3 / 155.2 | 17250.4 | 175.3 / 257.6 |
| 88 | `bin` | decor-floor | 21.2 / 45.7 | 41.9 | 8.8 / 45.2 | 25.3 / 41.7 | 88.3 | 10.7 / 46.6 | 12.5 / 65.7 | 166.1 | 5.5 / 82.2 | 14.0 / 64.2 | 172.5 | 5.8 / 75.7 | 486.0 / 579.3 | 18056.2 | 48.4 / 136.7 | 535.4 / 846.7 | 19149.1 | 50.1 / 365.7 |
| 89 | `extinguisher` | decor-floor | 21.4 / 46.9 | 43.6 | 9.1 / 45.5 | 21.9 / 46.9 | 46.8 | 13.2 / 51.4 | 13.5 / 68.2 | 169.9 | 5.3 / 90.1 | 13.8 / 64.1 | 167.8 | 5.2 / 81.8 | 467.8 / 738.4 | 14192.6 | 40.5 / 335.4 | 509.5 / 799.0 | 16269.7 | 56.8 / 357.6 |
| 90 | `curtain-wall` | decor-floor | 22.8 / 45.6 | 41.3 | 9.9 / 49.7 | 21.4 / 48.5 | 44.7 | 12.8 / 45.6 | 11.5 / 61.0 | 172.6 | 4.8 / 75.3 | 12.7 / 66.9 | 176.1 | 6.0 / 77.8 | 362.6 / 426.3 | 15020.2 | 41.9 / 163.1 | 87.0 / 149.3 | 17145.5 | 65.9 / 147.6 |
| 91 | `psd-end` | decor-floor | 27.6 / 50.6 | 211.6 | 9.6 / 49.8 | 30.1 / 52.1 | 229.0 | 9.1 / 47.1 | 15.2 / 62.8 | 386.4 | 4.8 / 80.0 | 17.5 / 92.0 | 398.1 | 5.3 / 70.3 | 143.7 / 214.9 | 15859.4 | 46.1 / 163.6 | 126.0 / 296.5 | 17528.1 | 70.6 / 269.0 |
| 92 | `psd-end-cover` | decor-floor | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 146.2 / 260.2 | — | 42.6 / 115.3 | 108.8 / 420.2 | — | 85.7 / 183.2 |
| 93 | `rail-signal` | decor-floor | 25.9 / 48.4 | 109.3 | 15.6 / 46.0 | 27.1 / 48.9 | 89.1 | 15.1 / 47.4 | 14.3 / 67.3 | 211.2 | 5.0 / 87.9 | 15.1 / 66.4 | 211.2 | 5.2 / 90.3 | 129.5 / 189.7 | 15055.7 | 37.2 / 113.4 | 111.8 / 425.4 | 18561.9 | 65.3 / 179.8 |
| 94 | `linemap-stand` | decor-floor | 22.6 / 40.4 | 102.1 | 13.0 / 51.2 | 24.0 / 46.8 | 45.0 | 14.6 / 52.5 | 13.0 / 64.8 | 165.6 | 5.0 / 81.2 | 13.4 / 75.5 | 171.9 | 4.9 / 71.5 | 87.8 / 153.6 | 14972.3 | 48.3 / 169.3 | 142.3 / 211.9 | 15413.1 | 64.2 / 197.6 |
| 95 | `door-steel-1` | decor-floor | 22.2 / 49.5 | 53.8 | 10.8 / 46.3 | 24.5 / 45.3 | 65.8 | 15.7 / 50.2 | 15.1 / 66.7 | 172.3 | 5.4 / 96.8 | 14.2 / 63.5 | 171.8 | 5.1 / 75.0 | 74.7 / 171.2 | 15694.8 | 49.7 / 221.2 | 79.3 / 178.3 | 16965.4 | 93.8 / 230.0 |
| 96 | `noise-barrier` | decor-floor | 20.1 / 39.8 | 50.8 | 9.6 / 44.4 | 67.0 / 73.6 | 61.3 | 10.4 / 48.8 | 13.7 / 66.9 | 172.6 | 4.7 / 74.5 | 14.4 / 77.4 | 181.0 | 5.5 / 78.6 | 153.7 / 239.9 | 16973.0 | 59.4 / 132.3 | 237.9 / 330.0 | 16743.3 | 63.7 / 182.2 |
| 97 | `sidewalk` | decor-outdoor | n/a | n/a | 9.6 / 47.6 | n/a | n/a | 13.2 / 52.5 | n/a | n/a | 4.9 / 76.9 | n/a | n/a | 5.0 / 75.2 | n/a | n/a | 44.6 / 132.8 | n/a | n/a | 114.5 / 204.5 |
| 98 | `lawn` | decor-outdoor | n/a | n/a | 13.3 / 50.7 | n/a | n/a | 13.6 / 47.1 | n/a | n/a | 4.8 / 72.5 | n/a | n/a | 6.4 / 67.9 | n/a | n/a | 80.2 / 158.7 | n/a | n/a | 46.7 / 129.3 |
| 99 | `lawn-striped` | decor-outdoor | n/a | n/a | 13.7 / 50.6 | n/a | n/a | 12.7 / 47.3 | n/a | n/a | 5.5 / 77.4 | n/a | n/a | 5.7 / 72.4 | n/a | n/a | 127.9 / 198.8 | n/a | n/a | 46.6 / 137.0 |
| 100 | `tree` | decor-outdoor | 21.9 / 46.6 | 126.4 | 11.2 / 45.3 | 26.5 / 45.8 | 110.7 | 19.7 / 39.3 | 14.2 / 66.4 | 199.0 | 6.4 / 78.4 | 14.5 / 68.3 | 208.9 | 5.7 / 109.0 | 113.4 / 195.8 | 377.5 | 65.7 / 171.4 | 93.8 / 464.1 | 722.1 | 84.6 / 164.0 |
| 101 | `road` | decor-outdoor | n/a | n/a | 9.5 / 46.5 | n/a | n/a | 11.7 / 46.0 | n/a | n/a | 5.0 / 61.4 | n/a | n/a | 5.1 / 79.1 | n/a | n/a | 87.0 / 171.0 | n/a | n/a | 54.2 / 150.8 |
| 102 | `traffic-light` | decor-outdoor | 19.8 / 45.6 | 155.7 | 9.1 / 45.0 | 24.0 / 41.8 | 177.1 | 11.8 / 47.3 | 13.6 / 74.3 | 232.6 | 5.7 / 79.0 | 14.4 / 67.9 | 245.9 | 5.1 / 78.2 | 124.4 / 202.4 | 281.9 | 55.8 / 133.2 | 227.4 / 297.2 | 159.0 | 55.6 / 245.0 |
| 103 | `ac-unit` | decor-outdoor | 21.0 / 43.8 | 129.9 | 12.3 / 50.7 | 23.5 / 47.4 | 167.3 | 11.6 / 45.3 | 14.1 / 67.4 | 198.4 | 5.5 / 74.2 | 14.4 / 66.1 | 210.4 | 6.1 / 94.0 | 385.3 / 458.7 | 543.7 | 62.6 / 174.9 | 397.5 / 488.2 | 459.7 | 48.8 / 156.5 |
| 104 | `guidepost` | decor-outdoor | 20.6 / 45.3 | 154.7 | 7.9 / 47.3 | 27.9 / 46.6 | 157.2 | 12.7 / 49.9 | 13.6 / 56.7 | 234.8 | 4.8 / 85.6 | 13.9 / 66.8 | 245.8 | 5.5 / 79.6 | 1218.6 / 1298.5 | 744.3 | 66.5 / 146.8 | 1354.1 / 1472.3 | 762.8 | 57.2 / 152.9 |
| 105 | `busstop-short` | decor-outdoor | 20.8 / 46.5 | 157.1 | 9.5 / 46.4 | 24.1 / 48.7 | 146.6 | 10.6 / 48.3 | 13.3 / 63.5 | 234.3 | 4.7 / 88.5 | 14.1 / 69.3 | 248.2 | 5.3 / 78.6 | 701.4 / 776.0 | 289.2 | 55.9 / 127.4 | 668.6 / 753.5 | 599.1 | 70.1 / 154.7 |
| 106 | `cctv-post` | decor-outdoor | 25.3 / 45.2 | 116.9 | 14.1 / 52.1 | 27.4 / 46.7 | 103.3 | 10.3 / 45.0 | 14.0 / 67.1 | 201.9 | 5.1 / 73.7 | 14.0 / 65.9 | 201.4 | 5.0 / 74.7 | 114.3 / 348.6 | 215.1 | 63.6 / 167.8 | 399.5 / 478.2 | 642.8 | 78.1 / 160.5 |
| 107 | `court-pickleball` | decor-outdoor | 27.7 / 50.6 | 90.6 | 7.5 / 45.8 | 26.5 / 45.8 | 118.0 | 9.0 / 45.5 | 15.0 / 66.6 | 199.8 | 4.9 / 75.4 | 15.4 / 75.1 | 211.4 | 5.6 / 73.3 | 154.1 / 520.0 | 478.6 | 63.3 / 165.4 | 163.6 / 532.3 | 759.2 | 50.0 / 142.0 |
| 108 | `court-divider` | decor-outdoor | 20.6 / 48.0 | 116.1 | 17.2 / 44.9 | 21.4 / 35.8 | 144.6 | 9.5 / 44.2 | 13.9 / 60.8 | 194.4 | 5.1 / 72.8 | 13.5 / 68.1 | 220.8 | 5.1 / 85.1 | 142.7 / 227.8 | 422.8 | 60.9 / 137.6 | 143.8 / 278.3 | 302.4 | 87.3 / 187.4 |


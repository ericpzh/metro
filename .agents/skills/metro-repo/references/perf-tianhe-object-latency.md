# Tianhe Park Object Placement & Pick Latency Matrix

Real-click end-to-end **placement** and **pick** latency measured on **Tianhe Park (`tianhe`, 151,852 cells, 76,438 modules, 3 lines, 4 booths)** across every placeable object family (including all 5 rooms, 3 fare zones, 8 structural/cut modes, rail/tunnel/bridge, and all equipment & decor variants — **102 canonical cases**) under both **Paused (`0×`)** and **Live Peak Rush (`1×`, Mon 08:00 AM)** simulation speeds.

> All runs execute serially on hardware GPU (`NVIDIA GeForce RTX 4080 SUPER`, `Intel Core i7-14700KF`, `64 GB RAM`, `1600×900`, `high` detail/quality, `native` FSR, `1.0` render scale) using real pointer events (`CDP Input.dispatchMouseEvent`) and undo cleanup between every object so each measurement hits untouched Tianhe Park. Raw captures live in `.preview/perf/tianhe-object-latency/raw/` alongside `summary.json` and `matrix.csv`.

## Test Environment & Baseline

| Build | Speed | Commit | Runtime / Scripting / GPU | Canvas | Baseline FPS | Frame ms | OK / 102 | Local / Fallback | Unsupported / OOM |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| **Unity Desktop (.exe)** | Paused (0×) | `83ec9909` | Unity 6000.6.8f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 219.4 | 4.56 | 100 / 102 | 99 / 1 | 0 / 0 |
| **Unity Desktop (.exe)** | Live (1×) | `83ec9909` | Unity 6000.6.8f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 218.8 | 4.57 | 100 / 102 | 99 / 1 | 0 / 0 |
| **Unity WebGL** | Paused (0×) | `83ec9909` | Unity 6000.6.8f1 / IL2CPP WASM / OpenGLES3 (ANGLE D3D11 RTX 4080 SUPER) | 1121×819 (in 1600×900) | 51.9 | 19.26 | 99 / 102 | 99 / 0 | 0 / 1 |
| **Unity WebGL** | Live (1×) | `83ec9909` | Unity 6000.6.8f1 / IL2CPP WASM / OpenGLES3 (ANGLE D3D11 RTX 4080 SUPER) | 1121×819 (in 1600×900) | 59.7 | 16.74 | 99 / 102 | 99 / 0 | 0 / 1 |
| **Web (Three.js)** | Paused (0×) | `83ec9909` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 28.0 | 35.68 | 102 / 102 | 97 / 5 | 0 / 0 |
| **Web (Three.js)** | Live (1×) | `83ec9909` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 24.1 | 41.48 | 102 / 102 | 97 / 5 | 0 / 0 |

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

| Build | Speed | Place P50 (ms) | Place Mean (ms) | Place P90 (ms) | Place P95 (ms) | Place Max (ms) | SLA | Local-Only P50 (ms) | Fallback P50 (ms) | Move Pick P50 (ms) | Eye/Sel Pick P50 (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| **Unity Desktop (.exe)** | Paused (0×) | 27.9 | 172.4 | 163.1 | 205.9 | 10806.5 | MISS | 27.9 | 10806.5 | 19.6 | 9.0 |
| **Unity Desktop (.exe)** | Live (1×) | 33.6 | 175.0 | 153.3 | 201.9 | 10905.2 | MISS | 33.6 | 10905.2 | 21.6 | 10.2 |
| **Unity WebGL** | Paused (0×) | 57.3 | 76.8 | 130.3 | 168.3 | 250.6 | MISS | 57.3 | — | 11.8 | 4.2 |
| **Unity WebGL** | Live (1×) | 67.5 | 87.8 | 150.4 | 189.7 | 271.0 | MISS | 67.5 | — | 12.4 | 4.5 |
| **Web (Three.js)** | Paused (0×) | 62.4 | 126.8 | 228.9 | 330.7 | 874.9 | PASS | 62.3 | 828.7 | 68.4 | 32.2 |
| **Web (Three.js)** | Live (1×) | 69.1 | 132.5 | 233.2 | 346.7 | 848.2 | PASS | 68.3 | 736.5 | 71.9 | 36.5 |

## Key Findings & Bottleneck Diagnosis

1. **Unity Desktop (`.exe`) local delta coverage & tail**: **99/100** supported objects stay on the local retained-view path (**1** full fallbacks) with P50 **27.9 ms** (0×) / **33.6 ms** (1×), P90 **163.1 ms** / **153.3 ms**, and Max **10806.5 ms** / **10905.2 ms**.
   - **Slowest local cases (≥ 250 ms, Paused)**: `road` 268 ms, `tunnel` 256 ms.
   - **Remaining fallback `local-bridge-pillars + full-stage-install`** (1 case, median **10807 ms**): `bridge`.
2. **Pick latency (Unity Desktop)**: Real-click host `ack` is **9.0 ms** (0×) / **10.2 ms** (1×) median for Eyedropper/Select and **19.6 ms** / **21.6 ms** for Move pickup; React UI adoption is **46.5 ms** / **46.2 ms** (Eyedropper/Select) and **46.2 ms** / **46.4 ms** (Move).
3. **Unity placement refusals & parity**: `exit-virtual` and `traffic-light` now place cleanly on Unity's local retained-view path (`0` `no-candidate` unsupported items across both `.exe` and WebGL). Two harness cases return placement refusals in Unity: `exit-doorway-1` (`refused: exit-below-ground`, because the harness targets concourse `z = -5` while Unity enforces ground-level doorway exits) and `psd-end-cover` (`refused: floor` at `[-5, -10, -10]` on `edge-track-11-left`).
4. **Web (Three.js)**: **102/102** objects succeed with click→render P50 **62.4 ms** (0×) / **69.1 ms** (1×), P90 **228.9 ms** / **233.2 ms**, P95 **330.7 ms** / **346.7 ms**, and Max **874.9 ms** / **848.2 ms** (slowest ≥ 250 ms: `stair-left90` 875/826 ms, `escalator` 845/848 ms, `stair-straight` 829/737 ms, `lift` 689/710 ms, `tunnel` 398/434 ms, `platform` 331/347 ms). Pick rendering is **68.4 ms** (Move) and **32.2 ms** (Eyedropper/Select) at Paused.
5. **Unity WebGL (IL2CPP WASM)**: **99/102** objects succeed (**99** local / **0** fallback, **1** WASM OOMs: `bridge`) with host-present P50 **57.3 ms** (0×) / **67.5 ms** (1×), P90 **130.3 ms** / **150.4 ms**, P95 **168.3 ms** / **189.7 ms**, and Max **250.6 ms** / **271.0 ms**.

## Category Summary (Median Place / Median Eye-Sel Pick, ms)

| Category | Cases | Unity Exe 0× Place P50 | Unity Exe 0× Place Max | Unity Exe 0× Pick P50 | Unity Exe 1× Place P50 | Unity Exe 1× Place Max | Unity Exe 1× Pick P50 | Unity WebGL 0× Place P50 | Unity WebGL 0× Place Max | Unity WebGL 0× Pick P50 | Unity WebGL 1× Place P50 | Unity WebGL 1× Place Max | Unity WebGL 1× Pick P50 | Web 0× Place P50 | Web 0× Place Max | Web 0× Pick P50 | Web 1× Place P50 | Web 1× Place Max | Web 1× Pick P50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rooms (房间/亭) | 5 | 29.6 | 133.2 | 8.2 | 35.5 | 122.2 | 7.5 | 38.3 | 84.8 | 1.4 | 40.4 | 85.0 | 1.5 | 148.5 | 228.9 | 49.9 | 152.5 | 230.9 | 51.5 |
| Fare Zones (分区) | 3 | 26.3 | 32.9 | 14.6 | 31.4 | 34.9 | 12.7 | 35.4 | 39.4 | 1.4 | 39.8 | 45.4 | 1.4 | 162.8 | 165.7 | 49.5 | 164.4 | 168.4 | 49.7 |
| Structural & Roofs (结构/屋顶) | 15 | 27.1 | 163.1 | 10.4 | 42.8 | 157.3 | 9.7 | 50.3 | 130.3 | 1.9 | 50.9 | 137.8 | 1.5 | 95.8 | 183.4 | 45.2 | 84.4 | 210.3 | 46.1 |
| Rail / Tunnel / Bridge (轨道) | 3 | 256.0 | 10806.5 | 16.0 | 333.8 | 10905.2 | 15.9 | 159.8 | 205.1 | 4.3 | 189.7 | 271.0 | 4.8 | 330.7 | 397.5 | 39.5 | 346.7 | 433.8 | 40.9 |
| Equipment & Vertical (设备/扶梯/电梯/出入口) | 15 | 89.8 | 219.8 | 10.3 | 61.8 | 225.5 | 9.9 | 68.5 | 250.6 | 4.3 | 109.0 | 270.0 | 4.6 | 194.3 | 874.9 | 32.9 | 208.8 | 848.2 | 37.2 |
| Decor — Ceiling (吊顶装饰) | 13 | 17.9 | 57.1 | 9.0 | 18.1 | 61.2 | 10.4 | 52.4 | 93.8 | 4.2 | 60.0 | 111.2 | 4.4 | 56.7 | 84.8 | 30.5 | 63.3 | 89.5 | 34.8 |
| Decor — Wall (壁挂装饰) | 8 | 17.1 | 21.4 | 8.1 | 19.6 | 20.1 | 9.6 | 53.1 | 54.9 | 4.0 | 56.6 | 60.3 | 4.5 | 51.1 | 104.5 | 28.6 | 64.3 | 111.1 | 31.4 |
| Decor — Floor (地面装饰) | 29 | 25.0 | 83.3 | 8.6 | 33.4 | 62.8 | 9.8 | 56.9 | 68.3 | 4.2 | 67.0 | 95.1 | 4.5 | 59.8 | 156.5 | 31.6 | 64.9 | 138.0 | 34.7 |
| Decor — Outdoor (室外设施) | 11 | 134.3 | 268.2 | 8.9 | 142.1 | 201.9 | 12.8 | 127.0 | 213.9 | 4.2 | 140.0 | 216.7 | 4.7 | 134.1 | 256.7 | 36.9 | 132.2 | 254.8 | 39.7 |

## Complete 102-Object Placement Latency Matrix (ms, Click → Rendered)

_Unity columns show native C# `first-frame-presented` (`hostPresentMs`); Web columns show click → first post-commit `WebGLRenderer.render()` completion (`clickToFirstRenderEndMs`)._

| # | Object ID | Label | Category | Gesture | Unity Exe 0× | Unity Exe 1× | Unity WebGL 0× | Unity WebGL 1× | Web 0× | Web 1× | Unity Path / Fallback | Unity Top Stage (Paused) |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `room:ticket` | Ticket Booth (售票亭) | room | drag | 133.2 | 122.2 | 84.8 | 85.0 | 117.1 | 131.5 | `local` | `StationEdit.StageLocalInstall` (41 ms) |
| 2 | `room:info` | Info Desk (客服中心) | room | drag | 29.6 | 35.5 | 51.1 | 60.4 | 75.3 | 77.2 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 3 | `room:store` | Store Room Zone (商铺) | room | drag | 39.0 | 39.7 | 38.3 | 40.4 | 228.9 | 230.9 | `local` | `StationEdit.StageLocalWorld` (17 ms) |
| 4 | `room:toilet` | Restroom Zone (卫生间) | room | drag | 26.1 | 28.8 | 34.4 | 38.6 | 158.9 | 163.5 | `local` | `StationEdit.StageLocalWorld` (12 ms) |
| 5 | `room:office` | Office Room Zone (办公区) | room | drag | 26.2 | 29.8 | 34.5 | 39.3 | 148.5 | 152.5 | `local` | `StationEdit.StageLocalWorld` (12 ms) |
| 6 | `zone:unpaid` | Unpaid Zone (非付费区) | zone | drag | 32.9 | 34.9 | 39.4 | 45.4 | 165.7 | 164.4 | `local` | `StationEdit.StageLocalWorld` (14 ms) |
| 7 | `zone:paid` | Paid Zone (付费区) | zone | drag | 26.3 | 31.4 | 35.0 | 39.7 | 162.8 | 168.4 | `local` | `StationEdit.StageLocalWorld` (12 ms) |
| 8 | `zone:none` | Erase Zone (无分区) | zone | drag | 26.2 | 30.5 | 35.4 | 39.8 | 84.3 | 87.9 | `local` | `StationEdit.StageLocalWorld` (12 ms) |
| 9 | `block` | Block (方块) | structural | tap | 23.0 | 26.8 | 31.9 | 37.0 | 49.4 | 52.1 | `local` | `StationEdit.CellFinish` (18 ms) |
| 10 | `block/auto-walls` | Floor + Auto-Walls (自动墙) | structural | tap-hold | 155.1 | 120.0 | 88.0 | 96.2 | 183.4 | 210.3 | `local` | `StationEdit.CellFinish` (151 ms) |
| 11 | `wall` | Wall Column 4m (墙) | structural | tap | 22.7 | 53.6 | 33.3 | 38.4 | 95.8 | 98.5 | `local` | `StationEdit.CellFinish` (19 ms) |
| 12 | `half-wall` | Half Wall (半墙) | structural | tap | 20.9 | 24.8 | 32.6 | 40.4 | 55.7 | 57.8 | `local` | `StationEdit.CellFinish` (17 ms) |
| 13 | `half-corner` | Half Wall Corner (半墙角) | structural | tap | 21.2 | 24.8 | 32.2 | 39.4 | 46.6 | 50.7 | `local` | `StationEdit.CellFinish` (17 ms) |
| 14 | `tri-upper` | Upper Wedge (三角上) | structural | tap | 22.7 | 29.6 | 31.6 | 36.5 | 47.3 | 51.1 | `local` | `StationEdit.CellFinish` (18 ms) |
| 15 | `tri-lower` | Lower Wedge (三角下) | structural | tap | 21.2 | 25.2 | 31.6 | 40.3 | 48.4 | 56.2 | `local` | `StationEdit.CellFinish` (17 ms) |
| 16 | `suspended-ceiling` | Suspended Ceiling (吊顶) | structural | tap | 21.3 | 25.9 | 33.4 | 36.6 | 99.0 | 84.4 | `local` | `StationEdit.CellFinish` (17 ms) |
| 17 | `platform` | Platform Track (站台轨道) | rail | tap | 197.1 | 205.0 | 159.8 | 189.7 | 330.7 | 346.7 | `local` | `StationEdit.StageLocalWorld` (134 ms) |
| 18 | `tunnel` | Tunnel Extension (隧道) | rail | tap | 256.0 | 333.8 | 205.1 | 271.0 | 397.5 | 433.8 | `local` | `StationEdit.StageLocalInstall` (148 ms) |
| 19 | `bridge` | Railway Bridge (轨道桥) | rail | tap | 10806.5 | 10905.2 | **WASM OOM** | **WASM OOM** | 226.2 | 233.2 | `local-bridge-pillars + full-stage-install` | `StationEdit.Build` (3811 ms) |
| 20 | `pillar-slim` | Slim Pillar (细柱) | structural | tap | 27.1 | 30.1 | 83.4 | 86.5 | 66.2 | 68.6 | `local` | `StationEdit.CellFinish` (22 ms) |
| 21 | `pillar-thick` | Thick Pillar (粗柱) | structural | tap | 42.4 | 42.8 | 50.3 | 50.9 | 52.6 | 61.8 | `local` | `StationEdit.CellFinish` (35 ms) |
| 22 | `roof` | Roof Slab (屋顶板) | structural | tap | 137.5 | 157.3 | 130.3 | 135.9 | 166.8 | 168.9 | `local` | `StationEdit.StageLocalWorld` (72 ms) |
| 23 | `roof-shell` | Roof Shell (无桁架屋顶) | structural | tap | 126.1 | 153.3 | 118.0 | 137.8 | 145.1 | 160.6 | `local` | `StationEdit.StageLocalWorld` (68 ms) |
| 24 | `roof-truss` | Roof Truss (桁架屋顶) | structural | tap | 124.3 | 131.2 | 117.8 | 131.3 | 136.2 | 141.8 | `local` | `StationEdit.StageLocalWorld` (67 ms) |
| 25 | `roof-tapered` | Roof Tapered Truss (锥形桁架) | structural | tap | 163.1 | 126.7 | 118.2 | 126.4 | 136.7 | 147.2 | `local` | `StationEdit.StageLocalWorld` (68 ms) |
| 26 | `roof-canopy` | Roof Column Canopy (雨棚) | structural | tap | 162.3 | 128.4 | 116.6 | 126.1 | 149.3 | 159.1 | `local` | `StationEdit.StageLocalWorld` (86 ms) |
| 27 | `gate` | Fare Gate Old (旧闸机) | equipment | tap | 36.6 | 40.6 | 68.5 | 74.4 | 68.4 | 69.1 | `local` | `StationEdit.CellFinish` (32 ms) |
| 28 | `gate-new` | Fare Gate New (新闸机) | equipment | tap | 29.4 | 61.8 | 60.7 | 70.1 | 60.8 | 63.0 | `local` | `StationEdit.CellFinish` (25 ms) |
| 29 | `fence` | Glass Fence (玻璃围栏) | equipment | tap | 26.6 | 29.7 | 59.3 | 63.6 | 61.8 | 57.8 | `local` | `StationEdit.CellFinish` (22 ms) |
| 30 | `fence-gate` | Fence Door (围栏门) | equipment | tap | 25.2 | 29.2 | 60.1 | 77.1 | 57.8 | 60.6 | `local` | `StationEdit.CellFinish` (21 ms) |
| 31 | `fence-steel-blue` | Blue Steel Fence (蓝钢围栏) | equipment | tap | 89.8 | 30.6 | 60.6 | 65.6 | 54.8 | 57.4 | `local` | `StationEdit.CellFinish` (85 ms) |
| 32 | `fence-iron` | Iron Fence (铁艺围栏) | equipment | tap | 44.6 | 28.1 | 63.5 | 109.0 | 53.5 | 56.7 | `local` | `StationEdit.CellFinish` (39 ms) |
| 33 | `escalator` | Escalator (扶梯) | equipment | tap | 189.0 | 200.4 | 250.6 | 270.0 | 844.6 | 848.2 | `local` | `StationEdit.StageLocalWorld` (89 ms) |
| 34 | `walkway` | Moving Walkway (自动步道) | equipment | tap | 138.1 | 141.2 | 131.1 | 140.3 | 194.3 | 208.8 | `local` | `StationEdit.StageLocalWorld` (76 ms) |
| 35 | `lift` | Lift / Elevator (电梯) | equipment | tap | 147.3 | 151.7 | 131.1 | 148.2 | 688.6 | 709.6 | `local` | `StationEdit.StageLocalWorld` (80 ms) |
| 36 | `stair-straight` | Straight Stairs (直跑楼梯) | equipment | tap | 176.0 | 146.1 | 127.5 | 151.9 | 828.7 | 736.5 | `local` | `StationEdit.StageLocalWorld` (116 ms) |
| 37 | `stair-block` | Stair Block (楼梯块) | equipment | tap | 52.2 | 56.3 | 67.3 | 72.2 | 84.2 | 153.9 | `local` | `StationEdit.StageLocalWorld` (15 ms) |
| 38 | `stair-left90` | Turning Stairs 90° (左转楼梯) | equipment | tap | 144.6 | 147.0 | 129.2 | 150.9 | 874.9 | 825.5 | `local` | `StationEdit.StageLocalWorld` (81 ms) |
| 39 | `exit` | Covered Exit (有棚出入口) | equipment | tap | 219.8 | 225.5 | 168.3 | 183.6 | 290.4 | 258.3 | `local` | `StationEdit.StageLocalWorld` (156 ms) |
| 40 | `exit-doorway-1` | Ground Doorway Exit (地面出入口) | equipment | tap | _refused_ | _refused_ | _refused_ | _refused_ | 282.1 | 284.4 | `refused` | — |
| 41 | `exit-virtual` | Virtual Exit (虚拟出入口) | equipment | tap | 210.3 | 215.4 | 180.7 | 190.3 | 270.6 | 265.5 | `local` | `StationEdit.StageLocalWorld` (118 ms) |
| 42 | `sign-ceiling` | Overhead Sign (吊挂指示牌) | decor-ceiling | tap | 18.4 | 23.5 | 49.7 | 76.6 | 63.6 | 89.5 | `local` | `StationEdit.CellFinish` (14 ms) |
| 43 | `tv` | Single Ceiling TV (单面电视) | decor-ceiling | tap | 57.1 | 61.2 | 93.8 | 93.8 | 61.2 | 85.7 | `local` | `StationEdit.CellFinish` (53 ms) |
| 44 | `tv-double` | Double Ceiling TV (双面电视) | decor-ceiling | tap | 55.8 | 57.5 | 86.2 | 111.2 | 63.7 | 69.1 | `local` | `StationEdit.CellFinish` (51 ms) |
| 45 | `monitor-ceiling` | Ceiling Monitor (吊顶显示器) | decor-ceiling | tap | 14.5 | 17.1 | 51.0 | 65.3 | 51.8 | 71.4 | `local` | `StationEdit.CellFinish` (10 ms) |
| 46 | `clock` | Analogue Clock (指针时钟) | decor-ceiling | tap | 21.8 | 22.2 | 57.3 | 61.3 | 56.7 | 63.3 | `local` | `StationEdit.CellFinish` (17 ms) |
| 47 | `clock-digital` | Digital Clock (数字时钟) | decor-ceiling | tap | 17.9 | 18.1 | 53.9 | 56.5 | 52.7 | 58.6 | `local` | `StationEdit.CellFinish` (14 ms) |
| 48 | `cctv` | Bullet CCTV (枪机监控) | decor-ceiling | tap | 20.3 | 17.2 | 50.4 | 60.0 | 84.8 | 59.9 | `local` | `StationEdit.CellFinish` (14 ms) |
| 49 | `cctv-ptz` | PTZ CCTV (球机监控) | decor-ceiling | tap | 15.9 | 17.7 | 50.7 | 56.1 | 57.1 | 59.1 | `local` | `StationEdit.CellFinish` (12 ms) |
| 50 | `cctv-dome` | Dome CCTV (半球监控) | decor-ceiling | tap | 15.1 | 30.4 | 52.9 | 57.8 | 57.2 | 64.1 | `local` | `StationEdit.CellFinish` (11 ms) |
| 51 | `light-circular` | Circular Light (圆灯) | decor-ceiling | tap | 15.0 | 18.1 | 51.8 | 57.3 | 48.0 | 51.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 52 | `light-rectangular` | Strip Light (条灯) | decor-ceiling | tap | 16.4 | 17.4 | 51.8 | 58.5 | 47.0 | 54.0 | `local` | `StationEdit.CellFinish` (12 ms) |
| 53 | `vent` | Ceiling Vent (通风口) | decor-ceiling | tap | 15.0 | 17.5 | 58.6 | 67.5 | 50.6 | 64.8 | `local` | `StationEdit.CellFinish` (10 ms) |
| 54 | `hanger-roof` | Roof Hanger (吊顶挂架) | decor-ceiling | tap | 25.1 | 22.6 | 52.4 | 55.4 | 51.8 | 55.6 | `local` | `StationEdit.CellFinish` (20 ms) |
| 55 | `sign-wall` | Wall Sign (壁挂指示牌) | decor-wall | tap | 15.8 | 17.9 | 49.9 | 57.7 | 46.3 | 106.8 | `local` | `StationEdit.CellFinish` (11 ms) |
| 56 | `billboard-wide` | Billboard 16:9 (广告牌) | decor-wall | tap | 17.6 | 19.8 | 51.7 | 56.4 | 46.2 | 52.8 | `local` | `StationEdit.CellFinish` (13 ms) |
| 57 | `billboard-16x9-4m` | Large Billboard 4m (大型广告牌) | decor-wall | tap | 17.1 | 19.1 | 53.1 | 56.6 | 104.5 | 111.1 | `local` | `StationEdit.CellFinish` (13 ms) |
| 58 | `glass-2x2` | Wall Glass 2×2 (玻璃板) | decor-wall | tap | 14.9 | 17.4 | 48.3 | 53.9 | 51.1 | 55.9 | `local` | `StationEdit.CellFinish` (10 ms) |
| 59 | `calligraphy-wei-h` | Station Name Calligraphy (站名书法) | decor-wall | tap | 21.4 | 19.7 | 54.9 | 56.4 | 59.9 | 66.8 | `local` | `StationEdit.CellFinish` (16 ms) |
| 60 | `linemap-wall` | Wall Network Map (壁挂线网图) | decor-wall | tap | 17.1 | 20.1 | 54.6 | 60.3 | 50.7 | 56.8 | `local` | `StationEdit.CellFinish` (13 ms) |
| 61 | `monitor-wall` | Wall Monitor (壁挂显示器) | decor-wall | tap | 17.9 | 19.8 | 53.3 | 57.5 | 59.3 | 67.1 | `local` | `StationEdit.CellFinish` (14 ms) |
| 62 | `urinal` | Urinal (小便池) | decor-wall | tap | 17.4 | 19.6 | 54.6 | 58.4 | 58.0 | 64.3 | `local` | `StationEdit.CellFinish` (13 ms) |
| 63 | `tvm` | Ticket Machine (售票机) | decor-floor | tap | 63.7 | 32.2 | 57.1 | 77.9 | 59.8 | 64.9 | `local` | `StationEdit.CellFinish` (59 ms) |
| 64 | `vending` | Vending Machine (自动售货机) | decor-floor | tap | 25.3 | 32.3 | 65.5 | 77.3 | 61.3 | 66.7 | `local` | `StationEdit.CellFinish` (21 ms) |
| 65 | `hanger-post` | Post Hanger (立柱挂架) | decor-floor | tap | 59.7 | 45.1 | 56.8 | 95.1 | 65.7 | 70.1 | `local` | `StationEdit.CellFinish` (38 ms) |
| 66 | `electrical-cabinet` | Equipment Cabinet (设备柜) | decor-floor | tap | 34.6 | 58.9 | 56.9 | 60.3 | 62.9 | 128.3 | `local` | `StationEdit.CellFinish` (29 ms) |
| 67 | `tactile-guide` | Tactile Guide (行进盲道) | decor-floor | tap | 20.8 | 57.0 | 55.5 | 61.6 | 57.3 | 62.1 | `local` | `StationEdit.CellFinish` (16 ms) |
| 68 | `tactile-warning` | Tactile Warning (提示盲道) | decor-floor | tap | 20.1 | 23.4 | 55.1 | 57.6 | 57.9 | 64.1 | `local` | `StationEdit.CellFinish` (16 ms) |
| 69 | `tactile-warning-strip` | Tactile Warning Strip (条状盲道) | decor-floor | tap | 20.4 | 22.5 | 55.5 | 58.5 | 58.2 | 61.1 | `local` | `StationEdit.CellFinish` (16 ms) |
| 70 | `floor-mark-boarding` | Boarding Arrows (候车箭头) | decor-floor | tap | 20.0 | 22.9 | 54.0 | 67.4 | 58.3 | 65.8 | `local` | `StationEdit.CellFinish` (15 ms) |
| 71 | `floor-mark-waiting` | Queue Lines (排队线) | decor-floor | tap | 20.4 | 23.0 | 56.0 | 58.4 | 156.5 | 63.7 | `local` | `StationEdit.CellFinish` (16 ms) |
| 72 | `floor-mark-direction` | Direction Guide (方向指引) | decor-floor | tap | 20.5 | 23.0 | 55.2 | 59.4 | 57.9 | 66.9 | `local` | `StationEdit.CellFinish` (16 ms) |
| 73 | `bench-steel-1` | Steel Bench (不锈钢座椅) | decor-floor | tap | 44.7 | 33.4 | 68.3 | 71.8 | 60.9 | 61.6 | `local` | `StationEdit.CellFinish` (39 ms) |
| 74 | `bench-wood-1` | Wooden Bench (木座椅) | decor-floor | tap | 25.2 | 33.0 | 59.1 | 75.4 | 52.7 | 60.1 | `local` | `StationEdit.CellFinish` (21 ms) |
| 75 | `shelf-dark-tall` | Tall Retail Shelf (高货架) | decor-floor | tap | 27.9 | 33.6 | 58.4 | 67.8 | 65.2 | 138.0 | `local` | `StationEdit.CellFinish` (20 ms) |
| 76 | `shelf-cooler` | Cooler Shelf (冷柜货架) | decor-floor | tap | 30.7 | 37.1 | 59.6 | 67.0 | 62.3 | 68.3 | `local` | `StationEdit.CellFinish` (25 ms) |
| 77 | `desk` | Office Desk (办公桌) | decor-floor | tap | 17.5 | 27.9 | 52.7 | 60.8 | 62.0 | 87.2 | `local` | `StationEdit.CellFinish` (13 ms) |
| 78 | `checkout` | Shop Checkout (收银台) | decor-floor | tap | 24.7 | 62.8 | 57.9 | 66.5 | 61.4 | 67.7 | `local` | `StationEdit.CellFinish` (20 ms) |
| 79 | `checkout-cafe-pastry` | Cafe Pastry Counter (烘焙柜台) | decor-floor | tap | 25.0 | 34.1 | 59.4 | 75.9 | 81.9 | 65.4 | `local` | `StationEdit.CellFinish` (21 ms) |
| 80 | `cubicle` | Toilet Cubicle (厕所隔间) | decor-floor | tap | 83.3 | 35.1 | 60.9 | 68.1 | 62.3 | 117.0 | `local` | `StationEdit.CellFinish` (79 ms) |
| 81 | `cubicle-toilet` | Standalone Toilet (独立马桶) | decor-floor | tap | 47.7 | 45.8 | 60.1 | 70.3 | 56.5 | 62.7 | `local` | `StationEdit.CellFinish` (42 ms) |
| 82 | `sink` | Restroom Sink (洗手池) | decor-floor | tap | 29.4 | 33.6 | 57.3 | 61.6 | 63.6 | 68.1 | `local` | `StationEdit.CellFinish` (24 ms) |
| 83 | `bin` | Trash Bin (垃圾桶) | decor-floor | tap | 18.2 | 20.8 | 54.0 | 56.6 | 59.4 | 63.4 | `local` | `StationEdit.CellFinish` (13 ms) |
| 84 | `extinguisher` | Fire Cabinet (灭火器箱) | decor-floor | tap | 18.4 | 23.3 | 54.9 | 57.7 | 62.4 | 65.8 | `local` | `StationEdit.CellFinish` (14 ms) |
| 85 | `curtain-wall` | Glass Curtain Wall (玻璃幕墙) | decor-floor | tap | 17.5 | 20.2 | 52.7 | 66.0 | 56.8 | 63.0 | `local` | `StationEdit.CellFinish` (13 ms) |
| 86 | `psd-end` | PSD End Door (屏蔽端门) | decor-floor | tap | 36.1 | 33.5 | 59.0 | 79.1 | 58.3 | 63.8 | `local` | `StationEdit.CellFinish` (32 ms) |
| 87 | `psd-end-cover` | PSD Screen Cover (屏蔽门盖板) | decor-floor | tap | _refused_ | _refused_ | _refused_ | _refused_ | 45.2 | 51.0 | `refused` | — |
| 88 | `rail-signal` | Rail Signal (信号机) | decor-floor | tap | 17.3 | 41.1 | 50.7 | 62.6 | 60.3 | 70.4 | `local` | `StationEdit.CellFinish` (13 ms) |
| 89 | `linemap-stand` | Standing Network Map (立式线网图) | decor-floor | tap | 19.1 | 21.8 | 52.6 | 89.9 | 58.4 | 60.7 | `local` | `StationEdit.CellFinish` (15 ms) |
| 90 | `door-steel-1` | Steel Doorway (不锈钢门) | decor-floor | tap | 36.6 | 36.2 | 60.0 | 68.8 | 53.9 | 58.0 | `local` | `StationEdit.CellFinish` (32 ms) |
| 91 | `noise-barrier` | Noise Barrier (全高声屏障) | decor-floor | tap | 40.6 | 34.1 | 57.0 | 91.6 | 58.0 | 63.4 | `local` | `StationEdit.CellFinish` (35 ms) |
| 92 | `sidewalk` | Sidewalk Tile (人行道) | decor-outdoor | tap | 132.0 | 142.1 | 127.2 | 134.5 | 153.0 | 155.6 | `local` | `StationEdit.StageLocalWorld` (74 ms) |
| 93 | `lawn` | Lawn Tile (草坪) | decor-outdoor | tap | 134.3 | 142.9 | 128.6 | 131.8 | 138.4 | 142.7 | `local` | `StationEdit.StageLocalWorld` (75 ms) |
| 94 | `tree` | Street Tree (行道树) | decor-outdoor | tap | 151.6 | 131.7 | 213.9 | 216.7 | 134.1 | 132.2 | `local` | `StationEdit.CellFinish` (147 ms) |
| 95 | `road` | Road Segment 14m (道路) | decor-outdoor | drag | 268.2 | 193.8 | 144.3 | 173.2 | 256.7 | 254.8 | `local` | `StationEdit.StageLocalInstall` (128 ms) |
| 96 | `traffic-light` | Traffic Light (红绿灯) | decor-outdoor | tap | 121.0 | 149.8 | 124.6 | 135.1 | 105.9 | 107.9 | `local` | `StationEdit.CellFinish` (117 ms) |
| 97 | `ac-unit` | Outdoor AC Unit (空调外机) | decor-outdoor | tap | 121.3 | 131.3 | 128.9 | 150.4 | 110.8 | 106.5 | `local` | `StationEdit.CellFinish` (117 ms) |
| 98 | `guidepost` | Wayfinding Post (导向柱) | decor-outdoor | tap | 122.6 | 201.9 | 127.0 | 134.7 | 195.2 | 186.4 | `local` | `StationEdit.CellFinish` (118 ms) |
| 99 | `busstop-short` | Bus Stop Shelter (公交站) | decor-outdoor | tap | 163.2 | 173.9 | 125.6 | 145.3 | 110.5 | 124.5 | `local` | `StationEdit.CellFinish` (159 ms) |
| 100 | `cctv-post` | Outdoor Post CCTV (立柱监控) | decor-outdoor | tap | 205.9 | 128.8 | 126.7 | 149.6 | 102.7 | 108.9 | `local` | `StationEdit.CellFinish` (202 ms) |
| 101 | `court-pickleball` | Pickleball Court (匹克球场) | decor-outdoor | tap | 128.7 | 129.5 | 123.2 | 140.0 | 174.1 | 179.9 | `local` | `StationEdit.CellFinish` (122 ms) |
| 102 | `court-divider` | Court Divider Net (球场分隔网) | decor-outdoor | tap | 162.3 | 128.3 | 126.6 | 134.5 | 101.0 | 100.1 | `local` | `StationEdit.CellFinish` (158 ms) |

## Complete 102-Object Pick Latency Matrix (ms, Click → Picked / Rendered)

_Format: Unity columns show `Host Ack / React UI Adopt` ms (`n/a` when object is a cell/zone with no movable module); Web columns show `Render End / Presented` ms._

| # | Object ID | Category | Unity Exe 0× Move | Unity Exe 0× Eye/Sel | Unity Exe 1× Move | Unity Exe 1× Eye/Sel | Unity WebGL 0× Move | Unity WebGL 0× Eye/Sel | Unity WebGL 1× Move | Unity WebGL 1× Eye/Sel | Web 0× Move | Web 0× Eye/Sel | Web 1× Move | Web 1× Eye/Sel |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `room:ticket` | room | n/a | 11.7 / 46.4 | n/a | 12.2 / 45.7 | n/a | 4.5 / 86.5 | n/a | 5.0 / 91.7 | n/a | 38.2 / 115.4 | n/a | 37.9 / 111.9 |
| 2 | `room:info` | room | n/a | 8.2 / 34.8 | n/a | 8.9 / 46.5 | n/a | 4.1 / 88.4 | n/a | 4.6 / 85.0 | n/a | 35.9 / 114.7 | n/a | 38.4 / 103.6 |
| 3 | `room:store` | room | n/a | 7.1 / 46.3 | n/a | 4.5 / 45.3 | n/a | 1.4 / 50.8 | n/a | 1.4 / 51.5 | n/a | 57.1 / 124.9 | n/a | 60.9 / 123.6 |
| 4 | `room:toilet` | room | n/a | 7.2 / 45.7 | n/a | 6.2 / 46.2 | n/a | 1.3 / 48.8 | n/a | 1.5 / 50.7 | n/a | 56.5 / 115.1 | n/a | 56.5 / 114.6 |
| 5 | `room:office` | room | n/a | 11.4 / 46.5 | n/a | 7.5 / 47.0 | n/a | 1.4 / 50.8 | n/a | 1.4 / 50.1 | n/a | 49.9 / 107.8 | n/a | 51.5 / 114.0 |
| 6 | `zone:unpaid` | zone | n/a | 16.0 / 44.5 | n/a | 16.0 / 44.5 | n/a | 1.5 / 51.6 | n/a | 1.4 / 67.4 | n/a | 36.8 / 89.4 | n/a | 30.5 / 105.7 |
| 7 | `zone:paid` | zone | n/a | 11.6 / 46.7 | n/a | 7.6 / 45.3 | n/a | 1.3 / 50.2 | n/a | 1.4 / 48.7 | n/a | 52.2 / 119.2 | n/a | 52.8 / 131.3 |
| 8 | `zone:none` | zone | n/a | 14.6 / 47.0 | n/a | 12.7 / 47.2 | n/a | 1.4 / 48.0 | n/a | 1.5 / 56.3 | n/a | 49.5 / 106.9 | n/a | 49.7 / 119.8 |
| 9 | `block` | structural | n/a | 14.2 / 42.1 | n/a | 15.1 / 35.7 | n/a | 1.9 / 47.0 | n/a | 1.3 / 49.8 | n/a | 50.7 / 131.4 | n/a | 51.4 / 116.3 |
| 10 | `block/auto-walls` | structural | n/a | 8.7 / 47.2 | n/a | 11.0 / 46.2 | n/a | 1.3 / 49.6 | n/a | 1.3 / 50.5 | n/a | 45.2 / 100.4 | n/a | 46.1 / 102.2 |
| 11 | `wall` | structural | n/a | 3.4 / 45.9 | n/a | 9.5 / 43.9 | n/a | 1.4 / 40.7 | n/a | 1.5 / 55.3 | n/a | 48.4 / 104.1 | n/a | 51.2 / 109.5 |
| 12 | `half-wall` | structural | n/a | 38.9 / 48.2 | n/a | 8.2 / 45.3 | n/a | 1.3 / 51.2 | n/a | 1.4 / 58.5 | n/a | 51.2 / 112.0 | n/a | 60.5 / 124.3 |
| 13 | `half-corner` | structural | n/a | 16.1 / 43.2 | n/a | 6.5 / 47.8 | n/a | 1.3 / 48.3 | n/a | 1.5 / 59.5 | n/a | 51.0 / 132.3 | n/a | 50.9 / 124.6 |
| 14 | `tri-upper` | structural | n/a | 12.3 / 47.1 | n/a | 15.6 / 48.7 | n/a | 1.3 / 52.1 | n/a | 1.3 / 50.0 | n/a | 48.8 / 109.4 | n/a | 50.0 / 134.9 |
| 15 | `tri-lower` | structural | n/a | 9.1 / 46.1 | n/a | 14.0 / 47.7 | n/a | 1.2 / 52.1 | n/a | 1.4 / 50.3 | n/a | 50.5 / 114.5 | n/a | 49.0 / 112.3 |
| 16 | `suspended-ceiling` | structural | n/a | 6.6 / 46.9 | n/a | 11.1 / 31.3 | n/a | 1.4 / 49.1 | n/a | 1.5 / 49.8 | n/a | 47.8 / 131.1 | n/a | 49.8 / 121.4 |
| 17 | `platform` | rail | n/a | 16.0 / 45.9 | n/a | 15.9 / 46.4 | n/a | 4.5 / 74.7 | n/a | 4.8 / 74.2 | n/a | 41.7 / 122.7 | n/a | 50.2 / 128.0 |
| 18 | `tunnel` | rail | n/a | 8.9 / 44.9 | n/a | 8.9 / 45.7 | n/a | 4.3 / 69.3 | n/a | 5.0 / 73.9 | n/a | 39.5 / 117.8 | n/a | 40.9 / 122.2 |
| 19 | `bridge` | rail | n/a | 23.5 / 46.6 | n/a | 24.6 / 46.3 | **WASM OOM** | **WASM OOM** | **WASM OOM** | **WASM OOM** | n/a | 27.1 / 93.7 | n/a | 28.7 / 106.3 |
| 20 | `pillar-slim` | structural | 21.6 / 45.6 | 8.4 / 45.6 | 21.6 / 45.4 | 8.5 / 47.1 | 11.4 / 67.1 | 5.0 / 82.3 | 11.0 / 66.4 | 4.7 / 72.5 | 73.4 / 139.0 | 32.1 / 97.5 | 69.0 / 136.7 | 33.1 / 115.8 |
| 21 | `pillar-thick` | structural | 17.0 / 46.7 | 11.4 / 48.7 | 17.6 / 35.3 | 9.0 / 32.3 | 10.7 / 66.4 | 4.0 / 73.7 | 11.1 / 118.7 | 4.0 / 72.0 | 60.8 / 122.9 | 30.8 / 114.5 | 72.9 / 147.8 | 32.5 / 115.1 |
| 22 | `roof` | structural | n/a | 7.7 / 46.5 | n/a | 8.7 / 31.2 | n/a | 4.1 / 71.8 | n/a | 4.3 / 71.7 | n/a | 40.9 / 115.3 | n/a | 37.8 / 128.9 |
| 23 | `roof-shell` | structural | n/a | 19.9 / 45.0 | n/a | 20.5 / 46.9 | n/a | 11.6 / 74.6 | n/a | 12.4 / 71.4 | n/a | 39.4 / 99.7 | n/a | 38.1 / 117.5 |
| 24 | `roof-truss` | structural | n/a | 17.8 / 45.8 | n/a | 18.5 / 46.1 | n/a | 10.3 / 88.1 | n/a | 9.9 / 200.7 | n/a | 37.6 / 116.9 | n/a | 38.9 / 124.6 |
| 25 | `roof-tapered` | structural | n/a | 10.4 / 48.3 | n/a | 8.9 / 55.0 | n/a | 9.8 / 85.1 | n/a | 9.6 / 84.2 | n/a | 37.1 / 96.5 | n/a | 38.0 / 98.5 |
| 26 | `roof-canopy` | structural | n/a | 7.5 / 48.6 | n/a | 9.7 / 47.8 | n/a | 4.0 / 76.5 | n/a | 4.8 / 72.0 | n/a | 38.4 / 97.3 | n/a | 40.0 / 121.0 |
| 27 | `gate` | equipment | 22.1 / 45.9 | 16.7 / 37.2 | 22.2 / 47.4 | 9.9 / 48.4 | 12.5 / 124.7 | 4.3 / 72.4 | 13.6 / 65.8 | 4.5 / 73.5 | 65.2 / 137.0 | 30.9 / 105.6 | 66.2 / 136.6 | 33.4 / 115.7 |
| 28 | `gate-new` | equipment | 25.8 / 46.9 | 36.3 / 53.4 | 20.8 / 44.4 | 12.1 / 46.8 | 12.1 / 66.9 | 4.2 / 74.5 | 13.3 / 59.3 | 4.6 / 72.1 | 61.6 / 125.2 | 32.9 / 97.0 | 64.7 / 133.6 | 32.6 / 113.4 |
| 29 | `fence` | equipment | 16.6 / 42.5 | 10.4 / 46.1 | 21.2 / 45.5 | 8.9 / 47.0 | 11.1 / 50.6 | 4.2 / 75.0 | 12.1 / 72.5 | 4.3 / 71.5 | 62.2 / 125.8 | 31.3 / 93.2 | 68.9 / 143.0 | 32.5 / 118.2 |
| 30 | `fence-gate` | equipment | 16.6 / 31.5 | 8.0 / 47.1 | 20.5 / 46.4 | 8.6 / 31.8 | 10.8 / 66.5 | 4.0 / 70.0 | 12.3 / 67.6 | 4.5 / 72.2 | 60.5 / 125.8 | 31.1 / 106.6 | 60.6 / 131.3 | 32.8 / 115.2 |
| 31 | `fence-steel-blue` | equipment | 18.4 / 41.2 | 7.5 / 47.0 | 17.4 / 47.0 | 10.0 / 45.5 | 11.2 / 66.3 | 4.3 / 72.0 | 12.4 / 67.1 | 4.8 / 70.0 | 63.3 / 127.5 | 31.0 / 107.4 | 62.8 / 132.0 | 31.8 / 98.8 |
| 32 | `fence-iron` | equipment | 16.5 / 45.8 | 8.2 / 45.7 | 23.0 / 41.8 | 9.6 / 45.3 | 11.1 / 67.2 | 4.1 / 72.2 | 12.4 / 62.0 | 5.1 / 71.5 | 60.2 / 121.8 | 31.9 / 108.8 | 61.3 / 132.2 | 31.2 / 110.0 |
| 33 | `escalator` | equipment | 21.5 / 47.2 | 9.5 / 45.8 | 26.6 / 44.5 | 12.7 / 53.2 | 13.5 / 57.1 | 5.7 / 72.9 | 14.3 / 69.0 | 6.3 / 93.6 | 85.9 / 160.2 | 37.9 / 122.3 | 87.9 / 168.3 | 42.1 / 133.6 |
| 34 | `walkway` | equipment | 21.3 / 48.7 | 10.3 / 45.3 | 30.2 / 45.9 | 11.1 / 31.1 | 13.8 / 67.2 | 5.7 / 73.0 | 14.7 / 57.5 | 7.4 / 80.5 | 118.7 / 171.7 | 38.6 / 126.9 | 131.9 / 210.2 | 40.6 / 134.8 |
| 35 | `lift` | equipment | n/a | 17.5 / 53.5 | n/a | 16.3 / 52.7 | n/a | 4.8 / 89.2 | n/a | 4.8 / 72.7 | n/a | 42.6 / 119.6 | n/a | 55.2 / 138.0 |
| 36 | `stair-straight` | equipment | 25.0 / 47.5 | 14.7 / 52.4 | 23.9 / 46.9 | 9.6 / 49.0 | 13.7 / 67.3 | 4.1 / 88.8 | 14.4 / 65.7 | 4.7 / 88.0 | 85.7 / 156.1 | 36.0 / 128.8 | 86.2 / 170.3 | 38.3 / 115.7 |
| 37 | `stair-block` | equipment | 24.6 / 46.2 | 7.5 / 49.5 | 24.8 / 46.5 | 9.8 / 35.0 | 13.9 / 66.9 | 4.0 / 74.4 | 14.0 / 66.7 | 4.4 / 75.8 | 70.4 / 138.0 | 32.7 / 110.3 | 67.6 / 135.9 | 43.9 / 95.5 |
| 38 | `stair-left90` | equipment | 21.3 / 40.7 | 10.3 / 46.1 | 24.9 / 47.5 | 8.3 / 46.2 | 13.7 / 67.0 | 4.3 / 75.4 | 15.1 / 64.4 | 4.5 / 72.9 | 85.8 / 160.2 | 36.5 / 105.3 | 82.2 / 157.1 | 37.2 / 109.4 |
| 39 | `exit` | equipment | 19.6 / 46.0 | 81.1 / 104.1 | 25.4 / 45.6 | 14.4 / 51.9 | 12.0 / 65.3 | 4.6 / 73.4 | 13.6 / 69.1 | 5.1 / 71.1 | 71.4 / 150.3 | 36.5 / 110.5 | 97.1 / 179.4 | 39.9 / 112.9 |
| 40 | `exit-doorway-1` | equipment | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 84.2 / 158.4 | 30.4 / 87.9 | 83.7 / 160.8 | 30.2 / 103.2 |
| 41 | `exit-virtual` | equipment | 19.6 / 49.8 | 8.1 / 45.0 | 19.7 / 48.2 | 10.4 / 46.5 | 11.4 / 67.9 | 4.3 / 70.8 | 12.7 / 65.7 | 4.6 / 72.6 | 69.7 / 147.9 | 38.3 / 106.3 | 149.8 / 277.0 | 39.1 / 110.7 |
| 42 | `sign-ceiling` | decor-ceiling | n/a | 16.3 / 46.4 | n/a | 17.3 / 31.4 | 8.9 / 66.2 | 4.5 / 93.4 | 10.4 / 67.0 | 4.5 / 74.4 | 85.5 / 151.0 | 30.4 / 112.8 | 114.1 / 179.9 | 64.8 / 127.8 |
| 43 | `tv` | decor-ceiling | 24.8 / 46.1 | 8.2 / 32.5 | 18.8 / 42.2 | 10.4 / 47.5 | 12.0 / 66.8 | 4.5 / 77.7 | 10.7 / 65.4 | 4.3 / 75.5 | 90.2 / 154.1 | 30.4 / 107.1 | 177.3 / 239.0 | 38.8 / 153.9 |
| 44 | `tv-double` | decor-ceiling | 19.6 / 46.5 | 7.8 / 48.6 | 20.7 / 47.0 | 17.1 / 47.6 | 13.5 / 67.3 | 4.3 / 75.7 | 14.5 / 67.9 | 4.5 / 70.1 | 100.2 / 156.7 | 30.3 / 107.7 | 161.6 / 231.0 | 33.4 / 106.4 |
| 45 | `monitor-ceiling` | decor-ceiling | 18.6 / 45.9 | 13.9 / 49.6 | 20.5 / 46.6 | 9.6 / 44.9 | 9.7 / 67.0 | 4.1 / 74.2 | 10.2 / 49.5 | 4.3 / 73.9 | 77.6 / 145.5 | 31.1 / 106.8 | 78.6 / 150.0 | 34.1 / 105.4 |
| 46 | `clock` | decor-ceiling | 16.5 / 48.5 | 9.2 / 45.4 | 17.5 / 46.2 | 15.3 / 51.9 | 10.8 / 65.2 | 4.8 / 76.8 | 10.7 / 68.1 | 5.2 / 71.7 | 77.2 / 139.7 | 30.4 / 106.8 | 87.9 / 161.3 | 35.3 / 109.4 |
| 47 | `clock-digital` | decor-ceiling | 16.0 / 47.0 | 14.4 / 50.6 | 19.0 / 49.0 | 8.9 / 45.5 | 9.8 / 51.5 | 4.1 / 76.1 | 10.0 / 65.7 | 4.4 / 69.9 | 76.9 / 141.4 | 30.9 / 90.8 | 79.1 / 152.0 | 35.7 / 107.8 |
| 48 | `cctv` | decor-ceiling | 18.0 / 42.4 | 9.2 / 46.4 | 19.2 / 40.4 | 10.2 / 45.9 | 10.7 / 66.7 | 4.2 / 74.5 | 11.0 / 65.2 | 4.7 / 72.3 | 78.6 / 141.5 | 30.7 / 108.0 | 80.4 / 135.0 | 34.8 / 100.3 |
| 49 | `cctv-ptz` | decor-ceiling | 17.2 / 46.2 | 11.0 / 48.2 | 19.6 / 46.6 | 11.1 / 45.8 | 10.1 / 66.9 | 4.2 / 71.7 | 10.8 / 65.0 | 5.0 / 72.9 | 74.0 / 139.0 | 30.9 / 89.5 | 79.0 / 145.1 | 31.8 / 111.3 |
| 50 | `cctv-dome` | decor-ceiling | 20.3 / 45.9 | 8.4 / 36.6 | 20.3 / 45.4 | 10.8 / 45.4 | 11.3 / 64.7 | 4.3 / 73.7 | 11.1 / 65.9 | 5.0 / 71.3 | 75.7 / 139.6 | 30.1 / 90.9 | 80.6 / 153.0 | 34.4 / 113.3 |
| 51 | `light-circular` | decor-ceiling | 19.2 / 45.9 | 7.9 / 52.4 | 20.9 / 46.7 | 9.7 / 49.9 | 11.9 / 66.3 | 4.0 / 72.1 | 12.6 / 66.0 | 4.2 / 88.1 | 69.2 / 132.1 | 30.5 / 90.8 | 72.6 / 142.6 | 36.5 / 107.6 |
| 52 | `light-rectangular` | decor-ceiling | 19.1 / 46.2 | 8.8 / 45.1 | 19.7 / 47.8 | 9.9 / 44.7 | 12.0 / 50.7 | 4.0 / 75.3 | 12.1 / 57.4 | 4.4 / 70.1 | 68.1 / 131.8 | 30.7 / 91.7 | 74.2 / 158.8 | 34.8 / 107.8 |
| 53 | `vent` | decor-ceiling | 22.3 / 46.6 | 9.0 / 46.7 | 22.9 / 46.0 | 9.7 / 46.0 | 12.3 / 68.6 | 4.3 / 73.5 | 12.7 / 83.9 | 4.4 / 70.9 | 71.6 / 135.9 | 30.2 / 89.3 | 72.8 / 143.7 | 33.3 / 113.7 |
| 54 | `hanger-roof` | decor-ceiling | 24.6 / 46.6 | 7.8 / 49.7 | 26.8 / 46.6 | 11.2 / 48.8 | 16.3 / 68.5 | 4.0 / 89.0 | 16.1 / 65.2 | 4.1 / 105.5 | 74.1 / 137.6 | 30.8 / 89.3 | 80.4 / 154.8 | 35.1 / 104.7 |
| 55 | `sign-wall` | decor-wall | 23.9 / 50.5 | 9.4 / 46.4 | 20.0 / 48.4 | 9.6 / 46.3 | 10.9 / 67.2 | 4.2 / 71.4 | 11.2 / 64.5 | 4.6 / 266.3 | 71.1 / 131.7 | 29.0 / 85.5 | 68.5 / 140.2 | 31.2 / 107.0 |
| 56 | `billboard-wide` | decor-wall | 22.6 / 46.3 | 8.5 / 47.1 | 23.0 / 47.2 | 8.1 / 48.5 | 11.9 / 68.0 | 4.0 / 73.1 | 12.4 / 67.2 | 4.5 / 76.0 | 64.2 / 123.6 | 29.2 / 144.0 | 94.3 / 164.5 | 34.5 / 97.0 |
| 57 | `billboard-16x9-4m` | decor-wall | 17.3 / 49.8 | 7.0 / 45.6 | 20.7 / 47.4 | 9.6 / 32.9 | 11.8 / 59.0 | 4.0 / 71.2 | 12.3 / 67.3 | 4.3 / 70.3 | 150.5 / 203.1 | 28.6 / 131.9 | 157.4 / 222.9 | 30.2 / 105.5 |
| 58 | `glass-2x2` | decor-wall | 16.1 / 45.9 | 15.5 / 46.6 | 21.6 / 46.7 | 8.3 / 45.8 | 10.0 / 67.0 | 4.0 / 73.3 | 11.0 / 65.8 | 4.3 / 72.6 | 70.3 / 131.1 | 30.9 / 103.2 | 73.8 / 141.2 | 34.7 / 137.4 |
| 59 | `calligraphy-wei-h` | decor-wall | 18.2 / 48.8 | 8.1 / 45.7 | 21.0 / 46.8 | 13.6 / 45.6 | 11.7 / 65.6 | 3.9 / 73.4 | 12.5 / 52.2 | 4.5 / 75.8 | 81.3 / 140.1 | 28.2 / 132.4 | 93.2 / 175.8 | 31.4 / 112.5 |
| 60 | `linemap-wall` | decor-wall | 18.7 / 41.4 | 7.5 / 45.9 | 20.5 / 47.3 | 9.4 / 46.2 | 11.6 / 65.4 | 3.9 / 73.1 | 12.3 / 65.8 | 4.3 / 71.5 | 69.5 / 128.5 | 28.1 / 128.2 | 71.1 / 144.3 | 35.1 / 143.3 |
| 61 | `monitor-wall` | decor-wall | 19.9 / 46.4 | 7.6 / 49.5 | 25.6 / 35.5 | 72.2 / 94.2 | 12.4 / 66.6 | 4.4 / 75.4 | 12.8 / 59.1 | 4.8 / 90.4 | 83.3 / 148.0 | 29.6 / 130.4 | 88.7 / 165.4 | 32.8 / 91.7 |
| 62 | `urinal` | decor-wall | 18.2 / 45.8 | 74.4 / 94.2 | 20.1 / 36.3 | 16.3 / 46.6 | 11.9 / 67.3 | 5.3 / 89.2 | 22.0 / 67.9 | 4.7 / 89.9 | 86.0 / 143.0 | 28.5 / 138.5 | 84.1 / 152.0 | 31.0 / 93.3 |
| 63 | `tvm` | decor-floor | 17.9 / 46.1 | 16.5 / 46.6 | 19.5 / 42.2 | 8.9 / 46.9 | 11.8 / 67.0 | 4.3 / 75.4 | 12.5 / 85.2 | 4.7 / 71.9 | 59.7 / 127.4 | 30.8 / 90.8 | 63.5 / 140.2 | 42.4 / 135.5 |
| 64 | `vending` | decor-floor | 23.0 / 41.8 | 7.3 / 46.9 | 20.6 / 46.0 | 10.4 / 45.3 | 11.8 / 53.3 | 4.1 / 77.2 | 12.5 / 68.6 | 4.8 / 71.7 | 60.8 / 127.7 | 31.3 / 108.4 | 62.7 / 135.4 | 33.1 / 100.7 |
| 65 | `hanger-post` | decor-floor | 17.3 / 47.4 | 16.0 / 47.4 | 19.9 / 44.4 | 9.4 / 45.4 | 11.1 / 65.5 | 4.1 / 72.4 | 11.7 / 66.4 | 4.2 / 62.3 | 66.0 / 135.2 | 33.2 / 118.1 | 67.5 / 144.6 | 34.7 / 106.0 |
| 66 | `electrical-cabinet` | decor-floor | 20.0 / 46.7 | 8.7 / 47.1 | 22.9 / 47.1 | 9.6 / 49.8 | 11.8 / 67.2 | 4.2 / 74.2 | 12.1 / 67.3 | 4.2 / 68.7 | 68.2 / 135.0 | 31.3 / 108.1 | 71.5 / 128.4 | 42.7 / 113.9 |
| 67 | `tactile-guide` | decor-floor | 18.5 / 47.5 | 7.9 / 45.8 | 19.8 / 49.5 | 10.0 / 47.1 | 11.5 / 57.6 | 4.3 / 72.8 | 12.1 / 66.5 | 4.4 / 72.4 | 80.7 / 155.6 | 34.9 / 102.6 | 81.3 / 168.5 | 36.0 / 113.1 |
| 68 | `tactile-warning` | decor-floor | 18.9 / 47.2 | 13.9 / 50.5 | 25.9 / 47.2 | 15.4 / 45.8 | 11.6 / 65.5 | 4.1 / 74.7 | 12.6 / 66.4 | 4.6 / 70.3 | 67.0 / 135.9 | 32.0 / 127.1 | 81.8 / 151.7 | 41.4 / 115.8 |
| 69 | `tactile-warning-strip` | decor-floor | 17.8 / 40.5 | 8.2 / 45.4 | 21.3 / 48.4 | 9.3 / 47.3 | 11.6 / 58.8 | 4.3 / 75.2 | 12.6 / 65.1 | 4.5 / 70.2 | 64.7 / 137.2 | 31.6 / 93.1 | 90.9 / 150.4 | 34.7 / 107.6 |
| 70 | `floor-mark-boarding` | decor-floor | 23.4 / 45.5 | 8.2 / 48.2 | 22.9 / 46.3 | 8.6 / 45.8 | 11.5 / 67.1 | 4.3 / 75.5 | 14.0 / 64.2 | 4.5 / 72.0 | 61.1 / 128.0 | 46.5 / 108.8 | 63.6 / 133.5 | 33.2 / 127.2 |
| 71 | `floor-mark-waiting` | decor-floor | 20.0 / 46.7 | 10.4 / 44.5 | 19.4 / 42.3 | 8.0 / 45.0 | 11.5 / 67.4 | 4.5 / 76.0 | 11.8 / 68.8 | 4.4 / 71.6 | 70.0 / 144.6 | 31.9 / 91.4 | 64.6 / 142.9 | 36.7 / 122.1 |
| 72 | `floor-mark-direction` | decor-floor | 18.8 / 45.5 | 13.9 / 52.4 | 22.0 / 43.9 | 11.1 / 46.0 | 11.6 / 65.7 | 4.2 / 72.9 | 12.2 / 65.6 | 4.4 / 71.6 | 61.2 / 144.9 | 31.2 / 96.1 | 117.5 / 182.2 | 32.6 / 114.2 |
| 73 | `bench-steel-1` | decor-floor | n/a | 19.4 / 48.4 | n/a | 22.1 / 47.3 | 11.8 / 68.4 | 4.0 / 71.9 | 12.1 / 67.7 | 4.5 / 78.4 | 60.3 / 128.2 | 31.3 / 91.7 | 70.1 / 143.2 | 33.0 / 103.0 |
| 74 | `bench-wood-1` | decor-floor | 19.2 / 46.5 | 9.5 / 46.9 | 19.4 / 46.0 | 9.2 / 52.1 | 12.1 / 66.0 | 5.0 / 72.9 | 12.3 / 67.0 | 4.5 / 85.1 | 55.7 / 121.5 | 30.9 / 109.9 | 59.3 / 129.5 | 33.0 / 121.7 |
| 75 | `shelf-dark-tall` | decor-floor | 20.6 / 46.5 | 8.8 / 46.6 | 23.0 / 44.5 | 9.0 / 47.0 | 12.0 / 66.1 | 4.7 / 77.4 | 12.4 / 65.5 | 5.2 / 76.0 | 63.0 / 131.2 | 33.7 / 99.7 | 69.3 / 146.2 | 38.2 / 110.4 |
| 76 | `shelf-cooler` | decor-floor | 18.9 / 40.6 | 9.7 / 45.9 | 23.1 / 42.8 | 8.9 / 45.7 | 11.9 / 65.9 | 4.5 / 76.9 | 12.3 / 67.6 | 5.1 / 72.2 | 62.7 / 135.1 | 32.6 / 107.8 | 63.0 / 137.8 | 40.5 / 109.4 |
| 77 | `desk` | decor-floor | 20.5 / 45.3 | 8.5 / 49.4 | 24.1 / 46.7 | 18.3 / 48.1 | 12.5 / 67.4 | 4.3 / 73.1 | 12.4 / 64.8 | 4.5 / 72.9 | 63.1 / 129.2 | 36.8 / 116.9 | 67.4 / 140.0 | 33.3 / 97.1 |
| 78 | `checkout` | decor-floor | 18.2 / 46.2 | 8.5 / 54.6 | 20.1 / 48.4 | 10.8 / 39.2 | 11.5 / 67.0 | 4.2 / 85.7 | 12.1 / 67.9 | 4.6 / 89.0 | 63.3 / 130.9 | 33.0 / 114.9 | 63.9 / 131.6 | 34.9 / 99.8 |
| 79 | `checkout-cafe-pastry` | decor-floor | 20.7 / 46.8 | 7.4 / 48.0 | 23.8 / 44.7 | 11.2 / 49.6 | 11.7 / 65.3 | 4.5 / 79.5 | 13.2 / 67.7 | 4.9 / 72.1 | 73.5 / 146.4 | 33.1 / 96.8 | 66.7 / 153.2 | 35.0 / 110.8 |
| 80 | `cubicle` | decor-floor | 19.2 / 41.1 | 7.1 / 44.8 | 21.8 / 50.0 | 12.6 / 45.8 | 12.5 / 66.7 | 4.2 / 91.1 | 12.1 / 66.7 | 4.5 / 71.7 | 68.4 / 133.8 | 31.6 / 94.4 | 69.8 / 142.8 | 33.0 / 97.9 |
| 81 | `cubicle-toilet` | decor-floor | 20.3 / 44.6 | 8.4 / 50.8 | 22.9 / 43.9 | 10.7 / 52.6 | 11.5 / 51.7 | 4.3 / 75.4 | 11.9 / 65.4 | 4.7 / 75.6 | 57.8 / 123.0 | 30.8 / 92.3 | 63.5 / 136.8 | 33.6 / 116.0 |
| 82 | `sink` | decor-floor | 20.5 / 48.5 | 8.6 / 45.6 | 27.8 / 46.4 | 11.2 / 45.1 | 11.9 / 66.0 | 4.7 / 74.6 | 12.8 / 57.3 | 5.2 / 73.5 | 63.6 / 130.9 | 31.7 / 93.5 | 68.7 / 139.1 | 32.6 / 98.5 |
| 83 | `bin` | decor-floor | 21.5 / 45.9 | 8.0 / 47.6 | 20.5 / 42.0 | 8.9 / 44.8 | 11.2 / 50.6 | 4.3 / 73.2 | 12.2 / 59.3 | 4.4 / 70.0 | 55.1 / 121.4 | 31.3 / 94.0 | 59.8 / 132.5 | 32.3 / 102.7 |
| 84 | `extinguisher` | decor-floor | 19.5 / 48.2 | 8.1 / 44.6 | 21.0 / 45.1 | 9.7 / 45.8 | 11.5 / 67.3 | 3.9 / 75.3 | 12.3 / 63.9 | 4.5 / 87.7 | 58.5 / 127.4 | 31.5 / 109.8 | 58.3 / 128.4 | 48.3 / 127.4 |
| 85 | `curtain-wall` | decor-floor | 16.2 / 38.9 | 8.6 / 46.5 | 20.7 / 45.6 | 10.2 / 44.7 | 10.3 / 67.2 | 4.2 / 76.5 | 10.7 / 51.6 | 4.7 / 75.4 | 63.7 / 131.8 | 30.7 / 93.6 | 63.9 / 138.2 | 32.2 / 115.3 |
| 86 | `psd-end` | decor-floor | 22.7 / 45.3 | 7.4 / 51.3 | 22.5 / 42.0 | 12.5 / 32.2 | 14.6 / 64.6 | 4.1 / 88.0 | 15.1 / 64.6 | 4.4 / 88.9 | 67.2 / 141.7 | 31.9 / 100.0 | 70.4 / 150.3 | 33.7 / 123.7 |
| 87 | `psd-end-cover` | decor-floor | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 61.5 / 161.0 | 30.2 / 111.4 | 61.3 / 133.8 | 36.6 / 148.3 |
| 88 | `rail-signal` | decor-floor | 22.7 / 45.8 | 9.9 / 49.3 | 22.9 / 45.5 | 9.7 / 30.8 | 12.0 / 67.2 | 4.2 / 71.8 | 12.6 / 64.7 | 4.4 / 71.6 | 61.6 / 130.9 | 30.6 / 109.6 | 61.5 / 137.4 | 35.3 / 107.2 |
| 89 | `linemap-stand` | decor-floor | 19.7 / 46.2 | 7.7 / 52.6 | 25.4 / 46.8 | 9.1 / 45.8 | 12.1 / 66.5 | 4.0 / 74.8 | 12.8 / 62.6 | 4.4 / 62.4 | 65.1 / 135.2 | 31.1 / 98.3 | 57.7 / 135.9 | 33.4 / 100.5 |
| 90 | `door-steel-1` | decor-floor | 21.5 / 48.8 | 9.0 / 44.8 | 59.6 / 67.6 | 11.7 / 48.5 | 12.4 / 65.4 | 4.1 / 88.4 | 12.1 / 67.2 | 4.2 / 74.3 | 59.1 / 132.3 | 32.0 / 113.1 | 56.2 / 153.5 | 34.7 / 109.4 |
| 91 | `noise-barrier` | decor-floor | 26.9 / 49.6 | 13.6 / 55.1 | 31.6 / 52.4 | 9.8 / 45.9 | 12.4 / 68.0 | 3.9 / 73.8 | 12.2 / 59.3 | 4.5 / 88.2 | 62.9 / 135.9 | 32.2 / 102.1 | 60.9 / 143.6 | 33.5 / 106.2 |
| 92 | `sidewalk` | decor-outdoor | n/a | 16.2 / 44.8 | n/a | 10.7 / 46.3 | n/a | 4.0 / 91.0 | n/a | 5.0 / 91.7 | n/a | 41.6 / 129.7 | n/a | 38.7 / 119.1 |
| 93 | `lawn` | decor-outdoor | n/a | 9.7 / 45.9 | n/a | 12.1 / 45.1 | n/a | 4.3 / 195.0 | n/a | 4.7 / 89.7 | n/a | 51.3 / 122.1 | n/a | 39.0 / 114.2 |
| 94 | `tree` | decor-outdoor | 21.8 / 48.1 | 10.7 / 46.4 | 25.0 / 47.5 | 11.5 / 46.9 | 12.2 / 68.5 | 4.6 / 74.2 | 13.1 / 63.3 | 5.0 / 72.0 | 72.1 / 143.9 | 38.3 / 128.1 | 78.0 / 172.3 | 40.1 / 119.6 |
| 95 | `road` | decor-outdoor | n/a | 9.0 / 47.8 | n/a | 18.7 / 48.4 | n/a | 4.1 / 72.0 | n/a | 4.7 / 72.0 | n/a | 36.6 / 107.0 | n/a | 41.4 / 112.8 |
| 96 | `traffic-light` | decor-outdoor | 21.2 / 45.2 | 7.3 / 47.2 | 23.6 / 45.1 | 9.1 / 50.9 | 11.2 / 68.5 | 4.0 / 70.8 | 11.9 / 51.6 | 4.5 / 71.2 | 68.9 / 141.4 | 36.8 / 124.4 | 72.9 / 151.0 | 37.7 / 133.4 |
| 97 | `ac-unit` | decor-outdoor | 18.7 / 42.0 | 7.6 / 45.6 | 20.0 / 47.2 | 16.4 / 46.1 | 12.4 / 61.9 | 4.5 / 73.6 | 12.5 / 66.4 | 5.0 / 73.5 | 86.2 / 159.2 | 36.2 / 108.0 | 73.7 / 152.7 | 38.0 / 113.6 |
| 98 | `guidepost` | decor-outdoor | 18.0 / 47.8 | 7.7 / 45.8 | 23.7 / 43.3 | 10.1 / 46.4 | 12.9 / 68.1 | 4.2 / 71.7 | 12.0 / 63.2 | 4.7 / 72.2 | 68.1 / 146.3 | 37.3 / 129.1 | 71.9 / 174.0 | 40.0 / 108.2 |
| 99 | `busstop-short` | decor-outdoor | 18.0 / 40.3 | 7.3 / 45.5 | 24.7 / 46.4 | 13.7 / 50.7 | 12.2 / 68.3 | 4.0 / 72.0 | 12.5 / 67.6 | 4.5 / 90.9 | 68.5 / 111.0 | 36.9 / 67.9 | 73.3 / 162.4 | 40.0 / 117.7 |
| 100 | `cctv-post` | decor-outdoor | 24.2 / 45.4 | 13.8 / 45.5 | 29.8 / 50.5 | 15.3 / 45.8 | 12.2 / 66.4 | 4.2 / 72.7 | 12.4 / 56.5 | 4.7 / 74.8 | 69.2 / 143.1 | 35.9 / 126.8 | 76.6 / 160.1 | 39.7 / 122.5 |
| 101 | `court-pickleball` | decor-outdoor | 21.1 / 50.4 | 8.9 / 45.7 | 27.7 / 38.6 | 12.8 / 51.1 | 13.8 / 68.4 | 4.0 / 72.8 | 14.5 / 65.7 | 4.7 / 72.6 | 163.0 / 238.6 | 37.1 / 112.3 | 143.3 / 220.5 | 37.7 / 115.1 |
| 102 | `court-divider` | decor-outdoor | 18.7 / 42.0 | 8.0 / 45.2 | 23.1 / 46.4 | 18.7 / 50.5 | 11.8 / 66.9 | 4.2 / 72.0 | 12.7 / 66.4 | 4.5 / 70.9 | 65.7 / 139.8 | 36.2 / 107.9 | 67.8 / 148.9 | 39.7 / 120.5 |


# Tianhe Park Object Placement, Movement & Pick Latency Matrix

Real-click end-to-end **placement**, **movement** (Move pickup + +1 m Move commit/relocation), and **pick** latency measured on **Tianhe Park (`tianhe`, 149,635–151,852 cells, 76,435–76,438 modules, 3 lines, 4 booths)** across every placeable object family (including all 5 rooms, 3 fare zones, 8 structural/cut modes, rail/tunnel/bridge, security screening, reflective wall mirror, vending/ATM, lawns, and all equipment & decor variants — **108 canonical cases**) under both **Paused (`0×`)** and **Live Peak Rush (`1×`, Mon 08:00 AM)** simulation speeds.

> All runs execute serially on hardware GPU (`NVIDIA GeForce RTX 4080 SUPER`, `Intel Core i7-14700KF`, `64 GB RAM`, `1600×900`, `high` detail/quality, `native` FSR, `1.0` render scale, default `4×` MSAA desktop) using real pointer events (`CDP Input.dispatchMouseEvent`) and undo cleanup between every object so each measurement hits untouched Tianhe Park. Raw captures live in `.preview/perf/tianhe-object-latency/raw/` alongside `summary.json` and `matrix.csv`. **Unity WebGL is deprecated from performance analysis.**

## Test Environment & Baseline

| Build | Speed | Commit | Runtime / Scripting / GPU | Canvas | Baseline FPS | Frame ms | OK / 108 | Local / Fallback | Unsupported / OOM |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| **Unity Desktop (.exe)** | Paused (0×) | `89f3c004` | Unity 6000.6.8f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 163.0 | 6.13 | 106 / 108 | 106 / 0 | 0 / 0 |
| **Unity Desktop (.exe)** | Live (1×) | `89f3c004` | Unity 6000.6.8f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 164.1 | 6.09 | 106 / 108 | 106 / 0 | 0 / 0 |
| **Web (Three.js)** | Paused (0×) | `89f3c004` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 13.4 | 74.66 | 108 / 108 | 107 / 1 | 0 / 0 |
| **Web (Three.js)** | Live (1×) | `89f3c004` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 13.5 | 73.87 | 108 / 108 | 108 / 0 | 0 / 0 |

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
| **Unity Desktop (.exe)** | Paused (0×) | 17.2 | 28.4 | 51.6 | 66.3 | 184.0 | PASS (106/106) | 17.2 | — | 12.5 | 27.5 / 52.9 / 72.7 | 9.3 |
| **Unity Desktop (.exe)** | Live (1×) | 24.4 | 32.7 | 55.5 | 69.6 | 186.1 | PASS (106/106) | 24.4 | — | 13.2 | 34.3 / 60.5 / 143.7 | 9.7 |
| **Web (Three.js)** | Paused (0×) | 79.7 | 134.0 | 302.7 | 345.0 | 596.0 | PASS | 79.7 | 435.5 | 90.3 | 78.6 / 128.7 / 327.0 | 42.6 |
| **Web (Three.js)** | Live (1×) | 80.9 | 132.0 | 294.0 | 351.2 | 484.0 | PASS | 80.9 | — | 89.2 | 80.8 / 209.3 / 282.7 | 43.0 |

## Key Findings & Bottleneck Diagnosis

1. **Unity Desktop (`.exe`) local delta coverage & tail**: **106/106** supported objects stay on the local retained-view path (**0** full fallbacks) with P50 **17.2 ms** (0×) / **24.4 ms** (1×), P90 **51.6 ms** / **55.5 ms**, and Max **184.0 ms** / **186.1 ms**.
2. **Move & pick latency (Unity Desktop)**: Real-click host `ack` is **9.3 ms** (0×) / **9.7 ms** (1×) median for Eyedropper/Select and **12.5 ms** / **13.2 ms** for Move pickup (React UI adoption: **49.2–49.0 ms**). Actual **+1 m Move commit/drop** across **76** movable objects (**76** local / **0** fallback) achieves P50 **27.5 ms** (0×) / **34.3 ms** (1×), P90 **52.9 ms** / **60.5 ms**, and Max **72.7 ms** / **143.7 ms**.
3. **Unity placement refusals & parity**: `exit-doorway-1` (refused: exit-below-ground), `psd-end-cover` (refused: floor).
4. **Web (Three.js, `89f3c004`)**: **108/108** objects succeed and **PASS** all SLA targets (`P50 ≤ 100 ms`, `P90 ≤ 500 ms`, `Max ≤ 1,000 ms`) with click→render P50 **79.7 ms** (0×) / **80.9 ms** (1×), P90 **302.7 ms** / **294.0 ms**, P95 **345.0 ms** / **351.2 ms**, and Max **596.0 ms** / **484.0 ms** (slowest ≥ 250 ms: `block/auto-walls` 596/484 ms, `platform` 436/388 ms, `tunnel` 427/441 ms, `room:store` 384/361 ms, `room:office` 367/351 ms, `zone:unpaid` 345/359 ms). Move pickup is **90.3 ms** (0×) / **89.2 ms** (1×), **+1 m Move commit/drop** across **77** movable objects is P50 **78.6 ms** (0×) / **80.8 ms** (1×) (P90 **128.7 / 209.3 ms**, Max **327.0 / 282.7 ms**), and Eyedropper/Select pick is **42.6 ms** (0×) / **43.0 ms** (1×).

## Category Summary (Median Place / Median Eye-Sel Pick, ms)

| Category | Cases | Unity Exe 0× Place P50 | Unity Exe 0× Place Max | Unity Exe 0× Pick P50 | Unity Exe 1× Place P50 | Unity Exe 1× Place Max | Unity Exe 1× Pick P50 | Web 0× Place P50 | Web 0× Place Max | Web 0× Pick P50 | Web 1× Place P50 | Web 1× Place Max | Web 1× Pick P50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rooms (房间/亭) | 5 | 39.3 | 136.9 | 13.5 | 44.2 | 123.6 | 15.6 | 329.9 | 383.6 | 72.0 | 314.5 | 361.1 | 61.4 |
| Fare Zones (分区) | 3 | 38.4 | 44.5 | 11.1 | 45.8 | 50.3 | 8.9 | 318.4 | 345.0 | 64.1 | 321.5 | 359.0 | 64.1 |
| Structural & Roofs (结构/屋顶) | 15 | 44.4 | 51.6 | 11.7 | 47.8 | 69.6 | 11.8 | 164.3 | 596.0 | 62.5 | 162.0 | 484.0 | 61.0 |
| Rail / Tunnel / Bridge (轨道) | 3 | 135.8 | 184.0 | 9.6 | 155.6 | 186.1 | 12.6 | 426.6 | 435.5 | 50.6 | 388.2 | 440.7 | 49.1 |
| Equipment & Vertical (设备/扶梯/电梯/出入口) | 15 | 28.9 | 66.3 | 9.3 | 37.3 | 69.4 | 10.1 | 100.7 | 335.8 | 44.2 | 99.6 | 259.9 | 45.4 |
| Decor — Ceiling (吊顶装饰) | 13 | 11.1 | 53.4 | 10.1 | 11.1 | 57.0 | 10.5 | 60.9 | 91.3 | 39.1 | 64.6 | 82.2 | 40.1 |
| Decor — Wall (壁挂装饰) | 9 | 4.7 | 26.9 | 8.8 | 7.0 | 28.4 | 9.0 | 62.1 | 137.7 | 36.3 | 64.3 | 164.1 | 31.1 |
| Decor — Floor (地面装饰) | 33 | 15.4 | 22.7 | 8.9 | 21.8 | 28.6 | 9.4 | 72.9 | 107.7 | 40.0 | 74.6 | 120.2 | 40.4 |
| Decor — Outdoor (室外设施) | 12 | 13.2 | 170.2 | 8.3 | 19.2 | 165.2 | 8.1 | 89.5 | 290.0 | 44.6 | 89.6 | 346.6 | 42.4 |

## Complete 108-Object Placement Latency Matrix (ms, Click → Rendered)

_Unity columns show native C# `first-frame-presented` (`hostPresentMs`); Web columns show click → first post-commit `WebGLRenderer.render()` completion (`clickToFirstRenderEndMs`)._

| # | Object ID | Label | Category | Gesture | Unity Exe 0× | Unity Exe 1× | Web 0× | Web 1× | Unity Path / Fallback | Unity Top Stage (Paused) |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `room:ticket` | Ticket Booth (售票亭) | room | drag | 136.9 | 123.6 | 299.2 | 294.0 | `local` | `StationEdit.StageLocalWorld` (47 ms) |
| 2 | `room:info` | Info Desk (客服中心) | room | drag | 23.5 | 24.8 | 97.9 | 97.2 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 3 | `room:store` | Store Room Zone (商铺) | room | drag | 47.7 | 51.0 | 383.6 | 361.1 | `local` | `StationEdit.StageLocalInstall` (10 ms) |
| 4 | `room:toilet` | Restroom Zone (卫生间) | room | drag | 39.3 | 44.2 | 329.9 | 314.5 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 5 | `room:office` | Office Room Zone (办公区) | room | drag | 38.7 | 43.1 | 367.4 | 351.2 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 6 | `zone:unpaid` | Unpaid Zone (非付费区) | zone | drag | 44.5 | 50.3 | 345.0 | 359.0 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 7 | `zone:paid` | Paid Zone (付费区) | zone | drag | 38.4 | 45.8 | 318.4 | 321.5 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 8 | `zone:none` | Erase Zone (无分区) | zone | drag | 38.4 | 43.0 | 256.1 | 273.2 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 9 | `block` | Block (方块) | structural | tap | 51.6 | 67.6 | 278.7 | 271.5 | `local` | `StationEdit.CellFinish` (26 ms) |
| 10 | `block/auto-walls` | Floor + Auto-Walls (自动墙) | structural | tap-hold | 49.6 | 48.1 | 596.0 | 484.0 | `local` | `StationEdit.CellFinish` (24 ms) |
| 11 | `wall` | Wall Column 4m (墙) | structural | tap | 45.8 | 50.1 | 271.2 | 265.4 | `local` | `StationEdit.CellFinish` (21 ms) |
| 12 | `half-wall` | Half Wall (半墙) | structural | tap | 45.4 | 48.3 | 178.0 | 198.9 | `local` | `StationEdit.CellFinish` (20 ms) |
| 13 | `half-corner` | Half Wall Corner (半墙角) | structural | tap | 44.4 | 48.3 | 158.3 | 154.8 | `local` | `StationEdit.CellFinish` (20 ms) |
| 14 | `tri-upper` | Upper Wedge (三角上) | structural | tap | 46.6 | 49.7 | 271.5 | 250.7 | `local` | `StationEdit.CellFinish` (22 ms) |
| 15 | `tri-lower` | Lower Wedge (三角下) | structural | tap | 45.5 | 69.6 | 157.0 | 153.2 | `local` | `StationEdit.CellFinish` (20 ms) |
| 16 | `suspended-ceiling` | Suspended Ceiling (吊顶) | structural | tap | 45.1 | 47.8 | 189.6 | 191.7 | `local` | `StationEdit.CellFinish` (20 ms) |
| 17 | `platform` | Platform Track (站台轨道) | rail | tap | 184.0 | 186.1 | 435.5 | 388.2 | `local` | `StationEdit.StageLocalWorld` (94 ms) |
| 18 | `tunnel` | Tunnel Extension (隧道) | rail | tap | 135.8 | 155.6 | 426.6 | 440.7 | `local` | `StationEdit.CommitLocalWorld` (49 ms) |
| 19 | `bridge` | Railway Bridge (轨道桥) | rail | tap | 107.0 | 110.3 | 334.6 | 323.4 | `local` | `StationEdit.CommitLocalWorld` (49 ms) |
| 20 | `pillar-slim` | Slim Pillar (细柱) | structural | tap | 17.9 | 21.8 | 72.0 | 119.3 | `local` | `StationEdit.CellFinish` (14 ms) |
| 21 | `pillar-thick` | Thick Pillar (粗柱) | structural | tap | 15.3 | 19.3 | 69.4 | 68.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 22 | `roof` | Roof Slab (屋顶板) | structural | tap | 27.2 | 31.1 | 165.7 | 136.2 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 23 | `roof-shell` | Roof Shell (无桁架屋顶) | structural | tap | 25.4 | 29.1 | 164.3 | 165.2 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 24 | `roof-truss` | Roof Truss (桁架屋顶) | structural | tap | 26.3 | 30.4 | 164.0 | 162.0 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 25 | `roof-tapered` | Roof Tapered Truss (锥形桁架) | structural | tap | 25.8 | 30.6 | 154.1 | 151.9 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 26 | `roof-canopy` | Roof Column Canopy (雨棚) | structural | tap | 27.0 | 31.4 | 138.2 | 133.6 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 27 | `gate` | Fare Gate Old (旧闸机) | equipment | tap | 28.9 | 32.3 | 100.7 | 89.4 | `local` | `StationEdit.CellFinish` (23 ms) |
| 28 | `gate-new` | Fare Gate New (新闸机) | equipment | tap | 20.6 | 24.6 | 95.6 | 99.6 | `local` | `StationEdit.CellFinish` (15 ms) |
| 29 | `fence` | Glass Fence (玻璃围栏) | equipment | tap | 17.2 | 37.3 | 88.9 | 65.9 | `local` | `StationEdit.CellFinish` (13 ms) |
| 30 | `fence-gate` | Fence Door (围栏门) | equipment | tap | 15.2 | 19.6 | 65.9 | 68.7 | `local` | `StationEdit.CellFinish` (11 ms) |
| 31 | `fence-steel-blue` | Blue Steel Fence (蓝钢围栏) | equipment | tap | 15.6 | 20.2 | 69.8 | 64.3 | `local` | `StationEdit.CellFinish` (12 ms) |
| 32 | `fence-iron` | Iron Fence (铁艺围栏) | equipment | tap | 19.0 | 23.6 | 62.8 | 70.7 | `local` | `StationEdit.CellFinish` (15 ms) |
| 33 | `escalator` | Escalator (扶梯) | equipment | tap | 66.3 | 69.4 | 302.7 | 259.9 | `local` | `StationEdit.StageLocalWorld` (29 ms) |
| 34 | `walkway` | Moving Walkway (自动步道) | equipment | tap | 43.9 | 48.6 | 78.5 | 87.4 | `local` | `StationEdit.StageLocalWorld` (17 ms) |
| 35 | `lift` | Lift / Elevator (电梯) | equipment | tap | 57.3 | 64.8 | 183.4 | 175.3 | `local` | `StationEdit.StageLocalWorld` (22 ms) |
| 36 | `stair-straight` | Straight Stairs (直跑楼梯) | equipment | tap | 49.2 | 51.7 | 224.6 | 226.8 | `local` | `StationEdit.StageLocalWorld` (26 ms) |
| 37 | `stair-block` | Stair Block (楼梯块) | equipment | tap | 46.9 | 55.5 | 89.5 | 88.6 | `local` | `StationEdit.StageLocalWorld` (23 ms) |
| 38 | `stair-left90` | Turning Stairs 90° (左转楼梯) | equipment | tap | 45.2 | 50.7 | 236.4 | 235.8 | `local` | `StationEdit.StageLocalWorld` (26 ms) |
| 39 | `exit` | Covered Exit (有棚出入口) | equipment | tap | 52.3 | 53.3 | 221.1 | 212.7 | `local` | `StationEdit.StageLocalWorld` (27 ms) |
| 40 | `exit-doorway-1` | Ground Doorway Exit (地面出入口) | equipment | tap | _refused_ | _refused_ | 335.8 | 247.6 | `refused` | — |
| 41 | `exit-virtual` | Virtual Exit (虚拟出入口) | equipment | tap | 24.7 | 30.2 | 224.0 | 248.7 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 42 | `sign-ceiling` | Overhead Sign (吊挂指示牌) | decor-ceiling | tap | 34.6 | 37.6 | 66.1 | 59.4 | `local` | `StationEdit.CellFinish` (12 ms) |
| 43 | `tv` | Single Ceiling TV (单面电视) | decor-ceiling | tap | 9.5 | 11.1 | 73.2 | 68.4 | `local` | `StationEdit.CellFinish` (5 ms) |
| 44 | `tv-double` | Double Ceiling TV (双面电视) | decor-ceiling | tap | 7.0 | 8.6 | 91.3 | 82.2 | `local` | `StationEdit.CellFinish` (3 ms) |
| 45 | `monitor-ceiling` | Ceiling Monitor (吊顶显示器) | decor-ceiling | tap | 21.9 | 27.6 | 60.3 | 64.1 | `local` | `StationEdit.CellFinish` (4 ms) |
| 46 | `clock` | Analogue Clock (指针时钟) | decor-ceiling | tap | 53.4 | 57.0 | 62.1 | 67.6 | `local` | `StationEdit.CellFinish` (49 ms) |
| 47 | `clock-digital` | Digital Clock (数字时钟) | decor-ceiling | tap | 48.7 | 49.7 | 60.9 | 64.6 | `local` | `StationEdit.CellFinish` (44 ms) |
| 48 | `cctv` | Bullet CCTV (枪机监控) | decor-ceiling | tap | 7.9 | 9.5 | 60.1 | 60.3 | `local` | `StationEdit.CellFinish` (4 ms) |
| 49 | `cctv-ptz` | PTZ CCTV (球机监控) | decor-ceiling | tap | 8.1 | 10.8 | 62.0 | 69.4 | `local` | `StationEdit.CellFinish` (4 ms) |
| 50 | `cctv-dome` | Dome CCTV (半球监控) | decor-ceiling | tap | 11.1 | 9.7 | 60.4 | 68.0 | `local` | `StationEdit.CellFinish` (7 ms) |
| 51 | `light-circular` | Circular Light (圆灯) | decor-ceiling | tap | 52.2 | 52.9 | 52.9 | 54.3 | `local` | `StationEdit.CellFinish` (9 ms) |
| 52 | `light-rectangular` | Strip Light (条灯) | decor-ceiling | tap | 51.1 | 52.3 | 56.2 | 57.0 | `local` | `StationEdit.CellFinish` (9 ms) |
| 53 | `vent` | Ceiling Vent (通风口) | decor-ceiling | tap | 5.7 | 6.7 | 60.9 | 60.1 | `local` | `StationEdit.CellFinish` (2 ms) |
| 54 | `hanger-roof` | Roof Hanger (吊顶挂架) | decor-ceiling | tap | 7.7 | 9.6 | 71.7 | 71.2 | `local` | `StationEdit.CellFinish` (4 ms) |
| 55 | `sign-wall` | Wall Sign (壁挂指示牌) | decor-wall | tap | 26.9 | 28.4 | 69.4 | 75.9 | `local` | `StationEdit.CellFinish` (5 ms) |
| 56 | `billboard-wide` | Billboard 16:9 (广告牌) | decor-wall | tap | 4.7 | 9.3 | 75.1 | 54.0 | `local` | `StationEdit.CellFinish` (1 ms) |
| 57 | `billboard-16x9-4m` | Large Billboard 4m (大型广告牌) | decor-wall | tap | 4.5 | 5.5 | 137.7 | 164.1 | `local` | `StationEdit.CellFinish` (1 ms) |
| 58 | `glass-2x2` | Wall Glass 2×2 (玻璃板) | decor-wall | tap | 5.7 | 6.6 | 75.7 | 75.6 | `local` | `StationEdit.CellFinish` (2 ms) |
| 59 | `calligraphy-wei-h` | Station Name Calligraphy (站名书法) | decor-wall | tap | 4.5 | 7.0 | 62.0 | 64.9 | `local` | `StationEdit.CellFinish` (1 ms) |
| 60 | `linemap-wall` | Wall Network Map (壁挂线网图) | decor-wall | tap | 4.3 | 5.8 | 58.9 | 63.4 | `local` | `StationEdit.CellFinish` (1 ms) |
| 61 | `monitor-wall` | Wall Monitor (壁挂显示器) | decor-wall | tap | 17.6 | 20.8 | 62.1 | 64.3 | `local` | `StationEdit.CellFinish` (5 ms) |
| 62 | `urinal` | Urinal (小便池) | decor-wall | tap | 4.2 | 5.2 | 59.2 | 61.9 | `local` | `StationEdit.CellFinish` (1 ms) |
| 63 | `mirror` | Wall Mirror 2×2 (壁挂镜) | decor-wall | tap | 7.2 | 8.5 | 59.9 | 51.8 | `local` | `StationEdit.CellFinish` (1 ms) |
| 64 | `tvm` | Ticket Machine (售票机) | decor-floor | tap | 15.6 | 21.7 | 72.4 | 80.9 | `local` | `StationEdit.CellFinish` (11 ms) |
| 65 | `vending` | Vending Machine (自动售货机) | decor-floor | tap | 16.2 | 21.7 | 103.5 | 95.6 | `local` | `StationEdit.CellFinish` (12 ms) |
| 66 | `vending-wide` | Wide Vending Machine (宽幅售货机) | decor-floor | tap | 18.6 | 23.5 | 104.9 | 97.7 | `local` | `StationEdit.CellFinish` (14 ms) |
| 67 | `atm` | ATM Machine (自动取款机) | decor-floor | tap | 15.8 | 22.0 | 74.7 | 72.7 | `local` | `StationEdit.CellFinish` (12 ms) |
| 68 | `xray-scanner` | X-Ray Baggage Scanner (安检机) | decor-floor | tap | 17.5 | 23.0 | 72.4 | 77.3 | `local` | `StationEdit.CellFinish` (12 ms) |
| 69 | `metal-detector` | Metal Detector Arch (安检门) | decor-floor | tap | 17.1 | 27.3 | 107.7 | 71.1 | `local` | `StationEdit.CellFinish` (12 ms) |
| 70 | `hanger-post` | Post Hanger (立柱挂架) | decor-floor | tap | 17.4 | 22.9 | 100.8 | 77.8 | `local` | `StationEdit.CellFinish` (13 ms) |
| 71 | `electrical-cabinet` | Equipment Cabinet (设备柜) | decor-floor | tap | 15.6 | 22.3 | 71.7 | 99.1 | `local` | `StationEdit.CellFinish` (10 ms) |
| 72 | `tactile-guide` | Tactile Guide (行进盲道) | decor-floor | tap | 9.3 | 10.5 | 65.5 | 71.3 | `local` | `StationEdit.CellFinish` (5 ms) |
| 73 | `tactile-warning` | Tactile Warning (提示盲道) | decor-floor | tap | 13.4 | 9.9 | 79.7 | 74.6 | `local` | `StationEdit.CellFinish` (8 ms) |
| 74 | `tactile-warning-strip` | Tactile Warning Strip (条状盲道) | decor-floor | tap | 8.8 | 20.0 | 74.6 | 73.7 | `local` | `StationEdit.CellFinish` (5 ms) |
| 75 | `floor-mark-boarding` | Boarding Arrows (候车箭头) | decor-floor | tap | 8.0 | 10.1 | 65.2 | 68.0 | `local` | `StationEdit.CellFinish` (4 ms) |
| 76 | `floor-mark-waiting` | Queue Lines (排队线) | decor-floor | tap | 8.6 | 9.5 | 70.3 | 74.9 | `local` | `StationEdit.CellFinish` (5 ms) |
| 77 | `floor-mark-direction` | Direction Guide (方向指引) | decor-floor | tap | 8.1 | 9.6 | 64.6 | 65.5 | `local` | `StationEdit.CellFinish` (4 ms) |
| 78 | `bench-steel-1` | Steel Bench (不锈钢座椅) | decor-floor | tap | 15.4 | 22.3 | 67.0 | 78.6 | `local` | `StationEdit.CellFinish` (11 ms) |
| 79 | `bench-wood-1` | Wooden Bench (木座椅) | decor-floor | tap | 19.1 | 21.8 | 67.7 | 73.8 | `local` | `StationEdit.CellFinish` (12 ms) |
| 80 | `shelf-dark-tall` | Tall Retail Shelf (高货架) | decor-floor | tap | 15.8 | 21.8 | 90.2 | 120.2 | `local` | `StationEdit.CellFinish` (12 ms) |
| 81 | `shelf-cooler` | Cooler Shelf (冷柜货架) | decor-floor | tap | 17.0 | 23.3 | 89.4 | 91.7 | `local` | `StationEdit.CellFinish` (13 ms) |
| 82 | `desk` | Office Desk (办公桌) | decor-floor | tap | 5.1 | 6.4 | 72.8 | 67.7 | `local` | `StationEdit.CellFinish` (1 ms) |
| 83 | `checkout` | Shop Checkout (收银台) | decor-floor | tap | 14.9 | 24.5 | 81.0 | 81.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 84 | `checkout-cafe-pastry` | Cafe Pastry Counter (烘焙柜台) | decor-floor | tap | 16.0 | 25.8 | 87.4 | 86.6 | `local` | `StationEdit.CellFinish` (11 ms) |
| 85 | `cubicle` | Toilet Cubicle (厕所隔间) | decor-floor | tap | 15.9 | 24.6 | 84.2 | 76.3 | `local` | `StationEdit.CellFinish` (12 ms) |
| 86 | `cubicle-toilet` | Standalone Toilet (独立马桶) | decor-floor | tap | 15.5 | 27.7 | 65.0 | 76.0 | `local` | `StationEdit.CellFinish` (11 ms) |
| 87 | `sink` | Restroom Sink (洗手池) | decor-floor | tap | 15.0 | 24.4 | 89.1 | 68.9 | `local` | `StationEdit.CellFinish` (11 ms) |
| 88 | `bin` | Trash Bin (垃圾桶) | decor-floor | tap | 6.0 | 7.4 | 64.5 | 65.8 | `local` | `StationEdit.CellFinish` (2 ms) |
| 89 | `extinguisher` | Fire Cabinet (灭火器箱) | decor-floor | tap | 5.4 | 7.5 | 71.3 | 84.9 | `local` | `StationEdit.CellFinish` (1 ms) |
| 90 | `curtain-wall` | Glass Curtain Wall (玻璃幕墙) | decor-floor | tap | 6.4 | 7.7 | 75.4 | 74.0 | `local` | `StationEdit.CellFinish` (2 ms) |
| 91 | `psd-end` | PSD End Door (屏蔽端门) | decor-floor | tap | 15.0 | 24.8 | 66.3 | 71.8 | `local` | `StationEdit.CellFinish` (11 ms) |
| 92 | `psd-end-cover` | PSD Screen Cover (屏蔽门盖板) | decor-floor | tap | _refused_ | _refused_ | 72.4 | 64.1 | `refused` | — |
| 93 | `rail-signal` | Rail Signal (信号机) | decor-floor | tap | 7.1 | 8.6 | 75.6 | 75.6 | `local` | `StationEdit.CellFinish` (2 ms) |
| 94 | `linemap-stand` | Standing Network Map (立式线网图) | decor-floor | tap | 5.2 | 7.8 | 72.9 | 74.1 | `local` | `StationEdit.CellFinish` (1 ms) |
| 95 | `door-steel-1` | Steel Doorway (不锈钢门) | decor-floor | tap | 22.7 | 28.6 | 62.4 | 65.1 | `local` | `StationEdit.CellFinish` (18 ms) |
| 96 | `noise-barrier` | Noise Barrier (全高声屏障) | decor-floor | tap | 16.0 | 26.7 | 78.4 | 73.2 | `local` | `StationEdit.CellFinish` (12 ms) |
| 97 | `sidewalk` | Sidewalk Tile (人行道) | decor-outdoor | tap | 20.6 | 23.4 | 102.4 | 101.4 | `local` | `StationEdit.StageLocalWorld` (8 ms) |
| 98 | `lawn` | Lawn Tile (草坪) | decor-outdoor | tap | 17.1 | 19.2 | 93.9 | 89.6 | `local` | `StationEdit.StageLocalWorld` (8 ms) |
| 99 | `lawn-striped` | Striped Lawn Tile (条纹草坪) | decor-outdoor | tap | 17.7 | 28.6 | 90.2 | 91.4 | `local` | `StationEdit.StageLocalWorld` (8 ms) |
| 100 | `tree` | Street Tree (行道树) | decor-outdoor | tap | 11.2 | 7.2 | 77.7 | 77.9 | `local` | `StationEdit.CellFinish` (5 ms) |
| 101 | `road` | Road Segment 14m (道路) | decor-outdoor | drag | 170.2 | 165.2 | 290.0 | 346.6 | `local` | `StationEdit.StageLocalWorld` (66 ms) |
| 102 | `traffic-light` | Traffic Light (红绿灯) | decor-outdoor | tap | 7.0 | 9.6 | 75.9 | 104.5 | `local` | `StationEdit.CellFinish` (3 ms) |
| 103 | `ac-unit` | Outdoor AC Unit (空调外机) | decor-outdoor | tap | 13.4 | 22.7 | 89.5 | 81.4 | `local` | `StationEdit.CellFinish` (11 ms) |
| 104 | `guidepost` | Wayfinding Post (导向柱) | decor-outdoor | tap | 5.4 | 7.6 | 65.7 | 64.8 | `local` | `StationEdit.CellFinish` (2 ms) |
| 105 | `busstop-short` | Bus Stop Shelter (公交站) | decor-outdoor | tap | 5.0 | 7.4 | 274.0 | 282.4 | `local` | `StationEdit.CellFinish` (2 ms) |
| 106 | `cctv-post` | Outdoor Post CCTV (立柱监控) | decor-outdoor | tap | 7.5 | 9.9 | 68.6 | 64.5 | `local` | `StationEdit.CellFinish` (5 ms) |
| 107 | `court-pickleball` | Pickleball Court (匹克球场) | decor-outdoor | tap | 22.3 | 28.9 | 118.7 | 122.7 | `local` | `StationEdit.CellFinish` (19 ms) |
| 108 | `court-divider` | Court Divider Net (球场分隔网) | decor-outdoor | tap | 13.2 | 22.0 | 65.8 | 65.3 | `local` | `StationEdit.CellFinish` (10 ms) |

## Complete 108-Object Movement & Pick Latency Matrix (ms, Click → Picked / Relocated / Rendered)

_Format: `Move Pick` = Unity `Host Ack / React UI Adopt` or Web `Render End / Presented`; `Move Drop` = +1 m east relocation commit (`hostPresentMs` on Unity, `clickToFirstRenderEndMs` on Web; `n/a` when non-movable); `Eye/Sel` = Eyedropper/Select pick._

| # | Object ID | Category | Unity Exe 0× Move Pick | Unity Exe 0× Move Drop | Unity Exe 0× Eye/Sel | Unity Exe 1× Move Pick | Unity Exe 1× Move Drop | Unity Exe 1× Eye/Sel | Web 0× Move Pick | Web 0× Move Drop | Web 0× Eye/Sel | Web 1× Move Pick | Web 1× Move Drop | Web 1× Eye/Sel |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `room:ticket` | room | n/a | n/a | 14.3 / 53.6 | n/a | n/a | 18.6 / 54.8 | n/a | n/a | 56.0 / 121.0 | n/a | n/a | 57.9 / 116.3 |
| 2 | `room:info` | room | n/a | n/a | 10.0 / 46.1 | n/a | n/a | 7.7 / 45.8 | n/a | n/a | 98.5 / 169.7 | n/a | n/a | 39.6 / 123.0 |
| 3 | `room:store` | room | n/a | n/a | 13.9 / 48.1 | n/a | n/a | 15.8 / 39.9 | n/a | n/a | 72.0 / 149.8 | n/a | n/a | 67.6 / 148.9 |
| 4 | `room:toilet` | room | n/a | n/a | 13.5 / 48.0 | n/a | n/a | 15.6 / 41.5 | n/a | n/a | 67.1 / 140.4 | n/a | n/a | 66.3 / 144.5 |
| 5 | `room:office` | room | n/a | n/a | 4.9 / 43.8 | n/a | n/a | 14.7 / 48.6 | n/a | n/a | 76.1 / 153.7 | n/a | n/a | 61.4 / 140.4 |
| 6 | `zone:unpaid` | zone | n/a | n/a | 11.1 / 45.2 | n/a | n/a | 8.9 / 47.6 | n/a | n/a | 143.8 / 204.9 | n/a | n/a | 143.7 / 202.8 |
| 7 | `zone:paid` | zone | n/a | n/a | 12.4 / 46.5 | n/a | n/a | 6.7 / 47.2 | n/a | n/a | 63.2 / 134.2 | n/a | n/a | 64.1 / 141.5 |
| 8 | `zone:none` | zone | n/a | n/a | 10.6 / 47.1 | n/a | n/a | 16.6 / 40.5 | n/a | n/a | 64.1 / 138.7 | n/a | n/a | 62.0 / 135.6 |
| 9 | `block` | structural | n/a | n/a | 15.8 / 50.1 | n/a | n/a | 11.8 / 46.5 | n/a | n/a | 64.8 / 150.9 | n/a | n/a | 64.0 / 154.5 |
| 10 | `block/auto-walls` | structural | n/a | n/a | 11.7 / 36.0 | n/a | n/a | 7.9 / 45.7 | n/a | n/a | 57.7 / 126.1 | n/a | n/a | 55.3 / 122.4 |
| 11 | `wall` | structural | n/a | n/a | 4.1 / 44.8 | n/a | n/a | 12.1 / 46.9 | n/a | n/a | 62.5 / 146.4 | n/a | n/a | 61.9 / 152.6 |
| 12 | `half-wall` | structural | n/a | n/a | 11.6 / 36.4 | n/a | n/a | 9.3 / 49.0 | n/a | n/a | 64.8 / 149.7 | n/a | n/a | 61.0 / 146.8 |
| 13 | `half-corner` | structural | n/a | n/a | 14.5 / 37.8 | n/a | n/a | 15.8 / 49.4 | n/a | n/a | 66.5 / 150.6 | n/a | n/a | 63.5 / 151.8 |
| 14 | `tri-upper` | structural | n/a | n/a | 7.9 / 46.6 | n/a | n/a | 8.6 / 44.8 | n/a | n/a | 65.6 / 152.9 | n/a | n/a | 61.7 / 161.7 |
| 15 | `tri-lower` | structural | n/a | n/a | 12.9 / 45.9 | n/a | n/a | 14.7 / 47.4 | n/a | n/a | 66.6 / 162.3 | n/a | n/a | 79.0 / 172.8 |
| 16 | `suspended-ceiling` | structural | n/a | n/a | 11.2 / 47.5 | n/a | n/a | 10.9 / 44.4 | n/a | n/a | 66.4 / 138.5 | n/a | n/a | 59.1 / 131.8 |
| 17 | `platform` | rail | n/a | n/a | 10.4 / 46.5 | n/a | n/a | 9.6 / 52.3 | n/a | n/a | 50.6 / 111.8 | n/a | n/a | 49.1 / 136.2 |
| 18 | `tunnel` | rail | n/a | n/a | 9.3 / 54.1 | n/a | n/a | 19.4 / 47.9 | n/a | n/a | 58.5 / 173.5 | n/a | n/a | 61.5 / 159.3 |
| 19 | `bridge` | rail | n/a | n/a | 9.6 / 44.5 | n/a | n/a | 12.6 / 47.3 | n/a | n/a | 43.0 / 120.8 | n/a | n/a | 48.1 / 119.6 |
| 20 | `pillar-slim` | structural | 13.4 / 59.5 | 30.1 | 9.8 / 49.2 | 14.9 / 51.9 | 35.8 | 10.1 / 48.2 | 91.8 / 157.9 | 86.8 | 41.7 / 123.8 | 88.4 / 162.3 | 89.5 | 38.9 / 118.6 |
| 21 | `pillar-thick` | structural | 10.7 / 48.1 | 31.2 | 9.0 / 46.6 | 12.0 / 48.5 | 34.8 | 17.7 / 47.0 | 85.6 / 160.1 | 76.3 | 38.4 / 118.8 | 83.9 / 172.1 | 74.9 | 39.3 / 121.5 |
| 22 | `roof` | structural | n/a | n/a | 11.9 / 46.2 | n/a | n/a | 8.1 / 57.0 | n/a | n/a | 56.3 / 144.2 | n/a | n/a | 62.5 / 149.7 |
| 23 | `roof-shell` | structural | n/a | n/a | 23.6 / 52.1 | n/a | n/a | 46.9 / 80.4 | n/a | n/a | 54.9 / 131.0 | n/a | n/a | 51.7 / 134.6 |
| 24 | `roof-truss` | structural | n/a | n/a | 22.3 / 51.0 | n/a | n/a | 24.4 / 46.7 | n/a | n/a | 60.0 / 132.2 | n/a | n/a | 73.4 / 142.8 |
| 25 | `roof-tapered` | structural | n/a | n/a | 7.4 / 48.9 | n/a | n/a | 8.9 / 49.2 | n/a | n/a | 53.1 / 133.5 | n/a | n/a | 58.3 / 160.7 |
| 26 | `roof-canopy` | structural | n/a | n/a | 17.9 / 57.6 | n/a | n/a | 19.3 / 57.5 | n/a | n/a | 68.2 / 167.9 | n/a | n/a | 56.1 / 125.5 |
| 27 | `gate` | equipment | 13.5 / 50.5 | 34.0 | 10.1 / 116.3 | 12.5 / 66.4 | 49.6 | 9.5 / 48.1 | 105.1 / 195.3 | 98.9 | 52.4 / 140.8 | 244.3 / 314.1 | 95.4 | 53.5 / 140.8 |
| 28 | `gate-new` | equipment | 12.2 / 47.4 | 33.2 | 8.6 / 43.6 | 14.9 / 49.1 | 37.1 | 9.8 / 48.6 | 102.7 / 175.6 | 101.2 | 71.1 / 157.9 | 102.5 / 169.9 | 104.4 | 54.6 / 109.7 |
| 29 | `fence` | equipment | 11.5 / 48.0 | 27.5 | 8.6 / 46.8 | 10.0 / 47.2 | 31.9 | 7.5 / 48.2 | 84.9 / 185.1 | 77.8 | 42.5 / 125.3 | 77.3 / 167.5 | 82.7 | 38.0 / 120.3 |
| 30 | `fence-gate` | equipment | 20.3 / 71.7 | 27.8 | 9.3 / 49.7 | 12.1 / 47.3 | 31.5 | 18.2 / 47.9 | 108.2 / 201.6 | 75.8 | 38.9 / 95.6 | 91.7 / 179.7 | 76.8 | 42.2 / 126.4 |
| 31 | `fence-steel-blue` | equipment | 15.4 / 50.0 | 28.2 | 10.2 / 48.7 | 15.2 / 61.8 | 31.3 | 12.2 / 47.8 | 79.8 / 175.2 | 72.8 | 174.1 / 239.3 | 90.9 / 200.4 | 70.9 | 40.2 / 125.7 |
| 32 | `fence-iron` | equipment | 10.1 / 46.5 | 28.3 | 8.5 / 48.3 | 13.2 / 50.0 | 31.1 | 10.8 / 47.7 | 77.1 / 166.5 | 74.3 | 38.6 / 119.8 | 89.7 / 190.4 | 106.2 | 57.1 / 176.3 |
| 33 | `escalator` | equipment | 14.4 / 55.5 | 72.7 | 11.1 / 48.2 | 16.4 / 64.4 | 74.8 | 13.5 / 49.2 | 169.5 / 250.8 | 326.2 | 50.5 / 150.1 | 103.5 / 181.4 | 271.9 | 53.0 / 131.1 |
| 34 | `walkway` | equipment | 13.4 / 49.7 | 52.1 | 9.2 / 48.6 | 12.2 / 49.9 | 54.5 | 13.2 / 48.4 | 124.2 / 205.5 | 139.7 | 50.6 / 140.0 | 140.5 / 222.8 | 166.5 | 50.0 / 135.2 |
| 35 | `lift` | equipment | n/a | n/a | 10.7 / 59.0 | n/a | n/a | 8.2 / 47.2 | n/a | n/a | 55.4 / 160.8 | n/a | n/a | 46.7 / 127.5 |
| 36 | `stair-straight` | equipment | 16.2 / 55.4 | 55.9 | 8.1 / 47.1 | 23.1 / 62.7 | 59.0 | 9.6 / 61.9 | 94.4 / 190.5 | 237.3 | 55.2 / 133.6 | 131.8 / 198.9 | 241.6 | 49.8 / 143.2 |
| 37 | `stair-block` | equipment | 15.7 / 65.1 | 50.8 | 7.3 / 46.5 | 14.6 / 50.5 | 55.2 | 10.1 / 48.2 | 87.0 / 174.4 | 95.5 | 44.0 / 104.6 | 85.3 / 153.3 | 94.4 | 38.7 / 119.3 |
| 38 | `stair-left90` | equipment | 13.0 / 50.7 | 54.8 | 9.5 / 47.7 | 14.9 / 64.9 | 61.4 | 8.7 / 52.7 | 98.3 / 189.1 | 237.9 | 40.7 / 127.8 | 101.7 / 188.6 | 231.8 | 43.5 / 148.0 |
| 39 | `exit` | equipment | 13.4 / 64.2 | 52.9 | 9.8 / 64.6 | 13.6 / 51.0 | 61.9 | 10.9 / 65.7 | 88.6 / 160.7 | 223.8 | 41.3 / 129.3 | 87.3 / 160.6 | 209.3 | 42.6 / 121.2 |
| 40 | `exit-doorway-1` | equipment | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 141.9 / 252.9 | 327.0 | 44.2 / 133.3 | 106.5 / 192.0 | 282.7 | 45.4 / 137.8 |
| 41 | `exit-virtual` | equipment | 12.5 / 48.7 | 32.9 | 9.8 / 57.4 | 13.5 / 50.6 | 36.1 | 13.4 / 47.2 | 86.8 / 152.0 | 287.5 | 42.6 / 121.1 | 87.2 / 176.6 | 245.3 | 40.1 / 117.0 |
| 42 | `sign-ceiling` | decor-ceiling | n/a | n/a | 22.5 / 57.6 | n/a | n/a | 20.8 / 56.6 | 104.8 / 198.3 | 72.6 | 38.1 / 116.5 | 101.6 / 197.0 | 72.6 | 37.8 / 120.9 |
| 43 | `tv` | decor-ceiling | 12.7 / 53.0 | 13.9 | 9.5 / 56.2 | 15.7 / 65.9 | 15.6 | 9.5 / 48.9 | 194.8 / 324.4 | 78.6 | 41.5 / 121.1 | 146.6 / 233.8 | 73.4 | 40.1 / 126.0 |
| 44 | `tv-double` | decor-ceiling | 9.6 / 46.3 | 14.4 | 17.6 / 45.7 | 12.2 / 48.6 | 16.5 | 10.5 / 47.7 | 113.8 / 202.6 | 74.9 | 39.3 / 120.6 | 111.1 / 191.2 | 75.7 | 39.4 / 119.2 |
| 45 | `monitor-ceiling` | decor-ceiling | 15.4 / 51.4 | 21.0 | 10.1 / 60.3 | 9.2 / 47.2 | 24.1 | 14.2 / 51.4 | 103.1 / 180.8 | 75.1 | 38.3 / 118.9 | 93.9 / 186.3 | 70.8 | 38.9 / 126.8 |
| 46 | `clock` | decor-ceiling | 9.3 / 46.1 | 56.8 | 10.5 / 51.8 | 12.8 / 48.2 | 58.2 | 10.7 / 49.3 | 99.6 / 163.9 | 66.0 | 39.1 / 120.6 | 120.0 / 196.3 | 82.9 | 40.0 / 141.4 |
| 47 | `clock-digital` | decor-ceiling | 13.0 / 49.1 | 57.3 | 9.6 / 55.2 | 13.8 / 51.2 | 57.7 | 9.4 / 46.5 | 128.2 / 209.2 | 70.0 | 38.3 / 117.6 | 127.2 / 191.9 | 68.6 | 40.5 / 134.7 |
| 48 | `cctv` | decor-ceiling | 15.2 / 50.9 | 15.1 | 13.3 / 51.3 | 15.0 / 50.6 | 17.9 | 8.2 / 51.5 | 90.2 / 174.3 | 69.1 | 38.7 / 116.6 | 91.1 / 175.4 | 67.2 | 44.2 / 159.7 |
| 49 | `cctv-ptz` | decor-ceiling | 12.5 / 50.6 | 14.7 | 7.7 / 49.2 | 14.3 / 49.7 | 17.4 | 7.9 / 50.6 | 92.9 / 174.9 | 72.7 | 39.1 / 116.4 | 100.5 / 170.6 | 71.1 | 39.2 / 141.8 |
| 50 | `cctv-dome` | decor-ceiling | 13.0 / 48.9 | 15.5 | 7.1 / 46.6 | 12.2 / 47.8 | 16.6 | 10.8 / 48.7 | 96.7 / 189.6 | 67.2 | 40.6 / 118.5 | 94.9 / 190.7 | 67.5 | 43.2 / 148.5 |
| 51 | `light-circular` | decor-ceiling | 13.2 / 49.0 | 59.6 | 8.7 / 48.8 | 15.6 / 50.4 | 60.5 | 14.1 / 53.7 | 99.1 / 191.2 | 60.1 | 38.4 / 115.6 | 88.5 / 174.1 | 59.7 | 40.2 / 124.2 |
| 52 | `light-rectangular` | decor-ceiling | 9.6 / 47.0 | 59.6 | 15.7 / 55.2 | 13.6 / 49.7 | 76.5 | 7.4 / 45.1 | 86.3 / 173.2 | 59.8 | 38.4 / 118.4 | 101.5 / 186.7 | 65.8 | 41.3 / 134.8 |
| 53 | `vent` | decor-ceiling | 15.0 / 54.0 | 11.8 | 9.0 / 48.4 | 12.0 / 48.6 | 13.7 | 16.6 / 55.0 | 213.9 / 309.8 | 64.0 | 40.3 / 118.9 | 89.2 / 158.6 | 65.4 | 39.6 / 120.7 |
| 54 | `hanger-roof` | decor-ceiling | 18.7 / 66.5 | 22.6 | 14.3 / 50.2 | 17.1 / 66.4 | 23.6 | 9.3 / 48.0 | 100.5 / 180.3 | 73.3 | 67.9 / 146.0 | 104.9 / 173.8 | 91.2 | 69.2 / 160.8 |
| 55 | `sign-wall` | decor-wall | 15.0 / 66.3 | 34.3 | 16.2 / 92.1 | 9.7 / 56.5 | 35.8 | 10.5 / 95.8 | 113.4 / 228.5 | 118.2 | 36.3 / 117.0 | 84.2 / 143.1 | 64.4 | 52.9 / 122.6 |
| 56 | `billboard-wide` | decor-wall | 10.0 / 47.7 | 11.8 | 7.3 / 45.3 | 16.0 / 54.4 | 12.1 | 7.9 / 47.8 | 85.6 / 160.5 | 85.0 | 42.8 / 100.3 | 79.3 / 144.6 | 93.5 | 50.3 / 149.4 |
| 57 | `billboard-16x9-4m` | decor-wall | 11.5 / 47.2 | 10.8 | 7.1 / 46.3 | 11.8 / 51.6 | 12.7 | 19.3 / 54.7 | 207.2 / 266.7 | 98.7 | 34.3 / 100.6 | 193.7 / 254.5 | 94.4 | 30.8 / 91.0 |
| 58 | `glass-2x2` | decor-wall | 14.3 / 50.4 | 17.3 | 15.6 / 56.0 | 14.5 / 62.2 | 18.5 | 7.5 / 50.0 | 75.0 / 141.5 | 92.3 | 32.9 / 112.4 | 93.6 / 183.3 | 81.3 | 30.3 / 96.8 |
| 59 | `calligraphy-wei-h` | decor-wall | 12.4 / 66.2 | 10.6 | 8.8 / 65.0 | 14.4 / 67.9 | 30.2 | 9.0 / 54.0 | 100.5 / 175.8 | 66.9 | 34.5 / 128.2 | 109.1 / 183.0 | 63.3 | 30.8 / 95.0 |
| 60 | `linemap-wall` | decor-wall | 9.8 / 48.1 | 11.1 | 17.3 / 55.7 | 10.8 / 48.9 | 12.3 | 8.1 / 49.3 | 86.3 / 148.3 | 66.0 | 53.0 / 124.7 | 103.6 / 175.6 | 66.1 | 30.8 / 108.5 |
| 61 | `monitor-wall` | decor-wall | 13.1 / 50.7 | 25.3 | 7.4 / 55.3 | 20.2 / 65.4 | 29.0 | 10.5 / 63.5 | 97.1 / 177.9 | _refused_ | 59.0 / 138.5 | 95.3 / 172.4 | _refused_ | 96.7 / 214.5 |
| 62 | `urinal` | decor-wall | 12.5 / 50.1 | 11.0 | 9.2 / 47.9 | 9.8 / 46.4 | 12.0 | 9.3 / 49.3 | 99.7 / 168.6 | 61.2 | 38.1 / 110.5 | 94.0 / 162.5 | 66.9 | 31.1 / 96.9 |
| 63 | `mirror` | decor-wall | 9.8 / 46.0 | 11.4 | 7.8 / 57.3 | 8.9 / 45.4 | 12.4 | 8.6 / 47.8 | 84.8 / 151.0 | 58.9 | 30.3 / 89.8 | 85.4 / 138.8 | 56.0 | 53.7 / 101.3 |
| 64 | `tvm` | decor-floor | 13.4 / 48.7 | 27.2 | 7.5 / 59.2 | 12.6 / 48.1 | 36.4 | 11.7 / 52.7 | 82.2 / 167.4 | 84.2 | 42.6 / 128.1 | 80.2 / 175.5 | 92.4 | 40.0 / 129.8 |
| 65 | `vending` | decor-floor | 9.8 / 62.9 | 28.9 | 7.7 / 46.9 | 10.5 / 63.9 | 34.5 | 9.0 / 75.1 | 113.6 / 215.9 | 111.3 | 38.9 / 125.1 | 105.9 / 207.3 | 119.9 | 67.0 / 155.2 |
| 66 | `vending-wide` | decor-floor | 12.5 / 50.2 | 32.2 | 9.2 / 49.6 | 14.9 / 65.7 | 37.7 | 10.4 / 51.3 | 107.8 / 199.5 | 118.0 | 111.3 / 266.9 | 108.5 / 203.6 | 143.7 | 77.3 / 166.3 |
| 67 | `atm` | decor-floor | 9.6 / 46.5 | 28.3 | 7.7 / 48.5 | 9.7 / 49.1 | 35.0 | 9.0 / 60.3 | 94.0 / 180.0 | 82.4 | 39.1 / 121.2 | 82.7 / 156.6 | 102.2 | 45.0 / 144.8 |
| 68 | `xray-scanner` | decor-floor | 12.2 / 50.5 | 29.7 | 13.5 / 44.7 | 13.0 / 51.7 | 37.1 | 9.9 / 43.7 | 83.3 / 169.0 | 114.5 | 50.6 / 144.7 | 103.2 / 178.5 | 80.5 | 38.6 / 125.7 |
| 69 | `metal-detector` | decor-floor | 12.1 / 47.6 | 28.8 | 9.4 / 46.3 | 11.8 / 48.2 | 143.7 | 6.7 / 53.2 | 82.5 / 144.6 | 74.5 | 39.5 / 130.0 | 82.1 / 168.6 | 77.2 | 41.6 / 132.4 |
| 70 | `hanger-post` | decor-floor | 9.6 / 48.2 | 30.8 | 8.1 / 46.5 | 15.1 / 52.4 | 34.6 | 9.7 / 48.4 | 87.3 / 158.6 | 77.4 | 37.5 / 121.5 | 88.4 / 185.6 | 81.1 | 39.2 / 124.0 |
| 71 | `electrical-cabinet` | decor-floor | 9.2 / 48.0 | 28.8 | 17.3 / 56.7 | 17.5 / 56.8 | 34.2 | 9.0 / 49.8 | 80.5 / 170.6 | 80.8 | 38.4 / 120.3 | 85.0 / 149.7 | 76.2 | 39.6 / 138.7 |
| 72 | `tactile-guide` | decor-floor | 14.3 / 51.1 | 14.6 | 8.3 / 60.1 | 11.3 / 48.8 | 17.2 | 8.0 / 63.9 | 78.5 / 162.1 | 74.8 | 38.3 / 124.2 | 78.0 / 170.1 | 74.3 | 40.4 / 137.5 |
| 73 | `tactile-warning` | decor-floor | 10.5 / 49.3 | 15.4 | 9.9 / 48.0 | 10.7 / 47.9 | 17.1 | 9.4 / 47.7 | 93.6 / 185.6 | 80.1 | 42.8 / 126.7 | 88.8 / 185.1 | 81.9 | 42.7 / 133.0 |
| 74 | `tactile-warning-strip` | decor-floor | 14.6 / 50.6 | 15.5 | 7.7 / 101.9 | 85.4 / 109.7 | 16.5 | 8.6 / 48.4 | 115.7 / 196.7 | 84.3 | 50.4 / 132.8 | 91.1 / 155.2 | 79.9 | 50.8 / 145.6 |
| 75 | `floor-mark-boarding` | decor-floor | 14.6 / 51.4 | 14.8 | 6.8 / 49.1 | 12.7 / 50.7 | 16.2 | 7.6 / 75.4 | 80.9 / 174.6 | 70.0 | 39.3 / 124.0 | 79.5 / 169.0 | 73.7 | 41.3 / 130.4 |
| 76 | `floor-mark-waiting` | decor-floor | 12.6 / 50.2 | 14.3 | 18.3 / 48.2 | 8.9 / 45.5 | 15.9 | 16.3 / 57.6 | 88.5 / 173.0 | 70.1 | 40.4 / 123.5 | 80.8 / 164.2 | 82.0 | 39.1 / 104.2 |
| 77 | `floor-mark-direction` | decor-floor | 12.4 / 53.1 | 15.0 | 9.7 / 46.6 | 10.7 / 48.1 | 16.3 | 10.6 / 47.1 | 77.8 / 164.4 | 73.4 | 38.5 / 124.3 | 76.6 / 166.4 | 91.4 | 39.4 / 126.8 |
| 78 | `bench-steel-1` | decor-floor | 11.4 / 49.5 | 28.5 | 8.0 / 49.2 | 12.1 / 63.3 | 34.3 | 9.3 / 55.9 | 81.6 / 168.6 | 73.4 | 37.9 / 125.7 | 86.8 / 158.0 | 79.4 | 38.7 / 124.9 |
| 79 | `bench-wood-1` | decor-floor | 11.9 / 63.0 | 29.0 | 8.1 / 61.1 | 14.1 / 66.4 | 36.6 | 8.2 / 47.1 | 88.9 / 169.3 | 83.6 | 38.0 / 121.1 | 87.6 / 161.2 | 78.9 | 39.8 / 126.9 |
| 80 | `shelf-dark-tall` | decor-floor | 9.7 / 60.4 | 33.0 | 16.9 / 59.1 | 12.6 / 51.1 | 36.1 | 8.4 / 65.9 | 106.5 / 197.3 | 115.9 | 71.3 / 156.4 | 103.5 / 191.9 | 122.9 | 63.8 / 157.1 |
| 81 | `shelf-cooler` | decor-floor | 14.3 / 49.7 | 29.5 | 10.5 / 51.2 | 12.0 / 62.1 | 37.9 | 10.0 / 46.8 | 99.8 / 179.7 | 111.6 | 55.0 / 191.4 | 103.6 / 193.4 | 114.4 | 58.9 / 146.7 |
| 82 | `desk` | decor-floor | 14.1 / 51.1 | 17.7 | 7.6 / 48.7 | 11.5 / 61.2 | 34.5 | 16.3 / 58.6 | 85.6 / 170.2 | 75.1 | 40.8 / 126.8 | 79.6 / 169.8 | 77.0 | 40.2 / 155.2 |
| 83 | `checkout` | decor-floor | 13.7 / 47.1 | 29.0 | 9.5 / 50.1 | 11.8 / 45.9 | 36.6 | 10.4 / 53.2 | 90.3 / 168.3 | 99.3 | 49.8 / 132.3 | 88.9 / 154.3 | 98.7 | 53.3 / 138.8 |
| 84 | `checkout-cafe-pastry` | decor-floor | 9.2 / 47.2 | 28.4 | 8.5 / 50.0 | 13.4 / 54.1 | 66.0 | 9.1 / 50.6 | 96.9 / 180.0 | 107.4 | 55.9 / 148.4 | 97.3 / 191.4 | 224.0 | 56.8 / 146.1 |
| 85 | `cubicle` | decor-floor | 13.5 / 65.4 | 28.2 | 8.9 / 49.0 | 12.4 / 62.3 | 67.9 | 6.8 / 48.2 | 83.5 / 171.5 | 80.7 | 40.0 / 122.5 | 85.8 / 172.4 | 83.3 | 43.0 / 130.3 |
| 86 | `cubicle-toilet` | decor-floor | 15.6 / 52.2 | 26.8 | 8.6 / 53.2 | 9.8 / 47.6 | 36.7 | 9.5 / 45.7 | 82.7 / 169.2 | 78.5 | 130.8 / 204.5 | 86.6 / 170.6 | 78.7 | 39.6 / 128.1 |
| 87 | `sink` | decor-floor | 11.7 / 50.0 | 27.7 | 9.3 / 49.4 | 13.4 / 49.0 | 37.1 | 11.6 / 53.8 | 77.6 / 161.7 | 80.9 | 38.2 / 121.4 | 78.9 / 143.8 | 77.9 | 40.4 / 133.7 |
| 88 | `bin` | decor-floor | 11.1 / 46.2 | 16.6 | 8.0 / 47.3 | 13.5 / 51.9 | 19.0 | 7.4 / 57.4 | 77.8 / 178.0 | 76.4 | 41.6 / 127.6 | 85.0 / 128.1 | 76.1 | 45.0 / 131.2 |
| 89 | `extinguisher` | decor-floor | 12.4 / 78.9 | 12.7 | 11.6 / 53.3 | 13.8 / 69.0 | 14.7 | 8.1 / 44.7 | 80.2 / 165.4 | 76.9 | 39.2 / 121.3 | 82.0 / 174.9 | 77.8 | 39.6 / 129.5 |
| 90 | `curtain-wall` | decor-floor | 13.5 / 52.2 | 17.5 | 7.9 / 48.3 | 12.9 / 49.8 | 19.6 | 10.1 / 53.6 | 86.1 / 167.0 | 83.8 | 38.4 / 124.2 | 85.7 / 182.7 | 84.8 | 40.5 / 145.6 |
| 91 | `psd-end` | decor-floor | 15.0 / 68.8 | 37.7 | 10.0 / 59.9 | 13.5 / 75.2 | 37.0 | 15.5 / 45.9 | 86.2 / 169.4 | 75.8 | 37.4 / 125.9 | 83.3 / 169.6 | 75.4 | 39.0 / 131.1 |
| 92 | `psd-end-cover` | decor-floor | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 123.5 / 186.7 | — | 40.3 / 112.6 | 82.1 / 165.5 | — | 39.7 / 121.4 |
| 93 | `rail-signal` | decor-floor | 12.8 / 78.7 | 16.4 | 7.7 / 46.2 | 11.9 / 69.8 | 15.6 | 7.8 / 76.7 | 87.5 / 151.1 | 117.3 | 38.5 / 120.8 | 86.1 / 128.3 | 88.8 | 39.9 / 124.1 |
| 94 | `linemap-stand` | decor-floor | 13.7 / 92.3 | 12.2 | 9.7 / 50.4 | 14.0 / 84.5 | 14.4 | 18.8 / 58.9 | 79.7 / 171.3 | 83.6 | 40.0 / 121.9 | 80.3 / 170.8 | 80.8 | 39.2 / 126.6 |
| 95 | `door-steel-1` | decor-floor | 13.3 / 67.4 | 31.4 | 9.0 / 65.0 | 13.9 / 67.2 | 39.6 | 22.9 / 45.7 | 77.2 / 164.5 | 69.3 | 40.4 / 131.4 | 77.2 / 147.3 | 70.6 | 39.3 / 134.1 |
| 96 | `noise-barrier` | decor-floor | 11.4 / 64.7 | 28.9 | 17.5 / 57.9 | 13.5 / 69.6 | 37.3 | 10.9 / 49.3 | 86.8 / 128.9 | 85.2 | 44.0 / 133.0 | 84.9 / 158.7 | 82.8 | 41.6 / 128.8 |
| 97 | `sidewalk` | decor-outdoor | n/a | n/a | 8.3 / 52.6 | n/a | n/a | 7.6 / 47.4 | n/a | n/a | 44.9 / 133.0 | n/a | n/a | 43.8 / 126.9 |
| 98 | `lawn` | decor-outdoor | n/a | n/a | 9.3 / 52.5 | n/a | n/a | 11.4 / 54.5 | n/a | n/a | 48.8 / 137.6 | n/a | n/a | 45.2 / 133.4 |
| 99 | `lawn-striped` | decor-outdoor | n/a | n/a | 9.0 / 47.5 | n/a | n/a | 8.2 / 47.7 | n/a | n/a | 47.5 / 138.0 | n/a | n/a | 46.6 / 134.3 |
| 100 | `tree` | decor-outdoor | 11.1 / 47.2 | 12.5 | 10.1 / 61.1 | 15.4 / 50.5 | 15.2 | 12.9 / 53.5 | 99.6 / 217.3 | 82.2 | 66.8 / 154.6 | 99.2 / 164.3 | 213.6 | 46.5 / 147.7 |
| 101 | `road` | decor-outdoor | n/a | n/a | 8.4 / 49.5 | n/a | n/a | 7.8 / 59.2 | n/a | n/a | 41.9 / 122.5 | n/a | n/a | 49.1 / 134.9 |
| 102 | `traffic-light` | decor-outdoor | 11.5 / 49.1 | 12.2 | 8.3 / 50.1 | 14.4 / 53.3 | 15.1 | 14.3 / 54.6 | 91.1 / 159.0 | 72.1 | 39.4 / 114.5 | 92.0 / 173.9 | 74.0 | 42.2 / 117.5 |
| 103 | `ac-unit` | decor-outdoor | 14.0 / 53.1 | 25.4 | 8.9 / 50.2 | 11.2 / 45.8 | 37.8 | 7.9 / 49.7 | 109.7 / 199.3 | 82.0 | 47.0 / 145.4 | 111.7 / 211.4 | 78.9 | 39.6 / 119.3 |
| 104 | `guidepost` | decor-outdoor | 11.8 / 51.0 | 11.3 | 8.3 / 47.6 | 10.4 / 49.1 | 16.5 | 7.7 / 47.0 | 93.4 / 172.4 | 128.7 | 45.7 / 123.4 | 89.1 / 163.0 | 126.8 | 42.4 / 126.2 |
| 105 | `busstop-short` | decor-outdoor | 10.2 / 77.0 | 11.7 | 7.5 / 49.7 | 14.4 / 53.2 | 13.8 | 8.1 / 45.3 | 84.5 / 166.3 | 90.7 | 44.6 / 124.0 | 86.8 / 166.2 | 88.9 | 39.2 / 116.2 |
| 106 | `cctv-post` | decor-outdoor | 10.5 / 46.5 | 14.6 | 8.4 / 47.7 | 15.0 / 47.9 | 17.6 | 9.6 / 90.1 | 87.5 / 171.1 | 77.0 | 41.3 / 118.6 | 197.9 / 268.3 | 78.1 | 52.2 / 131.6 |
| 107 | `court-pickleball` | decor-outdoor | 12.4 / 64.2 | 28.0 | 7.8 / 62.1 | 13.3 / 65.0 | 38.7 | 7.3 / 49.4 | 142.6 / 221.6 | 72.3 | 39.9 / 117.8 | 135.7 / 197.3 | 68.5 | 40.0 / 122.4 |
| 108 | `court-divider` | decor-outdoor | 11.1 / 45.7 | 25.6 | 7.1 / 57.8 | 12.7 / 53.2 | 35.8 | 8.8 / 57.7 | 88.4 / 170.0 | 74.8 | 39.6 / 117.5 | 85.2 / 169.6 | 94.4 | 39.5 / 117.3 |


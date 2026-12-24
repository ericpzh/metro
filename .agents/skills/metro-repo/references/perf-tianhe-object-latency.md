# Tianhe Park Object Placement, Movement & Pick Latency Matrix

Real-click end-to-end **placement**, **movement** (Move pickup + +1 m Move commit/relocation), and **pick** latency measured on **Tianhe Park (`tianhe`, 149,635–151,852 cells, 76,435–76,438 modules, 3 lines, 4 booths)** across every placeable object family (including all 5 rooms, 3 fare zones, 8 structural/cut modes, rail/tunnel/bridge, security screening, reflective wall mirror, vending/ATM, lawns, and all equipment & decor variants — **108 canonical cases**) under both **Paused (`0×`)** and **Live Peak Rush (`1×`, Mon 08:00 AM)** simulation speeds.

> All runs execute serially on hardware GPU (`NVIDIA GeForce RTX 4080 SUPER`, `Intel Core i7-14700KF`, `64 GB RAM`, `1600×900`, `high` detail/quality, `native` FSR, `1.0` render scale, default `4×` MSAA desktop) using real pointer events (`CDP Input.dispatchMouseEvent`) and undo cleanup between every object so each measurement hits untouched Tianhe Park. Raw captures live in `.preview/perf/tianhe-object-latency/raw/` alongside `summary.json` and `matrix.csv`. **Unity WebGL is deprecated from performance analysis.**

## Test Environment & Baseline

| Build | Speed | Commit | Runtime / Scripting / GPU | Canvas | Baseline FPS | Frame ms | OK / 108 | Local / Fallback | Unsupported / OOM |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| **Unity Desktop (.exe)** | Paused (0×) | `b9059770` | Unity 6000.6.12f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 167.4 | 5.97 | 106 / 108 | 106 / 0 | 0 / 0 |
| **Unity Desktop (.exe)** | Live (1×) | `b9059770` | Unity 6000.6.12f1 / Mono / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 165.1 | 6.06 | 106 / 108 | 106 / 0 | 0 / 0 |
| **Web (Three.js)** | Paused (0×) | `b9059770` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 21.1 | 47.43 | 108 / 108 | 93 / 15 | 0 / 0 |
| **Web (Three.js)** | Live (1×) | `b9059770` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 19.5 | 51.15 | 108 / 108 | 93 / 15 | 0 / 0 |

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
| **Unity Desktop (.exe)** | Paused (0×) | 21.9 | 33.2 | 55.8 | 70.4 | 189.2 | PASS (106/106) | 21.9 | — | 12.0 | 28.7 / 53.8 / 74.3 | 7.7 |
| **Unity Desktop (.exe)** | Live (1×) | 27.9 | 37.0 | 58.7 | 93.7 | 187.1 | PASS (106/106) | 27.9 | — | 10.8 | 34.2 / 60.1 / 73.4 | 9.1 |
| **Web (Three.js)** | Paused (0×) | 99.6 | 186.4 | 447.8 | 518.3 | 1445.0 | MISS | 95.6 | 473.9 | 81.5 | 98.3 / 207.0 / 919.6 | 36.1 |
| **Web (Three.js)** | Live (1×) | 101.6 | 189.5 | 460.6 | 508.3 | 1397.7 | MISS | 100.0 | 471.6 | 82.5 | 102.5 / 206.1 / 1110.0 | 37.7 |

## Key Findings & Bottleneck Diagnosis

1. **Unity Desktop (`.exe`) local delta coverage & tail**: **106/106** supported objects stay on the local retained-view path (**0** full fallbacks) with P50 **21.9 ms** (0×) / **27.9 ms** (1×), P90 **55.8 ms** / **58.7 ms**, and Max **189.2 ms** / **187.1 ms**.
2. **Move & pick latency (Unity Desktop)**: Real-click host `ack` is **7.7 ms** (0×) / **9.1 ms** (1×) median for Eyedropper/Select and **12.0 ms** / **10.8 ms** for Move pickup (React UI adoption: **46.4–47.0 ms**). Actual **+1 m Move commit/drop** across **77** movable objects (**77** local / **0** fallback) achieves P50 **28.7 ms** (0×) / **34.2 ms** (1×), P90 **53.8 ms** / **60.1 ms**, and Max **74.3 ms** / **73.4 ms**.
3. **Unity placement refusals & parity**: `exit-doorway-1` (refused: exit-below-ground), `psd-end-cover` (refused: floor).
4. **Web (Three.js)**: **108/108** objects succeed (`93` local / `15` fallback) with click→render P50 **99.6 ms** (0×) / **101.6 ms** (1×), P90 **447.8 ms** / **460.6 ms**, P95 **518.3 ms** / **508.3 ms**, and Max **1,445.0 ms** / **1,397.7 ms** (slowest ≥ 250 ms: `curtain-wall` 1,445/1,398 ms, `block/auto-walls` 736/688 ms, `room:store` 556/541 ms, `zone:unpaid` 530/552 ms, `zone:paid` 522/508 ms, `room:toilet` 518/544 ms). Move pickup is **81.5 ms** (0×) / **82.5 ms** (1×), **+1 m Move commit/drop** across **76** movable objects is P50 **98.3 ms** (0×) / **102.5 ms** (1×) (P90 **207.0 / 206.1 ms**, Max **919.6 / 1,110.0 ms**), and Eyedropper/Select pick is **36.1 ms** (0×) / **37.7 ms** (1×). `curtain-wall` (`setStation = 1,182.5 ms`) drives the single > 1,000 ms SLA miss on `b9059770` (after `5890b026` added solid-block collision checks for floor-standing glass walls).

## Category Summary (Median Place / Median Eye-Sel Pick, ms)

| Category | Cases | Unity Exe 0× Place P50 | Unity Exe 0× Place Max | Unity Exe 0× Pick P50 | Unity Exe 1× Place P50 | Unity Exe 1× Place Max | Unity Exe 1× Pick P50 | Web 0× Place P50 | Web 0× Place Max | Web 0× Pick P50 | Web 1× Place P50 | Web 1× Place Max | Web 1× Pick P50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rooms (房间/亭) | 5 | 48.4 | 121.8 | 12.9 | 46.8 | 126.1 | 11.2 | 517.0 | 556.3 | 58.4 | 506.8 | 543.8 | 57.4 |
| Fare Zones (分区) | 3 | 42.7 | 47.8 | 5.1 | 46.5 | 51.5 | 15.1 | 521.8 | 529.7 | 61.3 | 508.3 | 551.5 | 63.2 |
| Structural & Roofs (结构/屋顶) | 15 | 48.1 | 54.9 | 9.1 | 51.9 | 59.3 | 10.2 | 353.3 | 735.7 | 51.1 | 369.3 | 688.4 | 49.9 |
| Rail / Tunnel / Bridge (轨道) | 3 | 159.2 | 189.2 | 8.5 | 150.3 | 187.1 | 7.8 | 422.7 | 431.7 | 47.9 | 434.1 | 438.0 | 48.4 |
| Equipment & Vertical (设备/扶梯/电梯/出入口) | 15 | 32.6 | 70.4 | 7.7 | 35.6 | 93.7 | 9.3 | 122.3 | 280.0 | 38.0 | 139.2 | 270.8 | 38.6 |
| Decor — Ceiling (吊顶装饰) | 13 | 18.9 | 56.0 | 7.8 | 18.4 | 66.5 | 9.6 | 85.9 | 113.8 | 33.9 | 88.5 | 100.9 | 37.7 |
| Decor — Wall (壁挂装饰) | 9 | 9.4 | 31.4 | 6.6 | 11.1 | 32.7 | 8.0 | 83.2 | 131.0 | 27.1 | 87.7 | 134.3 | 29.4 |
| Decor — Floor (地面装饰) | 33 | 20.2 | 30.7 | 7.8 | 26.4 | 36.4 | 8.5 | 93.0 | 1445.0 | 35.0 | 98.9 | 1397.7 | 35.9 |
| Decor — Outdoor (室外设施) | 12 | 17.7 | 165.8 | 7.0 | 23.6 | 165.6 | 8.4 | 105.6 | 318.8 | 41.0 | 111.4 | 311.6 | 43.3 |

## Complete 108-Object Placement Latency Matrix (ms, Click → Rendered)

_Unity columns show native C# `first-frame-presented` (`hostPresentMs`); Web columns show click → first post-commit `WebGLRenderer.render()` completion (`clickToFirstRenderEndMs`)._

| # | Object ID | Label | Category | Gesture | Unity Exe 0× | Unity Exe 1× | Web 0× | Web 1× | Unity Path / Fallback | Unity Top Stage (Paused) |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `room:ticket` | Ticket Booth (售票亭) | room | drag | 121.8 | 126.1 | 317.3 | 314.7 | `local` | `StationEdit.StageLocalWorld` (38 ms) |
| 2 | `room:info` | Info Desk (客服中心) | room | drag | 27.5 | 28.2 | 116.9 | 115.3 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 3 | `room:store` | Store Room Zone (商铺) | room | drag | 50.5 | 52.6 | 556.3 | 540.5 | `local` | `StationEdit.TryApplyCells` (10 ms) |
| 4 | `room:toilet` | Restroom Zone (卫生间) | room | drag | 48.4 | 46.8 | 518.3 | 543.8 | `local` | `StationEdit.TryApplyCells` (9 ms) |
| 5 | `room:office` | Office Room Zone (办公区) | room | drag | 43.0 | 46.6 | 517.0 | 506.8 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 6 | `zone:unpaid` | Unpaid Zone (非付费区) | zone | drag | 47.8 | 51.5 | 529.7 | 551.5 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 7 | `zone:paid` | Paid Zone (付费区) | zone | drag | 42.7 | 46.0 | 521.8 | 508.3 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 8 | `zone:none` | Erase Zone (无分区) | zone | drag | 42.1 | 46.5 | 465.4 | 471.4 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 9 | `block` | Block (方块) | structural | tap | 54.9 | 59.3 | 465.2 | 460.6 | `local` | `StationEdit.CellFinish` (30 ms) |
| 10 | `block/auto-walls` | Floor + Auto-Walls (自动墙) | structural | tap-hold | 49.9 | 52.7 | 735.7 | 688.4 | `local` | `StationEdit.CellFinish` (25 ms) |
| 11 | `wall` | Wall Column 4m (墙) | structural | tap | 49.9 | 53.9 | 473.9 | 471.6 | `local` | `StationEdit.CellFinish` (25 ms) |
| 12 | `half-wall` | Half Wall (半墙) | structural | tap | 48.9 | 52.4 | 358.2 | 369.3 | `local` | `StationEdit.CellFinish` (24 ms) |
| 13 | `half-corner` | Half Wall Corner (半墙角) | structural | tap | 48.2 | 52.1 | 376.6 | 412.1 | `local` | `StationEdit.CellFinish` (24 ms) |
| 14 | `tri-upper` | Upper Wedge (三角上) | structural | tap | 50.4 | 53.5 | 447.8 | 463.6 | `local` | `StationEdit.CellFinish` (26 ms) |
| 15 | `tri-lower` | Lower Wedge (三角下) | structural | tap | 48.2 | 52.9 | 353.3 | 401.8 | `local` | `StationEdit.CellFinish` (24 ms) |
| 16 | `suspended-ceiling` | Suspended Ceiling (吊顶) | structural | tap | 48.1 | 51.9 | 388.6 | 390.8 | `local` | `StationEdit.CellFinish` (24 ms) |
| 17 | `platform` | Platform Track (站台轨道) | rail | tap | 189.2 | 187.1 | 431.7 | 434.1 | `local` | `StationEdit.StageLocalWorld` (86 ms) |
| 18 | `tunnel` | Tunnel Extension (隧道) | rail | tap | 159.2 | 150.3 | 422.7 | 438.0 | `local` | `StationCellEditWorld.Build` (57 ms) |
| 19 | `bridge` | Railway Bridge (轨道桥) | rail | tap | 125.5 | 149.7 | 345.7 | 342.5 | `local` | `StationEdit.CommitLocalWorld` (61 ms) |
| 20 | `pillar-slim` | Slim Pillar (细柱) | structural | tap | 23.3 | 25.1 | 91.2 | 95.3 | `local` | `StationEdit.CellFinish` (18 ms) |
| 21 | `pillar-thick` | Thick Pillar (粗柱) | structural | tap | 19.9 | 24.4 | 93.1 | 97.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 22 | `roof` | Roof Slab (屋顶板) | structural | tap | 35.0 | 37.4 | 161.9 | 157.1 | `local` | `StationEdit.StageLocalWorld` (15 ms) |
| 23 | `roof-shell` | Roof Shell (无桁架屋顶) | structural | tap | 32.4 | 36.3 | 218.1 | 198.0 | `local` | `StationEdit.StageLocalWorld` (13 ms) |
| 24 | `roof-truss` | Roof Truss (桁架屋顶) | structural | tap | 32.2 | 36.8 | 191.9 | 192.8 | `local` | `StationEdit.StageLocalWorld` (14 ms) |
| 25 | `roof-tapered` | Roof Tapered Truss (锥形桁架) | structural | tap | 33.5 | 36.1 | 172.7 | 176.8 | `local` | `StationEdit.StageLocalWorld` (14 ms) |
| 26 | `roof-canopy` | Roof Column Canopy (雨棚) | structural | tap | 33.3 | 36.9 | 152.1 | 150.3 | `local` | `StationEdit.StageLocalWorld` (13 ms) |
| 27 | `gate` | Fare Gate Old (旧闸机) | equipment | tap | 32.6 | 35.6 | 112.4 | 115.1 | `local` | `StationEdit.CellFinish` (27 ms) |
| 28 | `gate-new` | Fare Gate New (新闸机) | equipment | tap | 24.9 | 29.1 | 118.4 | 139.2 | `local` | `StationEdit.CellFinish` (20 ms) |
| 29 | `fence` | Glass Fence (玻璃围栏) | equipment | tap | 21.4 | 25.0 | 94.5 | 96.5 | `local` | `StationEdit.CellFinish` (18 ms) |
| 30 | `fence-gate` | Fence Door (围栏门) | equipment | tap | 19.4 | 23.3 | 90.0 | 101.4 | `local` | `StationEdit.CellFinish` (16 ms) |
| 31 | `fence-steel-blue` | Blue Steel Fence (蓝钢围栏) | equipment | tap | 20.2 | 24.5 | 85.3 | 91.3 | `local` | `StationEdit.CellFinish` (16 ms) |
| 32 | `fence-iron` | Iron Fence (铁艺围栏) | equipment | tap | 23.1 | 27.1 | 90.6 | 87.8 | `local` | `StationEdit.CellFinish` (19 ms) |
| 33 | `escalator` | Escalator (扶梯) | equipment | tap | 66.2 | 93.7 | 275.2 | 270.8 | `local` | `StationEdit.StageLocalWorld` (28 ms) |
| 34 | `walkway` | Moving Walkway (自动步道) | equipment | tap | 42.2 | 46.3 | 108.0 | 112.9 | `local` | `StationEdit.StageLocalWorld` (16 ms) |
| 35 | `lift` | Lift / Elevator (电梯) | equipment | tap | 69.2 | 72.4 | 192.8 | 199.3 | `local` | `StationEdit.StageLocalWorld` (34 ms) |
| 36 | `stair-straight` | Straight Stairs (直跑楼梯) | equipment | tap | 48.7 | 52.9 | 239.6 | 244.9 | `local` | `StationEdit.StageLocalWorld` (25 ms) |
| 37 | `stair-block` | Stair Block (楼梯块) | equipment | tap | 45.0 | 49.9 | 122.3 | 110.6 | `local` | `StationEdit.StageLocalWorld` (22 ms) |
| 38 | `stair-left90` | Turning Stairs 90° (左转楼梯) | equipment | tap | 70.4 | 72.1 | 252.7 | 254.9 | `local` | `StationEdit.StageLocalWorld` (40 ms) |
| 39 | `exit` | Covered Exit (有棚出入口) | equipment | tap | 64.1 | 51.6 | 230.1 | 262.0 | `local` | `StationEdit.StageLocalWorld` (25 ms) |
| 40 | `exit-doorway-1` | Ground Doorway Exit (地面出入口) | equipment | tap | _refused_ | _refused_ | 280.0 | 266.8 | `refused` | — |
| 41 | `exit-virtual` | Virtual Exit (虚拟出入口) | equipment | tap | 25.4 | 29.8 | 234.9 | 232.6 | `local` | `StationEdit.StageLocalInstall` (9 ms) |
| 42 | `sign-ceiling` | Overhead Sign (吊挂指示牌) | decor-ceiling | tap | 38.2 | 40.4 | 113.8 | 88.8 | `local` | `StationEdit.CellFinish` (16 ms) |
| 43 | `tv` | Single Ceiling TV (单面电视) | decor-ceiling | tap | 14.8 | 16.3 | 93.0 | 95.5 | `local` | `StationEdit.CellFinish` (10 ms) |
| 44 | `tv-double` | Double Ceiling TV (双面电视) | decor-ceiling | tap | 18.9 | 13.9 | 95.9 | 100.9 | `local` | `StationEdit.CellFinish` (13 ms) |
| 45 | `monitor-ceiling` | Ceiling Monitor (吊顶显示器) | decor-ceiling | tap | 26.7 | 29.6 | 83.0 | 85.4 | `local` | `StationEdit.CellFinish` (10 ms) |
| 46 | `clock` | Analogue Clock (指针时钟) | decor-ceiling | tap | 56.0 | 58.7 | 85.0 | 86.1 | `local` | `StationEdit.CellFinish` (51 ms) |
| 47 | `clock-digital` | Digital Clock (数字时钟) | decor-ceiling | tap | 50.5 | 53.1 | 86.5 | 82.7 | `local` | `StationEdit.CellFinish` (47 ms) |
| 48 | `cctv` | Bullet CCTV (枪机监控) | decor-ceiling | tap | 12.8 | 14.2 | 83.5 | 87.0 | `local` | `StationEdit.CellFinish` (9 ms) |
| 49 | `cctv-ptz` | PTZ CCTV (球机监控) | decor-ceiling | tap | 12.8 | 14.4 | 86.0 | 99.8 | `local` | `StationEdit.CellFinish` (9 ms) |
| 50 | `cctv-dome` | Dome CCTV (半球监控) | decor-ceiling | tap | 12.8 | 18.4 | 85.9 | 89.5 | `local` | `StationEdit.CellFinish` (9 ms) |
| 51 | `light-circular` | Circular Light (圆灯) | decor-ceiling | tap | 55.8 | 66.5 | 78.3 | 86.1 | `local` | `StationEdit.CellFinish` (14 ms) |
| 52 | `light-rectangular` | Strip Light (条灯) | decor-ceiling | tap | 55.0 | 56.9 | 80.4 | 88.5 | `local` | `StationEdit.CellFinish` (14 ms) |
| 53 | `vent` | Ceiling Vent (通风口) | decor-ceiling | tap | 10.3 | 12.1 | 85.6 | 86.3 | `local` | `StationEdit.CellFinish` (7 ms) |
| 54 | `hanger-roof` | Roof Hanger (吊顶挂架) | decor-ceiling | tap | 12.7 | 14.3 | 95.6 | 94.7 | `local` | `StationEdit.CellFinish` (9 ms) |
| 55 | `sign-wall` | Wall Sign (壁挂指示牌) | decor-wall | tap | 31.4 | 32.7 | 78.7 | 87.0 | `local` | `StationEdit.CellFinish` (10 ms) |
| 56 | `billboard-wide` | Billboard 16:9 (广告牌) | decor-wall | tap | 9.0 | 11.1 | 79.3 | 85.3 | `local` | `StationEdit.CellFinish` (6 ms) |
| 57 | `billboard-16x9-4m` | Large Billboard 4m (大型广告牌) | decor-wall | tap | 9.3 | 10.6 | 131.0 | 134.3 | `local` | `StationEdit.CellFinish` (6 ms) |
| 58 | `glass-2x2` | Wall Glass 2×2 (玻璃板) | decor-wall | tap | 10.3 | 11.7 | 99.3 | 118.0 | `local` | `StationEdit.CellFinish` (6 ms) |
| 59 | `calligraphy-wei-h` | Station Name Calligraphy (站名书法) | decor-wall | tap | 9.0 | 10.7 | 92.1 | 93.3 | `local` | `StationEdit.CellFinish` (6 ms) |
| 60 | `linemap-wall` | Wall Network Map (壁挂线网图) | decor-wall | tap | 9.4 | 10.6 | 82.4 | 87.7 | `local` | `StationEdit.CellFinish` (6 ms) |
| 61 | `monitor-wall` | Wall Monitor (壁挂显示器) | decor-wall | tap | 22.9 | 25.1 | 86.0 | 91.2 | `local` | `StationEdit.CellFinish` (10 ms) |
| 62 | `urinal` | Urinal (小便池) | decor-wall | tap | 8.8 | 10.4 | 83.2 | 84.9 | `local` | `StationEdit.CellFinish` (6 ms) |
| 63 | `mirror` | Wall Mirror 2×2 (壁挂镜) | decor-wall | tap | 11.7 | 13.1 | 77.0 | 84.9 | `local` | `StationEdit.CellFinish` (6 ms) |
| 64 | `tvm` | Ticket Machine (售票机) | decor-floor | tap | 20.6 | 29.4 | 94.2 | 101.5 | `local` | `StationEdit.CellFinish` (17 ms) |
| 65 | `vending` | Vending Machine (自动售货机) | decor-floor | tap | 21.6 | 26.4 | 111.4 | 117.8 | `local` | `StationEdit.CellFinish` (17 ms) |
| 66 | `vending-wide` | Wide Vending Machine (宽幅售货机) | decor-floor | tap | 22.4 | 27.4 | 112.7 | 119.3 | `local` | `StationEdit.CellFinish` (18 ms) |
| 67 | `atm` | ATM Machine (自动取款机) | decor-floor | tap | 20.8 | 26.3 | 94.0 | 100.9 | `local` | `StationEdit.CellFinish` (17 ms) |
| 68 | `xray-scanner` | X-Ray Baggage Scanner (安检机) | decor-floor | tap | 21.9 | 27.4 | 92.8 | 101.2 | `local` | `StationEdit.CellFinish` (17 ms) |
| 69 | `metal-detector` | Metal Detector Arch (安检门) | decor-floor | tap | 22.1 | 27.5 | 89.4 | 111.0 | `local` | `StationEdit.CellFinish` (17 ms) |
| 70 | `hanger-post` | Post Hanger (立柱挂架) | decor-floor | tap | 21.7 | 36.4 | 98.2 | 102.0 | `local` | `StationEdit.CellFinish` (18 ms) |
| 71 | `electrical-cabinet` | Equipment Cabinet (设备柜) | decor-floor | tap | 20.4 | 25.9 | 92.8 | 99.2 | `local` | `StationEdit.CellFinish` (15 ms) |
| 72 | `tactile-guide` | Tactile Guide (行进盲道) | decor-floor | tap | 13.7 | 15.3 | 86.1 | 95.1 | `local` | `StationEdit.CellFinish` (10 ms) |
| 73 | `tactile-warning` | Tactile Warning (提示盲道) | decor-floor | tap | 13.2 | 14.3 | 92.8 | 98.5 | `local` | `StationEdit.CellFinish` (9 ms) |
| 74 | `tactile-warning-strip` | Tactile Warning Strip (条状盲道) | decor-floor | tap | 13.0 | 14.6 | 91.9 | 97.2 | `local` | `StationEdit.CellFinish` (9 ms) |
| 75 | `floor-mark-boarding` | Boarding Arrows (候车箭头) | decor-floor | tap | 13.7 | 14.6 | 85.3 | 92.4 | `local` | `StationEdit.CellFinish` (10 ms) |
| 76 | `floor-mark-waiting` | Queue Lines (排队线) | decor-floor | tap | 13.0 | 14.4 | 89.0 | 97.3 | `local` | `StationEdit.CellFinish` (9 ms) |
| 77 | `floor-mark-direction` | Direction Guide (方向指引) | decor-floor | tap | 13.5 | 18.0 | 85.2 | 90.0 | `local` | `StationEdit.CellFinish` (10 ms) |
| 78 | `bench-steel-1` | Steel Bench (不锈钢座椅) | decor-floor | tap | 30.7 | 25.9 | 93.6 | 96.2 | `local` | `StationEdit.CellFinish` (26 ms) |
| 79 | `bench-wood-1` | Wooden Bench (木座椅) | decor-floor | tap | 20.2 | 26.1 | 90.7 | 98.1 | `local` | `StationEdit.CellFinish` (16 ms) |
| 80 | `shelf-dark-tall` | Tall Retail Shelf (高货架) | decor-floor | tap | 20.3 | 26.7 | 109.6 | 113.2 | `local` | `StationEdit.CellFinish` (16 ms) |
| 81 | `shelf-cooler` | Cooler Shelf (冷柜货架) | decor-floor | tap | 21.5 | 28.6 | 107.8 | 117.0 | `local` | `StationEdit.CellFinish` (17 ms) |
| 82 | `desk` | Office Desk (办公桌) | decor-floor | tap | 9.8 | 11.5 | 91.5 | 92.6 | `local` | `StationEdit.CellFinish` (6 ms) |
| 83 | `checkout` | Shop Checkout (收银台) | decor-floor | tap | 20.0 | 29.7 | 100.9 | 112.3 | `local` | `StationEdit.CellFinish` (16 ms) |
| 84 | `checkout-cafe-pastry` | Cafe Pastry Counter (烘焙柜台) | decor-floor | tap | 20.3 | 27.0 | 110.0 | 109.8 | `local` | `StationEdit.CellFinish` (17 ms) |
| 85 | `cubicle` | Toilet Cubicle (厕所隔间) | decor-floor | tap | 20.4 | 27.4 | 95.3 | 98.9 | `local` | `StationEdit.CellFinish` (16 ms) |
| 86 | `cubicle-toilet` | Standalone Toilet (独立马桶) | decor-floor | tap | 20.0 | 29.2 | 90.4 | 96.4 | `local` | `StationEdit.CellFinish` (16 ms) |
| 87 | `sink` | Restroom Sink (洗手池) | decor-floor | tap | 19.8 | 29.0 | 108.1 | 92.4 | `local` | `StationEdit.CellFinish` (16 ms) |
| 88 | `bin` | Trash Bin (垃圾桶) | decor-floor | tap | 13.5 | 12.9 | 87.8 | 93.1 | `local` | `StationEdit.CellFinish` (10 ms) |
| 89 | `extinguisher` | Fire Cabinet (灭火器箱) | decor-floor | tap | 9.9 | 12.3 | 90.7 | 98.8 | `local` | `StationEdit.CellFinish` (6 ms) |
| 90 | `curtain-wall` | Glass Curtain Wall (玻璃幕墙) | decor-floor | tap | 20.9 | 33.4 | 1445.0 | 1397.7 | `local` | `StationEdit.CellFinish` (17 ms) |
| 91 | `psd-end` | PSD End Door (屏蔽端门) | decor-floor | tap | 19.7 | 28.3 | 88.6 | 90.8 | `local` | `StationEdit.CellFinish` (16 ms) |
| 92 | `psd-end-cover` | PSD Screen Cover (屏蔽门盖板) | decor-floor | tap | _refused_ | _refused_ | 101.1 | 95.2 | `refused` | — |
| 93 | `rail-signal` | Rail Signal (信号机) | decor-floor | tap | 11.3 | 13.9 | 100.7 | 103.0 | `local` | `StationEdit.CellFinish` (6 ms) |
| 94 | `linemap-stand` | Standing Network Map (立式线网图) | decor-floor | tap | 9.8 | 12.7 | 93.0 | 100.5 | `local` | `StationEdit.CellFinish` (6 ms) |
| 95 | `door-steel-1` | Steel Doorway (不锈钢门) | decor-floor | tap | 23.3 | 32.5 | 82.5 | 89.0 | `local` | `StationEdit.CellFinish` (20 ms) |
| 96 | `noise-barrier` | Noise Barrier (全高声屏障) | decor-floor | tap | 22.4 | 29.5 | 99.2 | 101.6 | `local` | `StationEdit.CellFinish` (19 ms) |
| 97 | `sidewalk` | Sidewalk Tile (人行道) | decor-outdoor | tap | 25.4 | 27.9 | 123.1 | 131.9 | `local` | `StationEdit.CommitLocalWorld` (10 ms) |
| 98 | `lawn` | Lawn Tile (草坪) | decor-outdoor | tap | 22.1 | 24.1 | 129.3 | 118.3 | `local` | `StationEdit.CommitLocalWorld` (10 ms) |
| 99 | `lawn-striped` | Striped Lawn Tile (条纹草坪) | decor-outdoor | tap | 21.7 | 23.6 | 118.6 | 131.8 | `local` | `StationEdit.CommitLocalWorld` (10 ms) |
| 100 | `tree` | Street Tree (行道树) | decor-outdoor | tap | 15.6 | 12.3 | 99.6 | 100.0 | `local` | `StationEdit.CellFinish` (12 ms) |
| 101 | `road` | Road Segment 14m (道路) | decor-outdoor | drag | 165.8 | 165.6 | 318.8 | 311.6 | `local` | `StationEdit.StageLocalWorld` (57 ms) |
| 102 | `traffic-light` | Traffic Light (红绿灯) | decor-outdoor | tap | 11.3 | 13.8 | 98.2 | 97.3 | `local` | `StationEdit.CellFinish` (8 ms) |
| 103 | `ac-unit` | Outdoor AC Unit (空调外机) | decor-outdoor | tap | 18.1 | 27.3 | 105.6 | 111.4 | `local` | `StationEdit.CellFinish` (15 ms) |
| 104 | `guidepost` | Wayfinding Post (导向柱) | decor-outdoor | tap | 9.9 | 12.4 | 91.0 | 92.0 | `local` | `StationEdit.CellFinish` (7 ms) |
| 105 | `busstop-short` | Bus Stop Shelter (公交站) | decor-outdoor | tap | 9.6 | 12.4 | 302.1 | 305.6 | `local` | `StationEdit.CellFinish` (7 ms) |
| 106 | `cctv-post` | Outdoor Post CCTV (立柱监控) | decor-outdoor | tap | 11.5 | 13.8 | 98.9 | 96.4 | `local` | `StationEdit.CellFinish` (9 ms) |
| 107 | `court-pickleball` | Pickleball Court (匹克球场) | decor-outdoor | tap | 23.9 | 33.3 | 144.5 | 144.6 | `local` | `StationEdit.CellFinish` (21 ms) |
| 108 | `court-divider` | Court Divider Net (球场分隔网) | decor-outdoor | tap | 17.7 | 25.7 | 91.1 | 92.1 | `local` | `StationEdit.CellFinish` (15 ms) |

## Complete 108-Object Movement & Pick Latency Matrix (ms, Click → Picked / Relocated / Rendered)

_Format: `Move Pick` = Unity `Host Ack / React UI Adopt` or Web `Render End / Presented`; `Move Drop` = +1 m east relocation commit (`hostPresentMs` on Unity, `clickToFirstRenderEndMs` on Web; `n/a` when non-movable); `Eye/Sel` = Eyedropper/Select pick._

| # | Object ID | Category | Unity Exe 0× Move Pick | Unity Exe 0× Move Drop | Unity Exe 0× Eye/Sel | Unity Exe 1× Move Pick | Unity Exe 1× Move Drop | Unity Exe 1× Eye/Sel | Web 0× Move Pick | Web 0× Move Drop | Web 0× Eye/Sel | Web 1× Move Pick | Web 1× Move Drop | Web 1× Eye/Sel |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `room:ticket` | room | n/a | n/a | 12.9 / 46.5 | n/a | n/a | 13.5 / 52.5 | n/a | n/a | 37.6 / 112.1 | n/a | n/a | 35.3 / 163.6 |
| 2 | `room:info` | room | n/a | n/a | 8.4 / 47.3 | n/a | n/a | 6.8 / 47.3 | n/a | n/a | 35.1 / 104.3 | n/a | n/a | 34.4 / 131.2 |
| 3 | `room:store` | room | n/a | n/a | 14.5 / 47.2 | n/a | n/a | 13.3 / 46.7 | n/a | n/a | 65.4 / 139.9 | n/a | n/a | 64.7 / 139.8 |
| 4 | `room:toilet` | room | n/a | n/a | 14.3 / 46.6 | n/a | n/a | 11.2 / 47.5 | n/a | n/a | 58.4 / 129.5 | n/a | n/a | 57.4 / 118.4 |
| 5 | `room:office` | room | n/a | n/a | 4.3 / 46.8 | n/a | n/a | 9.4 / 32.1 | n/a | n/a | 113.8 / 173.8 | n/a | n/a | 59.7 / 123.9 |
| 6 | `zone:unpaid` | zone | n/a | n/a | 6.0 / 46.3 | n/a | n/a | 8.8 / 47.4 | n/a | n/a | 133.9 / 182.3 | n/a | n/a | 132.4 / 166.2 |
| 7 | `zone:paid` | zone | n/a | n/a | 4.2 / 45.8 | n/a | n/a | 16.8 / 43.7 | n/a | n/a | 61.3 / 124.9 | n/a | n/a | 63.2 / 157.3 |
| 8 | `zone:none` | zone | n/a | n/a | 5.1 / 46.7 | n/a | n/a | 15.1 / 42.9 | n/a | n/a | 59.6 / 137.5 | n/a | n/a | 60.1 / 124.1 |
| 9 | `block` | structural | n/a | n/a | 9.1 / 47.2 | n/a | n/a | 5.9 / 46.4 | n/a | n/a | 29.3 / 104.9 | n/a | n/a | 30.1 / 108.1 |
| 10 | `block/auto-walls` | structural | n/a | n/a | 5.9 / 47.0 | n/a | n/a | 4.3 / 45.8 | n/a | n/a | 32.7 / 108.5 | n/a | n/a | 23.4 / 91.6 |
| 11 | `wall` | structural | n/a | n/a | 9.6 / 46.3 | n/a | n/a | 5.5 / 46.1 | n/a | n/a | 30.1 / 104.0 | n/a | n/a | 29.4 / 104.2 |
| 12 | `half-wall` | structural | n/a | n/a | 4.9 / 40.7 | n/a | n/a | 9.5 / 47.9 | n/a | n/a | 60.2 / 131.9 | n/a | n/a | 57.2 / 132.6 |
| 13 | `half-corner` | structural | n/a | n/a | 16.2 / 49.4 | n/a | n/a | 16.3 / 41.3 | n/a | n/a | 64.3 / 136.6 | n/a | n/a | 59.7 / 149.5 |
| 14 | `tri-upper` | structural | n/a | n/a | 10.4 / 48.3 | n/a | n/a | 13.7 / 46.3 | n/a | n/a | 60.4 / 133.0 | n/a | n/a | 56.7 / 133.7 |
| 15 | `tri-lower` | structural | n/a | n/a | 8.5 / 46.5 | n/a | n/a | 12.3 / 46.8 | n/a | n/a | 59.2 / 140.8 | n/a | n/a | 57.8 / 135.4 |
| 16 | `suspended-ceiling` | structural | n/a | n/a | 9.4 / 45.8 | n/a | n/a | 14.8 / 48.2 | n/a | n/a | 27.7 / 90.2 | n/a | n/a | 33.4 / 105.6 |
| 17 | `platform` | rail | n/a | n/a | 8.5 / 44.4 | n/a | n/a | 7.8 / 45.2 | n/a | n/a | 45.4 / 129.0 | n/a | n/a | 48.4 / 136.9 |
| 18 | `tunnel` | rail | n/a | n/a | 7.7 / 48.3 | n/a | n/a | 6.9 / 46.0 | n/a | n/a | 48.3 / 125.4 | n/a | n/a | 50.8 / 149.9 |
| 19 | `bridge` | rail | n/a | n/a | 9.8 / 32.4 | n/a | n/a | 9.0 / 44.9 | n/a | n/a | 47.9 / 124.9 | n/a | n/a | 47.4 / 120.3 |
| 20 | `pillar-slim` | structural | 15.1 / 42.0 | 31.3 | 6.5 / 44.8 | 10.5 / 46.3 | 44.4 | 7.2 / 45.5 | 79.2 / 154.9 | 98.8 | 32.5 / 128.7 | 82.4 / 151.6 | 101.9 | 33.9 / 109.5 |
| 21 | `pillar-thick` | structural | 8.2 / 47.5 | 28.3 | 7.7 / 46.4 | 10.2 / 46.1 | 32.3 | 18.3 / 45.5 | 79.3 / 152.7 | 97.0 | 32.9 / 105.1 | 76.1 / 151.6 | 98.8 | 33.1 / 107.2 |
| 22 | `roof` | structural | n/a | n/a | 5.4 / 45.5 | n/a | n/a | 7.5 / 46.3 | n/a | n/a | 40.9 / 125.0 | n/a | n/a | 45.2 / 146.7 |
| 23 | `roof-shell` | structural | n/a | n/a | 22.7 / 47.1 | n/a | n/a | 21.6 / 48.9 | n/a | n/a | 51.1 / 133.2 | n/a | n/a | 49.9 / 132.4 |
| 24 | `roof-truss` | structural | n/a | n/a | 24.2 / 45.3 | n/a | n/a | 21.1 / 46.4 | n/a | n/a | 52.6 / 131.6 | n/a | n/a | 55.3 / 146.0 |
| 25 | `roof-tapered` | structural | n/a | n/a | 6.0 / 50.7 | n/a | n/a | 9.3 / 47.1 | n/a | n/a | 54.0 / 142.8 | n/a | n/a | 52.6 / 137.3 |
| 26 | `roof-canopy` | structural | n/a | n/a | 11.5 / 50.6 | n/a | n/a | 10.2 / 48.7 | n/a | n/a | 51.4 / 110.9 | n/a | n/a | 57.1 / 116.7 |
| 27 | `gate` | equipment | 7.6 / 47.4 | 34.9 | 6.8 / 49.9 | 15.7 / 47.1 | 38.0 | 30.3 / 52.7 | 94.3 / 158.8 | 121.1 | 46.0 / 135.9 | 92.4 / 133.2 | 120.9 | 48.5 / 123.0 |
| 28 | `gate-new` | equipment | 14.5 / 49.0 | 33.6 | 8.8 / 44.7 | 10.0 / 45.7 | 71.1 | 6.9 / 33.0 | 89.5 / 146.9 | 118.5 | 134.4 / 206.7 | 89.7 / 127.5 | 126.1 | 49.3 / 109.7 |
| 29 | `fence` | equipment | 12.9 / 47.4 | 45.3 | 7.9 / 46.7 | 8.8 / 44.3 | 32.7 | 9.3 / 46.6 | 73.1 / 145.0 | 96.5 | 32.7 / 103.6 | 72.7 / 152.2 | 98.9 | 33.8 / 110.6 |
| 30 | `fence-gate` | equipment | 6.0 / 47.4 | 28.7 | 7.7 / 45.3 | 17.0 / 42.3 | 32.2 | 7.0 / 47.3 | 70.5 / 143.7 | 94.2 | 34.1 / 104.7 | 76.1 / 151.7 | 103.9 | 33.3 / 108.0 |
| 31 | `fence-steel-blue` | equipment | 12.7 / 39.1 | 29.7 | 7.7 / 47.4 | 10.0 / 46.3 | 33.0 | 7.1 / 46.1 | 78.8 / 151.8 | 93.0 | 33.0 / 103.7 | 75.1 / 155.1 | 94.0 | 35.1 / 107.8 |
| 32 | `fence-iron` | equipment | 7.8 / 45.1 | 28.7 | 8.1 / 48.2 | 7.3 / 45.1 | 31.7 | 6.1 / 47.5 | 74.3 / 148.4 | 91.9 | 34.1 / 104.6 | 79.7 / 154.6 | 92.0 | 35.3 / 111.8 |
| 33 | `escalator` | equipment | 10.6 / 46.7 | 74.3 | 8.8 / 46.4 | 12.7 / 46.7 | 73.4 | 11.3 / 48.1 | 102.5 / 180.8 | 276.8 | 53.7 / 127.2 | 105.3 / 182.8 | 282.8 | 48.5 / 130.0 |
| 34 | `walkway` | equipment | 12.9 / 42.2 | 50.3 | 8.7 / 46.3 | 16.4 / 40.8 | 69.0 | 8.7 / 45.6 | 113.2 / 179.5 | 153.2 | 47.0 / 120.9 | 116.2 / 194.7 | 160.4 | 47.8 / 126.0 |
| 35 | `lift` | equipment | n/a | n/a | 7.2 / 45.3 | n/a | n/a | 14.2 / 51.3 | n/a | n/a | 45.4 / 135.0 | n/a | n/a | 46.5 / 131.3 |
| 36 | `stair-straight` | equipment | 12.4 / 45.9 | 54.7 | 14.5 / 52.6 | 15.0 / 48.6 | 58.7 | 5.9 / 44.5 | 93.4 / 174.6 | 260.7 | 46.3 / 111.8 | 94.9 / 181.0 | 263.0 | 38.6 / 126.9 |
| 37 | `stair-block` | equipment | 15.5 / 40.3 | 51.1 | 7.4 / 45.3 | 13.8 / 47.4 | 71.9 | 15.1 / 52.4 | 73.2 / 146.4 | 125.8 | 33.6 / 119.3 | 70.0 / 148.5 | 112.4 | 34.0 / 123.1 |
| 38 | `stair-left90` | equipment | 11.1 / 45.3 | 54.9 | 7.1 / 54.0 | 10.6 / 46.9 | 60.1 | 11.2 / 49.2 | 91.2 / 162.2 | 258.0 | 37.9 / 132.4 | 92.9 / 161.8 | 256.8 | 38.8 / 132.6 |
| 39 | `exit` | equipment | 10.1 / 46.5 | 53.8 | 7.8 / 47.1 | 17.5 / 48.8 | 57.0 | 10.4 / 46.7 | 80.0 / 159.4 | 230.3 | 38.0 / 119.1 | 80.6 / 162.1 | 223.7 | 38.6 / 123.0 |
| 40 | `exit-doorway-1` | equipment | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 99.6 / 173.9 | 272.0 | 27.2 / 139.6 | 96.6 / 159.9 | 268.5 | 27.7 / 86.3 |
| 41 | `exit-virtual` | equipment | 60.5 / 78.0 | 32.5 | 6.3 / 46.2 | 14.8 / 42.1 | 36.1 | 14.0 / 52.6 | 81.5 / 152.6 | 243.3 | 38.1 / 124.5 | 85.4 / 167.4 | 263.3 | 39.3 / 121.4 |
| 42 | `sign-ceiling` | decor-ceiling | 10.7 / 46.1 | 40.9 | 7.4 / 47.1 | 11.9 / 45.3 | 42.1 | 14.1 / 51.5 | 93.8 / 150.7 | 95.4 | 33.6 / 109.0 | 93.6 / 177.9 | 96.3 | 33.7 / 107.3 |
| 43 | `tv` | decor-ceiling | 14.5 / 39.5 | 15.6 | 7.8 / 46.5 | 14.2 / 48.1 | 18.6 | 7.0 / 46.4 | 106.3 / 179.8 | 90.2 | 33.3 / 105.0 | 105.9 / 179.8 | 93.7 | 34.2 / 111.8 |
| 44 | `tv-double` | decor-ceiling | 8.6 / 46.5 | 16.7 | 6.3 / 50.3 | 10.2 / 45.8 | 19.2 | 12.6 / 51.9 | 110.2 / 168.4 | 98.0 | 33.9 / 112.0 | 107.4 / 169.8 | 99.6 | 42.4 / 128.0 |
| 45 | `monitor-ceiling` | decor-ceiling | 6.6 / 31.6 | 23.4 | 7.6 / 50.1 | 7.9 / 45.6 | 26.0 | 8.5 / 46.6 | 87.4 / 157.9 | 89.6 | 33.5 / 113.4 | 91.2 / 159.6 | 90.1 | 35.3 / 112.0 |
| 46 | `clock` | decor-ceiling | 8.8 / 45.4 | 58.2 | 9.3 / 45.9 | 12.3 / 47.2 | 59.6 | 6.1 / 45.5 | 90.5 / 153.6 | 87.7 | 34.4 / 112.3 | 89.4 / 157.8 | 92.3 | 34.7 / 110.4 |
| 47 | `clock-digital` | decor-ceiling | 7.2 / 48.0 | 54.7 | 8.0 / 45.2 | n/a | n/a | 15.2 / 45.7 | 116.1 / 186.7 | 87.6 | 32.9 / 103.4 | 121.0 / 176.1 | 200.0 | 46.4 / 123.9 |
| 48 | `cctv` | decor-ceiling | 10.9 / 45.6 | 16.9 | 8.0 / 45.7 | 14.4 / 48.9 | 18.8 | 9.6 / 46.4 | 94.2 / 172.0 | 207.0 | 33.6 / 106.6 | 87.0 / 152.7 | 91.2 | 37.7 / 127.2 |
| 49 | `cctv-ptz` | decor-ceiling | 14.1 / 41.5 | 16.5 | 6.7 / 45.6 | 8.9 / 46.1 | 18.4 | 10.4 / 48.9 | 89.6 / 147.9 | 89.7 | 34.6 / 116.0 | 84.7 / 150.1 | 95.3 | 36.5 / 120.2 |
| 50 | `cctv-dome` | decor-ceiling | 7.2 / 46.1 | 17.1 | 9.2 / 47.1 | 9.9 / 47.5 | 18.7 | 8.1 / 48.1 | 81.6 / 154.9 | 92.0 | 34.3 / 139.0 | 86.0 / 153.8 | 93.9 | 107.4 / 186.8 |
| 51 | `light-circular` | decor-ceiling | 10.2 / 45.6 | 59.3 | 6.2 / 45.5 | 8.7 / 46.6 | 61.6 | 15.2 / 51.1 | 79.9 / 149.2 | 82.5 | 33.9 / 106.7 | 90.6 / 150.9 | 87.3 | 46.1 / 113.9 |
| 52 | `light-rectangular` | decor-ceiling | 9.5 / 40.9 | 59.8 | 8.8 / 46.4 | 16.6 / 49.6 | 61.8 | 9.0 / 46.7 | 85.6 / 157.8 | 85.9 | 33.6 / 104.1 | 84.2 / 154.1 | 84.4 | 40.8 / 128.0 |
| 53 | `vent` | decor-ceiling | 8.1 / 47.5 | 13.9 | 6.6 / 46.2 | 7.9 / 44.0 | 28.2 | 6.2 / 46.4 | 81.7 / 153.3 | 86.4 | 34.7 / 103.3 | 84.7 / 165.8 | 88.9 | 34.9 / 119.9 |
| 54 | `hanger-roof` | decor-ceiling | 14.5 / 46.6 | 24.5 | 7.8 / 44.7 | 17.5 / 47.1 | 25.9 | 16.0 / 47.7 | n/a | n/a | 101.0 / 243.7 | n/a | n/a | 100.0 / 191.5 |
| 55 | `sign-wall` | decor-wall | 17.1 / 47.6 | 35.7 | 7.4 / 45.6 | 10.7 / 48.1 | 38.0 | 7.3 / 48.9 | 76.2 / 145.6 | 81.0 | 26.7 / 143.0 | 82.4 / 148.4 | 96.4 | 28.4 / 105.9 |
| 56 | `billboard-wide` | decor-wall | 13.3 / 39.1 | 17.0 | 6.2 / 49.3 | 9.4 / 45.5 | 26.8 | 8.0 / 46.4 | 71.0 / 140.2 | 80.1 | 27.1 / 133.1 | 74.8 / 149.2 | 88.5 | 35.4 / 95.8 |
| 57 | `billboard-16x9-4m` | decor-wall | 16.4 / 52.4 | 13.2 | 5.6 / 45.9 | 6.5 / 46.5 | 14.9 | 12.9 / 51.1 | 156.4 / 222.6 | 108.0 | 26.8 / 141.4 | 163.6 / 227.9 | 112.5 | 31.0 / 89.9 |
| 58 | `glass-2x2` | decor-wall | 14.1 / 47.4 | 18.7 | 13.2 / 52.3 | 10.2 / 46.9 | 20.3 | 7.3 / 46.0 | 67.3 / 123.0 | 99.4 | 27.1 / 141.9 | 70.5 / 144.3 | 102.4 | 27.9 / 92.5 |
| 59 | `calligraphy-wei-h` | decor-wall | 12.8 / 50.8 | 13.0 | 7.0 / 33.3 | 6.5 / 47.8 | 15.0 | 13.4 / 53.0 | 97.0 / 158.8 | 85.5 | 26.6 / 115.0 | 111.8 / 171.3 | 123.0 | 27.8 / 86.8 |
| 60 | `linemap-wall` | decor-wall | 15.3 / 50.8 | 13.4 | 6.3 / 48.4 | 10.3 / 46.3 | 14.8 | 18.0 / 45.5 | 82.3 / 150.6 | 82.4 | 27.2 / 85.4 | 81.8 / 141.2 | 85.4 | 31.0 / 140.7 |
| 61 | `monitor-wall` | decor-wall | 13.8 / 47.6 | 26.6 | 6.6 / 44.8 | 16.1 / 51.1 | 34.2 | 12.2 / 47.0 | 89.7 / 146.4 | _refused_ | 54.3 / 100.6 | 92.6 / 158.2 | _refused_ | 31.5 / 124.2 |
| 62 | `urinal` | decor-wall | 6.9 / 45.5 | 16.4 | 6.6 / 45.7 | 7.8 / 46.3 | 14.7 | 5.9 / 46.1 | 84.9 / 145.6 | 83.4 | 28.2 / 137.5 | 91.9 / 162.5 | 88.8 | 28.4 / 85.5 |
| 63 | `mirror` | decor-wall | 12.2 / 46.4 | 13.6 | 17.5 / 45.2 | 13.5 / 49.7 | 15.0 | 6.5 / 47.3 | 77.3 / 147.4 | 78.3 | 27.3 / 145.8 | 82.5 / 153.6 | 81.7 | 29.4 / 102.7 |
| 64 | `tvm` | decor-floor | 10.9 / 46.7 | 29.2 | 6.1 / 45.5 | 9.4 / 46.5 | 34.8 | 17.4 / 40.6 | 73.9 / 149.5 | 103.9 | 124.8 / 178.8 | 78.2 / 171.0 | 120.3 | 36.7 / 122.2 |
| 65 | `vending` | decor-floor | 15.7 / 41.0 | 30.4 | 7.0 / 32.8 | 6.9 / 46.1 | 35.6 | 7.6 / 45.6 | 96.1 / 166.6 | 133.3 | 49.0 / 120.7 | 97.9 / 162.3 | 179.6 | 49.7 / 130.6 |
| 66 | `vending-wide` | decor-floor | 13.9 / 48.4 | 32.4 | 8.8 / 50.4 | 6.7 / 45.6 | 37.9 | 7.6 / 47.6 | 96.9 / 175.9 | 138.6 | 51.2 / 125.7 | 102.1 / 160.9 | 139.6 | 51.7 / 136.4 |
| 67 | `atm` | decor-floor | 7.6 / 47.0 | 30.2 | 13.4 / 54.2 | 16.1 / 41.9 | 34.5 | 12.7 / 51.4 | 73.2 / 148.7 | 102.9 | 34.3 / 104.4 | 76.5 / 137.6 | 103.3 | 35.8 / 114.2 |
| 68 | `xray-scanner` | decor-floor | 14.6 / 48.8 | 31.4 | 13.8 / 44.3 | 10.3 / 46.1 | 49.2 | 8.5 / 45.0 | 75.9 / 149.3 | 94.5 | 35.6 / 103.6 | 77.1 / 136.9 | 103.4 | 35.6 / 114.7 |
| 69 | `metal-detector` | decor-floor | 9.6 / 47.7 | 30.9 | 7.6 / 46.4 | 9.1 / 45.3 | 35.5 | 7.8 / 52.0 | 75.6 / 147.1 | 91.4 | 33.0 / 101.5 | 75.8 / 139.2 | 105.1 | 36.4 / 115.7 |
| 70 | `hanger-post` | decor-floor | 14.7 / 40.7 | 30.9 | 7.7 / 47.8 | 9.6 / 47.7 | 36.5 | 9.7 / 53.7 | 78.9 / 154.3 | 101.3 | 32.7 / 105.3 | 76.3 / 154.8 | 105.8 | 36.8 / 116.4 |
| 71 | `electrical-cabinet` | decor-floor | 8.1 / 46.9 | 29.6 | 6.7 / 45.0 | 11.6 / 48.2 | 35.6 | 11.9 / 49.5 | 76.0 / 129.4 | 97.3 | 33.3 / 107.3 | 76.7 / 156.6 | 100.3 | 35.1 / 93.5 |
| 72 | `tactile-guide` | decor-floor | 7.7 / 31.9 | 17.3 | 8.2 / 47.8 | 13.9 / 48.5 | 19.2 | 6.6 / 45.3 | 103.4 / 257.9 | 92.4 | 33.1 / 110.8 | 72.7 / 152.1 | 99.5 | 35.5 / 113.9 |
| 73 | `tactile-warning` | decor-floor | 9.8 / 32.8 | 16.9 | 7.8 / 51.9 | 15.4 / 43.0 | 19.2 | 9.1 / 49.5 | 82.2 / 144.0 | 99.1 | 37.1 / 112.2 | 89.1 / 171.6 | 103.9 | 42.7 / 110.3 |
| 74 | `tactile-warning-strip` | decor-floor | 9.6 / 48.0 | 17.1 | 8.2 / 46.4 | 17.3 / 46.5 | 19.5 | 8.8 / 45.8 | 78.5 / 151.2 | 98.3 | 37.1 / 109.5 | 81.8 / 161.8 | 116.4 | 38.1 / 122.4 |
| 75 | `floor-mark-boarding` | decor-floor | 5.6 / 46.6 | 16.9 | 5.5 / 46.6 | 16.0 / 48.1 | 18.8 | 8.6 / 49.5 | 70.7 / 143.4 | 89.5 | 32.8 / 105.0 | 72.8 / 153.9 | 95.8 | 36.4 / 115.0 |
| 76 | `floor-mark-waiting` | decor-floor | 16.2 / 40.7 | 16.4 | 8.6 / 49.0 | 9.8 / 45.5 | 18.5 | 16.7 / 57.5 | 71.7 / 143.4 | 90.6 | 36.2 / 108.6 | 73.5 / 149.3 | 95.0 | 35.2 / 115.2 |
| 77 | `floor-mark-direction` | decor-floor | 10.4 / 44.8 | 16.8 | 7.2 / 45.2 | 6.7 / 47.8 | 18.6 | 8.5 / 47.9 | 70.0 / 144.3 | 97.4 | 33.0 / 108.1 | 69.6 / 149.9 | 95.2 | 35.8 / 118.7 |
| 78 | `bench-steel-1` | decor-floor | 12.9 / 46.6 | 29.2 | 7.7 / 45.9 | 9.7 / 46.5 | 34.0 | 8.5 / 47.8 | 77.1 / 150.4 | 95.2 | 35.5 / 111.4 | 82.0 / 156.9 | 101.6 | 37.0 / 121.4 |
| 79 | `bench-wood-1` | decor-floor | 16.0 / 42.0 | 28.9 | 12.9 / 51.5 | 14.1 / 51.4 | 34.6 | 6.4 / 49.7 | 82.4 / 169.8 | 96.4 | 33.3 / 106.2 | 81.5 / 162.9 | 112.7 | 36.8 / 116.8 |
| 80 | `shelf-dark-tall` | decor-floor | 12.5 / 48.0 | 38.4 | 8.6 / 47.6 | 16.3 / 50.7 | 36.6 | 12.4 / 46.2 | 92.5 / 152.2 | 133.4 | 51.5 / 123.9 | 94.1 / 155.9 | 139.6 | 53.2 / 133.5 |
| 81 | `shelf-cooler` | decor-floor | 14.9 / 40.6 | 30.9 | 7.8 / 48.4 | 8.1 / 45.9 | 37.3 | 8.3 / 47.1 | 93.0 / 159.9 | 142.7 | 49.9 / 127.0 | 93.5 / 155.7 | 134.2 | 51.5 / 131.1 |
| 82 | `desk` | decor-floor | 8.7 / 45.4 | 18.5 | 7.7 / 46.3 | 15.5 / 49.4 | 21.2 | 8.2 / 44.0 | 75.1 / 151.3 | 181.9 | 35.0 / 112.6 | 75.8 / 156.2 | 99.2 | 35.4 / 111.8 |
| 83 | `checkout` | decor-floor | 15.8 / 42.1 | 29.1 | 17.1 / 46.0 | 7.8 / 46.6 | 34.8 | 14.0 / 45.4 | 84.9 / 158.1 | 119.6 | 42.9 / 116.0 | 103.0 / 168.9 | 206.1 | 45.9 / 125.5 |
| 84 | `checkout-cafe-pastry` | decor-floor | 10.6 / 47.6 | 29.2 | 18.8 / 47.5 | 14.8 / 41.2 | 35.5 | 11.0 / 50.6 | 87.2 / 150.3 | 126.7 | 49.3 / 126.2 | 89.7 / 163.2 | 131.3 | 49.7 / 133.9 |
| 85 | `cubicle` | decor-floor | 16.5 / 48.9 | 28.4 | 7.0 / 46.6 | 13.1 / 38.1 | 37.4 | 6.9 / 51.1 | 80.9 / 159.6 | 106.7 | 36.1 / 108.4 | 77.9 / 154.6 | 108.4 | 37.7 / 119.0 |
| 86 | `cubicle-toilet` | decor-floor | 6.0 / 46.9 | 28.7 | 7.7 / 46.0 | 12.3 / 46.3 | 37.5 | 6.9 / 45.9 | 75.6 / 147.5 | 95.4 | 37.1 / 120.9 | 77.8 / 139.1 | 98.9 | 35.4 / 118.9 |
| 87 | `sink` | decor-floor | 12.3 / 46.3 | 28.6 | 8.6 / 45.6 | 10.4 / 46.7 | 38.3 | 8.0 / 52.7 | 71.6 / 148.0 | 96.7 | 33.5 / 104.4 | 75.0 / 154.2 | 106.8 | 37.0 / 113.4 |
| 88 | `bin` | decor-floor | 7.5 / 47.4 | 22.0 | 6.6 / 45.5 | 11.3 / 46.3 | 20.6 | 7.5 / 44.4 | 69.7 / 143.5 | 92.3 | 33.5 / 104.2 | 76.4 / 156.1 | 94.5 | 35.0 / 111.7 |
| 89 | `extinguisher` | decor-floor | 11.9 / 47.9 | 14.9 | 16.2 / 47.0 | 12.8 / 46.8 | 17.0 | 16.5 / 47.0 | 72.3 / 143.8 | 95.7 | 33.6 / 107.8 | 74.8 / 153.8 | 102.5 | 35.5 / 115.0 |
| 90 | `curtain-wall` | decor-floor | 7.4 / 46.0 | 28.8 | 8.1 / 46.8 | 10.7 / 47.9 | 39.0 | 7.1 / 48.8 | 81.7 / 137.7 | 919.6 | 38.0 / 110.6 | 79.6 / 177.8 | 1110.0 | 34.3 / 108.6 |
| 91 | `psd-end` | decor-floor | 13.6 / 47.5 | 28.2 | 7.8 / 46.2 | 12.3 / 47.2 | 36.8 | 13.2 / 53.8 | 76.1 / 156.8 | 93.3 | 32.8 / 99.1 | 79.4 / 161.3 | 99.7 | 34.6 / 109.5 |
| 92 | `psd-end-cover` | decor-floor | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 75.6 / 140.3 | — | 32.9 / 94.3 | 75.9 / 146.7 | — | 35.8 / 101.9 |
| 93 | `rail-signal` | decor-floor | 12.0 / 46.1 | 15.2 | 7.6 / 46.1 | 13.7 / 47.6 | 17.7 | 8.0 / 45.3 | 80.2 / 169.7 | 111.5 | 33.8 / 105.3 | 81.4 / 173.0 | 106.9 | 35.9 / 111.9 |
| 94 | `linemap-stand` | decor-floor | 12.3 / 46.1 | 14.3 | 7.8 / 46.0 | 16.6 / 50.8 | 16.8 | 9.8 / 49.4 | 78.8 / 161.1 | 102.8 | 35.2 / 109.2 | 79.0 / 143.4 | 103.8 | 34.9 / 114.2 |
| 95 | `door-steel-1` | decor-floor | 8.4 / 46.9 | 32.4 | 7.0 / 47.1 | 10.8 / 33.7 | 64.4 | 14.4 / 54.0 | 69.2 / 144.4 | 89.0 | 33.1 / 106.8 | 71.9 / 154.0 | 94.8 | 34.7 / 117.3 |
| 96 | `noise-barrier` | decor-floor | 8.6 / 48.2 | 30.2 | 6.2 / 45.4 | 11.1 / 46.5 | 48.7 | 9.2 / 45.1 | 75.7 / 154.1 | 100.0 | 33.8 / 106.9 | 78.8 / 164.5 | 108.1 | 35.1 / 114.6 |
| 97 | `sidewalk` | decor-outdoor | n/a | n/a | 13.4 / 50.9 | n/a | n/a | 15.7 / 45.7 | n/a | n/a | 41.1 / 124.5 | n/a | n/a | 43.3 / 144.3 |
| 98 | `lawn` | decor-outdoor | n/a | n/a | 6.4 / 45.8 | n/a | n/a | 9.1 / 49.9 | n/a | n/a | 41.4 / 125.4 | n/a | n/a | 42.9 / 143.9 |
| 99 | `lawn-striped` | decor-outdoor | n/a | n/a | 6.8 / 45.6 | n/a | n/a | 10.1 / 47.6 | n/a | n/a | 96.5 / 177.3 | n/a | n/a | 46.7 / 135.4 |
| 100 | `tree` | decor-outdoor | 7.4 / 45.9 | 15.7 | 8.4 / 45.6 | 9.3 / 46.4 | 16.7 | 8.7 / 46.0 | 90.6 / 156.8 | 99.9 | 47.9 / 126.3 | 93.8 / 179.4 | 106.4 | 45.9 / 107.7 |
| 101 | `road` | decor-outdoor | n/a | n/a | 13.0 / 51.1 | n/a | n/a | 15.3 / 53.6 | n/a | n/a | 39.9 / 117.3 | n/a | n/a | 44.8 / 102.1 |
| 102 | `traffic-light` | decor-outdoor | 14.3 / 42.0 | 14.3 | 6.2 / 47.0 | 61.7 / 85.3 | 20.2 | 7.6 / 54.7 | 81.4 / 157.9 | 100.2 | 36.9 / 114.8 | 83.9 / 164.6 | 98.5 | 41.6 / 124.0 |
| 103 | `ac-unit` | decor-outdoor | 6.8 / 47.4 | 26.5 | 8.2 / 45.6 | 12.8 / 47.4 | 34.6 | 7.4 / 45.5 | 105.3 / 170.8 | 110.4 | 38.5 / 118.1 | 104.4 / 175.1 | 109.1 | 40.8 / 146.0 |
| 104 | `guidepost` | decor-outdoor | 14.1 / 49.5 | 13.2 | 6.7 / 46.8 | 9.3 / 46.0 | 15.8 | 6.6 / 47.2 | 80.4 / 151.3 | 143.0 | 39.1 / 122.0 | 84.5 / 167.7 | 156.0 | 49.1 / 104.2 |
| 105 | `busstop-short` | decor-outdoor | 6.2 / 47.0 | 13.6 | 9.8 / 53.2 | 9.3 / 44.3 | 16.5 | 8.4 / 46.7 | 94.8 / 165.5 | 118.6 | 46.4 / 131.3 | 107.5 / 261.8 | 118.7 | 49.9 / 112.2 |
| 106 | `cctv-post` | decor-outdoor | 16.0 / 43.6 | 16.4 | 7.3 / 46.7 | 16.6 / 49.2 | 18.7 | 7.8 / 47.2 | 86.1 / 159.7 | 103.1 | 42.4 / 124.0 | 86.2 / 167.0 | 101.6 | 39.3 / 121.1 |
| 107 | `court-pickleball` | decor-outdoor | 14.5 / 49.4 | 29.0 | 7.0 / 49.0 | 12.5 / 47.6 | 37.2 | 6.1 / 46.6 | 134.4 / 194.5 | 103.4 | 41.0 / 118.9 | 129.7 / 198.4 | 98.9 | 44.6 / 132.8 |
| 108 | `court-divider` | decor-outdoor | 14.2 / 41.1 | 26.5 | 6.6 / 43.9 | 6.8 / 45.6 | 34.5 | 17.1 / 46.7 | 89.1 / 159.5 | 120.1 | 38.9 / 126.1 | 83.5 / 156.9 | 96.7 | 39.3 / 138.3 |


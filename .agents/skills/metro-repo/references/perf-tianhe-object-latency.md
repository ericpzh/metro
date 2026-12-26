# Tianhe Park Object Placement, Movement & Pick Latency Matrix

Real-click end-to-end **placement**, **movement** (Move pickup + +1 m Move commit/relocation), and **pick** latency measured on **Tianhe Park (`tianhe`, 149,635–151,852 cells, 76,435–76,438 modules, 3 lines, 4 booths)** across every placeable object family (including all 5 rooms, 3 fare zones, 8 structural/cut modes, rail/tunnel/bridge, security screening, reflective wall mirror, vending/ATM, lawns, and all equipment & decor variants — **108 canonical cases**) under both **Paused (`0×`)** and **Live Peak Rush (`1×`, Mon 08:00 AM)** simulation speeds.

> All runs execute serially on hardware GPU (`NVIDIA GeForce RTX 4080 SUPER`, `Intel Core i7-14700KF`, `64 GB RAM`, `1600×900`, `high` detail/quality, `native` FSR, `1.0` render scale, default `4×` MSAA desktop) using real pointer events (`CDP Input.dispatchMouseEvent`) and undo cleanup between every object so each measurement hits untouched Tianhe Park. Raw captures live in `.preview/perf/tianhe-object-latency/raw/` alongside `summary.json` and `matrix.csv`. **Unity WebGL is deprecated from performance analysis.**

## Test Environment & Baseline

| Build | Speed | Commit | Runtime / Scripting / GPU | Canvas | Baseline FPS | Frame ms | OK / 108 | Local / Fallback | Unsupported / OOM |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| **Unity Desktop (.exe)** | Paused (0×) | `b822999c` | Unity 6000.6.12f1 / IL2CPP / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 109.6 | 9.13 | 106 / 108 | 106 / 0 | 0 / 0 |
| **Unity Desktop (.exe)** | Live (1×) | `b822999c` | Unity 6000.6.12f1 / IL2CPP / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 107.1 | 9.34 | 106 / 108 | 106 / 0 | 0 / 0 |
| **Web (Three.js)** | Paused (0×) | `b822999c` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 19.3 | 51.71 | 108 / 108 | 99 / 9 | 0 / 0 |
| **Web (Three.js)** | Live (1×) | `b822999c` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 17.8 | 56.22 | 108 / 108 | 99 / 9 | 0 / 0 |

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
| **Unity Desktop (.exe)** | Paused (0×) | 21.0 | 28.8 | 46.6 | 58.6 | 178.5 | PASS (106/106) | 21.0 | — | 12.7 | 25.3 / 45.5 / 70.4 | 8.6 |
| **Unity Desktop (.exe)** | Live (1×) | 26.6 | 32.1 | 44.5 | 64.0 | 194.4 | PASS (106/106) | 26.6 | — | 13.0 | 32.1 / 51.5 / 109.0 | 9.9 |
| **Web (Three.js)** | Paused (0×) | 142.0 | 208.2 | 479.1 | 576.4 | 923.8 | MISS | 141.0 | 631.0 | 116.2 | 139.8 / 200.5 / 361.2 | 53.4 |
| **Web (Three.js)** | Live (1×) | 140.8 | 202.0 | 448.0 | 546.7 | 810.9 | MISS | 137.9 | 607.4 | 113.9 | 142.3 / 186.6 / 502.9 | 53.9 |

## Key Findings & Bottleneck Diagnosis

1. **Unity Desktop (`.exe`) local delta coverage & tail**: **106/106** supported objects stay on the local retained-view path (**0** full fallbacks) with P50 **21.0 ms** (0×) / **26.6 ms** (1×), P90 **46.6 ms** / **44.5 ms**, and Max **178.5 ms** / **194.4 ms**.
2. **Move & pick latency (Unity Desktop)**: Real-click host `ack` is **8.6 ms** (0×) / **9.9 ms** (1×) median for Eyedropper/Select and **12.7 ms** / **13.0 ms** for Move pickup (React UI adoption: **47.4–47.9 ms**). Actual **+1 m Move commit/drop** across **77** movable objects (**77** local / **0** fallback) achieves P50 **25.3 ms** (0×) / **32.1 ms** (1×), P90 **45.5 ms** / **51.5 ms**, and Max **70.4 ms** / **109.0 ms**.
3. **Unity placement refusals & parity**: `exit-doorway-1` (refused: exit-below-ground), `psd-end-cover` (refused: floor).
4. **Web (Three.js)**: **108/108** objects succeed (`99` local / `9` fallback) with click→render P50 **142.0 ms** (0×) / **140.8 ms** (1×), P90 **479.1 ms** / **448.0 ms**, P95 **576.4 ms** / **546.7 ms**, and Max **923.8 ms** / **810.9 ms** (all `< 1,000 ms`, down from `1,445 ms` after moving `curtain-wall` onto the incremental fast path — `curtain-wall` is now `137.5 ms` at `1×`, `room:store/toilet/office` are `61.7–89.7 ms`, and `zone:*` are `40.5–90.1 ms`; slowest ≥ 250 ms are structural/rail edits: `block/auto-walls` 924/811 ms, `wall` 685/762 ms, `tunnel` 681/482 ms, `block` 677/734 ms, `suspended-ceiling` 631/504 ms, `platform` 576/638 ms). Move pickup is **116.2 ms** (0×) / **113.9 ms** (1×), **+1 m Move commit/drop** across **76** movable objects is P50 **139.8 ms** (0×) / **142.3 ms** (1×) (P90 **200.5 / 186.6 ms**, Max **361.2 / 502.9 ms**), and Eyedropper/Select pick is **53.4 ms** (0×) / **53.9 ms** (1×). The ~40 ms median increase vs `b9059770` (`99.6 → 142.0 ms`) tracks the heavier baseline WebGL frame time (`47.4 → 51.7 ms` Paused, `51.2 → 56.2 ms` Live) after promoting the Blender 5.3 anime crowd models.

## Category Summary (Median Place / Median Eye-Sel Pick, ms)

| Category | Cases | Unity Exe 0× Place P50 | Unity Exe 0× Place Max | Unity Exe 0× Pick P50 | Unity Exe 1× Place P50 | Unity Exe 1× Place Max | Unity Exe 1× Pick P50 | Web 0× Place P50 | Web 0× Place Max | Web 0× Pick P50 | Web 1× Place P50 | Web 1× Place Max | Web 1× Pick P50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rooms (房间/亭) | 5 | 29.5 | 33.0 | 9.9 | 33.4 | 34.8 | 10.4 | 80.6 | 411.4 | 83.0 | 89.7 | 378.6 | 86.4 |
| Fare Zones (分区) | 3 | 31.4 | 33.4 | 9.7 | 34.5 | 37.2 | 12.5 | 68.1 | 90.1 | 94.4 | 70.8 | 85.7 | 97.2 |
| Structural & Roofs (结构/屋顶) | 15 | 35.2 | 37.4 | 12.9 | 37.1 | 40.4 | 15.5 | 479.1 | 923.8 | 70.0 | 488.4 | 810.9 | 69.4 |
| Rail / Tunnel / Bridge (轨道) | 3 | 171.6 | 178.5 | 7.7 | 152.2 | 194.4 | 8.9 | 576.4 | 681.4 | 74.4 | 482.0 | 637.7 | 68.9 |
| Equipment & Vertical (设备/扶梯/电梯/出入口) | 15 | 24.3 | 58.1 | 8.9 | 26.8 | 61.2 | 9.3 | 175.6 | 455.7 | 55.7 | 158.8 | 362.8 | 52.6 |
| Decor — Ceiling (吊顶装饰) | 13 | 12.7 | 63.1 | 9.0 | 15.9 | 69.0 | 9.3 | 124.0 | 159.1 | 52.6 | 109.7 | 150.9 | 62.4 |
| Decor — Wall (壁挂装饰) | 9 | 10.5 | 23.3 | 7.2 | 11.4 | 22.8 | 9.1 | 139.2 | 215.9 | 35.1 | 137.9 | 178.7 | 41.3 |
| Decor — Floor (地面装饰) | 33 | 19.6 | 22.5 | 8.4 | 25.3 | 48.9 | 8.7 | 141.3 | 183.3 | 48.5 | 135.0 | 216.7 | 51.4 |
| Decor — Outdoor (室外设施) | 12 | 16.8 | 136.8 | 7.2 | 23.5 | 123.0 | 10.0 | 138.1 | 405.3 | 55.5 | 147.8 | 448.0 | 58.8 |

## Complete 108-Object Placement Latency Matrix (ms, Click → Rendered)

_Unity columns show native C# `first-frame-presented` (`hostPresentMs`); Web columns show click → first post-commit `WebGLRenderer.render()` completion (`clickToFirstRenderEndMs`)._

| # | Object ID | Label | Category | Gesture | Unity Exe 0× | Unity Exe 1× | Web 0× | Web 1× | Unity Path / Fallback | Unity Top Stage (Paused) |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `room:ticket` | Ticket Booth (售票亭) | room | drag | 33.0 | 34.8 | 411.4 | 378.6 | `local` | `StationEdit.StageLocalInstall` (8 ms) |
| 2 | `room:info` | Info Desk (客服中心) | room | drag | 25.4 | 26.3 | 161.2 | 175.3 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 3 | `room:store` | Store Room Zone (商铺) | room | drag | 29.3 | 33.4 | 79.1 | 89.7 | `local` | `StationEdit.TryApplyCells` (7 ms) |
| 4 | `room:toilet` | Restroom Zone (卫生间) | room | drag | 29.5 | 32.4 | 61.7 | 80.5 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 5 | `room:office` | Office Room Zone (办公区) | room | drag | 30.4 | 33.9 | 80.6 | 88.9 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 6 | `zone:unpaid` | Unpaid Zone (非付费区) | zone | drag | 33.4 | 37.2 | 90.1 | 70.8 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 7 | `zone:paid` | Paid Zone (付费区) | zone | drag | 31.4 | 34.5 | 68.1 | 85.7 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 8 | `zone:none` | Erase Zone (无分区) | zone | drag | 29.2 | 32.7 | 40.5 | 41.5 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 9 | `block` | Block (方块) | structural | tap | 34.5 | 36.5 | 677.3 | 733.7 | `local` | `StationEdit.CellFinish` (22 ms) |
| 10 | `block/auto-walls` | Floor + Auto-Walls (自动墙) | structural | tap-hold | 36.7 | 37.1 | 923.8 | 810.9 | `local` | `StationEdit.CellFinish` (25 ms) |
| 11 | `wall` | Wall Column 4m (墙) | structural | tap | 36.3 | 37.7 | 684.5 | 761.7 | `local` | `StationEdit.CellFinish` (23 ms) |
| 12 | `half-wall` | Half Wall (半墙) | structural | tap | 34.2 | 36.5 | 488.6 | 546.7 | `local` | `StationEdit.CellFinish` (22 ms) |
| 13 | `half-corner` | Half Wall Corner (半墙角) | structural | tap | 36.2 | 36.0 | 516.3 | 488.4 | `local` | `StationEdit.CellFinish` (24 ms) |
| 14 | `tri-upper` | Upper Wedge (三角上) | structural | tap | 34.6 | 38.9 | 553.7 | 607.4 | `local` | `StationEdit.CellFinish` (23 ms) |
| 15 | `tri-lower` | Lower Wedge (三角下) | structural | tap | 34.8 | 35.5 | 479.1 | 514.3 | `local` | `StationEdit.CellFinish` (22 ms) |
| 16 | `suspended-ceiling` | Suspended Ceiling (吊顶) | structural | tap | 36.5 | 36.1 | 631.0 | 503.9 | `local` | `StationEdit.CellFinish` (23 ms) |
| 17 | `platform` | Platform Track (站台轨道) | rail | tap | 178.5 | 194.4 | 576.4 | 637.7 | `local` | `StationEdit.StageLocalWorld` (70 ms) |
| 18 | `tunnel` | Tunnel Extension (隧道) | rail | tap | 171.6 | 152.2 | 681.4 | 482.0 | `local` | `StationEdit.CommitLocalWorld` (71 ms) |
| 19 | `bridge` | Railway Bridge (轨道桥) | rail | tap | 124.7 | 127.0 | 524.7 | 443.8 | `local` | `StationEdit.CommitLocalWorld` (66 ms) |
| 20 | `pillar-slim` | Slim Pillar (细柱) | structural | tap | 20.1 | 26.9 | 153.8 | 133.9 | `local` | `StationEdit.CellFinish` (17 ms) |
| 21 | `pillar-thick` | Thick Pillar (粗柱) | structural | tap | 19.1 | 20.9 | 141.2 | 149.9 | `local` | `StationEdit.CellFinish` (16 ms) |
| 22 | `roof` | Roof Slab (屋顶板) | structural | tap | 36.1 | 37.9 | 260.8 | 197.9 | `local` | `StationEdit.StageLocalWorld` (18 ms) |
| 23 | `roof-shell` | Roof Shell (无桁架屋顶) | structural | tap | 35.0 | 37.8 | 281.5 | 230.7 | `local` | `StationEdit.StageLocalWorld` (18 ms) |
| 24 | `roof-truss` | Roof Truss (桁架屋顶) | structural | tap | 36.1 | 37.7 | 272.4 | 249.6 | `local` | `StationEdit.StageLocalWorld` (19 ms) |
| 25 | `roof-tapered` | Roof Tapered Truss (锥形桁架) | structural | tap | 37.4 | 39.1 | 254.9 | 207.0 | `local` | `StationEdit.StageLocalWorld` (18 ms) |
| 26 | `roof-canopy` | Roof Column Canopy (雨棚) | structural | tap | 35.2 | 40.4 | 188.5 | 167.7 | `local` | `StationEdit.StageLocalWorld` (17 ms) |
| 27 | `gate` | Fare Gate Old (旧闸机) | equipment | tap | 24.3 | 25.7 | 153.7 | 155.0 | `local` | `StationEdit.CellFinish` (19 ms) |
| 28 | `gate-new` | Fare Gate New (新闸机) | equipment | tap | 23.7 | 25.4 | 139.1 | 156.3 | `local` | `StationEdit.CellFinish` (19 ms) |
| 29 | `fence` | Glass Fence (玻璃围栏) | equipment | tap | 19.8 | 21.4 | 129.6 | 127.8 | `local` | `StationEdit.CellFinish` (16 ms) |
| 30 | `fence-gate` | Fence Door (围栏门) | equipment | tap | 19.8 | 21.6 | 135.2 | 140.8 | `local` | `StationEdit.CellFinish` (16 ms) |
| 31 | `fence-steel-blue` | Blue Steel Fence (蓝钢围栏) | equipment | tap | 20.0 | 22.2 | 132.1 | 121.4 | `local` | `StationEdit.CellFinish` (17 ms) |
| 32 | `fence-iron` | Iron Fence (铁艺围栏) | equipment | tap | 22.1 | 24.3 | 137.4 | 116.8 | `local` | `StationEdit.CellFinish` (19 ms) |
| 33 | `escalator` | Escalator (扶梯) | equipment | tap | 55.3 | 56.7 | 299.4 | 362.8 | `local` | `StationEdit.StageLocalWorld` (23 ms) |
| 34 | `walkway` | Moving Walkway (自动步道) | equipment | tap | 38.3 | 43.7 | 175.6 | 158.8 | `local` | `StationEdit.StageLocalWorld` (13 ms) |
| 35 | `lift` | Lift / Elevator (电梯) | equipment | tap | 53.3 | 61.2 | 237.2 | 242.1 | `local` | `StationEdit.StageLocalWorld` (17 ms) |
| 36 | `stair-straight` | Straight Stairs (直跑楼梯) | equipment | tap | 42.0 | 47.1 | 358.3 | 304.7 | `local` | `StationEdit.StageLocalWorld` (19 ms) |
| 37 | `stair-block` | Stair Block (楼梯块) | equipment | tap | 40.3 | 42.7 | 148.2 | 127.1 | `local` | `StationEdit.StageLocalWorld` (20 ms) |
| 38 | `stair-left90` | Turning Stairs 90° (左转楼梯) | equipment | tap | 46.6 | 44.5 | 351.8 | 325.4 | `local` | `StationEdit.StageLocalWorld` (22 ms) |
| 39 | `exit` | Covered Exit (有棚出入口) | equipment | tap | 58.1 | 43.5 | 271.4 | 266.7 | `local` | `StationEdit.StageLocalInstall` (22 ms) |
| 40 | `exit-doorway-1` | Ground Doorway Exit (地面出入口) | equipment | tap | _refused_ | _refused_ | 455.7 | 356.8 | `refused` | — |
| 41 | `exit-virtual` | Virtual Exit (虚拟出入口) | equipment | tap | 22.4 | 26.8 | 304.3 | 308.5 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 42 | `sign-ceiling` | Overhead Sign (吊挂指示牌) | decor-ceiling | tap | 27.2 | 29.0 | 108.1 | 100.9 | `local` | `StationEdit.CellFinish` (17 ms) |
| 43 | `tv` | Single Ceiling TV (单面电视) | decor-ceiling | tap | 12.3 | 14.5 | 137.2 | 150.9 | `local` | `StationEdit.CellFinish` (9 ms) |
| 44 | `tv-double` | Double Ceiling TV (双面电视) | decor-ceiling | tap | 12.2 | 13.1 | 159.1 | 121.7 | `local` | `StationEdit.CellFinish` (8 ms) |
| 45 | `monitor-ceiling` | Ceiling Monitor (吊顶显示器) | decor-ceiling | tap | 21.0 | 24.1 | 109.2 | 109.3 | `local` | `StationEdit.CellFinish` (9 ms) |
| 46 | `clock` | Analogue Clock (指针时钟) | decor-ceiling | tap | 63.1 | 64.0 | 123.4 | 106.9 | `local` | `StationEdit.CellFinish` (58 ms) |
| 47 | `clock-digital` | Digital Clock (数字时钟) | decor-ceiling | tap | 58.6 | 69.0 | 128.5 | 108.6 | `local` | `StationEdit.CellFinish` (55 ms) |
| 48 | `cctv` | Bullet CCTV (枪机监控) | decor-ceiling | tap | 12.7 | 15.9 | 124.0 | 109.7 | `local` | `StationEdit.CellFinish` (9 ms) |
| 49 | `cctv-ptz` | PTZ CCTV (球机监控) | decor-ceiling | tap | 12.5 | 15.4 | 113.0 | 105.1 | `local` | `StationEdit.CellFinish` (9 ms) |
| 50 | `cctv-dome` | Dome CCTV (半球监控) | decor-ceiling | tap | 12.4 | 14.7 | 111.0 | 111.7 | `local` | `StationEdit.CellFinish` (9 ms) |
| 51 | `light-circular` | Circular Light (圆灯) | decor-ceiling | tap | 48.4 | 37.0 | 133.1 | 116.3 | `local` | `StationEdit.CellFinish` (31 ms) |
| 52 | `light-rectangular` | Strip Light (条灯) | decor-ceiling | tap | 33.5 | 34.1 | 108.1 | 118.2 | `local` | `StationEdit.CellFinish` (16 ms) |
| 53 | `vent` | Ceiling Vent (通风口) | decor-ceiling | tap | 9.6 | 11.7 | 125.2 | 103.1 | `local` | `StationEdit.CellFinish` (6 ms) |
| 54 | `hanger-roof` | Roof Hanger (吊顶挂架) | decor-ceiling | tap | 12.5 | 14.3 | 131.2 | 134.9 | `local` | `StationEdit.CellFinish` (9 ms) |
| 55 | `sign-wall` | Wall Sign (壁挂指示牌) | decor-wall | tap | 20.3 | 21.3 | 120.7 | 113.7 | `local` | `StationEdit.CellFinish` (11 ms) |
| 56 | `billboard-wide` | Billboard 16:9 (广告牌) | decor-wall | tap | 9.1 | 11.4 | 108.4 | 123.9 | `local` | `StationEdit.CellFinish` (7 ms) |
| 57 | `billboard-16x9-4m` | Large Billboard 4m (大型广告牌) | decor-wall | tap | 10.5 | 12.7 | 215.9 | 178.7 | `local` | `StationEdit.CellFinish` (7 ms) |
| 58 | `glass-2x2` | Wall Glass 2×2 (玻璃板) | decor-wall | tap | 9.9 | 11.0 | 154.7 | 154.4 | `local` | `StationEdit.CellFinish` (6 ms) |
| 59 | `calligraphy-wei-h` | Station Name Calligraphy (站名书法) | decor-wall | tap | 10.0 | 10.5 | 120.1 | 137.9 | `local` | `StationEdit.CellFinish` (7 ms) |
| 60 | `linemap-wall` | Wall Network Map (壁挂线网图) | decor-wall | tap | 9.4 | 10.7 | 144.9 | 151.8 | `local` | `StationEdit.CellFinish` (7 ms) |
| 61 | `monitor-wall` | Wall Monitor (壁挂显示器) | decor-wall | tap | 23.3 | 22.8 | 157.0 | 113.6 | `local` | `StationEdit.CellFinish` (10 ms) |
| 62 | `urinal` | Urinal (小便池) | decor-wall | tap | 18.9 | 10.1 | 131.1 | 127.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 63 | `mirror` | Wall Mirror 2×2 (壁挂镜) | decor-wall | tap | 10.5 | 11.8 | 139.2 | 138.2 | `local` | `StationEdit.CellFinish` (7 ms) |
| 64 | `tvm` | Ticket Machine (售票机) | decor-floor | tap | 20.6 | 25.5 | 143.8 | 131.5 | `local` | `StationEdit.CellFinish` (17 ms) |
| 65 | `vending` | Vending Machine (自动售货机) | decor-floor | tap | 20.1 | 24.5 | 170.6 | 132.1 | `local` | `StationEdit.CellFinish` (16 ms) |
| 66 | `vending-wide` | Wide Vending Machine (宽幅售货机) | decor-floor | tap | 21.4 | 25.9 | 153.7 | 152.3 | `local` | `StationEdit.CellFinish` (18 ms) |
| 67 | `atm` | ATM Machine (自动取款机) | decor-floor | tap | 20.0 | 28.3 | 114.1 | 157.0 | `local` | `StationEdit.CellFinish` (16 ms) |
| 68 | `xray-scanner` | X-Ray Baggage Scanner (安检机) | decor-floor | tap | 22.2 | 25.0 | 141.3 | 161.5 | `local` | `StationEdit.CellFinish` (17 ms) |
| 69 | `metal-detector` | Metal Detector Arch (安检门) | decor-floor | tap | 21.7 | 24.9 | 145.9 | 136.9 | `local` | `StationEdit.CellFinish` (17 ms) |
| 70 | `hanger-post` | Post Hanger (立柱挂架) | decor-floor | tap | 21.4 | 24.7 | 138.9 | 127.5 | `local` | `StationEdit.CellFinish` (18 ms) |
| 71 | `electrical-cabinet` | Equipment Cabinet (设备柜) | decor-floor | tap | 20.6 | 24.4 | 116.1 | 127.0 | `local` | `StationEdit.CellFinish` (16 ms) |
| 72 | `tactile-guide` | Tactile Guide (行进盲道) | decor-floor | tap | 12.4 | 15.0 | 126.1 | 125.6 | `local` | `StationEdit.CellFinish` (9 ms) |
| 73 | `tactile-warning` | Tactile Warning (提示盲道) | decor-floor | tap | 12.0 | 14.4 | 133.9 | 138.4 | `local` | `StationEdit.CellFinish` (9 ms) |
| 74 | `tactile-warning-strip` | Tactile Warning Strip (条状盲道) | decor-floor | tap | 11.7 | 13.1 | 150.4 | 151.4 | `local` | `StationEdit.CellFinish` (9 ms) |
| 75 | `floor-mark-boarding` | Boarding Arrows (候车箭头) | decor-floor | tap | 12.9 | 13.2 | 134.2 | 108.3 | `local` | `StationEdit.CellFinish` (10 ms) |
| 76 | `floor-mark-waiting` | Queue Lines (排队线) | decor-floor | tap | 13.1 | 17.1 | 142.0 | 119.9 | `local` | `StationEdit.CellFinish` (9 ms) |
| 77 | `floor-mark-direction` | Direction Guide (方向指引) | decor-floor | tap | 12.0 | 13.9 | 120.2 | 127.4 | `local` | `StationEdit.CellFinish` (8 ms) |
| 78 | `bench-steel-1` | Steel Bench (不锈钢座椅) | decor-floor | tap | 19.6 | 28.4 | 133.2 | 118.3 | `local` | `StationEdit.CellFinish` (16 ms) |
| 79 | `bench-wood-1` | Wooden Bench (木座椅) | decor-floor | tap | 19.5 | 25.5 | 119.7 | 216.7 | `local` | `StationEdit.CellFinish` (16 ms) |
| 80 | `shelf-dark-tall` | Tall Retail Shelf (高货架) | decor-floor | tap | 21.7 | 40.2 | 151.2 | 181.2 | `local` | `StationEdit.CellFinish` (18 ms) |
| 81 | `shelf-cooler` | Cooler Shelf (冷柜货架) | decor-floor | tap | 21.0 | 30.6 | 141.3 | 156.9 | `local` | `StationEdit.CellFinish` (17 ms) |
| 82 | `desk` | Office Desk (办公桌) | decor-floor | tap | 11.8 | 13.6 | 183.3 | 157.0 | `local` | `StationEdit.CellFinish` (8 ms) |
| 83 | `checkout` | Shop Checkout (收银台) | decor-floor | tap | 19.9 | 25.5 | 133.4 | 153.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 84 | `checkout-cafe-pastry` | Cafe Pastry Counter (烘焙柜台) | decor-floor | tap | 19.4 | 42.9 | 153.2 | 135.0 | `local` | `StationEdit.CellFinish` (16 ms) |
| 85 | `cubicle` | Toilet Cubicle (厕所隔间) | decor-floor | tap | 20.0 | 26.6 | 159.9 | 156.4 | `local` | `StationEdit.CellFinish` (17 ms) |
| 86 | `cubicle-toilet` | Standalone Toilet (独立马桶) | decor-floor | tap | 19.9 | 28.2 | 169.4 | 132.7 | `local` | `StationEdit.CellFinish` (17 ms) |
| 87 | `sink` | Restroom Sink (洗手池) | decor-floor | tap | 20.9 | 26.5 | 144.1 | 128.6 | `local` | `StationEdit.CellFinish` (17 ms) |
| 88 | `bin` | Trash Bin (垃圾桶) | decor-floor | tap | 10.9 | 24.3 | 127.8 | 123.3 | `local` | `StationEdit.CellFinish` (7 ms) |
| 89 | `extinguisher` | Fire Cabinet (灭火器箱) | decor-floor | tap | 10.3 | 11.7 | 122.3 | 121.4 | `local` | `StationEdit.CellFinish` (7 ms) |
| 90 | `curtain-wall` | Glass Curtain Wall (玻璃幕墙) | decor-floor | tap | 19.6 | 27.2 | 163.8 | 137.5 | `local` | `StationEdit.CellFinish` (16 ms) |
| 91 | `psd-end` | PSD End Door (屏蔽端门) | decor-floor | tap | 19.1 | 27.2 | 128.4 | 114.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 92 | `psd-end-cover` | PSD Screen Cover (屏蔽门盖板) | decor-floor | tap | _refused_ | _refused_ | 147.0 | 133.0 | `refused` | — |
| 93 | `rail-signal` | Rail Signal (信号机) | decor-floor | tap | 11.5 | 25.3 | 153.0 | 146.3 | `local` | `StationEdit.CellFinish` (7 ms) |
| 94 | `linemap-stand` | Standing Network Map (立式线网图) | decor-floor | tap | 10.1 | 12.4 | 141.0 | 138.1 | `local` | `StationEdit.CellFinish` (7 ms) |
| 95 | `door-steel-1` | Steel Doorway (不锈钢门) | decor-floor | tap | 22.5 | 28.7 | 119.3 | 125.0 | `local` | `StationEdit.CellFinish` (19 ms) |
| 96 | `noise-barrier` | Noise Barrier (全高声屏障) | decor-floor | tap | 19.4 | 48.9 | 137.1 | 161.2 | `local` | `StationEdit.CellFinish` (16 ms) |
| 97 | `sidewalk` | Sidewalk Tile (人行道) | decor-outdoor | tap | 32.3 | 29.4 | 195.5 | 153.5 | `local` | `StationEdit.CommitLocalWorld` (16 ms) |
| 98 | `lawn` | Lawn Tile (草坪) | decor-outdoor | tap | 28.8 | 31.8 | 146.9 | 147.8 | `local` | `StationEdit.StageLocalWorld` (13 ms) |
| 99 | `lawn-striped` | Striped Lawn Tile (条纹草坪) | decor-outdoor | tap | 26.6 | 27.9 | 148.7 | 164.7 | `local` | `StationEdit.StageLocalWorld` (12 ms) |
| 100 | `tree` | Street Tree (行道树) | decor-outdoor | tap | 9.3 | 11.4 | 138.1 | 141.0 | `local` | `StationEdit.CellFinish` (7 ms) |
| 101 | `road` | Road Segment 14m (道路) | decor-outdoor | drag | 136.8 | 123.0 | 405.3 | 448.0 | `local` | `StationEdit.StageLocalWorld` (46 ms) |
| 102 | `traffic-light` | Traffic Light (红绿灯) | decor-outdoor | tap | 10.6 | 14.6 | 128.7 | 122.9 | `local` | `StationEdit.CellFinish` (7 ms) |
| 103 | `ac-unit` | Outdoor AC Unit (空调外机) | decor-outdoor | tap | 18.2 | 23.5 | 124.1 | 154.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 104 | `guidepost` | Wayfinding Post (导向柱) | decor-outdoor | tap | 9.7 | 13.1 | 121.3 | 147.3 | `local` | `StationEdit.CellFinish` (7 ms) |
| 105 | `busstop-short` | Bus Stop Shelter (公交站) | decor-outdoor | tap | 10.6 | 12.4 | 380.5 | 420.2 | `local` | `StationEdit.CellFinish` (8 ms) |
| 106 | `cctv-post` | Outdoor Post CCTV (立柱监控) | decor-outdoor | tap | 11.7 | 14.9 | 119.3 | 121.1 | `local` | `StationEdit.CellFinish` (9 ms) |
| 107 | `court-pickleball` | Pickleball Court (匹克球场) | decor-outdoor | tap | 22.9 | 32.9 | 174.8 | 171.8 | `local` | `StationEdit.CellFinish` (21 ms) |
| 108 | `court-divider` | Court Divider Net (球场分隔网) | decor-outdoor | tap | 16.8 | 27.3 | 129.3 | 105.2 | `local` | `StationEdit.CellFinish` (15 ms) |

## Complete 108-Object Movement & Pick Latency Matrix (ms, Click → Picked / Relocated / Rendered)

_Format: `Move Pick` = Unity `Host Ack / React UI Adopt` or Web `Render End / Presented`; `Move Drop` = +1 m east relocation commit (`hostPresentMs` on Unity, `clickToFirstRenderEndMs` on Web; `n/a` when non-movable); `Eye/Sel` = Eyedropper/Select pick._

| # | Object ID | Category | Unity Exe 0× Move Pick | Unity Exe 0× Move Drop | Unity Exe 0× Eye/Sel | Unity Exe 1× Move Pick | Unity Exe 1× Move Drop | Unity Exe 1× Eye/Sel | Web 0× Move Pick | Web 0× Move Drop | Web 0× Eye/Sel | Web 1× Move Pick | Web 1× Move Drop | Web 1× Eye/Sel |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `room:ticket` | room | n/a | n/a | 7.7 / 93.7 | n/a | n/a | 10.4 / 46.9 | n/a | n/a | 41.7 / 126.0 | n/a | n/a | 42.6 / 141.0 |
| 2 | `room:info` | room | n/a | n/a | 9.9 / 45.3 | n/a | n/a | 8.7 / 49.5 | n/a | n/a | 39.4 / 140.9 | n/a | n/a | 38.8 / 147.1 |
| 3 | `room:store` | room | n/a | n/a | 15.1 / 40.7 | n/a | n/a | 7.8 / 47.1 | n/a | n/a | 119.7 / 181.3 | n/a | n/a | 97.1 / 164.7 |
| 4 | `room:toilet` | room | n/a | n/a | 9.7 / 47.2 | n/a | n/a | 14.3 / 47.9 | n/a | n/a | 83.0 / 154.1 | n/a | n/a | 92.9 / 173.0 |
| 5 | `room:office` | room | n/a | n/a | 10.7 / 46.2 | n/a | n/a | 17.0 / 41.4 | n/a | n/a | 100.2 / 206.6 | n/a | n/a | 86.4 / 172.9 |
| 6 | `zone:unpaid` | zone | n/a | n/a | 8.0 / 45.2 | n/a | n/a | 10.8 / 45.6 | n/a | n/a | 162.6 / 221.4 | n/a | n/a | 187.8 / 246.6 |
| 7 | `zone:paid` | zone | n/a | n/a | 9.7 / 46.8 | n/a | n/a | 13.6 / 39.1 | n/a | n/a | 84.4 / 162.0 | n/a | n/a | 97.2 / 208.0 |
| 8 | `zone:none` | zone | n/a | n/a | 12.0 / 46.5 | n/a | n/a | 12.5 / 47.9 | n/a | n/a | 94.4 / 159.9 | n/a | n/a | 92.5 / 195.4 |
| 9 | `block` | structural | n/a | n/a | 12.2 / 45.1 | n/a | n/a | 15.5 / 48.8 | n/a | n/a | 40.5 / 120.3 | n/a | n/a | 106.9 / 196.5 |
| 10 | `block/auto-walls` | structural | n/a | n/a | 14.0 / 50.7 | n/a | n/a | 11.6 / 46.8 | n/a | n/a | 28.5 / 95.8 | n/a | n/a | 39.9 / 123.6 |
| 11 | `wall` | structural | n/a | n/a | 12.9 / 48.8 | n/a | n/a | 8.4 / 45.8 | n/a | n/a | 64.5 / 136.2 | n/a | n/a | 42.9 / 145.1 |
| 12 | `half-wall` | structural | n/a | n/a | 9.8 / 48.0 | n/a | n/a | 12.3 / 46.6 | n/a | n/a | 82.6 / 174.4 | n/a | n/a | 82.4 / 188.3 |
| 13 | `half-corner` | structural | n/a | n/a | 14.8 / 51.0 | n/a | n/a | 7.2 / 48.1 | n/a | n/a | 74.1 / 153.5 | n/a | n/a | 72.9 / 164.9 |
| 14 | `tri-upper` | structural | n/a | n/a | 9.9 / 45.9 | n/a | n/a | 8.6 / 46.1 | n/a | n/a | 107.6 / 196.7 | n/a | n/a | 73.3 / 143.2 |
| 15 | `tri-lower` | structural | n/a | n/a | 7.6 / 43.9 | n/a | n/a | 15.8 / 37.8 | n/a | n/a | 73.7 / 133.7 | n/a | n/a | 76.3 / 165.8 |
| 16 | `suspended-ceiling` | structural | n/a | n/a | 17.5 / 48.6 | n/a | n/a | 7.0 / 46.0 | n/a | n/a | 44.4 / 114.5 | n/a | n/a | 40.6 / 117.9 |
| 17 | `platform` | rail | n/a | n/a | 7.5 / 46.6 | n/a | n/a | 7.7 / 47.6 | n/a | n/a | 74.4 / 176.1 | n/a | n/a | 68.9 / 177.3 |
| 18 | `tunnel` | rail | n/a | n/a | 7.7 / 47.3 | n/a | n/a | 9.5 / 45.9 | n/a | n/a | 76.1 / 188.3 | n/a | n/a | 92.6 / 209.9 |
| 19 | `bridge` | rail | n/a | n/a | 7.8 / 45.6 | n/a | n/a | 8.9 / 45.6 | n/a | n/a | 57.3 / 93.1 | n/a | n/a | 49.3 / 147.9 |
| 20 | `pillar-slim` | structural | 9.2 / 45.7 | 24.9 | 7.9 / 51.6 | 10.5 / 46.5 | 28.5 | 8.7 / 47.3 | 132.0 / 202.0 | 170.8 | 68.6 / 135.3 | 100.8 / 194.0 | 132.2 | 39.1 / 153.2 |
| 21 | `pillar-thick` | structural | 11.7 / 37.7 | 25.5 | 17.5 / 45.9 | 14.7 / 35.8 | 29.4 | 17.7 / 47.6 | 140.7 / 228.6 | 159.0 | 40.1 / 173.9 | 123.3 / 212.8 | 138.8 | 45.6 / 139.2 |
| 22 | `roof` | structural | n/a | n/a | 28.3 / 60.4 | n/a | n/a | 27.0 / 63.7 | n/a | n/a | 85.0 / 202.0 | n/a | n/a | 69.4 / 151.4 |
| 23 | `roof-shell` | structural | n/a | n/a | 23.9 / 55.3 | n/a | n/a | 22.9 / 51.2 | n/a | n/a | 78.4 / 189.4 | n/a | n/a | 75.4 / 166.1 |
| 24 | `roof-truss` | structural | n/a | n/a | 23.1 / 45.5 | n/a | n/a | 23.0 / 46.7 | n/a | n/a | 70.0 / 175.1 | n/a | n/a | 53.9 / 162.0 |
| 25 | `roof-tapered` | structural | n/a | n/a | 7.9 / 46.1 | n/a | n/a | 17.8 / 47.2 | n/a | n/a | 76.5 / 159.3 | n/a | n/a | 62.6 / 158.5 |
| 26 | `roof-canopy` | structural | n/a | n/a | 6.9 / 46.4 | n/a | n/a | 16.7 / 78.1 | n/a | n/a | 62.7 / 128.2 | n/a | n/a | 69.5 / 143.6 |
| 27 | `gate` | equipment | 13.6 / 52.8 | 30.1 | 8.8 / 49.9 | 16.2 / 50.4 | 32.9 | 9.1 / 48.3 | 130.2 / 210.5 | 200.8 | 135.2 / 225.5 | 138.2 / 218.1 | 164.9 | 87.0 / 171.2 |
| 28 | `gate-new` | equipment | 13.2 / 46.7 | 30.9 | 12.7 / 53.2 | 10.2 / 46.5 | 44.5 | 10.9 / 52.0 | 146.5 / 240.8 | 153.7 | 68.7 / 175.3 | 122.5 / 220.0 | 182.4 | 62.1 / 178.1 |
| 29 | `fence` | equipment | 9.0 / 40.2 | 25.7 | 8.9 / 46.5 | 12.9 / 47.8 | 29.2 | 9.8 / 49.4 | 96.7 / 180.9 | 150.3 | 51.0 / 136.8 | 97.7 / 176.0 | 163.6 | 45.6 / 114.9 |
| 30 | `fence-gate` | equipment | 17.1 / 41.6 | 24.5 | 6.5 / 51.1 | 10.1 / 45.8 | 29.5 | 7.5 / 47.7 | 89.1 / 167.9 | 134.2 | 44.7 / 117.5 | 101.9 / 218.4 | 134.2 | 50.6 / 114.4 |
| 31 | `fence-steel-blue` | equipment | 13.9 / 49.5 | 26.8 | 18.2 / 46.5 | 10.3 / 43.2 | 29.0 | 6.2 / 46.2 | 90.5 / 161.9 | 116.9 | 49.3 / 149.5 | 113.7 / 207.1 | 160.4 | 39.5 / 135.4 |
| 32 | `fence-iron` | equipment | 11.3 / 44.9 | 25.7 | 6.6 / 45.6 | 15.9 / 52.3 | 33.6 | 9.7 / 46.5 | 96.3 / 174.2 | 164.2 | 51.2 / 178.2 | 113.7 / 194.4 | 134.2 | 43.9 / 118.2 |
| 33 | `escalator` | equipment | 11.3 / 46.9 | 68.7 | 9.6 / 46.6 | 11.2 / 60.9 | 62.2 | 9.3 / 50.6 | 130.2 / 217.1 | 333.1 | 62.5 / 154.5 | 123.7 / 212.1 | 314.4 | 71.4 / 150.0 |
| 34 | `walkway` | equipment | 10.9 / 43.3 | 47.5 | 11.3 / 46.5 | 11.9 / 51.1 | 49.6 | 11.3 / 45.8 | 173.7 / 262.5 | 189.5 | 74.6 / 181.5 | 163.3 / 242.5 | 180.7 | 52.6 / 114.5 |
| 35 | `lift` | equipment | n/a | n/a | 15.9 / 45.1 | n/a | n/a | 7.8 / 46.4 | n/a | n/a | 57.7 / 134.4 | n/a | n/a | 55.1 / 164.6 |
| 36 | `stair-straight` | equipment | 8.8 / 43.2 | 70.4 | 7.4 / 47.3 | 10.7 / 50.4 | 49.6 | 10.5 / 55.0 | 116.8 / 204.9 | 361.2 | 51.3 / 144.9 | 118.3 / 224.5 | 502.9 | 65.4 / 159.3 |
| 37 | `stair-block` | equipment | 15.0 / 48.7 | 45.5 | 6.8 / 78.5 | 13.0 / 35.4 | 52.5 | 8.2 / 45.8 | 92.6 / 188.4 | 158.0 | 69.9 / 130.5 | 98.6 / 175.5 | 160.9 | 48.8 / 155.1 |
| 38 | `stair-left90` | equipment | 13.5 / 47.5 | 46.3 | 18.1 / 62.4 | 12.4 / 46.5 | 51.6 | 8.6 / 46.2 | 116.2 / 233.7 | 273.4 | 52.5 / 164.5 | 140.8 / 231.1 | 326.5 | 55.2 / 139.5 |
| 39 | `exit` | equipment | 13.7 / 63.1 | 47.7 | 11.5 / 54.3 | 17.7 / 52.8 | 51.5 | 10.0 / 45.2 | 112.2 / 202.8 | 295.0 | 55.7 / 130.5 | 117.0 / 237.4 | 295.9 | 51.9 / 160.8 |
| 40 | `exit-doorway-1` | equipment | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 118.8 / 201.9 | 317.0 | 40.2 / 119.1 | 103.5 / 181.9 | 323.2 | 47.4 / 107.2 |
| 41 | `exit-virtual` | equipment | 10.4 / 44.5 | 27.3 | 7.5 / 51.5 | 11.3 / 47.8 | 33.5 | 11.2 / 49.8 | 142.0 / 232.3 | 285.2 | 74.1 / 228.3 | 124.8 / 230.3 | 301.5 | 69.3 / 170.2 |
| 42 | `sign-ceiling` | decor-ceiling | 9.9 / 48.6 | 29.7 | 8.4 / 47.5 | 13.3 / 48.9 | 31.3 | 9.1 / 49.3 | 107.3 / 189.4 | 130.0 | 129.5 / 219.4 | 115.4 / 202.2 | 122.5 | 130.2 / 197.5 |
| 43 | `tv` | decor-ceiling | 13.2 / 47.1 | 14.5 | 8.4 / 47.1 | 15.2 / 50.3 | 17.2 | 9.3 / 50.0 | 145.7 / 256.4 | 125.1 | 44.7 / 139.4 | 144.3 / 203.3 | 133.2 | 83.5 / 178.9 |
| 44 | `tv-double` | decor-ceiling | 13.2 / 46.6 | 16.5 | 8.1 / 50.3 | 10.4 / 46.7 | 18.5 | 7.9 / 45.6 | 138.8 / 214.4 | 123.3 | 40.1 / 132.0 | 126.1 / 209.5 | 124.6 | 64.5 / 266.7 |
| 45 | `monitor-ceiling` | decor-ceiling | 15.9 / 50.1 | 22.6 | 9.3 / 49.4 | 13.4 / 48.7 | 22.8 | 13.7 / 44.0 | 126.1 / 207.6 | 105.8 | 119.9 / 206.1 | 118.1 / 187.7 | 109.1 | 62.4 / 143.3 |
| 46 | `clock` | decor-ceiling | 12.8 / 46.4 | 67.4 | 13.6 / 51.2 | 9.0 / 46.0 | 71.6 | 9.3 / 47.1 | 149.7 / 229.7 | 128.0 | 52.6 / 147.8 | 120.3 / 203.9 | 124.1 | 57.5 / 144.1 |
| 47 | `clock-digital` | decor-ceiling | 16.5 / 38.6 | 66.5 | 8.0 / 44.1 | 14.4 / 47.0 | 76.8 | 11.0 / 46.7 | 151.1 / 236.1 | 124.3 | 48.4 / 137.4 | 150.0 / 240.0 | 115.8 | 142.7 / 235.4 |
| 48 | `cctv` | decor-ceiling | 13.3 / 47.5 | 17.9 | 9.0 / 45.9 | 8.0 / 45.7 | 18.8 | 18.5 / 49.3 | 225.9 / 328.3 | 127.4 | 52.0 / 115.4 | 118.0 / 192.6 | 117.3 | 50.9 / 153.5 |
| 49 | `cctv-ptz` | decor-ceiling | 7.1 / 43.7 | 16.7 | 9.8 / 47.0 | 14.6 / 47.8 | 19.4 | 8.8 / 50.2 | 116.5 / 198.6 | 124.9 | 49.8 / 147.5 | 114.6 / 195.8 | 144.4 | 42.2 / 116.9 |
| 50 | `cctv-dome` | decor-ceiling | 10.2 / 47.0 | 17.3 | 6.6 / 45.5 | 14.5 / 38.9 | 17.9 | 6.7 / 46.9 | 113.4 / 207.9 | 108.4 | 52.7 / 135.6 | 95.8 / 185.7 | 123.3 | 50.4 / 172.7 |
| 51 | `light-circular` | decor-ceiling | 11.8 / 37.1 | 38.8 | 18.4 / 47.6 | 14.2 / 65.0 | 37.5 | 18.8 / 48.9 | 89.8 / 186.7 | 126.1 | 150.1 / 237.7 | 123.9 / 198.9 | 123.8 | 47.1 / 139.8 |
| 52 | `light-rectangular` | decor-ceiling | 9.5 / 45.9 | 35.6 | 7.9 / 53.7 | 15.3 / 48.3 | 37.7 | 9.2 / 55.0 | 95.9 / 189.3 | 112.2 | 49.3 / 134.3 | 130.1 / 208.1 | 98.8 | 44.5 / 183.6 |
| 53 | `vent` | decor-ceiling | 12.8 / 46.9 | 15.0 | 12.6 / 52.8 | 16.3 / 51.9 | 16.1 | 16.0 / 46.8 | 90.0 / 152.5 | 124.0 | 57.7 / 127.4 | 96.0 / 170.8 | 146.6 | 142.1 / 226.4 |
| 54 | `hanger-roof` | decor-ceiling | 13.3 / 46.8 | 24.5 | 18.3 / 53.4 | 16.1 / 61.2 | 25.1 | 11.1 / 44.8 | n/a | n/a | 133.7 / 264.0 | n/a | n/a | 173.0 / 274.0 |
| 55 | `sign-wall` | decor-wall | 8.8 / 44.3 | 24.3 | 9.2 / 47.1 | 13.1 / 49.6 | 34.0 | 9.1 / 49.5 | 115.7 / 169.2 | 150.2 | 34.6 / 134.5 | 101.5 / 197.2 | 114.7 | 41.3 / 117.9 |
| 56 | `billboard-wide` | decor-wall | 12.2 / 51.1 | 13.8 | 13.0 / 53.8 | 14.6 / 49.7 | 14.4 | 9.3 / 47.7 | 93.1 / 158.1 | 104.1 | 35.1 / 104.8 | 112.2 / 192.7 | 115.4 | 34.4 / 118.3 |
| 57 | `billboard-16x9-4m` | decor-wall | 16.2 / 49.7 | 12.6 | 7.2 / 59.9 | 11.4 / 50.0 | 14.4 | 10.3 / 54.2 | 199.5 / 254.8 | 141.4 | 33.9 / 98.3 | 201.1 / 282.5 | 128.7 | 40.4 / 130.3 |
| 58 | `glass-2x2` | decor-wall | 14.4 / 50.6 | 18.6 | 7.0 / 46.9 | 13.1 / 46.0 | 19.3 | 6.1 / 54.3 | 104.5 / 188.3 | 185.4 | 56.3 / 135.6 | 129.2 / 186.3 | 150.3 | 36.1 / 115.8 |
| 59 | `calligraphy-wei-h` | decor-wall | 12.3 / 45.2 | 13.1 | 6.6 / 49.3 | 10.9 / 46.8 | 13.8 | 17.6 / 46.6 | 139.6 / 206.6 | 135.5 | 34.8 / 117.9 | 170.1 / 248.8 | 117.8 | 29.1 / 120.5 |
| 60 | `linemap-wall` | decor-wall | 9.4 / 46.8 | 14.2 | 7.1 / 47.4 | 14.7 / 50.4 | 15.1 | 12.7 / 55.5 | 107.1 / 170.4 | 113.8 | 41.0 / 117.4 | 123.6 / 190.6 | 138.0 | 57.4 / 119.0 |
| 61 | `monitor-wall` | decor-wall | 16.3 / 39.7 | 27.0 | 8.2 / 45.7 | 15.2 / 49.7 | 35.4 | 7.7 / 51.0 | 116.0 / 179.2 | _refused_ | 106.5 / 190.0 | 116.8 / 211.4 | _refused_ | 261.3 / 289.8 |
| 62 | `urinal` | decor-wall | 13.3 / 46.6 | 14.3 | 6.1 / 46.5 | 15.7 / 48.0 | 14.5 | 7.5 / 46.3 | 123.3 / 196.9 | 154.6 | 34.6 / 113.6 | 156.2 / 247.7 | 145.5 | 43.3 / 112.8 |
| 63 | `mirror` | decor-wall | 8.9 / 46.4 | 13.3 | 7.8 / 44.9 | 12.6 / 46.0 | 15.8 | 5.8 / 49.9 | 131.9 / 205.9 | 114.9 | 51.4 / 129.2 | 146.9 / 214.9 | 129.1 | 42.8 / 138.0 |
| 64 | `tvm` | decor-floor | 10.7 / 46.4 | 25.4 | 6.5 / 50.1 | 11.5 / 46.6 | 32.5 | 8.0 / 48.7 | 91.7 / 170.9 | 145.7 | 43.1 / 151.8 | 117.1 / 226.2 | 171.7 | 128.1 / 216.3 |
| 65 | `vending` | decor-floor | 12.6 / 50.4 | 27.6 | 13.1 / 58.0 | 13.6 / 63.6 | 32.8 | 14.6 / 58.9 | 140.7 / 217.4 | 168.8 | 53.3 / 152.9 | 121.1 / 239.1 | 195.6 | 68.5 / 189.8 |
| 66 | `vending-wide` | decor-floor | 12.1 / 38.2 | 29.0 | 17.3 / 52.9 | 10.7 / 45.6 | 35.2 | 7.5 / 46.5 | 129.0 / 227.0 | 179.0 | 73.1 / 146.2 | 108.3 / 202.9 | 151.2 | 65.6 / 163.6 |
| 67 | `atm` | decor-floor | 12.7 / 47.0 | 27.0 | 19.0 / 47.4 | 11.1 / 44.5 | 34.9 | 16.0 / 58.6 | 89.3 / 190.1 | 146.5 | 52.1 / 164.4 | 89.7 / 160.1 | 122.0 | 39.9 / 135.8 |
| 68 | `xray-scanner` | decor-floor | 16.5 / 54.1 | 28.4 | 7.8 / 50.3 | 17.9 / 55.3 | 35.8 | 7.9 / 45.1 | 96.7 / 161.2 | 133.4 | 51.6 / 131.5 | 128.5 / 232.3 | 114.2 | 42.1 / 135.6 |
| 69 | `metal-detector` | decor-floor | 15.9 / 48.0 | 26.7 | 7.5 / 46.5 | 15.6 / 48.2 | 109.0 | 6.8 / 45.8 | 93.0 / 208.0 | 145.0 | 51.5 / 135.8 | 86.2 / 163.3 | 125.4 | 43.1 / 145.8 |
| 70 | `hanger-post` | decor-floor | 16.0 / 50.7 | 28.6 | 15.0 / 46.5 | 11.1 / 48.4 | 32.1 | 17.2 / 47.1 | 127.0 / 206.6 | 127.0 | 46.3 / 111.1 | 103.3 / 198.0 | 142.0 | 59.9 / 144.4 |
| 71 | `electrical-cabinet` | decor-floor | 8.8 / 44.8 | 26.9 | 7.0 / 45.5 | 12.8 / 49.7 | 31.6 | 15.2 / 52.6 | 97.9 / 199.1 | 161.9 | 45.0 / 143.6 | 93.7 / 189.9 | 153.7 | 51.7 / 125.3 |
| 72 | `tactile-guide` | decor-floor | 14.4 / 49.4 | 15.6 | 8.4 / 48.6 | 15.9 / 49.6 | 16.5 | 6.1 / 53.6 | 90.4 / 159.2 | 144.6 | 60.1 / 131.4 | 90.9 / 138.5 | 129.9 | 45.1 / 151.0 |
| 73 | `tactile-warning` | decor-floor | 11.2 / 45.0 | 16.3 | 8.1 / 51.4 | 16.3 / 47.9 | 17.1 | 5.2 / 60.6 | 115.7 / 195.3 | 119.8 | 48.1 / 104.1 | 103.8 / 199.7 | 124.1 | 51.0 / 147.0 |
| 74 | `tactile-warning-strip` | decor-floor | 16.1 / 39.2 | 15.2 | 15.6 / 92.5 | 12.2 / 47.7 | 20.7 | 8.4 / 47.8 | 104.7 / 177.5 | 136.0 | 53.4 / 126.8 | 117.2 / 228.1 | 160.0 | 49.5 / 124.8 |
| 75 | `floor-mark-boarding` | decor-floor | 10.2 / 46.0 | 15.3 | 9.8 / 45.9 | 12.7 / 49.0 | 17.6 | 8.7 / 53.1 | 98.1 / 176.2 | 107.5 | 51.0 / 154.1 | 91.2 / 160.8 | 152.4 | 55.5 / 148.6 |
| 76 | `floor-mark-waiting` | decor-floor | 7.8 / 45.8 | 16.2 | 6.9 / 48.3 | 12.0 / 47.3 | 17.4 | 6.5 / 45.7 | 81.9 / 166.4 | 103.1 | 47.9 / 150.1 | 99.8 / 189.5 | 123.9 | 49.8 / 164.0 |
| 77 | `floor-mark-direction` | decor-floor | 15.4 / 52.4 | 17.4 | 7.0 / 72.7 | 11.7 / 45.9 | 17.8 | 13.2 / 59.9 | 85.7 / 173.4 | 137.3 | 45.0 / 162.1 | 113.9 / 189.6 | 122.6 | 43.1 / 117.0 |
| 78 | `bench-steel-1` | decor-floor | 15.4 / 64.8 | 26.1 | 8.3 / 45.6 | 10.4 / 60.2 | 34.0 | 12.3 / 80.4 | 98.9 / 186.2 | 157.7 | 41.7 / 109.7 | 111.6 / 200.6 | 145.6 | 42.3 / 110.6 |
| 79 | `bench-wood-1` | decor-floor | 8.6 / 45.5 | 27.2 | 9.0 / 46.1 | 12.0 / 50.5 | 32.5 | 17.6 / 46.6 | 141.7 / 230.7 | 159.3 | 41.6 / 149.0 | 100.3 / 192.2 | 146.7 | 61.8 / 147.7 |
| 80 | `shelf-dark-tall` | decor-floor | 15.9 / 48.5 | 28.0 | 7.6 / 52.4 | 8.5 / 45.8 | 34.2 | 8.4 / 46.4 | 149.2 / 241.0 | 188.1 | 89.7 / 191.3 | 105.1 / 173.0 | 171.2 | 63.9 / 149.2 |
| 81 | `shelf-cooler` | decor-floor | 8.9 / 46.0 | 26.7 | 10.7 / 48.8 | 17.1 / 50.6 | 33.5 | 16.9 / 51.4 | 123.6 / 201.1 | 178.9 | 56.9 / 162.0 | 112.4 / 203.1 | 172.3 | 83.4 / 175.3 |
| 82 | `desk` | decor-floor | 13.7 / 47.1 | 20.5 | 14.9 / 51.6 | 19.9 / 53.5 | 22.9 | 11.1 / 45.8 | 157.3 / 233.8 | 123.9 | 46.5 / 162.4 | 115.4 / 219.1 | 130.9 | 47.4 / 118.9 |
| 83 | `checkout` | decor-floor | 13.7 / 49.6 | 25.7 | 14.3 / 50.6 | 10.8 / 46.9 | 32.8 | 17.8 / 56.2 | 125.6 / 203.2 | 150.1 | 52.0 / 161.3 | 112.2 / 206.7 | 174.8 | 51.4 / 160.1 |
| 84 | `checkout-cafe-pastry` | decor-floor | 13.1 / 46.6 | 25.3 | 7.5 / 61.6 | 16.4 / 50.7 | 34.9 | 7.4 / 48.6 | 141.4 / 248.1 | 167.3 | 97.5 / 169.2 | 104.5 / 203.6 | 165.0 | 77.8 / 157.4 |
| 85 | `cubicle` | decor-floor | 14.1 / 49.6 | 26.0 | 5.8 / 49.7 | 12.1 / 46.3 | 33.8 | 7.4 / 46.1 | 122.6 / 233.4 | 131.7 | 64.6 / 147.2 | 94.9 / 200.0 | 142.3 | 52.2 / 215.1 |
| 86 | `cubicle-toilet` | decor-floor | 12.1 / 35.8 | 25.0 | 16.8 / 58.5 | 13.0 / 48.2 | 36.7 | 8.1 / 54.0 | 128.3 / 201.1 | 144.8 | 46.7 / 130.0 | 115.7 / 198.3 | 136.6 | 46.6 / 111.9 |
| 87 | `sink` | decor-floor | 7.3 / 42.0 | 25.7 | 17.1 / 43.1 | 13.2 / 46.8 | 35.8 | 7.3 / 55.0 | 130.0 / 204.3 | 116.9 | 42.4 / 112.9 | 101.5 / 177.1 | 161.0 | 41.3 / 211.5 |
| 88 | `bin` | decor-floor | 11.7 / 46.2 | 16.6 | 8.3 / 45.6 | 11.2 / 36.8 | 19.3 | 7.2 / 50.5 | 118.0 / 199.4 | 136.8 | 38.3 / 123.6 | 98.3 / 190.4 | 142.8 | 39.6 / 122.7 |
| 89 | `extinguisher` | decor-floor | 9.5 / 46.5 | 14.8 | 8.0 / 46.1 | 13.1 / 50.8 | 16.7 | 12.4 / 49.1 | 121.3 / 224.9 | 139.8 | 48.5 / 131.2 | 102.0 / 185.1 | 125.4 | 51.6 / 138.9 |
| 90 | `curtain-wall` | decor-floor | 18.0 / 55.8 | 25.9 | 8.1 / 47.0 | 13.0 / 65.2 | 34.3 | 8.5 / 50.9 | 129.8 / 241.9 | 148.6 | 63.1 / 150.8 | 114.3 / 192.6 | 157.3 | 53.3 / 125.3 |
| 91 | `psd-end` | decor-floor | 14.2 / 63.4 | 24.4 | 16.4 / 43.7 | 15.1 / 60.6 | 38.6 | 17.9 / 47.4 | 113.5 / 198.4 | 146.3 | 65.8 / 151.8 | 113.5 / 199.7 | 130.9 | 39.0 / 120.8 |
| 92 | `psd-end-cover` | decor-floor | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 109.0 / 189.3 | — | 43.5 / 101.6 | 119.2 / 202.5 | — | 56.1 / 131.1 |
| 93 | `rail-signal` | decor-floor | 14.0 / 83.9 | 15.3 | 17.0 / 58.8 | 13.2 / 63.9 | 19.1 | 14.4 / 75.0 | 108.5 / 179.9 | 150.8 | 42.5 / 123.8 | 105.9 / 216.2 | 134.4 | 41.3 / 130.0 |
| 94 | `linemap-stand` | decor-floor | 11.2 / 77.4 | 13.8 | 6.2 / 49.1 | 13.5 / 70.9 | 17.6 | 13.5 / 52.8 | 112.1 / 232.5 | 133.9 | 55.2 / 143.5 | 110.8 / 215.7 | 151.7 | 40.7 / 135.3 |
| 95 | `door-steel-1` | decor-floor | 9.4 / 47.5 | 29.6 | 8.6 / 45.9 | 10.2 / 58.4 | 37.1 | 13.2 / 52.0 | 91.1 / 180.9 | 143.1 | 38.8 / 133.1 | 103.9 / 209.9 | 150.2 | 54.3 / 145.3 |
| 96 | `noise-barrier` | decor-floor | 16.9 / 68.5 | 26.0 | 14.7 / 60.6 | 9.5 / 66.7 | 55.3 | 12.8 / 51.0 | 108.6 / 198.4 | 161.5 | 37.0 / 146.3 | 97.4 / 207.8 | 147.3 | 64.6 / 156.1 |
| 97 | `sidewalk` | decor-outdoor | n/a | n/a | 6.7 / 49.4 | n/a | n/a | 7.3 / 47.2 | n/a | n/a | 57.0 / 169.8 | n/a | n/a | 54.0 / 132.5 |
| 98 | `lawn` | decor-outdoor | n/a | n/a | 6.5 / 47.1 | n/a | n/a | 8.6 / 48.6 | n/a | n/a | 76.9 / 166.5 | n/a | n/a | 50.3 / 124.3 |
| 99 | `lawn-striped` | decor-outdoor | n/a | n/a | 7.2 / 48.7 | n/a | n/a | 9.9 / 46.9 | n/a | n/a | 49.6 / 168.7 | n/a | n/a | 53.7 / 181.6 |
| 100 | `tree` | decor-outdoor | 14.7 / 49.3 | 15.4 | 8.0 / 47.6 | 15.2 / 48.9 | 15.7 | 6.3 / 54.3 | 139.8 / 230.0 | 132.6 | 55.5 / 137.1 | 146.0 / 226.8 | 164.2 | 76.6 / 192.0 |
| 101 | `road` | decor-outdoor | n/a | n/a | 7.2 / 58.3 | n/a | n/a | 10.0 / 58.4 | n/a | n/a | 54.3 / 160.5 | n/a | n/a | 73.6 / 159.4 |
| 102 | `traffic-light` | decor-outdoor | 8.1 / 44.0 | 14.8 | 7.1 / 42.3 | 13.3 / 45.8 | 16.8 | 12.3 / 48.1 | 100.4 / 180.9 | 135.8 | 67.9 / 151.0 | 113.4 / 192.8 | 138.6 | 58.8 / 176.6 |
| 103 | `ac-unit` | decor-outdoor | 7.9 / 44.6 | 24.4 | 9.1 / 46.3 | 17.1 / 49.4 | 32.1 | 10.1 / 47.5 | 131.0 / 214.4 | 130.8 | 71.7 / 150.7 | 141.6 / 235.3 | 154.0 | 45.3 / 166.5 |
| 104 | `guidepost` | decor-outdoor | 9.0 / 44.0 | 13.1 | 8.7 / 50.0 | 10.0 / 48.6 | 15.0 | 18.4 / 44.8 | 100.0 / 201.3 | 200.5 | 54.2 / 137.0 | 129.5 / 252.5 | 186.6 | 58.8 / 156.5 |
| 105 | `busstop-short` | decor-outdoor | 10.2 / 48.1 | 12.9 | 7.6 / 46.3 | 10.3 / 74.7 | 36.4 | 8.1 / 49.3 | 113.0 / 182.1 | 133.1 | 56.6 / 125.0 | 112.0 / 210.1 | 157.1 | 63.3 / 140.9 |
| 106 | `cctv-post` | decor-outdoor | 15.1 / 49.0 | 17.2 | 9.1 / 60.8 | 13.4 / 37.9 | 22.1 | 12.9 / 73.9 | 128.8 / 202.6 | 122.8 | 45.3 / 126.2 | 134.2 / 231.6 | 134.0 | 65.9 / 161.9 |
| 107 | `court-pickleball` | decor-outdoor | 8.7 / 45.2 | 26.4 | 7.8 / 55.6 | 12.6 / 51.3 | 39.8 | 10.2 / 47.3 | 212.9 / 305.0 | 126.9 | 69.9 / 173.6 | 172.8 / 257.8 | 128.0 | 75.2 / 169.8 |
| 108 | `court-divider` | decor-outdoor | 15.1 / 40.7 | 22.9 | 7.2 / 46.1 | 9.7 / 46.7 | 32.7 | 77.7 / 113.4 | 107.4 / 180.7 | 110.4 | 53.4 / 203.1 | 90.4 / 165.4 | 122.1 | 50.0 / 162.7 |


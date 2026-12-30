# Tianhe Park Object Placement, Movement & Pick Latency Matrix

Real-click end-to-end **placement**, **movement** (Move pickup + +1 m Move commit/relocation), and **pick** latency measured on **Tianhe Park (`tianhe`, 149,635–151,852 cells, 76,435–76,438 modules, 3 lines, 4 booths)** across every placeable object family (including all 5 rooms, 3 fare zones, 8 structural/cut modes, rail/tunnel/bridge, security screening, reflective wall mirror, vending/ATM, lawns, and all equipment & decor variants — **108 canonical cases**) under both **Paused (`0×`)** and **Live Peak Rush (`1×`, Mon 08:00 AM)** simulation speeds.

> All runs execute serially on hardware GPU (`NVIDIA GeForce RTX 4080 SUPER`, `Intel Core i7-14700KF`, `64 GB RAM`, `1600×900`, `high` detail/quality, `native` FSR, `1.0` render scale, default `4×` MSAA desktop) using real pointer events (`CDP Input.dispatchMouseEvent`) and undo cleanup between every object so each measurement hits untouched Tianhe Park. Raw captures live in `.preview/perf/tianhe-object-latency/raw/` alongside `summary.json` and `matrix.csv`. **Unity WebGL is deprecated from performance analysis.**

## Test Environment & Baseline

| Build | Speed | Commit | Runtime / Scripting / GPU | Canvas | Baseline FPS | Frame ms | OK / 108 | Local / Fallback | Unsupported / OOM |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| **Unity Desktop (.exe)** | Paused (0×) | `43f817fd5` | Unity 6000.6.12f1 / IL2CPP / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 128.9 | 7.76 | 104 / 108 | 104 / 0 | 0 / 0 |
| **Unity Desktop (.exe)** | Live (1×) | `43f817fd5` | Unity 6000.6.12f1 / IL2CPP / Direct3D12 (NVIDIA GeForce RTX 4080 SUPER) | 1600×900 | 114.5 | 8.73 | 104 / 108 | 104 / 0 | 0 / 0 |
| **Web (Three.js)** | Paused (0×) | `43f817fd5` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 19.6 | 51.15 | 108 / 108 | 107 / 1 | 0 / 0 |
| **Web (Three.js)** | Live (1×) | `43f817fd5` | Chrome V8 / Three.js WebGL2 (ANGLE D3D11 RTX 4080 SUPER) | 1600×900 | 15.9 | 62.72 | 108 / 108 | 107 / 1 | 0 / 0 |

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
| **Unity Desktop (.exe)** | Paused (0×) | 20.7 | 27.2 | 41.1 | 55.0 | 210.0 | PASS (104/104) | 20.7 | — | 11.3 | 26.3 / 46.0 / 73.6 | 7.3 |
| **Unity Desktop (.exe)** | Live (1×) | 25.9 | 31.5 | 45.0 | 64.3 | 239.2 | PASS (104/104) | 25.9 | — | 12.5 | 31.4 / 50.1 / 100.7 | 8.1 |
| **Web (Three.js)** | Paused (0×) | 97.8 | 135.3 | 243.8 | 311.2 | 936.0 | PASS | 97.8 | 936.0 | 84.7 | 102.0 / 164.2 / 327.4 | 38.1 |
| **Web (Three.js)** | Live (1×) | 108.3 | 143.5 | 242.1 | 333.9 | 949.0 | MISS | 108.3 | 949.0 | 88.8 | 111.2 / 236.0 / 290.4 | 43.6 |

## Key Findings & Bottleneck Diagnosis

1. **Unity Desktop (`.exe`) local delta coverage & tail**: **104/104** supported objects stay on the local retained-view path (**0** full fallbacks) with P50 **20.7 ms** (0×) / **25.9 ms** (1×), P90 **41.1 ms** / **45.0 ms**, and Max **210.0 ms** / **239.2 ms**.
2. **Move & pick latency (Unity Desktop)**: Real-click host `ack` is **7.3 ms** (0×) / **8.1 ms** (1×) median for Eyedropper/Select and **11.3 ms** / **12.5 ms** for Move pickup (React UI adoption: **47.1–46.7 ms**). Actual **+1 m Move commit/drop** across **76** movable objects (**76** local / **0** fallback) achieves P50 **26.3 ms** (0×) / **31.4 ms** (1×), P90 **46.0 ms** / **50.1 ms**, and Max **73.6 ms** / **100.7 ms**.
3. **Unity placement refusals & parity**: `tunnel` (error: BridgeRequestError: edit.probe (no-probe): The feature handler refused the command.
    at QB (https://app.metro.local/g), `bridge` (error: BridgeRequestError: edit.probe (no-probe): The feature handler refused the command.
    at QB (https://app.metro.local/g), `exit-doorway-1` (refused: exit-below-ground), `psd-end-cover` (refused: floor).
4. **Web (Three.js)**: **108/108** objects succeed (**107** local / **1** fallback; `0×` **PASS** SLA) with click→render P50 **97.8 ms** (0×) / **108.3 ms** (1×), P90 **243.8 ms** / **242.1 ms**, P95 **311.2 ms** / **333.9 ms**, and Max **936.0 ms** / **949.0 ms** (slowest ≥ 250 ms: `platform` 936/949 ms, `tunnel` 443/439 ms, `block/auto-walls` 377/402 ms, `room:ticket` 373/393 ms, `bridge` 343/349 ms, `road` 311/334 ms). Move pickup is **84.7 ms** (0×) / **88.8 ms** (1×), **+1 m Move commit/drop** across **76** movable objects is P50 **102.0 ms** (0×) / **111.2 ms** (1×) (P90 **164.2 / 236.0 ms**, Max **327.4 / 290.4 ms**), and Eyedropper/Select pick is **38.1 ms** (0×) / **43.6 ms** (1×).

## Category Summary (Median Place / Median Eye-Sel Pick, ms)

| Category | Cases | Unity Exe 0× Place P50 | Unity Exe 0× Place Max | Unity Exe 0× Pick P50 | Unity Exe 1× Place P50 | Unity Exe 1× Place Max | Unity Exe 1× Pick P50 | Web 0× Place P50 | Web 0× Place Max | Web 0× Pick P50 | Web 1× Place P50 | Web 1× Place Max | Web 1× Pick P50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rooms (房间/亭) | 5 | 29.9 | 32.2 | 8.2 | 30.6 | 33.4 | 9.4 | 66.8 | 372.5 | 63.8 | 64.4 | 392.8 | 65.5 |
| Fare Zones (分区) | 3 | 31.5 | 33.6 | 13.6 | 30.3 | 38.7 | 11.3 | 55.6 | 58.6 | 59.9 | 59.6 | 62.5 | 65.0 |
| Structural & Roofs (结构/屋顶) | 15 | 33.8 | 37.8 | 11.3 | 37.4 | 45.1 | 9.7 | 161.0 | 377.2 | 43.1 | 159.3 | 401.7 | 53.5 |
| Rail / Tunnel / Bridge (轨道) | 3 | 210.0 | 210.0 | 9.3 | 239.2 | 239.2 | 9.4 | 443.3 | 936.0 | 50.8 | 438.6 | 949.0 | 57.4 |
| Equipment & Vertical (设备/扶梯/电梯/出入口) | 15 | 25.0 | 57.5 | 6.7 | 40.8 | 68.6 | 7.9 | 120.0 | 275.7 | 38.6 | 131.9 | 278.1 | 42.1 |
| Decor — Ceiling (吊顶装饰) | 13 | 15.4 | 56.8 | 6.9 | 16.0 | 68.7 | 8.3 | 86.0 | 98.5 | 35.7 | 95.0 | 111.5 | 43.6 |
| Decor — Wall (壁挂装饰) | 9 | 11.6 | 23.8 | 5.7 | 12.9 | 25.6 | 7.8 | 86.9 | 129.5 | 28.6 | 90.6 | 136.1 | 29.9 |
| Decor — Floor (地面装饰) | 33 | 19.3 | 38.6 | 7.2 | 25.3 | 33.2 | 8.0 | 97.1 | 135.8 | 36.5 | 108.3 | 164.1 | 43.9 |
| Decor — Outdoor (室外设施) | 12 | 17.7 | 119.6 | 6.6 | 28.4 | 125.8 | 7.5 | 117.8 | 311.2 | 42.0 | 118.7 | 333.9 | 41.8 |

## Complete 108-Object Placement Latency Matrix (ms, Click → Rendered)

_Unity columns show native C# `first-frame-presented` (`hostPresentMs`); Web columns show click → first post-commit `WebGLRenderer.render()` completion (`clickToFirstRenderEndMs`)._

| # | Object ID | Label | Category | Gesture | Unity Exe 0× | Unity Exe 1× | Web 0× | Web 1× | Unity Path / Fallback | Unity Top Stage (Paused) |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `room:ticket` | Ticket Booth (售票亭) | room | drag | 32.2 | 33.4 | 372.5 | 392.8 | `local` | `StationEdit.CommitLocalWorld` (8 ms) |
| 2 | `room:info` | Info Desk (客服中心) | room | drag | 27.7 | 26.9 | 115.6 | 128.5 | `local` | `StationEdit.CommitLocalWorld` (7 ms) |
| 3 | `room:store` | Store Room Zone (商铺) | room | drag | 29.4 | 31.4 | 66.8 | 64.1 | `local` | `StationEdit.StageLocalInstall` (6 ms) |
| 4 | `room:toilet` | Restroom Zone (卫生间) | room | drag | 29.9 | 30.6 | 55.3 | 60.6 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 5 | `room:office` | Office Room Zone (办公区) | room | drag | 29.9 | 30.5 | 56.0 | 64.4 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 6 | `zone:unpaid` | Unpaid Zone (非付费区) | zone | drag | 33.6 | 38.7 | 58.6 | 62.5 | `local` | `StationEdit.StageLocalInstall` (6 ms) |
| 7 | `zone:paid` | Paid Zone (付费区) | zone | drag | 29.2 | 30.3 | 55.6 | 59.6 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 8 | `zone:none` | Erase Zone (无分区) | zone | drag | 31.5 | 29.9 | 33.9 | 39.0 | `local` | `StationEdit.StageLocalInstall` (7 ms) |
| 9 | `block` | Block (方块) | structural | tap | 33.1 | 38.3 | 203.2 | 214.2 | `local` | `StationEdit.CellFinish` (22 ms) |
| 10 | `block/auto-walls` | Floor + Auto-Walls (自动墙) | structural | tap-hold | 32.9 | 34.1 | 377.2 | 401.7 | `local` | `StationEdit.CellFinish` (22 ms) |
| 11 | `wall` | Wall Column 4m (墙) | structural | tap | 34.7 | 35.8 | 211.0 | 222.6 | `local` | `StationEdit.CellFinish` (23 ms) |
| 12 | `half-wall` | Half Wall (半墙) | structural | tap | 33.2 | 39.3 | 86.7 | 93.4 | `local` | `StationEdit.CellFinish` (22 ms) |
| 13 | `half-corner` | Half Wall Corner (半墙角) | structural | tap | 33.1 | 37.0 | 75.2 | 91.1 | `local` | `StationEdit.CellFinish` (22 ms) |
| 14 | `tri-upper` | Upper Wedge (三角上) | structural | tap | 34.1 | 37.4 | 175.5 | 193.3 | `local` | `StationEdit.CellFinish` (23 ms) |
| 15 | `tri-lower` | Lower Wedge (三角下) | structural | tap | 33.8 | 36.6 | 74.7 | 78.6 | `local` | `StationEdit.CellFinish` (22 ms) |
| 16 | `suspended-ceiling` | Suspended Ceiling (吊顶) | structural | tap | 33.8 | 36.6 | 113.4 | 122.1 | `local` | `StationEdit.CellFinish` (23 ms) |
| 17 | `platform` | Platform Track (站台轨道) | rail | tap | 210.0 | 239.2 | 936.0 | 949.0 | `local` | `StationEdit.CommitLocalWorld` (79 ms) |
| 18 | `tunnel` | Tunnel Extension (隧道) | rail | tap | _error_ | _error_ | 443.3 | 438.6 | `error` | — |
| 19 | `bridge` | Railway Bridge (轨道桥) | rail | tap | _error_ | _error_ | 343.3 | 348.9 | `error` | — |
| 20 | `pillar-slim` | Slim Pillar (细柱) | structural | tap | 19.5 | 23.2 | 94.8 | 105.0 | `local` | `StationEdit.CellFinish` (17 ms) |
| 21 | `pillar-thick` | Thick Pillar (粗柱) | structural | tap | 19.2 | 22.6 | 89.9 | 101.9 | `local` | `StationEdit.CellFinish` (16 ms) |
| 22 | `roof` | Roof Slab (屋顶板) | structural | tap | 37.1 | 39.1 | 161.0 | 159.3 | `local` | `StationEdit.StageLocalWorld` (18 ms) |
| 23 | `roof-shell` | Roof Shell (无桁架屋顶) | structural | tap | 36.6 | 39.1 | 197.2 | 201.8 | `local` | `StationEdit.StageLocalWorld` (17 ms) |
| 24 | `roof-truss` | Roof Truss (桁架屋顶) | structural | tap | 37.8 | 45.1 | 184.1 | 187.9 | `local` | `StationEdit.StageLocalWorld` (19 ms) |
| 25 | `roof-tapered` | Roof Tapered Truss (锥形桁架) | structural | tap | 35.0 | 39.8 | 184.2 | 182.7 | `local` | `StationEdit.StageLocalWorld` (16 ms) |
| 26 | `roof-canopy` | Roof Column Canopy (雨棚) | structural | tap | 37.6 | 40.4 | 155.4 | 153.1 | `local` | `StationEdit.StageLocalWorld` (18 ms) |
| 27 | `gate` | Fare Gate Old (旧闸机) | equipment | tap | 25.0 | 26.2 | 116.5 | 128.4 | `local` | `StationEdit.CellFinish` (19 ms) |
| 28 | `gate-new` | Fare Gate New (新闸机) | equipment | tap | 22.6 | 28.3 | 120.0 | 131.9 | `local` | `StationEdit.CellFinish` (18 ms) |
| 29 | `fence` | Glass Fence (玻璃围栏) | equipment | tap | 19.3 | 22.7 | 97.9 | 101.0 | `local` | `StationEdit.CellFinish` (16 ms) |
| 30 | `fence-gate` | Fence Door (围栏门) | equipment | tap | 19.7 | 22.9 | 92.4 | 101.4 | `local` | `StationEdit.CellFinish` (16 ms) |
| 31 | `fence-steel-blue` | Blue Steel Fence (蓝钢围栏) | equipment | tap | 19.3 | 22.7 | 93.5 | 100.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 32 | `fence-iron` | Iron Fence (铁艺围栏) | equipment | tap | 22.5 | 46.4 | 89.0 | 96.8 | `local` | `StationEdit.CellFinish` (20 ms) |
| 33 | `escalator` | Escalator (扶梯) | equipment | tap | 52.3 | 57.4 | 275.7 | 278.1 | `local` | `StationEdit.StageLocalWorld` (20 ms) |
| 34 | `walkway` | Moving Walkway (自动步道) | equipment | tap | 38.1 | 40.8 | 114.6 | 110.0 | `local` | `StationEdit.StageLocalWorld` (13 ms) |
| 35 | `lift` | Lift / Elevator (电梯) | equipment | tap | 51.1 | 68.6 | 195.1 | 203.0 | `local` | `StationEdit.StageLocalWorld` (16 ms) |
| 36 | `stair-straight` | Straight Stairs (直跑楼梯) | equipment | tap | 42.1 | 64.3 | 243.8 | 242.1 | `local` | `StationEdit.StageLocalWorld` (19 ms) |
| 37 | `stair-block` | Stair Block (楼梯块) | equipment | tap | 57.5 | 42.5 | 109.6 | 114.0 | `local` | `StationEdit.StageLocalWorld` (28 ms) |
| 38 | `stair-left90` | Turning Stairs 90° (左转楼梯) | equipment | tap | 41.1 | 43.9 | 246.2 | 251.8 | `local` | `StationEdit.StageLocalWorld` (20 ms) |
| 39 | `exit` | Covered Exit (有棚出入口) | equipment | tap | 41.8 | 45.0 | 239.8 | 237.1 | `local` | `StationEdit.StageLocalWorld` (17 ms) |
| 40 | `exit-doorway-1` | Ground Doorway Exit (地面出入口) | equipment | tap | _refused_ | _refused_ | 273.7 | 272.2 | `refused` | — |
| 41 | `exit-virtual` | Virtual Exit (虚拟出入口) | equipment | tap | 23.9 | 27.1 | 236.4 | 240.2 | `local` | `StationEdit.CommitLocalWorld` (8 ms) |
| 42 | `sign-ceiling` | Overhead Sign (吊挂指示牌) | decor-ceiling | tap | 26.6 | 27.6 | 87.7 | 100.8 | `local` | `StationEdit.CellFinish` (18 ms) |
| 43 | `tv` | Single Ceiling TV (单面电视) | decor-ceiling | tap | 13.7 | 15.2 | 98.5 | 110.7 | `local` | `StationEdit.CellFinish` (10 ms) |
| 44 | `tv-double` | Double Ceiling TV (双面电视) | decor-ceiling | tap | 14.2 | 15.7 | 97.8 | 111.5 | `local` | `StationEdit.CellFinish` (11 ms) |
| 45 | `monitor-ceiling` | Ceiling Monitor (吊顶显示器) | decor-ceiling | tap | 23.8 | 25.1 | 86.0 | 90.6 | `local` | `StationEdit.CellFinish` (12 ms) |
| 46 | `clock` | Analogue Clock (指针时钟) | decor-ceiling | tap | 56.8 | 61.4 | 84.5 | 93.9 | `local` | `StationEdit.CellFinish` (52 ms) |
| 47 | `clock-digital` | Digital Clock (数字时钟) | decor-ceiling | tap | 55.0 | 68.7 | 84.3 | 90.9 | `local` | `StationEdit.CellFinish` (51 ms) |
| 48 | `cctv` | Bullet CCTV (枪机监控) | decor-ceiling | tap | 13.9 | 15.5 | 83.2 | 92.0 | `local` | `StationEdit.CellFinish` (11 ms) |
| 49 | `cctv-ptz` | PTZ CCTV (球机监控) | decor-ceiling | tap | 15.4 | 15.5 | 90.0 | 94.9 | `local` | `StationEdit.CellFinish` (11 ms) |
| 50 | `cctv-dome` | Dome CCTV (半球监控) | decor-ceiling | tap | 13.9 | 15.7 | 90.0 | 100.2 | `local` | `StationEdit.CellFinish` (11 ms) |
| 51 | `light-circular` | Circular Light (圆灯) | decor-ceiling | tap | 34.0 | 34.7 | 78.3 | 89.9 | `local` | `StationEdit.CellFinish` (17 ms) |
| 52 | `light-rectangular` | Strip Light (条灯) | decor-ceiling | tap | 33.1 | 34.4 | 78.9 | 96.8 | `local` | `StationEdit.CellFinish` (17 ms) |
| 53 | `vent` | Ceiling Vent (通风口) | decor-ceiling | tap | 11.6 | 13.1 | 82.9 | 96.5 | `local` | `StationEdit.CellFinish` (8 ms) |
| 54 | `hanger-roof` | Roof Hanger (吊顶挂架) | decor-ceiling | tap | 14.2 | 16.0 | 90.2 | 95.0 | `local` | `StationEdit.CellFinish` (11 ms) |
| 55 | `sign-wall` | Wall Sign (壁挂指示牌) | decor-wall | tap | 21.1 | 22.8 | 81.7 | 83.5 | `local` | `StationEdit.CellFinish` (13 ms) |
| 56 | `billboard-wide` | Billboard 16:9 (广告牌) | decor-wall | tap | 11.3 | 12.4 | 86.4 | 91.1 | `local` | `StationEdit.CellFinish` (9 ms) |
| 57 | `billboard-16x9-4m` | Large Billboard 4m (大型广告牌) | decor-wall | tap | 10.8 | 12.2 | 129.5 | 136.1 | `local` | `StationEdit.CellFinish` (8 ms) |
| 58 | `glass-2x2` | Wall Glass 2×2 (玻璃板) | decor-wall | tap | 12.0 | 13.0 | 111.4 | 109.8 | `local` | `StationEdit.CellFinish` (8 ms) |
| 59 | `calligraphy-wei-h` | Station Name Calligraphy (站名书法) | decor-wall | tap | 14.4 | 12.4 | 88.2 | 113.0 | `local` | `StationEdit.CellFinish` (12 ms) |
| 60 | `linemap-wall` | Wall Network Map (壁挂线网图) | decor-wall | tap | 11.0 | 12.1 | 86.9 | 84.8 | `local` | `StationEdit.CellFinish` (8 ms) |
| 61 | `monitor-wall` | Wall Monitor (壁挂显示器) | decor-wall | tap | 23.8 | 25.6 | 89.7 | 90.6 | `local` | `StationEdit.CellFinish` (12 ms) |
| 62 | `urinal` | Urinal (小便池) | decor-wall | tap | 11.0 | 23.6 | 82.2 | 86.5 | `local` | `StationEdit.CellFinish` (8 ms) |
| 63 | `mirror` | Wall Mirror 2×2 (壁挂镜) | decor-wall | tap | 11.6 | 12.9 | 81.0 | 78.5 | `local` | `StationEdit.CellFinish` (8 ms) |
| 64 | `tvm` | Ticket Machine (售票机) | decor-floor | tap | 20.3 | 25.6 | 99.0 | 108.3 | `local` | `StationEdit.CellFinish` (17 ms) |
| 65 | `vending` | Vending Machine (自动售货机) | decor-floor | tap | 20.1 | 24.7 | 115.0 | 123.5 | `local` | `StationEdit.CellFinish` (17 ms) |
| 66 | `vending-wide` | Wide Vending Machine (宽幅售货机) | decor-floor | tap | 20.8 | 25.5 | 120.9 | 127.8 | `local` | `StationEdit.CellFinish` (17 ms) |
| 67 | `atm` | ATM Machine (自动取款机) | decor-floor | tap | 20.0 | 24.4 | 95.7 | 104.5 | `local` | `StationEdit.CellFinish` (16 ms) |
| 68 | `xray-scanner` | X-Ray Baggage Scanner (安检机) | decor-floor | tap | 21.2 | 25.9 | 98.2 | 144.5 | `local` | `StationEdit.CellFinish` (16 ms) |
| 69 | `metal-detector` | Metal Detector Arch (安检门) | decor-floor | tap | 20.7 | 25.3 | 95.0 | 100.0 | `local` | `StationEdit.CellFinish` (17 ms) |
| 70 | `hanger-post` | Post Hanger (立柱挂架) | decor-floor | tap | 21.1 | 26.1 | 95.4 | 113.5 | `local` | `StationEdit.CellFinish` (18 ms) |
| 71 | `electrical-cabinet` | Equipment Cabinet (设备柜) | decor-floor | tap | 20.5 | 24.6 | 94.2 | 106.1 | `local` | `StationEdit.CellFinish` (16 ms) |
| 72 | `tactile-guide` | Tactile Guide (行进盲道) | decor-floor | tap | 13.6 | 14.9 | 90.9 | 110.9 | `local` | `StationEdit.CellFinish` (11 ms) |
| 73 | `tactile-warning` | Tactile Warning (提示盲道) | decor-floor | tap | 13.8 | 15.1 | 94.8 | 107.0 | `local` | `StationEdit.CellFinish` (11 ms) |
| 74 | `tactile-warning-strip` | Tactile Warning Strip (条状盲道) | decor-floor | tap | 13.6 | 15.0 | 97.1 | 114.3 | `local` | `StationEdit.CellFinish` (11 ms) |
| 75 | `floor-mark-boarding` | Boarding Arrows (候车箭头) | decor-floor | tap | 14.0 | 14.6 | 87.5 | 98.1 | `local` | `StationEdit.CellFinish` (10 ms) |
| 76 | `floor-mark-waiting` | Queue Lines (排队线) | decor-floor | tap | 13.6 | 14.7 | 88.1 | 101.5 | `local` | `StationEdit.CellFinish` (10 ms) |
| 77 | `floor-mark-direction` | Direction Guide (方向指引) | decor-floor | tap | 13.3 | 15.0 | 89.4 | 106.9 | `local` | `StationEdit.CellFinish` (10 ms) |
| 78 | `bench-steel-1` | Steel Bench (不锈钢座椅) | decor-floor | tap | 19.3 | 26.8 | 92.8 | 106.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 79 | `bench-wood-1` | Wooden Bench (木座椅) | decor-floor | tap | 19.4 | 24.5 | 98.9 | 108.6 | `local` | `StationEdit.CellFinish` (16 ms) |
| 80 | `shelf-dark-tall` | Tall Retail Shelf (高货架) | decor-floor | tap | 19.8 | 25.3 | 114.6 | 164.1 | `local` | `StationEdit.CellFinish` (16 ms) |
| 81 | `shelf-cooler` | Cooler Shelf (冷柜货架) | decor-floor | tap | 38.6 | 25.9 | 122.0 | 126.3 | `local` | `StationEdit.CellFinish` (33 ms) |
| 82 | `desk` | Office Desk (办公桌) | decor-floor | tap | 12.8 | 14.4 | 105.9 | 121.9 | `local` | `StationEdit.CellFinish` (10 ms) |
| 83 | `checkout` | Shop Checkout (收银台) | decor-floor | tap | 19.1 | 25.3 | 108.2 | 113.9 | `local` | `StationEdit.CellFinish` (16 ms) |
| 84 | `checkout-cafe-pastry` | Cafe Pastry Counter (烘焙柜台) | decor-floor | tap | 19.4 | 25.4 | 111.0 | 123.0 | `local` | `StationEdit.CellFinish` (16 ms) |
| 85 | `cubicle` | Toilet Cubicle (厕所隔间) | decor-floor | tap | 19.3 | 25.6 | 135.8 | 107.9 | `local` | `StationEdit.CellFinish` (16 ms) |
| 86 | `cubicle-toilet` | Standalone Toilet (独立马桶) | decor-floor | tap | 19.9 | 29.7 | 98.6 | 108.2 | `local` | `StationEdit.CellFinish` (16 ms) |
| 87 | `sink` | Restroom Sink (洗手池) | decor-floor | tap | 19.3 | 25.2 | 93.8 | 108.0 | `local` | `StationEdit.CellFinish` (16 ms) |
| 88 | `bin` | Trash Bin (垃圾桶) | decor-floor | tap | 12.1 | 13.6 | 101.1 | 98.4 | `local` | `StationEdit.CellFinish` (9 ms) |
| 89 | `extinguisher` | Fire Cabinet (灭火器箱) | decor-floor | tap | 11.8 | 25.3 | 94.4 | 111.1 | `local` | `StationEdit.CellFinish` (9 ms) |
| 90 | `curtain-wall` | Glass Curtain Wall (玻璃幕墙) | decor-floor | tap | 20.9 | 25.8 | 133.9 | 110.5 | `local` | `StationEdit.CellFinish` (16 ms) |
| 91 | `psd-end` | PSD End Door (屏蔽端门) | decor-floor | tap | 19.3 | 25.5 | 94.0 | 98.0 | `local` | `StationEdit.CellFinish` (16 ms) |
| 92 | `psd-end-cover` | PSD Screen Cover (屏蔽门盖板) | decor-floor | tap | _refused_ | _refused_ | 92.0 | 95.1 | `refused` | — |
| 93 | `rail-signal` | Rail Signal (信号机) | decor-floor | tap | 12.5 | 31.8 | 99.9 | 111.1 | `local` | `StationEdit.CellFinish` (9 ms) |
| 94 | `linemap-stand` | Standing Network Map (立式线网图) | decor-floor | tap | 11.5 | 13.6 | 95.1 | 107.0 | `local` | `StationEdit.CellFinish` (8 ms) |
| 95 | `door-steel-1` | Steel Doorway (不锈钢门) | decor-floor | tap | 21.2 | 33.2 | 94.2 | 97.3 | `local` | `StationEdit.CellFinish` (18 ms) |
| 96 | `noise-barrier` | Noise Barrier (全高声屏障) | decor-floor | tap | 19.6 | 27.5 | 99.2 | 154.8 | `local` | `StationEdit.CellFinish` (17 ms) |
| 97 | `sidewalk` | Sidewalk Tile (人行道) | decor-outdoor | tap | 27.6 | 32.0 | 124.8 | 121.4 | `local` | `StationEdit.CommitLocalWorld` (12 ms) |
| 98 | `lawn` | Lawn Tile (草坪) | decor-outdoor | tap | 30.4 | 44.8 | 123.3 | 118.7 | `local` | `StationEdit.CommitLocalWorld` (15 ms) |
| 99 | `lawn-striped` | Striped Lawn Tile (条纹草坪) | decor-outdoor | tap | 28.5 | 29.7 | 117.8 | 120.8 | `local` | `StationEdit.StageLocalWorld` (12 ms) |
| 100 | `tree` | Street Tree (行道树) | decor-outdoor | tap | 11.2 | 15.8 | 102.5 | 101.1 | `local` | `StationEdit.CellFinish` (9 ms) |
| 101 | `road` | Road Segment 14m (道路) | decor-outdoor | drag | 119.6 | 125.8 | 311.2 | 333.9 | `local` | `StationEdit.StageLocalWorld` (31 ms) |
| 102 | `traffic-light` | Traffic Light (红绿灯) | decor-outdoor | tap | 17.6 | 14.0 | 97.2 | 106.0 | `local` | `StationEdit.CellFinish` (13 ms) |
| 103 | `ac-unit` | Outdoor AC Unit (空调外机) | decor-outdoor | tap | 17.7 | 25.5 | 183.5 | 187.4 | `local` | `StationEdit.CellFinish` (15 ms) |
| 104 | `guidepost` | Wayfinding Post (导向柱) | decor-outdoor | tap | 11.8 | 12.9 | 92.4 | 102.3 | `local` | `StationEdit.CellFinish` (9 ms) |
| 105 | `busstop-short` | Bus Stop Shelter (公交站) | decor-outdoor | tap | 11.8 | 13.1 | 297.7 | 305.4 | `local` | `StationEdit.CellFinish` (9 ms) |
| 106 | `cctv-post` | Outdoor Post CCTV (立柱监控) | decor-outdoor | tap | 16.4 | 32.8 | 92.6 | 100.7 | `local` | `StationEdit.CellFinish` (14 ms) |
| 107 | `court-pickleball` | Pickleball Court (匹克球场) | decor-outdoor | tap | 62.9 | 70.0 | 193.9 | 202.7 | `local` | `StationEdit.CellFinish` (60 ms) |
| 108 | `court-divider` | Court Divider Net (球场分隔网) | decor-outdoor | tap | 17.7 | 28.4 | 97.3 | 95.6 | `local` | `StationEdit.CellFinish` (15 ms) |

## Complete 108-Object Movement & Pick Latency Matrix (ms, Click → Picked / Relocated / Rendered)

_Format: `Move Pick` = Unity `Host Ack / React UI Adopt` or Web `Render End / Presented`; `Move Drop` = +1 m east relocation commit (`hostPresentMs` on Unity, `clickToFirstRenderEndMs` on Web; `n/a` when non-movable); `Eye/Sel` = Eyedropper/Select pick._

| # | Object ID | Category | Unity Exe 0× Move Pick | Unity Exe 0× Move Drop | Unity Exe 0× Eye/Sel | Unity Exe 1× Move Pick | Unity Exe 1× Move Drop | Unity Exe 1× Eye/Sel | Web 0× Move Pick | Web 0× Move Drop | Web 0× Eye/Sel | Web 1× Move Pick | Web 1× Move Drop | Web 1× Eye/Sel |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `room:ticket` | room | n/a | n/a | 8.2 / 42.7 | n/a | n/a | 15.3 / 49.5 | n/a | n/a | 35.7 / 179.5 | n/a | n/a | 43.0 / 133.9 |
| 2 | `room:info` | room | n/a | n/a | 7.2 / 32.9 | n/a | n/a | 9.4 / 45.2 | n/a | n/a | 34.1 / 129.4 | n/a | n/a | 40.0 / 161.5 |
| 3 | `room:store` | room | n/a | n/a | 15.5 / 41.2 | n/a | n/a | 7.4 / 47.6 | n/a | n/a | 66.7 / 137.8 | n/a | n/a | 71.3 / 130.4 |
| 4 | `room:toilet` | room | n/a | n/a | 7.6 / 45.7 | n/a | n/a | 12.4 / 46.4 | n/a | n/a | 64.1 / 129.1 | n/a | n/a | 65.5 / 144.6 |
| 5 | `room:office` | room | n/a | n/a | 13.1 / 46.7 | n/a | n/a | 5.7 / 47.0 | n/a | n/a | 63.8 / 140.1 | n/a | n/a | 71.8 / 173.7 |
| 6 | `zone:unpaid` | zone | n/a | n/a | 14.4 / 49.4 | n/a | n/a | 6.6 / 31.5 | n/a | n/a | 59.9 / 122.4 | n/a | n/a | 61.3 / 144.5 |
| 7 | `zone:paid` | zone | n/a | n/a | 13.6 / 48.6 | n/a | n/a | 13.0 / 46.9 | n/a | n/a | 57.9 / 119.9 | n/a | n/a | 65.0 / 143.3 |
| 8 | `zone:none` | zone | n/a | n/a | 9.1 / 45.4 | n/a | n/a | 11.3 / 46.7 | n/a | n/a | 61.2 / 122.4 | n/a | n/a | 72.3 / 153.1 |
| 9 | `block` | structural | n/a | n/a | 13.6 / 39.2 | n/a | n/a | 11.7 / 46.9 | n/a | n/a | 30.6 / 106.6 | n/a | n/a | 37.7 / 105.5 |
| 10 | `block/auto-walls` | structural | n/a | n/a | 12.3 / 46.2 | n/a | n/a | 14.4 / 41.3 | n/a | n/a | 24.1 / 184.8 | n/a | n/a | 24.1 / 81.3 |
| 11 | `wall` | structural | n/a | n/a | 9.5 / 47.0 | n/a | n/a | 8.4 / 47.6 | n/a | n/a | 31.8 / 108.0 | n/a | n/a | 36.5 / 131.5 |
| 12 | `half-wall` | structural | n/a | n/a | 10.1 / 48.1 | n/a | n/a | 13.5 / 47.4 | n/a | n/a | 59.7 / 133.2 | n/a | n/a | 63.7 / 156.1 |
| 13 | `half-corner` | structural | n/a | n/a | 10.6 / 46.8 | n/a | n/a | 9.0 / 45.6 | n/a | n/a | 61.3 / 138.7 | n/a | n/a | 63.8 / 154.7 |
| 14 | `tri-upper` | structural | n/a | n/a | 17.3 / 49.9 | n/a | n/a | 12.5 / 48.5 | n/a | n/a | 59.6 / 135.5 | n/a | n/a | 65.0 / 140.9 |
| 15 | `tri-lower` | structural | n/a | n/a | 14.9 / 41.5 | n/a | n/a | 9.7 / 45.9 | n/a | n/a | 61.1 / 137.2 | n/a | n/a | 69.1 / 159.2 |
| 16 | `suspended-ceiling` | structural | n/a | n/a | 10.4 / 47.9 | n/a | n/a | 10.8 / 46.7 | n/a | n/a | 33.6 / 96.9 | n/a | n/a | 36.1 / 111.7 |
| 17 | `platform` | rail | n/a | n/a | 9.3 / 46.5 | n/a | n/a | 9.4 / 46.7 | n/a | n/a | 50.8 / 114.6 | n/a | n/a | 89.2 / 176.9 |
| 18 | `tunnel` | rail | _error_ | _error_ | _error_ | _error_ | _error_ | _error_ | n/a | n/a | 52.8 / 150.5 | n/a | n/a | 57.4 / 154.4 |
| 19 | `bridge` | rail | _error_ | _error_ | _error_ | _error_ | _error_ | _error_ | n/a | n/a | 47.7 / 115.7 | n/a | n/a | 49.7 / 122.4 |
| 20 | `pillar-slim` | structural | 13.7 / 48.5 | 25.8 | 6.7 / 46.8 | 15.6 / 40.5 | 29.4 | 5.5 / 47.4 | 81.7 / 159.6 | 105.5 | 41.0 / 117.7 | 85.8 / 152.8 | 106.2 | 41.1 / 132.2 |
| 21 | `pillar-thick` | structural | 6.9 / 46.0 | 25.9 | 13.3 / 51.7 | 14.6 / 38.6 | 29.4 | 7.9 / 50.9 | 77.0 / 154.5 | 101.9 | 35.0 / 108.9 | 89.5 / 169.8 | 108.7 | 40.3 / 105.4 |
| 22 | `roof` | structural | n/a | n/a | 4.8 / 46.3 | n/a | n/a | 6.5 / 55.9 | n/a | n/a | 43.1 / 113.6 | n/a | n/a | 42.9 / 136.2 |
| 23 | `roof-shell` | structural | n/a | n/a | 21.9 / 47.3 | n/a | n/a | 23.6 / 49.0 | n/a | n/a | 52.5 / 130.5 | n/a | n/a | 56.0 / 147.8 |
| 24 | `roof-truss` | structural | n/a | n/a | 23.7 / 46.4 | n/a | n/a | 22.5 / 45.2 | n/a | n/a | 39.7 / 136.7 | n/a | n/a | 53.5 / 136.9 |
| 25 | `roof-tapered` | structural | n/a | n/a | 10.8 / 49.6 | n/a | n/a | 5.4 / 46.0 | n/a | n/a | 56.1 / 137.6 | n/a | n/a | 60.3 / 132.2 |
| 26 | `roof-canopy` | structural | n/a | n/a | 11.3 / 49.2 | n/a | n/a | 6.1 / 46.6 | n/a | n/a | 58.4 / 140.4 | n/a | n/a | 53.9 / 137.2 |
| 27 | `gate` | equipment | 13.5 / 47.0 | 33.5 | 11.2 / 50.1 | 14.8 / 39.5 | 33.2 | 7.9 / 45.1 | 98.1 / 160.2 | 121.1 | 49.3 / 122.1 | 103.3 / 173.0 | 140.4 | 56.0 / 126.3 |
| 28 | `gate-new` | equipment | 7.3 / 45.8 | 30.1 | 7.9 / 45.9 | 7.0 / 47.5 | 33.0 | 6.9 / 45.3 | 92.0 / 175.4 | 125.9 | 78.9 / 229.2 | 99.7 / 174.9 | 153.3 | 55.3 / 128.4 |
| 29 | `fence` | equipment | 14.0 / 64.6 | 26.6 | 6.5 / 49.0 | 11.8 / 47.0 | 32.0 | 7.4 / 46.6 | 74.8 / 149.9 | 99.2 | 34.1 / 114.4 | 77.3 / 157.0 | 108.1 | 41.2 / 109.9 |
| 30 | `fence-gate` | equipment | 10.8 / 48.0 | 26.8 | 5.9 / 46.8 | 5.5 / 45.1 | 33.6 | 6.5 / 51.1 | 71.7 / 147.7 | 98.0 | 35.6 / 109.8 | 77.9 / 146.7 | 108.2 | 39.6 / 131.4 |
| 31 | `fence-steel-blue` | equipment | 11.8 / 47.4 | 26.2 | 6.0 / 47.2 | 10.8 / 35.3 | 30.0 | 9.7 / 51.1 | 71.8 / 146.5 | 94.5 | 33.9 / 111.3 | 83.4 / 153.8 | 105.4 | 40.0 / 131.8 |
| 32 | `fence-iron` | equipment | 14.0 / 45.8 | 26.3 | 6.8 / 49.5 | 13.3 / 47.6 | 43.9 | 8.1 / 53.4 | 76.3 / 153.3 | 95.7 | 34.6 / 113.6 | 82.8 / 181.8 | 101.6 | 42.1 / 135.5 |
| 33 | `escalator` | equipment | 12.4 / 67.0 | 73.6 | 7.9 / 44.9 | 8.7 / 47.5 | 71.2 | 12.3 / 48.2 | 110.1 / 203.7 | 287.8 | 49.3 / 125.1 | 102.7 / 169.3 | 290.4 | 48.9 / 125.3 |
| 34 | `walkway` | equipment | 15.6 / 50.1 | 45.6 | 9.8 / 47.1 | 15.4 / 40.0 | 47.3 | 8.0 / 49.5 | 119.9 / 183.7 | 164.2 | 53.3 / 129.5 | 117.8 / 205.5 | 172.9 | 48.1 / 144.2 |
| 35 | `lift` | equipment | n/a | n/a | 8.5 / 47.0 | n/a | n/a | 9.5 / 47.1 | n/a | n/a | 44.3 / 114.2 | n/a | n/a | 49.2 / 133.7 |
| 36 | `stair-straight` | equipment | 6.4 / 45.5 | 44.6 | 5.9 / 46.2 | 14.3 / 39.0 | 50.3 | 5.8 / 52.6 | 92.8 / 156.7 | 258.3 | 38.6 / 121.2 | 88.8 / 156.9 | 262.0 | 39.6 / 127.1 |
| 37 | `stair-block` | equipment | 13.4 / 47.7 | 44.2 | 6.7 / 52.4 | 9.0 / 47.4 | 47.0 | 9.8 / 50.2 | 73.6 / 149.7 | 113.4 | 36.8 / 106.3 | 79.7 / 157.9 | 118.9 | 42.0 / 129.9 |
| 38 | `stair-left90` | equipment | 12.6 / 46.4 | 46.0 | 6.4 / 46.7 | 6.7 / 45.6 | 59.1 | 5.5 / 47.9 | 102.0 / 192.2 | 255.2 | 39.2 / 145.7 | 94.9 / 198.8 | 267.6 | 43.5 / 130.3 |
| 39 | `exit` | equipment | 15.1 / 37.4 | 52.9 | 6.9 / 51.7 | 11.8 / 46.1 | 51.2 | 8.8 / 42.5 | 83.6 / 164.3 | 327.4 | 41.2 / 121.6 | 86.9 / 153.1 | 236.0 | 48.6 / 132.3 |
| 40 | `exit-doorway-1` | equipment | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 95.1 / 150.2 | 275.0 | 28.7 / 102.3 | 93.1 / 169.7 | 258.5 | 30.1 / 112.0 |
| 41 | `exit-virtual` | equipment | 9.3 / 47.6 | 29.6 | 6.6 / 51.2 | 14.6 / 47.9 | 32.4 | 6.8 / 44.9 | 87.7 / 171.5 | 241.2 | 38.1 / 119.7 | 80.6 / 147.4 | 260.5 | 41.4 / 130.8 |
| 42 | `sign-ceiling` | decor-ceiling | 15.1 / 48.3 | 29.4 | 7.9 / 48.5 | 9.3 / 46.0 | 31.7 | 17.5 / 47.2 | 92.2 / 170.0 | 97.2 | 34.4 / 110.3 | 96.5 / 187.4 | 104.9 | 42.8 / 113.8 |
| 43 | `tv` | decor-ceiling | 17.0 / 40.3 | 17.1 | 6.9 / 48.0 | 14.2 / 47.2 | 18.4 | 6.6 / 46.6 | 108.7 / 172.3 | 92.9 | 34.8 / 110.0 | 111.7 / 184.1 | 190.3 | 43.6 / 127.9 |
| 44 | `tv-double` | decor-ceiling | 10.6 / 48.1 | 17.5 | 5.0 / 51.2 | 11.5 / 46.2 | 20.2 | 9.2 / 46.6 | 112.5 / 169.7 | 97.2 | 35.0 / 108.1 | 111.2 / 182.9 | 104.4 | 43.0 / 122.2 |
| 45 | `monitor-ceiling` | decor-ceiling | 8.4 / 44.7 | 23.2 | 12.4 / 53.6 | 14.2 / 48.4 | 26.4 | 8.5 / 46.4 | 88.5 / 153.5 | 91.2 | 36.3 / 110.3 | 90.7 / 157.5 | 102.2 | 42.9 / 112.3 |
| 46 | `clock` | decor-ceiling | 14.9 / 47.7 | 61.4 | 15.3 / 44.5 | 13.9 / 47.1 | 64.0 | 14.0 / 46.4 | 88.6 / 147.7 | 89.6 | 36.6 / 110.8 | 100.1 / 175.6 | 99.2 | 41.8 / 143.0 |
| 47 | `clock-digital` | decor-ceiling | 15.1 / 49.4 | 57.7 | 6.9 / 50.2 | 11.7 / 47.0 | 62.4 | 9.2 / 46.4 | 127.5 / 195.6 | 92.7 | 37.6 / 94.7 | 124.4 / 196.3 | 218.4 | 43.0 / 120.4 |
| 48 | `cctv` | decor-ceiling | 8.7 / 47.1 | 17.9 | 6.6 / 45.8 | 5.7 / 31.5 | 19.0 | 6.3 / 46.7 | 88.6 / 162.0 | 90.8 | 36.2 / 113.7 | 109.0 / 202.5 | 95.0 | 48.8 / 120.3 |
| 49 | `cctv-ptz` | decor-ceiling | 12.3 / 48.0 | 17.5 | 16.7 / 46.1 | 9.2 / 47.2 | 19.1 | 6.7 / 45.6 | 89.3 / 163.9 | 90.0 | 38.2 / 117.7 | 88.3 / 156.8 | 98.6 | 46.6 / 127.0 |
| 50 | `cctv-dome` | decor-ceiling | 10.0 / 46.8 | 17.1 | 16.4 / 56.2 | 14.0 / 49.4 | 19.4 | 6.6 / 48.1 | 84.7 / 171.1 | 89.6 | 35.7 / 112.2 | 91.0 / 165.5 | 102.1 | 54.0 / 126.6 |
| 51 | `light-circular` | decor-ceiling | 10.9 / 46.1 | 37.3 | 6.1 / 54.5 | 14.0 / 38.1 | 38.5 | 7.6 / 50.6 | 84.8 / 197.4 | 90.3 | 35.2 / 115.3 | 94.0 / 169.7 | 251.0 | 46.1 / 129.0 |
| 52 | `light-rectangular` | decor-ceiling | 16.2 / 65.5 | 36.1 | 6.9 / 48.2 | 15.0 / 50.5 | 38.6 | 8.3 / 45.5 | 80.8 / 152.2 | 84.5 | 35.1 / 110.6 | 91.3 / 181.7 | 106.3 | 45.7 / 162.8 |
| 53 | `vent` | decor-ceiling | 6.3 / 47.1 | 15.7 | 14.1 / 45.5 | 11.1 / 47.6 | 16.9 | 13.3 / 52.1 | 264.7 / 320.7 | 111.0 | 35.7 / 107.9 | 83.9 / 158.8 | 121.9 | 43.5 / 109.1 |
| 54 | `hanger-roof` | decor-ceiling | 13.2 / 37.3 | 23.7 | 5.7 / 45.5 | 13.1 / 45.4 | 28.8 | 6.4 / 46.7 | n/a | n/a | 102.0 / 248.9 | n/a | n/a | 110.7 / 222.2 |
| 55 | `sign-wall` | decor-wall | 16.6 / 50.4 | 25.2 | 5.7 / 44.9 | 12.5 / 45.5 | 26.1 | 6.5 / 46.3 | 79.1 / 137.0 | 136.4 | 28.1 / 136.7 | 87.4 / 137.3 | 87.8 | 29.4 / 92.9 |
| 56 | `billboard-wide` | decor-wall | 8.6 / 47.7 | 14.5 | 6.1 / 45.0 | 16.8 / 40.8 | 15.8 | 16.0 / 47.4 | 82.9 / 143.5 | 84.8 | 28.3 / 116.8 | 75.7 / 140.2 | 89.4 | 29.7 / 109.2 |
| 57 | `billboard-16x9-4m` | decor-wall | 8.0 / 45.4 | 14.6 | 6.0 / 46.3 | 6.1 / 47.1 | 15.6 | 6.8 / 45.5 | 156.9 / 220.4 | 119.0 | 28.1 / 132.3 | 185.9 / 251.3 | 113.4 | 29.5 / 91.5 |
| 58 | `glass-2x2` | decor-wall | 10.1 / 33.0 | 19.1 | 5.5 / 46.0 | 14.2 / 45.8 | 24.6 | 14.8 / 54.3 | 68.9 / 126.2 | 110.3 | 28.7 / 137.8 | 73.5 / 136.7 | 113.2 | 29.5 / 110.3 |
| 59 | `calligraphy-wei-h` | decor-wall | 12.0 / 46.7 | 14.2 | 5.0 / 50.6 | 15.4 / 51.0 | 15.6 | 6.3 / 45.6 | 102.6 / 157.0 | 89.9 | 28.3 / 135.9 | 104.2 / 159.3 | 95.3 | 30.3 / 112.1 |
| 60 | `linemap-wall` | decor-wall | 7.7 / 46.3 | 15.0 | 5.8 / 51.9 | 11.7 / 44.3 | 16.0 | 7.8 / 47.2 | 85.9 / 142.6 | 89.4 | 28.6 / 130.7 | 86.9 / 144.0 | 172.9 | 29.9 / 93.6 |
| 61 | `monitor-wall` | decor-wall | 21.5 / 50.3 | 27.9 | 5.0 / 46.3 | 13.9 / 35.1 | 28.7 | 14.8 / 46.0 | 89.6 / 147.8 | _refused_ | 252.1 / 368.3 | 101.5 / 158.9 | _refused_ | 95.7 / 216.2 |
| 62 | `urinal` | decor-wall | 17.8 / 44.9 | 14.7 | 5.3 / 44.9 | 15.7 / 49.0 | 16.5 | 7.1 / 45.8 | 92.8 / 163.7 | 93.3 | 28.6 / 106.6 | 92.3 / 146.0 | 90.3 | 29.9 / 87.8 |
| 63 | `mirror` | decor-wall | 16.3 / 42.8 | 16.1 | 6.5 / 47.4 | 11.9 / 46.2 | 16.2 | 8.7 / 48.1 | 81.6 / 138.5 | 79.4 | 29.0 / 99.3 | 78.8 / 159.9 | 84.1 | 32.8 / 110.3 |
| 64 | `tvm` | decor-floor | n/a | n/a | 7.2 / 47.9 | 10.0 / 45.7 | 31.1 | 7.7 / 45.8 | 76.8 / 155.7 | 102.7 | 37.3 / 113.9 | 84.5 / 165.3 | 115.2 | 45.4 / 146.6 |
| 65 | `vending` | decor-floor | 8.3 / 46.0 | 54.5 | 18.0 / 49.0 | 8.7 / 46.5 | 32.3 | 9.5 / 52.7 | 95.6 / 172.2 | 138.8 | 52.7 / 129.5 | 105.8 / 198.0 | 149.2 | 57.5 / 154.8 |
| 66 | `vending-wide` | decor-floor | 11.3 / 48.4 | 49.3 | 7.6 / 47.8 | 17.1 / 48.7 | 35.1 | 6.6 / 50.6 | 112.8 / 178.1 | 148.1 | 55.9 / 138.0 | 109.8 / 193.6 | 283.4 | 61.7 / 165.2 |
| 67 | `atm` | decor-floor | 10.4 / 47.6 | 49.3 | 7.4 / 43.0 | 6.6 / 45.4 | 36.1 | 13.8 / 54.4 | 79.0 / 137.8 | 102.0 | 34.0 / 125.1 | 83.3 / 155.2 | 126.0 | 43.9 / 113.7 |
| 68 | `xray-scanner` | decor-floor | 7.5 / 46.9 | 28.9 | 7.3 / 45.5 | 13.4 / 48.6 | 33.4 | 6.3 / 45.9 | 76.0 / 151.4 | 100.9 | 34.7 / 107.9 | 86.9 / 195.7 | 106.8 | 44.5 / 142.2 |
| 69 | `metal-detector` | decor-floor | 14.4 / 48.8 | 28.2 | 6.2 / 48.0 | 9.7 / 42.5 | 100.7 | 8.0 / 45.8 | 73.3 / 147.9 | 94.9 | 53.9 / 128.0 | 87.4 / 156.9 | 103.7 | 42.6 / 105.7 |
| 70 | `hanger-post` | decor-floor | 7.4 / 45.4 | 27.8 | 16.6 / 57.2 | 8.5 / 45.7 | 34.3 | 7.1 / 45.3 | 76.1 / 153.5 | 99.1 | 36.0 / 111.8 | 88.3 / 190.8 | 117.1 | 42.3 / 136.0 |
| 71 | `electrical-cabinet` | decor-floor | 6.3 / 38.3 | 27.1 | 11.6 / 50.7 | 12.3 / 46.5 | 31.4 | 8.9 / 45.7 | 75.5 / 150.5 | 98.3 | 35.7 / 112.7 | 87.9 / 162.0 | 108.0 | 42.7 / 143.5 |
| 72 | `tactile-guide` | decor-floor | 8.7 / 46.3 | 17.0 | 7.0 / 55.4 | 13.9 / 40.5 | 18.3 | 12.1 / 52.8 | 72.4 / 148.7 | 100.3 | 35.0 / 112.4 | 81.9 / 157.7 | 111.2 | 43.1 / 114.8 |
| 73 | `tactile-warning` | decor-floor | 16.0 / 48.4 | 16.8 | 6.5 / 45.7 | 11.7 / 46.6 | 18.2 | 5.9 / 47.2 | 82.8 / 152.2 | 102.8 | 39.6 / 116.4 | 89.4 / 161.8 | 111.9 | 47.6 / 122.2 |
| 74 | `tactile-warning-strip` | decor-floor | 13.7 / 37.4 | 17.3 | 6.6 / 47.7 | 15.8 / 49.0 | 18.0 | 7.2 / 40.1 | 82.4 / 147.3 | 101.7 | 38.8 / 120.6 | 93.2 / 167.9 | 110.8 | 47.5 / 124.6 |
| 75 | `floor-mark-boarding` | decor-floor | 8.7 / 44.4 | 16.6 | 5.8 / 46.4 | 12.7 / 48.8 | 19.1 | 8.9 / 35.0 | 75.5 / 151.3 | 91.5 | 36.1 / 113.1 | 84.7 / 162.9 | 101.8 | 43.4 / 115.3 |
| 76 | `floor-mark-waiting` | decor-floor | 11.2 / 36.2 | 17.7 | 5.8 / 48.5 | 14.1 / 49.0 | 19.0 | 6.6 / 46.6 | 76.2 / 151.8 | 94.2 | 61.3 / 137.6 | 88.5 / 159.2 | 100.7 | 45.8 / 115.7 |
| 77 | `floor-mark-direction` | decor-floor | 6.1 / 74.1 | 16.8 | 6.9 / 49.8 | 14.4 / 47.6 | 26.8 | 6.5 / 45.3 | 71.5 / 145.6 | 101.8 | 40.6 / 118.5 | 81.1 / 187.7 | 104.7 | 44.2 / 118.7 |
| 78 | `bench-steel-1` | decor-floor | 6.5 / 47.1 | 26.2 | 6.3 / 51.7 | 10.1 / 52.5 | 32.1 | 10.3 / 45.4 | 77.6 / 157.2 | 98.5 | 34.2 / 111.7 | 86.9 / 158.2 | 109.3 | 43.3 / 146.7 |
| 79 | `bench-wood-1` | decor-floor | 12.2 / 46.7 | 28.1 | 5.9 / 44.9 | 9.9 / 47.9 | 31.5 | 15.8 / 45.5 | 80.6 / 157.6 | 102.3 | 42.6 / 118.7 | 88.9 / 159.2 | 112.4 | 43.7 / 163.1 |
| 80 | `shelf-dark-tall` | decor-floor | 13.2 / 48.2 | 27.5 | 5.8 / 45.6 | 16.2 / 38.7 | 33.0 | 15.7 / 53.9 | 97.0 / 175.2 | 148.3 | 57.7 / 136.5 | 103.1 / 149.4 | 147.6 | 64.6 / 133.2 |
| 81 | `shelf-cooler` | decor-floor | 11.0 / 45.7 | 28.1 | 7.4 / 47.4 | 13.0 / 63.0 | 33.6 | 7.5 / 50.4 | 101.8 / 174.8 | 137.8 | 56.2 / 140.9 | 103.4 / 203.2 | 151.0 | 73.5 / 143.9 |
| 82 | `desk` | decor-floor | 13.1 / 48.3 | 22.3 | 14.5 / 45.7 | 15.6 / 49.0 | 22.9 | 21.4 / 44.4 | 98.6 / 181.0 | 114.0 | 36.9 / 109.9 | 106.9 / 186.0 | 124.8 | 49.0 / 117.6 |
| 83 | `checkout` | decor-floor | 12.0 / 47.1 | 26.9 | 5.9 / 53.1 | 15.1 / 40.6 | 34.0 | 16.7 / 56.3 | 91.6 / 175.4 | 122.2 | 49.6 / 130.2 | 117.7 / 190.5 | 124.7 | 54.6 / 124.5 |
| 84 | `checkout-cafe-pastry` | decor-floor | 6.0 / 47.0 | 26.4 | 5.9 / 45.1 | 13.4 / 47.2 | 33.4 | 35.1 / 71.3 | 95.8 / 161.6 | 190.6 | 55.7 / 132.2 | 99.7 / 170.5 | 130.8 | 60.2 / 134.9 |
| 85 | `cubicle` | decor-floor | 7.5 / 47.2 | 26.5 | 17.7 / 56.3 | 10.3 / 43.5 | 50.1 | 10.0 / 50.1 | 85.1 / 148.3 | 105.6 | 34.9 / 111.8 | 106.4 / 151.1 | 115.9 | 43.0 / 146.0 |
| 86 | `cubicle-toilet` | decor-floor | 7.9 / 44.1 | 25.9 | 14.3 / 54.3 | 13.8 / 38.2 | 32.6 | 12.0 / 53.4 | 82.5 / 156.9 | 102.0 | 35.0 / 114.7 | 88.8 / 160.8 | 127.1 | 43.4 / 114.4 |
| 87 | `sink` | decor-floor | 9.8 / 45.5 | 27.1 | 8.5 / 47.7 | 14.6 / 38.3 | 36.8 | 13.2 / 51.7 | 74.3 / 159.5 | 96.9 | 36.5 / 116.0 | 83.6 / 191.5 | 107.7 | 43.8 / 111.7 |
| 88 | `bin` | decor-floor | 8.2 / 45.1 | 18.8 | 13.3 / 53.5 | 9.0 / 46.9 | 20.5 | 7.6 / 49.9 | 70.3 / 148.0 | 98.8 | 34.7 / 108.7 | 79.3 / 151.4 | 105.4 | 42.8 / 140.9 |
| 89 | `extinguisher` | decor-floor | 14.9 / 50.4 | 15.5 | 6.7 / 48.0 | 9.7 / 45.8 | 17.2 | 6.9 / 46.7 | 81.2 / 169.2 | 104.4 | 35.0 / 114.7 | 85.9 / 162.6 | 107.2 | 46.1 / 120.4 |
| 90 | `curtain-wall` | decor-floor | 12.5 / 46.8 | 26.5 | 7.2 / 46.0 | 15.8 / 50.8 | 35.6 | 11.4 / 46.3 | 85.9 / 169.4 | 104.2 | 38.8 / 114.4 | 91.5 / 193.1 | 111.9 | 42.1 / 110.3 |
| 91 | `psd-end` | decor-floor | 14.6 / 50.3 | 28.0 | 6.4 / 44.6 | 9.8 / 45.7 | 32.4 | 5.3 / 50.2 | 79.9 / 167.4 | 105.2 | 34.6 / 107.5 | 90.5 / 167.3 | 104.6 | 43.0 / 108.7 |
| 92 | `psd-end-cover` | decor-floor | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | _refused_ | 78.8 / 148.1 | — | 35.3 / 103.5 | 78.3 / 161.6 | — | 38.1 / 118.7 |
| 93 | `rail-signal` | decor-floor | 15.7 / 51.1 | 15.9 | 5.4 / 47.2 | 12.0 / 45.7 | 18.2 | 6.5 / 46.1 | 80.9 / 163.2 | 105.1 | 36.8 / 112.0 | 99.5 / 183.0 | 119.2 | 43.9 / 120.1 |
| 94 | `linemap-stand` | decor-floor | 8.6 / 45.5 | 15.8 | 13.2 / 51.6 | 15.1 / 51.8 | 17.3 | 13.1 / 54.7 | 76.2 / 154.4 | 107.8 | 36.3 / 116.2 | 84.9 / 207.9 | 124.8 | 45.4 / 127.1 |
| 95 | `door-steel-1` | decor-floor | 12.2 / 46.8 | 29.5 | 8.4 / 43.2 | 8.4 / 46.2 | 37.6 | 6.9 / 46.4 | 73.6 / 153.5 | 91.4 | 35.0 / 115.0 | 78.5 / 154.7 | 104.1 | 42.2 / 113.5 |
| 96 | `noise-barrier` | decor-floor | 7.9 / 43.4 | 26.6 | 7.3 / 46.6 | 15.4 / 50.4 | 34.0 | 7.5 / 57.6 | 76.1 / 155.9 | 109.0 | 33.8 / 108.2 | 92.8 / 211.5 | 126.0 | 43.8 / 118.8 |
| 97 | `sidewalk` | decor-outdoor | n/a | n/a | 12.6 / 53.3 | n/a | n/a | 7.6 / 46.1 | n/a | n/a | 42.2 / 120.3 | n/a | n/a | 43.7 / 129.4 |
| 98 | `lawn` | decor-outdoor | n/a | n/a | 6.2 / 46.7 | n/a | n/a | 7.5 / 49.5 | n/a | n/a | 44.2 / 129.6 | n/a | n/a | 42.0 / 125.2 |
| 99 | `lawn-striped` | decor-outdoor | n/a | n/a | 9.5 / 47.0 | n/a | n/a | 6.0 / 45.1 | n/a | n/a | 43.3 / 125.0 | n/a | n/a | 42.6 / 123.5 |
| 100 | `tree` | decor-outdoor | 8.5 / 46.5 | 17.0 | 8.0 / 47.7 | 5.4 / 43.8 | 17.4 | 13.2 / 52.4 | 93.7 / 170.1 | 104.1 | 45.6 / 124.1 | 91.8 / 187.5 | 101.8 | 49.8 / 147.1 |
| 101 | `road` | decor-outdoor | n/a | n/a | 6.6 / 45.9 | n/a | n/a | 18.4 / 45.3 | n/a | n/a | 39.9 / 119.6 | n/a | n/a | 38.9 / 120.1 |
| 102 | `traffic-light` | decor-outdoor | 5.6 / 46.1 | 15.4 | 8.8 / 47.8 | 7.1 / 45.3 | 16.9 | 9.2 / 47.9 | 87.9 / 152.3 | 100.0 | 38.6 / 124.1 | 86.4 / 155.4 | 103.8 | 40.8 / 122.8 |
| 103 | `ac-unit` | decor-outdoor | 12.5 / 46.3 | 35.3 | 5.5 / 46.2 | 9.5 / 46.1 | 31.4 | 6.3 / 45.2 | 112.8 / 186.1 | 108.9 | 40.2 / 122.6 | 101.8 / 189.5 | 106.4 | 38.8 / 121.7 |
| 104 | `guidepost` | decor-outdoor | 11.4 / 46.0 | 14.5 | 14.4 / 54.3 | 15.4 / 48.7 | 17.1 | 6.4 / 48.2 | 84.4 / 146.1 | 140.2 | 39.9 / 104.4 | 86.9 / 187.4 | 144.9 | 38.3 / 115.5 |
| 105 | `busstop-short` | decor-outdoor | 12.3 / 47.4 | 15.4 | 5.1 / 45.7 | 8.1 / 47.2 | 17.1 | 14.9 / 53.6 | 91.5 / 175.5 | 119.3 | 47.9 / 127.8 | 86.0 / 150.2 | 122.7 | 47.5 / 132.4 |
| 106 | `cctv-post` | decor-outdoor | 12.7 / 46.7 | 18.0 | 5.4 / 46.3 | 12.5 / 46.5 | 19.3 | 6.7 / 46.3 | 85.2 / 160.4 | 99.2 | 42.0 / 122.6 | 84.2 / 171.6 | 105.8 | 60.5 / 210.6 |
| 107 | `court-pickleball` | decor-outdoor | 9.5 / 45.9 | 41.1 | 13.4 / 53.2 | 10.8 / 46.9 | 48.0 | 8.1 / 46.1 | 129.5 / 191.8 | 133.5 | 42.7 / 111.9 | 126.2 / 198.9 | 159.1 | 39.4 / 119.1 |
| 108 | `court-divider` | decor-outdoor | 11.0 / 48.0 | 28.7 | 5.7 / 46.0 | 7.7 / 47.5 | 32.9 | 6.0 / 52.3 | 85.6 / 163.2 | 97.0 | 38.1 / 126.7 | 80.9 / 157.8 | 103.8 | 41.8 / 123.4 |


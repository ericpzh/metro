# Unity per-model LOD geometry inventory

Measured triangle counts for Unity `6000.6.12f1` independent 3-tier models (`High`, `Balanced`, `Low`). Each tier ships as an independent prefab under `Resources/ModelTiers/{High,Balanced,Low}/` (sharing canonical High URP materials/textures) or direct single-tier procedural C# geometry, and switching tiers enters the loading screen, unloads the previous tier, and loads only the new tier. Counts are per-model geometry inventory across all triangle submeshes, not station totals, draw-call counts, or FPS estimates. See [performance.md](performance.md) for methodology, frame-rate captures, and open gates, and [editor-action-matrix.md](editor-action-matrix.md) for the web editor action matrix.

Summary: **336 rigid prefabs** (302 with `Low < High`, 11847 / 11847 distinct meshes backed by independent 3-tier prefabs), **3 procedural tier probes**, and **50 train formations**.

## Low triangle target

Low targets at least 50% fewer triangles than High for every model. A pass requires LOD2 × 2 ≤ LOD0 before rounding. Zero-triangle geometry and unchanged two-triangle quads are exceptions. The retained paths listed below have explicit geometry-preservation exceptions.

| Model family | Pass | Miss | Exception | Unmeasured |
| --- | ---: | ---: | ---: | ---: |
| Rigid prefabs | 289 | 31 | 16 | 0 |
| Procedural probes | 3 | 0 | 0 | 0 |
| Train formations | 50 | 0 | 0 | 0 |

Refresh the measurements and runtime coverage from a closed Unity project with:
```powershell
./unity/scripts/metro-unity.ps1 lod-inventory
./unity/scripts/metro-unity.ps1 lod-coverage
node tools/unity-assets/audit-runtime-models.mjs .preview/unity/model-inventory/runtime-model-inventory.json
node tools/unity-assets/audit-model-lod-coverage.mjs .preview/unity/model-inventory/runtime-model-inventory.json .preview/unity/model-lod-rigid-coverage.csv .preview/unity/model-lod-coverage.json
node tools/unity-assets/write-model-lod-inventory.mjs
```
Pass `--strict` to exit with an error when an inventoried shipped model misses the target or lacks valid triangle counts.

## Rigid prefabs (equipment, decor & structures)

Every runtime rigid prefab under `unity/Assets/StationDesigner/Generated/Prefabs/` with its independent tier prefabs under `Resources/ModelTiers/{High,Balanced,Low}/<Prefab>.prefab` (referencing mesh-only libraries in `Generated/ModelTierMeshes/{Balanced,Low}/` and canonical shared URP materials), summed across all `MeshFilter` instances in each tier prefab and sorted descending by `High` triangles. Each tier is constructed directly by the Three.js model builders at its target detail tier (`high`, `balanced`, `low`) with zero runtime simplification.

| Prefab | Runtime keys | 3-tier meshes | LOD2 (Low) | LOD1 (Balanced) | LOD0 (High) | Low / High | Target |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `VendingWide` | vending-wide | 184 / 184 | 86 | 7262 | 28150 | 0.3% | Pass |
| `BridgeKit` | — | 123 / 123 | 1536 | 11730 | 25364 | 6.1% | Pass |
| `TrackKit` | generated:track | 70 / 70 | 1016 | 8048 | 25216 | 4.0% | Pass |
| `TrackGantry` | — | 72 / 72 | 896 | 5780 | 20632 | 4.3% | Pass |
| `AcUnit` | ac-unit | 23 / 23 | 240 | 5724 | 20414 | 1.2% | Pass |
| `Bridge` | bridge | 52 / 52 | 560 | 4864 | 20016 | 2.8% | Pass |
| `ShelfCooler` | shelf-cooler | 71 / 71 | 642 | 10218 | 18482 | 3.5% | Pass |
| `ShelfCoolerDark` | shelf-cooler-dark | 71 / 71 | 642 | 10218 | 18482 | 3.5% | Pass |
| `Tree` | tree | 2 / 2 | 396 | 5847 | 18432 | 2.1% | Pass |
| `BenchPerforated2` | — | 108 / 108 | 44 | 3300 | 16344 | 0.3% | Pass |
| `ExtinguisherGlass` | extinguisher-glass | 22 / 22 | 32 | 4504 | 16272 | 0.2% | Pass |
| `CheckoutCafePastry4m` | — | 142 / 142 | 218 | 6668 | 15788 | 1.4% | Pass |
| `TreeAshTall` | tree-ash-tall | 2 / 2 | 264 | 6394 | 15140 | 1.7% | Pass |
| `VehicleMoped` | — | 8 / 8 | 420 | 2024 | 13772 | 3.0% | Pass |
| `ShelfClothingWall` | shelf-clothing-wall | 32 / 32 | 54 | 4070 | 13694 | 0.4% | Pass |
| `TrackTunnel` | — | 39 / 39 | 1456 | 4972 | 13556 | 10.7% | Pass |
| `VehicleBusMosaic` | — | 8 / 8 | 477 | 3335 | 13439 | 3.5% | Pass |
| `VehicleBusOrange` | — | 8 / 8 | 448 | 3246 | 13254 | 3.4% | Pass |
| `ShelfFruitIsland` | shelf-fruit-island | 62 / 62 | 464 | 5806 | 12996 | 3.6% | Pass |
| `ShelfBags` | shelf-bags | 105 / 105 | 118 | 4144 | 12680 | 0.9% | Pass |
| `TrackDetails` | — | 35 / 35 | 508 | 4024 | 12608 | 4.0% | Pass |
| `ShelfFruitTiered` | shelf-fruit-tiered | 71 / 71 | 386 | 5308 | 12278 | 3.1% | Pass |
| `ShelfCafeBackbar4` | shelf-cafe-backbar-4 | 71 / 71 | 142 | 5522 | 11672 | 1.2% | Pass |
| `ShelfCoolerOpen` | shelf-cooler-open | 55 / 55 | 402 | 6282 | 11646 | 3.5% | Pass |
| `ShopStock` | — | 39 / 39 | 0 | 10254 | 11504 | 0.0% | Pass |
| `CheckoutCafePastry3m` | checkout-cafe-pastry-3m | 118 / 118 | 210 | 4808 | 11228 | 1.9% | Pass |
| `CityExitChengdu` | — | 69 / 69 | 2048 | 5128 | 11156 | 18.4% | Pass |
| `VehicleBicycle` | — | 8 / 8 | 432 | 2240 | 10700 | 4.0% | Pass |
| `Vending` | vending | 109 / 109 | 82 | 2774 | 10620 | 0.8% | Pass |
| `RoofCanopy` | roof-canopy | 17 / 17 | 56 | 888 | 10432 | 0.5% | Pass |
| `RailSignal` | rail-signal | 13 / 13 | 66 | 1256 | 10036 | 0.7% | Pass |
| `TreePine` | tree-pine | 2 / 2 | 272 | 4011 | 9980 | 2.7% | Pass |
| `ShelfClothingShoes` | shelf-clothing-shoes | 43 / 43 | 50 | 3476 | 9464 | 0.5% | Pass |
| `Bench` | bench-seat-2 | 123 / 123 | 44 | 996 | 9168 | 0.5% | Pass |
| `FenceRoadHoop` | fence-road-hoop | 119 / 119 | 220 | 996 | 8772 | 2.5% | Pass |
| `ShelfWhiteTall` | shelf-white-tall | 43 / 43 | 198 | 4066 | 8458 | 2.3% | Pass |
| `AcUnitCompactWall` | — | 20 / 20 | 232 | 2658 | 8342 | 2.8% | Pass |
| `Desk` | — | 266 / 266 | 60 | 592 | 8304 | 0.7% | Pass |
| `ShelfDarkTall` | shelf-dark-tall | 42 / 42 | 198 | 4066 | 8146 | 2.4% | Pass |
| `ShelfClothingRail` | shelf-clothing-rail | 27 / 27 | 58 | 2470 | 8038 | 0.7% | Pass |
| `TreeMaple` | tree-maple | 2 / 2 | 256 | 3271 | 7996 | 3.2% | Pass |
| `TreeOak` | tree-oak | 2 / 2 | 252 | 3437 | 7996 | 3.2% | Pass |
| `ShelfOvenCounter` | shelf-oven-counter | 38 / 38 | 362 | 2266 | 7922 | 4.6% | Pass |
| `AcUnitCompact` | ac-unit-compact | 20 / 20 | 184 | 2582 | 7774 | 2.4% | Pass |
| `ShelfClothingTable` | shelf-clothing-table | 32 / 32 | 62 | 1894 | 7656 | 0.8% | Pass |
| `Cubicle` | cubicle | 45 / 45 | 32 | 1076 | 7408 | 0.4% | Pass |
| `ShelfBooks` | shelf-books | 46 / 46 | 66 | 3138 | 7242 | 0.9% | Pass |
| `ShelfWire` | shelf-wire | 49 / 49 | 308 | 3164 | 7180 | 4.3% | Pass |
| `CheckoutCafePastry2m` | checkout-cafe-pastry-2m | 94 / 94 | 202 | 3100 | 7144 | 2.8% | Pass |
| `TreeAspen` | tree-aspen | 2 / 2 | 280 | 2254 | 7080 | 4.0% | Pass |
| `BenchPerforated1` | bench-perforated-1 | 54 / 54 | 28 | 1396 | 6928 | 0.4% | Pass |
| `Urinal` | urinal | 16 / 16 | 468 | 2808 | 6880 | 6.8% | Pass |
| `CityExitWuhan` | — | 84 / 84 | 1917 | 3487 | 6848 | 28.0% | Pass |
| `TreeBlossom` | tree-blossom | 2 / 2 | 312 | 2444 | 6716 | 4.6% | Pass |
| `TreeCamphor` | tree-camphor | 2 / 2 | 308 | 2519 | 6716 | 4.6% | Pass |
| `VehicleSuv` | — | 7 / 7 | 304 | 1280 | 6548 | 4.6% | Pass |
| `DeskScreening` | — | 208 / 208 | 54 | 578 | 6518 | 0.8% | Pass |
| `CityExitNanjing` | — | 66 / 66 | 1326 | 2788 | 6440 | 20.6% | Pass |
| `VehicleSedan` | — | 7 / 7 | 308 | 1204 | 6376 | 4.8% | Pass |
| `CctvPost` | cctv-post | 20 / 20 | 376 | 1868 | 6120 | 6.1% | Pass |
| `CubicleToilet` | cubicle-toilet | 23 / 23 | 292 | 968 | 5924 | 4.9% | Pass |
| `Gate` | generated:gate-fence, gate | 47 / 47 | 44 | 1356 | 5758 | 0.8% | Pass |
| `CctvPtz` | cctv-ptz | 15 / 15 | 332 | 1616 | 5672 | 5.9% | Pass |
| `StairLeftForward` | stair-leftForward | 140 / 140 | 242 | 2064 | 5650 | 4.3% | Pass |
| `StairRightForward` | stair-rightForward | 140 / 140 | 242 | 2064 | 5650 | 4.3% | Pass |
| `StairLeft180` | stair-left180 | 136 / 136 | 232 | 1996 | 5518 | 4.2% | Pass |
| `StairRight180` | stair-right180 | 136 / 136 | 232 | 1996 | 5518 | 4.2% | Pass |
| `StairCenterForward` | stair-centerForward | 132 / 132 | 222 | 1928 | 5384 | 4.1% | Pass |
| `StairLeft90` | stair-left90 | 132 / 132 | 222 | 1928 | 5384 | 4.1% | Pass |
| `StairRight90` | stair-right90 | 132 / 132 | 222 | 1928 | 5384 | 4.1% | Pass |
| `ShelfCafeBackbar2` | shelf-cafe-backbar-2 | 58 / 58 | 104 | 2566 | 5338 | 1.9% | Pass |
| `GateNew` | gate-new | 37 / 37 | 60 | 1496 | 5314 | 1.1% | Pass |
| `CctvDome` | cctv-dome | 11 / 11 | 296 | 1468 | 5208 | 5.7% | Pass |
| `CityExitChongqing` | — | 58 / 58 | 1018 | 2170 | 5024 | 20.3% | Pass |
| `TreeBush` | tree-bush | 2 / 2 | 248 | 1582 | 5024 | 4.9% | Pass |
| `RoofTruss` | roof-truss | 25 / 25 | 32 | 600 | 4920 | 0.7% | Pass |
| `ShelfFoodBakery` | shelf-food-bakery | 25 / 25 | 106 | 1858 | 4898 | 2.2% | Pass |
| `ShelfWhiteShort` | shelf-white-short | 36 / 36 | 148 | 2304 | 4848 | 3.1% | Pass |
| `CityBusstopShenzhenLong` | — | 88 / 88 | 74 | 1718 | 4838 | 1.5% | Pass |
| `CityBusstopNanjingLong` | — | 87 / 87 | 60 | 1716 | 4812 | 1.2% | Pass |
| `PlatformEdge` | generated:platform-edge | 123 / 123 | 3762 | 4738 | 4738 | 79.4% | Miss |
| `ShelfCafeBackbar` | shelf-cafe-backbar | 59 / 59 | 118 | 2278 | 4690 | 2.5% | Pass |
| `StairStraight` | stair-straight | 98 / 98 | 154 | 1520 | 4660 | 3.3% | Pass |
| `TvDouble` | tv-double | 20 / 20 | 28 | 2340 | 4564 | 0.6% | Pass |
| `CityBusstopShanghaiLong` | — | 56 / 56 | 60 | 1728 | 4544 | 1.3% | Pass |
| `CityExitShenzhen` | — | 78 / 78 | 1476 | 2572 | 4474 | 33.0% | Pass |
| `Tv` | tv | 16 / 16 | 22 | 1966 | 4406 | 0.5% | Pass |
| `CityBusstopWuhanLong` | — | 70 / 70 | 60 | 1656 | 4248 | 1.4% | Pass |
| `Walkway` | walkway | 23 / 23 | 446 | 4202 | 4202 | 10.6% | Pass |
| `BenchSeat1` | bench-seat-1 | 55 / 55 | 28 | 540 | 4144 | 0.7% | Pass |
| `CityBusstopTianjinLong` | — | 58 / 58 | 60 | 1512 | 4104 | 1.5% | Pass |
| `CityBusstopBeijingLong` | — | 56 / 56 | 74 | 1478 | 4070 | 1.8% | Pass |
| `BusstopLong` | busstop-long | 52 / 52 | 60 | 1440 | 4032 | 1.5% | Pass |
| `CityExitShanghai` | — | 73 / 73 | 900 | 2362 | 4028 | 22.3% | Pass |
| `Billboard16x9_4m` | billboard-16x9-4m | 6 / 6 | 4 | 2114 | 4018 | 0.1% | Pass |
| `CityBusstopChongqingLong` | — | 56 / 56 | 74 | 1418 | 4010 | 1.8% | Pass |
| `CityBusstopZhengzhouLong` | — | 55 / 55 | 60 | 1476 | 3924 | 1.5% | Pass |
| `NoiseBarrier` | noise-barrier | 14 / 14 | 58 | 588 | 3892 | 1.5% | Pass |
| `CityBusstopXianLong` | — | 64 / 64 | 60 | 1680 | 3888 | 1.5% | Pass |
| `MonitorWall` | monitor-wall | 100 / 100 | 16 | 2005 | 3841 | 0.4% | Pass |
| `Billboard4x3_4m` | billboard-4x3-4m | 6 / 6 | 4 | 2058 | 3786 | 0.1% | Pass |
| `CityExitBeijing` | — | 73 / 73 | 1020 | 2215 | 3777 | 27.0% | Pass |
| `Billboard16x9_3m` | billboard-16x9-3m | 6 / 6 | 4 | 2058 | 3738 | 0.1% | Pass |
| `ExitCovered3` | exit-covered-3 | 77 / 77 | 832 | 1668 | 3700 | 22.5% | Pass |
| `NoiseBarrierHalf` | noise-barrier-half | 14 / 14 | 58 | 588 | 3700 | 1.6% | Pass |
| `CheckoutCafe4m` | checkout-cafe-4m | 159 / 159 | 162 | 1748 | 3682 | 4.4% | Pass |
| `ElectricalCabinetDistribution` | electrical-cabinet-distribution | 119 / 119 | 16 | 1072 | 3592 | 0.4% | Pass |
| `RoofTapered` | roof-tapered | 36 / 36 | 48 | 684 | 3552 | 1.4% | Pass |
| `CityExitGuangzhou` | — | 82 / 82 | 892 | 1684 | 3496 | 25.5% | Pass |
| `Exit` | exit | 77 / 77 | 832 | 1624 | 3436 | 24.2% | Pass |
| `BuildingTall` | building-tall | 2 / 2 | 160 | 1100 | 3372 | 4.7% | Pass |
| `CheckoutCafe3m` | checkout-cafe-3m | 135 / 135 | 154 | 1590 | 3364 | 4.6% | Pass |
| `Escalator` | escalator, generated:escalator | 25 / 25 | 360 | 3362 | 3362 | 10.7% | Pass |
| `CityBusstopHangzhouLong` | — | 50 / 50 | 60 | 1368 | 3360 | 1.8% | Pass |
| `LinemapStand` | linemap-stand | 22 / 22 | 16 | 1736 | 3348 | 0.5% | Pass |
| `CityBusstopChengduLong` | — | 48 / 48 | 60 | 1344 | 3336 | 1.8% | Pass |
| `CityBusstopShenzhenShort` | — | 68 / 68 | 54 | 1210 | 3298 | 1.6% | Pass |
| `CityBusstopNanjingShort` | — | 65 / 65 | 40 | 1184 | 3248 | 1.2% | Pass |
| `CityExitXian4` | — | 61 / 61 | 814 | 1752 | 3244 | 25.1% | Pass |
| `Billboard4x3_3m` | billboard-4x3-3m | 6 / 6 | 4 | 1778 | 3230 | 0.1% | Pass |
| `BenchWood1` | bench-wood-1 | 43 / 43 | 136 | 228 | 3204 | 4.2% | Pass |
| `BenchWood2` | bench-wood-2 | 43 / 43 | 136 | 228 | 3204 | 4.2% | Pass |
| `CityExitXian3` | — | 61 / 61 | 814 | 1706 | 3130 | 26.0% | Pass |
| `ShelfIceCream` | shelf-ice-cream | 43 / 43 | 86 | 1506 | 3126 | 2.8% | Pass |
| `CheckoutCafe2m` | — | 111 / 111 | 146 | 1432 | 3046 | 4.8% | Pass |
| `ExitCovered1` | exit-covered-1 | 77 / 77 | 832 | 1578 | 3028 | 27.5% | Pass |
| `CityExitXian2` | — | 61 / 61 | 814 | 1662 | 3016 | 27.0% | Pass |
| `MonitorCeiling` | monitor-ceiling | 14 / 14 | 20 | 1132 | 3016 | 0.7% | Pass |
| `CheckoutCafePastry` | checkout-cafe-pastry | 70 / 70 | 194 | 1368 | 3008 | 6.4% | Pass |
| `CityBusstopShanghaiShort` | — | 41 / 41 | 40 | 1148 | 2996 | 1.3% | Pass |
| `ClockDigital` | clock-countdown, clock-digital | 10 / 10 | 32 | 1024 | 2984 | 1.1% | Pass |
| `CityExitXian1` | — | 61 / 61 | 814 | 1616 | 2896 | 28.1% | Pass |
| `BenchOffice1` | bench-office-1 | 89 / 89 | 16 | 420 | 2892 | 0.6% | Pass |
| `CityExitTianjin4` | — | 66 / 66 | 748 | 1532 | 2886 | 25.9% | Pass |
| `Billboard16x9_2m` | billboard-16x9-2m | 6 / 6 | 4 | 1590 | 2870 | 0.1% | Pass |
| `CityExitZhengzhou4` | — | 60 / 60 | 696 | 1486 | 2846 | 24.5% | Pass |
| `PillarThick` | — | 6 / 6 | 48 | 576 | 2844 | 1.7% | Pass |
| `SignCeiling` | sign-ceiling | 12 / 12 | 18 | 1250 | 2802 | 0.6% | Pass |
| `CityExitTianjin3` | — | 66 / 66 | 748 | 1486 | 2772 | 27.0% | Pass |
| `Billboard4x3_2m` | billboard-4x3-2m | 6 / 6 | 4 | 1558 | 2758 | 0.1% | Pass |
| `CityBusstopWuhanShort` | — | 50 / 50 | 40 | 1064 | 2744 | 1.5% | Pass |
| `CityExitZhengzhou3` | — | 60 / 60 | 696 | 1440 | 2732 | 25.5% | Pass |
| `FenceSteelBlue` | fence-steel-blue | 40 / 40 | 70 | 732 | 2724 | 2.6% | Pass |
| `ExitUncovered3` | exit-uncovered-3 | 19 / 19 | 402 | 1080 | 2680 | 15.0% | Pass |
| `Extinguisher` | extinguisher | 20 / 20 | 12 | 358 | 2666 | 0.5% | Pass |
| `CityExitTianjin2` | — | 66 / 66 | 748 | 1442 | 2658 | 28.1% | Pass |
| `CityBusstopTianjinShort` | — | 42 / 42 | 40 | 968 | 2648 | 1.5% | Pass |
| `ExtinguisherCompact` | extinguisher-compact | 20 / 20 | 12 | 334 | 2642 | 0.5% | Pass |
| `CityBusstopBeijingShort` | — | 41 / 41 | 54 | 946 | 2626 | 2.1% | Pass |
| `TrafficLightArm12` | traffic-light-arm-12 | 16 / 16 | 114 | 766 | 2620 | 4.4% | Pass |
| `CityExitZhengzhou2` | — | 60 / 60 | 696 | 1396 | 2618 | 26.6% | Pass |
| `CityBusstopChongqingShort` | — | 41 / 41 | 54 | 934 | 2614 | 2.1% | Pass |
| `RampJoin` | — | 2 / 2 | 2612 | 2612 | 2612 | 100.0% | Miss |
| `CityExitHangzhou4` | — | 58 / 58 | 734 | 1420 | 2590 | 28.3% | Pass |
| `BusstopShort` | busstop-short | 37 / 37 | 40 | 908 | 2588 | 1.5% | Pass |
| `Cctv` | cctv | 27 / 27 | 124 | 356 | 2588 | 4.8% | Pass |
| `ExitUncovered2` | exit-uncovered-2 | 19 / 19 | 402 | 1032 | 2554 | 15.7% | Pass |
| `Sink` | — | 21 / 21 | 112 | 800 | 2548 | 4.4% | Pass |
| `CityExitTianjin1` | — | 66 / 66 | 748 | 1396 | 2538 | 29.5% | Pass |
| `CityExitZhengzhou1` | — | 60 / 60 | 696 | 1350 | 2498 | 27.9% | Pass |
| `ShelfFoodSnacks` | shelf-food-snacks | 35 / 35 | 106 | 1058 | 2498 | 4.2% | Pass |
| `TrafficLightArm9` | traffic-light-arm-9 | 15 / 15 | 100 | 716 | 2498 | 4.0% | Pass |
| `CityExitHangzhou3` | — | 58 / 58 | 734 | 1374 | 2482 | 29.6% | Pass |
| `LinemapWall` | linemap-wall | 15 / 15 | 4 | 1310 | 2482 | 0.2% | Pass |
| `CityBusstopZhengzhouShort` | — | 40 / 40 | 40 | 944 | 2480 | 1.6% | Pass |
| `Clock` | clock | 134 / 134 | 184 | 824 | 2472 | 7.4% | Pass |
| `HangerRoof` | hanger-roof | 6 / 6 | 18 | 252 | 2472 | 0.7% | Pass |
| `CityBusstopXianShort` | — | 47 / 47 | 40 | 1064 | 2456 | 1.6% | Pass |
| `ExitUncovered1` | exit-uncovered-1 | 19 / 19 | 402 | 980 | 2428 | 16.6% | Pass |
| `CityExitHangzhou2` | — | 58 / 58 | 734 | 1330 | 2374 | 30.9% | Pass |
| `CheckoutGeneric4m` | checkout-generic-4m | 51 / 51 | 28 | 654 | 2314 | 1.2% | Pass |
| `BillboardPanorama` | billboard-panorama | 6 / 6 | 4 | 1354 | 2290 | 0.2% | Pass |
| `CityExitHangzhou1` | — | 58 / 58 | 734 | 1284 | 2266 | 32.4% | Pass |
| `BillboardLarge` | billboard-large | 6 / 6 | 4 | 1202 | 2218 | 0.2% | Pass |
| `ShelfOdenCounter` | shelf-oden-counter | 30 / 30 | 212 | 1000 | 2188 | 9.7% | Pass |
| `ElectricalCabinetAutomation` | electrical-cabinet-automation | 91 / 91 | 20 | 860 | 2060 | 1.0% | Pass |
| `BillboardPortrait` | billboard-portrait | 6 / 6 | 4 | 1054 | 2022 | 0.2% | Pass |
| `CheckoutCafe` | checkout-cafe | 74 / 74 | 114 | 936 | 1986 | 5.7% | Pass |
| `CityGuidepostChongqing` | — | 6 / 6 | 46 | 868 | 1940 | 2.4% | Pass |
| `TactileWarningStrip` | tactile-warning-strip | 2 / 2 | 2 | 972 | 1932 | 0.1% | Pass |
| `ElectricalCabinet` | electrical-cabinet | 94 / 94 | 18 | 534 | 1926 | 0.9% | Pass |
| `CityBusstopChengduShort` | — | 35 / 35 | 40 | 824 | 1916 | 2.1% | Pass |
| `StreetLamp` | — | 9 / 9 | 34 | 584 | 1916 | 1.8% | Pass |
| `CityBusstopHangzhouShort` | — | 37 / 37 | 40 | 800 | 1892 | 2.1% | Pass |
| `ShopShelves` | — | 24 / 24 | 106 | 1058 | 1884 | 5.6% | Pass |
| `BillboardStandard` | billboard-standard | 6 / 6 | 4 | 1074 | 1854 | 0.2% | Pass |
| `BuildingShort` | building-short | 2 / 2 | 108 | 1072 | 1854 | 5.8% | Pass |
| `CheckoutGeneric3m` | checkout-generic-3m | 46 / 46 | 28 | 562 | 1822 | 1.5% | Pass |
| `Atm` | atm | 64 / 64 | 112 | 220 | 1804 | 6.2% | Pass |
| `HangerPost` | hanger-post | 6 / 6 | 14 | 228 | 1792 | 0.8% | Pass |
| `BenchSteel1` | bench-steel-1 | 22 / 22 | 12 | 256 | 1784 | 0.7% | Pass |
| `BenchSteel2` | bench-steel-2 | 22 / 22 | 12 | 256 | 1784 | 0.7% | Pass |
| `Lift` | generated:lift, lift | 148 / 148 | 240 | 1776 | 1776 | 13.5% | Pass |
| `TrafficLightArm6` | traffic-light-arm-6 | 12 / 12 | 76 | 514 | 1726 | 4.4% | Pass |
| `BillboardSquare` | billboard-square | 6 / 6 | 4 | 906 | 1650 | 0.2% | Pass |
| `ElectricalCabinetRegulated` | electrical-cabinet-regulated | 68 / 68 | 16 | 472 | 1640 | 1.0% | Pass |
| `BillboardWide` | billboard-wide | 6 / 6 | 4 | 894 | 1626 | 0.2% | Pass |
| `PillarSlim` | generated:pillar-run | 6 / 6 | 16 | 240 | 1596 | 1.0% | Pass |
| `FenceStreetPicket` | fence-street-picket | 25 / 25 | 54 | 372 | 1584 | 3.4% | Pass |
| `Tvm` | tvm | 23 / 23 | 124 | 292 | 1570 | 7.9% | Pass |
| `BridgeNoiseBarrier` | — | 128 / 128 | 744 | 1536 | 1536 | 48.4% | Pass |
| `Checkout2m` | checkout-2m | 57 / 57 | 90 | 430 | 1478 | 6.1% | Pass |
| `Checkout3m` | — | 57 / 57 | 90 | 430 | 1478 | 6.1% | Pass |
| `Checkout4m` | — | 57 / 57 | 90 | 430 | 1478 | 6.1% | Pass |
| `Checkout` | checkout | 56 / 56 | 86 | 418 | 1466 | 5.9% | Pass |
| `TvmRecharge` | tvm-recharge | 8 / 8 | 52 | 138 | 1374 | 3.8% | Pass |
| `CheckoutGeneric2m` | checkout-generic-2m | 42 / 42 | 28 | 470 | 1330 | 2.1% | Pass |
| `FenceIron` | fence-iron | 16 / 16 | 72 | 384 | 1280 | 5.6% | Pass |
| `CityGuidepostWuhan` | — | 11 / 11 | 40 | 628 | 1204 | 3.3% | Pass |
| `TvmRechargeWall` | tvm-recharge-wall | 7 / 7 | 44 | 114 | 1150 | 3.8% | Pass |
| `TrafficLightArm3` | traffic-light-arm-3 | 9 / 9 | 52 | 364 | 1090 | 4.8% | Pass |
| `RoofShell` | roof-shell | 5 / 5 | 8 | 264 | 912 | 0.9% | Pass |
| `TrafficLight` | traffic-light | 9 / 9 | 34 | 284 | 878 | 3.9% | Pass |
| `NoiseBarrierRailing` | noise-barrier-railing | 5 / 5 | 32 | 192 | 868 | 3.7% | Pass |
| `XrayScanner` | xray-scanner | 70 / 70 | 52 | 384 | 840 | 6.2% | Pass |
| `DoorWood2` | — | 43 / 43 | 24 | 448 | 836 | 2.9% | Pass |
| `DoorWood2H3` | — | 43 / 43 | 24 | 448 | 836 | 2.9% | Pass |
| `DoorGlass2` | — | 41 / 41 | 24 | 424 | 812 | 3.0% | Pass |
| `DoorGlass2H3` | — | 41 / 41 | 24 | 424 | 812 | 3.0% | Pass |
| `DoorSteel2` | door-steel-2 | 41 / 41 | 24 | 424 | 812 | 3.0% | Pass |
| `DoorSteel2H3` | — | 41 / 41 | 24 | 424 | 812 | 3.0% | Pass |
| `TactileWarning` | tactile-warning | 2 / 2 | 2 | 412 | 812 | 0.2% | Pass |
| `DoorWood1` | door-wood-1 | 26 / 26 | 20 | 344 | 732 | 2.7% | Pass |
| `DoorWood1H3` | — | 26 / 26 | 20 | 344 | 732 | 2.7% | Pass |
| `DoorGlass1` | door-glass-1 | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorGlass1H3` | — | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorSteel1` | door-steel-1 | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorSteel1H3` | — | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `PlatformEdgeHousing` | — | 31 / 31 | 688 | 720 | 720 | 95.6% | Miss |
| `FenceGate` | fence-gate | 18 / 18 | 38 | 192 | 624 | 6.1% | Pass |
| `CityGuidepostNanjing` | — | 3 / 3 | 16 | 304 | 592 | 2.7% | Pass |
| `BridgePillar` | — | 3 / 3 | 48 | 576 | 576 | 8.3% | Pass |
| `MetalDetector` | metal-detector | 45 / 45 | 48 | 228 | 540 | 8.9% | Pass |
| `Fence` | fence | 18 / 18 | 26 | 144 | 488 | 5.3% | Pass |
| `TicketBooth` | generated:booth-info, generated:booth-ticket | 37 / 37 | 414 | 414 | 414 | 100.0% | Miss |
| `TrafficLightPedestrian` | traffic-light-pedestrian | 8 / 8 | 26 | 174 | 378 | 6.9% | Pass |
| `CheckoutGeneric` | checkout-generic | 33 / 33 | 28 | 284 | 368 | 7.6% | Pass |
| `StreetDecor` | — | 41 / 41 | 97 | 320 | 320 | 30.3% | Pass |
| `BridgeRailing` | — | 26 / 26 | 240 | 312 | 312 | 76.9% | Miss |
| `LawnGrassPaver` | — | 1 / 1 | 2 | 312 | 312 | 0.6% | Pass |
| `RampSurface` | — | 2 / 2 | 300 | 300 | 300 | 100.0% | Miss |
| `LightCircular` | — | 2 / 2 | 18 | 128 | 256 | 7.0% | Pass |
| `ShopCounter` | — | 23 / 23 | 28 | 256 | 256 | 10.9% | Pass |
| `Roof` | roof | 4 / 4 | 4 | 60 | 252 | 1.6% | Pass |
| `CourtBadminton` | court-badminton | 20 / 20 | 100 | 228 | 228 (+1 line) | 43.9% | Pass |
| `SidewalkCobble` | sidewalk-cobble | 1 / 1 | 12 | 228 | 228 | 5.3% | Pass |
| `ShopRoom` | shop-room | 18 / 18 | 216 | 216 | 216 | 100.0% | Miss |
| `StructureCeiling` | — | 2 / 2 | 216 | 216 | 216 | 100.0% | Miss |
| `StructureFloor` | — | 2 / 2 | 216 | 216 | 216 | 100.0% | Miss |
| `Bin` | bin | 32 / 32 | 26 | 136 | 204 | 12.7% | Pass |
| `CityGuidepostShenzhen` | — | 11 / 11 | 36 | 104 | 200 | 18.0% | Pass |
| `CourtPickleball` | court-pickleball | 17 / 17 | 88 | 192 | 192 (+1 line) | 45.8% | Pass |
| `RetailRoom` | — | 16 / 16 | 192 | 192 | 192 | 100.0% | Miss |
| `Vent` | vent | 14 / 14 | 32 | 120 | 168 | 19.0% | Pass |
| `StructureWall` | — | 1 / 1 | 160 | 160 | 160 | 100.0% | Miss |
| `CityGuidepostShanghai` | — | 9 / 9 | 36 | 84 | 156 | 23.1% | Pass |
| `CourtDivider` | court-divider | 11 / 11 | 52 | 84 | 132 | 39.4% | Pass |
| `Sidewalk` | sidewalk | 1 / 1 | 12 | 132 | 132 | 9.1% | Pass |
| `SidewalkRedBrick` | sidewalk-red-brick | 1 / 1 | 12 | 132 | 132 | 9.1% | Pass |
| `SidewalkStripe` | sidewalk-stripe | 1 / 1 | 12 | 132 | 132 | 9.1% | Pass |
| `SidewalkSlate` | sidewalk-slate | 1 / 1 | 12 | 120 | 120 | 10.0% | Pass |
| `PlatformEdgeHeader` | — | 11 / 11 | 112 | 112 | 112 | 100.0% | Miss |
| `SidewalkBasketweave` | sidewalk-basketweave | 1 / 1 | 12 | 108 | 108 | 11.1% | Pass |
| `SidewalkRoseGranite` | sidewalk-rose-granite | 1 / 1 | 12 | 96 | 96 | 12.5% | Pass |
| `SidewalkWarmStone` | sidewalk-warm-stone | 1 / 1 | 12 | 96 | 96 | 12.5% | Pass |
| `StructureFinishes` | — | 3 / 3 | 88 | 88 | 88 | 100.0% | Miss |
| `PsdEnd` | generated:psd-end-full, psd-end | 6 / 6 | 22 | 78 | 78 | 28.2% | Pass |
| `CityGuidepostBeijing` | — | 12 / 12 | 44 | 64 | 64 | 68.8% | Miss |
| `CityGuidepostTianjin` | — | 12 / 12 | 48 | 64 | 64 | 75.0% | Miss |
| `CityGuidepostGuangzhou` | — | 17 / 17 | 57 | 60 | 60 | 95.0% | Miss |
| `CurtainWall` | generated:curtain-wall, curtain-wall | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `ExitVirtual` | exit-virtual | 17 / 17 | 46 | 60 | 60 | 76.7% | Miss |
| `Glass1x1` | glass-1x1 | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass1x2` | glass-1x2 | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass1x4` | — | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass2x1` | glass-2x1 | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass2x2` | glass-2x2 | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass2x4` | glass-2x4 | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass3x1` | glass-3x1 | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass3x2` | glass-3x2 | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass3x4` | — | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Glass4x4` | — | 5 / 5 | 18 | 60 | 60 | 30.0% | Pass |
| `Guidepost` | — | 17 / 17 | 57 | 60 | 60 | 95.0% | Miss |
| `SidewalkChecker` | sidewalk-checker | 1 / 1 | 12 | 60 | 60 | 20.0% | Pass |
| `SidewalkGranite` | sidewalk-granite | 1 / 1 | 12 | 60 | 60 | 20.0% | Pass |
| `TactileGuide` | tactile-guide | 5 / 5 | 10 | 20 | 60 | 16.7% | Pass |
| `PlatformEdgeDecals` | — | 29 / 29 | 58 | 58 | 58 | 100.0% | Miss |
| `StationPanels` | — | 8 / 8 | 56 | 56 | 56 | 100.0% | Miss |
| `CityGuidepostChengdu` | — | 13 / 13 | 49 | 50 | 50 | 98.0% | Miss |
| `Road` | road | 5 / 5 | 8 | 50 | 50 | 16.0% | Pass |
| `StreetArrows` | — | 5 / 5 | 50 | 50 | 50 | 100.0% | Miss |
| `LawnSteppingStone` | — | 1 / 1 | 2 | 48 | 48 | 4.2% | Pass |
| `StairBlock` | generated:stair, stair-block | 4 / 4 | 34 | 48 | 48 | 70.8% | Miss |
| `LawnStriped` | — | 1 / 1 | 2 | 36 | 36 | 5.6% | Pass |
| `CityGuidepostXian` | — | 6 / 6 | 24 | 32 | 32 | 75.0% | Miss |
| `CityGuidepostZhengzhou` | — | 6 / 6 | 24 | 32 | 32 | 75.0% | Miss |
| `CityGuidepostHangzhou` | — | 4 / 4 | 20 | 28 | 28 | 71.4% | Miss |
| `CityDoorwayBeijing` | — | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `CityDoorwayChengdu` | — | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `CityDoorwayChongqing` | — | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `CityDoorwayGuangzhou` | — | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `CityDoorwayNanjing` | — | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `CityDoorwayShanghai` | — | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `CityDoorwayShenzhen` | — | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `CityDoorwayWuhan` | — | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `ExitDoorway1` | exit-doorway-1 | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `ExitDoorway2` | exit-doorway-2 | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `ExitDoorway3` | exit-doorway-3 | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `ExitDoorway4` | exit-doorway-4 | 3 / 3 | 10 | 26 | 26 | 38.5% | Pass |
| `BridgeEdgeConcrete` | — | 2 / 2 | 24 | 24 | 24 | 100.0% | Miss |
| `Lawn` | lawn | 1 / 1 | 2 | 24 | 24 | 8.3% | Pass |
| `LawnClover` | — | 1 / 1 | 2 | 24 | 24 | 8.3% | Pass |
| `LawnDry` | — | 1 / 1 | 2 | 24 | 24 | 8.3% | Pass |
| `LawnMeadow` | — | 1 / 1 | 2 | 24 | 24 | 8.3% | Pass |
| `LightRectangular` | light-rectangular | 2 / 2 | 6 | 24 | 24 | 25.0% | Pass |
| `TrainMarkBeijing` | — | 2 / 2 | 14 | 14 | 14 | 100.0% | Miss |
| `TrainMarkChongqing` | — | 2 / 2 | 14 | 14 | 14 | 100.0% | Miss |
| `TrainMarkGuangzhou` | — | 2 / 2 | 14 | 14 | 14 | 100.0% | Miss |
| `TrainMarkNanjing` | — | 2 / 2 | 14 | 14 | 14 | 100.0% | Miss |
| `PsdEndCover` | psd-end-cover | 1 / 1 | 4 | 12 | 12 | 33.3% | Pass |
| `CalligraphyHeiH` | calligraphy-hei | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyHeiV` | — | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyKaiH` | calligraphy-chenfeng, calligraphy-foshu, calligraphy-huangyou, calligraphy-kai, calligraphy-liujianmaocao, calligraphy-longcang, calligraphy-mashanzheng, calligraphy-qiuhong, calligraphy-wenkai, calligraphy-xiaowei, calligraphy-xiaxing, calligraphy-yuanmo, calligraphy-zhimangxing | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyKaiV` | calligraphy-kai-v | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyLiH` | calligraphy-li | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyLiV` | — | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphySongH` | calligraphy-song | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphySongV` | — | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyWeiH` | calligraphy-wei | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyWeiV` | — | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyXingH` | calligraphy-xing | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyXingV` | — | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `FloorMarkBoarding` | floor-mark-boarding | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `FloorMarkDirection` | floor-mark-direction | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `FloorMarkWaiting` | floor-mark-waiting | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `SignWall` | sign-wall | 1 / 1 | 2 | 2 | 2 | 100.0% | Exception |

## Generated & retained procedural modules

Procedural C# builders that directly emit single-tier geometry for `ModelDetailTier` (`High`, `Balanced`, `Low`):

| Procedural model | LOD2 (Low) | LOD1 (Balanced) | LOD0 (High) | Low / High | Target | Policy |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| track (4-cell slab + catenary) | 668 | 3140 | 7128 | 9.4% | Pass | Direct per-tier fasteners, clips, bolts, insulators, and tubes. |
| track (4-cell ballast + catenary) | 962 | 3098 | 7406 | 13.0% | Pass | Direct per-tier crushed stone rocks, fasteners, and tubes. |
| lawn grass (meadow tile) | 0 | 132 | 2250 | 0.0% | Pass | High curved blades+flowers, Balanced tapered blades, Low slab-only. |

Explicitly retained procedural paths (same geometry across `LOD0`–`LOD2` to preserve motion, walk-contact, cutaway, or pick fidelity):

| Family / system | Policy |
| --- | --- |
| `escalator` | Step band, comb plate, landing, side shell, and handrails retain motion and section outlines. |
| `gate` | Gate leaf and adjacent fence retain exact span, gaps, hinges, and passable opening. |
| `glass` | Already built from flat panes and straight frames; pane edges and cutaway extents stay exact. |
| `lift` | Cabin, door leaf, and shaft surfaces retain floor stops, motion, and vertical cutaways. |
| `platform-edge` | Retains platform edge, independent moving leaves, infill gaps, and content surfaces. |
| `psd-end` | Retains exact return faces meeting the platform wall without opening seams. |
| `stair` | Treads, landings, and rails retain walk-contact and section silhouettes. |
| `station-cell-chunks` | Exposed cell faces stay exact across tiers for cuts, face picks, finishes, and ambient shading. |
| `construction-and-catalogue-previews` | Uses the active tier (`ModelDetailTiers.Active`) directly so zero High geometry stays resident in Balanced or Low. |

## Train models (车辆)

All 50 selectable formations (`A`/`B`/`C`/`D`/`L` × 2, 3, 4, 6, or 8 cars × Third-rail / Catenary), exported independently at `High`, `Balanced`, and `Low` tiers into `Resources/ModelTiers/{High,Balanced,Low}/Formation*.prefab` sharing canonical High materials and door/signage hierarchy.

Low submits **50.6%–75.3% fewer triangles** than High per formation. Only the active tier prefab is loaded in memory at a time; switching Model Detail enters the loading screen, unloads the previous tier, and loads the new tier.

| Train model | Third-rail LOD2 | Third-rail LOD1 | Third-rail LOD0 | Third-rail saved | Catenary LOD2 | Catenary LOD1 | Catenary LOD0 | Catenary saved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A-2 | 211302 | 298689 | 719056 | 70.6% (Pass) | 212622 | 304529 | 729376 | 70.8% (Pass) |
| A-3 | 278264 | 396170 | 1006093 | 72.3% (Pass) | 279584 | 402010 | 1016413 | 72.5% (Pass) |
| A-4 | 345226 | 493651 | 1293130 | 73.3% (Pass) | 346546 | 499491 | 1303450 | 73.4% (Pass) |
| A-6 | 479150 | 688613 | 1867204 | 74.3% (Pass) | 480470 | 694453 | 1877524 | 74.4% (Pass) |
| A-8 | 614598 | 886785 | 2448434 | 74.9% (Pass) | 616578 | 895545 | 2463914 | 75.0% (Pass) |
| B-2 | 174941 | 254229 | 626017 | 72.1% (Pass) | 176261 | 260069 | 636337 | 72.3% (Pass) |
| B-3 | 231511 | 337262 | 868024 | 73.3% (Pass) | 232831 | 343102 | 878344 | 73.5% (Pass) |
| B-4 | 288081 | 420295 | 1110031 | 74.0% (Pass) | 289401 | 426135 | 1120351 | 74.2% (Pass) |
| B-6 | 401221 | 586361 | 1594045 | 74.8% (Pass) | 402541 | 592201 | 1604365 | 74.9% (Pass) |
| B-8 | 515885 | 755637 | 2085215 | 75.3% (Pass) | 517865 | 764397 | 2100695 | 75.3% (Pass) |
| C-2 | 185377 | 262735 | 619135 | 70.1% (Pass) | 186697 | 268575 | 629455 | 70.3% (Pass) |
| C-3 | 243634 | 347591 | 861644 | 71.7% (Pass) | 244954 | 353431 | 871964 | 71.9% (Pass) |
| C-4 | 301891 | 432447 | 1104153 | 72.7% (Pass) | 303211 | 438287 | 1114473 | 72.8% (Pass) |
| C-6 | 418405 | 602159 | 1589171 | 73.7% (Pass) | 419725 | 607999 | 1599491 | 73.8% (Pass) |
| C-8 | 534919 | 771871 | 2074189 | 74.2% (Pass) | 536239 | 777711 | 2084509 | 74.3% (Pass) |
| D-2 | 281549 | 353003 | 569955 | 50.6% (Pass) | 282877 | 358851 | 580283 | 51.3% (Pass) |
| D-3 | 378920 | 474277 | 788340 | 51.9% (Pass) | 380248 | 480125 | 798668 | 52.4% (Pass) |
| D-4 | 476291 | 595551 | 1006725 | 52.7% (Pass) | 477619 | 601399 | 1017053 | 53.0% (Pass) |
| D-6 | 671033 | 838099 | 1443495 | 53.5% (Pass) | 672361 | 843947 | 1453823 | 53.8% (Pass) |
| D-8 | 865775 | 1080647 | 1880265 | 54.0% (Pass) | 867103 | 1086495 | 1890593 | 54.1% (Pass) |
| L-2 | 154146 | 219238 | 532534 | 71.1% (Pass) | 155466 | 225078 | 542854 | 71.4% (Pass) |
| L-3 | 205438 | 292227 | 741268 | 72.3% (Pass) | 206758 | 298067 | 751588 | 72.5% (Pass) |
| L-4 | 256730 | 365216 | 950002 | 73.0% (Pass) | 258050 | 371056 | 960322 | 73.1% (Pass) |
| L-6 | 360838 | 514404 | 1374626 | 73.8% (Pass) | 362818 | 523164 | 1390106 | 73.9% (Pass) |
| L-8 | 463422 | 660382 | 1792094 | 74.1% (Pass) | 465402 | 669142 | 1807574 | 74.3% (Pass) |

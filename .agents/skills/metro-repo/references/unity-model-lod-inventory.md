# Unity per-model LOD geometry inventory

Measured triangle counts for Unity `6000.6.12f1` independent 3-tier models (`High`, `Balanced`, `Low`). Each tier ships as an independent prefab under `Resources/ModelTiers/{High,Balanced,Low}/` (sharing canonical High URP materials/textures) or direct single-tier procedural C# geometry, and switching tiers enters the loading screen, unloads the previous tier, and loads only the new tier. Counts are per-model geometry inventory across all triangle submeshes, not station totals, draw-call counts, or FPS estimates. See [performance.md](performance.md) for methodology, frame-rate captures, and open gates, and [editor-action-matrix.md](editor-action-matrix.md) for the web editor action matrix.

Summary: **336 rigid prefabs** (302 with `Low < High`, 11187 / 11187 distinct meshes backed by independent 3-tier prefabs), **3 procedural tier probes**, and **50 train formations**.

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
| `VendingWide` | vending-wide | 184 / 184 | 86 | 7262 | 46038 | 0.2% | Pass |
| `AcUnit` | ac-unit | 23 / 23 | 240 | 5936 | 35010 | 0.7% | Pass |
| `ShelfFruitIsland` | shelf-fruit-island | 62 / 62 | 464 | 5806 | 30708 | 1.5% | Pass |
| `ShelfFruitTiered` | shelf-fruit-tiered | 71 / 71 | 386 | 5128 | 30470 | 1.3% | Pass |
| `ShelfCooler` | shelf-cooler | 71 / 71 | 642 | 10218 | 30290 | 2.1% | Pass |
| `ShelfCoolerDark` | shelf-cooler-dark | 71 / 71 | 642 | 10218 | 30290 | 2.1% | Pass |
| `CheckoutCafePastry4m` | — | 142 / 142 | 218 | 6188 | 29036 | 0.8% | Pass |
| `BridgeKit` | — | 123 / 123 | 1536 | 7690 | 25364 | 6.1% | Pass |
| `TrackKit` | generated:track | 70 / 70 | 1016 | 2752 | 25216 | 4.0% | Pass |
| `ShelfClothingWall` | shelf-clothing-wall | 32 / 32 | 54 | 13766 | 25110 | 0.2% | Pass |
| `ShelfOvenCounter` | shelf-oven-counter | 38 / 38 | 362 | 2986 | 22938 | 1.6% | Pass |
| `ShelfCafeBackbar4` | shelf-cafe-backbar-4 | 71 / 71 | 142 | 5522 | 21072 | 0.7% | Pass |
| `TrackGantry` | — | 72 / 72 | 896 | 3032 | 20632 | 4.3% | Pass |
| `ShelfBags` | shelf-bags | 105 / 105 | 118 | 10516 | 20620 | 0.6% | Pass |
| `CheckoutCafePastry3m` | checkout-cafe-pastry-3m | 118 / 118 | 210 | 4468 | 20604 | 1.0% | Pass |
| `Bridge` | bridge | 52 / 52 | 560 | 2888 | 20016 | 2.8% | Pass |
| `BenchPerforated2` | — | 108 / 108 | 44 | 3300 | 19128 | 0.2% | Pass |
| `ShelfCoolerOpen` | shelf-cooler-open | 55 / 55 | 402 | 6282 | 18590 | 2.2% | Pass |
| `Tree` | tree | 2 / 2 | 396 | 5847 | 18432 | 2.1% | Pass |
| `Vending` | vending | 109 / 109 | 82 | 2774 | 16460 | 0.5% | Pass |
| `ExtinguisherGlass` | extinguisher-glass | 22 / 22 | 32 | 4504 | 16272 | 0.2% | Pass |
| `ShelfClothingShoes` | shelf-clothing-shoes | 43 / 43 | 50 | 9040 | 15496 | 0.3% | Pass |
| `TreeAshTall` | tree-ash-tall | 2 / 2 | 264 | 6394 | 15140 | 1.7% | Pass |
| `Bench` | bench-seat-2 | 123 / 123 | 44 | 996 | 15088 | 0.3% | Pass |
| `ShelfClothingTable` | shelf-clothing-table | 32 / 32 | 62 | 9560 | 14840 | 0.4% | Pass |
| `AcUnitCompactWall` | — | 20 / 20 | 232 | 2952 | 14528 | 1.6% | Pass |
| `ShelfClothingRail` | shelf-clothing-rail | 27 / 27 | 58 | 7870 | 14450 | 0.4% | Pass |
| `ShelfWhiteTall` | shelf-white-tall | 43 / 43 | 198 | 4066 | 14442 | 1.4% | Pass |
| `ShelfDarkTall` | shelf-dark-tall | 42 / 42 | 198 | 4066 | 14130 | 1.4% | Pass |
| `RailSignal` | rail-signal | 13 / 13 | 66 | 1256 | 14124 | 0.5% | Pass |
| `ShelfFoodBakery` | shelf-food-bakery | 25 / 25 | 106 | 1858 | 13858 | 0.8% | Pass |
| `VehicleMoped` | — | 8 / 8 | 420 | 2024 | 13772 | 3.0% | Pass |
| `AcUnitCompact` | ac-unit-compact | 20 / 20 | 184 | 2876 | 13736 | 1.3% | Pass |
| `TrackTunnel` | — | 39 / 39 | 1456 | 2324 | 13556 | 10.7% | Pass |
| `VehicleBusMosaic` | — | 8 / 8 | 477 | 3335 | 13439 | 3.5% | Pass |
| `VehicleBusOrange` | — | 8 / 8 | 448 | 3246 | 13254 | 3.4% | Pass |
| `CheckoutCafePastry2m` | checkout-cafe-pastry-2m | 94 / 94 | 202 | 2880 | 12824 | 1.6% | Pass |
| `TrackDetails` | — | 35 / 35 | 508 | 1376 | 12608 | 4.0% | Pass |
| `Cubicle` | cubicle | 45 / 45 | 32 | 1076 | 12400 | 0.3% | Pass |
| `ShelfWire` | shelf-wire | 49 / 49 | 308 | 3164 | 11756 | 2.6% | Pass |
| `ShopStock` | — | 39 / 39 | 0 | 11504 | 11504 | 0.0% | Pass |
| `RoofCanopy` | roof-canopy | 17 / 17 | 56 | 888 | 11328 | 0.5% | Pass |
| `VehicleBicycle` | — | 8 / 8 | 432 | 2208 | 10700 | 4.0% | Pass |
| `TreePine` | tree-pine | 2 / 2 | 272 | 4011 | 9980 | 2.7% | Pass |
| `RoofTruss` | roof-truss | 25 / 25 | 32 | 600 | 9848 | 0.3% | Pass |
| `CubicleToilet` | cubicle-toilet | 23 / 23 | 292 | 968 | 9764 | 3.0% | Pass |
| `ShelfCafeBackbar2` | shelf-cafe-backbar-2 | 58 / 58 | 104 | 2566 | 9506 | 1.1% | Pass |
| `BenchPerforated1` | bench-perforated-1 | 54 / 54 | 28 | 1396 | 9072 | 0.3% | Pass |
| `FenceRoadHoop` | fence-road-hoop | 119 / 119 | 220 | 996 | 8772 | 2.5% | Pass |
| `CityExitChengdu` | — | 47 / 47 | 498 | 3962 | 8730 | 5.7% | Pass |
| `ShelfCafeBackbar` | shelf-cafe-backbar | 59 / 59 | 118 | 2278 | 8358 | 1.4% | Pass |
| `Desk` | — | 266 / 266 | 60 | 592 | 8304 | 0.7% | Pass |
| `ShelfWhiteShort` | shelf-white-short | 36 / 36 | 148 | 2304 | 8272 | 1.8% | Pass |
| `TreeMaple` | tree-maple | 2 / 2 | 256 | 3271 | 7996 | 3.2% | Pass |
| `TreeOak` | tree-oak | 2 / 2 | 252 | 3437 | 7996 | 3.2% | Pass |
| `ElectricalCabinetDistribution` | electrical-cabinet-distribution | 119 / 119 | 16 | 1072 | 7960 | 0.2% | Pass |
| `ShelfBooks` | shelf-books | 46 / 46 | 66 | 3138 | 7242 | 0.9% | Pass |
| `TreeAspen` | tree-aspen | 2 / 2 | 280 | 2254 | 7080 | 4.0% | Pass |
| `Urinal` | urinal | 16 / 16 | 468 | 2808 | 6880 | 6.8% | Pass |
| `BenchSeat1` | bench-seat-1 | 55 / 55 | 28 | 540 | 6768 | 0.4% | Pass |
| `TreeBlossom` | tree-blossom | 2 / 2 | 312 | 2444 | 6716 | 4.6% | Pass |
| `TreeCamphor` | tree-camphor | 2 / 2 | 308 | 2519 | 6716 | 4.6% | Pass |
| `VehicleSuv` | — | 7 / 7 | 304 | 1280 | 6548 | 4.6% | Pass |
| `DeskScreening` | — | 208 / 208 | 54 | 578 | 6518 | 0.8% | Pass |
| `VehicleSedan` | — | 7 / 7 | 308 | 1204 | 6376 | 4.8% | Pass |
| `CctvPost` | cctv-post | 20 / 20 | 376 | 1888 | 6304 | 6.0% | Pass |
| `TvDouble` | tv-double | 20 / 20 | 28 | 2400 | 6076 | 0.5% | Pass |
| `RoofTapered` | roof-tapered | 36 / 36 | 48 | 684 | 6016 | 0.8% | Pass |
| `Tv` | tv | 16 / 16 | 22 | 2066 | 6006 | 0.4% | Pass |
| `Billboard16x9_4m` | billboard-16x9-4m | 6 / 6 | 4 | 2334 | 5938 | 0.1% | Pass |
| `CctvPtz` | cctv-ptz | 15 / 15 | 332 | 1616 | 5808 | 5.7% | Pass |
| `Gate` | generated:gate-fence, gate | 47 / 47 | 44 | 1356 | 5758 | 0.8% | Pass |
| `ShelfIceCream` | shelf-ice-cream | 43 / 43 | 86 | 1506 | 5694 | 1.5% | Pass |
| `BenchWood1` | bench-wood-1 | 43 / 43 | 136 | 228 | 5652 | 2.4% | Pass |
| `BenchWood2` | bench-wood-2 | 43 / 43 | 136 | 228 | 5652 | 2.4% | Pass |
| `StairLeftForward` | stair-leftForward | 140 / 140 | 234 | 2016 | 5650 | 4.1% | Pass |
| `StairRightForward` | stair-rightForward | 140 / 140 | 234 | 2016 | 5650 | 4.1% | Pass |
| `CityBusstopShenzhenLong` | — | 88 / 88 | 74 | 1718 | 5606 | 1.3% | Pass |
| `CityBusstopNanjingLong` | — | 87 / 87 | 60 | 1716 | 5580 | 1.1% | Pass |
| `StairLeft180` | stair-left180 | 136 / 136 | 224 | 1948 | 5518 | 4.1% | Pass |
| `StairRight180` | stair-right180 | 136 / 136 | 224 | 1948 | 5518 | 4.1% | Pass |
| `Billboard4x3_4m` | billboard-4x3-4m | 6 / 6 | 4 | 2278 | 5482 | 0.1% | Pass |
| `StairCenterForward` | stair-centerForward | 132 / 132 | 214 | 1880 | 5384 | 4.0% | Pass |
| `StairLeft90` | stair-left90 | 132 / 132 | 214 | 1880 | 5384 | 4.0% | Pass |
| `StairRight90` | stair-right90 | 132 / 132 | 214 | 1880 | 5384 | 4.0% | Pass |
| `ShelfOdenCounter` | shelf-oden-counter | 30 / 30 | 212 | 1000 | 5356 | 4.0% | Pass |
| `Billboard16x9_3m` | billboard-16x9-3m | 6 / 6 | 4 | 2278 | 5322 | 0.1% | Pass |
| `CheckoutCafe4m` | checkout-cafe-4m | 159 / 159 | 162 | 1748 | 5322 | 3.0% | Pass |
| `GateNew` | gate-new | 37 / 37 | 60 | 1496 | 5314 | 1.1% | Pass |
| `CityBusstopShanghaiLong` | — | 56 / 56 | 60 | 1728 | 5312 | 1.1% | Pass |
| `CheckoutCafePastry` | checkout-cafe-pastry | 70 / 70 | 194 | 1288 | 5216 | 3.7% | Pass |
| `CctvDome` | cctv-dome | 11 / 11 | 296 | 1468 | 5208 | 5.7% | Pass |
| `LinemapStand` | linemap-stand | 22 / 22 | 16 | 1916 | 5204 | 0.3% | Pass |
| `TreeBush` | tree-bush | 2 / 2 | 248 | 1582 | 5024 | 4.9% | Pass |
| `MonitorWall` | monitor-wall | 100 / 100 | 16 | 2045 | 5017 | 0.3% | Pass |
| `CityBusstopWuhanLong` | — | 70 / 70 | 60 | 1656 | 5016 | 1.2% | Pass |
| `CheckoutCafe3m` | checkout-cafe-3m | 135 / 135 | 154 | 1590 | 5004 | 3.1% | Pass |
| `CityBusstopTianjinLong` | — | 58 / 58 | 60 | 1512 | 4872 | 1.2% | Pass |
| `CityBusstopBeijingLong` | — | 56 / 56 | 74 | 1478 | 4838 | 1.5% | Pass |
| `CityBusstopZhengzhouLong` | — | 55 / 55 | 60 | 1476 | 4820 | 1.2% | Pass |
| `BusstopLong` | busstop-long | 52 / 52 | 60 | 1440 | 4800 | 1.3% | Pass |
| `CityBusstopChongqingLong` | — | 56 / 56 | 74 | 1418 | 4778 | 1.5% | Pass |
| `PlatformEdge` | generated:platform-edge | 123 / 123 | 4674 | 4674 | 4738 | 98.6% | Miss |
| `CheckoutCafe2m` | — | 111 / 111 | 146 | 1432 | 4686 | 3.1% | Pass |
| `StairStraight` | stair-straight | 98 / 98 | 150 | 1496 | 4660 | 3.2% | Pass |
| `ShelfFoodSnacks` | shelf-food-snacks | 35 / 35 | 106 | 1058 | 4658 | 2.3% | Pass |
| `CityBusstopXianLong` | — | 64 / 64 | 60 | 1680 | 4656 | 1.3% | Pass |
| `CityExitWuhan` | — | 58 / 58 | 108 | 2414 | 4634 | 2.3% | Pass |
| `Billboard4x3_3m` | billboard-4x3-3m | 6 / 6 | 4 | 1958 | 4558 | 0.1% | Pass |
| `HangerRoof` | hanger-roof | 6 / 6 | 18 | 252 | 4264 | 0.4% | Pass |
| `ClockDigital` | clock-countdown, clock-digital | 10 / 10 | 32 | 1084 | 4216 | 0.8% | Pass |
| `Walkway` | walkway | 23 / 23 | 446 | 4202 | 4202 | 10.6% | Pass |
| `MonitorCeiling` | monitor-ceiling | 14 / 14 | 20 | 1212 | 4152 | 0.5% | Pass |
| `CityBusstopHangzhouLong` | — | 50 / 50 | 60 | 1368 | 4128 | 1.5% | Pass |
| `CityBusstopChengduLong` | — | 48 / 48 | 60 | 1344 | 4104 | 1.5% | Pass |
| `ElectricalCabinetAutomation` | electrical-cabinet-automation | 91 / 91 | 20 | 860 | 4076 | 0.5% | Pass |
| `NoiseBarrier` | noise-barrier | 12 / 12 | 58 | 588 | 3996 | 1.5% | Pass |
| `Billboard16x9_2m` | billboard-16x9-2m | 6 / 6 | 4 | 1730 | 3990 | 0.1% | Pass |
| `CityExitNanjing` | — | 38 / 38 | 350 | 1970 | 3818 | 9.2% | Pass |
| `CityBusstopShenzhenShort` | — | 68 / 68 | 54 | 1210 | 3810 | 1.4% | Pass |
| `NoiseBarrierHalf` | noise-barrier-half | 12 / 12 | 58 | 588 | 3804 | 1.5% | Pass |
| `Billboard4x3_2m` | billboard-4x3-2m | 6 / 6 | 4 | 1698 | 3766 | 0.1% | Pass |
| `CityBusstopNanjingShort` | — | 65 / 65 | 40 | 1184 | 3760 | 1.1% | Pass |
| `SignCeiling` | sign-ceiling | 12 / 12 | 18 | 1310 | 3754 | 0.5% | Pass |
| `HangerPost` | hanger-post | 6 / 6 | 14 | 228 | 3632 | 0.4% | Pass |
| `CityBusstopShanghaiShort` | — | 41 / 41 | 40 | 1148 | 3508 | 1.1% | Pass |
| `BuildingTall` | building-tall | 2 / 2 | 160 | 1100 | 3372 | 4.7% | Pass |
| `Escalator` | escalator, generated:escalator | 25 / 25 | 360 | 3362 | 3362 | 10.7% | Pass |
| `ElectricalCabinet` | electrical-cabinet | 94 / 94 | 18 | 534 | 3326 | 0.5% | Pass |
| `BillboardPanorama` | billboard-panorama | 6 / 6 | 4 | 1494 | 3298 | 0.1% | Pass |
| `CityBusstopWuhanShort` | — | 50 / 50 | 40 | 1064 | 3256 | 1.2% | Pass |
| `LinemapWall` | linemap-wall | 15 / 15 | 4 | 1410 | 3250 | 0.1% | Pass |
| `CityBusstopTianjinShort` | — | 42 / 42 | 40 | 968 | 3160 | 1.3% | Pass |
| `CityBusstopBeijingShort` | — | 41 / 41 | 54 | 946 | 3138 | 1.7% | Pass |
| `CityBusstopChongqingShort` | — | 41 / 41 | 54 | 934 | 3126 | 1.7% | Pass |
| `CityBusstopZhengzhouShort` | — | 40 / 40 | 40 | 944 | 3120 | 1.3% | Pass |
| `PillarThick` | — | 6 / 6 | 48 | 576 | 3116 | 1.5% | Pass |
| `BusstopShort` | busstop-short | 37 / 37 | 40 | 908 | 3100 | 1.3% | Pass |
| `BillboardLarge` | billboard-large | 6 / 6 | 4 | 1302 | 3082 | 0.1% | Pass |
| `CheckoutCafe` | checkout-cafe | 74 / 74 | 114 | 936 | 3046 | 3.7% | Pass |
| `Sink` | — | 21 / 21 | 112 | 800 | 2980 | 3.8% | Pass |
| `CityBusstopXianShort` | — | 47 / 47 | 40 | 1064 | 2968 | 1.3% | Pass |
| `BenchOffice1` | bench-office-1 | 89 / 89 | 16 | 420 | 2892 | 0.6% | Pass |
| `ElectricalCabinetRegulated` | electrical-cabinet-regulated | 68 / 68 | 16 | 472 | 2816 | 0.6% | Pass |
| `BillboardPortrait` | billboard-portrait | 6 / 6 | 4 | 1114 | 2742 | 0.1% | Pass |
| `Cctv` | cctv | 27 / 27 | 124 | 356 | 2724 | 4.6% | Pass |
| `FenceSteelBlue` | fence-steel-blue | 40 / 40 | 70 | 732 | 2724 | 2.6% | Pass |
| `BillboardStandard` | billboard-standard | 6 / 6 | 4 | 1174 | 2718 | 0.1% | Pass |
| `Extinguisher` | extinguisher | 20 / 20 | 12 | 358 | 2666 | 0.5% | Pass |
| `ExtinguisherCompact` | extinguisher-compact | 20 / 20 | 12 | 334 | 2642 | 0.5% | Pass |
| `TrafficLightArm12` | traffic-light-arm-12 | 16 / 16 | 114 | 670 | 2620 | 4.4% | Pass |
| `RampJoin` | — | 2 / 2 | 2612 | 2612 | 2612 | 100.0% | Miss |
| `Clock` | clock | 134 / 134 | 184 | 824 | 2608 | 7.1% | Pass |
| `PillarSlim` | generated:pillar-run | 6 / 6 | 16 | 240 | 2540 | 0.6% | Pass |
| `TrafficLightArm9` | traffic-light-arm-9 | 15 / 15 | 100 | 620 | 2498 | 4.0% | Pass |
| `BillboardSquare` | billboard-square | 6 / 6 | 4 | 1006 | 2466 | 0.2% | Pass |
| `BillboardWide` | billboard-wide | 6 / 6 | 4 | 994 | 2442 | 0.2% | Pass |
| `CityBusstopChengduShort` | — | 35 / 35 | 40 | 824 | 2428 | 1.6% | Pass |
| `Checkout2m` | checkout-2m | 57 / 57 | 90 | 430 | 2414 | 3.7% | Pass |
| `Checkout3m` | — | 57 / 57 | 90 | 430 | 2414 | 3.7% | Pass |
| `Checkout4m` | — | 57 / 57 | 90 | 430 | 2414 | 3.7% | Pass |
| `CityBusstopHangzhouShort` | — | 37 / 37 | 40 | 800 | 2404 | 1.7% | Pass |
| `Checkout` | checkout | 56 / 56 | 86 | 418 | 2402 | 3.6% | Pass |
| `CityExitChongqing` | — | 30 / 30 | 194 | 1214 | 2350 | 8.3% | Pass |
| `CheckoutGeneric4m` | checkout-generic-4m | 51 / 51 | 28 | 654 | 2314 | 1.2% | Pass |
| `BenchSteel1` | bench-steel-1 | 22 / 22 | 12 | 256 | 2136 | 0.6% | Pass |
| `BenchSteel2` | bench-steel-2 | 22 / 22 | 12 | 256 | 2136 | 0.6% | Pass |
| `CityGuidepostChongqing` | — | 6 / 6 | 46 | 868 | 1940 | 2.4% | Pass |
| `TactileWarningStrip` | tactile-warning-strip | 2 / 2 | 2 | 972 | 1932 | 0.1% | Pass |
| `StreetLamp` | — | 9 / 9 | 34 | 584 | 1916 | 1.8% | Pass |
| `CityExitShenzhen` | — | 56 / 56 | 166 | 1028 | 1908 | 8.7% | Pass |
| `ShopShelves` | — | 24 / 24 | 106 | 1058 | 1884 | 5.6% | Pass |
| `BuildingShort` | building-short | 2 / 2 | 108 | 1072 | 1854 | 5.8% | Pass |
| `CheckoutGeneric3m` | checkout-generic-3m | 46 / 46 | 28 | 562 | 1822 | 1.5% | Pass |
| `Atm` | atm | 64 / 64 | 112 | 220 | 1804 | 6.2% | Pass |
| `Lift` | generated:lift, lift | 148 / 148 | 240 | 1776 | 1776 | 13.5% | Pass |
| `TrafficLightArm6` | traffic-light-arm-6 | 12 / 12 | 76 | 418 | 1726 | 4.4% | Pass |
| `FenceStreetPicket` | fence-street-picket | 25 / 25 | 54 | 372 | 1584 | 3.4% | Pass |
| `Tvm` | tvm | 23 / 23 | 124 | 292 | 1570 | 7.9% | Pass |
| `CityExitBeijing` | — | 44 / 44 | 152 | 876 | 1542 | 9.9% | Pass |
| `BridgeNoiseBarrier` | — | 128 / 128 | 744 | 1536 | 1536 | 48.4% | Pass |
| `TvmRecharge` | tvm-recharge | 8 / 8 | 52 | 138 | 1374 | 3.8% | Pass |
| `CheckoutGeneric2m` | checkout-generic-2m | 42 / 42 | 28 | 470 | 1330 | 2.1% | Pass |
| `FenceIron` | fence-iron | 16 / 16 | 72 | 384 | 1280 | 5.6% | Pass |
| `CityGuidepostWuhan` | — | 11 / 11 | 40 | 628 | 1204 | 3.3% | Pass |
| `CityExitShanghai` | — | 43 / 43 | 115 | 642 | 1170 | 9.8% | Pass |
| `TvmRechargeWall` | tvm-recharge-wall | 7 / 7 | 44 | 114 | 1150 | 3.8% | Pass |
| `TrafficLightArm3` | traffic-light-arm-3 | 9 / 9 | 52 | 268 | 1090 | 4.8% | Pass |
| `RoofShell` | roof-shell | 5 / 5 | 8 | 264 | 912 | 0.9% | Pass |
| `TrafficLight` | traffic-light | 9 / 9 | 34 | 236 | 878 | 3.9% | Pass |
| `NoiseBarrierRailing` | noise-barrier-railing | 5 / 5 | 32 | 192 | 868 | 3.7% | Pass |
| `XrayScanner` | xray-scanner | 70 / 70 | 52 | 384 | 840 | 6.2% | Pass |
| `DoorWood2` | — | 43 / 43 | 24 | 448 | 836 | 2.9% | Pass |
| `DoorWood2H3` | — | 43 / 43 | 24 | 448 | 836 | 2.9% | Pass |
| `DoorGlass2` | — | 41 / 41 | 24 | 424 | 812 | 3.0% | Pass |
| `DoorGlass2H3` | — | 41 / 41 | 24 | 424 | 812 | 3.0% | Pass |
| `DoorSteel2` | door-steel-2 | 41 / 41 | 24 | 424 | 812 | 3.0% | Pass |
| `DoorSteel2H3` | — | 41 / 41 | 24 | 424 | 812 | 3.0% | Pass |
| `TactileWarning` | tactile-warning | 2 / 2 | 2 | 412 | 812 | 0.2% | Pass |
| `CityExitXian1` | — | 35 / 35 | 246 | 498 | 794 | 31.0% | Pass |
| `CityExitXian2` | — | 35 / 35 | 246 | 498 | 794 | 31.0% | Pass |
| `CityExitXian3` | — | 35 / 35 | 246 | 498 | 794 | 31.0% | Pass |
| `CityExitXian4` | — | 35 / 35 | 246 | 498 | 794 | 31.0% | Pass |
| `DoorWood1` | door-wood-1 | 26 / 26 | 20 | 344 | 732 | 2.7% | Pass |
| `DoorWood1H3` | — | 26 / 26 | 20 | 344 | 732 | 2.7% | Pass |
| `DoorGlass1` | door-glass-1 | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorGlass1H3` | — | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorSteel1` | door-steel-1 | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorSteel1H3` | — | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `PlatformEdgeHousing` | — | 31 / 31 | 656 | 656 | 720 | 91.1% | Miss |
| `FenceGate` | fence-gate | 18 / 18 | 38 | 192 | 624 | 6.1% | Pass |
| `CityExitGuangzhou` | — | 46 / 46 | 80 | 320 | 592 | 13.5% | Pass |
| `CityGuidepostNanjing` | — | 3 / 3 | 16 | 304 | 592 | 2.7% | Pass |
| `BridgePillar` | — | 3 / 3 | 48 | 576 | 576 | 8.3% | Pass |
| `Exit` | exit | 42 / 42 | 72 | 272 | 544 | 13.2% | Pass |
| `ExitCovered1` | exit-covered-1 | 42 / 42 | 72 | 272 | 544 | 13.2% | Pass |
| `ExitCovered3` | exit-covered-3 | 42 / 42 | 72 | 272 | 544 | 13.2% | Pass |
| `MetalDetector` | metal-detector | 45 / 45 | 48 | 228 | 540 | 8.9% | Pass |
| `ExitUncovered2` | exit-uncovered-2 | 43 / 43 | 48 | 314 | 506 | 9.5% | Pass |
| `ExitUncovered3` | exit-uncovered-3 | 43 / 43 | 48 | 314 | 506 | 9.5% | Pass |
| `Fence` | fence | 18 / 18 | 26 | 144 | 488 | 5.3% | Pass |
| `ExitUncovered1` | exit-uncovered-1 | 41 / 41 | 48 | 302 | 482 | 10.0% | Pass |
| `Roof` | roof | 4 / 4 | 4 | 60 | 476 | 0.8% | Pass |
| `CityExitTianjin1` | — | 40 / 40 | 186 | 378 | 450 | 41.3% | Pass |
| `CityExitTianjin2` | — | 40 / 40 | 186 | 378 | 450 | 41.3% | Pass |
| `CityExitTianjin3` | — | 40 / 40 | 186 | 378 | 450 | 41.3% | Pass |
| `CityExitTianjin4` | — | 40 / 40 | 186 | 378 | 450 | 41.3% | Pass |
| `CityExitHangzhou1` | — | 36 / 36 | 206 | 346 | 430 | 47.9% | Pass |
| `CityExitHangzhou2` | — | 36 / 36 | 206 | 346 | 430 | 47.9% | Pass |
| `CityExitHangzhou3` | — | 36 / 36 | 206 | 346 | 430 | 47.9% | Pass |
| `CityExitHangzhou4` | — | 36 / 36 | 206 | 346 | 430 | 47.9% | Pass |
| `TicketBooth` | generated:booth-info, generated:booth-ticket | 37 / 37 | 414 | 414 | 414 | 100.0% | Miss |
| `CityExitZhengzhou1` | — | 34 / 34 | 138 | 326 | 398 | 34.7% | Pass |
| `CityExitZhengzhou2` | — | 34 / 34 | 138 | 326 | 398 | 34.7% | Pass |
| `CityExitZhengzhou3` | — | 34 / 34 | 138 | 326 | 398 | 34.7% | Pass |
| `CityExitZhengzhou4` | — | 34 / 34 | 138 | 326 | 398 | 34.7% | Pass |
| `TrafficLightPedestrian` | traffic-light-pedestrian | 8 / 8 | 26 | 174 | 378 | 6.9% | Pass |
| `CheckoutGeneric` | checkout-generic | 33 / 33 | 28 | 284 | 368 | 7.6% | Pass |
| `StreetDecor` | — | 41 / 41 | 97 | 320 | 320 | 30.3% | Pass |
| `BridgeRailing` | — | 26 / 26 | 240 | 312 | 312 | 76.9% | Miss |
| `LawnGrassPaver` | — | 1 / 1 | 2 | 312 | 312 | 0.6% | Pass |
| `LawnMeadow` | — | 1 / 1 | 2 | 24 | 300 | 0.7% | Pass |
| `RampSurface` | — | 2 / 2 | 300 | 300 | 300 | 100.0% | Miss |
| `LightCircular` | — | 2 / 2 | 18 | 128 | 256 | 7.0% | Pass |
| `ShopCounter` | — | 23 / 23 | 28 | 256 | 256 | 10.9% | Pass |
| `LawnClover` | — | 1 / 1 | 2 | 24 | 252 | 0.8% | Pass |
| `CourtBadminton` | court-badminton | 20 / 20 | 100 | 228 | 228 (+1 line) | 43.9% | Pass |
| `LawnSteppingStone` | — | 1 / 1 | 2 | 48 | 228 | 0.9% | Pass |
| `SidewalkCobble` | sidewalk-cobble | 1 / 1 | 12 | 228 | 228 | 5.3% | Pass |
| `ShopRoom` | shop-room | 18 / 18 | 216 | 216 | 216 | 100.0% | Miss |
| `StructureCeiling` | — | 2 / 2 | 216 | 216 | 216 | 100.0% | Miss |
| `StructureFloor` | — | 2 / 2 | 216 | 216 | 216 | 100.0% | Miss |
| `Bin` | bin | 32 / 32 | 26 | 136 | 204 | 12.7% | Pass |
| `Lawn` | lawn | 1 / 1 | 2 | 24 | 204 | 1.0% | Pass |
| `LawnDry` | — | 1 / 1 | 2 | 24 | 204 | 1.0% | Pass |
| `LawnStriped` | — | 1 / 1 | 2 | 36 | 204 | 1.0% | Pass |
| `CityGuidepostShenzhen` | — | 11 / 11 | 36 | 104 | 200 | 18.0% | Pass |
| `CourtPickleball` | court-pickleball | 17 / 17 | 88 | 192 | 192 (+1 line) | 45.8% | Pass |
| `RetailRoom` | — | 16 / 16 | 192 | 192 | 192 | 100.0% | Miss |
| `PlatformEdgeHeader` | — | 11 / 11 | 174 | 174 | 174 | 100.0% | Miss |
| `Vent` | vent | 14 / 14 | 32 | 120 | 168 | 19.0% | Pass |
| `StructureWall` | — | 1 / 1 | 160 | 160 | 160 | 100.0% | Miss |
| `CityGuidepostShanghai` | — | 9 / 9 | 36 | 84 | 156 | 23.1% | Pass |
| `CourtDivider` | court-divider | 11 / 11 | 52 | 84 | 132 | 39.4% | Pass |
| `Sidewalk` | sidewalk | 1 / 1 | 12 | 132 | 132 | 9.1% | Pass |
| `SidewalkRedBrick` | sidewalk-red-brick | 1 / 1 | 12 | 132 | 132 | 9.1% | Pass |
| `SidewalkStripe` | sidewalk-stripe | 1 / 1 | 12 | 132 | 132 | 9.1% | Pass |
| `SidewalkSlate` | sidewalk-slate | 1 / 1 | 12 | 120 | 120 | 10.0% | Pass |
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
| `StairBlock` | generated:stair, stair-block | 4 / 4 | 34 | 48 | 48 | 70.8% | Miss |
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

Low submits **61.4%–73.0% fewer triangles** than High per formation. Only the active tier prefab is loaded in memory at a time; switching Model Detail enters the loading screen, unloads the previous tier, and loads the new tier.

| Train model | Third-rail LOD2 | Third-rail LOD1 | Third-rail LOD0 | Third-rail saved | Catenary LOD2 | Catenary LOD1 | Catenary LOD0 | Catenary saved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A-2 | 270317 | 532960 | 887430 | 69.5% (Pass) | 276775 | 548760 | 912062 | 69.7% (Pass) |
| A-3 | 366842 | 756910 | 1264334 | 71.0% (Pass) | 373300 | 772710 | 1288966 | 71.0% (Pass) |
| A-4 | 463367 | 980860 | 1641238 | 71.8% (Pass) | 469825 | 996660 | 1665870 | 71.8% (Pass) |
| A-6 | 656417 | 1428760 | 2395046 | 72.6% (Pass) | 662875 | 1444560 | 2419678 | 72.6% (Pass) |
| A-8 | 849467 | 1876660 | 3148854 | 73.0% (Pass) | 859154 | 1900360 | 3185802 | 73.0% (Pass) |
| B-2 | 240275 | 470414 | 783948 | 69.4% (Pass) | 246733 | 486214 | 808580 | 69.5% (Pass) |
| B-3 | 323759 | 664092 | 1109344 | 70.8% (Pass) | 330217 | 679892 | 1133976 | 70.9% (Pass) |
| B-4 | 407243 | 857770 | 1434740 | 71.6% (Pass) | 413701 | 873570 | 1459372 | 71.7% (Pass) |
| B-6 | 574211 | 1245126 | 2085532 | 72.5% (Pass) | 580669 | 1260926 | 2110164 | 72.5% (Pass) |
| B-8 | 741179 | 1632482 | 2736324 | 72.9% (Pass) | 750866 | 1656182 | 2773272 | 72.9% (Pass) |
| C-2 | 228294 | 461292 | 775306 | 70.6% (Pass) | 234752 | 477092 | 799938 | 70.7% (Pass) |
| C-3 | 313409 | 656710 | 1102658 | 71.6% (Pass) | 319867 | 672510 | 1127290 | 71.6% (Pass) |
| C-4 | 398524 | 852128 | 1430010 | 72.1% (Pass) | 404982 | 867928 | 1454642 | 72.2% (Pass) |
| C-6 | 568754 | 1242964 | 2084714 | 72.7% (Pass) | 575212 | 1258764 | 2109346 | 72.7% (Pass) |
| C-8 | 738984 | 1633800 | 2739418 | 73.0% (Pass) | 745442 | 1649600 | 2764050 | 73.0% (Pass) |
| D-2 | 334431 | 557042 | 865368 | 61.4% (Pass) | 340897 | 572850 | 890008 | 61.7% (Pass) |
| D-3 | 432408 | 795488 | 1277156 | 66.1% (Pass) | 438874 | 811296 | 1301796 | 66.3% (Pass) |
| D-4 | 530385 | 1033934 | 1688944 | 68.6% (Pass) | 536851 | 1049742 | 1713584 | 68.7% (Pass) |
| D-6 | 726339 | 1510826 | 2512520 | 71.1% (Pass) | 732805 | 1526634 | 2537160 | 71.1% (Pass) |
| D-8 | 922293 | 1987718 | 3336096 | 72.4% (Pass) | 928759 | 2003526 | 3360736 | 72.4% (Pass) |
| L-2 | 208679 | 402666 | 667864 | 68.8% (Pass) | 215137 | 418466 | 692496 | 68.9% (Pass) |
| L-3 | 279009 | 565827 | 939996 | 70.3% (Pass) | 285467 | 581627 | 964628 | 70.4% (Pass) |
| L-4 | 349339 | 728988 | 1212128 | 71.2% (Pass) | 355797 | 744788 | 1236760 | 71.2% (Pass) |
| L-6 | 489999 | 1055310 | 1756392 | 72.1% (Pass) | 499686 | 1079010 | 1793340 | 72.1% (Pass) |
| L-8 | 630659 | 1381632 | 2300656 | 72.6% (Pass) | 640346 | 1405332 | 2337604 | 72.6% (Pass) |

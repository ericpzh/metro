# Unity per-model LOD geometry inventory

Measured triangle counts for Unity `6000.6.8f1` independent 3-tier models (`High`, `Balanced`, `Low`). Each tier ships as an independent prefab under `Resources/ModelTiers/{High,Balanced,Low}/` (sharing canonical High URP materials/textures) or direct single-tier procedural C# geometry, and switching tiers enters the loading screen, unloads the previous tier, and loads only the new tier. Counts are per-model geometry inventory across all triangle submeshes, not station totals, draw-call counts, or FPS estimates. See [performance.md](performance.md) for methodology, frame-rate captures, and open gates, and [editor-action-matrix.md](editor-action-matrix.md) for the web editor action matrix.

Summary: **330 rigid prefabs** (296 with `Low < High`, 10576 / 10576 distinct meshes backed by independent 3-tier prefabs), **3 procedural tier probes**, **50 train formations**, **2 public stand-in passenger assets**, and **440 local soft-human passenger variants**.

## Low triangle target

Low targets at least 50% fewer triangles than High for every model. A pass requires LOD2 × 2 ≤ LOD0 before rounding. Zero-triangle geometry and unchanged two-triangle quads are exceptions. The retained paths listed below have explicit geometry-preservation exceptions.

| Model family | Pass | Miss | Exception | Unmeasured |
| --- | ---: | ---: | ---: | ---: |
| Rigid prefabs | 283 | 31 | 16 | 0 |
| Procedural probes | 3 | 0 | 0 | 0 |
| Train formations | 50 | 0 | 0 | 0 |
| Public stand-in passengers | 0 | 0 | 2 | 0 |
| Review-only passengers | 440 | 0 | 0 | 0 |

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
| `VendingWide` | vending-wide | 184 / 184 | 86 | 7262 | 30998 | 0.3% | Pass |
| `BridgeKit` | — | 123 / 123 | 1536 | 7690 | 25364 | 6.1% | Pass |
| `TrackKit` | generated:track | 70 / 70 | 1016 | 2752 | 25216 | 4.0% | Pass |
| `ShelfClothingWall` | shelf-clothing-wall | 32 / 32 | 54 | 13766 | 25110 | 0.2% | Pass |
| `ShelfBags` | shelf-bags | 105 / 105 | 118 | 10516 | 20620 | 0.6% | Pass |
| `AcUnit` | ac-unit | 23 / 23 | 240 | 5936 | 20018 | 1.2% | Pass |
| `Bridge` | bridge | 52 / 52 | 560 | 2888 | 20016 | 2.8% | Pass |
| `ShelfCooler` | shelf-cooler | 71 / 71 | 642 | 10218 | 19410 | 3.3% | Pass |
| `ShelfCoolerDark` | shelf-cooler-dark | 71 / 71 | 642 | 10218 | 19410 | 3.3% | Pass |
| `CheckoutCafePastry4m` | — | 142 / 142 | 218 | 6188 | 18956 | 1.2% | Pass |
| `Tree` | tree | 2 / 2 | 396 | 5847 | 18432 | 2.1% | Pass |
| `TrackGantry` | — | 72 / 72 | 896 | 3032 | 16992 | 5.3% | Pass |
| `BenchPerforated2` | — | 108 / 108 | 44 | 3300 | 16344 | 0.3% | Pass |
| `ShelfClothingShoes` | shelf-clothing-shoes | 43 / 43 | 50 | 9040 | 15496 | 0.3% | Pass |
| `TreeAshTall` | tree-ash-tall | 2 / 2 | 264 | 6394 | 15140 | 1.7% | Pass |
| `ShelfClothingTable` | shelf-clothing-table | 32 / 32 | 62 | 9560 | 14840 | 0.4% | Pass |
| `ShelfClothingRail` | shelf-clothing-rail | 27 / 27 | 58 | 7870 | 14450 | 0.4% | Pass |
| `CheckoutCafePastry3m` | checkout-cafe-pastry-3m | 118 / 118 | 210 | 4468 | 13684 | 1.5% | Pass |
| `TrackTunnel` | — | 39 / 39 | 1456 | 2324 | 13556 | 10.7% | Pass |
| `ShelfCafeBackbar4` | shelf-cafe-backbar-4 | 71 / 71 | 142 | 5522 | 12648 | 1.1% | Pass |
| `ShelfFruitIsland` | shelf-fruit-island | 62 / 62 | 464 | 5806 | 12612 | 3.7% | Pass |
| `TrackDetails` | — | 35 / 35 | 508 | 1376 | 12608 | 4.0% | Pass |
| `ShelfCoolerOpen` | shelf-cooler-open | 55 / 55 | 402 | 6282 | 12318 | 3.3% | Pass |
| `ShelfWhiteTall` | shelf-white-tall | 43 / 43 | 198 | 4066 | 12010 | 1.6% | Pass |
| `ShelfFruitTiered` | shelf-fruit-tiered | 71 / 71 | 386 | 5128 | 11774 | 3.3% | Pass |
| `ShelfDarkTall` | shelf-dark-tall | 42 / 42 | 198 | 4066 | 11698 | 1.7% | Pass |
| `ShopStock` | — | 39 / 39 | 0 | 11504 | 11504 | 0.0% | Pass |
| `Vending` | vending | 109 / 109 | 82 | 2774 | 11116 | 0.7% | Pass |
| `ExtinguisherGlass` | extinguisher-glass | 22 / 22 | 32 | 4504 | 10472 | 0.3% | Pass |
| `ShelfWire` | shelf-wire | 49 / 49 | 308 | 3164 | 10380 | 3.0% | Pass |
| `TreePine` | tree-pine | 2 / 2 | 272 | 4011 | 9980 | 2.7% | Pass |
| `RoofTruss` | roof-truss | 25 / 25 | 32 | 600 | 9848 | 0.3% | Pass |
| `RoofCanopy` | roof-canopy | 17 / 17 | 56 | 888 | 9728 | 0.6% | Pass |
| `RailSignal` | rail-signal | 13 / 13 | 66 | 1256 | 9544 | 0.7% | Pass |
| `Bench` | bench-seat-2 | 123 / 123 | 44 | 996 | 9168 | 0.5% | Pass |
| `CityExitChengdu` | — | 45 / 45 | 474 | 3938 | 8706 | 5.4% | Pass |
| `CheckoutCafePastry2m` | checkout-cafe-pastry-2m | 94 / 94 | 202 | 2880 | 8424 | 2.4% | Pass |
| `TreeMaple` | tree-maple | 2 / 2 | 256 | 3271 | 7996 | 3.2% | Pass |
| `TreeOak` | tree-oak | 2 / 2 | 252 | 3437 | 7996 | 3.2% | Pass |
| `ShelfOvenCounter` | shelf-oven-counter | 38 / 38 | 362 | 2986 | 7930 | 4.6% | Pass |
| `ShelfBooks` | shelf-books | 46 / 46 | 66 | 3138 | 7242 | 0.9% | Pass |
| `TreeAspen` | tree-aspen | 2 / 2 | 280 | 2254 | 7080 | 4.0% | Pass |
| `VehicleBusMosaic` | — | 8 / 8 | 477 | 3335 | 7071 | 6.7% | Pass |
| `ShelfWhiteShort` | shelf-white-short | 36 / 36 | 148 | 2304 | 7056 | 2.1% | Pass |
| `VehicleBusOrange` | — | 8 / 8 | 448 | 3246 | 6950 | 6.4% | Pass |
| `BenchPerforated1` | bench-perforated-1 | 54 / 54 | 28 | 1396 | 6928 | 0.4% | Pass |
| `Urinal` | urinal | 16 / 16 | 468 | 2808 | 6880 | 6.8% | Pass |
| `TreeBlossom` | tree-blossom | 2 / 2 | 312 | 2444 | 6716 | 4.6% | Pass |
| `TreeCamphor` | tree-camphor | 2 / 2 | 308 | 2519 | 6716 | 4.6% | Pass |
| `CctvPost` | cctv-post | 20 / 20 | 376 | 1888 | 6304 | 6.0% | Pass |
| `TvDouble` | tv-double | 20 / 20 | 28 | 2400 | 6076 | 0.5% | Pass |
| `RoofTapered` | roof-tapered | 36 / 36 | 48 | 684 | 6016 | 0.8% | Pass |
| `Tv` | tv | 16 / 16 | 22 | 2066 | 6006 | 0.4% | Pass |
| `Billboard16x9_4m` | billboard-16x9-4m | 6 / 6 | 4 | 2334 | 5938 | 0.1% | Pass |
| `CctvPtz` | cctv-ptz | 15 / 15 | 332 | 1616 | 5808 | 5.7% | Pass |
| `Gate` | generated:gate-fence, gate | 47 / 47 | 44 | 1356 | 5758 | 0.8% | Pass |
| `ShelfCafeBackbar2` | shelf-cafe-backbar-2 | 58 / 58 | 104 | 2566 | 5738 | 1.8% | Pass |
| `Cubicle` | cubicle | 31 / 31 | 32 | 780 | 5688 | 0.6% | Pass |
| `CityBusstopShenzhenLong` | — | 88 / 88 | 74 | 1718 | 5606 | 1.3% | Pass |
| `CityBusstopNanjingLong` | — | 87 / 87 | 60 | 1716 | 5580 | 1.1% | Pass |
| `VehicleMoped` | — | 8 / 8 | 420 | 2024 | 5572 | 7.5% | Pass |
| `Billboard4x3_4m` | billboard-4x3-4m | 6 / 6 | 4 | 2278 | 5482 | 0.1% | Pass |
| `Billboard16x9_3m` | billboard-16x9-3m | 6 / 6 | 4 | 2278 | 5322 | 0.1% | Pass |
| `GateNew` | gate-new | 37 / 37 | 60 | 1496 | 5314 | 1.1% | Pass |
| `CityBusstopShanghaiLong` | — | 56 / 56 | 60 | 1728 | 5312 | 1.1% | Pass |
| `CctvDome` | cctv-dome | 11 / 11 | 296 | 1468 | 5208 | 5.7% | Pass |
| `LinemapStand` | linemap-stand | 22 / 22 | 16 | 1916 | 5204 | 0.3% | Pass |
| `ShelfCafeBackbar` | shelf-cafe-backbar | 59 / 59 | 118 | 2278 | 5050 | 2.3% | Pass |
| `TreeBush` | tree-bush | 2 / 2 | 248 | 1582 | 5024 | 4.9% | Pass |
| `MonitorWall` | monitor-wall | 100 / 100 | 16 | 2045 | 5017 | 0.3% | Pass |
| `CityBusstopWuhanLong` | — | 70 / 70 | 60 | 1656 | 5016 | 1.2% | Pass |
| `ShelfIceCream` | shelf-ice-cream | 43 / 43 | 86 | 1506 | 4902 | 1.8% | Pass |
| `ShelfFoodBakery` | shelf-food-bakery | 25 / 25 | 106 | 1858 | 4898 | 2.2% | Pass |
| `CityBusstopTianjinLong` | — | 58 / 58 | 60 | 1512 | 4872 | 1.2% | Pass |
| `CityBusstopBeijingLong` | — | 56 / 56 | 74 | 1478 | 4838 | 1.5% | Pass |
| `CityBusstopZhengzhouLong` | — | 55 / 55 | 60 | 1476 | 4820 | 1.2% | Pass |
| `BusstopLong` | busstop-long | 52 / 52 | 60 | 1440 | 4800 | 1.3% | Pass |
| `CityBusstopChongqingLong` | — | 56 / 56 | 74 | 1418 | 4778 | 1.5% | Pass |
| `VehicleBicycle` | — | 8 / 8 | 432 | 2208 | 4748 | 9.1% | Pass |
| `PlatformEdge` | generated:platform-edge | 123 / 123 | 4674 | 4674 | 4738 | 98.6% | Miss |
| `ShelfFoodSnacks` | shelf-food-snacks | 35 / 35 | 106 | 1058 | 4658 | 2.3% | Pass |
| `CityBusstopXianLong` | — | 64 / 64 | 60 | 1680 | 4656 | 1.3% | Pass |
| `CityExitWuhan` | — | 58 / 58 | 108 | 2414 | 4634 | 2.3% | Pass |
| `Billboard4x3_3m` | billboard-4x3-3m | 6 / 6 | 4 | 1958 | 4558 | 0.1% | Pass |
| `HangerRoof` | hanger-roof | 6 / 6 | 18 | 252 | 4264 | 0.4% | Pass |
| `ClockDigital` | clock-countdown, clock-digital | 10 / 10 | 32 | 1084 | 4216 | 0.8% | Pass |
| `ElectricalCabinetDistribution` | electrical-cabinet-distribution | 119 / 119 | 16 | 1072 | 4216 | 0.4% | Pass |
| `Walkway` | walkway | 23 / 23 | 446 | 4202 | 4202 | 10.6% | Pass |
| `MonitorCeiling` | monitor-ceiling | 14 / 14 | 20 | 1212 | 4152 | 0.5% | Pass |
| `BenchSeat1` | bench-seat-1 | 55 / 55 | 28 | 540 | 4144 | 0.7% | Pass |
| `CityBusstopHangzhouLong` | — | 50 / 50 | 60 | 1368 | 4128 | 1.5% | Pass |
| `CityBusstopChengduLong` | — | 48 / 48 | 60 | 1344 | 4104 | 1.5% | Pass |
| `NoiseBarrier` | noise-barrier | 12 / 12 | 58 | 588 | 3996 | 1.5% | Pass |
| `CheckoutCafe4m` | checkout-cafe-4m | 159 / 159 | 162 | 1748 | 3818 | 4.2% | Pass |
| `CityExitNanjing` | — | 38 / 38 | 350 | 1970 | 3818 | 9.2% | Pass |
| `CityBusstopShenzhenShort` | — | 68 / 68 | 54 | 1210 | 3810 | 1.4% | Pass |
| `NoiseBarrierHalf` | noise-barrier-half | 12 / 12 | 58 | 588 | 3804 | 1.5% | Pass |
| `CityBusstopNanjingShort` | — | 65 / 65 | 40 | 1184 | 3760 | 1.1% | Pass |
| `SignCeiling` | sign-ceiling | 12 / 12 | 18 | 1310 | 3754 | 0.5% | Pass |
| `VehicleSuv` | — | 7 / 7 | 304 | 1280 | 3700 | 8.2% | Pass |
| `HangerPost` | hanger-post | 6 / 6 | 14 | 228 | 3632 | 0.4% | Pass |
| `VehicleSedan` | — | 7 / 7 | 308 | 1204 | 3592 | 8.6% | Pass |
| `CheckoutCafePastry` | checkout-cafe-pastry | 70 / 70 | 194 | 1288 | 3536 | 5.5% | Pass |
| `CityBusstopShanghaiShort` | — | 41 / 41 | 40 | 1148 | 3508 | 1.1% | Pass |
| `CheckoutCafe3m` | checkout-cafe-3m | 135 / 135 | 154 | 1590 | 3500 | 4.4% | Pass |
| `Escalator` | escalator, generated:escalator | 25 / 25 | 360 | 3362 | 3362 | 10.7% | Pass |
| `BillboardPanorama` | billboard-panorama | 6 / 6 | 4 | 1494 | 3298 | 0.1% | Pass |
| `StairLeftForward` | stair-leftForward | 133 / 133 | 234 | 2016 | 3294 | 7.1% | Pass |
| `StairRightForward` | stair-rightForward | 133 / 133 | 234 | 2016 | 3294 | 7.1% | Pass |
| `CityBusstopWuhanShort` | — | 50 / 50 | 40 | 1064 | 3256 | 1.2% | Pass |
| `LinemapWall` | linemap-wall | 15 / 15 | 4 | 1410 | 3250 | 0.1% | Pass |
| `StairLeft180` | stair-left180 | 129 / 129 | 224 | 1948 | 3194 | 7.0% | Pass |
| `StairRight180` | stair-right180 | 129 / 129 | 224 | 1948 | 3194 | 7.0% | Pass |
| `CheckoutCafe2m` | — | 111 / 111 | 146 | 1432 | 3182 | 4.6% | Pass |
| `CityBusstopTianjinShort` | — | 42 / 42 | 40 | 968 | 3160 | 1.3% | Pass |
| `CityBusstopBeijingShort` | — | 41 / 41 | 54 | 946 | 3138 | 1.7% | Pass |
| `CityBusstopChongqingShort` | — | 41 / 41 | 54 | 934 | 3126 | 1.7% | Pass |
| `CityBusstopZhengzhouShort` | — | 40 / 40 | 40 | 944 | 3120 | 1.3% | Pass |
| `PillarThick` | — | 6 / 6 | 48 | 576 | 3116 | 1.5% | Pass |
| `BusstopShort` | busstop-short | 37 / 37 | 40 | 908 | 3100 | 1.3% | Pass |
| `StairCenterForward` | stair-centerForward | 125 / 125 | 214 | 1880 | 3092 | 6.9% | Pass |
| `StairLeft90` | stair-left90 | 125 / 125 | 214 | 1880 | 3092 | 6.9% | Pass |
| `StairRight90` | stair-right90 | 125 / 125 | 214 | 1880 | 3092 | 6.9% | Pass |
| `BillboardLarge` | billboard-large | 6 / 6 | 4 | 1302 | 3082 | 0.1% | Pass |
| `CubicleToilet` | cubicle-toilet | 9 / 9 | 220 | 672 | 3052 | 7.2% | Pass |
| `BenchWood1` | bench-wood-1 | 43 / 43 | 136 | 228 | 3012 | 4.5% | Pass |
| `BenchWood2` | bench-wood-2 | 43 / 43 | 136 | 228 | 3012 | 4.5% | Pass |
| `FenceRoadHoop` | fence-road-hoop | 71 / 71 | 220 | 996 | 3012 | 7.3% | Pass |
| `CityBusstopXianShort` | — | 47 / 47 | 40 | 1064 | 2968 | 1.3% | Pass |
| `BillboardPortrait` | billboard-portrait | 6 / 6 | 4 | 1114 | 2742 | 0.1% | Pass |
| `Cctv` | cctv | 27 / 27 | 124 | 356 | 2724 | 4.6% | Pass |
| `BillboardStandard` | billboard-standard | 6 / 6 | 4 | 1174 | 2718 | 0.1% | Pass |
| `RampJoin` | — | 2 / 2 | 2612 | 2612 | 2612 | 100.0% | Miss |
| `Clock` | clock | 134 / 134 | 184 | 824 | 2608 | 7.1% | Pass |
| `StairStraight` | stair-straight | 95 / 95 | 150 | 1496 | 2580 | 5.8% | Pass |
| `PillarSlim` | generated:pillar-run | 6 / 6 | 16 | 240 | 2540 | 0.6% | Pass |
| `BillboardSquare` | billboard-square | 6 / 6 | 4 | 1006 | 2466 | 0.2% | Pass |
| `BillboardWide` | billboard-wide | 6 / 6 | 4 | 994 | 2442 | 0.2% | Pass |
| `CityBusstopChengduShort` | — | 35 / 35 | 40 | 824 | 2428 | 1.6% | Pass |
| `Checkout2m` | checkout-2m | 57 / 57 | 90 | 430 | 2414 | 3.7% | Pass |
| `Checkout3m` | — | 57 / 57 | 90 | 430 | 2414 | 3.7% | Pass |
| `Checkout4m` | — | 57 / 57 | 90 | 430 | 2414 | 3.7% | Pass |
| `CityBusstopHangzhouShort` | — | 37 / 37 | 40 | 800 | 2404 | 1.7% | Pass |
| `Checkout` | checkout | 56 / 56 | 86 | 418 | 2402 | 3.6% | Pass |
| `CityExitChongqing` | — | 30 / 30 | 194 | 1214 | 2350 | 8.3% | Pass |
| `ElectricalCabinetAutomation` | electrical-cabinet-automation | 91 / 91 | 20 | 860 | 2348 | 0.9% | Pass |
| `ShelfOdenCounter` | shelf-oden-counter | 30 / 30 | 212 | 1000 | 2284 | 9.3% | Pass |
| `Extinguisher` | extinguisher | 20 / 20 | 12 | 358 | 2234 | 0.5% | Pass |
| `ExtinguisherCompact` | extinguisher-compact | 20 / 20 | 12 | 334 | 2210 | 0.5% | Pass |
| `Sink` | sink | 21 / 21 | 112 | 800 | 2128 | 5.3% | Pass |
| `ElectricalCabinet` | electrical-cabinet | 94 / 94 | 18 | 534 | 2126 | 0.8% | Pass |
| `CheckoutCafe` | checkout-cafe | 74 / 74 | 114 | 936 | 2066 | 5.5% | Pass |
| `CityGuidepostChongqing` | — | 6 / 6 | 46 | 868 | 1940 | 2.4% | Pass |
| `TactileWarningStrip` | tactile-warning-strip | 2 / 2 | 2 | 972 | 1932 | 0.1% | Pass |
| `CityExitShenzhen` | — | 56 / 56 | 166 | 1028 | 1908 | 8.7% | Pass |
| `ShopShelves` | — | 24 / 24 | 106 | 1058 | 1884 | 5.6% | Pass |
| `BenchSteel1` | bench-steel-1 | 22 / 22 | 12 | 256 | 1848 | 0.6% | Pass |
| `BenchSteel2` | bench-steel-2 | 22 / 22 | 12 | 256 | 1848 | 0.6% | Pass |
| `ElectricalCabinetRegulated` | electrical-cabinet-regulated | 68 / 68 | 16 | 472 | 1808 | 0.9% | Pass |
| `Atm` | atm | 64 / 64 | 112 | 220 | 1804 | 6.2% | Pass |
| `Lift` | generated:lift, lift | 148 / 148 | 240 | 1776 | 1776 | 13.5% | Pass |
| `FenceSteelBlue` | fence-steel-blue | 40 / 40 | 70 | 732 | 1668 | 4.2% | Pass |
| `TrafficLightArm12` | traffic-light-arm-12 | 16 / 16 | 114 | 670 | 1624 | 7.0% | Pass |
| `Tvm` | tvm | 23 / 23 | 124 | 292 | 1570 | 7.9% | Pass |
| `CityExitBeijing` | — | 44 / 44 | 152 | 876 | 1542 | 9.9% | Pass |
| `BridgeNoiseBarrier` | — | 128 / 128 | 744 | 1536 | 1536 | 48.4% | Pass |
| `TrafficLightArm9` | traffic-light-arm-9 | 15 / 15 | 100 | 620 | 1502 | 6.7% | Pass |
| `TvmRecharge` | tvm-recharge | 8 / 8 | 52 | 138 | 1374 | 3.8% | Pass |
| `StreetLamp` | — | 9 / 9 | 34 | 584 | 1328 | 2.6% | Pass |
| `CityGuidepostWuhan` | — | 11 / 11 | 40 | 628 | 1204 | 3.3% | Pass |
| `TvmRechargeWall` | tvm-recharge-wall | 7 / 7 | 44 | 114 | 1150 | 3.8% | Pass |
| `CheckoutGeneric4m` | checkout-generic-4m | 51 / 51 | 28 | 654 | 1114 | 2.5% | Pass |
| `CityExitShanghai` | — | 42 / 42 | 108 | 602 | 1098 | 9.8% | Pass |
| `TrafficLightArm6` | traffic-light-arm-6 | 12 / 12 | 76 | 418 | 1046 | 7.3% | Pass |
| `CheckoutGeneric3m` | checkout-generic-3m | 46 / 46 | 28 | 562 | 922 | 3.0% | Pass |
| `RoofShell` | roof-shell | 5 / 5 | 8 | 264 | 912 | 0.9% | Pass |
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
| `FenceIron` | fence-iron | 16 / 16 | 72 | 384 | 768 | 9.4% | Pass |
| `DoorWood1` | door-wood-1 | 26 / 26 | 20 | 344 | 732 | 2.7% | Pass |
| `DoorWood1H3` | — | 26 / 26 | 20 | 344 | 732 | 2.7% | Pass |
| `CheckoutGeneric2m` | checkout-generic-2m | 42 / 42 | 28 | 470 | 730 | 3.8% | Pass |
| `DoorGlass1` | door-glass-1 | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorGlass1H3` | — | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorSteel1` | door-steel-1 | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `DoorSteel1H3` | — | 25 / 25 | 20 | 332 | 720 | 2.8% | Pass |
| `PlatformEdgeHousing` | — | 31 / 31 | 656 | 656 | 720 | 91.1% | Miss |
| `TrafficLightArm3` | traffic-light-arm-3 | 9 / 9 | 52 | 268 | 686 | 7.6% | Pass |
| `Desk` | desk | 56 / 56 | 60 | 316 | 652 | 9.2% | Pass |
| `DeskScreening` | desk-screening | 53 / 53 | 54 | 314 | 626 | 8.6% | Pass |
| `CityExitGuangzhou` | — | 46 / 46 | 80 | 320 | 592 | 13.5% | Pass |
| `CityGuidepostNanjing` | — | 3 / 3 | 16 | 304 | 592 | 2.7% | Pass |
| `BridgePillar` | — | 3 / 3 | 48 | 576 | 576 | 8.3% | Pass |
| `FenceStreetPicket` | fence-street-picket | 25 / 25 | 54 | 372 | 564 | 9.6% | Pass |
| `Exit` | exit | 42 / 42 | 72 | 272 | 544 | 13.2% | Pass |
| `ExitCovered1` | exit-covered-1 | 42 / 42 | 72 | 272 | 544 | 13.2% | Pass |
| `ExitCovered3` | exit-covered-3 | 42 / 42 | 72 | 272 | 544 | 13.2% | Pass |
| `MetalDetector` | metal-detector | 45 / 45 | 48 | 228 | 540 | 8.9% | Pass |
| `TrafficLight` | traffic-light | 9 / 9 | 34 | 236 | 538 | 6.3% | Pass |
| `ExitUncovered2` | exit-uncovered-2 | 43 / 43 | 48 | 314 | 506 | 9.5% | Pass |
| `ExitUncovered3` | exit-uncovered-3 | 43 / 43 | 48 | 314 | 506 | 9.5% | Pass |
| `ExitUncovered1` | exit-uncovered-1 | 41 / 41 | 48 | 302 | 482 | 10.0% | Pass |
| `Roof` | roof | 4 / 4 | 4 | 60 | 476 | 0.8% | Pass |
| `CityExitTianjin1` | — | 40 / 40 | 186 | 378 | 450 | 41.3% | Pass |
| `CityExitTianjin2` | — | 40 / 40 | 186 | 378 | 450 | 41.3% | Pass |
| `CityExitTianjin3` | — | 40 / 40 | 186 | 378 | 450 | 41.3% | Pass |
| `CityExitTianjin4` | — | 40 / 40 | 186 | 378 | 450 | 41.3% | Pass |
| `FenceGate` | fence-gate | 18 / 18 | 38 | 192 | 432 | 8.8% | Pass |
| `CityExitHangzhou1` | — | 36 / 36 | 198 | 338 | 422 | 46.9% | Pass |
| `CityExitHangzhou2` | — | 36 / 36 | 198 | 338 | 422 | 46.9% | Pass |
| `CityExitHangzhou3` | — | 36 / 36 | 198 | 338 | 422 | 46.9% | Pass |
| `CityExitHangzhou4` | — | 36 / 36 | 198 | 338 | 422 | 46.9% | Pass |
| `TicketBooth` | generated:booth-info, generated:booth-ticket | 37 / 37 | 414 | 414 | 414 | 100.0% | Miss |
| `CityExitZhengzhou1` | — | 34 / 34 | 138 | 326 | 398 | 34.7% | Pass |
| `CityExitZhengzhou2` | — | 34 / 34 | 138 | 326 | 398 | 34.7% | Pass |
| `CityExitZhengzhou3` | — | 34 / 34 | 138 | 326 | 398 | 34.7% | Pass |
| `CityExitZhengzhou4` | — | 34 / 34 | 138 | 326 | 398 | 34.7% | Pass |
| `TrafficLightPedestrian` | traffic-light-pedestrian | 8 / 8 | 26 | 174 | 378 | 6.9% | Pass |
| `CheckoutGeneric` | checkout-generic | 33 / 33 | 28 | 284 | 368 | 7.6% | Pass |
| `BenchOffice1` | bench-office-1 | 30 / 30 | 16 | 168 | 360 | 4.4% | Pass |
| `Fence` | fence | 18 / 18 | 26 | 144 | 360 | 7.2% | Pass |
| `StreetDecor` | — | 41 / 41 | 97 | 320 | 320 | 30.3% | Pass |
| `BridgeRailing` | — | 26 / 26 | 240 | 312 | 312 | 76.9% | Miss |
| `LawnGrassPaver` | — | 1 / 1 | 2 | 312 | 312 | 0.6% | Pass |
| `LawnMeadow` | — | 1 / 1 | 2 | 24 | 300 | 0.7% | Pass |
| `RampSurface` | — | 2 / 2 | 300 | 300 | 300 | 100.0% | Miss |
| `LightCircular` | light-circular | 2 / 2 | 18 | 128 | 256 | 7.0% | Pass |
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
| `Guidepost` | guidepost | 17 / 17 | 57 | 60 | 60 | 95.0% | Miss |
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
| track (4-cell slab + catenary) | 768 | 1844 | 2592 | 29.6% | Pass | Direct per-tier fasteners, clips, bolts, insulators, and tubes. |
| track (4-cell ballast + catenary) | 1062 | 2138 | 3206 | 33.1% | Pass | Direct per-tier crushed stone rocks, fasteners, and tubes. |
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

Low submits **91.0%–92.0% fewer triangles** than High per formation. Only the active tier prefab is loaded in memory at a time; switching Model Detail enters the loading screen, unloads the previous tier, and loads the new tier.

| Train model | Third-rail LOD2 | Third-rail LOD1 | Third-rail LOD0 | Third-rail saved | Catenary LOD2 | Catenary LOD1 | Catenary LOD0 | Catenary saved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A-2 | 21928 | 64534 | 264622 | 91.7% (Pass) | 23552 | 66702 | 277638 | 91.5% (Pass) |
| A-3 | 30846 | 92008 | 366628 | 91.6% (Pass) | 32470 | 94176 | 379644 | 91.4% (Pass) |
| A-4 | 39764 | 119482 | 468634 | 91.5% (Pass) | 41388 | 121650 | 481650 | 91.4% (Pass) |
| A-6 | 57600 | 174430 | 672646 | 91.4% (Pass) | 59224 | 176598 | 685662 | 91.4% (Pass) |
| A-8 | 75436 | 229378 | 876658 | 91.4% (Pass) | 77872 | 232630 | 896182 | 91.3% (Pass) |
| B-2 | 19360 | 55554 | 229960 | 91.6% (Pass) | 20984 | 57722 | 242976 | 91.4% (Pass) |
| B-3 | 27146 | 79048 | 317822 | 91.5% (Pass) | 28770 | 81216 | 330838 | 91.3% (Pass) |
| B-4 | 34932 | 102542 | 405684 | 91.4% (Pass) | 36556 | 104710 | 418700 | 91.3% (Pass) |
| B-6 | 50504 | 149530 | 581408 | 91.3% (Pass) | 52128 | 151698 | 594424 | 91.2% (Pass) |
| B-8 | 66076 | 196518 | 757132 | 91.3% (Pass) | 68512 | 199770 | 776656 | 91.2% (Pass) |
| C-2 | 19804 | 59868 | 225832 | 91.2% (Pass) | 21428 | 62036 | 238848 | 91.0% (Pass) |
| C-3 | 27790 | 84362 | 315210 | 91.2% (Pass) | 29414 | 86530 | 328226 | 91.0% (Pass) |
| C-4 | 35776 | 108856 | 404588 | 91.2% (Pass) | 37400 | 111024 | 417604 | 91.0% (Pass) |
| C-6 | 51748 | 157844 | 583344 | 91.1% (Pass) | 53372 | 160012 | 596360 | 91.1% (Pass) |
| C-8 | 67720 | 206832 | 762100 | 91.1% (Pass) | 69344 | 209000 | 775116 | 91.1% (Pass) |
| D-2 | 28456 | 78770 | 336844 | 91.6% (Pass) | 29960 | 80882 | 349868 | 91.4% (Pass) |
| D-3 | 36942 | 101284 | 432030 | 91.4% (Pass) | 38446 | 103396 | 445054 | 91.4% (Pass) |
| D-4 | 45428 | 123798 | 527216 | 91.4% (Pass) | 46932 | 125910 | 540240 | 91.3% (Pass) |
| D-6 | 62400 | 168826 | 717588 | 91.3% (Pass) | 63904 | 170938 | 730612 | 91.3% (Pass) |
| D-8 | 79372 | 213854 | 907960 | 91.3% (Pass) | 80876 | 215966 | 920984 | 91.2% (Pass) |
| L-2 | 15858 | 45954 | 197300 | 92.0% (Pass) | 17482 | 48122 | 210316 | 91.7% (Pass) |
| L-3 | 22760 | 66516 | 272990 | 91.7% (Pass) | 24384 | 68684 | 286006 | 91.5% (Pass) |
| L-4 | 29662 | 87078 | 348680 | 91.5% (Pass) | 31286 | 89246 | 361696 | 91.4% (Pass) |
| L-6 | 43466 | 128202 | 500060 | 91.3% (Pass) | 45902 | 131454 | 519584 | 91.2% (Pass) |
| L-8 | 57270 | 169326 | 651440 | 91.2% (Pass) | 59706 | 172578 | 670964 | 91.1% (Pass) |

## Passenger models (乘客)

### Public stand-in passenger assets

| Asset | Meshes | LOD2 (Low) | LOD1 (Balanced) | LOD0 (High) | Target |
| --- | ---: | ---: | ---: | ---: | --- |
| `passenger-adult` | 0 | 0 | 0 | 0 | Exception |
| `passenger-child` | 0 | 0 | 0 | 0 | Exception |

### Local soft-human passenger library (440 variants, review-only)

All 440 local soft-human passenger recipes (`INTERNAL_REVIEW_ONLY`), grouped when exact `LOD0` / `LOD1` / `LOD2` triangle counts match. Source counts come from `passenger-library.manifest.json` (`LOD0`) and `.preview/unity/passenger-lod-library/passenger-lods.json` (`LOD1`, `LOD2`).

| Variants | LOD2 (Low) | LOD1 (Balanced) | LOD0 (High) | Low / High | Target |
| ---: | ---: | ---: | ---: | ---: | --- |
| 2 | 794 | 4049 | 8101 | 9.8% | Pass |
| 2 | 786 | 4008 | 8016 | 9.8% | Pass |
| 2 | 726 | 3690 | 7382 | 9.8% | Pass |
| 2 | 718 | 3647 | 7297 | 9.8% | Pass |
| 5 | 705 | 3879 | 7149 | 9.9% | Pass |
| 2 | 705 | 3601 | 7149 | 9.9% | Pass |
| 1 | 703 | 4329 | 7145 | 9.8% | Pass |
| 1 | 695 | 3713 | 7021 | 9.9% | Pass |
| 5 | 690 | 3770 | 6976 | 9.9% | Pass |
| 2 | 692 | 3788 | 6968 | 9.9% | Pass |
| 2 | 692 | 3767 | 6961 | 9.9% | Pass |
| 1 | 685 | 3630 | 6894 | 9.9% | Pass |
| 6 | 684 | 3780 | 6888 | 9.9% | Pass |
| 2 | 671 | 3430 | 6862 | 9.8% | Pass |
| 2 | 660 | 3430 | 6862 | 9.6% | Pass |
| 2 | 680 | 3429 | 6861 | 9.9% | Pass |
| 2 | 682 | 3428 | 6860 | 9.9% | Pass |
| 11 | 682 | 3638 | 6858 | 9.9% | Pass |
| 2 | 661 | 3387 | 6777 | 9.8% | Pass |
| 2 | 652 | 3387 | 6777 | 9.6% | Pass |
| 2 | 669 | 3388 | 6776 | 9.9% | Pass |
| 2 | 654 | 3387 | 6775 | 9.7% | Pass |
| 2 | 672 | 3379 | 6761 | 9.9% | Pass |
| 2 | 658 | 3379 | 6761 | 9.7% | Pass |
| 2 | 667 | 3378 | 6760 | 9.9% | Pass |
| 2 | 658 | 3378 | 6760 | 9.7% | Pass |
| 2 | 666 | 3338 | 6676 | 10.0% | Pass |
| 2 | 653 | 3338 | 6676 | 9.8% | Pass |
| 2 | 666 | 3337 | 6675 | 10.0% | Pass |
| 2 | 625 | 3337 | 6675 | 9.4% | Pass |
| 5 | 629 | 3518 | 6430 | 9.8% | Pass |
| 2 | 629 | 3240 | 6430 | 9.8% | Pass |
| 1 | 639 | 3968 | 6426 | 9.9% | Pass |
| 1 | 621 | 3352 | 6302 | 9.9% | Pass |
| 5 | 621 | 3409 | 6257 | 9.9% | Pass |
| 2 | 618 | 3429 | 6249 | 9.9% | Pass |
| 2 | 616 | 3406 | 6242 | 9.9% | Pass |
| 1 | 612 | 3271 | 6175 | 9.9% | Pass |
| 6 | 610 | 3419 | 6169 | 9.9% | Pass |
| 11 | 610 | 3279 | 6139 | 9.9% | Pass |
| 5 | 591 | 3258 | 5910 | 10.0% | Pass |
| 5 | 572 | 3258 | 5910 | 9.7% | Pass |
| 2 | 591 | 2980 | 5910 | 10.0% | Pass |
| 2 | 572 | 2980 | 5910 | 9.7% | Pass |
| 5 | 578 | 3259 | 5909 | 9.8% | Pass |
| 2 | 578 | 2981 | 5909 | 9.8% | Pass |
| 5 | 585 | 3258 | 5908 | 9.9% | Pass |
| 2 | 585 | 2980 | 5908 | 9.9% | Pass |
| 1 | 586 | 3708 | 5906 | 9.9% | Pass |
| 1 | 555 | 3708 | 5906 | 9.4% | Pass |
| 1 | 564 | 3709 | 5905 | 9.6% | Pass |
| 1 | 574 | 3708 | 5904 | 9.7% | Pass |
| 5 | 570 | 3209 | 5809 | 9.8% | Pass |
| 5 | 569 | 3209 | 5809 | 9.8% | Pass |
| 2 | 570 | 2931 | 5809 | 9.8% | Pass |
| 2 | 569 | 2931 | 5809 | 9.8% | Pass |
| 5 | 569 | 3208 | 5808 | 9.8% | Pass |
| 5 | 566 | 3208 | 5808 | 9.7% | Pass |
| 2 | 569 | 2930 | 5808 | 9.8% | Pass |
| 2 | 566 | 2930 | 5808 | 9.7% | Pass |
| 1 | 579 | 3659 | 5805 | 10.0% | Pass |
| 1 | 576 | 3659 | 5805 | 9.9% | Pass |
| 1 | 580 | 3658 | 5804 | 10.0% | Pass |
| 1 | 579 | 3658 | 5804 | 10.0% | Pass |
| 1 | 567 | 3092 | 5782 | 9.8% | Pass |
| 1 | 564 | 3092 | 5782 | 9.8% | Pass |
| 1 | 572 | 3093 | 5781 | 9.9% | Pass |
| 1 | 578 | 3092 | 5780 | 10.0% | Pass |
| 5 | 566 | 3149 | 5737 | 9.9% | Pass |
| 5 | 560 | 3149 | 5737 | 9.8% | Pass |
| 5 | 568 | 3150 | 5736 | 9.9% | Pass |
| 5 | 558 | 3149 | 5735 | 9.7% | Pass |
| 2 | 561 | 3169 | 5729 | 9.8% | Pass |
| 2 | 555 | 3169 | 5729 | 9.7% | Pass |
| 2 | 563 | 3168 | 5728 | 9.8% | Pass |
| 2 | 566 | 3167 | 5727 | 9.9% | Pass |
| 2 | 562 | 3146 | 5722 | 9.8% | Pass |
| 2 | 557 | 3146 | 5722 | 9.7% | Pass |
| 2 | 565 | 3147 | 5721 | 9.9% | Pass |
| 2 | 552 | 3146 | 5720 | 9.7% | Pass |
| 1 | 562 | 3043 | 5681 | 9.9% | Pass |
| 1 | 560 | 3043 | 5681 | 9.9% | Pass |
| 1 | 562 | 3042 | 5680 | 9.9% | Pass |
| 1 | 559 | 3042 | 5680 | 9.8% | Pass |
| 1 | 558 | 3011 | 5655 | 9.9% | Pass |
| 1 | 555 | 3011 | 5655 | 9.8% | Pass |
| 1 | 563 | 3010 | 5654 | 10.0% | Pass |
| 1 | 550 | 3009 | 5653 | 9.7% | Pass |
| 6 | 555 | 3159 | 5649 | 9.8% | Pass |
| 6 | 553 | 3159 | 5649 | 9.8% | Pass |
| 6 | 560 | 3160 | 5648 | 9.9% | Pass |
| 6 | 563 | 3159 | 5647 | 10.0% | Pass |
| 5 | 560 | 3100 | 5636 | 9.9% | Pass |
| 5 | 557 | 3100 | 5636 | 9.9% | Pass |
| 5 | 557 | 3099 | 5635 | 9.9% | Pass |
| 5 | 554 | 3099 | 5635 | 9.8% | Pass |
| 2 | 556 | 3118 | 5628 | 9.9% | Pass |
| 2 | 555 | 3118 | 5628 | 9.9% | Pass |
| 2 | 556 | 3117 | 5627 | 9.9% | Pass |
| 2 | 554 | 3117 | 5627 | 9.8% | Pass |
| 2 | 558 | 3097 | 5621 | 9.9% | Pass |
| 2 | 556 | 3097 | 5621 | 9.9% | Pass |
| 2 | 556 | 3096 | 5620 | 9.9% | Pass |
| 2 | 555 | 3096 | 5620 | 9.9% | Pass |
| 11 | 555 | 3019 | 5619 | 9.9% | Pass |
| 11 | 547 | 3019 | 5619 | 9.7% | Pass |
| 11 | 557 | 3018 | 5618 | 9.9% | Pass |
| 11 | 544 | 3017 | 5617 | 9.7% | Pass |
| 1 | 552 | 2960 | 5554 | 9.9% | Pass |
| 1 | 550 | 2960 | 5554 | 9.9% | Pass |
| 1 | 550 | 2959 | 5553 | 9.9% | Pass |
| 1 | 546 | 2959 | 5553 | 9.8% | Pass |
| 6 | 550 | 3110 | 5548 | 9.9% | Pass |
| 6 | 548 | 3110 | 5548 | 9.9% | Pass |
| 6 | 548 | 3109 | 5547 | 9.9% | Pass |
| 6 | 546 | 3109 | 5547 | 9.8% | Pass |
| 11 | 550 | 2968 | 5518 | 10.0% | Pass |
| 11 | 544 | 2968 | 5518 | 9.9% | Pass |
| 11 | 545 | 2967 | 5517 | 9.9% | Pass |
| 11 | 544 | 2967 | 5517 | 9.9% | Pass |
| 2 | 535 | 2710 | 5422 | 9.9% | Pass |
| 2 | 517 | 2667 | 5337 | 9.7% | Pass |
| 5 | 437 | 2538 | 4470 | 9.8% | Pass |
| 2 | 437 | 2260 | 4470 | 9.8% | Pass |
| 1 | 429 | 2988 | 4466 | 9.6% | Pass |
| 1 | 424 | 2372 | 4342 | 9.8% | Pass |
| 5 | 421 | 2429 | 4297 | 9.8% | Pass |
| 2 | 413 | 2449 | 4289 | 9.6% | Pass |
| 2 | 420 | 2426 | 4282 | 9.8% | Pass |
| 1 | 414 | 2291 | 4215 | 9.8% | Pass |
| 6 | 414 | 2439 | 4209 | 9.8% | Pass |
| 11 | 412 | 2299 | 4179 | 9.9% | Pass |

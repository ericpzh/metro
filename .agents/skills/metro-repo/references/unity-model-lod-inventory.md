# Unity per-model LOD geometry inventory

Measured triangle counts for Unity `6000.6.8f1` native 3-tier Mesh LODs (`LOD0` High / full, `LOD1` Balanced / reduced, `LOD2` Low / simplified). Counts are per-model geometry inventory across all triangle submeshes, not station totals, draw-call counts, or FPS estimates. See [performance.md](performance.md#unity-native-mesh-lod-generation) for methodology, frame-rate captures, and open gates, and [editor-action-matrix.md](editor-action-matrix.md) for the web editor action matrix.

Summary: **321 rigid prefabs** (169 with `LOD2 < LOD0`, 908 / 10238 distinct meshes carrying 3 baked tiers), **7 procedural LOD probes**, **50 runtime compacted train formations**, **2 public stand-in passenger assets**, and **440 local soft-human passenger variants**.

## Low triangle target

Low targets at least 50% fewer triangles than High for every model. A pass requires LOD2 × 2 ≤ LOD0 before rounding. Zero-triangle geometry and unchanged two-triangle quads are exceptions. The retained paths listed below have explicit geometry-preservation exceptions.

| Model family | Pass | Miss | Exception | Unmeasured |
| --- | ---: | ---: | ---: | ---: |
| Rigid prefabs | 143 | 162 | 16 | 0 |
| Procedural probes | 7 | 0 | 0 | 0 |
| Train formations | 50 | 0 | 0 | 0 |
| Public stand-in passengers | 0 | 2 | 0 | 0 |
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

Every runtime rigid prefab under `unity/Assets/StationDesigner/Generated/Prefabs/` with its resolved `StationRigidModelLods` sidecar (`Resources/ModelLods/Rigid/<Prefab>.asset`), summed across all `MeshFilter` instances in the prefab and sorted descending by `LOD0` triangles. Native Mesh LOD baking tries deeper simplification levels to approach the Low triangle budget. Geometry that Unity cannot simplify and non-triangle topology such as court net lines retain their source geometry.

| Prefab | Runtime keys | 3-tier meshes | LOD2 (Low) | LOD1 (Balanced) | LOD0 (High) | Low / High | Target |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `VendingWide` | vending-wide | 20 / 184 | 6320 | 17686 | 30998 | 20.4% | Pass |
| `BridgeKit` | — | 15 / 123 | 8951 | 14780 | 25364 | 35.3% | Pass |
| `TrackKit` | generated:track | 8 / 70 | 7464 | 13728 | 25216 | 29.6% | Pass |
| `ShelfClothingWall` | shelf-clothing-wall | 18 / 32 | 2453 | 12950 | 25110 | 9.8% | Pass |
| `ShelfBags` | shelf-bags | 40 / 105 | 4859 | 12473 | 20620 | 23.6% | Pass |
| `AcUnit` | ac-unit | 16 / 23 | 2569 | 11227 | 20018 | 12.8% | Pass |
| `Bridge` | bridge | 10 / 52 | 2200 | 10773 | 20016 | 11.0% | Pass |
| `ShelfCooler` | shelf-cooler | 14 / 71 | 2912 | 10562 | 19410 | 15.0% | Pass |
| `ShelfCoolerDark` | shelf-cooler-dark | 14 / 71 | 2912 | 10562 | 19410 | 15.0% | Pass |
| `CheckoutCafePastry4m` | — | 11 / 142 | 3636 | 10740 | 18956 | 19.2% | Pass |
| `Tree` | tree | 2 / 2 | 1343 | 9661 | 18432 | 7.3% | Pass |
| `TrackGantry` | — | 11 / 72 | 6010 | 10040 | 16992 | 35.4% | Pass |
| `BenchPerforated2` | — | 5 / 108 | 7326 | 11476 | 16344 | 44.8% | Pass |
| `ShelfClothingShoes` | shelf-clothing-shoes | 24 / 43 | 2702 | 8850 | 15496 | 17.4% | Pass |
| `TreeAshTall` | tree-ash-tall | 2 / 2 | 1023 | 7933 | 15140 | 6.8% | Pass |
| `ShelfClothingTable` | shelf-clothing-table | 15 / 32 | 1936 | 8208 | 14840 | 13.0% | Pass |
| `ShelfClothingRail` | shelf-clothing-rail | 15 / 27 | 1600 | 7617 | 14450 | 11.1% | Pass |
| `CheckoutCafePastry3m` | checkout-cafe-pastry-3m | 10 / 118 | 3056 | 7856 | 13684 | 22.3% | Pass |
| `TrackTunnel` | — | 5 / 39 | 4295 | 7555 | 13556 | 31.7% | Pass |
| `ShelfCafeBackbar4` | shelf-cafe-backbar-4 | 15 / 71 | 3372 | 7742 | 12648 | 26.7% | Pass |
| `ShelfFruitIsland` | shelf-fruit-island | 15 / 62 | 2456 | 7128 | 12612 | 19.5% | Pass |
| `TrackDetails` | — | 4 / 35 | 3732 | 6864 | 12608 | 29.6% | Pass |
| `ShelfCoolerOpen` | shelf-cooler-open | 14 / 55 | 2506 | 7234 | 12318 | 20.3% | Pass |
| `ShelfWhiteTall` | shelf-white-tall | 20 / 43 | 2060 | 7046 | 12010 | 17.2% | Pass |
| `ShelfFruitTiered` | shelf-fruit-tiered | 19 / 71 | 3118 | 6934 | 11774 | 26.5% | Pass |
| `ShelfDarkTall` | shelf-dark-tall | 19 / 42 | 1996 | 6854 | 11698 | 17.1% | Pass |
| `ShopStock` | — | 14 / 39 | 4560 | 6992 | 11504 | 39.6% | Pass |
| `Vending` | vending | 11 / 109 | 3624 | 7187 | 11116 | 32.6% | Pass |
| `ExtinguisherGlass` | extinguisher-glass | 10 / 22 | 1834 | 6065 | 10472 | 17.5% | Pass |
| `ShelfWire` | shelf-wire | 17 / 49 | 2116 | 6212 | 10380 | 20.4% | Pass |
| `TreePine` | tree-pine | 2 / 2 | 719 | 5246 | 9980 | 7.2% | Pass |
| `RoofTruss` | roof-truss | 3 / 25 | 968 | 5448 | 9848 | 9.8% | Pass |
| `RoofCanopy` | roof-canopy | 3 / 17 | 1582 | 5630 | 9728 | 16.3% | Pass |
| `RailSignal` | rail-signal | 5 / 13 | 1268 | 5362 | 9544 | 13.3% | Pass |
| `Bench` | bench-seat-2 | 7 / 123 | 7532 | 8237 | 9168 | 82.2% | Miss |
| `CityExitChengdu` | — | 16 / 45 | 1866 | 5706 | 8706 | 21.4% | Pass |
| `CheckoutCafePastry2m` | checkout-cafe-pastry-2m | 9 / 94 | 2288 | 5228 | 8424 | 27.2% | Pass |
| `TreeMaple` | tree-maple | 2 / 2 | 575 | 4094 | 7996 | 7.2% | Pass |
| `TreeOak` | tree-oak | 2 / 2 | 575 | 4096 | 7996 | 7.2% | Pass |
| `ShelfOvenCounter` | shelf-oven-counter | 5 / 38 | 1210 | 4738 | 7930 | 15.3% | Pass |
| `ShelfBooks` | shelf-books | 13 / 46 | 1650 | 4722 | 7242 | 22.8% | Pass |
| `TreeAspen` | tree-aspen | 2 / 2 | 447 | 3583 | 7080 | 6.3% | Pass |
| `ShelfWhiteShort` | shelf-white-short | 15 / 36 | 1684 | 4308 | 7056 | 23.9% | Pass |
| `BenchPerforated1` | bench-perforated-1 | 3 / 54 | 3537 | 5092 | 6928 | 51.1% | Miss |
| `Urinal` | urinal | 1 / 16 | 2848 | 4255 | 6880 | 41.4% | Pass |
| `TreeBlossom` | tree-blossom | 2 / 2 | 511 | 3517 | 6716 | 7.6% | Pass |
| `TreeCamphor` | tree-camphor | 1 / 2 | 3372 | 5036 | 6716 | 50.2% | Miss |
| `CctvPost` | cctv-post | 5 / 20 | 2000 | 4035 | 6304 | 31.7% | Pass |
| `TvDouble` | tv-double | 3 / 20 | 780 | 3276 | 6076 | 12.8% | Pass |
| `RoofTapered` | roof-tapered | 3 / 36 | 908 | 3404 | 6016 | 15.1% | Pass |
| `Tv` | tv | 3 / 16 | 760 | 3322 | 6006 | 12.7% | Pass |
| `Billboard16x9_4m` | billboard-16x9-4m | 3 / 6 | 538 | 3162 | 5938 | 9.1% | Pass |
| `CctvPtz` | cctv-ptz | 4 / 15 | 1622 | 3603 | 5808 | 27.9% | Pass |
| `Gate` | generated:gate-fence, gate | 7 / 47 | 1061 | 3550 | 5758 | 18.4% | Pass |
| `VehicleBusMosaic` | — | 6 / 8 | 1752 | 3172 | 5753 | 30.5% | Pass |
| `ShelfCafeBackbar2` | shelf-cafe-backbar-2 | 12 / 58 | 2594 | 4114 | 5738 | 45.2% | Pass |
| `Cubicle` | cubicle | 9 / 31 | 2062 | 3278 | 5688 | 36.3% | Pass |
| `VehicleBusOrange` | — | 6 / 7 | 1752 | 3128 | 5612 | 31.2% | Pass |
| `CityBusstopShenzhenLong` | — | 3 / 88 | 1410 | 3470 | 5606 | 25.2% | Pass |
| `CityBusstopNanjingLong` | — | 3 / 87 | 1428 | 3404 | 5580 | 25.6% | Pass |
| `Billboard4x3_4m` | billboard-4x3-4m | 3 / 6 | 410 | 2906 | 5482 | 7.5% | Pass |
| `Billboard16x9_3m` | billboard-16x9-3m | 3 / 6 | 410 | 2906 | 5322 | 7.7% | Pass |
| `GateNew` | gate-new | 7 / 37 | 1218 | 3330 | 5314 | 22.9% | Pass |
| `CityBusstopShanghaiLong` | — | 3 / 56 | 1336 | 3268 | 5312 | 25.2% | Pass |
| `CctvDome` | cctv-dome | 3 / 11 | 2303 | 3263 | 5208 | 44.2% | Pass |
| `ShelfCafeBackbar` | shelf-cafe-backbar | 8 / 59 | 2434 | 3746 | 5050 | 48.2% | Pass |
| `TreeBush` | tree-bush | 2 / 2 | 383 | 2624 | 5024 | 7.6% | Pass |
| `MonitorWall` | monitor-wall | 3 / 100 | 531 | 2645 | 5017 | 10.6% | Pass |
| `CityBusstopWuhanLong` | — | 3 / 70 | 1164 | 3084 | 5016 | 23.2% | Pass |
| `ShelfIceCream` | shelf-ice-cream | 10 / 43 | 1414 | 3078 | 4902 | 28.8% | Pass |
| `ShelfFoodBakery` | shelf-food-bakery | 3 / 25 | 970 | 2826 | 4898 | 19.8% | Pass |
| `CityBusstopTianjinLong` | — | 3 / 58 | 1084 | 2940 | 4872 | 22.2% | Pass |
| `CityBusstopBeijingLong` | — | 3 / 56 | 986 | 2906 | 4838 | 20.4% | Pass |
| `CityBusstopZhengzhouLong` | — | 3 / 55 | 1060 | 2904 | 4820 | 22.0% | Pass |
| `BusstopLong` | busstop-long | 3 / 52 | 968 | 2868 | 4800 | 20.2% | Pass |
| `CityBusstopChongqingLong` | — | 3 / 56 | 1066 | 2842 | 4778 | 22.3% | Pass |
| `PlatformEdge` | generated:platform-edge | 8 / 123 | 2234 | 3266 | 4738 | 47.2% | Pass |
| `ShelfFoodSnacks` | shelf-food-snacks | 6 / 35 | 1562 | 3098 | 4658 | 33.5% | Pass |
| `CityBusstopXianLong` | — | 3 / 64 | 1114 | 2820 | 4656 | 23.9% | Pass |
| `CityExitWuhan` | — | 6 / 58 | 1058 | 2853 | 4634 | 22.8% | Pass |
| `Billboard4x3_3m` | billboard-4x3-3m | 3 / 6 | 410 | 2330 | 4558 | 9.0% | Pass |
| `HangerRoof` | hanger-roof | 3 / 6 | 484 | 2212 | 4264 | 11.4% | Pass |
| `ClockDigital` | clock-countdown, clock-digital | 4 / 10 | 562 | 2428 | 4216 | 13.3% | Pass |
| `ElectricalCabinetDistribution` | electrical-cabinet-distribution | 0 / 119 | 4216 | 4216 | 4216 | 100.0% | Miss |
| `Walkway` | walkway | 5 / 23 | 1890 | 2786 | 4202 | 45.0% | Pass |
| `MonitorCeiling` | monitor-ceiling | 3 / 14 | 584 | 2248 | 4152 | 14.1% | Pass |
| `BenchSeat1` | bench-seat-1 | 3 / 55 | 3406 | 3727 | 4144 | 82.2% | Miss |
| `CityBusstopHangzhouLong` | — | 3 / 50 | 860 | 2460 | 4128 | 20.8% | Pass |
| `CityBusstopChengduLong` | — | 3 / 48 | 930 | 2436 | 4104 | 22.7% | Pass |
| `VehicleBicycle` | — | 5 / 6 | 1355 | 2343 | 4080 | 33.2% | Pass |
| `NoiseBarrier` | noise-barrier | 3 / 12 | 530 | 2156 | 3996 | 13.3% | Pass |
| `CheckoutCafe4m` | checkout-cafe-4m | 2 / 159 | 2966 | 3334 | 3818 | 77.7% | Miss |
| `CityExitNanjing` | — | 6 / 38 | 762 | 2298 | 3818 | 20.0% | Pass |
| `CityBusstopShenzhenShort` | — | 3 / 68 | 1088 | 2406 | 3810 | 28.6% | Pass |
| `NoiseBarrierHalf` | noise-barrier-half | 3 / 12 | 492 | 2092 | 3804 | 12.9% | Pass |
| `CityBusstopNanjingShort` | — | 3 / 65 | 1066 | 2380 | 3760 | 28.4% | Pass |
| `SignCeiling` | sign-ceiling | 4 / 12 | 554 | 2130 | 3754 | 14.8% | Pass |
| `HangerPost` | hanger-post | 3 / 6 | 356 | 1980 | 3632 | 9.8% | Pass |
| `VehicleMoped` | — | 5 / 8 | 1388 | 2076 | 3560 | 39.0% | Pass |
| `CheckoutCafePastry` | checkout-cafe-pastry | 6 / 70 | 1568 | 2592 | 3536 | 44.3% | Pass |
| `CityBusstopShanghaiShort` | — | 3 / 41 | 1008 | 2304 | 3508 | 28.7% | Pass |
| `CheckoutCafe3m` | checkout-cafe-3m | 2 / 135 | 2648 | 3016 | 3500 | 75.7% | Miss |
| `Escalator` | escalator, generated:escalator | 6 / 25 | 1198 | 2350 | 3362 | 35.6% | Pass |
| `BillboardPanorama` | billboard-panorama | 3 / 6 | 410 | 1754 | 3298 | 12.4% | Pass |
| `StairLeftForward` | stair-leftForward | 0 / 133 | 3294 | 3294 | 3294 | 100.0% | Miss |
| `StairRightForward` | stair-rightForward | 0 / 133 | 3294 | 3294 | 3294 | 100.0% | Miss |
| `CityBusstopWuhanShort` | — | 3 / 50 | 896 | 2008 | 3256 | 27.5% | Pass |
| `StairLeft180` | stair-left180 | 0 / 129 | 3194 | 3194 | 3194 | 100.0% | Miss |
| `StairRight180` | stair-right180 | 0 / 129 | 3194 | 3194 | 3194 | 100.0% | Miss |
| `CheckoutCafe2m` | — | 2 / 111 | 2330 | 2698 | 3182 | 73.2% | Miss |
| `CityBusstopTianjinShort` | — | 3 / 42 | 760 | 1912 | 3160 | 24.1% | Pass |
| `CityBusstopBeijingShort` | — | 3 / 41 | 738 | 1890 | 3138 | 23.5% | Pass |
| `CityBusstopChongqingShort` | — | 3 / 41 | 738 | 1890 | 3126 | 23.6% | Pass |
| `CityBusstopZhengzhouShort` | — | 3 / 40 | 784 | 1888 | 3120 | 25.1% | Pass |
| `PillarThick` | — | 6 / 6 | 518 | 1792 | 3116 | 16.6% | Pass |
| `BusstopShort` | busstop-short | 3 / 37 | 700 | 1852 | 3100 | 22.6% | Pass |
| `StairCenterForward` | stair-centerForward | 0 / 125 | 3092 | 3092 | 3092 | 100.0% | Miss |
| `StairLeft90` | stair-left90 | 0 / 125 | 3092 | 3092 | 3092 | 100.0% | Miss |
| `StairRight90` | stair-right90 | 0 / 125 | 3092 | 3092 | 3092 | 100.0% | Miss |
| `BillboardLarge` | billboard-large | 3 / 6 | 346 | 1690 | 3082 | 11.2% | Pass |
| `CubicleToilet` | cubicle-toilet | 5 / 9 | 1010 | 1714 | 3052 | 33.1% | Pass |
| `BenchWood1` | bench-wood-1 | 0 / 43 | 3012 | 3012 | 3012 | 100.0% | Miss |
| `BenchWood2` | bench-wood-2 | 0 / 43 | 3012 | 3012 | 3012 | 100.0% | Miss |
| `CityBusstopXianShort` | — | 3 / 47 | 802 | 1844 | 2968 | 27.0% | Pass |
| `BillboardPortrait` | billboard-portrait | 3 / 6 | 280 | 1498 | 2742 | 10.2% | Pass |
| `Cctv` | cctv | 6 / 27 | 1396 | 2068 | 2724 | 51.2% | Miss |
| `BillboardStandard` | billboard-standard | 3 / 6 | 218 | 1498 | 2718 | 8.0% | Pass |
| `RampJoin` | — | 2 / 2 | 704 | 1343 | 2612 | 27.0% | Pass |
| `Clock` | clock | 2 / 134 | 2060 | 2316 | 2608 | 79.0% | Miss |
| `StairStraight` | stair-straight | 1 / 95 | 2464 | 2528 | 2580 | 95.5% | Miss |
| `VehicleSuv` | — | 3 / 7 | 984 | 1596 | 2568 | 38.3% | Pass |
| `PillarSlim` | generated:pillar-run | 3 / 6 | 356 | 1380 | 2540 | 14.0% | Pass |
| `VehicleSedan` | — | 3 / 7 | 972 | 1578 | 2492 | 39.0% | Pass |
| `BillboardSquare` | billboard-square | 3 / 6 | 346 | 1466 | 2466 | 14.0% | Pass |
| `BillboardWide` | billboard-wide | 3 / 6 | 282 | 1458 | 2442 | 11.5% | Pass |
| `CityBusstopChengduShort` | — | 3 / 35 | 612 | 1444 | 2428 | 25.2% | Pass |
| `Checkout2m` | checkout-2m | 6 / 57 | 1290 | 1738 | 2414 | 53.4% | Miss |
| `Checkout3m` | — | 6 / 57 | 1290 | 1738 | 2414 | 53.4% | Miss |
| `Checkout4m` | — | 6 / 57 | 1290 | 1738 | 2414 | 53.4% | Miss |
| `CityBusstopHangzhouShort` | — | 3 / 37 | 636 | 1532 | 2404 | 26.5% | Pass |
| `Checkout` | checkout | 6 / 56 | 1278 | 1726 | 2402 | 53.2% | Miss |
| `CityExitChongqing` | — | 5 / 30 | 610 | 1506 | 2350 | 26.0% | Pass |
| `ElectricalCabinetAutomation` | electrical-cabinet-automation | 0 / 91 | 2348 | 2348 | 2348 | 100.0% | Miss |
| `ShelfOdenCounter` | shelf-oden-counter | 5 / 30 | 612 | 1444 | 2284 | 26.8% | Pass |
| `Extinguisher` | extinguisher | 3 / 20 | 690 | 1458 | 2234 | 30.9% | Pass |
| `ExtinguisherCompact` | extinguisher-compact | 3 / 20 | 666 | 1434 | 2210 | 30.1% | Pass |
| `Sink` | sink | 3 / 21 | 770 | 1455 | 2128 | 36.2% | Pass |
| `ElectricalCabinet` | electrical-cabinet | 0 / 94 | 2126 | 2126 | 2126 | 100.0% | Miss |
| `CheckoutCafe` | checkout-cafe | 1 / 74 | 1430 | 1750 | 2066 | 69.2% | Miss |
| `CityGuidepostChongqing` | — | 2 / 6 | 656 | 1102 | 1940 | 33.8% | Pass |
| `TactileWarningStrip` | tactile-warning-strip | 1 / 2 | 524 | 972 | 1932 | 27.1% | Pass |
| `CityExitShenzhen` | — | 2 / 56 | 1516 | 1772 | 1908 | 79.5% | Miss |
| `ShopShelves` | — | 3 / 24 | 876 | 1324 | 1884 | 46.5% | Pass |
| `BenchSteel1` | bench-steel-1 | 0 / 22 | 1848 | 1848 | 1848 | 100.0% | Miss |
| `BenchSteel2` | bench-steel-2 | 0 / 22 | 1848 | 1848 | 1848 | 100.0% | Miss |
| `ElectricalCabinetRegulated` | electrical-cabinet-regulated | 0 / 68 | 1808 | 1808 | 1808 | 100.0% | Miss |
| `Atm` | atm | 0 / 64 | 1804 | 1804 | 1804 | 100.0% | Miss |
| `Lift` | generated:lift, lift | 0 / 148 | 1776 | 1776 | 1776 | 100.0% | Miss |
| `FenceSteelBlue` | fence-steel-blue | 0 / 40 | 1668 | 1668 | 1668 | 100.0% | Miss |
| `TrafficLightArm12` | traffic-light-arm-12 | 2 / 16 | 564 | 1140 | 1624 | 34.7% | Pass |
| `Tvm` | tvm | 2 / 23 | 814 | 1198 | 1570 | 51.8% | Miss |
| `CityExitBeijing` | — | 1 / 44 | 1018 | 1274 | 1542 | 66.0% | Miss |
| `BridgeNoiseBarrier` | — | 0 / 128 | 1536 | 1536 | 1536 | 100.0% | Miss |
| `TrafficLightArm9` | traffic-light-arm-9 | 2 / 15 | 538 | 986 | 1502 | 35.8% | Pass |
| `TvmRecharge` | tvm-recharge | 3 / 8 | 428 | 876 | 1374 | 31.1% | Pass |
| `CityGuidepostWuhan` | — | 2 / 11 | 412 | 668 | 1204 | 34.2% | Pass |
| `TvmRechargeWall` | tvm-recharge-wall | 2 / 7 | 456 | 776 | 1150 | 39.7% | Pass |
| `CheckoutGeneric4m` | checkout-generic-4m | 1 / 51 | 777 | 970 | 1114 | 69.7% | Miss |
| `CityExitShanghai` | — | 0 / 42 | 1098 | 1098 | 1098 | 100.0% | Miss |
| `TrafficLightArm6` | traffic-light-arm-6 | 2 / 12 | 442 | 698 | 1046 | 42.3% | Pass |
| `CheckoutGeneric3m` | checkout-generic-3m | 1 / 46 | 686 | 814 | 922 | 74.4% | Miss |
| `RoofShell` | roof-shell | 1 / 5 | 460 | 752 | 912 | 50.4% | Miss |
| `NoiseBarrierRailing` | noise-barrier-railing | 3 / 5 | 288 | 536 | 868 | 33.2% | Pass |
| `XrayScanner` | xray-scanner | 0 / 70 | 840 | 840 | 840 | 100.0% | Miss |
| `DoorWood2` | — | 0 / 43 | 836 | 836 | 836 | 100.0% | Miss |
| `DoorGlass2` | — | 0 / 41 | 812 | 812 | 812 | 100.0% | Miss |
| `DoorSteel2` | door-steel-2 | 0 / 41 | 812 | 812 | 812 | 100.0% | Miss |
| `TactileWarning` | tactile-warning | 1 / 2 | 268 | 460 | 812 | 33.0% | Pass |
| `CityExitXian1` | — | 0 / 35 | 794 | 794 | 794 | 100.0% | Miss |
| `CityExitXian2` | — | 0 / 35 | 794 | 794 | 794 | 100.0% | Miss |
| `CityExitXian3` | — | 0 / 35 | 794 | 794 | 794 | 100.0% | Miss |
| `CityExitXian4` | — | 0 / 35 | 794 | 794 | 794 | 100.0% | Miss |
| `FenceIron` | fence-iron | 0 / 16 | 768 | 768 | 768 | 100.0% | Miss |
| `DoorWood1` | door-wood-1 | 0 / 26 | 732 | 732 | 732 | 100.0% | Miss |
| `CheckoutGeneric2m` | checkout-generic-2m | 1 / 42 | 593 | 658 | 730 | 81.2% | Miss |
| `DoorGlass1` | door-glass-1 | 0 / 25 | 720 | 720 | 720 | 100.0% | Miss |
| `DoorSteel1` | door-steel-1 | 0 / 25 | 720 | 720 | 720 | 100.0% | Miss |
| `PlatformEdgeHousing` | — | 0 / 31 | 720 | 720 | 720 | 100.0% | Miss |
| `TrafficLightArm3` | traffic-light-arm-3 | 1 / 9 | 462 | 590 | 686 | 67.3% | Miss |
| `Desk` | desk | 0 / 56 | 652 | 652 | 652 | 100.0% | Miss |
| `DeskScreening` | desk-screening | 0 / 53 | 626 | 626 | 626 | 100.0% | Miss |
| `CityExitGuangzhou` | — | 0 / 46 | 592 | 592 | 592 | 100.0% | Miss |
| `CityGuidepostNanjing` | — | 1 / 3 | 196 | 324 | 592 | 33.1% | Pass |
| `BridgePillar` | — | 3 / 3 | 192 | 384 | 576 | 33.3% | Pass |
| `Exit` | exit | 0 / 42 | 544 | 544 | 544 | 100.0% | Miss |
| `ExitCovered1` | exit-covered-1 | 0 / 42 | 544 | 544 | 544 | 100.0% | Miss |
| `ExitCovered3` | exit-covered-3 | 0 / 42 | 544 | 544 | 544 | 100.0% | Miss |
| `MetalDetector` | metal-detector | 0 / 45 | 540 | 540 | 540 | 100.0% | Miss |
| `TrafficLight` | traffic-light | 1 / 9 | 326 | 454 | 538 | 60.6% | Miss |
| `ExitUncovered2` | exit-uncovered-2 | 0 / 43 | 506 | 506 | 506 | 100.0% | Miss |
| `ExitUncovered3` | exit-uncovered-3 | 0 / 43 | 506 | 506 | 506 | 100.0% | Miss |
| `ExitUncovered1` | exit-uncovered-1 | 0 / 41 | 482 | 482 | 482 | 100.0% | Miss |
| `Roof` | roof | 1 / 4 | 294 | 348 | 476 | 61.8% | Miss |
| `CityExitTianjin1` | — | 0 / 40 | 450 | 450 | 450 | 100.0% | Miss |
| `CityExitTianjin2` | — | 0 / 40 | 450 | 450 | 450 | 100.0% | Miss |
| `CityExitTianjin3` | — | 0 / 40 | 450 | 450 | 450 | 100.0% | Miss |
| `CityExitTianjin4` | — | 0 / 40 | 450 | 450 | 450 | 100.0% | Miss |
| `FenceGate` | fence-gate | 0 / 18 | 432 | 432 | 432 | 100.0% | Miss |
| `CityExitHangzhou1` | — | 0 / 36 | 422 | 422 | 422 | 100.0% | Miss |
| `CityExitHangzhou2` | — | 0 / 36 | 422 | 422 | 422 | 100.0% | Miss |
| `CityExitHangzhou3` | — | 0 / 36 | 422 | 422 | 422 | 100.0% | Miss |
| `CityExitHangzhou4` | — | 0 / 36 | 422 | 422 | 422 | 100.0% | Miss |
| `TicketBooth` | generated:booth-info, generated:booth-ticket | 0 / 37 | 414 | 414 | 414 | 100.0% | Miss |
| `CityExitZhengzhou1` | — | 0 / 34 | 398 | 398 | 398 | 100.0% | Miss |
| `CityExitZhengzhou2` | — | 0 / 34 | 398 | 398 | 398 | 100.0% | Miss |
| `CityExitZhengzhou3` | — | 0 / 34 | 398 | 398 | 398 | 100.0% | Miss |
| `CityExitZhengzhou4` | — | 0 / 34 | 398 | 398 | 398 | 100.0% | Miss |
| `TrafficLightPedestrian` | traffic-light-pedestrian | 1 / 8 | 234 | 298 | 378 | 61.9% | Miss |
| `CheckoutGeneric` | checkout-generic | 0 / 33 | 368 | 368 | 368 | 100.0% | Miss |
| `BenchOffice1` | bench-office-1 | 0 / 30 | 360 | 360 | 360 | 100.0% | Miss |
| `Fence` | fence | 0 / 18 | 360 | 360 | 360 | 100.0% | Miss |
| `StreetDecor` | — | 0 / 41 | 320 | 320 | 320 | 100.0% | Miss |
| `BridgeRailing` | — | 0 / 26 | 312 | 312 | 312 | 100.0% | Miss |
| `LawnGrassPaver` | — | 1 / 1 | 64 | 192 | 312 | 20.5% | Pass |
| `LawnMeadow` | — | 1 / 1 | 62 | 192 | 300 | 20.7% | Pass |
| `RampSurface` | — | 1 / 2 | 128 | 183 | 300 | 42.7% | Pass |
| `LightCircular` | light-circular | 0 / 2 | 256 | 256 | 256 | 100.0% | Miss |
| `ShopCounter` | — | 0 / 23 | 256 | 256 | 256 | 100.0% | Miss |
| `LawnClover` | — | 0 / 1 | 252 | 252 | 252 | 100.0% | Miss |
| `CourtBadminton` | court-badminton | 0 / 20 | 228 | 228 | 228 (+1 line) | 100.0% | Miss |
| `LawnSteppingStone` | — | 1 / 1 | 64 | 124 | 228 | 28.1% | Pass |
| `SidewalkCobble` | sidewalk-cobble | 1 / 1 | 64 | 128 | 228 | 28.1% | Pass |
| `ShopRoom` | shop-room | 0 / 18 | 216 | 216 | 216 | 100.0% | Miss |
| `StructureCeiling` | — | 0 / 2 | 216 | 216 | 216 | 100.0% | Miss |
| `StructureFloor` | — | 0 / 2 | 216 | 216 | 216 | 100.0% | Miss |
| `Bin` | bin | 0 / 32 | 204 | 204 | 204 | 100.0% | Miss |
| `Lawn` | lawn | 1 / 1 | 64 | 124 | 204 | 31.4% | Pass |
| `LawnDry` | — | 1 / 1 | 64 | 124 | 204 | 31.4% | Pass |
| `LawnStriped` | — | 1 / 1 | 64 | 124 | 204 | 31.4% | Pass |
| `CityGuidepostShenzhen` | — | 0 / 11 | 200 | 200 | 200 | 100.0% | Miss |
| `CourtPickleball` | court-pickleball | 0 / 17 | 192 | 192 | 192 (+1 line) | 100.0% | Miss |
| `RetailRoom` | — | 0 / 16 | 192 | 192 | 192 | 100.0% | Miss |
| `PlatformEdgeHeader` | — | 0 / 11 | 174 | 174 | 174 | 100.0% | Miss |
| `Vent` | vent | 0 / 14 | 168 | 168 | 168 | 100.0% | Miss |
| `StructureWall` | — | 0 / 1 | 160 | 160 | 160 | 100.0% | Miss |
| `CityGuidepostShanghai` | — | 0 / 9 | 156 | 156 | 156 | 100.0% | Miss |
| `CourtDivider` | court-divider | 0 / 11 | 132 | 132 | 132 | 100.0% | Miss |
| `Sidewalk` | sidewalk | 0 / 1 | 132 | 132 | 132 | 100.0% | Miss |
| `SidewalkRedBrick` | sidewalk-red-brick | 0 / 1 | 132 | 132 | 132 | 100.0% | Miss |
| `SidewalkStripe` | sidewalk-stripe | 0 / 1 | 132 | 132 | 132 | 100.0% | Miss |
| `SidewalkSlate` | sidewalk-slate | 0 / 1 | 120 | 120 | 120 | 100.0% | Miss |
| `SidewalkBasketweave` | sidewalk-basketweave | 0 / 1 | 108 | 108 | 108 | 100.0% | Miss |
| `SidewalkRoseGranite` | sidewalk-rose-granite | 0 / 1 | 96 | 96 | 96 | 100.0% | Miss |
| `SidewalkWarmStone` | sidewalk-warm-stone | 0 / 1 | 96 | 96 | 96 | 100.0% | Miss |
| `StructureFinishes` | — | 0 / 3 | 88 | 88 | 88 | 100.0% | Miss |
| `PsdEnd` | generated:psd-end-full, psd-end | 0 / 6 | 78 | 78 | 78 | 100.0% | Miss |
| `CityGuidepostBeijing` | — | 0 / 12 | 64 | 64 | 64 | 100.0% | Miss |
| `CityGuidepostTianjin` | — | 0 / 12 | 64 | 64 | 64 | 100.0% | Miss |
| `CityGuidepostGuangzhou` | — | 0 / 17 | 60 | 60 | 60 | 100.0% | Miss |
| `CurtainWall` | generated:curtain-wall, curtain-wall | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `ExitVirtual` | exit-virtual | 0 / 17 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass1x1` | glass-1x1 | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass1x2` | glass-1x2 | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass1x4` | — | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass2x1` | glass-2x1 | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass2x2` | glass-2x2 | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass2x4` | glass-2x4 | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass3x1` | glass-3x1 | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass3x2` | glass-3x2 | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass3x4` | — | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Glass4x4` | — | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `Guidepost` | guidepost | 0 / 17 | 60 | 60 | 60 | 100.0% | Miss |
| `SidewalkChecker` | sidewalk-checker | 0 / 1 | 60 | 60 | 60 | 100.0% | Miss |
| `SidewalkGranite` | sidewalk-granite | 0 / 1 | 60 | 60 | 60 | 100.0% | Miss |
| `TactileGuide` | tactile-guide | 0 / 5 | 60 | 60 | 60 | 100.0% | Miss |
| `PlatformEdgeDecals` | — | 0 / 29 | 58 | 58 | 58 | 100.0% | Miss |
| `StationPanels` | — | 0 / 8 | 56 | 56 | 56 | 100.0% | Miss |
| `CityGuidepostChengdu` | — | 0 / 13 | 50 | 50 | 50 | 100.0% | Miss |
| `Road` | road | 0 / 5 | 50 | 50 | 50 | 100.0% | Miss |
| `StreetArrows` | — | 0 / 5 | 50 | 50 | 50 | 100.0% | Miss |
| `StairBlock` | generated:stair, stair-block | 0 / 4 | 48 | 48 | 48 | 100.0% | Miss |
| `LinemapStand` | linemap-stand | 13 / 22 | 1056 | 2964 | 5204 | 20.3% | Pass |
| `CityGuidepostXian` | — | 0 / 6 | 32 | 32 | 32 | 100.0% | Miss |
| `CityGuidepostZhengzhou` | — | 0 / 6 | 32 | 32 | 32 | 100.0% | Miss |
| `CityGuidepostHangzhou` | — | 0 / 4 | 28 | 28 | 28 | 100.0% | Miss |
| `CityDoorwayBeijing` | — | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `CityDoorwayChengdu` | — | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `CityDoorwayChongqing` | — | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `CityDoorwayGuangzhou` | — | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `CityDoorwayNanjing` | — | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `CityDoorwayShanghai` | — | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `CityDoorwayShenzhen` | — | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `CityDoorwayWuhan` | — | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `ExitDoorway1` | exit-doorway-1 | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `ExitDoorway2` | exit-doorway-2 | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `ExitDoorway3` | exit-doorway-3 | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `ExitDoorway4` | exit-doorway-4 | 0 / 3 | 26 | 26 | 26 | 100.0% | Miss |
| `LinemapWall` | linemap-wall | 10 / 15 | 878 | 2074 | 3250 | 27.0% | Pass |
| `BridgeEdgeConcrete` | — | 0 / 2 | 24 | 24 | 24 | 100.0% | Miss |
| `LightRectangular` | light-rectangular | 0 / 2 | 24 | 24 | 24 | 100.0% | Miss |
| `TrainMarkBeijing` | — | 0 / 2 | 14 | 14 | 14 | 100.0% | Miss |
| `TrainMarkChongqing` | — | 0 / 2 | 14 | 14 | 14 | 100.0% | Miss |
| `TrainMarkGuangzhou` | — | 0 / 2 | 14 | 14 | 14 | 100.0% | Miss |
| `TrainMarkNanjing` | — | 0 / 2 | 14 | 14 | 14 | 100.0% | Miss |
| `PsdEndCover` | psd-end-cover | 0 / 1 | 12 | 12 | 12 | 100.0% | Miss |
| `CalligraphyHeiH` | calligraphy-hei | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyHeiV` | — | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyKaiH` | calligraphy-chenfeng, calligraphy-foshu, calligraphy-huangyou, calligraphy-kai, calligraphy-liujianmaocao, calligraphy-longcang, calligraphy-mashanzheng, calligraphy-qiuhong, calligraphy-wenkai, calligraphy-xiaowei, calligraphy-xiaxing, calligraphy-yuanmo, calligraphy-zhimangxing | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyKaiV` | — | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyLiH` | calligraphy-li | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyLiV` | — | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphySongH` | calligraphy-song | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphySongV` | — | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyWeiH` | calligraphy-wei | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyWeiV` | calligraphy-wei-v | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyXingH` | calligraphy-xing | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `CalligraphyXingV` | — | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `FloorMarkBoarding` | floor-mark-boarding | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `FloorMarkDirection` | floor-mark-direction | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `FloorMarkWaiting` | floor-mark-waiting | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |
| `SignWall` | sign-wall | 0 / 1 | 2 | 2 | 2 | 100.0% | Exception |

## Generated & retained procedural modules

Procedural C# builders that emit native 3-tier index ranges via `StationMeshLodIndices`:

| Procedural model | LOD2 (Low) | LOD1 (Balanced) | LOD0 (High) | Low / High | Target | Policy |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| pillar-round (1×3 m) | 32 | 64 | 128 | 25.0% | Pass | Closed 32 / 16 / 8 segment cylinder |
| track-24m (third-rail) | 1916 | 3836 | 5756 | 33.3% | Pass | Rail heads and sleepers retained; fasteners/clips drop at LOD1/LOD2 |
| track-24m (catenary) | 3468 | 5388 | 7380 | 47.0% | Pass | Rail heads and sleepers retained; fasteners/clips drop at LOD1/LOD2 |
| track-24m (ballast, third-rail) | 3794 | 5714 | 9554 | 39.7% | Pass | Trapezoidal gravel prism, shaped sleepers and rail heads retained; 3D stones and fasteners drop at LOD1/LOD2 |
| track-24m (ballast, catenary) | 5346 | 7266 | 11178 | 47.8% | Pass | Trapezoidal gravel prism, shaped sleepers and rail heads retained; 3D stones and fasteners drop at LOD1/LOD2 |
| booth-ticket (3×3 m) | 276 | 756 | 1572 | 17.6% | Pass | Low retains the counter, fascia and glazing; small fittings, posts and recess trim are omitted |
| booth-info (3×3 m) | 184 | 328 | 844 | 21.8% | Pass | Low retains the counter, fascia and glazing; small fittings, posts and recess trim are omitted |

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
| `construction-and-catalogue-previews` | Uses `LOD0` (Full) so previews match placed geometry. |

## Train models (车辆)

All 50 selectable formations (`A`/`B`/`C`/`D`/`L` × 2, 3, 4, 6, or 8 cars × Third-rail / Catenary), measured after Unity runtime consist compaction (`TrainConsistViews.CompactConsistInstance`). Low uses baked geometry from the train exporter for car bodies, moving door leaves, gangways, and pantographs. The original door transforms, material slots, glass and signage stay in place. The compactor also omits selected small opaque details such as bolts, springs, straps, ring lights, and vents.

Low submits **52.0%–75.3% fewer triangles** than High per formation when the whole formation uses LOD2. The buffers carry the High and Low geometry together. These are triangle counts for the selected tier. The camera and graphics profile determine when the renderer selects each tier.

| Train model | Third-rail LOD2 | Third-rail LOD1 | Third-rail LOD0 | Third-rail saved | Catenary LOD2 | Catenary LOD1 | Catenary LOD0 | Catenary saved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A-2 | 108427 | 252078 | 264622 | 59.0% (Pass) | 117167 | 265094 | 277638 | 57.8% (Pass) |
| A-3 | 146264 | 347812 | 366628 | 60.1% (Pass) | 155004 | 360828 | 379644 | 59.2% (Pass) |
| A-4 | 184101 | 443546 | 468634 | 60.7% (Pass) | 192841 | 456562 | 481650 | 60.0% (Pass) |
| A-6 | 259775 | 635014 | 672646 | 61.4% (Pass) | 268515 | 648030 | 685662 | 60.8% (Pass) |
| A-8 | 335449 | 826482 | 876658 | 61.7% (Pass) | 348559 | 846006 | 896182 | 61.1% (Pass) |
| B-2 | 98267 | 217416 | 229960 | 57.3% (Pass) | 107007 | 230432 | 242976 | 56.0% (Pass) |
| B-3 | 131320 | 299006 | 317822 | 58.7% (Pass) | 140060 | 312022 | 330838 | 57.7% (Pass) |
| B-4 | 164373 | 380596 | 405684 | 59.5% (Pass) | 173113 | 393612 | 418700 | 58.7% (Pass) |
| B-6 | 230479 | 543776 | 581408 | 60.4% (Pass) | 239219 | 556792 | 594424 | 59.8% (Pass) |
| B-8 | 296585 | 706956 | 757132 | 60.8% (Pass) | 309695 | 726480 | 776656 | 60.1% (Pass) |
| C-2 | 84999 | 213288 | 225832 | 62.4% (Pass) | 93739 | 226304 | 238848 | 60.8% (Pass) |
| C-3 | 119700 | 296394 | 315210 | 62.0% (Pass) | 128440 | 309410 | 328226 | 60.9% (Pass) |
| C-4 | 154401 | 379500 | 404588 | 61.8% (Pass) | 163141 | 392516 | 417604 | 60.9% (Pass) |
| C-6 | 223803 | 545712 | 583344 | 61.6% (Pass) | 232543 | 558728 | 596360 | 61.0% (Pass) |
| C-8 | 293205 | 711924 | 762100 | 61.5% (Pass) | 301945 | 724940 | 775116 | 61.0% (Pass) |
| D-2 | 83192 | 324300 | 336844 | 75.3% (Pass) | 91940 | 337324 | 349868 | 73.7% (Pass) |
| D-3 | 124934 | 413214 | 432030 | 71.1% (Pass) | 133682 | 426238 | 445054 | 70.0% (Pass) |
| D-4 | 166676 | 502128 | 527216 | 68.4% (Pass) | 175424 | 515152 | 540240 | 67.5% (Pass) |
| D-6 | 250160 | 679956 | 717588 | 65.1% (Pass) | 258908 | 692980 | 730612 | 64.6% (Pass) |
| D-8 | 333644 | 857784 | 907960 | 63.3% (Pass) | 342392 | 870808 | 920984 | 62.8% (Pass) |
| L-2 | 92231 | 184756 | 197300 | 53.3% (Pass) | 100971 | 197772 | 210316 | 52.0% (Pass) |
| L-3 | 122214 | 254174 | 272990 | 55.2% (Pass) | 130954 | 267190 | 286006 | 54.2% (Pass) |
| L-4 | 152197 | 323592 | 348680 | 56.4% (Pass) | 160937 | 336608 | 361696 | 55.5% (Pass) |
| L-6 | 212163 | 462428 | 500060 | 57.6% (Pass) | 225273 | 481952 | 519584 | 56.6% (Pass) |
| L-8 | 272129 | 601264 | 651440 | 58.2% (Pass) | 285239 | 620788 | 670964 | 57.5% (Pass) |

## Passenger models (乘客)

### Public stand-in passenger assets

| Asset | Meshes | LOD2 (Low) | LOD1 (Balanced) | LOD0 (High) | Target |
| --- | ---: | ---: | ---: | ---: | --- |
| `passenger-adult` | 7 | 2350 | 2350 | 2350 | Miss |
| `soft-human-adult-commuter-daypack-low` | 1 | 616 | 616 | 616 | Miss |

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

using System;
using System.Collections.Generic;
using System.Linq;
using Metro.App;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.Tests {
    /// <summary>
    /// Regression suite for custom-defined floor heights across Metro.Build, Metro.Persistence,
    /// Metro.View, and Metro.App (host commands, undo/redo, save/load, walls, auto-walls,
    /// visibility, CCTV labels, and exploded view).
    /// </summary>
    public sealed class StationCustomFloorsTests {
        static readonly StationFloorDef[] CustomFloors = {
            new StationFloorDef("B1", -15),
            new StationFloorDef("1F", 1),
            new StationFloorDef("2F", 10),
        };

        readonly List<UnityEngine.Object> owned = new List<UnityEngine.Object>();

        [TearDown]
        public void TearDown() {
            StationEditSession.Reset();
            for (int i = owned.Count - 1; i >= 0; i--) {
                if (owned[i] != null) UnityEngine.Object.DestroyImmediate(owned[i]);
            }
            owned.Clear();
        }

        [Test]
        public void FloorMathComputesDynamicBandsHeightsAndLabels() {
            Assert.AreEqual(15, StationFloors.Default.Count);
            Assert.AreEqual(-40, StationFloors.Default[0].Z);
            Assert.AreEqual("B8", StationFloors.Default[0].Label);
            Assert.AreEqual(-5, StationFloors.Default[7].Z);
            Assert.AreEqual("B1", StationFloors.Default[7].Label);
            Assert.AreEqual(0, StationFloors.Default[8].Z);
            Assert.AreEqual("1F", StationFloors.Default[8].Label);
            Assert.AreEqual(5, StationFloors.Default[9].Z);
            Assert.AreEqual("2F", StationFloors.Default[9].Label);
            Assert.AreEqual(30, StationFloors.Default[14].Z);
            Assert.AreEqual("7F", StationFloors.Default[14].Label);

            var normalized = StationFloors.Normalize(new[] {
                new StationFloorDef(" 2F ", 10),
                new StationFloorDef("B1", -15),
                new StationFloorDef("1F", 1),
                new StationFloorDef("DUP", 1),
            });
            Assert.AreEqual(3, normalized.Count);
            Assert.AreEqual(-15, normalized[0].Z);
            Assert.AreEqual(1, normalized[1].Z);
            Assert.AreEqual(10, normalized[2].Z);

            Assert.AreEqual(-15, StationFloors.Band(-15, CustomFloors));
            Assert.AreEqual(-15, StationFloors.Band(-1, CustomFloors));
            Assert.AreEqual(-15, StationFloors.Band(0, CustomFloors));
            Assert.AreEqual(1, StationFloors.Band(1, CustomFloors));
            Assert.AreEqual(1, StationFloors.Band(9, CustomFloors));
            Assert.AreEqual(10, StationFloors.Band(10, CustomFloors));
            Assert.IsFalse(StationFloors.HasGroundFloor(CustomFloors));
            Assert.AreEqual(1, StationFloors.GroundDisplayBand(CustomFloors));
            Assert.AreEqual(1, StationFloors.BandOrGround(0, CustomFloors));
            Assert.AreEqual(-15, StationFloors.BandOrGround(-1, CustomFloors));

            Assert.AreEqual(16, StationFloors.BandHeight(-15, CustomFloors));
            Assert.AreEqual(9, StationFloors.BandHeight(1, CustomFloors));
            Assert.AreEqual(5, StationFloors.BandHeight(10, CustomFloors));

            Assert.AreEqual(1, StationFloors.BandTop(-15, CustomFloors));
            Assert.AreEqual(10, StationFloors.BandTop(1, CustomFloors));
            Assert.AreEqual(15, StationFloors.BandTop(10, CustomFloors));

            Assert.AreEqual("B1", StationFloors.LabelAt(-15, CustomFloors));
            Assert.AreEqual("B1", StationFloors.LabelAt(0, CustomFloors));
            Assert.AreEqual("1F", StationFloors.LabelAt(5, CustomFloors));
            Assert.AreEqual("2F", StationFloors.LabelAt(10, CustomFloors));
        }

        [Test]
        public void WallsAutoWallsCeilingsAndVisibilityAdaptToCustomFloorHeights() {
            var run1F = StationCellPlanner.StoreyWallRun(new[] { new StationCellKey(0, 0, 2) }, 0, 5, CustomFloors);
            Assert.AreEqual(new[] { 2, 3, 4, 5, 6, 7, 8, 9 }, run1F.Select(c => c.Z).ToArray());

            var runB1 = StationCellPlanner.StoreyWallRun(new[] { new StationCellKey(0, 0, -14) }, 0, 5, CustomFloors);
            Assert.AreEqual(15, runB1.Count);
            Assert.AreEqual(-14, runB1[0].Z);
            Assert.AreEqual(0, runB1[runB1.Count - 1].Z);

            var run2F = StationCellPlanner.StoreyWallRun(new[] { new StationCellKey(0, 0, 11) }, 0, 5, CustomFloors);
            Assert.AreEqual(new[] { 11, 12, 13, 14 }, run2F.Select(c => c.Z).ToArray());

            // Auto-walls on 1F (z=1, height 9m) rise through z=2..10.
            var read = MakeRead(CustomFloors, new JArray());
            var patch = new List<StationCellKey>();
            for (int x = 0; x < 3; x++)
                for (int y = 0; y < 3; y++)
                    patch.Add(new StationCellKey(x, y, 1));
            var world = StationCellEditWorld.Build(read.Index);
            var planned = StationCellPlanner.PlannedAutoWalls(world, patch, 5);
            var plannedZs = planned.Select(c => c.Z).Distinct().OrderBy(z => z).ToArray();
            Assert.AreEqual(new[] { 2, 3, 4, 5, 6, 7, 8, 9, 10 }, plannedZs);

            // Hide-walls full-storey column respects custom 9m bandHeight.
            var wallKeys = new HashSet<StationCellKey>();
            for (int z = 2; z <= 9; z++) wallKeys.Add(new StationCellKey(0, 0, z));
            Assert.IsTrue(StationWallRules.IsFullStoreyColumn(wallKeys, 0, 0, 1, 9));
            wallKeys.Remove(new StationCellKey(0, 0, 9));
            Assert.IsFalse(StationWallRules.IsFullStoreyColumn(wallKeys, 0, 0, 1, 9));

            // Ceiling plate classification clears overhead opening-ceiling (z=9) and keeps 2F slab (z=10).
            Assert.IsTrue(StationZoneLimits.IsOpeningCeilingPlate(9, 0, 5, CustomFloors));
            Assert.IsFalse(StationZoneLimits.IsOpeningCeilingPlate(10, 0, 5, CustomFloors));

            // Level grid contains strictly the defined floors (no standalone G level at 0m).
            var grid = StationLevelGrid.FromDocument(read.Document);
            Assert.AreEqual(new[] { -15, 1, 10 }, grid.Ladder());
            Assert.IsFalse(grid.IsLadderLevel(0));
            Assert.AreEqual(-15, grid.Band(0));
            Assert.AreEqual(1, grid.GroundDisplayBand());
            Assert.AreEqual(1, grid.BandOrGround(0));
            Assert.AreEqual(9, grid.BandHeight(1));
            Assert.AreEqual(16, grid.BandHeight(-15));
            Assert.IsTrue(StationVisibilityRules.StoreyNear(new[] { 1 }, 10, 5, CustomFloors));
            Assert.IsTrue(StationVisibilityRules.StoreyNear(new[] { -15 }, 1, 5, CustomFloors));
            Assert.IsFalse(StationVisibilityRules.StoreyNear(new[] { -15 }, 10, 5, CustomFloors));

            // Standalone 0m ground display rule: virtual ground + external 0m exit/stair/escalator/lift display with 1F (1m), never B1 (-15m).
            var tanweiFloors = new[] {
                new StationFloorDef("B2", -11),
                new StationFloorDef("B1", -5),
                new StationFloorDef("1F", 1),
                new StationFloorDef("2F", 6),
                new StationFloorDef("3F", 11),
            };
            var tanweiGrid = StationLevelGrid.FromDocument(0, 5, null, tanweiFloors);
            Assert.AreEqual(new[] { -11, -5, 1, 6, 11 }, tanweiGrid.Ladder());
            Assert.AreEqual(1, StationModuleLevels.Band(tanweiGrid, 0));
            Assert.AreEqual(new[] { 1 }, StationModuleLevels.Of(new ModuleFacts { Id = "e1", Type = "exit", Z = 0 }, tanweiGrid));
            Assert.AreEqual(new[] { 1, 6 }, StationModuleLevels.Of(new ModuleFacts {
                Id = "s1", Type = "stair", Z = 0,
                From = new ModuleFacts.Point { HasValue = true, X = 0, Y = 0, Z = 0 },
                To = new ModuleFacts.Point { HasValue = true, X = 0, Y = 9, Z = 6 },
            }, tanweiGrid));
            Assert.AreEqual(new[] { 1, 6 }, StationModuleLevels.Of(new ModuleFacts {
                Id = "es1", Type = "escalator", Z = 0,
                From = new ModuleFacts.Point { HasValue = true, X = 0, Y = 0, Z = 0 },
                To = new ModuleFacts.Point { HasValue = true, X = 0, Y = 9, Z = 6 },
            }, tanweiGrid));
            Assert.AreEqual(new[] { 1, 6 }, StationModuleLevels.Of(new ModuleFacts {
                Id = "l1", Type = "lift", Z = 0,
                From = new ModuleFacts.Point { HasValue = true, X = 0, Y = 0, Z = 0 },
                To = new ModuleFacts.Point { HasValue = true, X = 0, Y = 0, Z = 6 },
            }, tanweiGrid));
            Assert.AreEqual(new[] { -5, 1 }, StationModuleLevels.Of(new ModuleFacts {
                Id = "s2", Type = "stair", Z = -5,
                From = new ModuleFacts.Point { HasValue = true, X = 0, Y = 0, Z = -5 },
                To = new ModuleFacts.Point { HasValue = true, X = 0, Y = 8, Z = 0 },
            }, tanweiGrid));

            // Cell mesher places virtual 0m ground and surface-only 0m blocks in 1F (1m), while B1's z=0 wall top stays in B1 (-5m).
            var meshInput = new StationCellMeshInput {
                Floors = tanweiFloors,
                LevelBase = 0,
                StoreyHeight = 5,
                VirtualGround = true,
                GroundZ = 0,
                GroundMargin = 2,
                Cells = new List<StationMeshCell> {
                    new StationMeshCell { X = 0, Y = 0, Z = -5, Solid = true, Shape = StationCellShape.Full },
                    new StationMeshCell { X = 0, Y = 0, Z = -1, Solid = true, Shape = StationCellShape.Full, Flags = StationMeshCellFlags.Wall },
                    new StationMeshCell { X = 0, Y = 0, Z = 0, Solid = true, Shape = StationCellShape.Full, Flags = StationMeshCellFlags.Wall },
                    new StationMeshCell { X = 6, Y = 0, Z = 0, Solid = true, Shape = StationCellShape.Full },
                    new StationMeshCell { X = 6, Y = 0, Z = 1, Solid = true, Shape = StationCellShape.Full },
                },
            };
            var meshed = StationCellMesher.Mesh(meshInput);
            Assert.IsTrue(meshed.Groups.Any(g => g.Role == StationSurfaceRole.Ground && g.Storey == 1),
                "0m virtual ground meshes into 1F display band (1m)");
            Assert.IsFalse(meshed.Groups.Any(g => g.Role == StationSurfaceRole.Ground && g.Storey == -5),
                "0m virtual ground must never mesh into B1 (-5m)");
            Assert.IsTrue(meshed.Groups.Any(g => g.Role == StationSurfaceRole.Wall && g.Storey == -5),
                "B1 wall top at z=0 stays in B1 (-5m)");

            // Virtual 0m ground directly over an open B1 (-5m) floor (empty z=1 above) must never
            // be misclassified as a suspended ceiling and punched hollow from the ground pass.
            var openB1GroundInput = new StationCellMeshInput {
                Floors = tanweiFloors,
                LevelBase = 0,
                StoreyHeight = 5,
                VirtualGround = true,
                GroundZ = 0,
                GroundMargin = 2,
                Cells = new List<StationMeshCell> {
                    new StationMeshCell { X = 8, Y = 63, Z = -5, Solid = true, Shape = StationCellShape.Full },
                    new StationMeshCell { X = 9, Y = 63, Z = -5, Solid = true, Shape = StationCellShape.Full },
                },
            };
            var openB1Meshed = StationCellMesher.Mesh(openB1GroundInput);
            Assert.AreEqual(0, openB1Meshed.SuspendedCeilingCells,
                "virtual 0m ground over open B1 must not be classified as suspended ceiling");
            Assert.IsTrue(openB1Meshed.Faces.Any(f =>
                f.X == 8 && f.Y == 63 && f.Z == 0 && f.Face == StationFace.Top && f.Role == StationSurfaceRole.Ground),
                "virtual 0m ground at (8, 63, 0) over open B1 emits a solid top face");

            // CCTV floor codes use custom labels.
            var namedFloors = new[] {
                new StationFloorDef("B1", -15),
                new StationFloorDef("MEZZ", 1),
                new StationFloorDef("2F", 10),
            };
            Assert.AreEqual("MEZZ", StationCctvCatalog.FloorCode(1, 0, 5, namedFloors));
            Assert.AreEqual("B1", StationCctvCatalog.FloorCode(-15, 0, 5, namedFloors));
        }

        [Test]
        public void TryPlanFloorsSaveReloadAndExplodedPlanPreserveCustomFloors() {
            var cells = new JArray();
            for (int x = 0; x <= 2; x++) {
                for (int y = 0; y <= 2; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = -15, ["fill"] = "solid", ["zone"] = "platform" });
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 1, ["fill"] = "solid", ["zone"] = "paid" });
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 10, ["fill"] = "solid", ["zone"] = "unpaid" });
                }
            }
            var initial = MakeRead(null, cells);

            var floorToken = StationSaveCandidate.FloorsToJson(CustomFloors);
            var edited = StationHostEdits.TryPlanFloors(initial, floorToken, "test", out var err);
            Assert.IsNotNull(edited, err);
            Assert.AreEqual(3, edited.Document.Floors.Count);
            Assert.AreEqual(-15, edited.Document.Floors[0].Z);
            Assert.AreEqual(1, edited.Document.Floors[1].Z);
            Assert.AreEqual(10, edited.Document.Floors[2].Z);

            // Save -> Read round-trip preserves exact custom floors.
            var savedJson = StationDocumentReader.Write(edited.Document, DateTimeOffset.UtcNow, 1);
            var reloaded = StationDocumentReader.Read(savedJson, StationSource.None);
            Assert.AreEqual(3, reloaded.Document.Floors.Count);
            Assert.AreEqual("B1", reloaded.Document.Floors[0].Label);
            Assert.AreEqual(-15, reloaded.Document.Floors[0].Z);
            Assert.AreEqual("1F", reloaded.Document.Floors[1].Label);
            Assert.AreEqual(1, reloaded.Document.Floors[1].Z);
            Assert.AreEqual("2F", reloaded.Document.Floors[2].Label);
            Assert.AreEqual(10, reloaded.Document.Floors[2].Z);
            Assert.AreEqual(1, reloaded.Document.SavedLevel);

            // Exploded layout plan groups trays at custom elevations [-15, 1, 10] with custom heights.
            var plan = StationExplodedLayoutPlan.Build(reloaded.Document);
            Assert.AreEqual(new[] { -15, 1, 10 }, plan.Levels);
            Assert.AreEqual(16, plan.BandHeight(-15));
            Assert.AreEqual(9, plan.BandHeight(1));
            Assert.AreEqual(5, plan.BandHeight(10));
        }

        [Test]
        public void LegacySavesWithoutFloorsDeriveFiveMetreLadderFromLevelBase() {
            // Case 1: old save with no `floors` and no `levelBase` -> 5m spacing with 1F at 0m.
            var noBasisRoot = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "Legacy No Basis",
                ["city"] = "guangzhou",
                ["seed"] = 42,
                ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = new JArray(), ["modules"] = new JArray(), ["lines"] = new JArray() },
            };
            var noBasis = StationDocumentReader.Read(noBasisRoot.ToString(Formatting.None), StationSource.None);
            Assert.AreEqual(0, noBasis.Document.LevelBase);
            Assert.AreEqual(15, noBasis.Document.Floors.Count);
            Assert.AreEqual(new StationFloorDef("B8", -40), noBasis.Document.Floors[0]);
            Assert.AreEqual(new StationFloorDef("B1", -5), noBasis.Document.Floors[7]);
            Assert.AreEqual(new StationFloorDef("1F", 0), noBasis.Document.Floors[8]);
            Assert.AreEqual(new StationFloorDef("2F", 5), noBasis.Document.Floors[9]);
            Assert.AreEqual(new StationFloorDef("7F", 30), noBasis.Document.Floors[14]);
            for (int i = 1; i < noBasis.Document.Floors.Count; i++) {
                Assert.AreEqual(5, noBasis.Document.Floors[i].Z - noBasis.Document.Floors[i - 1].Z);
            }

            // Case 2: old save with `levelBase: 1` and no `floors` -> 5m spacing shifted so 1F is at 1m.
            var basis1Root = (JObject)noBasisRoot.DeepClone();
            basis1Root["levelBase"] = 1;
            var basis1 = StationDocumentReader.Read(basis1Root.ToString(Formatting.None), StationSource.None);
            Assert.AreEqual(1, basis1.Document.LevelBase);
            Assert.AreEqual(15, basis1.Document.Floors.Count);
            Assert.AreEqual(new StationFloorDef("B8", -39), basis1.Document.Floors[0]);
            Assert.AreEqual(new StationFloorDef("B1", -4), basis1.Document.Floors[7]);
            Assert.AreEqual(new StationFloorDef("1F", 1), basis1.Document.Floors[8]);
            Assert.AreEqual(new StationFloorDef("2F", 6), basis1.Document.Floors[9]);
            Assert.AreEqual(new StationFloorDef("7F", 31), basis1.Document.Floors[14]);
            for (int i = 1; i < basis1.Document.Floors.Count; i++) {
                Assert.AreEqual(5, basis1.Document.Floors[i].Z - basis1.Document.Floors[i - 1].Z);
            }
            Assert.AreEqual(1, StationFloors.Band(3, basis1.Document.Floors));
            Assert.AreEqual(5, StationFloors.BandHeight(1, basis1.Document.Floors));
        }

        [Test]
        public void SplitGroundB1WallAtGroundDatumEmitsExposedSidesAndSharedStreetCap() {
            var floors = new[] {
                new StationFloorDef("B2", -10),
                new StationFloorDef("B1", -5),
                new StationFloorDef("1F", 1),
                new StationFloorDef("2F", 6),
            };
            // Two adjacent B1 wall columns (x=0, y=0 and x=0, y=1) rising from z=-4 through z=0
            // surrounded by untouched virtual 0m ground (displayed in 1F = 1m).
            var cells = new List<StationMeshCell> {
                new StationMeshCell { X = 0, Y = 0, Z = -5, Solid = true, Shape = StationCellShape.Full },
                new StationMeshCell { X = 0, Y = 1, Z = -5, Solid = true, Shape = StationCellShape.Full },
            };
            for (int z = -4; z <= 0; z++) {
                cells.Add(new StationMeshCell { X = 0, Y = 0, Z = z, Solid = true, Shape = StationCellShape.Full, Flags = StationMeshCellFlags.Wall });
                cells.Add(new StationMeshCell { X = 0, Y = 1, Z = z, Solid = true, Shape = StationCellShape.Full, Flags = StationMeshCellFlags.Wall });
            }
            var input = new StationCellMeshInput {
                Floors = floors,
                LevelBase = 0,
                StoreyHeight = 5,
                VirtualGround = true,
                GroundZ = 0,
                GroundMargin = 2,
                Cells = cells,
            };

            void VerifyGroups(IEnumerable<StationCellMeshGroup> groups, string label) {
                var list = groups.ToList();
                var z0WallSides = list
                    .Where(g => g.Storey == -5 && g.Role == StationSurfaceRole.Wall)
                    .SelectMany(g => g.LocalFaces ?? Array.Empty<StationCellFaceRecord>())
                    .Where(f => f.Z == 0)
                    .ToList();
                // (0,0,0) borders virtual ground on E, W, S; (0,1,0) borders virtual ground on E, W, N.
                // Their shared N/S face between (0,0,0) and (0,1,0) must remain culled.
                Assert.IsTrue(z0WallSides.Any(f => f.X == 0 && f.Y == 0 && f.Face == StationFace.E), $"{label}: (0,0,0) emits E side");
                Assert.IsTrue(z0WallSides.Any(f => f.X == 0 && f.Y == 0 && f.Face == StationFace.W), $"{label}: (0,0,0) emits W side");
                Assert.IsTrue(z0WallSides.Any(f => f.X == 0 && f.Y == 0 && f.Face == StationFace.S), $"{label}: (0,0,0) emits S side");
                Assert.IsFalse(z0WallSides.Any(f => f.X == 0 && f.Y == 0 && f.Face == StationFace.N), $"{label}: (0,0,0) culls internal N seam");
                Assert.IsTrue(z0WallSides.Any(f => f.X == 0 && f.Y == 1 && f.Face == StationFace.N), $"{label}: (0,1,0) emits N side");
                Assert.IsFalse(z0WallSides.Any(f => f.X == 0 && f.Y == 1 && f.Face == StationFace.S), $"{label}: (0,1,0) culls internal S seam");

                // The exposed z=0 top face is emitted once as a shared B1/1F street cap (Role=Cell, LevelBands=[-5, 1])
                // so it renders opaque on both B1 and 1F without dark ghosted holes or Z-fighting.
                var capGroups = list.Where(g => g.LevelBands != null).ToList();
                Assert.AreEqual(1, capGroups.Count, $"{label}: one shared street-cap group");
                var cap = capGroups[0];
                Assert.AreEqual(-5, cap.Storey, $"{label}: cap stays owned by B1 chunk bookkeeping");
                Assert.AreEqual(StationSurfaceRole.Cell, cap.Role, $"{label}: cap uses Slab/Cell role so HideWalls does not punch street holes");
                CollectionAssert.AreEqual(new[] { -5, 1 }, cap.LevelBands, $"{label}: cap spans B1 (-5) and 1F (1)");
                Assert.AreEqual(StationLevelSide.Active, StationVisibilityRules.LevelSide(cap.LevelBands, -5), $"{label}: cap active on B1");
                Assert.AreEqual(StationLevelSide.Active, StationVisibilityRules.LevelSide(cap.LevelBands, 1), $"{label}: cap active on 1F");
                Assert.AreEqual(StationLevelSide.Above, StationVisibilityRules.LevelSide(cap.LevelBands, -10), $"{label}: cap above B2");
                Assert.AreEqual(StationLevelSide.Below, StationVisibilityRules.LevelSide(cap.LevelBands, 6), $"{label}: cap below 2F");
                var capTops = (cap.LocalFaces ?? Array.Empty<StationCellFaceRecord>())
                    .Where(f => f.Z == 0 && f.Face == StationFace.Top)
                    .ToList();
                Assert.AreEqual(2, capTops.Count, $"{label}: both z=0 wall tops emitted in shared cap group");
                Assert.IsFalse(z0WallSides.Any(f => f.Face == StationFace.Top), $"{label}: z=0 wall tops are not duplicated in Wall group");
            }

            var meshed = StationCellMesher.Mesh(input);
            VerifyGroups(meshed.Groups, "StationCellMesher");

            var workspace = StationCellMeshWorkspace.Create(input);
            var wsGroups = new List<StationCellMeshGroup>();
            workspace.ForEachChunkMesh((_, g) => wsGroups.Add(g));
            VerifyGroups(wsGroups, "StationCellMeshWorkspace");

            // Isolated band occlusion (exploded trays) keeps single-storey ownership with no multi-band LevelBands.
            var isolatedInput = new StationCellMeshInput {
                Floors = floors,
                LevelBase = 0,
                StoreyHeight = 5,
                VirtualGround = true,
                GroundZ = 0,
                GroundMargin = 2,
                IsolateBandOcclusion = true,
                Cells = cells,
            };
            var isolated = StationCellMesher.Mesh(isolatedInput);
            Assert.IsFalse(isolated.Groups.Any(g => g.LevelBands != null), "IsolateBandOcclusion keeps single-storey groups");
        }

        static StationReadResult MakeRead(IReadOnlyList<StationFloorDef> floors, JArray cells) {
            var root = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["savedAt"] = "2026-12-13T12:00:00.000Z",
                ["name"] = "Custom Floors Test",
                ["nameEn"] = "Custom Floors Test",
                ["city"] = "guangzhou",
                ["seed"] = 42,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells ?? new JArray(),
                    ["modules"] = new JArray(),
                    ["lines"] = new JArray(),
                },
            };
            if (floors != null && floors.Count > 0) {
                root["floors"] = StationSaveCandidate.FloorsToJson(floors);
            }
            return StationDocumentReader.Read(root.ToString(Formatting.None), StationSource.None);
        }
    }
}

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Direct C# EditMode port of <c>game/test/build-directions.test.mjs</c>:
    /// corner-pivoted `(0, 0)` grid orientation (`0..89°`), mitred `(G)` manual walls,
    /// flush through-wall stops, grid-scoped erasure &amp; sweep, split-wall island partial
    /// deletion, centre-pivot legacy tile preservation, and session `buildAxis` switching/saving.
    /// </summary>
    public sealed class StationBuildDirectionsTests {
        static string BlankJson(JArray cells = null, JArray modules = null, JArray lines = null, int? activeLevel = null, int? buildAxis = null) {
            var root = new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "angle",
                ["nameEn"] = "angle",
                ["city"] = "guangzhou",
                ["seed"] = 42,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells ?? new JArray(),
                    ["modules"] = modules ?? new JArray(),
                    ["lines"] = lines ?? new JArray(),
                },
            };
            if (activeLevel.HasValue) root["activeLevel"] = activeLevel.Value;
            if (buildAxis.HasValue) root["buildAxis"] = buildAxis.Value;
            return root.ToString(Formatting.None);
        }

        static StationReadResult Blank(JArray cells = null, JArray modules = null, JArray lines = null) =>
            StationDocumentReader.Read(BlankJson(cells, modules, lines), StationSource.None);

        static StationReadResult Apply(StationReadResult current, StationCellPatch patch) {
            if (patch == null || (!patch.HasWork && patch.RemoveModuleIds.Count == 0)) return current;
            var json = StationCellEdits.Apply(current.Document.NormalizedJson, patch, out var code);
            Assert.IsNotNull(json, "StationCellEdits.Apply failed: " + code);
            return StationDocumentReader.Read(json, StationSource.None);
        }

        static StationReadResult Reload(StationReadResult current, int? activeLevel = null, int? buildAxis = null) {
            using var sw = new StringWriter();
            bool ok = StationDocumentReader.TryWriteSavedEnvelope(
                current.Document, DateTimeOffset.UnixEpoch, activeLevel, buildAxis, sw.Write);
            Assert.IsTrue(ok, "TryWriteSavedEnvelope failed");
            return StationDocumentReader.Read(sw.ToString(), StationSource.None);
        }

        static List<StationCellKey> Run(int angle, int lo, int hi, int z = 1) {
            var list = new List<StationCellKey>(hi - lo + 1);
            for (int i = lo; i <= hi; i++) {
                var t = StationBlockAxis.AxisAddress(angle, i, 0, z);
                list.Add(new StationCellKey(t.X, t.Y, t.Z));
            }
            return list;
        }

        static List<StationCellRecord> AtZ(StationReadResult read, int z) =>
            read.Document.Cells.Where(c => c.IsSolid && c.Z == z).ToList();

        static double Area(IEnumerable<StationCellRecord> cells) =>
            StationCellPlans.TotalPlanArea(cells.ToList());

        static double Area(IEnumerable<StationCellPlanDraft> drafts) =>
            StationCellPlans.TotalPlanArea(drafts.ToList());

        static void Near(double a, double b, double tol = 1e-6, string label = "") =>
            Assert.Less(Math.Abs(a - b), tol, $"{label}: {a} differs from {b}");

        static StationGameHost CreateHost(out GameObject hostObject) {
            StationCellTool.Reset();
            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();
            hostObject = new GameObject(StationGameHost.ObjectName);
            var host = hostObject.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake", BindingFlags.Instance | BindingFlags.NonPublic);
            awake.Invoke(host, null);
            return host;
        }

        static void DestroyHost(GameObject hostObject) {
            StationEditHost.ResetForTests();
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            StationCellTool.Reset();
            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();
            StationGridRenderer.SetBuildAxis(0);
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        [Test]
        public void EveryGridPivotsAtTileCornerWithMatchingCursorPropAndInversePick() {
            var samples = new (int U, int V)[] { (0, 0), (-1, 0), (0, -1), (-5, -7), (14, 9) };
            for (int angle = 0; angle < 90; angle++) {
                var originDraft = StationCellPlanDraft.Oriented(0, 0, 1, angle);
                var originPolys = StationCellPlans.CellWorldPolygons(originDraft);
                Assert.AreEqual(1, originPolys.Length);
                Near(originPolys[0][0].X, 0, 1e-12, $"angle={angle} corner0.x");
                Near(originPolys[0][0].Y, 0, 1e-12, $"angle={angle} corner0.y");

                double a = angle * StationBlockAxis.DegToRad;
                for (int si = 0; si < samples.Length; si++) {
                    int u = samples[si].U, v = samples[si].V;
                    var tile = StationBlockAxis.AxisAddress(angle, u, v, 1);
                    StationBlockAxis.OrientedCellCenter(tile.X, tile.Y, angle, out double cx, out double cy);
                    StationBlockAxis.OrientedModuleAnchor(tile.X, tile.Y, angle, out _, out double ox, out double oy, out _);
                    Near(cx, tile.X + 0.5 + ox, 1e-6, $"angle={angle} cx");
                    Near(cy, tile.Y + 0.5 + oy, 1e-6, $"angle={angle} cy");

                    var cellDraft = StationCellPlanDraft.Oriented(tile.X, tile.Y, tile.Z, angle);
                    var corner = StationCellPlans.CellWorldPolygons(cellDraft)[0][0];
                    Near(corner.X, u * Math.Cos(a) - v * Math.Sin(a), 1e-6, $"angle={angle} world corner.x");
                    Near(corner.Y, u * Math.Sin(a) + v * Math.Cos(a), 1e-6, $"angle={angle} world corner.y");

                    Assert.AreEqual(tile, StationBlockAxis.AxisTile(angle, cx, cy, 1), $"angle={angle} center pick");
                    Assert.AreEqual(tile, StationBlockAxis.AxisTile(angle, corner.X, corner.Y, 1), $"angle={angle} corner pick");
                }
            }
        }

        [Test]
        public void ManualWallMitresTwoFreeEndsAroundActualCentrelineIntersectionOnEveryCourse() {
            var angles = new[] { 15, 30, 45, 60, 75, 89 };
            var oldEnds = new[] { 0, -1 };
            var starts = new[] { 0, 1 };

            foreach (int angle in angles) {
                foreach (int oldEnd in oldEnds) {
                    foreach (int start in starts) {
                        var blank = Blank();
                        var res1 = StationManualWall.Plan(blank.Index, StationCellEditWorld.Build(blank.Index), Run(0, -9, oldEnd), 0);
                        var first = Apply(blank, res1.Patch);
                        string beforeJson = first.Document.NormalizedJson;

                        var res2 = StationManualWall.Plan(first.Index, StationCellEditWorld.Build(first.Index), Run(angle, start, 10), angle);
                        var next = Apply(first, res2.Patch);
                        Assert.AreEqual(beforeJson, first.Document.NormalizedJson, "first document stays immutable");

                        double inset = 0.5 * Math.Tan(angle * Math.PI / 360.0);
                        for (int z = 1; z <= 4; z++) {
                            var row = AtZ(next, z);
                            Near(Area(row), 20.0 - 2.0 * inset, 1e-6, $"a={angle} oldEnd={oldEnd} start={start} z={z} total");
                            var left = row.Where(c => c.Axis == 0).ToList();
                            var right = row.Where(c => c.Axis != 0).ToList();
                            var leftPolys = left.SelectMany(StationCellPlans.CellWorldPolygons).ToArray();
                            var rightPolys = right.SelectMany(StationCellPlans.CellWorldPolygons).ToArray();
                            Assert.IsTrue(StationBlockPlans.PolygonsTouchEdge(leftPolys, rightPolys),
                                $"a={angle} oldEnd={oldEnd} start={start} z={z} arms must touch along mitre edge");
                            Near(Area(left), 9.0 - inset, 1e-6, $"a={angle} z={z} left");
                            Near(Area(right), 11.0 - inset, 1e-6, $"a={angle} z={z} right");
                        }

                        var loaded = Reload(next);
                        Near(Area(AtZ(loaded, 1)), 20.0 - Math.Tan(angle * Math.PI / 360.0), 1e-6, $"a={angle} reload");
                    }
                }
            }
        }

        [Test]
        public void ManualWallStopsFlushAgainstThroughWallInEitherDragDirection() {
            var blank = Blank();
            var res1 = StationManualWall.Plan(blank.Index, StationCellEditWorld.Build(blank.Index), Run(0, -12, 12), 0);
            var first = Apply(blank, res1.Patch);
            var firstKeys = new HashSet<StationCellKey>(first.Document.Cells.Select(c => c.Key));

            foreach (int angle in new[] { 15, 30, 45, 60, 75, 89 }) {
                foreach (bool reverse in new[] { false, true }) {
                    var line = Run(angle, -12, 0);
                    if (reverse) line.Reverse();
                    var res2 = StationManualWall.Plan(first.Index, StationCellEditWorld.Build(first.Index), line, angle);
                    var next = Apply(first, res2.Patch);

                    var branch = AtZ(next, 1).Where(c => c.Axis != 0).ToList();
                    double a = angle * StationBlockAxis.DegToRad;
                    Near(Area(branch), 12.0 - 0.5 / Math.Tan(a), 1e-6, $"a={angle} rev={reverse} branch area");

                    foreach (var cell in branch) {
                        foreach (var poly in StationCellPlans.CellWorldPolygons(cell)) {
                            for (int i = 0; i < poly.Length; i++) {
                                Assert.Less(poly[i].Y, 1e-6, $"a={angle} rev={reverse} branch vertex protruded past y=0");
                            }
                        }
                    }

                    foreach (var origKey in firstKeys) {
                        var kept = next.Index.GetCell(origKey);
                        Assert.IsNotNull(kept, $"through wall cell {origKey} must remain intact");
                        Assert.AreEqual(0, kept.Axis);
                    }
                }
            }
        }

        [Test]
        public void ColumnRectangularErasureAndEquipmentSweepOnlyRemovePressedGrid() {
            var p = new StationCellKey(0, 0, 2);
            var q = new StationCellKey(1, 0, 2);
            var cells = new JArray {
                new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 1, ["fill"] = "solid" },
                new JObject {
                    ["x"] = 0, ["y"] = 0, ["z"] = 2, ["fill"] = "solid", ["axis"] = 35,
                    ["plan"] = new JArray(StationBlockAxis.OrientedCellPlan(0, 0, 2, 35)),
                },
                new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 3, ["fill"] = "solid" },
                new JObject { ["x"] = 1, ["y"] = 0, ["z"] = 2, ["fill"] = "solid" },
            };
            var modules = new JArray {
                new JObject {
                    ["id"] = "b", ["type"] = "bench", ["x"] = 0, ["y"] = 0, ["z"] = 2,
                    ["axis"] = 15, ["rot"] = 0, ["cfg"] = new JObject(),
                },
                new JObject {
                    ["id"] = "b35", ["type"] = "bench", ["x"] = 2, ["y"] = 0, ["z"] = 2,
                    ["axis"] = 35, ["rot"] = 0, ["cfg"] = new JObject(),
                },
                new JObject {
                    ["id"] = "b15rot", ["type"] = "bench", ["x"] = 3, ["y"] = 0, ["z"] = 2,
                    ["axis"] = 15, ["rot"] = 2, ["cfg"] = new JObject(),
                },
            };
            var read = Blank(cells, modules);
            var world = StationCellEditWorld.Build(read.Index);

            var col35 = StationCellPlanner.StoreyColumnsAt(world, new[] { p, q });
            CollectionAssert.AreEqual(new[] { p }, col35, "pressed 35° tile only collects 35° storey column");

            var col0 = StationCellPlanner.StoreyColumnsAt(world, new[] { new StationCellKey(0, 0, 1) });
            CollectionAssert.AreEqual(new[] { new StationCellKey(0, 0, 1), new StationCellKey(0, 0, 3) }, col0,
                "pressed 0° tile skips the 35° cell in the middle of the column");

            Assert.AreEqual(35, StationEditFrame.RemovalAxis(read.Index, p));
            Assert.AreEqual(0, StationEditFrame.RemovalAxis(read.Index, q));

            var removePatch = StationCellPlanner.PlanRemoveCells(world, new[] { p });
            Assert.AreEqual(0, removePatch.RemoveModuleIds.Count,
                "removing a 35° floor tile does not take a bench on the 15° grid");

            var mb = read.Index.GetModule("b");
            var mb35 = read.Index.GetModule("b35");
            var mb15rot = read.Index.GetModule("b15rot");
            Assert.IsFalse(StationEditFrame.SameSweepFamily(mb, mb35), "different axis excluded from sweep");
            Assert.IsTrue(StationEditFrame.SameSweepFamily(mb, mb15rot), "same axis & type included regardless of quarter-turn");
        }

        [Test]
        public void ManualWallPreviewsAndCommitsSameFittedCornerAndResolvesDeletionFromPressedWall() {
            var blank = Blank();
            var res1 = StationManualWall.Plan(blank.Index, StationCellEditWorld.Build(blank.Index), Run(0, -9, 0), 0);
            var station = Apply(blank, res1.Patch);

            var stroke30 = Run(30, 0, 9);
            stroke30.Reverse();
            var plan = StationManualWall.Plan(station.Index, StationCellEditWorld.Build(station.Index), stroke30, 30);
            Assert.Greater(plan.Hidden.Count, 0, "preview hides trimmed existing corner tips");
            Assert.Greater(plan.Tiles.Count, 0, "preview emits fitted tiles");

            var joined = Apply(station, plan.Patch);
            int expectedCount = station.Document.Cells.Count(c => c.IsSolid && !plan.Hidden.Contains(c.Key)) + plan.Tiles.Count;
            Assert.AreEqual(expectedCount, joined.Document.Cells.Count(c => c.IsSolid),
                "preview hidden+tiles matches exact committed cell count");
            Near(Area(joined.Document.Cells), Area(station.Document.Cells.Where(c => !plan.Hidden.Contains(c.Key))) + Area(plan.Tiles),
                1e-6, "preview area equals committed area");

            // Resolve deletion from the 30° branch even if buildAxis is reset to 0°.
            var eraseAnchor = Run(30, 9, 9)[0];
            var eraseEnd = Run(30, 0, 0)[0];
            Assert.AreEqual(30, StationEditFrame.RemovalAxis(joined.Index, eraseAnchor));
            var frame = StationEditFrame.Create(joined.Index, eraseAnchor, eraseEnd);
            var bases = frame.Rectangle(1, true);
            var cols = StationCellPlanner.StoreyColumnsAt(StationCellEditWorld.Build(joined.Index), bases);
            var expected30Keys = new HashSet<StationCellKey>(joined.Document.Cells.Where(c => c.Axis != 0).Select(c => c.Key));
            CollectionAssert.AreEquivalent(expected30Keys, cols, "erase columns match only the 30° wall");

            var afterErase = Apply(joined, StationCellPlanner.PlanRemoveCells(StationCellEditWorld.Build(joined.Index), cols));
            Assert.AreEqual(joined.Document.Cells.Count(c => c.Axis == 0), afterErase.Document.Cells.Count(c => c.IsSolid));
            Assert.IsTrue(afterErase.Document.Cells.All(c => c.Axis == 0), "0° wall remains untouched");
        }

        [Test]
        public void SingleColumnManualWallExtensionJoinsFreeEndAndKeepsUnmodifiedCoursesReusable() {
            var blank = Blank();
            var first = Apply(blank, StationManualWall.Plan(blank.Index, StationCellEditWorld.Build(blank.Index), Run(0, -9, -1), 0).Patch);
            var branch = Apply(first, StationManualWall.Plan(first.Index, StationCellEditWorld.Build(first.Index), Run(45, 2, 10), 45).Patch);
            var joined = Apply(branch, StationManualWall.Plan(branch.Index, StationCellEditWorld.Build(branch.Index), Run(45, 1, 1), 45).Patch);
            Near(Area(AtZ(joined, 1)), 20.0 - Math.Tan(Math.PI / 8.0), 1e-6, "single-column fill mitres corner");
            foreach (var c in branch.Document.Cells.Where(c => c.X != -1 || c.Axis != 0)) {
                var kept = joined.Index.GetCell(c.Key);
                Assert.IsNotNull(kept, $"unmodified cell {c.Key} preserved");
            }
        }

        [Test]
        public void RightClickOnSplitWallSelectsConnectedSideOnlyThroughStorey() {
            var islands = new[] {
                new[] { 0.0, 0.0, 0.25, 0.0, 0.25, 1.0, 0.0, 1.0 },
                new[] { 0.25, 0.0, 0.5, 0.0, 0.5, 1.0, 0.25, 1.0 },
                new[] { 0.75, 0.0, 1.0, 0.0, 1.0, 1.0, 0.75, 1.0 },
            };
            var cells = new JArray();
            for (int z = 1; z <= 4; z++) {
                var patchesArr = new JArray();
                foreach (var isl in islands) patchesArr.Add(new JArray(isl));
                cells.Add(new JObject {
                    ["x"] = 0, ["y"] = 0, ["z"] = z, ["fill"] = "solid",
                    ["tags"] = new JArray("wall"),
                    ["plan"] = new JArray(0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0),
                    ["patches"] = patchesArr,
                });
            }
            var station = Blank(cells);
            Near(Area(station.Document.Cells), 3.0, 1e-6, "initial 4 courses * 0.75 = 3");

            var world = StationCellEditWorld.Build(station.Index);
            var anchor = new StationCellKey(0, 0, 2);
            var tiles = StationCellPlanner.StoreyColumnsAt(world, new[] { anchor });
            var sel = StationEraseSelection.Analyze(station.Index, tiles, anchor, new PlanPoint(0.1, 0.5));
            Assert.IsTrue(sel.IsPartial, "disjoint islands trigger partial erase");
            Assert.AreEqual(4, sel.Picked.Count, "selected side spans all 4 wall courses");
            Near(Area(sel.Picked), 2.0, 1e-6, "connected 0..0.5 side has area 0.5 * 4 = 2");
            Assert.AreEqual(0, sel.RemainingFullRemoves.Count);

            var patch = new StationCellPatch();
            sel.AppendPartialWrites(patch);
            var kept = Apply(station, patch);
            Assert.AreEqual(4, kept.Document.Cells.Count);
            foreach (var c in kept.Document.Cells) {
                Assert.IsNotNull(c.Patches);
                Assert.AreEqual(1, c.Patches.Length, "only the 0.75..1 island remains");
                Near(c.Patches[0][0], 0.75, 1e-6);
            }
            Near(Area(kept.Document.Cells), 1.0, 1e-6, "remaining 0.75..1 island area = 1");
        }

        [Test]
        public void SavedCentrePivotTileKeepsExactVerticesAndOffsetAfterReload() {
            double r = Math.Sqrt(0.5);
            double[] plan = { 0.5, 0.5 - r, 0.5 + r, 0.5, 0.5, 0.5 + r, 0.5 - r, 0.5 };
            var cells = new JArray {
                new JObject {
                    ["x"] = 0, ["y"] = 0, ["z"] = 1, ["fill"] = "solid",
                    ["axis"] = 45,
                    ["plan"] = new JArray(plan),
                },
            };
            var loaded = Reload(Blank(cells));
            Assert.AreEqual(1, loaded.Document.Cells.Count);
            var loadedPlan = loaded.Document.Cells[0].Plan;
            Assert.IsNotNull(loadedPlan);
            Assert.AreEqual(8, loadedPlan.Length);
            for (int i = 0; i < 8; i++) Near(loadedPlan[i], plan[i], 1e-9, "centre-pivot plan[" + i + "]");
        }

        [Test]
        public void DirectionSwitchingFileLoadAndHostSaveRetainAxesWithoutGeneratingUndoFrames() {
            Assert.AreEqual(0, StationBuildDirections.Directions(Array.Empty<StationCellRecord>(), Array.Empty<StationModuleRecord>()).Length);

            var blank = Blank();
            var station = Apply(blank, StationManualWall.Plan(blank.Index, StationCellEditWorld.Build(blank.Index), Run(30, 1, 5), 30).Patch);
            var mod45 = Blank(modules: new JArray {
                new JObject {
                    ["id"] = "m1", ["type"] = "bench", ["x"] = 0, ["y"] = 0, ["z"] = 1,
                    ["rot"] = 1.5, ["cfg"] = new JObject(),
                },
            }).Document.Modules;
            CollectionAssert.AreEqual(new[] { 30, 45 },
                StationBuildDirections.Directions(station.Document.Cells, mod45));

            // Add 60° and 0° tiles
            var addPatch = new StationCellPatch();
            addPatch.Add(StationCellWrite.SetOriented(new StationCellKey(-10, 0, 1), 60,
                StationBlockAxis.OrientedCellPlan(-10, 0, 1, 60)));
            addPatch.Add(StationCellWrite.Set(new StationCellKey(-20, 0, 1), false));
            station = Apply(station, addPatch);
            var dirs = StationBuildDirections.Directions(station.Document);
            CollectionAssert.AreEqual(new[] { 0, 30, 60 }, dirs);

            // NextDirection forward & reverse cycling
            int cur = 30;
            foreach (int expected in new[] { 60, 0, 30 }) {
                cur = StationBuildDirections.NextDirection(dirs, cur, false);
                Assert.AreEqual(expected, cur);
            }
            cur = StationBuildDirections.NextDirection(dirs, cur, true);
            Assert.AreEqual(0, cur);

            // Host open/restore/save & zero undo frames on SetBuildAxis
            var host = CreateHost(out var hostGo);
            try {
                using var sw = new StringWriter();
                Assert.IsTrue(StationDocumentReader.TryWriteSavedEnvelope(station.Document, DateTimeOffset.UnixEpoch, -5, 30, sw.Write));
                var open = host.OpenDocument(sw.ToString(), "file");
                Assert.IsTrue(open.Accepted, open.ToString());
                Assert.AreEqual(30, host.BuildAxis, "OpenDocument restores saved buildAxis");
                Assert.AreEqual(30, StationGridRenderer.CurrentAxis, "GridRenderer syncs restored buildAxis");
                int rev = host.CurrentRevision;

                host.SetBuildAxis(17);
                Assert.AreEqual(17, host.BuildAxis);
                Assert.AreEqual(17, StationGridRenderer.CurrentAxis);
                Assert.AreEqual(rev, host.CurrentRevision, "SetBuildAxis must not bump document revision");
                Assert.IsFalse(host.HasUnsavedChanges, "SetBuildAxis must not dirty document or generate undo frames");

                // Saving an axis not present in the station omits buildAxis
                var savedUnlisted = JObject.Parse(host.SaveDocument());
                Assert.IsNull(savedUnlisted["buildAxis"], "unlisted buildAxis 17 is omitted on save");

                // Saving an axis present in the station persists buildAxis
                host.SetBuildAxis(30);
                var savedListed = JObject.Parse(host.SaveDocument());
                Assert.AreEqual(30, savedListed["buildAxis"]?.Value<int>(), "native buildAxis 30 persists on save");

                // ValidSavedDirection drops axis after its only tile is removed
                var without60 = Apply(station, StationCellPlanner.PlanRemoveCells(
                    StationCellEditWorld.Build(station.Index), new[] { new StationCellKey(-10, 0, 1) }));
                Assert.IsNull(StationBuildDirections.ValidSavedDirection(60, without60.Document.Cells, without60.Document.Modules));
                CollectionAssert.AreEqual(new[] { 0, 30 }, StationBuildDirections.Directions(without60.Document));

                // Opening a blank station resets buildAxis to 0
                Assert.IsTrue(host.OpenDocument(BlankJson(), "file").Accepted);
                Assert.AreEqual(0, host.BuildAxis);
            } finally {
                DestroyHost(hostGo);
            }
        }
    }
}

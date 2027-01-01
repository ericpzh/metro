using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Direct C# EditMode port of <c>game/test/quick-build.test.mjs</c>:
    /// Quick Build platform layouts &amp; quarter-turns, track-only grade/bridge/tunnel shells,
    /// angled &amp; curved decks (`planUv`), flush angled platform decks, turnout S-curves &amp;
    /// `RailRunGeometry` turnout meshes, sockets &amp; portal caps, crossover switching
    /// (`edit.rail.switch` / `PlanCrossoverSwitch`), curved train bogie-chord articulation,
    /// oriented selection outlines &amp; swept turnout wireframes, and metre-aligned `FinishAxes` UVs.
    /// </summary>
    public sealed class StationQuickBuildTests {
        static JObject DefaultLineJson(string id = "1", string dir = "up", string power = "third-rail",
            string stock = "B", int cars = 6) => new JObject {
                ["id"] = id,
                ["name"] = id + "号线",
                ["nameEn"] = "Line " + id,
                ["colour"] = "#2266cc",
                ["stock"] = stock,
                ["cars"] = cars,
                ["power"] = power,
                ["psd"] = "full",
                ["direction"] = dir,
                ["headway"] = 180,
            };

        static StationReadResult Empty(JArray lines = null, JArray cells = null, JArray modules = null) {
            var json = new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "Test",
                ["nameEn"] = "Test",
                ["city"] = "guangzhou",
                ["seed"] = 1,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells ?? new JArray(),
                    ["modules"] = modules ?? new JArray(),
                    ["lines"] = lines ?? new JArray { DefaultLineJson() },
                },
            }.ToString(Formatting.None);
            return StationDocumentReader.Read(json, StationSource.None);
        }

        static StationQuickDraft Draft(string kind, Action<StationQuickPrefab> configure = null, int x = 23, int y = -17) {
            var spec = StationQuickBuild.Room(kind);
            configure?.Invoke(spec);
            return new StationQuickDraft { X = x, Y = y, Spec = spec };
        }

        static StationReadResult Apply(StationReadResult current, StationCellPatch patch) {
            if (patch == null || (!patch.HasWork && patch.RemoveModuleIds.Count == 0)) return current;
            var json = StationCellEdits.Apply(current.Document.NormalizedJson, patch, out var code);
            Assert.IsNotNull(json, "StationCellEdits.Apply failed: " + code);
            return StationDocumentReader.Read(json, StationSource.None);
        }

        static StationReadResult PlaceQuick(StationReadResult current, StationQuickDraft draft, int top, string lineId) {
            var placement = StationQuickTemplate.QuickPlacement(current.Index, draft, top, lineId);
            if (placement.Blocked) return current;
            return Apply(current, placement.ToPatch());
        }

        static StationReadResult Reload(StationReadResult current, int activeLevel = -10) {
            using var sw = new StringWriter();
            Assert.IsTrue(StationDocumentReader.TryWriteSavedEnvelope(
                current.Document, DateTimeOffset.UnixEpoch, activeLevel, null, sw.Write));
            return StationDocumentReader.Read(sw.ToString(), StationSource.None);
        }

        static StationCellMeshInput MeshInputFor(IEnumerable<StationCellRecord> cells) {
            var input = new StationCellMeshInput {
                VirtualGround = false,
                BuildGround = false,
                BuildCeilings = true,
                BuildPlates = true,
                LevelBase = 0,
                StoreyHeight = 5,
            };
            foreach (var c in cells) {
                if (c == null || !c.IsSolid) continue;
                input.Cells.Add(new StationMeshCell {
                    X = c.X, Y = c.Y, Z = c.Z,
                    Solid = true,
                    Shape = StationCellRules.ShapeOf(c.Tags),
                    Finish = StationFinishSet.FromRecord(c),
                    Axis = c.Axis,
                    Plan = c.Plan,
                    PlanUv = c.PlanUv,
                    Patches = c.Patches,
                });
            }
            return input;
        }

        [Test]
        public void QuickBuildPlatformsAtEveryQuarterTurnAndLayouts() {
            var expectedTracks = new[] { 2, 2, 2, 4, 4, 2 };
            var expectedDoors = new[] { 2, 2, 4, 4, 4, 3 };
            for (int i = 0; i < StationQuickBuild.Layouts.Length; i++) {
                string layout = StationQuickBuild.Layouts[i];
                foreach (int angle in new[] { 0, 90, 180, 270 }) {
                    var source = Empty();
                    var state = PlaceQuick(source, Draft("platform", p => {
                        p.Layout = layout;
                        p.Angle = angle;
                        p.Finish = "sand";
                    }), -10, "");

                    Assert.AreEqual(1, state.Document.Lines.Count);
                    var tracks = state.Document.Modules.Where(m => m.Type == "track").ToList();
                    Assert.AreEqual(expectedTracks[i], tracks.Count, $"{layout} @{angle}° tracks");

                    var floorKeys = new HashSet<StationCellKey>(state.Document.Cells.Select(c => c.Key));
                    Assert.AreEqual(state.Document.Cells.Count, floorKeys.Count, "no duplicate cell coords");

                    foreach (var tr in tracks) {
                        Assert.AreEqual(angle / 90.0, tr.EffectiveRotation, 1e-6);
                        Assert.AreEqual("1", tr.Config.Text("line"));
                        var bed = new List<AxisGridTile>();
                        StationBlockAxis.TrackCells(tr.X, tr.Y, tr.Z, tr.Width, tr.Depth, tr.EffectiveRotation,
                            tr.RailOffsetX, tr.RailOffsetY, tr.Diversion, bed);
                        foreach (var pt in bed) {
                            Assert.IsFalse(floorKeys.Contains(new StationCellKey(pt.X, pt.Y, pt.Z)),
                                $"{layout} @{angle}° track bed clear");
                        }
                    }

                    var doors = state.Document.Modules.Where(m => m.Type == "platform-edge").ToList();
                    Assert.AreEqual(expectedDoors[i], doors.Count, $"{layout} @{angle}° doors");
                    foreach (var d in doors) Assert.IsTrue(tracks.Any(t => t.Id == d.Config.Text("from")));

                    Assert.IsTrue(state.Document.Modules.Any(m => m.Type == "bench"));
                    Assert.IsTrue(state.Document.Modules.Any(m => m.Type == "linemap"));
                    Assert.IsTrue(state.Document.Cells.Where(c => !string.IsNullOrEmpty(c.Zone))
                        .All(c => c.FinishOf(StationFinishFace.Top) == "floor.sandstone"));
                    Assert.IsTrue(state.Document.Modules.Where(m => m.Type == "pillar")
                        .All(m => m.Config.Text("size") == "thick"));

                    var reloaded = Reload(state, -10);
                    Assert.AreEqual(state.Document.Modules.Count, reloaded.Document.Modules.Count);
                    Assert.AreEqual(state.Document.Cells.Count, reloaded.Document.Cells.Count);
                }
            }
        }

        [Test]
        public void QuickBuildBindsExistingStockRefusesCollisionsAndTrackOnlySwitchesAtGrade() {
            var source = Empty(new JArray {
                DefaultLineJson("1", "up", "third-rail", "B", 6),
                DefaultLineJson("2", "down", "catenary", "D", 8),
            });
            var q = Draft("platform", p => p.Furnished = false);
            var st = PlaceQuick(source, q, 0, "2");
            var tr = st.Document.Modules.First(m => m.Type == "track");
            Assert.AreEqual("2", tr.Config.Text("line"));
            Assert.AreEqual("catenary", tr.Config.Text("power"));
            StationRailRules.PieceForLine(source.Document.Lines[1], out int lineW, out int lineD);
            Assert.AreEqual(lineW, tr.Width);
            Assert.AreEqual(lineD, tr.Depth);

            // Refuses collision at same site and out-of-bounds
            Assert.AreSame(st, PlaceQuick(st, q, 0, "2"), "duplicate platform refused");
            Assert.AreSame(st, PlaceQuick(st, Draft("hall"), 0, "2"), "overlapping hall refused");
            Assert.AreSame(st, PlaceQuick(st, Draft("platform", p => p.Furnished = false, x: 4100), 0, "2"), "out-of-bounds refused");

            // Track-only builds at z = -10, 0, +6 across parallel / cross / mergeTop
            foreach (int z in new[] { -10, 0, 6 }) {
                foreach (var end in new[] { "parallel", "cross", "mergeTop" }) {
                    var res = PlaceQuick(Empty(), Draft("platform", p => {
                        p.Angle = 33;
                        p.Source = "tunnel";
                        p.End = end;
                        p.Width = 6;
                        p.Run = 56;
                    }), z, "1");
                    var tracks = res.Document.Modules.Where(m => m.Type == "track").ToList();
                    Assert.AreEqual(end == "cross" ? 4 : 2, tracks.Count, $"z={z} end={end}");
                    Assert.IsTrue(tracks.All(m => m.Config.Bool("bridge") == (z > 0)));
                    Assert.IsFalse(res.Document.Modules.Any(m => m.Type == "platform-edge"));
                    if (z < 0 && end == "parallel") Assert.IsTrue(tracks.All(m => m.Config.Text("tunnelLining") == "round"));
                    if (z < 0 && end != "parallel") {
                        Assert.IsTrue(res.Document.Cells.Any(c => c.HasTag("tunnel-shell")));
                        var wallsAtZ = new HashSet<StationCellKey>(res.Document.Cells.Where(c => c.Z == z).Select(c => c.Key));
                        foreach (var m in tracks) {
                            var bed = new List<AxisGridTile>();
                            StationBlockAxis.TrackCells(m.X, m.Y, m.Z, m.Width, m.Depth, m.EffectiveRotation,
                                m.RailOffsetX, m.RailOffsetY, m.Diversion, bed);
                            foreach (var pt in bed) Assert.IsFalse(wallsAtZ.Contains(new StationCellKey(pt.X, pt.Y, pt.Z)));
                        }
                    }
                    if (z > 0) Assert.IsTrue(res.Document.Modules.Any(m => !string.IsNullOrEmpty(m.Config.Text("bridgeId"))));

                    var reloaded = Reload(res, z);
                    Assert.AreEqual(res.Document.Modules.Count, reloaded.Document.Modules.Count);
                    Assert.AreEqual(res.Document.Cells.Count, reloaded.Document.Cells.Count);
                }
            }
        }

        [Test]
        public void QuickBuildAngledAndBentLinksProduceContiguousFloorsAndTaperedTiles() {
            Assert.AreEqual(283, StationQuickBuild.Heading(-77));
            Assert.AreEqual(32, StationQuickBuild.Heading(32));

            var noLines = Empty(new JArray());
            foreach (int angle in new[] { 0, 30, 60, 90, 180, 270 }) {
                foreach (int bend in new[] { -45, 0, 45 }) {
                    var state = PlaceQuick(noLines, Draft("passage", p => {
                        p.Angle = angle;
                        p.Bend = bend;
                        p.Width = 4;
                        p.Length = 22;
                    }), -8, "");
                    Assert.AreEqual(0, state.Document.Modules.Count);
                    var remaining = new HashSet<(int X, int Y)>(state.Document.Cells.Select(c => (c.X, c.Y)));
                    Assert.Greater(remaining.Count, 20);
                    var q = new Queue<(int X, int Y)>();
                    var first = remaining.First();
                    remaining.Remove(first);
                    q.Enqueue(first);
                    while (q.Count > 0) {
                        var (cx, cy) = q.Dequeue();
                        foreach (var nb in new[] { (cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1) }) {
                            if (remaining.Remove(nb)) q.Enqueue(nb);
                        }
                    }
                    Assert.AreEqual(0, remaining.Count, $"angle={angle} bend={bend} floor must be 4-connected");
                }
            }

            // Curved passage retains local tangents & tapers toward the inside of the bend
            var curved = Reload(PlaceQuick(Empty(), Draft("passage", p => {
                p.Angle = 30;
                p.Bend = 50;
                p.Width = 6;
                p.Length = 32;
            }), -10, ""), -10);
            var distinctAngles = new HashSet<int>(curved.Document.Cells.Select(c => c.Axis));
            Assert.Greater(distinctAngles.Count, 20, "curved passage stores distinct per-tile tangents");
            foreach (var c in curved.Document.Cells) {
                var p = c.Plan;
                Assert.IsNotNull(p);
                double outerEdge = Math.Sqrt((p[2] - p[0]) * (p[2] - p[0]) + (p[3] - p[1]) * (p[3] - p[1]));
                double innerEdge = Math.Sqrt((p[4] - p[6]) * (p[4] - p[6]) + (p[5] - p[7]) * (p[5] - p[7]));
                Assert.Greater(outerEdge, innerEdge, "curved tile tapers toward inside of bend");
            }
        }

        [Test]
        public void QuickBuildAngledRailsPreserveFlushDecksExtensionsTurnoutsAndSockets() {
            // 1. Angled platforms have flush ends and exact contiguous deck area
            foreach (int angle in new[] { 1, 30, 45, 60, 89, 135, 238, 315 }) {
                var placed = StationQuickTemplate.QuickPlacement(Empty().Index,
                    Draft("platform", p => { p.Angle = angle; p.Furnished = false; }), -10, "");
                Assert.IsFalse(placed.Blocked);
                var tr = placed.Modules.First(m => m.Type == "track");
                double area = 0;
                foreach (var c in placed.Cells.Where(c => !string.IsNullOrEmpty(c.Zone))) {
                    var p = c.Plan;
                    Assert.IsNotNull(p);
                    Assert.AreEqual(angle % 90, c.Axis);
                    var corners = new (double X, double Y)[4];
                    for (int ci = 0; ci < 4; ci++) {
                        StationBlockAxis.RailLocal(tr.X, tr.Y, tr.EffectiveRotation, tr.RailOffsetX, tr.RailOffsetY,
                            c.Key.X + p[ci * 2] - 0.5, c.Key.Y + p[ci * 2 + 1] - 0.5, out double lx, out double ly);
                        Assert.GreaterOrEqual(lx, -0.500001);
                        Assert.LessOrEqual(lx, tr.Width - 0.499999);
                        Assert.GreaterOrEqual(ly, tr.Depth - 0.500001);
                        Assert.LessOrEqual(ly, tr.Depth + placed.Spec.Width - 0.499999);
                        corners[ci] = (lx, ly);
                    }
                    area += (corners[1].X - corners[0].X) * (corners[3].Y - corners[0].Y);
                }
                Assert.Less(Math.Abs(area - placed.Spec.Length * placed.Spec.Width), 1e-5, $"angle={angle} flush deck area");
            }

            // 2. Turnout S-curve geometry, occupancy, and RailRunGeometry turnout mesh
            foreach (int angle in new[] { 0, 30, 90, 211 }) {
                foreach (var start in new[] { "mergeTop", "mergeBottom", "parallel", "none" }) {
                    var state = PlaceQuick(Empty(), Draft("platform", p => {
                        p.Angle = angle;
                        p.Start = start;
                        p.End = "cross";
                        p.Furnished = false;
                    }), -10, "");
                    var tracks = state.Document.Modules.Where(m => m.Type == "track").ToList();
                    var curves = tracks.Where(m => m.Diversion.HasValue).ToList();
                    Assert.AreEqual(start == "none" ? 6 : 8, tracks.Count);
                    Assert.AreEqual(start.StartsWith("merge") ? 3 : 2, curves.Count);

                    foreach (var m in curves) {
                        var div = m.Diversion;
                        double near = div.End == 1 ? -0.5 : m.Width - 0.5;
                        double far = div.End == 1 ? m.Width - 0.5 : -0.5;
                        StationBlockAxis.TurnoutAt(m.Width, div, near, out double nearShift, out double nearSlope);
                        StationBlockAxis.TurnoutAt(m.Width, div, far, out double farShift, out double farSlope);
                        Assert.Less(Math.Abs(nearShift), 1e-9);
                        Assert.Less(Math.Abs(farShift - div.Across), 1e-9);
                        Assert.Less(Math.Abs(nearSlope) + Math.Abs(farSlope), 1e-9);

                        var bed = new List<AxisGridTile>();
                        StationBlockAxis.TrackCells(m.X, m.Y, m.Z, m.Width, m.Depth, m.EffectiveRotation,
                            m.RailOffsetX, m.RailOffsetY, div, bed);
                        Assert.GreaterOrEqual(bed.Count, m.Width * 2);
                        Assert.IsTrue(bed.All(pt => StationBlockAxis.TrackCellAt(
                            m.X, m.Y, m.Z, m.Width, m.Depth, m.EffectiveRotation,
                            m.RailOffsetX, m.RailOffsetY, div, pt.X, pt.Y, pt.Z)));
                    }

                    // Build RailRunGeometry turnout mesh for one curved branch
                    var sampleCurve = curves[0];
                    var geom = RailRunGeometry.Build(sampleCurve.Width, sampleCurve.Depth, StationRailGeometry.DefaultScale,
                        1, false, null, null, false, sampleCurve.JunctionSide, sampleCurve.Diversion);
                    Assert.Greater(geom.Bed.VertexCount, sampleCurve.Width * 2, "turnout bed mesh emitted");
                    Assert.Greater(geom.Steel.VertexCount, 100, "turnout rails, check/wing rails, and frog plate emitted");
                    Assert.Greater(geom.SleeperCount, sampleCurve.Width, "turnout sleepers emitted");

                    var reloaded = Reload(state, -10);
                    Assert.AreEqual(curves.Count, reloaded.Document.Modules.Count(m => m.Diversion.HasValue));
                }
            }

            // 3. Socket snapping on saved platforms removes portal caps cleanly
            var source = Reload(PlaceQuick(Empty(), Draft("platform", p => { p.Angle = 237; p.Layout = "island"; }), -5, "1"), -5);
            var sockets = StationQuickSnap.TrackSockets(source.Index, -5, "1");
            Assert.AreEqual(2, sockets.Count);
            foreach (var socket in sockets) {
                var q = Draft("platform", p => { p.Source = "tunnel"; p.Angle = 5; p.Width = 2; p.End = "cross"; });
                q.Snap = socket.Id;
                var p = StationQuickTemplate.QuickPlacement(source.Index, q, -5, "1");
                Assert.IsFalse(p.Blocked, "socket snap must not be blocked");
                Assert.AreEqual(237, p.Spec.Angle);
                Assert.AreEqual(socket.Spread - socket.TrackA.Depth, p.Spec.Width);
                Assert.AreEqual(socket.Id, StationQuickSnap.NearestSocket(source.Index, -5, "1", q.Spec, socket.X, socket.Y)?.Id);
                Assert.Greater(socket.Caps.Count, 0, "socket identifies portal caps");
                var extended = Apply(source, p.ToPatch());
                foreach (var cap in socket.Caps) Assert.IsNull(extended.Index.GetCell(cap), "portal cap removed on snap commit");
                Assert.IsFalse(StationQuickSnap.TrackSockets(extended.Index, -5, "1").Any(s => s.Id == socket.Id));
            }
        }

        [Test]
        public void CrossoverSwitchUpdatesBothBranchesTrainPathAndCarArticulationAfterSave() {
            var baseSt = PlaceQuick(Empty(), Draft("platform", p => p.Angle = 355), -48, "1");
            var rail = baseSt.Document.Modules.First(m => m.Type == "track");
            var sockets = StationQuickSnap.TrackSockets(baseSt.Index, -48, "1");
            Assert.AreEqual(2, sockets.Count);

            foreach (var socket in sockets) {
                var q = Draft("platform", p => { p.Source = "tunnel"; p.Angle = 355; p.End = "cross"; });
                q.Snap = socket.Id;
                var joined = PlaceQuick(baseSt, q, -48, "1");
                var branch = joined.Document.Modules.FirstOrDefault(m => m.Diversion.HasValue);
                Assert.IsNotNull(branch);

                var specsBefore = StationHostEdits.TrackSpecs(joined.Index);
                var railSpec = specsBefore.First(s => s.Id == rail.Id);
                Assert.IsNull(StationRailSwitch.BuildRailPath(railSpec, specsBefore), "unthrown crossover has null RailPath");

                // Throw crossover via StationHostEdits.PlanCrossoverSwitch (backing edit.rail.switch)
                var swPatch = StationHostEdits.PlanCrossoverSwitch(joined.Index, branch.Id, true, out var code);
                Assert.IsNotNull(swPatch, "PlanCrossoverSwitch failed: " + code);
                var switched = Apply(joined, swPatch);
                Assert.AreEqual(2, switched.Document.Modules.Count(m => m.Diversion.HasValue && m.Diversion.Crossed),
                    "throwing one crossover branch throws both paired branches");

                var saved = Reload(switched, -48);
                var specsAfter = StationHostEdits.TrackSpecs(saved.Index);
                var pair = new[] {
                    specsAfter.First(s => s.Id == socket.TrackA.Id),
                    specsAfter.First(s => s.Id == socket.TrackB.Id),
                };

                for (int i = 0; i < pair.Length; i++) {
                    var path = StationRailSwitch.BuildRailPath(pair[i], specsAfter);
                    Assert.IsNotNull(path, "thrown crossover produces valid RailPath");
                    Assert.AreEqual(1, path.Bends.Count);
                    double distance = socket.End == 1 ? path.Fwd : -path.Back;
                    var far = StationRailSwitch.EvalRailPose(path, distance);
                    Assert.Less(Math.Abs(far.X - socket.End * (rail.Width * 0.5 + q.Spec.Run)), 1e-4);
                    Assert.Less(Math.Abs(far.Y - (1 - 2 * i) * socket.Spread), 1e-6);
                    Assert.Less(Math.Abs(far.Yaw), 1e-6);

                    var bend = path.Bends[0];
                    double midDist = socket.End * (rail.Width + bend.Lengths[bend.Lengths.Length - 1] + (bend.Diversion.HasLead ? bend.Diversion.Lead : 0)) * 0.5;
                    var mid = StationRailSwitch.EvalRailPose(path, midDist);
                    Assert.Less(Math.Abs(mid.Y - far.Y * 0.5), 1e-4);
                    Assert.Greater(Math.Abs(mid.Yaw), 0.1, "midpoint of S-curve has non-zero diverging yaw");

                    // Rigid bogie-chord car articulation along curved turnout
                    var carPose = StationRailSwitch.EvalCarPose(path, midDist, 19.0);
                    Assert.IsTrue(double.IsFinite(carPose.X) && double.IsFinite(carPose.Y) && Math.Abs(carPose.Yaw) > 0.05);
                }

                // Toggling crossover off returns RailPath to null
                var offPatch = StationHostEdits.PlanCrossoverSwitch(saved.Index, branch.Id, false, out var offCode);
                Assert.IsNotNull(offPatch, offCode);
                var unswitched = Apply(saved, offPatch);
                var specsOff = StationHostEdits.TrackSpecs(unswitched.Index);
                Assert.IsNull(StationRailSwitch.BuildRailPath(specsOff.First(s => s.Id == rail.Id), specsOff));
            }
        }

        [Test]
        public void SelectionOutlineUsesRailFrameAndSweptTurnoutWire() {
            var mods = new JArray {
                new JObject {
                    ["id"] = "tr-ang", ["type"] = "track", ["x"] = 22, ["y"] = 7, ["z"] = -48,
                    ["w"] = 48, ["d"] = 3, ["rot"] = 237.0 / 90.0,
                    ["cfg"] = new JObject { ["line"] = "1", ["dir"] = "up", ["power"] = "third-rail" },
                },
                new JObject {
                    ["id"] = "tr-turn", ["type"] = "track", ["x"] = 22, ["y"] = 7, ["z"] = -48,
                    ["w"] = 48, ["d"] = 3, ["rot"] = 237.0 / 90.0,
                    ["diversion"] = new JObject { ["end"] = 1, ["across"] = 17.0 },
                    ["cfg"] = new JObject { ["line"] = "1", ["dir"] = "up", ["power"] = "third-rail" },
                },
                new JObject {
                    ["id"] = "bench-1", ["type"] = "bench", ["x"] = 0, ["y"] = 0, ["z"] = 0,
                    ["w"] = 2, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "steel-2" },
                },
            };
            var read = Empty(modules: mods);
            var go = new GameObject("turnout outline test");
            var preview = go.AddComponent<StationPlacementPreview>();
            try {
                preview.Bind(read.Index);

                // 1. Diverted turnout emits swept wireframe (>100 vertices) with depthTest disabled (ZTest Always)
                preview.Select(read.Index.GetModule("tr-turn"));
                var turnOutline = go.GetComponentsInChildren<MeshFilter>(true)
                    .FirstOrDefault(f => f.sharedMesh != null && f.sharedMesh.GetTopology(0) == MeshTopology.Lines);
                Assert.IsNotNull(turnOutline, "turnout emits swept line outline");
                Assert.Greater(turnOutline.sharedMesh.vertexCount, 100, "swept turnout wire has curved segments");
                var turnMat = turnOutline.GetComponent<MeshRenderer>().sharedMaterial;
                Assert.AreEqual((int)UnityEngine.Rendering.CompareFunction.Always, turnMat.GetInt("_ZTest"),
                    "track selection wireframe ignores depth");

                // 2. Straight angled track emits oriented 12-edge line box with depthTest disabled
                preview.Select(read.Index.GetModule("tr-ang"));
                var angOutline = go.GetComponentsInChildren<MeshFilter>(true)
                    .FirstOrDefault(f => f.sharedMesh != null && f.sharedMesh.GetTopology(0) == MeshTopology.Lines);
                Assert.IsNotNull(angOutline);
                Assert.AreEqual(24, angOutline.sharedMesh.GetIndices(0).Length, "12 edges = 24 line indices");
                Assert.AreEqual((int)UnityEngine.Rendering.CompareFunction.Always,
                    angOutline.GetComponent<MeshRenderer>().sharedMaterial.GetInt("_ZTest"));

                // 3. Regular bench emits standard 12-edge box with normal depth test
                preview.Select(read.Index.GetModule("bench-1"));
                var benchOutline = go.GetComponentsInChildren<MeshFilter>(true)
                    .FirstOrDefault(f => f.sharedMesh != null && f.sharedMesh.GetTopology(0) == MeshTopology.Lines);
                Assert.IsNotNull(benchOutline);
                Assert.AreEqual(24, benchOutline.sharedMesh.GetIndices(0).Length, "12 edges = 24 line indices");
                var benchMat = benchOutline.GetComponent<MeshRenderer>().sharedMaterial;
                if (benchMat.HasProperty("_ZTest")) {
                    Assert.AreNotEqual((int)UnityEngine.Rendering.CompareFunction.Always, benchMat.GetInt("_ZTest"));
                }
            } finally {
                preview.ClearAll();
                UnityEngine.Object.DestroyImmediate(go);
            }
        }

        [Test]
        public void NativePlanTexturesUseLocalTangentAndRepeatByMetreAcrossChunks() {
            var state = PlaceQuick(Empty(), Draft("platform", p => p.Angle = 237), -5, "1");
            var tiles = state.Document.Cells.Where(c => c.PlanUv != null && c.Z == 0).ToList();
            Assert.Greater(tiles.Count, 32, "ceiling/deck at z=0 carries planUv across chunks");

            double a = 237.0 * StationBlockAxis.DegToRad;
            var samples = new[] { tiles[0], tiles[25], tiles[tiles.Count - 1] };
            foreach (var c in samples) {
                var mesh = StationCellMesher.Mesh(MeshInputFor(new[] { c }));
                int count = 0;
                foreach (var grp in mesh.Groups) {
                    if (grp.Normals == null || grp.FinishAxes == null || grp.Uvs == null || grp.Positions == null) continue;
                    for (int i = 0; i < grp.Normals.Length; i++) {
                        if (grp.Normals[i].z < 0.99f) continue;
                        float tx = grp.FinishAxes[i].x, ty = grp.FinishAxes[i].y;
                        Assert.Less(Math.Abs(Math.Abs(tx * Math.Cos(a) + ty * Math.Sin(a)) - 1.0), 1e-4,
                            "finish axis matches local 237° tangent");
                        double dx = grp.Positions[i].x - c.X - c.Plan[0];
                        double dy = grp.Positions[i].y - c.Y - c.Plan[1];
                        Assert.Less(Math.Abs(grp.Uvs[i].x - (c.PlanUv[0] + dx * tx + dy * ty)), 1e-3);
                        Assert.Less(Math.Abs(grp.Uvs[i].y - (c.PlanUv[1] - dx * ty + dy * tx)), 1e-3);
                        count++;
                    }
                }
                Assert.GreaterOrEqual(count, 4, "plan tile top emitted metre-aligned UVs");
            }
        }
    }
}

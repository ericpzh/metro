using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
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
    /// Direct C# EditMode port of <c>game/test/road-orientation.test.mjs</c>:
    /// verifies arbitrary-angle roads (<c>buildAxis</c>, direct node-to-node connect,
    /// save/load round-trip), watertight uncontrolled bends and curved 3-way T-junctions
    /// (outer reflex-sector arc wedges, miter-clipped inner curbs, stop-line vs crosswalk
    /// clearance, physical road axis vs signal phase separation), oblique &amp; rotated
    /// crossroads, tight native-orientation selection bounding boxes &amp; trimmed hover
    /// highlights, oriented collision / walk-graph exclusion / rotated elevated slabs,
    /// and 0° ↔ 25° outdoor surfaces (coexistence, Z tie-break, prop lift, road curb clearance).
    /// </summary>
    public sealed class StationRoadOrientationTests {
        static string BlankJson(JArray cells = null, JArray modules = null) {
            return new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "RoadOrientation",
                ["nameEn"] = "RoadOrientation",
                ["city"] = "guangzhou",
                ["seed"] = 1,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells ?? new JArray(),
                    ["modules"] = modules ?? new JArray(),
                    ["lines"] = new JArray(),
                },
            }.ToString(Formatting.None);
        }

        static StationReadResult Blank(JArray cells = null, JArray modules = null) =>
            StationDocumentReader.Read(BlankJson(cells, modules), StationSource.None);

        static StationReadResult Apply(StationReadResult current, StationCellPatch patch) {
            if (patch == null || (!patch.HasWork && patch.RemoveModuleIds.Count == 0)) return current;
            var json = StationCellEdits.Apply(current.Document.NormalizedJson, patch, out var code);
            Assert.IsNotNull(json, "StationCellEdits.Apply failed: " + code);
            return StationDocumentReader.Read(json, StationSource.None);
        }

        static List<StationCellKey> SlabRun(int x0, int y0, int x1, int y1, int z, int angle) {
            var rect = StationCellPlanner.RectCells(new StationCellKey(x0, y0, z), new StationCellKey(x1, y1, z), z, false);
            var outList = new List<StationCellKey>(rect.Count);
            for (int i = 0; i < rect.Count; i++) {
                var p = rect[i];
                var t = StationBlockAxis.AxisAddress(angle, p.X, p.Y, p.Z);
                outList.Add(new StationCellKey(t.X, t.Y, t.Z));
            }
            return outList;
        }

        static Shader RoadShader() =>
            Shader.Find("Metro/Station Finish") ?? Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");

        sealed class IndexSurfaceContext : IRoadPlanSurfaceContext {
            readonly StationIndex index;
            public IndexSurfaceContext(StationIndex index) { this.index = index; }
            public bool IsSolid(int x, int y, double z) {
                if (z != Math.Floor(z)) return false;
                var c = index?.GetCell(x, y, (int)z);
                return c != null && c.IsSolid;
            }
            public bool IsSolidAt(double wx, double wy, double z) {
                if (z != Math.Floor(z)) return false;
                int iz = (int)z;
                var planIdx = index?.PlanIndex;
                if (planIdx != null && planIdx.HasPlans && planIdx.EntryAt(wx, wy, iz, 1e-4) != null) return true;
                int gx = (int)Math.Floor(wx), gy = (int)Math.Floor(wy);
                if (planIdx != null && planIdx.HasPlanAt(gx, gy, iz)) return false;
                var c = index?.GetCell(gx, gy, iz);
                return c != null && c.IsSolid;
            }
            public bool IsExitFloor(int x, int y, double z) => false;
            public bool IsGroundHole(int x, int y, double z) => false;
            public bool IsTrack(int x, int y, double z) => false;
            public bool OverlapsModuleEnvelope(StationRoadRecord candidate) => false;
        }

        [Test]
        public void BuildAxis25HoverDragSaveRoundTripAndRenderViewWork() {
            var emptyGraph = StationRoadDocument.Read(Array.Empty<StationRoadRecord>());
            double rad = 25.0 * Math.PI / 180.0;

            // 1. Hover preview (from == to) at buildAxis = 25° is already oriented at 25°.
            var hover = StationRoadEdits.Preview(emptyGraph, new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 0.0, 0.0 },
                width = 6, direction = "two-way", rot = 0, buildAxis = 25, autoFixtures = true,
            });
            Assert.IsNotNull(hover.Candidate, "hover produces a preview candidate");
            Assert.IsTrue(StationRoadLayout.IsAngled(hover.Candidate), "hover stub at buildAxis=25 is angled");

            // 2. Drag 20 m along the 25° axis.
            var dragReq = new RoadEditRequest {
                mode = "add", z = 0,
                from = new[] { 0.0, 0.0 },
                to = new[] { 20.0 * Math.Cos(rad), 20.0 * Math.Sin(rad) },
                width = 6, direction = "two-way", rot = 0, buildAxis = 25, autoFixtures = true,
            };
            var dragPreview = StationRoadEdits.Preview(emptyGraph, dragReq);
            Assert.IsTrue(dragPreview.Valid, "25° drag preview valid: " + dragPreview.Code);
            var fPrev = StationRoadLayout.Frame(dragPreview.Candidate);
            Assert.IsFalse(fPrev.Aligned, "25° road frame is non-aligned");
            Assert.AreEqual(25.0, fPrev.Angle * 180.0 / Math.PI, 0.25, "25° preview angle matches buildAxis");
            var lPrev = StationRoadLayout.Layout(dragPreview.Candidate);
            Assert.AreEqual(6.0, lPrev.Width, 1e-4);
            Assert.AreEqual(26.0, lPrev.Length, 0.25, "20 m centreline + 6 m caps = 26 m length");

            // 3. Commit + save/load round-trip preserves exact angled geometry.
            var commit = StationRoadEdits.Commit(emptyGraph, dragReq, 0, 0);
            Assert.IsTrue(commit.Accepted, "25° road commit accepted: " + commit.Code);
            var committed = commit.Record;
            Assert.IsTrue(StationRoadLayout.IsAngled(committed));

            var savedJson = StationRoadWrites.Apply(BlankJson(), commit.Next, out var writeCode);
            Assert.IsNotNull(savedJson, "StationRoadWrites.Apply failed: " + writeCode);
            var reloaded = StationDocumentReader.Read(savedJson, StationSource.None);
            var loadedMod = reloaded.Document.Modules.FirstOrDefault(m => m.Type == "road");
            Assert.IsNotNull(loadedMod, "reloaded document contains committed angled road");
            var loaded = StationRoadRecord.FromFacts(loadedMod.Facts);
            Assert.IsTrue(loaded.HasFrom && loaded.HasTo);
            Assert.AreEqual(committed.From.X, loaded.From.X, 1e-6);
            Assert.AreEqual(committed.From.Y, loaded.From.Y, 1e-6);
            Assert.AreEqual(committed.To.X, loaded.To.X, 1e-6);
            Assert.AreEqual(committed.To.Y, loaded.To.Y, 1e-6);
            Assert.AreEqual(6.0, StationRoadLayout.Layout(loaded).Width, 1e-6);

            // 4. Plan emits oriented continuous-yaw street lamps; StationRoadView renders valid deck & rotated BoxCollider.
            var net = StationRoadLayout.Network(new[] { loaded });
            var plan = StationRoadDetails.Plan(loaded, new[] { loaded }, net);
            Assert.GreaterOrEqual(plan.StreetLamps.Count, 1, "angled road auto-populates street lamps");
            foreach (var lp in plan.StreetLamps) {
                Assert.Greater(Math.Abs(lp.Rot - Math.Round(lp.Rot)), 1e-3, "angled street lamp carries continuous yaw");
            }

            var root = new GameObject("test-road-25");
            try {
                var view = StationRoadView.BuildRecords(root.transform, new[] { loaded }, RoadShader());
                Assert.AreEqual(1, view.Roads);
                Assert.AreEqual(0, view.Diagnostics.Count);
                var filters = root.GetComponentsInChildren<MeshFilter>(true);
                Assert.Greater(filters.Length, 0, "angled road produces meshes");
                foreach (var mf in filters) {
                    if (!mf.sharedMesh) continue;
                    foreach (var v in mf.sharedMesh.vertices) {
                        Assert.IsTrue(float.IsFinite(v.x) && float.IsFinite(v.y) && float.IsFinite(v.z), "finite vertex");
                    }
                }
                var boxCol = root.GetComponentInChildren<BoxCollider>(true);
                Assert.IsNotNull(boxCol, "angled road attaches oriented picking BoxCollider");
                Assert.Greater(Mathf.Abs(Mathf.Sin(2f * boxCol.transform.eulerAngles.y * Mathf.Deg2Rad)), 0.1f,
                    "angled road picking BoxCollider is rotated to road heading");
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void ZeroTo25DegUncontrolledBendConnectsTrafficAndEmitsCurvedWedge() {
            double rad = 25.0 * Math.PI / 180.0;
            var r0 = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(0, 24), 0, 12, "two-way", false, "road-1");
            var r25 = StationRoadDocument.Between(
                new RoadPosition(0, 24),
                new RoadPosition(24.0 * Math.Sin(rad), 24.0 + 24.0 * Math.Cos(rad)),
                0, 12, "two-way", false, "road-2");
            var roads = new[] { r0, r25 };
            var graph = StationRoadDocument.Read(roads);

            var sharedNodes = graph.Nodes.Where(n => n.Segments.Count == 2).ToList();
            Assert.AreEqual(1, sharedNodes.Count, "0° and 25° roads share one bend node");
            Assert.Less(Math.Sqrt(sharedNodes[0].X * sharedNodes[0].X + (sharedNodes[0].Y - 24) * (sharedNodes[0].Y - 24)), 1e-3);

            var net = StationRoadLayout.Network(graph);
            Assert.AreEqual(1, net.Junctions.Count, "one bend junction at the angle transition");
            Assert.IsTrue(net.Junctions[0].Uncontrolled, "2-arm 25° bend is uncontrolled (no signals)");
            Assert.IsTrue(net.Junctions[0].Bend);
            var connectors = net.Edges.Where(e => e.Junction == 0).ToList();
            Assert.AreEqual(4, connectors.Count, "all 4 lanes connect 1-to-1 across the 25° bend");
            foreach (var c in connectors) {
                Assert.IsTrue(c.HasControl, "bend connector uses a smooth quadratic Bézier curve");
                Assert.Greater(c.Length, 0.5);
                Assert.Less(c.Length, 15.0);
            }

            // Simulate traffic and confirm vehicles cross the curved connector cleanly.
            var trafficNet = StationRoadLayout.TrafficNetwork(net);
            var traffic = new StationRoadTraffic(trafficNet, 7);
            bool crossedConnector = false;
            for (double t = 0; t <= 40.0; t += 0.2) {
                traffic.Advance(t);
                foreach (var car in traffic.Cars) {
                    var e = net.Edges[car.Edge];
                    var pt = StationRoadLayout.EdgePoint(e, Math.Max(0, Math.Min(1, car.Distance / e.Length)));
                    Assert.IsTrue(double.IsFinite(pt.X) && double.IsFinite(pt.Y));
                    if (e.Junction == 0) crossedConnector = true;
                }
            }
            Assert.IsTrue(crossedConnector, "vehicles drive across the 0° ↔ 25° bend connector");

            // Trim caps and emit single 25° outer wedge + double-yellow corner arc + miter-clipped inner curb.
            var trim0 = StationRoadLayout.TrimBounds(r0, roads);
            var trim25 = StationRoadLayout.TrimBounds(r25, roads);
            Assert.IsTrue(trim0.TrimTo, "0° road trims cap at connected angled node");
            Assert.IsTrue(trim25.TrimFrom, "25° road trims cap at connected angled node");

            var plan0 = StationRoadDetails.Plan(r0, roads, net);
            var plan25 = StationRoadDetails.Plan(r25, roads, net);
            Assert.AreEqual(0, plan0.Signals.Count + plan25.Signals.Count, "uncontrolled bend spawns no traffic signals");
            Assert.AreEqual(1, plan0.BendJoints.Count + plan25.BendJoints.Count, "exact single bend joint fills outer wedge");
            var bend = plan0.BendJoints.Count > 0 ? plan0.BendJoints[0] : plan25.BendJoints[0];
            Assert.AreEqual(25.0, Math.Abs(bend.SweepAngle) * 180.0 / Math.PI, 0.5, "bend joint sweeps exact 25° outer arc");
            Assert.IsTrue(bend.DoubleYellow, "4-lane bend emits double-yellow corner arc");

            var innerCurbs0 = plan0.Curbs.Where(c => c.Across > 6.0).ToList();
            Assert.Greater(innerCurbs0.Count, 0);
            double maxInnerAlong = innerCurbs0.Max(c => c.Hi);
            Assert.Less(maxInnerAlong, trim0.Hi - 0.5, "inner curb trimmed back at miter");

            var root = new GameObject("test-road-bend");
            try {
                var view = StationRoadView.BuildRecords(root.transform, roads, RoadShader());
                Assert.AreEqual(2, view.Roads);
                Assert.AreEqual(0, view.Diagnostics.Count);
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void DirectNodeToNodeSnapConnects0DegTo25Deg() {
            double rad = 25.0 * Math.PI / 180.0;
            var r0 = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(0, 15), 0, 6, "two-way", false, "road-1");
            var r25 = StationRoadDocument.Between(
                new RoadPosition(18, 12),
                new RoadPosition(18.0 + 15.0 * Math.Cos(rad), 12.0 + 15.0 * Math.Sin(rad)),
                0, 6, "two-way", false, "road-2");
            var graph = StationRoadDocument.Read(new[] { r0, r25 });

            var commit = StationRoadEdits.Commit(graph, new RoadEditRequest {
                mode = "add", z = 0,
                from = new[] { 0.2, 14.9 },
                to = new[] { 17.8, 12.1 },
                width = 6, direction = "two-way", rot = 0, buildAxis = 25,
            }, 0, 2, new[] { r0.Id, r25.Id });

            Assert.IsTrue(commit.Accepted, "direct node-to-node bridge accepted: " + commit.Code);
            Assert.AreEqual(3, commit.Next.Count);
            var bridge = commit.Record;
            Assert.AreEqual(0.0, bridge.From.X, 1e-6);
            Assert.AreEqual(15.0, bridge.From.Y, 1e-6);
            Assert.AreEqual(18.0, bridge.To.X, 1e-6);
            Assert.AreEqual(12.0, bridge.To.Y, 1e-6);
            var net = StationRoadLayout.Network(commit.Next);
            Assert.AreEqual(2, net.Junctions.Count, "both ends form smooth bend junctions connecting the chain");
        }

        [Test]
        public void Rotated25x115AndOblique0x25ControlledCrossroadsBuildSignalsAndTurns() {
            double rad = 25.0 * Math.PI / 180.0;
            var a = StationRoadDocument.Between(
                new RoadPosition(-25.0 * Math.Cos(rad), -25.0 * Math.Sin(rad)),
                new RoadPosition(25.0 * Math.Cos(rad), 25.0 * Math.Sin(rad)),
                0, 6, "two-way", false, "road-a");
            var b = StationRoadDocument.Between(
                new RoadPosition(25.0 * Math.Sin(rad), -25.0 * Math.Cos(rad)),
                new RoadPosition(-25.0 * Math.Sin(rad), 25.0 * Math.Cos(rad)),
                0, 6, "two-way", false, "road-b");
            var graph = StationRoadDocument.Read(new[] { a, b });
            Assert.AreEqual(4, graph.Segments.Count, "rotated 25° × 115° crossroads splits into 4 segments at (0,0)");
            var centerNode = graph.Nodes.FirstOrDefault(n => Math.Sqrt(n.X * n.X + n.Y * n.Y) < 0.05);
            Assert.IsNotNull(centerNode);
            Assert.AreEqual(4, centerNode.Segments.Count);

            var net = StationRoadLayout.Network(graph);
            Assert.AreEqual(1, net.Junctions.Count);
            var j = net.Junctions[0];
            Assert.IsFalse(j.Uncontrolled, "4-way rotated crossroads is controlled");
            Assert.Greater(j.VerticalGreen, 0);
            Assert.Greater(j.HorizontalGreen, 0);

            var planA = StationRoadDetails.Plan(a, new[] { a, b }, net);
            var planB = StationRoadDetails.Plan(b, new[] { a, b }, net);
            Assert.AreEqual(2, planA.StopLines.Count, "2 stop lines on arm A");
            Assert.AreEqual(2, planB.StopLines.Count, "2 stop lines on arm B");
            Assert.AreEqual(2, planA.Signals.Count, "2 vehicle signals on arm A");
            Assert.AreEqual(2, planB.Signals.Count, "2 vehicle signals on arm B");
            Assert.GreaterOrEqual(planA.Arrows.Count, 2);
            Assert.GreaterOrEqual(planB.Arrows.Count, 2);

            // 0° × 25° oblique crossing.
            var ns = StationRoadDocument.Between(new RoadPosition(0, -25), new RoadPosition(0, 25), 0, 6, "two-way", false, "road-ns");
            var ob = StationRoadDocument.Between(
                new RoadPosition(-25.0 * Math.Cos(rad), -25.0 * Math.Sin(rad)),
                new RoadPosition(25.0 * Math.Cos(rad), 25.0 * Math.Sin(rad)),
                0, 6, "two-way", false, "road-ob");
            var obNet = StationRoadLayout.Network(new[] { ns, ob });
            Assert.AreEqual(1, obNet.Junctions.Count);
            Assert.IsFalse(obNet.Junctions[0].Uncontrolled);
            Assert.Greater(obNet.Junctions[0].VerticalGreen, 0);
            Assert.Greater(obNet.Junctions[0].HorizontalGreen, 0);
            Assert.IsTrue(obNet.Edges.Any(e => e.Junction == 0 && e.HasControl), "oblique intersection builds curved turn connectors");
        }

        [Test]
        public void ThreeWayCurvedTJunctionFillsOuterWedgeAlignsStopLinesAndTightlyBoundsSelection() {
            // Exact 3-way curved T-junction geometry:
            // Arm 1 (bottom, 0°): (0, -24) -> (0, 0)
            // Arm 3 (left, 90°):  (-20, 0) -> (0, 0)
            // Arm 2 (top-right, tilted 25° CCW toward Arm 3): (0, 0) -> (-24 sin 25°, +24 cos 25°)
            double rad = 25.0 * Math.PI / 180.0;
            var arm1 = StationRoadDocument.Between(new RoadPosition(0, -24), new RoadPosition(0, 0), 0, 6, "two-way", false, "road-1", autoFixtures: false);
            var arm2 = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(-24.0 * Math.Sin(rad), 24.0 * Math.Cos(rad)), 0, 6, "two-way", false, "road-2", autoFixtures: false);
            var arm3 = StationRoadDocument.Between(new RoadPosition(-20, 0), new RoadPosition(0, 0), 0, 6, "two-way", false, "road-3", autoFixtures: false);
            var roads = new[] { arm1, arm2, arm3 };
            var net = StationRoadLayout.Network(roads);

            Assert.AreEqual(1, net.Junctions.Count, "3-way curved T merges into one controlled junction");
            Assert.IsFalse(net.Junctions[0].Uncontrolled);
            Assert.Greater(net.Junctions[0].VerticalGreen, 0);
            Assert.Greater(net.Junctions[0].HorizontalGreen, 0);

            var plan1 = StationRoadDetails.Plan(arm1, roads, net);
            var plan2 = StationRoadDetails.Plan(arm2, roads, net);
            var plan3 = StationRoadDetails.Plan(arm3, roads, net);

            // 1. Reflex 205° outer sector emits exact single 25° fill wedge (no notch, no interior double-yellow).
            var allBends = plan1.BendJoints.Concat(plan2.BendJoints).Concat(plan3.BendJoints).ToList();
            Assert.AreEqual(1, allBends.Count, "3-way curved T emits exact single outer corner fill wedge");
            Assert.AreEqual(25.0, Math.Abs(allBends[0].SweepAngle) * 180.0 / Math.PI, 0.5, "outer wedge sweeps exact 25°");
            Assert.IsFalse(allBends[0].DoubleYellow, "3-way intersection wedge does not draw interior double-yellow");

            // 2. Stop lines sit cleanly behind crosswalks (>= 1.5 m) and arrows use physical road axis.
            foreach (var (arm, plan, label) in new[] { (arm1, plan1, "arm1"), (arm2, plan2, "arm2"), (arm3, plan3, "arm3") }) {
                Assert.Greater(plan.CrosswalkStripes.Count, 0, label + " has crosswalk stripes");
                Assert.AreEqual(1, plan.StopLines.Count, label + " has 1 stop line");
                double cwLocal = plan.CrosswalkStripes[0].AlongLocal;
                double stopLocal = plan.StopLines[0].DrawAlongLocal;
                Assert.GreaterOrEqual(Math.Abs(stopLocal - cwLocal), 1.5,
                    $"{label} stop line ({stopLocal:F2}) clears crosswalk ({cwLocal:F2}) by >= 1.5 m");
                bool physAxis = StationRoadLayout.Layout(arm).AcrossX;
                Assert.GreaterOrEqual(plan.Arrows.Count, 1, label + " has approach arrow");
                foreach (var arrow in plan.Arrows) {
                    Assert.AreEqual(physAxis, arrow.Axis, label + " arrow uses physical axis, not signal phase");
                }
            }

            // 3. Preview detail plan trims DeckLo/DeckHi identically to placed geometry (no protruding cap on hover/highlight).
            var previewPlan2 = StationRoadDetails.Plan(arm2, roads, net, preview: true);
            Assert.AreEqual(plan2.DeckLo, previewPlan2.DeckLo, 1e-4, "hover/preview DeckLo matches placed trimmed deck");
            Assert.AreEqual(plan2.DeckHi, previewPlan2.DeckHi, 1e-4, "hover/preview DeckHi matches placed trimmed deck");

            // 4. Native-orientation selection outline rotation & tight OBB bounds (width ~ 6 m, length ~ 27 m, NOT giant AABB).
            var json = StationRoadWrites.Apply(BlankJson(), roads, out var writeCode);
            Assert.IsNotNull(json, writeCode);
            var read = StationDocumentReader.Read(json, StationSource.None);
            var arm2Mod = read.Index.GetModule("road-2");
            Assert.IsNotNull(arm2Mod);

            var rot = StationPlacementPreview.ModuleOutlineRotation(arm2Mod);
            var f2 = StationRoadLayout.Frame(arm2);
            var alongVec = rot * Vector3.right;
            Assert.AreEqual((float)f2.AlongX, alongVec.x, 1e-3f, "ModuleOutlineRotation aligns +X with arm2 heading");
            Assert.AreEqual((float)f2.AlongY, alongVec.z, 1e-3f, "ModuleOutlineRotation aligns +X with arm2 heading");

            var clearance = StationFootprints.RoadClearance(arm2);
            Assert.IsTrue(clearance.HasObb, "angled road clearance carries tight OBB");
            Assert.AreEqual(6.0, clearance.ObbHd * 2.0, 0.05, "tight OBB width is 6 m");

            // Encapsulate rendered trimmed arm2 meshes in its native frame: length ~ 27 m (trimmed from 30 m), width ~ 6 m.
            var root = new GameObject("test-road-3way");
            try {
                var view = StationRoadView.BuildRecords(root.transform, roads, RoadShader());
                Assert.IsTrue(view.TryGetRoadRoot("road-2", out var arm2Go) && arm2Go != null);
                var invRot = Quaternion.Inverse(rot);
                var invMat = Matrix4x4.Rotate(invRot);
                bool any = false;
                var localBounds = default(Bounds);
                foreach (var mf in arm2Go.GetComponentsInChildren<MeshFilter>(true)) {
                    var piece = mf.GetComponentInParent<RoadPiece>();
                    if (piece != null && (piece.role == "signal" || piece.role == "pedestrian-signal" || piece.role == "street-lamp")) continue;
                    var mesh = mf.sharedMesh;
                    if (!mesh) continue;
                    var toFrame = invMat * mf.transform.localToWorldMatrix;
                    foreach (var v in mesh.vertices) {
                        var lp = toFrame.MultiplyPoint3x4(v);
                        if (!any) { localBounds = new Bounds(lp, Vector3.zero); any = true; }
                        else localBounds.Encapsulate(lp);
                    }
                }
                Assert.IsTrue(any);
                Assert.AreEqual(27.0f, localBounds.size.x, 0.35f, "trimmed native length ≈ 27 m");
                Assert.AreEqual(6.0f, localBounds.size.z, 0.35f, "trimmed native width ≈ 6 m (not giant AABB)");
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void OrientedCollisionWalkGraphAndRotatedElevatedSlabWorkAt25Deg() {
            double rad = 25.0 * Math.PI / 180.0;
            var r = StationRoadDocument.Between(
                new RoadPosition(0, 0),
                new RoadPosition(30.0 * Math.Cos(rad), 30.0 * Math.Sin(rad)),
                0, 6, "two-way", false, "road-25");

            var mid = StationRoadLayout.Point(r, 3.0, 18.0);
            var outside = StationRoadLayout.Point(r, 9.0, 18.0); // 6 m outside curb, inside loose AABB
            Assert.IsTrue(StationRoadLayout.ContainsPoint(new[] { r }, mid.X, mid.Y, 0));
            Assert.IsFalse(StationRoadLayout.ContainsPoint(new[] { r }, outside.X, outside.Y, 0), "point outside oriented OBB is clear");
            Assert.IsTrue(StationRoadLayout.MoveClear(new[] { r }, outside.X, outside.Y, outside.X + 1.0, outside.Y, 0));
            Assert.IsFalse(StationRoadLayout.MoveClear(new[] { r }, mid.X - 5.0, mid.Y + 5.0, mid.X + 5.0, mid.Y - 5.0, 0));

            // Walk graph excludes road centre cell while keeping outside-OBB corner cell walkable.
            var roadJson = StationRoadWrites.Apply(BlankJson(), new[] { r }, out var writeCode);
            Assert.IsNotNull(roadJson, writeCode);
            var readRoad = StationDocumentReader.Read(roadJson, StationSource.None);
            var sessionDoc = StationSessionProjection.Document(readRoad.Document, readRoad.Index);
            var walkGraph = StationWalkGraphBuilder.Build(sessionDoc);
            Assert.IsFalse(walkGraph.NodeIndex.ContainsKey(StationWalkGraph.CellKey((int)Math.Floor(mid.X), (int)Math.Floor(mid.Y), 0)),
                "walk graph blocks cell under angled road");
            Assert.IsTrue(walkGraph.NodeIndex.ContainsKey(StationWalkGraph.CellKey((int)Math.Floor(outside.X), (int)Math.Floor(outside.Y), 0)),
                "walk graph keeps outside-OBB cell walkable");

            // Picking & snapping work along the angled road.
            var graph = StationRoadDocument.Read(new[] { r });
            Assert.AreEqual("road-25", StationRoadDocument.SegmentAt(graph, mid, 0)?.Road.Id);
            Assert.IsNull(StationRoadDocument.SegmentAt(graph, outside, 0));
            var snap = StationRoadDocument.Snap(graph, new RoadPosition(mid.X + 1.5, mid.Y - 1.5), 0);
            Assert.AreEqual("road-25", snap.Road?.Id);

            // Rotated 25° elevated floor slab at z = 4 supports a 25° road; empty air refuses it.
            var blank = Blank();
            var slabCells = SlabRun(-4, -5, 22, 5, 4, 25);
            var withSlab = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), slabCells, 25));
            var elevRoad = StationRoadDocument.Between(
                new RoadPosition(0, 0),
                new RoadPosition(16.0 * Math.Cos(rad), 16.0 * Math.Sin(rad)),
                4, 6, "two-way", false, "road-elev");
            Assert.AreEqual(RoadSurfaceReason.None, StationRoadLayout.SurfaceReason(elevRoad, new IndexSurfaceContext(withSlab.Index)),
                "25° road is accepted on a 25° elevated slab");
            Assert.AreEqual(RoadSurfaceReason.Ground, StationRoadLayout.SurfaceReason(elevRoad, new IndexSurfaceContext(blank.Index)),
                "25° elevated road without slab is refused");
        }

        [Test]
        public void OutdoorSurfacesAt25DegCoexistLiftPropsAndPlaceBesideAngledRoad() {
            double rad = 25.0 * Math.PI / 180.0;
            var state = Blank();

            // 1. Place 0° sidewalk at (10, 10, 0), then 25° sidewalk at the seam cell; both must coexist.
            var plan0 = StationSurfacePlanner.Plan(state.Index, StationCellEditWorld.Build(state.Index),
                new[] { new StationCellKey(10, 10, 0) }, "sidewalk", 0, remove: false, axis: 0);
            Assert.IsTrue(plan0.HasWork);
            state = Apply(state, plan0.ToPatch());

            var tile25 = StationBlockAxis.AxisTile(25, 10.6, 10.6, 0);
            var plan25 = StationSurfacePlanner.Plan(state.Index, StationCellEditWorld.Build(state.Index),
                new[] { new StationCellKey(tile25.X, tile25.Y, 0) }, "sidewalk", 0, remove: false, axis: 25);
            Assert.IsTrue(plan25.HasWork, "25° sidewalk can be laid across 0° seam without replacing 0° tile");
            state = Apply(state, plan25.ToPatch());

            var sw0 = state.Index.ModulesOfType("sidewalk").FirstOrDefault(m => m.EffectiveAxisDegrees == 0);
            var sw25 = state.Index.ModulesOfType("sidewalk").FirstOrDefault(m => m.EffectiveAxisDegrees == 25);
            Assert.IsNotNull(sw0, "0° sidewalk remains");
            Assert.IsNotNull(sw25, "25° sidewalk exists beside 0° sidewalk");

            // 2. 25° sidewalk either clips cleanly via patches at the seam or carries anti-Z-fight Y tie-break above 0°.
            var pos0 = ModulePlacement.Position(sw0.Facts, Vector3.zero);
            var pos25 = ModulePlacement.Position(sw25.Facts, Vector3.zero);
            Assert.IsTrue(sw25.Config.Has("patches") || pos25.y > pos0.y,
                "25° sidewalk either clips cleanly at the seam or lifts slightly above 0° to prevent Z-fighting");

            // 3. Prop standing on raised 25° sidewalk receives 0.10 m lift.
            StationBlockAxis.OrientedModuleAnchor(tile25.X, tile25.Y, 25, out bool hasOff, out double ox, out double oy, out int outAxis);
            var benchJson = new JObject {
                ["id"] = "bench-25", ["type"] = "bench",
                ["x"] = tile25.X, ["y"] = tile25.Y, ["z"] = 0,
                ["w"] = 1, ["d"] = 1, ["rot"] = 0, ["cfg"] = new JObject(),
                ["axis"] = outAxis,
            };
            if (hasOff) benchJson["railOffset"] = new JArray(ox, oy);
            var withBenchJson = StationDocumentReader.Read(
                BlankJson(modules: new JArray(
                    JObject.Parse(state.Document.NormalizedJson)["static"]["modules"][0],
                    JObject.Parse(state.Document.NormalizedJson)["static"]["modules"][1],
                    benchJson)),
                StationSource.None);
            var lift = StationOutdoorSurfaceLift.ForIndex(withBenchJson.Index);
            var benchMod = withBenchJson.Index.GetModule("bench-25");
            Assert.AreEqual(0.1f, lift.LiftOf(benchMod), 1e-4f, "25° bench on 25° sidewalk lifts by 0.10 m");

            // 4. Tight road clearance does NOT collide with a 25° sidewalk placed right beside a 25° road curb.
            var road25 = StationRoadDocument.Between(
                new RoadPosition(0, 0),
                new RoadPosition(20.0 * Math.Cos(rad), 20.0 * Math.Sin(rad)),
                0, 6, "two-way", false, "road-beside");
            var roadBox = StationFootprints.RoadClearance(road25);
            var besidePt = StationRoadLayout.Point(road25, 7.2, 13.0);
            var besideTile = StationBlockAxis.AxisTile(25, besidePt.X, besidePt.Y, 0);
            StationBlockAxis.OrientedCellCenter(besideTile.X, besideTile.Y, 25, out double bcx, out double bcy);
            var swBox = StationFootprints.OrientedBox(bcx, bcy, 0.5, 0.5, 0.0, 1.0, 25.0 / 90.0);
            Assert.IsFalse(roadBox.Overlaps(swBox),
                "25° sidewalk flush beside 25° road curb clears tight oriented road OBB");
        }

        [Test]
        public void HigherLane12To24AngledBendNearTJunctionStaysSeparateWithC1FlareAndInnerTaper() {
            double radL = 25.0 * Math.PI / 180.0;
            double radW = 40.0 * Math.PI / 180.0;
            var vert = StationRoadDocument.Between(new RoadPosition(0, 24), new RoadPosition(0, -16), 0, 12, "two-way", false, "road-vert");
            var side = StationRoadDocument.Between(new RoadPosition(-24.0 * Math.Cos(radL), 24.0 * Math.Sin(radL)), new RoadPosition(0, 0), 0, 12, "two-way", false, "road-side");
            var wide = StationRoadDocument.Between(new RoadPosition(0, -16), new RoadPosition(28.0 * Math.Sin(radW), -16.0 - 28.0 * Math.Cos(radW)), 0, 24, "two-way", false, "road-wide");
            var roads = new[] { vert, side, wide };

            var net = StationRoadLayout.Network(roads);
            var controlled = net.Junctions.Where(j => !j.Uncontrolled).ToList();
            var bends = net.Junctions.Where(j => j.Bend).ToList();
            Assert.AreEqual(1, controlled.Count, "only P1 is a controlled T-junction");
            Assert.AreEqual(1, bends.Count, "P2 stays an independent uncontrolled bend");
            Assert.Greater(controlled[0].Y0, -14.0, "controlled T-junction at P1 stays compact");

            var planVert = StationRoadDetails.Plan(vert, roads, net);
            var planWide = StationRoadDetails.Plan(wide, roads, net);
            Assert.AreEqual(0, planWide.CrosswalkStripes.Count, "24 m road has no dead-end crosswalk");
            Assert.AreEqual(0, planWide.Signals.Count, "24 m road has no dead-end signals");
            Assert.GreaterOrEqual(planWide.YellowStrips.Count, 2, "24 m road retains double-yellow centreline");
            Assert.GreaterOrEqual(planWide.WhiteStrips.Count, 6, "24 m road retains 8-lane markings");

            var allBends = planVert.BendJoints.Concat(planWide.BendJoints).ToList();
            var allTapers = planVert.TaperJoints.Concat(planWide.TaperJoints).ToList();
            Assert.AreEqual(1, allBends.Count, "single outer flare between 12 m and 24 m arms");
            Assert.IsTrue(allBends[0].HasCurve && allBends[0].OuterPoints != null && allBends[0].OuterPoints.Length >= 10, "outer bend uses C1 curve");
            Assert.AreEqual(1, allTapers.Count, "single inner C1 taper eliminates raw 24 m -> 12 m cliff");
            Assert.GreaterOrEqual(allTapers[0].OuterPoints.Length, 10);

            foreach (var (road, plan) in new[] { (vert, planVert), (wide, planWide) }) {
                foreach (var lp in plan.StreetLamps) {
                    foreach (var other in roads) {
                        if (other.Id == road.Id) continue;
                        var of = StationRoadLayout.Frame(other);
                        var oTrim = StationRoadLayout.TrimBounds(other, roads);
                        StationRoadLayout.LocalCoords(of, lp.X, lp.Y, out double u, out double v);
                        Assert.IsFalse(u >= 0 && u <= of.Width && v >= oTrim.Lo && v <= oTrim.Hi,
                            $"street lamp on {road.Id} stays clear of {other.Id} asphalt");
                    }
                }
            }

            var root = new GameObject("test-wide-t-bend");
            try {
                var view = StationRoadView.BuildRecords(root.transform, roads, RoadShader());
                Assert.AreEqual(3, view.Roads);
                Assert.AreEqual(0, view.Diagnostics.Count);
                foreach (var mf in root.GetComponentsInChildren<MeshFilter>(true)) {
                    if (!mf.sharedMesh) continue;
                    foreach (var v in mf.sharedMesh.vertices) {
                        Assert.IsTrue(float.IsFinite(v.x) && float.IsFinite(v.y) && float.IsFinite(v.z));
                    }
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void ChainedWideToNarrowSBendAndCollinear25WidthStepStayClean() {
            double a1 = 40.0 * Math.PI / 180.0;
            double a2 = 20.0 * Math.PI / 180.0;
            var p1 = new RoadPosition(0, 0);
            var p2 = new RoadPosition(14.0 * Math.Sin(a1), -14.0 * Math.Cos(a1));
            var p3 = new RoadPosition(p2.X + 24.0 * Math.Sin(a2), p2.Y - 24.0 * Math.Cos(a2));
            var rTop = StationRoadDocument.Between(new RoadPosition(0, 26), p1, 0, 18, "two-way", false, "road-top");
            var rMid = StationRoadDocument.Between(p1, p2, 0, 18, "two-way", false, "road-mid");
            var rBot = StationRoadDocument.Between(p2, p3, 0, 12, "two-way", false, "road-bot");
            var roads = new[] { rTop, rMid, rBot };

            var net = StationRoadLayout.Network(roads);
            Assert.AreEqual(0, net.Junctions.Count(j => !j.Uncontrolled), "two chained bends create zero phantom controlled junctions");
            Assert.AreEqual(2, net.Junctions.Count(j => j.Bend), "both bend nodes stay independent uncontrolled bends");

            var pTop = StationRoadDetails.Plan(rTop, roads, net);
            var pMid = StationRoadDetails.Plan(rMid, roads, net);
            var pBot = StationRoadDetails.Plan(rBot, roads, net);
            Assert.AreEqual(0, pTop.CrosswalkStripes.Count + pMid.CrosswalkStripes.Count + pBot.CrosswalkStripes.Count);
            Assert.AreEqual(0, pTop.GuideArcs.Count + pMid.GuideArcs.Count + pBot.GuideArcs.Count);
            Assert.AreEqual(0, pTop.Signals.Count + pMid.Signals.Count + pBot.Signals.Count);
            Assert.AreEqual(1, pTop.TaperJoints.Count + pMid.TaperJoints.Count + pBot.TaperJoints.Count, "18 m -> 12 m emits inner C1 taper");

            double rad25 = 25.0 * Math.PI / 180.0;
            var c1 = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(20.0 * Math.Cos(rad25), 20.0 * Math.Sin(rad25)), 0, 12, "two-way", false, "col-12");
            var c2 = StationRoadDocument.Between(new RoadPosition(20.0 * Math.Cos(rad25), 20.0 * Math.Sin(rad25)), new RoadPosition(44.0 * Math.Cos(rad25), 44.0 * Math.Sin(rad25)), 0, 24, "two-way", false, "col-24");
            var colNet = StationRoadLayout.Network(new[] { c1, c2 });
            var pc1 = StationRoadDetails.Plan(c1, new[] { c1, c2 }, colNet);
            var pc2 = StationRoadDetails.Plan(c2, new[] { c1, c2 }, colNet);
            Assert.AreEqual(2, pc1.TaperJoints.Count + pc2.TaperJoints.Count, "collinear 25° 12 m -> 24 m emits smooth tapers on both sides");
        }

        [Test]
        public void Staggered5Way24mIntersectionClipsCurvedAndStraightCurbsClearOfAsphalt() {
            double radL = 145.0 * Math.PI / 180.0;
            double radR = 35.0 * Math.PI / 180.0;
            double radBL = -155.0 * Math.PI / 180.0;
            double radBR = -40.0 * Math.PI / 180.0;
            var topMid = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(0, 36), 0, 24, "two-way", false, "road-top-mid");
            var topLeft = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(36.0 * Math.Cos(radL), 36.0 * Math.Sin(radL)), 0, 24, "two-way", false, "road-top-left");
            var topRight = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(36.0 * Math.Cos(radR), 36.0 * Math.Sin(radR)), 0, 24, "two-way", false, "road-top-right");
            var botLeft = StationRoadDocument.Between(new RoadPosition(4, -4), new RoadPosition(4.0 + 36.0 * Math.Cos(radBL), -4.0 + 36.0 * Math.Sin(radBL)), 0, 24, "two-way", false, "road-bot-left");
            var botRight = StationRoadDocument.Between(new RoadPosition(-3, -5), new RoadPosition(-3.0 + 36.0 * Math.Cos(radBR), -5.0 + 36.0 * Math.Sin(radBR)), 0, 24, "two-way", false, "road-bot-right");
            var roads = new[] { topMid, topLeft, topRight, botLeft, botRight };
            var net = StationRoadLayout.Network(roads);

            var plans = roads.Select(r => (Road: r, Plan: StationRoadDetails.Plan(r, roads, net))).ToList();
            var slabs = roads.Select(r => (Road: r, Frame: StationRoadLayout.Frame(r), Trim: StationRoadLayout.TrimBounds(r, roads))).ToList();

            int checkedSegs = 0;
            var allBends = new List<RoadBendJointPlan>();
            foreach (var (_, plan) in plans) {
                foreach (var bend in plan.BendJoints) {
                    allBends.Add(bend);
                    Assert.IsNotNull(bend.CurbSegments, "bend joint populates deck-clipped CurbSegments");
                    foreach (var seg in bend.CurbSegments) {
                        for (int i = 0; i + 1 < seg.Outer.Length; i++) {
                            double mx = (seg.Outer[i].X + seg.Outer[i + 1].X) * 0.5;
                            double my = (seg.Outer[i].Y + seg.Outer[i + 1].Y) * 0.5;
                            checkedSegs++;
                            foreach (var s in slabs) {
                                StationRoadLayout.LocalCoords(s.Frame, mx, my, out double u, out double v);
                                bool inside = u > 0.15 && u < s.Frame.Width - 0.15 && v > s.Trim.Lo + 0.15 && v < s.Trim.Hi - 0.15;
                                Assert.IsFalse(inside, $"curved curb midpoint ({mx:F2}, {my:F2}) must not float inside {s.Road.Id}");
                            }
                        }
                    }
                }
            }
            Assert.GreaterOrEqual(allBends.Count, 1);
            Assert.Less(checkedSegs, allBends.Count * 12, "covered interior wings of curved curb were clipped away");

            foreach (var (road, plan) in plans) {
                if (road.Id != "road-bot-left" && road.Id != "road-bot-right") continue;
                foreach (var c in plan.Curbs) {
                    var pt = StationRoadLayout.Point(road, c.Across, (c.Lo + c.Hi) * 0.5);
                    foreach (var b in allBends) {
                        double dx = pt.X - b.Cx, dy = pt.Y - b.Cy;
                        double dist = Math.Sqrt(dx * dx + dy * dy);
                        double rel = Math.Atan2(dy, dx) - b.StartAngle;
                        while (rel < 0) rel += Math.PI * 2.0;
                        while (rel >= Math.PI * 2.0) rel -= Math.PI * 2.0;
                        bool deepInSector = rel > 0.05 && rel < b.SweepAngle - 0.05 && dist < Math.Min(b.RadiusA, b.RadiusB) - 0.25;
                        Assert.IsFalse(deepInSector, $"straight curb on {road.Id} must not poke inside curved wedge");
                    }
                }
            }

            var root = new GameObject("test-5way-24m");
            try {
                var view = StationRoadView.BuildRecords(root.transform, roads, RoadShader());
                Assert.AreEqual(5, view.Roads);
                Assert.AreEqual(0, view.Diagnostics.Count);
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }
    }
}

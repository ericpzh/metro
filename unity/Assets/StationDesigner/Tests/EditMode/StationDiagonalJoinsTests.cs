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
    /// Direct C# EditMode port of <c>game/test/diagonal-joins.test.mjs</c>:
    /// intersecting multi-angle block unions, save/pick/paint/mesh ownership on joined patches,
    /// Quick Build passage crossings &amp; curved decks, diagonal paint/remove/cursor previews,
    /// curved turnout track face highlights, off-origin fitted-deck edit frames, mitred
    /// auto-walls on every course, and `FloorPreviewDelta` threshold previews.
    /// </summary>
    public sealed class StationDiagonalJoinsTests {
        static string BlankJson(JArray cells = null, JArray modules = null, JArray lines = null) {
            return new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "Crossing",
                ["nameEn"] = "Crossing",
                ["city"] = "guangzhou",
                ["seed"] = 2,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells ?? new JArray(),
                    ["modules"] = modules ?? new JArray(),
                    ["lines"] = lines ?? new JArray(),
                },
            }.ToString(Formatting.None);
        }

        static StationReadResult Blank(JArray cells = null, JArray modules = null, JArray lines = null) =>
            StationDocumentReader.Read(BlankJson(cells, modules, lines), StationSource.None);

        static StationReadResult Apply(StationReadResult current, StationCellPatch patch) {
            if (patch == null || (!patch.HasWork && patch.RemoveModuleIds.Count == 0)) return current;
            var json = StationCellEdits.Apply(current.Document.NormalizedJson, patch, out var code);
            Assert.IsNotNull(json, "StationCellEdits.Apply failed: " + code);
            return StationDocumentReader.Read(json, StationSource.None);
        }

        static StationReadResult Reload(StationReadResult current, int activeLevel = -5) {
            using var sw = new StringWriter();
            Assert.IsTrue(StationDocumentReader.TryWriteSavedEnvelope(
                current.Document, DateTimeOffset.UnixEpoch, activeLevel, null, sw.Write));
            return StationDocumentReader.Read(sw.ToString(), StationSource.None);
        }

        static List<StationCellKey> Run(int angle, int y = 3, int z = -5) {
            var rect = StationCellPlanner.RectCells(new StationCellKey(-20, -y, z), new StationCellKey(20, y, z), z, false);
            var outList = new List<StationCellKey>(rect.Count);
            for (int i = 0; i < rect.Count; i++) {
                var p = rect[i];
                var t = StationBlockAxis.AxisAddress(angle, p.X, p.Y, p.Z);
                outList.Add(new StationCellKey(t.X, t.Y, t.Z));
            }
            return outList;
        }

        static double Area(IEnumerable<StationCellRecord> cells) =>
            StationCellPlans.TotalPlanArea(cells.ToList());

        static double Area(IEnumerable<StationCellWrite> writes) {
            double sum = 0;
            foreach (var w in writes) {
                var polys = StationCellPlans.CellWorldPolygons(w.Key.X, w.Key.Y, w.Plan, w.HasPatches ? w.Patches : null, w.Tags);
                for (int i = 0; i < polys.Length; i++) sum += StationBlockPlans.PolygonArea(polys[i]);
            }
            return sum;
        }

        static StationCellMeshInput MeshInputFor(IEnumerable<StationCellRecord> cells, bool virtualGround = false) {
            var input = new StationCellMeshInput {
                VirtualGround = virtualGround,
                BuildGround = virtualGround,
                BuildCeilings = true,
                BuildPlates = false,
                LevelBase = 0,
                StoreyHeight = 5,
            };
            foreach (var c in cells) {
                if (c == null || !c.IsSolid) continue;
                var flags = StationMeshCellFlags.None;
                if (c.HasTag("wall") || c.HasTag("auto-wall")) flags |= StationMeshCellFlags.Wall;
                if (c.HasTag("suspended-ceiling")) flags |= StationMeshCellFlags.SuspendedCeiling;
                if (c.HasTag("opening-ceiling")) flags |= StationMeshCellFlags.OpeningCeiling;
                input.Cells.Add(new StationMeshCell {
                    X = c.X, Y = c.Y, Z = c.Z,
                    Solid = true,
                    Shape = StationCellRules.ShapeOf(c.Tags),
                    Finish = StationFinishSet.FromRecord(c),
                    Flags = flags,
                    Axis = c.Axis,
                    Plan = c.Plan,
                    PlanUv = c.PlanUv,
                    Patches = c.Patches,
                });
            }
            return input;
        }

        [Test]
        public void IntersectingDragsCoverAnalyticUnionOnceInEitherOrder() {
            var pairs = new (int A, int B)[] {
                (0, 30), (30, 0), (15, 75), (75, 15), (45, 89), (1, 89), (30, 60),
            };
            foreach (var (a, b) in pairs) {
                var blank = Blank();
                var original = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), Run(a), a));
                string beforeJson = original.Document.NormalizedJson;

                var strokeB = Run(b);
                var next = Apply(original, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(original.Index), strokeB, b));
                Assert.AreEqual(beforeJson, original.Document.NormalizedJson, "original stays immutable");

                double expected = 2.0 * 41.0 * 7.0 - 49.0 / Math.Abs(Math.Sin((a - b) * Math.PI / 180.0));
                Assert.Less(Math.Abs(Area(next.Document.Cells) - expected), 1e-6,
                    $"{a}/{b} area {Area(next.Document.Cells)} vs {expected}");

                // Preview JoinBlockPlans matches committed patches on newly added cells
                var origKeys = new HashSet<StationCellKey>(original.Document.Cells.Select(c => c.Key));
                var addedRecords = next.Document.Cells.Where(c => !origKeys.Contains(c.Key)).ToList();
                var preview = addedRecords.Select(c => StationCellPlanDraft.Oriented(c.X, c.Y, c.Z, b)).ToList();
                StationCellPlans.JoinBlockPlans(original.Document.Cells, preview, strokeB, b);
                double previewArea = StationCellPlans.TotalPlanArea(preview);
                Assert.Less(Math.Abs(previewArea - Area(addedRecords)), 1e-6, $"{a}/{b} preview matches committed");
            }
        }

        [Test]
        public void JoinedPiecesStayPickableAndPaintableAfterSavingAndOldAxesControlDrags() {
            var blank = Blank();
            var run13 = Run(13);
            var first = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), run13, 13));
            var joined = Apply(first, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(first.Index), Run(72), 72));
            var state = Reload(joined, -5);

            var frame = StationEditFrame.Create(state.Index, run13[0], run13[run13.Count - 1]);
            CollectionAssert.AreEqual(run13, frame.Rectangle(-5, false));
            Assert.AreEqual(41, frame.Dx);
            Assert.AreEqual(7, frame.Dy);

            var owner = state.Document.Cells.FirstOrDefault(c => c.Patches != null && c.Patches.Length > 1);
            Assert.IsNotNull(owner, "expected a multi-patch joined cell");

            var snap = StationPaintSnapshot.FromIndex(state.Index);
            var paint = StationFinishEdits.Paint(snap, new StationPaintRequest {
                X = owner.X, Y = owner.Y, Z = owner.Z,
                Face = StationFace.Top,
                Mode = StationPaintMode.Single,
                Finish = "floor.sandstone",
            });
            Assert.IsTrue(paint.Accepted, paint.Code);
            var paintPatch = new StationCellPatch();
            foreach (var w in paint.Writes) {
                paintPatch.Add(StationCellWrite.PaintFace(
                    new StationCellKey(w.X, w.Y, w.Z), StationFaces.Name(w.Face), w.Finish,
                    w.Materialise, false, w.Zone, w.Tags));
            }
            var painted = Apply(state, paintPatch);
            var paintedOwner = painted.Index.GetCell(owner.Key);
            Assert.IsNotNull(paintedOwner);
            Assert.AreEqual(owner.Patches.Length, paintedOwner.Patches.Length, "painting preserves joined patches");

            // Meshing emits exact top triangles owned by owner.Key
            var mesh = StationCellMesher.Mesh(MeshInputFor(new[] { owner }));
            int topTris = 0;
            foreach (var grp in mesh.Groups) {
                if (grp.Indices == null || grp.Normals == null) continue;
                for (int t = 0; t < grp.Indices.Length; t += 3) {
                    int v0 = grp.Indices[t];
                    if (grp.Normals[v0].z > 0.5f) {
                        topTris++;
                        if (grp.TriangleFaces != null && t / 3 < grp.TriangleFaces.Length) {
                            var rec = mesh.Faces[grp.TriangleFaces[t / 3]];
                            Assert.AreEqual(owner.Key, rec.CellKey);
                        }
                    }
                }
            }
            int expectedTopTris = owner.Patches.Sum(p => p.Length / 2 - 2);
            Assert.AreEqual(expectedTopTris, topTris, "top triangle count matches joined polygon fan count");
        }

        [Test]
        public void QuickBuildPassageCrossingsTrimPreviewAndCommittedDeckAndCurvedDeckArea() {
            var initial = Blank();
            StationQuickDraft Draft(double angle, double bend = 0) {
                var spec = StationQuickBuild.Room("passage");
                spec.Angle = angle;
                spec.Width = 6;
                spec.Length = 36;
                spec.Bend = bend;
                return new StationQuickDraft { X = -7, Y = 12, Spec = spec };
            }

            var p1 = StationQuickTemplate.QuickPlacement(initial.Index, Draft(15), -8, "");
            Assert.IsFalse(p1.Blocked);
            var first = Apply(initial, p1.ToPatch());

            var q = Draft(75);
            var preview = StationQuickTemplate.QuickPlacement(first.Index, q, -8, "");
            Assert.IsFalse(preview.Blocked, "crossing passage must not be blocked");
            var result = Apply(first, preview.ToPatch());

            double expected = 2.0 * 36.0 * 6.0 - 36.0 / Math.Sin(Math.PI / 3.0);
            Assert.Less(Math.Abs(Area(result.Document.Cells) - expected), 1e-4,
                $"passage crossing area {Area(result.Document.Cells)} vs {expected}");
            Assert.Less(Math.Abs(Area(first.Document.Cells) + Area(preview.Cells) - Area(result.Document.Cells)), 1e-6);

            // Re-placing at the same location is blocked
            var dup = StationQuickTemplate.QuickPlacement(result.Index, q, -8, "");
            Assert.IsTrue(dup.Blocked, "duplicate passage placement must be blocked");

            // Solid obstacle one course above blocks the passage
            var blockPatch = new StationCellPatch();
            blockPatch.Add(StationCellWrite.Set(new StationCellKey(q.X, q.Y, -7), false));
            var blockedState = Apply(first, blockPatch);
            Assert.IsTrue(StationQuickTemplate.QuickPlacement(blockedState.Index, q, -8, "").Blocked,
                "solid block at z+1 blocks passage");

            // Curved passage area matches analytic chord polygon sum
            var turn = Draft(25, bend: 55);
            var curvedPlace = StationQuickTemplate.QuickPlacement(initial.Index, turn, -8, "");
            Assert.IsFalse(curvedPlace.Blocked);
            var curved = Apply(initial, curvedPlace.ToPatch());
            double step = 55.0 * Math.PI / 180.0 / 72.0;
            double expectedCurved = 216.0 * Math.Sin(step) / step;
            Assert.Less(Math.Abs(Area(curved.Document.Cells) - expectedCurved), 1e-5,
                $"curved deck area {Area(curved.Document.Cells)} vs {expectedCurved}");
        }

        [Test]
        public void DiagonalPaintOverlayRemovalAndCursorRingUseExactJoinedPolygons() {
            var blank = Blank();
            var first = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), Run(20), 20));
            var joined = Apply(first, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(first.Index), Run(81), 81));
            var tile = joined.Document.Cells.FirstOrDefault(c => c.Patches != null && c.Patches.Length > 1);
            Assert.IsNotNull(tile);

            int expectedVerts = tile.Patches.Sum(p => 3 * (p.Length / 2 - 2));
            var go = new GameObject("diagonal preview test");
            var preview = go.AddComponent<StationPlacementPreview>();
            try {
                preview.Bind(joined.Index);
                var singleFace = new StationPaintPreview {
                    Mode = "single",
                    Face = StationFace.Top,
                    Finish = "floor.sandstone",
                    Anchor = tile.Key,
                };
                singleFace.Cells.Add(tile.Key);
                preview.ShowFaces(singleFace);
                int faceVerts = go.GetComponentsInChildren<MeshFilter>(true)
                    .Where(f => f.sharedMesh != null && f.sharedMesh.GetTopology(0) == MeshTopology.Triangles)
                    .Sum(f => f.sharedMesh.triangles.Length);
                Assert.AreEqual(expectedVerts, faceVerts, "ShowFaces emits exact joined top triangles");

                preview.ClearAll();
                Assert.AreEqual(0, go.transform.childCount);

                // Multi-face target overlay
                var multiFace = new StationPaintPreview {
                    Mode = "volume",
                    Face = StationFace.Top,
                    Finish = "floor.sandstone",
                    Anchor = tile.Key,
                };
                multiFace.FaceTargets.Add(new StationFaceTarget(tile.Key, StationFace.Top));
                preview.ShowFaces(multiFace);
                int multiVerts = go.GetComponentsInChildren<MeshFilter>(true)
                    .Where(f => f.sharedMesh != null && f.sharedMesh.GetTopology(0) == MeshTopology.Triangles)
                    .Sum(f => f.sharedMesh.triangles.Length);
                Assert.AreEqual(expectedVerts, multiVerts, "ShowFaces multi-face targets emit exact joined top triangles");

                // Remove ghost & matched polygon cursor ring
                var cellPrev = new StationCellPreview {
                    Kind = "erase",
                    Cursor = tile.Key,
                    ShowCursor = true,
                    MatchCursorShape = true,
                    BuildAxis = 53,
                };
                cellPrev.RemovedCells.Add(tile.Key);
                preview.ShowCells(cellPrev);

                int removeTriIndices = go.GetComponentsInChildren<MeshFilter>(true)
                    .Where(f => f.sharedMesh != null && f.sharedMesh.GetTopology(0) == MeshTopology.Triangles)
                    .Sum(f => f.sharedMesh.triangles.Length);
                Assert.Greater(removeTriIndices, expectedVerts, "remove volume has top, bottom, and side faces");

                var cursorFilter = go.GetComponentsInChildren<MeshFilter>(true)
                    .FirstOrDefault(f => f.sharedMesh != null && f.sharedMesh.name == "plan cursor ring");
                Assert.IsNotNull(cursorFilter, "plan cursor ring emitted for joined patch cell");
                Assert.AreEqual(tile.Patches.Sum(p => p.Length), cursorFilter.sharedMesh.GetIndices(0).Length,
                    "plan cursor ring line indices match patch perimeter edges");
            } finally {
                preview.ClearAll();
                UnityEngine.Object.DestroyImmediate(go);
            }
        }

        [Test]
        public void AngledTrackHighlightsFollowBothRailsThroughTurnout() {
            var go = new GameObject("turnout face highlight test");
            var preview = go.AddComponent<StationPlacementPreview>();
            try {
                foreach (int end in new[] { -1, 1 }) {
                    StationBlockAxis.RailAnchor(8.3, -3.4, out int ax, out int ay, out _, out double rx, out double ry);
                    var mods = new JArray {
                        new JObject {
                            ["id"] = "rail", ["type"] = "track", ["x"] = ax, ["y"] = ay, ["z"] = -8,
                            ["w"] = 40, ["d"] = 3, ["rot"] = 33.0 / 90.0,
                            ["railOffset"] = new JArray(rx, ry),
                            ["diversion"] = new JObject { ["end"] = end, ["across"] = 15.0 },
                            ["cfg"] = new JObject { ["line"] = "1", ["dir"] = "up", ["power"] = "third-rail" },
                        },
                    };
                    var read = Blank(new JArray(), mods);
                    var track = read.Index.GetModule("rail");
                    preview.Bind(read.Index);
                    preview.ShowFaces(new StationPaintPreview {
                        Mode = "single",
                        Face = StationFace.Top,
                        Finish = "floor.sandstone",
                        TunnelId = "rail",
                    });

                    var filter = go.GetComponentsInChildren<MeshFilter>(true).FirstOrDefault(f => f.sharedMesh != null);
                    Assert.IsNotNull(filter, "track face highlight mesh must be emitted");
                    var mesh = filter.sharedMesh;
                    Assert.AreEqual(40 * 2 * 6, mesh.triangles.Length, "80 strips × 2 tris × 3 verts");

                    var verts = mesh.vertices;
                    var tris = mesh.triangles;
                    foreach (int i in new[] { 0, 40, 80 }) {
                        double across = i == 40 ? 7.5 : (i == 0 ? (end < 0 ? 15.0 : 0.0) : (end > 0 ? 15.0 : 0.0));
                        StationBlockAxis.RailPoint(track.X, track.Y, track.EffectiveRotation, track.RailOffsetX, track.RailOffsetY,
                            i * 0.5 - 0.5, 1.0 + across, out double wx, out double wy);
                        int k = i == 80 ? 79 * 6 : i * 6;
                        int l = i == 80 ? k + 1 : k;
                        int r = i == 80 ? k + 2 : k + 5;
                        var dl = StationCoordinates.WorldToDocument(verts[l]);
                        var dr = StationCoordinates.WorldToDocument(verts[r]);
                        Assert.Less(Math.Abs((dl.x + dr.x) * 0.5 - (wx + 0.5)), 1e-4, $"end={end} i={i} X");
                        Assert.Less(Math.Abs((dl.y + dr.y) * 0.5 - (wy + 0.5)), 1e-4, $"end={end} i={i} Y");
                    }
                    preview.ClearAll();
                }
            } finally {
                preview.ClearAll();
                UnityEngine.Object.DestroyImmediate(go);
            }
        }

        [Test]
        public void OffOriginPrefabUsesVisibleLengthAndWidthOfDeckForDiagonalSelection() {
            var initial = Blank();
            var spec = StationQuickBuild.Room("passage");
            spec.Angle = 45;
            spec.Width = 8;
            spec.Length = 38;
            var draft = new StationQuickDraft { X = 43, Y = -28, Spec = spec };
            var place = StationQuickTemplate.QuickPlacement(initial.Index, draft, -10, "");
            Assert.IsFalse(place.Blocked);
            var placed = Apply(initial, place.ToPatch());

            double invSqrt2 = 1.0 / Math.Sqrt(2.0);
            var row = placed.Document.Cells
                .Where(c => (int)Math.Floor(((c.Y - draft.Y) - (c.X - draft.X)) * invSqrt2 + 1e-8) == 2)
                .OrderBy(c => c.X + c.Y)
                .ToList();
            Assert.Greater(row.Count, 10);

            var frame = StationEditFrame.Create(placed.Index, row[0].Key, row[row.Count - 1].Key);
            var selected = frame.Rectangle(-10, false);
            Assert.AreEqual(1, frame.Dy, "single visible row has Dy == 1");
            CollectionAssert.AreEquivalent(row.Select(c => c.Key).ToList(), selected);
        }

        [Test]
        public void AutoWallsFollowBothOffsetLinesAtMitredJunctionOnEveryCourse() {
            var pairs = new (int A, int B)[] {
                (0, 30), (30, 0), (15, 75), (75, 15), (45, 89), (1, 89), (30, 60),
            };
            foreach (var (a, b) in pairs) {
                var initial = Blank();
                var first = Apply(initial, StationCellPlanner.PlanAutoFloor(StationCellEditWorld.Build(initial.Index), Run(a), a));
                string beforeJson = first.Document.NormalizedJson;

                var joined = Apply(first, StationCellPlanner.PlanAutoFloor(StationCellEditWorld.Build(first.Index), Run(b), b));
                Assert.AreEqual(beforeJson, first.Document.NormalizedJson);

                double expected = 2.0 * (41.0 * 7.0 - 39.0 * 5.0) - (49.0 - 25.0) / Math.Abs(Math.Sin((a - b) * Math.PI / 180.0));
                int maxZ = first.Document.Cells.Max(c => c.Z);
                for (int z = -4; z <= maxZ; z++) {
                    var ring = joined.Document.Cells.Where(c => c.IsSolid && c.Z == z && c.HasTag("auto-wall")).ToList();
                    Assert.Less(Math.Abs(Area(ring) - expected), 1e-4, $"{a}/{b} z={z}: {Area(ring)} vs {expected}");
                }

                var saved = Reload(joined, -5);
                var savedRing = saved.Document.Cells.Where(c => c.IsSolid && c.Z == -4).ToList();
                Assert.Less(Math.Abs(Area(savedRing) - expected), 1e-4, $"{a}/{b} reload z=-4");
            }
        }

        [Test]
        public void JoiningDiagonalCorridorPreviewsExposedThresholdAndHidesOldWall() {
            var initial = Blank();
            var roomRect = StationCellPlanner.RectCells(new StationCellKey(0, -8, -5), new StationCellKey(17, 8, -5), -5, false);
            var room = Apply(initial, StationCellPlanner.PlanAutoFloor(StationCellEditWorld.Build(initial.Index), roomRect, 0));

            var strokeRaw = StationCellPlanner.RectCells(new StationCellKey(-18, -4, -5), new StationCellKey(4, 4, -5), -5, false);
            var stroke = strokeRaw.Select(p => {
                var t = StationBlockAxis.AxisAddress(30, p.X, p.Y, p.Z);
                return new StationCellKey(t.X, t.Y, t.Z);
            }).ToList();

            string beforeJson = room.Document.NormalizedJson;
            var joined = Apply(room, StationCellPlanner.PlanAutoFloor(StationCellEditWorld.Build(room.Index), stroke, 30));

            var (tiles, hidden) = StationCellPlanner.FloorPreviewDelta(room.Index, joined.Index, -5);
            Assert.IsTrue(tiles.Any(c => c.X == 0 && c.Y == 0 && c.Z == -5), "threshold floor at (0,0,-5) is previewed");
            Assert.IsFalse(tiles.Any(c => c.X == 0 && c.Y == 0 && c.Z > -5), "old wall above (0,0,-5) is dissolved");

            var oldColumn = room.Document.Cells.Where(c => c.X == 0 && c.Y == 0).ToList();
            Assert.Greater(oldColumn.Count, 1);
            Assert.IsTrue(oldColumn.All(c => hidden.Contains(c.Key)), "old wall column is hidden during preview");

            int visibleCount = room.Document.Cells.Count(c => !hidden.Contains(c.Key)) + tiles.Count;
            Assert.AreEqual(joined.Document.Cells.Count, visibleCount, "visible preview equals joined cells");
            Assert.AreEqual(beforeJson, room.Document.NormalizedJson, "room document stays immutable");
        }
    }
}

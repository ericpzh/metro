using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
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
    /// Direct C# EditMode port of <c>game/test/ground-faces.test.mjs</c>:
    /// verifies independent derived orientations on the native 0° <c>z = 0</c> ground plane
    /// (<c>bottom</c> ceiling following rotated grids below, <c>top</c> surface following rotated
    /// grids above, while the <c>z = 0</c> block itself stays native 0°), watertight meshing,
    /// cross-seam flood fills, drag rectangles, erase/legacy inheritance, save round-trip,
    /// and O(|delta|) local-edit + mesh workspace incremental updates.
    /// </summary>
    public sealed class StationGroundFaceTests {
        static string BlankJson(JArray cells = null, JArray modules = null, JArray groundFaces = null) {
            var staticObj = new JObject {
                ["cells"] = cells ?? new JArray(),
                ["modules"] = modules ?? new JArray(),
                ["lines"] = new JArray(),
            };
            if (groundFaces != null) staticObj["groundFaces"] = groundFaces;
            return new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "GroundFaceTest",
                ["nameEn"] = "GroundFaceTest",
                ["city"] = "guangzhou",
                ["seed"] = 1,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = staticObj,
            }.ToString(Formatting.None);
        }

        static StationReadResult Blank(JArray cells = null, JArray modules = null, JArray groundFaces = null) =>
            StationDocumentReader.Read(BlankJson(cells, modules, groundFaces), StationSource.None);

        static StationReadResult Apply(StationReadResult current, StationCellPatch patch) {
            if (patch == null || !patch.HasWork) return current;
            var json = StationCellEdits.Apply(current.Document.NormalizedJson, patch, out var code);
            Assert.IsNotNull(json, "StationCellEdits.Apply failed: " + code);
            return StationDocumentReader.Read(json, StationSource.None);
        }

        static StationReadResult Reload(StationReadResult current, int activeLevel = 0) {
            using var sw = new StringWriter();
            Assert.IsTrue(StationDocumentReader.TryWriteSavedEnvelope(
                current.Document, DateTimeOffset.UnixEpoch, activeLevel, null, sw.Write));
            return StationDocumentReader.Read(sw.ToString(), StationSource.None);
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

        static StationReadResult AddOrientedBox(StationReadResult state, int x0, int y0, int x1, int y1, int zLo, int zHi, int angle) {
            var coords = new List<StationCellKey>();
            for (int z = zLo; z <= zHi; z++) {
                coords.AddRange(SlabRun(x0, y0, x1, y1, z, angle));
            }
            return Apply(state, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(state.Index), coords, angle));
        }

        static StationReadResult AddOrientedRoomWalls(StationReadResult state, int x0, int y0, int x1, int y1, int zLo, int zHi, int angle) {
            var coords = new List<StationCellKey>();
            for (int z = zLo; z <= zHi; z++) {
                coords.AddRange(SlabRun(x0 - 1, y0 - 1, x1 + 1, y0 - 1, z, angle));
                coords.AddRange(SlabRun(x0 - 1, y1 + 1, x1 + 1, y1 + 1, z, angle));
                coords.AddRange(SlabRun(x0 - 1, y0, x0 - 1, y1, z, angle));
                coords.AddRange(SlabRun(x1 + 1, y0, x1 + 1, y1, z, angle));
            }
            return Apply(state, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(state.Index), coords, angle));
        }

        static StationCellMeshInput BuildMeshInput(StationIndex index) {
            var doc = index.Document;
            index.GetPaddedGroundWindow(StationIndex.DefaultGroundMargin, out int gx0, out int gy0, out int gx1, out int gy1);
            var input = new StationCellMeshInput {
                LevelBase = doc.LevelBase,
                StoreyHeight = doc.StoreyHeight,
                Floors = doc.Floors,
                VirtualGround = true,
                BuildGround = true,
                BuildCeilings = true,
                BuildPlates = false,
                GroundZ = 0,
                GroundMargin = StationIndex.DefaultGroundMargin,
                HasGroundWindow = true,
                GroundX0 = gx0, GroundX1 = gx1,
                GroundY0 = gy0, GroundY1 = gy1,
                GroundFaceField = index.GroundFaceField,
                GroundFaceFinishes = index.GroundFaceMap,
            };
            foreach (var c in doc.Cells) {
                if (!c.IsSolid) { input.Voids.Add(c.Key); continue; }
                var flags = StationMeshCellFlags.None;
                if (StationCellRules.IsWallBlock(c.Tags)) flags |= StationMeshCellFlags.Wall;
                if (c.HasTag("suspended-ceiling")) flags |= StationMeshCellFlags.SuspendedCeiling;
                if (c.HasTag("opening-ceiling")) flags |= StationMeshCellFlags.OpeningCeiling;
                if (c.HasTag("painted-ground")) flags |= StationMeshCellFlags.PaintedGround;
                input.Cells.Add(new StationMeshCell {
                    X = c.X, Y = c.Y, Z = c.Z, Solid = true,
                    Shape = StationCellRules.ShapeOf(c.Tags),
                    Finish = StationFinishSet.FromRecord(c),
                    Flags = flags,
                    Axis = c.Axis, Plan = c.Plan, PlanUv = c.PlanUv, Patches = c.Patches,
                });
            }
            return input;
        }

        static double MeasureGroundFaceArea(StationCellMeshResult mesh, StationFace face, out double derivedArea, out double plainArea) {
            derivedArea = 0;
            plainArea = 0;
            bool isTop = face == StationFace.Top;
            foreach (var g in mesh.Groups) {
                if (g.Role != StationSurfaceRole.Ground || g.Indices == null || g.Positions == null || g.Normals == null) continue;
                int triCount = g.Indices.Length / 3;
                for (int t = 0; t < triCount; t++) {
                    int i0 = g.Indices[t * 3], i1 = g.Indices[t * 3 + 1], i2 = g.Indices[t * 3 + 2];
                    var n = g.Normals[i0];
                    if (isTop ? n.z < 0.9f : n.z > -0.9f) continue;
                    var a = g.Positions[i0];
                    var b = g.Positions[i1];
                    var c = g.Positions[i2];
                    double area = 0.5 * Vector3.Cross(b - a, c - a).magnitude;
                    int lfIdx = g.LocalTriangleFaces != null && t < g.LocalTriangleFaces.Length ? g.LocalTriangleFaces[t] : -1;
                    bool isGf = lfIdx >= 0 && g.LocalFaces != null && lfIdx < g.LocalFaces.Length && g.LocalFaces[lfIdx].HasGroundFace;
                    if (isGf) derivedArea += area;
                    else plainArea += area;
                }
            }
            return derivedArea + plainArea;
        }

        [Test]
        public void PureZeroStationHasNoDerivedGroundFacesAndOmitsJsonKey() {
            var state = Blank();
            state = AddOrientedBox(state, 0, 0, 5, 3, -5, -5, 0);
            state = AddOrientedRoomWalls(state, 0, 0, 5, 3, -4, -1, 0);

            Assert.IsNull(state.Index.GroundFaceField, "Pure 0° station must return null GroundFaceField");
            using var sw = new StringWriter();
            Assert.IsTrue(StationDocumentReader.TryWriteSavedEnvelope(state.Document, DateTimeOffset.UnixEpoch, 0, null, sw.Write));
            Assert.IsFalse(sw.ToString().Contains("\"groundFaces\""), "Pure 0° save must omit empty groundFaces array");
        }

        [Test]
        public void RotatedUndergroundRoomDerivesAlignedCeilingTilesAndPaintsWithoutMutatingCells() {
            const int axis = 29;
            var state = Blank();
            state = AddOrientedBox(state, 0, 0, 9, 5, -5, -5, axis);
            state = AddOrientedRoomWalls(state, 0, 0, 9, 5, -4, -1, axis);

            var field = state.Index.GroundFaceField;
            Assert.IsNotNull(field);
            Assert.IsNotNull(field.Bottom, "29° underground room must derive bottom ground-face tiles");
            Assert.IsNull(field.Top, "No rotated geometry above 0 m => Top layer must be null");

            // Flood fills exact 60 interior tiles with zero 0° leakage.
            var snapshot = StationPaintSnapshot.FromIndex(state.Index);
            var anchorUv = StationBlockAxis.AxisAddress(axis, 4, 2, 0);
            var anchorKey = new StationGroundFaceKey("bottom", axis, anchorUv.X, anchorUv.Y);
            Assert.IsTrue(StationFinishEdits.GroundFacePresent(snapshot, anchorKey));

            var cells = StationFinishEdits.FloodRegion(snapshot, new StationCellKey(anchorUv.X, anchorUv.Y, 0),
                StationFace.Bottom, out var overLimit, out var gfRegion, anchorGroundFace: anchorKey);
            Assert.IsFalse(overLimit);
            Assert.AreEqual(0, cells.Count);
            Assert.AreEqual(60, gfRegion.Count);

            // Drag rectangle selects exact 3x2 = 6 tiles in 29° coordinates.
            var endTile = StationBlockAxis.AxisAddress(axis, 6, 3, 0);
            StationBlockAxis.OrientedCellCenter(endTile.X, endTile.Y, axis, out double endWx, out double endWy);
            var rect = StationFinishEdits.GroundFaceRectTargets(snapshot, anchorKey, endWx, endWy,
                out int len, out int wid, out var rectOver);
            Assert.IsFalse(rectOver);
            Assert.AreEqual(3, len);
            Assert.AreEqual(2, wid);
            Assert.AreEqual(6, rect.Count);

            // Surface paint produces 60 GroundFaceWrites and 0 Cell writes, leaving Cells unchanged.
            int cellsBefore = state.Document.CellCount;
            var paintRes = StationFinishEdits.Paint(snapshot, new StationPaintRequest {
                X = anchorUv.X, Y = anchorUv.Y, Z = 0,
                Face = StationFace.Bottom, Finish = "ceil.baffle", Mode = StationPaintMode.Surface,
                HasGroundFace = true, GroundFaceKey = anchorKey,
            });
            Assert.IsTrue(paintRes.Accepted);
            Assert.AreEqual(0, paintRes.Writes.Count);
            Assert.AreEqual(60, paintRes.GroundFaceWrites.Count);

            var patch = new StationCellPatch();
            foreach (var gw in paintRes.GroundFaceWrites) patch.AddGroundFace(gw.Key, gw.Finish);
            var painted = Apply(state, patch);
            Assert.AreEqual(cellsBefore, painted.Document.CellCount, "Painting oriented 0 m ceiling must not mutate native 0° cells");
            Assert.AreEqual(60, painted.Document.GroundFaces.Count);

            // Mesher emits oriented 29° bottom face records wearing ceil.baffle.
            var mesh = StationCellMesher.Mesh(BuildMeshInput(painted.Index));
            int baffleGfFaces = mesh.Faces.Count(f =>
                f.HasGroundFace && f.GroundFaceAxis == axis && f.Face == StationFace.Bottom && f.FinishId == "ceil.baffle");
            Assert.AreEqual(60, baffleGfFaces, "Mesher must emit all 60 painted 29° bottom face records");

            // Erase single tile restores default without touching other 59 tiles.
            var snap2 = StationPaintSnapshot.FromIndex(painted.Index);
            var eraseRes = StationFinishEdits.Paint(snap2, new StationPaintRequest {
                X = anchorUv.X, Y = anchorUv.Y, Z = 0,
                Face = StationFace.Bottom, Mode = StationPaintMode.Erase,
                HasGroundFace = true, GroundFaceKey = anchorKey,
            });
            Assert.IsTrue(eraseRes.Accepted);
            Assert.AreEqual(1, eraseRes.GroundFaceWrites.Count);
            Assert.IsTrue(eraseRes.GroundFaceWrites[0].IsErase);
            var erasePatch = new StationCellPatch();
            erasePatch.AddGroundFace(eraseRes.GroundFaceWrites[0].Key, "");
            var erased = Apply(painted, erasePatch);
            Assert.AreEqual(59, erased.Document.GroundFaces.Count);
            Assert.AreEqual(StationFinishIds.DefaultMaterial, StationPaintSnapshot.FromIndex(erased.Index).GroundFaceFinishOf(anchorKey));
        }

        [Test]
        public void MultiAngleZeroAnd29DegSeamIsWatertightAndCrossFloodsBothWays() {
            const int axis = 29;
            // 0° concourse x in [-6..1], y in [-1..6], z = -5 joined to 29° concourse u in [0..7], v in [0..5], z = -5.
            var state = Blank();
            state = AddOrientedBox(state, -6, -1, 1, 6, -5, -5, 0);
            state = AddOrientedBox(state, 0, 0, 7, 5, -5, -5, axis);
            // Enclosing walls around both sides except the shared seam.
            for (int z = -4; z <= -1; z++) {
                var w = new List<StationCellKey>();
                w.AddRange(SlabRun(-7, -2, 2, -2, z, 0));
                w.AddRange(SlabRun(-7, 7, 2, 7, z, 0));
                w.AddRange(SlabRun(-7, -1, -7, 6, z, 0));
                state = Apply(state, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(state.Index), w, 0));
                var w29 = new List<StationCellKey>();
                w29.AddRange(SlabRun(0, -1, 8, -1, z, axis));
                w29.AddRange(SlabRun(0, 6, 8, 6, z, axis));
                w29.AddRange(SlabRun(8, 0, 8, 5, z, axis));
                state = Apply(state, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(state.Index), w29, axis));
            }

            // Verify watertight bottom area partition (derived + plainZero == window area - wall footprint at z = -1).
            var meshInput = BuildMeshInput(state.Index);
            var mesh = StationCellMesher.Mesh(meshInput);
            double totalBottom = MeasureGroundFaceArea(mesh, StationFace.Bottom, out double derivedArea, out double plainArea);
            Assert.Greater(derivedArea, 20.0, "29° section must emit derived bottom ground-face tiles");
            Assert.Greater(plainArea, 100.0, "0° section and outer street must emit plain bottom ground faces");
            double windowArea = (meshInput.GroundX1 - meshInput.GroundX0 + 1) * (meshInput.GroundY1 - meshInput.GroundY0 + 1);
            double wallZMinus1Area = 0;
            foreach (var c in state.Document.Cells) {
                if (c.IsSolid && c.Z == -1) {
                    foreach (var poly in StationCellPlans.CellWorldPolygons(c)) {
                        wallZMinus1Area += Math.Abs(StationBlockPlans.PolygonArea(poly));
                    }
                }
            }
            Assert.AreEqual(windowArea - wallZMinus1Area, totalBottom, 0.25,
                "Derived 29° tiles and clipped 0° cells must form a watertight non-overlapping partition on z=0 bottom");

            // Flood starting on a 29° tile must cross the seam into 0° concourse cells.
            var snapshot = StationPaintSnapshot.FromIndex(state.Index);
            var tile29 = StationBlockAxis.AxisAddress(axis, 5, 2, 0);
            var gfAnchor = new StationGroundFaceKey("bottom", axis, tile29.X, tile29.Y);
            var from29Cells = StationFinishEdits.FloodRegion(snapshot, new StationCellKey(tile29.X, tile29.Y, 0),
                StationFace.Bottom, out var over1, out var from29Gfs, anchorGroundFace: gfAnchor);
            Assert.IsFalse(over1);
            Assert.Greater(from29Gfs.Count, 20, "Flood from 29° must cover 29° ceiling tiles");
            Assert.IsTrue(from29Cells.Contains(new StationCellKey(-4, 2, 0)),
                "Flood from 29° ceiling must cross seam into 0° concourse ceiling");

            // Flood starting on the 0° concourse cell must cross back into the exact same 29° tiles!
            var from0Cells = StationFinishEdits.FloodRegion(snapshot, new StationCellKey(-4, 2, 0),
                StationFace.Bottom, out var over2, out var from0Gfs);
            Assert.IsFalse(over2);
            Assert.IsTrue(from0Gfs.Contains(gfAnchor), "Flood from 0° concourse must cross seam into 29° ceiling tiles");
            CollectionAssert.AreEquivalent(from29Gfs, from0Gfs, "Cross-seam flood must yield identical 29° tile set in both directions");
            CollectionAssert.AreEquivalent(from29Cells, from0Cells, "Cross-seam flood must yield identical 0° cell set in both directions");
        }

        [Test]
        public void RotatedAboveGroundRoomDerivesTopFaceTilesWithoutLeakingToStreet() {
            const int axis = 45;
            var state = Blank();
            // 1F 45° walls enclosing a 5x4 interior at z = 1..4 (no z = 5 slab yet, walls-only enclosure).
            state = AddOrientedRoomWalls(state, 0, 0, 4, 3, 1, 4, axis);

            var field = state.Index.GroundFaceField;
            Assert.IsNotNull(field);
            Assert.IsNull(field.Bottom);
            Assert.IsNotNull(field.Top, "45° 1F room must derive top ground-face tiles");
            Assert.GreaterOrEqual(field.Top.Tiles.Length, 20, "All 5x4 interior tiles must be derived on z=0 top");

            var snapshot = StationPaintSnapshot.FromIndex(state.Index);
            var interior = StationBlockAxis.AxisAddress(axis, 2, 1, 0);
            var topKey = new StationGroundFaceKey("top", axis, interior.X, interior.Y);
            Assert.IsTrue(StationFinishEdits.GroundFacePresent(snapshot, topKey));

            var cells = StationFinishEdits.FloodRegion(snapshot, new StationCellKey(interior.X, interior.Y, 0),
                StationFace.Top, out var overLimit, out var gfRegion, anchorGroundFace: topKey);
            Assert.IsFalse(overLimit, "1F 45° top flood must not leak to infinite 0° street");
            Assert.AreEqual(0, cells.Count);
            Assert.AreEqual(20, gfRegion.Count, "1F 45° room top flood must cover exact 5x4 = 20 tiles");
        }

        [Test]
        public void ThreeOrientationWorstCaseTop45Bottom29Native0() {
            var state = Blank();
            // Below z = 0: 29° room centered near origin.
            state = AddOrientedBox(state, -3, -3, 4, 4, -5, -5, 29);
            state = AddOrientedRoomWalls(state, -3, -3, 4, 4, -4, -1, 29);
            // Above z = 0: 45° room overlapping the exact same origin column.
            state = AddOrientedRoomWalls(state, -2, -2, 3, 3, 1, 4, 45);
            state = AddOrientedBox(state, -2, -2, 3, 3, 5, 5, 45);

            var field = state.Index.GroundFaceField;
            Assert.IsNotNull(field);
            Assert.IsNotNull(field.Bottom, "Bottom must follow 29° underground grid");
            Assert.IsNotNull(field.Top, "Top must follow 45° above-ground grid");

            var topTile = field.Top.TileAtWorld(0.5, 0.5);
            var botTile = field.Bottom.TileAtWorld(0.5, 0.5);
            Assert.IsNotNull(topTile);
            Assert.IsNotNull(botTile);
            Assert.AreEqual(45, topTile.Axis);
            Assert.AreEqual(29, botTile.Axis);

            // Paint top (45°) marble and bottom (29°) baffle simultaneously without creating any z=0 cell.
            var patch = new StationCellPatch();
            patch.AddGroundFace(topTile.Key, "floor.marble");
            patch.AddGroundFace(botTile.Key, "ceil.baffle");
            var painted = Apply(state, patch);

            Assert.IsNull(painted.Index.GetCell(0, 0, 0), "z=0 column (0,0,0) remains native virtual 0° ground");
            var mesh = StationCellMesher.Mesh(BuildMeshInput(painted.Index));
            Assert.IsTrue(mesh.Faces.Any(f => f.HasGroundFace && f.GroundFaceKey == topTile.Key && f.FinishId == "floor.marble"),
                "Mesher must emit 45° top face painted floor.marble");
            Assert.IsTrue(mesh.Faces.Any(f => f.HasGroundFace && f.GroundFaceKey == botTile.Key && f.FinishId == "ceil.baffle"),
                "Mesher must emit 29° bottom face painted ceil.baffle");

            // Native 0° placement at (0, 0, 1) still snaps to native 0° block coordinates.
            var blockPatch = StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(painted.Index),
                new[] { new StationCellKey(0, 0, 1) }, 0);
            var placed = Apply(painted, blockPatch);
            var placedCell = placed.Index.GetCell(0, 0, 1);
            Assert.IsNotNull(placedCell);
            Assert.AreEqual(0, placedCell.Axis, "Native 0° block placed above z=0 retains native 0° orientation");
        }

        [Test]
        public void LegacyPaintedGroundInheritanceEraseOverrideAndSaveRoundTrip() {
            const int axis = 29;
            var state = Blank();
            state = AddOrientedBox(state, 0, 0, 5, 4, -5, -5, axis);
            state = AddOrientedRoomWalls(state, 0, 0, 5, 4, -4, -1, axis);

            var targetUv = StationBlockAxis.AxisAddress(axis, 2, 2, 0);
            var targetKey = new StationGroundFaceKey("bottom", axis, targetUv.X, targetUv.Y);
            var tile = state.Index.GroundFaceField.Bottom.ByKey[targetKey];
            int gx = (int)Math.Floor(tile.Cx), gy = (int)Math.Floor(tile.Cy);

            // Author a legacy 0° painted-ground cell at (gx, gy, 0) wearing ceil.metal on bottom.
            var legacyPatch = new StationCellPatch();
            legacyPatch.Writes.Add(StationCellWrite.PaintFace(
                new StationCellKey(gx, gy, 0), "bottom", "ceil.metal",
                materialise: true, materialiseZone: "outside", materialiseTags: new[] { "painted-ground" }));
            state = Apply(state, legacyPatch);

            // Derived 29° tile inherits legacy ceil.metal automatically.
            var snap = StationPaintSnapshot.FromIndex(state.Index);
            Assert.AreEqual("ceil.metal", snap.GroundFaceFinishOf(targetKey));

            // Erasing the 29° tile stores an explicit floor.concrete override so it visually clears
            // without deleting the legacy 0° cell's finish.
            var eraseRes = StationFinishEdits.Paint(snap, new StationPaintRequest {
                X = gx, Y = gy, Z = 0, Face = StationFace.Bottom, Mode = StationPaintMode.Erase,
                HasGroundFace = true, GroundFaceKey = targetKey,
            });
            Assert.IsTrue(eraseRes.Accepted);
            Assert.AreEqual(1, eraseRes.GroundFaceWrites.Count);
            Assert.AreEqual(StationFinishIds.DefaultMaterial, eraseRes.GroundFaceWrites[0].Finish);

            var overridePatch = new StationCellPatch();
            overridePatch.AddGroundFace(targetKey, eraseRes.GroundFaceWrites[0].Finish);
            var afterErase = Apply(state, overridePatch);
            Assert.AreEqual(StationFinishIds.DefaultMaterial, StationPaintSnapshot.FromIndex(afterErase.Index).GroundFaceFinishOf(targetKey));
            Assert.AreEqual("ceil.metal", afterErase.Index.GetCell(gx, gy, 0).FinishOf("bottom"),
                "Underlying legacy 0° cell finish must remain untouched");

            // Save/load streaming round-trip preserves GroundFaces verbatim.
            var reloaded = Reload(afterErase, -5);
            Assert.AreEqual(1, reloaded.Document.GroundFaces.Count);
            Assert.AreEqual(targetKey, reloaded.Document.GroundFaces[0].Key);
            Assert.AreEqual(StationFinishIds.DefaultMaterial, reloaded.Document.GroundFaces[0].Finish);
        }

        [Test]
        public void LocalEditApplyInverseDeltaUndoRedoAndWorkspaceIncrementalRebuild() {
            const int axis = 29;
            var state = Blank();
            state = AddOrientedBox(state, 0, 0, 6, 4, -5, -5, axis);
            state = AddOrientedRoomWalls(state, 0, 0, 6, 4, -4, -1, axis);

            var prevIndex = state.Index;
            var workspace = StationCellMeshWorkspace.Create(BuildMeshInput(prevIndex));
            workspace.MeshAll();

            var targetUv = StationBlockAxis.AxisAddress(axis, 3, 2, 0);
            var targetKey = new StationGroundFaceKey("bottom", axis, targetUv.X, targetUv.Y);

            // 1. Paint one derived ground face via StationLocalEdit.TryApplyCells.
            var paintPatch = new StationCellPatch();
            paintPatch.AddGroundFace(targetKey, "ceil.metal-strips");
            var paintedLocal = StationLocalEdit.TryApplyCells(state, paintPatch, "test-paint", out var code);
            Assert.IsNotNull(paintedLocal, code);
            var nextDoc = paintedLocal.Document;
            var nextIndex = paintedLocal.Index;
            var delta = paintedLocal.LocalDelta;
            Assert.AreEqual(0, delta.ChangedCells.Count);
            Assert.AreEqual(0, delta.RemovedCells.Count);
            Assert.AreEqual(1, delta.ChangedGroundFaces.Count);
            Assert.AreSame(prevIndex.GroundFaceField, nextIndex.GroundFaceField,
                "Pure ground-face paint must reuse GroundFaceField in O(1)");

            var staged = workspace.StageDocumentDelta(nextDoc, nextIndex, delta, prevIndex);
            Assert.Greater(staged.RebuiltChunkCount, 0);
            Assert.LessOrEqual(staged.RebuiltChunkCount, 4, "Local ground-face paint must only remesh nearby ground chunk(s)");
            bool foundPaintedFace = staged.GroupsByChunk.Values
                .SelectMany(list => list)
                .SelectMany(g => g.LocalFaces ?? Array.Empty<StationCellFaceRecord>())
                .Any(f => f.HasGroundFace && f.GroundFaceKey == targetKey && f.FinishId == "ceil.metal-strips");
            Assert.IsTrue(foundPaintedFace, "Incremental workspace chunk rebuild must emit the newly painted ground-face tile");
            staged.Commit();

            // 2. Inverse delta undo restores original GroundFaces cleanly.
            var undoDelta = StationLocalEdit.BuildInverseDelta(prevIndex, nextIndex, delta);
            Assert.AreEqual(1, undoDelta.RemovedGroundFaces.Count);
            Assert.AreEqual(targetKey, undoDelta.RemovedGroundFaces[0]);
            var undoStaged = workspace.StageDocumentDelta(state.Document, prevIndex, undoDelta, nextIndex);
            bool clearedFace = undoStaged.GroupsByChunk.Values
                .SelectMany(list => list)
                .SelectMany(g => g.LocalFaces ?? Array.Empty<StationCellFaceRecord>())
                .Any(f => f.HasGroundFace && f.GroundFaceKey == targetKey && f.FinishId == StationFinishIds.DefaultMaterial);
            Assert.IsTrue(clearedFace, "Undo delta must restore bare concrete finish in workspace");
            undoStaged.Commit();

            // 3. Adding an interior 29° B1 wall at z = -4 over existing 29° floor reuses GroundFaceField.
            var interiorWall = StationBlockAxis.AxisAddress(axis, 2, 2, -4);
            var wallPatch = StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(prevIndex),
                new[] { new StationCellKey(interiorWall.X, interiorWall.Y, -4) }, axis);
            var wallLocal = StationLocalEdit.TryApplyCells(state, wallPatch, "test-wall", out code);
            Assert.IsNotNull(wallLocal, code);
            Assert.AreSame(prevIndex.GroundFaceField, wallLocal.Index.GroundFaceField,
                "Editing a 29° B1 cell shadowed by an existing 29° floor must reuse GroundFaceField");
        }

        [Test]
        public void TianheParkSaveGroundFacesBuildCleanlyIfPresent() {
            const string path = @"C:\Users\ericp\Downloads\天河公园.metro.json";
            if (!File.Exists(path)) {
                Assert.Pass("Local Tianhe Park save not present on this machine.");
                return;
            }
            var read = StationDocumentReader.Read(File.ReadAllText(path), StationSource.None);
            var field = read.Index.GroundFaceField;
            Assert.IsNotNull(field, "Tianhe Park must derive GroundFaceField for its 29° Ln13 concourse");
            Assert.IsNotNull(field.Bottom, "Tianhe Park must derive bottom 0 m ceiling tiles");
            Assert.Greater(field.Bottom.Tiles.Length, 1000, "Tianhe Park Ln13 29° concourse must produce >1000 derived ceiling tiles");

            var snap = StationPaintSnapshot.FromIndex(read.Index);
            var sample = field.Bottom.Tiles.FirstOrDefault(t => t.Axis == 29 && StationFinishEdits.GroundFacePresent(snap, t.Key));
            Assert.IsNotNull(sample, "Tianhe Park must have exposed 29° ceiling tiles");
            var cells = StationFinishEdits.FloodRegion(snap, new StationCellKey((int)Math.Floor(sample.Cx), (int)Math.Floor(sample.Cy), 0),
                StationFace.Bottom, out var overLimit, out var gfRegion, anchorGroundFace: sample.Key);
            Assert.IsFalse(overLimit, "Tianhe Park 29° ceiling flood must stay bounded inside station walls");
            Assert.Greater(gfRegion.Count, 100, "Tianhe Park 29° ceiling flood must cover the concourse ceiling");
        }
    }
}

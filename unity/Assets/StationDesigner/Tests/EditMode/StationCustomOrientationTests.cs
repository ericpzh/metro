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
    /// Direct C# EditMode port of <c>game/test/custom-orientation.test.mjs</c>:
    /// verifies full 45° and cross-angle parity across cell meshing/AO/cut-shapes, watertight
    /// multi-angle joins, auto-walls, paint surface/volume, roof paint, all 16 wall-mounted
    /// families, fences/tactiles/noise barriers/curtains/doors/floor-marks/hangers/outdoor
    /// surfaces/SAT OBB collisions, contact shadows, walking graph &amp; angled gates,
    /// activities/staff/CCTV, Walk Mode wall-sliding, audio occluder, night lights, and save/load.
    /// </summary>
    public sealed class StationCustomOrientationTests {
        static string BlankJson(JArray cells = null, JArray modules = null, JArray lines = null) {
            return new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "CustomOrientation",
                ["nameEn"] = "CustomOrientation",
                ["city"] = "guangzhou",
                ["seed"] = 1,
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

        static JObject OrientedModJson(string id, string type, int x, int y, int z, int axis,
            int rot = 0, int w = 1, int d = 1, JObject cfg = null) {
            StationBlockAxis.OrientedModuleAnchor(x, y, axis, out bool hasOff, out double ox, out double oy, out int outAxis);
            var obj = new JObject {
                ["id"] = id, ["type"] = type, ["x"] = x, ["y"] = y, ["z"] = z,
                ["rot"] = rot, ["w"] = w, ["d"] = d, ["cfg"] = cfg ?? new JObject(),
            };
            if (outAxis != 0) obj["axis"] = outAxis;
            if (hasOff) obj["railOffset"] = new JArray(ox, oy);
            return obj;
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

        static int CountTris(StationCellMeshResult mesh, Func<Vector3, bool> pred) {
            int count = 0;
            foreach (var grp in mesh.Groups) {
                if (grp.Indices == null || grp.Normals == null) continue;
                for (int i = 0; i < grp.Indices.Length; i += 3) {
                    if (pred(grp.Normals[grp.Indices[i]])) count++;
                }
            }
            return count;
        }

        static double TriArea(StationCellMeshResult mesh, Func<Vector3, bool> pred) {
            double area = 0;
            foreach (var grp in mesh.Groups) {
                if (grp.Indices == null || grp.Normals == null || grp.Positions == null) continue;
                for (int i = 0; i < grp.Indices.Length; i += 3) {
                    int ia = grp.Indices[i], ib = grp.Indices[i + 1], ic = grp.Indices[i + 2];
                    if (!pred(grp.Normals[ia])) continue;
                    var a = grp.Positions[ia];
                    var b = grp.Positions[ib];
                    var c = grp.Positions[ic];
                    area += Vector3.Cross(b - a, c - a).magnitude * 0.5;
                }
            }
            return area;
        }

        [Test]
        public void FortyFiveDegreeBlocksMatchZeroDegreeGeometryZeroInternalFacesOrientedAoAndAllCutShapes() {
            const int z = -5;
            var blank = Blank();
            var floor0 = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), SlabRun(0, 0, 3, 3, z, 0), 0));
            var floor45 = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), SlabRun(0, 0, 3, 3, z, 45), 45));

            var mesh0 = StationCellMesher.Mesh(MeshInputFor(floor0.Document.Cells));
            var mesh45 = StationCellMesher.Mesh(MeshInputFor(floor45.Document.Cells));

            int side0 = CountTris(mesh0, n => Math.Abs(n.z) < 0.5f);
            int side45 = CountTris(mesh45, n => Math.Abs(n.z) < 0.5f);
            double top0 = TriArea(mesh0, n => n.z > 0.5f);
            double top45 = TriArea(mesh45, n => n.z > 0.5f);

            Assert.AreEqual(32, side0, "0° 4×4 slab perimeter side tris");
            Assert.AreEqual(32, side45, "45° 4×4 slab must emit zero internal side faces");
            Assert.Less(Math.Abs(top45 - top0), 1e-4);
            Assert.Less(Math.Abs(top45 - 16.0), 1e-4);

            // Oriented AO parity on a 3×3 corner room
            StationReadResult BuildCornerRoom(int angle) {
                var coords = new List<StationCellKey>();
                coords.AddRange(SlabRun(0, 0, 2, 2, z, angle));
                coords.AddRange(SlabRun(0, -1, 2, -1, z + 1, angle));
                coords.AddRange(SlabRun(-1, 0, -1, 2, z + 1, angle));
                return Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), coords, angle));
            }
            float MinTopAo(StationCellMeshResult m) {
                float min = 1f;
                foreach (var g in m.Groups) {
                    if (g.Colors == null || g.Normals == null) continue;
                    for (int i = 0; i < g.Normals.Length; i++) {
                        if (g.Normals[i].z <= 0.5f) continue;
                        if (g.Colors[i].r < min) min = g.Colors[i].r;
                    }
                }
                return min;
            }
            var r0 = StationCellMesher.Mesh(MeshInputFor(BuildCornerRoom(0).Document.Cells));
            var r45 = StationCellMesher.Mesh(MeshInputFor(BuildCornerRoom(45).Document.Cells));
            float ao0 = MinTopAo(r0);
            float ao45 = MinTopAo(r45);
            Assert.Less(ao0, 0.95f, "0° corner floor has AO darkening");
            Assert.Less(Math.Abs(ao45 - ao0), 0.02f, $"45° oriented AO ({ao45}) should match 0° ({ao0})");

            // All 8 cut shapes mesh cleanly at 30° and 45°
            var shapeTags = new[] {
                "half-wall:w", "half-corner:n", "half-wall:cx", "half-corner:c",
                "cuts:1", "tri-plan:w", "tri-upper:s", "tri-lower:n",
            };
            foreach (int angle in new[] { 30, 45 }) {
                foreach (var tag in shapeTags) {
                    var cells = new JArray {
                        new JObject {
                            ["x"] = 2, ["y"] = 2, ["z"] = z, ["fill"] = "solid",
                            ["axis"] = angle,
                            ["plan"] = new JArray(StationBlockAxis.OrientedCellPlan(2, 2, z, angle)),
                            ["tags"] = new JArray(tag),
                        },
                    };
                    var read = Blank(cells);
                    var m = StationCellMesher.Mesh(MeshInputFor(read.Document.Cells));
                    int tris = CountTris(m, _ => true);
                    Assert.GreaterOrEqual(tris, 4, $"cut shape {tag} at {angle}° emitted {tris} tris");
                }
            }
        }

        [Test]
        public void MultiAngleJoinsLeaveNoEmptyGhostCellsNoSeamGapsAndNoCrossAngleFloorHoles() {
            const int z = -5;
            var blank = Blank();
            var c0 = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), SlabRun(-4, -2, 4, 2, z, 0), 0));
            var c1 = Apply(c0, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(c0.Index), SlabRun(-4, -2, 4, 2, z, 30), 30));
            var c2 = Apply(c1, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(c1.Index), SlabRun(-4, -2, 4, 2, z, 60), 60));
            Assert.IsTrue(c2.Document.Cells.All(c => c.Patches == null || c.Patches.Length > 0),
                "no zero-area empty-patch ghost cells survive 3-way join");

            // Watertight 0° + 45° horizontal seam: zero leaked internal vertical faces
            var a0 = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), SlabRun(-5, -1, 0, 1, z, 0), 0));
            var joined = Apply(a0, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(a0.Index), SlabRun(-1, -1, 5, 1, z, 45), 45));
            Assert.IsTrue(joined.Document.Cells.All(c => c.Patches == null || c.Patches.Length > 0));
            var joinedMesh = StationCellMesher.Mesh(MeshInputFor(joined.Document.Cells));

            foreach (var grp in joinedMesh.Groups) {
                if (grp.Indices == null || grp.Positions == null || grp.Normals == null) continue;
                for (int i = 0; i < grp.Indices.Length; i += 3) {
                    int ia = grp.Indices[i], ib = grp.Indices[i + 1], ic = grp.Indices[i + 2];
                    if (Math.Abs(grp.Normals[ia].z) > 0.5f) continue;
                    double mx = (grp.Positions[ia].x + grp.Positions[ib].x + grp.Positions[ic].x) / 3.0 + grp.Normals[ia].x * 0.02;
                    double my = (grp.Positions[ia].y + grp.Positions[ib].y + grp.Positions[ic].y) / 3.0 + grp.Normals[ia].y * 0.02;
                    bool insideAny = false;
                    foreach (var cell in joined.Document.Cells) {
                        foreach (var poly in StationCellPlans.CellWorldPolygons(cell)) {
                            if (StationBlockPlans.PointInPolygon(mx, my, poly, 1e-4)) { insideAny = true; break; }
                        }
                        if (insideAny) break;
                    }
                    Assert.IsFalse(insideAny, $"internal vertical face leaked inside 0/45 join at ({mx:F2}, {my:F2})");
                }
            }

            // Vertical cross-angle join: 45° wall standing on 0° 5×5 floor retains exact 25 m² combined top area
            var floor = Apply(blank, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(blank.Index), SlabRun(-2, -2, 2, 2, z, 0), 0));
            var withWall = Apply(floor, StationCellPlanner.PlanAddCells(
                StationCellEditWorld.Build(floor.Index), new[] { new StationCellKey(0, 0, z + 1) }, 45));
            var stackMesh = StationCellMesher.Mesh(MeshInputFor(withWall.Document.Cells));
            double topArea = TriArea(stackMesh, n => n.z > 0.5f);
            Assert.Less(Math.Abs(topArea - 25.0), 1e-3,
                $"0° 5×5 floor under 45° wall must keep exact 25 m² combined top area (got {topArea})");
        }

        [Test]
        public void AutoWallsPaintSurfaceVolumeRoofPaintAndMovePreserveCustomOrientations() {
            const int z = -5;
            var empty = Blank();

            var floor45Coords = SlabRun(0, 0, 4, 4, z, 45);
            var planned = StationCellPlanner.PlannedAutoWalls(StationCellEditWorld.Build(empty.Index), floor45Coords, 5, axis: 45);
            Assert.Greater(planned.Count, 0, "45° floor plans auto-wall columns");

            var withRoom45 = Apply(empty, StationCellPlanner.PlanAutoFloor(StationCellEditWorld.Build(empty.Index), floor45Coords, 45));
            var walls45 = withRoom45.Document.Cells.Where(c => c.Z > z && c.HasTag("auto-wall")).ToList();
            Assert.Greater(walls45.Count, 0, "PlanAutoFloor raises oriented auto-walls");
            Assert.IsTrue(walls45.All(c => c.Axis == 45 && c.HasPlan), "auto-walls inherit 45° axis and plan");

            // Joining a 0° room onto the 45° room dissolves shared seam auto-walls so walk graph routes through
            var floor0Coords = SlabRun(-4, 0, 1, 3, z, 0);
            var joined = Apply(withRoom45, StationCellPlanner.PlanAutoFloor(StationCellEditWorld.Build(withRoom45.Index), floor0Coords, 0));
            var sessionDoc = StationSessionProjection.Document(joined.Document, joined.Index);
            var graph = StationWalkGraphBuilder.Build(sessionDoc);
            Assert.IsTrue(graph.TryNodeAtWorld(-2.5, 1.5, z, out int n0));
            var addr22 = StationBlockAxis.AxisAddress(45, 2, 2, z);
            StationBlockAxis.OrientedCellCenter(addr22.X, addr22.Y, 45, out double c45x, out double c45y);
            Assert.IsTrue(graph.TryNodeAtWorld(c45x, c45y, z, out int n45));
            var route = new StationRoutePlanner(graph).Search(n0, n45, new StationRouteNeeds());
            Assert.IsTrue(route.Found && route.Nodes.Length > 2,
                "joined cross-angle rooms must dissolve internal seam auto-walls");

            // Paint surfaceRegion (FloodRegion) flows across 0° <-> 45° join
            var snap = StationPaintSnapshot.FromIndex(joined.Index);
            var seedFloor0 = floor0Coords.First(k => StationFinishEdits.FacePresent(snap, k, StationFace.Top));
            var flooded = StationFinishEdits.FloodRegion(snap, seedFloor0, StationFace.Top);
            bool reached45 = flooded.Any(k => joined.Index.GetCell(k)?.Axis == 45);
            Assert.IsTrue(reached45, "FloodRegion on top floor flows smoothly across 0° <-> 45° join");

            // VolumeFaces on 2×2×2 45° cuboid
            var cubeCoords = new List<StationCellKey>();
            cubeCoords.AddRange(SlabRun(10, 10, 11, 11, z, 45));
            cubeCoords.AddRange(SlabRun(10, 10, 11, 11, z + 1, 45));
            var cube = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), cubeCoords, 45));
            var vol = StationFinishEdits.VolumeFaces(StationPaintSnapshot.FromIndex(cube.Index), cubeCoords[0]);
            Assert.GreaterOrEqual(vol.Count, 16, $"VolumeFaces on 2×2×2 45° cuboid got {vol.Count}");

            // RoofPaint connects adjacent 45° roofs
            var r0 = StationBlockAxis.AxisAddress(45, 0, 0, z);
            var r1 = StationBlockAxis.AxisAddress(45, 1, 0, z);
            var roofRead = Blank(modules: new JArray {
                OrientedModJson("r1", "roof", r0.X, r0.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "plate" }),
                OrientedModJson("r2", "roof", r1.X, r1.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "plate" }),
            });
            var roofs = roofRead.Document.Modules;
            Assert.AreEqual(2, StationRoofRules.ConnectedRoofs(roofs, roofs[0]).Count, "ConnectedRoofs traverses 45° roofs");
            Assert.AreEqual(2, StationRoofRules.RoofsInRect(roofs, roofs[0], (r0.X, r0.Y), (r1.X, r1.Y)).Count, "RoofsInRect includes 45° roofs");

            // Moving an oriented module preserves Axis and recomputes exact OrientedModuleAnchor RailOffset
            var floor45 = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), SlabRun(-2, -2, 3, 3, z, 45), 45));
            var benchJson = OrientedModJson("b1", "bench", r0.X, r0.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "steel" });
            var withBench = Blank(
                cells: (JArray)JObject.Parse(floor45.Document.NormalizedJson)["static"]["cells"],
                modules: new JArray { benchJson });
            StationBlockAxis.OrientedCellCenter(r1.X, r1.Y, 45, out double tx, out double ty);
            var movePlan = StationModulePlacement.Resolve(withBench.Index, new StationPlacementRequest {
                ToolType = "bench",
                Carried = withBench.Index.GetModule("b1"),
                CarriedRotation = 0,
                Axis = 45,
                Rotation = 1,
                Hit = new StationPlacementHit(r1.X, r1.Y, z, r1.X, r1.Y, z + 1, true, new StationPoint(tx, ty, z + 1), z + 1),
            });
            Assert.IsTrue(movePlan.Ok, "moving 45° bench should succeed: " + movePlan.Reason);
            Assert.AreEqual(45, movePlan.Candidate.Axis);
            Assert.AreEqual(1, movePlan.Candidate.Rotation);
            StationBlockAxis.OrientedModuleAnchor(r1.X, r1.Y, 45, out _, out double ex, out double ey, out _);
            Assert.Less(Math.Abs(movePlan.Candidate.RailOffsetX - ex), 1e-6);
            Assert.Less(Math.Abs(movePlan.Candidate.RailOffsetY - ey), 1e-6);
        }

        [Test]
        public void AllWallMountedFamiliesSnapFlushOnto45DegWallsAndPillarCalligraphyInheritsAxis() {
            const int z = 5;
            var empty = Blank();
            var coords = new List<StationCellKey>();
            coords.AddRange(SlabRun(-3, -3, 3, 3, z, 45));
            for (int dz = 1; dz <= 4; dz++) coords.AddRange(SlabRun(-2, 0, 2, 0, z + dz, 45));
            var built = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), coords, 45));

            var wallCenter = StationBlockAxis.AxisAddress(45, 0, 0, z + 2);
            var backing = built.Index.GetCell(wallCenter.X, wallCenter.Y, wallCenter.Z);
            Assert.IsNotNull(backing);
            Assert.IsTrue(backing.HasPlan, "45° backing wall cell has plan");

            StationBlockAxis.OrientedCellCenter(backing.X, backing.Y, 45, out double cx, out double cy);
            double rad = 45.0 * StationBlockAxis.DegToRad;
            double nx = Math.Sin(rad), ny = -Math.Cos(rad);
            var hitPoint = new StationPoint(cx + nx * 0.5, cy + ny * 0.5, z + 2.5);
            int placeX = backing.X + (int)Math.Round(nx);
            int placeY = backing.Y + (int)Math.Round(ny);
            var wallHit = new StationPlacementHit(backing.X, backing.Y, backing.Z, placeX, placeY, backing.Z, true, hitPoint, z + 3);

            // All 15 wall-mounted families via StationModulePlacement.Resolve
            var wallPalettes = new[] {
                "sign-wall", "billboard", "calligraphy-standard", "linemap-wall",
                "monitor-wall", "glass-wall", "mirror", "light-wall", "light-spot",
                "exit-light-wall-left", "ac-unit-compact", "urinal", "tunnel-wall-light",
                "tvm-recharge-wall", "exit-doorway-2",
            };
            foreach (var palette in wallPalettes) {
                var plan = StationModulePlacement.Resolve(built.Index, new StationPlacementRequest {
                    ToolType = palette,
                    Axis = 45,
                    Rotation = 0,
                    Hit = wallHit,
                });
                Assert.IsTrue(plan.Ok, $"{palette} must place cleanly on a 45° wall (got {plan.Reason})");
                var rec = StationModulePlacement.ToRecord(plan.Candidate);
                Assert.IsTrue(StationBracketFaces.TryWallFace(rec.Config, out var wf), $"{palette} must produce wallFace");
                double mod90 = ((wf.Turn * 90.0 % 90.0) + 90.0) % 90.0;
                Assert.Less(Math.Abs(mod90 - 45.0), 1.0, $"{palette} wallFace turn should align to 45° (got {wf.Turn * 90.0}°)");

                // Verify ModulePlacement.Rotation matches wallFace turn without double rotation
                var q = ModulePlacement.Rotation(rec.Facts);
                float expectedYawDeg = (float)(-wf.Turn * 90.0);
                float diff = Mathf.Abs(Mathf.DeltaAngle(q.eulerAngles.y, expectedYawDeg));
                Assert.Less(diff, 0.5f, $"{palette} Unity yaw must match wallFace turn without double rotation");
            }

            // Bracket sign on 45° wall
            var bracketPlan = StationModulePlacement.Resolve(built.Index, new StationPlacementRequest {
                ToolType = "sign-bracket",
                Axis = 45,
                Rotation = 0,
                Hit = wallHit,
            });
            Assert.IsTrue(bracketPlan.Ok, "sign-bracket must place cleanly on 45° wall: " + bracketPlan.Reason);
            var bracketRec = StationModulePlacement.ToRecord(bracketPlan.Candidate);
            Assert.IsTrue(StationBracketFaces.TryPose(bracketRec.Config, out var bf));
            Assert.IsTrue(StationBracketFaces.Supported(backing, bf), "BracketFaces.Supported accepts 45° wall");

            // Low-level Snap & SnapWallFace directly on 45° backing cell
            Assert.IsTrue(StationBracketFaces.Snap(backing, wallHit, out _));
            Assert.IsTrue(StationBracketFaces.SnapWallFace(built.Index, backing, wallHit,
                new StationBracketFaces.WallFaceSpec(0.4, 0.08, z + 2, z + 3, 0, true), out _));

            // Calligraphy on a 45° thick pillar inherits pillar's 45° axis
            var pAddr = StationBlockAxis.AxisAddress(45, 0, -2, z);
            var pillarJson = OrientedModJson("p45", "pillar", pAddr.X, pAddr.Y, z, 45, 0, 1, 1,
                new JObject { ["size"] = "thick", ["height"] = 4 });
            var withPillar = Blank(
                cells: (JArray)JObject.Parse(built.Document.NormalizedJson)["static"]["cells"],
                modules: new JArray { pillarJson });
            StationBlockAxis.OrientedCellCenter(pAddr.X, pAddr.Y, 45, out double pcx, out double pcy);
            var pPt = new StationPoint(pcx + nx * 0.48, pcy + ny * 0.48, z + 1.5);
            var calPlan = StationModulePlacement.Resolve(withPillar.Index, new StationPlacementRequest {
                ToolType = "calligraphy-standard",
                CalligraphyAxis = "v",
                TargetModuleId = "p45",
                ModulePoint = pPt,
                Hit = StationPlacementHit.FromNormal(pPt, new StationPoint(nx, ny, 0), true),
            });
            Assert.IsTrue(calPlan.Ok, "calligraphy on 45° pillar should succeed: " + calPlan.Reason);
            Assert.AreEqual("p45", calPlan.Candidate.Text("pillarId"));
            Assert.AreEqual(45, calPlan.Candidate.Axis, "calligraphy on 45° pillar inherits 45° axis");
        }

        [Test]
        public void PropsDecorFencesTactilesCurtainsFloorMarksHangersSurfacesAndCollisionsWorkAt45Deg() {
            const int z = -5;
            var empty = Blank();
            var floor = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), SlabRun(-4, -4, 6, 4, z, 45), 45));
            var a0 = StationBlockAxis.AxisAddress(45, 0, 0, z);
            var a1 = StationBlockAxis.AxisAddress(45, 1, 0, z);
            var a2 = StationBlockAxis.AxisAddress(45, 0, 1, z);

            // 1. StationModuleAlign.WorldOffset rotates by 45° with invariant magnitude
            double alignDy = StationModuleAlign.DeltaY("tvm", "", "", "", false, "center");
            StationModuleAlign.WorldOffset(0.0, alignDy, out double o0x, out double o0y);
            StationModuleAlign.WorldOffset(0.5, alignDy, out double o45x, out double o45y);
            double len0 = Math.Sqrt(o0x * o0x + o0y * o0y);
            Assert.Greater(len0, 0.05);
            Assert.Less(Math.Abs(Math.Sqrt(o45x * o45x + o45y * o45y) - len0), 1e-6);
            double expectedAngle = Math.Atan2(o0y, o0x) + Math.PI / 4.0;
            Assert.Less(Math.Abs(Math.Atan2(o45y, o45x) - expectedAngle), 1e-5);

            // 2. 45° fences form an L-corner & dependency invalidation rebuilds neighbor
            var f0j = OrientedModJson("f0", "fence", a0.X, a0.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "glass" });
            var f1j = OrientedModJson("f1", "fence", a1.X, a1.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "glass" });
            var f2j = OrientedModJson("f2", "fence", a2.X, a2.Y, z, 45, 1, 1, 1, new JObject { ["variant"] = "glass" });
            var fenceDoc = Blank(modules: new JArray { f0j, f1j, f2j });
            var fIdx = StationFenceConnections.ForDocument(fenceDoc.Document);
            var f0Facts = fenceDoc.Index.GetModule("f0").Facts;
            fIdx.Sides(f0Facts, out bool east, out bool west, out bool north, out bool south);
            Assert.IsTrue(east, "45° fence connects east along +u");
            Assert.IsTrue(north, "45° fence connects north along +v");
            Assert.IsFalse(west);
            Assert.IsFalse(south);

            var beforeDoc = Blank(modules: new JArray { f0j }).Document;
            var afterDoc = Blank(modules: new JArray { f0j, f1j }).Document;
            var affected = StationConnectionDependencies.Affected(beforeDoc, afterDoc);
            CollectionAssert.Contains(affected, "f0", "adding adjacent 45° fence invalidates f0");

            // 3. 45° tactile tiles connect L-corner arms
            var tacDoc = Blank(modules: new JArray {
                OrientedModJson("tac0", "tactile", a0.X, a0.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "warning" }),
                OrientedModJson("tac1", "tactile", a1.X, a1.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "warning-strip" }),
                OrientedModJson("tac2", "tactile", a2.X, a2.Y, z, 45, 1, 1, 1, new JObject { ["variant"] = "warning-strip" }),
            });
            var tacFacts = tacDoc.Document.Modules.Select(m => m.Facts).ToList();
            var arms = StationTactileArms.Arms(tacFacts[0], tacFacts);
            Assert.GreaterOrEqual(arms.Count, 2, "45° tactile corner emits connected arm ribs");

            // 4. Noise barriers align and suppress inner cap at 45°
            var nbDoc = Blank(modules: new JArray {
                OrientedModJson("nb0", "fence", a0.X, a0.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "sound-barrier" }),
                OrientedModJson("nb1", "fence", a1.X, a1.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "sound-barrier" }),
            });
            var nbF0 = nbDoc.Index.GetModule("nb0").Facts;
            var nbF1 = nbDoc.Index.GetModule("nb1").Facts;
            Assert.IsTrue(StationFenceConnections.IsNoiseBarrierAligned(nbF0, nbF1));
            StationFenceConnections.ForDocument(nbDoc.Document).NoiseBarrierCaps(nbF0, out bool capStart, out bool capEnd);
            Assert.IsTrue(capStart);
            Assert.IsFalse(capEnd, "45° noise barrier suppresses shared inner end cap");

            // 5. Curtain + door snap + stacked curtain at 45°
            var floorCellsJson = (JArray)JObject.Parse(floor.Document.NormalizedJson)["static"]["cells"];
            var g1Json = OrientedModJson("g1", "glass", a0.X, a0.Y, z, 45, 0, 3, 1,
                new JObject { ["variant"] = "curtain", ["curtainHeight"] = 3 });
            var curtainDoc = Blank(cells: floorCellsJson, modules: new JArray { g1Json });
            StationBlockAxis.OrientedCellCenter(a1.X, a1.Y, 45, out double a1cx, out double a1cy);
            var doorPlan = StationModulePlacement.Resolve(curtainDoc.Index, new StationPlacementRequest {
                ToolType = "door-glass",
                TargetModuleId = "g1",
                Axis = 45,
                Rotation = 1,
                Hit = new StationPlacementHit(a1.X, a1.Y, z, a1.X, a1.Y, z + 1, true, new StationPoint(a1cx, a1cy, z + 1), z + 1),
            });
            Assert.IsTrue(doorPlan.Ok, "door snaps to 45° glass curtain: " + doorPlan.Reason);
            Assert.AreEqual(45, doorPlan.Candidate.Axis);

            StationBlockAxis.OrientedCellCenter(a0.X, a0.Y, 45, out double a0cx, out double a0cy);
            var stackPlan = StationModulePlacement.Resolve(curtainDoc.Index, new StationPlacementRequest {
                ToolType = "curtain-wall",
                TargetModuleId = "g1",
                Width = 3,
                CurtainHeight = 2,
                Axis = 45,
                Rotation = 0,
                Hit = new StationPlacementHit(a0.X, a0.Y, z + 3, a0.X, a0.Y, z + 4, true, new StationPoint(a0cx, a0cy, z + 4), z + 4),
            });
            Assert.IsTrue(stackPlan.Ok, "stacked curtain snaps onto 45° curtain: " + stackPlan.Reason);
            Assert.AreEqual(z + 3, stackPlan.Candidate.Z);
            Assert.AreEqual(45, stackPlan.Candidate.Axis);

            // 6. Floor mark doorways on 45° PSD
            var lineJson = new JObject {
                ["id"] = "L1", ["name"] = "Line 1", ["colour"] = "#1b6fd6",
                ["stock"] = "B", ["cars"] = 4, ["headway"] = 180,
            };
            var psdDoc = Blank(
                cells: floorCellsJson,
                lines: new JArray { lineJson },
                modules: new JArray {
                    new JObject {
                        ["id"] = "tr45", ["type"] = "track", ["x"] = 0, ["y"] = 0, ["z"] = z,
                        ["w"] = 40, ["d"] = 3, ["rot"] = 45.0 / 90.0,
                        ["cfg"] = new JObject { ["line"] = "L1", ["dir"] = "up", ["power"] = "third-rail" },
                    },
                    new JObject {
                        ["id"] = "psd45", ["type"] = "platform-edge", ["x"] = 0, ["y"] = 0, ["z"] = z,
                        ["w"] = 40, ["rot"] = 45.0 / 90.0,
                        ["cfg"] = new JObject { ["name"] = "P1", ["line"] = "L1", ["dir"] = "up", ["side"] = "left", ["from"] = "tr45" },
                    },
                });
            var doorways = StationPlatformDoorways.CollectDoorways(psdDoc.Index, z);
            Assert.Greater(doorways.Count, 4, "45° PSD exposes multiple doorways");
            var probeDoor = doorways[0];
            var markRec = Blank(modules: new JArray {
                new JObject {
                    ["id"] = "fm1", ["type"] = "floor-mark",
                    ["x"] = (int)Math.Floor(probeDoor.MarkX), ["y"] = (int)Math.Floor(probeDoor.MarkY), ["z"] = z,
                    ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "boarding" },
                },
            }).Document.Modules[0];
            Assert.IsTrue(StationPlatformDoorways.TryNearest(markRec, doorways, out var matched),
                "boarding mark snaps to angled 45° PSD doorway");
            Assert.AreEqual(45, StationBlockAxis.AxisDegrees(matched.ExactMarkRotation * 90.0));

            // 7. 45° hanger supports 45° ceiling sign
            var hangerDoc = Blank(modules: new JArray {
                OrientedModJson("h45", "hanger", a0.X, a0.Y, z, 45, 0, 3, 1, new JObject { ["mount"] = "post" }),
                OrientedModJson("s45", "sign", a1.X, a1.Y, z, 45, 0, 1, 1, new JObject { ["mount"] = "ceiling" }),
            });
            Assert.IsTrue(StationModulePlacement.HangerSupports(
                hangerDoc.Index.GetModule("h45"), hangerDoc.Index.GetModule("s45")),
                "45° hanger supports 45° ceiling sign");

            // 8. Outdoor surfaces commit adjacent 45° sidewalks cleanly with axis=45
            var s0 = StationBlockAxis.AxisAddress(45, 0, 0, 0);
            var s1 = StationBlockAxis.AxisAddress(45, 1, 0, 0);
            var surfDoc = Blank();
            var surfPlan = StationSurfacePlanner.Plan(surfDoc.Index, StationCellEditWorld.Build(surfDoc.Index),
                new[] { new StationCellKey(s0.X, s0.Y, 0), new StationCellKey(s1.X, s1.Y, 0) },
                "sidewalk", 0, false, null, false, 45);
            Assert.AreEqual(2, surfPlan.Accepted.Count, "both adjacent 45° sidewalks accepted");
            var surfCommitted = Apply(surfDoc, surfPlan.ToPatch());
            var sidewalks = surfCommitted.Document.Modules.Where(m => m.Type == "sidewalk").ToList();
            Assert.AreEqual(2, sidewalks.Count);
            Assert.IsTrue(sidewalks.All(m => m.Axis == 45));

            // 9. Adjacent 45° fare gates beside a 45° wall pass SAT OBB collision; duplicate refuses as occupied
            var withWall = Apply(floor, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(floor.Index), SlabRun(0, -1, 2, -1, z + 1, 45), 45));
            var wallCellsJson = (JArray)JObject.Parse(withWall.Document.NormalizedJson)["static"]["cells"];
            var gateADoc = Blank(cells: wallCellsJson, modules: new JArray {
                OrientedModJson("ga", "gate", a0.X, a0.Y, z, 45, 0, 1, 1, new JObject { ["dir"] = "both", ["door"] = "lane" }),
            });
            var gateBPlan = StationModulePlacement.Resolve(gateADoc.Index, new StationPlacementRequest {
                ToolType = "gate",
                Axis = 45,
                Rotation = 0,
                Hit = new StationPlacementHit(a1.X, a1.Y, z, a1.X, a1.Y, z + 1, true, new StationPoint(a1cx, a1cy, z + 1), z + 1),
            });
            Assert.IsTrue(gateBPlan.Ok, "adjacent 45° gate beside 45° wall has zero false AABB collision: " + gateBPlan.Reason);

            var gateDupPlan = StationModulePlacement.Resolve(gateADoc.Index, new StationPlacementRequest {
                ToolType = "gate",
                Axis = 45,
                Rotation = 0,
                Hit = new StationPlacementHit(a0.X, a0.Y, z, a0.X, a0.Y, z + 1, true, new StationPoint(a0cx, a0cy, z + 1), z + 1),
            });
            Assert.IsFalse(gateDupPlan.Ok);
            Assert.AreEqual("occupied", gateDupPlan.Reason);

            // 10. Contact shadow matrix rotates cleanly at 45° matching 0° scale (zero AABB bloat)
            var shadowDoc = Blank(cells: floorCellsJson, modules: new JArray {
                OrientedModJson("b0", "bench", 0, 0, z, 0, 0, 2, 1, new JObject { ["variant"] = "steel-2" }),
                OrientedModJson("b45", "bench", a0.X, a0.Y, z, 45, 0, 2, 1, new JObject { ["variant"] = "steel-2" }),
            });
            var m0 = StationContactShadowRules.ComputeBlobMatrix(shadowDoc.Index.GetModule("b0"), null, out _);
            var m45 = StationContactShadowRules.ComputeBlobMatrix(shadowDoc.Index.GetModule("b45"), null, out _);
            Vector3 scale0 = new Vector3(m0.GetColumn(0).magnitude, m0.GetColumn(1).magnitude, m0.GetColumn(2).magnitude);
            Vector3 scale45 = new Vector3(m45.GetColumn(0).magnitude, m45.GetColumn(1).magnitude, m45.GetColumn(2).magnitude);
            Assert.Less(Mathf.Abs(scale45.x - scale0.x), 1e-3f, $"45° shadow scale X ({scale45.x}) matches 0° ({scale0.x})");
            Assert.Less(Mathf.Abs(scale45.z - scale0.z), 1e-3f, $"45° shadow scale Z ({scale45.z}) matches 0° ({scale0.z})");
            float dotRight = Vector3.Dot(m0.GetColumn(0).normalized, m45.GetColumn(0).normalized);
            Assert.Less(Mathf.Abs(dotRight - Mathf.Cos(Mathf.PI / 4f)), 1e-3f, "45° contact shadow rotates by 45°");
        }

        [Test]
        public void WalkGraphAngledGatesStaffActivitiesWalkModeCctvAudioLightsAndSaveLoadWorkAt45Deg() {
            const int z = -5;
            var empty = Blank();
            var f0 = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), SlabRun(-5, -2, 0, 2, z, 0), 0));
            var joined = Apply(f0, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(f0.Index), SlabRun(0, -2, 6, 2, z, 45), 45));

            var gA = StationBlockAxis.AxisAddress(45, 3, 0, z);
            var bA = StationBlockAxis.AxisAddress(45, 5, 1, z);
            var dA = StationBlockAxis.AxisAddress(45, 5, -1, z);
            var cellsJson = (JArray)JObject.Parse(joined.Document.NormalizedJson)["static"]["cells"];
            var modulesJson = new JArray {
                OrientedModJson("gate45", "gate", gA.X, gA.Y, z, 45, 0, 1, 1, new JObject { ["dir"] = "in", ["door"] = "lane" }),
                OrientedModJson("bench45", "bench", bA.X, bA.Y, z, 45, 0, 2, 1, new JObject { ["variant"] = "steel-2" }),
                OrientedModJson("desk45", "desk", dA.X, dA.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "office" }),
                OrientedModJson("cctv45", "cctv", dA.X, dA.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "bullet" }),
                new JObject {
                    ["id"] = "t45", ["type"] = "track", ["x"] = 12, ["y"] = 12, ["z"] = z,
                    ["w"] = 12, ["d"] = 3, ["rot"] = 45.0 / 90.0,
                    ["cfg"] = new JObject { ["line"] = "L1", ["dir"] = "up", ["power"] = "third-rail", ["tunnel"] = true },
                },
            };
            var linesJson = new JArray {
                new JObject { ["id"] = "L1", ["name"] = "Line 1", ["colour"] = "#1b6fd6", ["stock"] = "B", ["cars"] = 4, ["headway"] = 180 },
            };
            var data = Blank(cellsJson, modulesJson, linesJson);

            // 1. Walking graph connects 0° hall across seam into 45° hall
            var sessionDoc = StationSessionProjection.Document(data.Document, data.Index);
            var graph = StationWalkGraphBuilder.Build(sessionDoc);
            Assert.IsTrue(graph.TryNodeAtWorld(-3.5, 0.5, z, out int startNode));
            var farAddr = StationBlockAxis.AxisAddress(45, 5, 0, z);
            StationBlockAxis.OrientedCellCenter(farAddr.X, farAddr.Y, 45, out double farX, out double farY);
            Assert.IsTrue(graph.TryNodeAtWorld(farX, farY, z, out int endNode));
            var path = new StationRoutePlanner(graph).Search(startNode, endNode, new StationRouteNeeds());
            Assert.IsTrue(path.Found && path.Nodes.Length > 4,
                "PathFinder routes seamlessly from 0° hall across seam into 45° hall");

            // 2. Angled gate travel direction & outgoing walk edges along forward 45° axis
            double gateRot = data.Index.GetModule("gate45").EffectiveRotation;
            double rad = 45.0 * StationBlockAxis.DegToRad;
            double fx = -Math.Sin(rad), fy = Math.Cos(rad);
            Assert.AreEqual(1, StationWalkGraphBuilder.GatePhysicalDir(gateRot, fx, fy));
            Assert.AreEqual(-1, StationWalkGraphBuilder.GatePhysicalDir(gateRot, -fx, -fy));
            Assert.AreEqual(0, StationWalkGraphBuilder.GatePhysicalDir(gateRot, fy, -fx));

            Assert.IsTrue(graph.NodeIndex.TryGetValue(StationWalkGraph.CellKey(gA.X, gA.Y, z), out int gateNode));
            var gateAdj = graph.AdjTo[gateNode];
            for (int e = 0; e < gateAdj.Length; e++) {
                int nb = gateAdj[e];
                double dot = (graph.NodeX[nb] - graph.NodeX[gateNode]) * fx + (graph.NodeY[nb] - graph.NodeY[gateNode]) * fy;
                Assert.Greater(dot, 0.5, "one-way 45° gate only emits outgoing walk edges along its forward 45° axis");
            }

            // 3. Activities, staff, and CCTV resolve rotated 45° world poses
            var benchFact = sessionDoc.Modules.First(m => m.Id == "bench45");
            var stops = new List<StationActivityStopFact>();
            StationActivityStops.ActivityStopPlaces(benchFact, sessionDoc.Modules, stops);
            Assert.GreaterOrEqual(stops.Count, 2);
            Assert.Less(Math.Abs(stops[0].Yaw - (Math.PI / 2.0 + Math.PI / 4.0)), 1e-4, "45° bench seat yaw matches 45°");

            var staff = StationStaffPlanner.Build(data.Document, data.Index, graph);
            var clerk = staff.FirstOrDefault(p => p.Id == "desk45");
            Assert.IsNotNull(clerk, "office clerk spawns at 45° desk on 45° floor");
            Assert.Less(Math.Abs(clerk.Yaw - (Math.PI / 2.0 + Math.PI / 4.0)), 1e-4, "45° clerk yaw matches 45°");

            var grid = StationLevelGrid.FromDocument(0, 5);
            var camPose = StationCctvCatalog.ComputePose(data.Index.GetModule("cctv45").Facts, data.Index, null, grid);
            Assert.Less(Math.Abs(camPose.Yaw - (-Math.PI / 2.0 + Math.PI / 4.0)), 1e-4, "45° CCTV pose yaw rotates by 45°");

            // 4. Walk Mode crosses 0° <-> 45° join and slides smoothly along a 45° wall
            var w0 = StationBlockAxis.AxisAddress(45, 2, 2, z + 1);
            var w1 = StationBlockAxis.AxisAddress(45, 3, 2, z + 1);
            var w2 = StationBlockAxis.AxisAddress(45, 4, 2, z + 1);
            var walkData = Apply(data, StationCellPlanner.PlanAddCells(
                StationCellEditWorld.Build(data.Index),
                new[] { new StationCellKey(w0.X, w0.Y, w0.Z), new StationCellKey(w1.X, w1.Y, w1.Z), new StationCellKey(w2.X, w2.Y, w2.Z) },
                45));
            var walkWorld = StationWalkWorld.Build(walkData.Document, walkData.Index);
            var drop45 = walkWorld.ValidateDrop(farX, farY, z + 1);
            Assert.IsTrue(drop45.Valid, "Walk Mode drop-in succeeds on 45° floor");

            var sess = new StationWalkSession(walkWorld, -2.5, 0.0, z + 1, 0.0, 0.0);
            for (int i = 0; i < 60; i++) sess.Step(0.05, 1.0, 0.0, false, true);
            Assert.Greater(sess.X, 1.0, $"Walk Mode must walk across 0/45 join (ended at x={sess.X:F2})");

            var nearAddr = StationBlockAxis.AxisAddress(45, 3, 1, z);
            StationBlockAxis.OrientedCellCenter(nearAddr.X, nearAddr.Y, 45, out double nearX, out double nearY);
            var slideSess = new StationWalkSession(walkWorld, nearX, nearY, z + 1, Math.PI / 2.0, 0.0);
            double sx0 = slideSess.X, sy0 = slideSess.Y;
            for (int i = 0; i < 20; i++) slideSess.Step(0.05, 1.0, 0.0, false, true);
            double slideDist = Math.Sqrt((slideSess.X - sx0) * (slideSess.X - sx0) + (slideSess.Y - sy0) * (slideSess.Y - sy0));
            Assert.Greater(slideDist, 0.2, "Walk Mode slides smoothly along a 45° wall instead of snagging");

            // 5. Audio occluder builds safely with angled tunnel track
            var occluder = new StationAudioAcoustics.Occluder(data.Index, 5);
            Assert.IsNotNull(occluder);

            // 6. Night lights collect 45° wall, ceiling, and street lights cleanly
            var lightMods = new JArray {
                OrientedModJson("l45", "light", gA.X, gA.Y, z, 45, 0, 1, 1, new JObject { ["variant"] = "rectangular", ["position"] = 1 }),
                OrientedModJson("sl45", "street-lamp", gA.X, gA.Y, 0, 45, 0, 1, 1, new JObject()),
                new JObject {
                    ["id"] = "wl45", ["type"] = "light", ["x"] = w1.X, ["y"] = w1.Y, ["z"] = z + 1, ["rot"] = 0,
                    ["cfg"] = new JObject {
                        ["variant"] = "wall",
                        ["wallFace"] = new JObject { ["x"] = 0.5, ["y"] = 0.5, ["turn"] = 0.5, ["lift"] = 0.0 },
                    },
                },
            };
            var lightData = Blank(cellsJson, lightMods);
            var camGo = new GameObject("light45 cam", typeof(Camera));
            try {
                StationBlockAxis.OrientedCellCenter(gA.X, gA.Y, 45, out double gcx, out double gcy);
                var cam = camGo.GetComponent<Camera>();
                cam.transform.position = StationCoordinates.Point(new Vector3((float)gcx, (float)gcy, z + 3f));
                using var bulbs = new StationBulbLights();
                using var surfaces = new StationSurfaceLights();
                bulbs.Sync(lightData.Index, z, z + 5, 5, StationCeilingMounts.ForIndex(lightData.Index), true, cam);
                surfaces.Sync(lightData.Index, z, z + 5, 5, StationCeilingMounts.ForIndex(lightData.Index), true, cam);
                Assert.GreaterOrEqual(bulbs.EmitterCount + surfaces.EmitterCount, 1, "45° wall/ceiling lights register emitters");
            } finally {
                UnityEngine.Object.DestroyImmediate(camGo);
            }

            // 7. Save/load round-trip preserves axis, plan, patches, railOffset, wallFace, and exact plan area
            var rtModules = new JArray {
                OrientedModJson("gate45", "gate", gA.X, gA.Y, z, 45, 0, 1, 1, new JObject { ["dir"] = "in", ["door"] = "lane" }),
                OrientedModJson("bench45", "bench", bA.X, bA.Y, z, 45, 0, 2, 1, new JObject { ["variant"] = "steel-2" }),
                new JObject {
                    ["id"] = "wl45", ["type"] = "light", ["x"] = w1.X, ["y"] = w1.Y, ["z"] = z + 1, ["rot"] = 0,
                    ["cfg"] = new JObject {
                        ["variant"] = "wall",
                        ["wallFace"] = new JObject { ["x"] = 0.5, ["y"] = 0.5, ["turn"] = 0.5, ["lift"] = 0.0 },
                    },
                },
            };
            var rtSource = Blank(cellsJson, rtModules);
            var roundTripped = Reload(rtSource, z);
            var savedGate = roundTripped.Index.GetModule("gate45");
            var savedWallLight = roundTripped.Index.GetModule("wl45");
            Assert.AreEqual(45, savedGate.Axis);
            Assert.IsTrue(savedGate.HasRailOffset);
            Assert.IsTrue(StationBracketFaces.TryWallFace(savedWallLight.Config, out var savedWf));
            Assert.AreEqual(0.5, savedWf.Turn, 1e-6);

            Assert.AreEqual(
                joined.Document.Cells.Count(c => c.Patches != null && c.Patches.Length > 0),
                roundTripped.Document.Cells.Count(c => c.Patches != null && c.Patches.Length > 0));
            Assert.Less(
                Math.Abs(StationCellPlans.TotalPlanArea(roundTripped.Document.Cells) - StationCellPlans.TotalPlanArea(joined.Document.Cells)),
                1e-6);
            foreach (var c in roundTripped.Document.Cells) {
                var centroid = StationCellPlans.CellWorldCentroid(c);
                Assert.IsTrue(double.IsFinite(centroid.X) && double.IsFinite(centroid.Y));
            }
        }

        [Test]
        public void OrientedEscalatorStairLiftBoothAndTrackBedWorkAt29Deg() {
            const int angle = 29;
            var empty = Blank();
            var slabCoords = new List<StationCellKey>();
            slabCoords.AddRange(SlabRun(0, 0, 22, 14, -10, angle));
            slabCoords.AddRange(SlabRun(0, 0, 22, 14, -5, angle));
            var built = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), slabCoords, angle));
            var cellsJson = (JArray)JObject.Parse(built.Document.NormalizedJson)["static"]["cells"];

            // 1. Escalator from local (2, 4, -10) -> (11, 4, -5)
            var eA = StationBlockAxis.AxisAddress(angle, 2, 4, -10);
            var esc = OrientedModJson("esc-29", "escalator", eA.X, eA.Y, -10, angle, 0, 1, 1, new JObject { ["dir"] = "up" });
            esc["storeyHeight"] = 5;
            esc["from"] = new JObject { ["x"] = eA.X, ["y"] = eA.Y, ["z"] = -10 };
            esc["to"] = new JObject { ["x"] = eA.X + 9, ["y"] = eA.Y, ["z"] = -5 };

            // 2. Lift 3x3 at local (16, 4, -10) -> z=0
            var lA = StationBlockAxis.AxisAddress(angle, 16, 4, -10);
            var lift = OrientedModJson("lift-29", "lift", lA.X, lA.Y, -10, angle, 0, 3, 3, new JObject {
                ["rises"] = new JArray(5, 5),
                ["size"] = 3,
                ["style"] = "glass",
            });
            lift["storeyHeight"] = 5;
            lift["from"] = new JObject { ["x"] = lA.X, ["y"] = lA.Y, ["z"] = -10 };
            lift["to"] = new JObject { ["x"] = lA.X, ["y"] = lA.Y, ["z"] = 0 };

            // 3. Info booth at local (16, 10, -5)
            var bA = StationBlockAxis.AxisAddress(angle, 16, 10, -5);
            var booth = OrientedModJson("booth-29", "booth", bA.X, bA.Y, -5, angle, 0, 3, 1, new JObject {
                ["kind"] = "info",
                ["stocked"] = true,
                ["front"] = 0,
            });
            booth["h"] = 3;

            var docWithVert = Blank(cellsJson, new JArray { esc, lift, booth });

            // Walk graph routes from lower 29° floor to upper 29° floor (normal via escalator + step-free via 29° lift)
            var vertSetup = StationSessionProjection.Setup(docWithVert.Document, docWithVert.Index, "vert-29");
            vertSetup.Services = new StationServiceOptions { Spawn = false, RoutingMode = StationRoutingMode.Sparse };
            var session = new StationSimulationSession(vertSetup);
            session.Advance(1.0);
            var graph = session.WalkGraph;
            var lowAddr = StationBlockAxis.AxisAddress(angle, 1, 4, -10);
            var hiAddr = StationBlockAxis.AxisAddress(angle, 13, 4, -5);
            StationBlockAxis.OrientedCellCenter(lowAddr.X, lowAddr.Y, angle, out double lowX, out double lowY);
            StationBlockAxis.OrientedCellCenter(hiAddr.X, hiAddr.Y, angle, out double hiX, out double hiY);
            Assert.IsTrue(graph.TryNodeAtWorld(lowX, lowY, -10, out int lowNode));
            Assert.IsTrue(graph.TryNodeAtWorld(hiX, hiY, -5, out int hiNode));
            var routeAny = new StationRoutePlanner(graph).Search(lowNode, hiNode, new StationRouteNeeds());
            Assert.IsTrue(routeAny.Found && routeAny.Nodes.Length > 3, "29° escalator connects lower and upper floors");
            Assert.IsTrue(session.Services.SparseRouter.Topology.CanReach(lowNode, hiNode, stepFree: true),
                "29° lift connects lower and upper floors for step-free passengers");

            // Slope cuts generate cleanly for oriented escalator
            var slopeCuts = StationRampOpenings.RampSlopeCuts(docWithVert.Document.Modules);
            Assert.Greater(slopeCuts.Count, 0, "29° escalator produces slope cuts");

            // Walk Mode rides the 29° escalator upward
            var walkWorld = StationWalkWorld.Build(docWithVert.Document, docWithVert.Index);
            StationBlockAxis.OrientedCellCenter(eA.X, eA.Y, angle, out double escStartX, out double escStartY);
            var rideSess = new StationWalkSession(walkWorld, escStartX, escStartY, -9, angle * StationBlockAxis.DegToRad, 0.0);
            for (int i = 0; i < 200; i++) rideSess.Step(0.05, 1.0, 0.0, false, true);
            Assert.Greater(rideSess.FootZ, -5.5, $"Walk Mode must ride 29° escalator to upper floor (ended at z={rideSess.FootZ:F2})");

            // Track bed stripping preserves adjacent 29° platform-edge cells while digging cells inside the bed
            const int tz = -20;
            var platBuilt = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), SlabRun(0, -1, 11, 3, tz, angle), angle));
            var platCells = (JArray)JObject.Parse(platBuilt.Document.NormalizedJson)["static"]["cells"];
            var tAddr = StationBlockAxis.AxisAddress(angle, 0, 0, tz);
            StationBlockAxis.OrientedCellCenter(tAddr.X, tAddr.Y, angle, out double tcx, out double tcy);
            int trx = (int)Math.Round(tcx - 0.5), tryY = (int)Math.Round(tcy - 0.5);
            var trackJson = new JObject {
                ["id"] = "tr-29", ["type"] = "track", ["x"] = trx, ["y"] = tryY, ["z"] = tz,
                ["w"] = 12, ["d"] = 3, ["rot"] = angle / 90.0,
                ["railOffset"] = new JArray(tcx - 0.5 - trx, tcy - 0.5 - tryY),
                ["cfg"] = new JObject { ["line"] = "13", ["dir"] = "up", ["power"] = "catenary" },
            };
            var platDoc = Blank(platCells, new JArray { trackJson }, new JArray {
                new JObject { ["id"] = "13", ["name"] = "L13", ["colour"] = "#8e8c13", ["stock"] = "A", ["cars"] = 8, ["headway"] = 180 },
            });
            for (int u = 0; u <= 11; u++) {
                foreach (int v in new[] { -1, 3 }) {
                    var edgeAddr = StationBlockAxis.AxisAddress(angle, u, v, tz);
                    Assert.IsNotNull(platDoc.Index.GetCell(edgeAddr.X, edgeAddr.Y, tz),
                        $"29° platform-edge cell ({u},{v}) -> ({edgeAddr.X},{edgeAddr.Y}) must survive StripTrackBedCellsInPlace");
                }
                foreach (int v in new[] { 0, 1, 2 }) {
                    var bedAddr = StationBlockAxis.AxisAddress(angle, u, v, tz);
                    Assert.IsNull(platDoc.Index.GetCell(bedAddr.X, bedAddr.Y, tz),
                        $"29° track-bed cell ({u},{v}) -> ({bedAddr.X},{bedAddr.Y}) must be dug");
                }
            }
        }
    }
}

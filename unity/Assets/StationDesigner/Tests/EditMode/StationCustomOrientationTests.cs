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
            for (int i = 0; i < 300; i++) rideSess.Step(0.05, 1.0, 0.0, false, true);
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

        [Test]
        public void OrientedBoundingBoxesConfineTightlyToGeometryInNativeOrientation() {
            const int angle = 29;
            var hostGo = new GameObject("ObbTestHost");
            var worldRoot = new GameObject("WorldRoot");
            worldRoot.transform.SetParent(hostGo.transform, false);
            var courtGo = new GameObject("court-29");
            courtGo.transform.SetParent(worldRoot.transform, false);
            var wallSignGo = new GameObject("sign-wf-45");
            wallSignGo.transform.SetParent(worldRoot.transform, false);
            var worldBakedGo = new GameObject("bench-world-baked");
            worldBakedGo.transform.SetParent(worldRoot.transform, false);

            var courtMesh = new Mesh { name = "court-14x7" };
            var wallSignMesh = new Mesh { name = "sign-2x1" };
            var bakedMesh = new Mesh { name = "bench-baked-29" };
            var dummyMat = new Material(Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Sprites/Default"));
            var ownedTplMeshes = new List<Mesh>();
            var previewGo = new GameObject("Preview");
            previewGo.transform.SetParent(hostGo.transform, false);

            try {
                // Build a 14 x 0.9 x 7 m court mesh in its native local frame rotated by 29°
                static void SetBoxMesh(Mesh m, Vector3 size, Quaternion? preRot = null) {
                    var verts = new List<Vector3>();
                    var tris = new List<int>();
                    var h = size * 0.5f;
                    var corners = new[] {
                        new Vector3(-h.x, -h.y, -h.z), new Vector3( h.x, -h.y, -h.z),
                        new Vector3( h.x, -h.y,  h.z), new Vector3(-h.x, -h.y,  h.z),
                        new Vector3(-h.x,  h.y, -h.z), new Vector3( h.x,  h.y, -h.z),
                        new Vector3( h.x,  h.y,  h.z), new Vector3(-h.x,  h.y,  h.z),
                    };
                    if (preRot.HasValue) {
                        for (int i = 0; i < corners.Length; i++) corners[i] = preRot.Value * corners[i];
                    }
                    verts.AddRange(corners);
                    tris.AddRange(new[] { 0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6 });
                    m.SetVertices(verts);
                    m.SetTriangles(tris, 0);
                    m.RecalculateBounds();
                }

                var rot29 = Quaternion.Euler(0f, -angle, 0f);
                SetBoxMesh(courtMesh, new Vector3(14f, 0.9f, 7f));
                courtGo.transform.SetPositionAndRotation(new Vector3(20f, -4f, 15f), rot29);
                courtGo.AddComponent<MeshFilter>().sharedMesh = courtMesh;
                courtGo.AddComponent<MeshRenderer>().sharedMaterial = dummyMat;

                // Wall-mounted sign at 45° via wallFace (axis == 0, integer rot == 0)
                var rot45 = Quaternion.Euler(0f, -45f, 0f);
                SetBoxMesh(wallSignMesh, new Vector3(2f, 0.6f, 0.12f));
                wallSignGo.transform.SetPositionAndRotation(new Vector3(5f, -2f, 5f), rot45);
                wallSignGo.AddComponent<MeshFilter>().sharedMesh = wallSignMesh;
                wallSignGo.AddComponent<MeshRenderer>();

                // World-baked mesh (identity transform, vertices already rotated by 29°): vertex measurement must stay tight!
                SetBoxMesh(bakedMesh, new Vector3(2f, 0.8f, 0.6f), rot29);
                worldBakedGo.transform.SetPositionAndRotation(new Vector3(30f, -4f, 10f), Quaternion.identity);
                worldBakedGo.AddComponent<MeshFilter>().sharedMesh = bakedMesh;
                worldBakedGo.AddComponent<MeshRenderer>();

                var courtJson = OrientedModJson("court-29", "court", 20, 15, -5, angle, 0, 14, 7,
                    new JObject { ["variant"] = "pickleball" });
                var wallSignJson = new JObject {
                    ["id"] = "sign-wf-45", ["type"] = "sign", ["x"] = 5, ["y"] = 5, ["z"] = -5, ["rot"] = 0, ["w"] = 2, ["d"] = 1,
                    ["cfg"] = new JObject {
                        ["mount"] = "wall",
                        ["wallFace"] = new JObject { ["x"] = 0.5, ["y"] = 0.5, ["turn"] = 0.5, ["lift"] = 2.0 },
                    },
                };
                var bracketSignJson = new JObject {
                    ["id"] = "sign-bf-29", ["type"] = "sign", ["x"] = 6, ["y"] = 6, ["z"] = -5, ["rot"] = 0, ["w"] = 2, ["d"] = 1,
                    ["cfg"] = new JObject {
                        ["mount"] = "bracket",
                        ["bracketFace"] = new JObject { ["x"] = 0.5, ["y"] = 0.5, ["turn"] = angle / 90.0, ["lift"] = 2.0 },
                    },
                };
                var bakedBenchJson = OrientedModJson("bench-baked", "bench", 30, 10, -5, angle, 0, 2, 1,
                    new JObject { ["variant"] = "steel" });

                var read = Blank(modules: new JArray { courtJson, wallSignJson, bracketSignJson, bakedBenchJson });
                var world = new StationWorldView(worldRoot.transform, "ObbTest", Array.Empty<IStationViewRenderer>());
                world.Build(read.Document, read.Index);
                world.Activate();
                world.RegisterModule("equipment", "court-29", courtGo, "", null, -5, -4);
                world.RegisterModule("sign", "sign-wf-45", wallSignGo, "board", null, -5, -4);
                world.RegisterModule("equipment", "bench-baked", worldBakedGo, "", null, -5, -4);

                // 1. Court OBB must be 14 x 0.9 x 7 (plus 2*pad) at -29°, NOT inflated ~15.6 x 12.9 world AABB
                var courtMod = read.Index.GetModule("court-29");
                Assert.IsTrue(StationPlacementPreview.TryOrientedSelectionBounds(world, courtMod,
                    out var cCenter, out var cSize, out var cRot, pad: 0f));
                Assert.Less(Mathf.Abs(Mathf.DeltaAngle(cRot.eulerAngles.y, -angle)), 0.1f, "court OBB yaw must be -29°");
                Assert.Less(Mathf.Abs(cSize.x - 14f), 0.02f, $"court OBB length must be 14 m, got {cSize.x:F3}");
                Assert.Less(Mathf.Abs(cSize.y - 0.9f), 0.02f, $"court OBB height must be 0.9 m, got {cSize.y:F3}");
                Assert.Less(Mathf.Abs(cSize.z - 7f), 0.02f, $"court OBB width must be 7 m, got {cSize.z:F3}");
                Assert.Less((cCenter - courtGo.transform.position).magnitude, 0.02f);

                // 2. WallFace (axis == 0) & BracketFace (axis == 0) modules use face.Turn native orientation
                var wallSignMod = read.Index.GetModule("sign-wf-45");
                Assert.IsTrue(StationPlacementPreview.TryOrientedSelectionBounds(world, wallSignMod,
                    out _, out var sSize, out var sRot, pad: 0f));
                Assert.Less(Mathf.Abs(Mathf.DeltaAngle(sRot.eulerAngles.y, -45f)), 0.1f, "wallFace sign OBB yaw must be -45°");
                Assert.Less(Mathf.Abs(sSize.x - 2f), 0.02f, $"wallFace sign width must be 2 m, got {sSize.x:F3}");
                Assert.Less(Mathf.Abs(sSize.z - 0.12f), 0.02f, $"wallFace sign thickness must stay 0.12 m, got {sSize.z:F3}");

                var bracketMod = read.Index.GetModule("sign-bf-29");
                var bfRot = StationPlacementPreview.ModuleOutlineRotation(bracketMod);
                Assert.Less(Mathf.Abs(Mathf.DeltaAngle(bfRot.eulerAngles.y, -angle)), 0.1f, "bracketFace sign yaw must be -29°");

                // 3. World-baked mesh (identity transform, pre-rotated vertices) must stay vertex-tight (2 x 0.8 x 0.6)
                var bakedMod = read.Index.GetModule("bench-baked");
                Assert.IsTrue(StationPlacementPreview.TryOrientedSelectionBounds(world, bakedMod,
                    out _, out var bSize, out var bRot, pad: 0f));
                Assert.Less(Mathf.Abs(Mathf.DeltaAngle(bRot.eulerAngles.y, -angle)), 0.1f);
                Assert.Less(Mathf.Abs(bSize.x - 2f), 0.02f, $"world-baked bench length must stay 2 m, got {bSize.x:F3}");
                Assert.Less(Mathf.Abs(bSize.z - 0.6f), 0.02f, $"world-baked bench depth must stay 0.6 m, got {bSize.z:F3}");

                // 4. StationPrefabMeshTemplate.TryDocumentBounds populates OBB metadata on angled instances
                Assert.IsTrue(StationPrefabMeshTemplate.TryBuild(courtGo, ownedTplMeshes, out var tpl));
                var instMatrix = Matrix4x4.TRS(new Vector3(20f, -4f, 15f), rot29, Vector3.one);
                Assert.IsTrue(tpl.TryDocumentBounds(instMatrix, out var docBox));
                Assert.IsTrue(docBox.HasObb, "angled prefab instance StationBox must carry HasObb = true");
                Assert.Less(Math.Abs(docBox.ObbHw * 2.0 - 14.0), 0.02);
                Assert.Less(Math.Abs(docBox.ObbHd * 2.0 - 7.0), 0.02);
            } finally {
                for (int i = 0; i < ownedTplMeshes.Count; i++) UnityEngine.Object.DestroyImmediate(ownedTplMeshes[i]);
                UnityEngine.Object.DestroyImmediate(dummyMat);
                UnityEngine.Object.DestroyImmediate(courtMesh);
                UnityEngine.Object.DestroyImmediate(wallSignMesh);
                UnityEngine.Object.DestroyImmediate(bakedMesh);
                UnityEngine.Object.DestroyImmediate(hostGo);
            }
        }

        [Test]
        public void IncrementalEditsOnRotatedStationMatchFreshWalkGraphPlanIndexAndCellMesh() {
            const int angle = 29;
            var cells = new JArray();
            var floorKeys = new List<StationCellKey>();
            for (int u = 0; u < 8; u++) {
                for (int v = 0; v < 6; v++) {
                    var a = StationBlockAxis.AxisAddress(angle, u, v, -5);
                    var plan = StationBlockAxis.OrientedCellPlan(a.X, a.Y, -5, angle);
                    cells.Add(new JObject {
                        ["x"] = a.X, ["y"] = a.Y, ["z"] = -5, ["solid"] = true, ["axis"] = angle,
                        ["plan"] = new JArray(plan),
                    });
                    floorKeys.Add(new StationCellKey(a.X, a.Y, -5));
                }
            }
            // Add one 0° floor pad next to the 29° slab so Directions has both [0, 29].
            cells.Add(new JObject { ["x"] = -6, ["y"] = 0, ["z"] = -5, ["solid"] = true });

            var loaded = Blank(cells: cells);
            Assert.IsNotNull(loaded.Index.PlanIndex);
            Assert.IsTrue(loaded.Index.PlanIndex.HasPlanOnLevel(-5));
            Assert.IsFalse(loaded.Index.PlanIndex.HasPlanOnLevel(-4));
            CollectionAssert.AreEqual(new[] { 0, angle }, loaded.Index.Directions);

            var setup = StationSessionProjection.Setup(loaded.Document, loaded.Index, "rot-inc-test");
            setup.Services = new StationServiceOptions { Spawn = false, RoutingMode = StationRoutingMode.Sparse };
            var sim = new StationSimulationSession(setup);
            sim.Advance(0.5);

            var meshInput = new StationCellMeshInput {
                VirtualGround = true, BuildGround = true, BuildCeilings = true, BuildPlates = true,
                GroundMargin = 16, LevelBase = loaded.Document.LevelBase, StoreyHeight = loaded.Document.StoreyHeight,
                Floors = loaded.Document.Floors,
                GroundFaceField = loaded.Index.GroundFaceField,
                GroundFaceFinishes = loaded.Index.GroundFaceMap,
            };
            loaded.Index.GetPaddedGroundWindow(16, out int gx0, out int gy0, out int gx1, out int gy1);
            meshInput.HasGroundWindow = true;
            meshInput.GroundX0 = gx0; meshInput.GroundY0 = gy0; meshInput.GroundX1 = gx1; meshInput.GroundY1 = gy1;
            var ramps = StationRampOpenings.PrepareOpenings(loaded.Index);
            foreach (var c in loaded.Document.Cells) {
                meshInput.Cells.Add(StationCellMeshWorkspace.BuildMeshCell(c, StationCellRules.ShapeOf(c.Tags), ramps));
            }
            var meshWs = StationCellMeshWorkspace.Create(meshInput, ramps);
            var editWorld = StationCellEditWorld.Build(loaded.Index);

            void AssertParity(string label, StationReadResult edited) {
                // 1. PlanIndex & Directions incremental parity
                var freshPlan = StationPlanIndex.Build(edited.Document.Cells);
                Assert.AreEqual(freshPlan != null, edited.Index.PlanIndex != null, $"{label}: PlanIndex presence");
                if (freshPlan != null) {
                    Assert.AreEqual(freshPlan.PlanCount, edited.Index.PlanIndex.PlanCount, $"{label}: PlanCount");
                    Assert.AreEqual(freshPlan.PlanCountOnLevel(-5), edited.Index.PlanIndex.PlanCountOnLevel(-5), $"{label}: level -5 plan count");
                    Assert.AreEqual(freshPlan.PlanCountOnLevel(-4), edited.Index.PlanIndex.PlanCountOnLevel(-4), $"{label}: level -4 plan count");
                }
                CollectionAssert.AreEqual(StationBuildDirections.Directions(edited.Document), edited.Index.Directions, $"{label}: Directions");

                // 2. Walk graph incremental StageCellDelta parity (must NOT fall back to "oriented-plan")
                var sDelta = StationSessionProjection.Delta(edited.LocalDelta, edited.Document, edited.Index, loaded.Index);
                var staged = sim.StageCellDelta("rot-inc-test", edited.Document.LevelBase, sim.Clock.Day, sDelta, StationDocumentEditKind.Structural);
                Assert.IsNull(staged.FallbackReason, $"{label}: StageCellDelta fell back ({staged.FallbackReason})");
                var freshSetup = StationSessionProjection.Setup(edited.Document, edited.Index, "rot-fresh-test");
                freshSetup.Services = new StationServiceOptions { Spawn = false, RoutingMode = StationRoutingMode.Sparse };
                var freshSim = new StationSimulationSession(freshSetup);
                var inc = staged.WalkGraph;
                var fresh = freshSim.WalkWorkspace.Graph;
                Assert.AreEqual(fresh.NodeCount, inc.NodeCount, $"{label}: walk NodeCount");
                Assert.AreEqual(fresh.StationArea, inc.StationArea, 1e-6, $"{label}: walk StationArea");
                for (int i = 0; i < fresh.NodeCount; i++) {
                    Assert.IsTrue(inc.TryNode(fresh.NodeKey[i], out int j), $"{label}: missing node {fresh.NodeKey[i]}");
                    Assert.AreEqual(fresh.NodeX[i], inc.NodeX[j], 1e-6, $"{label}: NodeX {fresh.NodeKey[i]}");
                    Assert.AreEqual(fresh.NodeY[i], inc.NodeY[j], 1e-6, $"{label}: NodeY {fresh.NodeKey[i]}");
                    Assert.AreEqual(fresh.AdjTo[i].Length, inc.AdjTo[j].Length, $"{label}: degree {fresh.NodeKey[i]}");
                }
                sim.AbortDocumentEdit();

                // 3. CellMeshWorkspace incremental StageDocumentDelta + Rollback parity
                var stagedMesh = meshWs.StageDocumentDelta(edited.Document, edited.Index, edited.LocalDelta, loaded.Index);
                var freshMeshInput = new StationCellMeshInput {
                    VirtualGround = true, BuildGround = true, BuildCeilings = true, BuildPlates = true,
                    GroundMargin = 16, LevelBase = edited.Document.LevelBase, StoreyHeight = edited.Document.StoreyHeight,
                    Floors = edited.Document.Floors,
                    GroundFaceField = edited.Index.GroundFaceField,
                    GroundFaceFinishes = edited.Index.GroundFaceMap,
                };
                edited.Index.GetPaddedGroundWindow(16, out int fx0, out int fy0, out int fx1, out int fy1);
                freshMeshInput.HasGroundWindow = true;
                freshMeshInput.GroundX0 = fx0; freshMeshInput.GroundY0 = fy0; freshMeshInput.GroundX1 = fx1; freshMeshInput.GroundY1 = fy1;
                var freshRamps = StationRampOpenings.PrepareOpenings(edited.Index);
                foreach (var c in edited.Document.Cells) {
                    if (!c.IsSolid) freshMeshInput.Voids.Add(c.Key);
                    else freshMeshInput.Cells.Add(StationCellMeshWorkspace.BuildMeshCell(c, StationCellRules.ShapeOf(c.Tags), freshRamps));
                }
                var freshMesh = StationCellMeshWorkspace.Create(freshMeshInput, freshRamps);
                var freshAll = freshMesh.MeshAll();
                foreach (var ck in stagedMesh.DirtyKeys) {
                    int incTris = 0;
                    if (stagedMesh.GroupsByChunk.TryGetValue(ck, out var incGroups)) {
                        for (int g = 0; g < incGroups.Count; g++) incTris += incGroups[g].Indices.Length;
                    }
                    int freshTris = 0;
                    if (freshAll.TryGetValue(ck, out var freshGroups)) {
                        for (int g = 0; g < freshGroups.Count; g++) freshTris += freshGroups[g].Indices.Length;
                    }
                    Assert.AreEqual(freshTris, incTris, $"{label}: chunk ({ck.ChunkX},{ck.ChunkY},{ck.Storey},g={ck.IsGround}) index count");
                }
                stagedMesh.Rollback();
            }

            var midFloor = floorKeys[15];
            var aboveMid = new StationCellKey(midFloor.X, midFloor.Y, -4);

            // Edit A: Place 29° block above interior floor cell
            var addPatch = StationCellPlanner.PlanAddCells(editWorld, new[] { aboveMid }, angle);
            var addEdit = StationLocalEdit.TryApplyCells(loaded, addPatch, "add-29", out var addErr);
            Assert.IsNotNull(addEdit, addErr);
            AssertParity("AddBlock29", addEdit);

            // Edit B: Delete interior 29° floor cell
            var delPatch = StationCellPlanner.PlanRemoveCells(editWorld, new[] { midFloor });
            var delEdit = StationLocalEdit.TryApplyCells(loaded, delPatch, "del-29", out var delErr);
            Assert.IsNotNull(delEdit, delErr);
            AssertParity("DeleteFloor29", delEdit);

            // Edit C: Place 29° bench module (0 cells changed -> PlanIndex reused by reference, 0 chunks rebuilt)
            var benchDraft = new StationEditDraft {
                Id = "bench-29-1", Type = "bench", X = midFloor.X, Y = midFloor.Y, Z = -5, Rotation = 0, Width = 1, Depth = 1, Axis = angle,
            };
            benchDraft.Set("steel", "variant");
            StationBlockAxis.OrientedModuleAnchor(midFloor.X, midFloor.Y, angle, out bool hasOff, out double ox, out double oy, out _);
            if (hasOff) { benchDraft.HasRailOffset = true; benchDraft.RailOffsetX = ox; benchDraft.RailOffsetY = oy; }
            var benchEdit = StationLocalEdit.TryApplyModule(loaded, StationModuleEditMode.Add, benchDraft, null, "bench-29", out var benchErr);
            Assert.IsNotNull(benchEdit, benchErr);
            Assert.AreSame(loaded.Index.PlanIndex, benchEdit.Index.PlanIndex, "module-only edit must reuse PlanIndex by reference");
            AssertParity("Bench29", benchEdit);
        }

        [Test]
        public void CrossAngleTactileFenceGateNoiseBarrierAndGlassConnectThroughAngleTransitions() {
            const int angle = 29;
            const int z = -5;
            var cells = new JArray();
            var seenCells = new HashSet<string>(StringComparer.Ordinal);
            for (int x = 0; x <= 12; x++) {
                for (int y = 0; y <= 12; y++) {
                    seenCells.Add(x + "," + y);
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["solid"] = true });
                }
            }
            for (int u = 0; u <= 12; u++) {
                for (int v = 0; v <= 12; v++) {
                    var a = StationBlockAxis.AxisAddress(angle, u, v, z);
                    if (!seenCells.Add(a.X + "," + a.Y)) continue;
                    var plan = StationBlockAxis.OrientedCellPlan(a.X, a.Y, z, angle);
                    cells.Add(new JObject {
                        ["x"] = a.X, ["y"] = a.Y, ["z"] = z, ["solid"] = true, ["axis"] = angle,
                        ["plan"] = new JArray(plan),
                    });
                }
            }

            StationEditDraft MakeDraft(string id, string type, int u, int v, int rot, int ax, Action<StationEditDraft> cfg = null) {
                int gx = u, gy = v;
                bool hasOff = false; double ox = 0, oy = 0;
                if (ax != 0) {
                    var addr = StationBlockAxis.AxisAddress(ax, u, v, z);
                    gx = addr.X; gy = addr.Y;
                    StationBlockAxis.OrientedModuleAnchor(gx, gy, ax, out hasOff, out ox, out oy, out _);
                }
                var d = new StationEditDraft {
                    Id = id, Type = type, X = gx, Y = gy, Z = z, Rotation = rot, Width = 1, Depth = 1, Axis = ax,
                    HasRailOffset = hasOff, RailOffsetX = ox, RailOffsetY = oy,
                };
                cfg?.Invoke(d);
                return d;
            }

            // 1. Tactile (盲道): 29° warning square + 29° guide run met by 0° guide right at the seam.
            var warn29 = MakeDraft("t-warn-29", "tactile", 5, 5, 0, angle, d => d.Set("variant", "warning"));
            var guide29 = MakeDraft("t-guide-29", "tactile", 4, 5, 0, angle, d => d.Set("variant", "guide"));
            var warnFacts = StationModulePlacement.ToRecord(warn29).Facts;
            StationTactileArms.TactileWorldCentre(warnFacts, out var wx, out var wy);
            int gx0 = (int)Math.Floor(wx), gy0 = (int)Math.Floor(wy + 0.9);
            var guide0 = MakeDraft("t-guide-0", "tactile", gx0, gy0, 1, 0, d => d.Set("variant", "guide"));
            var guide0Far = MakeDraft("t-guide-0-far", "tactile", gx0, gy0 + 1, 1, 0, d => d.Set("variant", "guide"));

            var baseRead = Blank(cells: cells);
            var r1 = StationLocalEdit.TryApplyModule(baseRead, StationModuleEditMode.Add, warn29, null, "w29", out var e1);
            Assert.IsNotNull(r1, e1);
            r1 = StationLocalEdit.TryApplyModule(r1, StationModuleEditMode.Add, guide29, null, "g29", out e1);
            Assert.IsNotNull(r1, e1);
            var planTactile = StationModulePlacement.Resolve(r1.Index, new StationPlacementRequest {
                ToolType = "tactile-guide",
                Axis = 0,
                Rotation = 1,
                Hit = new StationPlacementHit(gx0, gy0, z, gx0, gy0, z + 1, true, new StationPoint(gx0 + 0.5, gy0 + 0.5, z + 1), z + 1),
            });
            Assert.IsTrue(planTactile.Ok, $"0° tactile guide must place next to 29° warning square (refused: {planTactile.Reason})");

            var tactileList = new[] {
                StationModulePlacement.ToRecord(warn29).Facts,
                StationModulePlacement.ToRecord(guide29).Facts,
                StationModulePlacement.ToRecord(guide0).Facts,
                StationModulePlacement.ToRecord(guide0Far).Facts,
            };
            var warnArms = StationTactileArms.AngledArms(tactileList[0], tactileList);
            Assert.AreEqual(1, warnArms.Count, "29° warning square must emit 1 angled blister bridge arm");
            Assert.IsTrue(warnArms[0].Blister);
            StationTactileArms.TactileWorldCentre(tactileList[2], out var g0x, out var g0y);
            double dTactile = Math.Sqrt((g0x - wx) * (g0x - wx) + (g0y - wy) * (g0y - wy));
            Assert.LessOrEqual(warnArms[0].Reach, (float)(dTactile - 0.46) + 1e-4f,
                "warning angled bridge reach must stop before the guide tile's ribs");
            Assert.LessOrEqual(warnArms[0].DotLimit, warnArms[0].Reach - 0.04f + 1e-4f,
                "warning angled dots must stay inside the clipped arm slab");
            var angledMesh = Metro.App.Views.StationSurfaceModuleRenderer.TactileAngledArmMesh(warnArms[0], false, StationTactileArms.Arms(tactileList[0], tactileList));
            Assert.IsNotNull(angledMesh);
            Assert.Greater(angledMesh.vertexCount, 24);

            // Unified custom-shaped dotted junction polygon connects 2-way, 3-way, and 4-way angled segments cleanly.
            var poly2 = StationTactileArms.AngledJunctionPolygon(tactileList[0], tactileList);
            Assert.IsNotNull(poly2, "2-way angled warning junction must build a custom polygon");
            Assert.GreaterOrEqual(poly2.Count, 4);
            var tris2 = StationTactileArms.TriangulateSimplePolygon(poly2);
            Assert.GreaterOrEqual(tris2.Count, 6);
            var dots2 = StationTactileArms.JunctionDots(poly2);
            Assert.Greater(dots2.Count, 8, "custom junction polygon must populate interior blister dots");
            var junctionMesh2 = Metro.App.Views.StationSurfaceModuleRenderer.TactileAngledJunctionMesh(poly2);
            Assert.IsNotNull(junctionMesh2);
            Assert.Greater(junctionMesh2.vertexCount, 24);

            // 3-way T/Y junction (two 29° guides + one 0° guide) and 4-way X junction (+ second 0° guide south).
            var guide29East = MakeDraft("t-guide-29-e", "tactile", 6, 5, 0, angle, d => d.Set("variant", "guide"));
            var tactile3 = new[] {
                tactileList[0], tactileList[1], StationModulePlacement.ToRecord(guide29East).Facts, tactileList[2], tactileList[3],
            };
            var poly3 = StationTactileArms.AngledJunctionPolygon(tactile3[0], tactile3);
            Assert.IsNotNull(poly3, "3-way angled warning junction must build a custom polygon");
            Assert.GreaterOrEqual(poly3.Count, 6);
            Assert.Greater(StationTactileArms.TriangulateSimplePolygon(poly3).Count, 0);
            Assert.Greater(StationTactileArms.JunctionDots(poly3).Count, 12);

            int gy0South = (int)Math.Floor(wy - 0.9);
            var guide0South = MakeDraft("t-guide-0-s", "tactile", gx0, gy0South, 1, 0, d => d.Set("variant", "guide"));
            var tactile4 = new[] {
                tactile3[0], tactile3[1], tactile3[2], tactile3[3], tactile3[4], StationModulePlacement.ToRecord(guide0South).Facts,
            };
            var poly4 = StationTactileArms.AngledJunctionPolygon(tactile4[0], tactile4);
            Assert.IsNotNull(poly4, "4-way angled warning junction must build a custom polygon");
            Assert.GreaterOrEqual(poly4.Count, 8);
            Assert.Greater(StationTactileArms.TriangulateSimplePolygon(poly4).Count, 0);
            Assert.Greater(StationTactileArms.JunctionDots(poly4).Count, 16);

            // Guide-to-guide across 0° <-> 29° emits symmetric ribbed bridges.
            var gA = StationModulePlacement.ToRecord(MakeDraft("gg-29", "tactile", 8, 5, 0, angle, d => d.Set("variant", "guide"))).Facts;
            StationTactileArms.TactileWorldCentre(gA, out var gAx, out var gAy);
            var gB = StationModulePlacement.ToRecord(MakeDraft("gg-0", "tactile", (int)Math.Floor(gAx + 0.9), (int)Math.Floor(gAy + 0.3), 0, 0, d => d.Set("variant", "guide"))).Facts;
            var ggArmsA = StationTactileArms.AngledArms(gA, new[] { gA, gB });
            var ggArmsB = StationTactileArms.AngledArms(gB, new[] { gA, gB });
            Assert.AreEqual(1, ggArmsA.Count);
            Assert.AreEqual(1, ggArmsB.Count);
            Assert.IsFalse(ggArmsA[0].Blister);
            Assert.IsFalse(ggArmsB[0].Blister);

            // 2. Fence (围栏): 29° steel-blue run meeting 0° steel-blue run at an L-corner.
            var f29End = MakeDraft("f-29-0", "fence", 6, 4, 1, angle, d => d.Set("variant", "steel-blue"));
            var f29Prev = MakeDraft("f-29-1", "fence", 6, 5, 1, angle, d => d.Set("variant", "steel-blue"));
            var f29EndFacts = StationModulePlacement.ToRecord(f29End).Facts;
            var f29PrevFacts = StationModulePlacement.ToRecord(f29Prev).Facts;
            StationFenceConnections.FenceWorldCentre(f29EndFacts, out var f29x, out var f29y);
            int f0x = (int)Math.Floor(f29x + 0.85), f0y = (int)Math.Floor(f29y - 0.15);
            var f0End = MakeDraft("f-0-0", "fence", f0x, f0y, 0, 0, d => d.Set("variant", "steel-blue"));
            var f0Next = MakeDraft("f-0-1", "fence", f0x + 1, f0y, 0, 0, d => d.Set("variant", "steel-blue"));
            var f0EndFacts = StationModulePlacement.ToRecord(f0End).Facts;
            var f0NextFacts = StationModulePlacement.ToRecord(f0Next).Facts;

            var r2 = StationLocalEdit.TryApplyModule(baseRead, StationModuleEditMode.Add, f29End, null, "f29a", out var e2);
            Assert.IsNotNull(r2, e2);
            r2 = StationLocalEdit.TryApplyModule(r2, StationModuleEditMode.Add, f29Prev, null, "f29b", out e2);
            Assert.IsNotNull(r2, e2);
            var planFence = StationModulePlacement.Resolve(r2.Index, new StationPlacementRequest {
                ToolType = "fence-steel-blue",
                Axis = 0,
                Rotation = 0,
                Hit = new StationPlacementHit(f0x, f0y, z, f0x, f0y, z + 1, true, new StationPoint(f0x + 0.5, f0y + 0.5, z + 1), z + 1),
            });
            Assert.IsTrue(planFence.Ok, $"0° steel-blue fence must place next to 29° fence end (refused: {planFence.Reason})");

            var fConns = StationFenceConnections.For(new[] { f29EndFacts, f29PrevFacts, f0EndFacts, f0NextFacts });
            var links29 = fConns.CrossAngleLinks(f29EndFacts, f29EndFacts.Id);
            var links0 = fConns.CrossAngleLinks(f0EndFacts, f0EndFacts.Id);
            Assert.AreEqual(1, links29.Length, "29° corner fence emits 1 cross-angle half-span");
            Assert.AreEqual(1, links0.Length, "0° corner fence emits 1 cross-angle half-span");
            Assert.AreEqual(0, fConns.CrossAngleLinks(f29PrevFacts, f29PrevFacts.Id).Length, "non-corner 29° neighbour must not emit triangle link");
            Assert.AreEqual(0, fConns.CrossAngleLinks(f0NextFacts, f0NextFacts.Id).Length, "non-corner 0° neighbour must not emit triangle link");

            // Different fence sub-variants must NOT snap across an angle transition or on the same axis.
            var f0Glass = MakeDraft("f-0-glass", "fence", f0x, f0y, 0, 0, d => d.Set("variant", "glass"));
            var f0GlassFacts = StationModulePlacement.ToRecord(f0Glass).Facts;
            var mixedFenceConns = StationFenceConnections.For(new[] { f29EndFacts, f29PrevFacts, f0GlassFacts });
            Assert.AreEqual(0, mixedFenceConns.CrossAngleLinks(f29EndFacts, f29EndFacts.Id).Length, "29° steel-blue fence must not link to 0° glass fence");
            Assert.AreEqual(0, mixedFenceConns.CrossAngleLinks(f0GlassFacts, f0GlassFacts.Id).Length, "0° glass fence must not link to 29° steel-blue fence");
            var sameAxisGlass = MakeDraft("f-0-glass-adj", "fence", f0x + 1, f0y, 0, 0, d => d.Set("variant", "glass"));
            var sameAxisIron = MakeDraft("f-0-iron-adj", "fence", f0x + 2, f0y, 0, 0, d => d.Set("variant", "iron"));
            var sameAxisConns = StationFenceConnections.For(new[] {
                StationModulePlacement.ToRecord(sameAxisGlass).Facts,
                StationModulePlacement.ToRecord(sameAxisIron).Facts,
            });
            sameAxisConns.Sides(StationModulePlacement.ToRecord(sameAxisGlass).Facts, out var sE, out var sW, out var sN, out var sS);
            Assert.IsFalse(sE || sW || sN || sS, "same-axis glass and iron fences must not snap");

            // Exact midpoint agreement in world space.
            StationFenceConnections.FenceWorldCentre(f0EndFacts, out var p0x, out var p0y);
            double a29World = angle * Math.PI / 180.0 + links29[0].AngleRad;
            double end29x = f29x + Math.Cos(a29World) * links29[0].Reach;
            double end29y = f29y + Math.Sin(a29World) * links29[0].Reach;
            double end0x = p0x + Math.Cos(links0[0].AngleRad) * links0[0].Reach;
            double end0y = p0y + Math.Sin(links0[0].AngleRad) * links0[0].Reach;
            Assert.Less(Math.Sqrt((end29x - end0x) * (end29x - end0x) + (end29y - end0y) * (end29y - end0y)), 1e-4,
                "both cross-angle fence half-spans must meet at the exact same world midpoint");

            // Dead-end caps dropped on both corner fences & preview mesh builds cleanly.
            var nb29Fence = OutdoorModuleViews.Neighbours(f29EndFacts, fConns);
            var nb0Fence = OutdoorModuleViews.Neighbours(f0EndFacts, fConns);
            var arms29 = OutdoorModuleViews.FenceArms(f29EndFacts.Rotation, nb29Fence);
            var arms0 = OutdoorModuleViews.FenceArms(f0EndFacts.Rotation, nb0Fence);
            Assert.IsFalse(arms29.CapEast || arms29.CapWest || arms29.CapNorth || arms29.CapSouth, "29° corner fence drops end cap");
            Assert.IsFalse(arms0.CapEast || arms0.CapWest || arms0.CapNorth || arms0.CapSouth, "0° corner fence drops end cap");

            // Preview + committed dependency invalidation includes the cross-angle committed fence.
            var previewIds = StationConnectionDependencies.Preview(new[] { f29EndFacts, f29PrevFacts }, new[] { f0EndFacts });
            CollectionAssert.Contains(previewIds, f29EndFacts.Id, "live drag preview must rebuild adjacent 29° committed fence");
            var affectedIds = StationConnectionDependencies.Affected(new[] { f29EndFacts, f29PrevFacts }, new[] { f29EndFacts, f29PrevFacts, f0EndFacts });
            CollectionAssert.Contains(affectedIds, f29EndFacts.Id, "committed edit must invalidate adjacent 29° fence");

            var previewHost = new GameObject("CrossAngleFencePreviewTest");
            var dummyMat = new Material(Shader.Find("Standard") ?? Shader.Find("Hidden/InternalErrorShader"));
            try {
                Assert.IsTrue(OutdoorModuleViews.TryBuildFencePreview("p29", "steel-blue", f29EndFacts.Rotation, nb29Fence, previewHost.transform, dummyMat, out var go29));
                Assert.IsNotNull(go29);
                var mf = go29.GetComponentInChildren<MeshFilter>();
                Assert.IsNotNull(mf?.sharedMesh);
                Assert.Greater(mf.sharedMesh.vertexCount, 24);
            } finally {
                UnityEngine.Object.DestroyImmediate(dummyMat);
                UnityEngine.Object.DestroyImmediate(previewHost);
            }

            // 3. Cross-angle fence <-> gate, noise-barrier corner, and floor-standing glass crossing.
            var gate29 = MakeDraft("g-29", "gate", 3, 7, 0, angle, d => d.Set("door", "fence"));
            var gate29Facts = StationModulePlacement.ToRecord(gate29).Facts;
            StationFenceConnections.FenceWorldCentre(gate29Facts, out var gx29, out var gy29);
            var fg0x = (int)Math.Floor(gx29 + 0.9);
            var fg0y = (int)Math.Floor(gy29);
            var fToGate0 = MakeDraft("fg-0", "fence", fg0x, fg0y, 0, 0, d => d.Set("variant", "glass"));
            var rGate = StationLocalEdit.TryApplyModule(baseRead, StationModuleEditMode.Add, gate29, null, "g29a", out var eg);
            Assert.IsNotNull(rGate, eg);
            var planFg = StationModulePlacement.Resolve(rGate.Index, new StationPlacementRequest {
                ToolType = "fence",
                Axis = 0,
                Rotation = 0,
                Hit = new StationPlacementHit(fg0x, fg0y, z, fg0x, fg0y, z + 1, true, new StationPoint(fg0x + 0.5, fg0y + 0.5, z + 1), z + 1),
            });
            Assert.IsTrue(planFg.Ok, "0° fence places next to 29° gate: " + planFg.Reason);
            Assert.AreEqual(1, StationFenceConnections.For(new[] { gate29Facts, StationModulePlacement.ToRecord(fToGate0).Facts })
                .CrossAngleLinks(StationModulePlacement.ToRecord(fToGate0).Facts, fToGate0.Id).Length);

            var nb29Bar = MakeDraft("nb-29", "fence", 9, 8, 0, angle, d => d.Set("variant", "sound-barrier"));
            StationFenceConnections.FenceWorldCentre(StationModulePlacement.ToRecord(nb29Bar).Facts, out var nbx, out var nby);
            var nb0x = (int)Math.Floor(nbx + 0.85);
            var nb0y = (int)Math.Floor(nby + 0.1);
            var rNb = StationLocalEdit.TryApplyModule(baseRead, StationModuleEditMode.Add, nb29Bar, null, "nb29a", out var enb);
            Assert.IsNotNull(rNb, enb);
            var planNb = StationModulePlacement.Resolve(rNb.Index, new StationPlacementRequest {
                ToolType = "noise-barrier",
                Axis = 0,
                Rotation = 0,
                Hit = new StationPlacementHit(nb0x, nb0y, z, nb0x, nb0y, z + 1, true, new StationPoint(nb0x + 0.5, nb0y + 0.5, z + 1), z + 1),
            });
            Assert.IsTrue(planNb.Ok, "0° sound-barrier places next to 29° sound-barrier corner: " + planNb.Reason);

            var gl29 = MakeDraft("gl-29", "glass", 4, 9, 0, angle, d => { d.Set("variant", "curtain"); d.Set(4, "curtainHeight"); });
            var rGl = StationLocalEdit.TryApplyModule(baseRead, StationModuleEditMode.Add, gl29, null, "gl29a", out var egl);
            Assert.IsNotNull(rGl, egl);
            var planGl = StationModulePlacement.Resolve(rGl.Index, new StationPlacementRequest {
                ToolType = "curtain-wall",
                Axis = 0,
                Rotation = 0,
                CurtainHeight = 4,
                Hit = new StationPlacementHit(gl29.X, gl29.Y, z, gl29.X, gl29.Y, z + 1, true, new StationPoint(gl29.X + 0.5, gl29.Y + 0.5, z + 1), z + 1),
            });
            Assert.IsTrue(planGl.Ok, "0° floor-standing glass curtain crosses 29° curtain cleanly: " + planGl.Reason);
        }

        [Test]
        public void DoubleAxisExplodedViewSplitsCleanlyAndAlignsRotatedGuides() {
            // Build a 3-storey double-axis (0° + 29°) station with a protruding track,
            // a rotated 29° 3-course infill block, a rotated 29° multi-storey escalator,
            // a rotated 29° lift, and a 1 m boundary block stair.
            var cells = new JArray();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            void AddArm(int axis, int z, int len, int wid, int ou, int ov) {
                for (int u = 0; u < len; u++) {
                    for (int v = 0; v < wid; v++) {
                        int gx, gy;
                        if (axis != 0) {
                            var tile = StationBlockAxis.AxisAddress(axis, ou + u, ov + v, z);
                            gx = tile.X;
                            gy = tile.Y;
                        } else {
                            gx = ou + u;
                            gy = ov + v;
                        }
                        string key = $"{gx},{gy},{z}";
                        if (!seen.Add(key)) continue;
                        var obj = new JObject { ["x"] = gx, ["y"] = gy, ["z"] = z, ["fill"] = "solid" };
                        if (axis != 0) {
                            obj["axis"] = axis;
                            obj["plan"] = new JArray(StationBlockAxis.OrientedCellPlan(gx, gy, z, axis));
                        }
                        cells.Add(obj);
                    }
                }
            }

            AddArm(29, -15, 50, 10, 10, -20);
            AddArm(0, -10, 10, 50, -5, -25);
            AddArm(0, -5, 14, 50, -7, -25);
            AddArm(29, -5, 50, 14, 10, -22);
            // 3-course rotated concrete infill at -15..-11
            for (int iz = -14; iz <= -11; iz++) AddArm(29, iz, 8, 8, 12, -18);

            StationBlockAxis.OrientedModuleAnchor(25, -14, 29, out bool hasEscOff, out double escOx, out double escOy, out int escAxis);
            var escObj = new JObject {
                ["id"] = "esc-29",
                ["type"] = "escalator",
                ["x"] = 25, ["y"] = -14, ["z"] = -15, ["rot"] = 0,
                ["axis"] = escAxis,
                ["from"] = new JObject { ["x"] = 25, ["y"] = -14, ["z"] = -15 },
                ["to"] = new JObject { ["x"] = 43, ["y"] = -14, ["z"] = -5 },
                ["cfg"] = new JObject { ["incline"] = 30, ["dir"] = "up", ["width"] = 2 },
            };
            if (hasEscOff) escObj["railOffset"] = new JArray(escOx, escOy);

            StationBlockAxis.OrientedModuleAnchor(20, -12, 29, out bool hasLiftOff, out double liftOx, out double liftOy, out int liftAxis);
            var liftObj = new JObject {
                ["id"] = "lift-29",
                ["type"] = "lift",
                ["x"] = 20, ["y"] = -12, ["z"] = -15, ["rot"] = 0,
                ["axis"] = liftAxis,
                ["from"] = new JObject { ["x"] = 20, ["y"] = -12, ["z"] = -15 },
                ["to"] = new JObject { ["x"] = 20, ["y"] = -12, ["z"] = -5 },
                ["cfg"] = new JObject { ["size"] = 3 },
            };
            if (hasLiftOff) liftObj["railOffset"] = new JArray(liftOx, liftOy);

            var step1m = new JObject {
                ["id"] = "step-1m",
                ["type"] = "stair",
                ["x"] = 0, ["y"] = 20, ["z"] = -11, ["rot"] = 3,
                ["from"] = new JObject { ["x"] = 0, ["y"] = 21, ["z"] = -11 },
                ["to"] = new JObject { ["x"] = 0, ["y"] = 19, ["z"] = -10 },
                ["cfg"] = new JObject { ["width"] = 1, ["block"] = true, ["blockHeight"] = 1 },
            };
            var track = new JObject {
                ["id"] = "tr-1",
                ["type"] = "track",
                ["x"] = 0, ["y"] = -35, ["z"] = -10, ["rot"] = 1,
                ["cfg"] = new JObject { ["length"] = 70 },
            };

            var docJson = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "1.0.0",
                ["name"] = "DoubleAxisExploded",
                ["city"] = "guangzhou",
                ["seed"] = 1,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = new JArray(escObj, liftObj, step1m, track),
                    ["lines"] = new JArray(),
                },
            }.ToString(Newtonsoft.Json.Formatting.None);

            var doc = StationDocumentReader.Read(docJson, new StationSource("double-axis-exploded", "")).Document;
            var plan = StationExplodedLayoutPlan.Build(doc);

            // Never select anti-camera [1, -1]
            Assert.AreNotEqual(new Vector2Int(1, -1), plan.Direction, "double-axis exploded view must never choose anti-camera (1,-1)");

            // Zero XY overlap across shifted trays including retained cells and track footprints
            var occupied = new HashSet<long>();
            for (int t = 0; t < plan.Trays.Count; t++) {
                var tray = plan.Trays[t];
                int sx = plan.Direction.x * tray.PackedOffset;
                int sy = plan.Direction.y * tray.PackedOffset;
                var trayCols = new HashSet<long>();
                foreach (var cell in tray.Cells) {
                    long k = ((long)(cell.X + sx) << 32) ^ (uint)(cell.Y + sy);
                    trayCols.Add(k);
                }
                foreach (var mod in tray.Modules) {
                    if (!string.Equals(mod.Type, "track", StringComparison.Ordinal)) continue;
                    if (StationFootprints.TryFootprint(mod, out var pts, out _)) {
                        for (int p = 0; p < pts.Length; p++) {
                            int px = (int)Math.Round(pts[p].X) + sx;
                            int py = (int)Math.Round(pts[p].Y) + sy;
                            trayCols.Add(((long)px << 32) ^ (uint)py);
                        }
                    }
                }
                foreach (long k in trayCols) {
                    Assert.IsFalse(occupied.Contains(k), $"tray {tray.Level} overlaps a lower tray");
                }
                foreach (long k in trayCols) occupied.Add(k);
            }

            // Rotated guides follow OrientedModulePoint and 1 m boundary stair emits 0 phantom guides.
            var conns = StationExplodedConnections.Build(plan.RetainedSourceModules, plan.Levels, plan.StoreyHeight, plan.Floors);
            Assert.AreEqual(0, conns.Count(g => g.ModuleId == "step-1m"), "1 m boundary step must not emit phantom cross-band guides");

            var escMod = doc.Modules.First(m => m.Id == "esc-29");
            var escConns = conns.Where(g => g.ModuleId == "esc-29").ToArray();
            Assert.AreEqual(2, escConns.Length);
            StationRunGeometry.EscalatorInclineRun(escMod.Facts, out var incFrom, out var incTo, out _);
            foreach (var g in escConns) {
                double tVal = (g.UpperLevel - 1.0 - incFrom.Z) / (incTo.Z - incFrom.Z);
                StationBlockAxis.OrientedModulePoint(
                    escMod.X, escMod.Y, escMod.Axis, escMod.RailOffsetX, escMod.RailOffsetY,
                    incFrom.X + (incTo.X - incFrom.X) * tVal + 0.5,
                    incFrom.Y + (incTo.Y - incFrom.Y) * tVal + 0.5,
                    out double wx, out double wy);
                Assert.AreEqual((float)wx, g.OriginalPoint.x, 1e-4f, "escalator guide X must use OrientedModulePoint");
                Assert.AreEqual((float)wy, g.OriginalPoint.y, 1e-4f, "escalator guide Y must use OrientedModulePoint");
            }

            var liftMod = doc.Modules.First(m => m.Id == "lift-29");
            var liftConns = conns.Where(g => g.ModuleId == "lift-29").ToArray();
            Assert.AreEqual(2, liftConns.Length);
            StationBlockAxis.OrientedModulePoint(
                liftMod.X, liftMod.Y, liftMod.Axis, liftMod.RailOffsetX, liftMod.RailOffsetY,
                liftMod.X + 1.5, liftMod.Y + 1.5, out double lwx, out double lwy);
            Assert.AreEqual((float)lwx, liftConns[0].OriginalPoint.x, 1e-4f, "lift guide X must use OrientedModulePoint");
            Assert.AreEqual((float)lwy, liftConns[0].OriginalPoint.y, 1e-4f, "lift guide Y must use OrientedModulePoint");

            // Rotated escalator midpoint must be present in packed passenger support.
            int escOwner = plan.ModuleOwnerById["esc-29"];
            int escOff = plan.PackedOffsetOf(escOwner);
            StationBlockAxis.OrientedModulePoint(
                escMod.X, escMod.Y, escMod.Axis, escMod.RailOffsetX, escMod.RailOffsetY,
                25 + 0.5 + (43 - 25) * 0.25, -14 + 0.5, out double mwx, out double mwy);
            int supX = (int)Math.Floor(mwx + plan.Direction.x * escOff);
            int supY = (int)Math.Floor(mwy + plan.Direction.y * escOff);
            Assert.IsTrue(plan.PassengerSupport.Contains(new StationCellKey(supX, supY, -13)),
                "rotated escalator midpoint must be included in packed passenger support");
        }

        [Test]
        public void AngledEscalatorAndPillarUseOrientedCollisionBoxes() {
            const int z = -5;
            var floor = new List<StationCellKey>(SlabRun(6, -76, 28, -62, z, 29));
            // Add floor around the real rotated upper landing near (46,-69,-5) too.
            for (int x = 44; x <= 49; x++) {
                for (int y = -71; y <= -66; y++) floor.Add(new StationCellKey(x, y, z));
            }
            var empty = Blank();
            var withFloor = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), floor, 29));
            var floorCells = (JArray)JObject.Parse(withFloor.Document.NormalizedJson)["static"]["cells"];

            var escJson = new JObject {
                ["id"] = "esc-594",
                ["type"] = "escalator",
                ["storeyHeight"] = 5,
                ["x"] = 69,
                ["y"] = -57,
                ["z"] = -20,
                ["rot"] = 3,
                ["axis"] = 29,
                ["railOffset"] = new JArray(-0.20344614050743814, 0.5849964392521372),
                ["from"] = new JObject { ["x"] = 69, ["y"] = -57, ["z"] = -20 },
                ["to"] = new JObject { ["x"] = 43, ["y"] = -57, ["z"] = -5 },
                ["cfg"] = new JObject { ["incline"] = 30, ["dir"] = "up", ["width"] = 2 },
            };
            var pillarJson = OrientedModJson("p-2291", "pillar", 51, -52, z, 29, 1, 1, 1,
                new JObject { ["size"] = "thick", ["height"] = 4 });
            var loaded = Blank(cells: floorCells, modules: new JArray { escJson, pillarJson });

            // 1. Unrotated local escalator end (43,-56,-5) must NOT have a phantom collision box.
            StationBlockAxis.OrientedCellCenter(43, -56, 29, out double px, out double py);
            var phantomFence = StationModulePlacement.Resolve(loaded.Index, new StationPlacementRequest {
                ToolType = "fence-steel-blue",
                Axis = 29,
                Rotation = 0,
                Hit = new StationPlacementHit(43, -56, z, 43, -56, z + 1, true, new StationPoint(px, py, z + 1), z + 1),
            });
            Assert.IsTrue(phantomFence.Ok, "unrotated local escalator end (43,-56,-5) must not block fence: " + phantomFence.Reason);

            // 2. Real rotated upper landing near (46,-69,-5) still blocks placement.
            var realLanding = StationModulePlacement.Resolve(loaded.Index, new StationPlacementRequest {
                ToolType = "fence-steel-blue",
                Axis = 0,
                Rotation = 0,
                Hit = new StationPlacementHit(46, -69, z, 46, -69, z + 1, true, new StationPoint(46.5, -68.5, z + 1), z + 1),
            });
            Assert.IsFalse(realLanding.Ok, "rotated escalator upper landing near (46,-69,-5) must still block equipment");

            // 3. Thick 29° pillar at (51,-52,-5) blocks its own tile and allows fences on all 4 adjacent 29° tiles (including (51,-51,-5)).
            StationBlockAxis.OrientedCellCenter(51, -52, 29, out double pwx, out double pwy);
            var onPillar = StationModulePlacement.Resolve(loaded.Index, new StationPlacementRequest {
                ToolType = "fence-steel-blue",
                Axis = 29,
                Rotation = 1,
                Hit = new StationPlacementHit(51, -52, z, 51, -52, z + 1, true, new StationPoint(pwx, pwy, z + 1), z + 1),
            });
            Assert.IsFalse(onPillar.Ok, "fence on the pillar tile itself must be blocked");

            int[,] steps = { { 1, 0, 0 }, { -1, 0, 0 }, { 0, 1, 1 }, { 0, -1, 1 } };
            for (int i = 0; i < 4; i++) {
                StationBlockAxis.AxisStep(51, -52, z, 29, steps[i, 0], steps[i, 1], out int nx, out int ny);
                StationBlockAxis.OrientedCellCenter(nx, ny, 29, out double awx, out double awy);
                var adjFence = StationModulePlacement.Resolve(loaded.Index, new StationPlacementRequest {
                    ToolType = "fence-steel-blue",
                    Axis = 29,
                    Rotation = steps[i, 2],
                    Hit = new StationPlacementHit(nx, ny, z, nx, ny, z + 1, true, new StationPoint(awx, awy, z + 1), z + 1),
                });
                Assert.IsTrue(adjFence.Ok, $"adjacent 29° fence at ({nx},{ny},{z}) must not collide with rotated pillar: {adjFence.Reason}");
            }
        }

        [Test]
        public void ZeroMetreCeilingFloodStaysBoundedInside29DegWallsAndSupportsStraddlingHitPoint() {
            const int axis = 29;
            var roomFloor = SlabRun(0, 0, 9, 5, -5, axis);
            var wallCoords = new List<StationCellKey>();
            for (int z = -4; z <= -1; z++) {
                wallCoords.AddRange(SlabRun(-1, -1, 10, -1, z, axis));
                wallCoords.AddRange(SlabRun(-1, 6, 10, 6, z, axis));
                wallCoords.AddRange(SlabRun(-1, 0, -1, 5, z, axis));
                wallCoords.AddRange(SlabRun(10, 0, 10, 5, z, axis));
            }
            var state = Blank();
            state = Apply(state, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(state.Index), roomFloor, axis));
            state = Apply(state, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(state.Index), wallCoords, axis));

            var snapshot = StationPaintSnapshot.FromIndex(state.Index);
            var anchorFloor = StationBlockAxis.AxisAddress(axis, 5, 3, -5);
            StationBlockAxis.OrientedCellCenter(anchorFloor.X, anchorFloor.Y, axis, out double cx, out double cy);
            var seed = new StationCellKey((int)Math.Floor(cx), (int)Math.Floor(cy), 0);

            var region = StationFinishEdits.FloodRegion(snapshot, seed, StationFace.Bottom, out var overLimit, out var gfRegion, 0, cx, cy);
            Assert.IsFalse(overLimit, "z=0 ceiling flood must not leak through 1 m-thick 29° walls");
            Assert.AreEqual(0, region.Count, "derived 29° ground faces replace jagged 0° ceiling cells inside the 29° room");
            Assert.AreEqual(60, gfRegion.Count, $"expected exact 10x6 = 60 oriented 29° ceiling tiles, got {gfRegion.Count}");

            var coveredGf = new HashSet<StationGroundFaceKey>(gfRegion);
            for (int u = 0; u < 10; u++) {
                for (int v = 0; v < 6; v++) {
                    var rc = StationBlockAxis.AxisAddress(axis, u, v, 0);
                    Assert.IsTrue(coveredGf.Contains(new StationGroundFaceKey("bottom", axis, rc.X, rc.Y)),
                        $"interior room tile ({u},{v}) ceiling must be covered");
                }
            }

            var outside = StationBlockAxis.AxisAddress(axis, 5, 8, 0);
            Assert.IsFalse(coveredGf.Contains(new StationGroundFaceKey("bottom", axis, outside.X, outside.Y)),
                "exterior z=0 ground must not be flooded");

            var seedGf = new StationGroundFaceKey("bottom", axis, anchorFloor.X, anchorFloor.Y);
            var streamedGf = new List<StationGroundFaceKey> { seedGf };
            StationFinishEdits.FloodRegionProgressive(
                snapshot, seed, StationFace.Bottom,
                null,
                batch => streamedGf.AddRange(batch),
                null,
                out var progOverLimit,
                out var anchorExposed,
                0, cx, cy, seedGf);
            Assert.IsFalse(progOverLimit);
            Assert.IsTrue(anchorExposed);
            CollectionAssert.AreEquivalent(gfRegion, streamedGf, "FloodRegionProgressive must match FloodRegion");

            // Clicking the interior fragment of straddling cell (7,3,0) must stay bounded inside the room.
            var planIdx = snapshot.PlanIndex;
            var straddleSq = new List<PlanPoint[]> {
                new[] { new PlanPoint(7, 3), new PlanPoint(8, 3), new PlanPoint(8, 4), new PlanPoint(7, 4) }
            };
            var occ = new List<PlanPoint[]>();
            foreach (var e in planIdx.EntriesInBox(7, 3, 8, 4, -1)) occ.AddRange(e.Polys);
            var frags = StationBlockPlans.SubtractPolygons(straddleSq, occ);
            Assert.GreaterOrEqual(frags.Count, 2, "cell (7,3,0) must straddle the 29° wall");
            bool matchedRoom = false;
            for (int fi = 0; fi < frags.Count; fi++) {
                double fx = 0, fy = 0;
                for (int pi = 0; pi < frags[fi].Length; pi++) { fx += frags[fi][pi].X; fy += frags[fi][pi].Y; }
                fx /= frags[fi].Length; fy /= frags[fi].Length;
                var fragRegion = StationFinishEdits.FloodRegion(snapshot, new StationCellKey(7, 3, 0), StationFace.Bottom,
                    out var fOver, out var fGfRegion, 0, fx, fy);
                if (!fOver && fragRegion.Count == 0 && fGfRegion.Count == gfRegion.Count) matchedRoom = true;
            }
            Assert.IsTrue(matchedRoom, "interior fragment of straddling cell (7,3,0) must match exact 60 oriented room ceiling tiles");
        }

        [Test]
        public void OrientedEscalatorStairWalkwayAndLiftFollowBuildAxisPlusQuarterTurns() {
            const int axis = 29;
            const int z = -10;
            var floor = new List<StationCellKey>(SlabRun(-15, -15, 25, 25, z, axis));
            var empty = Blank();
            var loaded = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), floor, axis));
            var anchor = StationBlockAxis.AxisAddress(axis, 5, 5, z);
            StationBlockAxis.OrientedCellCenter(anchor.X, anchor.Y, axis, out double wx, out double wy);
            StationBlockAxis.OrientedModuleAnchor(anchor.X, anchor.Y, axis, out bool expOff, out double expOx, out double expOy, out int expAxis);
            Assert.AreEqual(axis, expAxis);

            string[] tools = { "escalator", "stair-straight", "stair-centerForward", "walkway", "lift", "bench-steel-1" };
            foreach (var tool in tools) {
                for (int rot = 0; rot < 4; rot++) {
                    var req = new StationPlacementRequest {
                        ToolType = tool,
                        Axis = axis,
                        Rotation = rot,
                        WalkwayRun = 8,
                        Hit = new StationPlacementHit(anchor.X, anchor.Y, z, anchor.X, anchor.Y, z + 1, true, new StationPoint(wx, wy, z + 1), z + 1),
                    };
                    var plan = StationModulePlacement.Resolve(loaded.Index, req);
                    Assert.IsTrue(plan.Ok, $"{tool} at axis={axis} rot={rot} should resolve ok, got '{plan.Reason}'");
                    Assert.AreEqual(axis, plan.Candidate.Axis, $"{tool} rot={rot} must inherit buildAxis={axis}");
                    Assert.AreEqual(rot, plan.Candidate.Rotation, $"{tool} must preserve quarter-turn rot={rot}");
                    Assert.AreEqual(expOff, plan.Candidate.HasRailOffset, $"{tool} rot={rot} railOffset presence");
                    Assert.Less(Math.Abs(plan.Candidate.RailOffsetX - expOx), 1e-6, $"{tool} rot={rot} RailOffsetX");
                    Assert.Less(Math.Abs(plan.Candidate.RailOffsetY - expOy), 1e-6, $"{tool} rot={rot} RailOffsetY");
                    var rec = StationModulePlacement.ToRecord(plan.Candidate);
                    Assert.Less(Math.Abs(rec.EffectiveRotation - (rot + axis / 90.0)), 1e-6, $"{tool} rot={rot} EffectiveRotation must be rot + 29/90");
                }
            }
        }

        [Test]
        public void WallBeside29DegStairAndEscalatorIsNotFalselyBlocked() {
            const int axis = 29;
            var floor = new List<StationCellKey>(SlabRun(-4, -8, 30, 8, -20, axis));
            var empty = Blank();
            var withFloor = Apply(empty, StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(empty.Index), floor, axis));
            var floorCells = (JArray)JObject.Parse(withFloor.Document.NormalizedJson)["static"]["cells"];

            var sA = StationBlockAxis.AxisAddress(axis, 26, 0, -20);
            var eA = StationBlockAxis.AxisAddress(axis, 28, -2, -20);
            StationBlockAxis.OrientedModuleAnchor(sA.X, sA.Y, axis, out _, out double sox, out double soy, out _);
            StationBlockAxis.OrientedModuleAnchor(eA.X, eA.Y, axis, out _, out double eox, out double eoy, out _);
            var stairFlights = new JArray();
            for (int f = 0; f < 6; f++) {
                stairFlights.Add(new JObject {
                    ["from"] = new JObject { ["x"] = sA.X - f * 4, ["y"] = sA.Y, ["z"] = -20.0 + f * 2.5 },
                    ["to"] = new JObject { ["x"] = sA.X - (f + 1) * 4, ["y"] = sA.Y, ["z"] = -20.0 + (f + 1) * 2.5 },
                });
            }
            var stairJson = new JObject {
                ["id"] = "stair-29-side",
                ["type"] = "stair",
                ["x"] = sA.X,
                ["y"] = sA.Y,
                ["z"] = -20,
                ["rot"] = 3,
                ["axis"] = axis,
                ["railOffset"] = new JArray(sox, soy),
                ["from"] = new JObject { ["x"] = sA.X, ["y"] = sA.Y, ["z"] = -20 },
                ["to"] = new JObject { ["x"] = sA.X - 24, ["y"] = sA.Y, ["z"] = -5 },
                ["cfg"] = new JObject { ["style"] = "centerForward", ["width"] = 2.79, ["flights"] = stairFlights },
            };
            var escJson = new JObject {
                ["id"] = "esc-29-side",
                ["type"] = "escalator",
                ["storeyHeight"] = 5,
                ["x"] = eA.X,
                ["y"] = eA.Y,
                ["z"] = -20,
                ["rot"] = 3,
                ["axis"] = axis,
                ["railOffset"] = new JArray(eox, eoy),
                ["from"] = new JObject { ["x"] = eA.X, ["y"] = eA.Y, ["z"] = -20 },
                ["to"] = new JObject { ["x"] = eA.X - 26, ["y"] = eA.Y, ["z"] = -5 },
                ["cfg"] = new JObject { ["incline"] = 30, ["dir"] = "up", ["width"] = 2 },
            };
            var pA = StationBlockAxis.AxisAddress(axis, 30, 6, -20);
            var psdJson = new JObject {
                ["id"] = "edge-29-side",
                ["type"] = "platform-edge",
                ["x"] = pA.X,
                ["y"] = pA.Y,
                ["z"] = -20,
                ["w"] = 40,
                ["rot"] = 2.0 + axis / 90.0,
                ["cfg"] = new JObject { ["name"] = "站台门", ["line"] = "13", ["dir"] = "down", ["side"] = "right", ["psd"] = "full", ["from"] = "track-13" },
            };
            var loaded = Blank(cells: floorCells, modules: new JArray { stairJson, escJson, psdJson });
            var editWorld = StationCellEditWorld.Build(loaded.Index, new StationCellReservations(loaded.Index));

            var outerWalls = new List<StationCellKey>();
            for (int z = -14; z <= -6; z++) {
                for (int dx = -24; dx <= 0; dx++) {
                    StationBlockAxis.AxisStep(sA.X, sA.Y, z, axis, dx, 3, out int nsx, out int nsy);
                    outerWalls.Add(new StationCellKey(nsx, nsy, z));
                    StationBlockAxis.AxisStep(eA.X, eA.Y, z, axis, dx, -1, out int sex, out int sey);
                    outerWalls.Add(new StationCellKey(sex, sey, z));
                }
            }
            var outerCheck = StationCellPlanner.CheckBlockCells(editWorld, outerWalls, axis);
            Assert.AreEqual(0, outerCheck.Blocked.Count, $"expected 0 blocked cells on outer 29° walls, got {outerCheck.Blocked.Count} ({outerCheck.Reason})");

            StationBlockAxis.AxisStep(sA.X, sA.Y, -14, axis, -6, 1, out int inSx, out int inSy);
            StationBlockAxis.AxisStep(eA.X, eA.Y, -14, axis, -8, 0, out int inEx, out int inEy);
            var innerCheck = StationCellPlanner.CheckBlockCells(editWorld, new[] {
                new StationCellKey(inSx, inSy, -14),
                new StationCellKey(inEx, inEy, -14),
            }, axis);
            Assert.AreEqual(2, innerCheck.Blocked.Count, "cells inside 29° stair/escalator openings must stay blocked");
        }
    }
}

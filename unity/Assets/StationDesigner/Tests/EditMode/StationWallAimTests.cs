using System;
using Metro.Build;
using Metro.Persistence;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace Metro.EditModeTests {
    /// <summary>
    /// Plan 27 §5: the wall aim (`app/tools/moduleAim.ts`'s wall branch). A wall-mounted piece
    /// hangs on a column's face: the hit names the course and the piece stands on the floor at
    /// the column's foot. A non-floor-standing 玻璃板 is the one piece that follows the aimed
    /// course, because its size is a band of wall.
    /// </summary>
    public sealed class StationWallAimTests {
        static StationIndex index;

        /// <summary>
        /// A 8 × 8 pavement at 0 with a wall column at (2,2) from z = 1 to 3 and a second one
        /// from z = -1 (a column founded below the floor) at (5,5).
        /// </summary>
        static JObject Save() {
            var cells = new JArray();
            for (int x = 0; x < 8; x++) {
                for (int y = 0; y < 8; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                }
            }
            for (int z = 1; z <= 3; z++) {
                for (int x = 1; x <= 3; x++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = 2, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("wall") });
                }
            }
            for (int z = -1; z <= 2; z++) {
                cells.Add(new JObject { ["x"] = 5, ["y"] = 5, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("wall") });
            }
            return new JObject {
                ["format"] = "metro-save", ["formatVersion"] = 1, ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "Wall fixture", ["nameEn"] = "", ["city"] = "guangzhou", ["seed"] = 1234567,
                ["levelBase"] = 0, ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = cells, ["modules"] = new JArray(), ["lines"] = new JArray() },
            };
        }

        [SetUp]
        public void SetUp() {
            if (index == null) {
                var read = StationDocumentReader.Read(Save().ToString(Newtonsoft.Json.Formatting.None), StationSource.None);
                Assert.IsTrue(StationIndex.TryCreate(read.Document, out index, out var rejection), rejection?.ToString() ?? "");
            }
        }

        static StationPlacementRequest WallHit(string type, int cx, int cy, int cz, int px, int py) =>
            new StationPlacementRequest {
                ToolType = type,
                Rotation = 0,
                Hit = new StationPlacementHit(cx, cy, cz, px, py, cz, true,
                    new StationPoint(cx + 0.5, cy + 0.5, cz + 0.5), cz + 1),
            };

        [Test]
        public void ABracketSignUsesThePickedFaceAndWallOrPillarCourse() {
            var wall = WallHit("sign-bracket", 2, 2, 2, 2, 3);
            var plan = StationModulePlacement.Resolve(index, wall);
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("bracket", plan.Candidate.Text("mount"));
            Assert.AreEqual(1, plan.Candidate.Z);

            var save = Save();
            ((JArray)save["static"]["modules"]).Add(new JObject {
                ["id"] = "post", ["type"] = "pillar", ["x"] = 6, ["y"] = 2, ["z"] = 0,
                ["cfg"] = new JObject { ["size"] = "thick", ["height"] = 5 },
            });
            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(read.Document, out var withPillar, out _));
            var point = new StationPoint(6.82, 2.85, 3.37);
            var side = new StationPoint(1, 0, 0);
            var pillar = new StationPlacementRequest {
                ToolType = "sign-bracket", TargetModuleId = "post", ModulePoint = point,
                Hit = StationPlacementHit.FromNormal(point, side, true),
            };
            plan = StationModulePlacement.Resolve(withPillar, pillar);
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("post", plan.Candidate.Text("pillarId"));
            Assert.AreEqual(2, plan.Candidate.Z);
            Assert.AreEqual(3, plan.Candidate.Rotation);
            var record = StationModulePlacement.ToRecord(plan.Candidate);
            Assert.IsTrue(StationFootprints.TryClearance(record, out var bounds, out _));
            Assert.AreEqual(6.988, bounds.X0, 1e-8);
            Assert.Greater(bounds.X1, 7.9);
        }

        [TestCase("tri-plan:w", .1, 0, .7, 0, -1, 2, .5, 0)]
        [TestCase("tri-upper:n", 1, .88, .2, 1, 0, -1, 1, .915)]
        [TestCase("tri-lower:n", 1, .86, .4, 1, 0, -1, 1, .725)]
        [TestCase("tri-plan:w", .5, .5, .7, 1, 0, -.5, .5, .5)]
        [TestCase("half-wall:e", .5, .5, .7, -1, 0, 1, .5, .5)]
        [TestCase("half-corner:e", .7, .5, .7, 0, -1, 2, .75, .5)]
        [TestCase("tri-upper:n", 1, .76, .6, 1, 0, -1, 1, .915)]
        [TestCase("tri-lower:n", 1, .4, .8, 1, 0, -1, 1, .725)]
        public void BracketSignFitsTheSolidShapedFace(string tag, double x, double y, double z,
                int dx, int dy, double turn, double contactX, double contactY) {
            var save = Save();
            ((JArray)save["static"]["cells"]).Add(new JObject {
                ["x"] = 6, ["y"] = 6, ["z"] = 2, ["fill"] = "solid", ["tags"] = new JArray(tag),
            });
            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(read.Document, out var shaped, out _));
            var plan = StationModulePlacement.Resolve(shaped, new StationPlacementRequest {
                ToolType = "sign-bracket",
                Hit = new StationPlacementHit(6, 6, 2, 6 + dx, 6 + dy, 2, true,
                    new StationPoint(6 + x, 6 + y, 2 + z), 2 + z),
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            var record = StationModulePlacement.ToRecord(plan.Candidate);
            Assert.IsTrue(StationBracketFaces.TryPose(record.Config, out var face));
            Assert.AreEqual(0, Math.Sin((face.Turn - turn) * Math.PI / 4), 1e-8);
            Assert.AreEqual(contactX, face.X, 1e-8);
            Assert.AreEqual(contactY, face.Y, 1e-8);
            Assert.IsTrue(StationBracketFaces.Supported(shaped.GetCell(6, 6, 2), face));
        }

        [TestCase("light-spot", "half-wall:n", .5, .5, .5, 0, -1, 2, .5, .5, 0)]
        [TestCase("light-wall", "half-wall:n", .5, .5, .5, 0, -1, 2, .5, .5, 0)]
        [TestCase("light-spot", "half-corner:e", .7, .5, .5, 0, -1, 2, .75, .5, 0)]
        [TestCase("light-wall", "half-corner:e", .7, .5, .5, 0, -1, 2, .75, .5, 0)]
        [TestCase("light-wall", "half-wall:n", 1, .75, .5, 1, 0, -1, 1, .75, 0)]
        [TestCase("light-spot", "half-wall:n", 1, .75, .5, 1, 0, -1, 1, .75, 0)]
        [TestCase("tunnel-junction-box", "half-corner:e", .7, .5, .5, 0, -1, 2, .75, .5, 0)]
        [TestCase("light-spot", "tri-plan:w", .5, .5, .5, 1, 0, -.5, .5, .5, 0)]
        [TestCase("light-wall", "tri-plan:w", .5, .5, .5, 1, 0, -.5, .5, .5, 0)]
        [TestCase("light-spot", "tri-upper:n", 1, .85, .3, 1, 0, -1, 1, .82, -.12)]
        public void WallLightsFitShapedWallFaces(string toolType, string tag, double x, double y, double z,
                int dx, int dy, double turn, double contactX, double contactY, double lift) {
            var save = Save();
            ((JArray)save["static"]["cells"]).Add(new JObject {
                ["x"] = 6, ["y"] = 6, ["z"] = 2, ["fill"] = "solid", ["tags"] = new JArray(tag),
            });
            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(read.Document, out var shaped, out _));
            var plan = StationModulePlacement.Resolve(shaped, new StationPlacementRequest {
                ToolType = toolType,
                Hit = new StationPlacementHit(6, 6, 2, 6 + dx, 6 + dy, 2, true,
                    new StationPoint(6 + x, 6 + y, 2 + z), 2 + z),
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            var record = StationModulePlacement.ToRecord(plan.Candidate);
            Assert.IsTrue(StationBracketFaces.TryWallFace(record.Config, out var face));
            Assert.AreEqual(0, Math.Sin((face.Turn - turn) * Math.PI / 4), 1e-8);
            Assert.AreEqual(contactX, face.X, 1e-8);
            Assert.AreEqual(contactY, face.Y, 1e-8);
            Assert.AreEqual(lift, face.Lift, 1e-8);
        }

        [TestCase("light-wall")]
        [TestCase("light-spot")]
        [TestCase("tunnel-junction-box")]
        public void CompactWallFixturesMountOnThickPillars(string toolType) {
            var save = Save();
            ((JArray)save["static"]["modules"]).Add(new JObject {
                ["id"] = "post", ["type"] = "pillar", ["x"] = 6, ["y"] = 2, ["z"] = 0,
                ["cfg"] = new JObject { ["size"] = "thick", ["height"] = 5 },
            });
            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(read.Document, out var withPillar, out _));
            var point = new StationPoint(6.5, 2.98, 2.5);
            var side = new StationPoint(0, 1, 0);
            var plan = StationModulePlacement.Resolve(withPillar, new StationPlacementRequest {
                ToolType = toolType, TargetModuleId = "post", ModulePoint = point,
                Hit = StationPlacementHit.FromNormal(point, side, true),
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("post", plan.Candidate.Text("pillarId"));
            var record = StationModulePlacement.ToRecord(plan.Candidate);
            Assert.IsTrue(StationBracketFaces.TryWallFace(record.Config, out var face));
            Assert.AreEqual(0.5, face.X, 1e-6);
            Assert.AreEqual(0.5 + 0.488, face.Y, 1e-6);
            Assert.AreEqual(0, face.Turn, 1e-6);
        }

        [Test]
        public void AllWallMountedObjectsMountOnHalfWallRunsAndTriPlanDiagonals() {
            var save = Save();
            var cells = (JArray)save["static"]["cells"];
            for (int x = 1; x <= 4; x++) {
                for (int z = 1; z <= 4; z++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = 6, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("half-wall:n"),
                    });
                }
            }
            for (int z = 1; z <= 3; z++) {
                cells.Add(new JObject {
                    ["x"] = 6, ["y"] = 6, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("tri-plan:w"),
                });
            }
            cells.Add(new JObject {
                ["x"] = 7, ["y"] = 5, ["z"] = 2, ["fill"] = "solid", ["tags"] = new JArray("tri-plan:w"),
            });
            cells.Add(new JObject {
                ["x"] = 5, ["y"] = 7, ["z"] = 2, ["fill"] = "solid", ["tags"] = new JArray("tri-plan:w"),
            });
            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(read.Document, out var shaped, out _));

            foreach (var tool in new[] { "light-spot", "light-wall", "billboard-wide", "glass-2x2", "mirror",
                    "linemap-wall", "monitor-wall", "sign-wall", "urinal", "tvm-recharge-wall",
                    "tunnel-wall-light", "exit-doorway-2" }) {
                var plan = StationModulePlacement.Resolve(shaped, new StationPlacementRequest {
                    ToolType = tool,
                    Hit = new StationPlacementHit(2, 6, 2, 2, 5, 2, true,
                        new StationPoint(2.5, 6.5, 2.5), 2.5),
                });
                Assert.IsTrue(plan.Ok, tool + ": " + plan.Reason);
                var rec = StationModulePlacement.ToRecord(plan.Candidate);
                Assert.IsTrue(StationBracketFaces.TryWallFace(rec.Config, out var face), tool + " stores wallFace");
                Assert.AreEqual(0, Math.Sin((face.Turn - 2) * Math.PI / 4), 1e-8, tool + " faces -Y");
            }

            foreach (var tool in new[] { "urinal", "tvm-recharge-wall", "mirror", "tunnel-wall-light", "exit-doorway-1" }) {
                var plan = StationModulePlacement.Resolve(shaped, new StationPlacementRequest {
                    ToolType = tool,
                    Hit = new StationPlacementHit(6, 6, 2, 7, 6, 2, true,
                        new StationPoint(6.5, 6.5, 2.5), 2.5),
                });
                Assert.IsTrue(plan.Ok, tool + " on tri-plan: " + plan.Reason);
                var rec = StationModulePlacement.ToRecord(plan.Candidate);
                Assert.IsTrue(StationBracketFaces.TryWallFace(rec.Config, out var face));
                Assert.AreEqual(0, Math.Sin((face.Turn - (-0.5)) * Math.PI / 4), 1e-8);
            }
        }

        [Test]
        public void CenteredThinWallsAndCornersSnapWallDecorAndCalculateMaterialFaces() {
            var save = Save();
            var cells = (JArray)save["static"]["cells"];
            for (int x = 1; x <= 4; x++) {
                for (int z = 1; z <= 4; z++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = 6, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("wall", "half-wall:cx"),
                    });
                }
            }
            cells.Add(new JObject {
                ["x"] = 6, ["y"] = 6, ["z"] = 2, ["fill"] = "solid", ["tags"] = new JArray("wall", "half-corner:c"),
            });
            cells.Add(new JObject { ["x"] = 2, ["y"] = 7, ["z"] = 2, ["fill"] = "solid" });
            cells.Add(new JObject { ["x"] = 2, ["y"] = 5, ["z"] = 2, ["fill"] = "solid" });

            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(read.Document, out var shaped, out _));

            // 1. Wall decor snapping on both south (y=6.25) and north (y=6.75) faces of centered thin wall
            foreach (var tool in new[] { "light-spot", "light-wall", "billboard-wide", "glass-2x2", "mirror",
                    "linemap-wall", "monitor-wall", "sign-wall", "urinal", "tvm-recharge-wall",
                    "tunnel-wall-light" }) {
                var planS = StationModulePlacement.Resolve(shaped, new StationPlacementRequest {
                    ToolType = tool,
                    Hit = new StationPlacementHit(3, 6, 2, 3, 5, 2, true, new StationPoint(3.5, 6.25, 2.5), 2.5),
                });
                Assert.IsTrue(planS.Ok, tool + " south: " + planS.Reason);
                var recS = StationModulePlacement.ToRecord(planS.Candidate);
                Assert.IsTrue(StationBracketFaces.TryWallFace(recS.Config, out var faceS), tool + " stores wallFace S");
                Assert.AreEqual(0.25, faceS.Y, 1e-6);

                var planN = StationModulePlacement.Resolve(shaped, new StationPlacementRequest {
                    ToolType = tool,
                    Hit = new StationPlacementHit(3, 6, 2, 3, 7, 2, true, new StationPoint(3.5, 6.75, 2.5), 2.5),
                });
                Assert.IsTrue(planN.Ok, tool + " north: " + planN.Reason);
                var recN = StationModulePlacement.ToRecord(planN.Candidate);
                Assert.IsTrue(StationBracketFaces.TryWallFace(recN.Config, out var faceN), tool + " stores wallFace N");
                Assert.AreEqual(0.75, faceN.Y, 1e-6);
            }

            // 2. Centered corner snaps compact wall fixtures on all 4 sides
            var ccPlan = StationModulePlacement.Resolve(shaped, new StationPlacementRequest {
                ToolType = "light-wall",
                Hit = new StationPlacementHit(6, 6, 2, 7, 6, 2, true, new StationPoint(6.75, 6.5, 2.5), 2.5),
            });
            Assert.IsTrue(ccPlan.Ok, "light-wall on centered corner: " + ccPlan.Reason);
            Assert.IsTrue(StationBracketFaces.TryWallFace(StationModulePlacement.ToRecord(ccPlan.Candidate).Config, out var ccFace));
            Assert.AreEqual(0.75, ccFace.X, 1e-6);

            // 3. Material face calculation: inset N/S faces stay present even with solid neighbours at y±1, and flood runs across x=1..4
            var snapshot = StationPaintSnapshot.FromDocument(read.Document);
            Assert.IsTrue(StationFinishEdits.FacePresent(snapshot, new StationCellKey(2, 6, 2), StationFace.N));
            Assert.IsTrue(StationFinishEdits.FacePresent(snapshot, new StationCellKey(2, 6, 2), StationFace.S));
            Assert.IsFalse(StationFinishEdits.FacePresent(snapshot, new StationCellKey(2, 6, 2), StationFace.E));
            Assert.IsFalse(StationFinishEdits.FacePresent(snapshot, new StationCellKey(2, 6, 2), StationFace.W));
            var flood = StationFinishEdits.FloodRegion(snapshot, new StationCellKey(2, 6, 2), StationFace.N, out _);
            Assert.AreEqual(16, flood.Count, "4 wide x 4 tall centered thin wall flood covers all 16 cells");

            // 4. T-junction: perpendicular centered Y thin wall at x=3, y=9, z=1..4 abutting full wall at x=0..6, y=10, z=1..4
            var tSave = Save();
            var tCells = (JArray)tSave["static"]["cells"];
            for (int x = 0; x <= 6; x++) {
                for (int z = 1; z <= 4; z++) {
                    tCells.Add(new JObject { ["x"] = x, ["y"] = 10, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("wall") });
                }
            }
            for (int z = 1; z <= 4; z++) {
                tCells.Add(new JObject { ["x"] = 3, ["y"] = 9, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("wall", "half-wall:cy") });
            }
            var tRead = StationDocumentReader.Read(tSave.ToString(), StationSource.None);
            var tSnap = StationPaintSnapshot.FromDocument(tRead.Document);
            var tFloodLeft = StationFinishEdits.FloodRegion(tSnap, new StationCellKey(1, 10, 2), StationFace.S, out _);
            Assert.IsFalse(tFloodLeft.Exists(c => c.X > 3), "left wall flood must not cross centered thin wall T-junction to X > 3");
            var tFloodRight = StationFinishEdits.FloodRegion(tSnap, new StationCellKey(5, 10, 2), StationFace.S, out _);
            Assert.IsFalse(tFloodRight.Exists(c => c.X < 3), "right wall flood must not cross centered thin wall T-junction to X < 3");
        }

        [Test]
        public void AWallPieceStandsOnTheFloorAtTheFootOfTheColumn() {
            // The pointer hits the wall course at (2,2,2) from the air cell (2,3,2) in front.
            var at = StationModulePlacement.AimCell(index, WallHit("monitor-wall", 2, 2, 2, 2, 3));
            Assert.AreEqual(2, at.X, 0.001, "the anchor is the cell in front of the wall");
            Assert.AreEqual(3, at.Y, 0.001);
            Assert.AreEqual(0, at.Z, 0.001, "and stands on the pavement the column was raised from");
        }

        [Test]
        public void AColumnFoundedBelowTheFloorAnchorsOnItsOwnBase() {
            // The column at (5,5) starts a course below the pavement, so the exposed floor in
            // front of it is the pavement itself.
            var at = StationModulePlacement.AimCell(index, WallHit("monitor-wall", 5, 5, 2, 4, 5));
            Assert.AreEqual(4, at.X, 0.001);
            Assert.AreEqual(0, at.Z, 0.001);
        }

        [Test]
        public void AGlassPanelFollowsTheCourseItWasAimedAt() {
            // A non-floor-standing glass panel is a band of wall, so it hangs over the course
            // the pointer named: one course below the hit cell.
            var at = StationModulePlacement.AimCell(index, WallHit("glass-2x2", 2, 2, 2, 2, 3));
            Assert.AreEqual(1, at.Z, 0.001, "the panel is pinned to the aimed course");
        }

        [Test]
        public void AMonitorWallPlacesOnTheWallItWasAimedAt() {
            var plan = StationModulePlacement.Resolve(index, WallHit("monitor-wall", 2, 2, 2, 2, 3));
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("monitor", plan.Candidate.Type);
            Assert.AreEqual("wall", plan.Candidate.Text("mount"));
            Assert.AreEqual(0, plan.Candidate.Z, "it stands on the floor, not on the course");
            Assert.AreEqual(3, plan.Candidate.Width);
        }

        [Test]
        public void AWallLineMapHangsItsTwoCellBoardOnABackedFace() {
            var plan = StationModulePlacement.Resolve(index, WallHit("linemap-wall", 2, 2, 2, 2, 3));
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("linemap", plan.Candidate.Type);
            Assert.AreEqual("wall", plan.Candidate.Text("mount"));
            Assert.AreEqual(2, plan.Candidate.Width, "the board is two cells wide");
            Assert.AreEqual(2, plan.Candidate.X, "centred on the aimed cell");
            Assert.AreEqual(3, plan.Candidate.Y, "and standing off the wall it hangs on");
            Assert.AreEqual(0, plan.Candidate.Z, "on the floor at the foot of the column");
        }

        [Test]
        public void AWallBillboardFacesTheBackingAndSavesItsExactElevation() {
            var request = WallHit("billboard-wide", 2, 2, 2, 2, 3);
            request.Rotation = 2;
            var plan = StationModulePlacement.Resolve(index, request);
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual(0, plan.Candidate.Rotation);
            Assert.AreEqual(-0.22, (double)StationModuleEdits.ToSaveRecord(plan.Candidate)["z"], 0.00001);
        }

        [TestCase(1)]
        [TestCase(2)]
        [TestCase(3)]
        [TestCase(4)]
        public void AWallExitKeepsItsBayCountAndBackingCourse(int bays) {
            var request = WallHit("exit-doorway-" + bays, 2, 2, 2, 2, 3);
            request.Rotation = 2;
            var plan = StationModulePlacement.Resolve(index, request);
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual(0, plan.Candidate.Rotation);
            Assert.AreEqual(bays, plan.Candidate.Number("bays"));
            Assert.AreEqual(2, plan.Candidate.Number("mountZ"));
            Assert.AreEqual("A", plan.Candidate.Text("name"));
        }

        [Test]
        public void AStandingLineMapTotemStandsOnTheFloor() {
            var plan = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "linemap-stand",
                Rotation = 0,
                Hit = new StationPlacementHit(4, 4, 0, 4, 4, 1, true, new StationPoint(4.5, 4.5, 1), 1),
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("stand", plan.Candidate.Text("mount"));
            Assert.IsFalse(StationFootprints.IsWallMounted(StationModulePlacement.ToRecord(plan.Candidate)),
                "the totem stands on the floor, it does not hang");
        }

        [Test]
        public void AStationNamePanelIsCutFromTheNameOnce() {
            // `calligraphyGeometry`: a 横排 band is `PAD + n × ADVANCE` rounded up to an **odd**
            // cell count (that odd width is what puts the run's centre on the aimed cell), and
            // a 竖排 column is always one cell wide.
            var band = StationCalligraphy.For("动物园", "h");
            // 0.3 + 3 × 0.86 = 2.88 → three cells, the odd count the rule asks for.
            Assert.AreEqual(3, band.Cells, "a three-character name spans three cells");
            Assert.AreEqual(1, band.PanelH, 0.0001, "横排 is a one-metre band");
            Assert.AreEqual(1.2, band.Bottom, 0.0001, "hung from 1.2 m");
            var column = StationCalligraphy.For("动物园", "v");
            Assert.AreEqual(1, column.Cells, "竖排 is one cell wide");
            Assert.AreEqual(2.6, column.PanelH, 0.0001, "capped by the column's 2.6 m ceiling");
            Assert.AreEqual(0.4, column.Bottom, 0.0001);
            // A two-character name wants 2.02 m, still three cells; a five-character name would
            // want 4.6 m and is capped by the band's own five-cell ceiling.
            Assert.AreEqual(3, StationCalligraphy.For("广州", "h").Cells);
            Assert.AreEqual(5, StationCalligraphy.For("动物园南门站", "h").Cells);
            // The courses a panel is backed on follow its bottom and height.
            Assert.AreEqual(2, StationCalligraphy.Courses(1.2, 1).Count, "1.2 → 2.2 crosses two courses");
        }

        [Test]
        public void ABillboardFillsItsVariantsRun() {
            // `billboardSpec(variant).w`: the sized 16:9 panels are six and seven cells wide,
            // and the run is centred on the aim like a track piece.
            var plan = StationModulePlacement.Resolve(index, WallHit("billboard-16x9-4m", 2, 2, 2, 2, 3));
            Assert.IsNotNull(plan.Candidate);
            Assert.AreEqual("billboard", plan.Candidate.Type);
            Assert.AreEqual("16x9-4m", plan.Candidate.Text("variant"));
            Assert.AreEqual(7, plan.Candidate.Width, "the four-metre 16:9 panel fills seven cells");
            // The board hangs on the wall's face (cell 2,3) and its seven-cell run is centred
            // on that anchored cell, so it starts three cells along: 2 - 3.
            Assert.AreEqual(-1, plan.Candidate.X, "centred on the anchored cell");
            Assert.AreEqual(3, plan.Candidate.Y);
            var bare = StationModulePlacement.Resolve(index, WallHit("billboard", 2, 2, 2, 2, 3));
            Assert.AreEqual("wide", bare.Candidate.Text("variant"), "a bare id is the small landscape");
            Assert.AreEqual(1, bare.Candidate.Width);
            var twoMetre = StationModulePlacement.Resolve(index, WallHit("billboard-16x9-2m", 2, 2, 2, 2, 3));
            Assert.IsNotNull(twoMetre.Candidate);
            Assert.AreEqual("16x9-2m", twoMetre.Candidate.Text("variant"));
            Assert.AreEqual(4, twoMetre.Candidate.Width, "the two-metre 16:9 panel fills four cells");
            var twoMetre4x3 = StationModulePlacement.Resolve(index, WallHit("billboard-4x3-2m", 2, 2, 2, 2, 3));
            Assert.IsNotNull(twoMetre4x3.Candidate);
            Assert.AreEqual("4x3-2m", twoMetre4x3.Candidate.Text("variant"));
            Assert.AreEqual(3, twoMetre4x3.Candidate.Width, "the two-metre 4:3 panel fills three cells");
        }

        [Test]
        public void ABillboardRollsItsPosterFromItsId() {
            // `randomAdSlug`: the poster is deterministic in the module id, so the same click
            // hangs the same campaign and a redo never reshuffles the wall.
            var plan = StationModulePlacement.Resolve(index, WallHit("billboard-16x9-4m", 2, 2, 2, 2, 3));
            var draft = plan.Candidate;
            draft.Id = "billboard-7";
            Assert.IsTrue(StationAdPosters.RollFor(draft), "a fresh screen takes a poster");
            string poster = draft.Text("poster");
            Assert.IsFalse(string.IsNullOrEmpty(poster), "and the slug is real");
            draft.Config.Remove("poster");
            StationAdPosters.RollFor(draft);
            Assert.AreEqual(poster, draft.Text("poster"), "the same id rolls the same campaign");
            // A landscape panel never prints a portrait poster.
            bool landscape = false;
            foreach (var choice in StationAdPosters.PostersFor(StationAdPosters.Shape.Landscape))
                if (choice.Slug == poster) landscape = true;
            Assert.IsTrue(landscape, "a 16:9 panel takes a landscape poster");
        }

        [Test]
        public void AWallSignIsBornWithAComposedFront() {
            // `defaultSignLayout`: four components on the board's centre line  arrow-left, the
            // line badge, the exit icon, arrow-right  and a wall sign has no back at all.
            var plan = StationModulePlacement.Resolve(index, WallHit("sign-wall", 2, 2, 2, 2, 3));
            Assert.IsNotNull(plan.Candidate);
            Assert.AreEqual("sign", plan.Candidate.Type);
            Assert.AreEqual("wall", plan.Candidate.Text("mount"));
            var front = plan.Candidate.Text("front");
            StringAssert.Contains("\"kind\":\"arrow\"", front);
            StringAssert.Contains("\"kind\":\"icon\"", front);
            int components = 0;
            int at = 0;
            while ((at = front.IndexOf("\"kind\"", at, StringComparison.Ordinal)) >= 0) { components++; at += 6; }
            Assert.AreEqual(3, components, "arrow, exit icon, arrow  no line badge in this fixture");
            Assert.AreEqual("[]", plan.Candidate.Text("back").Replace(" ", ""), "a wall sign has no back");
        }

        [Test]
        public void AStationWithNoLinePrintsNoShield() {
            // No saved line in the fixture, so the default front omits the badge rather than
            // claiming a line the station does not have.
            var plan = StationModulePlacement.Resolve(index, WallHit("sign-wall", 2, 2, 2, 2, 3));
            Assert.IsFalse(plan.Candidate.Text("front").Contains("\"kind\":\"line\""),
                "no line, no shield");
        }

        [Test]
        public void AWallPieceWithNothingToHangOnIsRefused() {
            // The air cell (7,7) has no wall anywhere near it.
            var plan = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "monitor-wall",
                Rotation = 0,
                Hit = new StationPlacementHit(7, 7, 1, 7, 7, 2, true, new StationPoint(7.5, 7.5, 2), 2),
            });
            Assert.IsFalse(plan.Ok, "a wall piece needs a wall behind it");
        }

        [Test]
        public void WallMountedDecorDragsCleanlyAlongCenteredThinWallsAndHalfWalls() {
            var save = Save();
            var cells = (JArray)save["static"]["cells"];
            // Use y = 6 (clear of Save()'s existing full wall column at (5, 5, -1..2)).
            for (int x = 1; x <= 6; x++) {
                for (int z = 1; z <= 4; z++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = 6, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("wall", "half-wall:cx"),
                    });
                }
            }
            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(read.Document, out var thinIndex, out _));

            // Drag tunnel-cable-rack along both south (y=6.25) and north (y=6.75) faces of centered thin wall
            foreach (var (side, placeY, pointY, normalY, expectedRot, expectedLocalY) in new[] {
                ("south", 5, 6.25, 1, 2, 0.25),
                ("north", 7, 6.75, -1, 0, 0.75),
            }) {
                var template = new StationPlacementRequest {
                    ToolType = "tunnel-cable-rack",
                    Rotation = expectedRot,
                    HasWallLine = true,
                    WallCourse = 2,
                    WallNormalX = 0,
                    WallNormalY = normalY,
                    HasWallLocalPoint = true,
                    WallLocalX = 0.5,
                    WallLocalY = expectedLocalY,
                    WallLocalZ = 0.5,
                    Hit = new StationPlacementHit(1, 6, 2, 1, placeY, 2, true, new StationPoint(1.5, pointY, 2.5), 2.5),
                };
                var run = StationModuleRuns.PlanRun(
                    thinIndex,
                    template,
                    new StationCellKey(1, placeY, 2),
                    new StationCellKey(5, placeY, 2),
                    dragging: true,
                    remove: false);
                Assert.AreEqual(5, run.Accepted.Count, side + " accepted count (reason=" + run.Reason + ")");
                Assert.AreEqual(0, run.Blocked.Count, side + " blocked count");
                for (int i = 0; i < 5; i++) {
                    var draft = run.Accepted[i];
                    Assert.AreEqual(1 + i, draft.X, side + " X[" + i + "]");
                    Assert.AreEqual(6, draft.Y, side + " Y[" + i + "]");
                    Assert.AreEqual(expectedRot, draft.Rotation, side + " rot[" + i + "]");
                    var rec = StationModulePlacement.ToRecord(draft);
                    Assert.IsTrue(StationBracketFaces.TryWallFace(rec.Config, out var face), side + " wallFace[" + i + "]");
                    Assert.AreEqual(expectedLocalY, face.Y, 1e-6, side + " wallFace.Y[" + i + "]");
                }
            }

            // Drag 2 m billboard along half-wall:n inner face (y=6.5)
            var halfSave = Save();
            var halfCells = (JArray)halfSave["static"]["cells"];
            for (int x = 1; x <= 6; x++) {
                for (int z = 1; z <= 4; z++) {
                    halfCells.Add(new JObject {
                        ["x"] = x, ["y"] = 6, ["z"] = z, ["fill"] = "solid", ["tags"] = new JArray("wall", "half-wall:n"),
                    });
                }
            }
            var halfRead = StationDocumentReader.Read(halfSave.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(halfRead.Document, out var halfIndex, out _));
            var bbTemplate = new StationPlacementRequest {
                ToolType = "billboard-standard",
                Rotation = 2,
                HasWallLine = true,
                WallCourse = 2,
                WallNormalX = 0,
                WallNormalY = 1,
                HasWallLocalPoint = true,
                WallLocalX = 0.5,
                WallLocalY = 0.5,
                WallLocalZ = 0.5,
                Hit = new StationPlacementHit(2, 6, 2, 2, 5, 2, true, new StationPoint(2.5, 6.5, 2.5), 2.5),
            };
            var bbRun = StationModuleRuns.PlanRun(
                halfIndex,
                bbTemplate,
                new StationCellKey(2, 5, 2),
                new StationCellKey(6, 5, 2),
                dragging: true,
                remove: false);
            Assert.AreEqual(3, bbRun.Accepted.Count, "3 billboards across x=2..6 (reason=" + bbRun.Reason + ")");
            Assert.AreEqual(0, bbRun.Blocked.Count);
            foreach (var draft in bbRun.Accepted) {
                Assert.AreEqual(6, draft.Y);
                Assert.AreEqual(2, draft.Rotation);
                Assert.IsTrue(StationBracketFaces.TryWallFace(StationModulePlacement.ToRecord(draft).Config, out var face));
                Assert.AreEqual(0.5, face.Y, 1e-6);
            }
        }

        [Test]
        public void PsdEndCoverSelectsWithCoverLabelAndAcceptsWallAttachments() {
            var save = Save();
            var modules = (JArray)save["static"]["modules"];
            modules.Add(new JObject {
                ["id"] = "pe-1", ["type"] = "platform-edge", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["w"] = 6,
                ["cfg"] = new JObject { ["line"] = "1", ["name"] = "", ["dir"] = "up", ["side"] = "left", ["psd"] = "full" },
            });
            for (int x = 0; x < 4; x++) {
                modules.Add(new JObject {
                    ["id"] = "cover-" + x, ["type"] = "psd-end", ["x"] = x, ["y"] = 0, ["z"] = 4, ["rot"] = 0,
                    ["cfg"] = new JObject { ["psd"] = "full", ["variant"] = "cover", ["support"] = "pe-1", ["side"] = "left" },
                });
            }
            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(read.Document, out var index, out _));

            // 1. Selecting a cover reports "psd-end-cover" instead of "psd-end"
            var cover = index.GetModule("cover-1");
            Assert.IsNotNull(cover);
            Metro.App.StationEditSession.SelectModule(cover);
            Assert.AreEqual("psd-end-cover", Metro.App.StationEditSession.SelectionLabel);

            // 2. Wall-mounted fixtures and bracket signs snap and validate on both cover faces
            foreach (var (placeY, hitY, expectedRot) in new[] { (1, 0.28, 0), (-1, 0.04, 2) }) {
                foreach (var tool in new[] { "light-wall", "exit-light-wall", "ac-unit-compact", "sign-wall" }) {
                    var plan = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                        ToolType = tool,
                        Rotation = expectedRot,
                        TargetModuleId = cover.Id,
                        ModulePoint = new StationPoint(1.5, hitY, 4.5),
                        Hit = new StationPlacementHit(1, 0, 4, 1, placeY, 4, true, new StationPoint(1.5, hitY, 4.5), 4.5),
                    });
                    Assert.IsTrue(plan.Ok, tool + " on cover face y=" + hitY + " failed: " + plan.Reason);
                    var rec = StationModulePlacement.ToRecord(plan.Candidate);
                    Assert.IsTrue(StationBracketFaces.TryWallFace(rec.Config, out var face), tool + " stores wallFace");
                    Assert.AreEqual(hitY, face.Y, 1e-6, tool + " wallFace.Y");
                    Assert.AreEqual(expectedRot, plan.Candidate.Rotation, tool + " rotation");
                }

                var bracketPlan = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                    ToolType = "sign-bracket",
                    Rotation = expectedRot,
                    TargetModuleId = cover.Id,
                    ModulePoint = new StationPoint(1.5, hitY, 4.5),
                    Hit = new StationPlacementHit(1, 0, 4, 1, placeY, 4, true, new StationPoint(1.5, hitY, 4.5), 4.5),
                });
                Assert.IsTrue(bracketPlan.Ok, "sign-bracket on cover face y=" + hitY + " failed: " + bracketPlan.Reason);
                Assert.IsTrue(StationBracketFaces.TryPose(StationModulePlacement.ToRecord(bracketPlan.Candidate).Config, out _));
            }

            // 3. 2 m tall mirror needs two stacked cover courses
            var tallSingle = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "mirror",
                Width = 2,
                MirrorHeight = 2,
                Rotation = 0,
                TargetModuleId = cover.Id,
                ModulePoint = new StationPoint(1.5, 0.28, 4.5),
                Hit = new StationPlacementHit(1, 0, 4, 1, 1, 4, true, new StationPoint(1.5, 0.28, 4.5), 4.5),
            });
            Assert.IsFalse(tallSingle.Ok);
            Assert.AreEqual("wall", tallSingle.Reason);

            for (int x = 0; x < 4; x++) {
                modules.Add(new JObject {
                    ["id"] = "cover-up-" + x, ["type"] = "psd-end", ["x"] = x, ["y"] = 0, ["z"] = 5, ["rot"] = 0,
                    ["cfg"] = new JObject { ["psd"] = "full", ["variant"] = "cover", ["support"] = "cover-" + x, ["side"] = "left" },
                });
            }
            var stackedRead = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(stackedRead.Document, out var stackedIndex, out _));
            var tallStacked = StationModulePlacement.Resolve(stackedIndex, new StationPlacementRequest {
                ToolType = "mirror",
                Width = 2,
                MirrorHeight = 2,
                Rotation = 0,
                TargetModuleId = "cover-1",
                ModulePoint = new StationPoint(1.5, 0.28, 4.5),
                Hit = new StationPlacementHit(1, 0, 4, 1, 1, 4, true, new StationPoint(1.5, 0.28, 4.5), 4.5),
            });
            Assert.IsTrue(tallStacked.Ok, "2 m tall mirror on stacked covers failed: " + tallStacked.Reason);

            // 4. Snapping a cover into a solid block or overlapping half-wall is refused as occupied
            var blockedSave = Save();
            var blockedCells = (JArray)blockedSave["static"]["cells"];
            var blockedMods = (JArray)blockedSave["static"]["modules"];
            blockedMods.Add(new JObject {
                ["id"] = "pe-b", ["type"] = "platform-edge", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["w"] = 3,
                ["cfg"] = new JObject { ["line"] = "1", ["name"] = "", ["dir"] = "up", ["side"] = "left", ["psd"] = "full" },
            });
            blockedCells.Add(new JObject { ["x"] = 1, ["y"] = 0, ["z"] = 4, ["fill"] = "solid" });
            blockedCells.Add(new JObject { ["x"] = 2, ["y"] = 0, ["z"] = 4, ["fill"] = "solid", ["tags"] = new JArray("wall", "half-wall:n") });
            var blockedRead = StationDocumentReader.Read(blockedSave.ToString(), StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(blockedRead.Document, out var blockedIndex, out _));
            var blockedPlan = StationModulePlacement.Resolve(blockedIndex, new StationPlacementRequest {
                ToolType = "psd-end-cover",
                Rotation = 0,
                Hit = new StationPlacementHit(1, 0, 0, 1, 0, 0, true, new StationPoint(1.5, 0.5, 1), 1),
            });
            Assert.IsFalse(blockedPlan.Ok);
            Assert.AreEqual("occupied", blockedPlan.Reason);
            var clearHalfPlan = StationModulePlacement.Resolve(blockedIndex, new StationPlacementRequest {
                ToolType = "psd-end-cover",
                Rotation = 0,
                Hit = new StationPlacementHit(2, 0, 0, 2, 0, 0, true, new StationPoint(2.5, 0.5, 1), 1),
            });
            Assert.IsTrue(clearHalfPlan.Ok, "opposite half-wall must not block cover: " + clearHalfPlan.Reason);
        }
    }
}

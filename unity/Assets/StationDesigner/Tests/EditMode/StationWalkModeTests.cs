using System;
using Metro.Build;
using Metro.Persistence;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace Metro.Tests.EditMode {
    public class StationWalkModeTests {
        static StationDocument MakeStation(JArray cells, JArray modules = null) {
            var root = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["name"] = "Walk Test",
                ["nameEn"] = "Walk Test",
                ["city"] = "guangzhou",
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["floors"] = new JArray {
                    new JObject { ["z"] = -5, ["label"] = "B1" },
                    new JObject { ["z"] = 0, ["label"] = "1F" },
                    new JObject { ["z"] = 5, ["label"] = "2F" },
                },
                ["static"] = new JObject {
                    ["cells"] = cells ?? new JArray(),
                    ["modules"] = modules ?? new JArray(),
                    ["lines"] = new JArray(),
                },
            };
            return StationDocumentReader.Read(root.ToString(), StationSource.None).Document;
        }

        static JArray FloorGrid(int x0, int x1, int y0, int y1, int z, Func<int, int, bool> skip = null) {
            var arr = new JArray();
            AppendGrid(arr, x0, x1, y0, y1, z, "solid", skip);
            return arr;
        }

        static void AppendGrid(JArray dst, int x0, int x1, int y0, int y1, int z, string fill = "solid", Func<int, int, bool> skip = null) {
            for (int x = x0; x <= x1; x++) {
                for (int y = y0; y <= y1; y++) {
                    if (skip != null && skip(x, y)) continue;
                    dst.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["fill"] = fill });
                }
            }
        }

        [Test]
        public void DropValidation_AcceptsWalkableFloorAndStreet_RejectsVoidAndWalls() {
            var cells = FloorGrid(0, 5, 0, 5, -5);
            cells.Add(new JObject { ["x"] = 2, ["y"] = 2, ["z"] = -4, ["fill"] = "solid" });
            cells.Add(new JObject { ["x"] = 2, ["y"] = 2, ["z"] = -3, ["fill"] = "solid" });
            cells.Add(new JObject { ["x"] = 2, ["y"] = 2, ["z"] = -2, ["fill"] = "solid" });
            cells.Add(new JObject { ["x"] = 2, ["y"] = 2, ["z"] = -1, ["fill"] = "solid" });
            cells.Add(new JObject { ["x"] = 1, ["y"] = 1, ["z"] = 0, ["fill"] = "void" });
            var doc = MakeStation(cells);
            var world = StationWalkWorld.Build(doc, new StationIndex(doc));

            var ok = world.ValidateDrop(3.5, 3.5, -4.0);
            Assert.IsTrue(ok.Valid);
            Assert.AreEqual(-4.0, ok.FootZ, 1e-4);
            Assert.AreEqual(-5, ok.FloorZ);
            Assert.AreEqual("B1", ok.FloorLabel);

            var wall = world.ValidateDrop(2.5, 2.5, -4.0);
            Assert.IsFalse(wall.Valid);

            var street = world.ValidateDrop(8.5, 8.5, 1.0);
            Assert.IsTrue(street.Valid);
            Assert.AreEqual(1.0, street.FootZ, 1e-4);
            Assert.AreEqual("1F", street.FloorLabel);

            var hole = world.ValidateDrop(1.5, 1.5, 1.0);
            Assert.IsFalse(hole.Valid);

            var multiCells = FloorGrid(0, 2, 0, 2, -5);
            AppendGrid(multiCells, 0, 2, 0, 2, 0);
            AppendGrid(multiCells, 0, 2, 0, 2, 5);
            var multiDoc = MakeStation(multiCells);
            var multiWorld = StationWalkWorld.Build(multiDoc, new StationIndex(multiDoc));
            Assert.AreEqual(9, multiWorld.WalkableHighlightCells(multiDoc, -5, false).Count);
            Assert.AreEqual(27, multiWorld.WalkableHighlightCells(multiDoc, -5, true).Count);

            // Raised platform at -20 m inside a floor defined at -21 m (B4 = -21 m, B3 = -15 m):
            var raisedCells = FloorGrid(0, 2, 0, 2, -20);
            for (int wz = -19; wz <= -16; wz++) {
                raisedCells.Add(new JObject {
                    ["x"] = 0, ["y"] = 0, ["z"] = wz, ["fill"] = "solid",
                    ["tags"] = new JArray("wall"),
                });
            }
            AppendGrid(raisedCells, 0, 1, 0, 1, -15);
            var raisedRoot = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["name"] = "Raised Platform Test",
                ["nameEn"] = "Raised Platform Test",
                ["city"] = "guangzhou",
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["floors"] = new JArray {
                    new JObject { ["z"] = -21, ["label"] = "B4" },
                    new JObject { ["z"] = -15, ["label"] = "B3" },
                    new JObject { ["z"] = 0, ["label"] = "1F" },
                },
                ["static"] = new JObject {
                    ["cells"] = raisedCells,
                    ["modules"] = new JArray(),
                    ["lines"] = new JArray(),
                },
            };
            var raisedDoc = StationDocumentReader.Read(raisedRoot.ToString(), StationSource.None).Document;
            var raisedWorld = StationWalkWorld.Build(raisedDoc, new StationIndex(raisedDoc));
            var b4Highlights = raisedWorld.WalkableHighlightCells(raisedDoc, -21, false);
            Assert.AreEqual(8, b4Highlights.Count);
            for (int i = 0; i < b4Highlights.Count; i++) {
                Assert.AreEqual(-20.0 + 1.03, b4Highlights[i].Z, 1e-4);
            }
            Assert.AreEqual(12, raisedWorld.WalkableHighlightCells(raisedDoc, -21, true).Count);

            // Modules placed on z = 0 virtual street ground (sidewalk, lawn, road, tree) must also count on 1F (+1 m):
            var groundRoot = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["name"] = "Ground Modules Test",
                ["nameEn"] = "Ground Modules Test",
                ["city"] = "guangzhou",
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["floors"] = new JArray {
                    new JObject { ["z"] = -5, ["label"] = "B1" },
                    new JObject { ["z"] = 1, ["label"] = "1F" },
                },
                ["static"] = new JObject {
                    ["cells"] = new JArray {
                        new JObject { ["x"] = 10, ["y"] = 10, ["z"] = 0, ["fill"] = "void" },
                    },
                    ["modules"] = new JArray {
                        new JObject { ["id"] = "sw-1", ["type"] = "sidewalk", ["x"] = 1, ["y"] = 1, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
                        new JObject { ["id"] = "ln-1", ["type"] = "lawn", ["x"] = 2, ["y"] = 1, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["flat"] = true } },
                        new JObject { ["id"] = "rd-1", ["type"] = "road", ["x"] = 4, ["y"] = 0, ["z"] = 0, ["w"] = 2, ["d"] = 3, ["rot"] = 0, ["cfg"] = new JObject() },
                        new JObject { ["id"] = "tr-1", ["type"] = "tree", ["x"] = 3, ["y"] = 1, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
                        new JObject { ["id"] = "sw-hole", ["type"] = "sidewalk", ["x"] = 10, ["y"] = 10, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
                    },
                    ["lines"] = new JArray(),
                },
            };
            var groundDoc = StationDocumentReader.Read(groundRoot.ToString(), StationSource.None).Document;
            var groundWorld = StationWalkWorld.Build(groundDoc, new StationIndex(groundDoc));
            Assert.AreEqual(9, groundWorld.WalkableHighlightCells(groundDoc, 1, false).Count);
            Assert.AreEqual(0, groundWorld.WalkableHighlightCells(groundDoc, -5, false).Count);

            var b1Rects = multiWorld.WalkableHighlightRects(multiDoc, -5, false);
            Assert.AreEqual(1, b1Rects.Count);
            Assert.AreEqual(3, b1Rects[0].W);
            Assert.AreEqual(3, b1Rects[0].D);

            var groundRects = groundWorld.WalkableHighlightRects(groundDoc, 1, false);
            int groundArea = 0;
            for (int i = 0; i < groundRects.Count; i++) groundArea += groundRects[i].W * groundRects[i].D;
            Assert.AreEqual(9, groundArea);
            Assert.LessOrEqual(groundRects.Count, 3);
        }

        [Test]
        public void HorizontalWalk_RespectsSprintWallSlideAndCliffGuard() {
            var cells = FloorGrid(0, 6, 0, 4, -5);
            AppendGrid(cells, 4, 4, 0, 4, -4);
            AppendGrid(cells, 4, 4, 0, 4, -3);
            var doc = MakeStation(cells);
            var world = StationWalkWorld.Build(doc, new StationIndex(doc));

            var session = new StationWalkSession(world, 1.5, 2.5, -4.0, 0.0, 0.0);
            for (int i = 0; i < 10; i++) {
                session.Step(0.05, 1.0, 0.0, false, true);
            }
            double walkDist = session.X - 1.5;
            Assert.Greater(walkDist, 1.0);
            Assert.Less(walkDist, 1.4);

            for (int i = 0; i < 30; i++) {
                session.Step(0.05, 1.0, -1.0, true, true);
            }
            Assert.Less(session.X, 3.85);
            Assert.Greater(session.Y, 3.0);

            var edge = new StationWalkSession(world, 0.5, 2.5, -4.0, Math.PI, 0.0);
            for (int i = 0; i < 30; i++) {
                edge.Step(0.05, 1.0, 0.0, false, true);
            }
            Assert.GreaterOrEqual(edge.X, 0.0);
        }

        [Test]
        public void StairsAndEscalators_ClimbBetweenFloorsAndRespectPause() {
            var cells = FloorGrid(-2, 18, -2, 8, -5);
            AppendGrid(cells, -2, 18, -2, 8, 0, "solid", (x, y) => x >= 1 && x <= 11 && y >= 0 && y <= 5);
            AppendGrid(cells, 1, 11, 0, 5, 0, "void");
            var modules = new JArray {
                new JObject {
                    ["id"] = "st-1", ["type"] = "stair", ["x"] = 1, ["y"] = 1, ["z"] = -5, ["rot"] = 1, ["w"] = 2, ["d"] = 9, ["h"] = 5,
                    ["from"] = new JObject { ["x"] = 1, ["y"] = 1, ["z"] = -5 },
                    ["to"] = new JObject { ["x"] = 10, ["y"] = 1, ["z"] = 0 },
                    ["cfg"] = new JObject { ["style"] = "straight", ["width"] = 2 },
                },
                new JObject {
                    ["id"] = "esc-1", ["type"] = "escalator", ["x"] = 1, ["y"] = 4, ["z"] = -5, ["rot"] = 1, ["w"] = 1, ["d"] = 11, ["h"] = 5,
                    ["from"] = new JObject { ["x"] = 1, ["y"] = 4, ["z"] = -5 },
                    ["to"] = new JObject { ["x"] = 12, ["y"] = 4, ["z"] = 0 },
                    ["cfg"] = new JObject { ["dir"] = "up", ["width"] = 1 },
                },
            };
            var doc = MakeStation(cells, modules);
            var world = StationWalkWorld.Build(doc, new StationIndex(doc));

            var stairSession = new StationWalkSession(world, 0.8, 2.0, -4.0, 0.0, 0.0);
            for (int i = 0; i < 160; i++) stairSession.Step(0.05, 1.0, 0.0, false, true);
            Assert.Greater(stairSession.FootZ, 0.9);
            Assert.AreEqual("1F", stairSession.GetHudState().FloorLabel);

            var escSession = new StationWalkSession(world, 2.0, 4.5, -4.0, 0.0, 0.0);
            escSession.Step(0.05, 0.0, 0.0, false, false);
            double pausedX = escSession.X;
            for (int i = 0; i < 20; i++) escSession.Step(0.05, 0.0, 0.0, false, false);
            Assert.AreEqual(pausedX, escSession.X, 1e-4);

            for (int i = 0; i < 450; i++) escSession.Step(0.05, 0.0, 0.0, false, true);
            Assert.Greater(escSession.FootZ, 0.5);
        }

        [Test]
        public void Elevator_CallBoardSelectRideAndExit() {
            Func<int, int, bool> inShaft = (x, y) => x >= 3 && x <= 4 && y >= 3 && y <= 4;
            var cells = FloorGrid(0, 8, 0, 8, -5);
            AppendGrid(cells, 0, 8, 0, 8, 0, "solid", inShaft);
            AppendGrid(cells, 3, 4, 3, 4, 0, "void");
            AppendGrid(cells, 0, 8, 0, 8, 5, "solid", inShaft);
            var modules = new JArray {
                new JObject {
                    ["id"] = "lift-1", ["type"] = "lift", ["x"] = 3, ["y"] = 3, ["z"] = -5, ["rot"] = 0, ["w"] = 2, ["d"] = 2, ["h"] = 15,
                    ["from"] = new JObject { ["x"] = 3, ["y"] = 3, ["z"] = -5 },
                    ["to"] = new JObject { ["x"] = 3, ["y"] = 3, ["z"] = 10 },
                    ["cfg"] = new JObject { ["doors"] = "front", ["rises"] = new JArray { 5, 5, 5 } },
                },
            };
            var doc = MakeStation(cells, modules);
            var world = StationWalkWorld.Build(doc, new StationIndex(doc));

            // Front door for rot = 0 faces +Y (or -Y); check landing side via NearbyLiftId
            double startX = 4.0;
            double startY = 5.6;
            double faceInto = -Math.PI * 0.5;
            var probe = new StationWalkSession(world, startX, startY, -4.0, faceInto, 0.0);
            probe.Step(0.05, 0.0, 0.0, false, false);
            if (probe.GetHudState().NearbyLiftId != "lift-1") {
                startY = 2.4;
                faceInto = Math.PI * 0.5;
                probe = new StationWalkSession(world, startX, startY, -4.0, faceInto, 0.0);
                probe.Step(0.05, 0.0, 0.0, false, false);
            }
            var session = probe;
            Assert.AreEqual("lift-1", session.GetHudState().NearbyLiftId);

            // Looking away from the elevator hides the prompt and blocks E
            var lookingAway = new StationWalkSession(world, startX, startY, -4.0, faceInto + Math.PI, 0.0);
            Assert.IsNull(lookingAway.GetHudState().NearbyLiftId);
            Assert.IsFalse(lookingAway.InteractElevator());

            // Pressing E opens the forced floor-selection menu and freezes movement
            Assert.IsTrue(session.InteractElevator());
            Assert.IsTrue(session.IsLiftSelecting);
            Assert.AreEqual(StationWalkLiftPhase.Selecting, session.GetHudState().ActiveLiftPhase);
            double frozenX = session.X;
            double frozenY = session.Y;
            for (int i = 0; i < 20; i++) session.Step(0.05, 1.0, 1.0, true, false);
            Assert.AreEqual(frozenX, session.X, 1e-6);
            Assert.AreEqual(frozenY, session.Y, 1e-6);

            // Step selection to 2F (level index 2) and confirm — teleports to cabin center (4,4) and rides locked
            Assert.IsTrue(session.StepLiftSelection(1));
            Assert.AreEqual(2, session.GetHudState().ActiveLiftSelectedLevelIndex);
            Assert.IsTrue(session.ConfirmLiftSelection());
            Assert.IsFalse(session.IsLiftSelecting);
            Assert.IsTrue(session.GetHudState().ActiveLiftInside);
            Assert.AreEqual(4.0, session.X, 1e-6);
            Assert.AreEqual(4.0, session.Y, 1e-6);

            // Camera stays free to look via mouse during ride while position stays fixed at cabin center
            double yawBefore = session.Yaw;
            session.LookBy(60.0, -20.0);
            Assert.AreNotEqual(yawBefore, session.Yaw);

            for (int i = 0; i < 200; i++) {
                session.Step(0.05, 1.0, 1.0, true, false);
                var phase = session.GetHudState().ActiveLiftPhase;
                if (phase == StationWalkLiftPhase.Riding) {
                    Assert.AreEqual(4.0, session.X, 1e-6);
                    Assert.AreEqual(4.0, session.Y, 1e-6);
                }
                if (phase == StationWalkLiftPhase.Open) break;
            }
            Assert.AreEqual(6.0, session.FootZ, 0.05);
            Assert.AreEqual("2F", session.GetHudState().FloorLabel);
            Assert.AreEqual(StationWalkLiftPhase.Open, session.GetHudState().ActiveLiftPhase);

            // Walk forward out of cabin onto 2F landing (resetting look outward toward door)
            session.LookBy(-60.0, 20.0);
            for (int i = 0; i < 60; i++) session.Step(0.05, 1.0, 0.0, false, false);
            Assert.IsNull(session.GetHudState().ActiveLiftId);
            Assert.IsFalse(session.TryGetLiftOverride(out _));
        }

        [Test]
        public void UncarvedSlabRamps_EscalatorUpDownAndStairsTraverseFloorsCleanly() {
            // Solid floor slabs on BOTH B1 (z=-5) and 1F (z=0) with NO manual stairwell void cutout
            // (matching real station saves where the 3D mesh carves ramp openings dynamically), plus
            // a solid infill cell inside the staircase shaft and a block stair with rot=0 climbing +X.
            var cells = FloorGrid(-2, 18, -2, 10, -5);
            AppendGrid(cells, -2, 18, -2, 10, 0);
            cells.Add(new JObject { ["x"] = 5, ["y"] = 1, ["z"] = -3, ["fill"] = "solid" });
            cells.Add(new JObject { ["x"] = 14, ["y"] = 8, ["z"] = -5, ["fill"] = "solid" });
            cells.Add(new JObject { ["x"] = 15, ["y"] = 8, ["z"] = -5, ["fill"] = "solid" });
            cells.Add(new JObject { ["x"] = 16, ["y"] = 8, ["z"] = -4, ["fill"] = "solid" });

            var modules = new JArray {
                new JObject {
                    ["id"] = "st-uncarved", ["type"] = "stair", ["x"] = 1, ["y"] = 1, ["z"] = -5, ["rot"] = 1, ["w"] = 2, ["d"] = 9, ["h"] = 5,
                    ["from"] = new JObject { ["x"] = 1, ["y"] = 1, ["z"] = -5 },
                    ["to"] = new JObject { ["x"] = 10, ["y"] = 1, ["z"] = 0 },
                    ["cfg"] = new JObject { ["style"] = "straight", ["width"] = 2 },
                },
                new JObject {
                    ["id"] = "esc-up", ["type"] = "escalator", ["x"] = 1, ["y"] = 4, ["z"] = -5, ["rot"] = 1, ["w"] = 1, ["d"] = 11, ["h"] = 5,
                    ["from"] = new JObject { ["x"] = 1, ["y"] = 4, ["z"] = -5 },
                    ["to"] = new JObject { ["x"] = 12, ["y"] = 4, ["z"] = 0 },
                    ["cfg"] = new JObject { ["dir"] = "up", ["width"] = 1 },
                },
                new JObject {
                    ["id"] = "esc-down", ["type"] = "escalator", ["x"] = 1, ["y"] = 6, ["z"] = -5, ["rot"] = 1, ["w"] = 1, ["d"] = 11, ["h"] = 5,
                    ["from"] = new JObject { ["x"] = 12, ["y"] = 6, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 1, ["y"] = 6, ["z"] = -5 },
                    ["cfg"] = new JObject { ["dir"] = "down", ["width"] = 1 },
                },
                new JObject {
                    ["id"] = "st-block", ["type"] = "stair", ["x"] = 15, ["y"] = 8, ["z"] = -5, ["rot"] = 0, ["w"] = 1, ["d"] = 1, ["h"] = 1,
                    ["from"] = new JObject { ["x"] = 14, ["y"] = 8, ["z"] = -5 },
                    ["to"] = new JObject { ["x"] = 16, ["y"] = 8, ["z"] = -4 },
                    ["cfg"] = new JObject { ["width"] = 1, ["block"] = true, ["blockHeight"] = 1 },
                },
            };
            var doc = MakeStation(cells, modules);
            var world = StationWalkWorld.Build(doc, new StationIndex(doc));

            // 1. Climb straight stair through uncarved upper slab + shaft infill and step onto 1F
            var stairUp = new StationWalkSession(world, 0.8, 2.0, -4.0, 0.0, 0.0);
            for (int i = 0; i < 200; i++) stairUp.Step(0.05, 1.0, 0.0, false, true);
            Assert.AreEqual(1.0, stairUp.FootZ, 0.1);
            Assert.Greater(stairUp.X, 12.0);

            // 2. Descend same straight stair back onto B1
            var stairDn = new StationWalkSession(world, 11.5, 2.0, 1.0, Math.PI, 0.0);
            for (int i = 0; i < 200; i++) stairDn.Step(0.05, 1.0, 0.0, false, true);
            Assert.AreEqual(-4.0, stairDn.FootZ, 0.1);
            Assert.Less(stairDn.X, 0.5);

            // 3. Ride UP escalator and step cleanly off top comb plate onto 1F slab
            var escUp = new StationWalkSession(world, 0.8, 4.5, -4.0, 0.0, 0.0);
            for (int i = 0; i < 260; i++) escUp.Step(0.05, 1.0, 0.0, false, true);
            Assert.AreEqual(1.0, escUp.FootZ, 0.1);
            Assert.Greater(escUp.X, 13.5);

            // 4. Ride DOWN escalator from 1F slab all the way onto B1 slab
            var escDn = new StationWalkSession(world, 13.2, 6.5, 1.0, Math.PI, 0.0);
            for (int i = 0; i < 260; i++) escDn.Step(0.05, 1.0, 0.0, false, true);
            Assert.AreEqual(-4.0, escDn.FootZ, 0.1);
            Assert.Less(escDn.X, 0.5);

            // 5. Climb block stair in +X despite rot=0
            var blkUp = new StationWalkSession(world, 14.5, 8.5, -4.0, 0.0, 0.0);
            for (int i = 0; i < 60; i++) blkUp.Step(0.05, 1.0, 0.0, false, true);
            Assert.AreEqual(-3.0, blkUp.FootZ, 0.1);
            Assert.Greater(blkUp.X, 16.2);
        }

        [Test]
        public void Rot3LiftWithDoorlessFloor_MatchesWebDoorDirAndSkipsNoneStop() {
            // Mirrors Tanwei lift-9716: rot=3 -> front door faces -X; rises=[5,6,5,5,4], doors={"11":"back","-5":"none"}
            var cells = FloorGrid(20, 27, -3, 3, 1);
            AppendGrid(cells, 20, 27, -3, 3, 6);
            var modules = new JArray {
                new JObject {
                    ["id"] = "lift-tanwei", ["type"] = "lift", ["x"] = 23, ["y"] = -1, ["z"] = -10, ["rot"] = 3, ["w"] = 2, ["d"] = 2, ["h"] = 25,
                    ["from"] = new JObject { ["x"] = 23, ["y"] = -1, ["z"] = -10 },
                    ["to"] = new JObject { ["x"] = 23, ["y"] = -1, ["z"] = 15 },
                    ["cfg"] = new JObject {
                        ["rises"] = new JArray { 5, 6, 5, 5, 4 },
                        ["doors"] = new JObject { ["11"] = "back", ["-5"] = "none" },
                    },
                },
            };
            var doc = MakeStation(cells, modules);
            var world = StationWalkWorld.Build(doc, new StationIndex(doc));

            // Stand on 1F (surfaceZ=2) outside the -X front door (x=22.4, y=0) facing +X (yaw=0)
            var session = new StationWalkSession(world, 22.4, 0.0, 2.0, 0.0, 0.0);
            var hud = session.GetHudState();
            Assert.AreEqual("lift-tanwei", hud.NearbyLiftId);
            Assert.AreEqual(4, hud.NearbyLiftLevels.Count); // B2, 1F, 2F, 3F (doorless B1 omitted)

            Assert.IsTrue(session.InteractElevator());
            Assert.IsTrue(session.SelectLiftFloor(2)); // 2F (z=6, surfaceZ=7)
            for (int i = 0; i < 200; i++) {
                session.Step(0.05, 0.0, 0.0, false, false);
                if (session.GetHudState().ActiveLiftPhase == StationWalkLiftPhase.Open) break;
            }
            Assert.AreEqual(7.0, session.FootZ, 0.05);
        }

        [Test]
        public void Doors_ToggleOpenCloseWithEAndPassThroughGlassCurtain() {
            var cells = FloorGrid(-10, -4, -3, 2, 11);
            var modules = new JArray {
                new JObject {
                    ["id"] = "curtain-1", ["type"] = "glass", ["x"] = -7, ["y"] = -1, ["z"] = 11, ["rot"] = 3, ["w"] = 2,
                    ["cfg"] = new JObject { ["variant"] = "2x4" },
                },
                new JObject {
                    ["id"] = "door-1", ["type"] = "door", ["x"] = -7, ["y"] = -1, ["z"] = 11, ["rot"] = 3, ["w"] = 1,
                    ["cfg"] = new JObject { ["variant"] = "glass-1" },
                },
            };
            var doc = MakeStation(cells, modules);
            var world = StationWalkWorld.Build(doc, new StationIndex(doc));

            // Looking away from the door hides prompt
            var session = new StationWalkSession(world, -5.8, -0.5, 12.0, 0.0, 0.0);
            Assert.IsNull(session.GetHudState().NearbyDoorId);
            Assert.IsFalse(session.Interact());

            // Face closed door (-X): blocked until opened
            var faceDoor = new StationWalkSession(world, -5.8, -0.5, 12.0, Math.PI, 0.0);
            Assert.AreEqual("door-1", faceDoor.GetHudState().NearbyDoorId);
            Assert.IsFalse(faceDoor.GetHudState().NearbyDoorOpen);
            for (int i = 0; i < 30; i++) faceDoor.Step(0.05, 1.0, 0.0, false, false);
            Assert.Greater(faceDoor.X, -6.45);

            // Press E to open door and walk straight through the glass curtain doorway
            Assert.IsTrue(faceDoor.Interact());
            Assert.IsTrue(faceDoor.GetHudState().NearbyDoorOpen);
            for (int i = 0; i < 50; i++) faceDoor.Step(0.05, 1.0, 0.0, false, false);
            Assert.Less(faceDoor.X, -7.1);
            Assert.IsTrue(faceDoor.TryGetDoorOverride("door-1", out float opened));
            Assert.Greater(opened, 0.95f);
        }

        [Test]
        public void Trains_WalkIntoOpenCabinTraverseGangwayRideAndReturnOnDespawn() {
            // Platform floor on B1 (z=-5, surface z=-4) spanning y = 4..8, x = -25..25.
            // Track bed occupies y = 0..3 (void / no floor cells), train centred at y = 2.0.
            var cells = FloorGrid(-25, 25, 4, 8, -5);
            var doc = MakeStation(cells);
            var world = StationWalkWorld.Build(doc, new StationIndex(doc));
            double scale = 0.98;
            double trainZ = -5.0 + (1.0 - 0.62 * scale);

            var closedTrain = StationWalkTrain.Create(
                "train-1", 0.0, 2.0, trainZ, 1.0, 0.0, "B", 2, scale, 0.0, 0.0);
            Assert.Greater(closedTrain.Doors.Length, 0);
            Assert.AreEqual(-4.0, closedTrain.FloorZ, 1e-6);
            double doorX = closedTrain.Doors[0].Offset;

            // Closed door blocks entry
            var session = new StationWalkSession(world, doorX, 4.6, -4.0, -Math.PI * 0.5, 0.0);
            var closedList = new[] { closedTrain };
            for (int i = 0; i < 30; i++) session.Step(0.05, 1.0, 0.0, false, true, closedList);
            Assert.GreaterOrEqual(session.Y, 4.0);
            Assert.AreEqual(StationWalkTransportKind.None, session.Transport);

            // Open platform-side doors: player walks across the gap into the train cabin
            var openTrain = StationWalkTrain.Create(
                "train-1", 0.0, 2.0, trainZ, 1.0, 0.0, "B", 2, scale, 1.0, 0.0);
            var openList = new[] { openTrain };
            for (int i = 0; i < 30; i++) session.Step(0.05, 1.0, 0.0, false, true, openList);
            Assert.Less(session.Y, 2.8);
            Assert.GreaterOrEqual(session.Y, 2.0 - openTrain.InteriorHalfWidth - 1e-3);
            Assert.AreEqual(StationWalkTransportKind.Train, session.Transport);
            Assert.AreEqual("train-1", session.RidingTrainId);

            // Closed opposite wall holds player inside
            for (int i = 0; i < 20; i++) session.Step(0.05, 1.0, 0.0, false, true, openList);
            Assert.GreaterOrEqual(session.Y, 2.0 - openTrain.InteriorHalfWidth - 1e-3);

            // Walk down the centre aisle (+X) through the inter-car gangway at x=0 into car 2
            var gangwaySession = new StationWalkSession(world, doorX, 4.6, -4.0, -Math.PI * 0.5, 0.0);
            for (int i = 0; i < 22; i++) gangwaySession.Step(0.05, 1.0, 0.0, false, true, openList);
            Assert.AreEqual(StationWalkTransportKind.Train, gangwaySession.Transport);
            // Turn to face +X (yaw = 0)
            gangwaySession.LookBy(-Math.PI * 0.5 / 0.0026, 0.0);
            for (int i = 0; i < 120; i++) gangwaySession.Step(0.05, 1.0, 0.0, true, true, openList);
            Assert.Greater(gangwaySession.X, 2.0);
            Assert.AreEqual(StationWalkTransportKind.Train, gangwaySession.Transport);

            // Doors close and train moves along +X: player is carried seamlessly
            double xBefore = gangwaySession.X;
            var movingTrain = StationWalkTrain.Create(
                "train-1", 12.0, 2.0, trainZ, 1.0, 0.0, "B", 2, scale, 0.0, 0.0);
            gangwaySession.Step(0.05, 0.0, 0.0, false, true, new[] { movingTrain });
            Assert.AreEqual(xBefore + 12.0, gangwaySession.X, 1e-6);
            Assert.AreEqual(StationWalkTransportKind.Train, gangwaySession.Transport);

            // Train despawns: player returns safely to boarding platform
            gangwaySession.Step(0.05, 0.0, 0.0, false, true, Array.Empty<StationWalkTrain>());
            Assert.GreaterOrEqual(gangwaySession.Y, 4.0);
            Assert.IsNull(gangwaySession.RidingTrainId);
            Assert.AreEqual(StationWalkTransportKind.None, gangwaySession.Transport);
        }
    }
}

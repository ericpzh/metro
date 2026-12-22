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

            Assert.IsTrue(session.InteractElevator());
            for (int i = 0; i < 30; i++) session.Step(0.05, 0.0, 0.0, false, false);
            Assert.IsTrue(session.TryGetLiftOverride(out var ovOpen));
            Assert.Greater(ovOpen.DoorFraction, 0.9f);

            for (int i = 0; i < 40; i++) session.Step(0.05, 1.0, 0.0, false, false);
            Assert.IsTrue(session.GetHudState().ActiveLiftInside);

            Assert.IsTrue(session.SelectLiftFloor(2));
            for (int i = 0; i < 200; i++) session.Step(0.05, 0.0, 0.0, false, false);
            Assert.AreEqual(6.0, session.FootZ, 0.05);
            Assert.AreEqual("2F", session.GetHudState().FloorLabel);
            Assert.AreEqual(StationWalkLiftPhase.Open, session.GetHudState().ActiveLiftPhase);

            // Walk backwards out of cabin onto 2F landing
            for (int i = 0; i < 60; i++) session.Step(0.05, -1.0, 0.0, false, false);
            Assert.IsNull(session.GetHudState().ActiveLiftId);
            Assert.IsFalse(session.TryGetLiftOverride(out _));
        }
    }
}

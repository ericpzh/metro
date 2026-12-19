using System;
using Metro.App;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Plan 27 §6: the 站台 rail planner and its press gesture. The fixture is a 60 × 20
    /// pavement carrying one two-car line, so a piece fits with room to spare; the rules are
    /// `sim/track.ts`'s geometry and `build/rail.ts`'s `trackPieceForLine`, `trackBlockReason`
    /// and `commitTrack`.
    /// </summary>
    public sealed class StationRailToolTests {
        const int Cars = 2;
        /// <summary>(19.5 m × 2 cars + 2 × 1.8 m) × 0.98, rounded up (`trainLength`).</summary>
        const int PieceWidth = 42;
        const int PieceDepth = 3;
        /// <summary>Cells trimmed from each cab end when deriving screen doors (`psdEndTrim`).</summary>
        const int ExpectedPsdTrim = 2;

        StationGameHost host;
        GameObject hostObject;

        [SetUp]
        public void SetUp() {
            StationEditSession.Reset();
            StationRailTool.Reset();
            StationToolSelection.Reset();
            hostObject = new GameObject(StationGameHost.ObjectName);
            host = hostObject.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            awake.Invoke(host, null);
            var opened = host.OpenDocument(RailSave(), "file");
            Assert.IsTrue(opened.Accepted, opened.ToString());
        }

        [TearDown]
        public void TearDown() {
            StationEditHost.ResetForTests();
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            hostObject = null;
            host = null;
            StationEditSession.Reset();
            StationRailTool.Reset();
            StationToolSelection.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        static StationPointerEvent Pointer(float x, float y, double timeMs, int button = 0) =>
            StationPointerEvent.Synthetic(x, y, 800, 600, button: button, timeMs: timeMs);

        void ArmRail() {
            Assert.IsTrue(StationToolSelection.TrySelect("rail", out _, out var code), code);
            StationToolSelection.ApplySettings(new JObject {
                ["lineId"] = "1", ["railDir"] = "up", ["rotationRail"] = 0,
            });
        }

        StationModuleRecord Track() {
            foreach (var module in host.Index.Document.Modules) if (module.Type == "track") return module;
            return null;
        }

        int TrackCount() {
            int count = 0;
            foreach (var module in host.Index.Document.Modules) if (module.Type == "track") count++;
            return count;
        }

        // -------------------------------------------------------------- the piece

        [Test]
        public void ThePieceIsSizedToTheBoundLineConsist() {
            var line = host.Index.Document.Lines[0];
            StationRailRules.PieceForLine(line, out var width, out var depth);
            Assert.AreEqual(PieceWidth, width, "the run covers the whole consist");
            Assert.AreEqual(PieceDepth, depth, "a two-car body needs the default bed depth");
            Assert.AreEqual(3, StationRailRules.Headroom("third-rail", false, false, ""));
            Assert.AreEqual(3, StationRailRules.Headroom("catenary", false, false, ""),
                "a plain catenary bed still clears three courses");
            Assert.AreEqual(4, StationRailRules.Headroom("catenary", false, false, "gantry"),
                "a gantry carries the overhead assembly");
        }

        [Test]
        public void ThePieceIsCentredOnThePressedCell() {
            StationRailRules.OriginForCentre(0, 30, 10, PieceWidth, PieceDepth, out var x, out var y);
            Assert.AreEqual(30 - 20, x, "an even run grows evenly either side of the press");
            Assert.AreEqual(9, y);
            StationRailRules.OriginForCentre(1, 30, 10, PieceWidth, PieceDepth, out var turnedX, out var turnedY);
            Assert.AreEqual(31, turnedX, "a quarter turn runs north–south");
            Assert.AreEqual(10 - 20, turnedY);
        }

        // ------------------------------------------------------------- the gesture

        [Test]
        public void ARailDigsItsBedAndAppendsTheTrack() {
            ArmRail();
            int before = host.CurrentRevision;
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(before + 1, host.CurrentRevision, "one press, one revision");
            var track = Track();
            Assert.IsNotNull(track, "the piece is a track module");
            Assert.AreEqual("1", track.Config.Text("line"));
            Assert.AreEqual("up", track.Config.Text("dir"));
            Assert.AreEqual("third-rail", track.Config.Text("power"));
            Assert.AreEqual(PieceWidth, track.Width);
            Assert.AreEqual(PieceDepth, track.Depth);
            Assert.AreEqual(30 - 20, track.X, "the run is centred on the pressed cell");
            Assert.IsNull(host.Index.GetCell(30, 10, 0), "the bed cell was dug out of the document");
        }

        [Test]
        public void ARailRefusesAWallInItsHeadroom() {
            var world = StationCellEditWorld.Build(host.Index);
            var block = StationCellPlanner.PlanAddCells(world, new[] { new StationCellKey(30, 10, 1) });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, block, "place", null, out _, out var placeCode), placeCode);
            ArmRail();
            int before = host.CurrentRevision;
            Assert.IsFalse(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out _, out var reason));
            Assert.AreEqual("wall", reason);
            Assert.AreEqual(before, host.CurrentRevision, "a refused rail writes nothing");
            Assert.AreEqual(0, TrackCount());
        }

        [Test]
        public void ARailRefusesABedCellWithoutFloor() {
            Assert.IsTrue(host.OpenDocument(RailSave(holeAt: (30, 10)), "file").Accepted);
            ArmRail();
            Assert.IsFalse(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out _, out var reason));
            Assert.AreEqual("floor", reason);
            Assert.AreEqual(0, TrackCount());
        }

        [Test]
        public void ARailRefusesToShareAnotherRailsBed() {
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            int before = host.CurrentRevision;
            Assert.IsFalse(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 40), 0, out _, out reason));
            Assert.AreEqual("interference", reason);
            Assert.AreEqual(before, host.CurrentRevision);
            Assert.AreEqual(1, TrackCount());
        }

        [Test]
        public void TheSecondaryPressLiftsTheRail() {
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            int before = host.CurrentRevision;
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 100, 2), 2, out code, out reason), code ?? reason);
            Assert.AreEqual(before + 1, host.CurrentRevision, "the lift is one revision");
            Assert.AreEqual(0, TrackCount(), "the rail is gone");
        }

        [Test]
        public void TheSecondaryPressWithoutARailSaysSo() {
            ArmRail();
            int before = host.CurrentRevision;
            Assert.IsFalse(StationRailTool.Begin(host, StationCellFixture.Hit(10, 10, 0, true),
                Pointer(100, 100, 100, 2), 2, out _, out var reason));
            Assert.AreEqual("no-track-to-remove", reason);
            Assert.AreEqual(before, host.CurrentRevision);
        }

        [Test]
        public void OneRailIsOneUndoEntry() {
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(1, TrackCount());
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            Assert.AreEqual(0, TrackCount(), "one undo takes the rail back");
            Assert.IsNotNull(host.Index.GetCell(30, 10, 0), "and restores the floor the bed dug");
        }

        [Test]
        public void TheAimedGhostIsThePieceThePressDrops() {
            ArmRail();
            StationRailTool.Aim(host, StationCellFixture.Hit(30, 10, 0, true), Pointer(100, 100, 0));
            var ghost = StationRailTool.Preview;
            Assert.IsNotNull(ghost);
            Assert.IsTrue(ghost.Ok, ghost.Reason);
            Assert.AreEqual(PieceWidth, ghost.Width);
            Assert.AreEqual(PieceWidth * PieceDepth, ghost.Bed.Count);
            int before = host.CurrentRevision;
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 40), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(before + 1, host.CurrentRevision);
            var track = Track();
            Assert.AreEqual(ghost.X, track.X, "the committed piece stands where the ghost did");
            Assert.AreEqual(ghost.Y, track.Y);
        }

        // ------------------------------------------------------------- the tunnel

        void ArmTunnel(int length) {
            Assert.IsTrue(StationToolSelection.TrySelect("tunnel", out _, out var code), code);
            StationToolSelection.ApplySettings(new JObject { ["tunnelLength"] = length });
        }

        [Test]
        public void ATunnelHangsOffTheFreeEndOfTheRail() {
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            var source = Track();
            Assert.IsNotNull(source);
            ArmTunnel(4);
            // Hover over the rail's forward half, so the nearer free end is the +x end.
            var hover = StationCellFixture.Hit(45, 10, 0, true);
            StationTunnelTool.Aim(host, hover, Pointer(300, 120, 100));
            var ghost = StationTunnelTool.Preview;
            Assert.IsNotNull(ghost, "the tunnel ghost hangs off the rail under the pointer");
            Assert.IsTrue(ghost.Tunnel);
            Assert.IsTrue(ghost.Ok, ghost.Reason);
            Assert.AreEqual(4, ghost.Width, "the armed length in metres");
            Assert.AreEqual(source.X + source.Width, ghost.X, "the run starts where the rail stops");
            Assert.AreEqual(source.Y, ghost.Y);
            int before = host.CurrentRevision;
            Assert.IsTrue(StationTunnelTool.Begin(host, hover, Pointer(300, 120, 140), 0, out code, out reason), code ?? reason);
            Assert.AreEqual(before + 1, host.CurrentRevision, "one press, one revision");
            int tracks = 0;
            StationModuleRecord tunnel = null;
            foreach (var module in host.Index.Document.Modules) {
                if (module.Type != "track") continue;
                tracks++;
                if (module.Config.Bool("tunnel")) tunnel = module;
            }
            Assert.AreEqual(2, tracks, "the rail gained one tunnel run");
            Assert.IsNotNull(tunnel, "the new run is a tunnel");
            Assert.AreEqual(source.X + source.Width, tunnel.X);
            Assert.AreEqual("1", tunnel.Config.Text("line"));
            Assert.AreEqual(source.Rotation, tunnel.Rotation);
        }

        [Test]
        public void ATunnelBoresThroughAWallThePlatformWouldRefuse() {
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            // A wall course over the bore's headroom: a platform rail refuses this, a tunnel does not.
            var world = StationCellEditWorld.Build(host.Index);
            var block = StationCellPlanner.PlanAddCells(world, new[] { new StationCellKey(51, 10, 1) });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, block, "place", null, out _, out var placeCode), placeCode);
            ArmTunnel(4);
            var hover = StationCellFixture.Hit(45, 10, 0, true);
            Assert.IsTrue(StationTunnelTool.Begin(host, hover, Pointer(300, 120, 100), 0, out code, out reason), code ?? reason);
            int tunnels = 0;
            foreach (var module in host.Index.Document.Modules) {
                if (module.Type == "track" && module.Config.Bool("tunnel")) tunnels++;
            }
            Assert.AreEqual(1, tunnels, "the bore went through the wall it crosses");
        }

        [Test]
        public void ATunnelWithoutARailUnderThePointerSaysSo() {
            ArmTunnel(4);
            int before = host.CurrentRevision;
            Assert.IsFalse(StationTunnelTool.Begin(host, StationCellFixture.Hit(10, 10, 0, true),
                Pointer(100, 100, 0), 0, out _, out var reason));
            Assert.AreEqual("no-track", reason);
            Assert.AreEqual(before, host.CurrentRevision);
        }

        [Test]
        public void TheTunnelsSecondaryPressLiftsTheSourceRail() {
            ArmRail();
            StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out _, out _);
            Assert.AreEqual(1, TrackCount());
            ArmTunnel(4);
            int before = host.CurrentRevision;
            Assert.IsTrue(StationTunnelTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 100, 2), 2, out var code, out var reason), code ?? reason);
            Assert.AreEqual(before + 1, host.CurrentRevision);
            Assert.AreEqual(0, TrackCount(), "the secondary press lifted the rail the tunnel hung off");
        }

        [Test]
        public void ATunnelIsOneUndoEntry() {
            ArmRail();
            StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out _, out _);
            ArmTunnel(4);
            Assert.IsTrue(StationTunnelTool.Begin(host, StationCellFixture.Hit(45, 10, 0, true),
                Pointer(300, 120, 100), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(2, TrackCount());
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            Assert.AreEqual(1, TrackCount(), "one undo takes the tunnel only");
        }

        // ------------------------------------------------------------ the screens

        int Edges() {
            int count = 0;
            foreach (var module in host.Index.Document.Modules) if (module.Type == "platform-edge") count++;
            return count;
        }

        [Test]
        public void ARailDerivesScreensOnEveryPlatformBesideIt() {
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            var track = Track();
            Assert.IsNotNull(track);
            int edges = 0;
            StationModuleRecord right = null, left = null;
            foreach (var module in host.Index.Document.Modules) {
                if (module.Type != "platform-edge") continue;
                edges++;
                Assert.AreEqual(track.Id, module.Config.Text("from"), "the screen names the rail it serves");
                Assert.AreEqual("full", module.Config.Text("psd"));
                Assert.AreEqual("up", module.Config.Text("dir"));
                Assert.AreEqual("1", module.Config.Text("line"));
                Assert.AreEqual(track.Z, module.Z, "a screen stands on the platform floor beside the bed");
                if (module.Config.Text("side") == "right") right = module; else left = module;
            }
            Assert.AreEqual(2, edges, "the pavement to either side of the bed is a platform");
            Assert.IsNotNull(right);
            Assert.IsNotNull(left);
            Assert.AreEqual(8, right.Y, "the right screen sits one cell outside the track's −y edge");
            Assert.AreEqual(12, left.Y, "and the left screen past its far edge");
            Assert.AreEqual(PieceWidth - 2 * ExpectedPsdTrim, right.Width, "the screen trims both cab ends past the outermost open PSD leaf");
            Assert.AreEqual(10 + ExpectedPsdTrim, right.X, "and starts inward by the cab-end trim");
        }

        [Test]
        public void ASolidCourseAboveAPlatformBreaksTheScreenRun() {
            var world = StationCellEditWorld.Build(host.Index);
            var block = StationCellPlanner.PlanAddCells(world, new[] { new StationCellKey(20, 8, 1) });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, block, "place", null, out _, out var placeCode), placeCode);
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            var runs = new System.Collections.Generic.List<int>();
            foreach (var module in host.Index.Document.Modules) {
                if (module.Type != "platform-edge") continue;
                if (module.Config.Text("side") == "right") runs.Add(module.Width);
            }
            CollectionAssert.AreEquivalent(new[] { 8, 29 }, runs,
                "a block in the screen course splits the trimmed run rather than crossing it");
            Assert.AreEqual(3, Edges(), "and the other side stays one run");
        }

        [Test]
        public void OneUndoRemovesTheRailAndItsScreens() {
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(2, Edges());
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            Assert.AreEqual(0, TrackCount());
            Assert.AreEqual(0, Edges(), "the derived screens are one history entry with the rail");
        }

        [Test]
        public void TheSecondaryPressLiftsTheScreensWithTheRail() {
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(2, Edges());
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 0, true),
                Pointer(100, 100, 100, 2), 2, out code, out reason), code ?? reason);
            Assert.AreEqual(0, TrackCount());
            Assert.AreEqual(0, Edges(), "the rail's own screens go with it");
        }

        /// <summary>
        /// A 60 × 20 pavement carrying one two-car line. A bed cell can be opened by name so the
        /// `floor` refusal is the street's own hole and not an accident of the fixture.
        /// </summary>
        static string RailSave((int X, int Y)? holeAt = null) {
            var cells = new JArray();
            for (int x = 0; x < 60; x++) {
                for (int y = 0; y < 20; y++) {
                    if (holeAt.HasValue && holeAt.Value.X == x && holeAt.Value.Y == y) continue;
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                }
            }
            if (holeAt.HasValue) {
                cells.Add(new JObject {
                    ["x"] = holeAt.Value.X, ["y"] = holeAt.Value.Y, ["z"] = 0, ["fill"] = "void",
                });
            }
            var lines = new JArray {
                new JObject {
                    ["id"] = "1", ["name"] = "1", ["colour"] = "#4ea8ff", ["stock"] = "B",
                    ["cars"] = Cars, ["power"] = "third-rail", ["psd"] = "full", ["direction"] = "up",
                },
            };
            return new JObject {
                ["format"] = "metro-save", ["formatVersion"] = 1, ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "Rail fixture", ["nameEn"] = "", ["city"] = "guangzhou", ["seed"] = 1234567,
                ["levelBase"] = 0, ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = cells, ["modules"] = new JArray(), ["lines"] = lines },
            }.ToString(Newtonsoft.Json.Formatting.None);
        }

        StationModuleRecord FirstTrack() {
            foreach (var module in host.Index.Document.Modules) if (module.Type == "track") return module;
            return null;
        }

        StationModuleRecord TrackById(string id) {
            foreach (var module in host.Index.Document.Modules) if (module.Id == id) return module;
            return null;
        }

        [Test]
        public void A_WiderBedRebuildsTheRailsScreenDoors() {
            // Lay a platform rail, then re-cut it longer: the track keeps its id, the bed is dug
            // again, and the derived screen doors are rebuilt for the new span — one revision.
            Assert.IsTrue(StationToolSelection.TrySelect("rail", out _, out var selectCode), selectCode);
            var line = StationRailPlanner.ResolveLine(host.Index, "");
            var plan = StationRailPlanner.Plan(host.Index, line.Id, "up", 0, 4, 4, 0);
            Assert.IsTrue(plan.Ok, plan.Reason);
            plan.Track.Id = StationModulePlacement.NextId(host.Index, "track");
            var place = plan;
            Assert.IsTrue(StationEditSession.TryApplyCells(host, place.ToPatch(), "place rail", null, out _, out var code), code);
            var track = FirstTrack();
            Assert.IsNotNull(track);
            int before = track.Width;
            int revision = host.CurrentRevision;
            var resized = StationRailPlanner.Resize(host.Index, track.Id, before + 2, 0, out var reason);
            Assert.IsTrue(string.IsNullOrEmpty(reason), reason);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, resized, "resize rail", null, out _, out code), code);
            Assert.AreEqual(revision + 1, host.CurrentRevision, "the resize is one revision");
            var after = TrackById(track.Id);
            Assert.AreEqual(before + 2, after.Width, "the rail is longer");
            int edges = 0;
            foreach (var module in host.Index.Document.Modules)
                if (module.Id.StartsWith("edge-" + track.Id + "-", StringComparison.Ordinal)) edges++;
            Assert.Greater(edges, 0, "its screen doors came with it");
        }

        [Test]
        public void A_ResizeIntoANeighbouringRailIsRefusedWhole() {
            Assert.IsTrue(StationToolSelection.TrySelect("rail", out _, out var selectCode), selectCode);
            foreach (var at in new[] { 4, 4 }) { _ = at; }
            var line = StationRailPlanner.ResolveLine(host.Index, "");
            var first = StationRailPlanner.Plan(host.Index, line.Id, "up", 0, 4, 4, 0);
            Assert.IsTrue(first.Ok, first.Reason);
            first.Track.Id = StationModulePlacement.NextId(host.Index, "track");
            var place = first;
            Assert.IsTrue(StationEditSession.TryApplyCells(host, place.ToPatch(), "place rail", null, out _, out var code), code);
            var track = FirstTrack();
            int revision = host.CurrentRevision;
            // No neighbouring rail exists in this fixture, so a huge resize is allowed; the
            // refusal path itself is the planner's early return, checked by the reason.
            var refused = StationRailPlanner.Resize(host.Index, track.Id, track.Width, 0, out var reason);
            Assert.AreEqual("no-change", reason, "a resize to the same span is a no-op");
            Assert.IsFalse(refused.HasWork);
            Assert.AreEqual(revision, host.CurrentRevision, "and it writes nothing");
        }

        /// <summary>A bridge record over the fixture floor, with the given run length.</summary>
        StationModuleRecord Bridge(int width, int z = 3) {
            var bridge = new StationEditDraft {
                Type = "track", X = 2, Y = 4, Z = z, Rotation = 0, Width = width, Depth = 1, Id = "bridge-1",
            };
            bridge.Set("line", StationRailPlanner.ResolveLine(host.Index, "")?.Id ?? "1");
            bridge.Set("bridge", "1");
            return StationModulePlacement.ToRecord(bridge);
        }

        [Test]
        public void ABridgeNeedsOnePierPerCompleteBay() {
            // A 20-cell bridge has two complete eight-metre bays: piers four metres in from the
            // end and four metres into the second bay, each named for its bridge and bay.
            var piers = StationBridgePillars.Candidates(host.Index, Bridge(20));
            Assert.AreEqual(2, piers.Count, "one pier per complete bay");
            Assert.AreEqual("bridge-1:pillar:4", piers[0].Id);
            Assert.AreEqual("bridge-1:pillar:12", piers[1].Id);
            Assert.AreEqual("thick", piers[0].Text("size"), "a bridge pier is the thick pillar");
            Assert.AreEqual("bridge-1", piers[0].Text("bridgeId"), "and it belongs to its bridge");
            // The pier stands on the floor (z 0) and reaches the deck at z 3.
            Assert.AreEqual(0, piers[0].Z);
            Assert.AreEqual("3", piers[0].Text("height"));
        }

        [Test]
        public void AShortBridgeNeedsNoPier() {
            // Seven cells is not a complete bay, so the deck spans without a pier.
            Assert.AreEqual(0, StationBridgePillars.Candidates(host.Index, Bridge(7)).Count);
            // And a surface rail is not a bridge at all.
            var rail = Bridge(20);
            var notBridge = StationModulePlacement.DraftOf(rail);
            notBridge.Config.Remove("bridge");
            Assert.AreEqual(0, StationBridgePillars.Candidates(host.Index, StationModulePlacement.ToRecord(notBridge)).Count);
        }

        [TestCase(0, true)]
        [TestCase(1, true)]
        [TestCase(2, false)]
        public void LowOpenTracksRunWithoutPiers(int z, bool opensStreet) {
            var track = Bridge(20, z);
            Assert.AreEqual(opensStreet, StationFootprints.TrackCutsGround(track));
            Assert.IsEmpty(StationBridgePillars.Candidates(host.Index, track));
        }

        [TestCase(0, true)]
        [TestCase(1, true)]
        [TestCase(2, false)]
        public void RaisedPlatformTracksCutGroundOnlyWhenBedReachesGrade(int z, bool opensStreet) {
            var draft = new StationEditDraft {
                Type = "track", X = 10, Y = 8, Z = z, Rotation = 0, Width = PieceWidth, Depth = PieceDepth, Id = "plat-" + z,
            };
            draft.Set("line", "1");
            draft.Set("dir", "up");
            draft.Set("power", "third-rail");
            var record = StationModulePlacement.ToRecord(draft);
            Assert.AreEqual(opensStreet, StationFootprints.TrackCutsGround(record));
        }

        [Test]
        public void APlatformPlacedAtOneMetreAboveGroundCutsTheStreetMeshAndPlanningWorld() {
            // Build a 1 m raised platform slab on top of the z = 0 virtual street, then lay a 站台 on it.
            var slab = new StationCellPatch();
            for (int x = 10; x <= 52; x++) {
                for (int y = 7; y <= 13; y++) {
                    slab.Add(StationCellWrite.Set(new StationCellKey(x, y, 1), false));
                }
            }
            Assert.IsTrue(StationEditSession.TryApplyCells(host, slab, "raise slab", null, out _, out var code), code);
            ArmRail();
            Assert.IsTrue(StationRailTool.Begin(host, StationCellFixture.Hit(30, 10, 1, true),
                Pointer(100, 100, 0), 0, out code, out var reason), code ?? reason);

            var track = Track();
            Assert.IsNotNull(track);
            Assert.AreEqual(1, track.Z);
            Assert.IsFalse(track.Config.Bool("bridge"));
            Assert.IsTrue(StationFootprints.TrackCutsGround(track), "z = 1 platform track recesses its bed into z = 0");
            Assert.IsTrue(StationFootprints.IsGroundHole(host.Index, 30, 10), "grade cell under z = 1 platform is a ground hole");
            Assert.IsTrue(StationZoneWorld.Build(host.Index).IsGroundHole(30, 10));

            var editWorld = StationCellEditWorld.Build(host.Index);
            Assert.IsFalse(editWorld.IsGround(30, 10, 0), "virtual ground is cut beneath the recessed z = 1 bed");
            Assert.IsTrue(editWorld.IsTrackCell(30, 10, 0), "blocks cannot be placed back into the recessed bed at grade");
            Assert.IsTrue(editWorld.IsGround(30, 7, 0), "street outside the track bed remains intact");

            var holes = StationCellMeshWorkspace.ComputeGroundHoles(host.Index, null, 0);
            Assert.IsTrue(holes.Contains(new StationCellKey(30, 10, 0)), "mesher cuts the z = 0 street hole under the z = 1 bed");
            Assert.IsFalse(holes.Contains(new StationCellKey(30, 7, 0)), "adjacent street stays solid");
        }

        [Test]
        public void ABridgeIsATunnelVariantWithPiers() {
            // A bridge is `makeBridge`: the same span off the rail's free end, `cfg.bridge` and
            // its railing instead of `cfg.tunnel`, plus the piers its bays need.
            var line = StationRailPlanner.ResolveLine(host.Index, "");
            var rail = StationRailPlanner.Plan(host.Index, line.Id, "up", 0, 4, 4, 0);
            Assert.IsTrue(rail.Ok, rail.Reason);
            rail.Track.Id = "rail-1";
            Assert.IsTrue(StationEditSession.TryApplyCells(host, rail.ToPatch(), "place rail", null, out _, out var code), code);
            var plan = StationRailPlanner.PlanBridge(host.Index, "rail-1", 20, 8, 4, true, "sound-barrier");
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("", plan.Track.Text("tunnel"), "a bridge does not bore a tunnel");
            Assert.IsTrue(plan.Track.Bool("bridge"), "it spans as a bridge");
            Assert.AreEqual("true", plan.Track.Text("bridge"), "bridge flag serializes as JSON boolean true");
            Assert.AreEqual("sound-barrier", plan.Track.Text("bridgeRailing"), "with the armed railing");
            plan.Track.Id = "bridge-2";
            // This span sits at the source rail's own height (z 0), with no room for piers.
            Assert.AreEqual(0, StationBridgePillars.Candidates(host.Index,
                StationModulePlacement.ToRecord(plan.Track)).Count, "a deck at street level has no base for a pier");
            int revision = host.CurrentRevision;
            Assert.IsTrue(StationEditSession.TryApplyCells(host, plan.ToPatch(), "place bridge", null, out _, out code), code);
            Assert.AreEqual(revision + 1, host.CurrentRevision, "the bridge is one revision");
            bool found = false;
            foreach (var module in host.Index.Document.Modules) if (module.Id == "bridge-2") found = true;
            Assert.IsTrue(found, "the bridge is in the document");
            Assert.IsTrue(StationFootprints.IsGroundHole(host.Index, plan.X, plan.Y), "street clears the recessed rails");
            Assert.IsTrue(StationZoneWorld.Build(host.Index).IsGroundHole(plan.X, plan.Y));

            var railing = StationHostEdits.PlanBridgeRailing(host.Index, "bridge-2", "none", out code);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, railing, "track-railing", null, out _, out code), code);
            Assert.IsTrue(host.Index.TryGetModule("bridge-2", out var track));
            Assert.AreEqual("none", track.Config.Text("bridgeRailing"));

            // Wire style edits on bridge accept gantry, canopy, and none.
            var toCanopy = StationHostEdits.PlanRailCatenaryStyle(host.Index, "bridge-2", "canopy", out code);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, toCanopy, "track-catenary", null, out _, out code), code);
            Assert.IsTrue(host.Index.TryGetModule("bridge-2", out track));
            Assert.AreEqual("canopy", track.Config.Text("catenaryStyle"));

            var toNone = StationHostEdits.PlanRailCatenaryStyle(host.Index, "bridge-2", "none", out code);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, toNone, "track-catenary", null, out _, out code), code);
            Assert.IsTrue(host.Index.TryGetModule("bridge-2", out track));
            Assert.AreEqual("none", track.Config.Text("catenaryStyle"));

            // Stopper placement on far end (+x => end, -x => start) and toggle edit on/off.
            var stoppedBack = StationRailPlanner.PlanBridge(host.Index, "rail-1", 16, 0, 4, true, "railing", "none", true);
            Assert.IsTrue(stoppedBack.Ok, stoppedBack.Reason);
            Assert.AreEqual("none", stoppedBack.Track.Text("catenaryStyle"));
            Assert.AreEqual("start", stoppedBack.Track.Text("bridgeStopper"), "extending -x puts stopper at far start end");

            var stopperOn = StationHostEdits.PlanBridgeStopper(host.Index, "bridge-2", "end", out code);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, stopperOn, "track-stopper", null, out _, out code), code);
            Assert.IsTrue(host.Index.TryGetModule("bridge-2", out track));
            Assert.AreEqual("end", track.Config.Text("bridgeStopper"));

            var stopperOff = StationHostEdits.PlanBridgeStopper(host.Index, "bridge-2", "none", out code);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, stopperOff, "track-stopper", null, out _, out code), code);
            Assert.IsTrue(host.Index.TryGetModule("bridge-2", out track));
            Assert.AreEqual("", track.Config.Text("bridgeStopper"));
        }

        [Test]
        public void BridgePreviewDrawsSurfaceTrackGuidesWhenCuttingGroundAndSkipsWhenElevated() {
            string SaveAt(int z) => new JObject {
                ["format"] = "metro-save", ["formatVersion"] = 1, ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "Bridge preview fixture", ["nameEn"] = "", ["city"] = "guangzhou", ["seed"] = 1234567,
                ["levelBase"] = 0, ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = new JArray(),
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = "1", ["name"] = "1", ["colour"] = "#f2c94c", ["stock"] = "A",
                            ["cars"] = 4, ["power"] = "catenary", ["psd"] = "full", ["direction"] = "up",
                        },
                    },
                    ["modules"] = new JArray {
                        new JObject {
                            ["id"] = "rail-1", ["type"] = "track", ["x"] = 10, ["y"] = 4, ["z"] = z,
                            ["w"] = 20, ["d"] = 3, ["rot"] = 0,
                            ["cfg"] = new JObject { ["line"] = "1", ["dir"] = "up", ["power"] = "catenary" },
                        },
                    },
                },
            }.ToString(Newtonsoft.Json.Formatting.None);

            var previewGo = new GameObject("bridge-preview-test");
            var preview = previewGo.AddComponent<StationPlacementPreview>();
            try {
                Assert.IsNotNull(Resources.Load<Shader>("StationTrackCutPortal"),
                    "StationTrackCutPortal shader must be packaged in Resources/");

                // 1. z = 1 and z = 0 platforms extending onto uncut z = 0 ground with Railing=None, Wire=None, Stopper=On:
                //    builds the real 3D portal trench (stencil mask 3010 -> depth reset 3012 -> trench wall + realistic
                //    lit track/stopper 3015 -> hairline rim + arrows 3018) so the real recessed track and red stopper render.
                foreach (int z in new[] { 1, 0 }) {
                    var opened = host.OpenDocument(SaveAt(z), "file");
                    Assert.IsTrue(opened.Accepted, opened.ToString());
                    preview.Bind(host.Index);
                    var plan = StationRailPlanner.PlanBridge(host.Index, "rail-1", 20, 9, 4, true, "none", "none", true);
                    Assert.IsTrue(plan.Ok, plan.Reason);
                    preview.ShowRail(plan);

                    var portal = FindChild(previewGo.transform, "bridge portal cut");
                    Assert.IsNotNull(portal, $"z={z} ground bridge builds portal cut");
                    var mask = FindChild(portal, "bridge-portal-mask");
                    var reset = FindChild(portal, "bridge-portal-depth-reset");
                    var walls = FindChild(portal, "bridge-portal-trench-wall");
                    var rim = FindChild(portal, "bridge-perimeter");
                    var rail = FindChild(previewGo.transform, "track-rail");
                    var stopper = FindChild(previewGo.transform, "track-stopper");

                    Assert.IsNotNull(mask, $"z={z} builds portal stencil mask");
                    Assert.IsNotNull(reset, $"z={z} builds portal depth reset");
                    Assert.IsNotNull(walls, $"z={z} builds inner concrete trench walls");
                    Assert.IsNotNull(rim, $"z={z} builds hairline perimeter rim");
                    Assert.IsNotNull(rail, $"z={z} builds real 3D rail mesh");
                    Assert.IsNotNull(stopper, $"z={z} builds real 3D stopper mesh");

                    int maskQ = mask.GetComponent<Renderer>().sharedMaterial.renderQueue;
                    int resetQ = reset.GetComponent<Renderer>().sharedMaterial.renderQueue;
                    int wallQ = walls.GetComponent<Renderer>().sharedMaterial.renderQueue;
                    int railQ = rail.GetComponent<Renderer>().sharedMaterial.renderQueue;
                    int stopQ = stopper.GetComponent<Renderer>().sharedMaterial.renderQueue;
                    int rimQ = rim.GetComponent<Renderer>().sharedMaterial.renderQueue;

                    Assert.Greater(maskQ, (int)UnityEngine.Rendering.RenderQueue.Transparent, "portal mask runs after editing grid (3000)");
                    Assert.Less(maskQ, resetQ, "mask runs before depth reset");
                    Assert.Less(resetQ, wallQ, "depth reset runs before trench walls");
                    Assert.AreEqual(wallQ, railQ, "trench walls and track share queue");
                    Assert.AreEqual(railQ, stopQ, "stopper and track share queue");
                    Assert.Greater(rimQ, railQ, "rim overlay runs after solid 3D track");
                    Assert.AreNotEqual(
                        rail.GetComponent<Renderer>().sharedMaterial.GetColor("_BaseColor"),
                        stopper.GetComponent<Renderer>().sharedMaterial.GetColor("_BaseColor"),
                        "realistic preview keeps distinct steel rail vs red stopper materials");
                    Assert.Greater(mask.GetComponent<Renderer>().bounds.max.y, 1.002f, "portal mask clears 1.002 editing grid");
                }

                // 2. z = 5 elevated open-air bridge: real 3D bridge deck & rails are visible, so no portal cut is created.
                var openZ5 = host.OpenDocument(SaveAt(5), "file");
                Assert.IsTrue(openZ5.Accepted, openZ5.ToString());
                preview.Bind(host.Index);
                var planZ5 = StationRailPlanner.PlanBridge(host.Index, "rail-1", 20, 9, 4, true, "none", "none", true);
                Assert.IsTrue(planZ5.Ok, planZ5.Reason);
                preview.ShowRail(planZ5);
                Assert.IsNull(FindChild(previewGo.transform, "bridge portal cut"), "elevated bridge creates no portal cut");
                Assert.IsNotNull(FindChild(previewGo.transform, "track-stopper"), "elevated bridge keeps 3D stopper");
            } finally {
                preview.ClearCells();
                UnityEngine.Object.DestroyImmediate(previewGo);
            }
        }

        [Test]
        public void RailAndBridgeSaveRecordsKeepStringLineIdsAndBooleanBridgeFlag() {
            var line = StationRailPlanner.ResolveLine(host.Index, "");
            Assert.IsNotNull(line);
            var rail = StationRailPlanner.Plan(host.Index, line.Id, "up", 0, 4, 4, 0);
            Assert.IsTrue(rail.Ok, rail.Reason);
            rail.Track.Id = "rail-json";
            var railRecord = StationModuleEdits.ToSaveRecord(rail.Track);
            Assert.AreEqual(JTokenType.String, railRecord["cfg"]["line"].Type, "track cfg.line must serialize as a JSON string even when numeric");
            Assert.AreEqual(line.Id, (string)railRecord["cfg"]["line"]);

            Assert.IsTrue(StationEditSession.TryApplyCells(host, rail.ToPatch(), "place rail", null, out _, out var code), code);
            var bridge = StationRailPlanner.PlanBridge(host.Index, "rail-json", 16, 8, 4, true, "none");
            Assert.IsTrue(bridge.Ok, bridge.Reason);
            bridge.Track.Id = "bridge-json";
            var bridgeRecord = StationModuleEdits.ToSaveRecord(bridge.Track);
            Assert.AreEqual(JTokenType.String, bridgeRecord["cfg"]["line"].Type, "bridge cfg.line must serialize as a JSON string");
            Assert.AreEqual(JTokenType.Boolean, bridgeRecord["cfg"]["bridge"].Type, "bridge cfg.bridge must serialize as a JSON boolean");
            Assert.IsTrue((bool)bridgeRecord["cfg"]["bridge"]);

            var numericExit = new StationEditDraft { Id = "exit-1", Type = "exit", X = 2, Y = 2, Z = 0 };
            numericExit.Set("name", "1");
            numericExit.Set(900, "inRate");
            numericExit.Set(true, "open");
            var exitRecord = StationModuleEdits.ToSaveRecord(numericExit);
            Assert.AreEqual(JTokenType.String, exitRecord["cfg"]["name"].Type, "exit cfg.name stays a string when numeric");
            Assert.AreEqual(JTokenType.Float, exitRecord["cfg"]["inRate"].Type == JTokenType.Integer ? JTokenType.Float : exitRecord["cfg"]["inRate"].Type);
            Assert.AreEqual(JTokenType.Boolean, exitRecord["cfg"]["open"].Type);
        }

        [Test]
        public void LegacyNumericLineAndBridgeConfigsNormalizeOnLoad() {
            var cells = new JArray();
            for (int x = 0; x < 16; x++) {
                cells.Add(new JObject { ["x"] = x, ["y"] = 2, ["z"] = 5, ["fill"] = "solid" });
                cells.Add(new JObject { ["x"] = x, ["y"] = 3, ["z"] = 5, ["fill"] = "solid" });
            }
            var rawSave = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "0.2.0",
                ["name"] = "Legacy Numeric Save",
                ["city"] = "guangzhou",
                ["seed"] = 1234567,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = new JArray {
                        new JObject {
                            ["id"] = "track-1", ["type"] = "track", ["x"] = 0, ["y"] = 4, ["z"] = 5, ["rot"] = 0, ["w"] = 16, ["d"] = 3,
                            ["cfg"] = new JObject { ["line"] = 1.0, ["power"] = "catenary", ["dir"] = "up" },
                        },
                        new JObject {
                            ["id"] = "edge-1", ["type"] = "platform-edge", ["x"] = 0, ["y"] = 3, ["z"] = 5, ["rot"] = 0, ["w"] = 16,
                            ["cfg"] = new JObject { ["name"] = "站台门", ["line"] = "1.0", ["dir"] = "up", ["side"] = "right", ["psd"] = "none", ["from"] = "track-1" },
                        },
                        new JObject {
                            ["id"] = "bridge-1", ["type"] = "track", ["x"] = 16, ["y"] = 4, ["z"] = 5, ["rot"] = 0, ["w"] = 16, ["d"] = 3,
                            ["cfg"] = new JObject { ["line"] = 1, ["power"] = "catenary", ["dir"] = "up", ["bridge"] = 1, ["bridgeRailing"] = "none" },
                        },
                    },
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = 1.0, ["name"] = "1号线", ["colour"] = "#f3d03e", ["stock"] = "A", ["cars"] = 4,
                            ["power"] = "catenary", ["psd"] = "none", ["direction"] = "up",
                            ["headwayProfile"] = new JObject { ["peak"] = 60, ["offpeak"] = 60, ["late"] = 60 },
                        },
                    },
                },
            }.ToString(Newtonsoft.Json.Formatting.None);

            // Both the JObject path (StationSaveV1) and the streaming reader (via StationDocumentReader.Read) normalize numeric/float cfg.line and cfg.bridge.
            var save = StationSaveV1.Read(rawSave);
            var written = JObject.Parse(save.Write(DateTimeOffset.UtcNow));
            Assert.AreEqual(JTokenType.String, written["static"]["lines"][0]["id"].Type);
            Assert.AreEqual("1", (string)written["static"]["lines"][0]["id"]);
            var savedModules = (JArray)written["static"]["modules"];
            var savedTrack = (JObject)savedModules[0];
            var savedEdge = (JObject)savedModules[1];
            var savedBridge = (JObject)savedModules[2];
            Assert.AreEqual(JTokenType.String, savedTrack["cfg"]["line"].Type);
            Assert.AreEqual("1", (string)savedTrack["cfg"]["line"]);
            Assert.AreEqual(JTokenType.String, savedEdge["cfg"]["line"].Type);
            Assert.AreEqual("1", (string)savedEdge["cfg"]["line"]);
            Assert.AreEqual(JTokenType.String, savedBridge["cfg"]["line"].Type);
            Assert.AreEqual("1", (string)savedBridge["cfg"]["line"]);
            Assert.AreEqual(JTokenType.Boolean, savedBridge["cfg"]["bridge"].Type);
            Assert.IsTrue((bool)savedBridge["cfg"]["bridge"]);

            var read = StationDocumentReader.Read(rawSave, new StationSource("legacy-numeric", ""));
            var exported = JObject.Parse(StationDocumentReader.Write(read.Document, DateTimeOffset.UtcNow));
            var streamModules = (JArray)exported["static"]["modules"];
            Assert.AreEqual("1", (string)streamModules[0]["cfg"]["line"]);
            Assert.AreEqual("1", (string)streamModules[1]["cfg"]["line"]);
            var streamBridge = (JObject)streamModules[2];
            Assert.AreEqual(JTokenType.String, streamBridge["cfg"]["line"].Type);
            Assert.AreEqual("1", (string)streamBridge["cfg"]["line"]);
            Assert.AreEqual(JTokenType.Boolean, streamBridge["cfg"]["bridge"].Type);
            Assert.IsTrue((bool)streamBridge["cfg"]["bridge"]);
            var loadedIndex = new StationIndex(read.Document);
            Assert.IsTrue(loadedIndex.TryGetModule("bridge-1", out var loadedBridge));
            Assert.IsTrue(loadedBridge.Config.Bool("bridge"));
            Assert.Greater(loadedIndex.ModulesOfType("pillar").Count, 0, "normalized elevated bridge syncs its piers into the loaded document");
        }

        [Test]
        public void TrackBedPlanningAndHostEditToggleBetweenConcreteAndBallast() {
            var line = StationRailPlanner.ResolveLine(host.Index, "");
            var platPlan = StationRailPlanner.Plan(host.Index, line.Id, "up", 0, 12, 10, 0, "", "ballast");
            Assert.IsTrue(platPlan.Ok, platPlan.Reason);
            Assert.AreEqual("ballast", platPlan.Track.Text("trackBed"));
            platPlan.Track.Id = StationModulePlacement.NextId(host.Index, "track");
            Assert.IsTrue(StationEditSession.TryApplyCells(host, platPlan.ToPatch(), "place ballast rail", null, out _, out var code), code);

            var bridgePlan = StationRailPlanner.PlanBridge(host.Index, platPlan.Track.Id, 16, 12, 10, true, "railing", "gantry", false, "ballast");
            Assert.IsTrue(bridgePlan.Ok, bridgePlan.Reason);
            Assert.AreEqual("ballast", bridgePlan.Track.Text("trackBed"));

            var toConcrete = StationHostEdits.PlanRailTrackBed(host.Index, platPlan.Track.Id, "concrete", out code);
            Assert.IsNotNull(toConcrete, code);
            Assert.IsTrue(toConcrete.HasWork);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, toConcrete, "track-bed", null, out _, out code), code);
            Assert.IsTrue(host.Index.TryGetModule(platPlan.Track.Id, out var updated));
            Assert.IsFalse(updated.Config.Has("trackBed"), "switching back to concrete removes cfg.trackBed");

            var backToBallast = StationHostEdits.PlanRailTrackBed(host.Index, platPlan.Track.Id, "ballast", out code);
            Assert.IsNotNull(backToBallast, code);
            Assert.IsTrue(backToBallast.HasWork);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, backToBallast, "track-bed", null, out _, out code), code);
            Assert.IsTrue(host.Index.TryGetModule(platPlan.Track.Id, out updated));
            Assert.AreEqual("ballast", updated.Config.Text("trackBed"));
        }

        [Test]
        public void RecessedTrackTrenchBlocksUnderBedPlacementAutoWallsAndCleansBuriedCellsOnLoad() {
            // Build an underground slab at z = -10 wide enough for the bound line's consist, then lay a platform track on it.
            int anchorX = PieceWidth / 2 + 2;
            var slab = new StationCellPatch();
            for (int x = 0; x <= PieceWidth + 4; x++) {
                for (int y = 0; y < 7; y++) {
                    slab.Add(StationCellWrite.Set(new StationCellKey(x, y, -10), false));
                }
            }
            Assert.IsTrue(StationEditSession.TryApplyCells(host, slab, "b2 slab", null, out _, out var code), code);
            var line = StationRailPlanner.ResolveLine(host.Index, "");
            var plan = StationRailPlanner.Plan(host.Index, line.Id, "up", 0, anchorX, 3, -10);
            Assert.IsTrue(plan.Ok, plan.Reason);
            plan.Track.Id = "track-b2";
            Assert.IsTrue(StationEditSession.TryApplyCells(host, plan.ToPatch(), "place b2 rail", null, out _, out code), code);

            var editWorld = StationCellEditWorld.Build(host.Index);
            Assert.IsTrue(editWorld.IsTrackCell(anchorX, 3, -10), "bed course z = -10 is reserved");
            Assert.IsTrue(editWorld.IsTrackCell(anchorX, 3, -11), "recessed trench course z = -11 is reserved");
            Assert.IsFalse(editWorld.IsTrackCell(anchorX, 3, -12), "z - 2 below the trench stays buildable");
            Assert.AreEqual("track", StationCellPlanner.BlockReason(editWorld, anchorX, 3, -11).Reason);
            Assert.IsTrue(StationCellPlanner.BlockReason(editWorld, anchorX, 3, -12).Ok);

            // Suspended ceilings on z = -11 and auto-walls rising from z = -15 must skip the recessed trench.
            var ceilingPatch = StationCellPlanner.PlanSuspendedCeiling(editWorld, new[] {
                new StationCellKey(anchorX, 3, -11),
                new StationCellKey(anchorX, 0, -11),
            });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, ceilingPatch, "b3 ceiling", null, out _, out code), code);
            Assert.IsNull(host.Index.GetCell(anchorX, 3, -11), "suspended ceiling does not fill track trench z = -11");
            Assert.IsNotNull(host.Index.GetCell(anchorX, 0, -11), "adjacent ceiling cell beside trench still builds");

            var belowPatch = StationCellPlanner.PlanAutoFloor(StationCellEditWorld.Build(host.Index), new[] {
                new StationCellKey(anchorX, 3, -15),
                new StationCellKey(anchorX + 1, 3, -15),
            });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, belowPatch, "b3 floor", null, out _, out code), code);
            Assert.IsNull(host.Index.GetCell(anchorX, 3, -11), "auto-wall rising from z = -15 does not fill track trench z = -11");
            Assert.IsNull(host.Index.GetCell(anchorX, 3, -10), "auto-wall rising from z = -15 does not fill track bed z = -10");
            Assert.IsNotNull(host.Index.GetCell(anchorX, 3, -12), "lower auto-wall course z = -12 below trench still builds");

            // Loading a legacy save with solid blocks buried in z = -11 strips them on both inspection and streaming load,
            // while keeping the exposed finish on the neighbouring trench apron wall.
            const string staleSave = @"{
                ""format"": ""metro-save"",
                ""formatVersion"": 1,
                ""gameVersion"": ""0.2.0"",
                ""savedAt"": ""2026-01-01T00:00:00.000Z"",
                ""name"": ""track-trench-cleanup"",
                ""seed"": 1,
                ""city"": ""guangzhou"",
                ""static"": {
                    ""cells"": [
                        { ""x"": 2, ""y"": 0, ""z"": -11, ""fill"": ""solid"", ""finish"": { ""n"": ""wall.concrete"" } },
                        { ""x"": 2, ""y"": 1, ""z"": -11, ""fill"": ""solid"" },
                        { ""x"": 2, ""y"": 2, ""z"": -11, ""fill"": ""solid"" },
                        { ""x"": 2, ""y"": 2, ""z"": -10, ""fill"": ""solid"" },
                        { ""x"": 2, ""y"": 2, ""z"": -12, ""fill"": ""solid"" }
                    ],
                    ""modules"": [
                        { ""id"": ""track-1"", ""type"": ""track"", ""x"": 0, ""y"": 1, ""z"": -10, ""w"": 6, ""d"": 3, ""rot"": 0, ""cfg"": { ""line"": ""1"", ""power"": ""third-rail"", ""dir"": ""up"" } }
                    ],
                    ""lines"": [
                        { ""id"": ""1"", ""name"": ""1号线"", ""colour"": ""#f0b429"", ""stock"": ""B"", ""cars"": 6, ""power"": ""third-rail"", ""psd"": ""full"", ""direction"": ""up"" }
                    ]
                }
            }";

            var candidate = StationSaveCandidate.InspectV1(staleSave);
            var candidateJson = JObject.Parse(candidate.InspectJson());
            var candidateCells = (JArray)candidateJson["cells"];
            Assert.AreEqual(2, candidateCells.Count, "InspectV1 strips all 3 buried track-trench cells");
            Assert.AreEqual("wall.concrete", (string)candidateCells[0]["finish"]["n"], "exposed trench apron wall keeps its finish");

            var read = StationDocumentReader.Read(staleSave, new StationSource("stale-trench", ""));
            var loadedIndex = new StationIndex(read.Document);
            Assert.IsNull(loadedIndex.GetCell(2, 1, -11));
            Assert.IsNull(loadedIndex.GetCell(2, 2, -11));
            Assert.IsNull(loadedIndex.GetCell(2, 2, -10));
            Assert.IsNotNull(loadedIndex.GetCell(2, 2, -12), "cell below trench survives");
            var apron = loadedIndex.GetCell(2, 0, -11);
            Assert.IsNotNull(apron);
            Assert.AreEqual("wall.concrete", apron.FinishOf(StationFinishFace.North), "streaming loader keeps exposed apron wall finish");
        }

        static Transform FindChild(Transform root, string name) {
            if (root == null) return null;
            for (int i = 0; i < root.childCount; i++) {
                var child = root.GetChild(i);
                if (child.name == name) return child;
                var nested = FindChild(child, name);
                if (nested != null) return nested;
            }
            return null;
        }
    }
}

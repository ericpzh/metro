using System;
using Metro.App;
using Metro.Build;
using Metro.Persistence;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Plan 27 §5: the 人行道 / 草坪 tile brushes. The fixture is the cell planner's 12 × 12
    /// pavement, so the outdoor branch's refusals (a block above, a dug hole, a reserved
    /// opening) and the one-finish-per-tile replacement rule are all reachable.
    /// </summary>
    public sealed class StationSurfaceToolTests {
        StationGameHost host;
        GameObject hostObject;

        [SetUp]
        public void SetUp() {
            StationEditSession.Reset();
            StationSurfaceTool.Reset();
            StationToolSelection.Reset();
            hostObject = new GameObject(StationGameHost.ObjectName);
            host = hostObject.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            awake.Invoke(host, null);
            var opened = host.OpenDocument(StationCellFixture.Save, "file");
            Assert.IsTrue(opened.Accepted, opened.ToString());
        }

        [TearDown]
        public void TearDown() {
            StationEditHost.ResetForTests();
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            hostObject = null;
            host = null;
            StationEditSession.Reset();
            StationSurfaceTool.Reset();
            StationToolSelection.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        static StationPointerEvent Pointer(float x, float y, double timeMs, int button = 0) =>
            StationPointerEvent.Synthetic(x, y, 800, 600, button: button, timeMs: timeMs);

        void ArmTile(string type, bool flat = false, int lineSpacing = 0) {
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var code), code);
            StationToolSelection.ApplySettings(new JObject {
                ["moduleType"] = type,
                ["rotation"] = 0,
                ["sidewalkFlat"] = flat,
                ["lineSpacing"] = lineSpacing,
            });
        }

        int Tiles(string type) {
            int count = 0;
            foreach (var module in host.Index.Document.Modules) if (module.Type == type) count++;
            return count;
        }

        string TileAt(int x, int y, int z) => StationSurfacePlanner.SurfaceAt(host.Index, x, y, z);

        // ------------------------------------------------------------------ planner

        [Test]
        public void APavingDragPavesEveryFloorCellItCovers() {
            ArmTile("sidewalk");
            int before = host.CurrentRevision;
            var down = StationCellFixture.Hit(4, 4, 0, true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, down, Pointer(100, 100, 0), 0, out var reason), reason);
            var far = StationCellFixture.Hit(5, 5, 0, true);
            StationSurfaceTool.Aim(host, far, Pointer(200, 200, 240));
            Assert.AreEqual(4, StationSurfaceTool.Preview.Cells.Count, "a 2 × 2 rectangle");
            Assert.AreEqual(before, host.CurrentRevision, "the preview never edits");
            Assert.IsTrue(StationSurfaceTool.Finish(host, far, Pointer(200, 200, 280), out var code, out reason), code ?? reason);
            Assert.AreEqual(before + 1, host.CurrentRevision, "one drag, one revision");
            for (int x = 4; x <= 5; x++)
                for (int y = 4; y <= 5; y++)
                    Assert.AreEqual("sidewalk", TileAt(x, y, 0), "tile " + x + "," + y);
        }

        [Test]
        public void ATileRefusesACellWithABlockAboveAndAHoleUnderIt() {
            var world = StationCellEditWorld.Build(host.Index);
            // (3,3) carries the fixture's half wall one course up; (1,1) is a dug hole.
            var above = StationSurfacePlanner.Plan(host.Index, world,
                new[] { new StationCellKey(3, 3, 0) }, "sidewalk", 0, false);
            Assert.AreEqual(0, above.Adds.Count);
            Assert.AreEqual("occupied", above.Reason, "a solid course above the tile refuses it");
            var hole = StationSurfacePlanner.Plan(host.Index, world,
                new[] { new StationCellKey(1, 1, 0) }, "sidewalk", 0, false);
            Assert.AreEqual(0, hole.Adds.Count);
            Assert.AreEqual("floor", hole.Reason, "a dug hole is not floor");
        }

        [Test]
        public void LawnReplacesSidewalkAndTheEraserTakesOnlyItsOwnKind() {
            ArmTile("sidewalk");
            var cell = StationCellFixture.Hit(4, 4, 0, true);
            StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 0), 0, out _);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 40), out var code, out var reason), code ?? reason);
            Assert.AreEqual("sidewalk", TileAt(4, 4, 0));
            // Lawn on the same tile is a replacement, not a second finish.
            ArmTile("lawn");
            int before = host.CurrentRevision;
            StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 100), 0, out reason);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 140), out code, out reason), code ?? reason);
            Assert.AreEqual(before + 1, host.CurrentRevision, "the replacement is one revision");
            Assert.AreEqual("lawn", TileAt(4, 4, 0), "the tile changed hands");
            Assert.AreEqual(0, Tiles("sidewalk"), "and carries one finish only");
            // The sidewalk brush's own secondary press does not lift a lawn tile.
            ArmTile("sidewalk");
            before = host.CurrentRevision;
            StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 200, 2), 2, out reason);
            Assert.IsFalse(StationSurfaceTool.HasGesture, "there is no sidewalk here to lift");
            Assert.AreEqual("no-surface", reason);
            Assert.AreEqual(before, host.CurrentRevision);
            // The lawn brush's secondary press does.
            ArmTile("lawn");
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 300, 2), 2, out reason), reason);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 340, 2), out code, out reason), code ?? reason);
            Assert.AreEqual("", TileAt(4, 4, 0), "the lawn is gone");
        }

        [Test]
        public void OneTileDragIsOneUndoEntry() {
            ArmTile("sidewalk");
            var down = StationCellFixture.Hit(4, 4, 0, true);
            StationSurfaceTool.Begin(host, down, Pointer(100, 100, 0), 0, out _);
            var far = StationCellFixture.Hit(6, 5, 0, true);
            StationSurfaceTool.Aim(host, far, Pointer(260, 200, 240));
            Assert.AreEqual(6, StationSurfaceTool.Preview.Cells.Count, "a 3 × 2 rectangle");
            Assert.IsTrue(StationSurfaceTool.Finish(host, far, Pointer(260, 200, 280), out var code, out var reason), code ?? reason);
            Assert.AreEqual(6, Tiles("sidewalk"));
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            Assert.AreEqual(0, Tiles("sidewalk"), "one undo lifts the whole rectangle");
        }

        [Test]
        public void AnAlreadyPavedTileIsAnIgnoredNoOp() {
            ArmTile("sidewalk");
            var cell = StationCellFixture.Hit(4, 4, 0, true);
            StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 0), 0, out _);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 40), out var code, out var reason), code ?? reason);
            int before = host.CurrentRevision;
            StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 100), 0, out reason);
            Assert.AreEqual(0, StationSurfaceTool.Preview.Cells.Count, "the tile already reads that way");
            Assert.IsFalse(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 140), out _, out reason));
            Assert.AreEqual("nothing-to-do", reason);
            Assert.AreEqual(before, host.CurrentRevision);
        }

        [Test]
        public void AStaleTileReleaseIsRefused() {
            ArmTile("sidewalk");
            var cell = StationCellFixture.Hit(4, 4, 0, true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 0), 0, out _));
            // Something else commits while the button is held.
            StationToolSelection.TrySelect("block", out _, out _);
            var plan = StationCellPlanner.PlanAddCells(StationCellEditWorld.Build(host.Index),
                new[] { new StationCellKey(7, 7, 1) });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, plan, "place", null, out _, out var code), code);
            Assert.IsFalse(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 200), out _, out var reason));
            Assert.AreEqual("stale-revision", reason);
            Assert.AreEqual("", TileAt(4, 4, 0), "the stale release paved nothing");
        }

        [Test]
        public void SidewalkVariantsReplaceEachOtherSkipSameVariantAndEraseAcrossStyles() {
            var cell = StationCellFixture.Hit(4, 4, 0, true);
            // 1. Place classic sidewalk: cfg has no variant field.
            ArmTile("sidewalk");
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 0), 0, out var reason), reason);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 40), out var code, out reason), code ?? reason);
            var placed = StationSurfacePlanner.ModuleAt(host.Index, 4, 4, 0);
            Assert.IsNotNull(placed);
            Assert.AreEqual("sidewalk", placed.Type);
            Assert.AreEqual("", placed.Config.Text("variant"));
            Assert.AreEqual("sidewalk", StationSurfaceRules.SidewalkPaletteId(placed.Config.Text("variant")));

            // 2. Painting a different sidewalk variant replaces it in one revision.
            ArmTile("sidewalk-red-brick");
            int rev = host.CurrentRevision;
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 100), 0, out reason), reason);
            Assert.AreEqual("red-brick", StationSurfaceTool.Preview.Variant);
            Assert.AreEqual(1, StationSurfaceTool.Preview.Cells.Count);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 140), out code, out reason), code ?? reason);
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            Assert.AreEqual(1, Tiles("sidewalk"), "replacement keeps exactly one tile");
            placed = StationSurfacePlanner.ModuleAt(host.Index, 4, 4, 0);
            Assert.AreEqual("red-brick", placed.Config.Text("variant"));
            Assert.AreEqual("sidewalk-red-brick", StationSurfaceRules.SidewalkPaletteId(placed.Config.Text("variant")));

            // 3. Painting the same variant again is a no-op.
            rev = host.CurrentRevision;
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 200), 0, out reason), reason);
            Assert.AreEqual(0, StationSurfaceTool.Preview.Cells.Count);
            Assert.IsFalse(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 240), out _, out reason));
            Assert.AreEqual("nothing-to-do", reason);
            Assert.AreEqual(rev, host.CurrentRevision);

            // 4. Secondary erase with another sidewalk style lifts the sidewalk tile.
            ArmTile("sidewalk-granite");
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 300, 2), 2, out reason), reason);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 340, 2), out code, out reason), code ?? reason);
            Assert.AreEqual("", TileAt(4, 4, 0));
        }

        [Test]
        public void FlatSidewalkHasZeroLiftReplacesRaisedAndPersistsFlatFlag() {
            var raisedCell = StationCellFixture.Hit(4, 4, 0, true);
            var flatCell = StationCellFixture.Hit(5, 4, 0, true);

            // 1. Place raised stripe sidewalk at (4,4,0) and flat stripe sidewalk at (5,4,0).
            ArmTile("sidewalk-stripe", flat: false);
            Assert.IsTrue(StationSurfaceTool.Begin(host, raisedCell, Pointer(100, 100, 0), 0, out var reason), reason);
            Assert.IsFalse(StationSurfaceTool.Preview.Flat);
            Assert.IsTrue(StationSurfaceTool.Finish(host, raisedCell, Pointer(100, 100, 40), out var code, out reason), code ?? reason);

            ArmTile("sidewalk-stripe", flat: true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, flatCell, Pointer(120, 100, 100), 0, out reason), reason);
            Assert.IsTrue(StationSurfaceTool.Preview.Flat);
            Assert.IsTrue(StationSurfaceTool.Finish(host, flatCell, Pointer(120, 100, 140), out code, out reason), code ?? reason);

            var raised = StationSurfacePlanner.ModuleAt(host.Index, 4, 4, 0);
            var flat = StationSurfacePlanner.ModuleAt(host.Index, 5, 4, 0);
            Assert.IsFalse(StationSurfaceRules.IsFlat(raised));
            Assert.IsTrue(StationSurfaceRules.IsFlat(flat));
            Assert.IsTrue(StationFootprints.TryClearance(raised, out var raisedBox, out _));
            Assert.IsTrue(StationFootprints.TryClearance(flat, out var flatBox, out _));
            Assert.AreEqual(1.1, raisedBox.Z1, 1e-6);
            Assert.AreEqual(1.004, flatBox.Z1, 1e-6);

            // 2. Floor-standing tactile paving lifts +0.10 m on raised sidewalk, 0 m on flat sidewalk.
            var lift = Metro.View.StationOutdoorSurfaceLift.ForIndex(host.Index);
            var tactileRaised = StationModulePlacement.ToRecord(new StationEditDraft { Id = "t-r", Type = "tactile", X = 4, Y = 4, Z = 0 });
            var tactileFlat = StationModulePlacement.ToRecord(new StationEditDraft { Id = "t-f", Type = "tactile", X = 5, Y = 4, Z = 0 });
            Assert.AreEqual(0.1f, lift.LiftOf(tactileRaised), 1e-6f);
            Assert.AreEqual(0f, lift.LiftOf(tactileFlat), 1e-6f);

            // 3. Repeating flat over flat is a no-op; painting flat over raised replaces it in one revision.
            int rev = host.CurrentRevision;
            Assert.IsTrue(StationSurfaceTool.Begin(host, flatCell, Pointer(120, 100, 200), 0, out reason), reason);
            Assert.AreEqual(0, StationSurfaceTool.Preview.Cells.Count);
            Assert.IsFalse(StationSurfaceTool.Finish(host, flatCell, Pointer(120, 100, 240), out _, out reason));
            Assert.AreEqual("nothing-to-do", reason);
            Assert.AreEqual(rev, host.CurrentRevision);

            Assert.IsTrue(StationSurfaceTool.Begin(host, raisedCell, Pointer(100, 100, 300), 0, out reason), reason);
            Assert.AreEqual(1, StationSurfaceTool.Preview.Cells.Count);
            Assert.IsTrue(StationSurfaceTool.Finish(host, raisedCell, Pointer(100, 100, 340), out code, out reason), code ?? reason);
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            Assert.IsTrue(StationSurfaceRules.IsFlat(StationSurfacePlanner.ModuleAt(host.Index, 4, 4, 0)));
            Assert.AreEqual(0f, Metro.View.StationOutdoorSurfaceLift.ForIndex(host.Index).LiftOf(tactileRaised), 1e-6f);
        }

        [Test]
        public void LawnVariantsReplaceEachOtherSkipSameVariantAndEraseAcrossStyles() {
            var cell = StationCellFixture.Hit(4, 4, 0, true);
            // 1. Place classic lawn: cfg has no variant field.
            ArmTile("lawn");
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 0), 0, out var reason), reason);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 40), out var code, out reason), code ?? reason);
            var placed = StationSurfacePlanner.ModuleAt(host.Index, 4, 4, 0);
            Assert.IsNotNull(placed);
            Assert.AreEqual("lawn", placed.Type);
            Assert.AreEqual("", placed.Config.Text("variant"));
            Assert.AreEqual("lawn", StationSurfaceRules.LawnPaletteId(placed.Config.Text("variant")));

            // 2. Painting a different lawn variant replaces it in one revision.
            ArmTile("lawn-meadow");
            int rev = host.CurrentRevision;
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 100), 0, out reason), reason);
            Assert.AreEqual("meadow", StationSurfaceTool.Preview.Variant);
            Assert.AreEqual(1, StationSurfaceTool.Preview.Cells.Count);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 140), out code, out reason), code ?? reason);
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            Assert.AreEqual(1, Tiles("lawn"), "replacement keeps exactly one lawn tile");
            placed = StationSurfacePlanner.ModuleAt(host.Index, 4, 4, 0);
            Assert.AreEqual("meadow", placed.Config.Text("variant"));
            Assert.AreEqual("lawn-meadow", StationSurfaceRules.LawnPaletteId(placed.Config.Text("variant")));

            // 3. Painting the same lawn variant again is a no-op.
            rev = host.CurrentRevision;
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 200), 0, out reason), reason);
            Assert.AreEqual(0, StationSurfaceTool.Preview.Cells.Count);
            Assert.IsFalse(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 240), out _, out reason));
            Assert.AreEqual("nothing-to-do", reason);
            Assert.AreEqual(rev, host.CurrentRevision);

            // 4. Secondary erase with another lawn pattern lifts the lawn tile.
            ArmTile("lawn-grass-paver");
            Assert.IsTrue(StationSurfaceTool.Begin(host, cell, Pointer(100, 100, 300, 2), 2, out reason), reason);
            Assert.IsTrue(StationSurfaceTool.Finish(host, cell, Pointer(100, 100, 340, 2), out code, out reason), code ?? reason);
            Assert.AreEqual("", TileAt(4, 4, 0));
        }

        [Test]
        public void FlatLawnHasZeroLiftReplacesRaisedAndPersistsFlatFlag() {
            var raisedCell = StationCellFixture.Hit(4, 4, 0, true);
            var flatCell = StationCellFixture.Hit(5, 4, 0, true);

            // 1. Place raised stepping-stone lawn at (4,4,0) and flat stepping-stone lawn at (5,4,0).
            ArmTile("lawn-stepping-stone", flat: false);
            Assert.IsTrue(StationSurfaceTool.Begin(host, raisedCell, Pointer(100, 100, 0), 0, out var reason), reason);
            Assert.IsFalse(StationSurfaceTool.Preview.Flat);
            Assert.IsTrue(StationSurfaceTool.Finish(host, raisedCell, Pointer(100, 100, 40), out var code, out reason), code ?? reason);

            ArmTile("lawn-stepping-stone", flat: true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, flatCell, Pointer(120, 100, 100), 0, out reason), reason);
            Assert.IsTrue(StationSurfaceTool.Preview.Flat);
            Assert.IsTrue(StationSurfaceTool.Finish(host, flatCell, Pointer(120, 100, 140), out code, out reason), code ?? reason);

            var raised = StationSurfacePlanner.ModuleAt(host.Index, 4, 4, 0);
            var flat = StationSurfacePlanner.ModuleAt(host.Index, 5, 4, 0);
            Assert.IsFalse(StationSurfaceRules.IsFlat(raised));
            Assert.IsTrue(StationSurfaceRules.IsFlat(flat));
            Assert.IsTrue(StationFootprints.TryClearance(raised, out var raisedBox, out _));
            Assert.IsTrue(StationFootprints.TryClearance(flat, out var flatBox, out _));
            Assert.AreEqual(1.1, raisedBox.Z1, 1e-6);
            Assert.AreEqual(1.004, flatBox.Z1, 1e-6);

            // 2. Floor-standing trees lift +0.10 m on raised lawn, 0 m on flat lawn.
            var lift = Metro.View.StationOutdoorSurfaceLift.ForIndex(host.Index);
            var treeRaised = StationModulePlacement.ToRecord(new StationEditDraft { Id = "tr-r", Type = "tree", X = 4, Y = 4, Z = 0 });
            var treeFlat = StationModulePlacement.ToRecord(new StationEditDraft { Id = "tr-f", Type = "tree", X = 5, Y = 4, Z = 0 });
            Assert.AreEqual(0.1f, lift.LiftOf(treeRaised), 1e-6f);
            Assert.AreEqual(0f, lift.LiftOf(treeFlat), 1e-6f);

            // 3. Repeating flat over flat is a no-op; painting flat over raised replaces it in one revision.
            int rev = host.CurrentRevision;
            Assert.IsTrue(StationSurfaceTool.Begin(host, flatCell, Pointer(120, 100, 200), 0, out reason), reason);
            Assert.AreEqual(0, StationSurfaceTool.Preview.Cells.Count);
            Assert.IsFalse(StationSurfaceTool.Finish(host, flatCell, Pointer(120, 100, 240), out _, out reason));
            Assert.AreEqual("nothing-to-do", reason);
            Assert.AreEqual(rev, host.CurrentRevision);

            Assert.IsTrue(StationSurfaceTool.Begin(host, raisedCell, Pointer(100, 100, 300), 0, out reason), reason);
            Assert.AreEqual(1, StationSurfaceTool.Preview.Cells.Count);
            Assert.IsTrue(StationSurfaceTool.Finish(host, raisedCell, Pointer(100, 100, 340), out code, out reason), code ?? reason);
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            Assert.IsTrue(StationSurfaceRules.IsFlat(StationSurfacePlanner.ModuleAt(host.Index, 4, 4, 0)));
            Assert.AreEqual(0f, Metro.View.StationOutdoorSurfaceLift.ForIndex(host.Index).LiftOf(treeRaised), 1e-6f);
        }

        [Test]
        public void OutdoorSurfacePalettesClaimRightButtonForEraseDrag() {
            foreach (var palette in new[] { "sidewalk", "sidewalk-granite", "sidewalk-red-brick", "lawn", "lawn-striped", "lawn-meadow", "lawn-grass-paver" }) {
                ArmTile(palette);
                Assert.AreEqual("erase", StationToolSelection.RightClaim, palette + " must claim right button for erase drag");
            }
        }

        [Test]
        public void SpacedSurfaceDragLaysOneDimensionalLineWhileZeroAndEraseStayRectangular() {
            // 1. Sidewalk with lineSpacing = 1 (step 2): diagonal drag (2,5) -> (6,7) snaps to X -> (2,5), (4,5), (6,5).
            ArmTile("sidewalk-granite", lineSpacing: 1);
            int rev = host.CurrentRevision;
            var down = StationCellFixture.Hit(2, 5, 0, true);
            var far = StationCellFixture.Hit(6, 7, 0, true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, down, Pointer(100, 100, 0), 0, out var reason), reason);
            StationSurfaceTool.Aim(host, far, Pointer(260, 180, 200));
            Assert.AreEqual(3, StationSurfaceTool.Preview.Cells.Count);
            Assert.AreEqual(new StationCellKey(2, 5, 0), StationSurfaceTool.Preview.Cells[0]);
            Assert.AreEqual(new StationCellKey(4, 5, 0), StationSurfaceTool.Preview.Cells[1]);
            Assert.AreEqual(new StationCellKey(6, 5, 0), StationSurfaceTool.Preview.Cells[2]);
            Assert.IsTrue(StationSurfaceTool.Finish(host, far, Pointer(260, 180, 240), out var code, out reason), code ?? reason);
            Assert.AreEqual(rev + 1, host.CurrentRevision, "one spaced drag, one revision");
            Assert.AreEqual(3, Tiles("sidewalk"));
            Assert.AreEqual("sidewalk", TileAt(2, 5, 0));
            Assert.AreEqual("", TileAt(3, 5, 0));
            Assert.AreEqual("sidewalk", TileAt(4, 5, 0));
            Assert.AreEqual("", TileAt(5, 5, 0));
            Assert.AreEqual("sidewalk", TileAt(6, 5, 0));

            // 2. Lawn with lineSpacing = 2 (step 3) in negative Y direction: (3,10) -> (3,4) -> (3,10), (3,7), (3,4).
            ArmTile("lawn-clover", lineSpacing: 2);
            var lawnDown = StationCellFixture.Hit(3, 10, 0, true);
            var lawnFar = StationCellFixture.Hit(3, 4, 0, true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, lawnDown, Pointer(140, 260, 300), 0, out reason), reason);
            StationSurfaceTool.Aim(host, lawnFar, Pointer(140, 100, 380));
            Assert.AreEqual(3, StationSurfaceTool.Preview.Cells.Count);
            Assert.AreEqual(new StationCellKey(3, 10, 0), StationSurfaceTool.Preview.Cells[0]);
            Assert.AreEqual(new StationCellKey(3, 7, 0), StationSurfaceTool.Preview.Cells[1]);
            Assert.AreEqual(new StationCellKey(3, 4, 0), StationSurfaceTool.Preview.Cells[2]);
            Assert.IsTrue(StationSurfaceTool.Finish(host, lawnFar, Pointer(140, 100, 420), out code, out reason), code ?? reason);
            Assert.AreEqual(3, Tiles("lawn"));
            Assert.AreEqual("lawn", TileAt(3, 10, 0));
            Assert.AreEqual("lawn", TileAt(3, 7, 0));
            Assert.AreEqual("lawn", TileAt(3, 4, 0));

            // 3. Right-drag erase ignores lineSpacing and sweeps the whole rectangle.
            ArmTile("sidewalk-granite", lineSpacing: 2);
            Assert.IsTrue(StationSurfaceTool.Begin(host, down, Pointer(100, 100, 500, 2), 2, out reason), reason);
            StationSurfaceTool.Aim(host, far, Pointer(260, 180, 560, 2));
            Assert.AreEqual(3, StationSurfaceTool.Preview.Cells.Count, "rectangular erase lifts all three spaced sidewalk tiles");
            Assert.IsTrue(StationSurfaceTool.Finish(host, far, Pointer(260, 180, 600, 2), out code, out reason), code ?? reason);
            Assert.AreEqual(0, Tiles("sidewalk"));
            Assert.AreEqual(3, Tiles("lawn"), "sidewalk erase leaves lawn tiles untouched");
        }

        [Test]
        public void FlatLawnPreviewOverRaisedSidewalkCutsOutExistingPavementAndRestoresOnClear() {
            var catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<Metro.View.RuntimeCatalogue>(Metro.View.RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "RuntimeCatalogue.asset must exist");
            UnityEngine.Object.DestroyImmediate(hostObject);
            hostObject = new GameObject(StationGameHost.ObjectName);
            host = hostObject.AddComponent<StationGameHost>();
            host.catalogue = catalogue;
            host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            awake.Invoke(host, null);
            host.Coordinator.RegisterRenderer(new Metro.App.Views.StationSurfaceModuleRenderer());
            var reopened = host.OpenDocument(StationCellFixture.Save, "file");
            Assert.IsTrue(reopened.Accepted, reopened.ToString());

            // 1. Lay two raised sidewalk tiles at (2, 5, 0) and (3, 5, 0).
            ArmTile("sidewalk", flat: false);
            var first = StationCellFixture.Hit(2, 5, 0, true);
            var second = StationCellFixture.Hit(3, 5, 0, true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, first, Pointer(100, 100, 0), 0, out var reason), reason);
            StationSurfaceTool.Aim(host, second, Pointer(140, 100, 120));
            Assert.IsTrue(StationSurfaceTool.Finish(host, second, Pointer(140, 100, 160), out var code, out reason), code ?? reason);
            Assert.AreEqual(2, Tiles("sidewalk"));

            // Helper to count visible instanced sidewalk matrices in the world.
            int VisibleSidewalkInstances() {
                int count = 0;
                foreach (var record in host.Coordinator.World.Records) {
                    if (record?.View == null || record.SourceIds == null) continue;
                    var batches = record.View.GetComponentsInChildren<Metro.App.Views.StationInstancedSurfaceBatch>(true);
                    foreach (var batch in batches) {
                        if (batch == null || batch.SourceStart == null || batch.SourceStart.Length == 0) continue;
                        if (batch.DrawSlices == null) continue;
                        foreach (var slice in batch.DrawSlices) if (slice != null) count += slice.Length;
                    }
                }
                return count;
            }

            int baselineInstances = VisibleSidewalkInstances();
            Assert.GreaterOrEqual(baselineInstances, 2, "both raised sidewalk tiles must be drawn in the instanced surface batch");

            // 2. Hover flat grass over (2, 5, 0) and render the surface preview.
            var previewGo = new GameObject("FlatLawnCutoutPreview");
            try {
                var preview = previewGo.AddComponent<StationPlacementPreview>();
                preview.Bind(host.Index);

                ArmTile("lawn", flat: true);
                StationSurfaceTool.Aim(host, first, Pointer(100, 100, 220));
                Assert.AreEqual(1, StationSurfaceTool.Preview.Cells.Count);
                Assert.IsTrue(StationSurfaceTool.Preview.Flat);
                Assert.AreEqual(1, StationSurfaceTool.Preview.RemoveModuleIds.Count, "flat lawn preview must mark the replaced raised sidewalk id");

                preview.ShowSurface(StationSurfaceTool.Preview);
                Assert.Less(VisibleSidewalkInstances(), baselineInstances,
                    "showing flat grass preview over raised sidewalk must cut out the replaced sidewalk tile");

                // 3. Clearing the preview restores the raised sidewalk tile.
                preview.ClearCells();
                Assert.AreEqual(baselineInstances, VisibleSidewalkInstances(),
                    "clearing the surface preview must restore the raised sidewalk tile");
            } finally {
                UnityEngine.Object.DestroyImmediate(previewGo);
            }
        }
    }
}

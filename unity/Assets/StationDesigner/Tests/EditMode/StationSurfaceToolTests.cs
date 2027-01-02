using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;
using Debug = UnityEngine.Debug;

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

        [Test]
        public void MeasureBatchDeleteGrassOnTianhePark() {
            string path = @"C:\Users\ericp\Downloads\天河公园.metro.json";
            if (!File.Exists(path)) {
                path = Path.Combine(Application.dataPath, "StationDesigner", "Demos", "tianhe.metro.json");
            }
            Assert.IsTrue(File.Exists(path), "Missing save: " + path);

            UnityEngine.Object.DestroyImmediate(hostObject);
            hostObject = new GameObject(StationGameHost.ObjectName);
            var previewGo = new GameObject("grass-delete-perf-preview");
            try {
                host = hostObject.AddComponent<StationGameHost>();
                host.frameCameraOnCommit = false;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
                host.stationShader = StationFinishLibrary.FindShader();
                host.font = AssetDatabase.LoadAssetAtPath<Font>("Assets/StationDesigner/Fonts/NotoSansSC.ttf");
                typeof(StationGameHost).GetMethod("Awake",
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
                host.RegisterRenderer(new StationCellRenderer());
                host.RegisterRenderer(new StationSurfaceModuleRenderer());
                host.RegisterRenderer(new StationStreetModuleRenderer());
                host.RegisterRenderer(new StationEquipmentModuleRenderer());
                host.RegisterRenderer(new StationStructureModuleRenderer());
                host.RegisterRenderer(new StationContactShadowRenderer());
                host.RegisterRenderer(new StationGridRenderer());
                host.RegisterRenderer(new StationOverlayRenderer());
                host.RegisterRenderer(new OpeningModuleRenderer());
                host.RegisterRenderer(new StationRoadRenderer());
                host.RegisterRenderer(new StationSignRenderer());
                host.RegisterRenderer(new TrainConsistRenderer());
                host.RegisterRenderer(new VerticalModuleRenderer());
                host.RegisterRenderer(new OutdoorModuleRenderer());
                host.RegisterRenderer(new PassengerCrowdRenderer());
                var staffRenderer = new StationStaffRenderer();
                host.RegisterRenderer(staffRenderer);
                StationViewFeature.Attach(host);

                var swOpen = Stopwatch.StartNew();
                var opened = host.OpenDocument(File.ReadAllText(path), "tianhe-user");
                swOpen.Stop();
                Assert.IsTrue(opened.Accepted, opened.Rejection?.Reason ?? "open failed");
                Debug.Log(string.Format(CultureInfo.InvariantCulture,
                    "[GRASS-DEL-PERF] Opened {0} in {1:F1}ms (cells={2}, modules={3}, lawns={4})",
                    Path.GetFileName(path), swOpen.Elapsed.TotalMilliseconds,
                    host.Document.Cells.Count, host.Document.Modules.Count,
                    host.Index.ModulesOfType("lawn").Count));

                var frameClock = new StationFrameClock(0, 0, 0, 0, 0, false);
                staffRenderer.Tick(host.Document, host.Index, frameClock);
                StationScenePicker.WarmUp(host.Coordinator.World);

                // Find a dense 20x20 lawn patch at z=0.
                var lawnSet = new HashSet<(int, int)>();
                var lawns = host.Index.ModulesOfType("lawn");
                for (int i = 0; i < lawns.Count; i++) {
                    var m = lawns[i];
                    if (m != null && m.Z == 0) lawnSet.Add((m.X, m.Y));
                }
                int anchorX = 0, anchorY = 0;
                bool foundPatch = false;
                for (int i = 0; i < lawns.Count && !foundPatch; i++) {
                    var m = lawns[i];
                    if (m == null || m.Z != 0) continue;
                    int count = 0;
                    for (int dx = 0; dx < 20; dx++)
                        for (int dy = 0; dy < 20; dy++)
                            if (lawnSet.Contains((m.X + dx, m.Y + dy))) count++;
                    if (count >= 380) {
                        anchorX = m.X;
                        anchorY = m.Y;
                        foundPatch = true;
                    }
                }
                Assert.IsTrue(foundPatch, "Expected a dense 20x20 lawn patch at z=0 in Tianhe Park");
                Debug.Log(string.Format(CultureInfo.InvariantCulture,
                    "[GRASS-DEL-PERF] Using lawn patch anchored at ({0},{1},0)", anchorX, anchorY));

                var preview = previewGo.AddComponent<StationPlacementPreview>();
                preview.Bind(host.Index);

                ArmTile("lawn");
                var sw = new Stopwatch();
                var downHit = StationCellFixture.Hit(anchorX, anchorY, 0, true);

                sw.Restart();
                Assert.IsTrue(StationSurfaceTool.Begin(host, downHit, Pointer(100, 100, 0, 2), 2, out var reason), reason);
                sw.Stop();
                double beginMs = sw.Elapsed.TotalMilliseconds;

                sw.Restart();
                preview.ShowSurface(StationSurfaceTool.Preview);
                sw.Stop();
                double show0Ms = sw.Elapsed.TotalMilliseconds;
                Debug.Log(string.Format(CultureInfo.InvariantCulture,
                    "[GRASS-DEL-PERF] Begin={0:F2}ms Show0={1:F2}ms (cells={2})",
                    beginMs, show0Ms, StationSurfaceTool.Preview.Cells.Count));

                // Simulate 10 drag steps growing from 2x2 to 20x20 (~400 grass tiles).
                double totalAimMs = 0, totalShowMs = 0;
                double maxAimMs = 0, maxShowMs = 0;
                StationSceneHit lastHit = downHit;
                for (int step = 1; step <= 10; step++) {
                    int span = step * 2 - 1; // 1..19 => 2x2 .. 20x20
                    lastHit = StationCellFixture.Hit(anchorX + span, anchorY + span, 0, true);
                    var ptr = Pointer(100 + step * 20, 100 + step * 20, step * 16, 2);

                    sw.Restart();
                    StationSurfaceTool.Aim(host, lastHit, ptr);
                    sw.Stop();
                    double aimMs = sw.Elapsed.TotalMilliseconds;

                    sw.Restart();
                    preview.ShowSurface(StationSurfaceTool.Preview);
                    sw.Stop();
                    double showMs = sw.Elapsed.TotalMilliseconds;

                    totalAimMs += aimMs;
                    totalShowMs += showMs;
                    if (aimMs > maxAimMs) maxAimMs = aimMs;
                    if (showMs > maxShowMs) maxShowMs = showMs;

                    Debug.Log(string.Format(CultureInfo.InvariantCulture,
                        "[GRASS-DEL-PERF] Drag step {0} ({1}x{1}, tiles={2}): Aim={3:F2}ms ShowSurface={4:F2}ms Total={5:F2}ms",
                        step, span + 1, StationSurfaceTool.Preview.Cells.Count, aimMs, showMs, aimMs + showMs));
                }

                // Clear preview + Finish commit
                sw.Restart();
                preview.ClearCells();
                sw.Stop();
                double clearMs = sw.Elapsed.TotalMilliseconds;

                using var trace = StationEditTrace.BeginMetrics();
                sw.Restart();
                Assert.IsTrue(StationSurfaceTool.Finish(host, lastHit, Pointer(300, 300, 200, 2), out var code, out reason), code ?? reason);
                sw.Stop();
                double finishMs = sw.Elapsed.TotalMilliseconds;

                sw.Restart();
                var payload = host.BuildCommitPayload();
                sw.Stop();
                double payloadMs = sw.Elapsed.TotalMilliseconds;

                sw.Restart();
                staffRenderer.Tick(host.Document, host.Index, frameClock);
                sw.Stop();
                double staffTickMs = sw.Elapsed.TotalMilliseconds;

                var mTrace = trace.Metrics;
                Debug.Log(string.Format(CultureInfo.InvariantCulture,
                    "[GRASS-DEL-PERF] SUMMARY: dragAimSum={0:F1}ms(max={1:F1}ms) dragShowSum={2:F1}ms(max={3:F1}ms) clear={4:F1}ms finish={5:F1}ms payload={6:F1}ms(delta={7}) staffTick={8:F1}ms docFb={9} viewFb={10} simFb={11}",
                    totalAimMs, maxAimMs, totalShowMs, maxShowMs, clearMs, finishMs, payloadMs, payload?["delta"] != null, staffTickMs,
                    string.IsNullOrEmpty(mTrace.DocumentFallbackReason) ? "-" : mTrace.DocumentFallbackReason,
                    string.IsNullOrEmpty(mTrace.ViewFallbackReason) ? "-" : mTrace.ViewFallbackReason,
                    string.IsNullOrEmpty(mTrace.SimFallbackReason) ? "-" : mTrace.SimFallbackReason));
                foreach (var st in mTrace.Stages.OrderByDescending(s => s.Milliseconds).Take(15)) {
                    Debug.Log(string.Format(CultureInfo.InvariantCulture,
                        "  [GRASS-DEL-STAGE] {0}: {1:F2}ms", st.Stage, st.Milliseconds));
                }
                Assert.Less(maxShowMs, 25.0, "Batched erase surface preview must stay well under 25 ms per drag move at 400 tiles");
                Assert.Less(maxAimMs, 25.0, "Cached surface erase Aim must stay well under 25 ms per drag move");
            } finally {
                StationSurfaceTool.Reset();
                UnityEngine.Object.DestroyImmediate(previewGo);
            }
        }

        [Test]
        public void EraseSurfacePreviewUsesBatchedMeshesWithoutPerTileGameObjects() {
            ArmTile("lawn");
            var down = StationCellFixture.Hit(4, 4, 0, true);
            var far = StationCellFixture.Hit(8, 8, 0, true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, down, Pointer(100, 100, 0), 0, out var reason), reason);
            StationSurfaceTool.Aim(host, far, Pointer(260, 260, 100));
            Assert.IsTrue(StationSurfaceTool.Finish(host, far, Pointer(260, 260, 140), out var code, out reason), code ?? reason);
            int placed = Tiles("lawn");
            Assert.GreaterOrEqual(placed, 12, "expected a multi-tile lawn patch");

            var previewGo = new GameObject("BatchedErasePreview");
            try {
                var preview = previewGo.AddComponent<StationPlacementPreview>();
                preview.Bind(host.Index);

                Assert.IsTrue(StationSurfaceTool.Begin(host, down, Pointer(100, 100, 200, 2), 2, out reason), reason);
                StationSurfaceTool.Aim(host, far, Pointer(260, 260, 260, 2));
                Assert.AreEqual(placed, StationSurfaceTool.Preview.Cells.Count);
                Assert.AreEqual(placed, StationSurfaceTool.Preview.RemoveModuleIds.Count);

                preview.ShowSurface(StationSurfaceTool.Preview);
                Assert.LessOrEqual(previewGo.transform.childCount, 4,
                    "25-tile grass erase preview must draw via retained batch meshes instead of per-tile GameObjects");
                var summary = preview.Summary("surface");
                Assert.GreaterOrEqual(summary.Value<int>("count"), 2, "fill and outline batch renderers must be active");

                preview.ClearCells();
                Assert.AreEqual(0, preview.Summary("surface").Value<int>("count"), "ClearCells must deactivate surface batch renderers");
            } finally {
                StationSurfaceTool.Reset();
                UnityEngine.Object.DestroyImmediate(previewGo);
            }
        }

        [Test]
        public void PavementAndGrassDragPublishesMeasureInMetresLikeBlocks() {
            ArmTile("sidewalk");
            var hover = StationCellFixture.Hit(4, 4, 0, true);
            StationSurfaceTool.Aim(host, hover, Pointer(100, 100, 0));
            Assert.IsNull(StationSurfaceTool.Preview.ToJson()?["measure"], "hovering without a drag omits measure");

            Assert.IsTrue(StationSurfaceTool.Begin(host, hover, Pointer(100, 100, 20), 0, out var reason), reason);
            var startMeasure = StationSurfaceTool.Preview.ToJson()?["measure"] as JObject;
            Assert.IsNotNull(startMeasure, "press anchors a 1 × 1 m measure");
            Assert.AreEqual(1, startMeasure.Value<int>("length"));
            Assert.AreEqual(1, startMeasure.Value<int>("width"));

            var far = StationCellFixture.Hit(8, 6, 0, true);
            StationSurfaceTool.Aim(host, far, Pointer(260, 180, 80));
            var rectMeasure = StationSurfaceTool.Preview.ToJson()?["measure"] as JObject;
            Assert.IsNotNull(rectMeasure);
            Assert.AreEqual(5, rectMeasure.Value<int>("length"));
            Assert.AreEqual(3, rectMeasure.Value<int>("width"));
            Assert.IsTrue(StationSurfaceTool.Finish(host, far, Pointer(260, 180, 120), out var code, out reason), code ?? reason);
            Assert.IsNull(StationEditSession.Surface, "release clears surface preview and measure");

            // Spaced 1D lawn drag publishes dominant-axis length × 1 m.
            ArmTile("lawn", lineSpacing: 1);
            var lawnDown = StationCellFixture.Hit(4, 4, 0, true);
            var lawnFar = StationCellFixture.Hit(8, 6, 0, true);
            Assert.IsTrue(StationSurfaceTool.Begin(host, lawnDown, Pointer(100, 100, 200), 0, out reason), reason);
            StationSurfaceTool.Aim(host, lawnFar, Pointer(260, 180, 260));
            var spacedMeasure = StationSurfaceTool.Preview.ToJson()?["measure"] as JObject;
            Assert.IsNotNull(spacedMeasure);
            Assert.AreEqual(5, spacedMeasure.Value<int>("length"));
            Assert.AreEqual(1, spacedMeasure.Value<int>("width"));
            StationSurfaceTool.Cancel();

            // Right-drag erase stays rectangular even when lineSpacing > 0.
            ArmTile("sidewalk", lineSpacing: 2);
            Assert.IsTrue(StationSurfaceTool.Begin(host, hover, Pointer(100, 100, 300, 2), 2, out reason), reason);
            StationSurfaceTool.Aim(host, far, Pointer(260, 180, 360, 2));
            var eraseMeasure = StationSurfaceTool.Preview.ToJson()?["measure"] as JObject;
            Assert.IsNotNull(eraseMeasure);
            Assert.AreEqual(5, eraseMeasure.Value<int>("length"));
            Assert.AreEqual(3, eraseMeasure.Value<int>("width"));
            StationSurfaceTool.Cancel();
        }

        [Test]
        public void SurfaceAndBlockPreviewUpdatesCachedCellMaterialColourAfterLawn() {
            static Color MaterialColour(Material mat) {
                Assert.IsNotNull(mat);
                if (mat.HasProperty("_BaseColor")) return mat.GetColor("_BaseColor");
                if (mat.HasProperty("_Color")) return mat.GetColor("_Color");
                return mat.color;
            }
            static Color ExpectedSurfaceColour(string type, string variant) {
                int rgb = StationSurfaceTool.ColourFor(type, variant, false);
                return new Color(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f, 0.5f);
            }

            var previewGo = new GameObject("SurfaceColourSwitchPreview");
            try {
                var preview = previewGo.AddComponent<StationPlacementPreview>();
                preview.Bind(host.Index);

                var hit = StationCellFixture.Hit(4, 4, 0, true);

                // 1. Preview lawn first so cellOkMaterial is initialized with lawn green.
                ArmTile("lawn");
                StationSurfaceTool.Aim(host, hit, Pointer(100, 100, 0));
                preview.ShowSurface(StationSurfaceTool.Preview);
                var fillBatch = previewGo.transform.Find("surface fill batch");
                Assert.IsNotNull(fillBatch, "expected surface fill batch for lawn");
                var lawnMat = fillBatch.GetComponent<MeshRenderer>().sharedMaterial;
                var lawnColour = MaterialColour(lawnMat);
                var expectedLawn = ExpectedSurfaceColour("lawn", "");
                Assert.AreEqual(expectedLawn.r, lawnColour.r, 1e-3f);
                Assert.AreEqual(expectedLawn.g, lawnColour.g, 1e-3f);
                Assert.AreEqual(expectedLawn.b, lawnColour.b, 1e-3f);

                // 2. Switch to pavement (sidewalk): cached cellOkMaterial must update from green to sidewalk grey.
                ArmTile("sidewalk");
                StationSurfaceTool.Aim(host, hit, Pointer(100, 100, 50));
                preview.ShowSurface(StationSurfaceTool.Preview);
                var sidewalkColour = MaterialColour(fillBatch.GetComponent<MeshRenderer>().sharedMaterial);
                var expectedSidewalk = ExpectedSurfaceColour("sidewalk", "");
                Assert.AreEqual(expectedSidewalk.r, sidewalkColour.r, 1e-3f, "pavement preview must not retain lawn green");
                Assert.AreEqual(expectedSidewalk.g, sidewalkColour.g, 1e-3f, "pavement preview must not retain lawn green");
                Assert.AreEqual(expectedSidewalk.b, sidewalkColour.b, 1e-3f, "pavement preview must not retain lawn green");

                // 3. Switch to block placement: cached cellOkMaterial must update to cell blue.
                var cellPreview = new StationCellPreview {
                    Kind = "block",
                    Check = new StationCellCheck {
                        Shape = StationCellShape.Full,
                    },
                };
                cellPreview.Check.Accepted.Add(new StationCellKey(4, 4, 1));
                preview.ShowCells(cellPreview);
                MeshRenderer blockRenderer = null;
                foreach (var r in previewGo.GetComponentsInChildren<MeshRenderer>(false)) {
                    if (r.gameObject.activeInHierarchy) { blockRenderer = r; break; }
                }
                Assert.IsNotNull(blockRenderer, "expected active block ghost renderer");
                var blockColour = MaterialColour(blockRenderer.sharedMaterial);
                Assert.AreEqual(0.09f, blockColour.r, 1e-3f, "block preview must be blue, not lawn green");
                Assert.AreEqual(0.55f, blockColour.g, 1e-3f, "block preview must be blue, not lawn green");
                Assert.AreEqual(1f, blockColour.b, 1e-3f, "block preview must be blue, not lawn green");
            } finally {
                StationSurfaceTool.Reset();
                UnityEngine.Object.DestroyImmediate(previewGo);
            }
        }

        [Test]
        public void MultiAngleSidewalkAndLawnJoinsClipCleanlyWithZeroOverlap() {
            // 1. Lay a 30° sidewalk strip on the fixture floor.
            var world1 = StationCellEditWorld.Build(host.Index);
            var angledCells = new List<StationCellKey>();
            for (int u = 5; u <= 7; u++) {
                for (int v = 4; v <= 6; v++) {
                    var tile = Metro.Sim.StationBlockAxis.AxisAddress(30, u, v, 0, inverse: false);
                    angledCells.Add(new StationCellKey(tile.X, tile.Y, 0));
                }
            }
            var plan1 = StationSurfacePlanner.Plan(host.Index, world1, angledCells, "sidewalk", 0, false, null, false, 30);
            Assert.Greater(plan1.Adds.Count, 0, "expected angled sidewalk tiles");
            Assert.IsTrue(StationEditSession.TryApplyCells(host, plan1.ToPatch(), "pave-angled", null, out _, out var code), code);
            int angledCount = host.Index.ModulesOfType("sidewalk").Count;

            // 2. Lay a 0° lawn rectangle overlapping the 30° sidewalk strip.
            var world2 = StationCellEditWorld.Build(host.Index);
            var orthoCells = new List<StationCellKey>();
            for (int x = 3; x <= 9; x++)
                for (int y = 3; y <= 9; y++)
                    orthoCells.Add(new StationCellKey(x, y, 0));
            var plan2 = StationSurfacePlanner.Plan(host.Index, world2, orthoCells, "lawn", 0, false, null, false, 0);
            Assert.Greater(plan2.Adds.Count, 0, "expected orthogonal lawn tiles around the angled strip");
            Assert.Less(plan2.Adds.Count, orthoCells.Count, "fully covered 0° tiles must be dropped");
            int patchedDrafts = 0;
            for (int i = 0; i < plan2.Adds.Count; i++) {
                if (StationSurfaceRules.TryReadPatches(plan2.Adds[i], out var p) && p.Length > 0) patchedDrafts++;
            }
            Assert.Greater(patchedDrafts, 0, "seam 0° lawn tiles must carry clipped patches");
            Assert.IsTrue(StationEditSession.TryApplyCells(host, plan2.ToPatch(), "pave-ortho-lawn", null, out _, out code), code);

            // 3. Earlier 30° sidewalks stay intact and zero pairwise overlap exists between any two tiles.
            Assert.AreEqual(angledCount, host.Index.ModulesOfType("sidewalk").Count, "earlier 30° sidewalks stay intact");
            var allSurfaces = new List<StationModuleRecord>();
            allSurfaces.AddRange(host.Index.ModulesOfType("sidewalk"));
            allSurfaces.AddRange(host.Index.ModulesOfType("lawn"));
            var allPolys = new List<List<Metro.Sim.PlanPoint[]>>(allSurfaces.Count);
            for (int i = 0; i < allSurfaces.Count; i++) {
                var m = allSurfaces[i];
                StationSurfaceRules.TryReadPatches(m.Config, out var patches);
                allPolys.Add(StationSurfacePlanner.SurfaceWorldPolygons(
                    m.X, m.Y, m.HasRailOffset, m.RailOffsetX, m.RailOffsetY, m.EffectiveRotation, patches));
            }
            for (int i = 0; i < allPolys.Count; i++) {
                for (int j = i + 1; j < allPolys.Count; j++) {
                    foreach (var pa in allPolys[i]) {
                        foreach (var pb in allPolys[j]) {
                            var overlap = new List<Metro.Sim.PlanPoint[]>();
                            Metro.Sim.StationBlockPlans.SubtractConvex(pa, pb, overlap);
                            double area = 0;
                            for (int k = 0; k < overlap.Count; k++) area += Metro.Sim.StationBlockPlans.PolygonArea(overlap[k]);
                            Assert.Less(area, 1e-4, $"tiles {allSurfaces[i].Id} and {allSurfaces[j].Id} must not overlap");
                        }
                    }
                }
            }

            // 4. Clipped surface mesh and clipped 3D grass mesh build cleanly for a patched lawn tile.
            StationModuleRecord patchedLawn = null;
            foreach (var m in host.Index.ModulesOfType("lawn")) {
                if (StationSurfaceRules.TryReadPatches(m.Config, out var p) && p.Length > 0) { patchedLawn = m; break; }
            }
            Assert.IsNotNull(patchedLawn, "expected at least one patched lawn record");
            StationSurfaceRules.TryReadPatches(patchedLawn.Config, out var lawnPatches);
            var clippedMesh = StationClippedSurfaceMesh.Build("lawn", "", false, lawnPatches, false);
            try {
                Assert.Greater(clippedMesh.vertexCount, 0, "clipped surface mesh must emit vertices");
                Assert.Greater(clippedMesh.triangles.Length, 0, "clipped surface mesh must emit triangles");
            } finally {
                UnityEngine.Object.DestroyImmediate(clippedMesh);
            }
            var clippedGrass = StationLawnGrass.BuildClippedMesh("", lawnPatches, ModelDetailTier.High);
            if (clippedGrass != null) {
                try {
                    Assert.Greater(clippedGrass.vertexCount, 0);
                } finally {
                    UnityEngine.Object.DestroyImmediate(clippedGrass);
                }
            }
        }
    }
}

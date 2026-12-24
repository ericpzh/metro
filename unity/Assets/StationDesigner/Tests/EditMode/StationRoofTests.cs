using System;
using Metro.App;
using Metro.Build;
using Metro.Persistence;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Plan 27 §5: the 屋顶 plate. A fresh tile is a 1 × 1 slab hung one truss base above the
    /// cell it is dropped on (`createModule`'s roof branch, `flatEnvelope`'s roof rule), and the
    /// 贴顶 toggle pins a thin plate inside the cell instead. The truss/canopy ridge envelopes
    /// stay unsupported and are refused, never guessed.
    /// </summary>
    public sealed class StationRoofTests {
        StationGameHost host;
        GameObject hostObject;

        [SetUp]
        public void SetUp() {
            StationEditSession.Reset();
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
            StationToolSelection.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        StationPlacementRequest Request(int x, int y, int z, string plateSnap = "") =>
            new StationPlacementRequest {
                ToolType = "roof",
                Rotation = 0,
                RoofPlateSnap = plateSnap,
                Hit = StationCellFixture.Hit(x, y, z, true).Cell,
            };

        StationModuleRecord Roof() {
            foreach (var module in host.Index.Document.Modules) if (module.Type == "roof") return module;
            return null;
        }

        [TestCase(0, 1, 7, 4)]
        [TestCase(1, 0, 4, 7)]
        public void StairBlockDragUsesTheArmedHeadingAndHeight(int armedRotation, int savedRotation, int x, int y) {
            StationToolSelection.TrySelect("module", out _, out _);
            StationToolSelection.ApplySettings(new Newtonsoft.Json.Linq.JObject {
                ["moduleType"] = "stair-block", ["rotation"] = armedRotation, ["stairBlockHeight"] = 0.5,
            });
            var press = StationPointerEvent.Synthetic(20, 20, 800, 600, timeMs: 100);
            var release = StationPointerEvent.Synthetic(90, 90, 800, 600, timeMs: 400);
            var start = StationCellFixture.Hit(4, 4, 0, true);
            var end = StationCellFixture.Hit(7, 7, 0, true);
            Assert.IsTrue(StationRoofTool.Begin(host, start, press, default, 0, out var reason), reason);
            StationRoofTool.AimAt(host, end, default, release);
            Assert.AreEqual(4, StationRoofTool.Accepted.Count);
            Assert.IsTrue(StationRoofTool.Finish(host, end, release, default, out var code, out reason), code ?? reason);
            int count = 0;
            foreach (var block in host.Index.ModulesOfType("stair")) {
                if (!block.Config.Bool("block")) continue;
                count++;
                Assert.AreEqual(savedRotation, block.Rotation);
                Assert.AreEqual(0.5, block.Config.Number("blockHeight"));
            }
            Assert.AreEqual(4, count);
            bool hasProjectedEnd = false;
            foreach (var block in host.Index.ModulesOfType("stair"))
                if (block.X == x && block.Y == y) hasProjectedEnd = true;
            Assert.IsTrue(hasProjectedEnd);
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            Assert.AreEqual(0, host.Index.ModulesOfType("stair").Count);
            Assert.AreEqual("erase", StationToolSelection.RightClaim, "stair-block must claim right button for drag erase");
        }

        [Test]
        public void ARoofTileHangsOneTrussBaseAboveItsCell() {
            var plan = StationModulePlacement.Resolve(host.Index, Request(4, 4, 0));
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("roof", plan.Candidate.Type);
            Assert.AreEqual(1, plan.Candidate.Width);
            Assert.AreEqual("", plan.Candidate.Text("plateSnap"), "a plain tile carries no snap");
            var record = StationModulePlacement.ToRecord(plan.Candidate);
            Assert.IsTrue(StationFootprints.TryClearance(record, out var box, out var unsupported), unsupported);
            Assert.AreEqual(4, box.X0, 0.001);
            Assert.AreEqual(4, box.Y0, 0.001);
            Assert.AreEqual(6, box.Z0, 0.001, "one truss base (5 m) above the cell's own top");
            Assert.AreEqual(6.25, box.Z1, 0.001, "a quarter-metre slab");
        }

        [Test]
        public void ThePlateSnapPinsTheSlabInsideItsCell() {
            // `moduleAim` anchors a roof on the cell it was dropped on, so a snapped plate is
            // built against that cell's own volume; the rule under test is the envelope.
            var upper = new StationEditDraft { Type = "roof", X = 4, Y = 4, Z = 1, Width = 1, Depth = 1 };
            upper.Set("plateSnap", "upper");
            Assert.IsTrue(StationFootprints.TryClearance(StationModulePlacement.ToRecord(upper), out var box, out var unsupported), unsupported);
            Assert.AreEqual(1.75, box.Z0, 0.001, "the upper plate sits in the cell's top quarter");
            Assert.AreEqual(2.0, box.Z1, 0.001);
            var lower = new StationEditDraft { Type = "roof", X = 4, Y = 4, Z = 1, Width = 1, Depth = 1 };
            lower.Set("plateSnap", "lower");
            Assert.IsTrue(StationFootprints.TryClearance(StationModulePlacement.ToRecord(lower), out var lowBox, out _));
            Assert.AreEqual(1.0, lowBox.Z0, 0.001, "and the lower plate in its bottom quarter");
            Assert.AreEqual(1.25, lowBox.Z1, 0.001);
            // The placement path carries the tool's snap into the candidate.
            var plan = StationModulePlacement.Resolve(host.Index, Request(4, 4, 0, "lower"));
            Assert.IsTrue(plan.Ok || plan.Reason == "occupied", "a snapped plate either fits or reports its block");
            if (plan.Ok) Assert.AreEqual("lower", plan.Candidate.Text("plateSnap"));
        }

        [Test]
        public void ARoofTileRefusesWhereItsSlabWouldCutABlock() {
            // A block where the plain tile's slab hangs makes the tile `occupied`.
            var world = StationCellEditWorld.Build(host.Index);
            var block = StationCellPlanner.PlanAddCells(world, new[] { new StationCellKey(4, 4, 6) });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, block, "place", null, out _, out var code), code);
            var plan = StationModulePlacement.Resolve(host.Index, Request(4, 4, 0));
            Assert.IsFalse(plan.Ok);
            Assert.AreEqual("occupied", plan.Reason);
        }

        [Test]
        public void OneRoofTileIsOneUndoEntry() {
            var plan = StationModulePlacement.Resolve(host.Index, Request(4, 4, 0));
            plan.Candidate.Id = StationModulePlacement.NextId(host.Index, "roof");
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, plan.Candidate, null, "place",
                null, out _, out var code), code);
            Assert.IsNotNull(Roof());
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            Assert.IsNull(Roof(), "one undo takes the tile back");
        }

        [Test]
        public void ATrussBayIsFourCellsByTheToolsBreadthCentredOnTheAim() {
            var plan = StationModulePlacement.Resolve(host.Index, new StationPlacementRequest {
                ToolType = "roof-truss", Rotation = 0, Width = 8,
                Hit = StationCellFixture.Hit(5, 5, 0, true).Cell,
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("roof", plan.Candidate.Type);
            Assert.AreEqual("truss", plan.Candidate.Text("variant"));
            Assert.AreEqual(StationRoofRules.Bay, plan.Candidate.Width, "four cells along the run");
            Assert.AreEqual(8, plan.Candidate.Depth, "the tool's breadth");
            Assert.AreEqual(3, plan.Candidate.X, "the bay uses the floored centre anchor");
            Assert.AreEqual(1, plan.Candidate.Y);
            var record = StationModulePlacement.ToRecord(plan.Candidate);
            Assert.IsTrue(StationFootprints.TryClearance(record, out var box, out var unsupported), unsupported);
            Assert.AreEqual(6, box.Z0, 0.001, "the shell starts one truss base above the slab");
            Assert.AreEqual(11, box.Z1, 0.001, "and reaches its 10 m top");
        }

        [Test]
        public void ACanopyReservesItsPostsAndTheSlabTheyCarry() {
            var plan = StationModulePlacement.Resolve(host.Index, new StationPlacementRequest {
                ToolType = "roof-canopy", Rotation = 0, Width = 4,
                Hit = StationCellFixture.Hit(6, 6, 0, true).Cell,
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("canopy", plan.Candidate.Text("variant"));
            var record = StationModulePlacement.ToRecord(plan.Candidate);
            Assert.IsTrue(StationFootprints.TryClearance(record, out var box, out var unsupported), unsupported);
            Assert.AreEqual(1, box.Z0, 0.001, "the posts stand on the slab's top");
            Assert.AreEqual(6, box.Z1, 0.001, "and the lowered shell tops out one storey lower");
            Assert.Greater(StationRoofRules.PostCells(record).Count, 0, "the piece stands on posts");
        }

        [Test]
        public void AnUnsupportedPsdCoverIsRefusedEvenAboveSolidFloor() {
            var panel = StationModulePlacement.Resolve(host.Index, new StationPlacementRequest {
                ToolType = "psd-end", Rotation = 0,
                Hit = StationCellFixture.Hit(4, 4, 0, true).Cell,
            });
            Assert.IsTrue(panel.Ok, panel.Reason);
            Assert.AreEqual("psd-end", panel.Candidate.Type);
            Assert.AreEqual("half", panel.Candidate.Text("psd"));
            var cover = StationModulePlacement.Resolve(host.Index, new StationPlacementRequest {
                ToolType = "psd-end-cover", Rotation = 0,
                Hit = StationCellFixture.Hit(4, 4, 0, true).Cell,
            });
            Assert.AreEqual("floor", cover.Reason);
            Assert.AreEqual("full", cover.Candidate.Text("psd"));
            Assert.AreEqual("cover", cover.Candidate.Text("variant"));
        }

        [Test]
        public void ACanopyOverAHoleRefusesItsPost() {
            // The canopy stands on its posts; one over the fixture's dug hole has no floor.
            var plan = StationModulePlacement.Resolve(host.Index, new StationPlacementRequest {
                ToolType = "roof-canopy", Rotation = 0, Width = 4,
                Hit = StationCellFixture.Hit(1, 1, 0, true).Cell,
            });
            Assert.IsFalse(plan.Ok);
            // The hole itself is a loor refusal; the fixture's bench inside the bay is an
            // occupied one. Either way the piece never lands over the void.
            Assert.IsTrue(plan.Reason == "floor" || plan.Reason == "occupied", plan.Reason);
        }

        [Test]
        public void ThinRoofMaterialDragPaintsAndErasesRectangleInOneRevision() {
            var patch = new StationCellPatch();
            void AddPlate(string id, int x, int y, int z, string plateSnap) {
                var draft = new StationEditDraft { Id = id, Type = "roof", X = x, Y = y, Z = z, Width = 1, Depth = 1 };
                if (!string.IsNullOrEmpty(plateSnap)) draft.Set("plateSnap", plateSnap);
                patch.AddModule(draft);
            }
            AddPlate("r00", 2, 2, 1, "upper");
            AddPlate("r10", 3, 2, 1, "upper");
            AddPlate("r01", 2, 3, 1, "upper");
            AddPlate("r11", 3, 3, 1, "upper");
            AddPlate("r20", 4, 2, 1, "upper");
            AddPlate("lower00", 2, 2, 1, "lower");
            AddPlate("otherZ", 2, 2, 6, "upper");
            Assert.IsTrue(StationEditSession.TryApplyCells(host, patch, "seed thin roofs", null, out _, out var code), code);

            StationToolSelection.TrySelect("paint", out _, out _);
            StationToolSelection.ApplySettings(new JObject {
                ["paintMode"] = "single",
                ["paintFinish"] = "wall.enamel#2266cc",
            });

            StationSceneHit RoofHit(string id) {
                var mod = host.Index.GetModule(id);
                return new StationSceneHit {
                    Module = mod,
                    ModuleDistance = 1f,
                    ModuleNormal = new StationPoint(0, 0, 1),
                };
            }

            int before = host.CurrentRevision;
            Assert.IsTrue(StationPaintTool.Begin(host, RoofHit("r00"),
                StationPointerEvent.Synthetic(100, 100, 800, 600, timeMs: 0), 0, out var reason), reason);
            Assert.IsTrue(StationPaintTool.IsRoofGesture);
            Assert.AreEqual(1, StationPaintTool.Preview.RoofIds.Count);

            // Drag onto r11 (deliberate press > 160 ms and > 4 px) previews and paints the 2x2 upper rectangle.
            StationPaintTool.Aim(host, RoofHit("r11"),
                StationPointerEvent.Synthetic(160, 160, 800, 600, timeMs: 220));
            Assert.AreEqual(4, StationPaintTool.Preview.RoofIds.Count, "2x2 upper thin roof rectangle");
            Assert.IsTrue(StationPaintTool.Finish(host, RoofHit("r11"),
                StationPointerEvent.Synthetic(160, 160, 800, 600, timeMs: 260), out code, out reason), code ?? reason);
            Assert.AreEqual(before + 1, host.CurrentRevision, "drag paint commits in one revision");

            Assert.AreEqual("wall.enamel#2266cc", host.Index.GetModule("r00").Config.Text("finish"));
            Assert.AreEqual("wall.enamel#2266cc", host.Index.GetModule("r10").Config.Text("finish"));
            Assert.AreEqual("wall.enamel#2266cc", host.Index.GetModule("r01").Config.Text("finish"));
            Assert.AreEqual("wall.enamel#2266cc", host.Index.GetModule("r11").Config.Text("finish"));
            Assert.AreEqual("", host.Index.GetModule("r20").Config.Text("finish"));
            Assert.AreEqual("", host.Index.GetModule("lower00").Config.Text("finish"));
            Assert.AreEqual("", host.Index.GetModule("otherZ").Config.Text("finish"));

            // Right-drag erases the dragged rectangle in one revision.
            Assert.IsTrue(StationPaintTool.Begin(host, RoofHit("r00"),
                StationPointerEvent.Synthetic(100, 100, 800, 600, button: 2, timeMs: 300), 2, out reason), reason);
            Assert.IsTrue(StationPaintTool.Finish(host, RoofHit("r10"),
                StationPointerEvent.Synthetic(160, 100, 800, 600, button: 2, timeMs: 520), out code, out reason), code ?? reason);
            Assert.AreEqual("", host.Index.GetModule("r00").Config.Text("finish"));
            Assert.AreEqual("", host.Index.GetModule("r10").Config.Text("finish"));
            Assert.AreEqual("wall.enamel#2266cc", host.Index.GetModule("r01").Config.Text("finish"));
            Assert.AreEqual("wall.enamel#2266cc", host.Index.GetModule("r11").Config.Text("finish"));

            // Eyedropper lifts the roof finish without editing.
            int revBeforePick = host.CurrentRevision;
            StationToolSelection.ApplySettings(new JObject { ["paintMode"] = "pick" });
            Assert.IsTrue(StationPaintTool.Begin(host, RoofHit("r01"),
                StationPointerEvent.Synthetic(100, 100, 800, 600, timeMs: 600), 0, out reason), reason);
            Assert.IsFalse(StationPaintTool.HasGesture);
            Assert.AreEqual("wall.enamel#2266cc", (string)StationEditSession.PaintPick?["finish"]);
            Assert.AreEqual(revBeforePick, host.CurrentRevision);

            // Surface mode click floods all connected roof plates at the same z.
            StationToolSelection.ApplySettings(new JObject {
                ["paintMode"] = "surface",
                ["paintFinish"] = "ceil.metal",
            });
            Assert.IsTrue(StationPaintTool.Begin(host, RoofHit("r00"),
                StationPointerEvent.Synthetic(100, 100, 800, 600, timeMs: 700), 0, out reason), reason);
            Assert.IsTrue(StationPaintTool.Finish(host, RoofHit("r00"),
                StationPointerEvent.Synthetic(100, 100, 800, 600, timeMs: 740), out code, out reason), code ?? reason);
            Assert.AreEqual("ceil.metal", host.Index.GetModule("r20").Config.Text("finish"));
            Assert.AreEqual("", host.Index.GetModule("otherZ").Config.Text("finish"));
        }

        [Test]
        public void ThinRoofBatchPlannerMatchesPerTileResolve() {
            var patch = new StationCellPatch();
            patch.Add(StationCellWrite.Set(new StationCellKey(4, 4, 1), false));
            var bench = new StationEditDraft { Id = "bench-roof-block", Type = "bench", X = 5, Y = 4, Z = 0, Width = 1, Depth = 1 };
            patch.AddModule(bench);
            Assert.IsTrue(StationEditSession.TryApplyCells(host, patch, "seed roof obstacle", null, out _, out var code), code);

            var cells = new System.Collections.Generic.List<StationCellKey>();
            for (int x = 3; x <= 6; x++) {
                for (int y = 3; y <= 6; y++) {
                    cells.Add(new StationCellKey(x, y, 1));
                }
            }
            var accepted = new System.Collections.Generic.List<StationPlacementPlan>();
            var refused = new System.Collections.Generic.List<StationPlacementPlan>();
            StationModulePlacement.PlanThinRoofBatch(host.Index, cells, 0, "lower", null, accepted, refused);

            var batchByCell = new System.Collections.Generic.Dictionary<StationCellKey, string>();
            foreach (var p in accepted) batchByCell[new StationCellKey(p.CellX, p.CellY, p.CellZ)] = "";
            foreach (var p in refused) batchByCell[new StationCellKey(p.CellX, p.CellY, p.CellZ)] = p.Reason ?? "";

            foreach (var cell in cells) {
                var single = StationModulePlacement.Resolve(host.Index, Request(cell.X, cell.Y, cell.Z, "lower"));
                Assert.AreEqual(single.Reason ?? "", batchByCell[cell], $"cell {cell}");
            }
            Assert.AreEqual("occupied", batchByCell[new StationCellKey(4, 4, 1)]);
            Assert.AreEqual("occupied", batchByCell[new StationCellKey(5, 4, 1)]);
        }

        [Test]
        public void EquipmentCanBePlacedOnTopOfFlatThinRoofsLikeGround() {
            var patch = new StationCellPatch();
            for (int x = 2; x <= 6; x++) {
                for (int y = 2; y <= 6; y++) {
                    var upper = new StationEditDraft { Id = $"ru-{x}-{y}", Type = "roof", X = x, Y = y, Z = 5, Width = 1, Depth = 1 };
                    upper.Set("plateSnap", "upper");
                    patch.AddModule(upper);
                    var lower = new StationEditDraft { Id = $"rl-{x}-{y}", Type = "roof", X = x + 10, Y = y, Z = 6, Width = 1, Depth = 1 };
                    lower.Set("plateSnap", "lower");
                    patch.AddModule(lower);
                }
            }
            Assert.IsTrue(StationEditSession.TryApplyCells(host, patch, "seed flat roofs", null, out _, out var code), code);

            var upperReq = new StationPlacementRequest {
                ToolType = "ac-unit",
                Rotation = 0,
                Hit = new StationPlacementHit(4, 4, 5, 4, 4, 6, true, new StationPoint(4.5, 4.5, 6), 6, new StationPoint(0, 0, 1)),
            };
            var upperPlan = StationModulePlacement.Resolve(host.Index, upperReq);
            Assert.IsTrue(upperPlan.Ok, upperPlan.Reason);
            Assert.AreEqual(5, upperPlan.Candidate.Z);

            var lowerReq = new StationPlacementRequest {
                ToolType = "ac-unit",
                Rotation = 0,
                Hit = new StationPlacementHit(14, 4, 5, 14, 4, 6, true, new StationPoint(14.5, 4.5, 6.25), 6, new StationPoint(0, 0, 1)),
            };
            var lowerPlan = StationModulePlacement.Resolve(host.Index, lowerReq);
            Assert.IsTrue(lowerPlan.Ok, lowerPlan.Reason);
            Assert.AreEqual(5, lowerPlan.Candidate.Z);
        }
    }
}

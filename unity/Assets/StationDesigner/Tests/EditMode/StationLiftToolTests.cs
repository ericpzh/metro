using System;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Plan 27 §5: the elevator's growth (`build/model/Lifts.ts`). A press in a shaft's own
    /// column grows it one armed interval up or down and keeps its identity; the secondary press
    /// trims one outer interval; another piece standing in the volume it would take refuses the
    /// growth. A press in a column with no shaft falls through to a fresh placement.
    /// </summary>
    public sealed class StationLiftToolTests {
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

        static StationPointerEvent Pointer(float x, float y, double timeMs, int button = 0) =>
            StationPointerEvent.Synthetic(x, y, 800, 600, button: button, timeMs: timeMs);

        void ArmLift(int interval = 5) {
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var code), code);
            StationToolSelection.ApplySettings(new JObject { ["moduleType"] = "lift", ["liftInterval"] = interval });
        }

        void PlaceShaft(int x, int y, int z) {
            ArmLift();
            var plan = StationModulePlacement.Resolve(host.Index, new StationPlacementRequest {
                ToolType = "lift", Rotation = 0, LiftInterval = 5,
                Hit = StationCellFixture.Hit(x, y, z, true).Cell,
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            plan.Candidate.Id = StationModulePlacement.NextId(host.Index, "lift");
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, plan.Candidate, null, "place",
                null, out _, out var code), code);
        }

        StationModuleRecord Shaft() {
            foreach (var module in host.Index.Document.Modules) if (module.Type == "lift") return module;
            return null;
        }

        [Test]
        public void APressInTheShaftsUpperHalfGrowsItOneIntervalUp() {
            PlaceShaft(4, 4, 0);
            var before = Shaft();
            Assert.AreEqual(0, before.From.Value.Z, 0.001);
            Assert.AreEqual(5, before.To.Value.Z, 0.001);
            ArmLift();
            int revision = host.CurrentRevision;
            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 4, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(revision + 1, host.CurrentRevision, "one press, one revision: " + code + "/" + reason);
            var grown = Shaft();
            Assert.AreEqual(before.Id, grown.Id, "the shaft keeps its identity");
            Assert.AreEqual(10, grown.To.Value.Z, 0.001, "it reaches one 5 m interval higher");
            Assert.AreEqual("[5,5]", grown.Config.Text("rises").Replace(" ", ""), "and stacks its rises");
        }

        [Test]
        public void APressInTheShaftsLowerHalfGrowsItOneIntervalDown() {
            PlaceShaft(4, 4, 0);
            ArmLift(3);
            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 0, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            var grown = Shaft();
            Assert.AreEqual(-3, grown.From.Value.Z, 0.001, "the base drops one 3 m interval");
            Assert.AreEqual(5, grown.To.Value.Z, 0.001);
            Assert.AreEqual("[3,5]", grown.Config.Text("rises").Replace(" ", ""));
        }

        [Test]
        public void TheSecondaryPressTrimsOneOuterInterval() {
            PlaceShaft(4, 4, 0);
            ArmLift();
            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 4, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(10, Shaft().To.Value.Z, 0.001);
            // Trim from the top: the pointer is in the upper half.
            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 8, true),
                Pointer(100, 100, 100, 2), 2, out code, out reason), code ?? reason);
            Assert.AreEqual(5, Shaft().To.Value.Z, 0.001, "one interval comes off the top");
            // A single-interval shaft has no outer extension left to remove.
            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 4, true),
                Pointer(100, 100, 200, 2), 2, out _, out reason));
            Assert.AreEqual("lift-single-interval", reason);
        }

        [Test]
        public void APieceInTheNewVolumeRefusesTheGrowth() {
            PlaceShaft(4, 4, 0);
            // A conflicting module standing in the level the shaft would grow into.
            var world = StationCellEditWorld.Build(host.Index);
            var upperFloor = StationCellPlanner.PlanAddCells(world, new[] {
                new StationCellKey(4, 4, 5), new StationCellKey(5, 4, 5),
                new StationCellKey(4, 5, 5), new StationCellKey(5, 5, 5),
            });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, upperFloor, "place", null, out _, out var placeCode), placeCode);
            var benchId = StationModulePlacement.NextId(host.Index, "bench");
            var bench = new StationEditDraft { Id = benchId, Type = "bench", X = 4, Y = 4, Z = 5, Width = 1, Depth = 1 };
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, bench, null, "place",
                null, out _, out var benchCode), benchCode);
            ArmLift();
            int revision = host.CurrentRevision;
            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 4, true),
                Pointer(100, 100, 0), 0, out _, out var reason));
            Assert.AreEqual("occupied", reason);
            CollectionAssert.Contains(StationLiftTool.Plan.ColliderIds, benchId);
            Assert.AreEqual(revision, host.CurrentRevision, "a refused growth writes nothing");
            Assert.AreEqual(5, Shaft().To.Value.Z, 0.001);
        }

        [Test]
        public void AColumnWithNoShaftFallsThroughToAFreshPlacement() {
            ArmLift();
            Assert.IsFalse(StationLiftTool.Begin(host, StationCellFixture.Hit(6, 6, 0, true),
                Pointer(100, 100, 0), 0, out _, out _),
                "not handled: the ordinary placement drops the fresh shaft");
            Assert.IsNull(Shaft());
        }

        [Test]
        public void DirectMeshHitOnUpperHalfAndTopCapPreviewsAndExtendsUp() {
            PlaceShaft(4, 4, 0);
            var shaft = Shaft();
            ArmLift(5);
            // Pointer hits the lift's top cap directly; the cell hit behind the shaft is an
            // unrelated background floor tile outside the shaft's 2x2 column (reproduces the
            // isometric view where rays behind the shaft hit the platform/track behind it).
            var hit = new StationSceneHit {
                Module = shaft,
                ModuleExact = true,
                ModuleDistance = 8f,
                ModulePoint = new StationPoint(4.8, 4.8, 6.0),
                ModuleNormal = new StationPoint(0, 0, 1),
                Cell = StationCellFixture.Hit(8, 8, 0, true).Cell,
                CellDistance = 16f,
                Level = 0,
            };
            Assert.IsTrue(StationLiftTool.Aim(host, hit, Pointer(100, 100, 0)),
                "hovering the lift mesh must resolve an extension preview instead of a fresh lift");
            Assert.IsNotNull(StationLiftTool.Plan?.Candidate);
            Assert.IsTrue(StationLiftTool.Plan.Ok, "open space above shaft must preview valid: " + StationLiftTool.Plan.Reason);
            Assert.AreEqual(shaft.Id, StationLiftTool.Plan.Candidate.Id);
            Assert.AreEqual(0, StationLiftTool.Plan.Candidate.From.Value.Z, 0.001);
            Assert.AreEqual(10, StationLiftTool.Plan.Candidate.To.Value.Z, 0.001);
            Assert.AreEqual(0, StationLiftTool.Plan.ColliderIds.Count, "extension must not collide with itself");

            int revision = host.CurrentRevision;
            Assert.IsTrue(StationLiftTool.Begin(host, hit, Pointer(100, 100, 16), 0, out var code, out var reason),
                code ?? reason);
            Assert.AreEqual(revision + 1, host.CurrentRevision, "click on upper shaft commits extension");
            Assert.AreEqual(10, Shaft().To.Value.Z, 0.001);
            Assert.AreEqual("[5,5]", Shaft().Config.Text("rises").Replace(" ", ""));
        }

        [Test]
        public void DirectMeshHitMidpointSplitsUpperAndLowerExtensions() {
            PlaceShaft(4, 4, 0);
            var shaft = Shaft();
            ArmLift(4);
            // Physical shaft spans document z = [1, 6], midpoint z = 3.5.
            // Exact midpoint belongs to the upper half (extends up to 0..9).
            var midHit = new StationSceneHit {
                Module = shaft,
                ModuleExact = true,
                ModuleDistance = 8f,
                ModulePoint = new StationPoint(4.5, 4.0, 3.5),
                ModuleNormal = new StationPoint(0, -1, 0),
                Level = 0,
            };
            Assert.IsTrue(StationLiftTool.Aim(host, midHit, Pointer(100, 100, 0)));
            Assert.AreEqual(0, StationLiftTool.Plan.Candidate.From.Value.Z, 0.001);
            Assert.AreEqual(9, StationLiftTool.Plan.Candidate.To.Value.Z, 0.001);

            // Below midpoint (z = 2.0) extends down to -4..5.
            var lowerHit = new StationSceneHit {
                Module = shaft,
                ModuleExact = true,
                ModuleDistance = 8f,
                ModulePoint = new StationPoint(4.5, 4.0, 2.0),
                ModuleNormal = new StationPoint(0, -1, 0),
                Level = 0,
            };
            Assert.IsTrue(StationLiftTool.Aim(host, lowerHit, Pointer(100, 100, 16)));
            Assert.AreEqual(-4, StationLiftTool.Plan.Candidate.From.Value.Z, 0.001);
            Assert.AreEqual(5, StationLiftTool.Plan.Candidate.To.Value.Z, 0.001);
            Assert.IsTrue(StationLiftTool.Begin(host, lowerHit, Pointer(100, 100, 32), 0, out var code, out var reason),
                code ?? reason);
            Assert.AreEqual(-4, Shaft().From.Value.Z, 0.001);
            Assert.AreEqual("[4,5]", Shaft().Config.Text("rises").Replace(" ", ""));
        }

        [Test]
        public void UpwardExtensionPassesThroughUpperFloorAndCeilingSlabs() {
            PlaceShaft(4, 4, 0);
            // Pour a concourse floor slab at z = 5 (oldHi) and a ceiling slab at z = 10 (newHi).
            var world = StationCellEditWorld.Build(host.Index);
            var slabs = StationCellPlanner.PlanAddCells(world, new[] {
                new StationCellKey(4, 4, 5), new StationCellKey(5, 4, 5),
                new StationCellKey(4, 5, 5), new StationCellKey(5, 5, 5),
                new StationCellKey(4, 4, 10), new StationCellKey(5, 4, 10),
                new StationCellKey(4, 5, 10), new StationCellKey(5, 5, 10),
            });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, slabs, "place", null, out _, out var placeCode), placeCode);

            ArmLift(5);
            var shaft = Shaft();
            var topHit = new StationSceneHit {
                Module = shaft,
                ModuleExact = true,
                ModuleDistance = 7f,
                ModulePoint = new StationPoint(4.5, 4.5, 5.5),
                ModuleNormal = new StationPoint(0, -1, 0),
                Level = 0,
            };
            Assert.IsTrue(StationLiftTool.Aim(host, topHit, Pointer(100, 100, 0)));
            Assert.IsTrue(StationLiftTool.Plan.Ok,
                "floor slabs at oldHi (z = 5) and newHi (z = 10) must not block upward shaft stacking");
            Assert.IsTrue(StationLiftTool.Begin(host, topHit, Pointer(100, 100, 16), 0, out var code, out var reason),
                code ?? reason);
            Assert.AreEqual(10, Shaft().To.Value.Z, 0.001);
            Assert.AreEqual("[5,5]", Shaft().Config.Text("rises").Replace(" ", ""));
            // The intermediate floor slab at z = 5 is automatically displaced inside the 2x2 shaft,
            // while the base floor (z = 0) and upper ceiling slab (z = 10) stay solid.
            for (int x = 4; x <= 5; x++) {
                for (int y = 4; y <= 5; y++) {
                    Assert.IsTrue(host.Index.GetCell(x, y, 0)?.IsSolid == true, $"base floor ({x},{y},0) stays solid");
                    Assert.IsNull(host.Index.GetCell(x, y, 5), $"intermediate floor ({x},{y},5) must be displaced");
                    Assert.IsTrue(host.Index.GetCell(x, y, 10)?.IsSolid == true, $"upper ceiling ({x},{y},10) stays solid");
                }
            }
        }

        [Test]
        public void OutdoorPavingUnderLiftDoesNotBlockStacking() {
            // Lay sidewalk paving across the lift's 2x2 footprint at z = 0 before placing and extending.
            var sidewalk = new StationEditDraft { Id = "sidewalk-1", Type = "sidewalk", X = 4, Y = 4, Z = 0, Width = 1, Depth = 1 };
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, sidewalk, null, "place",
                null, out _, out var swCode), swCode);
            PlaceShaft(4, 4, 0);
            ArmLift(5);
            var shaft = Shaft();
            var topHit = new StationSceneHit {
                Module = shaft,
                ModuleExact = true,
                ModuleDistance = 7f,
                ModulePoint = new StationPoint(4.5, 4.5, 5.8),
                ModuleNormal = new StationPoint(0, 0, 1),
                Level = 0,
            };
            Assert.IsTrue(StationLiftTool.Aim(host, topHit, Pointer(100, 100, 0)));
            Assert.IsTrue(StationLiftTool.Plan.Ok, "outdoor sidewalk paving under lift must not block extension");
        }

        [Test]
        public void WorkPlaneHitOnFloorlessStoreyExtendsShaft() {
            PlaceShaft(4, 4, 0);
            ArmLift(5);
            var planeHit = new StationSceneHit {
                WorkPlane = new StationPlacementHit(4, 4, 5, 4, 4, 5, false,
                    new StationPoint(4.5, 4.5, 6.0), 6.0, new StationPoint(0, 0, 1)),
                WorkPlaneDistance = 12f,
                Level = 5,
            };
            Assert.IsTrue(StationLiftTool.Aim(host, planeHit, Pointer(100, 100, 0)));
            Assert.IsTrue(StationLiftTool.Plan.Ok);
            Assert.AreEqual(10, StationLiftTool.Plan.Candidate.To.Value.Z, 0.001);
            Assert.IsTrue(StationLiftTool.Begin(host, planeHit, Pointer(100, 100, 16), 0, out var code, out var reason),
                code ?? reason);
            Assert.AreEqual(10, Shaft().To.Value.Z, 0.001);
        }

        [Test]
        public void RouterHoverAndClickOnRenderedLiftMeshStacksRepeatedly() {
            var camObj = new GameObject("lift stack camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = true;
                cam.orthographicSize = 10f;
                cam.nearClipPlane = 0.5f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                // Re-open so the newly registered renderers build the live meshes.
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                PlaceShaft(4, 4, 0);
                ArmLift(5);
                var shaft = Shaft();
                Assert.IsNotNull(shaft);

                JObject AimPayload(Vector3 docPoint, int button, int buttons) {
                    var worldPt = StationCoordinates.Point(docPoint);
                    cam.transform.position = worldPt + new Vector3(12f, 12f, -12f);
                    cam.transform.LookAt(worldPt);
                    var screen = cam.WorldToScreenPoint(worldPt);
                    float w = Mathf.Max(1f, Screen.width);
                    float h = Mathf.Max(1f, Screen.height);
                    return new JObject {
                        ["x"] = screen.x,
                        ["y"] = h - screen.y,
                        ["w"] = w,
                        ["h"] = h,
                        ["pointerId"] = 1,
                        ["button"] = button,
                        ["buttons"] = buttons,
                        ["toolGeneration"] = StationToolSelection.Generation,
                        ["documentRevision"] = host.CurrentRevision,
                    };
                }

                // 1. Hovering the upper half of the rendered 0..5 shaft (doc z = 5.2) previews 0..10 in blue.
                var moveReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move",
                    AimPayload(new Vector3(5.0f, 5.0f, 5.2f), 0, 0),
                    moveReply, out var moveCode, out var moveReason), moveCode ?? moveReason);
                Assert.AreEqual("module", (string)moveReply["hit"]?["targetKind"], "ray must hit the rendered lift mesh");
                Assert.AreEqual(shaft.Id, (string)moveReply["hit"]?["moduleId"]);
                Assert.IsNotNull(StationEditSession.Plan?.Candidate, "hover must publish the extension plan");
                Assert.IsTrue(StationEditSession.Plan.Ok,
                    "hovering the existing lift shaft must show a valid blue extension, not a red duplicate: " + StationEditSession.Plan.Reason);
                Assert.AreEqual(shaft.Id, StationEditSession.Plan.Candidate.Id);
                Assert.AreEqual(10, StationEditSession.Plan.Candidate.To.Value.Z, 0.001);

                // 2. Clicking stacks it from 0..5 to 0..10.
                var downReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down",
                    AimPayload(new Vector3(5.0f, 5.0f, 5.2f), 0, 1),
                    downReply, out var downCode, out var downReason), downCode ?? downReason);
                Assert.AreEqual(10, Shaft().To.Value.Z, 0.001, "first click must extend shaft up to 10 m");
                Assert.AreEqual("[5,5]", Shaft().Config.Text("rises").Replace(" ", ""));

                // 3. Clicking the newly extended upper half (doc z = 9.5) stacks it again to 0..15.
                var downReply2 = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down",
                    AimPayload(new Vector3(5.0f, 5.0f, 9.5f), 0, 1),
                    downReply2, out var downCode2, out var downReason2), downCode2 ?? downReason2);
                Assert.AreEqual(15, Shaft().To.Value.Z, 0.001, "second click must stack shaft up to 15 m");
                Assert.AreEqual("[5,5,5]", Shaft().Config.Text("rises").Replace(" ", ""));
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void LiftExtensionCommitsThroughBoundedLocalEditPathWithZeroFullRebuilds() {
            PlaceShaft(4, 4, 0);
            ArmLift(5);
            int localBefore = StationEditSession.LocalEdits;
            int fullBefore = StationEditSession.FullEdits;

            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 4, true),
                Pointer(100, 100, 0), 0, out var code, out var reason), code ?? reason);
            Assert.AreEqual(10, Shaft().To.Value.Z, 0.001);
            Assert.AreEqual(localBefore + 1, StationEditSession.LocalEdits,
                "lift extension must use the retained local edit path");
            Assert.AreEqual(fullBefore, StationEditSession.FullEdits,
                "lift extension must not trigger a full-station JSON reload/rebuild");

            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            Assert.AreEqual(5, Shaft().To.Value.Z, 0.001);
            Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "undo of local lift extension stays local");

            Assert.IsTrue(StationEditSession.TryRedo(host, out _, out code), code);
            Assert.AreEqual(10, Shaft().To.Value.Z, 0.001);
            Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "redo of local lift extension stays local");
        }

        [Test]
        public void BottomExtensionPicksUpCursorOnLowerEmptyWorkPlaneAndLowerFloor() {
            PlaceShaft(4, 4, 0);
            ArmLift(5);

            // Empty work plane one storey below the 0..5 shaft (nothing visible on activeLevel = -5).
            var lowerPlaneHit = new StationSceneHit {
                WorkPlane = new StationPlacementHit(4, 4, -5, 4, 4, -5, false,
                    new StationPoint(4.5, 4.5, -4.0), -4.0, new StationPoint(0, 0, 1)),
                WorkPlaneDistance = 14f,
                Level = -5,
            };
            Assert.IsTrue(StationLiftTool.Aim(host, lowerPlaneHit, Pointer(100, 100, 0)),
                "hovering empty work plane at z = -5 under a 0..5 shaft must pick up downward extension");
            Assert.IsNotNull(StationLiftTool.Plan?.Candidate);
            Assert.IsTrue(StationLiftTool.Plan.Ok, StationLiftTool.Plan.Reason);
            Assert.AreEqual(-5, StationLiftTool.Plan.Candidate.From.Value.Z, 0.001);
            Assert.AreEqual(5, StationLiftTool.Plan.Candidate.To.Value.Z, 0.001);
            Assert.AreEqual(0, StationLiftTool.Plan.ColliderIds.Count);

            // A level two storeys down (z = -10 with 5 m interval) does not overlap 0..5 and must not hijack.
            var farBelowHit = new StationSceneHit {
                WorkPlane = new StationPlacementHit(4, 4, -10, 4, 4, -10, false,
                    new StationPoint(4.5, 4.5, -9.0), -9.0, new StationPoint(0, 0, 1)),
                WorkPlaneDistance = 18f,
                Level = -10,
            };
            Assert.IsFalse(StationLiftTool.Aim(host, farBelowHit, Pointer(100, 100, 16)),
                "non-overlapping lower level must remain free for a separate lift");

            // Clicking the lower work plane extends the shaft down to -5..5.
            Assert.IsTrue(StationLiftTool.Begin(host, lowerPlaneHit, Pointer(100, 100, 32), 0, out var code, out var reason),
                code ?? reason);
            Assert.AreEqual(-5, Shaft().From.Value.Z, 0.001);
            Assert.AreEqual(5, Shaft().To.Value.Z, 0.001);
            Assert.AreEqual("[5,5]", Shaft().Config.Text("rises").Replace(" ", ""));
        }

        [Test]
        public void RouterPicksUpBottomExtensionWhenUpperShaftIsHiddenByStoreySlice() {
            var camObj = new GameObject("lift bottom slice camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = true;
                cam.orthographicSize = 10f;
                cam.nearClipPlane = 0.5f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                PlaceShaft(4, 4, 0);
                var shaft = Shaft();
                var rig = StationViewFeature.Attach(host);
                StationEditFeature.Attach(host);
                // Switch down to activeLevel = -5 with other storeys hidden ("levels" = false)
                // and ground hidden so literally nothing is visible in the view except the grid.
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "level", ["value"] = -5 },
                }.ToString(Newtonsoft.Json.Formatting.None), out var lvlCode), lvlCode);
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "showLevels", ["value"] = false },
                }.ToString(Newtonsoft.Json.Formatting.None), out var lvlsCode), lvlsCode);
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "ground", ["value"] = true },
                }.ToString(Newtonsoft.Json.Formatting.None), out var gndCode), gndCode);
                rig.Tick(0f);
                host.SetActiveLevel(-5);

                ArmLift(5);
                var targetWorld = StationCoordinates.Point(new Vector3(4.5f, 4.5f, -4.0f));
                cam.transform.position = targetWorld + new Vector3(0f, 15f, 0f);
                cam.transform.LookAt(targetWorld, Vector3.forward);
                var screen = cam.WorldToScreenPoint(targetWorld);
                float w = Mathf.Max(1f, Screen.width);
                float h = Mathf.Max(1f, Screen.height);
                JObject MakePayload(int buttons) => new JObject {
                    ["x"] = screen.x,
                    ["y"] = h - screen.y,
                    ["w"] = w,
                    ["h"] = h,
                    ["pointerId"] = 1,
                    ["button"] = 0,
                    ["buttons"] = buttons,
                    ["toolGeneration"] = StationToolSelection.Generation,
                    ["documentRevision"] = host.CurrentRevision,
                };

                var moveReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", MakePayload(0),
                    moveReply, out var moveCode, out var moveReason), moveCode ?? moveReason);
                Assert.AreEqual("plane", (string)moveReply["hit"]?["targetKind"],
                    "with upper storey hidden and no lower floor, ray must land on the empty work plane");
                Assert.IsNotNull(StationEditSession.Plan?.Candidate);
                Assert.IsTrue(StationEditSession.Plan.Ok,
                    "empty lower work plane under hidden shaft must preview blue downward extension: " + StationEditSession.Plan.Reason);
                Assert.AreEqual(shaft.Id, StationEditSession.Plan.Candidate.Id);
                Assert.AreEqual(-5, StationEditSession.Plan.Candidate.From.Value.Z, 0.001);
                Assert.AreEqual(5, StationEditSession.Plan.Candidate.To.Value.Z, 0.001);

                int localBefore = StationEditSession.LocalEdits;
                var downReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down", MakePayload(1),
                    downReply, out var downCode, out var downReason), downCode ?? downReason);
                Assert.AreEqual(-5, Shaft().From.Value.Z, 0.001, "clicking empty lower plane must extend shaft down to -5");
                Assert.AreEqual(5, Shaft().To.Value.Z, 0.001);
                Assert.AreEqual(localBefore + 1, StationEditSession.LocalEdits);
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void UndersideCameraAimingAtHollowBottomOfRenderedLiftPreviewsAndExtendsDown() {
            var camObj = new GameObject("lift underside hollow camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = false;
                cam.fieldOfView = 45f;
                cam.nearClipPlane = 0.2f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                var verticalRenderer = new VerticalModuleRenderer();
                host.Coordinator.RegisterRenderer(verticalRenderer);
                // Virtual-ground station (`cells: []` with implicit street ground at z = 0) and a
                // 1-storey lift at (4, 4, 0..5), flanked by concrete core walls at z = 1..3 and a
                // background wall behind the shaft so any ray passing through the hollow bottom
                // ring hits real background cells if not caught by the shaft prism.
                var save = new JObject {
                    ["format"] = "metro-save", ["formatVersion"] = 1, ["gameVersion"] = "0.2.0",
                    ["savedAt"] = "2026-01-01T00:00:00.000Z",
                    ["name"] = "Underside lift fixture", ["nameEn"] = "", ["city"] = "guangzhou", ["seed"] = 1234567,
                    ["levelBase"] = 0, ["storeyHeight"] = 5,
                    ["static"] = new JObject {
                        ["cells"] = new JArray {
                            new JObject { ["x"] = 3, ["y"] = 4, ["z"] = 1, ["fill"] = "solid" },
                            new JObject { ["x"] = 3, ["y"] = 4, ["z"] = 2, ["fill"] = "solid" },
                            new JObject { ["x"] = 3, ["y"] = 4, ["z"] = 3, ["fill"] = "solid" },
                            new JObject { ["x"] = 6, ["y"] = 4, ["z"] = 1, ["fill"] = "solid" },
                            new JObject { ["x"] = 6, ["y"] = 4, ["z"] = 2, ["fill"] = "solid" },
                            new JObject { ["x"] = 6, ["y"] = 4, ["z"] = 3, ["fill"] = "solid" },
                            new JObject { ["x"] = 4, ["y"] = 7, ["z"] = 1, ["fill"] = "solid" },
                            new JObject { ["x"] = 5, ["y"] = 7, ["z"] = 1, ["fill"] = "solid" },
                            new JObject { ["x"] = 4, ["y"] = 7, ["z"] = 2, ["fill"] = "solid" },
                            new JObject { ["x"] = 5, ["y"] = 7, ["z"] = 2, ["fill"] = "solid" },
                        },
                        ["modules"] = new JArray {
                            new JObject {
                                ["id"] = "lift-1", ["type"] = "lift",
                                ["x"] = 4, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                                ["from"] = new JObject { ["x"] = 4, ["y"] = 4, ["z"] = 0 },
                                ["to"] = new JObject { ["x"] = 4, ["y"] = 4, ["z"] = 5 },
                                ["cfg"] = new JObject { ["rises"] = new JArray(5), ["style"] = "glass" },
                            },
                        },
                        ["lines"] = new JArray(),
                    },
                };
                Assert.IsTrue(host.OpenDocument(save.ToString(Newtonsoft.Json.Formatting.None), "file").Accepted);

                var shaft = Shaft();
                Assert.IsNotNull(shaft);
                var rig = StationViewFeature.Attach(host);
                StationEditFeature.Attach(host);
                // Hide virtual ground so looking up from underneath exposes the lift's hollow bottom ring.
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "ground", ["value"] = true },
                }.ToString(Newtonsoft.Json.Formatting.None), out var gndCode), gndCode);
                rig.Tick(0f);

                // Move the cabin up to the top stop so the bottom ring's center opening is completely empty.
                Assert.IsTrue(verticalRenderer.Apply(ModuleMotionState.Lift(shaft.Id, 1f, 0f)),
                    "cabin must move to top stop to expose the hollow bottom ring");

                ArmLift(5);
                // Position camera below and in front of the shaft looking up at ~30 deg right into
                // the center of the lift's hollow bottom opening (doc (5.0, 5.0, 1.0)).
                var bottomCenterDoc = new Vector3(5.0f, 5.0f, 1.0f);
                var bottomCenterWorld = StationCoordinates.Point(bottomCenterDoc);
                cam.transform.position = StationCoordinates.Point(new Vector3(5.0f, -5.0f, -4.5f));
                cam.transform.LookAt(bottomCenterWorld, Vector3.up);
                var screen = cam.WorldToScreenPoint(bottomCenterWorld);
                float w = Mathf.Max(1f, Screen.width);
                float h = Mathf.Max(1f, Screen.height);
                JObject MakePayload(int buttons) => new JObject {
                    ["x"] = screen.x,
                    ["y"] = h - screen.y,
                    ["w"] = w,
                    ["h"] = h,
                    ["pointerId"] = 1,
                    ["button"] = 0,
                    ["buttons"] = buttons,
                    ["toolGeneration"] = StationToolSelection.Generation,
                    ["documentRevision"] = host.CurrentRevision,
                };

                var moveReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", MakePayload(0),
                    moveReply, out var moveCode, out var moveReason), moveCode ?? moveReason);
                Assert.IsTrue(StationLiftTool.HasExtension,
                    "aiming at the hollow bottom of a lift from underneath must target the shaft extension, not fall through to a fresh lift");
                Assert.IsNotNull(StationEditSession.Plan?.Candidate);
                Assert.IsTrue(StationEditSession.Plan.Ok,
                    "downward extension into open space below must preview valid blue: " + StationEditSession.Plan.Reason);
                Assert.AreEqual(shaft.Id, StationEditSession.Plan.Candidate.Id);
                Assert.AreEqual(-5, StationEditSession.Plan.Candidate.From.Value.Z, 0.001,
                    "aiming at the bottom cap from underneath must extend DOWNWARD, never upward from an interior top-cap hit");
                Assert.AreEqual(5, StationEditSession.Plan.Candidate.To.Value.Z, 0.001);

                // Verify the rendered preview ghost mesh actually protrudes down to doc z = -4.01 in the shaft's column.
                var preview = StationEditHost.Ensure().Preview;
                Assert.IsNotNull(preview);
                bool foundGhostBounds = false;
                Bounds ghostWorld = default;
                foreach (var renderer in preview.GetComponentsInChildren<MeshRenderer>(false)) {
                    if (renderer == null || !renderer.enabled) continue;
                    if (!renderer.gameObject.name.Contains("lift")) continue;
                    if (!foundGhostBounds) { ghostWorld = renderer.bounds; foundGhostBounds = true; }
                    else ghostWorld.Encapsulate(renderer.bounds);
                }
                Assert.IsTrue(foundGhostBounds, "preview must draw a rendered 3D lift ghost mesh");
                var ghostMinDoc = StationCoordinates.WorldToDocument(ghostWorld.min);
                var ghostMaxDoc = StationCoordinates.WorldToDocument(ghostWorld.max);
                Assert.AreEqual(-4.01f, ghostMinDoc.z, 0.15f, "downward extension ghost must protrude down to lo - interval + 1");
                Assert.AreEqual(6.0f, ghostMaxDoc.z, 0.15f, "ghost top must align with existing top cap");
                Assert.AreEqual(4.0f, ghostMinDoc.x, 0.15f, "ghost must stay in the existing shaft's X column");
                Assert.AreEqual(6.0f, ghostMaxDoc.x, 0.15f, "ghost must stay in the existing shaft's X column");
                Assert.AreEqual(4.0f, ghostMinDoc.y, 0.15f, "ghost must stay in the existing shaft's Y column");
                Assert.AreEqual(6.0f, ghostMaxDoc.y, 0.15f, "ghost must stay in the existing shaft's Y column");

                int localBefore = StationEditSession.LocalEdits;
                int fullBefore = StationEditSession.FullEdits;
                var downReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down", MakePayload(1),
                    downReply, out var downCode, out var downReason), downCode ?? downReason);
                Assert.AreEqual(-5, Shaft().From.Value.Z, 0.001, "click on bottom must commit downward extension");
                Assert.AreEqual(5, Shaft().To.Value.Z, 0.001);
                Assert.AreEqual("[5,5]", Shaft().Config.Text("rises").Replace(" ", ""));
                Assert.AreEqual(localBefore + 1, StationEditSession.LocalEdits);
                Assert.AreEqual(fullBefore, StationEditSession.FullEdits);

                // Now the lift hangs down to z = -5 with no floor slab under it: aiming at the new
                // bottom cap (doc (5.0, 5.0, -4.0)) from underneath extends it again to -10..5.
                var hangingBottomWorld = StationCoordinates.Point(new Vector3(5.0f, 5.0f, -4.0f));
                cam.transform.position = StationCoordinates.Point(new Vector3(5.0f, -5.0f, -9.5f));
                cam.transform.LookAt(hangingBottomWorld, Vector3.up);
                screen = cam.WorldToScreenPoint(hangingBottomWorld);
                var moveReply2 = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", MakePayload(0),
                    moveReply2, out moveCode, out moveReason), moveCode ?? moveReason);
                Assert.IsTrue(StationLiftTool.HasExtension, "aiming at hanging lower bottom cap must preview next downward extension");
                Assert.IsTrue(StationEditSession.Plan.Ok, StationEditSession.Plan.Reason);
                Assert.AreEqual(-10, StationEditSession.Plan.Candidate.From.Value.Z, 0.001);
                Assert.AreEqual(5, StationEditSession.Plan.Candidate.To.Value.Z, 0.001);
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void UndersideCameraAimingAtOpaqueFloorUndersideUnderLiftExtendsDown() {
            var camObj = new GameObject("lift underside opaque slab camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = false;
                cam.fieldOfView = 45f;
                cam.nearClipPlane = 0.2f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                PlaceShaft(4, 4, 0);
                var shaft = Shaft();
                var rig = StationViewFeature.Attach(host);
                StationEditFeature.Attach(host);
                rig.Tick(0f);

                ArmLift(5);
                // Active storey is 0 so the poured z = 0 floor slab is opaque; aiming up at the
                // slab underside directly beneath the shaft (doc (4.5, 4.5, 0.0)) extends down.
                var slabUndersideWorld = StationCoordinates.Point(new Vector3(4.5f, 4.5f, 0.0f));
                cam.transform.position = StationCoordinates.Point(new Vector3(4.5f, -1.5f, -5.0f));
                cam.transform.LookAt(slabUndersideWorld, Vector3.up);
                var screen = cam.WorldToScreenPoint(slabUndersideWorld);
                float w = Mathf.Max(1f, Screen.width);
                float h = Mathf.Max(1f, Screen.height);
                var payload = new JObject {
                    ["x"] = screen.x,
                    ["y"] = h - screen.y,
                    ["w"] = w,
                    ["h"] = h,
                    ["pointerId"] = 1,
                    ["button"] = 0,
                    ["buttons"] = 0,
                    ["toolGeneration"] = StationToolSelection.Generation,
                    ["documentRevision"] = host.CurrentRevision,
                };

                var moveReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", payload,
                    moveReply, out var moveCode, out var moveReason), moveCode ?? moveReason);
                Assert.IsTrue(StationLiftTool.HasExtension,
                    "aiming at the underside of the opaque floor slab directly beneath a shaft must preview downward extension");
                Assert.IsNotNull(StationEditSession.Plan?.Candidate);
                Assert.IsTrue(StationEditSession.Plan.Ok, StationEditSession.Plan.Reason);
                Assert.AreEqual(shaft.Id, StationEditSession.Plan.Candidate.Id);
                Assert.AreEqual(-5, StationEditSession.Plan.Candidate.From.Value.Z, 0.001);
                Assert.AreEqual(5, StationEditSession.Plan.Candidate.To.Value.Z, 0.001);
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void UndersideCameraLookingUpThroughGhostedFloorSlabAtBottomOfLiftExtendsDown() {
            var camObj = new GameObject("lift underside ghosted slab camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = false;
                cam.fieldOfView = 45f;
                cam.nearClipPlane = 0.2f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                PlaceShaft(4, 4, 0);
                var shaft = Shaft();
                var rig = StationViewFeature.Attach(host);
                StationEditFeature.Attach(host);
                // Step down to empty lower storey (-5) while keeping upper storey visible (ghosted):
                // the solid z = 0 floor slab is drawn translucent, so the lift bottom at z = 1 is visible through it.
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "level", ["value"] = -5 },
                }.ToString(Newtonsoft.Json.Formatting.None), out var lvlCode), lvlCode);
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "showLevels", ["value"] = true },
                }.ToString(Newtonsoft.Json.Formatting.None), out var lvlsCode), lvlsCode);
                rig.Tick(0f);
                host.SetActiveLevel(-5);

                ArmLift(5);
                // Oblique ~26 deg upward camera: the ray aimed straight at the lift's bottom center
                // (5.0, 5.0, 1.0) crosses the z = 0 slab underside at y ≈ 3.0 (outside [4, 6)!).
                var bottomCenterWorld = StationCoordinates.Point(new Vector3(5.0f, 5.0f, 1.0f));
                cam.transform.position = StationCoordinates.Point(new Vector3(5.0f, -7.0f, -5.0f));
                cam.transform.LookAt(bottomCenterWorld, Vector3.up);
                var screen = cam.WorldToScreenPoint(bottomCenterWorld);
                float w = Mathf.Max(1f, Screen.width);
                float h = Mathf.Max(1f, Screen.height);
                JObject MakePayload(int buttons) => new JObject {
                    ["x"] = screen.x,
                    ["y"] = h - screen.y,
                    ["w"] = w,
                    ["h"] = h,
                    ["pointerId"] = 1,
                    ["button"] = 0,
                    ["buttons"] = buttons,
                    ["toolGeneration"] = StationToolSelection.Generation,
                    ["documentRevision"] = host.CurrentRevision,
                };

                var moveReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", MakePayload(0),
                    moveReply, out var moveCode, out var moveReason), moveCode ?? moveReason);
                Assert.IsTrue(StationLiftTool.HasExtension,
                    "aiming at the bottom of a visible lift through its ghosted z = lo slab must resolve downward extension");
                Assert.IsNotNull(StationEditSession.Plan?.Candidate);
                Assert.IsTrue(StationEditSession.Plan.Ok, StationEditSession.Plan.Reason);
                Assert.AreEqual(shaft.Id, StationEditSession.Plan.Candidate.Id);
                Assert.AreEqual(-5, StationEditSession.Plan.Candidate.From.Value.Z, 0.001);
                Assert.AreEqual(5, StationEditSession.Plan.Candidate.To.Value.Z, 0.001);

                var downReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down", MakePayload(1),
                    downReply, out var downCode, out var downReason), downCode ?? downReason);
                Assert.AreEqual(-5, Shaft().From.Value.Z, 0.001);
                Assert.AreEqual(5, Shaft().To.Value.Z, 0.001);
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void UndersideCameraAimingAtEmptyLowerWorkPlaneWithUpperSlabBehindExtendsDown() {
            var camObj = new GameObject("lift underside lower plane camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = false;
                cam.fieldOfView = 45f;
                cam.nearClipPlane = 0.2f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                PlaceShaft(4, 4, 0);
                var shaft = Shaft();
                var rig = StationViewFeature.Attach(host);
                StationEditFeature.Attach(host);
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "level", ["value"] = -5 },
                }.ToString(Newtonsoft.Json.Formatting.None), out var lvlCode), lvlCode);
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "showLevels", ["value"] = true },
                }.ToString(Newtonsoft.Json.Formatting.None), out var lvlsCode), lvlsCode);
                rig.Tick(0f);
                host.SetActiveLevel(-5);

                ArmLift(5);
                // Aim at the empty activeLevel = -5 work plane directly beneath the shaft (doc z = -4.0);
                // the upward ray misses the 0..5 shaft prism and hits the distant z = 0 slab behind it.
                var lowerPlaneWorld = StationCoordinates.Point(new Vector3(5.0f, 5.0f, -4.0f));
                cam.transform.position = StationCoordinates.Point(new Vector3(5.0f, -3.0f, -9.0f));
                cam.transform.LookAt(lowerPlaneWorld, Vector3.up);
                var screen = cam.WorldToScreenPoint(lowerPlaneWorld);
                float w = Mathf.Max(1f, Screen.width);
                float h = Mathf.Max(1f, Screen.height);
                var payload = new JObject {
                    ["x"] = screen.x,
                    ["y"] = h - screen.y,
                    ["w"] = w,
                    ["h"] = h,
                    ["pointerId"] = 1,
                    ["button"] = 0,
                    ["buttons"] = 0,
                    ["toolGeneration"] = StationToolSelection.Generation,
                    ["documentRevision"] = host.CurrentRevision,
                };

                var moveReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", payload,
                    moveReply, out var moveCode, out var moveReason), moveCode ?? moveReason);
                Assert.IsTrue(StationLiftTool.HasExtension,
                    "aiming at the unoccluded active lower work-plane cell under a shaft must pick up downward extension even when a distant upper slab sits behind it");
                Assert.IsNotNull(StationEditSession.Plan?.Candidate);
                Assert.IsTrue(StationEditSession.Plan.Ok, StationEditSession.Plan.Reason);
                Assert.AreEqual(shaft.Id, StationEditSession.Plan.Candidate.Id);
                Assert.AreEqual(-5, StationEditSession.Plan.Candidate.From.Value.Z, 0.001);
                Assert.AreEqual(5, StationEditSession.Plan.Candidate.To.Value.Z, 0.001);
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void UndersideCameraBlockedByOpaqueWallInFrontOfLiftDoesNotPickThroughWall() {
            var camObj = new GameObject("lift occluded underside camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = false;
                cam.fieldOfView = 45f;
                cam.nearClipPlane = 0.2f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                PlaceShaft(4, 4, 0);
                // Pour an opaque wall block in the foreground between the underside camera and the lift.
                var cellWorld = StationCellEditWorld.Build(host.Index);
                var wall = StationCellPlanner.PlanAddCells(cellWorld, new[] {
                    new StationCellKey(4, 0, -2), new StationCellKey(5, 0, -2),
                    new StationCellKey(4, 0, -1), new StationCellKey(5, 0, -1),
                });
                Assert.IsTrue(StationEditSession.TryApplyCells(host, wall, "place", null, out _, out var wallCode), wallCode);

                var rig = StationViewFeature.Attach(host);
                StationEditFeature.Attach(host);
                Assert.IsTrue(rig.Execute(new JObject {
                    ["type"] = "view.set",
                    ["payload"] = new JObject { ["key"] = "ground", ["value"] = true },
                }.ToString(Newtonsoft.Json.Formatting.None), out var gndCode), gndCode);
                rig.Tick(0f);

                ArmLift(5);
                var bottomCenterWorld = StationCoordinates.Point(new Vector3(5.0f, 5.0f, 1.0f));
                cam.transform.position = StationCoordinates.Point(new Vector3(5.0f, -5.0f, -4.5f));
                cam.transform.LookAt(bottomCenterWorld, Vector3.up);
                var screen = cam.WorldToScreenPoint(bottomCenterWorld);
                float w = Mathf.Max(1f, Screen.width);
                float h = Mathf.Max(1f, Screen.height);
                var payload = new JObject {
                    ["x"] = screen.x,
                    ["y"] = h - screen.y,
                    ["w"] = w,
                    ["h"] = h,
                    ["pointerId"] = 1,
                    ["button"] = 0,
                    ["buttons"] = 0,
                    ["toolGeneration"] = StationToolSelection.Generation,
                    ["documentRevision"] = host.CurrentRevision,
                };

                var moveReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", payload,
                    moveReply, out var moveCode, out var moveReason), moveCode ?? moveReason);
                Assert.IsFalse(StationLiftTool.HasExtension,
                    "a lift hidden behind a nearer solid foreground wall must not be picked through the wall");
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void DownwardExtensionDisplacesOldBaseFloorAndInteriorWallsAtomicallyWithLocalUndoRedo() {
            PlaceShaft(4, 4, 0);
            // Pour a lower floor slab at z = -5 plus solid/wall blocks strictly inside (-5, 0).
            var setupPatch = new StationCellPatch();
            for (int x = 3; x <= 6; x++) {
                for (int y = 3; y <= 6; y++) {
                    setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(x, y, -5), isVoid: false));
                }
            }
            setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(4, 4, -2), isVoid: false, "wall"));
            setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(5, 5, -3), isVoid: false));
            setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(3, 4, -2), isVoid: false));
            Assert.IsTrue(StationEditSession.TryApplyCells(host, setupPatch, "place", null, out _, out var setupCode), setupCode);
            Assert.IsTrue(host.Index.GetCell(4, 4, 0)?.IsSolid == true, "precondition: base floor at z = 0 is solid");
            Assert.IsTrue(host.Index.GetCell(4, 4, -2)?.IsSolid == true, "precondition: interior wall at z = -2 is solid");

            ArmLift(5);
            int localBefore = StationEditSession.LocalEdits;
            int fullBefore = StationEditSession.FullEdits;
            var lowerHit = new StationSceneHit {
                Module = Shaft(),
                ModuleExact = true,
                ModuleDistance = 8f,
                ModulePoint = new StationPoint(4.5, 4.0, 1.5),
                ModuleNormal = new StationPoint(0, -1, 0),
                Level = 0,
            };
            Assert.IsTrue(StationLiftTool.Aim(host, lowerHit, Pointer(100, 100, 0)));
            Assert.IsTrue(StationLiftTool.Plan.Ok, "interior blocks/walls must not refuse downward lift growth: " + StationLiftTool.Plan.Reason);
            Assert.IsTrue(StationLiftTool.Begin(host, lowerHit, Pointer(100, 100, 16), 0, out var code, out var reason),
                code ?? reason);

            Assert.AreEqual(-5, Shaft().From.Value.Z, 0.001);
            Assert.AreEqual(5, Shaft().To.Value.Z, 0.001);
            Assert.AreEqual(localBefore + 1, StationEditSession.LocalEdits, "extension + carve commits in one bounded local edit");
            Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "extension + carve triggers zero full rebuilds");

            for (int x = 4; x <= 5; x++) {
                for (int y = 4; y <= 5; y++) {
                    Assert.IsNull(host.Index.GetCell(x, y, 0), $"old base floor ({x},{y},0) must be displaced");
                    Assert.IsTrue(host.Index.GetCell(x, y, -5)?.IsSolid == true, $"new base floor ({x},{y},-5) stays solid");
                    Assert.IsTrue(StationFootprints.IsGroundHole(host.Index, x, y),
                        $"virtual street ground at ({x},{y},0) must stay open inside (-5, 5) shaft");
                }
            }
            Assert.IsNull(host.Index.GetCell(4, 4, -2), "interior wall block at z = -2 must be displaced");
            Assert.IsNull(host.Index.GetCell(5, 5, -3), "interior block at z = -3 must be displaced");
            Assert.IsTrue(host.Index.GetCell(3, 4, 0)?.IsSolid == true, "adjacent floor outside shaft at z = 0 stays solid");
            Assert.IsTrue(host.Index.GetCell(3, 4, -2)?.IsSolid == true, "adjacent block outside shaft at z = -2 stays solid");

            // BlockTool reservations keep the opened interior (lo, hi) blocked from hand refilling,
            // while allowing blocks at lo (-5) and hi (5).
            var reservations = new StationCellReservations(host.Index);
            var openingsAtZero = reservations.OpeningsAt(0);
            Assert.IsTrue(openingsAtZero.Contains(new StationCellKey(4, 4, 0)));
            Assert.IsTrue(openingsAtZero.Contains(new StationCellKey(5, 5, 0)));
            Assert.IsFalse(reservations.OpeningsAt(-5).Contains(new StationCellKey(4, 4, -5)));
            Assert.IsFalse(reservations.OpeningsAt(5).Contains(new StationCellKey(4, 4, 5)));

            // One atomic Undo restores both the lift reach AND every displaced block locally.
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            Assert.AreEqual(0, Shaft().From.Value.Z, 0.001);
            Assert.AreEqual(5, Shaft().To.Value.Z, 0.001);
            Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "undo stays local");
            for (int x = 4; x <= 5; x++) {
                for (int y = 4; y <= 5; y++) {
                    Assert.IsTrue(host.Index.GetCell(x, y, 0)?.IsSolid == true, $"undo restores floor ({x},{y},0)");
                    Assert.IsFalse(StationFootprints.IsGroundHole(host.Index, x, y), "undo closes virtual ground hole");
                }
            }
            Assert.IsTrue(host.Index.GetCell(4, 4, -2)?.IsSolid == true, "undo restores displaced interior wall");
            Assert.IsTrue(host.Index.GetCell(5, 5, -3)?.IsSolid == true, "undo restores displaced interior block");

            // One atomic Redo re-extends the shaft and re-displaces every interior block locally.
            Assert.IsTrue(StationEditSession.TryRedo(host, out _, out code), code);
            Assert.AreEqual(-5, Shaft().From.Value.Z, 0.001);
            Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "redo stays local");
            Assert.IsNull(host.Index.GetCell(4, 4, 0), "redo re-displaces floor at z = 0");
            Assert.IsNull(host.Index.GetCell(4, 4, -2), "redo re-displaces interior wall at z = -2");
        }

        [Test]
        public void FreshLiftPlacementThroughRouterDisplacesInteriorBlocksAndWalls() {
            var camObj = new GameObject("fresh lift carve camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = true;
                cam.orthographicSize = 10f;
                cam.nearClipPlane = 0.5f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                // Pour solid/wall blocks inside z = 1..4 over (4..5, 4..5), a ceiling at z = 5,
                // and an adjacent wall at (3, 4, 2). Keep (4, 4, 1..4) clear on the corner we aim at
                // so the orthographic ray lands cleanly on the base floor cell (4, 4, 0).
                var setupPatch = new StationCellPatch();
                for (int x = 4; x <= 5; x++) {
                    for (int y = 4; y <= 5; y++) {
                        setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(x, y, 5), isVoid: false));
                    }
                }
                setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(5, 5, 2), isVoid: false, "wall"));
                setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(5, 4, 3), isVoid: false));
                setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(4, 5, 1), isVoid: false));
                setupPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(3, 4, 2), isVoid: false));
                Assert.IsTrue(StationEditSession.TryApplyCells(host, setupPatch, "place", null, out _, out var setupCode), setupCode);

                ArmLift(5);
                var floorTop = StationCoordinates.Point(new Vector3(4.5f, 4.5f, 1.0f));
                cam.transform.position = StationCoordinates.Point(new Vector3(4.5f, 3.0f, 3.5f));
                cam.transform.LookAt(floorTop, Vector3.up);
                var screen = cam.WorldToScreenPoint(floorTop);
                float w = Mathf.Max(1f, Screen.width);
                float h = Mathf.Max(1f, Screen.height);
                var downPayload = new JObject {
                    ["x"] = screen.x,
                    ["y"] = h - screen.y,
                    ["w"] = w,
                    ["h"] = h,
                    ["pointerId"] = 1,
                    ["button"] = 0,
                    ["buttons"] = 1,
                    ["toolGeneration"] = StationToolSelection.Generation,
                    ["documentRevision"] = host.CurrentRevision,
                };
                var downReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down", downPayload,
                    downReply, out var code, out var reason), code ?? reason);
                var upPayload = (JObject)downPayload.DeepClone();
                upPayload["buttons"] = 0;
                upPayload["documentRevision"] = host.CurrentRevision;
                var upReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.up", upPayload,
                    upReply, out code, out reason), code ?? reason);
                Assert.IsNotNull(Shaft(), "fresh lift must be placed: " + upReply);
                Assert.IsNull(host.Index.GetCell(5, 5, 2), "interior wall block at (5,5,2) must be displaced on fresh placement");
                Assert.IsNull(host.Index.GetCell(5, 4, 3), "interior block at (5,4,3) must be displaced on fresh placement");
                Assert.IsNull(host.Index.GetCell(4, 5, 1), "interior block at (4,5,1) must be displaced on fresh placement");
                Assert.IsTrue(host.Index.GetCell(4, 4, 0)?.IsSolid == true, "base floor at z = 0 stays solid");
                Assert.IsTrue(host.Index.GetCell(5, 5, 5)?.IsSolid == true, "ceiling slab at z = 5 stays solid");
                Assert.IsTrue(host.Index.GetCell(3, 4, 2)?.IsSolid == true, "adjacent block outside shaft stays solid");

                // Single Undo removes the fresh lift AND restores every displaced block.
                Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
                Assert.IsNull(Shaft());
                Assert.IsTrue(host.Index.GetCell(5, 5, 2)?.IsSolid == true, "undo restores interior wall");
                Assert.IsTrue(host.Index.GetCell(5, 4, 3)?.IsSolid == true, "undo restores interior block");
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void LargeLiftExtensionDisplacesFullThreeByThreeFootprintAndOpensGroundHoles() {
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var selCode), selCode);
            StationToolSelection.ApplySettings(new JObject {
                ["moduleType"] = "lift",
                ["liftInterval"] = 5,
                ["liftSize"] = "large",
            });
            var plan = StationModulePlacement.Resolve(host.Index, new StationPlacementRequest {
                ToolType = "lift", Rotation = 0, LiftInterval = 5, LiftSizeLarge = true,
                Hit = StationCellFixture.Hit(4, 4, 0, true).Cell,
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            plan.Candidate.Id = StationModulePlacement.NextId(host.Index, "lift");
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, plan.Candidate, null, "place",
                null, out _, out var placeCode), placeCode);

            // Lower slab at z = -5 covering the 3x3 footprint (4..6, 4..6).
            var lowerPatch = new StationCellPatch();
            for (int x = 4; x <= 6; x++) {
                for (int y = 4; y <= 6; y++) lowerPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(x, y, -5), isVoid: false));
            }
            Assert.IsTrue(StationEditSession.TryApplyCells(host, lowerPatch, "place", null, out _, out var lowerCode), lowerCode);

            var lowerHit = new StationSceneHit {
                Module = Shaft(),
                ModuleExact = true,
                ModuleDistance = 8f,
                ModulePoint = new StationPoint(5.5, 4.0, 1.5),
                ModuleNormal = new StationPoint(0, -1, 0),
                Level = 0,
            };
            Assert.IsTrue(StationLiftTool.Begin(host, lowerHit, Pointer(100, 100, 16), 0, out var code, out var reason),
                code ?? reason);
            for (int x = 4; x <= 6; x++) {
                for (int y = 4; y <= 6; y++) {
                    Assert.IsNull(host.Index.GetCell(x, y, 0), $"3x3 old base floor ({x},{y},0) must be displaced");
                    Assert.IsTrue(host.Index.GetCell(x, y, -5)?.IsSolid == true, $"3x3 new base floor ({x},{y},-5) stays solid");
                    Assert.IsTrue(StationFootprints.IsGroundHole(host.Index, x, y), $"3x3 ground hole open at ({x},{y})");
                }
            }
            Assert.IsFalse(StationFootprints.IsGroundHole(host.Index, 7, 4), "outside 3x3 footprint is not a ground hole");
        }

        [Test]
        public void DeleteToolHoverHighlightsOnlyPointedOuterExtensionAndClickTrimsLocallyWithDoorCleanup() {
            var camObj = new GameObject("delete lift extension camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = true;
                cam.orthographicSize = 14f;
                cam.nearClipPlane = 0.5f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                // Place a 0..5 lift at (4,4,0), extend down by 3 (-3..5) and up by 4 (-3..9, rises [3,5,4]),
                // and author per-floor door overrides at -3 ("back") and 5 ("both").
                PlaceShaft(4, 4, 0);
                ArmLift(3);
                Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 0, true),
                    Pointer(100, 100, 0), 0, out var c1, out var r1), c1 ?? r1);
                ArmLift(4);
                Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 4, true),
                    Pointer(100, 100, 16), 0, out var c2, out var r2), c2 ?? r2);
                var shaftId = Shaft().Id;
                var beforeDoor = host.Coordinator.CommittedRead;
                var withDoors = StationLocalEdit.TryApplyModuleInPlace(beforeDoor, shaftId, rec => {
                    if (!(rec["cfg"] is JObject cfg)) {
                        cfg = new JObject();
                        rec["cfg"] = cfg;
                    }
                    cfg["doors"] = new JObject { ["-3"] = "back", ["5"] = "both" };
                    return null;
                }, host.CurrentSourceId, out var doorCode);
                Assert.IsNotNull(withDoors, doorCode);
                Assert.IsTrue(StationEditSession.TryApplyLocalRead(host, withDoors, beforeDoor, "set doors", null,
                    out _, out doorCode), doorCode);
                Assert.AreEqual(-3, Shaft().From.Value.Z, 0.001);
                Assert.AreEqual(9, Shaft().To.Value.Z, 0.001);
                Assert.AreEqual("[3,5,4]", Shaft().Config.Text("rises").Replace(" ", ""));
                Assert.IsNotNull(JObject.Parse(Shaft().RawJson)["cfg"]?["doors"] as JObject, "precondition doors raw=" + Shaft().RawJson);
                Assert.IsTrue(StationFootprints.IsGroundHole(host.Index, 4, 4), "precondition: -3..9 opens z = 0 ground hole");

                Assert.IsTrue(StationToolSelection.TrySelect("delete", out _, out var delCode), delCode);
                var editHost = StationEditHost.Ensure();

                JObject AimSide(float docZ, int button, int buttons, double timeMs) {
                    var targetWorld = StationCoordinates.Point(new Vector3(5.0f, 4.0f, docZ));
                    cam.transform.position = StationCoordinates.Point(new Vector3(5.0f, -10.0f, docZ));
                    cam.transform.LookAt(targetWorld, Vector3.up);
                    var screen = cam.WorldToScreenPoint(targetWorld);
                    float w = Mathf.Max(1f, Screen.width);
                    float h = Mathf.Max(1f, Screen.height);
                    return new JObject {
                        ["x"] = screen.x,
                        ["y"] = h - screen.y,
                        ["w"] = w,
                        ["h"] = h,
                        ["pointerId"] = 1,
                        ["button"] = button,
                        ["buttons"] = buttons,
                        ["timeMs"] = timeMs,
                        ["toolGeneration"] = StationToolSelection.Generation,
                        ["documentRevision"] = host.CurrentRevision,
                    };
                }

                Bounds ReadOutlineBounds() {
                    var p = editHost.Preview;
                    Assert.IsNotNull(p);
                    int outlineCount = 0;
                    int surfaceCount = 0;
                    Bounds outline = default;
                    for (int i = 0; i < p.transform.childCount; i++) {
                        var child = p.transform.GetChild(i);
                        if (!child.gameObject.activeSelf) continue;
                        if (child.name == "surface highlight " + shaftId) {
                            surfaceCount++;
                            var mr = child.GetComponent<MeshRenderer>();
                            Assert.IsNotNull(mr);
                            Assert.AreEqual("edit remove fill", mr.sharedMaterial.name);
                        } else if (child.name == "selection box") {
                            var mr = child.GetComponent<MeshRenderer>();
                            Assert.IsNotNull(mr);
                            Assert.AreEqual("edit cell blocker", mr.sharedMaterial.name, "no floor cursor ring on lift delete");
                            outline = new Bounds(child.position, child.localScale);
                            outlineCount++;
                        }
                    }
                    Assert.AreEqual(1, surfaceCount, "exactly one red segment surface highlight");
                    Assert.AreEqual(1, outlineCount, "exactly one red wireframe outline box");
                    return outline;
                }

                // 1. Hovering the TOP outer extension [5..9] (rendered doc Z = [5.99..9.99], aim at 8.0).
                var hoverTopReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", AimSide(8.0f, -1, 0, 100),
                    hoverTopReply, out var code, out var reason), code ?? reason);
                Assert.AreEqual(StationLiftTrimEnd.Top, StationCellTool.Preview.LiftTrimEnd);
                Assert.IsNotNull(StationCellTool.Preview.LiftTrimDraft);
                Assert.AreEqual(5, StationCellTool.Preview.LiftTrimDraft.From.Value.Z, 0.001);
                Assert.AreEqual(9, StationCellTool.Preview.LiftTrimDraft.To.Value.Z, 0.001);
                Assert.AreEqual("top", (string)hoverTopReply["cells"]?["liftExtension"]);
                var topOutline = ReadOutlineBounds();
                // Segment height is 4 m + 2 * 0.06 m pad = ~4.12 m, centered at y = 7.99 m (NOT full 12 m shaft!).
                Assert.AreEqual(4.12f, topOutline.size.y, 0.25f, "top trim outline must cover only the 4 m upper extension");
                Assert.AreEqual(7.99f, topOutline.center.y, 0.25f, "top trim outline must be centered on the upper extension");

                // 2. Clicking the top outer extension trims only [5..9] locally and drops cfg.doors["5"].
                int localBefore = StationEditSession.LocalEdits;
                int fullBefore = StationEditSession.FullEdits;
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down", AimSide(8.0f, 0, 1, 200),
                    new JObject(), out code, out reason), code ?? reason);
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.up", AimSide(8.0f, 0, 0, 220),
                    new JObject(), out code, out reason), code ?? reason);
                var afterTop = Shaft();
                Assert.IsNotNull(afterTop, "trimming top extension must keep the lift module");
                Assert.AreEqual(shaftId, afterTop.Id);
                Assert.AreEqual(-3, afterTop.From.Value.Z, 0.001);
                Assert.AreEqual(5, afterTop.To.Value.Z, 0.001);
                Assert.AreEqual("[3,5]", afterTop.Config.Text("rises").Replace(" ", ""));
                Assert.AreEqual(localBefore + 1, StationEditSession.LocalEdits, "trim commits locally");
                Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "trim triggers zero full rebuilds");
                var afterTopDoors = JObject.Parse(afterTop.RawJson)["cfg"]?["doors"] as JObject;
                Assert.IsNotNull(afterTopDoors, "afterTop raw=" + afterTop.RawJson);
                Assert.IsNull(afterTopDoors["5"], "removed top landing door override must be discarded");
                Assert.AreEqual("back", (string)afterTopDoors["-3"], "remaining bottom door override must be kept");

                // 3. Single Undo restores -3..9 and cfg.doors["5"] locally.
                Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
                Assert.AreEqual(9, Shaft().To.Value.Z, 0.001);
                Assert.AreEqual("[3,5,4]", Shaft().Config.Text("rises").Replace(" ", ""));
                Assert.AreEqual("both", (string)JObject.Parse(Shaft().RawJson)["cfg"]?["doors"]?["5"]);
                Assert.AreEqual(fullBefore, StationEditSession.FullEdits);

                // 4. Hovering & clicking the BOTTOM outer extension [-3..0] (rendered doc Z = [-2.01..0.99], aim at -0.5).
                var hoverBotReply = new JObject();
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", AimSide(-0.5f, -1, 0, 300),
                    hoverBotReply, out code, out reason), code ?? reason);
                Assert.AreEqual(StationLiftTrimEnd.Bottom, StationCellTool.Preview.LiftTrimEnd);
                Assert.AreEqual(-3, StationCellTool.Preview.LiftTrimDraft.From.Value.Z, 0.001);
                Assert.AreEqual(0, StationCellTool.Preview.LiftTrimDraft.To.Value.Z, 0.001);
                Assert.AreEqual("bottom", (string)hoverBotReply["cells"]?["liftExtension"]);
                var botOutline = ReadOutlineBounds();
                Assert.AreEqual(3.12f, botOutline.size.y, 0.25f, "bottom trim outline must cover only the 3 m lower extension");
                Assert.AreEqual(-0.51f, botOutline.center.y, 0.25f, "bottom trim outline must be centered on the lower extension");

                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down", AimSide(-0.5f, 0, 1, 400),
                    new JObject(), out code, out reason), code ?? reason);
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.up", AimSide(-0.5f, 0, 0, 420),
                    new JObject(), out code, out reason), code ?? reason);
                var afterBot = Shaft();
                Assert.IsNotNull(afterBot, "trimming bottom extension must keep the lift module");
                Assert.AreEqual(0, afterBot.From.Value.Z, 0.001);
                Assert.AreEqual(9, afterBot.To.Value.Z, 0.001);
                Assert.AreEqual("[5,4]", afterBot.Config.Text("rises").Replace(" ", ""));
                var afterBotDoors = JObject.Parse(afterBot.RawJson)["cfg"]?["doors"] as JObject;
                Assert.IsNotNull(afterBotDoors);
                Assert.IsNull(afterBotDoors["-3"], "removed bottom landing door override must be discarded");
                Assert.AreEqual("both", (string)afterBotDoors["5"], "remaining top door override must be kept");
                Assert.IsFalse(StationFootprints.IsGroundHole(host.Index, 4, 4),
                    "trimming bottom extension back to z = 0 heals virtual ground hole");
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void DeleteToolOnBaseOrInteriorLiftIntervalHighlightsAndDeletesWholeShaft() {
            var camObj = new GameObject("delete lift whole camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = true;
                cam.orthographicSize = 18f;
                cam.nearClipPlane = 0.5f;
                cam.farClipPlane = 200f;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.stationCamera = cam;
                host.Coordinator.RegisterRenderer(new StationCellRenderer());
                host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
                Assert.IsTrue(host.OpenDocument(StationCellFixture.Save, "file").Accepted);

                // Build a 4-interval lift spanning -3..15 (rises [3,5,4,6], base [0..5], interior [5..9]).
                PlaceShaft(4, 4, 0);
                ArmLift(3);
                Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 0, true),
                    Pointer(100, 100, 0), 0, out _, out _));
                ArmLift(4);
                Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 4, true),
                    Pointer(100, 100, 16), 0, out _, out _));
                ArmLift(6);
                Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 8, true),
                    Pointer(100, 100, 32), 0, out _, out _));
                Assert.AreEqual("[3,5,4,6]", Shaft().Config.Text("rises").Replace(" ", ""));

                // Unit checks for ExtensionAtPoint across all 4 segments + caps.
                var rec = Shaft();
                Assert.AreEqual(StationLiftTrimEnd.Bottom, StationLiftRules.ExtensionAtPoint(rec, -2.01), "bottom cap");
                Assert.AreEqual(StationLiftTrimEnd.Bottom, StationLiftRules.ExtensionAtPoint(rec, -0.5), "bottom extension");
                Assert.AreEqual(StationLiftTrimEnd.None, StationLiftRules.ExtensionAtPoint(rec, 3.0), "base interval");
                Assert.AreEqual(StationLiftTrimEnd.None, StationLiftRules.ExtensionAtPoint(rec, 7.5), "interior interval");
                Assert.AreEqual(StationLiftTrimEnd.Top, StationLiftRules.ExtensionAtPoint(rec, 12.5), "top extension");
                Assert.AreEqual(StationLiftTrimEnd.Top, StationLiftRules.ExtensionAtPoint(rec, 15.99), "top cap");

                Assert.IsTrue(StationToolSelection.TrySelect("delete", out _, out var delCode), delCode);

                JObject AimSide(float docZ, int button, int buttons, double timeMs) {
                    var targetWorld = StationCoordinates.Point(new Vector3(5.0f, 4.0f, docZ));
                    cam.transform.position = StationCoordinates.Point(new Vector3(5.0f, -12.0f, docZ));
                    cam.transform.LookAt(targetWorld, Vector3.up);
                    var screen = cam.WorldToScreenPoint(targetWorld);
                    float w = Mathf.Max(1f, Screen.width);
                    float h = Mathf.Max(1f, Screen.height);
                    return new JObject {
                        ["x"] = screen.x,
                        ["y"] = h - screen.y,
                        ["w"] = w,
                        ["h"] = h,
                        ["pointerId"] = 1,
                        ["button"] = button,
                        ["buttons"] = buttons,
                        ["timeMs"] = timeMs,
                        ["toolGeneration"] = StationToolSelection.Generation,
                        ["documentRevision"] = host.CurrentRevision,
                    };
                }

                // Hovering and clicking the BASE interval (docZ = 3.0) highlights and removes the WHOLE shaft.
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", AimSide(3.0f, -1, 0, 100),
                    new JObject(), out var code, out var reason), code ?? reason);
                Assert.AreEqual(StationLiftTrimEnd.None, StationCellTool.Preview.LiftTrimEnd);
                Assert.IsNull(StationCellTool.Preview.LiftTrimDraft);
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down", AimSide(3.0f, 0, 1, 200),
                    new JObject(), out code, out reason), code ?? reason);
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.up", AimSide(3.0f, 0, 0, 220),
                    new JObject(), out code, out reason), code ?? reason);
                Assert.IsNull(Shaft(), "deleting base interval must delete the whole shaft");

                // Undo and verify clicking the INTERIOR interval [5..9] (docZ = 7.5) also deletes the whole shaft.
                Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
                Assert.IsNotNull(Shaft());
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.move", AimSide(7.5f, -1, 0, 300),
                    new JObject(), out code, out reason), code ?? reason);
                Assert.AreEqual(StationLiftTrimEnd.None, StationCellTool.Preview.LiftTrimEnd);
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.down", AimSide(7.5f, 0, 1, 400),
                    new JObject(), out code, out reason), code ?? reason);
                Assert.IsTrue(StationPointerRouter.Handle(host, "pointer.up", AimSide(7.5f, 0, 0, 420),
                    new JObject(), out code, out reason), code ?? reason);
                Assert.IsNull(Shaft(), "deleting an interior interval must delete the whole shaft");
            } finally {
                UnityEngine.Object.DestroyImmediate(camObj);
            }
        }

        [Test]
        public void MeasureLiftHoverOnTianheNearE1Exit() {
            string path = System.IO.Path.Combine(Application.dataPath, "StationDesigner", "Demos", "tianhe.metro.json");
            Assert.IsTrue(System.IO.File.Exists(path), "Missing Tianhe demo: " + path);
            string json = System.IO.File.ReadAllText(path);
            var opened = host.OpenDocument(json, "tianhe");
            Assert.IsTrue(opened.Accepted, opened.Rejection?.Reason ?? "open failed");
            var index = host.Index;
            var previewGo = new GameObject("lift-hover-perf-preview");
            try {
                var preview = previewGo.AddComponent<StationPlacementPreview>();
                preview.Bind(index);
                // Warm up one call so static shaders/textures aren't counted as steady-state hover cost.
                var warmReq = new StationPlacementRequest {
                    ToolType = "lift", Rotation = 0, LiftInterval = 5, LiftSizeLarge = false, LiftStyle = "glass",
                    Hit = StationCellFixture.Hit(-58, 52, 0, true).Cell,
                };
                var warmPlan = StationModulePlacement.Resolve(index, warmReq);
                preview.Show(warmPlan);

                double resolveTotal = 0, resolveMax = 0;
                double showTotal = 0, showMax = 0;
                double aimTotal = 0, aimMax = 0;
                int steps = 20;
                var sw = new System.Diagnostics.Stopwatch();
                for (int i = 0; i < steps; i++) {
                    int x = -56 + i;
                    int y = 52;
                    var hit = StationCellFixture.Hit(x, y, 0, true);
                    sw.Restart();
                    _ = StationLiftRules.LiftInColumnForExtension(index, x, y, 0, 5, out _);
                    sw.Stop();
                    double am = sw.Elapsed.TotalMilliseconds;
                    aimTotal += am;
                    if (am > aimMax) aimMax = am;

                    var req = new StationPlacementRequest {
                        ToolType = "lift", Rotation = 0, LiftInterval = 5, LiftSizeLarge = false, LiftStyle = "glass",
                        Hit = hit.Cell,
                    };
                    sw.Restart();
                    var plan = StationModulePlacement.Resolve(index, req);
                    sw.Stop();
                    double rm = sw.Elapsed.TotalMilliseconds;
                    resolveTotal += rm;
                    if (rm > resolveMax) resolveMax = rm;

                    sw.Restart();
                    preview.Show(plan);
                    sw.Stop();
                    double sm = sw.Elapsed.TotalMilliseconds;
                    showTotal += sm;
                    if (sm > showMax) showMax = sm;
                }
                double totalAvg = (aimTotal + resolveTotal + showTotal) / steps;
                Debug.Log(string.Format(System.Globalization.CultureInfo.InvariantCulture,
                    "[LIFT-HOVER-PERF] Tianhe E1 ({0} steps): LiftInCol avg={1:F3}ms max={2:F3}ms | Resolve avg={3:F3}ms max={4:F3}ms | Preview.Show avg={5:F3}ms max={6:F3}ms | Total avg={7:F3}ms",
                    steps, aimTotal / steps, aimMax, resolveTotal / steps, resolveMax, showTotal / steps, showMax, totalAvg));
                Assert.Less(resolveTotal / steps, 25.0,
                    "Lift placement resolution on Tianhe Park (77k modules) must not regress to full-document scans");
                Assert.Less(totalAvg, 40.0,
                    "Lift hover (aim + resolve + preview) on Tianhe Park near E1 must stay responsive");
            } finally {
                UnityEngine.Object.DestroyImmediate(previewGo);
            }
        }

        [Test]
        public void LiftEnvelopeMatchesPhysicalShaftSoClearingEscalatorsAndStairsFitAboveItsRoof() {
            // 4 m lift on B1 (z = -5 -> -1): physical shaft spans [-4, 0], top cap flush with z = 0.
            var cells = new System.Collections.Generic.List<string>();
            for (int x = -3; x <= 12; x++) {
                for (int y = -1; y <= 3; y++) {
                    cells.Add($"{{\"x\":{x},\"y\":{y},\"z\":-5,\"fill\":\"solid\"}}");
                }
            }
            string json = "{\"format\":\"metro-save\",\"version\":1,\"static\":{\"name\":\"lift-ramp-clearance\",\"seed\":1,\"cells\":[" + string.Join(",", cells) +
                "],\"modules\":[{\"id\":\"lift-4\",\"type\":\"lift\",\"x\":0,\"y\":0,\"z\":-5,\"rot\":0," +
                "\"from\":{\"x\":0,\"y\":0,\"z\":-5},\"to\":{\"x\":0,\"y\":0,\"z\":-1},\"cfg\":{\"rises\":[4]}}],\"lines\":[]}}";
            var opened = host.OpenDocument(json, "lift-ramp-clearance");
            Assert.IsTrue(opened.Accepted, opened.Rejection?.Reason ?? "open failed");
            var index = host.Index;
            var lift4 = index.GetModule("lift-4");
            Assert.IsTrue(StationFootprints.TryClearance(lift4, out var liftBox, out _));
            Assert.AreEqual(-4.0, liftBox.Z0, 1e-6, "lift shaft starts at lower landing surface lo + 1");
            Assert.AreEqual(0.0, liftBox.Z1, 1e-6, "lift shaft ends at top cap hi + 1");

            // 5 m escalator (B1 -> 1F) whose upper landing sits over the lift's right column (x = 1):
            // its underside clears z = 0 (z0 ~ +0.072), so placement is allowed.
            var escClear = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "escalator",
                Rotation = 3,
                Hit = StationCellFixture.Hit(10, 0, -5, true).Cell,
            });
            Assert.IsTrue(escClear.Ok, "escalator clearing lift roof should be allowed: " + escClear.Reason);

            // Shifted 1 cell further over the lift (upper landing at x = 0): sloped body dips below z = 0.
            var escClip = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "escalator",
                Rotation = 3,
                Hit = StationCellFixture.Hit(9, 0, -5, true).Cell,
            });
            Assert.IsFalse(escClip.Ok, "escalator dipping into lift shaft must still be blocked");
            Assert.AreEqual("occupied", escClip.Reason);

            // 5 m straight stair: upper landing at x = 1 clears; shifted to x = 0 clips into the roof.
            var stairClear = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "stair-straight",
                Rotation = 3,
                Hit = StationCellFixture.Hit(9, 0, -5, true).Cell,
            });
            Assert.IsTrue(stairClear.Ok, "stair clearing lift roof should be allowed: " + stairClear.Reason);

            var stairClip = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "stair-straight",
                Rotation = 3,
                Hit = StationCellFixture.Hit(8, 0, -5, true).Cell,
            });
            Assert.IsFalse(stairClip.Ok, "stair dipping into lift shaft must still be blocked");
            Assert.AreEqual("occupied", stairClip.Reason);

            // Commit the clearing escalator and verify extending the 4 m lift upward through it is blocked.
            escClear.Candidate.Id = StationModulePlacement.NextId(index, "escalator");
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, escClear.Candidate, null, "place",
                null, out _, out var placeCode), placeCode);
            ArmLift(5);
            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(0, 0, -2, true),
                Pointer(100, 100, 0), 0, out _, out var growReason));
            Assert.AreEqual("occupied", growReason, "extending a lift upward through an escalator above its roof must be blocked");
        }
    }
}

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
            // A block poured at the level the shaft would grow into.
            var world = StationCellEditWorld.Build(host.Index);
            var block = StationCellPlanner.PlanAddCells(world, new[] { new StationCellKey(4, 4, 6) });
            Assert.IsTrue(StationEditSession.TryApplyCells(host, block, "place", null, out _, out var placeCode), placeCode);
            ArmLift();
            int revision = host.CurrentRevision;
            Assert.IsTrue(StationLiftTool.Begin(host, StationCellFixture.Hit(4, 4, 4, true),
                Pointer(100, 100, 0), 0, out _, out var reason));
            Assert.AreEqual("occupied", reason);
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
    }
}

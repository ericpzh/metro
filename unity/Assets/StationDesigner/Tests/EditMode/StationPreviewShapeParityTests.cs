using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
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
    /// Regression suite verifying that every Unity placement, drag, move, extension, and rail
    /// preview builds the exact shape of its committed object — never falling back to a plain
    /// 12-triangle clearance box or wrong-dimension static prefab.
    ///
    /// Also pins pillar picking/extension and slim-pillar 9-spot rotation parity:
    /// 1. Thick &amp; slim pillars (fresh hover, extension, line drag, bridge piers) draw real
    ///    cylindrical / collared pillar meshes matching `StationStructureModuleRenderer` bounds.
    /// 2. Hovering the upper metre of an existing 4 m pillar resolves its extension via direct
    ///    module hit instead of missing `PillarAt` and falling back to a floating pillar.
    /// 3. Moving or rotating a slim pillar preserves all 9 in-cell positions (`% 9`).
    /// 4. Roofs (`flat`, `plateSnap` lower/upper, `truss`, `tapered-truss`, `shell`, `canopy`),
    ///    hangers (`roof` &amp; `post`), glass walls &amp; curtain walls, booths (Move tool),
    ///    vertical circulation (`stair`, `stair-block`, `escalator`, `walkway`, `lift`),
    ///    openings (`psd-end` full/cover, `door`, `gate`), and tracks/bridges (`ShowRail`)
    ///    all render their real procedural/prefab shapes and clean up owned meshes on clear.
    /// </summary>
    public sealed class StationPreviewShapeParityTests {
        GameObject hostObject;
        GameObject cameraObject;
        StationGameHost host;
        StationViewRig rig;
        Camera camera;
        RuntimeCatalogue catalogue;

        [SetUp]
        public void SetUp() {
            ResetStatics();
            catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "RuntimeCatalogue missing at " + RuntimeCatalogue.AssetPath);

            hostObject = new GameObject(StationGameHost.ObjectName);
            cameraObject = new GameObject("preview-shape-parity-camera");
            camera = cameraObject.AddComponent<Camera>();
            camera.orthographic = true;
            camera.orthographicSize = 14f;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 200f;

            host = hostObject.AddComponent<StationGameHost>();
            host.catalogue = catalogue;
            host.trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
            host.stationCamera = camera;
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake", BindingFlags.Instance | BindingFlags.NonPublic);
            awake.Invoke(host, null);
            host.Coordinator.RegisterRenderer(new StationCellRenderer());
            host.Coordinator.RegisterRenderer(new OutdoorModuleRenderer());
            host.Coordinator.RegisterRenderer(new StationEquipmentModuleRenderer());
            host.Coordinator.RegisterRenderer(new StationDisplayModuleRenderer());
            host.Coordinator.RegisterRenderer(new StationStructureModuleRenderer());
            host.Coordinator.RegisterRenderer(new StationStreetModuleRenderer());
            host.Coordinator.RegisterRenderer(new StationSurfaceModuleRenderer());
            host.Coordinator.RegisterRenderer(new OpeningModuleRenderer());
            host.Coordinator.RegisterRenderer(new VerticalModuleRenderer());
            host.Coordinator.RegisterRenderer(new StationRoadRenderer());
        }

        [TearDown]
        public void TearDown() {
            StationSectionDrag.Reset();
            StationEditHost.ResetForTests();
            if (cameraObject != null) UnityEngine.Object.DestroyImmediate(cameraObject);
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            cameraObject = null;
            hostObject = null;
            host = null;
            rig = null;
            camera = null;
            ResetStatics();
        }

        static void ResetStatics() {
            StationScenePicker.Reset();
            StationEditSession.Reset();
            StationToolSelection.Reset();
            StationCellTool.Reset();
            StationRoofTool.Reset();
            StationSurfaceTool.Reset();
            StationRoadTool.Reset();
            StationPillarTool.Reset();
            StationRailTool.Reset();
            StationTunnelTool.Reset();
            StationZoneTool.Reset();
            StationPaintTool.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
            StationEditHost.ResetForTests();
        }

        void Exec(string type, JObject payload) {
            Assert.IsTrue(rig.Execute(new JObject { ["type"] = type, ["payload"] = payload }
                .ToString(Newtonsoft.Json.Formatting.None), out var code), type + ": " + code);
        }

        static void ArmTool(string tool, JObject settings = null) {
            var payload = new JObject { ["tool"] = tool };
            if (settings != null) payload["settings"] = settings;
            var cmd = new StationCommand {
                SchemaVersion = StationCommandRouter.SchemaVersion,
                Id = "arm-" + tool,
                SessionId = "preview-shape-test",
                Type = "tool.set",
                Payload = payload,
            };
            var handler = new StationToolCommandHandler();
            Assert.IsTrue(handler.TryHandle(cmd, cmd.Payload, out var code, out var reason), code + ": " + reason);
        }

        void LoadStation(string json, int activeLevel = 0) {
            var opened = host.OpenDocument(json, "file");
            Assert.IsTrue(opened.Accepted, "OpenDocument failed: " + opened);
            Assert.IsNotNull(host.Coordinator?.World, "World must be built");
            rig = StationViewFeature.Attach(host);
            StationEditFeature.Attach(host);
            Exec("view.set", new JObject { ["key"] = "level", ["value"] = activeLevel });
            Exec("view.set", new JObject { ["key"] = "ground", ["value"] = activeLevel < 0 });
            rig.Tick(0f);
            host.SetActiveLevel(rig.Visibility.State.ActiveLevel);
            StationEditHost.Ensure().Bind(host);
        }

        static string FloorStationJson(int minX = -6, int maxX = 24, int minY = -6, int maxY = 16,
            int floorZ = 0, int? ceilingZ = null, JArray modules = null, JArray lines = null) {
            var cells = new JArray();
            for (int x = minX; x <= maxX; x++) {
                for (int y = minY; y <= maxY; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = floorZ, ["fill"] = "solid" });
                    if (ceilingZ.HasValue) {
                        cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = ceilingZ.Value, ["fill"] = "solid" });
                    }
                }
            }
            return new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "PreviewShapeTest",
                ["city"] = "guangzhou",
                ["seed"] = 13,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = modules ?? new JArray(),
                    ["lines"] = lines ?? new JArray {
                        new JObject {
                            ["id"] = "1",
                            ["name"] = "1号线",
                            ["color"] = "#e53935",
                            ["stock"] = "A",
                            ["cars"] = 6,
                            ["power"] = "catenary",
                            ["direction"] = "up",
                            ["headway"] = 180,
                        },
                    },
                },
            }.ToString(Newtonsoft.Json.Formatting.None);
        }

        static (int MeshCount, int Triangles, Bounds WorldBounds, bool AnyPlainPreviewBox) MeasurePreview(StationPlacementPreview preview) {
            int meshes = 0;
            int triangles = 0;
            bool anyBounds = false;
            bool anyPlainBox = false;
            Bounds bounds = default;
            foreach (var filter in preview.GetComponentsInChildren<MeshFilter>(false)) {
                if (filter == null || filter.sharedMesh == null) continue;
                var renderer = filter.GetComponent<MeshRenderer>();
                if (renderer == null || !renderer.enabled) continue;
                if (filter.gameObject.name == "selection box" ||
                    filter.gameObject.name == "erase surface batch" ||
                    filter.gameObject.name == "preview-direction-arrow") continue;
                var mesh = filter.sharedMesh;
                if (mesh.subMeshCount == 0 || mesh.GetTopology(0) != MeshTopology.Triangles) continue;
                if (filter.gameObject.name == "preview box") anyPlainBox = true;
                meshes++;
                for (int s = 0; s < mesh.subMeshCount; s++) {
                    if (mesh.GetTopology(s) == MeshTopology.Triangles) {
                        triangles += (int)mesh.GetIndexCount(s) / 3;
                    }
                }
                var local = mesh.bounds;
                var m = filter.transform.localToWorldMatrix;
                for (int c = 0; c < 8; c++) {
                    var pt = m.MultiplyPoint3x4(new Vector3(
                        (c & 1) == 0 ? local.min.x : local.max.x,
                        (c & 2) == 0 ? local.min.y : local.max.y,
                        (c & 4) == 0 ? local.min.z : local.max.z));
                    if (!anyBounds) { bounds = new Bounds(pt, Vector3.zero); anyBounds = true; }
                    else bounds.Encapsulate(pt);
                }
            }
            return (meshes, triangles, bounds, anyPlainBox);
        }

        static Bounds MeasureCommittedModule(StationWorldView world, string moduleId) {
            bool any = false;
            Bounds bounds = default;
            foreach (var rec in world.Records) {
                if (rec?.View == null || !string.Equals(rec.ModuleId, moduleId, StringComparison.Ordinal)) continue;
                foreach (var filter in rec.View.GetComponentsInChildren<MeshFilter>(true)) {
                    var mesh = filter?.sharedMesh;
                    if (!mesh || mesh.subMeshCount == 0 || mesh.GetTopology(0) != MeshTopology.Triangles) continue;
                    var local = mesh.bounds;
                    var m = filter.transform.localToWorldMatrix;
                    for (int c = 0; c < 8; c++) {
                        var pt = m.MultiplyPoint3x4(new Vector3(
                            (c & 1) == 0 ? local.min.x : local.max.x,
                            (c & 2) == 0 ? local.min.y : local.max.y,
                            (c & 4) == 0 ? local.min.z : local.max.z));
                        if (!any) { bounds = new Bounds(pt, Vector3.zero); any = true; }
                        else bounds.Encapsulate(pt);
                    }
                }
            }
            Assert.IsTrue(any, "Expected committed mesh for " + moduleId);
            return bounds;
        }

        static void AssertBoundsMatch(Bounds expected, Bounds actual, float tolerance, string label) {
            Assert.AreEqual(expected.min.x, actual.min.x, tolerance, label + " min.x");
            Assert.AreEqual(expected.min.y, actual.min.y, tolerance, label + " min.y");
            Assert.AreEqual(expected.min.z, actual.min.z, tolerance, label + " min.z");
            Assert.AreEqual(expected.max.x, actual.max.x, tolerance, label + " max.x");
            Assert.AreEqual(expected.max.y, actual.max.y, tolerance, label + " max.y");
            Assert.AreEqual(expected.max.z, actual.max.z, tolerance, label + " max.z");
        }

        [Test]
        public void ThickAndSlimPillarPreviewsBuildRealCylinderAndCollarsMatchingCommittedGeometry() {
            var modules = new JArray {
                new JObject {
                    ["id"] = "p-thick-ref", ["type"] = "pillar", ["x"] = 2, ["y"] = 2, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["size"] = "thick", ["height"] = 4 },
                },
                new JObject {
                    ["id"] = "p-slim-ref", ["type"] = "pillar", ["x"] = 5, ["y"] = 2, ["z"] = 0, ["rot"] = 6,
                    ["cfg"] = new JObject { ["size"] = "slim", ["height"] = 4 },
                },
            };
            LoadStation(FloorStationJson(modules: modules), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            // Thick round pillar: 32-segment cylinder + 2 collars = 3 * 32 * 4 = 384 triangles (never a 12-tri box!).
            var thickDraft = new StationEditDraft { Id = "preview-thick", Type = "pillar", X = 2, Y = 2, Z = 0, Rotation = 0 };
            thickDraft.Set("size", "thick");
            thickDraft.Set(4, "height");
            preview.Show(new StationPlacementPlan { Candidate = thickDraft, Reason = "" });
            var thickMeasured = MeasurePreview(preview);
            var thickCommitted = MeasureCommittedModule(host.Coordinator.World, "p-thick-ref");
            Assert.IsFalse(thickMeasured.AnyPlainPreviewBox, "Thick pillar preview must not fall back to plain preview box");
            Assert.GreaterOrEqual(thickMeasured.Triangles, 200, "Thick pillar preview must render cylindrical mesh + collars");
            AssertBoundsMatch(thickCommitted, thickMeasured.WorldBounds, 0.02f, "thick pillar");

            // Slim pillar at spot 6 (-0.35, -0.35): shaft + 2 collars = 36 triangles, shifted off cell centre.
            var slimDraft = new StationEditDraft { Id = "preview-slim", Type = "pillar", X = 5, Y = 2, Z = 0, Rotation = 6 };
            slimDraft.Set("size", "slim");
            slimDraft.Set(4, "height");
            preview.Show(new StationPlacementPlan { Candidate = slimDraft, Reason = "" });
            var slimMeasured = MeasurePreview(preview);
            var slimCommitted = MeasureCommittedModule(host.Coordinator.World, "p-slim-ref");
            Assert.IsFalse(slimMeasured.AnyPlainPreviewBox, "Slim pillar preview must not fall back to plain preview box");
            Assert.GreaterOrEqual(slimMeasured.Triangles, 36, "Slim pillar preview must include shaft and collars");
            AssertBoundsMatch(slimCommitted, slimMeasured.WorldBounds, 0.02f, "slim pillar rot=6");

            // Slim pillar move + rotate preserves all 9 in-cell positions (% 9, not clamped to % 4).
            Assert.IsTrue(host.Index.TryGetModule("p-slim-ref", out var slimRec));
            var hit = new StationPlacementHit(6, 2, 0, 6, 2, 1, true, new StationPoint(6.5, 2.5, 1), 1);
            var movePlan = StationModulePlacement.Resolve(host.Index, new StationPlacementRequest {
                Carried = slimRec,
                Rotation = 6,
                Hit = hit,
            });
            Assert.IsTrue(movePlan.Ok, "Slim pillar move should succeed: " + movePlan.Reason);
            Assert.AreEqual(6, movePlan.Candidate.Rotation, "Slim pillar move must preserve spot index 6 (not % 4)");
        }

        [Test]
        public void PillarToolDirectHitOnTopMetreOfFourMetrePillarResolvesExtension() {
            var modules = new JArray {
                new JObject {
                    ["id"] = "p-4m", ["type"] = "pillar", ["x"] = 3, ["y"] = 3, ["z"] = -5, ["rot"] = 0,
                    ["cfg"] = new JObject { ["size"] = "thick", ["height"] = 4 },
                },
            };
            LoadStation(FloorStationJson(floorZ: -5, modules: modules), activeLevel: -5);
            ArmTool("module", new JObject { ["moduleType"] = "pillar-thick", ["pillarLength"] = 4 });
            Assert.IsTrue(host.Index.TryGetModule("p-4m", out var pillar));

            // Ray hits the uppermost metre (Z = -0.2) of the 4 m pillar (shaft Z in [-4, 0)).
            // Previously `PillarAt(3, 3, -1)` tested air Z in [0, 1) and missed the pillar completely.
            var topHit = new StationSceneHit {
                Module = pillar,
                ModuleExact = true,
                ModuleDistance = 5f,
                ModulePoint = new StationPoint(3.98, 3.5, -0.2),
                ModuleNormal = new StationPoint(1, 0, 0),
                Level = -5,
            };
            bool extended = StationPillarTool.Aim(host, topHit, StationPointerEvent.Synthetic(100, 100, 800, 600));
            Assert.IsTrue(extended, "Direct hit on upper metre of 4 m pillar must resolve extension");
            Assert.IsNotNull(StationPillarTool.Plan?.Candidate);
            Assert.AreEqual("p-4m", StationPillarTool.Plan.Candidate.Id);
            Assert.AreEqual(8, StationPillarTool.Plan.Candidate.Number("height"), 1e-6);
            Assert.IsTrue(StationPillarTool.Plan.Ok, "4 m + 4 m in open space must be valid");

            var preview = StationEditHost.Ensure().Preview;
            preview.ShowModules(StationPillarTool.Accepted, StationPillarTool.Refused);
            var extMeasured = MeasurePreview(preview);
            Assert.IsFalse(extMeasured.AnyPlainPreviewBox, "Pillar extension ghost must be cylindrical, not a box");
            Assert.AreEqual(8f, extMeasured.WorldBounds.size.y, 0.05f, "Extended pillar preview height must be 8 m");
        }

        [Test]
        public void RoofAndHangerPreviewsMatchCommittedDimensionsAndShapes() {
            var modules = new JArray {
                new JObject {
                    ["id"] = "roof-tapered-ref", ["type"] = "roof", ["x"] = 2, ["y"] = 2, ["z"] = 0,
                    ["w"] = 4, ["d"] = 8, ["rot"] = 0,
                    ["cfg"] = new JObject { ["variant"] = "tapered-truss" },
                },
                new JObject {
                    ["id"] = "roof-plate-lower-ref", ["type"] = "roof", ["x"] = 10, ["y"] = 2, ["z"] = 0,
                    ["w"] = 1, ["d"] = 1, ["rot"] = 0,
                    ["cfg"] = new JObject { ["plateSnap"] = "lower" },
                },
                new JObject {
                    ["id"] = "hanger-roof-ref", ["type"] = "hanger", ["x"] = 2, ["y"] = 12, ["z"] = 0,
                    ["w"] = 6, ["d"] = 1, ["rot"] = 0,
                    ["cfg"] = new JObject { ["mount"] = "roof" },
                },
            };
            LoadStation(FloorStationJson(ceilingZ: 5, modules: modules), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            var tapered = new StationEditDraft { Id = "g-tapered", Type = "roof", X = 2, Y = 2, Z = 0, Width = 4, Depth = 8 };
            tapered.Set("variant", "tapered-truss");
            preview.ShowModules(new[] { new StationPlacementPlan { Candidate = tapered, Reason = "" } });
            var taperedMeasured = MeasurePreview(preview);
            var taperedCommitted = MeasureCommittedModule(host.Coordinator.World, "roof-tapered-ref");
            Assert.IsFalse(taperedMeasured.AnyPlainPreviewBox);
            AssertBoundsMatch(taperedCommitted, taperedMeasured.WorldBounds, 0.05f, "4x8 tapered-truss roof");

            var lowerPlate = new StationEditDraft { Id = "g-plate", Type = "roof", X = 10, Y = 2, Z = 0, Width = 1, Depth = 1 };
            lowerPlate.Set("plateSnap", "lower");
            preview.ShowModules(new[] { new StationPlacementPlan { Candidate = lowerPlate, Reason = "" } });
            var plateMeasured = MeasurePreview(preview);
            var plateCommitted = MeasureCommittedModule(host.Coordinator.World, "roof-plate-lower-ref");
            Assert.IsFalse(plateMeasured.AnyPlainPreviewBox);
            AssertBoundsMatch(plateCommitted, plateMeasured.WorldBounds, 0.02f, "plateSnap=lower roof");

            var hanger = new StationEditDraft { Id = "g-hanger", Type = "hanger", X = 2, Y = 12, Z = 0, Width = 6, Depth = 1 };
            hanger.Set("mount", "roof");
            preview.Show(new StationPlacementPlan { Candidate = hanger, Reason = "" });
            var hangerMeasured = MeasurePreview(preview);
            var hangerCommitted = MeasureCommittedModule(host.Coordinator.World, "hanger-roof-ref");
            Assert.IsFalse(hangerMeasured.AnyPlainPreviewBox);
            AssertBoundsMatch(hangerCommitted, hangerMeasured.WorldBounds, 0.02f, "6 m roof hanger");
        }

        [Test]
        public void GlassBoothVerticalOpeningAndRailPreviewsBuildRealGeometry() {
            var modules = new JArray {
                new JObject {
                    ["id"] = "curtain-ref", ["type"] = "glass", ["x"] = 2, ["y"] = 2, ["z"] = 0,
                    ["w"] = 3, ["d"] = 1, ["rot"] = 0,
                    ["cfg"] = new JObject { ["variant"] = "3x4", ["curtainHeight"] = 4 },
                },
                new JObject {
                    ["id"] = "booth-ref", ["type"] = "booth", ["x"] = 8, ["y"] = 2, ["z"] = 0,
                    ["w"] = 3, ["h"] = 3, ["rot"] = 0,
                    ["cfg"] = new JObject { ["kind"] = "ticket", ["front"] = 0 },
                },
                new JObject {
                    ["id"] = "lift-ref", ["type"] = "lift", ["x"] = 14, ["y"] = 2, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 14, ["y"] = 2, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 14, ["y"] = 2, ["z"] = 5 },
                    ["cfg"] = new JObject { ["rises"] = new JArray(5), ["size"] = 3, ["style"] = "glass" },
                },
                new JObject {
                    ["id"] = "esc-ref", ["type"] = "escalator", ["x"] = 2, ["y"] = 8, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 2, ["y"] = 8, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 11, ["y"] = 8, ["z"] = 5 },
                    ["cfg"] = new JObject { ["incline"] = 30, ["dir"] = "up", ["width"] = 2 },
                },
                new JObject {
                    ["id"] = "stairblock-ref", ["type"] = "stair", ["x"] = 18, ["y"] = 2, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 17, ["y"] = 2, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 19, ["y"] = 2, ["z"] = 1 },
                    ["cfg"] = new JObject { ["width"] = 1, ["block"] = true, ["blockHeight"] = 0.5 },
                },
                new JObject {
                    ["id"] = "psdend-ref", ["type"] = "psd-end", ["x"] = 18, ["y"] = 6, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["psd"] = "full", ["side"] = "left" },
                },
            };
            LoadStation(FloorStationJson(modules: modules), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            // 1. Glass curtain wall (3x4): multi-part frame + posts + pane (NOT plain box!).
            var curtain = new StationEditDraft { Id = "g-curtain", Type = "glass", X = 2, Y = 2, Z = 0, Width = 3, Depth = 1 };
            curtain.Set("variant", "3x4");
            curtain.Set(4, "curtainHeight");
            preview.Show(new StationPlacementPlan { Candidate = curtain, Reason = "" });
            var curtainMeasured = MeasurePreview(preview);
            var curtainCommitted = MeasureCommittedModule(host.Coordinator.World, "curtain-ref");
            Assert.IsFalse(curtainMeasured.AnyPlainPreviewBox, "Curtain wall must not fall back to plain box");
            Assert.GreaterOrEqual(curtainMeasured.MeshCount, 2, "Curtain wall must emit frame/posts/pane parts");
            AssertBoundsMatch(curtainCommitted, curtainMeasured.WorldBounds, 0.05f, "curtain wall 3x4");

            // 2. Booth via Show(plan) (Move tool path): 3x3 BoothModuleViews geometry, not 5.45x3 prefab.
            var booth = new StationEditDraft { Id = "g-booth", Type = "booth", X = 8, Y = 2, Z = 0, Width = 3, Depth = 3, Height = 3 };
            booth.Set("kind", "ticket");
            booth.Set(0, "front");
            preview.Show(new StationPlacementPlan { Candidate = booth, Reason = "" });
            var boothMeasured = MeasurePreview(preview);
            var boothCommitted = MeasureCommittedModule(host.Coordinator.World, "booth-ref");
            Assert.IsFalse(boothMeasured.AnyPlainPreviewBox);
            AssertBoundsMatch(boothCommitted, boothMeasured.WorldBounds, 0.05f, "booth 3x3 in Show");

            // 3. Large 3x3 lift shaft.
            var lift = new StationEditDraft {
                Id = "g-lift", Type = "lift", X = 14, Y = 2, Z = 0,
                From = new StationPoint(14, 2, 0), To = new StationPoint(14, 2, 5),
            };
            lift.SetJson("rises", "[5]");
            lift.Set(3, "size");
            lift.Set("style", "glass");
            preview.Show(new StationPlacementPlan { Candidate = lift, Reason = "" });
            var liftMeasured = MeasurePreview(preview);
            var liftCommitted = MeasureCommittedModule(host.Coordinator.World, "lift-ref");
            Assert.IsFalse(liftMeasured.AnyPlainPreviewBox, "Lift preview must not fall back to plain box");
            Assert.Greater(liftMeasured.Triangles, 40, "Lift preview must draw full shaft geometry");
            AssertBoundsMatch(liftCommitted, liftMeasured.WorldBounds, 0.05f, "3x3 lift");

            // 4. Wide 2-lane escalator with materialized phase-0 steps.
            var esc = new StationEditDraft {
                Id = "g-esc", Type = "escalator", X = 2, Y = 8, Z = 0,
                From = new StationPoint(2, 8, 0), To = new StationPoint(11, 8, 5),
            };
            esc.Set(30, "incline");
            esc.Set("dir", "up");
            esc.Set(2, "width");
            preview.Show(new StationPlacementPlan { Candidate = esc, Reason = "" });
            var escMeasured = MeasurePreview(preview);
            var escCommitted = MeasureCommittedModule(host.Coordinator.World, "esc-ref");
            Assert.IsFalse(escMeasured.AnyPlainPreviewBox, "Escalator preview must not fall back to plain box");
            Assert.Greater(escMeasured.Triangles, 100, "Escalator preview must include truss, balustrades, and materialized steps");
            AssertBoundsMatch(escCommitted, escMeasured.WorldBounds, 0.1f, "2-lane escalator");

            // 5. Low 0.5 m stair block.
            var sb = new StationEditDraft {
                Id = "g-sb", Type = "stair", X = 18, Y = 2, Z = 0,
                From = new StationPoint(17, 2, 0), To = new StationPoint(19, 2, 1),
            };
            sb.Set(1, "width");
            sb.Set(true, "block");
            sb.Set("blockHeight", "0.5");
            preview.Show(new StationPlacementPlan { Candidate = sb, Reason = "" });
            var sbMeasured = MeasurePreview(preview);
            var sbCommitted = MeasureCommittedModule(host.Coordinator.World, "stairblock-ref");
            Assert.IsFalse(sbMeasured.AnyPlainPreviewBox);
            AssertBoundsMatch(sbCommitted, sbMeasured.WorldBounds, 0.03f, "0.5 m stair block");

            // 6. Full-height PSD end panel.
            var psdEnd = new StationEditDraft { Id = "g-psdend", Type = "psd-end", X = 18, Y = 6, Z = 0 };
            psdEnd.Set("psd", "full");
            psdEnd.Set("side", "left");
            preview.Show(new StationPlacementPlan { Candidate = psdEnd, Reason = "" });
            var psdMeasured = MeasurePreview(preview);
            var psdCommitted = MeasureCommittedModule(host.Coordinator.World, "psdend-ref");
            Assert.IsFalse(psdMeasured.AnyPlainPreviewBox);
            AssertBoundsMatch(psdCommitted, psdMeasured.WorldBounds, 0.05f, "full PSD end");

            // 7. Bridge track + bridge piers in ShowRail (real RailRunGeometry + round cylindrical piers!).
            var bridgeTrack = new StationEditDraft { Id = "g-bridge", Type = "track", X = 2, Y = 12, Z = 5, Width = 16, Depth = 3 };
            bridgeTrack.Set("line", "1");
            bridgeTrack.Set("dir", "up");
            bridgeTrack.Set(true, "bridge");
            bridgeTrack.Set("bridgeRailing", "railing");
            var bridgePier = new StationEditDraft { Id = "g-bridge:pillar:0", Type = "pillar", X = 6, Y = 13, Z = 0 };
            bridgePier.Set("size", "thick");
            bridgePier.Set(5, "height");
            bridgePier.Set("bridgeId", "g-bridge");
            var railPlan = new StationRailPlan { Track = bridgeTrack };
            for (int x = 2; x < 18; x++)
                for (int y = 12; y < 15; y++)
                    railPlan.Bed.Add(new StationCellKey(x, y, 5));
            preview.ShowRail(railPlan, new[] { bridgePier });
            var railMeasured = MeasurePreview(preview);
            Assert.IsFalse(railMeasured.AnyPlainPreviewBox, "ShowRail bridge + pier preview must not draw plain boxes");
            Assert.Greater(railMeasured.Triangles, 500, "Bridge track + cylindrical pier preview must draw detailed geometry");

            preview.ClearAll();
            Assert.AreEqual(0, MeasurePreview(preview).MeshCount, "ClearAll must remove all preview meshes");
        }

        [Test]
        public void LiftPreviewFlattensToSingleMeshAndReusesGhostOnSameCellHover() {
            var modules = new JArray {
                new JObject {
                    ["id"] = "lift-2x2-ref", ["type"] = "lift", ["x"] = 6, ["y"] = 4, ["z"] = 0, ["rot"] = 1,
                    ["from"] = new JObject { ["x"] = 6, ["y"] = 4, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 6, ["y"] = 4, ["z"] = 5 },
                    ["cfg"] = new JObject { ["rises"] = new JArray(5), ["style"] = "glass" },
                },
            };
            LoadStation(FloorStationJson(modules: modules), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            StationPlacementPlan MakeLiftPlan(int x, int y, int rot, string style, string reason = "") {
                var d = new StationEditDraft {
                    Id = "lift-edit", Type = "lift", X = x, Y = y, Z = 0, Rotation = rot,
                    From = new StationPoint(x, y, 0), To = new StationPoint(x, y, 5),
                };
                d.SetJson("rises", "[5]");
                d.Set("style", style);
                return new StationPlacementPlan { Candidate = d, Reason = reason };
            }

            // 1. Lift ghost must flatten all ~16 sub-parts (shaft, shaft-glass, caps, guides, cabin,
            //    portals, leaves) into ONE single MeshRenderer so URP never has equal-center transparent
            //    sort ties between shaft/shaft-glass/caps.
            preview.Show(MakeLiftPlan(6, 4, 1, "glass"));
            var firstMeasured = MeasurePreview(preview);
            var committed = MeasureCommittedModule(host.Coordinator.World, "lift-2x2-ref");
            Assert.IsFalse(firstMeasured.AnyPlainPreviewBox);
            Assert.AreEqual(1, firstMeasured.MeshCount, "Lift preview must flatten to 1 combined MeshRenderer");
            Assert.Greater(firstMeasured.Triangles, 200, "Flattened lift mesh must retain full shaft/cabin/door geometry");
            AssertBoundsMatch(committed, firstMeasured.WorldBounds, 0.05f, "flattened 2x2 lift");

            var firstGo = preview.GetComponentsInChildren<MeshFilter>(false)[0].gameObject;

            // 2. Repeated Show() with an equivalent plan at the same cell (sub-cell mouse movement)
            //    must reuse the exact same ghost GameObject instead of destroying and rebuilding it.
            preview.Show(MakeLiftPlan(6, 4, 1, "glass"));
            var secondGo = preview.GetComponentsInChildren<MeshFilter>(false)[0].gameObject;
            Assert.AreSame(firstGo, secondGo,
                "Identical hover plan at the same cell must reuse the existing ghost without rebuilding");

            // 3. Changing rotation, style, position, or refusal status must rebuild immediately.
            preview.Show(MakeLiftPlan(6, 4, 2, "glass"));
            var rotatedGo = preview.GetComponentsInChildren<MeshFilter>(false)[0].gameObject;
            Assert.AreNotSame(firstGo, rotatedGo, "Rotation change must rebuild ghost");

            preview.Show(MakeLiftPlan(6, 4, 2, "steel"));
            var steelGo = preview.GetComponentsInChildren<MeshFilter>(false)[0].gameObject;
            Assert.AreNotSame(rotatedGo, steelGo, "Style change must rebuild ghost");

            preview.Show(MakeLiftPlan(6, 4, 2, "steel", reason: "occupied"));
            var refusedGo = preview.GetComponentsInChildren<MeshFilter>(false)[0].gameObject;
            Assert.AreNotSame(steelGo, refusedGo, "Refusal state change must rebuild ghost");

            preview.ClearAll();
            Assert.AreEqual(0, MeasurePreview(preview).MeshCount);
        }

        [Test]
        public void SurfacePlatformPreviewAnchorsToCutVolumeWithZeroVerticalJumpAcrossValidAndBlockedStates() {
            // Raised z = 1 slab covering x in [0..46], y in [0..9], with a left wall along y = 0 at z = 2.
            var cells = new JArray();
            for (int x = 0; x <= 46; x++) {
                for (int y = 0; y <= 9; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 1, ["fill"] = "solid" });
                }
                cells.Add(new JObject { ["x"] = x, ["y"] = 0, ["z"] = 2, ["fill"] = "solid" });
            }
            var json = new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "PlatformPreviewConsistency",
                ["city"] = "guangzhou",
                ["seed"] = 19,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = new JArray(),
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = "1", ["name"] = "1号线", ["colour"] = "#e53935",
                            ["stock"] = "B", ["cars"] = 2, ["power"] = "catenary",
                            ["psd"] = "full", ["direction"] = "up",
                        },
                    },
                },
            }.ToString(Newtonsoft.Json.Formatting.None);
            LoadStation(json, activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            // 1. Valid placement on the raised z = 1 slab, hugging the y = 0 wall (bed y in [1..3]).
            //    Width = ceil(19.5 * 2 * 0.98) = 39, anchored at x = 22 -> x in [3..41].
            var okPlan = StationRailPlanner.Plan(host.Index, "1", "up", 0, 22, 2, 1, "gantry");
            Assert.IsTrue(okPlan.Ok, okPlan.Reason);
            Assert.IsNotNull(okPlan.Track);
            Assert.IsNotNull(okPlan.PreviewTrack);
            Assert.IsTrue(okPlan.HasAnchor);
            Assert.IsEmpty(okPlan.BlockedCells);
            Assert.AreEqual(1, okPlan.PreviewDerivedEdges.Count,
                "Wall along y = 0 leaves only the open y = 4 side with a derived PSD edge");
            Assert.AreEqual("left", okPlan.PreviewDerivedEdges[0].Text("side"));

            preview.ShowRail(okPlan);
            var okMeasured = MeasurePreview(preview);
            Assert.IsFalse(okMeasured.AnyPlainPreviewBox);
            Assert.GreaterOrEqual(okMeasured.WorldBounds.min.y, 1f - 0.02f,
                "Surface platform preview must sit at/above the [z, z+1] cut slab (no buried [z-1, z] bed)");
            // Every renderer on a surface platform preview must use normal depth testing (never ZTest Always).
            foreach (var r in preview.GetComponentsInChildren<MeshRenderer>(false)) {
                var mat = r != null ? r.sharedMaterial : null;
                if (mat != null && mat.HasProperty("_ZTest")) {
                    Assert.AreNotEqual((float)UnityEngine.Rendering.CompareFunction.Always, mat.GetFloat("_ZTest"),
                        "Surface platform preview renderer '" + r.gameObject.name + "' must not bypass depth testing");
                }
            }

            // 2. Partially overhanging placement (shift right so x in [12..50] overhangs past x = 46 by 4 cols = 12 cells).
            var blockedPlan = StationRailPlanner.Plan(host.Index, "1", "up", 0, 31, 2, 1, "gantry");
            Assert.IsFalse(blockedPlan.Ok);
            Assert.AreEqual("floor", blockedPlan.Reason);
            Assert.IsNull(blockedPlan.Track, "Refused plan keeps Track null so ToPatch().HasWork stays false");
            Assert.IsFalse(blockedPlan.ToPatch().HasWork);
            Assert.IsNotNull(blockedPlan.PreviewTrack, "Refused plan still populates PreviewTrack for consistent visuals");
            Assert.AreEqual(12, blockedPlan.BlockedCells.Count, "Only the 4x3 overhanging cells are flagged blocked");

            preview.ShowRail(blockedPlan);
            var blockedMeasured = MeasurePreview(preview);
            Assert.AreEqual(okMeasured.WorldBounds.min.y, blockedMeasured.WorldBounds.min.y, 0.02f,
                "Valid and blocked surface platform previews must share the exact same floor elevation (no vertical jump)");
            Assert.AreEqual(okMeasured.WorldBounds.max.y, blockedMeasured.WorldBounds.max.y, 0.05f,
                "Valid and blocked previews keep consistent top catenary height");

            // 3. Wall-blocked placement (anchor on y = 1 so bed covers y in [0..2], hitting the y = 0 wall at z = 2).
            var wallPlan = StationRailPlanner.Plan(host.Index, "1", "up", 0, 22, 1, 1, "canopy");
            Assert.IsFalse(wallPlan.Ok);
            Assert.AreEqual("wall", wallPlan.Reason);
            Assert.AreEqual(39, wallPlan.BlockedCells.Count, "Only the 39 cells directly beneath the y = 0 wall are flagged blocked");

            preview.ClearAll();
            Assert.AreEqual(0, MeasurePreview(preview).MeshCount);
        }

        [Test]
        public void EscalatorAndWalkwayPreviewsIncludeDirectionArrowMatchingTravelDirection() {
            LoadStation(FloorStationJson(minX: -6, maxX: 40, minY: -6, maxY: 16, floorZ: 0), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            (GameObject Arrow, MeshRenderer Renderer, Vector3[] WorldVerts, Bounds WorldBounds) FindArrow(int expectedCount = 1) {
                var arrows = preview.GetComponentsInChildren<MeshFilter>(false)
                    .Where(f => f != null && f.gameObject.name == "preview-direction-arrow")
                    .ToList();
                Assert.AreEqual(1, arrows.Count, "Expected exactly one preview-direction-arrow child");
                var filter = arrows[0];
                var renderer = filter.GetComponent<MeshRenderer>();
                Assert.IsNotNull(renderer, "preview-direction-arrow must have a MeshRenderer");
                Assert.IsTrue(renderer.enabled, "preview-direction-arrow must be enabled");
                var mesh = filter.sharedMesh;
                Assert.IsNotNull(mesh);
                Assert.AreEqual(18 * expectedCount, mesh.triangles.Length / 3,
                    $"Preview arrow must contain {expectedCount} x (12-tri shaft + 6-tri 4-sided pyramid head)");
                var mtx = filter.transform.localToWorldMatrix;
                var verts = mesh.vertices.Select(v => mtx.MultiplyPoint3x4(v)).ToArray();
                var bounds = new Bounds(verts[0], Vector3.zero);
                for (int i = 1; i < verts.Length; i++) bounds.Encapsulate(verts[i]);
                return (filter.gameObject, renderer, verts, bounds);
            }

            void AssertPointsAlong(Vector3[] worldVerts, Vector3 expectedTravelWorld, string label, int expectedCount = 1, float expectedRunLen = 10f) {
                var dir = expectedTravelWorld.normalized;
                Assert.AreEqual(0, worldVerts.Length % expectedCount, label + ": vertex count divides evenly per arrow");
                int vertsPerArrow = worldVerts.Length / expectedCount;
                var centers = new float[expectedCount];
                for (int ai = 0; ai < expectedCount; ai++) {
                    var slice = worldVerts.Skip(ai * vertsPerArrow).Take(vertsPerArrow).ToArray();
                    float minProj = float.MaxValue;
                    float maxProj = float.MinValue;
                    for (int i = 0; i < slice.Length; i++) {
                        float p = Vector3.Dot(slice[i], dir);
                        if (p < minProj) minProj = p;
                        if (p > maxProj) maxProj = p;
                    }
                    // Unified with elevator arrow style: compact 1.40 m total length (0.86 m shaft +
                    // 0.54 m head) so long escalators/walkways never stretch into thin bars.
                    Assert.AreEqual(1.40f, maxProj - minProj, 0.02f, $"{label} #{ai}: compact unified arrow length");

                    // Count vertices near the forward apex vs near the tail end: the sharp pyramid apex
                    // has 4 coincident tip vertices at maxProj (with zero radial spread), while the wide
                    // cone base sits 0.54 m behind the apex.
                    var tipVerts = slice.Where(v => Vector3.Dot(v, dir) >= maxProj - 0.01f).ToArray();
                    Assert.GreaterOrEqual(tipVerts.Length, 1, $"{label} #{ai}: apex vertex must exist");
                    var tipCenter = Vector3.zero;
                    foreach (var v in tipVerts) tipCenter += v;
                    tipCenter /= tipVerts.Length;
                    float maxTipSpread = tipVerts.Max(v => Vector3.Distance(v, tipCenter));
                    Assert.Less(maxTipSpread, 0.01f, $"{label} #{ai}: forward extreme along travel direction must be a pointed apex");

                    // Tail end is a flat 0.22 x 0.10 shaft cap (spread > 0.08 m).
                    var tailVerts = slice.Where(v => Vector3.Dot(v, dir) <= minProj + 0.01f).ToArray();
                    var tailCenter = Vector3.zero;
                    foreach (var v in tailVerts) tailCenter += v;
                    tailCenter /= tailVerts.Length;
                    float maxTailSpread = tailVerts.Max(v => Vector3.Distance(v, tailCenter));
                    Assert.Greater(maxTailSpread, 0.08f, $"{label} #{ai}: rear extreme must be the shaft tail");
                    centers[ai] = (minProj + maxProj) * 0.5f;
                }
                if (expectedCount > 1) {
                    float expectedStep = expectedRunLen / expectedCount;
                    for (int ai = 1; ai < expectedCount; ai++) {
                        Assert.AreEqual(expectedStep, centers[ai] - centers[ai - 1], 0.05f,
                            $"{label}: evenly spaced arrows along run");
                    }
                }
            }

            // 1. Canonical narrow UP escalator (Escalator.prefab path): arrow points up +X/+Y(elev).
            var upEsc = new StationEditDraft {
                Id = "g-esc-up", Type = "escalator", X = 2, Y = 4, Z = 0,
                From = new StationPoint(2, 4, 0), To = new StationPoint(11, 4, 5),
            };
            upEsc.Set(30, "incline");
            upEsc.Set("dir", "up");
            upEsc.Set(1, "width");
            preview.Show(new StationPlacementPlan { Candidate = upEsc, Reason = "" });
            var upArrow = FindArrow();
            Assert.AreEqual("edit escalator arrow", upArrow.Renderer.sharedMaterial.name);
            AssertPointsAlong(upArrow.WorldVerts, StationCoordinates.Point(new Vector3(9f, 0f, 5f)), "narrow UP escalator");

            // 2. Canonical narrow DOWN escalator (Escalator.prefab path): arrow flips to point down -X/-Y(elev).
            var downEsc = new StationEditDraft {
                Id = "g-esc-down", Type = "escalator", X = 2, Y = 4, Z = 0,
                From = new StationPoint(11, 4, 5), To = new StationPoint(2, 4, 0),
            };
            downEsc.Set(30, "incline");
            downEsc.Set("dir", "down");
            downEsc.Set(1, "width");
            preview.Show(new StationPlacementPlan { Candidate = downEsc, Reason = "" });
            var downArrow = FindArrow();
            Assert.AreEqual("edit escalator arrow", downArrow.Renderer.sharedMaterial.name);
            AssertPointsAlong(downArrow.WorldVerts, StationCoordinates.Point(new Vector3(-9f, 0f, -5f)), "narrow DOWN escalator");

            // 3. Blocked escalator switches arrow material to refusal red while keeping direction.
            preview.Show(new StationPlacementPlan { Candidate = downEsc, Reason = "occupied" });
            var badArrow = FindArrow();
            Assert.AreEqual("edit escalator arrow bad", badArrow.Renderer.sharedMaterial.name);
            AssertPointsAlong(badArrow.WorldVerts, StationCoordinates.Point(new Vector3(-9f, 0f, -5f)), "blocked DOWN escalator");

            // 4. Wide 2-lane procedural escalator (BuildBandDimensioned path).
            var wideEsc = new StationEditDraft {
                Id = "g-esc-wide", Type = "escalator", X = 2, Y = 8, Z = 0,
                From = new StationPoint(2, 8, 0), To = new StationPoint(11, 8, 5),
            };
            wideEsc.Set(30, "incline");
            wideEsc.Set("dir", "up");
            wideEsc.Set(2, "width");
            preview.Show(new StationPlacementPlan { Candidate = wideEsc, Reason = "" });
            var wideArrow = FindArrow();
            AssertPointsAlong(wideArrow.WorldVerts, StationCoordinates.Point(new Vector3(9f, 0f, 5f)), "wide UP escalator");

            // 4b. Triple-storey 30 m escalator gets 4 evenly spaced arrows along the incline.
            var tripleEsc = new StationEditDraft {
                Id = "g-esc-3f", Type = "escalator", X = 2, Y = 8, Z = 0,
                From = new StationPoint(2, 8, 0), To = new StationPoint(28, 8, 15),
            };
            tripleEsc.Set(30, "incline");
            tripleEsc.Set("dir", "up");
            tripleEsc.Set(1, "width");
            preview.Show(new StationPlacementPlan { Candidate = tripleEsc, Reason = "" });
            var tripleArrow = FindArrow(expectedCount: 4);
            AssertPointsAlong(tripleArrow.WorldVerts, StationCoordinates.Point(new Vector3(26f, 0f, 15f)),
                "triple-storey UP escalator", expectedCount: 4, expectedRunLen: 30f);

            // 5. Level 30 m moving walkway (forward and reversed): 4 evenly spaced arrows floating 1.5 m above floor (world y = 2.5).
            var walkUp = new StationEditDraft {
                Id = "g-walk-up", Type = "walkway", X = 2, Y = 12, Z = 0,
                From = new StationPoint(2, 12, 0), To = new StationPoint(32, 12, 0),
            };
            walkUp.Set("dir", "up");
            walkUp.Set(1, "width");
            preview.Show(new StationPlacementPlan { Candidate = walkUp, Reason = "" });
            var walkUpArrow = FindArrow(expectedCount: 4);
            Assert.AreEqual(2.5f, walkUpArrow.WorldBounds.center.y, 0.05f, "Walkway preview arrows float 1.5 m above floor top");
            AssertPointsAlong(walkUpArrow.WorldVerts, StationCoordinates.Point(new Vector3(30f, 0f, 0f)),
                "forward walkway", expectedCount: 4, expectedRunLen: 30f);

            var walkDown = new StationEditDraft {
                Id = "g-walk-down", Type = "walkway", X = 2, Y = 12, Z = 0,
                From = new StationPoint(32, 12, 0), To = new StationPoint(2, 12, 0),
            };
            walkDown.Set("dir", "down");
            walkDown.Set(1, "width");
            preview.Show(new StationPlacementPlan { Candidate = walkDown, Reason = "" });
            var walkDownArrow = FindArrow(expectedCount: 4);
            AssertPointsAlong(walkDownArrow.WorldVerts, StationCoordinates.Point(new Vector3(-30f, 0f, 0f)),
                "reversed walkway", expectedCount: 4, expectedRunLen: 30f);

            preview.ClearAll();
            Assert.AreEqual(0, MeasurePreview(preview).MeshCount);

            // 6. Hovering and selecting placed escalators/walkways also display the direction arrows
            //    and clean up cleanly on ClearHover / ClearSelection.
            var placedModules = new JArray {
                new JObject {
                    ["id"] = "placed-esc-up", ["type"] = "escalator", ["x"] = 2, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 2, ["y"] = 4, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 11, ["y"] = 4, ["z"] = 5 },
                    ["cfg"] = new JObject { ["incline"] = 30, ["dir"] = "up", ["width"] = 1 },
                },
                new JObject {
                    ["id"] = "placed-esc-down", ["type"] = "escalator", ["x"] = 2, ["y"] = 8, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 11, ["y"] = 8, ["z"] = 5 },
                    ["to"] = new JObject { ["x"] = 2, ["y"] = 8, ["z"] = 0 },
                    ["cfg"] = new JObject { ["incline"] = 30, ["dir"] = "down", ["width"] = 2 },
                },
                new JObject {
                    ["id"] = "placed-esc-3f", ["type"] = "escalator", ["x"] = 2, ["y"] = 10, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 28, ["y"] = 10, ["z"] = 15 },
                    ["to"] = new JObject { ["x"] = 2, ["y"] = 10, ["z"] = 0 },
                    ["cfg"] = new JObject { ["incline"] = 30, ["dir"] = "down", ["width"] = 1 },
                },
                new JObject {
                    ["id"] = "placed-walk-down", ["type"] = "walkway", ["x"] = 2, ["y"] = 12, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 32, ["y"] = 12, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 2, ["y"] = 12, ["z"] = 0 },
                    ["cfg"] = new JObject { ["dir"] = "down", ["width"] = 1 },
                },
            };
            LoadStation(FloorStationJson(minX: -6, maxX: 40, minY: -6, maxY: 16, floorZ: 0, modules: placedModules), activeLevel: 0);
            preview = StationEditHost.Ensure().Preview;
            Assert.IsTrue(host.Index.TryGetModule("placed-esc-up", out var placedUp));
            Assert.IsTrue(host.Index.TryGetModule("placed-esc-down", out var placedDown));
            Assert.IsTrue(host.Index.TryGetModule("placed-esc-3f", out var placedTriple));
            Assert.IsTrue(host.Index.TryGetModule("placed-walk-down", out var placedWalk));

            preview.Hover(placedUp);
            var hoverUpArrow = FindArrow();
            Assert.AreEqual("edit escalator arrow", hoverUpArrow.Renderer.sharedMaterial.name);
            AssertPointsAlong(hoverUpArrow.WorldVerts, StationCoordinates.Point(new Vector3(9f, 0f, 5f)), "hover placed UP escalator");

            preview.Hover(placedDown);
            var hoverDownArrow = FindArrow();
            AssertPointsAlong(hoverDownArrow.WorldVerts, StationCoordinates.Point(new Vector3(-9f, 0f, -5f)), "hover placed DOWN escalator");

            preview.Hover(placedTriple);
            var hoverTripleArrow = FindArrow(expectedCount: 4);
            AssertPointsAlong(hoverTripleArrow.WorldVerts, StationCoordinates.Point(new Vector3(-26f, 0f, -15f)),
                "hover placed triple-storey DOWN escalator", expectedCount: 4, expectedRunLen: 30f);

            preview.Hover(placedWalk);
            var hoverWalkArrow = FindArrow(expectedCount: 4);
            AssertPointsAlong(hoverWalkArrow.WorldVerts, StationCoordinates.Point(new Vector3(-30f, 0f, 0f)),
                "hover placed reversed walkway", expectedCount: 4, expectedRunLen: 30f);

            preview.ClearHover();
            Assert.AreEqual(0, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "ClearHover must remove the hover direction arrow");

            // Selecting keeps the direction arrow visible and avoids duplicating it if hovered again.
            preview.Select(placedDown);
            var selectDownArrow = FindArrow();
            AssertPointsAlong(selectDownArrow.WorldVerts, StationCoordinates.Point(new Vector3(-9f, 0f, -5f)), "selected placed DOWN escalator");

            preview.Hover(placedDown);
            Assert.AreEqual(1, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "Hovering an already-selected escalator must not duplicate the direction arrow");

            preview.ClearSelection();
            preview.ClearHover();
            Assert.AreEqual(0, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "ClearSelection must remove the selection direction arrow");
        }

        [Test]
        public void MetalDetectorPreviewHoverAndSelectionIncludeDirectionArrowForAllRotations() {
            LoadStation(FloorStationJson(minX: -6, maxX: 16, minY: -6, maxY: 16, floorZ: 0), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            (MeshRenderer Renderer, Vector3[] WorldVerts) FindArrow() {
                var arrows = preview.GetComponentsInChildren<MeshFilter>(false)
                    .Where(f => f != null && f.gameObject.name == "preview-direction-arrow")
                    .ToList();
                Assert.AreEqual(1, arrows.Count, "Expected exactly one preview-direction-arrow child");
                var filter = arrows[0];
                var renderer = filter.GetComponent<MeshRenderer>();
                Assert.IsNotNull(renderer);
                Assert.IsTrue(renderer.enabled);
                Assert.AreEqual(18, filter.sharedMesh.triangles.Length / 3,
                    "Metal detector direction arrow must contain 12-tri shaft + 6-tri pyramid head");
                var mtx = filter.transform.localToWorldMatrix;
                var verts = filter.sharedMesh.vertices.Select(v => mtx.MultiplyPoint3x4(v)).ToArray();
                return (renderer, verts);
            }

            void AssertPointsAlong(Vector3[] worldVerts, Vector3 expectedTravelWorld, string label) {
                var dir = expectedTravelWorld.normalized;
                float minProj = worldVerts.Min(v => Vector3.Dot(v, dir));
                float maxProj = worldVerts.Max(v => Vector3.Dot(v, dir));
                var tipVerts = worldVerts.Where(v => Vector3.Dot(v, dir) >= maxProj - 0.01f).ToArray();
                var tipCenter = tipVerts.Aggregate(Vector3.zero, (a, b) => a + b) / tipVerts.Length;
                Assert.Less(tipVerts.Max(v => Vector3.Distance(v, tipCenter)), 0.01f, label + ": forward apex");
                var tailVerts = worldVerts.Where(v => Vector3.Dot(v, dir) <= minProj + 0.01f).ToArray();
                var tailCenter = tailVerts.Aggregate(Vector3.zero, (a, b) => a + b) / tailVerts.Length;
                Assert.Greater(tailVerts.Max(v => Vector3.Distance(v, tailCenter)), 0.08f, label + ": rear tail");
            }

            var expectedDocDirs = new[] {
                new Vector3(0f, 1f, 0f),
                new Vector3(-1f, 0f, 0f),
                new Vector3(0f, -1f, 0f),
                new Vector3(1f, 0f, 0f),
            };
            for (int rot = 0; rot < 4; rot++) {
                var draft = new StationEditDraft {
                    Id = "g-det-" + rot, Type = "metal-detector", X = 4, Y = 4, Z = 0, Rotation = rot,
                };
                preview.Show(new StationPlacementPlan { Candidate = draft, Reason = "" });
                var okArrow = FindArrow();
                Assert.AreEqual("edit escalator arrow", okArrow.Renderer.sharedMaterial.name);
                AssertPointsAlong(okArrow.WorldVerts, StationCoordinates.Point(expectedDocDirs[rot]), "preview rot=" + rot);

                preview.Show(new StationPlacementPlan { Candidate = draft, Reason = "blocked" });
                var badArrow = FindArrow();
                Assert.AreEqual("edit escalator arrow bad", badArrow.Renderer.sharedMaterial.name);
                AssertPointsAlong(badArrow.WorldVerts, StationCoordinates.Point(expectedDocDirs[rot]), "blocked rot=" + rot);
            }
            preview.ClearAll();

            var placedModules = new JArray {
                new JObject {
                    ["id"] = "placed-det-rot1", ["type"] = "metal-detector", ["x"] = 4, ["y"] = 4, ["z"] = 0, ["rot"] = 1,
                    ["cfg"] = new JObject(),
                },
                new JObject {
                    ["id"] = "placed-det-rot2", ["type"] = "metal-detector", ["x"] = 6, ["y"] = 4, ["z"] = 0, ["rot"] = 2,
                    ["cfg"] = new JObject(),
                },
            };
            LoadStation(FloorStationJson(minX: -6, maxX: 16, minY: -6, maxY: 16, floorZ: 0, modules: placedModules), activeLevel: 0);
            preview = StationEditHost.Ensure().Preview;
            Assert.IsTrue(host.Index.TryGetModule("placed-det-rot1", out var det1));
            Assert.IsTrue(host.Index.TryGetModule("placed-det-rot2", out var det2));

            preview.Hover(det1);
            var hoverArrow = FindArrow();
            Assert.AreEqual("edit escalator arrow", hoverArrow.Renderer.sharedMaterial.name);
            AssertPointsAlong(hoverArrow.WorldVerts, StationCoordinates.Point(expectedDocDirs[1]), "hover placed rot=1");

            preview.ClearHover();
            Assert.AreEqual(0, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "ClearHover must remove the metal detector hover direction arrow");

            preview.Select(det2);
            var selectArrow = FindArrow();
            AssertPointsAlong(selectArrow.WorldVerts, StationCoordinates.Point(expectedDocDirs[2]), "selected placed rot=2");

            preview.Hover(det2);
            Assert.AreEqual(1, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "Hovering an already-selected metal detector must not duplicate the direction arrow");

            preview.ClearSelection();
            preview.ClearHover();
            Assert.AreEqual(0, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "Clearing selection and hover must remove the metal detector direction arrow");
        }

        [Test]
        public void LiftPreviewHoverAndSelectionIncludeDoorDirectionArrowForAllRotationsAndDoorSides() {
            LoadStation(FloorStationJson(minX: -8, maxX: 18, minY: -8, maxY: 18, floorZ: 0), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            (MeshRenderer Renderer, int TriCount, Vector3[] WorldVerts) FindArrow(int expectedArrows) {
                var arrows = preview.GetComponentsInChildren<MeshFilter>(false)
                    .Where(f => f != null && f.gameObject.name == "preview-direction-arrow")
                    .ToList();
                Assert.AreEqual(1, arrows.Count, "Expected exactly one preview-direction-arrow child");
                var filter = arrows[0];
                var renderer = filter.GetComponent<MeshRenderer>();
                Assert.IsNotNull(renderer);
                Assert.IsTrue(renderer.enabled);
                int tris = filter.sharedMesh.triangles.Length / 3;
                Assert.AreEqual(18 * expectedArrows, tris,
                    "Each lift door-direction arrow must contain 12-tri shaft + 6-tri pyramid head");
                var mtx = filter.transform.localToWorldMatrix;
                var verts = filter.sharedMesh.vertices.Select(v => mtx.MultiplyPoint3x4(v)).ToArray();
                return (renderer, tris, verts);
            }

            void AssertPointsAlong(Vector3[] worldVerts, Vector3 centerWorld, Vector3 expectedOutwardWorld, float k, string label) {
                var dir = expectedOutwardWorld.normalized;
                float minProj = worldVerts.Min(v => Vector3.Dot(v - centerWorld, dir));
                float maxProj = worldVerts.Max(v => Vector3.Dot(v - centerWorld, dir));
                Assert.Greater(minProj, k + 0.15f, label + ": arrow clears shaft outer face");
                Assert.Greater(maxProj - minProj, 0.8f, label + ": full shaft + head length");
                var tipVerts = worldVerts.Where(v => Vector3.Dot(v - centerWorld, dir) >= maxProj - 0.01f).ToArray();
                var tipCenter = tipVerts.Aggregate(Vector3.zero, (a, b) => a + b) / tipVerts.Length;
                Assert.Less(tipVerts.Max(v => Vector3.Distance(v, tipCenter)), 0.01f, label + ": forward apex");
                var tailVerts = worldVerts.Where(v => Vector3.Dot(v - centerWorld, dir) <= minProj + 0.01f).ToArray();
                var tailCenter = tailVerts.Aggregate(Vector3.zero, (a, b) => a + b) / tailVerts.Length;
                Assert.Greater(tailVerts.Max(v => Vector3.Distance(v, tailCenter)), 0.08f, label + ": rear tail");
            }

            // Front door outward direction in document axes for rot = 0..3 (`liftDoorDir`).
            var expectedDocFrontDirs = new[] {
                new Vector3(0f, -1f, 0f),
                new Vector3(1f, 0f, 0f),
                new Vector3(0f, 1f, 0f),
                new Vector3(-1f, 0f, 0f),
            };

            foreach (int size in new[] { 2, 3 }) {
                float k = size * 0.5f;
                for (int rot = 0; rot < 4; rot++) {
                    var draft = new StationEditDraft {
                        Id = "g-lift-" + size + "-" + rot, Type = "lift", X = 4, Y = 4, Z = 0, Rotation = rot,
                        From = new StationPoint(4, 4, 0), To = new StationPoint(4, 4, 5),
                    };
                    draft.Set("size", size.ToString());
                    draft.Set("rises", "[5]");
                    var centerWorld = StationCoordinates.Point(new Vector3(4f + k, 4f + k, 1f));
                    var dirWorld = StationCoordinates.Point(expectedDocFrontDirs[rot]);

                    preview.Show(new StationPlacementPlan { Candidate = draft, Reason = "" });
                    var okArrow = FindArrow(1);
                    Assert.AreEqual("edit escalator arrow", okArrow.Renderer.sharedMaterial.name);
                    AssertPointsAlong(okArrow.WorldVerts, centerWorld, dirWorld, k, "preview size=" + size + " rot=" + rot);
                    Assert.GreaterOrEqual(okArrow.WorldVerts.Min(v => v.y), 1f + 0.09f,
                        "lift arrow must clear raised sidewalk height");

                    preview.Show(new StationPlacementPlan { Candidate = draft, Reason = "blocked" });
                    var badArrow = FindArrow(1);
                    Assert.AreEqual("edit escalator arrow bad", badArrow.Renderer.sharedMaterial.name);
                    AssertPointsAlong(badArrow.WorldVerts, centerWorld, dirWorld, k, "blocked size=" + size + " rot=" + rot);
                }
            }
            preview.ClearAll();

            // Delete-trim preview passes arrowMaterial: null and must omit the direction arrow.
            var trimDraft = new StationEditDraft {
                Id = "trim-lift", Type = "lift", X = 4, Y = 4, Z = 0, Rotation = 0,
                From = new StationPoint(4, 4, 0), To = new StationPoint(4, 4, 5),
            };
            trimDraft.Set("size", "2");
            trimDraft.Set("rises", "[5]");
            var trimRoot = new GameObject("trim-probe");
            var trimMat = new Material(Shader.Find("Universal Render Pipeline/Unlit"));
            try {
                Assert.IsTrue(Metro.App.Views.VerticalModuleViews.TryBuildPreview(
                    StationModulePlacement.ToRecord(trimDraft), host.Index, null, trimRoot.transform,
                    trimMat, out var trimGo, out var trimMeshes, arrowMaterial: null));
                Assert.AreEqual(0, trimGo.GetComponentsInChildren<MeshFilter>(true)
                    .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                    "Lift trim-remove preview must not attach a direction arrow");
                foreach (var m in trimMeshes) UnityEngine.Object.DestroyImmediate(m);
            } finally {
                UnityEngine.Object.DestroyImmediate(trimRoot);
                UnityEngine.Object.DestroyImmediate(trimMat);
            }

            // Placed lifts: front, back, both, none, and exit-attached bay wall exclusion.
            var placedModules = new JArray {
                new JObject {
                    ["id"] = "lift-front", ["type"] = "lift", ["x"] = 4, ["y"] = 4, ["z"] = 0, ["rot"] = 1,
                    ["from"] = new JObject { ["x"] = 4, ["y"] = 4, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 4, ["y"] = 4, ["z"] = 5 },
                    ["cfg"] = new JObject { ["size"] = 2, ["rises"] = new JArray(5) },
                },
                new JObject {
                    ["id"] = "lift-both", ["type"] = "lift", ["x"] = 8, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 8, ["y"] = 4, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 8, ["y"] = 4, ["z"] = 5 },
                    ["cfg"] = new JObject {
                        ["size"] = 2, ["rises"] = new JArray(5),
                        ["doors"] = new JObject { ["0"] = "both" },
                    },
                },
                new JObject {
                    ["id"] = "lift-none", ["type"] = "lift", ["x"] = 12, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 12, ["y"] = 4, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 12, ["y"] = 4, ["z"] = 5 },
                    ["cfg"] = new JObject {
                        ["size"] = 2, ["rises"] = new JArray(5),
                        ["doors"] = new JObject { ["0"] = "none" },
                    },
                },
                new JObject {
                    ["id"] = "exit-attached", ["type"] = "exit", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["covered"] = true, ["bays"] = 2 },
                },
            };
            LoadStation(FloorStationJson(minX: -8, maxX: 18, minY: -8, maxY: 18, floorZ: 0, modules: placedModules), activeLevel: 0);
            preview = StationEditHost.Ensure().Preview;
            Assert.IsTrue(host.Index.TryGetModule("lift-front", out var liftFront));
            Assert.IsTrue(host.Index.TryGetModule("lift-both", out var liftBoth));
            Assert.IsTrue(host.Index.TryGetModule("lift-none", out var liftNone));

            preview.Hover(liftFront);
            var hoverArrow = FindArrow(1);
            Assert.AreEqual("edit escalator arrow", hoverArrow.Renderer.sharedMaterial.name);
            AssertPointsAlong(hoverArrow.WorldVerts, StationCoordinates.Point(new Vector3(5f, 5f, 1f)),
                StationCoordinates.Point(expectedDocFrontDirs[1]), 1f, "hover placed lift rot=1");

            preview.ClearHover();
            Assert.AreEqual(0, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"));

            preview.Select(liftBoth);
            var bothArrow = FindArrow(2);
            var bothCenter = StationCoordinates.Point(new Vector3(9f, 5f, 1f));
            AssertPointsAlong(bothArrow.WorldVerts.Where(v => v.z < bothCenter.z).ToArray(),
                bothCenter, StationCoordinates.Point(new Vector3(0f, -1f, 0f)), 1f, "selected both-door front");
            AssertPointsAlong(bothArrow.WorldVerts.Where(v => v.z > bothCenter.z).ToArray(),
                bothCenter, StationCoordinates.Point(new Vector3(0f, 1f, 0f)), 1f, "selected both-door back");

            preview.Hover(liftBoth);
            Assert.AreEqual(1, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "Hovering an already-selected lift must not duplicate the direction arrow");

            preview.Select(liftNone);
            Assert.AreEqual(0, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "A lift with doors=none must not show a direction arrow");
            preview.ClearSelection();
            preview.ClearHover();

            // Exit-attached lift preview on +x side of exit (rot=0): rot=1 has front=(+1,0) outward and back=(-1,0) into hall.
            var attachedDraft = new StationEditDraft {
                Id = "g-lift-exit", Type = "lift", X = 3, Y = 1, Z = 0, Rotation = 1,
                From = new StationPoint(3, 1, 0), To = new StationPoint(3, 1, 5),
            };
            attachedDraft.Set("size", "2");
            attachedDraft.Set("rises", "[5]");
            attachedDraft.Set("exitId", "exit-attached");
            attachedDraft.Set("doors", "{\"0\":\"both\"}");
            preview.Show(new StationPlacementPlan { Candidate = attachedDraft, Reason = "" });
            var exitArrow = FindArrow(1);
            AssertPointsAlong(exitArrow.WorldVerts, StationCoordinates.Point(new Vector3(4f, 2f, 1f)),
                StationCoordinates.Point(new Vector3(1f, 0f, 0f)), 1f, "exit-attached lift excludes shared hall wall");
            preview.ClearAll();
        }

        [Test]
        public void DisplayPreviewsShowViewingFaceDirectionArrows() {
            LoadStation(FloorStationJson(minX: -4, maxX: 12, minY: -4, maxY: 12, floorZ: 0, ceilingZ: 4), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            (MeshFilter Filter, MeshRenderer Renderer, Vector3[] LocalVerts, Vector3[] WorldVerts)[] FindArrows() {
                return preview.GetComponentsInChildren<MeshFilter>(false)
                    .Where(f => f != null && f.gameObject.name == "preview-direction-arrow" && f.sharedMesh != null)
                    .Select(f => {
                        var mesh = f.sharedMesh;
                        var local = mesh.vertices;
                        var world = local.Select(v => f.transform.TransformPoint(v)).ToArray();
                        return (f, f.GetComponent<MeshRenderer>(), local, world);
                    })
                    .ToArray();
            }

            static float SignedVolume(Mesh mesh) {
                var v = mesh.vertices;
                var t = mesh.triangles;
                double vol = 0;
                for (int i = 0; i < t.Length; i += 3) {
                    vol += Vector3.Dot(v[t[i]], Vector3.Cross(v[t[i + 1]], v[t[i + 2]])) / 6.0;
                }
                return (float)vol;
            }

            // 1. Single TV: one arrow pointing outward along local -Z (green when ok, red when blocked).
            var tvDraft = new StationEditDraft { Id = "g-tv", Type = "tv", X = 4, Y = 4, Z = 0, Rotation = 0 };
            preview.Show(new StationPlacementPlan { Candidate = tvDraft, Reason = "" });
            var tvArrows = FindArrows();
            Assert.AreEqual(1, tvArrows.Length, "Single TV preview must attach one direction arrow");
            Assert.AreEqual("edit escalator arrow", tvArrows[0].Renderer.sharedMaterial.name);
            Assert.AreEqual(42, tvArrows[0].Filter.sharedMesh.vertexCount, "One arrow = 24 box + 18 pyramid vertices");
            Assert.Greater(SignedVolume(tvArrows[0].Filter.sharedMesh), 0f, "TV arrow must be outward-wound");
            Assert.Less(tvArrows[0].LocalVerts.Min(v => v.z), -0.45f, "Single TV arrow must point out of local -Z");
            Assert.Less(tvArrows[0].LocalVerts.Max(v => v.z), 0f, "Single TV arrow must stay on the -Z front side");

            preview.Show(new StationPlacementPlan { Candidate = tvDraft, Reason = "blocked" });
            tvArrows = FindArrows();
            Assert.AreEqual(1, tvArrows.Length);
            Assert.AreEqual("edit escalator arrow bad", tvArrows[0].Renderer.sharedMaterial.name);

            // 2. Double-sided TV (OppositeTv): two opposing arrows pointing out of both faces.
            var tvFront = new StationEditDraft { Id = "g-tv-a", Type = "tv", X = 4, Y = 4, Z = 0, Rotation = 0 };
            var tvBack = new StationEditDraft { Id = "g-tv-b", Type = "tv", X = 4, Y = 4, Z = 0, Rotation = 2 };
            preview.Show(new StationPlacementPlan { Candidate = tvFront, OppositeTv = tvBack, Reason = "" });
            var dblArrows = FindArrows();
            Assert.AreEqual(2, dblArrows.Length, "Double-sided TV preview must attach arrows on both faces");
            float cellWorldZ = StationCoordinates.CellCenter(4, 4, 0).z;
            Assert.IsTrue(dblArrows.Any(a => a.WorldVerts.Min(v => v.z) < cellWorldZ - 0.45f),
                "Double-sided TV must have an arrow pointing -Z");
            Assert.IsTrue(dblArrows.Any(a => a.WorldVerts.Max(v => v.z) > cellWorldZ + 0.45f),
                "Double-sided TV must have an arrow pointing +Z");

            // 3. Ceiling monitor: one arrow pointing outward along local -Z.
            var monCeil = new StationEditDraft { Id = "g-mon-c", Type = "monitor", X = 4, Y = 4, Z = 0, Rotation = 0 };
            monCeil.Set("mount", "ceiling");
            preview.Show(new StationPlacementPlan { Candidate = monCeil, Reason = "" });
            var monCeilArrows = FindArrows();
            Assert.AreEqual(1, monCeilArrows.Length, "Ceiling monitor preview must attach one direction arrow");
            Assert.AreEqual("edit escalator arrow", monCeilArrows[0].Renderer.sharedMaterial.name);
            Assert.Greater(SignedVolume(monCeilArrows[0].Filter.sharedMesh), 0f);
            Assert.Less(monCeilArrows[0].LocalVerts.Min(v => v.z), -0.45f, "Ceiling monitor arrow must point out of local -Z");
            Assert.Less(monCeilArrows[0].LocalVerts.Max(v => v.z), 0f, "Ceiling monitor arrow must stay on -Z side");

            // 4. Wall monitor: one arrow pointing outward along local +Z (into the room).
            var monWall = new StationEditDraft { Id = "g-mon-w", Type = "monitor", X = 4, Y = 4, Z = 0, Rotation = 0 };
            monWall.Set("mount", "wall");
            preview.Show(new StationPlacementPlan { Candidate = monWall, Reason = "" });
            var monWallArrows = FindArrows();
            Assert.AreEqual(1, monWallArrows.Length, "Wall monitor preview must attach one direction arrow");
            Assert.AreEqual("edit escalator arrow", monWallArrows[0].Renderer.sharedMaterial.name);
            Assert.Greater(SignedVolume(monWallArrows[0].Filter.sharedMesh), 0f);
            Assert.Greater(monWallArrows[0].LocalVerts.Max(v => v.z), 0.25f, "Wall monitor arrow must point out of local +Z");
            Assert.Greater(monWallArrows[0].LocalVerts.Min(v => v.z), -0.35f, "Wall monitor arrow must start in front of wall face");

            // 5. Analog clock: double-sided, two opposing arrows pointing out of -Z and +Z.
            var clockAnalog = new StationEditDraft { Id = "g-clk-a", Type = "clock", X = 4, Y = 4, Z = 0, Rotation = 0 };
            preview.Show(new StationPlacementPlan { Candidate = clockAnalog, Reason = "" });
            var clkAnalogArrows = FindArrows();
            Assert.AreEqual(1, clkAnalogArrows.Length, "Analog clock preview attaches one combined double-sided arrow mesh");
            Assert.AreEqual(84, clkAnalogArrows[0].Filter.sharedMesh.vertexCount, "Two arrows = 84 vertices");
            Assert.Greater(SignedVolume(clkAnalogArrows[0].Filter.sharedMesh), 0f);
            Assert.Less(clkAnalogArrows[0].LocalVerts.Min(v => v.z), -0.40f, "Analog clock must point out of local -Z");
            Assert.Greater(clkAnalogArrows[0].LocalVerts.Max(v => v.z), 0.40f, "Analog clock must point out of local +Z");

            // 6. Digital clock: double-sided, two opposing arrows pointing out of -Z and +Z.
            var clockDigital = new StationEditDraft { Id = "g-clk-d", Type = "clock", X = 4, Y = 4, Z = 0, Rotation = 0 };
            clockDigital.Set("variant", "digital");
            preview.Show(new StationPlacementPlan { Candidate = clockDigital, Reason = "" });
            var clkDigitalArrows = FindArrows();
            Assert.AreEqual(1, clkDigitalArrows.Length, "Digital clock preview attaches one combined double-sided arrow mesh");
            Assert.AreEqual(84, clkDigitalArrows[0].Filter.sharedMesh.vertexCount, "Two arrows = 84 vertices");
            Assert.Greater(SignedVolume(clkDigitalArrows[0].Filter.sharedMesh), 0f);
            Assert.Less(clkDigitalArrows[0].LocalVerts.Min(v => v.z), -0.45f, "Digital clock must point out of local -Z");
            Assert.Greater(clkDigitalArrows[0].LocalVerts.Max(v => v.z), 0.45f, "Digital clock must point out of local +Z");

            preview.ClearAll();
            Assert.AreEqual(0, FindArrows().Length, "ClearAll must remove all preview direction arrows");
        }

        [Test]
        public void CubiclePreviewHoverAndSelectionIncludeDoorDirectionArrowForAllRotations() {
            LoadStation(FloorStationJson(minX: -8, maxX: 18, minY: -8, maxY: 18, floorZ: 0), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            (MeshRenderer Renderer, Mesh Mesh, Vector3[] WorldVerts) FindArrow() {
                var arrows = preview.GetComponentsInChildren<MeshFilter>(false)
                    .Where(f => f != null && f.gameObject.name == "preview-direction-arrow")
                    .ToList();
                Assert.AreEqual(1, arrows.Count, "Expected exactly one preview-direction-arrow child");
                var filter = arrows[0];
                var renderer = filter.GetComponent<MeshRenderer>();
                Assert.IsNotNull(renderer);
                Assert.IsTrue(renderer.enabled);
                Assert.AreEqual(18, filter.sharedMesh.triangles.Length / 3,
                    "Cubicle door-direction arrow must contain 12-tri shaft + 6-tri pyramid head");
                var mtx = filter.transform.localToWorldMatrix;
                var verts = filter.sharedMesh.vertices.Select(v => mtx.MultiplyPoint3x4(v)).ToArray();
                return (renderer, filter.sharedMesh, verts);
            }

            void AssertPointsAlong(Vector3[] worldVerts, Vector3 centerWorld, Vector3 expectedOutwardWorld, string label) {
                var dir = expectedOutwardWorld.normalized;
                float minProj = worldVerts.Min(v => Vector3.Dot(v - centerWorld, dir));
                float maxProj = worldVerts.Max(v => Vector3.Dot(v - centerWorld, dir));
                Assert.Greater(minProj, 0.58f, label + ": arrow clears cubicle door face");
                Assert.Less(maxProj, 1.35f, label + ": arrow fits within 1 m approach cell");
                Assert.Greater(maxProj - minProj, 0.60f, label + ": full shaft + head length");
                var tipVerts = worldVerts.Where(v => Vector3.Dot(v - centerWorld, dir) >= maxProj - 0.01f).ToArray();
                var tipCenter = tipVerts.Aggregate(Vector3.zero, (a, b) => a + b) / tipVerts.Length;
                Assert.Less(tipVerts.Max(v => Vector3.Distance(v, tipCenter)), 0.01f, label + ": forward apex");
                var tailVerts = worldVerts.Where(v => Vector3.Dot(v - centerWorld, dir) <= minProj + 0.01f).ToArray();
                var tailCenter = tailVerts.Aggregate(Vector3.zero, (a, b) => a + b) / tailVerts.Length;
                Assert.Greater(tailVerts.Max(v => Vector3.Distance(v, tailCenter)), 0.06f, label + ": rear tail");
            }

            var expectedDocFrontDirs = new[] {
                new Vector3(0f, -1f, 0f),
                new Vector3(1f, 0f, 0f),
                new Vector3(0f, 1f, 0f),
                new Vector3(-1f, 0f, 0f),
            };

            foreach (string variant in new[] { "", "toilet" }) {
                for (int rot = 0; rot < 4; rot++) {
                    var draft = new StationEditDraft {
                        Id = "g-cub-" + variant + "-" + rot, Type = "cubicle", X = 4, Y = 4, Z = 0, Rotation = rot,
                    };
                    if (variant.Length > 0) draft.Set("variant", variant);
                    var centerWorld = StationCoordinates.Point(new Vector3(4.5f, 4.5f, 1f));
                    var dirWorld = StationCoordinates.Point(expectedDocFrontDirs[rot]);

                    preview.Show(new StationPlacementPlan { Candidate = draft, Reason = "" });
                    var okArrow = FindArrow();
                    Assert.AreEqual("edit escalator arrow", okArrow.Renderer.sharedMaterial.name);
                    AssertPointsAlong(okArrow.WorldVerts, centerWorld, dirWorld, "preview variant=" + variant + " rot=" + rot);
                    Assert.GreaterOrEqual(okArrow.WorldVerts.Min(v => v.y), 1f + 0.10f,
                        "cubicle arrow must clear raised sidewalk height");

                    preview.Show(new StationPlacementPlan { Candidate = draft, Reason = "blocked" });
                    var badArrow = FindArrow();
                    Assert.AreEqual("edit escalator arrow bad", badArrow.Renderer.sharedMaterial.name);
                    AssertPointsAlong(badArrow.WorldVerts, centerWorld, dirWorld, "blocked variant=" + variant + " rot=" + rot);
                }
            }
            preview.ClearAll();

            // Placed cubicle hover & selection overlays.
            var placedModules = new JArray {
                new JObject {
                    ["id"] = "placed-cub-rot2", ["type"] = "cubicle", ["x"] = 4, ["y"] = 4, ["z"] = 0, ["rot"] = 2,
                    ["cfg"] = new JObject(),
                },
                new JObject {
                    ["id"] = "placed-toilet-rot1", ["type"] = "cubicle", ["x"] = 8, ["y"] = 4, ["z"] = 0, ["rot"] = 1,
                    ["cfg"] = new JObject { ["variant"] = "toilet" },
                },
            };
            LoadStation(FloorStationJson(minX: -8, maxX: 18, minY: -8, maxY: 18, floorZ: 0, modules: placedModules), activeLevel: 0);
            preview = StationEditHost.Ensure().Preview;
            Assert.IsTrue(host.Index.TryGetModule("placed-cub-rot2", out var placedCub));
            Assert.IsTrue(host.Index.TryGetModule("placed-toilet-rot1", out var placedToilet));

            preview.Hover(placedCub);
            var hoverArrow = FindArrow();
            Assert.AreEqual("edit escalator arrow", hoverArrow.Renderer.sharedMaterial.name);
            AssertPointsAlong(hoverArrow.WorldVerts,
                StationCoordinates.Point(new Vector3(4.5f, 4.5f, 1f)),
                StationCoordinates.Point(expectedDocFrontDirs[2]),
                "hovered placed cubicle rot=2");

            preview.ClearHover();
            Assert.AreEqual(0, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "ClearHover must remove cubicle arrow");

            preview.Select(placedToilet);
            var selArrow = FindArrow();
            AssertPointsAlong(selArrow.WorldVerts,
                StationCoordinates.Point(new Vector3(8.5f, 4.5f, 1f)),
                StationCoordinates.Point(expectedDocFrontDirs[1]),
                "selected placed standalone toilet rot=1");

            preview.Hover(placedToilet);
            Assert.AreEqual(1, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "Hovering an already-selected cubicle must not duplicate the direction arrow");

            preview.ClearSelection();
            preview.ClearHover();
            Assert.AreEqual(0, preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow"),
                "Clearing selection and hover must remove cubicle arrow");
        }

        [Test]
        public void DirectionalGatePreviewHoverAndSelectionShowGreenArrowOnlyForOneWayLanes() {
            LoadStation(FloorStationJson(minX: -8, maxX: 18, minY: -8, maxY: 18, floorZ: 0), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            int ArrowCount() => preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow");

            // Default two-way lane and fence gate omit the single-direction arrow.
            var twoWay = new StationEditDraft { Id = "g-both", Type = "gate", X = 4, Y = 4, Z = 0, Rotation = 0 };
            twoWay.Set("dir", "both");
            twoWay.Set("door", "lane");
            preview.Show(new StationPlacementPlan { Candidate = twoWay, Reason = "" });
            Assert.AreEqual(0, ArrowCount(), "Two-way gate preview must not show a one-way arrow");

            var fenceGate = new StationEditDraft { Id = "g-fence", Type = "gate", X = 4, Y = 4, Z = 0, Rotation = 0 };
            fenceGate.Set("dir", "in");
            fenceGate.Set("door", "fence");
            preview.Show(new StationPlacementPlan { Candidate = fenceGate, Reason = "" });
            Assert.AreEqual(0, ArrowCount(), "Fence gate preview must not show a one-way arrow");

            var forwardDocDirs = new[] {
                new Vector3(0f, 1f, 0f),
                new Vector3(-1f, 0f, 0f),
                new Vector3(0f, -1f, 0f),
                new Vector3(1f, 0f, 0f),
            };
            foreach (string dir in new[] { "in", "out" }) {
                float sign = dir == "out" ? -1f : 1f;
                for (int rot = 0; rot < 4; rot++) {
                    var draft = new StationEditDraft { Id = "g-" + dir + "-" + rot, Type = "gate", X = 4, Y = 4, Z = 0, Rotation = rot };
                    draft.Set("dir", dir);
                    draft.Set("door", "lane");
                    preview.Show(new StationPlacementPlan { Candidate = draft, Reason = "" });
                    Assert.AreEqual(1, ArrowCount(), $"Expected one arrow for dir={dir} rot={rot}");
                    var filter = preview.GetComponentsInChildren<MeshFilter>(false)
                        .First(f => f != null && f.gameObject.name == "preview-direction-arrow");
                    var renderer = filter.GetComponent<MeshRenderer>();
                    Assert.AreEqual("edit escalator arrow", renderer.sharedMaterial.name);
                    var mtx = filter.transform.localToWorldMatrix;
                    var worldVerts = filter.sharedMesh.vertices.Select(v => mtx.MultiplyPoint3x4(v)).ToArray();
                    var expectedDir = StationCoordinates.Point(forwardDocDirs[rot] * sign).normalized;
                    var centerWorld = StationCoordinates.Point(new Vector3(4.5f, 4.5f, 1f));
                    float maxProj = worldVerts.Max(v => Vector3.Dot(v - centerWorld, expectedDir));
                    float minProj = worldVerts.Min(v => Vector3.Dot(v - centerWorld, expectedDir));
                    var tipVerts = worldVerts.Where(v => Vector3.Dot(v - centerWorld, expectedDir) >= maxProj - 0.01f).ToArray();
                    var tipCenter = tipVerts.Aggregate(Vector3.zero, (a, b) => a + b) / tipVerts.Length;
                    Assert.Less(tipVerts.Max(v => Vector3.Distance(v, tipCenter)), 0.01f, $"Apex must point along dir={dir} rot={rot}");
                    Assert.Greater(maxProj - minProj, 0.85f, $"Full arrow span for dir={dir} rot={rot}");
                }
            }

            // Placed directional gate hover & selection overlays.
            var placedModules = new JArray {
                new JObject {
                    ["id"] = "placed-gate-in", ["type"] = "gate", ["x"] = 4, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["dir"] = "in", ["door"] = "lane" },
                },
                new JObject {
                    ["id"] = "placed-gate-both", ["type"] = "gate", ["x"] = 6, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["dir"] = "both", ["door"] = "lane" },
                },
            };
            LoadStation(FloorStationJson(minX: -8, maxX: 18, minY: -8, maxY: 18, floorZ: 0, modules: placedModules), activeLevel: 0);
            preview = StationEditHost.Ensure().Preview;
            Assert.IsTrue(host.Index.TryGetModule("placed-gate-in", out var placedIn));
            Assert.IsTrue(host.Index.TryGetModule("placed-gate-both", out var placedBoth));

            preview.Hover(placedBoth);
            Assert.AreEqual(0, ArrowCount(), "Hovering a two-way gate must not draw a one-way arrow");
            preview.Hover(placedIn);
            Assert.AreEqual(1, ArrowCount(), "Hovering a one-way gate must draw its direction arrow");
            preview.ClearHover();
            Assert.AreEqual(0, ArrowCount());
            preview.Select(placedIn);
            Assert.AreEqual(1, ArrowCount(), "Selecting a one-way gate must draw its direction arrow");
            preview.ClearSelection();
            Assert.AreEqual(0, ArrowCount());
        }

        [Test]
        public void PrefabPlacementPreviewPreservesPerPartMaterialsAndDetail() {
            LoadStation(FloorStationJson(minX: -6, maxX: 14, minY: -6, maxY: 14, floorZ: 0), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            var vending = new StationEditDraft { Id = "g-vending", Type = "vending", X = 4, Y = 4, Z = 0, Rotation = 0 };
            preview.Show(new StationPlacementPlan { Candidate = vending, Reason = "" });

            var okMats = preview.GetComponentsInChildren<Renderer>(false)
                .Where(r => r != null && r.gameObject.name != "preview-direction-arrow")
                .SelectMany(r => r.sharedMaterials)
                .Where(m => m != null)
                .Distinct()
                .ToArray();

            Assert.Greater(okMats.Length, 1,
                "Vending machine preview must preserve distinct per-part materials instead of collapsing to one flat blue material");
            Assert.IsTrue(okMats.All(m => m.name.EndsWith(" (preview ok)", StringComparison.Ordinal)),
                "Every prefab preview material should be a cached per-source preview clone");
            Assert.IsTrue(okMats.Any(m => m.renderQueue == (int)UnityEngine.Rendering.RenderQueue.Transparent &&
                (!m.HasProperty("_ZWrite") || m.GetFloat("_ZWrite") > 0.5f)),
                "Opaque-source preview parts should write depth at Transparent queue to prevent backface/interior muddying");
            Assert.IsTrue(okMats.Any(m =>
                (m.HasProperty("_BaseColor") && m.GetColor("_BaseColor").a < 0.5f) ||
                (m.HasProperty("baseColorFactor") && m.GetColor("baseColorFactor").a < 0.5f)),
                "Already-transparent glass panes on vending previews should remain clearer than solid chassis parts");

            // Blocked preview switches to distinct red-tinted per-part clones without overwriting valid cache.
            preview.Show(new StationPlacementPlan { Candidate = vending, Reason = "occupied" });
            var badMats = preview.GetComponentsInChildren<Renderer>(false)
                .Where(r => r != null && r.gameObject.name != "preview-direction-arrow")
                .SelectMany(r => r.sharedMaterials)
                .Where(m => m != null)
                .Distinct()
                .ToArray();
            Assert.Greater(badMats.Length, 1, "Blocked vending preview must still preserve distinct per-part materials");
            Assert.IsTrue(badMats.All(m => m.name.EndsWith(" (preview bad)", StringComparison.Ordinal)),
                "Blocked prefab preview materials should use distinct bad preview clones");

            // Prefab-backed fare gate opening also preserves per-part materials.
            var gate = new StationEditDraft { Id = "g-gate-mat", Type = "gate", X = 6, Y = 4, Z = 0, Rotation = 0 };
            gate.Set("door", "lane");
            preview.Show(new StationPlacementPlan { Candidate = gate, Reason = "" });
            var gateMats = preview.GetComponentsInChildren<Renderer>(false)
                .Where(r => r != null && r.gameObject.name != "preview-direction-arrow")
                .SelectMany(r => r.sharedMaterials)
                .Where(m => m != null)
                .Distinct()
                .ToArray();
            Assert.Greater(gateMats.Length, 1,
                "Gate preview must preserve distinct prefab materials instead of flattening to one blue material");

            preview.ClearAll();
        }

        [Test]
        public void FacePaintPreviewHugsHalfWallCornerCutAndWedgeSurfaces() {
            var cells = new JArray();
            for (int x = 0; x <= 6; x++) {
                for (int y = 0; y <= 4; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                }
            }
            void AddCutWall(int x, int y, params string[] tags) {
                var arr = new JArray { "wall" };
                for (int i = 0; i < tags.Length; i++) arr.Add(tags[i]);
                cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 1, ["fill"] = "solid", ["tags"] = arr });
            }
            AddCutWall(1, 2, "half-wall:n");
            AddCutWall(2, 2, "half-wall:s");
            AddCutWall(3, 2, "half-wall:e");
            AddCutWall(4, 2, "half-wall:w");
            AddCutWall(5, 2, "half-corner:n");
            AddCutWall(6, 2, "half-wall:n", "half-corner:w");
            AddCutWall(1, 3, "tri-upper:n");

            var station = new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "half-wall-paint-preview",
                ["city"] = "shanghai",
                ["seed"] = 13,
                ["storeyHeight"] = 5,
                ["levelBase"] = 0,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = new JArray(),
                    ["lines"] = new JArray(),
                },
            };
            LoadStation(station.ToString(Newtonsoft.Json.Formatting.None), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            Bounds[] ShowAndMeasure(StationCellKey cell, StationFace face) {
                var paint = new StationPaintPreview { Anchor = cell, Face = face, Mode = "single", Finish = "wall.enamel" };
                paint.Cells.Add(cell);
                preview.ShowFaces(paint);
                return preview.GetComponentsInChildren<MeshRenderer>(false)
                    .Where(r => r != null && r.enabled && r.gameObject.activeInHierarchy)
                    .Select(r => r.bounds)
                    .ToArray();
            }

            // Document (x, y, z) maps to Unity world (x, z, y).
            // half-wall:n at (1, 2, 1) spans x:[1,2], y:[2.5,3], z:[1,2] -> inner face S sits at world z = 2.48..2.50.
            var hwNInner = ShowAndMeasure(new StationCellKey(1, 2, 1), StationFace.S);
            Assert.AreEqual(1, hwNInner.Length);
            Assert.AreEqual(2.49f, hwNInner[0].center.z, 1e-3f, "half-wall:n inner S face must hug y=2.5, not cell boundary y=2.0");
            Assert.AreEqual(0.02f, hwNInner[0].size.z, 1e-3f);
            Assert.AreEqual(1f, hwNInner[0].size.x, 1e-3f);

            // half-wall:n east end spans only y:[2.5,3] (depth 0.5 m), not full 1.0 m.
            var hwNEnd = ShowAndMeasure(new StationCellKey(1, 2, 1), StationFace.E);
            Assert.AreEqual(1, hwNEnd.Length);
            Assert.AreEqual(2.75f, hwNEnd[0].center.z, 1e-3f, "half-wall:n end face must span only the north 0.5 m panel");
            Assert.AreEqual(0.5f, hwNEnd[0].size.z, 1e-3f);
            Assert.AreEqual(2.01f, hwNEnd[0].center.x, 1e-3f);

            // half-wall:s at (2, 2, 1) spans y:[2,2.5] -> inner face N sits at world z = 2.50..2.52.
            var hwSInner = ShowAndMeasure(new StationCellKey(2, 2, 1), StationFace.N);
            Assert.AreEqual(1, hwSInner.Length);
            Assert.AreEqual(2.51f, hwSInner[0].center.z, 1e-3f, "half-wall:s inner N face must hug y=2.5");

            // half-wall:e at (3, 2, 1) spans x:[3.5,4] -> inner face W sits at world x = 3.48..3.50.
            var hwEInner = ShowAndMeasure(new StationCellKey(3, 2, 1), StationFace.W);
            Assert.AreEqual(1, hwEInner.Length);
            Assert.AreEqual(3.49f, hwEInner[0].center.x, 1e-3f, "half-wall:e inner W face must hug x=3.5");

            // half-wall:w at (4, 2, 1) spans x:[4,4.5] -> inner face E sits at world x = 4.50..4.52.
            var hwWInner = ShowAndMeasure(new StationCellKey(4, 2, 1), StationFace.E);
            Assert.AreEqual(1, hwWInner.Length);
            Assert.AreEqual(4.51f, hwWInner[0].center.x, 1e-3f, "half-wall:w inner E face must hug x=4.5");

            // half-corner:n at (5, 2, 1) spans x:[5,5.5], y:[2.5,3] -> inner S face hugs y=2.5 and spans x=0.5 m.
            var cornerS = ShowAndMeasure(new StationCellKey(5, 2, 1), StationFace.S);
            Assert.AreEqual(1, cornerS.Length);
            Assert.AreEqual(5.25f, cornerS[0].center.x, 1e-3f);
            Assert.AreEqual(0.5f, cornerS[0].size.x, 1e-3f);
            Assert.AreEqual(2.49f, cornerS[0].center.z, 1e-3f);

            // Compound L-cut at (6, 2, 1) has N, E, W quarters solid (SE empty): E face has both outer N half (x=7.01) and inner SW half (x=6.51).
            var cutE = ShowAndMeasure(new StationCellKey(6, 2, 1), StationFace.E);
            Assert.AreEqual(2, cutE.Length, "Compound L-cut E face should draw both outer and inner half-cell quads");
            Assert.IsTrue(cutE.Any(b => Mathf.Abs(b.center.x - 7.01f) < 1e-3f && Mathf.Abs(b.center.z - 2.75f) < 1e-3f && Mathf.Abs(b.size.z - 0.5f) < 1e-3f));
            Assert.IsTrue(cutE.Any(b => Mathf.Abs(b.center.x - 6.51f) < 1e-3f && Mathf.Abs(b.center.z - 2.25f) < 1e-3f && Mathf.Abs(b.size.z - 0.5f) < 1e-3f));

            // Upper wedge tri-upper:n at (1, 3, 1) slope face (Top) spans y:[1,2] in Unity world (z: 1..2 in doc) diagonally instead of a flat top slab.
            var wedgeSlope = ShowAndMeasure(new StationCellKey(1, 3, 1), StationFace.Top);
            Assert.AreEqual(1, wedgeSlope.Length);
            Assert.AreEqual(1.0f, wedgeSlope[0].size.y, 0.02f, "Upper wedge slope preview must span full 1 m vertical diagonal");

            preview.ClearAll();
        }

        [Test]
        public void BulletCameraPreviewShowsViewingDirectionArrowOnlyForBulletVariant() {
            LoadStation(FloorStationJson(minX: -8, maxX: 18, minY: -8, maxY: 18, floorZ: 0), activeLevel: 0);
            var preview = StationEditHost.Ensure().Preview;

            int ArrowCount() => preview.GetComponentsInChildren<MeshFilter>(false)
                .Count(f => f != null && f.gameObject.name == "preview-direction-arrow");

            foreach (var variant in new[] { "ptz", "dome", "post" }) {
                var nonBullet = new StationEditDraft { Id = "cam-" + variant, Type = "cctv", X = 4, Y = 4, Z = 0, Rotation = 0 };
                nonBullet.Set("variant", variant);
                preview.Show(new StationPlacementPlan { Candidate = nonBullet, Reason = "" });
                Assert.AreEqual(0, ArrowCount(), $"Non-bullet CCTV variant '{variant}' must not show a directional arrow");
            }

            var expectedDocDirs = new[] {
                new Vector3(0f, -1f, 0f),
                new Vector3(1f, 0f, 0f),
                new Vector3(0f, 1f, 0f),
                new Vector3(-1f, 0f, 0f),
            };
            for (int rot = 0; rot < 4; rot++) {
                var draft = new StationEditDraft { Id = "cam-bullet-" + rot, Type = "cctv", X = 4, Y = 4, Z = 0, Rotation = rot };
                draft.Set("variant", "bullet");
                preview.Show(new StationPlacementPlan { Candidate = draft, Reason = "" });
                Assert.AreEqual(1, ArrowCount(), $"Expected one preview arrow for bullet camera rot={rot}");
                var filter = preview.GetComponentsInChildren<MeshFilter>(false)
                    .First(f => f != null && f.gameObject.name == "preview-direction-arrow");
                var renderer = filter.GetComponent<MeshRenderer>();
                Assert.AreEqual("edit escalator arrow", renderer.sharedMaterial.name);
                var mtx = filter.transform.localToWorldMatrix;
                var worldVerts = filter.sharedMesh.vertices.Select(v => mtx.MultiplyPoint3x4(v)).ToArray();
                var expectedDir = StationCoordinates.Point(expectedDocDirs[rot]).normalized;
                var centerWorld = StationCoordinates.Point(new Vector3(4.5f, 4.5f, 1f));
                float maxProj = worldVerts.Max(v => Vector3.Dot(v - centerWorld, expectedDir));
                float minProj = worldVerts.Min(v => Vector3.Dot(v - centerWorld, expectedDir));
                Assert.Greater(minProj, 0.22f, $"bullet cctv rot={rot}: arrow must clear the front hood/lens");
                Assert.Greater(maxProj - minProj, 0.30f, $"bullet cctv rot={rot}: arrow must have shaft + head length");
                var tipVerts = worldVerts.Where(v => Vector3.Dot(v - centerWorld, expectedDir) >= maxProj - 0.01f).ToArray();
                var tipCenter = tipVerts.Aggregate(Vector3.zero, (a, b) => a + b) / tipVerts.Length;
                Assert.Less(tipVerts.Max(v => Vector3.Distance(v, tipCenter)), 0.01f, $"bullet cctv rot={rot}: apex must taper to one point");
            }

            preview.ClearAll();
        }
    }
}

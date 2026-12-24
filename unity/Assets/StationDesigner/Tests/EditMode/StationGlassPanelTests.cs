using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.Tests {
    /// <summary>
    /// Plan 22 §2: curtain walls and the doors fitted into them.
    ///
    /// The promoted `curtain-wall` prefab is one fixed 2 × 4 m panel with an uninterrupted pane,
    /// and it was instanced through the generic catalogue pivot — the panel's own centre — while
    /// the source places a floor-standing curtain on the tile's **leading edge**. Tanwei's
    /// `curtain-wall-434` is a 1 × 4 m panel on the same anchor as `door-glass-1-437`, so the two
    /// came out 0.41 m apart with the door hanging in the air beside the glazing.
    ///
    /// The expectations below are `GlassModel.ts`'s own frame numbers (`GLASS_FRAME`) and
    /// `sim/placement.ts`'s `curtainCornerJoin` / `curtainDoorShare` / `snapDoorToCurtain`.
    /// </summary>
    public sealed class StationGlassPanelTests {
        static Type GlassRuntimeType(string name) => typeof(StationGameHost).Assembly.GetType("Metro.App." + name, true);

        static JObject Module(string id, string type, int x, int y, int z, int w = 1, int rot = 0, JObject cfg = null) =>
            new JObject {
                ["id"] = id, ["type"] = type, ["x"] = x, ["y"] = y, ["z"] = z,
                ["w"] = w, ["rot"] = rot, ["cfg"] = cfg ?? new JObject(),
            };

        static JObject Save(JArray modules, JArray cells = null) => new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["savedAt"] = StationDocumentReader.FixedSavedAt,
            ["name"] = "glass probe", ["city"] = "guangzhou", ["seed"] = 3,
            ["levelBase"] = 0, ["storeyHeight"] = 5,
            ["static"] = new JObject {
                ["cells"] = cells ?? new JArray(),
                ["modules"] = modules,
                ["lines"] = new JArray(),
            },
        };

        static StationReadResult Read(JObject save) =>
            StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("glass probe", ""));

        static RuntimeCatalogue Catalogue() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "runtime catalogue missing: " + RuntimeCatalogue.AssetPath);
            return catalogue;
        }

        static Shader FindShader() =>
            Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Sprites/Default");

        static StationWorldView Build(JObject save, out GameObject root, out StationEquipmentModuleRenderer equipment) {
            var read = Read(save);
            root = new GameObject("glass view probe");
            equipment = new StationEquipmentModuleRenderer();
            var world = new StationWorldView(root.transform, "glass probe",
                new IStationViewRenderer[] { equipment },
                new StationViewAssets { Catalogue = Catalogue(), Shader = FindShader() });
            world.Build(read.Document, read.Index);
            world.Activate();
            return world;
        }

        /// <summary>The vertices of one named generated part, in document axes.</summary>
        static List<Vector3> PartVertices(GameObject view, string name) {
            var filter = view.GetComponentsInChildren<MeshFilter>(true).FirstOrDefault(candidate => candidate.name == name);
            if (!filter || !filter.sharedMesh) return new List<Vector3>();
            return filter.sharedMesh.vertices
                .Select(vertex => StationCoordinates.WorldToDocument(filter.transform.TransformPoint(vertex)))
                .ToList();
        }

        /* -------------------------------------------------------------- parsing */

        [Test]
        public void ThePaletteParserCreatesCurtainWallsAndDoors() {
            Assert.IsTrue(StationModuleFamilies.TryParse("curtain-wall", "", 2, out var curtain),
                "a 玻璃幕墙 palette id is placeable");
            Assert.AreEqual("glass", curtain.Type);
            Assert.AreEqual("2x4", curtain.Variant, "createModule: width 2 is the 2 × 4 m piece");
            Assert.AreEqual(2, curtain.Width);
            Assert.IsTrue(curtain.Centred, "a curtain run grows evenly either side of the pointer");

            Assert.IsTrue(StationModuleFamilies.TryParse("curtain-wall", "", 3, out var wide));
            Assert.AreEqual("3x4", wide.Variant);
            Assert.IsTrue(StationModuleFamilies.TryParse("curtain-wall", "", 1, out var narrow));
            Assert.AreEqual("1x4", narrow.Variant);

            Assert.IsTrue(StationModuleFamilies.TryParse("glass-1x4", "", 0, out var glass));
            Assert.AreEqual("1x4", glass.Variant);
            Assert.AreEqual(1, glass.Width);

            Assert.IsTrue(StationModuleFamilies.TryParse("door-glass-1", "", 0, out var door));
            Assert.AreEqual("door", door.Type);
            Assert.AreEqual("glass-1", door.Variant);
            Assert.AreEqual(1, door.Width);
            Assert.IsTrue(StationModuleFamilies.TryParse("door-steel-2", "", 0, out var pair));
            Assert.AreEqual(2, pair.Width, "a 双开 door asks for two cells");
        }

        /* ------------------------------------------------------------ envelope */

        [Test]
        public void AFloorStandingCurtainReservesItsRotatedEdgeStrip() {
            var read = Read(Save(new JArray {
                Module("curtain-wall-434", "glass", -7, -1, 11, 1, 3, new JObject { ["variant"] = "1x4" }),
            }));
            var record = read.Document.Modules.First(module => module.Id == "curtain-wall-434");
            Assert.IsTrue(StationFootprints.TryClearance(record, out var box, out var reason), reason);
            // rot 3 is the curtain's leading edge on −x: `edgeIn = GLASS_FRAME.depth / 2 − 0.5`
            // = −0.43, so the 0.14 m 3D structural frame sits from x−7.00 to x−6.86.
            Assert.AreEqual(.14f, box.X1 - box.X0, .01, "the 3D frame's own depth, not a wall panel's 0.25 m band");
            Assert.AreEqual(1.0f, box.Y1 - box.Y0, .01, "the run is one cell along its axis");
            Assert.AreEqual(-6.93, (box.X0 + box.X1) * .5, .01, "the pane's plane is the tile's leading edge");
            Assert.AreEqual(12, box.Z0, .01, "the envelope starts at the cell's floor top");
            Assert.AreEqual(16, box.Z1, .01, "a 1 × 4 m panel is four metres tall");
        }

        [Test]
        public void AWallMountedPanelKeepsItsWallStandoff() {
            var read = Read(Save(new JArray {
                Module("glass-2x1", "glass", 3, 4, 6, 2, 0, new JObject { ["variant"] = "2x1" }),
            }));
            var record = read.Document.Modules.First(module => module.Id == "glass-2x1");
            Assert.IsTrue(StationFootprints.TryClearance(record, out var box, out var reason), reason);
            Assert.AreEqual(.25f, box.Y1 - box.Y0, .01, "short cladding keeps the wall panel's band");
            Assert.AreEqual(1, box.Z1 - box.Z0, .01, "a 1 m band of wall");
        }

        /* ------------------------------------------------------------ geometry */

        [TestCase(480, false, 384)]
        [TestCase(1799, false, 1079)]
        [TestCase(3840, false, 1152)]
        [TestCase(480, true, 224)]
        [TestCase(1280, true, 538)]
        [TestCase(3840, true, 640)]
        public void PlanarResolutionScalesWithTheViewportWithinItsPlatformBudget(int width, bool web, int expected) {
            var budget = GlassRuntimeType("StationGlassReflections").GetMethod("PlanarPixelBudget",
                BindingFlags.Static | BindingFlags.NonPublic);
            Assert.AreEqual(expected, budget.Invoke(null, new object[] { width, web }));
        }

        [TestCase(false)]
        [TestCase(true)]
        public void TheCroppedReflectionKeepsAlignmentWithTheOriginalCamera(bool orthographic) {
            var root = new GameObject("reflection projection test");
            try {
                var camera = root.AddComponent<Camera>();
                camera.orthographic = orthographic;
                camera.aspect = 1.6f;
                var rect = Rect.MinMaxRect(.10f, .25f, .55f, .90f);
                var crop = GlassRuntimeType("StationGlassReflections").GetMethod("CropProjection", BindingFlags.Static | BindingFlags.NonPublic);
                var projection = (Matrix4x4)crop.Invoke(null, new object[] { camera, rect, 48f });
                var point = new Vector4(-.8f, 1.15f, -7f, 1f);
                var full = camera.projectionMatrix * point;
                var cropped = projection * point;
                Assert.That(cropped.x / cropped.w * .5f + .5f,
                    Is.EqualTo((full.x / full.w * .5f + .5f - rect.xMin) / rect.width).Within(1e-5f));
                Assert.That(cropped.y / cropped.w * .5f + .5f,
                    Is.EqualTo((full.y / full.w * .5f + .5f - rect.yMin) / rect.height).Within(1e-5f));
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void AGlassPlaneCrossingTheNearClipStillHasVisibleCoverage() {
            var root = new GameObject("reflection near clip test");
            try {
                var camera = root.AddComponent<Camera>();
                camera.nearClipPlane = .3f;
                camera.aspect = 1.6f;
                var project = GlassRuntimeType("StationGlassReflections").GetMethod("TryViewport", BindingFlags.Static | BindingFlags.NonPublic);
                var args = new object[] { camera, new Vector3(.45f, 0f, .45f),
                    new Vector3(0f, 0f, .6f), new Vector3(0f, .32f, 0f), null };
                Assert.IsTrue((bool)project.Invoke(null, args));
                var rect = (Rect)args[4];
                Assert.Greater(rect.width, .03f);
                Assert.That(rect.xMax, Is.EqualTo(1f).Within(1e-5f));
                Assert.IsFalse((bool)project.Invoke(null, new object[] { camera, Vector3.back * 2f,
                    Vector3.right, Vector3.up, null }));
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void ReflectionFrustumKeepsNearbyOffscreenPassengersAvailableForAnimation() {
            var root = new GameObject("reflection crowd culling test");
            var type = GlassRuntimeType("StationGlassScene");
            using var glazing = (IDisposable)Activator.CreateInstance(type);
            try {
                var camera = root.AddComponent<Camera>();
                camera.transform.rotation = Quaternion.LookRotation(Vector3.right);
                type.GetMethod("SetReflectionFrustum").Invoke(glazing, new object[] { camera });
                Assert.IsTrue(KeepsPassenger(9f));
                Assert.IsFalse(KeepsPassenger(-9f));
                Assert.IsFalse(KeepsPassenger(26f));
                type.GetMethod("ClearReflectionFrustum").Invoke(glazing, null);
                Assert.IsFalse(KeepsPassenger(9f));
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }

            bool KeepsPassenger(float x) => (bool)type.GetMethod("KeepsNearbyPassenger")
                .Invoke(glazing, new object[] { new Vector3(x, 0f, 0f) });
        }

        [TestCase("stair-straight", "long")]
        [TestCase("stair-straight", "medium")]
        [TestCase("stair-right90", "long")]
        public void StairBalustradesRegisterSeparatePlanesWithSharedReflectiveGlass(string tool, string length) {
            const string id = "reflective-stair";
            Assert.IsTrue(StationModuleFamilies.TryCreate(new StationPlacementRequest {
                Id = id,
                ToolType = tool,
                RampLengthId = length,
                Hit = new StationPlacementHit(0, 0, -5, 0, 0, -5, true,
                    new StationPoint(.5, .5, -4), 0, new StationPoint(0, 0, 1)),
            }, out var draft, out var reason), reason);
            var stair = Module(id, "stair", draft.X, draft.Y, draft.Z, rot: draft.Rotation, cfg: new JObject {
                ["style"] = draft.Text("style"),
                ["width"] = draft.Number("width"),
                ["flights"] = JArray.Parse(draft.Text("flights")),
            });
            JObject Endpoint(StationPoint p) => new JObject { ["x"] = p.X, ["y"] = p.Y, ["z"] = p.Z };
            stair["from"] = Endpoint(draft.From.Value);
            stair["to"] = Endpoint(draft.To.Value);
            var read = Read(Save(new JArray(stair)));
            var root = new GameObject("stair glass view probe");
            var vertical = new VerticalModuleRenderer();
            var world = new StationWorldView(root.transform, "stair glass probe",
                new IStationViewRenderer[] { vertical }, new StationViewAssets { Catalogue = Catalogue(), Shader = FindShader() });
            try {
                world.Build(read.Document, read.Index);
                world.Activate();
                Assert.IsTrue(world.TryGetModule(id, out var record));
                var view = vertical.Views.Single(candidate => candidate.ModuleId == id);
                Assert.AreEqual(tool == "stair-straight" && length == "long", view.UsedPrefab);
                var scene = typeof(StationWorldView).GetProperty("Glazing", BindingFlags.Instance | BindingFlags.NonPublic)
                    .GetValue(world);
                var panes = ((IEnumerable<Renderer>)GlassRuntimeType("StationGlassScene").GetProperty("Panes").GetValue(scene))
                    .Where(pane => pane.transform.IsChildOf(record.View.transform)).ToArray();
                Assert.That(panes.Length, Is.GreaterThanOrEqualTo(2), "both sides register with the shared reflection pass");
                if (tool == "stair-right90")
                    Assert.That(panes.Count(pane => pane.name.StartsWith("landing-glass-", StringComparison.Ordinal)),
                        Is.GreaterThanOrEqualTo(2), "each balustrade around the turn has its own reflection plane");
                if (tool == "stair-straight" && length == "medium")
                    Assert.AreEqual(2, panes.Length, "each flight side combines its coplanar panels and returns");
                foreach (var pane in panes) {
                    var local = pane.localBounds.size;
                    Assert.That(Mathf.Min(local.x, Mathf.Min(local.y, local.z)), Is.InRange(.024f, .026f), pane.name);
                    var glass = pane.sharedMaterial;
                    Assert.IsTrue(StationGlass.IsTransparent(glass), pane.name);
                    Assert.AreEqual(1f, glass.GetVector("_GlassOptics").w);
                    Assert.AreEqual(3f, glass.GetVector("_FixtureReflection").z);
                    Assert.AreSame(Resources.Load<Texture2D>("StationGlazing/pane"), glass.GetTexture("_BaseMap"));
                }
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void TheGeneratedCurtainStandsOnItsTilesLeadingEdge() {
            var world = Build(Save(new JArray {
                Module("curtain-wall-434", "glass", -7, -1, 11, 1, 3, new JObject { ["variant"] = "1x4" }),
            }), out var root, out var equipment);
            try {
                Assert.IsTrue(world.TryGetModule("curtain-wall-434", out var record), "the curtain is registered");
                Assert.AreEqual("wall-glass", record.Part);
                var bounds = record.Bounds;
                Assert.AreEqual(.14, bounds.X1 - bounds.X0, .02, "the 3D frame's depth across the run");
                Assert.AreEqual(1.0, bounds.Y1 - bounds.Y0, .02, "the run's length");
                Assert.AreEqual(-6.93, (bounds.X0 + bounds.X1) * .5, .02,
                    "the 3D assembly sits on the tile's leading edge, 0.43 m off the cell centre");
                Assert.AreEqual(12, bounds.Z0, .02, "the sill sits on the cell's floor top");
                Assert.AreEqual(16, bounds.Z1, .02, "a 1 × 4 m panel is four metres tall");
                var pane = PartVertices(record.View, "glass-pane");
                Assert.IsNotEmpty(pane, "the generated outer IGU pane is drawn");
                Assert.IsNotEmpty(PartVertices(record.View, "glass-inner"), "the second IGU glass layer & cut edges are drawn");
                Assert.IsNotEmpty(PartVertices(record.View, "glass-gasket"), "EPDM thermal-break gaskets are drawn");
                Assert.IsNotEmpty(PartVertices(record.View, "glass-spacer"), "warm-edge IGU spacer bars are drawn");
                var paneMesh = record.View.transform.Find("glass-pane").GetComponent<MeshFilter>().sharedMesh;
                var paneMaterial = record.View.transform.Find("glass-pane").GetComponent<Renderer>().sharedMaterial;
                Assert.IsTrue(StationGlass.IsTransparent(paneMaterial));
                Assert.AreSame(Resources.Load<Texture2D>("StationGlazing/pane"), paneMaterial.GetTexture("_BaseMap"));
                Assert.AreEqual(3f, paneMaterial.GetVector("_FixtureReflection").z);
                Assert.AreEqual(1f, paneMaterial.GetVector("_GlassOptics").w);
                Assert.That(paneMesh.uv.Max(uv => uv.x), Is.EqualTo(1f).Within(1e-4f), "outer glass pane uses normalized [0..1] UVs without clamping");
                Assert.That(paneMesh.uv.Max(uv => uv.y), Is.EqualTo(1f).Within(1e-4f), "outer glass pane uses normalized [0..1] UVs without clamping");

                // Inner IGU layer clips during reflection capture without creating double-vision reflections.
                var innerMaterial = record.View.transform.Find("glass-inner").GetComponent<Renderer>().sharedMaterial;
                Assert.AreEqual(1f, innerMaterial.GetVector("_GlassOptics").w);
                Assert.Less(innerMaterial.GetVector("_GlassOptics").x, .02f);

                // Structural steel beams & exterior anodized cap use seamless repeating brushed metal & fixture reflections.
                var steelRenderer = record.View.transform.Find("glass-posts").GetComponent<Renderer>();
                var capRenderer = record.View.transform.Find("glass-frame").GetComponent<Renderer>();
                foreach (var metal in new[] { steelRenderer.sharedMaterial, capRenderer.sharedMaterial }) {
                    Assert.AreEqual(4f, metal.GetVector("_FixtureReflection").z, metal.name + " reflects station fixtures as brushed metal");
                    var map = metal.GetTexture("_BaseMap") as Texture2D;
                    Assert.IsNotNull(map, metal.name + " carries the seamless brushed map");
                    Assert.AreEqual(TextureWrapMode.Repeat, map.wrapMode, metal.name + " tiles cleanly along long beams");
                }
                var beamMesh = record.View.transform.Find("glass-posts").GetComponent<MeshFilter>().sharedMesh;
                // A 4 m vertical mullion splits into 3 welded steel segments (more boxes than an unbroken 1x1 frame).
                Assert.Greater(beamMesh.vertexCount, 4 * 24, "long 4 m mullions split at welding gaps into multiple beam segments");
                Assert.AreEqual(12.084, pane.Min(vertex => vertex.z), .03, "the pane bites into the sill gasket above the floor");
                Assert.IsTrue(equipment.GlassNotes.Any(note => note.StartsWith("curtain-wall-434 ", StringComparison.Ordinal) &&
                    note.Contains("mount=floor-edge")), string.Join("; ", equipment.GlassNotes));
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void AFittedDoorCutsTheLowerGlazingAndKeepsTheUpperPane() {
            var withDoor = Build(Save(new JArray {
                Module("curtain-wall-434", "glass", -7, -1, 11, 1, 3, new JObject { ["variant"] = "1x4" }),
                Module("door-glass-1-437", "door", -7, -1, 11, 1, 3, new JObject { ["variant"] = "glass-1" }),
            }), out var root, out var equipment);
            GameObject plainRoot = null;
            StationWorldView plain = null;
            try {
                var cut = PartVertices(withDoor.Records.First(record => record.ModuleId == "curtain-wall-434").View,
                    "glass-pane");
                plain = Build(Save(new JArray {
                    Module("curtain-wall-434", "glass", -7, -1, 11, 1, 3, new JObject { ["variant"] = "1x4" }),
                }), out plainRoot, out _);
                var untouched = PartVertices(plain.Records.First(record => record.ModuleId == "curtain-wall-434").View,
                    "glass-pane");
                Assert.Less(cut.Min(vertex => vertex.z), 16f, "the upper pane starts somewhere below the head");
                // The door is 1.99 m: the lower glazing gives way, so the pane's lowest vertex rises
                // from just above the sill (12.1 m) to the transom (12 + 1.99 + 0.1 ≈ 14.09 m).
                Assert.Greater(cut.Min(vertex => vertex.z), 14f, "the door's opening is glazed out below the transom");
                Assert.Less(untouched.Min(vertex => vertex.z), 12.6f, "the same panel without a door keeps its lower pane");
                Assert.IsTrue(equipment.GlassNotes.Any(note => note.Contains("doors=1")),
                    "the fitted door is recorded: " + string.Join("; ", equipment.GlassNotes));
            } finally {
                withDoor.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
                plain?.Dispose();
                if (plainRoot) UnityEngine.Object.DestroyImmediate(plainRoot);
            }
        }

        [Test]
        public void AJoinedCornerDrawsOneEndPost() {
            // Two floor-standing curtains on one tile, a quarter turn apart: the end post that
            // would project into the other's frame is trimmed (`curtainCornerJoin`), so the corner
            // reads as one joined frame rather than two posts sharing the same space.
            var world = Build(Save(new JArray {
                Module("glass-0", "glass", 0, 0, 6, 2, 0, new JObject { ["variant"] = "2x4" }),
                Module("glass-1", "glass", 0, 0, 6, 2, 1, new JObject { ["variant"] = "2x4" }),
            }), out var root, out var equipment);
            try {
                var notes = string.Join("; ", equipment.GlassNotes);
                Assert.IsTrue(notes.Contains("joined=1"), "one end post is shared at the crossing: " + notes);
                Assert.IsTrue(notes.Contains("joined=0"), "only the trimmed panel loses a post: " + notes);
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        /* --------------------------------------------------------- interaction */

        [Test]
        public void ADoorDroppedOnACurtainSnapsIntoItsRun() {
            var read = Read(Save(new JArray {
                Module("curtain-wall-1", "glass", 0, 0, 0, 3, 0, new JObject { ["variant"] = "3x4" }),
            }));
            var request = new StationPlacementRequest {
                ToolType = "door-glass-2",
                Rotation = 0,
                Hit = StationPlacementHit.FromSurface(new StationPoint(1.5, .5, 1), 0, 0, 1, true),
                TargetModuleId = "curtain-wall-1",
                ModulePoint = new StationPoint(1.5, .5, 0),
            };
            var plan = StationModulePlacement.Resolve(read.Index, request);
            Assert.IsNotNull(plan.Candidate);
            // `snapDoorToCurtain`: the pointer is on the curtain's middle cell, so a 2 m door takes
            // the curtain's own axis and turn and starts on the run cell the snap centres it on.
            Assert.AreEqual(1, plan.Candidate.X);
            Assert.AreEqual(0, plan.Candidate.Y);
            Assert.AreEqual(0, plan.Candidate.Rotation);
            Assert.AreEqual(2, plan.Candidate.Width);
            Assert.IsEmpty(plan.ColliderIds, "a door fitted into a curtain shares its tile: " + string.Join(", ", plan.ColliderIds));
            Assert.IsTrue(plan.Ok, plan.Reason);

            // The clamp: a pointer on the run's last cell cannot push a 2 m door past the end.
            var clamped = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "door-glass-2",
                Rotation = 0,
                Hit = StationPlacementHit.FromSurface(new StationPoint(2.5, .5, 1), 0, 0, 1, true),
                TargetModuleId = "curtain-wall-1",
                ModulePoint = new StationPoint(2.5, .5, 0),
            });
            Assert.AreEqual(1, clamped.Candidate.X, "the door stays inside the curtain's three-cell run");
        }

        [Test]
        public void ADoorOnAnotherStoreyDoesNotSnap() {
            var read = Read(Save(new JArray {
                Module("curtain-wall-1", "glass", 0, 0, 0, 3, 0, new JObject { ["variant"] = "3x4" }),
            }));
            var request = new StationPlacementRequest {
                ToolType = "door-glass-1",
                Rotation = 0,
                Hit = StationPlacementHit.FromSurface(new StationPoint(1.5, .5, 6), 0, 0, 1, true),
                TargetModuleId = "curtain-wall-1",
                ModulePoint = new StationPoint(1.5, .5, 0),
            };
            var plan = StationModulePlacement.Resolve(read.Index, request);
            Assert.IsNotNull(plan.Candidate);
            Assert.AreNotEqual(0, plan.Candidate.Z, "the door keeps the storey it was aimed at");
        }

        [Test]
        public void ACurtainPlacedOverAFittedDoorIsNotACollision() {
            var read = Read(Save(new JArray {
                Module("door-glass-1-437", "door", 0, 0, 0, 1, 0, new JObject { ["variant"] = "glass-1" }),
            }));
            var request = new StationPlacementRequest {
                ToolType = "curtain-wall",
                Width = 1,
                Rotation = 0,
                Hit = StationPlacementHit.FromSurface(new StationPoint(.5, .5, 1), 0, 0, 1, true),
            };
            var plan = StationModulePlacement.Resolve(read.Index, request);
            Assert.AreEqual("glass", plan.Candidate.Type);
            Assert.AreEqual("1x4", plan.Candidate.Text("variant"));
            Assert.IsEmpty(plan.ColliderIds,
                "a curtain and the door fitted into it share their tile: " + string.Join(", ", plan.ColliderIds));
        }

        [Test]
        public void FloorStandingCurtainWallsStackVerticallyIntoFullGrids() {
            var cells = new JArray {
                new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                new JObject { ["x"] = 1, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                new JObject { ["x"] = 2, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                new JObject { ["x"] = 3, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
            };
            var baseModules = new JArray {
                Module("c-0-0", "glass", 0, 0, 0, 2, 0, new JObject { ["variant"] = "2x4" }),
                Module("c-0-1", "glass", 2, 0, 0, 2, 0, new JObject { ["variant"] = "2x4" }),
            };
            var read = Read(Save(baseModules, cells));

            // Floating curtain wall with no lower curtain below is refused.
            var floating = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 0, CurtainHeight = 4,
                Hit = new StationPlacementHit(0, 2, 4, 0, 2, 4, true, new StationPoint(.5, 2.5, 5), 5),
            });
            Assert.IsFalse(floating.Ok);
            Assert.AreEqual("floor", floating.Reason);

            // Stacking directly on top of a lower curtain aligns edge, clamps run, and validates OK.
            var stacked = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 1, CurtainHeight = 4,
                TargetModuleId = "c-0-0",
                Hit = new StationPlacementHit(1, 0, 4, 1, 0, 4, true, new StationPoint(1.4, .01, 5), 5),
            });
            Assert.IsTrue(stacked.Ok, stacked.Reason);
            Assert.AreEqual(0, stacked.Candidate.X);
            Assert.AreEqual(0, stacked.Candidate.Y);
            Assert.AreEqual(4, stacked.Candidate.Z);
            Assert.AreEqual(0, stacked.Candidate.Rotation, "perpendicular stacked curtain snaps to host facing edge");

            var stackedFlipped = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 2, CurtainHeight = 4,
                TargetModuleId = "c-0-0",
                Hit = new StationPlacementHit(1, 0, 4, 1, 0, 4, true, new StationPoint(1.4, .01, 5), 5),
            });
            Assert.IsTrue(stackedFlipped.Ok, stackedFlipped.Reason);
            Assert.AreEqual(1, stackedFlipped.Candidate.X);
            Assert.AreEqual(0, stackedFlipped.Candidate.Y);
            Assert.AreEqual(4, stackedFlipped.Candidate.Z);
            Assert.AreEqual(2, stackedFlipped.Candidate.Rotation, "180° rotated stacked curtain preserves rotation");
            Assert.AreEqual("front", stackedFlipped.Candidate.Text("align"), "180° rotated stacked curtain mirrors edge align");

            // Dragging horizontally along the lower curtain row lays a full upper row in one run.
            var runTemplate = new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 0, CurtainHeight = 4,
                LockStackRotation = true,
            };
            var runPlan = StationModuleRuns.PlanRun(read.Index, runTemplate,
                new StationCellKey(0, 0, 5), new StationCellKey(2, 0, 5), dragging: true, remove: false);
            Assert.IsTrue(runPlan.Ok, runPlan.Reason);
            Assert.AreEqual(2, runPlan.Accepted.Count, "dragging across two lower curtains stacks two upper curtains");
            Assert.IsTrue(runPlan.Accepted.All(d => d.Z == 4 && d.Rotation == 0));

            // Stacked coplanar curtain panels register their outer glass panes for unified planar reflections.
            var gridSave = Save(new JArray {
                Module("c-0-0", "glass", 0, 0, 0, 2, 0, new JObject { ["variant"] = "2x4" }),
                Module("c-0-1", "glass", 2, 0, 0, 2, 0, new JObject { ["variant"] = "2x4" }),
                Module("c-1-0", "glass", 0, 0, 4, 2, 0, new JObject { ["variant"] = "2x4" }),
                Module("c-1-1", "glass", 2, 0, 4, 2, 0, new JObject { ["variant"] = "2x4" }),
            }, cells);
            var world = Build(gridSave, out var root, out _);
            try {
                var scene = typeof(StationWorldView).GetProperty("Glazing", BindingFlags.Instance | BindingFlags.NonPublic)
                    .GetValue(world);
                var panes = ((IEnumerable<Renderer>)GlassRuntimeType("StationGlassScene").GetProperty("Panes").GetValue(scene))
                    .Where(pane => pane.name == "glass-pane").ToArray();
                Assert.AreEqual(4, panes.Length, "all four stacked curtain panels register primary reflective panes");
                var refType = GlassRuntimeType("StationGlassReflections");
                using var reflections = (IDisposable)Activator.CreateInstance(refType);
                var camGo = new GameObject("stacked reflection cam");
                try {
                    var cam = camGo.AddComponent<Camera>();
                    cam.aspect = 1.6f;
                    cam.transform.position = StationCoordinates.Point(new Vector3(2f, -8f, 5f));
                    cam.transform.LookAt(StationCoordinates.Point(new Vector3(2f, 0f, 5f)));
                    var select = refType.GetMethod("SelectPlane", BindingFlags.Instance | BindingFlags.NonPublic);
                    var args = new object[] { scene, cam, 48f, null };
                    Assert.IsTrue((bool)select.Invoke(reflections, args), "stacked grid produces a valid planar reflection candidate");
                } finally {
                    UnityEngine.Object.DestroyImmediate(camGo);
                }
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void StackedCurtainWallsOnSidewalkStayFlushAndVisibleAfterRestoreEditorView() {
            // Reproduces the exact live Unity scenario: side-by-side 2x4 curtain walls standing on
            // raised sidewalk tiles in front of lawn + trees at grade (activeLevel = 0). After
            // leaving the start screen (`RestoreEditorView`), AutoCeiling must be false so stacked
            // upper rows (band 5, band 10) remain visible and pickable for stacking row 3, and
            // every stacked row inherits the +0.10 m sidewalk lift so it sits flush on the lower
            // head rail instead of sinking 10 cm into it.
            var modules = new JArray {
                Module("sw-0", "sidewalk", 0, 0, 0, 1, 0, new JObject { ["variant"] = "standard" }),
                Module("sw-1", "sidewalk", 1, 0, 0, 1, 0, new JObject { ["variant"] = "standard" }),
                Module("sw-2", "sidewalk", 2, 0, 0, 1, 0, new JObject { ["variant"] = "standard" }),
                Module("sw-3", "sidewalk", 3, 0, 0, 1, 0, new JObject { ["variant"] = "standard" }),
                Module("lawn-0", "lawn", 0, 1, 0, 1, 0, new JObject { ["variant"] = "standard" }),
                Module("tree-0", "tree", 0, 1, 0, 1, 0, new JObject { ["variant"] = "oak" }),
                Module("c-0-0", "glass", 0, 0, 0, 2, 0, new JObject { ["variant"] = "2x4" }),
                Module("c-0-1", "glass", 2, 0, 0, 2, 0, new JObject { ["variant"] = "2x4" }),
                Module("c-1-0", "glass", 0, 0, 4, 2, 0, new JObject { ["variant"] = "2x4" }),
                Module("c-2-0", "glass", 0, 0, 8, 2, 0, new JObject { ["variant"] = "2x4" }),
            };
            var world = Build(Save(modules), out var root, out _);
            var rigGo = new GameObject("restore editor view rig");
            try {
                // 1. Row 1 on a raised sidewalk lifts by +0.10 m and shrinks its height to 3.90 m so its
                //    head rail ends at exact integer metre 5.00 m; stacked upper rows stay on exact
                //    integer-metre elevations (5.00..9.00 m, 9.00..13.00 m) with zero drift.
                var lift = StationOutdoorSurfaceLift.ForIndex(world.Index);
                Assert.AreEqual(StationOutdoorSurfaceLift.Height, lift.LiftOf(world.Index.GetModule("c-0-0")), 1e-4f);
                Assert.AreEqual(0f, lift.LiftOf(world.Index.GetModule("c-1-0")), 1e-4f);
                Assert.AreEqual(0f, lift.LiftOf(world.Index.GetModule("c-2-0")), 1e-4f);

                Assert.IsTrue(world.TryGetModule("c-0-0", out var r0));
                Assert.IsTrue(world.TryGetModule("c-1-0", out var r1));
                Assert.IsTrue(world.TryGetModule("c-2-0", out var r2));
                Assert.AreEqual(1.1f, (float)r0.Bounds.Z0, 0.02f, "row 1 starts at sidewalk top 1.10 m");
                Assert.AreEqual(5.0f, (float)r0.Bounds.Z1, 0.01f, "row 1 shrinks to end at exact integer metre 5.00 m");
                Assert.AreEqual(5.0f, (float)r1.Bounds.Z0, 0.01f, "row 2 sits flush at exact integer metre 5.00 m");
                Assert.AreEqual(9.0f, (float)r1.Bounds.Z1, 0.01f, "row 2 ends at exact integer metre 9.00 m");
                Assert.AreEqual(9.0f, (float)r2.Bounds.Z0, 0.01f, "row 3 sits flush at exact integer metre 9.00 m");
                Assert.AreEqual(13.0f, (float)r2.Bounds.Z1, 0.01f, "row 3 ends at exact integer metre 13.00 m");

                // 2. StationModuleLevels agrees with BuildWallGlassCore's midpoint storey band.
                var grid = StationLevelGrid.FromDocument(0, 5);
                CollectionAssert.AreEqual(new[] { 0 }, StationModuleLevels.Of(world.Index.GetModule("c-0-0"), grid));
                CollectionAssert.AreEqual(new[] { 5 }, StationModuleLevels.Of(world.Index.GetModule("c-1-0"), grid));
                CollectionAssert.AreEqual(new[] { 10 }, StationModuleLevels.Of(world.Index.GetModule("c-2-0"), grid));

                // 3. Exiting the start screen (`RestoreEditorView`) must leave AutoCeiling = false
                //    so stacked row 2 & row 3 render (as visible ghosts on L1, opaque on L2/L3)
                //    and remain pickable instead of silently vanishing into StationDrawMode.Hidden.
                var camGo = new GameObject("rig cam");
                camGo.transform.SetParent(rigGo.transform, false);
                var cam = camGo.AddComponent<Camera>();
                var rig = rigGo.AddComponent<StationViewRig>();
                rig.Configure(cam, new Bounds(Vector3.zero, Vector3.one * 20f), grid, 0);
                StationViewFeature.RegisterWorld(rig.Visibility, world);
                rig.ApplyStartScreenView("tanwei");
                rig.RestoreEditorView();
                Assert.IsFalse(rig.Visibility.State.AutoCeiling, "RestoreEditorView must match React default autoCeiling=false");
                Assert.IsTrue(rig.Visibility.State.ShowLevels, "RestoreEditorView keeps showLevels=true");
                rig.Visibility.State.ActiveLevel = 0;
                rig.Visibility.Apply();

                var targetRow1 = r1.View.GetComponent<StationVisibilityTarget>();
                var targetRow2 = r2.View.GetComponent<StationVisibilityTarget>();
                Assert.IsNotNull(targetRow1);
                Assert.IsNotNull(targetRow2);
                Assert.AreEqual(StationDrawMode.Ghost, targetRow1.LastMode, "row 2 stays visible as ghost on L1");
                Assert.AreEqual(StationDrawMode.Ghost, targetRow2.LastMode, "row 3 stays visible as ghost on L1");
                Assert.IsTrue(StationScenePicker.IsModuleVisible(world, rig.Visibility, world.Index.GetModule("c-1-0")),
                    "row 2 remains pickable on L1 so players can stack row 3 on top of it");

                // 4. Stacking above the empty right-hand lower curtain succeeds with zero colliders.
                var stackRight = StationModulePlacement.Resolve(world.Index, new StationPlacementRequest {
                    ToolType = "curtain-wall", Width = 2, Rotation = 0, CurtainHeight = 4,
                    TargetModuleId = "c-0-1",
                    Hit = new StationPlacementHit(2, 0, 4, 2, 0, 4, true, new StationPoint(2.5, .01, 5), 5),
                });
                Assert.IsTrue(stackRight.Ok, stackRight.Reason);
                Assert.IsEmpty(stackRight.ColliderIds);
                Assert.AreEqual(2, stackRight.Candidate.X);
                Assert.AreEqual(4, stackRight.Candidate.Z);
            } finally {
                StationScenePicker.Reset();
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(rigGo);
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void FloorStandingCurtainWallsStackOnTopOfStandingDoors() {
            var cells = new JArray {
                new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                new JObject { ["x"] = 1, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                new JObject { ["x"] = 2, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                new JObject { ["x"] = 3, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                new JObject { ["x"] = 4, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                new JObject { ["x"] = 5, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
            };
            var baseModules = new JArray {
                Module("d-0", "door", 0, 0, 0, 2, 0, new JObject { ["variant"] = "glass-2" }),
                Module("d-1", "door", 2, 0, 0, 2, 0, new JObject { ["variant"] = "glass-2" }),
                Module("d-tall", "door", 4, 0, 0, 2, 0, new JObject { ["variant"] = "glass-2", ["height"] = 3 }),
            };
            var read = Read(Save(baseModules, cells));

            // A 4x2 curtain wall aimed at one of two adjacent 2 m doors clamps across both doors at z = 2.
            var transomSpan = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 4, Rotation = 1, CurtainHeight = 2,
                TargetModuleId = "d-0",
                Hit = new StationPlacementHit(1, 0, 2, 1, 0, 2, true, new StationPoint(1.4, .01, 3), 3),
            });
            Assert.IsTrue(transomSpan.Ok, transomSpan.Reason);
            Assert.IsEmpty(transomSpan.ColliderIds);
            Assert.AreEqual(0, transomSpan.Candidate.X);
            Assert.AreEqual(0, transomSpan.Candidate.Y);
            Assert.AreEqual(2, transomSpan.Candidate.Z);
            Assert.AreEqual(0, transomSpan.Candidate.Rotation, "perpendicular curtain snaps to door facing edge");

            // Pressing R to 180° (rot = 2) keeps the stacked curtain on the exact same physical edge (`align: front`).
            var transomFlipped = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 4, Rotation = 2, CurtainHeight = 2,
                TargetModuleId = "d-0",
                Hit = new StationPlacementHit(1, 0, 2, 1, 0, 2, true, new StationPoint(1.4, .01, 3), 3),
            });
            Assert.IsTrue(transomFlipped.Ok, transomFlipped.Reason);
            Assert.IsEmpty(transomFlipped.ColliderIds);
            Assert.AreEqual(3, transomFlipped.Candidate.X);
            Assert.AreEqual(0, transomFlipped.Candidate.Y);
            Assert.AreEqual(2, transomFlipped.Candidate.Z);
            Assert.AreEqual(2, transomFlipped.Candidate.Rotation, "180° rotated curtain preserves rotation");
            Assert.AreEqual("front", transomFlipped.Candidate.Text("align"), "180° rotated curtain mirrors edge align onto door plane");

            // A curtain wall also stacks on a 3 m door at z = 3 (including 180° rotation).
            var overTall = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 1, CurtainHeight = 2,
                TargetModuleId = "d-tall",
                Hit = new StationPlacementHit(4, 0, 3, 4, 0, 3, true, new StationPoint(4.5, .01, 4), 4),
            });
            Assert.IsTrue(overTall.Ok, overTall.Reason);
            Assert.IsEmpty(overTall.ColliderIds);
            Assert.AreEqual(4, overTall.Candidate.X);
            Assert.AreEqual(3, overTall.Candidate.Z);
            Assert.AreEqual(0, overTall.Candidate.Rotation);

            var overTallFlipped = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 2, CurtainHeight = 2,
                TargetModuleId = "d-tall",
                Hit = new StationPlacementHit(4, 0, 3, 4, 0, 3, true, new StationPoint(4.5, .01, 4), 4),
            });
            Assert.IsTrue(overTallFlipped.Ok, overTallFlipped.Reason);
            Assert.AreEqual(5, overTallFlipped.Candidate.X);
            Assert.AreEqual(3, overTallFlipped.Candidate.Z);
            Assert.AreEqual(2, overTallFlipped.Candidate.Rotation);
            Assert.AreEqual("front", overTallFlipped.Candidate.Text("align"));

            // Front-aligned door aligns stacked curtains to its physical edge and allows 180° rotation with default edge align.
            var frontDoorDoc = Read(Save(new JArray {
                Module("d-front", "door", 0, 0, 0, 2, 0, new JObject { ["variant"] = "glass-2", ["align"] = "front" }),
            }, cells));
            var onFrontSame = StationModulePlacement.Resolve(frontDoorDoc.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 0, CurtainHeight = 2,
                TargetModuleId = "d-front",
                Hit = new StationPlacementHit(0, 0, 2, 0, 0, 2, true, new StationPoint(.5, .95, 3), 3),
            });
            Assert.IsTrue(onFrontSame.Ok, onFrontSame.Reason);
            Assert.AreEqual(0, onFrontSame.Candidate.Rotation);
            Assert.AreEqual("front", onFrontSame.Candidate.Text("align"));

            var onFrontFlip = StationModulePlacement.Resolve(frontDoorDoc.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 2, CurtainHeight = 2,
                TargetModuleId = "d-front",
                Hit = new StationPlacementHit(0, 0, 2, 0, 0, 2, true, new StationPoint(.5, .95, 3), 3),
            });
            Assert.IsTrue(onFrontFlip.Ok, onFrontFlip.Reason);
            Assert.AreEqual(1, onFrontFlip.Candidate.X);
            Assert.AreEqual(2, onFrontFlip.Candidate.Rotation);
            Assert.AreEqual("", onFrontFlip.Candidate.Text("align"), "default edge align is omitted on 180° flip over front-aligned door");

            // Vertical gap above a 2 m door remains refused.
            var gapAboveDoor = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 0, CurtainHeight = 2,
                Hit = new StationPlacementHit(0, 0, 3, 0, 0, 3, true, new StationPoint(.5, .01, 4), 4),
            });
            Assert.IsFalse(gapAboveDoor.Ok);
            Assert.AreEqual("floor", gapAboveDoor.Reason);

            // Dragging horizontally along two adjacent 2 m doors lays a full upper curtain row in one run.
            var runTemplate = new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, Rotation = 0, CurtainHeight = 2,
                LockStackRotation = true,
            };
            var runPlan = StationModuleRuns.PlanRun(read.Index, runTemplate,
                new StationCellKey(0, 0, 3), new StationCellKey(2, 0, 3), dragging: true, remove: false);
            Assert.IsTrue(runPlan.Ok, runPlan.Reason);
            Assert.AreEqual(2, runPlan.Accepted.Count, "dragging across two doors stacks two upper curtains");
            Assert.IsTrue(runPlan.Accepted.All(d => d.Z == 2 && d.Rotation == 0));
        }

        [Test]
        public void FloorStandingCurtainWallRefusesSolidBlockOverlapAndFitsFlushInOpening() {
            // 2×4 opening at x = 1..2, y = 2 (y = 2 also exercises the former IEEE-754 edge underflow),
            // framed by floor z = 0, lintel z = 5, jambs at x = 0 and x = 3..4, and back wall at y = 1.
            var cells = new JArray();
            for (int x = 0; x <= 4; x++) {
                cells.Add(new JObject { ["x"] = x, ["y"] = 2, ["z"] = 0, ["fill"] = "solid" });
                cells.Add(new JObject { ["x"] = x, ["y"] = 2, ["z"] = 5, ["fill"] = "solid" });
                for (int z = 1; z <= 4; z++)
                    cells.Add(new JObject { ["x"] = x, ["y"] = 1, ["z"] = z, ["fill"] = "solid" });
            }
            for (int z = 1; z <= 4; z++) {
                cells.Add(new JObject { ["x"] = 0, ["y"] = 2, ["z"] = z, ["fill"] = "solid" });
                cells.Add(new JObject { ["x"] = 3, ["y"] = 2, ["z"] = z, ["fill"] = "solid" });
                cells.Add(new JObject { ["x"] = 4, ["y"] = 2, ["z"] = z, ["fill"] = "solid" });
            }
            var read = Read(Save(new JArray(), cells));

            // Width 2 has anchor offset floor((2 - 1) / 2) = 0, so pointer x = 1 spans (1,2) and (2,2), fitting flush.
            var fit = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, CurtainHeight = 4, Rotation = 0,
                Hit = StationPlacementHit.FromSurface(new StationPoint(1.5, 2.01, 1), 0, 0, 1, true),
            });
            Assert.IsTrue(fit.Ok, "flush 2×4 curtain inside the opening should be allowed, got: " + fit.Reason);

            // Pointer x = 2 spans (2,2) and (3,2), overlapping the solid jamb at x = 3.
            var overlap = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "curtain-wall", Width = 2, CurtainHeight = 4, Rotation = 0,
                Hit = StationPlacementHit.FromSurface(new StationPoint(2.5, 2.01, 1), 0, 0, 1, true),
            });
            Assert.IsFalse(overlap.Ok, "curtain wall overlapping a solid block must be refused");
            Assert.AreEqual("occupied", overlap.Reason);
        }

        [Test]
        public void GlassProbeStaysValidAcrossSameLevelSceneSwapAndEdits() {
            var reflType = GlassRuntimeType("StationGlassReflections");
            var sceneType = GlassRuntimeType("StationGlassScene");
            var shouldInvalidate = reflType.GetMethod("ShouldInvalidateProbe", BindingFlags.Static | BindingFlags.NonPublic);
            var switchScene = reflType.GetMethod("SwitchScene", BindingFlags.Instance | BindingFlags.NonPublic);
            var probeField = reflType.GetField("probe", BindingFlags.Instance | BindingFlags.NonPublic);
            var probeValidField = reflType.GetField("probeValid", BindingFlags.Instance | BindingFlags.NonPublic);
            var probeLevelField = reflType.GetField("probeLevel", BindingFlags.Instance | BindingFlags.NonPublic);
            var probeRevField = reflType.GetField("probeRevision", BindingFlags.Instance | BindingFlags.NonPublic);

            // Same-level edits and pane shifts must not clear probeValid (prevents stainless flicker).
            Assert.IsFalse((bool)shouldInvalidate.Invoke(null, new object[] { 1, 1, 1f, 0.95f }));
            // Level changes and large daylight jumps must still invalidate the cached cubemap.
            Assert.IsTrue((bool)shouldInvalidate.Invoke(null, new object[] { 1, -5, 1f, 1f }));
            Assert.IsTrue((bool)shouldInvalidate.Invoke(null, new object[] { 1, 1, 1f, 0.5f }));

            using var reflections = (IDisposable)Activator.CreateInstance(reflType);
            using var sceneA = (IDisposable)Activator.CreateInstance(sceneType);
            using var sceneB = (IDisposable)Activator.CreateInstance(sceneType);
            var dummyCube = new RenderTexture(16, 16, 0, RenderTextureFormat.ARGB32) {
                dimension = UnityEngine.Rendering.TextureDimension.Cube,
            };
            try {
                probeField.SetValue(reflections, dummyCube);
                probeValidField.SetValue(reflections, true);
                probeLevelField.SetValue(reflections, 1);
                probeRevField.SetValue(reflections, 42L);

                // Swapping scene on the same level keeps the existing probe live while forcing a rebake.
                switchScene.Invoke(reflections, new object[] { sceneA, 1 });
                Assert.IsTrue((bool)probeValidField.GetValue(reflections),
                    "same-level glazing scene swap must keep the existing cubemap valid until rebaked");
                Assert.AreEqual(-1L, (long)probeRevField.GetValue(reflections),
                    "scene swap must mark probeRevision stale so the new world triggers a rebake");

                // Swapping scene to a different level clears probeValid immediately.
                switchScene.Invoke(reflections, new object[] { sceneB, -5 });
                Assert.IsFalse((bool)probeValidField.GetValue(reflections),
                    "cross-level scene swap must invalidate the previous level's cubemap");
            } finally {
                probeField.SetValue(reflections, null);
                UnityEngine.Object.DestroyImmediate(dummyCube);
            }
        }
    }
}

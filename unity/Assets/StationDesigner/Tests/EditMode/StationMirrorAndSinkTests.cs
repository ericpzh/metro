using System;
using System.Collections.Generic;
using System.IO;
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
using UnityEngine.Rendering;

namespace Metro.Tests {
    /// <summary>
    /// End-to-end tests for the wall-hanging restroom mirror (1×1..4×4 placement,
    /// procedural geometry, glazing registration, real-time planar GPU reflection)
    /// and the redesigned 1 m cantilevered black-marble sink prefab &amp; rigid LODs.
    /// </summary>
    public sealed class StationMirrorAndSinkTests {
        static Type AppType(string name) => typeof(StationGameHost).Assembly.GetType("Metro.App." + name, true);

        static JObject Cell(int x, int y, int z, string kind = "solid", string finish = null, string[] tags = null) {
            var obj = new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["kind"] = kind };
            if (!string.IsNullOrEmpty(finish)) obj["finish"] = finish;
            if (tags != null && tags.Length > 0) obj["tags"] = new JArray(tags);
            return obj;
        }

        static JObject Module(string id, string type, int x, int y, int z, int w = 1, int rot = 0, JObject cfg = null) =>
            new JObject {
                ["id"] = id, ["type"] = type, ["x"] = x, ["y"] = y, ["z"] = z,
                ["w"] = w, ["rot"] = rot, ["cfg"] = cfg ?? new JObject(),
            };

        static JObject Save(JArray modules, JArray cells = null) => new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["savedAt"] = StationDocumentReader.FixedSavedAt,
            ["name"] = "restroom mirror probe", ["city"] = "guangzhou", ["seed"] = 7,
            ["levelBase"] = 0, ["storeyHeight"] = 5,
            ["static"] = new JObject {
                ["cells"] = cells ?? new JArray(),
                ["modules"] = modules,
                ["lines"] = new JArray(),
            },
        };

        static StationReadResult Read(JObject save) =>
            StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("restroom mirror probe", ""));

        static RuntimeCatalogue Catalogue() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "runtime catalogue missing: " + RuntimeCatalogue.AssetPath);
            return catalogue;
        }

        static Shader FindShader() =>
            Shader.Find("Metro/Station Finish") ?? Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Sprites/Default");

        static StationWorldView Build(JObject save, out GameObject root, bool includeCells = false) {
            var read = Read(save);
            root = new GameObject("mirror-sink-test-root");
            var renderers = new List<IStationViewRenderer>();
            if (includeCells) renderers.Add(new StationCellRenderer());
            renderers.Add(new StationEquipmentModuleRenderer());
            var world = new StationWorldView(root.transform, "restroom mirror probe",
                renderers.ToArray(),
                new StationViewAssets { Catalogue = Catalogue(), Shader = FindShader() });
            world.Build(read.Document, read.Index);
            world.Activate();
            return world;
        }

        static JArray RestroomFloorAndWall(int minX = 0, int maxX = 5, int minY = 1, int maxY = 5) {
            var cells = new JArray();
            for (int x = minX; x <= maxX; x++) {
                for (int y = minY; y <= maxY; y++) {
                    cells.Add(Cell(x, y, 0, "solid", "ceramic"));
                }
                for (int z = 1; z <= 5; z++) {
                    cells.Add(Cell(x, 0, z, "solid", "ceramic", new[] { "wall" }));
                }
            }
            return cells;
        }

        [Test]
        public void MirrorPlacementSupports1x1To4x4AndHangsCleanlyAboveModernSinks() {
            for (int w = 1; w <= 4; w++) {
                Assert.IsTrue(StationModuleFamilies.TryParse("mirror", "", w, out var family));
                Assert.AreEqual("mirror", family.Type);
                Assert.AreEqual(w, family.Width);
                Assert.IsTrue(family.Centred, "wall mirrors centre horizontally on the aimed cell");
            }
            Assert.IsTrue(StationModuleFamilies.IsWallPalette("mirror"));
            Assert.IsTrue(StationWallAim.FollowsCourse("mirror", ModuleConfig.Empty));

            var cells = RestroomFloorAndWall(0, 5, 1, 5);
            var modules = new JArray {
                Module("sink-1", "sink", 1, 1, 0, 1, 0),
                Module("sink-2", "sink", 2, 1, 0, 1, 0),
                Module("sink-3", "sink", 3, 1, 0, 1, 0),
            };
            var read = Read(Save(modules, cells));

            // Aim a 3x2 mirror at the wall course directly above the middle sink (z = 2 -> spans z in [2, 4)).
            var wallHit = new StationPlacementHit(2, 0, 2, 2, 1, 2, true,
                new StationPoint(2.5, 1.0, 2.5), 2.5, new StationPoint(0, 1, 0));
            var plan = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "mirror",
                Width = 3,
                MirrorHeight = 2,
                Rotation = 2, // must snap to wall face rot 0
                Hit = wallHit,
            });
            Assert.IsTrue(plan.Ok, "3x2 mirror should hang cleanly above sinks: " + plan.Reason);
            Assert.IsNotNull(plan.Candidate);
            Assert.AreEqual("mirror", plan.Candidate.Type);
            Assert.AreEqual(1, plan.Candidate.X);
            Assert.AreEqual(1, plan.Candidate.Y);
            Assert.AreEqual(1, plan.Candidate.Z);
            Assert.AreEqual(0, plan.Candidate.Rotation);
            Assert.AreEqual(3, plan.Candidate.Width);
            Assert.AreEqual("2", plan.Candidate.Text("height"));

            // 4x4 mirror also fits cleanly when 4 courses of wall backing exist.
            var tallPlan = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "mirror",
                Width = 4,
                MirrorHeight = 4,
                Hit = wallHit,
            });
            Assert.IsTrue(tallPlan.Ok, "4x4 mirror fits on a 5 m wall: " + tallPlan.Reason);
            Assert.AreEqual(4, tallPlan.Candidate.Width);
            Assert.AreEqual("4", tallPlan.Candidate.Text("height"));
            var tallRecord = StationModulePlacement.ToRecord(tallPlan.Candidate);
            CollectionAssert.AreEqual(new[] { 0, 1, 2, 3 }, StationFootprints.WallCourses(tallRecord));

            // Missing wall backing must be refused with "wall".
            var noWallHit = new StationPlacementHit(2, 4, 0, 2, 4, 0, true,
                new StationPoint(2.5, 4.5, 1.0), 1.0, new StationPoint(0, 0, 1));
            var refused = StationModulePlacement.Resolve(read.Index, new StationPlacementRequest {
                ToolType = "mirror",
                Width = 1,
                MirrorHeight = 1,
                Rotation = 0,
                Hit = noWallHit,
            });
            Assert.IsFalse(refused.Ok);
            Assert.AreEqual("wall", refused.Reason);

            // Eyedropper palette resolution returns exact tool IDs for both sink and mirror.
            Assert.AreEqual("sink", StationModulePick.PaletteIdFor(read.Index.GetModule("sink-1")));
            Assert.AreEqual("mirror", StationModulePick.PaletteIdFor(StationModulePlacement.ToRecord(plan.Candidate)));
        }

        [Test]
        public void MirrorProceduralGeometryBoundsPreviewAndGlazingRegistration() {
            var cells = RestroomFloorAndWall(0, 8, 1, 5);
            var modules = new JArray {
                Module("m-1x1", "mirror", 0, 1, 1, 1, 0),
                Module("m-3x2", "mirror", 2, 1, 1, 3, 0, new JObject { ["height"] = 2 }),
                Module("m-4x4", "mirror", 5, 1, 0, 4, 0, new JObject { ["height"] = 4 }),
                Module("g-1x4", "glass", 0, 4, 0, 2, 0, new JObject { ["variant"] = "2x4" }),
            };
            var world = Build(Save(modules, cells), out var root);
            try {
                Assert.IsTrue(world.TryGetModule("m-1x1", out var r1));
                Assert.AreEqual(1.0, r1.Bounds.Width, 0.01, "1x1 mirror width");
                Assert.AreEqual(0.032, r1.Bounds.Depth, 0.005, "1x1 mirror depth");
                Assert.AreEqual(1.0, r1.Bounds.Height, 0.01, "1x1 mirror height");
                Assert.AreEqual(1.0, r1.Bounds.Y0, 0.005, "mirror sits flush on wall edge y=1");

                Assert.IsTrue(world.TryGetModule("m-3x2", out var r32));
                Assert.AreEqual(3.0, r32.Bounds.Width, 0.01, "3x2 mirror width");
                Assert.AreEqual(2.0, r32.Bounds.Height, 0.01, "3x2 mirror height");

                Assert.IsTrue(world.TryGetModule("m-4x4", out var r44));
                Assert.AreEqual(4.0, r44.Bounds.Width, 0.01, "4x4 mirror width");
                Assert.AreEqual(4.0, r44.Bounds.Height, 0.01, "4x4 mirror height");

                // Glazing scene tracks mirrors separately from transparent glass panes.
                var scene = typeof(StationWorldView).GetProperty("Glazing", BindingFlags.Instance | BindingFlags.NonPublic)
                    .GetValue(world);
                var glassSceneType = AppType("StationGlassScene");
                var mirrors = ((IEnumerable<Renderer>)glassSceneType.GetProperty("Mirrors").GetValue(scene)).ToArray();
                var panes = ((IEnumerable<Renderer>)glassSceneType.GetProperty("Panes").GetValue(scene))
                    .Where(p => p.name == "glass-pane").ToArray();
                Assert.AreEqual(3, mirrors.Length, "all three mirrors register in StationGlassScene.Mirrors");
                Assert.AreEqual(1, panes.Length, "mirrors must not pollute StationGlassScene.Panes");

                // Preview builder produces matching dimensions and shadow-off renderers.
                var ghostMat = new Material(FindShader()) { name = "test ghost" };
                try {
                    var mirrorRec = world.Index.GetModule("m-3x2");
                    Assert.IsTrue(StationEquipmentModuleRenderer.TryBuildMirrorPreview(
                        mirrorRec, root.transform, ghostMat, out var previewGo, out var previewMeshes));
                    Assert.IsNotNull(previewGo);
                    Assert.AreEqual(3, previewMeshes.Count);
                    foreach (var mr in previewGo.GetComponentsInChildren<MeshRenderer>()) {
                        Assert.AreEqual(ShadowCastingMode.Off, mr.shadowCastingMode);
                    }
                    foreach (var m in previewMeshes) UnityEngine.Object.DestroyImmediate(m);
                    UnityEngine.Object.DestroyImmediate(previewGo);
                } finally {
                    UnityEngine.Object.DestroyImmediate(ghostMat);
                }

                // SelectMirrorPlane accepts front-facing mirrors and rejects back-facing ones.
                var refType = AppType("StationGlassReflections");
                using var reflections = (IDisposable)Activator.CreateInstance(refType);
                var selectMirror = refType.GetMethod("SelectMirrorPlane", BindingFlags.Instance | BindingFlags.NonPublic);
                Assert.IsNotNull(selectMirror, "SelectMirrorPlane method missing");

                var camGo = new GameObject("mirror select cam");
                try {
                    var cam = camGo.AddComponent<Camera>();
                    cam.aspect = 1.6f;
                    // Front view: camera at doc y = 4 looking toward wall y = 1.
                    cam.transform.position = StationCoordinates.Point(new Vector3(3.5f, 4.2f, 2.8f));
                    cam.transform.LookAt(StationCoordinates.Point(new Vector3(3.5f, 1.0f, 2.5f)));
                    var frontArgs = new object[] { scene, cam, 48f, null };
                    Assert.IsTrue((bool)selectMirror.Invoke(reflections, frontArgs), "front-facing coplanar mirrors select cleanly");

                    // Back view: camera behind the wall at doc y = -3 looking toward y = 1.
                    cam.transform.position = StationCoordinates.Point(new Vector3(3.5f, -3.0f, 2.8f));
                    cam.transform.LookAt(StationCoordinates.Point(new Vector3(3.5f, 1.0f, 2.5f)));
                    var backArgs = new object[] { scene, cam, 48f, null };
                    Assert.IsFalse((bool)selectMirror.Invoke(reflections, backArgs), "back-facing mirrors must be rejected");
                } finally {
                    UnityEngine.Object.DestroyImmediate(camGo);
                }
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void RealTimePlanarMirrorReflectsBrightTargetBehindMainCamera() {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) {
                Assert.Ignore("No GPU graphics device available for planar reflection readback.");
            }

            var cells = RestroomFloorAndWall(0, 5, 1, 5);
            // Opposite wall behind the main camera so urinals mounted on it face the mirror.
            for (int x = 0; x <= 5; x++) {
                for (int z = 1; z <= 5; z++) {
                    cells.Add(Cell(x, 6, z, "solid", "ceramic", new[] { "wall" }));
                }
            }
            var modules = new JArray {
                Module("sink-1", "sink", 1, 1, 0, 1, 0),
                Module("sink-2", "sink", 2, 1, 0, 1, 0),
                Module("sink-3", "sink", 3, 1, 0, 1, 0),
                Module("urinal-1", "urinal", 1, 5, 0, 1, 2),
                Module("urinal-2", "urinal", 2, 5, 0, 1, 2),
                Module("urinal-3", "urinal", 3, 5, 0, 1, 2),
                Module("m-main", "mirror", 1, 1, 1, 3, 0, new JObject { ["height"] = 2 }),
            };
            var world = Build(Save(modules, cells), out var root, includeCells: true);
            var refType = AppType("StationGlassReflections");
            using var reflections = (IDisposable)Activator.CreateInstance(refType);
            var renderMethod = refType.GetMethod("Render", BindingFlags.Instance | BindingFlags.Public);
            var scene = typeof(StationWorldView).GetProperty("Glazing", BindingFlags.Instance | BindingFlags.NonPublic)
                .GetValue(world);

            var camGo = new GameObject("mirror gpu test cam");
            var targetGo = GameObject.CreatePrimitive(PrimitiveType.Cube);
            var lightGo = new GameObject("mirror test light");
            Material redMat = null;
            RenderTexture rt = null;
            Texture2D readback = null;
            var prevActive = RenderTexture.active;
            Vector4 prevAmbient = Shader.GetGlobalVector("_StationAmbient");
            Vector4 prevSky = Shader.GetGlobalVector("_StationHemiSky");
            Vector4 prevGround = Shader.GetGlobalVector("_StationHemiGround");

            Action<ScriptableRenderContext, Camera> onBegin = null;
            try {
                Shader.SetGlobalVector("_StationAmbient", new Vector4(0.55f, 0.56f, 0.58f, 1f));
                Shader.SetGlobalVector("_StationHemiSky", new Vector4(0.28f, 0.29f, 0.31f, 1f));
                Shader.SetGlobalVector("_StationHemiGround", new Vector4(0.18f, 0.19f, 0.20f, 1f));

                var light = lightGo.AddComponent<Light>();
                light.type = LightType.Directional;
                light.intensity = 1.4f;
                light.transform.rotation = Quaternion.Euler(45f, -35f, 0f);

                // Vivid red beacon positioned BEHIND the main camera, directly facing the mirror.
                redMat = new Material(Shader.Find("Unlit/Color") ?? FindShader()) { color = new Color(0.96f, 0.04f, 0.04f, 1f) };
                targetGo.GetComponent<Renderer>().sharedMaterial = redMat;
                targetGo.transform.position = StationCoordinates.Point(new Vector3(2.5f, 4.6f, 2.8f));
                targetGo.transform.localScale = new Vector3(2.2f, 2.2f, 0.4f);

                var cam = camGo.AddComponent<Camera>();
                cam.fieldOfView = 55f;
                cam.nearClipPlane = 0.05f;
                cam.farClipPlane = 60f;
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = new Color(0.12f, 0.14f, 0.18f, 1f);
                // Camera stands in front of the vanity looking straight at the mirror (red cube is behind the camera).
                cam.transform.position = StationCoordinates.Point(new Vector3(2.5f, 2.85f, 2.75f));
                cam.transform.LookAt(StationCoordinates.Point(new Vector3(2.5f, 1.0f, 2.75f)));

                rt = new RenderTexture(320, 240, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
                rt.Create();
                cam.targetTexture = rt;
                readback = new Texture2D(rt.width, rt.height, TextureFormat.RGBA32, false);

                onBegin = (ctx, activeCam) => {
                    if (activeCam == cam) renderMethod.Invoke(reflections, new object[] { ctx, scene, cam, 0, 1L });
                };
                RenderPipelineManager.beginCameraRendering += onBegin;

                void SubmitMainCameraBatches() {
                    // Simulate PlayMode LateUpdate(): submit main-camera frustum batches globally BEFORE cam.Render();
                    // behind-camera urinals get frustum-culled here and must be caught by DrawMirror.
                    var drawers = StationInstancedSurfaceDrawer.ActiveDrawers;
                    for (int i = 0; i < drawers.Count; i++) drawers[i].SubmitNow(cam, restrictToCamera: false);
                }

                Color SampleCenter() {
                    SubmitMainCameraBatches();
                    cam.Render();
                    RenderTexture.active = rt;
                    readback.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
                    readback.Apply();
                    float r = 0f, g = 0f, b = 0f;
                    int count = 0;
                    for (int y = rt.height / 2 - 12; y <= rt.height / 2 + 12; y += 2) {
                        for (int x = rt.width / 2 - 12; x <= rt.width / 2 + 12; x += 2) {
                            var c = readback.GetPixel(x, y);
                            r += c.r; g += c.g; b += c.b;
                            count++;
                        }
                    }
                    return new Color(r / count, g / count, b / count, 1f);
                }

                var withRed = SampleCenter();
                Assert.AreEqual(1f, Shader.GetGlobalFloat("_StationMirrorPlaneActive"), 1e-3f,
                    "planar mirror reflection pass must activate when viewing the mirror");
                Assert.Greater(withRed.r, withRed.g + 0.25f,
                    $"mirror center should reflect vivid red behind-camera target (got rgb={withRed.r:F2},{withRed.g:F2},{withRed.b:F2})");
                Assert.Greater(withRed.r, withRed.b + 0.25f,
                    $"mirror center should reflect vivid red behind-camera target (got rgb={withRed.r:F2},{withRed.g:F2},{withRed.b:F2})");

                // Move target away and confirm the reflection updates live on the next frame.
                targetGo.SetActive(false);
                var withoutRed = SampleCenter();
                Assert.Less(withoutRed.r - withoutRed.g, 0.12f,
                    $"mirror reflection must clear when target is removed (got rgb={withoutRed.r:F2},{withoutRed.g:F2},{withoutRed.b:F2})");

                // Also capture a 640x480 visual proof frame of the modern 1 m black marble sinks + 3x2 mirror
                // reflecting the opposite tiled wall and 3 GPU-instanced urinals behind the camera.
                var proofRt = new RenderTexture(640, 480, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
                var proofTex = new Texture2D(640, 480, TextureFormat.RGBA32, false);
                try {
                    proofRt.Create();
                    cam.targetTexture = proofRt;
                    cam.transform.position = StationCoordinates.Point(new Vector3(4.25f, 3.45f, 2.35f));
                    cam.transform.LookAt(StationCoordinates.Point(new Vector3(2.15f, 1.15f, 1.85f)));
                    SubmitMainCameraBatches();
                    cam.Render();
                    RenderTexture.active = proofRt;
                    proofTex.ReadPixels(new Rect(0, 0, 640, 480), 0, 0);
                    proofTex.Apply();
                    var proofDir = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", ".preview", "unity"));
                    Directory.CreateDirectory(proofDir);
                    File.WriteAllBytes(Path.Combine(proofDir, "mirror-sink-proof.png"), proofTex.EncodeToPNG());
                    cam.targetTexture = rt;
                } finally {
                    RenderTexture.active = prevActive;
                    UnityEngine.Object.DestroyImmediate(proofTex);
                    proofRt.Release();
                    UnityEngine.Object.DestroyImmediate(proofRt);
                }
            } finally {
                if (onBegin != null) RenderPipelineManager.beginCameraRendering -= onBegin;
                RenderTexture.active = prevActive;
                Shader.SetGlobalVector("_StationAmbient", prevAmbient);
                Shader.SetGlobalVector("_StationHemiSky", prevSky);
                Shader.SetGlobalVector("_StationHemiGround", prevGround);
                if (camGo) {
                    var c = camGo.GetComponent<Camera>();
                    if (c) c.targetTexture = null;
                    UnityEngine.Object.DestroyImmediate(camGo);
                }
                if (targetGo) UnityEngine.Object.DestroyImmediate(targetGo);
                if (lightGo) UnityEngine.Object.DestroyImmediate(lightGo);
                if (redMat) UnityEngine.Object.DestroyImmediate(redMat);
                if (readback) UnityEngine.Object.DestroyImmediate(readback);
                if (rt) { rt.Release(); UnityEngine.Object.DestroyImmediate(rt); }
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void ModernBlackMarbleSinkPrefabSpansExactOneMetreAndButtsSeamlessly() {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>("Assets/StationDesigner/Generated/Prefabs/Sink.prefab");
            Assert.IsNotNull(prefab, "Sink.prefab missing");

            var instance = UnityEngine.Object.Instantiate(prefab);
            try {
                var renderers = instance.GetComponentsInChildren<MeshRenderer>(true);
                Assert.IsNotEmpty(renderers);
                var bounds = renderers[0].bounds;
                var materialNames = new HashSet<string>(StringComparer.Ordinal);
                foreach (var r in renderers) {
                    bounds.Encapsulate(r.bounds);
                    foreach (var m in r.sharedMaterials) {
                        if (m != null) materialNames.Add(m.name);
                    }
                }
                Assert.AreEqual(1.0f, bounds.size.x, 0.006f, "Sink.prefab must span exact 1.000 m width for seamless connection");
                Assert.AreEqual(0.58f, bounds.size.z, 0.008f, "Sink.prefab vanity slab depth");
                Assert.AreEqual(0.476f, bounds.size.y, 0.012f, "Sink.prefab hanging vanity + faucet height");
                Assert.IsTrue(materialNames.Any(n => n.IndexOf("blackMarble", StringComparison.OrdinalIgnoreCase) >= 0),
                    "Sink.prefab must carry blackMarble slab material; found: " + string.Join(", ", materialNames));
                Assert.IsTrue(materialNames.Any(n => n.IndexOf("porcelain", StringComparison.OrdinalIgnoreCase) >= 0),
                    "Sink.prefab must carry porcelain basin material");
            } finally {
                UnityEngine.Object.DestroyImmediate(instance);
            }

            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath("Sink", ModelDetailTier.High)), "High tier Sink prefab missing");
            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath("Sink", ModelDetailTier.Balanced)), "Balanced tier Sink prefab missing");
            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath("Sink", ModelDetailTier.Low)), "Low tier Sink prefab missing");

            // Adjacent sinks placed in StationWorldView must butt edge-to-edge with zero gap.
            var cells = RestroomFloorAndWall(0, 3, 1, 3);
            var modules = new JArray {
                Module("sink-left", "sink", 1, 1, 0, 1, 0),
                Module("sink-right", "sink", 2, 1, 0, 1, 0),
            };
            var world = Build(Save(modules, cells), out var root);
            try {
                Assert.IsTrue(world.TryGetModule("sink-left", out var left));
                Assert.IsTrue(world.TryGetModule("sink-right", out var right));
                static Bounds ViewBounds(GameObject go) {
                    var rs = go.GetComponentsInChildren<MeshRenderer>(true);
                    Assert.IsNotEmpty(rs);
                    var b = rs[0].bounds;
                    for (int i = 1; i < rs.Length; i++) b.Encapsulate(rs[i].bounds);
                    return b;
                }
                var lb = ViewBounds(left.View);
                var rb = ViewBounds(right.View);
                Assert.AreEqual(1.0f, lb.size.x, 0.006f, "left sink world width");
                Assert.AreEqual(1.0f, rb.size.x, 0.006f, "right sink world width");
                Assert.AreEqual(lb.max.x, rb.min.x, 0.004f, "adjacent sinks must connect seamlessly");
                Assert.AreEqual(1.0f, lb.min.z, 0.006f, "sink backsplash sits flush on wall edge (Unity z=1)");
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }
    }
}

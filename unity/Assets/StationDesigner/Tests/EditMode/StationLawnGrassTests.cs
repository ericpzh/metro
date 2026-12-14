using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Guards Unity's procedural 3D grass layer (<see cref="StationLawnGrass"/>,
    /// <c>Resources/StationGrass.shader</c>, and <see cref="StationSurfaceModuleRenderer"/>
    /// grass batching across full builds and local deltas).
    /// </summary>
    public sealed class StationLawnGrassTests {
        static readonly string[] AllVariants = {
            "", "striped", "clover", "meadow", "dry", "stepping-stone", "grass-paver",
        };

        [TearDown]
        public void TearDown() {
            StationLawnGrass.DisposeShared();
        }

        [Test]
        public void GrassShaderLoadsAndDeclaresSectionPlaneProperty() {
            var shader = StationLawnGrass.FindShader();
            Assert.IsNotNull(shader, "Resources/StationGrass.shader must resolve");
            Assert.AreEqual(StationLawnGrass.ShaderName, shader.name);
            var mat = StationLawnGrass.SharedMaterial();
            Assert.IsNotNull(mat, "Shared grass material must instantiate");
            Assert.IsTrue(mat.enableInstancing, "3D grass material must enable GPU instancing");
            Assert.IsTrue(mat.HasProperty("_SectionPlane"), "3D grass shader must participate in cutaway clipping");
            Assert.IsTrue(mat.HasProperty("_SectionClip"), "3D grass shader must expose _SectionClip");
            var shaderErrors = ShaderUtil.GetShaderMessages(shader)
                .Where(m => m.severity == UnityEditor.Rendering.ShaderCompilerMessageSeverity.Error)
                .Select(m => m.message + " (line " + m.line + ")")
                .ToArray();
            Assert.IsEmpty(shaderErrors, "StationGrass.shader must compile with zero errors: " + string.Join("; ", shaderErrors));
        }

        [Test]
        public void EveryLawnVariantProducesValidCloseAndMidLodMeshesWithinTileBounds() {
            var closeTriCounts = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var variant in AllVariants) {
                var (close, mid) = StationLawnGrass.GetMeshes(variant);
                Assert.IsNotNull(close, variant + " close mesh");
                Assert.IsNotNull(mid, variant + " mid mesh");
                int closeTris = close.triangles.Length / 3;
                int midTris = mid.triangles.Length / 3;
                Assert.Greater(closeTris, 120, variant + " close mesh should carry dense 3D grass blades");
                Assert.Greater(midTris, 20, variant + " mid mesh should carry simplified 3D grass blades");
                Assert.Less(midTris * 3, closeTris, variant + " mid LOD must significantly reduce triangle count");
                closeTriCounts[variant] = closeTris;

                foreach (var mesh in new[] { close, mid }) {
                    var verts = mesh.vertices;
                    var uvs = new List<Vector3>();
                    var roots = new List<Vector2>();
                    mesh.GetUVs(0, uvs);
                    mesh.GetUVs(1, roots);
                    Assert.AreEqual(verts.Length, uvs.Count, variant + " UV0 count matches vertex count");
                    Assert.AreEqual(verts.Length, roots.Count, variant + " UV1 rootXZ count matches vertex count");
                    if (mesh == close) {
                        Assert.IsTrue(uvs.Any(uv => uv.x == 0.5f && uv.y == 0.52f),
                            variant + " close blades must have a raised midrib");
                    }
                    for (int i = 0; i < verts.Length; i++) {
                        var v = verts[i];
                        Assert.GreaterOrEqual(v.x, -0.501f, variant + " X >= -0.5");
                        Assert.LessOrEqual(v.x, 0.501f, variant + " X <= 0.5");
                        Assert.GreaterOrEqual(v.z, -0.501f, variant + " Z >= -0.5");
                        Assert.LessOrEqual(v.z, 0.501f, variant + " Z <= 0.5");
                        Assert.GreaterOrEqual(v.y, -0.001f, variant + " Y >= 0");
                        Assert.LessOrEqual(v.y * 1.16f, StationLawnGrass.MaxRenderedHeight,
                            variant + " blade height scaled by the shader must fit the batch culling bounds");
                    }
                }
            }
            Assert.Greater(closeTriCounts["meadow"], closeTriCounts[""], "meadow adds 3D wildflower blossoms");
        }

        [Test]
        public void SteppingStoneExcludesGranitePadsAndGrassPaverStaysInsidePockets() {
            var (stoneClose, stoneMid) = StationLawnGrass.GetMeshes("stepping-stone");
            foreach (var mesh in new[] { stoneClose, stoneMid }) {
                foreach (var vertex in mesh.vertices) {
                    Assert.IsFalse(StationLawnGrass.IsInsideSteppingStone(vertex.x, vertex.z, 0.007f),
                        $"stepping-stone blade at {vertex} must clear granite flagstones even in the wind");
                }
            }

            var (paverClose, paverMid) = StationLawnGrass.GetMeshes("grass-paver");
            foreach (var mesh in new[] { paverClose, paverMid }) {
                foreach (var vertex in mesh.vertices) {
                    Assert.IsTrue(StationLawnGrass.IsInsideGrassPaverPocket(vertex.x, vertex.z, 0.113f),
                        $"grass-paver blade at {vertex} must stay inside the concrete pocket");
                }
            }

            var (meadowClose, _) = StationLawnGrass.GetMeshes("meadow");
            var colors = meadowClose.colors;
            Assert.IsTrue(colors.Any(c => c.a > 0.9f), "meadow mesh must tag 3D wildflower petals with alpha=1");
        }

        [Test]
        public void GrassRootOffsetFollowsRaisedAndFlushSlabHeights() {
            Assert.AreEqual(0.098f, StationLawnGrass.GrassRootOffsetY(flat: false, ""), 1e-5f);
            Assert.AreEqual(0.002f, StationLawnGrass.GrassRootOffsetY(flat: true, ""), 1e-5f);
            Assert.AreEqual(0.088f, StationLawnGrass.GrassRootOffsetY(flat: false, "stepping-stone"), 1e-5f);
            Assert.AreEqual(0.090f, StationLawnGrass.GrassRootOffsetY(flat: false, "grass-paver"), 1e-5f);
            Assert.AreEqual(0.002f, StationLawnGrass.GrassRootOffsetY(flat: true, "stepping-stone"), 1e-5f);
            Assert.AreEqual(0.002f, StationLawnGrass.GrassRootOffsetY(flat: true, "grass-paver"), 1e-5f);
        }

        [Test]
        public void ModuleViewsResolvesAllSevenLawnVariants() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "RuntimeCatalogue.asset must exist");
            foreach (var variant in AllVariants) {
                var draft = new StationEditDraft {
                    Id = "m-lawn-" + (variant.Length > 0 ? variant : "std"),
                    Type = "lawn",
                    X = 0, Y = 0, Z = 0,
                };
                if (variant.Length > 0) draft.Set("variant", variant);
                var record = StationModulePlacement.ToRecord(draft);
                var resolved = ModuleViews.Resolve(record.Facts, Array.Empty<ModuleFacts>(), catalogue);
                var expected = variant.Length > 0 ? "lawn-" + variant : "lawn";
                Assert.IsTrue(resolved.HasModel, "ModuleViews must resolve a promoted model for " + expected + " (" + resolved.Detail + ")");
                Assert.AreEqual(expected, resolved.Key, "ModuleViews must resolve lawn variant " + expected);
                Assert.IsTrue(StationModuleRuns.SupportsLineSpacing(expected), expected + " exposes the 间隔 spacing tile");
                Assert.IsFalse(StationModuleRuns.SupportsDragPlacement(expected), expected + " stays owned by StationSurfaceTool");
            }
        }

        [Test]
        public void SurfaceRendererEmits3dGrassBatchesForRaisedAndFlushLawnsAndUpdatesOnLocalDelta() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "RuntimeCatalogue.asset must exist");
            foreach (var variant in AllVariants) {
                var key = variant.Length > 0 ? "lawn-" + variant : "lawn";
                Assert.IsTrue(catalogue.TryGet(key, out var entry) && entry.prefab != null,
                    "RuntimeCatalogue must carry promoted prefab for " + key);
            }

            StationEditSession.Reset();
            StationSurfaceTool.Reset();
            StationToolSelection.Reset();
            var hostGo = new GameObject(StationGameHost.ObjectName);
            try {
                var host = hostGo.AddComponent<StationGameHost>();
                host.catalogue = catalogue;
                host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                host.frameCameraOnCommit = false;
                var awake = typeof(StationGameHost).GetMethod("Awake",
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
                awake.Invoke(host, null);
                host.Coordinator.RegisterRenderer(new StationSurfaceModuleRenderer());

                var opened = host.OpenDocument(StationCellFixture.Save, "file");
                Assert.IsTrue(opened.Accepted, opened.ToString());

                // 1. Local edit: place one raised meadow lawn at (4,4,0) and one flush stepping-stone lawn at (5,4,0).
                var patch = new StationCellPatch();
                var raisedDraft = new StationEditDraft { Id = "ln-raised", Type = "lawn", X = 4, Y = 4, Z = 0, Rotation = 0 };
                raisedDraft.Set("variant", "meadow");
                var flatDraft = new StationEditDraft { Id = "ln-flat", Type = "lawn", X = 5, Y = 4, Z = 0, Rotation = 0 };
                flatDraft.Set("variant", "stepping-stone");
                flatDraft.Set(true, "flat");
                patch.AddModule(raisedDraft);
                patch.AddModule(flatDraft);
                Assert.IsTrue(StationEditSession.TryApplyCells(host, patch, "pave lawns", null, out _, out var code), code);

                var worldRoot = host.Coordinator.World.Root;
                var grassBatches = worldRoot.GetComponentsInChildren<StationInstancedSurfaceBatch>(true)
                    .Where(b => b.name.StartsWith("grass ", StringComparison.Ordinal)).ToArray();
                Assert.AreEqual(2, grassBatches.Length, "each lawn variant in the chunk gets its own 3D grass batch");

                var meadowBatch = grassBatches.Single(b => b.name.Contains("|meadow"));
                var stoneBatch = grassBatches.Single(b => b.name.Contains("|stepping-stone"));
                Assert.AreEqual(1, meadowBatch.Matrices.Length);
                Assert.AreEqual(1, stoneBatch.Matrices.Length);
                Assert.IsTrue(meadowBatch.SkipOnLowDetail);
                Assert.IsTrue(meadowBatch.SkipWhenOtherLevel);
                Assert.IsNotNull(meadowBatch.MidDetailMesh);
                Assert.AreEqual(1f + StationLawnGrass.GrassRootOffsetY(false, "meadow"), meadowBatch.Matrices[0].m13, 1e-4f,
                    "raised meadow 3D grass roots cleanly on top of the 10 cm turf");
                Assert.AreEqual(1f + StationLawnGrass.GrassRootOffsetY(true, "stepping-stone"), stoneBatch.Matrices[0].m13, 1e-4f,
                    "flush stepping-stone 3D grass roots cleanly on top of the 4 mm flush pad");
                Assert.AreEqual(1f, meadowBatch.Matrices[0].lossyScale.y, 1e-4f, "raised grass blades keep full 1:1 height");
                Assert.AreEqual(1f, stoneBatch.Matrices[0].lossyScale.y, 1e-4f, "flush grass blades keep full 1:1 height (never squashed)");

                // 2. Local erase: remove the meadow lawn -> meadow grass batch retires cleanly, stone batch stays.
                var removePatch = new StationCellPatch();
                removePatch.RemoveModuleIds.Add("ln-raised");
                Assert.IsTrue(StationEditSession.TryApplyCells(host, removePatch, "remove lawn", null, out _, out code), code);

                var afterGrass = worldRoot.GetComponentsInChildren<StationInstancedSurfaceBatch>(true)
                    .Where(b => b.name.StartsWith("grass ", StringComparison.Ordinal)).ToArray();
                Assert.AreEqual(1, afterGrass.Length, "erasing a lawn tile retires its 3D grass batch");
                Assert.IsTrue(afterGrass[0].name.Contains("|stepping-stone"));

                // 3. Undo restores the meadow 3D grass batch cleanly.
                Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
                var undoGrass = worldRoot.GetComponentsInChildren<StationInstancedSurfaceBatch>(true)
                    .Where(b => b.name.StartsWith("grass ", StringComparison.Ordinal)).ToArray();
                Assert.AreEqual(2, undoGrass.Length, "undo restores the retired 3D grass batch");
            } finally {
                StationEditHost.ResetForTests();
                UnityEngine.Object.DestroyImmediate(hostGo);
                StationEditSession.Reset();
                StationSurfaceTool.Reset();
                StationToolSelection.Reset();
                StationRenderers.Clear();
                StationCommandHandlers.Clear();
            }
        }

        [Test]
        public void RenderGpuShowcaseOfAllSevenLawnVariantsRaisedAndFlush() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "RuntimeCatalogue.asset must exist");

            // Build a 22 x 8 ground terrace with all 7 lawn variants in 2 x 2 m patches:
            //   y = 5..6 : raised (0.10 m) slabs + 3D grass
            //   y = 1..2 : flush (0.004 m) slabs + 3D grass
            //   y = 3    : flush granite walkway; y = 4 : raised granite walkway
            var cells = new JArray();
            for (int x = 0; x < 22; x++) {
                for (int y = 0; y < 8; y++) {
                    cells.Add(new JObject {
                        ["x"] = x,
                        ["y"] = y,
                        ["z"] = 0,
                        ["fill"] = "solid",
                        ["finish"] = new JObject { ["top"] = "floor.concrete" },
                    });
                }
            }
            var modules = new JArray();
            int nextId = 1;
            for (int x = 0; x < 22; x++) {
                modules.Add(new JObject {
                    ["id"] = "sw-f-" + (nextId++),
                    ["type"] = "sidewalk",
                    ["x"] = x, ["y"] = 3, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["variant"] = "granite", ["flat"] = true },
                });
                modules.Add(new JObject {
                    ["id"] = "sw-r-" + (nextId++),
                    ["type"] = "sidewalk",
                    ["x"] = x, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["variant"] = "granite" },
                });
            }
            for (int v = 0; v < AllVariants.Length; v++) {
                string variant = AllVariants[v];
                int x0 = 1 + v * 3;
                for (int dx = 0; dx < 2; dx++) {
                    for (int dy = 0; dy < 2; dy++) {
                        // Front row: flush (flat = true)
                        var cfgFlat = new JObject { ["flat"] = true };
                        if (variant.Length > 0) cfgFlat["variant"] = variant;
                        modules.Add(new JObject {
                            ["id"] = "ln-f-" + (nextId++),
                            ["type"] = "lawn",
                            ["x"] = x0 + dx, ["y"] = 1 + dy, ["z"] = 0, ["rot"] = 0,
                            ["cfg"] = cfgFlat,
                        });
                        // Back row: raised (flat = false)
                        var cfgRaised = new JObject();
                        if (variant.Length > 0) cfgRaised["variant"] = variant;
                        modules.Add(new JObject {
                            ["id"] = "ln-r-" + (nextId++),
                            ["type"] = "lawn",
                            ["x"] = x0 + dx, ["y"] = 5 + dy, ["z"] = 0, ["rot"] = 0,
                            ["cfg"] = cfgRaised,
                        });
                    }
                }
            }

            var save = JObject.Parse(StationCellFixture.Save);
            var staticObj = (JObject)save["static"];
            staticObj["name"] = "Lawn 3D Grass Review";
            staticObj["cells"] = cells;
            staticObj["modules"] = modules;
            staticObj["roads"] = new JArray();
            staticObj["lines"] = new JArray();
            var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("lawn-3d-review", ""));
            Assert.IsNotNull(read.Document);

            var existingLights = new HashSet<GameObject>(
                UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Include).Select(l => l.gameObject));
            var root = new GameObject("lawn-3d-review-world");
            var camGo = new GameObject("lawn-3d-review-camera", typeof(Camera));
            var camera = camGo.GetComponent<Camera>();
            var repoRoot = Path.GetFullPath(Path.Combine(Application.dataPath, "..", ".."));
            var outDir = Path.Combine(repoRoot, ".preview", "unity", "lawn-grass-review");
            Directory.CreateDirectory(outDir);

            var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
            try {
                StationRenderRig.Apply(camera);
                camera.allowHDR = false;
                camera.allowMSAA = false;
                camera.nearClipPlane = 0.05f;
                camera.farClipPlane = 200f;
                camera.backgroundColor = new Color(0.76f, 0.84f, 0.92f, 1f);
                camera.clearFlags = CameraClearFlags.SolidColor;

                using var world = new StationWorldView(root.transform, "lawn-3d-review",
                    new IStationViewRenderer[] {
                        new StationCellRenderer(),
                        new StationSurfaceModuleRenderer(),
                    },
                    new StationViewAssets { Catalogue = catalogue, Shader = Shader.Find("Universal Render Pipeline/Lit") });
                world.Build(read.Document, read.Index);
                world.Activate();

                var drawer = world.Root.GetComponent<StationInstancedSurfaceDrawer>()
                    ?? root.GetComponentInChildren<StationInstancedSurfaceDrawer>(true);
                Assert.IsNotNull(drawer, "Surface renderer must install StationInstancedSurfaceDrawer");
                var grassBatches = root.GetComponentsInChildren<StationInstancedSurfaceBatch>(true)
                    .Where(b => b.name.StartsWith("grass ", StringComparison.Ordinal)).ToArray();
                Assert.AreEqual(7, grassBatches.Length, "all 7 lawn variants should emit 3D grass batches");

                // 1. Overview of all 7 variants (front = flush 4 mm, back = raised 10 cm)
                camera.fieldOfView = 40f;
                camera.transform.position = new Vector3(11.0f, 8.2f, -6.2f);
                camera.transform.LookAt(new Vector3(11.0f, 1.05f, 4.0f), Vector3.up);
                drawer.SubmitNow(camera, restrictToCamera: true);
                Assert.Greater(drawer.LastSubmittedDrawCalls, 7, "slabs and 3D grass batches must submit draw calls");
                RenderGrassPng(camera, rt, readback, Path.Combine(outDir, "all-seven-lawns.png"));
                AssertNoMagentaErrorPixels(readback, "all-seven-lawns.png");

                // 2. Close-up of stepping-stone and grass-paver (raised row)
                camera.fieldOfView = 34f;
                camera.transform.position = new Vector3(17.6f, 2.85f, 2.65f);
                camera.transform.LookAt(new Vector3(18.0f, 1.08f, 6.0f), Vector3.up);
                drawer.SubmitNow(camera, restrictToCamera: true);
                RenderGrassPng(camera, rt, readback, Path.Combine(outDir, "meadow-stones-paver-closeup.png"));
                AssertNoMagentaErrorPixels(readback, "meadow-stones-paver-closeup.png");

                // 3. Low-angle edge comparison: flush (front) vs raised (back) across meadow & striped
                camera.fieldOfView = 32f;
                camera.transform.position = new Vector3(7.6f, 1.68f, 0.35f);
                camera.transform.LookAt(new Vector3(10.5f, 1.06f, 4.6f), Vector3.up);
                drawer.SubmitNow(camera, restrictToCamera: true);
                int drawsWithGrass = drawer.LastSubmittedDrawCalls;
                RenderGrassPng(camera, rt, readback, Path.Combine(outDir, "raised-vs-flush-edge.png"));
                AssertNoMagentaErrorPixels(readback, "raised-vs-flush-edge.png");

                // 4. Verify 3D grass visibly alters the close-up frame compared to slabs alone.
                var withGrass = readback.GetPixels32();
                foreach (var gb in grassBatches) gb.ProxyRenderer.enabled = false;
                drawer.SubmitNow(camera, restrictToCamera: true);
                int drawsWithoutGrass = drawer.LastSubmittedDrawCalls;
                Assert.Greater(drawsWithGrass, drawsWithoutGrass,
                    "3D grass batches must submit draw calls (with=" + drawsWithGrass + ", without=" + drawsWithoutGrass + ")");
                RenderGrassPng(camera, rt, readback, Path.Combine(outDir, "raised-vs-flush-no-grass.png"));
                var withoutGrass = readback.GetPixels32();
                int changedPixels = 0;
                for (int i = 0; i < withGrass.Length; i++) {
                    int diff = Math.Abs(withGrass[i].r - withoutGrass[i].r)
                             + Math.Abs(withGrass[i].g - withoutGrass[i].g)
                             + Math.Abs(withGrass[i].b - withoutGrass[i].b);
                    if (diff > 18) changedPixels++;
                }
                Assert.Greater(changedPixels, 15000,
                    "3D grass blades must visibly render above both flush and raised lawn slabs (changed=" + changedPixels + ")");
            } finally {
                rt.Release();
                UnityEngine.Object.DestroyImmediate(rt);
                UnityEngine.Object.DestroyImmediate(readback);
                UnityEngine.Object.DestroyImmediate(root);
                UnityEngine.Object.DestroyImmediate(camGo);
                foreach (var light in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Include)) {
                    if (!existingLights.Contains(light.gameObject) &&
                        (light.name == StationRenderRig.KeyLightName || light.name == StationRenderRig.FillLightName)) {
                        UnityEngine.Object.DestroyImmediate(light.gameObject);
                    }
                }
            }
        }

        static void RenderGrassPng(Camera camera, RenderTexture rt, Texture2D readback, string path) {
            camera.targetTexture = rt;
            camera.Render();
            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            readback.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            readback.Apply(false, false);
            RenderTexture.active = prev;
            camera.targetTexture = null;
            File.WriteAllBytes(path, readback.EncodeToPNG());
        }

        static void AssertNoMagentaErrorPixels(Texture2D tex, string label) {
            var px = tex.GetPixels32();
            int magenta = 0;
            for (int i = 0; i < px.Length; i++) {
                if (px[i].r > 230 && px[i].g < 25 && px[i].b > 230) magenta++;
            }
            Assert.AreEqual(0, magenta, label + " must contain zero pink/magenta shader-error pixels");
        }
    }
}

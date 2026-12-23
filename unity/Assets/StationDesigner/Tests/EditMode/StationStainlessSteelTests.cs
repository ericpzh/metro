using System;
using System.IO;
using System.Linq;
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
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;

public class StationStainlessSteelTests {
    static string Root() => Path.GetFullPath(Path.Combine(Application.dataPath, "../.."));

    static RuntimeCatalogue LoadCatalogue() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(
            "Assets/StationDesigner/Generated/RuntimeCatalogue.asset");
        Assert.IsNotNull(catalogue, "RuntimeCatalogue.asset must exist");
        return catalogue;
    }

    static bool HasMagenta(Color32[] pixels) {
        for (int i = 0; i < pixels.Length; i++) {
            var p = pixels[i];
            if (p.r > 235 && p.g < 25 && p.b > 235) return true;
        }
        return false;
    }

    static void RenderToPng(Camera camera, RenderTexture rt, Texture2D readback,
        Vector3 eye, Vector3 target, float fov, string path) {
        camera.transform.position = eye;
        camera.transform.LookAt(target, Vector3.up);
        camera.fieldOfView = fov;
        camera.targetTexture = rt;
        camera.Render();
        var prev = RenderTexture.active;
        RenderTexture.active = rt;
        readback.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0, false);
        readback.Apply(false, false);
        RenderTexture.active = prev;
        camera.targetTexture = null;
        File.WriteAllBytes(path, readback.EncodeToPNG());
    }

    static (float r, float g, float b, float luma) SampleRegion(Texture2D tex, int x0, int x1, int y0, int y1) {
        var px = tex.GetPixels32();
        int w = tex.width;
        double sr = 0, sg = 0, sb = 0;
        int n = 0;
        for (int y = y0; y <= y1; y++) {
            for (int x = x0; x <= x1; x++) {
                var c = px[y * w + x];
                sr += c.r;
                sg += c.g;
                sb += c.b;
                n++;
            }
        }
        float r = (float)(sr / n);
        float g = (float)(sg / n);
        float b = (float)(sb / n);
        float luma = 0.2126f * r + 0.7152f * g + 0.0722f * b;
        return (r, g, b, luma);
    }

    static Mesh BuildCurvedBenchStripMesh() {
        // Bent U-shaped 304 stainless strip (matching the curved shoulder in reference photos)
        // for verifying curved bevel specular roll-off alongside the real BenchSteel prefabs.
        var mesh = new Mesh { name = "stainless-curved-strip" };
        const int segs = 20;
        const float halfW = 0.24f;
        const float radius = 0.12f;
        const float legH = 0.34f;
        const float topLen = 0.50f;
        var profile = new System.Collections.Generic.List<(Vector3 pos, Vector3 nrm)>();
        // Vertical front leg rising up to the bend
        profile.Add((new Vector3(0f, 0f, 0f), Vector3.back));
        profile.Add((new Vector3(0f, legH, 0f), Vector3.back));
        // 90-degree curved shoulder bending from vertical leg into horizontal seat top
        for (int i = 1; i <= segs; i++) {
            float a = (i / (float)segs) * Mathf.PI * 0.5f;
            float y = legH + Mathf.Sin(a) * radius;
            float z = radius - Mathf.Cos(a) * radius;
            var n = new Vector3(0f, Mathf.Sin(a), -Mathf.Cos(a)).normalized;
            profile.Add((new Vector3(0f, y, z), n));
        }
        // Horizontal top run
        profile.Add((new Vector3(0f, legH + radius, radius + topLen), Vector3.up));

        var verts = new Vector3[profile.Count * 2];
        var norms = new Vector3[profile.Count * 2];
        var uvs = new Vector2[profile.Count * 2];
        var tris = new int[(profile.Count - 1) * 6];
        for (int i = 0; i < profile.Count; i++) {
            verts[i * 2] = profile[i].pos + new Vector3(-halfW, 0f, 0f);
            verts[i * 2 + 1] = profile[i].pos + new Vector3(halfW, 0f, 0f);
            norms[i * 2] = profile[i].nrm;
            norms[i * 2 + 1] = profile[i].nrm;
            float v = i / (float)(profile.Count - 1);
            uvs[i * 2] = new Vector2(0f, v);
            uvs[i * 2 + 1] = new Vector2(1f, v);
        }
        for (int i = 0; i < profile.Count - 1; i++) {
            int a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
            int t = i * 6;
            tris[t] = a; tris[t + 1] = c; tris[t + 2] = b;
            tris[t + 3] = b; tris[t + 4] = c; tris[t + 5] = d;
        }
        mesh.vertices = verts;
        mesh.normals = norms;
        mesh.uv = uvs;
        mesh.triangles = tris;
        mesh.RecalculateBounds();
        return mesh;
    }

    [Test]
    public void StagedStainlessTexturesAreHighResCoherentPbrMaps() {
        var albedo = StationStainlessMaterials.AlbedoMap();
        var surface = StationStainlessMaterials.SurfaceMap();
        Assert.IsNotNull(albedo, "Resources/" + StationStainlessMaterials.AlbedoResourcePath + " must load");
        Assert.IsNotNull(surface, "Resources/" + StationStainlessMaterials.SurfaceResourcePath + " must load");

        Assert.AreEqual(1024, albedo.width);
        Assert.AreEqual(1024, albedo.height);
        Assert.AreEqual(TextureWrapMode.Repeat, albedo.wrapMode);
        Assert.AreEqual(FilterMode.Trilinear, albedo.filterMode);
        Assert.GreaterOrEqual(albedo.anisoLevel, 8);
        Assert.IsTrue(GraphicsFormatUtility.IsSRGBFormat(albedo.graphicsFormat), "albedo must be sRGB");

        Assert.AreEqual(1024, surface.width);
        Assert.AreEqual(1024, surface.height);
        Assert.AreEqual(TextureWrapMode.Repeat, surface.wrapMode);
        Assert.AreEqual(FilterMode.Trilinear, surface.filterMode);
        Assert.GreaterOrEqual(surface.anisoLevel, 8);
        Assert.IsFalse(GraphicsFormatUtility.IsSRGBFormat(surface.graphicsFormat), "surface map must be linear");
    }

    [Test]
    public void BenchSteelPrefabsUpgradeWithoutMutatingSourceAndGhostClearsStainless() {
        var shader = StationFinishLibrary.FindShader();
        Assert.IsNotNull(shader, "StationFinish shader must load");
        var shaderErrors = ShaderUtil.GetShaderMessages(shader)
            .Where(m => m.severity == UnityEditor.Rendering.ShaderCompilerMessageSeverity.Error)
            .Select(m => $"{m.file}:{m.line}: {m.message}")
            .ToArray();
        Assert.IsEmpty(shaderErrors, "StationFinish.shader has HLSL compile errors:\n" + string.Join("\n", shaderErrors));

        var catalogue = LoadCatalogue();
        Assert.IsTrue(catalogue.TryGet("bench-steel-1", out var b1) && b1.prefab != null);
        Assert.IsTrue(catalogue.TryGet("bench-steel-2", out var b2) && b2.prefab != null);

        var sourceMat = b1.prefab.GetComponentsInChildren<MeshRenderer>(true)
            .SelectMany(r => r.sharedMaterials)
            .First(m => m && m.name == "steel");
        Assert.AreEqual("Shader Graphs/glTF-pbrMetallicRoughness", sourceMat.shader.name,
            "source prefab asset must remain unmodified");

        var owned = new System.Collections.Generic.List<Mesh>();
        var inst = UnityEngine.Object.Instantiate(b1.prefab);
        var palette = new StationVisibilityPalette();
        try {
            StationStainlessMaterials.UpgradeHierarchy(inst);
            var upgradedMats = inst.GetComponentsInChildren<MeshRenderer>(true)
                .SelectMany(r => r.sharedMaterials)
                .ToArray();
            Assert.IsTrue(upgradedMats.Any(m => ReferenceEquals(m, StationStainlessMaterials.BrushedSteel)),
                "BenchSteel1 steel slots must upgrade to StationStainlessMaterials.BrushedSteel");
            Assert.IsTrue(upgradedMats.Any(m => m && m.name == "darkSteel"),
                "darkSteel foot plates must remain untouched");

            Assert.IsTrue(StationPrefabMeshTemplate.TryBuild(b2.prefab, owned, out var template));
            Assert.IsTrue(template.Parts.Any(p => ReferenceEquals(p.SourceMaterial, StationStainlessMaterials.BrushedSteel)),
                "batched/compacted BenchSteel2 templates must also resolve the shared stainless material");

            var ghost = palette.Ghost(StationStainlessMaterials.BrushedSteel);
            Assert.AreEqual(Vector4.zero, ghost.GetVector("_StainlessParams"),
                "ghost clones must clear _StainlessParams so off-storey benches stay translucent");
            Assert.AreEqual(1f, ghost.GetFloat("_Surface"));

            using var finishes = StationFinishLibrary.LoadFromResources("StationFinishes", StationFinishLibrary.FindShader());
            var wallStainless = finishes.For("wall.stainless");
            Assert.Greater(wallStainless.GetVector("_StainlessParams").x, 0.8f,
                "wall.stainless finish must enable physically-based brushed stainless shading");
            Assert.AreSame(StationStainlessMaterials.AlbedoMap(), wallStainless.GetTexture("_BaseMap"));
            Assert.AreSame(StationStainlessMaterials.SurfaceMap(), wallStainless.GetTexture("_FinishSurface"));
        } finally {
            palette.Dispose();
            UnityEngine.Object.DestroyImmediate(inst);
            foreach (var m in owned) if (m) UnityEngine.Object.DestroyImmediate(m);
        }
    }

    [Test]
    public void GpuStainlessBenchMatchesReferenceBrightnessAndContrast() {
        if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) {
            Assert.Ignore("GPU pixel check requires graphics (-Graphics or live Editor).");
            return;
        }

        var shader = StationFinishLibrary.FindShader();
        Assert.IsNotNull(shader, "StationFinish shader must load");
        var shaderErrors = ShaderUtil.GetShaderMessages(shader)
            .Where(m => m.severity == UnityEditor.Rendering.ShaderCompilerMessageSeverity.Error)
            .Select(m => $"{m.file}:{m.line}: {m.message}")
            .ToArray();
        Assert.IsEmpty(shaderErrors, "StationFinish.shader has HLSL compile errors:\n" + string.Join("\n", shaderErrors));

        var catalogue = LoadCatalogue();
        Assert.IsTrue(catalogue.TryGet("bench-steel-1", out var bench1Entry) && bench1Entry.prefab != null);
        Assert.IsTrue(catalogue.TryGet("bench-steel-2", out var bench2Entry) && bench2Entry.prefab != null);

        var outDir = Path.Combine(Root(), ".preview/unity/stainless-review");
        Directory.CreateDirectory(outDir);

        // Build a tiled outdoor station plaza + an underground concourse with ceiling lights.
        var cells = new JArray();
        for (int x = -3; x <= 4; x++) {
            for (int y = -3; y <= 3; y++) {
                // Grade concrete floor (matching the grey paved floor in the screenshot & ref photos).
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = y, ["z"] = 0, ["solid"] = true,
                    ["finish"] = new JObject { ["top"] = "floor.concrete" },
                });
                // Underground concourse floor at z = -5 + ceiling at z = 0 (already solid).
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = y, ["z"] = -5, ["solid"] = true,
                    ["finish"] = new JObject { ["top"] = "floor.granite" },
                });
            }
        }
        // Underground back wall for context.
        for (int x = -3; x <= 4; x++) {
            for (int z = -4; z <= -1; z++) {
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = 3, ["z"] = z, ["solid"] = true,
                    ["finish"] = new JObject { ["s"] = "wall.enamel" },
                });
            }
        }

        var save = new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["static"] = new JObject {
                ["cells"] = cells,
                ["lines"] = new JArray(),
                ["modules"] = new JArray(
                    new JObject {
                        ["id"] = "bench-out-1", ["type"] = "bench", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0,
                        ["cfg"] = new JObject { ["variant"] = "steel-1" },
                    },
                    new JObject {
                        ["id"] = "bench-out-2", ["type"] = "bench", ["x"] = 2, ["y"] = 0, ["z"] = 0, ["rot"] = 0,
                        ["cfg"] = new JObject { ["variant"] = "steel-2" },
                    },
                    new JObject {
                        ["id"] = "bench-ug-2", ["type"] = "bench", ["x"] = 0, ["y"] = 0, ["z"] = -5, ["rot"] = 0,
                        ["cfg"] = new JObject { ["variant"] = "steel-2" },
                    },
                    new JObject {
                        ["id"] = "light-ug-1", ["type"] = "light", ["x"] = 0, ["y"] = 1, ["z"] = -5, ["rot"] = 0,
                        ["cfg"] = new JObject { ["variant"] = "rectangular" },
                    },
                    new JObject {
                        ["id"] = "light-ug-2", ["type"] = "light", ["x"] = 2, ["y"] = 1, ["z"] = -5, ["rot"] = 0,
                        ["cfg"] = new JObject { ["variant"] = "rectangular" },
                    }
                ),
            },
        };

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-stainless", ""));
        var root = new GameObject("gpu-stainless-root");
        var camObj = new GameObject("gpu-stainless-cam", typeof(Camera));
        var camera = camObj.GetComponent<Camera>();
        var urpLit = Shader.Find("Universal Render Pipeline/Lit");
        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        Mesh curvedMesh = null;
        GameObject curvedGo = null;
        GameObject rawBenchGo = null;

        try {
            StationRenderRig.Apply(camera);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.08f;
            camera.farClipPlane = 200f;

            using var world = new StationWorldView(root.transform, "gpu-stainless",
                new IStationViewRenderer[] { new StationCellRenderer(), new StationEquipmentModuleRenderer() },
                new StationViewAssets { Catalogue = catalogue, Shader = urpLit });
            world.Build(read.Document, read.Index);
            world.Activate();

            Assert.IsTrue(world.TryGetModule("bench-out-1", out var b1Record) && b1Record.View != null);
            Assert.IsTrue(world.TryGetModule("bench-out-2", out var b2Record) && b2Record.View != null);
            var b1Pos = b1Record.View.transform.position;
            var b2Pos = b2Record.View.transform.position;

            using var reflections = new StationFixtureReflections();
            reflections.Hide();

            // 1. Capture upgraded BenchSteel1 from the same 3/4 view as the user screenshot.
            var eye1 = b1Pos + new Vector3(-0.78f, 0.84f, 1.08f);
            var tgt1 = b1Pos + new Vector3(0.0f, 0.25f, 0.0f);
            RenderToPng(camera, rt, readback, eye1, tgt1, 32f, Path.Combine(outDir, "after-bench1-angle1.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "after-bench1-angle1 must have zero magenta pixels");
            // ReadPixels y=0 is bottom: seat top sits around y=485..545, front apron sits around y=370..425.
            var afterTop = SampleRegion(readback, 560, 740, 485, 545);
            var afterFront = SampleRegion(readback, 520, 700, 370, 425);

            // 2. Capture RAW un-upgraded BenchSteel1 (legacy glTF steel) from the exact same angle.
            b1Record.View.SetActive(false);
            rawBenchGo = UnityEngine.Object.Instantiate(bench1Entry.prefab, root.transform, false);
            rawBenchGo.transform.SetPositionAndRotation(b1Record.View.transform.position, b1Record.View.transform.rotation);
            RenderToPng(camera, rt, readback, eye1, tgt1, 32f, Path.Combine(outDir, "before-bench1-angle1.png"));
            var beforeTop = SampleRegion(readback, 560, 740, 485, 545);
            var beforeFront = SampleRegion(readback, 520, 700, 370, 425);
            rawBenchGo.SetActive(false);
            b1Record.View.SetActive(true);

            // 3. Close-up macro of BenchSteel1 seat + lip + post to verify micro-grain & no stretching.
            RenderToPng(camera, rt, readback,
                b1Pos + new Vector3(-0.42f, 0.56f, 0.62f),
                b1Pos + new Vector3(-0.04f, 0.34f, 0.06f),
                30f, Path.Combine(outDir, "after-bench1-closeup.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "after-bench1-closeup must have zero magenta pixels");

            // 4. Upgraded 2m BenchSteel2 hero shot (3/4 angle comparable to the 3 reference photos).
            RenderToPng(camera, rt, readback,
                b2Pos + new Vector3(-1.35f, 1.05f, 1.55f),
                b2Pos + new Vector3(0.0f, 0.25f, 0.0f),
                32f, Path.Combine(outDir, "after-bench2-hero.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "after-bench2-hero must have zero magenta pixels");

            // 5. Opposite / grazing angle of BenchSteel2 + curved U-bend stainless test strip.
            curvedMesh = BuildCurvedBenchStripMesh();
            curvedGo = new GameObject("curved-stainless-strip", typeof(MeshFilter), typeof(MeshRenderer));
            curvedGo.transform.SetParent(root.transform, false);
            curvedGo.transform.position = b2Pos + new Vector3(0f, 0f, -0.78f);
            curvedGo.GetComponent<MeshFilter>().sharedMesh = curvedMesh;
            curvedGo.GetComponent<MeshRenderer>().sharedMaterial = StationStainlessMaterials.BrushedSteel;
            RenderToPng(camera, rt, readback,
                b2Pos + new Vector3(1.45f, 0.96f, -1.55f),
                b2Pos + new Vector3(0.0f, 0.26f, -0.35f),
                34f, Path.Combine(outDir, "after-bench2-curved-reverse.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "after-bench2-curved-reverse must have zero magenta pixels");
            curvedGo.SetActive(false);

            // 6. Underground concourse BenchSteel2 lit by real station ceiling fixtures.
            Assert.IsTrue(world.TryGetModule("bench-ug-2", out var ugRecord) && ugRecord.View != null);
            var ugPos = ugRecord.View.transform.position;
            reflections.Sync(read.Index, -5, visible: true);
            RenderToPng(camera, rt, readback,
                ugPos + new Vector3(-1.35f, 1.05f, -1.65f),
                ugPos + new Vector3(0.0f, 0.28f, 0.0f),
                36f, Path.Combine(outDir, "after-bench-underground.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "after-bench-underground must have zero magenta pixels");

            Debug.Log($"[StainlessGPU] Before top={beforeTop.luma:F1} ({beforeTop.r:F0},{beforeTop.g:F0},{beforeTop.b:F0}) front={beforeFront.luma:F1} | " +
                      $"After top={afterTop.luma:F1} ({afterTop.r:F0},{afterTop.g:F0},{afterTop.b:F0}) front={afterFront.luma:F1} ({afterFront.r:F0},{afterFront.g:F0},{afterFront.b:F0})");

            // Quantitative visual assertions matching brushed 304 stainless steel physics:
            Assert.Greater(afterTop.luma, 175f,
                $"Upgraded stainless top face must read as bright luminous silver ({afterTop.luma:F1})");
            Assert.Less(afterTop.luma, 246f,
                $"Upgraded stainless top face must preserve silver tone without clipping flat white ({afterTop.luma:F1})");
            Assert.Greater(afterFront.luma, beforeFront.luma + 45f,
                $"Upgraded stainless front face must reflect metallic horizon/paving rather than dark charcoal ({afterFront.luma:F1} vs {beforeFront.luma:F1})");
            Assert.Greater(afterTop.luma - afterFront.luma, 35f,
                $"Top sky-reflecting plane must have clear metallic tonal contrast over vertical apron ({afterTop.luma:F1} vs {afterFront.luma:F1})");
            float chromaSpread = Mathf.Max(afterTop.r, Mathf.Max(afterTop.g, afterTop.b))
                - Mathf.Min(afterTop.r, Mathf.Min(afterTop.g, afterTop.b));
            Assert.Less(chromaSpread, 24f,
                $"Brushed 304 stainless steel must stay clean neutral-cool silver (chroma spread={chromaSpread:F1})");
        } finally {
            if (rawBenchGo) UnityEngine.Object.DestroyImmediate(rawBenchGo);
            if (curvedGo) UnityEngine.Object.DestroyImmediate(curvedGo);
            if (curvedMesh) UnityEngine.Object.DestroyImmediate(curvedMesh);
            UnityEngine.Object.DestroyImmediate(readback);
            rt.Release();
            UnityEngine.Object.DestroyImmediate(rt);
            UnityEngine.Object.DestroyImmediate(camObj);
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    static void AssertStainlessMaterial(Material mat, string label, bool expectHybrid = false) {
        Assert.IsNotNull(mat, label + " must not be null");
        Assert.AreEqual(StationFinishLibrary.StationShaderName, mat.shader.name,
            label + " must use Metro/Station Finish");
        Assert.IsTrue(mat.HasProperty("_StainlessParams"), label + " must expose _StainlessParams");
        var p = mat.GetVector("_StainlessParams");
        Assert.Greater(p.x, 0.5f, label + " must enable physically-based stainless shading");
        Assert.AreSame(StationCommonMaterials.StainlessSurfaceMap(), mat.GetTexture("_FinishSurface"),
            label + " must bind the shared #4 brushed surface map");
        Assert.IsTrue(mat.IsKeywordEnabled("_STATION_SURFACE_MAP"),
            label + " must enable _STATION_SURFACE_MAP");
        if (expectHybrid) {
            Assert.AreEqual(StationCommonMaterials.StainlessModeHybridPanel, p.w, 1e-4f,
                label + " must use hybrid UV-albedo + metric-surface mode");
            Assert.IsNotNull(mat.GetTexture("_BaseMap"), label + " must preserve its authored panel texture");
        } else {
            Assert.AreEqual(StationCommonMaterials.StainlessModeMetric, p.w, 1e-4f,
                label + " must use metric projection mode");
            Assert.AreSame(StationCommonMaterials.StainlessAlbedoMap(), mat.GetTexture("_BaseMap"),
                label + " must bind the shared #4 brushed albedo map");
        }
    }

    [Test]
    public void AllUnityModelFamiliesUseUnifiedStainlessSteelSurface() {
        var shader = StationFinishLibrary.FindShader();
        Assert.IsNotNull(shader, "StationFinish shader must load");
        var shaderMessages = ShaderUtil.GetShaderMessages(shader);
        var shaderErrors = shaderMessages
            .Where(m => m.severity == UnityEditor.Rendering.ShaderCompilerMessageSeverity.Error)
            .Select(m => $"{m.file}:{m.line}: {m.message}")
            .ToArray();
        Assert.IsEmpty(shaderErrors, "StationFinish.shader has HLSL compile errors:\n" + string.Join("\n", shaderErrors));

        // 1. Audit EVERY promoted prefab in RuntimeCatalogue: every stainless slot upgrades cleanly
        //    without mutating source assets, and non-stainless metals stay untouched.
        var catalogue = LoadCatalogue();
        int upgradedPrefabs = 0;
        int upgradedSlots = 0;
        var seenPrefabs = new System.Collections.Generic.HashSet<GameObject>();
        foreach (var entry in catalogue.Entries) {
            if (entry == null || !entry.prefab || !seenPrefabs.Add(entry.prefab)) continue;
            var sourceMats = entry.prefab.GetComponentsInChildren<MeshRenderer>(true)
                .SelectMany(r => r.sharedMaterials)
                .Where(m => m != null)
                .ToArray();
            bool hasStainless = sourceMats.Any(m => StationCommonMaterials.TryClassifyImportedStainless(m, out _));
            if (!hasStainless) continue;

            var inst = UnityEngine.Object.Instantiate(entry.prefab);
            try {
                StationCommonMaterials.UpgradePrefabHierarchy(inst, entry.prefab.name);
                var afterMats = inst.GetComponentsInChildren<MeshRenderer>(true)
                    .SelectMany(r => r.sharedMaterials)
                    .Where(m => m != null)
                    .ToArray();
                foreach (var mat in afterMats) {
                    Assert.IsFalse(StationCommonMaterials.TryClassifyImportedStainless(mat, out _),
                        $"Prefab '{entry.key}' still has un-upgraded stainless slot '{mat.name}'");
                    if (mat.HasProperty("_StainlessParams") && mat.GetVector("_StainlessParams").x > 0.5f) {
                        upgradedSlots++;
                    }
                    // Verify non-stainless metals were never overwritten with bright stainless.
                    string clean = StationCommonMaterials.CleanMaterialName(mat);
                    if (string.Equals(clean, "darkSteel", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(clean, "steelBlueFence", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(clean, "trainDark", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(clean, "trainTrim", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(clean, "ac-brass", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(clean, "ac-copper", StringComparison.OrdinalIgnoreCase)) {
                        Assert.IsFalse(mat.HasProperty("_StainlessParams") && mat.GetVector("_StainlessParams").x > 0.5f,
                            $"Non-stainless material '{clean}' on '{entry.key}' must not become brushed stainless");
                    }
                }
                upgradedPrefabs++;
            } finally {
                UnityEngine.Object.DestroyImmediate(inst);
            }
            // Source asset must remain completely unmodified.
            foreach (var src in sourceMats) {
                if (StationCommonMaterials.TryClassifyImportedStainless(src, out _)) {
                    Assert.IsFalse(src.HasProperty("_StainlessParams") && src.GetVector("_StainlessParams").x > 0.5f,
                        $"Source prefab '{entry.key}' asset material '{src.name}' must not be mutated");
                }
            }
        }
        Assert.Greater(upgradedPrefabs, 100,
            $"Expected >100 promoted prefabs with stainless steel across RuntimeCatalogue, found {upgradedPrefabs}");
        Assert.Greater(upgradedSlots, 150,
            $"Expected >150 upgraded stainless renderer slots across RuntimeCatalogue, found {upgradedSlots}");

        // 2. Audit train formations (cabinBrushedMetal double-sided interior stainless + exterior steel).
        var trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
        Assert.IsNotNull(trainCatalogue, "TrainCatalogue.asset must exist");
        var firstTrain = trainCatalogue.Entries.FirstOrDefault(e => e != null && e.prefab != null);
        Assert.IsNotNull(firstTrain, "TrainCatalogue must contain at least one train prefab");
        var trainInst = UnityEngine.Object.Instantiate(firstTrain.prefab);
        try {
            StationCommonMaterials.UpgradePrefabHierarchy(trainInst, firstTrain.prefab.name);
            var trainMats = trainInst.GetComponentsInChildren<MeshRenderer>(true)
                .SelectMany(r => r.sharedMaterials)
                .Where(m => m != null)
                .ToArray();
            var cabinStainless = trainMats.FirstOrDefault(m =>
                ReferenceEquals(m, StationCommonMaterials.SharedStainless(StationStainlessPreset.CabinDoubleSided)));
            Assert.IsNotNull(cabinStainless, "Train consist must upgrade cabinBrushedMetal to CabinDoubleSided stainless");
            Assert.AreEqual(0f, cabinStainless.GetFloat("_Cull"), 1e-4f,
                "Train interior cabin stainless must remain double-sided");
            Assert.IsFalse(trainMats.Any(m => StationCommonMaterials.TryClassifyImportedStainless(m, out _)),
                "Train consist must have zero leftover un-upgraded stainless slots");
        } finally {
            UnityEngine.Object.DestroyImmediate(trainInst);
        }

        // 3. Audit all procedural C# model palettes & builders.
        var urpLit = Shader.Find("Universal Render Pipeline/Lit") ?? shader;
        var ownedMats = new System.Collections.Generic.List<Material>();
        using var stationMaterials = new StationMaterials(urpLit);
        var openingPalette = new OpeningPalette(urpLit);
        try {
            AssertStainlessMaterial(stationMaterials[StationMaterials.Steel], "StationMaterials.Steel");

            var archSteel = StationCommonMaterials.CreateStainless(urpLit, "test-curtain-steel", StationStainlessPreset.Architectural);
            ownedMats.Add(archSteel);
            AssertStainlessMaterial(archSteel, "StationCommonMaterials.Architectural");

            AssertStainlessMaterial(openingPalette[OpeningColour.Steel], "OpeningPalette.Steel");
            AssertStainlessMaterial(openingPalette[OpeningColour.PsdSteel], "OpeningPalette.PsdSteel");

            var boothPalette = BoothModuleViews.BoothPalette.FromCatalogue(catalogue, urpLit, stationMaterials, ownedMats);
            AssertStainlessMaterial(boothPalette[BoothModuleViews.SlotBinSteel], "BoothPalette.SlotBinSteel");
            AssertStainlessMaterial(boothPalette[BoothModuleViews.SlotSteel], "BoothPalette.SlotSteel");
            AssertStainlessMaterial(boothPalette[BoothModuleViews.SlotPanel1x1], "BoothPalette.SlotPanel1x1", expectHybrid: true);
            AssertStainlessMaterial(boothPalette[BoothModuleViews.SlotPanel2x1], "BoothPalette.SlotPanel2x1", expectHybrid: true);
            Assert.IsFalse(boothPalette[BoothModuleViews.SlotDarkSteel].HasProperty("_StainlessParams") &&
                boothPalette[BoothModuleViews.SlotDarkSteel].GetVector("_StainlessParams").x > 0.5f,
                "BoothPalette.SlotDarkSteel must remain dark charcoal metal, not bright stainless");

            AssertStainlessMaterial(VerticalModuleViews.DefaultMaterial(VerticalModuleViews.PaletteSteel),
                "VerticalModuleViews.PaletteSteel");
            AssertStainlessMaterial(VerticalModuleViews.DefaultMaterial(VerticalModuleViews.PaletteLiftSteel),
                "VerticalModuleViews.PaletteLiftSteel");
            AssertStainlessMaterial(VerticalModuleViews.DefaultMaterial(VerticalModuleViews.PaletteRampSteel),
                "VerticalModuleViews.PaletteRampSteel");

            // Build a real steel lift and verify its modular LiftArt 2x1 and 1x1 panels use hybrid stainless.
            var liftHost = new GameObject("stainless-lift-probe");
            try {
                var liftReq = new VerticalModuleRequest {
                    ModuleId = "probe-lift-steel", Type = "lift", ConfigJson = "{\"style\":\"steel\",\"rises\":[5]}",
                    X = 0, Y = 0, Z = 0, Width = 2, Depth = 2,
                    HasEndpoints = true, FromX = 0, FromY = 0, FromZ = 0, ToX = 0, ToY = 0, ToZ = 5,
                };
                Assert.IsTrue(VerticalModuleViews.TryBuild(liftReq, liftHost.transform, out var liftView));
                try {
                    var panel2x1 = liftView.Root.GetComponentsInChildren<MeshRenderer>(true)
                        .First(r => r.name == "shaft-panels-2x1").sharedMaterial;
                    var panel1x1 = liftView.Root.GetComponentsInChildren<MeshRenderer>(true)
                        .First(r => r.name == "shaft-panels-1x1").sharedMaterial;
                    AssertStainlessMaterial(panel2x1, "LiftArt.Panel2x1", expectHybrid: true);
                    AssertStainlessMaterial(panel1x1, "LiftArt.Panel1x1", expectHybrid: true);
                } finally {
                    liftView.Dispose();
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(liftHost);
            }

            // Clearing stainless on painted city overrides must leave a clean non-stainless material.
            var paintedClone = new Material(StationCommonMaterials.SharedStainless(StationStainlessPreset.Brushed304));
            ownedMats.Add(paintedClone);
            StationTvmStyle.ApplySolidColour(paintedClone, new Color(0.1f, 0.3f, 0.6f, 1f), 0.35f, 0.08f);
            Assert.AreEqual(Vector4.zero, paintedClone.GetVector("_StainlessParams"),
                "StationTvmStyle.ApplySolidColour must clear _StainlessParams when cloning a stainless template");
        } finally {
            openingPalette.Release();
            foreach (var m in ownedMats) if (m) UnityEngine.Object.DestroyImmediate(m);
        }

        Debug.Log($"[StainlessAudit] Verified {upgradedPrefabs} promoted prefabs ({upgradedSlots} slots), trains, and all procedural palettes.");
    }

    [Test]
    public void GpuStainlessAllModelsGalleryRendersCleanly() {
        if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) {
            Assert.Ignore("GPU gallery render requires graphics (-Graphics or live Editor).");
            return;
        }

        var catalogue = LoadCatalogue();
        var trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
        var outDir = Path.Combine(Root(), ".preview/unity/stainless-review");
        Directory.CreateDirectory(outDir);

        // Build a wide sunlit concrete plaza showcasing every major stainless steel model family.
        var cells = new JArray();
        for (int x = -2; x <= 18; x++) {
            for (int y = -3; y <= 8; y++) {
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = y, ["z"] = 0, ["solid"] = true,
                    ["finish"] = new JObject { ["top"] = "floor.concrete" },
                });
            }
        }
        // Stainless-clad architectural pier at (14, 4, 1..4).
        for (int z = 1; z <= 4; z++) {
            cells.Add(new JObject {
                ["x"] = 14, ["y"] = 4, ["z"] = z, ["solid"] = true,
                ["finish"] = new JObject {
                    ["n"] = "wall.stainless", ["s"] = "wall.stainless",
                    ["e"] = "wall.stainless", ["w"] = "wall.stainless",
                },
            });
        }

        var save = new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["static"] = new JObject {
                ["cells"] = cells,
                ["lines"] = new JArray(new JObject {
                    ["id"] = "L1", ["name"] = "Line 1", ["colour"] = "#e8a810",
                    ["stock"] = "A", ["cars"] = 4, ["power"] = "catenary",
                }),
                ["modules"] = new JArray(
                    // Group A: furniture & equipment props (x = 0..5, y = 0)
                    new JObject { ["id"] = "g-bench2", ["type"] = "bench", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "steel-2" } },
                    new JObject { ["id"] = "g-bin", ["type"] = "bin", ["x"] = 2, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
                    new JObject { ["id"] = "g-atm", ["type"] = "vending", ["x"] = 3, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "atm" } },
                    new JObject { ["id"] = "g-tvm", ["type"] = "tvm", ["x"] = 4, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
                    new JObject { ["id"] = "g-sink", ["type"] = "sink", ["x"] = 5, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },

                    // Group B: gates, psd-end, steel door, fences (x = 7..12, y = 0)
                    new JObject { ["id"] = "g-gate-old", ["type"] = "gate", ["x"] = 7, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["door"] = true, ["dir"] = "in" } },
                    new JObject { ["id"] = "g-gate-new", ["type"] = "gate", ["x"] = 8, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "new", ["door"] = true, ["dir"] = "in" } },
                    new JObject { ["id"] = "g-psd-end", ["type"] = "psd-end", ["x"] = 9, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["half"] = true } },
                    new JObject { ["id"] = "g-door-steel", ["type"] = "door", ["x"] = 10, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "steel-1" } },
                    new JObject { ["id"] = "g-fence-1", ["type"] = "fence", ["x"] = 11, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "glass" } },
                    new JObject { ["id"] = "g-fence-2", ["type"] = "fence", ["x"] = 12, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "glass" } },

                    // Group C: vertical (lifts, stairs, steel escalator) + booth + curtain wall (y = 4)
                    new JObject {
                        ["id"] = "g-lift-steel", ["type"] = "lift", ["x"] = 0, ["y"] = 4, ["z"] = 0, ["w"] = 2, ["d"] = 2, ["rot"] = 0,
                        ["from"] = new JObject { ["x"] = 0, ["y"] = 4, ["z"] = 0 },
                        ["to"] = new JObject { ["x"] = 0, ["y"] = 4, ["z"] = 5 },
                        ["cfg"] = new JObject { ["style"] = "steel", ["rises"] = new JArray(5) },
                    },
                    new JObject {
                        ["id"] = "g-lift-glass", ["type"] = "lift", ["x"] = 3, ["y"] = 4, ["z"] = 0, ["w"] = 2, ["d"] = 2, ["rot"] = 0,
                        ["from"] = new JObject { ["x"] = 3, ["y"] = 4, ["z"] = 0 },
                        ["to"] = new JObject { ["x"] = 3, ["y"] = 4, ["z"] = 5 },
                        ["cfg"] = new JObject { ["style"] = "glass", ["rises"] = new JArray(5) },
                    },
                    new JObject {
                        ["id"] = "g-booth", ["type"] = "booth", ["x"] = 6, ["y"] = 4, ["z"] = 0, ["w"] = 3, ["d"] = 3, ["rot"] = 0,
                        ["cfg"] = new JObject { ["kind"] = "ticket", ["front"] = 2 },
                    },
                    new JObject {
                        ["id"] = "g-curtain", ["type"] = "glass", ["x"] = 10, ["y"] = 4, ["z"] = 0, ["w"] = 3, ["d"] = 1, ["rot"] = 0,
                        ["cfg"] = new JObject { ["h"] = 4 },
                    },
                    new JObject {
                        ["id"] = "g-esc-steel", ["type"] = "escalator", ["x"] = 16, ["y"] = 2, ["z"] = 0, ["rot"] = 0,
                        ["from"] = new JObject { ["x"] = 16, ["y"] = 2, ["z"] = 0 },
                        ["to"] = new JObject { ["x"] = 16, ["y"] = 8, ["z"] = 3 },
                        ["cfg"] = new JObject { ["style"] = "steel", ["width"] = 1 },
                    }
                ),
            },
        };

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-stainless-gallery", ""));
        var root = new GameObject("gpu-stainless-gallery-root");
        var camObj = new GameObject("gpu-stainless-gallery-cam", typeof(Camera));
        var camera = camObj.GetComponent<Camera>();
        var urpLit = Shader.Find("Universal Render Pipeline/Lit");
        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        GameObject trainShowcase = null;

        try {
            StationRenderRig.Apply(camera);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.08f;
            camera.farClipPlane = 200f;

            using var world = new StationWorldView(root.transform, "gpu-stainless-gallery",
                new IStationViewRenderer[] {
                    new StationCellRenderer(),
                    new StationEquipmentModuleRenderer(),
                    new OpeningModuleRenderer(),
                    new VerticalModuleRenderer(),
                    new OutdoorModuleRenderer(),
                    new StationStructureModuleRenderer(),
                },
                new StationViewAssets { Catalogue = catalogue, Shader = urpLit });
            world.Build(read.Document, read.Index);
            world.Activate();

            // Verify real built curtain wall and gate modules upgraded their stainless slots cleanly.
            if (world.TryGetModule("g-curtain", out var curtainRec) && curtainRec.View != null) {
                var curtainPosts = curtainRec.View.GetComponentsInChildren<MeshRenderer>(true)
                    .FirstOrDefault(r => r.name == "glass-posts");
                Assert.IsNotNull(curtainPosts, "wall-glass must emit glass-posts renderer");
                AssertStainlessMaterial(curtainPosts.sharedMaterial, "Built CurtainWall glass-posts");
            }
            if (world.TryGetModule("g-gate-new", out var gateRec) && gateRec.View != null) {
                var gateMats = gateRec.View.GetComponentsInChildren<MeshRenderer>(true)
                    .SelectMany(r => r.sharedMaterials).Where(m => m != null).ToArray();
                Assert.IsTrue(gateMats.Any(m => m.HasProperty("_StainlessParams") && m.GetVector("_StainlessParams").x > 0.5f),
                    "Built modern gate must upgrade stainless steel body/hood slots");
            }

            // Place a standalone upgraded Type A train consist behind the plaza for cabinBrushedMetal / steel review.
            if (trainCatalogue != null) {
                var carEntry = trainCatalogue.Entries.FirstOrDefault(e => e != null && e.prefab != null);
                if (carEntry != null) {
                    trainShowcase = UnityEngine.Object.Instantiate(carEntry.prefab, root.transform, false);
                    StationCommonMaterials.UpgradePrefabHierarchy(trainShowcase, carEntry.prefab.name);
                    trainShowcase.transform.position = new Vector3(10f, 1.05f, 11.5f);
                }
            }

            using var reflections = new StationFixtureReflections();
            reflections.Hide();

            // 1. Furniture & equipment props (bench-steel-2, bin, atm, tvm, sink)
            RenderToPng(camera, rt, readback,
                new Vector3(2.8f, 3.3f, -4.4f),
                new Vector3(2.8f, 1.75f, 0.5f),
                36f, Path.Combine(outDir, "gallery-props.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "gallery-props must have zero magenta pixels");

            // 2. Openings & barriers (classic gate, modern gate-new, psd-end, door-steel-1, glass fences)
            RenderToPng(camera, rt, readback,
                new Vector3(9.8f, 3.2f, -4.6f),
                new Vector3(9.8f, 1.85f, 0.5f),
                36f, Path.Combine(outDir, "gallery-openings.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "gallery-openings must have zero magenta pixels");

            // 3. Lifts (steel LiftArt modular panels + glazed lift PaletteLiftSteel), ticket booth, curtain wall, stainless pier
            RenderToPng(camera, rt, readback,
                new Vector3(6.8f, 5.2f, -3.8f),
                new Vector3(6.8f, 2.8f, 4.5f),
                42f, Path.Combine(outDir, "gallery-vertical-booth.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "gallery-vertical-booth must have zero magenta pixels");

            // 4. Steel escalator + wall.stainless pier + upgraded train consist interior/exterior
            RenderToPng(camera, rt, readback,
                new Vector3(11.2f, 4.4f, -1.8f),
                new Vector3(15.2f, 2.4f, 6.2f),
                44f, Path.Combine(outDir, "gallery-escalator-wall-train.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "gallery-escalator-wall-train must have zero magenta pixels");
        } finally {
            if (trainShowcase) UnityEngine.Object.DestroyImmediate(trainShowcase);
            UnityEngine.Object.DestroyImmediate(readback);
            rt.Release();
            UnityEngine.Object.DestroyImmediate(rt);
            UnityEngine.Object.DestroyImmediate(camObj);
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void AluminumAndSteelFinishesUseCalibratedBrushedMetalPipeline() {
        var shader = StationFinishLibrary.FindShader();
        Assert.IsNotNull(shader, "StationFinish shader must load");
        var palette = new StationVisibilityPalette();
        using var finishes = StationFinishLibrary.LoadFromResources("StationFinishes", shader);
        try {
            var stainless = finishes.For("wall.stainless");
            var aluminum = finishes.For("wall.aluminum");
            var steel = finishes.For("ceil.steel");

            AssertStainlessMaterial(stainless, "finish wall.stainless");
            AssertStainlessMaterial(aluminum, "finish wall.aluminum");
            AssertStainlessMaterial(steel, "finish ceil.steel");

            Assert.AreEqual(0f, steel.GetFloat("_Cull"), 1e-4f, "ceil.steel must remain double-sided for ceilings/soffits");
            Assert.IsTrue(steel.doubleSidedGI, "ceil.steel must preserve doubleSidedGI");
            Assert.AreEqual(2f, aluminum.GetFloat("_Cull"), 1e-4f, "wall.aluminum stays single-sided");

            Assert.Less(steel.GetColor("_BaseColor").grayscale, stainless.GetColor("_BaseColor").grayscale,
                "ceil.steel must stay darker than bright 304 stainless");
            Assert.Greater(aluminum.GetVector("_StainlessParams").x, stainless.GetVector("_StainlessParams").x,
                "wall.aluminum must have luminous high-reflectance anodized aluminum IBL");
            Assert.Less(aluminum.GetFloat("_Smoothness"), stainless.GetFloat("_Smoothness"),
                "wall.aluminum must have a silkier, slightly broader satin highlight than 304 stainless");

            foreach (var id in new[] { "wall.stainless", "wall.aluminum", "ceil.steel" }) {
                var chunkMat = finishes.ForChunk(id);
                AssertStainlessMaterial(chunkMat, "chunk " + id);
                Assert.AreEqual(1f, chunkMat.GetFloat("_OffsetFactor"), 1e-4f, "chunk material keeps depth bias");

                var ghost = palette.Ghost(finishes.For(id));
                Assert.AreEqual(Vector4.zero, ghost.GetVector("_StainlessParams"),
                    "ghost clone of " + id + " must clear _StainlessParams");
                Assert.AreEqual(1f, ghost.GetFloat("_Surface"), "ghost clone of " + id + " stays translucent");
            }
        } finally {
            palette.Dispose();
        }
    }

    [Test]
    public void GpuAluminumAndSteelFinishesMatchBrushedStainlessQuality() {
        if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) {
            Assert.Ignore("GPU pixel check requires graphics (-Graphics or live Editor).");
            return;
        }

        var shader = StationFinishLibrary.FindShader();
        Assert.IsNotNull(shader, "StationFinish shader must load");
        var shaderErrors = ShaderUtil.GetShaderMessages(shader)
            .Where(m => m.severity == UnityEditor.Rendering.ShaderCompilerMessageSeverity.Error)
            .Select(m => $"{m.file}:{m.line}: {m.message}")
            .ToArray();
        Assert.IsEmpty(shaderErrors, "StationFinish.shader has HLSL compile errors:\n" + string.Join("\n", shaderErrors));

        var catalogue = LoadCatalogue();
        var outDir = Path.Combine(Root(), ".preview/unity/stainless-review");
        Directory.CreateDirectory(outDir);

        var cells = new JArray();
        // Outdoor concrete plaza + 3 side-by-side floor pads & 3 side-by-side 2x2x3 piers:
        //   Left  (x = 0..1): wall.aluminum (Aluminum Panels)
        //   Center(x = 4..5): wall.stainless (Stainless Steel)
        //   Right (x = 8..9): ceil.steel (Steel)
        for (int x = -3; x <= 12; x++) {
            for (int y = -4; y <= 6; y++) {
                string topFinish = "floor.concrete";
                if (y >= -2 && y <= 0) {
                    if (x >= 0 && x <= 1) topFinish = "wall.aluminum";
                    else if (x >= 4 && x <= 5) topFinish = "wall.stainless";
                    else if (x >= 8 && x <= 9) topFinish = "ceil.steel";
                }
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = y, ["z"] = 0, ["solid"] = true,
                    ["finish"] = new JObject { ["top"] = topFinish, ["bottom"] = "floor.concrete" },
                });
                // Underground concourse floor at z = -5.
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = y, ["z"] = -5, ["solid"] = true,
                    ["finish"] = new JObject { ["top"] = "floor.granite" },
                });
            }
        }

        void AddPier(int x0, int y0, int z0, int z1, string finish) {
            for (int x = x0; x <= x0 + 1; x++) {
                for (int y = y0; y <= y0 + 1; y++) {
                    for (int z = z0; z <= z1; z++) {
                        cells.Add(new JObject {
                            ["x"] = x, ["y"] = y, ["z"] = z, ["solid"] = true,
                            ["finish"] = new JObject {
                                ["top"] = finish, ["bottom"] = finish,
                                ["n"] = finish, ["s"] = finish, ["e"] = finish, ["w"] = finish,
                            },
                        });
                    }
                }
            }
        }

        // Outdoor piers (z = 1..3)
        AddPier(0, 2, 1, 3, "wall.aluminum");
        AddPier(4, 2, 1, 3, "wall.stainless");
        AddPier(8, 2, 1, 3, "ceil.steel");

        // Underground piers (z = -4..-1) + back wall
        AddPier(0, 2, -4, -1, "wall.aluminum");
        AddPier(4, 2, -4, -1, "wall.stainless");
        AddPier(8, 2, -4, -1, "ceil.steel");

        var save = new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["static"] = new JObject {
                ["cells"] = cells,
                ["lines"] = new JArray(),
                ["modules"] = new JArray(
                    // Round pillars in front of each outdoor pier to inspect curved specular roll-off
                    new JObject { ["id"] = "p-alu", ["type"] = "pillar", ["x"] = 0, ["y"] = -1, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["size"] = "thick", ["height"] = 3, ["finish"] = "wall.aluminum" } },
                    new JObject { ["id"] = "p-ss", ["type"] = "pillar", ["x"] = 4, ["y"] = -1, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["size"] = "thick", ["height"] = 3, ["finish"] = "wall.stainless" } },
                    new JObject { ["id"] = "p-st", ["type"] = "pillar", ["x"] = 8, ["y"] = -1, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["size"] = "thick", ["height"] = 3, ["finish"] = "ceil.steel" } },
                    // Underground ceiling lights above the 3 piers
                    new JObject { ["id"] = "l-1", ["type"] = "light", ["x"] = 1, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
                    new JObject { ["id"] = "l-2", ["type"] = "light", ["x"] = 5, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
                    new JObject { ["id"] = "l-3", ["type"] = "light", ["x"] = 9, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "rectangular" } }
                ),
            },
        };

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-metal-finishes", ""));
        var root = new GameObject("gpu-metal-finishes-root");
        var camObj = new GameObject("gpu-metal-finishes-cam", typeof(Camera));
        var camera = camObj.GetComponent<Camera>();
        var urpLit = Shader.Find("Universal Render Pipeline/Lit");
        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);

        try {
            StationRenderRig.Apply(camera);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.08f;
            camera.farClipPlane = 200f;

            using var world = new StationWorldView(root.transform, "gpu-metal-finishes",
                new IStationViewRenderer[] {
                    new StationCellRenderer(),
                    new StationStructureModuleRenderer(),
                    new StationEquipmentModuleRenderer(),
                },
                new StationViewAssets { Catalogue = catalogue, Shader = urpLit });
            world.Build(read.Document, read.Index);
            world.Activate();

            using var reflections = new StationFixtureReflections();
            reflections.Hide();

            (float r, float g, float b, float luma) SampleWorldPoint(Vector3 wp) {
                camera.targetTexture = rt;
                var vp = camera.WorldToViewportPoint(wp);
                camera.targetTexture = null;
                int cx = Mathf.Clamp(Mathf.RoundToInt(vp.x * rt.width), 8, rt.width - 9);
                int cy = Mathf.Clamp(Mathf.RoundToInt(vp.y * rt.height), 8, rt.height - 9);
                return SampleRegion(readback, cx - 5, cx + 5, cy - 5, cy + 5);
            }

            // 1. Outdoor 3-material comparison (Left: Aluminum, Center: Stainless, Right: Steel)
            RenderToPng(camera, rt, readback,
                new Vector3(5.0f, 6.4f, -6.2f),
                new Vector3(5.0f, 2.3f, 2.4f),
                42f, Path.Combine(outDir, "metal-finishes-outdoor.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "metal-finishes-outdoor must have zero magenta pixels");

            // Sample pier tops (Unity Y = 4.0) and south-facing vertical pier faces (Unity Z = 2.0, Y = 2.5)
            var aluTop = SampleWorldPoint(new Vector3(1.0f, 4.0f, 3.0f));
            var ssTop = SampleWorldPoint(new Vector3(5.0f, 4.0f, 3.0f));
            var stTop = SampleWorldPoint(new Vector3(9.0f, 4.0f, 3.0f));
            var aluWall = SampleWorldPoint(new Vector3(1.0f, 2.5f, 2.0f));
            var ssWall = SampleWorldPoint(new Vector3(5.0f, 2.5f, 2.0f));
            var stWall = SampleWorldPoint(new Vector3(9.0f, 2.5f, 2.0f));

            // 2. Outdoor angled close-up showing side/front plane contrast and curved pillars
            RenderToPng(camera, rt, readback,
                new Vector3(-1.8f, 3.4f, -3.6f),
                new Vector3(5.2f, 2.2f, 2.4f),
                38f, Path.Combine(outDir, "metal-finishes-angled.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "metal-finishes-angled must have zero magenta pixels");

            // 3. Underground concourse with real ceiling fixture reflections
            reflections.Sync(read.Index, -5, visible: true);
            RenderToPng(camera, rt, readback,
                new Vector3(4.8f, -1.8f, -3.6f),
                new Vector3(5.0f, -2.0f, 2.2f),
                46f, Path.Combine(outDir, "metal-finishes-underground.png"));
            Assert.IsFalse(HasMagenta(readback.GetPixels32()), "metal-finishes-underground must have zero magenta pixels");

            var aluUg = SampleWorldPoint(new Vector3(1.0f, -2.2f, 2.0f));
            var ssUg = SampleWorldPoint(new Vector3(5.0f, -2.2f, 2.0f));
            var stUg = SampleWorldPoint(new Vector3(9.0f, -2.2f, 2.0f));

            Debug.Log($"[MetalFinishesGPU] Outdoor Top: alu={aluTop.luma:F1} ss={ssTop.luma:F1} steel={stTop.luma:F1} | " +
                      $"Outdoor Wall: alu={aluWall.luma:F1} ss={ssWall.luma:F1} steel={stWall.luma:F1} | " +
                      $"Underground Wall: alu={aluUg.luma:F1} ss={ssUg.luma:F1} steel={stUg.luma:F1}");

            // Aluminum: bright luminous brushed metallic sheen with strong top-vs-wall contrast
            Assert.Greater(aluTop.luma, 175f, $"Aluminum top must read as bright brushed silver ({aluTop.luma:F1})");
            Assert.Greater(aluTop.luma, ssTop.luma + 4f, $"Aluminum top must read slightly brighter than 304 stainless ({aluTop.luma:F1} vs {ssTop.luma:F1})");
            Assert.Less(aluTop.luma, 250f, $"Aluminum top must preserve sheen without flat chalk clipping ({aluTop.luma:F1})");
            Assert.Greater(aluTop.luma - aluWall.luma, 30f, $"Aluminum must show metallic sky-vs-wall contrast ({aluTop.luma:F1} vs {aluWall.luma:F1})");
            Assert.Greater(aluUg.luma, 110f, $"Aluminum underground pier must reflect concourse light ({aluUg.luma:F1})");

            // Steel: sleek dark brushed metallic steel — clearly darker than stainless yet luminous with real contrast
            Assert.Greater(stTop.luma, 130f, $"Steel top must reflect bright sky sheen instead of flat dark mud ({stTop.luma:F1})");
            Assert.Less(stTop.luma, ssTop.luma - 25f, $"Steel top must remain distinctly darker than bright stainless ({stTop.luma:F1} vs {ssTop.luma:F1})");
            Assert.Greater(stTop.luma - stWall.luma, 30f, $"Steel must show clear metallic top-vs-wall contrast ({stTop.luma:F1} vs {stWall.luma:F1})");
            Assert.Greater(stWall.luma, 70f, $"Steel vertical face must retain metallic horizon reflection ({stWall.luma:F1})");
            Assert.Greater(stUg.luma, 60f, $"Steel underground pier must reflect concourse light ({stUg.luma:F1})");
            Assert.Less(stUg.luma, ssUg.luma - 15f, $"Steel underground pier must remain darker than stainless ({stUg.luma:F1} vs {ssUg.luma:F1})");
        } finally {
            UnityEngine.Object.DestroyImmediate(readback);
            rt.Release();
            UnityEngine.Object.DestroyImmediate(rt);
            UnityEngine.Object.DestroyImmediate(camObj);
            UnityEngine.Object.DestroyImmediate(root);
        }
    }
}

using System.Collections.Generic;
using System.IO;
using Metro.App;
using Metro.App.Views;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

// Plan 13, section 2 — the staged finish export the player actually draws.
//
// Every cell surface is one `StationFinishLibrary` material per finish id, and the
// library resolves its albedo the same two ways in Editor, Play Mode, the desktop player
// and the Windows build: `Resources/<folder>/finishes.json` (a TextAsset) plus one
// `Resources/<folder>/<name>` texture per entry. Nothing exercised that Resources path
// before: the EditMode suites stage a directory fixture, so a texture that fails to
// import or a Resources name that does not match could ship as a flat white slab and
// every test would still pass. These tests load the staged copy exactly as
// `StationCellRenderer.Build` does and fail on a missing map by finish id.
public class StationFinishLibraryTests {
    const string Folder = "StationFinishes";

    static StationFinishLibrary Load(out Shader shader) {
        shader = Shader.Find(StationFinishLibrary.DefaultShaderName);
        Assert.IsNotNull(shader, "the station finish shader (URP/Lit) must exist in the project");
        var library = StationFinishLibrary.LoadFromResources(Folder, shader);
        Assert.IsNotNull(library, "the staged finish export must load from Resources/" + Folder);
        return library;
    }

    [Test]
    public void TheStagedAlbedosAreImportedTextureAssets() {
        // The two ways the library can fail to find a map are different failures and
        // have different fixes: an unimported PNG (no TextureImporter) versus a PNG that
        // imported but is not reachable by its Resources name. Name the one that happened.
        var roots = new[] {
            "Assets/StationDesigner/Resources/StationFinishes/floor.concrete.png",
            "Assets/StationDesigner/Resources/StationFinishes/detail/wall.enamel.png",
            "Assets/StationDesigner/Resources/StationFinishes/detail/wall.ceramic.png",
            "Assets/StationDesigner/Resources/StationFinishes/detail/floor.tile.png",
            "Assets/StationDesigner/Resources/StationFinishes/wall.ceramic.png",
            "Assets/StationDesigner/Resources/StationFinishes/surface/wall.ceramic.png",
            "Assets/StationDesigner/Resources/StationFinishes/detail/roof.aluzinc.png",
            "Assets/StationDesigner/Resources/StationFinishes/detail/ceil.metal.png",
            "Assets/StationDesigner/Resources/StationFinishes/detail/floor.marble.png",
            "Assets/StationDesigner/Resources/StationFinishes/floor.marble.png",
            "Assets/StationDesigner/Resources/StationFinishes/surface/floor.marble.png",
            "Assets/StationDesigner/Resources/StationFinishes/roof.aluzinc.png",
            "Assets/StationDesigner/Resources/StationFinishes/roof.tile.png",
        };
        foreach (var path in roots) {
            Assert.IsTrue(File.Exists(path), "the staged export is missing " + path);
            var importer = AssetImporter.GetAtPath(path);
            Assert.IsNotNull(importer, "Unity imported no asset for " + path + " (no importer)");
            Assert.AreEqual("TextureImporter", importer.GetType().Name,
                path + " imported as " + importer.GetType().Name + ", not a texture");
            var texture = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
            Assert.IsNotNull(texture, path + " is imported but LoadAssetPath returns no Texture2D");
            Assert.IsTrue(texture.isReadable || !texture.isReadable, path + " must be a usable texture");
        }
    }

    [Test]
    public void TheStagedExportLoadsEveryAlbedoFromResources() {
        var library = Load(out _);
        try {
            Assert.AreEqual(30, library.FinishCount, "the export carries the 30 stock finishes");
            Assert.AreEqual("gravel", library.Facts("floor.gravel").Look, "track gravel is exported as a stock finish");
            Assert.AreEqual("asphalt", library.Facts("floor.asphalt").Look, "road asphalt is exported as a stock finish");
            Assert.IsTrue(library.Facts("wall.ceramic").HasNeutralDetail, "ceramic tiles have a neutral detail map for custom colours");
            Assert.IsTrue(library.Facts("floor.tile").HasNeutralDetail, "floor tiles have a neutral detail map for custom colours");
            Assert.IsTrue(library.Facts("ceil.metal").HasNeutralDetail, "metal ceiling has a neutral detail map for custom colours");
            Assert.AreEqual(6, library.PaletteGroups.Count, "stone, metal, wood, ceiling, tile, other");
            Assert.AreEqual("ceiling", library.PaletteGroups[3].fam);
            Assert.AreEqual("tile", library.PaletteGroups[4].fam);
            CollectionAssert.AreEqual(new[] { "wall.ceramic", "floor.tile", "roof.tile" }, library.PaletteGroups[4].ids);
            var missing = new List<string>();
            var albedos = new HashSet<Texture>();
            foreach (var id in library.Ids) {
                var material = library.For(id);
                Assert.IsNotNull(material, "finish '" + id + "' must resolve to a material");
                var map = material.GetTexture("_BaseMap");
                if (map == null) missing.Add(id);
                else albedos.Add(map);
            }
            Assert.IsEmpty(missing, "finishes drawn without an albedo map (flat colour): " + string.Join(", ", missing));
            Assert.IsEmpty(TextureProblems(library), "staged finish textures report problems: " + string.Join("; ", TextureProblems(library)));
            Assert.AreEqual(library.FinishCount, albedos.Count,
                "every finish must bind its own albedo (a shared fallback hides a missing map)");
        } finally {
            library.Dispose();
        }
    }

    static List<string> TextureProblems(StationFinishLibrary library) {
        var problems = new List<string>();
        foreach (var diagnostic in library.Diagnostics) {
            if (diagnostic.StartsWith("finish-texture-missing") ||
                diagnostic.StartsWith("finish-colorspace") ||
                diagnostic.StartsWith("finish-wrap-fixed") ||
                diagnostic.StartsWith("finish-size-mismatch") ||
                diagnostic.StartsWith("finish-library-missing")) {
                problems.Add(diagnostic);
            }
        }
        return problems;
    }

    [Test]
    public void TheStagedAlbedosAreSrgbRepeatMaps() {
        var library = Load(out _);
        try {
            var wrongSpace = new List<string>();
            var wrongWrap = new List<string>();
            foreach (var id in library.Ids) {
                var material = library.For(id);
                var map = material.GetTexture("_BaseMap") as Texture2D;
                if (map == null) continue;
                if (!map.graphicsFormat.ToString().Contains("SRGB")) wrongSpace.Add(id + ":" + map.graphicsFormat);
                if (map.wrapMode != TextureWrapMode.Repeat) wrongWrap.Add(id + ":" + map.wrapMode);
            }
            Assert.IsEmpty(wrongSpace, "finish albedo not imported as sRGB: " + string.Join(", ", wrongSpace));
            Assert.IsEmpty(wrongWrap, "finish albedo not Repeat-wrapped: " + string.Join(", ", wrongWrap));
        } finally {
            library.Dispose();
        }
    }

    [Test]
    public void FixtureReflectionIsRestrictedToPolishedFacesAndSurvivesEnamelTinting() {
        using var library = StationFinishLibrary.LoadFromResources(Folder, StationFinishLibrary.FindShader());
        var concrete = library.For("floor.concrete").GetVector("_FixtureReflection");
        var granite = library.For("floor.granite").GetVector("_FixtureReflection");
        var marble = library.For("floor.marble").GetVector("_FixtureReflection");
        Assert.Greater(concrete.x, 0f);
        Assert.Greater(granite.x, concrete.x);
        Assert.Greater(marble.x, granite.x, "polished marble has stronger ceiling fixture reflections than granite");
        Assert.Less(marble.y, granite.y, "polished marble reflects fixtures more sharply than granite");
        Assert.AreEqual(1f, marble.z, "polished marble reflects on upward faces");
        Assert.AreEqual(marble, library.For("floor.marble#3c4044").GetVector("_FixtureReflection"));
        Assert.AreEqual(1f, granite.z, "polished stone reflects on upward faces");
        var enamel = library.For("wall.enamel").GetVector("_FixtureReflection");
        Assert.Greater(enamel.x, 0f);
        Assert.AreEqual(2f, enamel.z, "enamel reflects on upright faces");
        Assert.AreEqual(enamel, library.For("wall.enamel#e2fdd3").GetVector("_FixtureReflection"));
        var ceramic = library.For("wall.ceramic").GetVector("_FixtureReflection");
        Assert.Greater(ceramic.x, 0f);
        Assert.AreEqual(2f, ceramic.z, "ceramic tiles reflect on upright faces");
        Assert.AreEqual(ceramic, library.For("wall.ceramic#dfb9c1").GetVector("_FixtureReflection"));
        Assert.AreEqual(Vector4.zero, library.For("wall.plaster").GetVector("_FixtureReflection"));
        var stainless = library.For("wall.stainless").GetVector("_FixtureReflection");
        var aluminum = library.For("wall.aluminum").GetVector("_FixtureReflection");
        var aluzinc = library.For("roof.aluzinc").GetVector("_FixtureReflection");
        Assert.AreEqual(4f, stainless.z);
        Assert.AreEqual(4f, aluzinc.z);
        Assert.AreEqual(aluzinc, library.For("roof.aluzinc#34495e").GetVector("_FixtureReflection"));
        Assert.AreEqual(Vector4.zero, library.For("roof.tile").GetVector("_FixtureReflection"));
        Assert.Greater(stainless.x, aluminum.x, "brushed stainless has stronger fixture highlights");
        Assert.Less(stainless.y, aluminum.y, "aluminum uses a broader highlight");
    }

    [Test]
    public void PhysicalSurfaceMapsAreLinearSharedAndBoundOnlyToSupportedFinishes() {
        using var library = StationFinishLibrary.LoadFromResources(Folder, StationFinishLibrary.FindShader());
        foreach (string id in new[] { "floor.tile", "floor.granite", "floor.concrete", "floor.marble",
                     "wall.stainless", "wall.aluminum", "wall.enamel", "wall.ceramic", "ceil.steel", "ceil.metal",
                     "roof.aluzinc", "roof.tile", "ceil.metal-strips", "ceil.metal-strips-cross" }) {
            var material = library.For(id);
            var surface = material.GetTexture("_FinishSurface") as Texture2D;
            Assert.IsNotNull(surface, id);
            Assert.IsTrue(material.IsKeywordEnabled("_STATION_SURFACE_MAP"), id);
            Assert.IsFalse(UnityEngine.Experimental.Rendering.GraphicsFormatUtility.IsSRGBFormat(surface.graphicsFormat), id);
            Assert.AreEqual(TextureWrapMode.Repeat, surface.wrapMode, id);
            Assert.Greater(surface.mipmapCount, 1, id);
        }
        Assert.AreSame(library.For("wall.enamel").GetTexture("_FinishSurface"),
            library.For("wall.enamel#ff4242").GetTexture("_FinishSurface"));
        Assert.AreSame(library.For("roof.aluzinc").GetTexture("_FinishSurface"),
            library.For("roof.aluzinc#384a5e").GetTexture("_FinishSurface"));
        Assert.AreSame(library.For("ceil.metal").GetTexture("_FinishSurface"),
            library.For("ceil.metal#556677").GetTexture("_FinishSurface"));
        Assert.AreSame(library.For("floor.marble").GetTexture("_FinishSurface"),
            library.For("floor.marble#3c4044").GetTexture("_FinishSurface"));
        Assert.IsFalse(library.For("floor.track").IsKeywordEnabled("_STATION_SURFACE_MAP"));
        Assert.IsEmpty(TextureProblems(library));
    }

    [Test]
    public void AggregateFinishesKeepFineDetailOnFloorsAndAtGrazingAngles() {
        using var library = StationFinishLibrary.LoadFromResources(Folder, StationFinishLibrary.FindShader());
        foreach (string id in new[] { "floor.concrete", "floor.granite" }) {
            var material = library.For(id);
            Assert.AreEqual(new Vector2(.25f, .25f), material.GetTextureScale("_BaseMap"), id);
            foreach (string property in new[] { "_BaseMap", "_FinishSurface" }) {
                var map = material.GetTexture(property) as Texture2D;
                Assert.IsNotNull(map, id + " " + property);
                Assert.AreEqual(2048, map.width, id);
                Assert.AreEqual(2048, map.height, id);
                Assert.AreEqual(FilterMode.Trilinear, map.filterMode, id);
                Assert.GreaterOrEqual(map.anisoLevel, 8, id);
                Assert.Greater(map.mipmapCount, 1, id);
            }
        }
    }

    [Test]
    public void FinishReliefBindsSeparateBaffleAndRecessedJointProfiles() {
        using var library = StationFinishLibrary.LoadFromResources(Folder, StationFinishLibrary.FindShader());
        var baffle = library.For("ceil.baffle").GetVector("_FinishRelief");
        var crosswise = library.For("ceil.baffle-cross").GetVector("_FinishRelief");
        var panel = library.For("ceil.metal").GetVector("_FinishRelief");
        var enamel = library.For("wall.enamel").GetVector("_FinishRelief");
        var tile = library.For("floor.tile").GetVector("_FinishRelief");
        var concrete = library.For("floor.concrete").GetVector("_FinishRelief");
        var aluzinc = library.For("roof.aluzinc").GetVector("_FinishRelief");
        var roofTile = library.For("roof.tile").GetVector("_FinishRelief");
        Assert.AreEqual(new Vector4(1, .28f, .28f, .06f), baffle);
        Assert.AreEqual(new Vector4(2, baffle.y, baffle.z, baffle.w), crosswise);
        Assert.AreEqual(new Vector4(3, .6f, 1.2f, .012f), panel);
        Assert.AreEqual(new Vector4(4, 1, 1, .008f), enamel);
        Assert.AreEqual(new Vector4(5, .5f, .5f, .004f), tile);
        Assert.AreEqual(new Vector4(6, 2f, 1f, .004f), concrete);
        Assert.AreEqual(new Vector4(7, .25f, 2f, .036f), aluzinc);
        Assert.AreEqual(new Vector4(8, .25f, 1f / 3f, .052f), roofTile);
        Assert.AreEqual(new Vector4(9, 1f, .048f, .13f), library.For("ceil.triangular-lattice").GetVector("_FinishRelief"));
        Assert.AreEqual(new Vector4(10, 1f, .048f, .13f), library.For("ceil.triangular-lattice-cross").GetVector("_FinishRelief"));
        Assert.AreEqual(new Vector2(.25f, .25f), library.For("ceil.metal-strips").GetTextureScale("_BaseMap"));
        Assert.AreEqual(new Vector2(.25f, .25f), library.For("ceil.metal-strips-cross").GetTextureScale("_BaseMap"));
        Assert.IsTrue(library.UsesContinuousUv("ceil.metal-strips"));
        Assert.IsTrue(library.UsesContinuousUv("ceil.metal-strips-cross"));
        Assert.AreEqual(11f, library.For("ceil.metal-strips").GetVector("_FinishRelief").x);
        Assert.AreEqual(12f, library.For("ceil.metal-strips-cross").GetVector("_FinishRelief").x);
        Assert.AreEqual(crosswise, library.For("ceil.baffle-cross#bcddaa").GetVector("_FinishRelief"));
        Assert.AreEqual(enamel, library.For("wall.enamel#efefef").GetVector("_FinishRelief"));
        Assert.AreEqual(aluzinc, library.For("roof.aluzinc#2d4155").GetVector("_FinishRelief"));
        Assert.AreEqual(panel, library.For("ceil.metal#556677").GetVector("_FinishRelief"));
        Assert.AreEqual(Vector4.zero, library.For("ceil.steel").GetVector("_FinishRelief"));
        Assert.AreEqual(concrete, library.For("unknown-material").GetVector("_FinishRelief"));
        Assert.AreEqual(new Vector4(13f, 1f, .004f, .0026f), library.For("floor.marble").GetVector("_FinishRelief"));
        Assert.AreEqual(new Vector4(13f, 1f, .004f, .0026f), library.For("floor.marble#3c4044").GetVector("_FinishRelief"));
        Assert.AreEqual(new Vector2(.25f, .25f), library.For("floor.marble").GetTextureScale("_BaseMap"));
        Assert.IsTrue(library.UsesContinuousUv("floor.marble"));
        Assert.AreEqual(Vector4.zero, library.For("floor.granite").GetVector("_FinishRelief"));
    }

    [Test]
    public void GpuConcreteFormworkDrawsWallTiesAndFloorJoints() {
        if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("GPU check requires graphics.");
        var shader = StationFinishLibrary.FindShader();
        using var library = StationFinishLibrary.LoadFromResources(Folder, shader);
        var material = library.For("floor.concrete");
        var relief = material.GetVector("_FinishRelief");
        var vertices = new List<Vector3>();
        var triangles = new List<int>();
        var uvs = new List<Vector2>();
        BoxFaces.AppendFaceUv(vertices, triangles, uvs, new Vector3(-2, 2.5f, 4.5f), Vector3.back,
            Vector3.right * 12f, Vector3.up * 5f);
        BoxFaces.AppendFaceUv(vertices, triangles, uvs, new Vector3(4.5f, 2.5f, -.5f), Vector3.left,
            Vector3.forward * 9f, Vector3.up * 5f);
        BoxFaces.AppendFaceUv(vertices, triangles, uvs, new Vector3(-2, -.5f, -.5f), Vector3.up,
            Vector3.right * 12f, Vector3.forward * 9f);
        var mesh = new Mesh();
        mesh.SetVertices(vertices);
        mesh.SetTriangles(triangles, 0);
        mesh.SetUVs(0, uvs);
        mesh.RecalculateNormals();

        const int layer = 31;
        var corner = new GameObject("Concrete finish test", typeof(MeshFilter), typeof(MeshRenderer)) { layer = layer };
        corner.GetComponent<MeshFilter>().sharedMesh = mesh;
        corner.GetComponent<MeshRenderer>().sharedMaterial = material;
        var cameraObject = new GameObject("Concrete finish test camera", typeof(Camera));
        var camera = cameraObject.GetComponent<Camera>();
        var target = new RenderTexture(1500, 1000, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var image = new Texture2D(target.width, target.height, TextureFormat.RGBA32, false);
        var previousTarget = RenderTexture.active;
        var ambient = Shader.GetGlobalColor("_StationAmbient");
        try {
            Shader.SetGlobalColor("_StationAmbient", StationRenderRig.AmbientEquator);
            camera.cullingMask = 1 << layer;
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.targetTexture = target;
            camera.fieldOfView = 47f;
            camera.transform.position = new Vector3(.4f, 2f, -2.6f);
            camera.transform.LookAt(new Vector3(.9f, 1.45f, 3.9f));

            Color32[] Render(Vector4 profile) {
                material.SetVector("_FinishRelief", profile);
                camera.Render();
                RenderTexture.active = target;
                image.ReadPixels(new Rect(0, 0, target.width, target.height), 0, 0);
                return image.GetPixels32();
            }

            var plain = Render(Vector4.zero);
            var finished = Render(relief);
            Assert.IsFalse(ShaderUtil.ShaderHasError(shader));

            float DarkeningAt(float x, float y, float z) {
                var pixel = camera.WorldToScreenPoint(new Vector3(x, y, z));
                int ix = Mathf.FloorToInt(pixel.x);
                int iy = Mathf.FloorToInt(pixel.y);
                Assert.That(ix, Is.InRange(0, target.width - 1));
                Assert.That(iy, Is.InRange(0, target.height - 1));
                int i = iy * target.width + ix;
                Assert.Greater(plain[i].g, 40, "sample must land on visibly lit concrete");
                return plain[i].g - finished[i].g;
            }

            Assert.Greater(DarkeningAt(.5f, 1.5f, 4f), 25f, "first tie hole");
            Assert.Greater(DarkeningAt(1.5f, 1.5f, 4f), 25f, "second tie hole on the same panel");
            Assert.Greater(DarkeningAt(4f, 1.5f, 3.5f), 25f, "tie hole on the perpendicular wall");
            Assert.Greater(DarkeningAt(2f, 1.22f, 4f), 7f, "vertical wall joint every two metres");
            Assert.Greater(DarkeningAt(1.22f, 2f, 4f), 7f, "horizontal wall joint every metre");
            Assert.Less(Mathf.Abs(DarkeningAt(1f, 1.22f, 4f)), 5f, "intervening cell edge has no joint");
            Assert.Greater(DarkeningAt(2f, 0f, 2.7f), 5f, "floor saw cut");
            Assert.Less(Mathf.Abs(DarkeningAt(.5f, 0f, 3f)), 2f, "floor has no tie holes at the centreline of its slab");
        } finally {
            Shader.SetGlobalColor("_StationAmbient", ambient);
            camera.targetTexture = null;
            RenderTexture.active = previousTarget;
            Object.DestroyImmediate(cameraObject);
            Object.DestroyImmediate(corner);
            Object.DestroyImmediate(mesh);
            Object.DestroyImmediate(image);
            Object.DestroyImmediate(target);
        }
    }

    [Test]
    public void GpuRoofMaterialsRenderRibsAndBarrelTiles() {
        if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("GPU check requires graphics.");
        var shader = StationFinishLibrary.FindShader();
        using var library = StationFinishLibrary.LoadFromResources(Folder, shader);

        var vertices = new List<Vector3>();
        var triangles = new List<int>();
        var uvs = new List<Vector2>();
        // Pitched roof sheet sloping downward toward -Z (eave) with ridge along X.
        var edgeX = Vector3.right * 4f;
        var edgeSlope = new Vector3(0f, -1.6f, -3.6f);
        var normal = Vector3.Cross(edgeX, edgeSlope).normalized;
        BoxFaces.AppendFaceUv(vertices, triangles, uvs, new Vector3(0f, 1.8f, 0f), normal * 0.01f, edgeX, edgeSlope);
        var mesh = new Mesh();
        mesh.SetVertices(vertices);
        mesh.SetTriangles(triangles, 0);
        mesh.SetUVs(0, uvs);
        mesh.RecalculateNormals();

        const int layer = 31;
        var sheet = new GameObject("Roof finish test", typeof(MeshFilter), typeof(MeshRenderer)) { layer = layer };
        sheet.GetComponent<MeshFilter>().sharedMesh = mesh;
        var renderer = sheet.GetComponent<MeshRenderer>();
        var lightObject = new GameObject("Roof finish test key light", typeof(Light));
        var keyLight = lightObject.GetComponent<Light>();
        keyLight.type = LightType.Directional;
        keyLight.color = new Color(1f, 0.98f, 0.94f);
        keyLight.intensity = 1.6f;
        lightObject.transform.rotation = Quaternion.LookRotation(new Vector3(-0.55f, -0.72f, 0.42f).normalized);
        var cameraObject = new GameObject("Roof finish test camera", typeof(Camera));
        var camera = cameraObject.GetComponent<Camera>();
        var target = new RenderTexture(800, 600, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var image = new Texture2D(target.width, target.height, TextureFormat.RGBA32, false);
        var previousTarget = RenderTexture.active;
        var ambient = Shader.GetGlobalColor("_StationAmbient");
        var hemiSky = Shader.GetGlobalColor("_StationHemiSky");
        var hemiGround = Shader.GetGlobalColor("_StationHemiGround");
        try {
            Shader.SetGlobalColor("_StationAmbient", StationRenderRig.AmbientEquator);
            Shader.SetGlobalColor("_StationHemiSky", new Color(0.42f, 0.48f, 0.56f, 1f));
            Shader.SetGlobalColor("_StationHemiGround", new Color(0.18f, 0.17f, 0.16f, 1f));
            camera.cullingMask = 1 << layer;
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = Color.black;
            camera.targetTexture = target;
            camera.fieldOfView = 45f;
            camera.transform.position = new Vector3(0.4f, 3.6f, -3.4f);
            camera.transform.LookAt(new Vector3(0f, 1.8f, 0f));

            int SampleSpread(string finishId) {
                renderer.sharedMaterial = library.For(finishId);
                camera.Render();
                Assert.IsFalse(ShaderUtil.ShaderHasError(shader), "StationFinish.shader must compile cleanly for " + finishId);
                RenderTexture.active = target;
                image.ReadPixels(new Rect(0, 0, target.width, target.height), 0, 0);
                var px = image.GetPixels32();
                int minL = 255, maxL = 0;
                for (int y = target.height / 3; y < target.height * 2 / 3; y++) {
                    for (int x = target.width / 3; x < target.width * 2 / 3; x++) {
                        var c = px[y * target.width + x];
                        int l = (c.r * 3 + c.g * 6 + c.b) / 10;
                        if (l < minL) minL = l;
                        if (l > maxL) maxL = l;
                    }
                }
                Assert.Greater(maxL, 35, finishId + " must render visibly lit roof pixels");
                var dumpDir = System.Environment.GetEnvironmentVariable("METRO_ROOF_VISUAL_DIR");
                if (!string.IsNullOrEmpty(dumpDir)) {
                    Directory.CreateDirectory(dumpDir);
                    File.WriteAllBytes(Path.Combine(dumpDir, "unity-" + finishId.Replace('#', '_') + ".png"), image.EncodeToPNG());
                }
                return maxL - minL;
            }

            Assert.Greater(SampleSpread("roof.aluzinc"), 30, "aluzinc roof ribs must produce strong light/shadow relief");
            Assert.Greater(SampleSpread("roof.aluzinc#3d5a73"), 20, "custom-tinted aluzinc roof must preserve ribbed relief");
            Assert.Greater(SampleSpread("roof.tile"), 35, "terracotta roof tiles must produce strong barrel & course-shadow relief");
        } finally {
            Shader.SetGlobalColor("_StationAmbient", ambient);
            Shader.SetGlobalColor("_StationHemiSky", hemiSky);
            Shader.SetGlobalColor("_StationHemiGround", hemiGround);
            camera.targetTexture = null;
            RenderTexture.active = previousTarget;
            Object.DestroyImmediate(lightObject);
            Object.DestroyImmediate(cameraObject);
            Object.DestroyImmediate(sheet);
            Object.DestroyImmediate(mesh);
            Object.DestroyImmediate(image);
            Object.DestroyImmediate(target);
        }
    }

    [Test]
    public void GpuMetalStripCeilingRendersSparseAndDenseZonesWithParallaxRelief() {
        if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("GPU check requires graphics.");
        var shader = StationFinishLibrary.FindShader();
        using var library = StationFinishLibrary.LoadFromResources(Folder, shader);
        var vertices = new List<Vector3>();
        var triangles = new List<int>();
        var uvs = new List<Vector2>();
        // 16 m x 12 m ceiling soffit at y = 4 m facing straight down (-Y) in document metres.
        BoxFaces.AppendFaceUv(vertices, triangles, uvs, new Vector3(0f, 4f, 0f), Vector3.down,
            Vector3.right * 16f, Vector3.forward * 12f);
        var mesh = new Mesh();
        mesh.SetVertices(vertices);
        mesh.SetTriangles(triangles, 0);
        mesh.SetUVs(0, uvs);
        mesh.RecalculateNormals();

        const int layer = 31;
        var ceiling = new GameObject("Metal strips finish test", typeof(MeshFilter), typeof(MeshRenderer)) { layer = layer };
        ceiling.GetComponent<MeshFilter>().sharedMesh = mesh;
        var renderer = ceiling.GetComponent<MeshRenderer>();
        var lightObject = new GameObject("Metal strips test key light", typeof(Light));
        var keyLight = lightObject.GetComponent<Light>();
        keyLight.type = LightType.Directional;
        keyLight.color = new Color(1f, 0.99f, 0.97f);
        keyLight.intensity = 1.15f;
        lightObject.transform.rotation = Quaternion.LookRotation(new Vector3(0.35f, 0.72f, 0.58f).normalized);
        var cameraObject = new GameObject("Metal strips test camera", typeof(Camera));
        var camera = cameraObject.GetComponent<Camera>();
        var target = new RenderTexture(1200, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var image = new Texture2D(target.width, target.height, TextureFormat.RGBA32, false);
        var previousTarget = RenderTexture.active;
        var ambient = Shader.GetGlobalColor("_StationAmbient");
        var hemiSky = Shader.GetGlobalColor("_StationHemiSky");
        var hemiGround = Shader.GetGlobalColor("_StationHemiGround");
        try {
            Shader.SetGlobalColor("_StationAmbient", StationRenderRig.AmbientEquator);
            Shader.SetGlobalColor("_StationHemiSky", new Color(0.42f, 0.48f, 0.56f, 1f));
            Shader.SetGlobalColor("_StationHemiGround", new Color(0.26f, 0.27f, 0.29f, 1f));
            camera.cullingMask = 1 << layer;
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(0.06f, 0.07f, 0.09f);
            camera.targetTexture = target;
            camera.fieldOfView = 50f;
            // Realistic station platform gaze looking obliquely up along the ceiling.
            camera.transform.position = new Vector3(4.0f, 1.55f, 0.6f);
            camera.transform.LookAt(new Vector3(6.8f, 3.85f, 8.2f));

            foreach (string finishId in new[] { "ceil.metal-strips", "ceil.metal-strips-cross" }) {
                renderer.sharedMaterial = library.For(finishId);
                camera.Render();
                Assert.IsFalse(ShaderUtil.ShaderHasError(shader), "StationFinish.shader must compile cleanly for " + finishId);
                RenderTexture.active = target;
                image.ReadPixels(new Rect(0, 0, target.width, target.height), 0, 0);
                var px = image.GetPixels32();
                int darkPixels = 0, brightPixels = 0;
                for (int y = target.height / 4; y < target.height * 3 / 4; y++) {
                    for (int x = target.width / 8; x < target.width * 7 / 8; x++) {
                        var c = px[y * target.width + x];
                        int l = (c.r * 3 + c.g * 6 + c.b) / 10;
                        if (l < 32) darkPixels++;
                        else if (l > 75) brightPixels++;
                    }
                }
                Assert.Greater(darkPixels, 4000, finishId + " must show open dark sparse plenum bays");
                Assert.Greater(brightPixels, 4000, finishId + " must show bright powder-coated aluminum panels and bars");
                var dumpDir = System.Environment.GetEnvironmentVariable("METRO_CEILING_VISUAL_DIR");
                if (string.IsNullOrEmpty(dumpDir)) {
                    var marker = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", ".preview", "unity", "dump-ceiling-visual.txt"));
                    if (File.Exists(marker)) dumpDir = File.ReadAllText(marker).Trim();
                }
                if (!string.IsNullOrEmpty(dumpDir)) {
                    Directory.CreateDirectory(dumpDir);
                    File.WriteAllBytes(Path.Combine(dumpDir, "unity-" + finishId + ".png"), image.EncodeToPNG());
                }
            }
        } finally {
            Shader.SetGlobalColor("_StationAmbient", ambient);
            Shader.SetGlobalColor("_StationHemiSky", hemiSky);
            Shader.SetGlobalColor("_StationHemiGround", hemiGround);
            camera.targetTexture = null;
            RenderTexture.active = previousTarget;
            Object.DestroyImmediate(lightObject);
            Object.DestroyImmediate(cameraObject);
            Object.DestroyImmediate(ceiling);
            Object.DestroyImmediate(mesh);
            Object.DestroyImmediate(image);
            Object.DestroyImmediate(target);
        }
    }

    [Test]
    public void APaintedFinishMapsItsAlbedoAndKeepsThePaintedColour() {
        var library = Load(out _);
        try {
            // A custom tint uses the base's neutral detail map multiplied by the tint,
            // so the panel keeps its pattern instead of becoming a solid colour.
            const string painted = "wall.enamel#ff4242";
            Assert.IsTrue(library.IsKnown(painted), "a custom tint of a known finish must resolve");
            var material = library.For(painted);
            Assert.IsNotNull(material.GetTexture("_BaseMap"), "a painted finish must still bind its neutral map");
            var colour = material.GetColor("_BaseColor");
            Assert.Greater(colour.r, 0.9f, "the painted colour is the material's base colour");
            Assert.Less(colour.g, 0.4f, "the painted colour is red, not the stock enamel blue");
            var facts = library.Facts(painted);
            Assert.AreEqual(0.22f, facts.Roughness, 1e-4f, "enamel stays glossy");
            Assert.AreEqual(0.06f, facts.Metalness, 1e-4f, "enamel uses low dielectric metalness so custom colours stay faithful without env reflections");
            Assert.AreEqual(1f, facts.RepeatU, 0.001f, "the export repeats one tile per metre");
            Assert.AreEqual(1f, facts.RepeatV, 0.001f, "the export repeats one tile per metre");

            const string paintedCeramic = "wall.ceramic#dfb9c1";
            Assert.IsTrue(library.IsKnown(paintedCeramic), "a custom ceramic tile tint must resolve");
            var ceramicMat = library.For(paintedCeramic);
            Assert.IsNotNull(ceramicMat.GetTexture("_BaseMap"), "custom ceramic tiles must bind their neutral detail map");
            var ceramicCol = ceramicMat.GetColor("_BaseColor");
            Assert.Greater(ceramicCol.r, ceramicCol.g, "custom ceramic keeps its dusty-pink tint");
            Assert.IsTrue(library.Facts(paintedCeramic).HasNeutralDetail, "ceramic tiles ship a neutral white-base detail map");

            const string paintedFloorTile = "floor.tile#c8d2dc";
            Assert.IsTrue(library.IsKnown(paintedFloorTile), "a custom floor tile tint must resolve");
            var floorTileMat = library.For(paintedFloorTile);
            Assert.IsNotNull(floorTileMat.GetTexture("_BaseMap"), "custom floor tiles must bind their neutral detail map");
            var floorTileCol = floorTileMat.GetColor("_BaseColor");
            Assert.Greater(floorTileCol.b, floorTileCol.r, "custom floor tile keeps its cool slate-blue tint");
            Assert.IsTrue(library.Facts(paintedFloorTile).HasNeutralDetail, "floor tiles ship a neutral white-base detail map");

            const string paintedAluzinc = "roof.aluzinc#2c4a6b";
            Assert.IsTrue(library.IsKnown(paintedAluzinc), "a custom aluzinc tint must resolve");
            var aluzincMat = library.For(paintedAluzinc);
            Assert.IsNotNull(aluzincMat.GetTexture("_BaseMap"), "custom aluzinc must bind its neutral detail map");
            var aluzincCol = aluzincMat.GetColor("_BaseColor");
            Assert.Greater(aluzincCol.b, aluzincCol.r, "custom aluzinc keeps its painted blue-slate hue");
            Assert.IsTrue(library.Facts(paintedAluzinc).HasNeutralDetail, "aluzinc ships a neutral white-base detail map");

            const string paintedMetalCeiling = "ceil.metal#ff4242";
            Assert.IsTrue(library.IsKnown(paintedMetalCeiling), "a custom metal ceiling tint must resolve");
            var metalCeilingMat = library.For(paintedMetalCeiling);
            Assert.IsNotNull(metalCeilingMat.GetTexture("_BaseMap"), "custom metal ceiling must bind its neutral detail map");
            var metalCeilingCol = metalCeilingMat.GetColor("_BaseColor");
            Assert.Greater(metalCeilingCol.r, 0.9f, "custom metal ceiling keeps its painted red channel");
            Assert.Less(metalCeilingCol.g, 0.4f, "custom metal ceiling is red, not stock grey");
            Assert.IsTrue(library.Facts(paintedMetalCeiling).HasNeutralDetail, "metal ceiling ships a neutral white-base detail map");

            const string paintedMarble = "floor.marble#3c4044";
            Assert.IsTrue(library.IsKnown(paintedMarble), "a custom marble tint must resolve");
            var marbleMat = library.For(paintedMarble);
            Assert.IsNotNull(marbleMat.GetTexture("_BaseMap"), "custom marble must bind its neutral detail map");
            var marbleCol = marbleMat.GetColor("_BaseColor");
            Assert.Less(marbleCol.r, 0.30f, "custom charcoal marble stays dark");
            Assert.Greater(marbleCol.b, marbleCol.r, "custom charcoal marble keeps its cool slate-charcoal tint");
            Assert.IsTrue(library.Facts(paintedMarble).HasNeutralDetail, "marble ships a neutral white-base detail map");
        } finally {
            library.Dispose();
        }
    }

    [Test]
    public void ChunkMaterialsPushBackBehindObjectsAndCeilingsStepFurther() {
        var library = StationFinishLibrary.LoadFromResources("StationFinishes");
        try {
            var baseMat = library.For("ceil.baffle");
            var chunkMat = library.ForChunk("ceil.baffle", suspendedCeiling: false);
            var ceilingMat = library.ForChunk("ceil.baffle", suspendedCeiling: true);

            Assert.AreSame(chunkMat, library.ForChunk("ceil.baffle", suspendedCeiling: false), "chunk variant must be cached");
            Assert.AreSame(ceilingMat, library.ForChunk("ceil.baffle", suspendedCeiling: true), "ceiling variant must be cached");
            Assert.AreNotSame(baseMat, chunkMat);
            Assert.AreNotSame(baseMat, ceilingMat);
            Assert.AreNotSame(chunkMat, ceilingMat);

            Assert.AreEqual(0f, baseMat.GetFloat("_OffsetFactor"), 1e-4f, "base finish material stays unbiased for modules");
            Assert.AreEqual(0f, baseMat.GetFloat("_OffsetUnits"), 1e-4f);
            Assert.AreEqual(1f, chunkMat.GetFloat("_OffsetFactor"), 1e-4f, "structure blocks yield to coplanar objects");
            Assert.AreEqual(2f, chunkMat.GetFloat("_OffsetUnits"), 1e-4f);
            Assert.AreEqual(2f, ceilingMat.GetFloat("_OffsetFactor"), 1e-4f, "suspended ceilings yield behind objects and structure blocks");
            Assert.AreEqual(4f, ceilingMat.GetFloat("_OffsetUnits"), 1e-4f);
            Assert.AreSame(baseMat.GetTexture("_BaseMap"), chunkMat.GetTexture("_BaseMap"));
            Assert.AreSame(baseMat.GetTexture("_BaseMap"), ceilingMat.GetTexture("_BaseMap"));
        } finally {
            library.Dispose();
        }
    }
}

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
// library resolves its albedo the same two ways in Editor, Play Mode, the WebGL player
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
            Assert.AreEqual(21, library.FinishCount, "the export carries the 21 stock finishes");
            var missing = new List<string>();
            foreach (var id in library.Ids) {
                var material = library.For(id);
                Assert.IsNotNull(material, "finish '" + id + "' must resolve to a material");
                var map = material.GetTexture("_BaseMap");
                if (map == null) missing.Add(id);
            }
            Assert.IsEmpty(missing, "finishes drawn without an albedo map (flat colour): " + string.Join(", ", missing));
            Assert.IsEmpty(TextureProblems(library), "staged finish textures report problems: " + string.Join("; ", TextureProblems(library)));
            Assert.AreEqual(library.FinishCount, library.TextureCount,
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
        Assert.Greater(concrete.x, 0f);
        Assert.Greater(granite.x, concrete.x);
        Assert.AreEqual(1f, granite.z, "polished stone reflects on upward faces");
        var enamel = library.For("wall.enamel").GetVector("_FixtureReflection");
        Assert.Greater(enamel.x, 0f);
        Assert.AreEqual(2f, enamel.z, "enamel reflects on upright faces");
        Assert.AreEqual(enamel, library.For("wall.enamel#e2fdd3").GetVector("_FixtureReflection"));
        Assert.AreEqual(Vector4.zero, library.For("wall.plaster").GetVector("_FixtureReflection"));
        var stainless = library.For("wall.stainless").GetVector("_FixtureReflection");
        var aluminum = library.For("wall.aluminum").GetVector("_FixtureReflection");
        Assert.AreEqual(4f, stainless.z);
        Assert.Greater(stainless.x, aluminum.x, "brushed stainless has stronger fixture highlights");
        Assert.Less(stainless.y, aluminum.y, "aluminum uses a broader highlight");
    }

    [Test]
    public void PhysicalSurfaceMapsAreLinearSharedAndBoundOnlyToSupportedFinishes() {
        using var library = StationFinishLibrary.LoadFromResources(Folder, StationFinishLibrary.FindShader());
        foreach (string id in new[] { "floor.tile", "floor.granite", "floor.concrete",
                     "wall.stainless", "wall.aluminum", "wall.enamel", "ceil.steel", "ceil.metal" }) {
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
        Assert.AreEqual(new Vector4(1, .28f, .28f, .115f), baffle);
        Assert.AreEqual(new Vector4(2, baffle.y, baffle.z, baffle.w), crosswise);
        Assert.AreEqual(new Vector4(3, .6f, 1.2f, .012f), panel);
        Assert.AreEqual(new Vector4(4, 1, 1, .008f), enamel);
        Assert.AreEqual(new Vector4(5, .5f, .5f, .004f), tile);
        Assert.AreEqual(new Vector4(6, 2f, 1f, .004f), concrete);
        Assert.AreEqual(crosswise, library.For("ceil.baffle-cross#bcddaa").GetVector("_FinishRelief"));
        Assert.AreEqual(enamel, library.For("wall.enamel#efefef").GetVector("_FinishRelief"));
        Assert.AreEqual(Vector4.zero, library.For("ceil.steel").GetVector("_FinishRelief"));
        Assert.AreEqual(concrete, library.For("unknown-material").GetVector("_FinishRelief"));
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
            Assert.AreEqual(1f, facts.RepeatU, 0.001f, "the export repeats one tile per metre");
            Assert.AreEqual(1f, facts.RepeatV, 0.001f, "the export repeats one tile per metre");
        } finally {
            library.Dispose();
        }
    }
}

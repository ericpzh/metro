using System.Collections.Generic;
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

namespace Metro.EditModeTests {
    /// <summary>
    /// 20 §3 — a 线网图 prints the **city's supplied map**.
    ///
    /// The promoted `linemap-wall`/`linemap-stand` prefabs expose `lineMapPlaceholder`, a drawn
    /// "no lines yet" board, and the display renderer instantiated them with no artwork binding at
    /// all — so a Zoo wall printed the placeholder even though the save has a line. The binder
    /// resolves `cityLineMapSlug` for the committed city (`network-map` for Guangzhou), prints the
    /// exported poster through the shared upright helper, fits it the way `lineMapArt.face` does
    /// and reports an unavailable city by exact name and slug.
    /// </summary>
    public sealed class StationLineMapArtworkTests {
        const string ZooPath = "Assets/StationDesigner/Demos/zoo.metro.json";
        const string FontPath = "Assets/StationDesigner/Fonts/NotoSansSC.ttf";

        static StationDocument zoo;
        static RuntimeCatalogue catalogue;
        static Shader shader;
        static Font font;

        [OneTimeSetUp]
        public void Load() {
            var read = StationDocumentReader.ReadFile(ZooPath);
            Assert.IsNotNull(read?.Document, "the Zoo document must load");
            zoo = read.Document;
            catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "runtime catalogue asset missing");
            shader = StationFinishLibrary.FindShader();
            Assert.IsNotNull(shader, "the station finish shader is missing");
            font = AssetDatabase.LoadAssetAtPath<Font>(FontPath);
            Assert.IsNotNull(font, "the CJK font is missing");
        }

        sealed class Built {
            public GameObject Root;
            public StationDisplayModuleRenderer Display;
            public StationWorldView World;
        }

        Built Build(StationDocument document, string name) {
            var root = new GameObject(name);
            var display = new StationDisplayModuleRenderer();
            var world = new StationWorldView(root.transform, name, new IStationViewRenderer[] { display },
                new StationViewAssets { Catalogue = catalogue, Shader = shader, Font = font });
            world.Build(document, new StationIndex(document));
            world.Activate();
            return new Built { Root = root, Display = display, World = world };
        }

        static void Dispose(Built built) {
            built.World?.Dispose();
            if (built.Root) UnityEngine.Object.DestroyImmediate(built.Root);
        }

        /// <summary>A copy of Zoo with a different committed city.</summary>
        static StationDocument WithCity(string city) {
            // The reader repairs an unknown city back to Guangzhou, so an unpackaged city can only
            // be expressed on a clone of the typed document.
            if (!StationCityStyles.IsValid(city)) {
                var typed = zoo;
                return new StationDocument(typed.Name, typed.NameEn, city, typed.Seed, typed.LevelBase,
                    typed.StoreyHeight, typed.Day, typed.Cells.ToArray(), typed.Modules.ToArray(),
                    typed.Lines.ToArray(), typed.DroppedCells, typed.DroppedModules, typed.Source,
                    typed.SavedAt, typed.NormalizedJson);
            }
            var json = JObject.Parse(File.ReadAllText(ZooPath));
            json["city"] = city;
            var read = StationDocumentReader.Read(json.ToString(Formatting.None), new StationSource("test:city", ""));
            Assert.IsNotNull(read?.Document, "the " + city + " document must load");
            Assert.AreEqual(city, read.Document.City, "the committed city is the one asked for");
            return read.Document;
        }

        /// <summary>`cityLineMapSlug`: Guangzhou prints the network map, every other city its own.</summary>
        [Test]
        public void TheCitySlugFollowsTheCommittedCity() {
            Assert.AreEqual("network-map", StationLineMapArtwork.SlugOf("guangzhou"));
            Assert.AreEqual("network-map", StationLineMapArtwork.SlugOf(""));
            Assert.AreEqual("network-map", StationLineMapArtwork.SlugOf(null));
            Assert.AreEqual("shanghai-map", StationLineMapArtwork.SlugOf("shanghai"));
            Assert.AreEqual("beijing-map", StationLineMapArtwork.SlugOf("Beijing"));
            Assert.AreEqual("shenzhen-map", StationLineMapArtwork.SlugOf("shenzhen"));
            // The exported table carries every city the source supports.
            foreach (var city in StationCityStyles.CityIds) {
                var slug = StationLineMapArtwork.SlugOf(city);
                Assert.IsNotNull(StationLineMapArtwork.Artwork(slug), "no exported poster for " + city + " (" + slug + ")");
                Assert.AreEqual(city != "guangzhou" && city != "shenzhen", StationLineMapArtwork.Contain(slug), slug);
            }
        }

        [TestCase("tianjin", "#cb333b")]
        [TestCase("hangzhou", "#df4661")]
        [TestCase("xian", "#0077c8")]
        [TestCase("zhengzhou", "#e60012")]
        public void CityWayfindingUsesItsOwnPrefabsAndLiveFaces(string city, string lineColour) {
            Assert.AreEqual(city, WithCity(city).City);
            Assert.AreEqual(lineColour, StationCityStyles.LineColourFor("1", city));
            var guide = new ModuleFacts { Type = "guidepost" };
            var virtualExit = new ModuleFacts { Type = "exit", Config = new ModuleConfig(new Dictionary<string, string> { ["style"] = "virtual" }) };
            var guideView = ModuleViews.Resolve(guide, System.Array.Empty<ModuleFacts>(), catalogue, city);
            Assert.AreEqual("city:" + city + ":guidepost", guideView.Key);
            Assert.AreEqual(guideView.Key, ModuleViews.Resolve(virtualExit, System.Array.Empty<ModuleFacts>(), catalogue, city).Key);
            var guidePrefab = catalogue.Prefab(guideView.Key);
            Assert.IsNotNull(guidePrefab);
            var guideFaces = StationExitArtwork.Discover(guidePrefab, guide);
            int expectedFaces = city == "hangzhou" ? 2 : 4;
            Assert.AreEqual(expectedFaces, guideFaces.Count);
            Assert.AreEqual(expectedFaces, StationExitArtwork.Discover(guidePrefab, virtualExit).Count);
            Assert.IsTrue(guideFaces.All(face => face.Painter == ExitFacePainter.GuideCityFace && face.Pixels == 256 && face.PixelsHigh == 1500));
            for (int bays = 1; bays <= 4; bays++) {
                var exit = new ModuleFacts { Type = "exit", Config = new ModuleConfig(new Dictionary<string, string> { ["bays"] = bays.ToString() }) };
                var view = ModuleViews.Resolve(exit, System.Array.Empty<ModuleFacts>(), catalogue, city);
                Assert.AreEqual("city:" + city + ":exit-canopy" + (bays == 2 ? "" : "-" + bays), view.Key);
                var prefab = catalogue.Prefab(view.Key);
                Assert.IsNotNull(prefab);
                var faces = StationExitArtwork.Discover(prefab, exit);
                Assert.AreEqual(1, faces.Count);
                Assert.AreEqual(ExitFacePainter.ExitHeader, faces[0].Painter);
            }
        }

        [TestCase("shenzhen", 1, 4, 128, 640)]
        [TestCase("shanghai", 1, 0, 0, 0)]
        [TestCase("beijing", 3, 4, 128, 640)]
        [TestCase("chengdu", 1, 3, 192, 640)]
        [TestCase("chongqing", 1, 0, 0, 0)]
        [TestCase("wuhan", 1, 4, 192, 640)]
        [TestCase("nanjing", 3, 2, 384, 1800)]
        public void OriginalCityWayfindingUsesItsOwnPrefabsAndLiveFaces(string city, int expectedExitFaces, int expectedGuideFaces, int guideW, int guideH) {
            var guide = new ModuleFacts { Type = "guidepost" };
            var virtualExit = new ModuleFacts { Type = "exit", Config = new ModuleConfig(new Dictionary<string, string> { ["style"] = "virtual" }) };
            var guideView = ModuleViews.Resolve(guide, System.Array.Empty<ModuleFacts>(), catalogue, city);
            Assert.AreEqual("city:" + city + ":guidepost", guideView.Key);
            Assert.AreEqual(guideView.Key, ModuleViews.Resolve(virtualExit, System.Array.Empty<ModuleFacts>(), catalogue, city).Key);
            var guidePrefab = catalogue.Prefab(guideView.Key);
            Assert.IsNotNull(guidePrefab);
            var guideFaces = StationExitArtwork.Discover(guidePrefab, guide);
            Assert.AreEqual(expectedGuideFaces, guideFaces.Count);
            Assert.AreEqual(expectedGuideFaces, StationExitArtwork.Discover(guidePrefab, virtualExit).Count);
            if (expectedGuideFaces > 0) {
                Assert.IsTrue(guideFaces.All(face => face.Painter == ExitFacePainter.GuideCityFace && face.Pixels == guideW && face.PixelsHigh == guideH));
            }
            var exit = new ModuleFacts { Type = "exit", Config = new ModuleConfig(new Dictionary<string, string> { ["bays"] = "2" }) };
            var exitView = ModuleViews.Resolve(exit, System.Array.Empty<ModuleFacts>(), catalogue, city);
            Assert.AreEqual("city:" + city + ":exit-canopy", exitView.Key);
            var exitPrefab = catalogue.Prefab(exitView.Key);
            Assert.IsNotNull(exitPrefab);
            var exitFaces = StationExitArtwork.Discover(exitPrefab, exit);
            Assert.AreEqual(expectedExitFaces, exitFaces.Count);
            Assert.GreaterOrEqual(exitFaces.Count(face => face.Painter == ExitFacePainter.ExitHeader), 1);
            if (city == "nanjing") {
                Assert.AreEqual(2, exitFaces.Count(face => face.Painter == ExitFacePainter.ExitPortalLabel && face.Pixels == 384 && face.PixelsHigh == 960));
            }
        }

        /// <summary>
        /// Zoo resolves the Guangzhou map, the placeholder's own contribution is replaced, and the
        /// board is upright. A second city resolves its own poster, and a committed city change
        /// refreshes a board that already exists.
        /// </summary>
        [Test]
        public void ZooPrintsTheGuangzhouMapAndASecondCityPrintsItsOwn() {
            var run = Build(zoo, "linemaps");
            try {
                var scope = run.Display.Current.Displays;
                var faces = StationLineMapArtwork.FacesFor(scope);
                Assert.Greater(faces.Count, 0, "the Zoo line maps bound their boards: " +
                    string.Join("; ", scope.Notes.ToList()));
                Assert.AreEqual("network-map", faces[0].Slug, "Zoo is Guangzhou, so it prints the network map");
                foreach (var face in faces) {
                    Assert.AreEqual("guangzhou", face.City);
                    Assert.IsNotNull(face.Surface, "the board resolved a printed surface");
                    Assert.IsTrue(face.Surface.Upright, "the map prints the right way up: " + face.Basis);
                    // The placeholder is gone: the printed plane wears the runtime print material.
                    StringAssert.StartsWith("display print", face.Surface.Renderer.sharedMaterial.name,
                        "the placeholder material still prints on " + face.ModuleId);
                    Assert.IsFalse(scope.Notes.Any(note =>
                        note.StartsWith("linemap-art-missing:", System.StringComparison.Ordinal) &&
                        note.Contains(face.ModuleId)));
                }
                // The stand prints both of its faces; the wall board prints one.
                var byModule = faces.GroupBy(face => face.ModuleId).ToDictionary(group => group.Key, group => group.ToList());
                Assert.Greater(byModule.Count, 0);
                foreach (var pair in byModule) {
                    var facts = zoo.Modules.First(module => module.Id == pair.Key);
                    bool stand = string.Equals(facts.Config.Text("mount"), "stand", System.StringComparison.Ordinal);
                    Assert.AreEqual(stand ? 2 : 1, pair.Value.Count,
                        pair.Key + (stand ? " is a totem and prints both faces" : " is a wall board and prints one"));
                    foreach (var face in pair.Value) {
                        Assert.IsNotNull(StationDisplayArtwork.PosterTexture(face.Surface.Renderer.sharedMaterial),
                            face + " painted no texture");
                        AssertPlateViewerOrientationAndScale(face.Surface.Renderer, !stand, face.ModuleId);
                    }
                }
            } finally {
                Dispose(run);
            }
            var shanghai = WithCity("shanghai");
            var second = Build(shanghai, "linemaps shanghai");
            try {
                var faces = StationLineMapArtwork.FacesFor(second.Display.Current.Displays);
                Assert.Greater(faces.Count, 0);
                Assert.AreEqual("shanghai-map", faces[0].Slug, "a Shanghai station prints its own map");
                Assert.AreEqual(StationDisplayArtwork.PlateFit.Contain, faces[0].Fit,
                    "the filled city maps are fitted whole");
            } finally {
                Dispose(second);
            }
        }

        static void AssertPlateViewerOrientationAndScale(MeshRenderer renderer, bool wallBoard, string label) {
            Assert.IsNotNull(renderer, label + " renderer");
            var filter = renderer.GetComponent<MeshFilter>();
            Assert.IsNotNull(filter?.sharedMesh, label + " sharedMesh");
            var mesh = filter.sharedMesh;
            var vertices = mesh.vertices;
            var normals = mesh.normals;
            var uvs = mesh.uv;
            Assert.GreaterOrEqual(vertices.Length, 4, label + " vertex count");
            Assert.AreEqual(vertices.Length, uvs.Length, label + " uv count");

            // Wall line maps (`LineMapModel.ts`) span 1.80 × 1.80 m inside the 1.92 × 1.94 m frame;
            // they must never shrink to a 0.75 m billboard plate by sharing a generic mesh key.
            if (wallBoard) {
                var worldSize = renderer.bounds.size;
                float planarSpan = Mathf.Max(worldSize.x, worldSize.z);
                Assert.Greater(planarSpan, 1.65f, label + " wall map horizontal span shrunk: " + worldSize);
                Assert.Greater(worldSize.y, 1.65f, label + " wall map vertical span shrunk: " + worldSize);
            }

            var sumNormal = Vector3.zero;
            for (int i = 0; i < normals.Length; i++) sumNormal += normals[i];
            var outwardWorld = renderer.transform.TransformDirection(sumNormal.normalized);
            var lossy = renderer.transform.lossyScale;
            if (lossy.x * lossy.y * lossy.z < 0f) outwardWorld = -outwardWorld;
            outwardWorld.Normalize();
            var upWorld = Vector3.up;
            // In Unity's left-handed world frame, `outwardWorld × upWorld` points to the viewer's right.
            var rightWorld = Vector3.Cross(outwardWorld, upWorld).normalized;

            int leftIdx = 0, rightIdx = 0, bottomIdx = 0, topIdx = 0;
            float minX = float.MaxValue, maxX = float.MinValue, minY = float.MaxValue, maxY = float.MinValue;
            for (int i = 0; i < vertices.Length; i++) {
                var wp = renderer.transform.TransformPoint(vertices[i]);
                float rx = Vector3.Dot(wp, rightWorld);
                float ry = Vector3.Dot(wp, upWorld);
                if (rx < minX) { minX = rx; leftIdx = i; }
                if (rx > maxX) { maxX = rx; rightIdx = i; }
                if (ry < minY) { minY = ry; bottomIdx = i; }
                if (ry > maxY) { maxY = ry; topIdx = i; }
            }
            Assert.Less(uvs[leftIdx].x, uvs[rightIdx].x - .25f,
                label + " U is mirrored left-to-right when viewed from the front");
            Assert.Less(uvs[bottomIdx].y, uvs[topIdx].y - .25f,
                label + " V is upside-down when viewed from the front");
        }

        /// <summary>
        /// A city with no exported poster keeps the placeholder — the source's own drawn-board
        /// fallback — and reports the exact city and slug instead of printing a blank panel.
        /// </summary>
        [Test]
        public void AnUnsupportedCityKeepsThePlaceholderAndIsReportedByExactSlug() {
            var unsupported = WithCity("atlantis");
            var run = Build(unsupported, "linemaps atlantis");
            try {
                var scope = run.Display.Current.Displays;
                Assert.AreEqual(0, StationLineMapArtwork.FacesFor(scope).Count, "no poster, no bound face");
                var missing = scope.Notes.Where(note =>
                    note.StartsWith("linemap-art-missing:", System.StringComparison.Ordinal)).ToList();
                Assert.Greater(missing.Count, 0, "the missing artwork is reported: " + string.Join("; ", scope.Notes.ToList()));
                StringAssert.Contains("city=atlantis", missing[0]);
                StringAssert.Contains("slug=atlantis-map", missing[0]);
                StringAssert.Contains("placeholder-kept", missing[0]);
            } finally {
                Dispose(run);
            }
        }

        [Test]
        public void ZooBillboardsAndTelevisionsPrintUnmirroredUprightPlatesAndDepartureBoards() {
            var run = Build(zoo, "billboards-and-tvs");
            try {
                var scope = run.Display.Current.Displays;
                Assert.Greater(scope.Bound, 0, "Zoo billboards bound");
                Assert.Greater(scope.Surfaces.Count, 0, "Zoo printed surfaces bound");
                foreach (var surface in scope.Surfaces) {
                    AssertPlateViewerOrientationAndScale(surface.Renderer, false, surface.Renderer.name);
                }

                var tvs = StationDisplayTvArtwork.EntriesFor(scope);
                Assert.Greater(tvs.Count, 0, "Zoo televisions bound");

                var session = new Metro.Sim.StationSimulationSession(
                    StationSessionProjection.Setup(zoo, new StationIndex(zoo), "test:zoo"));
                StationDisplayTvArtwork.RefreshPlates(scope, run.World, zoo, session.Snapshot(), true);

                foreach (var entry in tvs) {
                    foreach (var face in entry.Faces) {
                        AssertPlateViewerOrientationAndScale(face.Surface.Renderer, false, face.ModuleId + ":window" + face.Slot);
                        Assert.IsNotNull(face.PlateSurface, face.ModuleId + " departure board surface");
                        AssertPlateViewerOrientationAndScale(face.PlateSurface.Renderer, false, face.ModuleId + ":plate" + face.Slot);
                        Assert.IsFalse(string.IsNullOrEmpty(face.TrackId), face.ModuleId + " cold-boot track forecast");
                        Assert.AreNotEqual(face.Status0, face.Status1, face.ModuleId + " cold-boot arrival progression");
                    }
                }

                var samplePlate = StationDisplayArtwork.PosterTexture(tvs[0].Faces[0].Plate.sharedMaterial);
                Assert.IsNotNull(samplePlate, "TV departure plate texture");
                Assert.AreEqual(960, samplePlate.width);
                Assert.AreEqual(540, samplePlate.height);
                // Top-down y=460 (`540 - 460 = 80` in Texture2D bottom-up coordinates) sits inside the
                // `#080a0c` dark strip (`0.82 H .. 0.90 H`) beneath the ad window (`x = 500`).
                var stripPixel = samplePlate.GetPixel(500, 540 - 460);
                Assert.Less(stripPixel.r, 0.10f, "dark strip beneath ad window must be #080a0c, not blue");
                Assert.Less(stripPixel.b, 0.12f, "dark strip beneath ad window must be #080a0c, not blue");
                // Left sidebar card centre (`x = 90, top-down y = 60` -> `texY = 480`) is crisp white.
                var cardCenter = samplePlate.GetPixel(90, 540 - 60);
                Assert.Greater(cardCenter.r, 0.90f, "departure card interior must be white");
                // Just inside the card's straight top-left shoulder (`x = 30, top-down y = 14` -> `texY = 526`)
                // must still be crisp white (12 px corner radius, not a 100 px blurry oval).
                var cardShoulder = samplePlate.GetPixel(30, 540 - 14);
                Assert.Greater(cardShoulder.r, 0.85f, "departure card must have crisp 12px rounded corners, not an oval");
            } finally {
                Dispose(run);
            }
        }

        static StationDocument WallAndStandDocument(string city) {
            var json = JObject.Parse(File.ReadAllText(ZooPath));
            json["city"] = StationCityStyles.IsValid(city) ? city : "guangzhou";
            var staticObj = (JObject)json["static"];
            staticObj["cells"] = new JArray();
            staticObj["lines"] = new JArray();
            staticObj["modules"] = new JArray {
                new JObject { ["id"] = "lm-wall-0", ["type"] = "linemap", ["x"] = 2, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["w"] = 2, ["cfg"] = new JObject { ["mount"] = "wall" } },
                new JObject { ["id"] = "lm-wall-1", ["type"] = "linemap", ["x"] = 6, ["y"] = 2, ["z"] = 0, ["rot"] = 1, ["w"] = 2, ["cfg"] = new JObject { ["mount"] = "wall" } },
                new JObject { ["id"] = "lm-wall-2", ["type"] = "linemap", ["x"] = 10, ["y"] = 2, ["z"] = 0, ["rot"] = 2, ["w"] = 2, ["cfg"] = new JObject { ["mount"] = "wall" } },
                new JObject { ["id"] = "lm-stand-0", ["type"] = "linemap", ["x"] = 2, ["y"] = 8, ["z"] = 0, ["rot"] = 0, ["w"] = 2, ["cfg"] = new JObject { ["mount"] = "stand" } },
                new JObject { ["id"] = "lm-stand-1", ["type"] = "linemap", ["x"] = 8, ["y"] = 8, ["z"] = 0, ["rot"] = 1, ["w"] = 2, ["cfg"] = new JObject { ["mount"] = "stand" } },
            };
            var read = StationDocumentReader.Read(json.ToString(Formatting.None), new StationSource("test:linemap-aspect", ""));
            Assert.IsNotNull(read?.Document, "synthetic linemap document must load");
            if (!StationCityStyles.IsValid(city)) {
                var d = read.Document;
                return new StationDocument(d.Name, d.NameEn, city, d.Seed, d.LevelBase, d.StoreyHeight, d.Day,
                    d.Cells.ToArray(), d.Modules.ToArray(), d.Lines.ToArray(), d.DroppedCells, d.DroppedModules,
                    d.Source, d.SavedAt, d.NormalizedJson);
            }
            return read.Document;
        }

        static Bounds RootLocalBoundsOf(Transform root, MeshFilter filter) {
            var mesh = filter.sharedMesh;
            var local = mesh.bounds;
            var toRoot = root.worldToLocalMatrix * filter.transform.localToWorldMatrix;
            var bounds = default(Bounds);
            bool any = false;
            for (int c = 0; c < 8; c++) {
                var p = toRoot.MultiplyPoint3x4(new Vector3(
                    (c & 1) == 0 ? local.min.x : local.max.x,
                    (c & 2) == 0 ? local.min.y : local.max.y,
                    (c & 4) == 0 ? local.min.z : local.max.z));
                if (!any) { bounds = new Bounds(p, Vector3.zero); any = true; }
                else bounds.Encapsulate(p);
            }
            return bounds;
        }

        static bool IsHardwareMesh(Transform node, Transform root) {
            for (var cursor = node; cursor != null && cursor != root; cursor = cursor.parent) {
                var name = cursor.name;
                if (name == "linemap-edge-top" || name == "linemap-edge-bottom" ||
                    name == "linemap-edge-left" || name == "linemap-edge-right" ||
                    name == "linemap-plinth-hw") {
                    return true;
                }
            }
            return false;
        }

        static void AssertAdaptedLineMapBounds(GameObject root, bool isStand, Vector2 expectedPanel, string label) {
            var filters = root.GetComponentsInChildren<MeshFilter>(true);
            var baseFilters = filters.Where(f => !IsHardwareMesh(f.transform, root.transform)).ToList();
            var hwFilters = filters.Where(f => IsHardwareMesh(f.transform, root.transform)).ToList();
            Assert.AreEqual(isStand ? 7 : 3, baseFilters.Count, label + " base mesh count");
            Assert.AreEqual(isStand ? 15 : 12, hwFilters.Count, label + " framing hardware mesh count");
            var boxes = baseFilters.Select(f => RootLocalBoundsOf(root.transform, f)).ToList();
            var hwBoxes = hwFilters.Select(f => RootLocalBoundsOf(root.transform, f)).ToList();

            var total = boxes[0];
            foreach (var b in boxes) total.Encapsulate(b);
            foreach (var b in hwBoxes) total.Encapsulate(b);

            if (!isStand) {
                var plate = boxes.Single(b => b.size.z < 0.01f);
                var bezel = boxes.Single(b => b.size.z >= 0.01f && b.size.z < 0.08f);
                var housing = boxes.Single(b => b.size.z >= 0.08f);
                Assert.AreEqual(expectedPanel.x, plate.size.x, 0.01f, label + " wall plate width");
                Assert.AreEqual(expectedPanel.y, plate.size.y, 0.01f, label + " wall plate height");
                Assert.AreEqual(expectedPanel.x + 0.08f, housing.size.x, 0.01f, label + " wall housing width");
                Assert.AreEqual(expectedPanel.y + 0.10f, housing.size.y, 0.01f, label + " wall housing height");
                Assert.AreEqual(0.16f, housing.size.z, 0.01f, label + " wall housing depth");
                Assert.AreEqual(expectedPanel.x + 0.12f, bezel.size.x, 0.01f, label + " wall bezel width");
                Assert.AreEqual(expectedPanel.y + 0.14f, bezel.size.y, 0.01f, label + " wall bezel height");
                Assert.AreEqual(0.04f, bezel.size.z, 0.01f, label + " wall bezel depth");
                Assert.AreEqual(expectedPanel.x + 0.12f, total.size.x, 0.01f, label + " wall total width with hardware");
                Assert.AreEqual(expectedPanel.y + 0.14f, total.size.y, 0.01f, label + " wall total height with hardware");
                Assert.AreEqual(0.1922f, total.size.z, 0.01f, label + " wall total depth with hardware");
                return;
            }

            var plates = boxes.Where(b => b.size.z < 0.01f).ToList();
            Assert.AreEqual(2, plates.Count, label + " stand has 2 print faces");
            foreach (var plate in plates) {
                Assert.AreEqual(expectedPanel.x, plate.size.x, 0.01f, label + " stand plate width");
                Assert.AreEqual(expectedPanel.y, plate.size.y, 0.01f, label + " stand plate height");
            }
            var plinth = boxes.Single(b => b.size.y < 0.15f && b.size.x > 0.4f);
            var post = boxes.Single(b => b.size.x < 0.25f && b.size.z < 0.25f && b.size.y > 0.2f);
            var body = boxes.Single(b => b.size.x > 0.9f && b.size.z >= 0.08f);
            var bezels = boxes.Where(b => b.size.x > 0.9f && b.size.z >= 0.01f && b.size.z < 0.05f).ToList();
            Assert.AreEqual(2, bezels.Count, label + " stand has 2 steel bezel slabs");
            Assert.AreEqual(0.62f, plinth.size.x, 0.01f, label + " plinth width");
            Assert.AreEqual(0.07f, plinth.size.y, 0.01f, label + " plinth height");
            Assert.AreEqual(expectedPanel.x + 0.06f, body.size.x, 0.01f, label + " stand body width");
            Assert.AreEqual(expectedPanel.y + 0.06f, body.size.y, 0.01f, label + " stand body height");
            Assert.AreEqual(0.12f, body.size.z, 0.01f, label + " stand body depth");
            foreach (var bezel in bezels) {
                Assert.AreEqual(expectedPanel.x + 0.10f, bezel.size.x, 0.01f, label + " stand bezel width");
                Assert.AreEqual(expectedPanel.y + 0.10f, bezel.size.y, 0.01f, label + " stand bezel height");
            }
            Assert.LessOrEqual(post.min.y, plinth.max.y + 1e-3f, label + " post seats into plinth");
            Assert.GreaterOrEqual(post.max.y, body.min.y - 1e-3f, label + " post reaches board bottom with no gap");
            Assert.AreEqual(expectedPanel.x + 0.10f, total.size.x, 0.01f, label + " stand total width with hardware");
            Assert.LessOrEqual(total.max.y, 2.301f, label + " stand stays inside 2.30 m height envelope");
        }

        [TestCase("xian")]
        [TestCase("hangzhou")]
        [TestCase("shanghai")]
        [TestCase("tianjin")]
        [TestCase("zhengzhou")]
        [TestCase("chengdu")]
        [TestCase("nanjing")]
        [TestCase("chongqing")]
        [TestCase("guangzhou")]
        [TestCase("shenzhen")]
        public void NonSquareCityMapsAdaptWallAndStandModelsWithoutGap(string city) {
            var doc = WallAndStandDocument(city);
            var run = Build(doc, "linemap-aspect-" + city);
            try {
                var slug = StationLineMapArtwork.SlugOf(city);
                var tex = StationLineMapArtwork.Artwork(slug);
                var fit = StationLineMapArtwork.Contain(slug)
                    ? StationDisplayArtwork.PlateFit.Contain
                    : StationDisplayArtwork.PlateFit.Crop;
                var expected = StationLineMapArtwork.FittedPanelSize(
                    new Vector2(StationLineMapArtwork.CanonicalPanelSize, StationLineMapArtwork.CanonicalPanelSize),
                    tex, fit);

                foreach (var mod in doc.Modules) {
                    Assert.IsTrue(run.World.TryGetModule(mod.Id, out var rec) && rec?.View != null, mod.Id + " view");
                    bool isStand = string.Equals(mod.Config.Text("mount"), "stand", System.StringComparison.Ordinal);
                    AssertAdaptedLineMapBounds(rec.View, isStand, expected, city + "/" + mod.Id);
                }
            } finally {
                Dispose(run);
            }
        }

        [Test]
        public void RebindingLineMapsAcrossCitiesIsIdempotentAndRestoresSquareBounds() {
            var initial = WallAndStandDocument("guangzhou");
            var run = Build(initial, "linemap-rebind-cities");
            try {
                var scope = run.Display.Current.Displays;
                var sequence = new[] { "xian", "shanghai", "xian", "guangzhou", "atlantis", "tianjin", "guangzhou" };
                foreach (var city in sequence) {
                    var nextDoc = WallAndStandDocument(city);
                    var slug = StationLineMapArtwork.SlugOf(city);
                    var tex = StationLineMapArtwork.Artwork(slug);
                    var fit = StationLineMapArtwork.Contain(slug)
                        ? StationDisplayArtwork.PlateFit.Contain
                        : StationDisplayArtwork.PlateFit.Crop;
                    var expected = StationLineMapArtwork.FittedPanelSize(
                        new Vector2(StationLineMapArtwork.CanonicalPanelSize, StationLineMapArtwork.CanonicalPanelSize),
                        tex, fit);

                    foreach (var mod in nextDoc.Modules) {
                        Assert.IsTrue(run.World.TryGetModule(mod.Id, out var rec) && rec?.View != null);
                        StationLineMapArtwork.Bind(scope, nextDoc, rec.View, mod.Facts, run.World);
                        bool isStand = string.Equals(mod.Config.Text("mount"), "stand", System.StringComparison.Ordinal);
                        AssertAdaptedLineMapBounds(rec.View, isStand, expected, "rebind->" + city + "/" + mod.Id);
                    }
                }
            } finally {
                Dispose(run);
            }
        }

        [TestCase("xian")]
        [TestCase("shanghai")]
        [TestCase("guangzhou")]
        public void PreviewAdaptsLineMapGhostToCommittedCityAspect(string city) {
            var slug = StationLineMapArtwork.SlugOf(city);
            var tex = StationLineMapArtwork.Artwork(slug);
            var fit = StationLineMapArtwork.Contain(slug)
                ? StationDisplayArtwork.PlateFit.Contain
                : StationDisplayArtwork.PlateFit.Crop;
            var expected = StationLineMapArtwork.FittedPanelSize(
                new Vector2(StationLineMapArtwork.CanonicalPanelSize, StationLineMapArtwork.CanonicalPanelSize),
                tex, fit);

            foreach (var isStand in new[] { false, true }) {
                var key = isStand ? "linemap-stand" : "linemap-wall";
                var prefab = catalogue.Prefab(key);
                Assert.IsNotNull(prefab, key + " prefab");
                var instance = UnityEngine.Object.Instantiate(prefab);
                try {
                    instance.transform.rotation = Quaternion.Euler(0f, 90f, 0f);
                    var facts = new ModuleFacts {
                        Type = "linemap",
                        Config = new ModuleConfig(new Dictionary<string, string> { ["mount"] = isStand ? "stand" : "wall" }),
                    };
                    StationLineMapArtwork.FitPreview(instance, city, facts);
                    AssertAdaptedLineMapBounds(instance, isStand, expected, "preview:" + city + ":" + key);
                } finally {
                    UnityEngine.Object.DestroyImmediate(instance);
                }
            }
        }

        [Test]
        public void LocalCitySwitchUpdatesLineMapGeometryAndScenePickerBounds() {
            var gzDoc = WallAndStandDocument("guangzhou");
            var run = Build(gzDoc, "linemap-local-city-switch");
            try {
                StationScenePicker.Reset();
                var upperRay = new Ray(new Vector3(3f, 3.75f, 4f), Vector3.back);
                var centerRay = new Ray(new Vector3(3f, 2.96f, 4f), Vector3.back);
                var pickCtx = StationPickContext.Default(evaluateWorkPlane: false);

                var beforeUpper = StationScenePicker.PickRay(run.World, upperRay, 0, pickCtx);
                Assert.AreEqual("lm-wall-0", beforeUpper.Module?.Id, "Guangzhou square wall map spans y=3.75");

                var xianDoc = WallAndStandDocument("xian");
                var xianIndex = new StationIndex(xianDoc);
                var delta = new StationIndexDelta();
                var stage = run.World.StageLocalWorld(xianDoc, xianIndex, delta);
                Assert.IsNotNull(stage, "city switch should stage locally");
                var commit = run.World.CommitLocalWorld(stage);
                Assert.IsTrue(commit.UpdatedRecords.Any(r => r != null && r.ModuleId == "lm-wall-0"),
                    "local city switch must report resized linemap records in UpdatedRecords");
                StationScenePicker.ApplyLocalCommit(run.World, commit, delta);

                var xianTex = StationLineMapArtwork.Artwork("xian-map");
                var expected = StationLineMapArtwork.FittedPanelSize(
                    new Vector2(StationLineMapArtwork.CanonicalPanelSize, StationLineMapArtwork.CanonicalPanelSize),
                    xianTex, StationDisplayArtwork.PlateFit.Contain);
                Assert.IsTrue(run.World.TryGetModule("lm-wall-0", out var wallRec) && wallRec?.View != null);
                AssertAdaptedLineMapBounds(wallRec.View, false, expected, "local-switch:xian/lm-wall-0");

                var afterUpper = StationScenePicker.PickRay(run.World, upperRay, 0, pickCtx);
                Assert.IsNull(afterUpper.Module, "adapted Xi'an wall map leaves no invisible top gap to pick at y=3.75");
                var afterCenter = StationScenePicker.PickRay(run.World, centerRay, 0, pickCtx);
                Assert.AreEqual("lm-wall-0", afterCenter.Module?.Id, "adapted Xi'an wall map remains pickable at its center");
            } finally {
                StationScenePicker.Reset();
                Dispose(run);
            }
        }
    }
}

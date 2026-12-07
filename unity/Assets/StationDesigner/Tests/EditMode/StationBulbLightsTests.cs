using System;
using System.Collections.Generic;
using System.IO;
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

public class StationBulbLightsTests {
    static string RepoRoot() {
        var dir = new DirectoryInfo(Application.dataPath);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, "package.json"))) dir = dir.Parent;
        return dir != null ? dir.FullName : Directory.GetCurrentDirectory();
    }

    static string ZooPath => Path.Combine(Application.dataPath, "StationDesigner/Zoo/ZooSave.json");

    [Test]
    public void BulbMaterialUpgradeLightsSmallIndicatorsWithoutTouchingPaintedTrim() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        Assert.IsTrue(catalogue.TryGet("electrical-cabinet", out var cabEntry) && cabEntry.prefab != null);
        var cab = UnityEngine.Object.Instantiate(cabEntry.prefab);
        try {
            StationBulbMaterials.UpgradeHierarchy(cabEntry.prefab.name, cab);
            int greenBulbs = 0, amberBulbs = 0, redBulbs = 0, paintedRedHeaders = 0;
            foreach (var mr in cab.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var mat in mr.sharedMaterials) {
                    if (mat == null) continue;
                    if (mat.name == "bulb-pilot-green") greenBulbs++;
                    else if (mat.name == "bulb-pilot-amber") amberBulbs++;
                    else if (mat.name == "bulb-pilot-red") redBulbs++;
                    else if (mat.name.StartsWith("gateRed", StringComparison.OrdinalIgnoreCase)) paintedRedHeaders++;
                }
            }
            Assert.AreEqual(3, greenBulbs, "all 3 green cabinet pilot bulbs must be self-illuminated");
            Assert.AreEqual(3, amberBulbs, "all 3 amber cabinet pilot bulbs must be self-illuminated");
            Assert.AreEqual(3, redBulbs, "all 3 red cabinet pilot bulbs must be self-illuminated");
            Assert.AreEqual(1, paintedRedHeaders, "2.92 m painted red cabinet header trim must stay a lit painted material");
        } finally {
            UnityEngine.Object.DestroyImmediate(cab);
        }

        Assert.IsTrue(catalogue.TryGet("rail-signal", out var sigEntry) && sigEntry.prefab != null);
        var sig = UnityEngine.Object.Instantiate(sigEntry.prefab);
        try {
            StationBulbMaterials.UpgradeHierarchy(sigEntry.prefab.name, sig);
            int sigRed = 0;
            foreach (var mr in sig.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var mat in mr.sharedMaterials) {
                    if (mat != null && mat.name == "bulb-signal-red") sigRed++;
                }
            }
            Assert.GreaterOrEqual(sigRed, 1, "active rail signal red lens must use rich SignalRed bulb material");
        } finally {
            UnityEngine.Object.DestroyImmediate(sig);
        }
    }

    [Test]
    public void ZooActiveStoreyRegistersBulbsAndActivatesCameraNearestPointLights() {
        var read = StationDocumentReader.Read(File.ReadAllText(ZooPath), new StationSource("zoo-bulb-test", ""));
        Assert.IsNotNull(read.Index);

        var camGo = new GameObject("bulb test cam", typeof(Camera));
        try {
            var cam = camGo.GetComponent<Camera>();
            // Stand near Zoo's platform end where electrical-cabinet-650, rail-signal-728, monitor-ceiling-729 sit.
            cam.transform.position = new Vector3(16f, -12.5f, 3f);
            cam.transform.LookAt(new Vector3(12.5f, -13.2f, -0.5f));

            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, -15, visible: true, overrideCamera: cam);
            Assert.GreaterOrEqual(reflections.LastBulbEmitterCount, 20,
                "Zoo active storey must collect bulb/signal/cabinet/monitor/tv/tvm/gate emitters");
            Assert.GreaterOrEqual(reflections.LastBulbActiveLightCount, 4,
                "camera-nearest active bulbs must bind live URP point lights");

            reflections.Hide();
            Assert.AreEqual(0, reflections.LastBulbActiveLightCount, "Hide must disable all pooled bulb point lights");
        } finally {
            UnityEngine.Object.DestroyImmediate(camGo);
        }
    }

    [Test]
    public void TunnelWallLightsFollowTheirMountsAndActiveStorey() {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        JObject Track(string id, int x, int y, int z, string lining) => new JObject {
            ["id"] = id, ["type"] = "track", ["x"] = x, ["y"] = y, ["z"] = z, ["rot"] = 1,
            ["w"] = 12, ["d"] = 3, ["cfg"] = new JObject { ["tunnel"] = true, ["tunnelLining"] = lining },
        };
        JObject Fixture(string id, string variant) => new JObject {
            ["id"] = id, ["type"] = "tunnel-fixture", ["x"] = 8, ["y"] = 1, ["z"] = -9, ["rot"] = 3,
            ["cfg"] = new JObject { ["variant"] = variant },
        };
        station["modules"] = new JArray {
            Track("round", 4, 0, -10, "round"), Track("parallel", 8, 0, -10, "round"),
            Track("blocks", 0, 0, -10, "blocks"), Track("bare", 16, 0, -10, "none"),
            Track("upper", 4, 0, -5, "round"),
            Fixture("wall-light", "wall-light"), Fixture("cable", "cable-rack"),
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var camGo = new GameObject("tunnel bulb test cam", typeof(Camera));
        try {
            var camera = camGo.GetComponent<Camera>();
            camera.transform.SetPositionAndRotation(new Vector3(4, -8, 0), Quaternion.identity);
            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, -10, visible: true, overrideCamera: camera);
            Assert.AreEqual(5, reflections.LastBulbEmitterCount, "two rounds with two lamps each and one standalone wall lamp");
            Assert.AreEqual(5, reflections.LastBulbActiveLightCount);

            var lights = Resources.FindObjectsOfTypeAll<Light>();
            bool HasLampAt(Vector3 position) => Array.Exists(lights, light => light.enabled && light.type == LightType.Point &&
                light.transform.parent?.name == "StationBulbLightPool" && Vector3.Distance(light.transform.position, position) < .02f);
            Assert.IsTrue(HasLampAt(new Vector3(4.69f, -6.73f, 2.5f)), "round liner tucks the lamp in at the shared wall");
            Assert.IsTrue(HasLampAt(new Vector3(9.06f, -7.11f, 7.5f)), "untrimmed mount follows the second rotated bore");
            Assert.IsTrue(HasLampAt(new Vector3(8.47f, -7.91f, 1.5f)), "rotated wall fixture lights the space in front of its face");

            reflections.Sync(read.Index, -5, visible: true, overrideCamera: camera);
            Assert.AreEqual(2, reflections.LastBulbActiveLightCount, "only the upper round tunnel contributes on its storey");
            reflections.Hide();
            Assert.AreEqual(0, reflections.LastBulbActiveLightCount);
        } finally {
            UnityEngine.Object.DestroyImmediate(camGo);
        }
    }

    [Test]
    public void FareGateIndicatorsUseSubtleForwardSpotLightsAndSkipFenceGates() {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            new JObject {
                ["id"] = "gate-in", ["type"] = "gate", ["x"] = 2, ["y"] = 2, ["z"] = 0, ["rot"] = 0,
                ["cfg"] = new JObject { ["dir"] = "in", ["door"] = "lane" },
            },
            new JObject {
                ["id"] = "gate-out", ["type"] = "gate", ["x"] = 3, ["y"] = 2, ["z"] = 0, ["rot"] = 0,
                ["cfg"] = new JObject { ["dir"] = "out", ["door"] = "lane" },
            },
            new JObject {
                ["id"] = "gate-fence", ["type"] = "gate", ["x"] = 4, ["y"] = 2, ["z"] = 0, ["rot"] = 0,
                ["cfg"] = new JObject { ["dir"] = "both", ["door"] = "fence" },
            },
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var camGo = new GameObject("gate bulb test cam", typeof(Camera));
        try {
            var camera = camGo.GetComponent<Camera>();
            camera.transform.SetPositionAndRotation(new Vector3(3f, 2f, -2f), Quaternion.identity);
            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, 0, visible: true, overrideCamera: camera);
            Assert.AreEqual(2, reflections.LastBulbEmitterCount, "only lane gates emit indicator lights; fence gates are skipped");
            Assert.AreEqual(2, reflections.LastBulbActiveLightCount);

            var poolLights = Array.FindAll(Resources.FindObjectsOfTypeAll<Light>(),
                l => l.enabled && l.transform.parent?.name == "StationBulbLightPool");
            Assert.AreEqual(2, poolLights.Length);
            bool sawGreen = false, sawRed = false;
            foreach (var light in poolLights) {
                Assert.AreEqual(LightType.Spot, light.type, "fare gate screen must use forward-facing Spot light");
                Assert.LessOrEqual(light.range, 0.75f, "fare gate spill range must stay tight");
                Assert.LessOrEqual(light.intensity, 0.03f, "fare gate light must not flood surroundings");
                Assert.LessOrEqual(light.spotAngle, 75f, "fare gate spot cone must stay forward-directed");
                Assert.Greater(Vector3.Dot(light.transform.forward, Vector3.back), 0.99f,
                    "rot=0 fare gate spot must point strictly forward away from the cabinet");
                if (light.color.g > light.color.r) sawGreen = true;
                else sawRed = true;
            }
            Assert.IsTrue(sawGreen, "entry-allowed gate must emit soft green forward light");
            Assert.IsTrue(sawRed, "exit-only gate showing red X on front face must emit soft red forward light");
            reflections.Hide();
        } finally {
            UnityEngine.Object.DestroyImmediate(camGo);
        }
    }

    [Test]
    public void GpuPlatformEndMonitorCabinetAndRailSignalIlluminateSurroundings() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        // Build an underground concrete platform-end corner matching the user's review scene:
        // concrete floor, back & right concrete walls, ceiling slab, hanging monitor,
        // 3-bay electrical cabinet, fence railing, and red trackside rail signal.
        var cells = new List<JObject>();
        for (int x = 0; x <= 7; x++) {
            for (int y = -2; y <= 4; y++) {
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = y, ["z"] = -10, ["fill"] = "solid",
                    ["finish"] = new JObject { ["top"] = "floor.concrete" },
                });
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = y, ["z"] = -5, ["fill"] = "solid",
                    ["finish"] = new JObject { ["bottom"] = "floor.concrete" },
                });
            }
            // Back concrete wall behind cabinet + signal along y = 4.
            for (int z = -9; z <= -6; z++) {
                cells.Add(new JObject {
                    ["x"] = x, ["y"] = 4, ["z"] = z, ["fill"] = "solid",
                    ["finish"] = new JObject { ["n"] = "floor.concrete", ["s"] = "floor.concrete", ["e"] = "floor.concrete", ["w"] = "floor.concrete" },
                });
            }
        }
        // End wall right beside the rail signal along x = 7.
        for (int y = -2; y <= 4; y++) {
            for (int z = -9; z <= -6; z++) {
                cells.Add(new JObject {
                    ["x"] = 7, ["y"] = y, ["z"] = z, ["fill"] = "solid",
                    ["finish"] = new JObject { ["n"] = "floor.concrete", ["s"] = "floor.concrete", ["e"] = "floor.concrete", ["w"] = "floor.concrete" },
                });
            }
        }

        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var staticObj = (JObject)save["static"];
        staticObj["name"] = "GPU bulb light review";
        staticObj["city"] = "guangzhou";
        staticObj["levelBase"] = 0;
        staticObj["storeyHeight"] = 5;
        staticObj["cells"] = new JArray(cells);
        staticObj["roads"] = new JArray();
        staticObj["lines"] = new JArray();
        staticObj["modules"] = new JArray {
            new JObject { ["id"] = "cab-1", ["type"] = "electrical-cabinet", ["x"] = 2, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject() },
            new JObject { ["id"] = "sig-1", ["type"] = "rail-signal", ["x"] = 6, ["y"] = 2, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject() },
            new JObject { ["id"] = "mon-1", ["type"] = "monitor", ["x"] = 1, ["y"] = 1, ["z"] = -10, ["rot"] = 0, ["w"] = 1, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["mount"] = "ceiling" } },
            new JObject { ["id"] = "fence-1", ["type"] = "fence", ["x"] = 5, ["y"] = 2, ["z"] = -10, ["rot"] = 1, ["cfg"] = new JObject() },
            new JObject { ["id"] = "fence-2", ["type"] = "fence", ["x"] = 5, ["y"] = 1, ["z"] = -10, ["rot"] = 1, ["cfg"] = new JObject() },
        };

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-bulb-review", ""));
        var root = new GameObject("gpu bulb world");
        var camGo = new GameObject("gpu bulb camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var outDir = Path.Combine(RepoRoot(), ".preview/unity/bulb-lights-review");
        Directory.CreateDirectory(outDir);

        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        try {
            StationRenderRig.Apply(camera);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 300f;

            using var world = new StationWorldView(root.transform, "gpu-bulb-review",
                new IStationViewRenderer[] {
                    new StationCellRenderer(),
                    new StationStreetModuleRenderer(),
                    new StationEquipmentModuleRenderer(),
                    new StationDisplayModuleRenderer(),
                    new OutdoorModuleRenderer(),
                },
                new StationViewAssets { Catalogue = catalogue, Shader = Shader.Find("Universal Render Pipeline/Lit") });
            world.Build(read.Document, read.Index);
            world.Activate();

            var camPos = new Vector3(0.45f, -6.55f, -1.65f);
            var camTarget = new Vector3(3.85f, -7.25f, 2.55f);
            camera.transform.position = camPos;
            camera.transform.LookAt(camTarget, Vector3.up);
            camera.fieldOfView = 58f;

            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, -10, visible: true, overrideCamera: camera);
            Assert.GreaterOrEqual(reflections.LastBulbActiveLightCount, 5, "signal + 3 cabinet bays + monitor lights must be active");

            RenderPng(camera, rt, readback, Path.Combine(outDir, "platform-end-bulbs-on.png"));
            // Measure red channel on the right concrete wall right next to the red rail signal (x in [900..1180], y in [180..420]).
            var litStats = SampleRgb(readback, 900, 1180, 180, 420);
            float litRedDominance = litStats.r - (litStats.g + litStats.b) * 0.5f;

            // Compare with bulb PointLights disabled (keeping underground light field on).
            reflections.Hide();
            // Restore only underground dimming without bulb lights using empty-module copy.
            var darkDoc = (JObject)save.DeepClone();
            ((JObject)darkDoc["static"])["modules"] = new JArray();
            var darkRead = StationDocumentReader.Read(darkDoc.ToString(Formatting.None), new StationSource("gpu-bulb-off", ""));
            reflections.Sync(darkRead.Index, -10, visible: true, overrideCamera: camera);
            RenderPng(camera, rt, readback, Path.Combine(outDir, "platform-end-bulbs-off.png"));
            var offStats = SampleRgb(readback, 900, 1180, 180, 420);
            float offRedDominance = offStats.r - (offStats.g + offStats.b) * 0.5f;

            Assert.Greater(litRedDominance, offRedDominance + 14f,
                "red rail signal must cast clear crimson light onto adjacent concrete wall (" + litRedDominance + " vs " + offRedDominance + ")");

            reflections.Hide();
        } finally {
            rt.Release();
            UnityEngine.Object.DestroyImmediate(rt);
            UnityEngine.Object.DestroyImmediate(readback);
            UnityEngine.Object.DestroyImmediate(root);
            UnityEngine.Object.DestroyImmediate(camGo);
            foreach (var light in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Include)) {
                if (light.name == StationRenderRig.KeyLightName || light.name == StationRenderRig.FillLightName)
                    UnityEngine.Object.DestroyImmediate(light.gameObject);
            }
        }
    }

    static void RenderPng(Camera camera, RenderTexture rt, Texture2D readback, string path) {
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

    static Color SampleRgb(Texture2D tex, int x0, int x1, int y0, int y1) {
        var px = tex.GetPixels32();
        int w = tex.width;
        double r = 0, g = 0, b = 0;
        int n = 0;
        for (int y = y0; y <= y1; y++) {
            for (int x = x0; x <= x1; x++) {
                var c = px[y * w + x];
                r += c.r; g += c.g; b += c.b;
                n++;
            }
        }
        return n > 0 ? new Color((float)(r / n), (float)(g / n), (float)(b / n), 1f) : Color.black;
    }
}

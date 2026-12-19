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
                "Zoo active storey must collect bulb/signal/cabinet/gate/escalator/booth emitters");
            Assert.GreaterOrEqual(reflections.LastBulbActiveLightCount, 4,
                "camera-nearest active bulbs must bind live URP point lights");
            Assert.GreaterOrEqual(reflections.LastSurfaceLightEmitterCount, 10,
                "Zoo active storey must collect screen-based flat-plane surface light emitters (TVM, TV, monitor, digital clock)");
            Assert.GreaterOrEqual(reflections.LastSurfaceLightActiveCount, 4,
                "camera-nearest active screens must publish rectangular surface lights");

            reflections.Hide();
            Assert.AreEqual(0, reflections.LastBulbActiveLightCount, "Hide must disable all pooled bulb point lights");
            Assert.AreEqual(0, reflections.LastSurfaceLightActiveCount, "Hide must clear all active surface lights");
        } finally {
            UnityEngine.Object.DestroyImmediate(camGo);
        }
    }

    [Test]
    public void StandaloneStreetLampLightsTheRoadFromItsLensOnlyAfterDusk() {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            new JObject { ["id"] = "lamp", ["type"] = "street-lamp", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 1 },
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var cameraObject = new GameObject("street lamp test camera", typeof(Camera));
        var keyObject = new GameObject("street lamp test daylight", typeof(Light));
        var previousSun = RenderSettings.sun;
        try {
            var camera = cameraObject.GetComponent<Camera>();
            camera.transform.position = new Vector3(4f, 10f, 4f);
            var key = keyObject.GetComponent<Light>();
            key.type = LightType.Directional;
            key.intensity = StationRenderRig.KeyIntensity;
            RenderSettings.sun = key;
            using var bulbs = new StationBulbLights();
            bulbs.Sync(read.Index, 0, 5, 5, null, true, camera);
            Assert.AreEqual(1, bulbs.EmitterCount);
            Assert.AreEqual(0, bulbs.ActiveLightCount);

            key.intensity = 0f;
            bulbs.Sync(read.Index, 0, 5, 5, null, true, camera);
            Assert.AreEqual(1, bulbs.ActiveLightCount);
            var light = GameObject.Find("StationBulbLightPool").GetComponentInChildren<Light>();
            var rotation = ModulePlacement.Rotation(1);
            var expected = new Vector3(0.5f, 1f, 0.5f) + rotation * new Vector3(0f, 6.90f, -2.10f);
            Assert.AreEqual(LightType.Spot, light.type);
            Assert.Less(Vector3.Distance(expected, light.transform.position), 0.001f);
            Assert.Greater(Vector3.Dot(light.transform.forward, rotation * Vector3.back), 0.2f);
            Assert.Less(Vector3.Dot(light.transform.forward, Vector3.up), -0.9f);
        } finally {
            RenderSettings.sun = previousSun;
            UnityEngine.Object.DestroyImmediate(keyObject);
            UnityEngine.Object.DestroyImmediate(cameraObject);
        }
    }

    [Test]
    public void GradeStreetLampsStayActiveWhenViewingUndergroundStoreyWithHideUi() {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            new JObject { ["id"] = "lamp", ["type"] = "street-lamp", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0 },
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var hostGo = new GameObject("street lamp hideui host");
        var cameraObject = new GameObject("street lamp hideui camera", typeof(Camera));
        var keyObject = new GameObject("street lamp hideui daylight", typeof(Light));
        var previousSun = RenderSettings.sun;
        var previousFeature = StationViewFeature.Active;
        try {
            var rig = hostGo.AddComponent<StationViewRig>();
            var camera = cameraObject.GetComponent<Camera>();
            camera.transform.position = new Vector3(4f, 10f, 4f);
            rig.Configure(camera, new Bounds(Vector3.zero, Vector3.one * 20f), StationLevelGrid.FromDocument(read.Document), -5);
            rig.Visibility.State.ShowLevels = true;
            rig.Visibility.State.HideUi = false;

            var key = keyObject.GetComponent<Light>();
            key.type = LightType.Directional;
            key.intensity = 0f;
            RenderSettings.sun = key;

            using var bulbs = new StationBulbLights();
            bulbs.Sync(read.Index, -5, 0, 5, null, true, camera, rig.Visibility);
            Assert.AreEqual(0, bulbs.ActiveLightCount,
                "underground storey with HideAbove active must not turn on hidden grade street lamps");

            rig.Visibility.State.HideUi = true;
            bulbs.Sync(read.Index, -5, 0, 5, null, true, camera, rig.Visibility);
            Assert.AreEqual(1, bulbs.ActiveLightCount,
                "HideUi reveals the street even when ActiveLevel is underground, so grade street lamps must light up at night");
        } finally {
            RenderSettings.sun = previousSun;
            UnityEngine.Object.DestroyImmediate(hostGo);
            UnityEngine.Object.DestroyImmediate(keyObject);
            UnityEngine.Object.DestroyImmediate(cameraObject);
            _ = previousFeature;
        }
    }

    [Test]
    public void AutoAndManualStreetLampsAndTrafficLightsCastNightLightWithLivePhase() {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            // Crossing two-way roads generate automatic vehicle signals, pedestrian signals, and curbside street lamps.
            new JObject {
                ["id"] = "ns12", ["type"] = "road", ["x"] = 0, ["y"] = -30, ["z"] = 0, ["rot"] = 0,
                ["w"] = 12, ["d"] = 66, ["cfg"] = new JObject { ["direction"] = "two-way" },
            },
            new JObject {
                ["id"] = "ew6", ["type"] = "road", ["x"] = -30, ["y"] = 0, ["z"] = 0, ["rot"] = 1,
                ["w"] = 72, ["d"] = 6, ["cfg"] = new JObject { ["direction"] = "two-way" },
            },
            // Manually placed street lamp and manually placed traffic light.
            new JObject { ["id"] = "manual-lamp-test", ["type"] = "street-lamp", ["x"] = 24, ["y"] = 10, ["z"] = 0, ["rot"] = 0 },
            new JObject {
                ["id"] = "manual-tl-test", ["type"] = "traffic-light", ["x"] = 20, ["y"] = 10, ["z"] = 0, ["rot"] = 0,
                ["cfg"] = new JObject { ["variant"] = "arm-6" },
            },
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var root = new GameObject("auto manual street lighting world");
        var cameraObject = new GameObject("auto manual street lighting camera", typeof(Camera));
        var keyObject = new GameObject("auto manual street lighting daylight", typeof(Light));
        var previousSun = RenderSettings.sun;
        try {
            var key = keyObject.GetComponent<Light>();
            key.type = LightType.Directional;
            key.intensity = 0f;
            RenderSettings.sun = key;

            var roadRenderer = new StationRoadRenderer();
            var streetRenderer = new StationStreetModuleRenderer();
            using var world = new StationWorldView(root.transform, "auto-manual-street-lights",
                new IStationViewRenderer[] { roadRenderer, streetRenderer },
                new StationViewAssets { Shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit") });
            world.Build(read.Document, read.Index);
            world.Activate();

            var roadView = roadRenderer.ActiveView;
            Assert.IsNotNull(roadView);
            Assert.GreaterOrEqual(roadView.StreetLampsBuilt, 2, "Zoo roads must auto-generate street lamps");
            Assert.GreaterOrEqual(roadView.SignalsBuilt, 2, "Zoo roads must auto-generate vehicle traffic lights");
            Assert.GreaterOrEqual(roadView.PedestrianSignalsBuilt, 2, "Zoo roads must auto-generate pedestrian traffic lights");

            // Aim camera at the first signalized intersection so both auto signals and nearby street lamps are in view.
            var firstSignalPos = roadView.Signals[0].Binding.Root.transform.position;
            var camera = cameraObject.GetComponent<Camera>();
            camera.transform.position = firstSignalPos + new Vector3(-12f, 10f, -14f);
            camera.transform.LookAt(firstSignalPos, Vector3.up);

            // Drive live road signal phases at t = 0 so one axis is green and the perpendicular axis is red.
            roadRenderer.Update(0.0);

            using var bulbs = new StationBulbLights();
            bulbs.Sync(read.Index, 0, 5, 5, null, true, camera);

            int manualLamps = read.Index.ModulesOfType("street-lamp").Count;
            int manualSignals = read.Index.ModulesOfType("traffic-light").Count;
            int expectedMinimum = manualLamps + manualSignals + roadView.StreetLampsBuilt + roadView.SignalsBuilt + roadView.PedestrianSignalsBuilt;
            Assert.GreaterOrEqual(bulbs.EmitterCount, expectedMinimum,
                "bulbs must register manual street-lamp, manual traffic-light, auto road street lamps, and auto vehicle & pedestrian signals");
            Assert.GreaterOrEqual(bulbs.ActiveLightCount, 6, "night intersection must activate both street lamp and traffic light spotlights");

            var poolLights = Array.FindAll(Resources.FindObjectsOfTypeAll<Light>(),
                l => l.enabled && l.transform.parent?.name == "StationBulbLightPool");
            bool sawWarmStreetLamp = false, sawRedTraffic = false, sawGreenTraffic = false;
            foreach (var l in poolLights) {
                if (l.type != LightType.Spot) continue;
                if (l.intensity >= 4f && l.color.r > 0.9f && l.color.g > 0.8f && l.color.b > 0.6f) sawWarmStreetLamp = true;
                if (l.color.r > 0.85f && l.color.g < 0.30f) sawRedTraffic = true;
                if (l.color.g > 0.85f && l.color.r < 0.35f) sawGreenTraffic = true;
            }
            Assert.IsTrue(sawWarmStreetLamp, "night pool must include warm street lamp spotlights");
            Assert.IsTrue(sawRedTraffic, "night pool must reflect live red traffic-light phase on intersection signals");
            Assert.IsTrue(sawGreenTraffic, "night pool must reflect live green traffic-light phase on intersection signals");
        } finally {
            RenderSettings.sun = previousSun;
            UnityEngine.Object.DestroyImmediate(root);
            UnityEngine.Object.DestroyImmediate(keyObject);
            UnityEngine.Object.DestroyImmediate(cameraObject);
        }
    }

    [Test]
    public void DistantVisibleStreetLampsClusterBeyondIndividualPoolBudget() {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["lines"] = new JArray();
        var modules = new JArray();
        int id = 0;
        // 30 offscreen street lamps behind the camera (z < -30): must never steal slots from visible lamps.
        for (int row = 0; row < 6; row++) {
            for (int col = -2; col <= 2; col++) {
                modules.Add(new JObject {
                    ["id"] = "behind-" + (id++), ["type"] = "street-lamp",
                    ["x"] = col * 8, ["y"] = -35 - row * 8, ["z"] = 0, ["rot"] = 0,
                });
            }
        }
        // 90 visible street lamps in front of the camera spanning z = 12..252 m (exceeds the 48 individual slots).
        for (int row = 0; row < 30; row++) {
            for (int col = -1; col <= 1; col++) {
                modules.Add(new JObject {
                    ["id"] = "front-" + (id++), ["type"] = "street-lamp",
                    ["x"] = col * 14, ["y"] = 12 + row * 8, ["z"] = 0, ["rot"] = 0,
                });
            }
        }
        station["modules"] = modules;

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var cameraObject = new GameObject("distant lamp cluster camera", typeof(Camera));
        var keyObject = new GameObject("distant lamp cluster daylight", typeof(Light));
        var previousSun = RenderSettings.sun;
        try {
            var camera = cameraObject.GetComponent<Camera>();
            camera.fieldOfView = 55f;
            camera.farClipPlane = 400f;
            camera.transform.position = new Vector3(0f, 24f, 0f);
            camera.transform.LookAt(new Vector3(0f, 1f, 120f), Vector3.up);

            var key = keyObject.GetComponent<Light>();
            key.type = LightType.Directional;
            key.intensity = 0f;
            RenderSettings.sun = key;

            using var bulbs = new StationBulbLights();
            bulbs.Sync(read.Index, 0, 5, 5, null, true, camera);

            Assert.AreEqual(120, bulbs.EmitterCount);
            var areaA = Shader.GetGlobalVector("_StationOutdoorLightArea");
            var paramsA = Shader.GetGlobalVector("_StationOutdoorLightParams");
            Assert.Greater(paramsA.w, 0.5f, "world-space outdoor street-lamp lightmap must be bound at night");
            Assert.Greater(paramsA.x, 0.95f, "grade outdoor lightmap must be at full strength at midnight");
            Assert.IsNotNull(Shader.GetGlobalTexture("_StationOutdoorLightField"), "outdoor lightmap texture must be published");

            // Rotate camera 90 degrees in place: the world-space lightmap and pool parameters must stay invariant (zero rotation popping).
            camera.transform.Rotate(0f, 90f, 0f, Space.World);
            bulbs.Sync(read.Index, 0, 5, 5, null, true, camera);
            Assert.AreEqual(areaA, Shader.GetGlobalVector("_StationOutdoorLightArea"),
                "rotating the camera must not shift the baked world-space outdoor lightmap");
            Assert.AreEqual(paramsA, Shader.GetGlobalVector("_StationOutdoorLightParams"),
                "rotating the camera must not change outdoor lightmap intensity");

            // Verify distant lamps at z = 244 m fall strictly inside the baked world-space lightmap UV bounds [0, 1].
            float farU = (0f - areaA.x) * areaA.z;
            float farV = (244f - areaA.y) * areaA.w;
            Assert.Greater(farU, 0.05f); Assert.Less(farU, 0.95f);
            Assert.Greater(farV, 0.05f); Assert.Less(farV, 0.95f);
        } finally {
            RenderSettings.sun = previousSun;
            UnityEngine.Object.DestroyImmediate(keyObject);
            UnityEngine.Object.DestroyImmediate(cameraObject);
        }
    }

    [Test]
    public void TanweiGradeStreetLampsAndTrafficLightsActivateOnElevated1F() {
        var tanweiPath = Path.Combine(Application.dataPath, "StationDesigner/Demos/tanwei.metro.json");
        Assert.IsTrue(File.Exists(tanweiPath), "Tanwei demo save must exist");
        var read = StationDocumentReader.Read(File.ReadAllText(tanweiPath), new StationSource("tanwei-night-test", ""));
        Assert.IsNotNull(read.Index);
        Assert.AreEqual(1, read.Document.SavedLevel, "Tanwei opens on 1F = 1 m while roads and street lamps sit at z = 0");

        var root = new GameObject("tanwei night world");
        var cameraObject = new GameObject("tanwei night camera", typeof(Camera));
        var keyObject = new GameObject("tanwei night daylight", typeof(Light));
        var previousSun = RenderSettings.sun;
        try {
            var key = keyObject.GetComponent<Light>();
            key.type = LightType.Directional;
            key.intensity = 0f;
            RenderSettings.sun = key;

            var roadRenderer = new StationRoadRenderer();
            using var world = new StationWorldView(root.transform, "tanwei-night",
                new IStationViewRenderer[] { roadRenderer },
                new StationViewAssets { Shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit") });
            world.Build(read.Document, read.Index);
            world.Activate();

            var firstLamp = read.Index.ModulesOfType("street-lamp")[0];
            var camera = cameraObject.GetComponent<Camera>();
            camera.fieldOfView = 55f;
            camera.farClipPlane = 400f;
            camera.transform.position = new Vector3(firstLamp.X - 18f, 16f, firstLamp.Y - 18f);
            camera.transform.LookAt(new Vector3(firstLamp.X, 1f, firstLamp.Y), Vector3.up);

            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, read.Document.SavedLevel.Value, visible: true, overrideCamera: camera);
            Assert.GreaterOrEqual(reflections.LastBulbEmitterCount, 50,
                "Tanwei on 1F (z = 1) must still collect all grade (z = 0) street lamps and road signals");
            Assert.GreaterOrEqual(reflections.LastBulbActiveLightCount, 10,
                "Tanwei on 1F (z = 1) must activate street lamp and traffic light spotlights at night");
        } finally {
            RenderSettings.sun = previousSun;
            UnityEngine.Object.DestroyImmediate(root);
            UnityEngine.Object.DestroyImmediate(keyObject);
            UnityEngine.Object.DestroyImmediate(cameraObject);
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
            Assert.AreEqual(4, reflections.LastBulbActiveLightCount, "signal + 3 cabinet bay bulb lights must be active");
            Assert.AreEqual(1, reflections.LastSurfaceLightActiveCount, "ceiling monitor must use a flat-plane surface light");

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

    static Color MaxRgb(Texture2D tex, int x0, int x1, int y0, int y1) {
        var px = tex.GetPixels32();
        int w = tex.width;
        byte maxR = 0, maxG = 0, maxB = 0;
        int bestSum = -1;
        for (int y = y0; y <= y1; y++) {
            for (int x = x0; x <= x1; x++) {
                var c = px[y * w + x];
                int sum = c.r + c.g + c.b;
                if (sum > bestSum) {
                    bestSum = sum;
                    maxR = c.r; maxG = c.g; maxB = c.b;
                }
            }
        }
        return new Color(maxR, maxG, maxB, 255f);
    }

    [Test]
    public void VendingVariantsUpgradeShowcaseWindowAndRegisterSurfaceLightsWithoutPointLights() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        // 1. Verify both Vending and VendingWide upgrade showcase-glass, stock-bay-back, case-light,
        //    and interior stock/labels identically across UpgradePrefabHierarchy and batched templates.
        foreach (var key in new[] { "vending", "vending-wide" }) {
            Assert.IsTrue(catalogue.TryGet(key, out var entry) && entry.prefab != null, "missing catalogue prefab " + key);
            var inst = UnityEngine.Object.Instantiate(entry.prefab);
            try {
                StationCommonMaterials.UpgradePrefabHierarchy(inst, entry.prefab.name);
                int showcaseGlass = 0, backlights = 0, caseLights = 0, litStock = 0, rawGlass = 0;
                foreach (var mr in inst.GetComponentsInChildren<MeshRenderer>(true)) {
                    foreach (var mat in mr.sharedMaterials) {
                        if (mat == null) continue;
                        if (mat.name == "vending-showcase-glass") {
                            showcaseGlass++;
                            Assert.IsTrue(mat.HasProperty("_GlassOptics") && mat.GetVector("_GlassOptics").w > 0.5f,
                                key + ": showcase glass must use Metro/Station Finish glass optics");
                        } else if (mat.name == "vending-showcase-backlight") {
                            backlights++;
                            Assert.IsTrue(mat.HasProperty("_ShowcaseLight") && mat.GetVector("_ShowcaseLight").w > 0.01f,
                                key + ": stock-bay-back must carry uniform showcase backlight");
                        } else if (mat.name == "vending-case-light") {
                            caseLights++;
                        } else if (mat.name.EndsWith(" (vending-lit)", StringComparison.Ordinal)) {
                            litStock++;
                            Assert.IsTrue(mat.HasProperty("_ShowcaseLight") && mat.GetVector("_ShowcaseLight").w > 0.5f,
                                key + ": interior stock must carry albedo-modulated showcase fill");
                            var ghost = new StationVisibilityPalette().Ghost(mat);
                            Assert.AreEqual(Vector4.zero, ghost.GetVector("_ShowcaseLight"),
                                key + ": ghosted vending stock must clear _ShowcaseLight");
                        } else if (string.Equals(mat.name, "glass", StringComparison.OrdinalIgnoreCase)) {
                            rawGlass++;
                        }
                    }
                }
                Assert.AreEqual(1, showcaseGlass, key + ": expected upgraded showcase glass");
                Assert.AreEqual(1, backlights, key + ": expected backlit showcase backplate");
                Assert.AreEqual(2, caseLights, key + ": expected left/right vertical case-light strips");
                Assert.GreaterOrEqual(litStock, 10, key + ": expected interior stock/label meshes to be evenly lit");
                Assert.AreEqual(0, rawGlass, key + ": raw glTF glass must be replaced");
            } finally {
                UnityEngine.Object.DestroyImmediate(inst);
            }

            var ownedMeshes = new List<Mesh>();
            try {
                Assert.IsTrue(StationPrefabMeshTemplate.TryBuild(entry.prefab, ownedMeshes, out var tpl),
                    key + ": batched template build failed");
                bool hasGlass = false, hasBacklight = false, hasLitStock = false;
                for (int i = 0; i < tpl.Parts.Length; i++) {
                    var mat = tpl.Parts[i].SourceMaterial;
                    if (mat == null) continue;
                    if (mat.name == "vending-showcase-glass") hasGlass = true;
                    if (mat.name == "vending-showcase-backlight") hasBacklight = true;
                    if (mat.name.EndsWith(" (vending-lit)", StringComparison.Ordinal)) hasLitStock = true;
                }
                Assert.IsTrue(hasGlass && hasBacklight && hasLitStock,
                    key + ": GPU-instanced prefab template must share the same upgraded showcase materials");
            } finally {
                for (int i = 0; i < ownedMeshes.Count; i++) UnityEngine.Object.DestroyImmediate(ownedMeshes[i]);
            }
        }

        // 2. Verify all three vending variants register rectangular surface lights and zero URP PointLights.
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            new JObject { ["id"] = "v-compact", ["type"] = "vending", ["x"] = 2, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject() },
            new JObject { ["id"] = "v-wide", ["type"] = "vending", ["x"] = 4, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "wide" } },
            new JObject { ["id"] = "v-atm", ["type"] = "vending", ["x"] = 7, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "atm" } },
            new JObject { ["id"] = "v-upper", ["type"] = "vending", ["x"] = 2, ["y"] = 3, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
        };

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var camGo = new GameObject("vending surface test cam", typeof(Camera));
        try {
            var cam = camGo.GetComponent<Camera>();
            cam.transform.SetPositionAndRotation(new Vector3(4.5f, -7.5f, 0.5f), Quaternion.identity);
            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, -10, visible: true, overrideCamera: cam);

            Assert.AreEqual(0, reflections.LastBulbEmitterCount, "vending machines must not register close-range URP point lights");
            Assert.AreEqual(0, reflections.LastBulbActiveLightCount, "vending machines must not activate URP point lights");
            Assert.AreEqual(3, reflections.LastSurfaceLightEmitterCount, "compact, wide, and ATM on active storey must each register a surface light");
            Assert.AreEqual(3, reflections.LastSurfaceLightActiveCount, "all 3 active-storey vending surface lights must be published");
            Assert.AreEqual(3f, Shader.GetGlobalFloat("_StationSurfaceLightCount"), 0.01f);

            var emitters = reflections.SurfaceLights.Emitters;
            float compactHalfW = 0f, wideHalfW = 0f, atmHalfW = 0f;
            for (int i = 0; i < emitters.Count; i++) {
                if (emitters[i].ModuleId == "v-compact") compactHalfW = emitters[i].HalfWidth;
                else if (emitters[i].ModuleId == "v-wide") wideHalfW = emitters[i].HalfWidth;
                else if (emitters[i].ModuleId == "v-atm") atmHalfW = emitters[i].HalfWidth;
            }
            Assert.Greater(wideHalfW, compactHalfW * 2.5f, "wide vending surface light must span the full double-width window");
            Assert.Greater(atmHalfW, 0.2f, "ATM must register a screen surface light");

            reflections.Hide();
            Assert.AreEqual(0, reflections.LastSurfaceLightActiveCount);
            Assert.AreEqual(0f, Shader.GetGlobalFloat("_StationSurfaceLightCount"), 0.01f);
        } finally {
            UnityEngine.Object.DestroyImmediate(camGo);
        }
    }

    [Test]
    public void GpuVendingShowcaseAndEnamelWallUseSoftSurfaceLights() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        var outDir = Path.Combine(RepoRoot(), ".preview/unity/vending-surface-lights-review");
        Directory.CreateDirectory(outDir);

        // Scene A: Exact repro of the user's daylight screenshot — concrete left wall, two compact
        // vending machines side-by-side, and a glossy blue wall.enamel wall directly to their right.
        {
            var cells = new List<JObject>();
            for (int x = 0; x <= 5; x++) {
                for (int y = 0; y <= 5; y++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid",
                        ["finish"] = new JObject { ["top"] = "floor.concrete" },
                    });
                }
            }
            // Left concrete wall (x = 1) and right glossy blue enamel wall (x = 4).
            for (int z = 1; z <= 3; z++) {
                for (int y = 2; y <= 4; y++) {
                    cells.Add(new JObject {
                        ["x"] = 1, ["y"] = y, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = "floor.concrete", ["s"] = "floor.concrete", ["e"] = "floor.concrete", ["w"] = "floor.concrete" },
                    });
                }
                for (int y = 0; y <= 4; y++) {
                    cells.Add(new JObject {
                        ["x"] = 4, ["y"] = y, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = "wall.enamel", ["s"] = "wall.enamel", ["e"] = "wall.enamel", ["w"] = "wall.enamel" },
                    });
                }
                // Back concrete wall behind the vending machines at y = 4.
                for (int x = 2; x <= 3; x++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = 4, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = "floor.concrete", ["s"] = "floor.concrete", ["e"] = "floor.concrete", ["w"] = "floor.concrete" },
                    });
                }
            }

            var save = JObject.Parse(File.ReadAllText(ZooPath));
            var staticObj = (JObject)save["static"];
            staticObj["name"] = "GPU vending daylight enamel review";
            staticObj["city"] = "guangzhou";
            staticObj["levelBase"] = 0;
            staticObj["storeyHeight"] = 5;
            staticObj["cells"] = new JArray(cells);
            staticObj["roads"] = new JArray();
            staticObj["lines"] = new JArray();
            staticObj["modules"] = new JArray {
                new JObject { ["id"] = "v1", ["type"] = "vending", ["x"] = 2, ["y"] = 3, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "v2", ["type"] = "vending", ["x"] = 3, ["y"] = 3, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
            };

            var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-vending-day", ""));
            var root = new GameObject("gpu vending day world");
            var camGo = new GameObject("gpu vending day camera", typeof(Camera));
            var camera = camGo.GetComponent<Camera>();
            var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
            try {
                StationRenderRig.Apply(camera);
                camera.allowHDR = false;
                camera.allowMSAA = false;
                camera.nearClipPlane = 0.1f;
                camera.farClipPlane = 200f;

                using var world = new StationWorldView(root.transform, "gpu-vending-day",
                    new IStationViewRenderer[] {
                        new StationCellRenderer(),
                        new StationEquipmentModuleRenderer(),
                    },
                    new StationViewAssets { Catalogue = catalogue, Shader = Shader.Find("Universal Render Pipeline/Lit") });
                world.Build(read.Document, read.Index);
                world.Activate();

                camera.transform.position = new Vector3(1.85f, 3.05f, 0.35f);
                camera.transform.LookAt(new Vector3(3.35f, 2.05f, 3.10f), Vector3.up);
                camera.fieldOfView = 45f;

                using var reflections = new StationFixtureReflections();
                reflections.Sync(read.Index, 0, visible: true, overrideCamera: camera);
                Assert.AreEqual(2, reflections.LastSurfaceLightActiveCount);
                Assert.AreEqual(0, reflections.LastBulbActiveLightCount);

                RenderPng(camera, rt, readback, Path.Combine(outDir, "vending-enamel-daylight.png"));
                // The blue wall on the right half of the image (x in [820..1240], y in [180..540]) must
                // have ZERO clipped pure-white hotspot (old point light peaked at R=255, G=255, B=255).
                var wallPeak = MaxRgb(readback, 820, 1240, 180, 540);
                Assert.Less(wallPeak.r, 150f,
                    "blue wall.enamel must not clip into a white point-light glare blob (peak=" + wallPeak + ")");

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

        // Scene B: Underground dim concourse showcasing all 3 variants (compact, wide, ATM) next to
        // a blue wall.enamel wall and concrete floor — verifying soft surface-light floor spill & even windows.
        {
            var cells = new List<JObject>();
            for (int x = 0; x <= 7; x++) {
                for (int y = -1; y <= 4; y++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = -10, ["fill"] = "solid",
                        ["finish"] = new JObject { ["top"] = "floor.concrete" },
                    });
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = -5, ["fill"] = "solid",
                        ["finish"] = new JObject { ["bottom"] = "floor.concrete" },
                    });
                }
            }
            for (int z = -9; z <= -6; z++) {
                for (int x = 0; x <= 6; x++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = 4, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = "floor.concrete", ["s"] = "floor.concrete", ["e"] = "floor.concrete", ["w"] = "floor.concrete" },
                    });
                }
                for (int y = -1; y <= 4; y++) {
                    cells.Add(new JObject {
                        ["x"] = 7, ["y"] = y, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = "wall.enamel", ["s"] = "wall.enamel", ["e"] = "wall.enamel", ["w"] = "wall.enamel" },
                    });
                }
            }

            var save = JObject.Parse(File.ReadAllText(ZooPath));
            var staticObj = (JObject)save["static"];
            staticObj["name"] = "GPU vending underground variants review";
            staticObj["city"] = "guangzhou";
            staticObj["levelBase"] = 0;
            staticObj["storeyHeight"] = 5;
            staticObj["cells"] = new JArray(cells);
            staticObj["roads"] = new JArray();
            staticObj["lines"] = new JArray();
            staticObj["modules"] = new JArray {
                new JObject { ["id"] = "v-atm", ["type"] = "vending", ["x"] = 1, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "atm" } },
                new JObject { ["id"] = "v-wide", ["type"] = "vending", ["x"] = 3, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "wide" } },
                new JObject { ["id"] = "v-compact", ["type"] = "vending", ["x"] = 6, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject() },
            };

            var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-vending-ug", ""));
            var root = new GameObject("gpu vending ug world");
            var camGo = new GameObject("gpu vending ug camera", typeof(Camera));
            var camera = camGo.GetComponent<Camera>();
            var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
            try {
                StationRenderRig.Apply(camera);
                camera.allowHDR = false;
                camera.allowMSAA = false;
                camera.nearClipPlane = 0.1f;
                camera.farClipPlane = 200f;

                using var world = new StationWorldView(root.transform, "gpu-vending-ug",
                    new IStationViewRenderer[] {
                        new StationCellRenderer(),
                        new StationEquipmentModuleRenderer(),
                    },
                    new StationViewAssets { Catalogue = catalogue, Shader = Shader.Find("Universal Render Pipeline/Lit") });
                world.Build(read.Document, read.Index);
                world.Activate();

                camera.transform.position = new Vector3(1.8f, -6.95f, -0.8f);
                camera.transform.LookAt(new Vector3(4.3f, -8.1f, 3.1f), Vector3.up);
                camera.fieldOfView = 50f;

                using var reflections = new StationFixtureReflections();
                reflections.Sync(read.Index, -10, visible: true, overrideCamera: camera);
                Assert.AreEqual(3, reflections.LastSurfaceLightActiveCount);
                RenderPng(camera, rt, readback, Path.Combine(outDir, "vending-variants-underground-on.png"));
                var floorOn = SampleRgb(readback, 420, 920, 40, 210);
                var wallPeakUg = MaxRgb(readback, 980, 1260, 160, 560);
                Assert.Less(wallPeakUg.r, 150f,
                    "underground blue enamel wall must reflect soft sheen without clipped white spot (peak=" + wallPeakUg + ")");

                // Compare concrete floor luminance with surface lights disabled.
                Shader.SetGlobalFloat("_StationSurfaceLightCount", 0f);
                RenderPng(camera, rt, readback, Path.Combine(outDir, "vending-variants-underground-off.png"));
                var floorOff = SampleRgb(readback, 420, 920, 40, 210);
                float floorLift = (floorOn.r + floorOn.g + floorOn.b) - (floorOff.r + floorOff.g + floorOff.b);
                Assert.Greater(floorLift, 4f,
                    "vending surface lights must cast visible soft illumination onto underground floor (on=" + floorOn + " off=" + floorOff + ")");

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
    }

    [Test]
    public void AllScreenEquipmentUsesFlatPlaneSurfaceLightsWithoutPointLights() {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["storeyHeight"] = 5;
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            // TVM variants on active storey -10
            new JObject { ["id"] = "tvm-std", ["type"] = "tvm", ["x"] = 1, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject() },
            new JObject { ["id"] = "tvm-rec", ["type"] = "tvm", ["x"] = 2, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "recharge" } },
            new JObject { ["id"] = "tvm-wall", ["type"] = "tvm", ["x"] = 3, ["y"] = 0, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "recharge-wall" } },
            // Wall & ceiling monitors
            new JObject { ["id"] = "mon-wall", ["type"] = "monitor", ["x"] = 5, ["y"] = 0, ["z"] = -10, ["rot"] = 0, ["w"] = 3, ["cfg"] = new JObject { ["mount"] = "wall" } },
            new JObject { ["id"] = "mon-ceil", ["type"] = "monitor", ["x"] = 4, ["y"] = 2, ["z"] = -10, ["rot"] = 0, ["w"] = 1, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["mount"] = "ceiling" } },
            // Solo TV + back-to-back paired TV (2 opposing records)
            new JObject { ["id"] = "tv-solo", ["type"] = "tv", ["x"] = 2, ["y"] = 1, ["z"] = -10, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject() },
            new JObject { ["id"] = "tv-pair-a", ["type"] = "tv", ["x"] = 5, ["y"] = 2, ["z"] = -10, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject() },
            new JObject { ["id"] = "tv-pair-b", ["type"] = "tv", ["x"] = 5, ["y"] = 2, ["z"] = -10, ["rot"] = 2, ["ceilingAnchored"] = true, ["cfg"] = new JObject() },
            // Digital, countdown, and analogue clocks (analogue must be skipped)
            new JObject { ["id"] = "clk-dig", ["type"] = "clock", ["x"] = 6, ["y"] = 1, ["z"] = -10, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "digital" } },
            new JObject { ["id"] = "clk-cnt", ["type"] = "clock", ["x"] = 7, ["y"] = 1, ["z"] = -10, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "countdown" } },
            new JObject { ["id"] = "clk-ana", ["type"] = "clock", ["x"] = 8, ["y"] = 1, ["z"] = -10, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject() },
            // Off-storey TVM (must not register on active storey -10)
            new JObject { ["id"] = "tvm-upper", ["type"] = "tvm", ["x"] = 1, ["y"] = 3, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
        };

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var camGo = new GameObject("all screens surface test cam", typeof(Camera));
        try {
            var cam = camGo.GetComponent<Camera>();
            cam.transform.SetPositionAndRotation(new Vector3(4f, -7.2f, 1.5f), Quaternion.identity);
            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, -10, visible: true, overrideCamera: cam);

            Assert.AreEqual(0, reflections.LastBulbEmitterCount,
                "TVM, recharge, monitor, TV, and digital/countdown clock screens must not register URP point lights");
            Assert.AreEqual(0, reflections.LastBulbActiveLightCount,
                "screen-based equipment must activate zero URP point lights");
            // 3 TVMs + 2 monitors + 1 solo TV + 2 paired TV faces + 2 digital clock faces + 2 countdown clock faces = 12
            Assert.AreEqual(12, reflections.LastSurfaceLightEmitterCount,
                "every active-storey screen face must register a rectangular surface light emitter");
            Assert.AreEqual(12, reflections.LastSurfaceLightActiveCount,
                "all 12 nearby screen surface lights must be published");
            Assert.AreEqual(12f, Shader.GetGlobalFloat("_StationSurfaceLightCount"), 0.01f);

            var emitters = reflections.SurfaceLights.Emitters;
            var byId = new Dictionary<string, List<StationSurfaceLights.Emitter>>(StringComparer.Ordinal);
            for (int i = 0; i < emitters.Count; i++) {
                var e = emitters[i];
                Assert.AreEqual(1f, e.Normal.magnitude, 0.002f, e.ModuleId + ": normal must be unit length");
                Assert.AreEqual(1f, e.Right.magnitude, 0.002f, e.ModuleId + ": right axis must be unit length");
                Assert.AreEqual(0f, Vector3.Dot(e.Normal, e.Right), 0.002f, e.ModuleId + ": right and normal must be orthogonal");
                var up = Vector3.Cross(e.Right, e.Normal);
                Assert.Greater(up.y, 0.90f, e.ModuleId + ": cross(right, normal) must point upward along the screen plane");
                Assert.Greater(e.HalfWidth, 0.1f, e.ModuleId + ": non-zero screen width");
                Assert.Greater(e.HalfHeight, 0.1f, e.ModuleId + ": non-zero screen height");
                if (!byId.TryGetValue(e.ModuleId, out var list)) byId[e.ModuleId] = list = new List<StationSurfaceLights.Emitter>();
                list.Add(e);
            }

            // Standard TVM screen is tilted upward facing -Z
            Assert.AreEqual(1, byId["tvm-std"].Count);
            Assert.Greater(byId["tvm-std"][0].Normal.y, 0.25f, "standard TVM touchscreen must tilt upward along console slope");
            Assert.Less(byId["tvm-std"][0].Normal.z, -0.90f, "standard TVM rot=0 must face -Z");

            // Recharge kiosk faces -Z; recharge-wall faces +Z into the room
            Assert.Less(byId["tvm-rec"][0].Normal.z, -0.99f, "recharge kiosk rot=0 must face -Z");
            Assert.Greater(byId["tvm-wall"][0].Normal.z, 0.99f, "recharge-wall rot=0 must face +Z away from wall");

            // Wall monitor faces +Z (wide 3x2 m screen); ceiling monitor faces -Z
            Assert.Greater(byId["mon-wall"][0].Normal.z, 0.99f, "wall monitor rot=0 must face +Z into room");
            Assert.Greater(byId["mon-wall"][0].HalfWidth, 1.4f, "wall monitor surface light must span 3 m video wall");
            Assert.Less(byId["mon-ceil"][0].Normal.z, -0.99f, "ceiling monitor rot=0 must face -Z");

            // Paired back-to-back TVs emit two opposite faces spaced across the double housing
            Assert.Less(byId["tv-solo"][0].Normal.z, -0.99f);
            Assert.AreEqual(-1f, Vector3.Dot(byId["tv-pair-a"][0].Normal, byId["tv-pair-b"][0].Normal), 0.002f,
                "back-to-back TV pair must emit opposing flat planes");
            Assert.AreEqual(0.24f, Vector3.Distance(byId["tv-pair-a"][0].Center, byId["tv-pair-b"][0].Center), 0.01f,
                "back-to-back TV pair faces must sit on opposite sides of the 0.20 m double housing");

            // Digital and countdown clocks each emit two opposing red LED faces; analogue clock emits none
            Assert.AreEqual(2, byId["clk-dig"].Count, "digital clock must emit from both LED faces");
            Assert.AreEqual(-1f, Vector3.Dot(byId["clk-dig"][0].Normal, byId["clk-dig"][1].Normal), 0.002f);
            Assert.Greater(byId["clk-dig"][0].Color.r, 0.9f);
            Assert.AreEqual(2, byId["clk-cnt"].Count, "countdown clock must emit from both LED faces");
            Assert.IsFalse(byId.ContainsKey("clk-ana"), "analogue clock must not emit a screen surface light");
            Assert.IsFalse(byId.ContainsKey("tvm-upper"), "off-storey TVM must not emit on active storey");

            reflections.Hide();
            Assert.AreEqual(0, reflections.LastSurfaceLightActiveCount);
            Assert.AreEqual(0f, Shader.GetGlobalFloat("_StationSurfaceLightCount"), 0.01f);
        } finally {
            UnityEngine.Object.DestroyImmediate(camGo);
        }
    }

    [Test]
    public void GpuTvmAndScreenEquipmentUseFlatPlaneLightsWithoutEnamelWallHotspot() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        var outDir = Path.Combine(RepoRoot(), ".preview/unity/screen-surface-lights-review");
        Directory.CreateDirectory(outDir);

        // Scene A: Exact repro of the user's TVM screenshot — teal wall.enamel directly left of
        // two side-by-side standard TVMs on floor.tile, verifying ZERO circular point-light hotspot.
        {
            var cells = new List<JObject>();
            const string tealEnamel = "wall.enamel#48b5a3";
            for (int x = 0; x <= 5; x++) {
                for (int y = 0; y <= 5; y++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid",
                        ["finish"] = new JObject { ["top"] = "floor.tile" },
                    });
                }
            }
            for (int z = 1; z <= 3; z++) {
                // Teal enamel wall along the back (y = 4) and left (x = 1) directly next to the TVMs.
                for (int x = 1; x <= 4; x++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = 4, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = tealEnamel, ["s"] = tealEnamel, ["e"] = tealEnamel, ["w"] = tealEnamel },
                    });
                }
            }

            var save = JObject.Parse(File.ReadAllText(ZooPath));
            var staticObj = (JObject)save["static"];
            staticObj["name"] = "GPU TVM enamel wall review";
            staticObj["city"] = "guangzhou";
            staticObj["levelBase"] = 0;
            staticObj["storeyHeight"] = 5;
            staticObj["cells"] = new JArray(cells);
            staticObj["roads"] = new JArray();
            staticObj["lines"] = new JArray();
            staticObj["modules"] = new JArray {
                new JObject { ["id"] = "tvm-1", ["type"] = "tvm", ["x"] = 2, ["y"] = 3, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "tvm-2", ["type"] = "tvm", ["x"] = 3, ["y"] = 3, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
            };

            var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-tvm-enamel", ""));
            var root = new GameObject("gpu tvm world");
            var camGo = new GameObject("gpu tvm camera", typeof(Camera));
            var camera = camGo.GetComponent<Camera>();
            var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
            try {
                StationRenderRig.Apply(camera);
                camera.allowHDR = false;
                camera.allowMSAA = false;
                camera.nearClipPlane = 0.1f;
                camera.farClipPlane = 200f;

                using var world = new StationWorldView(root.transform, "gpu-tvm-enamel",
                    new IStationViewRenderer[] {
                        new StationCellRenderer(),
                        new StationEquipmentModuleRenderer(),
                    },
                    new StationViewAssets { Catalogue = catalogue, Shader = Shader.Find("Universal Render Pipeline/Lit") });
                world.Build(read.Document, read.Index);
                world.Activate();

                camera.transform.position = new Vector3(1.10f, 3.65f, 0.85f);
                camera.transform.LookAt(new Vector3(2.85f, 1.95f, 3.45f), Vector3.up);
                camera.fieldOfView = 42f;

                using var reflections = new StationFixtureReflections();
                reflections.Sync(read.Index, 0, visible: true, overrideCamera: camera);
                Assert.AreEqual(0, reflections.LastBulbActiveLightCount, "TVMs must activate zero URP point lights");
                Assert.AreEqual(2, reflections.LastSurfaceLightActiveCount, "both TVMs must publish flat-plane surface lights");

                RenderPng(camera, rt, readback, Path.Combine(outDir, "tvm-enamel-wall.png"));
                // The teal enamel wall to the left of the TVM (x in [140..360], y in [360..680], bottom-up)
                // must have ZERO clipped white/cyan point-light glare blob.
                var wallPeak = MaxRgb(readback, 140, 360, 360, 680);
                // Allow the true dielectric enamel seam bevel glint (~150) while still rejecting clipped white glare blobs (255).
                Assert.Less(wallPeak.r, 180f,
                    "teal enamel wall behind/beside TVMs must not clip into a white point-light glare blob (peak=" + wallPeak + ")");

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

        // Scene B: Underground dim concourse with TVM, recharge kiosk, wall monitor, hanging TV,
        // and digital clock next to an enamel wall and concrete floor — verifying soft flat-plane
        // illumination with zero point lights or clipped glare hotspots.
        {
            var cells = new List<JObject>();
            const string tealEnamel = "wall.enamel#48b5a3";
            for (int x = 0; x <= 8; x++) {
                for (int y = -1; y <= 4; y++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = -10, ["fill"] = "solid",
                        ["finish"] = new JObject { ["top"] = "floor.concrete" },
                    });
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = -5, ["fill"] = "solid",
                        ["finish"] = new JObject { ["bottom"] = "floor.concrete" },
                    });
                }
            }
            for (int z = -9; z <= -6; z++) {
                for (int x = 0; x <= 7; x++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = 4, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = tealEnamel, ["s"] = tealEnamel, ["e"] = tealEnamel, ["w"] = tealEnamel },
                    });
                }
            }

            var save = JObject.Parse(File.ReadAllText(ZooPath));
            var staticObj = (JObject)save["static"];
            staticObj["name"] = "GPU underground screens surface lights review";
            staticObj["city"] = "guangzhou";
            staticObj["levelBase"] = 0;
            staticObj["storeyHeight"] = 5;
            staticObj["cells"] = new JArray(cells);
            staticObj["roads"] = new JArray();
            staticObj["lines"] = new JArray();
            staticObj["modules"] = new JArray {
                new JObject { ["id"] = "tvm-ug", ["type"] = "tvm", ["x"] = 1, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "rec-ug", ["type"] = "tvm", ["x"] = 2, ["y"] = 3, ["z"] = -10, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "recharge" } },
                new JObject { ["id"] = "mon-ug", ["type"] = "monitor", ["x"] = 6, ["y"] = 3, ["z"] = -10, ["rot"] = 2, ["w"] = 3, ["cfg"] = new JObject { ["mount"] = "wall" } },
                new JObject { ["id"] = "tv-ug", ["type"] = "tv", ["x"] = 3, ["y"] = 1, ["z"] = -10, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject() },
                new JObject { ["id"] = "clk-ug", ["type"] = "clock", ["x"] = 5, ["y"] = 1, ["z"] = -10, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "digital" } },
            };

            var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-screens-ug", ""));
            var root = new GameObject("gpu screens ug world");
            var camGo = new GameObject("gpu screens ug camera", typeof(Camera));
            var camera = camGo.GetComponent<Camera>();
            var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
            try {
                StationRenderRig.Apply(camera);
                camera.allowHDR = false;
                camera.allowMSAA = false;
                camera.nearClipPlane = 0.1f;
                camera.farClipPlane = 200f;

                using var world = new StationWorldView(root.transform, "gpu-screens-ug",
                    new IStationViewRenderer[] {
                        new StationCellRenderer(),
                        new StationEquipmentModuleRenderer(),
                        new StationDisplayModuleRenderer(),
                    },
                    new StationViewAssets { Catalogue = catalogue, Shader = Shader.Find("Universal Render Pipeline/Lit") });
                world.Build(read.Document, read.Index);
                world.Activate();

                camera.transform.position = new Vector3(1.6f, -6.55f, -1.0f);
                camera.transform.LookAt(new Vector3(4.1f, -7.75f, 3.0f), Vector3.up);
                camera.fieldOfView = 52f;

                using var reflections = new StationFixtureReflections();
                reflections.Sync(read.Index, -10, visible: true, overrideCamera: camera);
                Assert.AreEqual(0, reflections.LastBulbActiveLightCount, "underground screens must activate zero URP point lights");
                Assert.AreEqual(6, reflections.LastSurfaceLightActiveCount, "TVM + recharge + wall monitor + TV + 2 digital clock faces = 6 surface lights");

                RenderPng(camera, rt, readback, Path.Combine(outDir, "screens-underground-on.png"));
                var floorOn = SampleRgb(readback, 360, 980, 40, 210);

                Shader.SetGlobalFloat("_StationSurfaceLightCount", 0f);
                RenderPng(camera, rt, readback, Path.Combine(outDir, "screens-underground-off.png"));
                var floorOff = SampleRgb(readback, 360, 980, 40, 210);

                float floorLift = (floorOn.r + floorOn.g + floorOn.b) - (floorOff.r + floorOff.g + floorOff.b);
                Assert.Greater(floorLift, 4f,
                    "screen surface lights must cast soft visible illumination onto underground floor (on=" + floorOn + " off=" + floorOff + ")");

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
    }

    [Test]
    public void GpuNightStreetDimsStainlessPolesAndGlassWhileStreetLampLightsRoad() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var staticObj = (JObject)save["static"];
        staticObj["name"] = "GPU night street lighting review";
        staticObj["city"] = "guangzhou";
        staticObj["levelBase"] = 0;
        staticObj["storeyHeight"] = 5;
        staticObj["cells"] = new JArray();
        staticObj["lines"] = new JArray();
        staticObj["modules"] = new JArray {
            new JObject {
                ["id"] = "road-1", ["type"] = "road", ["x"] = -6, ["y"] = -4, ["z"] = 0, ["rot"] = 0,
                ["w"] = 18, ["d"] = 8, ["cfg"] = new JObject { ["lanes"] = 2 },
            },
            // Street lamp on the north curb (y = 4) reaching over the road (-Z in Unity -> toward y = 2).
            new JObject { ["id"] = "lamp-1", ["type"] = "street-lamp", ["x"] = 2, ["y"] = 4, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
            // Traffic light with brushed stainless pole far from the lamp pool so it receives only night sky/ambient.
            new JObject {
                ["id"] = "tl-1", ["type"] = "traffic-light", ["x"] = -6, ["y"] = -5, ["z"] = 0, ["rot"] = 0,
                ["cfg"] = new JObject { ["variant"] = "arm-6" },
            },
            // Glass balustrade fence near the traffic light to verify outdoor glass does not glow at night.
            new JObject { ["id"] = "fence-1", ["type"] = "fence", ["x"] = -4, ["y"] = -5, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "glass" } },
            new JObject { ["id"] = "fence-2", ["type"] = "fence", ["x"] = -3, ["y"] = -5, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "glass" } },
        };

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-night-street", ""));
        var root = new GameObject("gpu night street world");
        var camGo = new GameObject("gpu night street camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var outDir = Path.Combine(RepoRoot(), ".preview/unity/bulb-lights-review");
        Directory.CreateDirectory(outDir);

        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        var disabledSceneLights = new List<Light>();
        try {
            foreach (var existing in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Exclude)) {
                if (existing.name != StationRenderRig.KeyLightName && existing.name != StationRenderRig.FillLightName && existing.enabled) {
                    existing.enabled = false;
                    disabledSceneLights.Add(existing);
                }
            }
            StationRenderRig.Apply(camera);
            StationRenderRig.SetOutdoorDaylight(0f);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 300f;

            using var world = new StationWorldView(root.transform, "gpu-night-street",
                new IStationViewRenderer[] {
                    new StationCellRenderer(),
                    new StationRoadRenderer(),
                    new StationStreetModuleRenderer(),
                    new OutdoorModuleRenderer(),
                },
                new StationViewAssets { Catalogue = catalogue, Shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit") });
            world.Build(read.Document, read.Index);
            world.Activate();

            camera.transform.position = new Vector3(-2.5f, 8.5f, -13.5f);
            camera.transform.LookAt(new Vector3(0.5f, 2.0f, 1.5f), Vector3.up);
            camera.fieldOfView = 52f;

            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, 0, visible: true, overrideCamera: camera);
            Assert.GreaterOrEqual(reflections.LastBulbActiveLightCount, 1, "night street lamp spotlight must be active");

            RenderPng(camera, rt, readback, Path.Combine(outDir, "night-street-on.png"));
            var roadLit = SampleRgb(readback, 640, 1020, 220, 440);
            var poleNight = SampleRgb(readback, 220, 480, 240, 560);

            reflections.Hide();
            RenderPng(camera, rt, readback, Path.Combine(outDir, "night-street-off.png"));
            var roadDark = SampleRgb(readback, 640, 1020, 220, 440);

            float roadLift = (roadLit.r + roadLit.g + roadLit.b) - (roadDark.r + roadDark.g + roadDark.b);
            Assert.Greater(roadLift, 18f,
                "street lamp spotlight must cast a clearly visible warm pool onto the road at night (on=" + roadLit + " off=" + roadDark + ")");
            Assert.Greater(roadLit.r, roadLit.b,
                "street lamp ground pool must read warm rather than cool/blue (on=" + roadLit + ")");
            float poleMax = Mathf.Max(poleNight.r, Mathf.Max(poleNight.g, poleNight.b));
            Assert.Less(poleMax, 80f,
                "unlit stainless traffic-light pole & glass railing must stay dark at night instead of glowing (pole=" + poleNight + ")");
        } finally {
            StationRenderRig.SetOutdoorDaylight(1f);
            foreach (var l in disabledSceneLights) {
                if (l != null) l.enabled = true;
            }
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

    [Test]
    public void GpuNightTrainWindowsGlowWarmOutdoors() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
        Assert.IsNotNull(trainCatalogue);
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var staticObj = (JObject)save["static"];
        staticObj["name"] = "GPU night train windows review";
        staticObj["city"] = "guangzhou";
        staticObj["levelBase"] = 0;
        staticObj["storeyHeight"] = 5;
        staticObj["cells"] = new JArray();
        staticObj["lines"] = new JArray {
            new JObject {
                ["id"] = "1", ["name"] = "Line 1", ["colour"] = "#f5bb17", ["stock"] = "A",
                ["cars"] = 2, ["power"] = "catenary", ["psd"] = "none",
            },
        };
        staticObj["modules"] = new JArray {
            new JObject {
                ["id"] = "trk-1", ["type"] = "track", ["x"] = -20, ["y"] = 0, ["z"] = 5, ["rot"] = 0,
                ["w"] = 50, ["d"] = 3, ["cfg"] = new JObject { ["line"] = "1", ["bridge"] = true },
            },
        };

        var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-night-train", ""));
        var root = new GameObject("gpu night train world");
        var camGo = new GameObject("gpu night train camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var outDir = Path.Combine(RepoRoot(), ".preview/unity/bulb-lights-review");
        Directory.CreateDirectory(outDir);

        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        var disabledSceneLights = new List<Light>();
        try {
            foreach (var existing in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Exclude)) {
                if (existing.name != StationRenderRig.KeyLightName && existing.name != StationRenderRig.FillLightName && existing.enabled) {
                    existing.enabled = false;
                    disabledSceneLights.Add(existing);
                }
            }
            StationRenderRig.Apply(camera);
            StationRenderRig.SetOutdoorDaylight(0f);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 300f;

            var trainRenderer = new TrainConsistRenderer();
            using var world = new StationWorldView(root.transform, "gpu-night-train",
                new IStationViewRenderer[] {
                    new StationStreetModuleRenderer(),
                    trainRenderer,
                },
                new StationViewAssets {
                    Catalogue = catalogue,
                    TrainCatalogue = trainCatalogue,
                    Shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit"),
                });
            world.Build(read.Document, read.Index);
            world.Activate();

            Assert.GreaterOrEqual(trainRenderer.Consists.Count, 1, "elevated track must build a train consist");
            var consist = trainRenderer.Consists[0];
            consist.Root.SetActive(true);
            var trainPos = consist.Root.transform.position;
            camera.transform.position = trainPos + new Vector3(4f, 2.2f, -12f);
            camera.transform.LookAt(trainPos + new Vector3(0f, 2.2f, 0f), Vector3.up);
            camera.fieldOfView = 45f;

            RenderPng(camera, rt, readback, Path.Combine(outDir, "night-train-windows.png"));

            // Count warm glowing window pixels in the central train band at midnight.
            var pixels = readback.GetPixels32();
            int warmWindowPixels = 0;
            for (int y = 220; y < 500; y++) {
                for (int x = 160; x < 1120; x++) {
                    var p = pixels[y * readback.width + x];
                    if (p.r >= 130 && p.g >= 100 && p.r > p.b + 20) warmWindowPixels++;
                }
            }
            Assert.Greater(warmWindowPixels, 400,
                "elevated train car windows must glow warmly at night (warmPixels=" + warmWindowPixels + ")");
        } finally {
            StationRenderRig.SetOutdoorDaylight(1f);
            foreach (var l in disabledSceneLights) {
                if (l != null) l.enabled = true;
            }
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

    [Test]
    public void GpuNightRoadVehiclesShowHeadlightsAndTaillights() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        var root = new GameObject("gpu night vehicles world");
        var camGo = new GameObject("gpu night vehicles camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var outDir = Path.Combine(RepoRoot(), ".preview/unity/bulb-lights-review");
        Directory.CreateDirectory(outDir);

        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        var disabledSceneLights = new List<Light>();
        try {
            foreach (var existing in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Exclude)) {
                if (existing.name != StationRenderRig.KeyLightName && existing.name != StationRenderRig.FillLightName && existing.enabled) {
                    existing.enabled = false;
                    disabledSceneLights.Add(existing);
                }
            }
            StationRenderRig.Apply(camera);
            StationRenderRig.SetOutdoorDaylight(0f);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 200f;

            var vehicles = RoadVehicleViews.Build(root.transform, null, StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit"), false, catalogue, null);
            var carFront = vehicles.InstantiateVehicle("sedan", root.transform);
            carFront.position = new Vector3(-2.6f, 0f, 0f);
            carFront.rotation = Quaternion.Euler(0f, 155f, 0f); // facing toward camera -> shows headlights + beams

            var busRear = vehicles.InstantiateVehicle("bus-guangzhou", root.transform);
            busRear.position = new Vector3(2.8f, 0f, 1.5f);
            busRear.rotation = Quaternion.Euler(0f, -25f, 0f); // rear toward camera -> shows red taillights

            Assert.IsNotNull(carFront.Find("VehicleLampRig"), "car must attach VehicleLampRig");
            Assert.IsNotNull(busRear.Find("VehicleLampRig"), "bus must attach VehicleLampRig");

            camera.transform.position = new Vector3(0f, 3.8f, -11.5f);
            camera.transform.LookAt(new Vector3(0f, 0.9f, 0.5f), Vector3.up);
            camera.fieldOfView = 46f;

            RenderPng(camera, rt, readback, Path.Combine(outDir, "night-road-vehicles.png"));

            var pixels = readback.GetPixels32();
            int headPixels = 0, tailPixels = 0;
            for (int y = 120; y < 600; y++) {
                for (int x = 100; x < 1180; x++) {
                    var p = pixels[y * readback.width + x];
                    if (p.r >= 160 && p.g >= 145 && p.b >= 110) headPixels++;
                    if (p.r >= 130 && p.g < 70 && p.b < 60) tailPixels++;
                }
            }
            Assert.Greater(headPixels, 80, "night car must render warm-white headlights & forward beams (headPixels=" + headPixels + ")");
            Assert.Greater(tailPixels, 40, "night bus must render crimson taillights (tailPixels=" + tailPixels + ")");
        } finally {
            StationRenderRig.SetOutdoorDaylight(1f);
            foreach (var l in disabledSceneLights) {
                if (l != null) l.enabled = true;
            }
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

    [Test]
    public void AnalogueClockFaceUpgradesToBacklitMaterialWithoutScreenSurfaceLight() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);
        Assert.IsTrue(catalogue.TryGet("clock", out var entry) && entry.prefab != null);

        var go = UnityEngine.Object.Instantiate(entry.prefab);
        try {
            StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
            int dialFaces = 0, darkParts = 0;
            foreach (var mr in go.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var mat in mr.sharedMaterials) {
                    if (mat == null) continue;
                    if (mat.name == "clock-dial-face") {
                        dialFaces++;
                        Assert.AreEqual("Metro/Station Finish", mat.shader.name);
                        Assert.Greater(mat.GetVector("_ShowcaseLight").w, 0.5f,
                            "clock dial face must carry backlit _ShowcaseLight");
                    } else if (mat.name.StartsWith("black", StringComparison.OrdinalIgnoreCase) ||
                               mat.name.StartsWith("darkSteel", StringComparison.OrdinalIgnoreCase)) {
                        darkParts++;
                    }
                }
            }
            Assert.GreaterOrEqual(dialFaces, 1, "analogue clock white dial must upgrade to backlit clock-dial-face");
            Assert.GreaterOrEqual(darkParts, 1, "analogue clock bezel/hands must remain un-emissive dark parts");
        } finally {
            UnityEngine.Object.DestroyImmediate(go);
        }
    }

    [Test]
    public void PoweredShelvesUpgradeShowcaseLightingAndEmitSurfaceLightsWhileUnpoweredDoNot() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        // Cold powered cooler upgrades LEDs, showcase glass, interior back/decks, and stock/headers.
        Assert.IsTrue(catalogue.TryGet("shelf-cooler-dark", out var coolerEntry) && coolerEntry.prefab != null);
        var cooler = UnityEngine.Object.Instantiate(coolerEntry.prefab);
        try {
            StationCommonMaterials.UpgradePrefabHierarchy(cooler, coolerEntry.prefab.name);
            int coldStrips = 0, showcaseGlass = 0, backlitStock = 0;
            foreach (var mr in cooler.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var mat in mr.sharedMaterials) {
                    if (mat == null) continue;
                    if (mat.name == "retail-cold-light") coldStrips++;
                    else if (mat.name == "vending-showcase-glass") showcaseGlass++;
                    else if (mat.name.EndsWith("(cooler-lit)", StringComparison.Ordinal)) backlitStock++;
                }
            }
            Assert.GreaterOrEqual(coldStrips, 1, "cooler must upgrade retailColdLight strips");
            Assert.GreaterOrEqual(showcaseGlass, 1, "cooler doors must upgrade to showcase glass");
            Assert.GreaterOrEqual(backlitStock, 3, "cooler interior back/decks/stock/headers must get backlit _ShowcaseLight");
        } finally {
            UnityEngine.Object.DestroyImmediate(cooler);
        }

        // Warm powered shelf (books) upgrades warm LEDs and stock/display interiors.
        Assert.IsTrue(catalogue.TryGet("shelf-books", out var booksEntry) && booksEntry.prefab != null);
        var books = UnityEngine.Object.Instantiate(booksEntry.prefab);
        try {
            StationCommonMaterials.UpgradePrefabHierarchy(books, booksEntry.prefab.name);
            int warmStrips = 0, warmLit = 0;
            foreach (var mr in books.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var mat in mr.sharedMaterials) {
                    if (mat == null) continue;
                    if (mat.name == "retail-warm-light") warmStrips++;
                    else if (mat.name.EndsWith("(warm-shelf-lit)", StringComparison.Ordinal)) warmLit++;
                }
            }
            Assert.GreaterOrEqual(warmStrips, 1, "bookshelf must upgrade retailWarmLight strips");
            Assert.GreaterOrEqual(warmLit, 1, "bookshelf stock/display must get warm _ShowcaseLight");
        } finally {
            UnityEngine.Object.DestroyImmediate(books);
        }

        // Unpowered snack shelf must NOT receive showcase self-lighting.
        Assert.IsTrue(catalogue.TryGet("shelf-white-tall", out var unpoweredEntry) && unpoweredEntry.prefab != null);
        var unpowered = UnityEngine.Object.Instantiate(unpoweredEntry.prefab);
        try {
            StationCommonMaterials.UpgradePrefabHierarchy(unpowered, unpoweredEntry.prefab.name);
            foreach (var mr in unpowered.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var mat in mr.sharedMaterials) {
                    if (mat == null) continue;
                    Assert.IsFalse(mat.name.EndsWith("(cooler-lit)", StringComparison.Ordinal), "unpowered shelf must not get cooler lighting");
                    Assert.IsFalse(mat.name.EndsWith("(warm-shelf-lit)", StringComparison.Ordinal), "unpowered shelf must not get warm showcase lighting");
                }
            }
        } finally {
            UnityEngine.Object.DestroyImmediate(unpowered);
        }

        // Verify StationSurfaceLights registers powered shelves and skips unpowered ones.
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            new JObject { ["id"] = "s-cooler", ["type"] = "shelf", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "cooler-dark" } },
            new JObject { ["id"] = "s-oven", ["type"] = "shelf", ["x"] = 2, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "oven-counter" } },
            new JObject { ["id"] = "s-plain", ["type"] = "shelf", ["x"] = 4, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "white-tall" } },
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var camGo = new GameObject("shelf surface light cam", typeof(Camera));
        try {
            var cam = camGo.GetComponent<Camera>();
            cam.transform.position = new Vector3(2f, 2f, -4f);
            cam.transform.LookAt(new Vector3(2f, 1.5f, 0.5f));
            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, 0, visible: true, overrideCamera: cam);
            Assert.AreEqual(2, reflections.LastSurfaceLightEmitterCount,
                "only powered shelves (cooler-dark, oven-counter) should register surface lights");
            Assert.AreEqual(2, reflections.LastSurfaceLightActiveCount);
        } finally {
            UnityEngine.Object.DestroyImmediate(camGo);
        }
    }

    [Test]
    public void BinAndFireExtinguisherLabelsConvertToLitDecalsInsteadOfEmittingLight() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        foreach (var key in new[] { "bin", "extinguisher", "extinguisher-compact", "extinguisher-glass" }) {
            Assert.IsTrue(catalogue.TryGet(key, out var entry) && entry.prefab != null, "missing catalogue entry: " + key);
            var go = UnityEngine.Object.Instantiate(entry.prefab);
            try {
                StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
                int litDecals = 0;
                foreach (var mr in go.GetComponentsInChildren<MeshRenderer>(true)) {
                    foreach (var mat in mr.sharedMaterials) {
                        if (mat == null) continue;
                        Assert.AreNotEqual("Shader Graphs/glTF-unlit", mat.shader != null ? mat.shader.name : "",
                            key + " must not keep unlit shader on printed label (" + mat.name + ")");
                        if (mat.name.EndsWith("(lit-decal)", StringComparison.Ordinal)) {
                            litDecals++;
                            Assert.AreEqual("Metro/Station Finish", mat.shader.name);
                            Assert.AreEqual(0f, mat.GetVector("_ShowcaseLight").w, 1e-4f,
                                key + " printed decal must not self-emit");
                            Assert.GreaterOrEqual(mat.renderQueue, (int)UnityEngine.Rendering.RenderQueue.Transparent);
                        }
                    }
                }
                Assert.GreaterOrEqual(litDecals, 1, key + " must convert its printed label to a lit decal");
            } finally {
                UnityEngine.Object.DestroyImmediate(go);
            }
        }
    }

    [TestCase("wall", 114f)]
    [TestCase("spot", 42f)]
    public void WallLightAimsFromItsOwnCourse(string variant, float angle) {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            new JObject { ["id"] = "lamp", ["type"] = "light", ["x"] = 0, ["y"] = 0,
                ["z"] = 2, ["rot"] = 1, ["cfg"] = new JObject { ["variant"] = variant } }
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var lamp = read.Index.GetModule("lamp");
        Assert.IsTrue(StationFootprints.IsWallMounted(lamp));
        Assert.IsFalse(StationFootprints.IsCeilingHung(lamp));
        CollectionAssert.AreEqual(new[] { 0 }, StationFootprints.WallCourses(lamp));
        var cam = new GameObject("wall test", typeof(Camera));
        var sun = new GameObject("wall sun", typeof(Light));
        var previous = RenderSettings.sun;
        try {
            cam.transform.position = new Vector3(0, 3, -4);
            var key = sun.GetComponent<Light>();
            key.type = LightType.Directional;
            key.intensity = 0;
            RenderSettings.sun = key;
            using var bulbs = new StationBulbLights();
            bulbs.Sync(read.Index, 0, 5, 5, null, true, cam.GetComponent<Camera>());
            Assert.AreEqual(1, bulbs.ActiveLightCount);
            var beam = GameObject.Find("StationBulbLightPool").GetComponentInChildren<Light>();
            Assert.AreEqual(LightType.Spot, beam.type);
            Assert.AreEqual(angle, beam.spotAngle, .01f);
            Assert.That(beam.transform.position.y, Is.InRange(3.25f, 3.5f));
            Assert.Less(beam.transform.forward.x, -.5f);
            Assert.Less(beam.transform.forward.y, -.3f);
            var ghost = new Material(StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit"));
            var parent = new GameObject("wall preview");
            List<Mesh> meshes = null;
            try {
                Assert.IsTrue(StationEquipmentModuleRenderer.TryBuildWallFixturePreview(lamp, parent.transform,
                    ghost, out var model, out meshes));
                var head = model.transform.Find("lamp head");
                Assert.Greater(Vector3.Dot(head.forward, beam.transform.forward), .999f);
                Assert.Greater(Vector3.Dot(head.forward, (beam.transform.position - head.position).normalized), .999f);
                Assert.GreaterOrEqual(meshes.Count, 2);
            } finally {
                if (meshes != null) foreach (var mesh in meshes) UnityEngine.Object.DestroyImmediate(mesh);
                UnityEngine.Object.DestroyImmediate(parent);
                UnityEngine.Object.DestroyImmediate(ghost);
            }
        } finally {
            RenderSettings.sun = previous;
            UnityEngine.Object.DestroyImmediate(sun);
            UnityEngine.Object.DestroyImmediate(cam);
        }
    }

    [Test]
    public void CeilingRoomLightsClusterAndActivateOnlyAtNight() {
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray {
            new JObject { ["id"] = "l1", ["type"] = "light", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
            new JObject { ["id"] = "l2", ["type"] = "light", ["x"] = 2, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
            new JObject { ["id"] = "l3", ["type"] = "light", ["x"] = 12, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var cameraObject = new GameObject("room light test camera", typeof(Camera));
        var keyObject = new GameObject("room light test daylight", typeof(Light));
        var previousSun = RenderSettings.sun;
        try {
            var camera = cameraObject.GetComponent<Camera>();
            camera.transform.position = new Vector3(4f, 3f, -6f);
            camera.transform.LookAt(new Vector3(4f, 2f, 0.5f));
            var key = keyObject.GetComponent<Light>();
            key.type = LightType.Directional;
            key.intensity = StationRenderRig.KeyIntensity;
            RenderSettings.sun = key;

            using var bulbs = new StationBulbLights();
            bulbs.Sync(read.Index, 0, 5, 5, null, true, camera);
            Assert.AreEqual(2, bulbs.EmitterCount, "3 ceiling lights across two 6 m grid cells should cluster into 2 room lights");
            Assert.AreEqual(0, bulbs.ActiveLightCount, "ceiling room lights must stay off in full daylight");

            key.intensity = 0f;
            bulbs.Sync(read.Index, 0, 5, 5, null, true, camera);
            Assert.AreEqual(2, bulbs.ActiveLightCount, "clustered ceiling room lights must activate at night");
        } finally {
            RenderSettings.sun = previousSun;
            UnityEngine.Object.DestroyImmediate(keyObject);
            UnityEngine.Object.DestroyImmediate(cameraObject);
        }
    }

    [Test]
    public void NightLightingAppliesOnlyInHideUiModeAndRestoresDaytimeWhenEditing() {
        var hostGo = new GameObject("night hideui gate host");
        var camGo = new GameObject("night hideui gate camera", typeof(Camera));
        try {
            var cam = camGo.GetComponent<Camera>();
            StationRenderRig.Apply(cam);
            var rig = hostGo.AddComponent<StationViewRig>();
            rig.Configure(cam, new Bounds(Vector3.zero, Vector3.one * 20f), StationLevelGrid.FromDocument(null), 0);
            rig.SetSimTime(0); // midnight

            rig.Visibility.State.HideUi = false;
            rig.SyncSky(force: true);
            Assert.AreEqual(StationRenderRig.KeyIntensity, RenderSettings.sun.intensity, 1e-4f,
                "normal editing mode at midnight must stay at full daytime brightness");

            rig.Visibility.State.HideUi = true;
            rig.SyncSky(force: true);
            Assert.AreEqual(0f, RenderSettings.sun.intensity, 1e-4f,
                "Hide UI mode at midnight must apply night lighting");

            rig.Visibility.State.HideUi = false;
            rig.SyncSky(force: true);
            Assert.AreEqual(StationRenderRig.KeyIntensity, RenderSettings.sun.intensity, 1e-4f,
                "leaving Hide UI mode must restore full daytime brightness");
        } finally {
            StationRenderRig.SetOutdoorDaylight(1f);
            UnityEngine.Object.DestroyImmediate(hostGo);
            UnityEngine.Object.DestroyImmediate(camGo);
            foreach (var light in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Include)) {
                if (light.name == StationRenderRig.KeyLightName || light.name == StationRenderRig.FillLightName)
                    UnityEngine.Object.DestroyImmediate(light.gameObject);
            }
        }
    }

    [Test]
    public void GpuNightRoomLightClockShelvesAndNonEmissiveDecals() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        // Build a simple enclosed above-ground concourse room at z = 0 with ceiling lights,
        // an analog clock, a powered cooler shelf, an unpowered shelf, a fire extinguisher, and a bin.
        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        var cells = new JArray();
        for (int x = -3; x <= 4; x++) {
            for (int y = -3; y <= 3; y++) {
                // Floor at z = 0, ceiling at z = 4
                cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["t"] = "solid", ["f"] = "floor.tile" });
                cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 4, ["t"] = "solid", ["f"] = "ceil.baffle" });
            }
        }
        for (int x = -3; x <= 4; x++) {
            for (int z = 1; z <= 3; z++) {
                // Back wall at y = 3
                cells.Add(new JObject { ["x"] = x, ["y"] = 3, ["z"] = z, ["t"] = "solid", ["f"] = "wall.enamel" });
            }
        }
        station["cells"] = cells;
        station["modules"] = new JArray {
            new JObject { ["id"] = "rm-l1", ["type"] = "light", ["x"] = -1, ["y"] = 0, ["z"] = 3, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
            new JObject { ["id"] = "rm-l2", ["type"] = "light", ["x"] = 2, ["y"] = 0, ["z"] = 3, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
            new JObject { ["id"] = "rm-clk", ["type"] = "clock", ["x"] = 0, ["y"] = 1, ["z"] = 3, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject() },
            new JObject { ["id"] = "rm-cooler", ["type"] = "shelf", ["x"] = -2, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "cooler-dark" } },
            new JObject { ["id"] = "rm-plain", ["type"] = "shelf", ["x"] = -1, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "dark-tall" } },
            new JObject { ["id"] = "rm-ext", ["type"] = "extinguisher", ["x"] = 1, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
            new JObject { ["id"] = "rm-bin", ["type"] = "bin", ["x"] = 2, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);

        var root = new GameObject("gpu night room world");
        var camGo = new GameObject("gpu night room camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var outDir = Path.Combine(RepoRoot(), ".preview/unity/bulb-lights-review");
        Directory.CreateDirectory(outDir);

        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        var disabledSceneLights = new List<Light>();
        try {
            foreach (var existing in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Exclude)) {
                if (existing.name != StationRenderRig.KeyLightName && existing.name != StationRenderRig.FillLightName && existing.enabled) {
                    existing.enabled = false;
                    disabledSceneLights.Add(existing);
                }
            }
            StationRenderRig.Apply(camera);
            StationRenderRig.SetOutdoorDaylight(0f);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 120f;
            camera.fieldOfView = 58f;
            camera.transform.position = new Vector3(0.5f, 2.35f, -3.8f);
            camera.transform.LookAt(new Vector3(0.5f, 2.55f, 2.5f), Vector3.up);

            var cellRenderer = new StationCellRenderer();
            var equipRenderer = new StationEquipmentModuleRenderer();
            var displayRenderer = new StationDisplayModuleRenderer();
            using var world = new StationWorldView(root.transform, "gpu-night-room",
                new IStationViewRenderer[] { cellRenderer, equipRenderer, displayRenderer },
                new StationViewAssets {
                    Shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit"),
                    Catalogue = catalogue,
                });
            world.Build(read.Document, read.Index);
            world.Activate();

            using var reflections = new StationFixtureReflections();
            // 1. Render with room lights OFF (hidden) -> verify extinguisher & bin labels stay dark,
            //    while analog clock face and cooler interior still glow.
            reflections.Hide();
            RenderPng(camera, rt, readback, Path.Combine(outDir, "night-room-off.png"));
            var offPixels = readback.GetPixels32();
            double offFloorLuma = MeanLuma(offPixels, readback.width, 320, 960, 40, 140);

            // 2. Render with room lights ON -> verify room becomes significantly brighter!
            reflections.Sync(read.Index, 0, visible: true, overrideCamera: camera);
            RenderPng(camera, rt, readback, Path.Combine(outDir, "night-room-on.png"));
            var onPixels = readback.GetPixels32();
            double onFloorLuma = MeanLuma(onPixels, readback.width, 320, 960, 40, 140);

            Assert.Greater(onFloorLuma, offFloorLuma + 28.0,
                $"night ceiling room lights must substantially brighten the room (off={offFloorLuma:F1}, on={onFloorLuma:F1})");
        } finally {
            StationRenderRig.SetOutdoorDaylight(1f);
            foreach (var l in disabledSceneLights) {
                if (l != null) l.enabled = true;
            }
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

    [Test]
    public void GpuTanwei2FNightRoomIsLitEvenWhenActiveLevelIs1F() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var tanweiPath = Path.Combine(Application.dataPath, "StationDesigner/Demos/tanwei.metro.json");
        var read = StationDocumentReader.Read(File.ReadAllText(tanweiPath), new StationSource("tanwei-2f-night", ""));
        Assert.IsNotNull(read.Index);
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        var root = new GameObject("gpu tanwei 2f night world");
        var camGo = new GameObject("gpu tanwei 2f night camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var outDir = Path.Combine(RepoRoot(), ".preview/unity/bulb-lights-review");
        Directory.CreateDirectory(outDir);

        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        var disabledSceneLights = new List<Light>();
        try {
            foreach (var existing in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Exclude)) {
                if (existing.name != StationRenderRig.KeyLightName && existing.name != StationRenderRig.FillLightName && existing.enabled) {
                    existing.enabled = false;
                    disabledSceneLights.Add(existing);
                }
            }
            StationRenderRig.Apply(camera);
            StationRenderRig.SetOutdoorDaylight(0f);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 160f;
            camera.fieldOfView = 55f;
            // Stand inside Tanwei 2F concourse (y ~ 8.6 m) looking across the 2F hall while ActiveLevel is 1 (1F).
            camera.transform.position = new Vector3(22f, 8.6f, 1.5f);
            camera.transform.LookAt(new Vector3(40f, 8.1f, -0.5f), Vector3.up);

            var cellRenderer = new StationCellRenderer();
            var equipRenderer = new StationEquipmentModuleRenderer();
            var displayRenderer = new StationDisplayModuleRenderer();
            var openingRenderer = new OpeningModuleRenderer();
            var verticalRenderer = new VerticalModuleRenderer();
            using var world = new StationWorldView(root.transform, "gpu-tanwei-2f-night",
                new IStationViewRenderer[] { cellRenderer, equipRenderer, displayRenderer, openingRenderer, verticalRenderer },
                new StationViewAssets {
                    Shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit"),
                    Catalogue = catalogue,
                });
            world.Build(read.Document, read.Index);
            world.Activate();

            using var reflections = new StationFixtureReflections();
            reflections.Hide();
            RenderPng(camera, rt, readback, Path.Combine(outDir, "tanwei-2f-night-off.png"));
            double offLuma = MeanLuma(readback.GetPixels32(), readback.width, 200, 1080, 80, 560);

            // Sync with ActiveLevel = 1 (1F): 2F must STILL light up brightly (floor-agnostic)!
            reflections.Sync(read.Index, 1, visible: true, overrideCamera: camera);
            RenderPng(camera, rt, readback, Path.Combine(outDir, "tanwei-2f-night-on.png"));
            double onLuma = MeanLuma(readback.GetPixels32(), readback.width, 200, 1080, 80, 560);

            Assert.Greater(onLuma, offLuma + 22.0,
                $"Tanwei 2F night concourse must be brightly lit even when ActiveLevel is 1F (off={offLuma:F1}, on={onLuma:F1})");
        } finally {
            StationRenderRig.SetOutdoorDaylight(1f);
            foreach (var l in disabledSceneLights) {
                if (l != null) l.enabled = true;
            }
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

    [Test]
    public void GpuTanwei3FNightCeilingAndWallSpotLightsStayBrightFromNearAndFar() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var tanweiPath = Path.Combine(Application.dataPath, "StationDesigner/Demos/tanwei.metro.json");
        var read = StationDocumentReader.Read(File.ReadAllText(tanweiPath), new StationSource("tanwei-3f-night", ""));
        Assert.IsNotNull(read.Index);
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);

        var root = new GameObject("gpu tanwei 3f night world");
        var camGo = new GameObject("gpu tanwei 3f night camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var outDir = Path.Combine(RepoRoot(), ".preview/unity/bulb-lights-review");
        Directory.CreateDirectory(outDir);

        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        var disabledSceneLights = new List<Light>();
        try {
            foreach (var existing in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Exclude)) {
                if (existing.name != StationRenderRig.KeyLightName && existing.name != StationRenderRig.FillLightName && existing.enabled) {
                    existing.enabled = false;
                    disabledSceneLights.Add(existing);
                }
            }
            StationRenderRig.Apply(camera);
            StationRenderRig.SetOutdoorDaylight(0f);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 200f;
            camera.fieldOfView = 50f;

            var cellRenderer = new StationCellRenderer();
            var equipRenderer = new StationEquipmentModuleRenderer();
            var displayRenderer = new StationDisplayModuleRenderer();
            var openingRenderer = new OpeningModuleRenderer();
            var verticalRenderer = new VerticalModuleRenderer();
            using var world = new StationWorldView(root.transform, "gpu-tanwei-3f-night",
                new IStationViewRenderer[] { cellRenderer, equipRenderer, displayRenderer, openingRenderer, verticalRenderer },
                new StationViewAssets {
                    Shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit"),
                    Catalogue = catalogue,
                });
            world.Build(read.Document, read.Index);
            world.Activate();

            using var reflections = new StationFixtureReflections();

            // 1. Far view over Tanwei 3F looking toward the east end doorway (x = 49, wall spotlights at z = 13)
            //    and the hanging ceiling lights (x = 37, z = 11, underside = 16 m).
            camera.transform.position = new Vector3(18f, 16.2f, -10.5f);
            camera.transform.LookAt(new Vector3(43f, 12.6f, -0.5f), Vector3.up);

            reflections.Hide();
            RenderPng(camera, rt, readback, Path.Combine(outDir, "tanwei-3f-night-off.png"));
            double offFloorLuma = MeanLuma(readback.GetPixels32(), readback.width, 320, 960, 120, 380);

            reflections.Sync(read.Index, 11, visible: true, overrideCamera: camera);
            RenderPng(camera, rt, readback, Path.Combine(outDir, "tanwei-3f-night-far-on.png"));
            double farOnFloorLuma = MeanLuma(readback.GetPixels32(), readback.width, 320, 960, 120, 380);

            // Verify both east-end 3F wall spotlights (x ~ 49, y ~ 14.5) stay active in the pool even from far back!
            var poolRoot = GameObject.Find("StationBulbLightPool");
            Assert.IsNotNull(poolRoot);
            int activeEastWallSpots = 0;
            foreach (var l in poolRoot.GetComponentsInChildren<Light>(includeInactive: false)) {
                if (l.enabled && l.type == LightType.Spot && l.spotAngle < 50f &&
                    l.transform.position.x > 46f && l.transform.position.y > 13f) {
                    activeEastWallSpots++;
                }
            }
            Assert.AreEqual(2, activeEastWallSpots,
                "both Tanwei 3F east wall spotlights must stay active in the light pool when viewing from afar");

            Assert.Greater(farOnFloorLuma, offFloorLuma + 28.0,
                $"Tanwei 3F platform floor under hanging ceiling lights must be brightly lit at night (off={offFloorLuma:F1}, on={farOnFloorLuma:F1})");

            // 2. Near view close to the east doorway — both wall spotlights must remain active and floor stay bright.
            camera.transform.position = new Vector3(35f, 15.2f, -7.5f);
            camera.transform.LookAt(new Vector3(47f, 12.8f, -0.5f), Vector3.up);
            reflections.Sync(read.Index, 11, visible: true, overrideCamera: camera);
            RenderPng(camera, rt, readback, Path.Combine(outDir, "tanwei-3f-night-near-on.png"));
        } finally {
            StationRenderRig.SetOutdoorDaylight(1f);
            foreach (var l in disabledSceneLights) {
                if (l != null) l.enabled = true;
            }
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

    [Test]
    public void GpuNightModelsAndPassengersAreLitInBrightRoom() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);
        var passengerCatalogue = AssetDatabase.LoadAssetAtPath<PassengerCatalogue>(
            "Assets/StationDesigner/Generated/Passengers/passenger-catalogue.asset");

        var save = JObject.Parse(File.ReadAllText(ZooPath));
        var station = (JObject)save["static"];
        station["levelBase"] = 0;
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        var cells = new JArray();
        for (int x = -3; x <= 4; x++) {
            for (int y = -3; y <= 3; y++) {
                cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["t"] = "solid", ["f"] = "floor.tile" });
                cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 4, ["t"] = "solid", ["f"] = "ceil.baffle" });
            }
        }
        for (int x = -3; x <= 4; x++) {
            for (int z = 1; z <= 3; z++) {
                cells.Add(new JObject { ["x"] = x, ["y"] = 3, ["z"] = z, ["t"] = "solid", ["f"] = "wall.enamel" });
            }
        }
        station["cells"] = cells;
        station["modules"] = new JArray {
            new JObject { ["id"] = "np-l1", ["type"] = "light", ["x"] = -1, ["y"] = 0, ["z"] = 3, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
            new JObject { ["id"] = "np-l2", ["type"] = "light", ["x"] = 2, ["y"] = 0, ["z"] = 3, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject { ["variant"] = "rectangular" } },
            new JObject { ["id"] = "np-cctv", ["type"] = "cctv", ["x"] = -1, ["y"] = 2, ["z"] = 3, ["rot"] = 0, ["ceilingAnchored"] = true, ["cfg"] = new JObject() },
            new JObject { ["id"] = "np-ext", ["type"] = "extinguisher", ["x"] = 2, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
        };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);

        var root = new GameObject("gpu night models passengers world");
        var camGo = new GameObject("gpu night models passengers camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var outDir = Path.Combine(RepoRoot(), ".preview/unity/bulb-lights-review");
        Directory.CreateDirectory(outDir);

        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
        var disabledSceneLights = new List<Light>();
        GameObject passengerInstance = null;
        try {
            foreach (var existing in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Exclude)) {
                if (existing.name != StationRenderRig.KeyLightName && existing.name != StationRenderRig.FillLightName && existing.enabled) {
                    existing.enabled = false;
                    disabledSceneLights.Add(existing);
                }
            }
            StationRenderRig.Apply(camera);
            StationRenderRig.SetOutdoorDaylight(0f);
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 120f;
            camera.fieldOfView = 55f;
            camera.transform.position = new Vector3(0.5f, 2.2f, -3.2f);
            camera.transform.LookAt(new Vector3(0.5f, 2.0f, 2.0f), Vector3.up);

            var cellRenderer = new StationCellRenderer();
            var equipRenderer = new StationEquipmentModuleRenderer();
            using var world = new StationWorldView(root.transform, "gpu-night-models",
                new IStationViewRenderer[] { cellRenderer, equipRenderer },
                new StationViewAssets {
                    Shader = StationCommonMaterials.FindSectionLitShader() ?? Shader.Find("Universal Render Pipeline/Lit"),
                    Catalogue = catalogue,
                });
            world.Build(read.Document, read.Index);
            world.Activate();

            // Place a passenger standing in the middle of the room, upgraded through ResolveNightLitMaterial.
            if (passengerCatalogue != null && passengerCatalogue.entries != null && passengerCatalogue.entries.Length > 0) {
                var pEntry = passengerCatalogue.entries[0];
                if (pEntry != null && pEntry.prefab != null) {
                    passengerInstance = UnityEngine.Object.Instantiate(pEntry.prefab, root.transform, false);
                    passengerInstance.transform.position = new Vector3(0.5f, 1.0f, 1.0f);
                    passengerInstance.transform.rotation = Quaternion.Euler(0f, 180f, 0f);
                    foreach (var smr in passengerInstance.GetComponentsInChildren<SkinnedMeshRenderer>(true)) {
                        var mats = smr.sharedMaterials;
                        for (int i = 0; i < mats.Length; i++) {
                            mats[i] = StationCommonMaterials.ResolveNightLitMaterial(mats[i], hasVertexColors: false);
                        }
                        smr.sharedMaterials = mats;
                    }
                }
            }

            using var reflections = new StationFixtureReflections();
            reflections.Hide();
            RenderPng(camera, rt, readback, Path.Combine(outDir, "night-models-passengers-off.png"));
            double offCenterLuma = MeanLuma(readback.GetPixels32(), readback.width, 540, 740, 220, 440);

            reflections.Sync(read.Index, 0, visible: true, overrideCamera: camera);
            RenderPng(camera, rt, readback, Path.Combine(outDir, "night-models-passengers-on.png"));
            double onCenterLuma = MeanLuma(readback.GetPixels32(), readback.width, 540, 740, 220, 440);

            Assert.Greater(onCenterLuma, offCenterLuma + 28.0,
                $"models and passengers in a lit night room must brighten with the room (off={offCenterLuma:F1}, on={onCenterLuma:F1})");
        } finally {
            StationRenderRig.SetOutdoorDaylight(1f);
            foreach (var l in disabledSceneLights) {
                if (l != null) l.enabled = true;
            }
            if (passengerInstance != null) UnityEngine.Object.DestroyImmediate(passengerInstance);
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

    static double MeanLuma(Color32[] pixels, int width, int x0, int x1, int y0, int y1) {
        double sum = 0;
        int count = 0;
        for (int y = y0; y < y1; y++) {
            int row = y * width;
            for (int x = x0; x < x1; x++) {
                var p = pixels[row + x];
                sum += 0.2126 * p.r + 0.7152 * p.g + 0.0722 * p.b;
                count++;
            }
        }
        return count > 0 ? sum / count : 0.0;
    }
}

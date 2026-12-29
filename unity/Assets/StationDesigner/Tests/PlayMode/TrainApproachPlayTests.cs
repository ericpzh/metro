using System;
using System.Collections;
using System.IO;
using Metro.App;
using Metro.App.Views;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;

namespace Metro.PlayModeTests {
    public sealed class TrainApproachPlayTests {
        GameObject hostObject;
        GameObject cameraObject;
        StationGameHost host;
        Camera editorCamera;

        [SetUp]
        public void SetUp() {
            StationSimulationHost.WorkerModeOverride = null;
            StationEditHost.ForgetHost();
            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();

            cameraObject = new GameObject("TrainApproachCamera");
            editorCamera = cameraObject.AddComponent<Camera>();
            editorCamera.tag = "MainCamera";
            editorCamera.orthographic = true;
            editorCamera.farClipPlane = 360f;
            StationRenderRig.Apply(editorCamera);

            hostObject = new GameObject(StationGameHost.ObjectName);
            hostObject.SetActive(false);
            host = hostObject.AddComponent<StationGameHost>();
            host.stationCamera = editorCamera;
            host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Metro/Station Finish");
#if UNITY_EDITOR
            host.catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            host.trainCatalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            host.font = UnityEditor.AssetDatabase.LoadAssetAtPath<Font>("Assets/StationDesigner/Fonts/NotoSansSC-Regular.ttf");
#endif
            hostObject.SetActive(true);
            StationEditHost.Ensure().Bind(host);
            StationViewFeature.Attach(host);
        }

        [TearDown]
        public void TearDown() {
            StationSimulationHost.WorkerModeOverride = null;
            StationEditHost.ResetForTests();
            StationEditHost.ForgetHost();
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            if (cameraObject != null) UnityEngine.Object.DestroyImmediate(cameraObject);
            foreach (var lightName in new[] { StationRenderRig.KeyLightName, StationRenderRig.FillLightName }) {
                var go = GameObject.Find(lightName);
                if (go != null) UnityEngine.Object.DestroyImmediate(go);
            }
        }

        [UnityTest]
        public IEnumerator TanweiToZooB4WorkerSpeed1And16TrainsAndRenderedActorsStayAligned() {
            LogAssert.ignoreFailingMessages = true;
            string tanweiPath = Path.Combine(Application.dataPath, "StationDesigner/Demos/tanwei.metro.json");
            string zooPath = Path.Combine(Application.dataPath, "StationDesigner/Demos/zoo.metro.json");
            string tanweiJson = File.ReadAllText(tanweiPath);
            string zooJson = File.ReadAllText(zooPath);

            StationSimulationHost.WorkerModeOverride = true;
            var openTanwei = host.OpenDocument(tanweiJson, "tanwei");
            Assert.IsTrue(openTanwei.Accepted, "tanwei open failed: " + openTanwei);
            Assert.IsTrue(host.ApplySimCommand("sim.seek", new JObject { ["simTimeSeconds"] = 4 * 86400 + 28800 }, out var err), err);
            Assert.IsTrue(host.ApplySimCommand("sim.speed", new JObject { ["speed"] = 4 }, out err), err);
            Assert.IsTrue(host.ApplySimCommand("sim.play", new JObject { ["playing"] = true }, out err), err);
            for (int f = 0; f < 10; f++) yield return null;

            Assert.IsTrue(host.ApplySimCommand("sim.play", new JObject { ["playing"] = false }, out err), err);
            Assert.IsTrue(host.ApplySimCommand("sim.speed", new JObject { ["speed"] = 1 }, out err), err);

            var openZoo = host.OpenDocument(zooJson, "zoo");
            Assert.IsTrue(openZoo.Accepted, "zoo open failed: " + openZoo);
            yield return null;

            // Switch to B4 (-20) like user's screenshot.
            var viewRig = StationViewFeature.Active;
            if (viewRig?.Visibility != null) {
                viewRig.Visibility.State.ActiveLevel = -20;
                viewRig.Visibility.State.ShowLevels = false;
                viewRig.Visibility.Apply();
            }

            Assert.IsTrue(host.ApplySimCommand("sim.speed", new JObject { ["speed"] = 1 }, out err), err);
            Assert.IsTrue(host.ApplySimCommand("sim.play", new JObject { ["playing"] = true }, out err), err);

            var simHost = host.Simulation as StationSimulationHost;
            var renderer = TrainConsistRenderer.Current;
            Assert.IsNotNull(renderer);
            Assert.IsEmpty(renderer.LastError, "TrainConsistRenderer.LastError: " + renderer.LastError);

            int seenApproach = 0;
            int lastSeq = -1;
            float lastAbsOffset = float.PositiveInfinity;
            double deadline = Time.realtimeSinceStartupAsDouble + 12.0;
            while (Time.realtimeSinceStartupAsDouble < deadline && seenApproach < 8) {
                yield return null;
                Assert.IsEmpty(renderer.LastError, "TrainConsistRenderer.LastError during play: " + renderer.LastError);
                var published = simHost.LastPresentedFrame ?? simHost.PublishedFrame;
                if (published == null || published.Motion.Trains == null) continue;
                for (int i = 0; i < published.Motion.Trains.Length; i++) {
                    var t = published.Motion.Trains[i];
                    if (t.Id != "5|track-1" || t.Phase != TrainPhase.Approach) continue;
                    if (t.PhaseSeconds < 2 || t.PhaseSeconds > 12) continue;
                    seenApproach++;
                    Assert.IsTrue(renderer.TryGetConsist("5|track-1", out var consist), "missing 5|track-1");
                    Assert.IsTrue(consist.Visible, "5|track-1 not visible");
                    float absOff = Mathf.Abs(consist.OffsetMetres);
                    if (t.ServiceSequence == lastSeq) {
                        Assert.LessOrEqual(absOff, lastAbsOffset + 1e-3f,
                            $"5|track-1 teleported backward during Approach (seq={t.ServiceSequence} t={t.PhaseSeconds} prevAbsOff={lastAbsOffset:0.###} curAbsOff={absOff:0.###})");
                    }
                    lastSeq = t.ServiceSequence;
                    lastAbsOffset = absOff;
                    float rootDocX = StationCoordinates.WorldToDocument(consist.Root.transform.position).x;
                    float expectedOffset = TrainConsistGeometry.OffsetMetres(t.Phase, t.PhaseSeconds, consist.Berth);
                    float expectedDocX = consist.Berth.DocumentPosition.x + consist.Berth.Facing.x * expectedOffset;

                    // Verify actual rendered MeshRenderer bounds match Root position!
                    var mrs = consist.Root.GetComponentsInChildren<MeshRenderer>(false);
                    Assert.Greater(mrs.Length, 0, "no active MeshRenderers on 5|track-1");
                    float minBx = float.MaxValue, maxBx = float.MinValue;
                    for (int m = 0; m < mrs.Length; m++) {
                        if (!mrs[m].enabled) continue;
                        float cx = StationCoordinates.WorldToDocument(mrs[m].bounds.center).x;
                        minBx = Mathf.Min(minBx, cx);
                        maxBx = Mathf.Max(maxBx, cx);
                    }
                    float meshMidDocX = 0.5f * (minBx + maxBx);
                    Assert.Less(Mathf.Abs(meshMidDocX - rootDocX), 5f,
                        $"meshMidDocX={meshMidDocX:0.##} diverged from rootDocX={rootDocX:0.##}");
                    Assert.Less(Mathf.Abs(rootDocX - expectedDocX), 32f,
                        $"speed=1 t={t.PhaseSeconds} rootDocX={rootDocX:0.##} expDocX={expectedDocX:0.##} off={consist.OffsetMetres:0.##} expOff={expectedOffset:0.##}");

                    // Also check NO duplicate consist GameObjects sit at the berth!
                    int consistGoCount = 0;
                    foreach (var tr in UnityEngine.Object.FindObjectsByType<Transform>(FindObjectsInactive.Include, FindObjectsSortMode.None)) {
                        if (tr.name.StartsWith("consist ", StringComparison.Ordinal)) consistGoCount++;
                    }
                    Assert.AreEqual(2, consistGoCount, "unexpected duplicate consist GameObjects in scene");
                }
            }
            Assert.Greater(seenApproach, 0, "never observed 5|track-1 Approach at speed=1");
        }

        [UnityTest]
        public IEnumerator ZooBothTracksApproachAndDepartAlignedWithRidersInWorkerAndSyncModes() {
            LogAssert.ignoreFailingMessages = true;
            string zooPath = Path.Combine(Application.dataPath, "StationDesigner/Demos/zoo.metro.json");
            Assert.IsTrue(File.Exists(zooPath), "Zoo demo missing at " + zooPath);
            string zooJson = File.ReadAllText(zooPath);

            foreach (bool useWorker in new[] { false, true }) {
                StationSimulationHost.WorkerModeOverride = useWorker;
                var opened = host.OpenDocument(zooJson, "zoo");
                Assert.IsTrue(opened.Accepted, "open failed (worker=" + useWorker + "): " + opened);
                yield return null;

                var simHost = host.Simulation as StationSimulationHost;
                Assert.IsNotNull(simHost, "missing StationSimulationHost");
                Assert.IsTrue(host.ApplySimCommand("sim.speed", new JObject { ["speed"] = 16 }, out var speedErr), speedErr);
                Assert.IsTrue(host.ApplySimCommand("sim.play", new JObject { ["playing"] = true }, out var playErr), playErr);

                int upApproach = 0, downApproach = 0, upDepart = 0, downDepart = 0;
                var renderer = TrainConsistRenderer.Current;
                Assert.IsNotNull(renderer, "TrainConsistRenderer.Current is null");

                double deadline = Time.realtimeSinceStartupAsDouble + 12.0;
                while (Time.realtimeSinceStartupAsDouble < deadline &&
                       (upApproach < 2 || downApproach < 2 || upDepart < 2 || downDepart < 2)) {
                    yield return null;
                    var published = simHost.LastPresentedFrame ?? simHost.PublishedFrame;
                    if (published == null) continue;
                    var trains = published.Motion.Trains;
                    var passengers = published.Motion.Passengers;
                    if (trains == null) continue;
                    for (int i = 0; i < trains.Length; i++) {
                        var t = trains[i];
                        if (t.Phase != TrainPhase.Approach && t.Phase != TrainPhase.Depart) continue;
                        Assert.IsTrue(renderer.TryGetConsist(t.Id, out var consist), "missing consist " + t.Id);
                        Assert.IsTrue(consist.Visible, t.Id + " invisible during " + t.Phase);
                        float rootDocX = StationCoordinates.WorldToDocument(consist.Root.transform.position).x;
                        float expectedOffset = TrainConsistGeometry.OffsetMetres(t.Phase, t.PhaseSeconds, consist.Berth);
                        float expectedSimX = consist.Berth.DocumentPosition.x + consist.Berth.Facing.x * expectedOffset;

                        if (t.Phase == TrainPhase.Approach && t.PhaseSeconds >= 2 && t.PhaseSeconds <= 10) {
                            if (t.Id == "5|track-1") upApproach++;
                            if (t.Id == "5|track-5") downApproach++;
                            Assert.Greater(Mathf.Abs(consist.OffsetMetres), 5f,
                                $"worker={useWorker} {t.Id} sat at berth during Approach t={t.PhaseSeconds} off={consist.OffsetMetres:0.##} exp={expectedOffset:0.##}");
                        }
                        if (t.Phase == TrainPhase.Depart && t.PhaseSeconds >= 4 && t.PhaseSeconds <= 13) {
                            if (t.Id == "5|track-1") upDepart++;
                            if (t.Id == "5|track-5") downDepart++;
                            Assert.Greater(Mathf.Abs(consist.OffsetMetres), 5f,
                                $"worker={useWorker} {t.Id} sat at berth during Depart t={t.PhaseSeconds} off={consist.OffsetMetres:0.##} exp={expectedOffset:0.##}");
                        }

                        if (passengers != null) {
                            string server = "line:" + t.Id;
                            float minPx = float.MaxValue, maxPx = float.MinValue;
                            int count = 0;
                            for (int p = 0; p < passengers.Length; p++) {
                                if (!string.Equals(passengers[p].ServerId, server, StringComparison.Ordinal)) continue;
                                minPx = Mathf.Min(minPx, (float)passengers[p].X);
                                maxPx = Mathf.Max(maxPx, (float)passengers[p].X);
                                count++;
                            }
                            if (count > 0) {
                                float midPx = 0.5f * (minPx + maxPx);
                                float viewDrift = Mathf.Abs(midPx - rootDocX);
                                float simDrift = Mathf.Abs(midPx - expectedSimX);
                                Assert.Less(simDrift, 12f,
                                    $"worker={useWorker} {t.Id} {t.Phase} t={t.PhaseSeconds} simDrift={simDrift:0.##} midPx={midPx:0.##} simX={expectedSimX:0.##} rootX={rootDocX:0.##} off={consist.OffsetMetres:0.##}");
                                Assert.Less(viewDrift, 30f,
                                    $"worker={useWorker} {t.Id} {t.Phase} t={t.PhaseSeconds} viewDrift={viewDrift:0.##} midPx={midPx:0.##} simX={expectedSimX:0.##} rootX={rootDocX:0.##} off={consist.OffsetMetres:0.##}");
                            }
                        }
                    }
                }

                Assert.Greater(upApproach, 0, "worker=" + useWorker + " no upApproach");
                Assert.Greater(downApproach, 0, "worker=" + useWorker + " no downApproach");
                Assert.Greater(upDepart, 0, "worker=" + useWorker + " no upDepart");
                Assert.Greater(downDepart, 0, "worker=" + useWorker + " no downDepart");
            }
        }
    }
}

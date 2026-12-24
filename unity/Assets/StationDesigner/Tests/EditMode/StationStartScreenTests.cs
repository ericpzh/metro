using System;
using System.IO;
using System.Reflection;
using Metro.App;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Metro.Tests {
    /// <summary>
    /// Deterministic EditMode regressions for the Unity start screen:
    /// local language cache persistence (`StationPreferencesStore` + `prefs.get`/`prefs.setLanguage`),
    /// closed-loop Catmull-Rom demo camera flythrough (`StationStartScreenFlythrough`),
    /// `startScreen.set` bridge handler + showcase visibility / editor view restore,
    /// and start-screen route detection in <see cref="StationDesktopUiPresenter"/>.
    /// </summary>
    public sealed class StationStartScreenTests {
        static readonly MethodInfo HostAwake =
            typeof(StationGameHost).GetMethod("Awake", BindingFlags.Instance | BindingFlags.NonPublic);

        string tempDir;
        string cacheFile;
        GameObject hostGo;
        StationGameHost host;

        [SetUp]
        public void SetUp() {
            tempDir = Path.Combine(Path.GetTempPath(), "metro-start-screen-tests-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempDir);
            cacheFile = Path.Combine(tempDir, StationPreferencesStore.FileName);
            StationPreferencesStore.CachePathOverride = cacheFile;

            StationEditSession.Reset();
            StationToolSelection.Reset();
            hostGo = new GameObject("StartScreenTestHost");
            host = hostGo.AddComponent<StationGameHost>();
            HostAwake.Invoke(host, null);
        }

        [TearDown]
        public void TearDown() {
            StationPreferencesStore.CachePathOverride = null;
            StationEditSession.Reset();
            StationToolSelection.Reset();
            if (hostGo != null) Object.DestroyImmediate(hostGo);
            hostGo = null;
            host = null;
            try {
                if (!string.IsNullOrEmpty(tempDir) && Directory.Exists(tempDir)) {
                    Directory.Delete(tempDir, recursive: true);
                }
            } catch { }
        }

        static string CommandJson(string type, JObject payload = null, string id = "c-1", string sessionId = "s-start") {
            return new JObject {
                ["schemaVersion"] = StationCommandRouter.SchemaVersion,
                ["id"] = id,
                ["sessionId"] = sessionId,
                ["type"] = type,
                ["payload"] = payload ?? new JObject(),
            }.ToString(Newtonsoft.Json.Formatting.None);
        }

        [Test]
        public void PreferencesStoreDetectsMissingCacheWritesValidLanguageAndHandlesCorruptFile() {
            Assert.IsFalse(StationPreferencesStore.HasSavedLanguage);
            Assert.IsFalse(StationPreferencesStore.TryReadSavedLanguage(out string initial));
            Assert.AreEqual("", initial);

            // Reject invalid values.
            Assert.IsFalse(StationPreferencesStore.SaveLanguage("fr-FR", syncPlayerPrefs: false));
            Assert.IsFalse(File.Exists(cacheFile));

            // Persist English and verify round-trip.
            Assert.IsTrue(StationPreferencesStore.SaveLanguage("en", syncPlayerPrefs: false));
            Assert.IsTrue(File.Exists(cacheFile));
            Assert.IsTrue(StationPreferencesStore.HasSavedLanguage);
            Assert.IsTrue(StationPreferencesStore.TryReadSavedLanguage(out string readEn));
            Assert.AreEqual("en", readEn);

            // Overwrite with Simplified Chinese.
            Assert.IsTrue(StationPreferencesStore.SaveLanguage("zh-CN", syncPlayerPrefs: false));
            Assert.IsTrue(StationPreferencesStore.TryReadSavedLanguage(out string readZh));
            Assert.AreEqual("zh-CN", readZh);

            // Corrupt JSON falls back safely to unsaved so language selection prompts cleanly.
            File.WriteAllText(cacheFile, "{not-valid-json");
            Assert.IsFalse(StationPreferencesStore.TryReadSavedLanguage(out _));

            // Deleting the cache file returns to first-run state.
            File.Delete(cacheFile);
            Assert.IsFalse(StationPreferencesStore.HasSavedLanguage);
        }

        [Test]
        public void PrefsBridgeCommandsReportFirstRunAndPersistChosenLanguage() {
            host.RegisterCommandHandler(new StationPreferencesCommandHandler());

            var getBefore = JObject.Parse(host.SendForTest(CommandJson("prefs.get", id: "c-get-1")));
            Assert.AreEqual("ack", (string)getBefore["kind"]);
            Assert.IsFalse((bool)getBefore["payload"]["hasSavedLanguage"]);
            Assert.AreEqual("", (string)getBefore["payload"]["language"]);
            Assert.AreEqual(cacheFile, (string)getBefore["payload"]["cachePath"]);

            var badSet = JObject.Parse(host.SendForTest(CommandJson("prefs.setLanguage", new JObject { ["language"] = "de" }, id: "c-bad")));
            Assert.AreEqual("reject", (string)badSet["kind"]);
            Assert.AreEqual("invalid-language", (string)badSet["code"]);

            var setEn = JObject.Parse(host.SendForTest(CommandJson("prefs.setLanguage", new JObject { ["language"] = "en" }, id: "c-set-en")));
            Assert.AreEqual("ack", (string)setEn["kind"]);
            Assert.IsTrue((bool)setEn["payload"]["hasSavedLanguage"]);
            Assert.AreEqual("en", (string)setEn["payload"]["language"]);

            var getAfter = JObject.Parse(host.SendForTest(CommandJson("prefs.get", id: "c-get-2")));
            Assert.AreEqual("ack", (string)getAfter["kind"]);
            Assert.IsTrue((bool)getAfter["payload"]["hasSavedLanguage"]);
            Assert.AreEqual("en", (string)getAfter["payload"]["language"]);
        }

        [Test]
        public void FlythroughProducesSmoothContinuousFinitePosesForAllDemosAndFallback() {
            var fallbackBounds = new Bounds(new Vector3(10f, 20f, -5f), new Vector3(60f, 40f, 20f));
            string[] ids = { "tanwei", "zoo", "tianhe", "custom-station" };
            foreach (string id in ids) {
                var startPose = StationStartScreenFlythrough.Evaluate(id, 0f, fallbackBounds);
                var wrapPose = StationStartScreenFlythrough.Evaluate(
                    id, StationStartScreenFlythrough.DefaultLoopDurationSeconds, fallbackBounds);

                Assert.Less(Vector3.Distance(startPose.Position, wrapPose.Position), 1e-3f,
                    $"closed loop position wrap for {id}");
                Assert.Less(Vector3.Distance(startPose.Target, wrapPose.Target), 1e-3f,
                    $"closed loop target wrap for {id}");

                var prev = startPose;
                for (int step = 1; step <= 72; step++) {
                    float t = step * (StationStartScreenFlythrough.DefaultLoopDurationSeconds / 72f);
                    var pose = StationStartScreenFlythrough.Evaluate(id, t, fallbackBounds);
                    Assert.IsTrue(IsFinite(pose.Position), $"finite position for {id} at t={t}");
                    Assert.IsTrue(IsFinite(pose.Target), $"finite target for {id} at t={t}");
                    Assert.Greater(Vector3.Distance(pose.Position, pose.Target), 12f,
                        $"camera stays safely separated from target for {id} at t={t}");
                    Assert.Less(Vector3.Distance(prev.Position, pose.Position), 45f,
                        $"no sudden camera jump for {id} at t={t}");
                    prev = pose;
                }
            }

            var tanweiView = StationStartScreenFlythrough.RecommendedViewForDemo("tanwei");
            Assert.AreEqual(10, tanweiView.ActiveLevel);
            Assert.IsFalse(tanweiView.HideGround);

            var zooView = StationStartScreenFlythrough.RecommendedViewForDemo("zoo");
            Assert.AreEqual(-15, zooView.ActiveLevel);
            Assert.IsTrue(zooView.HideGround);

            var tianheView = StationStartScreenFlythrough.RecommendedViewForDemo("tianhe");
            Assert.AreEqual(-5, tianheView.ActiveLevel);
            Assert.IsTrue(tianheView.HideGround);
        }

        [Test]
        public void ShowcaseShotsCoverTanweiSouthDayNorthNightAndTianheVideoFlythroughs() {
            var fallbackBounds = new Bounds(new Vector3(10f, 20f, -5f), new Vector3(60f, 40f, 20f));

            // Tanwei day stays focused on the south (-Y) side of the station; night stays on the north (+Y) side.
            for (int i = 0; i <= 20; i++) {
                float t = i * 2f;
                var dayPose = StationStartScreenFlythrough.EvaluateShot("tanwei", StationStartScreenFlythrough.ShotTanweiDay, t, fallbackBounds);
                var nightPose = StationStartScreenFlythrough.EvaluateShot("tanwei", StationStartScreenFlythrough.ShotTanweiNight, t, fallbackBounds);
                Assert.Less(dayPose.Position.y, -20f, $"tanwei-day stays on south (-Y) side at t={t}");
                Assert.Greater(nightPose.Position.y, 40f, $"tanwei-night stays on north (+Y) side at t={t}");
                Assert.IsTrue(IsFinite(dayPose.Position) && IsFinite(nightPose.Position));
            }

            // Tianhe platform flythrough glides along x = -13.55 from y = -54 to y = 12 at fov 58.
            var platStart = StationStartScreenFlythrough.EvaluateShot("tianhe", StationStartScreenFlythrough.ShotTianhePlatform, 0f, fallbackBounds);
            var platEnd = StationStartScreenFlythrough.EvaluateShot("tianhe", StationStartScreenFlythrough.ShotTianhePlatform, 16f, fallbackBounds);
            Assert.AreEqual(-13.55f, platStart.Position.x, 1e-3f);
            Assert.AreEqual(-54f, platStart.Position.y, 1e-3f);
            Assert.AreEqual(-6.8f, platStart.Position.z, 1e-3f);
            Assert.AreEqual(58f, platStart.Fov, 1e-3f);
            Assert.AreEqual(12f, platEnd.Position.y, 1e-3f);
            var platRec = StationStartScreenFlythrough.RecommendedViewForShot("tianhe", StationStartScreenFlythrough.ShotTianhePlatform);
            Assert.AreEqual(-10, platRec.ActiveLevel);
            Assert.IsTrue(platRec.HideGround);
            Assert.IsFalse(platRec.ShowLevels);

            // Tianhe concourse flythrough glides along x = 11.7 from y = -92 to y = -39 at fov 72.
            var concStart = StationStartScreenFlythrough.EvaluateShot("tianhe", StationStartScreenFlythrough.ShotTianheConcourse, 0f, fallbackBounds);
            var concEnd = StationStartScreenFlythrough.EvaluateShot("tianhe", StationStartScreenFlythrough.ShotTianheConcourse, 16f, fallbackBounds);
            Assert.AreEqual(11.7f, concStart.Position.x, 1e-3f);
            Assert.AreEqual(-92f, concStart.Position.y, 1e-3f);
            Assert.AreEqual(-1.8f, concStart.Position.z, 1e-3f);
            Assert.AreEqual(72f, concStart.Fov, 1e-3f);
            Assert.AreEqual(-39f, concEnd.Position.y, 1e-3f);
            var concRec = StationStartScreenFlythrough.RecommendedViewForShot("tianhe", StationStartScreenFlythrough.ShotTianheConcourse);
            Assert.AreEqual(-5, concRec.ActiveLevel);
            Assert.IsFalse(concRec.HideGround);
            Assert.IsFalse(concRec.ShowLevels);

            // Host command applies shotId under HideUi and station.preloadDemo acks cleanly.
            var rig = StationViewFeature.Attach(host);
            Assert.IsTrue(host.NewStation(new JObject { ["name"] = "ShotTest", ["city"] = "guangzhou" }).Accepted);
            var reply = JObject.Parse(host.SendForTest(CommandJson(
                "startScreen.set",
                new JObject { ["active"] = true, ["demoId"] = "tianhe", ["shotId"] = StationStartScreenFlythrough.ShotTianhePlatform },
                id: "c-ss-plat")));
            Assert.AreEqual("ack", (string)reply["kind"]);
            Assert.AreEqual(StationStartScreenFlythrough.ShotTianhePlatform, (string)reply["payload"]["shotId"]);
            Assert.IsTrue(rig.Visibility.State.HideUi);
            Assert.IsTrue(rig.Visibility.State.HideGround);
            Assert.IsFalse(rig.Visibility.State.ShowLevels);

            var preloadReply = JObject.Parse(host.SendForTest(CommandJson(
                "station.preloadDemo",
                new JObject { ["id"] = "missing-demo" },
                id: "c-preload-miss")));
            Assert.AreEqual("ack", (string)preloadReply["kind"]);
            Assert.IsFalse((bool)preloadReply["payload"]["queued"]);

            host.SendForTest(CommandJson("startScreen.set", new JObject { ["active"] = false }, id: "c-ss-plat-off"));
            Assert.IsFalse(rig.Visibility.State.HideUi);
            Assert.IsFalse(rig.Visibility.State.HideGround);
            Assert.IsTrue(rig.Visibility.State.ShowLevels);
        }

        [Test]
        public void ResidentSwapParksOutgoingWorldAndSwapsBackWithoutDisposing() {
            Assert.IsTrue(host.NewStation(new JObject { ["name"] = "StationA", ["city"] = "guangzhou" }).Accepted);
            var worldA = host.Coordinator.World;
            Assert.IsNotNull(worldA);
            Assert.IsTrue(worldA.IsActivated);

            string jsonB = host.SaveDocument().Replace("StationA", "StationB");
            var readB = Metro.Persistence.StationDocumentReader.Read(jsonB, new Metro.Build.StationSource("demo:b", ""));
            var worldB = host.Coordinator.CreateStagedWorld("b", "StationB");
            worldB.Build(readB.Document, readB.Index);
            Assert.IsTrue(worldB.IsBuilt);
            Assert.IsFalse(worldB.IsActivated);

            var residentB = new StationLoadCoordinator.ResidentStationWorld {
                SourceId = "b",
                Read = readB,
                World = worldB,
                CameraBounds = host.Coordinator.ComputeBounds(readB.Index),
            };
            var swapToB = host.Coordinator.SwapToResident(residentB, parkOutgoing: true, out var parkedA);
            Assert.IsTrue(swapToB.Accepted);
            Assert.AreSame(worldB, host.Coordinator.World);
            Assert.IsTrue(worldB.IsActivated);
            Assert.IsNotNull(parkedA);
            Assert.IsTrue(parkedA.IsValid);
            Assert.AreSame(worldA, parkedA.World);
            Assert.IsFalse(worldA.IsActivated);
            Assert.IsFalse(worldA.IsDisposed);

            var swapBackA = host.Coordinator.SwapToResident(parkedA, parkOutgoing: true, out var parkedB);
            Assert.IsTrue(swapBackA.Accepted);
            Assert.AreSame(worldA, host.Coordinator.World);
            Assert.IsTrue(worldA.IsActivated);
            Assert.IsNotNull(parkedB);
            Assert.IsTrue(parkedB.IsValid);
            Assert.AreSame(worldB, parkedB.World);
            Assert.IsFalse(worldB.IsActivated);
            Assert.IsFalse(worldB.IsDisposed);

            parkedB.Dispose();
            Assert.IsTrue(worldB.IsDisposed);
        }

        [Test]
        public void StartScreenCommandTogglesHostStateFlythroughAndViewVisibilityCleanly() {
            var rig = StationViewFeature.Attach(host);
            Assert.IsNotNull(rig);
            Assert.IsTrue(host.NewStation(new JObject { ["name"] = "StartTest", ["city"] = "guangzhou" }).Accepted);

            var enableReply = JObject.Parse(host.SendForTest(CommandJson(
                "startScreen.set",
                new JObject { ["active"] = true, ["demoId"] = "zoo" },
                id: "c-ss-on")));
            Assert.AreEqual("ack", (string)enableReply["kind"]);
            Assert.IsTrue(host.InStartScreen);
            Assert.IsTrue(rig.Flythrough.Active);
            Assert.AreEqual("zoo", rig.Flythrough.DemoId);
            Assert.IsTrue(rig.Visibility.State.HideUi);
            Assert.IsTrue(rig.Visibility.State.HideGround);

            var pos0 = rig.CameraController.State.Position;
            rig.Tick(2.0f);
            var pos1 = rig.CameraController.State.Position;
            Assert.Greater(Vector3.Distance(pos0, pos1), 0.5f, "flythrough advances camera smoothly across ticks");

            var disableReply = JObject.Parse(host.SendForTest(CommandJson(
                "startScreen.set",
                new JObject { ["active"] = false },
                id: "c-ss-off")));
            Assert.AreEqual("ack", (string)disableReply["kind"]);
            Assert.IsFalse(host.InStartScreen);
            Assert.IsFalse(rig.Flythrough.Active);
            Assert.IsFalse(rig.Visibility.State.HideUi);
            Assert.IsFalse(rig.Visibility.State.HideGround);
        }

        [Test]
        public void DesktopPresenterDistinguishesStartScreenRoutesFromDemoAndBenchmarkRoutes() {
            Assert.IsTrue(StationDesktopUiPresenter.IsStartScreenRoute("/game/"));
            Assert.IsTrue(StationDesktopUiPresenter.IsStartScreenRoute("/game/en/"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/zoo"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/en/tanwei"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/benchmark"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/benchmark/en"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/?skipStartScreen=1"));
        }

        [Test]
        public void EditSelectWithEmptyModuleIdClearsSelectionForEscapeFallback() {
            host.RegisterCommandHandler(new StationEditCommandHandler());
            Assert.IsTrue(host.NewStation(new JObject { ["name"] = "SelectClearTest", ["city"] = "guangzhou" }).Accepted);

            StationEditSession.SelectCell(new Metro.Build.StationCellKey(0, 0, 0));
            Assert.AreEqual("cell", StationEditSession.SelectionKind);
            Assert.IsNotEmpty(StationEditSession.SelectionKey);

            var clearReply = JObject.Parse(host.SendForTest(CommandJson(
                "edit.select",
                new JObject { ["moduleId"] = "" },
                id: "c-clear-sel")));
            Assert.AreEqual("ack", (string)clearReply["kind"]);
            Assert.AreEqual("", StationEditSession.SelectionKind);
            Assert.AreEqual("", StationEditSession.SelectionKey);
        }

        [Test]
        public void ResidentSwapRestoresDerivedVisibilityMaterialsBeforePaletteReset() {
            var rig = StationViewFeature.Attach(host);
            Assert.IsNotNull(rig);
            Assert.IsTrue(host.NewStation(new JObject { ["name"] = "StationA", ["city"] = "guangzhou" }).Accepted);
            var worldA = host.Coordinator.World;
            Assert.IsNotNull(worldA);

            // Force non-active storey renderers onto Ghost clones from visibility.palette
            // (mirrors HideUi = false or multi-storey ghosting before parking a resident world).
            rig.Visibility.State.HideUi = false;
            rig.Visibility.State.ShowLevels = true;
            rig.Visibility.State.ActiveLevel = -5;
            rig.Visibility.Apply();

            string jsonB = host.SaveDocument().Replace("StationA", "StationB");
            var readB = Metro.Persistence.StationDocumentReader.Read(jsonB, new Metro.Build.StationSource("demo:b", ""));
            var worldB = host.Coordinator.CreateStagedWorld("b", "StationB");
            worldB.Build(readB.Document, readB.Index);
            var residentB = new StationLoadCoordinator.ResidentStationWorld {
                SourceId = "b",
                Read = readB,
                World = worldB,
                CameraBounds = host.Coordinator.ComputeBounds(readB.Index),
            };

            // Swap A -> B (parking A) then B -> A; RegisterWorld calls ClearRegisteredTargets + ResetMaterials.
            var swapToB = host.Coordinator.SwapToResident(residentB, parkOutgoing: true, out var parkedA);
            Assert.IsTrue(swapToB.Accepted);
            Assert.IsNotNull(parkedA);

            var swapBackA = host.Coordinator.SwapToResident(parkedA, parkOutgoing: true, out var parkedB);
            Assert.IsTrue(swapBackA.Accepted);
            Assert.AreSame(worldA, host.Coordinator.World);

            rig.Visibility.State.HideUi = true;
            rig.Visibility.State.ActiveLevel = 0;
            rig.Visibility.Apply();

            int checkedRenderers = 0;
            foreach (var record in worldA.Records) {
                if (record?.View == null) continue;
                var renderers = record.View.GetComponentsInChildren<Renderer>(true);
                for (int i = 0; i < renderers.Length; i++) {
                    var r = renderers[i];
                    if (!r) continue;
                    var mats = r.sharedMaterials;
                    Assert.IsNotNull(mats, $"Renderer {r.name} lost sharedMaterials after resident swap");
                    for (int m = 0; m < mats.Length; m++) {
                        Assert.IsTrue(mats[m] != null, $"Renderer {r.name}[{m}] has destroyed/null material after resident swap");
                        Assert.IsNotNull(mats[m].shader, $"Renderer {r.name}[{m}] has null shader after resident swap");
                        Assert.AreNotEqual("Hidden/InternalErrorShader", mats[m].shader.name,
                            $"Renderer {r.name}[{m}] fell back to InternalErrorShader after resident swap");
                    }
                    checkedRenderers++;
                }
            }
            Assert.Greater(checkedRenderers, 0, "Expected at least one renderer in StationA to be audited");
            parkedB?.Dispose();
        }

        static bool IsFinite(Vector3 v) =>
            !float.IsNaN(v.x) && !float.IsInfinity(v.x) &&
            !float.IsNaN(v.y) && !float.IsInfinity(v.y) &&
            !float.IsNaN(v.z) && !float.IsInfinity(v.z);
    }
}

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
            Assert.IsTrue(StationDesktopUiPresenter.IsStartScreenRoute("/game/unity/"));
            Assert.IsTrue(StationDesktopUiPresenter.IsStartScreenRoute("/game/unity/en/"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/zoo"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/en/tanwei"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/benchmark"));
            Assert.IsFalse(StationDesktopUiPresenter.IsStartScreenRoute("/game/unity/benchmark/en"));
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

        static bool IsFinite(Vector3 v) =>
            !float.IsNaN(v.x) && !float.IsInfinity(v.x) &&
            !float.IsNaN(v.y) && !float.IsInfinity(v.y) &&
            !float.IsNaN(v.z) && !float.IsInfinity(v.z);
    }
}

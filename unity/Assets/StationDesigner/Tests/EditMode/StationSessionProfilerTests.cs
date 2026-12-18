using System.Collections.Generic;
using Metro.App;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace Metro.Tests.EditMode {
    public sealed class StationSessionProfilerTests {
        [TearDown]
        public void TearDown() {
            StationSessionProfiler.EndSession();
        }

        [Test]
        public void ProfilerIsInertWhenInactiveAndRecordsHoverAndZoneSamplesWhenActive() {
            Assert.IsFalse(StationSessionProfiler.Active);
            StationSessionProfiler.RecordHover("block", false, 12.5, 4.0, 1024, 1);
            StationSessionProfiler.RecordZoneOverlay(8.0, -5, 400, 3, true);
            Assert.AreEqual(0, StationSessionProfiler.DrainHoverSamples().Count);
            Assert.AreEqual(0, StationSessionProfiler.DrainZoneOverlaySamples().Count);

            StationSessionProfiler.BeginSession();
            Assert.IsTrue(StationSessionProfiler.Active);
            StationSessionProfiler.SetContext("zone-map", 1, "drag-paid");
            StationSessionProfiler.RecordHover("zone", true, 15.0, 3.5, 2048, 1);
            StationSessionProfiler.RecordHover("zone", true, 5.0, 1.5, 512, 1);
            StationSessionProfiler.RecordZoneOverlay(22.4, -5, 1200, 6, true);
            StationSessionProfiler.RecordZoneOverlay(0.6, -5, 1200, 6, false);

            var hoverSummary = StationSessionProfiler.SummarizeHoverSamples(StationSessionProfiler.DrainHoverSamples());
            Assert.AreEqual(2, (int)hoverSummary["count"]);
            Assert.AreEqual(15.0, (double)hoverSummary["totalMs"]["max"], 0.01);
            Assert.AreEqual(2048, (long)hoverSummary["maxAllocatedBytes"]);
            Assert.AreEqual("drag-paid", (string)hoverSummary["worst"]["step"]);

            var zoneSummary = StationSessionProfiler.SummarizeZoneOverlaySamples(StationSessionProfiler.DrainZoneOverlaySamples());
            Assert.AreEqual(2, (int)zoneSummary["count"]);
            Assert.AreEqual(22.4, (double)zoneSummary["fullRebuildMs"]["max"], 0.01);
            Assert.AreEqual(0.6, (double)zoneSummary["cachedActivationMs"]["max"], 0.01);
            Assert.AreEqual(1200, (int)zoneSummary["maxZoneCells"]);
        }

        [Test]
        public void DriftAndLeakDetectorFlagsLatencySlowdownAndRetainedObjectGrowth() {
            var checkpoints = new List<JObject> {
                new JObject {
                    ["label"] = "baseline", ["wave"] = 0, ["idleMedianFrameMs"] = 6.0,
                    ["memoryMb"] = new JObject { ["totalUsed"] = 1000.0 },
                    ["unityObjects"] = new JObject { ["meshes"] = 500, ["materials"] = 200, ["textures2D"] = 100, ["renderTextures"] = 4, ["gameObjects"] = 1000 },
                },
                new JObject {
                    ["label"] = "wave-1", ["wave"] = 1, ["probeP50Ms"] = 30.0, ["idleMedianFrameMs"] = 6.2,
                    ["memoryMb"] = new JObject { ["totalUsed"] = 1050.0 },
                    ["unityObjects"] = new JObject { ["meshes"] = 520, ["materials"] = 210, ["textures2D"] = 100, ["renderTextures"] = 4, ["gameObjects"] = 1010 },
                },
                new JObject {
                    ["label"] = "wave-4", ["wave"] = 4, ["probeP50Ms"] = 54.0, ["idleMedianFrameMs"] = 9.0,
                    ["memoryMb"] = new JObject { ["totalUsed"] = 1220.0 },
                    ["unityObjects"] = new JObject { ["meshes"] = 700, ["materials"] = 310, ["textures2D"] = 102, ["renderTextures"] = 16, ["gameObjects"] = 1100 },
                },
                new JObject {
                    ["label"] = "post-cleanup", ["wave"] = 5, ["idleMedianFrameMs"] = 8.5,
                    ["memoryMb"] = new JObject { ["totalUsed"] = 1180.0 },
                    ["unityObjects"] = new JObject { ["meshes"] = 680, ["materials"] = 305, ["textures2D"] = 102, ["renderTextures"] = 16, ["gameObjects"] = 1050 },
                },
            };

            var summary = StationSessionProfiler.BuildDriftAndLeakSummary(checkpoints);
            Assert.IsTrue((bool)summary["slowdownDetected"]);
            Assert.IsTrue((bool)summary["leakSuspected"]);
            Assert.Greater((double)summary["latencyDriftRatio"], 1.5);
            Assert.AreEqual(180, (int)summary["unityObjectDeltas"]["meshes"]);
            Assert.AreEqual(105, (int)summary["unityObjectDeltas"]["materials"]);
            Assert.AreEqual(12, (int)summary["unityObjectDeltas"]["renderTextures"]);
            Assert.Greater(((JArray)summary["findings"]).Count, 0);
        }

        [Test]
        public void SessionBenchmarkExpandsDefaultExtendedAndAllScenarioAliases() {
            var def = StationSessionBenchmark.ExpandScenarioArgs(null);
            CollectionAssert.AreEqual(StationSessionBenchmark.DefaultScenarios, def);

            var ext = StationSessionBenchmark.ExpandScenarioArgs("extended");
            CollectionAssert.AreEqual(StationSessionBenchmark.ExtendedScenarios, ext);
            CollectionAssert.Contains(ext, "backdrop-orbit");
            CollectionAssert.Contains(ext, "time-scrub");
            CollectionAssert.Contains(ext, "night-rush-edit");
            CollectionAssert.Contains(ext, "outdoor-brushes");
            CollectionAssert.Contains(ext, "floors-commit");
            CollectionAssert.Contains(ext, "lod-switch");
            CollectionAssert.Contains(ext, "start-flythrough");

            var all = StationSessionBenchmark.ExpandScenarioArgs("all");
            Assert.AreEqual(StationSessionBenchmark.DefaultScenarios.Length + StationSessionBenchmark.ExtendedScenarios.Length, all.Length);
        }
    }
}

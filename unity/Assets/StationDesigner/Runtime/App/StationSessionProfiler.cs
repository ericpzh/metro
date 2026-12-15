using System;
using System.Collections.Generic;
using System.Diagnostics;
using Metro.Build;
using Newtonsoft.Json.Linq;
using Unity.Profiling;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Opt-in session-wide latency, hover/preview, zone-overlay, rapid-burst, and
    /// memory/object-leak profiler for realistic Tianhe Park player-session benchmarks
    /// (<see cref="StationSessionBenchmark"/>). Completely inert (zero allocations/hooks)
    /// when <see cref="Active"/> is false.
    /// </summary>
    public static class StationSessionProfiler {
        static readonly double TicksToMs = 1000.0 / Stopwatch.Frequency;

        public readonly struct HoverSample {
            public readonly string Scenario;
            public readonly int Wave;
            public readonly string Step;
            public readonly string Tool;
            public readonly bool IsDrag;
            public readonly double TotalMs;
            public readonly double PickMs;
            public readonly double AimAndPreviewMs;
            public readonly long AllocatedBytes;
            public readonly int PickCount;

            public HoverSample(
                string scenario, int wave, string step, string tool, bool isDrag,
                double totalMs, double pickMs, long allocatedBytes, int pickCount) {
                Scenario = scenario;
                Wave = wave;
                Step = step;
                Tool = tool;
                IsDrag = isDrag;
                TotalMs = totalMs;
                PickMs = pickMs;
                AimAndPreviewMs = Math.Max(0.0, totalMs - pickMs);
                AllocatedBytes = allocatedBytes;
                PickCount = pickCount;
            }
        }

        public readonly struct ZoneOverlaySample {
            public readonly string Scenario;
            public readonly int Wave;
            public readonly string Step;
            public readonly double Milliseconds;
            public readonly int Band;
            public readonly int CellCount;
            public readonly int LabelCount;
            public readonly bool FullRebuild;

            public ZoneOverlaySample(
                string scenario, int wave, string step,
                double ms, int band, int cellCount, int labelCount, bool fullRebuild) {
                Scenario = scenario;
                Wave = wave;
                Step = step;
                Milliseconds = ms;
                Band = band;
                CellCount = cellCount;
                LabelCount = labelCount;
                FullRebuild = fullRebuild;
            }
        }

        static readonly List<HoverSample> hoverSamples = new List<HoverSample>(1024);
        static readonly List<ZoneOverlaySample> zoneSamples = new List<ZoneOverlaySample>(128);
        static readonly Dictionary<string, int> pointerDropReasons = new Dictionary<string, int>(16, StringComparer.Ordinal);

        static string currentScenario = "";
        static int currentWave;
        static string currentStep = "";
        static long eventPickTicks;

        static ProfilerRecorder totalUsedMem;
        static ProfilerRecorder gcUsedMem;
        static ProfilerRecorder gcReservedMem;
        static ProfilerRecorder meshMem;
        static ProfilerRecorder textureMem;
        static ProfilerRecorder gfxDriverMem;
        static bool recordersActive;

        public static bool Active { get; private set; }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() {
            EndSession();
        }

        public static void BeginSession() {
            DisposeRecorders();
            hoverSamples.Clear();
            zoneSamples.Clear();
            pointerDropReasons.Clear();
            currentScenario = "";
            currentWave = 0;
            currentStep = "";
            eventPickTicks = 0;
            Active = true;
            StartRecorders();
        }

        public static void EndSession() {
            Active = false;
            currentScenario = "";
            currentWave = 0;
            currentStep = "";
            eventPickTicks = 0;
            hoverSamples.Clear();
            zoneSamples.Clear();
            DisposeRecorders();
        }

        public static void SetContext(string scenario, int wave, string step) {
            currentScenario = scenario ?? "";
            currentWave = wave;
            currentStep = step ?? "";
        }

        public static void ResetEventPickTicks() {
            eventPickTicks = 0;
        }

        public static void RecordPickTicks(long ticks) {
            if (!Active) return;
            eventPickTicks += ticks;
        }

        public static double ConsumeEventPickMs() {
            long t = eventPickTicks;
            eventPickTicks = 0;
            return t * TicksToMs;
        }

        public static void RecordHover(string tool, bool isDrag, double totalMs, double pickMs, long allocatedBytes, int pickCount) {
            if (!Active) return;
            if (hoverSamples.Count >= 16384) return;
            hoverSamples.Add(new HoverSample(
                currentScenario, currentWave, currentStep, tool ?? "", isDrag,
                totalMs, pickMs, allocatedBytes, pickCount));
        }

        public static void RecordZoneOverlay(double ms, int band, int cellCount, int labelCount, bool fullRebuild) {
            if (!Active) return;
            if (zoneSamples.Count >= 4096) return;
            zoneSamples.Add(new ZoneOverlaySample(
                currentScenario, currentWave, currentStep,
                ms, band, cellCount, labelCount, fullRebuild));
        }

        public static List<HoverSample> DrainHoverSamples(bool clear = true) {
            var copy = new List<HoverSample>(hoverSamples);
            if (clear) hoverSamples.Clear();
            return copy;
        }

        public static List<ZoneOverlaySample> DrainZoneOverlaySamples(bool clear = true) {
            var copy = new List<ZoneOverlaySample>(zoneSamples);
            if (clear) zoneSamples.Clear();
            return copy;
        }

        public static void RecordPointerDrop(string commandType, string reason) {
            if (!Active) return;
            string key = string.IsNullOrEmpty(reason) ? (commandType ?? "drop") : $"{commandType}:{reason}";
            pointerDropReasons.TryGetValue(key, out int prev);
            pointerDropReasons[key] = prev + 1;
        }

        public static JObject DrainPointerDropsJson(bool clear = true) {
            var obj = new JObject();
            foreach (var kv in pointerDropReasons) obj[kv.Key] = kv.Value;
            if (clear) pointerDropReasons.Clear();
            return obj;
        }

        static void StartRecorders() {
            try { totalUsedMem = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "Total Used Memory"); } catch { }
            try { gcUsedMem = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Used Memory"); } catch { }
            try { gcReservedMem = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Reserved Memory"); } catch { }
            try { meshMem = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "Mesh Memory"); } catch { }
            try { textureMem = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "Texture Memory"); } catch { }
            try { gfxDriverMem = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GfxDriver Memory"); } catch { }
            recordersActive = true;
        }

        static void DisposeRecorders() {
            if (!recordersActive) return;
            recordersActive = false;
            try { if (totalUsedMem.Valid) totalUsedMem.Dispose(); } catch { }
            try { if (gcUsedMem.Valid) gcUsedMem.Dispose(); } catch { }
            try { if (gcReservedMem.Valid) gcReservedMem.Dispose(); } catch { }
            try { if (meshMem.Valid) meshMem.Dispose(); } catch { }
            try { if (textureMem.Valid) textureMem.Dispose(); } catch { }
            try { if (gfxDriverMem.Valid) gfxDriverMem.Dispose(); } catch { }
            totalUsedMem = default;
            gcUsedMem = default;
            gcReservedMem = default;
            meshMem = default;
            textureMem = default;
            gfxDriverMem = default;
        }

        static double? RecorderMb(ProfilerRecorder r) {
            if (!r.Valid) return null;
            long v = r.LastValue;
            return v >= 0 ? Math.Round(v / (1024.0 * 1024.0), 2) : (double?)null;
        }

        /// <summary>
        /// Capture a memory, GC, live Unity object count, and document state checkpoint.
        /// Call only at checkpoint boundaries outside timed interactive edits.
        /// </summary>
        public static JObject TakeCheckpoint(
            string label,
            StationGameHost host,
            int wave,
            double? idleMedianFrameMs = null,
            double? idleOnePercentLowFps = null,
            double? probeP50Ms = null,
            double? probeP95Ms = null) {
            int meshCount = Resources.FindObjectsOfTypeAll<Mesh>().Length;
            int materialCount = Resources.FindObjectsOfTypeAll<Material>().Length;
            int texture2DCount = Resources.FindObjectsOfTypeAll<Texture2D>().Length;
            int rtCount = Resources.FindObjectsOfTypeAll<RenderTexture>().Length;
            int goCount = Resources.FindObjectsOfTypeAll<GameObject>().Length;

            var cp = new JObject {
                ["label"] = label ?? "",
                ["wave"] = wave,
                ["atRealtimeSec"] = Math.Round(Time.realtimeSinceStartupAsDouble, 2),
                ["document"] = new JObject {
                    ["revision"] = host != null ? host.CurrentRevision : 0,
                    ["cells"] = host?.Document?.Cells?.Count ?? 0,
                    ["modules"] = host?.Document?.Modules?.Count ?? 0,
                },
                ["memoryMb"] = new JObject {
                    ["totalUsed"] = RecorderMb(totalUsedMem),
                    ["gcUsed"] = RecorderMb(gcUsedMem),
                    ["gcReserved"] = RecorderMb(gcReservedMem),
                    ["managedHeap"] = Math.Round(GC.GetTotalMemory(false) / (1024.0 * 1024.0), 2),
                    ["mesh"] = RecorderMb(meshMem),
                    ["texture"] = RecorderMb(textureMem),
                    ["gfxDriver"] = RecorderMb(gfxDriverMem),
                },
                ["gc"] = new JObject {
                    ["gen0"] = GC.CollectionCount(0),
                    ["gen1"] = GC.CollectionCount(1),
                    ["gen2"] = GC.CollectionCount(2),
                },
                ["unityObjects"] = new JObject {
                    ["meshes"] = meshCount,
                    ["materials"] = materialCount,
                    ["textures2D"] = texture2DCount,
                    ["renderTextures"] = rtCount,
                    ["gameObjects"] = goCount,
                },
            };
            if (idleMedianFrameMs.HasValue) cp["idleMedianFrameMs"] = Math.Round(idleMedianFrameMs.Value, 3);
            if (idleOnePercentLowFps.HasValue) cp["idleOnePercentLowFps"] = Math.Round(idleOnePercentLowFps.Value, 1);
            if (probeP50Ms.HasValue) cp["probeP50Ms"] = Math.Round(probeP50Ms.Value, 3);
            if (probeP95Ms.HasValue) cp["probeP95Ms"] = Math.Round(probeP95Ms.Value, 3);
            return cp;
        }

        public static JObject SummarizeValues(List<double> values) {
            if (values == null || values.Count == 0) {
                return new JObject { ["count"] = 0 };
            }
            double first = values[0];
            double sum = 0;
            for (int i = 0; i < values.Count; i++) sum += values[i];
            var sorted = new List<double>(values);
            sorted.Sort();
            int n = sorted.Count;
            double At(double q) => sorted[Math.Min(n - 1, Math.Max(0, (int)Math.Ceiling(n * q) - 1))];
            return new JObject {
                ["count"] = n,
                ["first"] = Math.Round(first, 3),
                ["mean"] = Math.Round(sum / n, 3),
                ["p50"] = Math.Round(sorted[n / 2], 3),
                ["p90"] = Math.Round(At(0.90), 3),
                ["p95"] = Math.Round(At(0.95), 3),
                ["max"] = Math.Round(sorted[n - 1], 3),
            };
        }

        public static JObject SummarizeHoverSamples(IReadOnlyList<HoverSample> samples) {
            var allTotal = new List<double>(samples.Count);
            var allPick = new List<double>(samples.Count);
            var allPreview = new List<double>(samples.Count);
            var dragTotal = new List<double>();
            long maxAlloc = 0;
            double worstMs = -1;
            HoverSample worst = default;
            for (int i = 0; i < samples.Count; i++) {
                var s = samples[i];
                allTotal.Add(s.TotalMs);
                allPick.Add(s.PickMs);
                allPreview.Add(s.AimAndPreviewMs);
                if (s.IsDrag) dragTotal.Add(s.TotalMs);
                if (s.AllocatedBytes > maxAlloc) maxAlloc = s.AllocatedBytes;
                if (s.TotalMs > worstMs) {
                    worstMs = s.TotalMs;
                    worst = s;
                }
            }
            var obj = new JObject {
                ["count"] = samples.Count,
                ["totalMs"] = SummarizeValues(allTotal),
                ["pickMs"] = SummarizeValues(allPick),
                ["aimAndPreviewMs"] = SummarizeValues(allPreview),
                ["dragPreviewMs"] = SummarizeValues(dragTotal),
                ["maxAllocatedBytes"] = maxAlloc,
            };
            if (samples.Count > 0) {
                obj["worst"] = new JObject {
                    ["scenario"] = worst.Scenario,
                    ["wave"] = worst.Wave,
                    ["step"] = worst.Step,
                    ["tool"] = worst.Tool,
                    ["isDrag"] = worst.IsDrag,
                    ["totalMs"] = Math.Round(worst.TotalMs, 3),
                    ["pickMs"] = Math.Round(worst.PickMs, 3),
                    ["aimAndPreviewMs"] = Math.Round(worst.AimAndPreviewMs, 3),
                    ["allocatedBytes"] = worst.AllocatedBytes,
                };
            }
            return obj;
        }

        public static JObject SummarizeZoneOverlaySamples(IReadOnlyList<ZoneOverlaySample> samples) {
            var fullMs = new List<double>();
            var cachedMs = new List<double>();
            int maxCells = 0, maxLabels = 0;
            for (int i = 0; i < samples.Count; i++) {
                var s = samples[i];
                if (s.FullRebuild) fullMs.Add(s.Milliseconds);
                else cachedMs.Add(s.Milliseconds);
                if (s.CellCount > maxCells) maxCells = s.CellCount;
                if (s.LabelCount > maxLabels) maxLabels = s.LabelCount;
            }
            return new JObject {
                ["count"] = samples.Count,
                ["fullRebuildMs"] = SummarizeValues(fullMs),
                ["cachedActivationMs"] = SummarizeValues(cachedMs),
                ["maxZoneCells"] = maxCells,
                ["maxZoneLabels"] = maxLabels,
            };
        }

        public static JObject BuildDriftAndLeakSummary(IReadOnlyList<JObject> checkpoints) {
            var result = new JObject {
                ["checkpointsCount"] = checkpoints?.Count ?? 0,
                ["slowdownDetected"] = false,
                ["leakSuspected"] = false,
            };
            var findings = new JArray();
            result["findings"] = findings;
            if (checkpoints == null || checkpoints.Count < 2) return result;

            JObject baseline = checkpoints[0];
            JObject firstWave = null;
            JObject lastWave = null;
            JObject postCleanup = null;
            var waveProbes = new List<(int wave, double p50)>();
            foreach (var cp in checkpoints) {
                string label = (string)cp["label"] ?? "";
                int w = (int?)cp["wave"] ?? 0;
                if (w > 0) {
                    if (firstWave == null) firstWave = cp;
                    lastWave = cp;
                    if (cp["probeP50Ms"] != null && cp["probeP50Ms"].Type != JTokenType.Null) {
                        waveProbes.Add((w, (double)cp["probeP50Ms"]));
                    }
                }
                if (label.IndexOf("post-cleanup", StringComparison.OrdinalIgnoreCase) >= 0) {
                    postCleanup = cp;
                }
            }

            if (waveProbes.Count >= 2) {
                double firstP50 = waveProbes[0].p50;
                double lastP50 = waveProbes[waveProbes.Count - 1].p50;
                double ratio = firstP50 > 0.001 ? lastP50 / firstP50 : 1.0;
                // Simple linear slope (ms per wave):
                double meanX = 0, meanY = 0;
                foreach (var p in waveProbes) { meanX += p.wave; meanY += p.p50; }
                meanX /= waveProbes.Count;
                meanY /= waveProbes.Count;
                double num = 0, den = 0;
                foreach (var p in waveProbes) {
                    num += (p.wave - meanX) * (p.p50 - meanY);
                    den += (p.wave - meanX) * (p.wave - meanX);
                }
                double slopePerWave = den > 1e-9 ? num / den : 0.0;
                result["firstWaveProbeP50Ms"] = Math.Round(firstP50, 3);
                result["lastWaveProbeP50Ms"] = Math.Round(lastP50, 3);
                result["latencyDriftRatio"] = Math.Round(ratio, 3);
                result["latencySlopeMsPerWave"] = Math.Round(slopePerWave, 3);
                if (ratio >= 1.25 && lastP50 - firstP50 >= 5.0) {
                    result["slowdownDetected"] = true;
                    findings.Add($"Probe P50 latency drifted {ratio:F2}x ({firstP50:F1} ms -> {lastP50:F1} ms, slope {slopePerWave:+0.00;-0.00} ms/wave).");
                }
            }

            if (firstWave != null && lastWave != null && firstWave != lastWave) {
                double? fIdle = (double?)firstWave["idleMedianFrameMs"];
                double? lIdle = (double?)lastWave["idleMedianFrameMs"];
                if (fIdle.HasValue && lIdle.HasValue && fIdle.Value > 0.001) {
                    double idleRatio = lIdle.Value / fIdle.Value;
                    result["idleFrameDriftRatio"] = Math.Round(idleRatio, 3);
                    if (idleRatio >= 1.25 && lIdle.Value - fIdle.Value >= 1.5) {
                        result["slowdownDetected"] = true;
                        findings.Add($"Idle frame time drifted {idleRatio:F2}x ({fIdle.Value:F2} ms -> {lIdle.Value:F2} ms).");
                    }
                }
            }

            JObject compareEnd = postCleanup ?? lastWave ?? checkpoints[checkpoints.Count - 1];
            double? baseMem = (double?)baseline["memoryMb"]?["totalUsed"];
            double? endMem = (double?)compareEnd["memoryMb"]?["totalUsed"];
            if (baseMem.HasValue && endMem.HasValue) {
                double deltaMb = Math.Round(endMem.Value - baseMem.Value, 2);
                result["totalUsedMemoryDeltaMb"] = deltaMb;
                if (postCleanup != null && deltaMb >= 120.0) {
                    result["leakSuspected"] = true;
                    findings.Add($"Total Used Memory remained +{deltaMb:F1} MB above baseline after cleanup ({baseMem.Value:F1} -> {endMem.Value:F1} MB).");
                }
            }

            var objDeltas = new JObject();
            string[] objKeys = { "meshes", "materials", "textures2D", "renderTextures", "gameObjects" };
            int[] thresholds = { 150, 80, 40, 8, 250 };
            for (int i = 0; i < objKeys.Length; i++) {
                string k = objKeys[i];
                int bVal = (int?)baseline["unityObjects"]?[k] ?? 0;
                int eVal = (int?)compareEnd["unityObjects"]?[k] ?? 0;
                int delta = eVal - bVal;
                objDeltas[k] = delta;
                if (postCleanup != null && delta >= thresholds[i]) {
                    result["leakSuspected"] = true;
                    findings.Add($"Unity {k} count grew by +{delta} ({bVal} -> {eVal}) after undo/cleanup.");
                }
            }
            result["unityObjectDeltas"] = objDeltas;
            return result;
        }
    }
}

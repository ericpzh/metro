using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using Metro.Build;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App {
    /// <summary>
    /// Opt-in standalone Windows player realistic session benchmark
    /// (<c>MetroStation.exe -metroSessionBenchOut &lt;report.json&gt;</c>).
    /// Runs stateful, high-volume Tianhe Park building sessions through real synthetic
    /// mouse/wheel/keyboard input (<see cref="StationDesktopUiPresenter"/> + WebView2 React UI):
    /// 10 clicks/sec rapid placement bursts, multi-storey building, Zone Map &amp; zone painting,
    /// live rush-hour editing, and multi-wave soak/leak/drift detection.
    /// Completely inert (zero allocations/hooks) unless <c>-metroSessionBenchOut</c> is passed.
    /// </summary>
    public sealed class StationSessionBenchmark : MonoBehaviour {
        static readonly double TicksToMs = 1000.0 / Stopwatch.Frequency;

        public static readonly string[] DefaultScenarios = {
            "rapid-burst", "heavy-build", "preview-pan-drag", "zone-map", "live-rush-build", "soak-leak",
        };
        public static readonly string[] ExtendedScenarios = {
            "backdrop-orbit", "time-scrub", "night-rush-edit", "outdoor-brushes", "floors-commit", "lod-switch", "start-flythrough",
        };

        public static string[] ExpandScenarioArgs(string raw) {
            if (string.IsNullOrWhiteSpace(raw)) return (string[])DefaultScenarios.Clone();
            var list = new List<string>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            void AddOne(string name) {
                if (seen.Add(name)) list.Add(name);
            }
            foreach (var token in raw.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries)) {
                string s = token.Trim().ToLowerInvariant();
                if (s == "default") {
                    foreach (var d in DefaultScenarios) AddOne(d);
                } else if (s == "extended") {
                    foreach (var e in ExtendedScenarios) AddOne(e);
                } else if (s == "all") {
                    foreach (var d in DefaultScenarios) AddOne(d);
                    foreach (var e in ExtendedScenarios) AddOne(e);
                } else {
                    AddOne(s);
                }
            }
            return list.Count > 0 ? list.ToArray() : (string[])DefaultScenarios.Clone();
        }

        string reportPath = "";
        string targetDemo = "tianhe";
        string[] targetScenarios = (string[])DefaultScenarios.Clone();
        int soakWaves = 6;
        double startupWaitMs;
        double initialOpenDemoMs;

        readonly List<double> scenarioFrameMs = new List<double>(4096);
        bool measuringFrames;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Bootstrap() {
            if (!Application.isPlaying) return;
            var args = Environment.GetCommandLineArgs();
            int outIdx = Array.IndexOf(args, "-metroSessionBenchOut");
            if (outIdx < 0 || outIdx + 1 >= args.Length) return;

            string outPath = Path.GetFullPath(args[outIdx + 1]);
            string demo = "tianhe";
            int demoIdx = Array.IndexOf(args, "-metroSessionDemo");
            if (demoIdx >= 0 && demoIdx + 1 < args.Length && !string.IsNullOrWhiteSpace(args[demoIdx + 1])) {
                demo = args[demoIdx + 1].Trim().ToLowerInvariant();
            }

            string[] scenarios = (string[])DefaultScenarios.Clone();
            int scenIdx = Array.IndexOf(args, "-metroSessionScenarios");
            if (scenIdx >= 0 && scenIdx + 1 < args.Length && !string.IsNullOrWhiteSpace(args[scenIdx + 1])) {
                scenarios = ExpandScenarioArgs(args[scenIdx + 1]);
            }

            int waves = 6;
            int waveIdx = Array.IndexOf(args, "-metroSessionWaves");
            if (waveIdx >= 0 && waveIdx + 1 < args.Length && int.TryParse(args[waveIdx + 1], out int parsedWaves)) {
                waves = Math.Max(2, Math.Min(20, parsedWaves));
            }

            Application.runInBackground = true;
            QualitySettings.vSyncCount = 0;
            Application.targetFrameRate = -1;
            if (!Application.isEditor) {
                Screen.SetResolution(1600, 900, FullScreenMode.Windowed);
            }

            var go = new GameObject("StationSessionBenchmark") { hideFlags = HideFlags.DontSave };
            DontDestroyOnLoad(go);
            var runner = go.AddComponent<StationSessionBenchmark>();
            runner.reportPath = outPath;
            runner.targetDemo = demo;
            runner.targetScenarios = scenarios;
            runner.soakWaves = waves;
        }

        void Update() {
            if (measuringFrames) {
                scenarioFrameMs.Add(Time.unscaledDeltaTime * 1000.0);
            }
        }

        IEnumerator Start() {
            int exitCode = 0;
            var rootReport = new JObject {
                ["schemaVersion"] = 1,
                ["benchmarkKind"] = "player-session",
                ["demo"] = targetDemo,
                ["platform"] = Application.platform.ToString(),
                ["unityVersion"] = Application.unityVersion,
                ["startedAtUtc"] = DateTimeOffset.UtcNow.ToString("O"),
            };

            var enumerator = RunSuiteCoroutine(rootReport);
            var stack = new Stack<IEnumerator>();
            stack.Push(enumerator);
            bool suiteFailed = false;
            while (stack.Count > 0) {
                var cur = stack.Peek();
                bool moved;
                object yielded = null;
                try {
                    moved = cur.MoveNext();
                    if (moved) yielded = cur.Current;
                } catch (Exception ex) {
                    UnityEngine.Debug.LogException(ex);
                    rootReport["status"] = "failed";
                    rootReport["error"] = ex.ToString();
                    exitCode = 1;
                    suiteFailed = true;
                    break;
                }
                if (!moved) {
                    stack.Pop();
                    continue;
                }
                if (yielded is IEnumerator sub) {
                    stack.Push(sub);
                } else {
                    yield return yielded;
                }
            }
            if (!suiteFailed) {
                rootReport["status"] = "completed";
            }

            rootReport["finishedAtUtc"] = DateTimeOffset.UtcNow.ToString("O");
            try {
                var dir = Path.GetDirectoryName(reportPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                File.WriteAllText(reportPath, rootReport.ToString(Formatting.Indented));
            } catch (Exception writeEx) {
                UnityEngine.Debug.LogException(writeEx);
                exitCode = 2;
            }

            StationSessionProfiler.EndSession();
            StationEditProfileCommandHandler.SetActive(false);
            if (StationDesktopUiPresenter.Active != null) {
                try { Destroy(StationDesktopUiPresenter.Active.gameObject); } catch { }
            }
            yield return null;
            yield return null;
            Application.Quit(exitCode);
            if (!Application.isEditor) {
                try { Process.GetCurrentProcess().Kill(); } catch { }
            }
        }

        IEnumerator RunSuiteCoroutine(JObject report) {
            long startupT0 = Stopwatch.GetTimestamp();
            StationGameHost host = null;
            float waitHost = 0f;
            while ((host = FindAnyObjectByType<StationGameHost>()) == null && waitHost < 30f) {
                waitHost += Time.unscaledDeltaTime;
                yield return null;
            }
            if (host == null) throw new InvalidOperationException("StationGameHost not found in scene.");

            float waitUi = 0f;
            while ((StationDesktopUiPresenter.Active == null || !StationDesktopUiPresenter.Active.IsWebReady || !host.IsLoaded) && waitUi < 30f) {
                waitUi += Time.unscaledDeltaTime;
                yield return null;
            }
            if (StationDesktopUiPresenter.Active == null || !StationDesktopUiPresenter.Active.IsWebReady || !host.IsLoaded) {
                throw new InvalidOperationException("Startup did not finish within 30s.");
            }
            startupWaitMs = (Stopwatch.GetTimestamp() - startupT0) * TicksToMs;

            for (int f = 0; f < 30; f++) yield return null;
            StationDesktopUiPresenter.Active.SuppressPhysicalInput = true;

            CaptureEnvironment(report);

            StationSessionProfiler.BeginSession();
            StationEditProfileCommandHandler.SetActive(true);
            StationEditProfileCommandHandler.DrainSamplesJson(clear: true);

            // Open target demo once and settle cold open:
            long openT0 = Stopwatch.GetTimestamp();
            yield return OpenAndSettleDemoCoroutine(host, targetDemo);
            initialOpenDemoMs = (Stopwatch.GetTimestamp() - openT0) * TicksToMs;
            report["startupWaitMs"] = Math.Round(startupWaitMs, 1);
            report["initialOpenDemoMs"] = Math.Round(initialOpenDemoMs, 1);

            report["sourceHash"] = host.CurrentSourceHash;
            report["initialCells"] = host.Document.Cells.Count;
            report["initialModules"] = host.Document.Modules.Count;

            var scenarioReports = new JObject();
            report["scenarios"] = scenarioReports;
            var allCommitRecords = new List<JObject>();
            var allBurstRecords = new List<JObject>();
            var allHoverSummaries = new List<JObject>();
            var allZoneSummaries = new List<JObject>();

            for (int i = 0; i < targetScenarios.Length; i++) {
                string scenario = targetScenarios[i];
                // Re-open clean Tianhe before each standalone scenario so scenarios stay comparable
                // while accumulating edits WITHIN each scenario:
                if (i > 0) {
                    yield return OpenAndSettleDemoCoroutine(host, targetDemo);
                }

                var sOut = new JObject { ["scenario"] = scenario };
                scenarioReports[scenario] = sOut;
                UnityEngine.Debug.Log($"[SessionBenchmark] Starting scenario '{scenario}' (rev={host.CurrentRevision}, cells={host.Document.Cells.Count}, modules={host.Document.Modules.Count})");
                StationSessionProfiler.SetContext(scenario, 0, "start");
                StationSessionProfiler.DrainHoverSamples(clear: true);
                StationSessionProfiler.DrainZoneOverlaySamples(clear: true);
                StationSessionProfiler.DrainPointerDropsJson(clear: true);
                StationEditProfileCommandHandler.DrainSamplesJson(clear: true);

                scenarioFrameMs.Clear();
                measuringFrames = true;

                switch (scenario) {
                    case "rapid-burst":
                        yield return RunRapidBurstScenario(host, sOut, allCommitRecords, allBurstRecords);
                        break;
                    case "heavy-build":
                        yield return RunHeavyBuildScenario(host, sOut, allCommitRecords);
                        break;
                    case "preview-pan-drag":
                        yield return RunPreviewPanDragScenario(host, sOut, allCommitRecords);
                        break;
                    case "zone-map":
                        yield return RunZoneMapScenario(host, sOut, allCommitRecords);
                        break;
                    case "live-rush-build":
                        yield return RunLiveRushBuildScenario(host, sOut, allCommitRecords, allBurstRecords);
                        break;
                    case "soak-leak":
                        yield return RunSoakLeakScenario(host, sOut, allCommitRecords, allBurstRecords);
                        break;
                    case "backdrop-orbit":
                        yield return RunBackdropOrbitScenario(host, sOut, allCommitRecords);
                        break;
                    case "time-scrub":
                        yield return RunTimeScrubScenario(host, sOut);
                        break;
                    case "night-rush-edit":
                        yield return RunNightRushEditScenario(host, sOut, allCommitRecords, allBurstRecords);
                        break;
                    case "outdoor-brushes":
                        yield return RunOutdoorBrushesScenario(host, sOut, allCommitRecords);
                        break;
                    case "floors-commit":
                        yield return RunFloorsCommitScenario(host, sOut, allCommitRecords);
                        break;
                    case "lod-switch":
                        yield return RunLodSwitchScenario(host, sOut);
                        break;
                    case "start-flythrough":
                        yield return RunStartFlythroughScenario(host, sOut);
                        break;
                    default:
                        sOut["skipped"] = true;
                        sOut["reason"] = "unknown-scenario";
                        break;
                }

                measuringFrames = false;
                var hoverSummary = StationSessionProfiler.SummarizeHoverSamples(StationSessionProfiler.DrainHoverSamples(clear: true));
                var zoneSummary = StationSessionProfiler.SummarizeZoneOverlaySamples(StationSessionProfiler.DrainZoneOverlaySamples(clear: true));
                sOut["hoverSummary"] = hoverSummary;
                sOut["zoneOverlaySummary"] = zoneSummary;
                sOut["framePacingMs"] = SummarizeFrames(scenarioFrameMs);
                allHoverSummaries.Add(hoverSummary);
                allZoneSummaries.Add(zoneSummary);
                UnityEngine.Debug.Log($"[SessionBenchmark] Completed scenario '{scenario}' (rev={host.CurrentRevision}, frames={scenarioFrameMs.Count})");
            }

            report["overallSummary"] = BuildOverallSummary(allCommitRecords, allBurstRecords);

            StationSessionProfiler.EndSession();
            StationEditProfileCommandHandler.SetActive(false);
            if (StationDesktopUiPresenter.Active != null) {
                StationDesktopUiPresenter.Active.SuppressPhysicalInput = false;
            }
        }

        static void CaptureEnvironment(JObject report) {
            var playerArtifacts = new JObject();
            try {
                string exePath = Process.GetCurrentProcess().MainModule?.FileName;
                if (!string.IsNullOrEmpty(exePath) && File.Exists(exePath)) {
                    using var sha = SHA256.Create();
                    using var fs = File.OpenRead(exePath);
                    playerArtifacts["executable"] = exePath;
                    playerArtifacts["bytes"] = fs.Length;
                    playerArtifacts["sha256"] = BitConverter.ToString(sha.ComputeHash(fs)).Replace("-", "").ToLowerInvariant();
                }
            } catch { }
            report["playerArtifacts"] = playerArtifacts;
            report["environment"] = new JObject {
                ["os"] = SystemInfo.operatingSystem,
                ["cpu"] = SystemInfo.processorType,
                ["cpuLogicalCores"] = SystemInfo.processorCount,
                ["ramMb"] = SystemInfo.systemMemorySize,
                ["gpu"] = SystemInfo.graphicsDeviceName,
                ["gpuApi"] = SystemInfo.graphicsDeviceType.ToString(),
                ["vramMb"] = SystemInfo.graphicsMemorySize,
                ["screenWidth"] = Screen.width,
                ["screenHeight"] = Screen.height,
                ["qualityLevel"] = QualitySettings.names[QualitySettings.GetQualityLevel()],
                ["vSyncCount"] = QualitySettings.vSyncCount,
                ["targetFrameRate"] = Application.targetFrameRate,
            };
        }

        static string HostCmd(StationGameHost host, string type, JObject payload = null) {
            var env = new JObject {
                ["schemaVersion"] = 2,
                ["id"] = "sbench-" + Guid.NewGuid().ToString("N").Substring(0, 8),
                ["sessionId"] = host.ClientSessionId,
                ["type"] = type,
                ["payload"] = payload ?? new JObject(),
            };
            return host.SendForTest(env.ToString(Formatting.None));
        }

        static void HostBrowserCmd(StationGameHost host, string type, JObject payload = null) {
            var env = new JObject {
                ["schemaVersion"] = 2,
                ["id"] = "sbench-" + Guid.NewGuid().ToString("N").Substring(0, 8),
                ["sessionId"] = host.ClientSessionId,
                ["type"] = type,
                ["payload"] = payload ?? new JObject(),
            };
            host.BrowserCommand(env.ToString(Formatting.None));
        }

        IEnumerator OpenAndSettleDemoCoroutine(StationGameHost host, string demoId) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            HostCmd(host, "view.set", new JObject { ["key"] = "zones", ["value"] = false });
            int revBeforeOpen = host.CurrentRevision;
            host.BrowserCommand(new JObject {
                ["schemaVersion"] = 2,
                ["id"] = "sbench-open-" + demoId + "-" + revBeforeOpen,
                ["sessionId"] = host.ClientSessionId,
                ["type"] = "station.openDemo",
                ["payload"] = new JObject { ["id"] = demoId },
            }.ToString(Formatting.None));
            int openRev = host.CurrentRevision;
            if (openRev <= revBeforeOpen) {
                throw new InvalidOperationException($"station.openDemo failed for '{demoId}'.");
            }

            HostCmd(host, "tool.set", new JObject {
                ["tool"] = "block",
                ["settings"] = new JObject { ["autoWalls"] = true },
            });
            host.PublishStateNow();

            var ui = StationDesktopUiPresenter.Active;
            double midX = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width) * 0.5;
            double midY = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height) * 0.5;
            float minSettle = demoId == "tianhe" ? 3.0f : 1.2f;
            float maxSettle = demoId == "tianhe" ? 40.0f : 12.0f;
            float elapsed = 0f;
            float nextPing = 0.1f;
            int toggle = 0;
            while (elapsed < maxSettle) {
                elapsed += Time.unscaledDeltaTime;
                if (elapsed >= nextPing) {
                    toggle ^= 1;
                    ui.SendSyntheticMouse("move", midX + toggle * 2.0, midY, "none", 0, 0, 0);
                    nextPing = elapsed + 0.25f;
                }
                yield return null;
                if (elapsed >= minSettle && StationPointerEvent.LastClientDocumentRevision >= openRev) {
                    var st = host.BuildStatePayload();
                    int psdPending = (int?)st["psd"]?["headers"]?["pending"] ?? 0;
                    int exitPending = (int?)st["exit"]?["faces"]?["pending"] ?? 0;
                    if (psdPending == 0 && exitPending == 0) break;
                }
            }
            yield return new WaitForSecondsRealtime(0.45f);
            host.PublishStateNow();
            for (int f = 0; f < 10; f++) yield return null;
        }

        // =====================================================================
        // Scenario 1: rapid-burst (10 clicks/sec rapid placement + rapid Ctrl+Z)
        // =====================================================================
        IEnumerator RunRapidBurstScenario(
            StationGameHost host, JObject sOut, List<JObject> allCommits, List<JObject> allBursts) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            var bursts = new JArray();
            sOut["bursts"] = bursts;
            var commits = new JArray();
            sOut["commits"] = commits;

            var used = new HashSet<StationCellKey>();
            int concourseZ = host.Index.Levels.Contains(-5) ? -5 : host.Document.OpeningLevel;
            int platformZ = host.Index.Levels.Contains(-10) ? -10 : concourseZ;

            // 20 clicks/sec-paced (10 Hz, 20 clicks each) bursts across lightweight AND heavy placeable families:
            var burstSpecs = new (string label, int level, string tool, JObject settings, int count, int spacing, bool emptyCell)[] {
                ("burst-10hz-bench", concourseZ, "module", new JObject { ["moduleType"] = "bench-steel-1", ["rotation"] = 0 }, 20, 2, false),
                ("burst-10hz-gate", concourseZ, "module", new JObject { ["moduleType"] = "gate-new", ["rotation"] = 0 }, 20, 1, false),
                ("burst-10hz-tvm", concourseZ, "module", new JObject { ["moduleType"] = "tvm", ["rotation"] = 0 }, 20, 2, false),
                ("burst-10hz-tv", concourseZ, "module", new JObject { ["moduleType"] = "tv", ["rotation"] = 0 }, 20, 2, false),
                ("burst-10hz-shelf-cooler", concourseZ, "module", new JObject { ["moduleType"] = "shelf-cooler", ["rotation"] = 0 }, 20, 2, false),
                ("burst-10hz-light", concourseZ, "module", new JObject { ["moduleType"] = "light-circular", ["rotation"] = 0 }, 20, 2, false),
                ("burst-10hz-bin", platformZ, "module", new JObject { ["moduleType"] = "bin", ["rotation"] = 0 }, 20, 2, false),
                ("burst-10hz-block", concourseZ, "block", new JObject { ["autoWalls"] = false }, 20, 1, true),
                ("burst-10hz-traffic-light", 0, "module", new JObject { ["moduleType"] = "traffic-light", ["rotation"] = 0 }, 20, 2, false),
                ("burst-10hz-guidepost", 0, "module", new JObject { ["moduleType"] = "guidepost", ["rotation"] = 0 }, 20, 2, false),
                ("burst-10hz-tree", 0, "module", new JObject { ["moduleType"] = "tree-ash-tall", ["rotation"] = 0 }, 20, 3, false),
            };

            foreach (var spec in burstSpecs) {
                StationSessionProfiler.SetContext("rapid-burst", 0, spec.label);
                yield return SetToolAndLevelAndSyncCoroutine(host, spec.level, spec.tool, spec.settings);

                List<StationCellKey> cells = spec.emptyCell
                    ? FindEmptyCellCluster(host, spec.level, spec.count, spec.spacing, used)
                    : FindOpenFloorCluster(host, spec.level, spec.count, spec.spacing, used);
                if (cells.Count < 4) continue;

                // Frame cluster centroid so all 20 targets stay inside the viewport without moving camera mid-burst:
                int sumX = 0, sumY = 0, minX = int.MaxValue, maxX = int.MinValue, minY = int.MaxValue, maxY = int.MinValue;
                foreach (var c in cells) {
                    sumX += c.X; sumY += c.Y;
                    if (c.X < minX) minX = c.X; if (c.X > maxX) maxX = c.X;
                    if (c.Y < minY) minY = c.Y; if (c.Y > maxY) maxY = c.Y;
                }
                var mid = new StationCellKey(sumX / cells.Count, sumY / cells.Count, spec.level);
                float span = Math.Max(maxX - minX + 1, maxY - minY + 1);
                float camDist = Math.Max(30f, span * 2.4f);
                ProbeCoord(host, mid, focus: true, distance: camDist, solidCenter: !spec.emptyCell, exactCell: !spec.emptyCell);
                for (int f = 0; f < 3; f++) yield return null;

                var screenTargets = new List<(double u, double v)>(cells.Count);
                foreach (var c in cells) {
                    var p = ProbeCoord(host, c, focus: false, distance: camDist, solidCenter: !spec.emptyCell, exactCell: !spec.emptyCell);
                    if (p != null && p["u"] != null && p["v"] != null) {
                        double u = (double)p["u"], v = (double)p["v"];
                        if (u > 0.08 && u < 0.92 && v > 0.10 && v < 0.88) screenTargets.Add((u, v));
                    }
                }
                if (screenTargets.Count < 3) continue;

                yield return RunRapidPlacementBurstCoroutine(host, spec.label, screenTargets, 100.0, bursts, allBursts);
                yield return null;
            }

            // Rapid 10 Hz Ctrl+Z undo burst (undo last 20 placed items):
            StationSessionProfiler.SetContext("rapid-burst", 0, "burst-10hz-ctrl-z");
            yield return RunRapidUndoBurstCoroutine(host, "burst-10hz-ctrl-z", 20, 100.0, bursts, allBursts);

            // Fast fence & tactile drag runs:
            var fenceRow = FindOpenFloorRow(host, concourseZ, 8, 1, used);
            if (fenceRow.Count >= 6) {
                StationSessionProfiler.SetContext("rapid-burst", 0, "drag-fence-run");
                SetToolAndLevel(host, concourseZ, "module", new JObject { ["moduleType"] = "fence", ["rotation"] = 0 });
                for (int f = 0; f < 6; f++) yield return null;
                var p0 = ProbeCoord(host, fenceRow[0], focus: true, distance: 26f, solidCenter: true, exactCell: true);
                var p1 = ProbeCoord(host, fenceRow[fenceRow.Count - 1], focus: false, distance: 26f, solidCenter: true, exactCell: true);
                if (p0 != null && p1 != null) {
                    for (int f = 0; f < 4; f++) yield return null;
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 6, "drag-fence-run", commits, allCommits);
                }
            }

            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        // =====================================================================
        // Scenario 2: heavy-build (high-volume multi-storey building + move + sign)
        // =====================================================================
        IEnumerator RunHeavyBuildScenario(
            StationGameHost host, JObject sOut, List<JObject> allCommits) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            var commits = new JArray();
            var views = new JArray();
            var moves = new JArray();
            var signs = new JArray();
            sOut["commits"] = commits;
            sOut["viewSwitches"] = views;
            sOut["moves"] = moves;
            sOut["signEdits"] = signs;

            var used = new HashSet<StationCellKey>();
            int concourseZ = host.Index.Levels.Contains(-5) ? -5 : host.Document.OpeningLevel;
            int platformZ = host.Index.Levels.Contains(-10) ? -10 : concourseZ;

            // 1. Level switch 0 -> -5 + camera navigation:
            StationSessionProfiler.SetContext("heavy-build", 0, "level-to-concourse");
            yield return RunViewSetCoroutine(host, "level", concourseZ, "level-to-concourse", views);
            yield return RunCameraOrbitPanCoroutine(host, "nav-concourse");

            // 2. Multi-cell auto-wall hall expansion drag (6x4 = 24 floor + perimeter walls):
            var expOrigin = FindEmptyRectOrigin(host, concourseZ, 6, 4, used);
            if (expOrigin.HasValue) {
                StationSessionProfiler.SetContext("heavy-build", 0, "drag-6x4-autowall-hall");
                yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "block", new JObject { ["autoWalls"] = true });
                var c0 = expOrigin.Value;
                var c1 = new StationCellKey(c0.X + 5, c0.Y + 3, concourseZ);
                var p0 = ProbeCoord(host, c0, focus: true, distance: 34f);
                var p1 = ProbeCoord(host, c1, focus: false, distance: 34f);
                if (p0 != null && p1 != null) {
                    for (int f = 0; f < 6; f++) yield return null;
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 8, "drag-6x4-autowall-hall", commits, allCommits);
                }
            }

            // 3. Hover sweep across dense concourse with heavy equipment:
            var sweepRow = FindOpenFloorRow(host, concourseZ, 12, 1, used);
            if (sweepRow.Count >= 6) {
                StationSessionProfiler.SetContext("heavy-build", 0, "hover-sweep-concourse");
                SetToolAndLevel(host, concourseZ, "module", new JObject { ["moduleType"] = "vending-wide", ["rotation"] = 0 });
                for (int f = 0; f < 6; f++) yield return null;
                var pStart = ProbeCoord(host, sweepRow[0], focus: true, distance: 26f, solidCenter: true, exactCell: true);
                var pEnd = ProbeCoord(host, sweepRow[sweepRow.Count - 1], focus: false, distance: 26f, solidCenter: true, exactCell: true);
                if (pStart != null && pEnd != null) {
                    yield return RunHoverSweepCoroutine((double)pStart["u"], (double)pStart["v"], (double)pEnd["u"], (double)pEnd["v"], 14);
                }
            }

            // 4. High-volume concourse equipment placement (lightweight + heavy indoor objects):
            string[] concourseItems = {
                "gate-new", "gate-new", "gate-new", "gate-new",
                "tvm", "tvm", "vending", "vending-wide", "atm",
                "xray-scanner", "metal-detector",
                "tv", "tv-double", "shelf-cooler", "electrical-cabinet", "psd-end", "rail-signal", "stair-block",
                "bench-steel-1", "bench-wood-1", "bin", "extinguisher",
                "light-circular", "light-rectangular", "vent", "cctv", "cctv-dome",
                "sign-ceiling", "clock-digital", "pillar-slim", "hanger-post"
            };
            var placeCells = FindOpenFloorCluster(host, concourseZ, concourseItems.Length, 2, used);
            var placedMoveTargets = new List<(StationCellKey from, StationCellKey to, string kind)>();
            string lastConcourseItem = null;
            for (int i = 0; i < Math.Min(concourseItems.Length, placeCells.Count); i++) {
                string item = concourseItems[i];
                StationSessionProfiler.SetContext("heavy-build", 0, "place-" + item);
                if (!string.Equals(item, lastConcourseItem, StringComparison.Ordinal)) {
                    yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "module", new JObject { ["moduleType"] = item, ["rotation"] = i % 4 });
                    lastConcourseItem = item;
                }
                var p = ProbeCoord(host, placeCells[i], focus: true, distance: 24f, solidCenter: true, exactCell: true);
                if (p == null) continue;
                yield return null;
                yield return ClickPointerAndWaitCommit(host, (double)p["u"], (double)p["v"], "left", 1, "place-" + item, commits, allCommits);
                if ((item == "bench-steel-1" || item == "tvm" || item == "bin") && placedMoveTargets.Count < 3) {
                    var dest = new StationCellKey(placeCells[i].X + 1, placeCells[i].Y, concourseZ);
                    if (host.Index.GetCell(dest)?.IsSolid == true) {
                        placedMoveTargets.Add((placeCells[i], dest, item));
                    }
                }
            }

            // 4b. Heavy vertical circulation & large structures on concourse (slowest indoor objects):
            string[] heavyVerticalItems = { "escalator", "walkway", "lift", "stair-straight", "stair-left90" };
            var vertCells = FindOpenFloorCluster(host, concourseZ, heavyVerticalItems.Length, 6, used);
            for (int i = 0; i < Math.Min(heavyVerticalItems.Length, vertCells.Count); i++) {
                string item = heavyVerticalItems[i];
                StationSessionProfiler.SetContext("heavy-build", 0, "heavy-place-" + item);
                yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "module", new JObject { ["moduleType"] = item, ["rotation"] = 0 });
                var p = ProbeCoord(host, vertCells[i], focus: true, distance: 30f, solidCenter: true, exactCell: true);
                if (p == null) continue;
                yield return null;
                yield return ClickPointerAndWaitCommit(host, (double)p["u"], (double)p["v"], "left", 1, "heavy-place-" + item, commits, allCommits);
            }

            // 5. Move 3 placed fixtures across cells (pickup ack + hover sweep + drop commit):
            foreach (var mv in placedMoveTargets) {
                StationSessionProfiler.SetContext("heavy-build", 0, "move-" + mv.kind);
                yield return RunMoveFixtureCoroutine(host, concourseZ, mv.from, mv.to, "move-" + mv.kind, moves, allCommits);
            }

            // 6. Edit 2 existing signs (commit + async signRequest -> sign.faceReady repaint):
            var editableSigns = FindEditableSigns(host, concourseZ, 2);
            for (int i = 0; i < editableSigns.Count; i++) {
                StationSessionProfiler.SetContext("heavy-build", 0, "sign-edit-" + i);
                yield return RunSignEditCoroutine(host, editableSigns[i], i, "sign-edit-" + i, signs, allCommits);
            }

            // 7. Switch down to platform (-10 m) & place platform equipment:
            StationSessionProfiler.SetContext("heavy-build", 0, "level-to-platform");
            yield return RunViewSetCoroutine(host, "level", platformZ, "level-to-platform", views);
            string[] platformItems = { "bench-steel-1", "bench-steel-1", "bin", "tv", "clock-digital", "floor-mark-boarding", "floor-mark-waiting", "tactile-guide" };
            var platCells = FindOpenFloorRow(host, platformZ, platformItems.Length, 2, used);
            for (int i = 0; i < Math.Min(platformItems.Length, platCells.Count); i++) {
                string item = platformItems[i];
                StationSessionProfiler.SetContext("heavy-build", 0, "plat-place-" + item);
                SetToolAndLevel(host, platformZ, "module", new JObject { ["moduleType"] = item, ["rotation"] = 0 });
                for (int f = 0; f < 3; f++) yield return null;
                var p = ProbeCoord(host, platCells[i], focus: true, distance: 24f, solidCenter: true, exactCell: true);
                if (p == null) continue;
                for (int f = 0; f < 3; f++) yield return null;
                yield return ClickPointerAndWaitCommit(host, (double)p["u"], (double)p["v"], "left", 1, "plat-place-" + item, commits, allCommits);
            }

            // 8. Switch up to street (0 m): batch-erase lawn + drag sidewalk + place trees & street lamps:
            StationSessionProfiler.SetContext("heavy-build", 0, "level-to-street");
            yield return RunViewSetCoroutine(host, "level", 0, "level-to-street", views);
            var lawnOrigin = FindLawnRectOrigin(host, 8, 8);
            if (lawnOrigin.HasValue) {
                StationSessionProfiler.SetContext("heavy-build", 0, "street-lawn-batch-erase-8x8");
                SetToolAndLevel(host, 0, "module", new JObject { ["moduleType"] = "lawn", ["rotation"] = 0 });
                for (int f = 0; f < 6; f++) yield return null;
                var l0 = lawnOrigin.Value;
                var l1 = new StationCellKey(l0.X + 7, l0.Y + 7, 0);
                var p0 = ProbeCoord(host, l0, focus: true, distance: 38f, solidCenter: true, exactCell: true);
                var p1 = ProbeCoord(host, l1, focus: false, distance: 38f, solidCenter: true, exactCell: true);
                if (p0 != null && p1 != null) {
                    for (int f = 0; f < 6; f++) yield return null;
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "right", 2, 8, "street-lawn-batch-erase-8x8", commits, allCommits);
                    // Repaint with sidewalk:
                    StationSessionProfiler.SetContext("heavy-build", 0, "street-sidewalk-drag-8x8");
                    SetToolAndLevel(host, 0, "module", new JObject { ["moduleType"] = "sidewalk", ["rotation"] = 0 });
                    for (int f = 0; f < 4; f++) yield return null;
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 8, "street-sidewalk-drag-8x8", commits, allCommits);
                }
            }

            string[] streetItems = {
                "exit", "exit-virtual", "roof-truss", "roof-shell", "roof-canopy",
                "traffic-light", "busstop-short", "cctv-post", "guidepost", "ac-unit",
                "tree-ash-tall", "tree-maple", "tree-oak", "street-lamp", "street-lamp", "bench-wood-1"
            };
            var streetCells = FindOpenFloorCluster(host, 0, streetItems.Length, 5, used);
            string lastStreetItem = null;
            for (int i = 0; i < Math.Min(streetItems.Length, streetCells.Count); i++) {
                string item = streetItems[i];
                StationSessionProfiler.SetContext("heavy-build", 0, "street-place-" + item);
                if (!string.Equals(item, lastStreetItem, StringComparison.Ordinal)) {
                    yield return SetToolAndLevelAndSyncCoroutine(host, 0, "module", new JObject { ["moduleType"] = item, ["rotation"] = 0 });
                    lastStreetItem = item;
                }
                var p = ProbeCoord(host, streetCells[i], focus: true, distance: 30f, solidCenter: true, exactCell: true);
                if (p == null) continue;
                yield return null;
                yield return ClickPointerAndWaitCommit(host, (double)p["u"], (double)p["v"], "left", 1, "street-place-" + item, commits, allCommits);
            }

            // 9. Multi-step Ctrl+Z x 8 + Ctrl+Y x 4:
            for (int u = 0; u < 8; u++) {
                StationSessionProfiler.SetContext("heavy-build", 0, "undo-" + u);
                yield return SendCtrlShortcutAndWaitCommit(host, 0x5A, "z", "KeyZ", "undo-" + u, commits, allCommits);
            }
            for (int r = 0; r < 4; r++) {
                StationSessionProfiler.SetContext("heavy-build", 0, "redo-" + r);
                yield return SendCtrlShortcutAndWaitCommit(host, 0x59, "y", "KeyY", "redo-" + r, commits, allCommits);
            }

            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        // =====================================================================
        // Scenario 2b: preview-pan-drag (WASD camera pan while holding previews,
        // click-drag + WASD pan, and super-long 100-cell drag & 100-cell delete)
        // =====================================================================
        IEnumerator RunPreviewPanDragScenario(
            StationGameHost host, JObject sOut, List<JObject> allCommits) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            var commits = new JArray();
            var panSessions = new JArray();
            sOut["commits"] = commits;
            sOut["panSessions"] = panSessions;

            var used = new HashSet<StationCellKey>();
            int concourseZ = host.Index.Levels.Contains(-5) ? -5 : host.Document.OpeningLevel;
            var b = host.Index.Bounds;
            var concourseMid = new StationCellKey((b.MinX + b.MaxX) / 2, (b.MinY + b.MaxY) / 2, concourseZ);
            var streetMid = new StationCellKey((b.MinX + b.MaxX) / 2, (b.MinY + b.MaxY) / 2, 0);

            // 1. Holding live placement previews while panning a large distance via WASD + Shift:
            var previewSpecs = new (string label, int level, StationCellKey focusCell, string tool, JObject settings)[] {
                ("preview-wasd-pan-gate", concourseZ, concourseMid, "module", new JObject { ["moduleType"] = "gate-new", ["rotation"] = 0 }),
                ("preview-wasd-pan-escalator", concourseZ, concourseMid, "module", new JObject { ["moduleType"] = "escalator", ["rotation"] = 0 }),
                ("preview-wasd-pan-roof-truss", 0, streetMid, "module", new JObject { ["moduleType"] = "roof-truss", ["rotation"] = 0 }),
                ("preview-wasd-pan-bench", concourseZ, concourseMid, "module", new JObject { ["moduleType"] = "bench-steel-1", ["rotation"] = 0 }),
                ("preview-wasd-pan-street-lamp", 0, streetMid, "module", new JObject { ["moduleType"] = "street-lamp", ["rotation"] = 0 }),
                ("preview-wasd-pan-block", concourseZ, concourseMid, "block", new JObject { ["autoWalls"] = true }),
            };
            foreach (var spec in previewSpecs) {
                StationSessionProfiler.SetContext("preview-pan-drag", 0, spec.label);
                yield return SetToolAndLevelAndSyncCoroutine(host, spec.level, spec.tool, spec.settings);
                yield return RunPreviewWasdPanCoroutine(host, spec.focusCell, spec.label, spec.tool, panSessions);
            }

            // 2. Click-drag while panning a large distance with WASD + Shift (block build + right-drag delete):
            var panBlockOrigin = FindEmptyRectOrigin(host, concourseZ, 24, 6, used);
            if (panBlockOrigin.HasValue) {
                StationSessionProfiler.SetContext("preview-pan-drag", 0, "click-drag-wasd-pan-block-build");
                yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "block", new JObject { ["autoWalls"] = false });
                yield return RunClickDragWasdPanCoroutine(
                    host, panBlockOrigin.Value, "left", 1,
                    0x44, "d", "KeyD", 1.1f,
                    "click-drag-wasd-pan-block-build", commits, allCommits, panSessions, solidCenter: false);

                StationSessionProfiler.SetContext("preview-pan-drag", 0, "click-drag-wasd-pan-block-delete");
                yield return RunClickDragWasdPanCoroutine(
                    host, new StationCellKey(panBlockOrigin.Value.X + 18, panBlockOrigin.Value.Y + 2, concourseZ), "right", 2,
                    0x41, "a", "KeyA", 1.1f,
                    "click-drag-wasd-pan-block-delete", commits, allCommits, panSessions, solidCenter: true);
            }

            // 3. Super-long 100-cell (20x5) auto-wall block hall drag AND 100-cell delete:
            var hall100Origin = new StationCellKey(b.MaxX + 8, (b.MinY + b.MaxY) / 2 - 14, concourseZ);
            StationSessionProfiler.SetContext("preview-pan-drag", 0, "drag-100cell-block-20x5");
            yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "block", new JObject { ["autoWalls"] = true });
            var h0 = hall100Origin;
            var h1 = new StationCellKey(h0.X + 19, h0.Y + 4, concourseZ);
            var hMid = new StationCellKey(h0.X + 10, h0.Y + 2, concourseZ);
            ProbeCoord(host, hMid, focus: true, distance: 56f);
            for (int f = 0; f < 6; f++) yield return null;
            var hp0 = ProbeCoord(host, h0, focus: false, distance: 56f);
            var hp1 = ProbeCoord(host, h1, focus: false, distance: 56f);
            if (hp0 != null && hp1 != null) {
                yield return RunDragCommitCoroutine(
                    host, (double)hp0["u"], (double)hp0["v"], (double)hp1["u"], (double)hp1["v"],
                    "left", 1, 16, "drag-100cell-block-20x5", commits, allCommits);

                // Delete all 100 cells (+ perimeter auto-walls) in one right-click drag:
                StationSessionProfiler.SetContext("preview-pan-drag", 0, "delete-100cell-block-20x5");
                var dp0 = ProbeCoord(host, h0, focus: false, distance: 56f, solidCenter: true, exactCell: true);
                var dp1 = ProbeCoord(host, h1, focus: false, distance: 56f, solidCenter: true, exactCell: true);
                if (dp0 != null && dp1 != null) {
                    yield return RunDragCommitCoroutine(
                        host, (double)dp0["u"], (double)dp0["v"], (double)dp1["u"], (double)dp1["v"],
                        "right", 2, 16, "delete-100cell-block-20x5", commits, allCommits);
                }
            }

            // 4. Continuous 200m straight-line building at -5m (placing every 7m while continuously panning with WASD):
            StationSessionProfiler.SetContext("preview-pan-drag", 0, "continuous-200m-line-7m-bench");
            yield return RunContinuous200mLineBuildCoroutine(
                host, concourseZ, b.MaxX + 12, (b.MinY + b.MaxY) / 2 - 28,
                "bench-steel-1", 200, 7, "continuous-200m-line-7m-bench", panSessions);

            // 5. Single click-drag + WASD pan while Zone Map is active:
            HostCmd(host, "view.set", new JObject { ["key"] = "zones", ["value"] = true });
            host.PublishStateNow();
            yield return null;

            StationCellKey? zoneOrigin = FindOpenFloorRectOrigin(host, concourseZ, 10, 6, used);
            if (zoneOrigin.HasValue) {
                StationSessionProfiler.SetContext("preview-pan-drag", 0, "click-drag-wasd-pan-zone-paint");
                yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "zone", new JObject { ["zoneBrush"] = "paid" });
                yield return RunClickDragWasdPanCoroutine(
                    host, zoneOrigin.Value, "left", 1,
                    0x44, "d", "KeyD", 0.9f,
                    "click-drag-wasd-pan-zone-paint", commits, allCommits, panSessions, solidCenter: true);
            }

            HostCmd(host, "view.set", new JObject { ["key"] = "zones", ["value"] = false });
            host.PublishStateNow();
            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        IEnumerator RunPreviewWasdPanCoroutine(
            StationGameHost host, StationCellKey focusCell, string opLabel, string toolLabel, JArray panSessionsOut) {
            var ui = StationDesktopUiPresenter.Active;
            double sw = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width);
            double sh = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height);
            double cx = sw * 0.52, cy = sh * 0.52;

            ProbeCoord(host, focusCell, focus: true, distance: 34f, solidCenter: true, exactCell: true);
            for (int f = 0; f < 6; f++) yield return null;

            // Mount the placement preview at viewport center:
            ui.SendSyntheticMouse("move", cx, cy, "none", 0, 0, 0);
            for (int f = 0; f < 4; f++) yield return null;

            StationSessionProfiler.DrainHoverSamples(clear: true);
            var panFrames = new List<double>(512);
            int gc0Before = GC.CollectionCount(0);
            var cam = host.stationCamera;
            Vector3 prevCamPos = cam != null ? cam.transform.position : Vector3.zero;
            double totalTravel = 0.0;
            long t0 = Stopwatch.GetTimestamp();

            // Pan a large loop across the station using Shift + D, W, A, S while jittering cursor so preview re-picks:
            var legs = new (int vk, string key, string code, int right, int forward, float sec)[] {
                (0x44, "d", "KeyD", 1, 0, 0.95f),
                (0x57, "w", "KeyW", 0, 1, 0.75f),
                (0x41, "a", "KeyA", -1, 0, 0.95f),
                (0x53, "s", "KeyS", 0, -1, 0.75f),
            };
            const int shiftMod = 1;
            ui.SendSyntheticKey("down", 0x10, "Shift", "ShiftLeft", shiftMod);
            int jitter = 0;
            foreach (var leg in legs) {
                ui.SendSyntheticKey("down", leg.vk, leg.key, leg.code, shiftMod);
                HostCmd(host, "camera.panPlanarHeld", new JObject { ["right"] = leg.right, ["forward"] = leg.forward, ["fast"] = true });
                float elapsed = 0f;
                while (elapsed < leg.sec) {
                    yield return null;
                    float dt = Time.unscaledDeltaTime;
                    elapsed += dt;
                    panFrames.Add(dt * 1000.0);
                    if (cam != null) {
                        var cur = cam.transform.position;
                        totalTravel += Vector3.Distance(prevCamPos, cur);
                        prevCamPos = cur;
                    }
                    jitter ^= 1;
                    ui.SendSyntheticMouse("move", cx + (jitter == 0 ? -3.0 : 3.0), cy + (jitter == 0 ? 2.0 : -2.0), "none", 0, 0, 0);
                }
                HostCmd(host, "camera.panPlanarHeld", new JObject { ["right"] = 0, ["forward"] = 0, ["fast"] = false });
                ui.SendSyntheticKey("up", leg.vk, leg.key, leg.code, shiftMod);
            }
            ui.SendSyntheticKey("up", 0x10, "Shift", "ShiftLeft", 0);
            for (int f = 0; f < 2; f++) yield return null;

            double durationMs = (Stopwatch.GetTimestamp() - t0) * TicksToMs;
            int gc0Delta = GC.CollectionCount(0) - gc0Before;
            var hoverSummary = StationSessionProfiler.SummarizeHoverSamples(StationSessionProfiler.DrainHoverSamples(clear: true));
            var fp = SummarizeFrames(panFrames);
            panSessionsOut.Add(new JObject {
                ["op"] = opLabel,
                ["tool"] = toolLabel,
                ["durationMs"] = Math.Round(durationMs, 1),
                ["cameraTravelMetres"] = Math.Round(totalTravel, 1),
                ["frames"] = fp["count"],
                ["averageFps"] = fp["averageFps"],
                ["onePercentLowFps"] = fp["onePercentLowFps"],
                ["p50Ms"] = fp["p50Ms"],
                ["p95Ms"] = fp["p95Ms"],
                ["maxMs"] = fp["maxMs"],
                ["hoverCount"] = hoverSummary["count"],
                ["hoverP50Ms"] = hoverSummary["totalMs"]?["p50"],
                ["hoverMaxMs"] = hoverSummary["totalMs"]?["max"],
                ["gc0Delta"] = gc0Delta,
            });
        }

        IEnumerator RunClickDragWasdPanCoroutine(
            StationGameHost host, StationCellKey startCell, string button, int buttonBit,
            int panVk, string panKey, string panCode, float holdSeconds,
            string opLabel, JArray commitsOut, List<JObject> allCommits, JArray panSessionsOut,
            bool solidCenter) {
            var ui = StationDesktopUiPresenter.Active;
            double sw = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width);
            double sh = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height);

            var pStart = ProbeCoord(host, startCell, focus: true, distance: 34f, solidCenter: solidCenter, exactCell: solidCenter);
            if (pStart == null) yield break;
            for (int f = 0; f < 6; f++) yield return null;

            double x0 = (double)pStart["u"] * sw;
            double y0 = (double)pStart["v"] * sh;
            double dragX = sw * (panVk == 0x44 ? 0.68 : 0.32);
            double dragY = sh * 0.56;

            StationEditProfileCommandHandler.DrainSamplesJson(clear: true);
            StationSessionProfiler.DrainHoverSamples(clear: true);
            int revBefore = host.CurrentRevision;
            var panFrames = new List<double>(256);
            int gc0Before = GC.CollectionCount(0);
            var cam = host.stationCamera;
            Vector3 prevCamPos = cam != null ? cam.transform.position : Vector3.zero;
            double totalTravel = 0.0;
            long panT0 = Stopwatch.GetTimestamp();

            ui.SendSyntheticMouse("move", x0, y0, "none", 0, 0, 0);
            yield return null;
            ui.SendSyntheticMouse("down", x0, y0, button, buttonBit, 0, 1);
            yield return new WaitForSecondsRealtime(0.175f);

            const int shiftMod = 1;
            int panRight = panVk == 0x44 ? 1 : (panVk == 0x41 ? -1 : 0);
            int panFwd = panVk == 0x57 ? 1 : (panVk == 0x53 ? -1 : 0);
            ui.SendSyntheticKey("down", 0x10, "Shift", "ShiftLeft", shiftMod);
            ui.SendSyntheticKey("down", panVk, panKey, panCode, shiftMod);
            HostCmd(host, "camera.panPlanarHeld", new JObject { ["right"] = panRight, ["forward"] = panFwd, ["fast"] = true });

            float elapsed = 0f;
            int step = 0;
            while (elapsed < holdSeconds) {
                yield return null;
                float dt = Time.unscaledDeltaTime;
                elapsed += dt;
                panFrames.Add(dt * 1000.0);
                if (cam != null) {
                    var cur = cam.transform.position;
                    totalTravel += Vector3.Distance(prevCamPos, cur);
                    prevCamPos = cur;
                }
                double t = Math.Min(1.0, elapsed / Math.Max(0.1f, holdSeconds));
                double mx = x0 + (dragX - x0) * t + ((step++ & 1) == 0 ? -2.0 : 2.0);
                double my = y0 + (dragY - y0) * t;
                ui.SendSyntheticMouse("move", mx, my, "none", buttonBit, 0, 0);
            }

            HostCmd(host, "camera.panPlanarHeld", new JObject { ["right"] = 0, ["forward"] = 0, ["fast"] = false });
            ui.SendSyntheticKey("up", panVk, panKey, panCode, shiftMod);
            ui.SendSyntheticKey("up", 0x10, "Shift", "ShiftLeft", 0);
            yield return null;

            long releaseTick = Stopwatch.GetTimestamp();
            ui.SendSyntheticMouse("up", dragX, dragY, button, 0, 0, 1);

            double panDurationMs = (releaseTick - panT0) * TicksToMs;
            int gc0Delta = GC.CollectionCount(0) - gc0Before;
            var hoverSummary = StationSessionProfiler.SummarizeHoverSamples(StationSessionProfiler.DrainHoverSamples(clear: true));
            var fp = SummarizeFrames(panFrames);
            panSessionsOut.Add(new JObject {
                ["op"] = opLabel,
                ["tool"] = button == "right" ? "drag-erase+wasd" : "drag+wasd",
                ["durationMs"] = Math.Round(panDurationMs, 1),
                ["cameraTravelMetres"] = Math.Round(totalTravel, 1),
                ["frames"] = fp["count"],
                ["averageFps"] = fp["averageFps"],
                ["onePercentLowFps"] = fp["onePercentLowFps"],
                ["p50Ms"] = fp["p50Ms"],
                ["p95Ms"] = fp["p95Ms"],
                ["maxMs"] = fp["maxMs"],
                ["hoverCount"] = hoverSummary["count"],
                ["hoverP50Ms"] = hoverSummary["totalMs"]?["p50"],
                ["hoverMaxMs"] = hoverSummary["totalMs"]?["max"],
                ["gc0Delta"] = gc0Delta,
            });

            yield return CollectCommitRecord(host, revBefore, releaseTick, opLabel, commitsOut, allCommits);
        }

        IEnumerator RunContinuous200mLineBuildCoroutine(
            StationGameHost host, int levelZ, int startX, int lineY,
            string moduleType, int lengthMetres, int spacingMetres,
            string opLabel, JArray panSessionsOut) {
            var ui = StationDesktopUiPresenter.Active;
            double sw = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width);
            double sh = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height);

            // 1. Setup: lay a clean straight empty floor strip (lengthMetres + 10) x 3 at levelZ so every 7m placement is valid:
            var runwayPatch = new StationCellPatch();
            for (int x = startX - 2; x <= startX + lengthMetres + 8; x++) {
                for (int dy = -1; dy <= 1; dy++) {
                    var k = new StationCellKey(x, lineY + dy, levelZ);
                    if (host.Index.GetCell(k)?.IsSolid != true) {
                        runwayPatch.Add(StationCellWrite.Set(k, false));
                    }
                }
            }
            if (runwayPatch.HasWork) {
                StationEditSession.TryApplyCells(host, runwayPatch, "sbench-200m-runway", null, out _, out _);
                host.PublishStateNow();
                for (int f = 0; f < 4; f++) yield return null;
            }

            yield return SetToolAndLevelAndSyncCoroutine(host, levelZ, "module", new JObject {
                ["moduleType"] = moduleType,
                ["rotation"] = 0,
            });
            ProbeCoord(host, new StationCellKey(startX, lineY, levelZ), focus: true, distance: 30f, solidCenter: true, exactCell: true);
            for (int f = 0; f < 4; f++) yield return null;

            int intendedCount = (lengthMetres / Math.Max(1, spacingMetres)) + 1;
            int revBefore = host.CurrentRevision;
            StationSessionProfiler.DrainHoverSamples(clear: true);
            var panFrames = new List<double>(1024);
            int gc0Before = GC.CollectionCount(0);
            var cam = host.stationCamera;
            Vector3 prevCamPos = cam != null ? cam.transform.position : Vector3.zero;
            double totalTravel = 0.0;
            long t0 = Stopwatch.GetTimestamp();

            // 2. Cruise continuously along +X (~200m) with Shift+D while dropping an object every 7m without stopping:
            const int shiftMod = 1;
            ui.SendSyntheticKey("down", 0x10, "Shift", "ShiftLeft", shiftMod);
            ui.SendSyntheticKey("down", 0x44, "d", "KeyD", shiftMod);
            HostCmd(host, "camera.panPlanarHeld", new JObject { ["right"] = 1, ["forward"] = 0, ["fast"] = true });

            int nextIdx = 0;
            float elapsed = 0f;
            float cooldown = 0f;
            while (elapsed < 12.0f && (nextIdx < intendedCount || totalTravel < lengthMetres)) {
                yield return null;
                float dt = Time.unscaledDeltaTime;
                elapsed += dt;
                cooldown -= dt;
                panFrames.Add(dt * 1000.0);
                if (cam != null) {
                    var cur = cam.transform.position;
                    totalTravel += Vector3.Distance(prevCamPos, cur);
                    prevCamPos = cur;
                }
                if (cam != null && nextIdx < intendedCount) {
                    int tx = startX + nextIdx * spacingMetres;
                    var worldPt = Metro.View.StationCoordinates.Point(new Vector3(tx + 0.5f, lineY + 0.5f, levelZ + 1f));
                    var vp = cam.WorldToViewportPoint(worldPt);
                    if (vp.z > 0f && vp.x >= 0.14f && vp.x <= 0.86f && vp.y >= 0.14f && vp.y <= 0.86f) {
                        double px = vp.x * sw;
                        double py = (1.0 - vp.y) * sh;
                        if (cooldown <= 0f) {
                            ui.SendSyntheticMouse("move", px, py, "none", 0, 0, 0);
                            ui.SendSyntheticMouse("down", px, py, "left", 1, 0, 1);
                            ui.SendSyntheticMouse("up", px, py, "left", 0, 0, 1);
                            nextIdx++;
                            cooldown = 0.045f;
                        } else {
                            ui.SendSyntheticMouse("move", px, py, "none", 0, 0, 0);
                        }
                    } else if (vp.z > 0f && vp.x < 0.05f) {
                        // Passed behind the left edge before clicking; advance to stay synced with camera:
                        nextIdx++;
                    }
                }
            }

            HostCmd(host, "camera.panPlanarHeld", new JObject { ["right"] = 0, ["forward"] = 0, ["fast"] = false });
            ui.SendSyntheticKey("up", 0x44, "d", "KeyD", shiftMod);
            ui.SendSyntheticKey("up", 0x10, "Shift", "ShiftLeft", 0);
            for (int f = 0; f < 6; f++) yield return null;

            double durationMs = (Stopwatch.GetTimestamp() - t0) * TicksToMs;
            int gc0Delta = GC.CollectionCount(0) - gc0Before;
            int committedCount = Math.Max(0, host.CurrentRevision - revBefore);
            var hoverSummary = StationSessionProfiler.SummarizeHoverSamples(StationSessionProfiler.DrainHoverSamples(clear: true));
            var fp = SummarizeFrames(panFrames);
            panSessionsOut.Add(new JObject {
                ["op"] = opLabel,
                ["tool"] = moduleType,
                ["intendedPlacements"] = intendedCount,
                ["committedPlacements"] = committedCount,
                ["durationMs"] = Math.Round(durationMs, 1),
                ["cameraTravelMetres"] = Math.Round(totalTravel, 1),
                ["frames"] = fp["count"],
                ["averageFps"] = fp["averageFps"],
                ["onePercentLowFps"] = fp["onePercentLowFps"],
                ["p50Ms"] = fp["p50Ms"],
                ["p95Ms"] = fp["p95Ms"],
                ["maxMs"] = fp["maxMs"],
                ["hoverCount"] = hoverSummary["count"],
                ["hoverP50Ms"] = hoverSummary["totalMs"]?["p50"],
                ["hoverMaxMs"] = hoverSummary["totalMs"]?["max"],
                ["gc0Delta"] = gc0Delta,
            });
        }

        // =====================================================================
        // Scenario 3: zone-map (Zone Map overlay + floor switching + zone painting)
        // =====================================================================
        IEnumerator RunZoneMapScenario(
            StationGameHost host, JObject sOut, List<JObject> allCommits) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            var commits = new JArray();
            var views = new JArray();
            sOut["commits"] = commits;
            sOut["viewSwitches"] = views;

            int concourseZ = host.Index.Levels.Contains(-5) ? -5 : host.Document.OpeningLevel;
            int platformZ = host.Index.Levels.Contains(-10) ? -10 : concourseZ;

            // 1. Go to concourse and turn Zone Map ON (measures cold overlay + labels + surface lift):
            StationSessionProfiler.SetContext("zone-map", 0, "level-concourse");
            yield return RunViewSetCoroutine(host, "level", concourseZ, "level-concourse", views);
            StationSessionProfiler.SetContext("zone-map", 0, "zones-overlay-on-cold");
            yield return RunViewSetCoroutine(host, "zones", true, "zones-overlay-on-cold", views);

            // 2. Switch storeys while Zone Map is active (-5 -> -10 -> 0 -> -5):
            StationSessionProfiler.SetContext("zone-map", 0, "zones-switch-to-platform");
            yield return RunViewSetCoroutine(host, "level", platformZ, "zones-switch-to-platform", views);
            StationSessionProfiler.SetContext("zone-map", 0, "zones-switch-to-street");
            yield return RunViewSetCoroutine(host, "level", 0, "zones-switch-to-street", views);
            StationSessionProfiler.SetContext("zone-map", 0, "zones-switch-back-concourse");
            yield return RunViewSetCoroutine(host, "level", concourseZ, "zones-switch-back-concourse", views);

            // 3. Paint multiple zone brushes across large floor rectangles on concourse:
            var used = new HashSet<StationCellKey>();
            var rectOrigin = FindOpenFloorRectOrigin(host, concourseZ, 10, 6, used);
            if (rectOrigin.HasValue) {
                var r0 = rectOrigin.Value;
                var r1 = new StationCellKey(r0.X + 9, r0.Y + 5, concourseZ);
                var p0 = ProbeCoord(host, r0, focus: true, distance: 34f, solidCenter: true, exactCell: true);
                var p1 = ProbeCoord(host, r1, focus: false, distance: 34f, solidCenter: true, exactCell: true);
                if (p0 != null && p1 != null) {
                    string[] brushes = { "paid", "store" };
                    foreach (string brush in brushes) {
                        StationSessionProfiler.SetContext("zone-map", 0, "zone-drag-" + brush);
                        yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "zone", new JObject { ["zoneBrush"] = brush });
                        yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 8, "zone-drag-" + brush, commits, allCommits);
                    }
                    // Right-drag erase zone:
                    StationSessionProfiler.SetContext("zone-map", 0, "zone-right-drag-erase");
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "right", 2, 8, "zone-right-drag-erase", commits, allCommits);
                }
            }

            // 4. Street-level (z = 0) zone painting (stresses StationZoneSurfaceLiftIndex):
            StationSessionProfiler.SetContext("zone-map", 0, "zones-street-level");
            yield return RunViewSetCoroutine(host, "level", 0, "zones-street-level", views);
            var streetRect = FindOpenFloorRectOrigin(host, 0, 8, 6, used);
            if (streetRect.HasValue) {
                var s0 = streetRect.Value;
                var s1 = new StationCellKey(s0.X + 7, s0.Y + 5, 0);
                var p0 = ProbeCoord(host, s0, focus: true, distance: 34f, solidCenter: true, exactCell: true);
                var p1 = ProbeCoord(host, s1, focus: false, distance: 34f, solidCenter: true, exactCell: true);
                if (p0 != null && p1 != null) {
                    StationSessionProfiler.SetContext("zone-map", 0, "zone-street-drag-unpaid");
                    SetToolAndLevel(host, 0, "zone", new JObject { ["zoneBrush"] = "unpaid" });
                    for (int f = 0; f < 4; f++) yield return null;
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 8, "zone-street-drag-unpaid", commits, allCommits);
                }
            }

            // 5. Undo x 2 while Zone Map is active (triggers overlay invalidation + rebuild):
            for (int u = 0; u < 2; u++) {
                StationSessionProfiler.SetContext("zone-map", 0, "zone-undo-" + u);
                yield return SendCtrlShortcutAndWaitCommit(host, 0x5A, "z", "KeyZ", "zone-undo-" + u, commits, allCommits);
            }

            // 6. Toggle Zone Map OFF -> ON:
            StationSessionProfiler.SetContext("zone-map", 0, "zones-overlay-off");
            yield return RunViewSetCoroutine(host, "zones", false, "zones-overlay-off", views);
            StationSessionProfiler.SetContext("zone-map", 0, "zones-overlay-on-warm");
            yield return RunViewSetCoroutine(host, "zones", true, "zones-overlay-on-warm", views);
            HostCmd(host, "view.set", new JObject { ["key"] = "zones", ["value"] = false });

            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        // =====================================================================
        // Scenario 4: live-rush-build (editing + 10Hz burst + zone map at 1x rush)
        // =====================================================================
        IEnumerator RunLiveRushBuildScenario(
            StationGameHost host, JObject sOut, List<JObject> allCommits, List<JObject> allBursts) {
            HostCmd(host, "sim.seek", new JObject { ["simTimeSeconds"] = 4 * 86400 + 28800 }); // Mon 08:00 AM
            HostCmd(host, "sim.speed", new JObject { ["speed"] = 4 });
            HostCmd(host, "sim.play", new JObject { ["playing"] = true });
            host.Coordinator.Tick(35.0);
            HostCmd(host, "sim.speed", new JObject { ["speed"] = 1 });
            for (int f = 0; f < 10; f++) yield return null;

            sOut["activePassengersStart"] = ((StationSimulationHost)host.Simulation).Session?.PassengerFrames()?.Length ?? 0;

            var commits = new JArray();
            var bursts = new JArray();
            var views = new JArray();
            sOut["commits"] = commits;
            sOut["bursts"] = bursts;
            sOut["viewSwitches"] = views;

            var used = new HashSet<StationCellKey>();
            int concourseZ = host.Index.Levels.Contains(-5) ? -5 : host.Document.OpeningLevel;
            int platformZ = host.Index.Levels.Contains(-10) ? -10 : concourseZ;

            // 1. 10 Hz bench placement burst (20 clicks) while crowds & trains are moving:
            StationSessionProfiler.SetContext("live-rush-build", 0, "rush-10hz-bench");
            yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "module", new JObject { ["moduleType"] = "bench-steel-1", ["rotation"] = 0 });
            var row = FindOpenFloorCluster(host, concourseZ, 20, 2, used);
            if (row.Count >= 5) {
                ProbeCoord(host, row[row.Count / 2], focus: true, distance: 38f, solidCenter: true, exactCell: true);
                for (int f = 0; f < 6; f++) yield return null;
                var pts = new List<(double u, double v)>();
                foreach (var c in row) {
                    var p = ProbeCoord(host, c, focus: false, distance: 38f, solidCenter: true, exactCell: true);
                    if (p != null && p["u"] != null && p["v"] != null) {
                        double u = (double)p["u"], v = (double)p["v"];
                        if (u > 0.08 && u < 0.92 && v > 0.10 && v < 0.88) pts.Add((u, v));
                    }
                }
                if (pts.Count >= 3) {
                    yield return RunRapidPlacementBurstCoroutine(host, "rush-10hz-bench", pts, 100.0, bursts, allBursts);
                }
            }

            // 2. Zone Map ON + zone drag while rush sim is live:
            StationSessionProfiler.SetContext("live-rush-build", 0, "rush-zones-on");
            yield return RunViewSetCoroutine(host, "zones", true, "rush-zones-on", views);
            var zRect = FindOpenFloorRectOrigin(host, concourseZ, 8, 5, used);
            if (zRect.HasValue) {
                var p0 = ProbeCoord(host, zRect.Value, focus: true, distance: 32f, solidCenter: true, exactCell: true);
                var p1 = ProbeCoord(host, new StationCellKey(zRect.Value.X + 7, zRect.Value.Y + 4, concourseZ), focus: false, distance: 32f, solidCenter: true, exactCell: true);
                if (p0 != null && p1 != null) {
                    SetToolAndLevel(host, concourseZ, "zone", new JObject { ["zoneBrush"] = "paid" });
                    for (int f = 0; f < 4; f++) yield return null;
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 6, "rush-zone-drag", commits, allCommits);
                }
            }

            // 3. Storey switch to platform & back + undo x 4:
            StationSessionProfiler.SetContext("live-rush-build", 0, "rush-level-platform");
            yield return RunViewSetCoroutine(host, "level", platformZ, "rush-level-platform", views);
            StationSessionProfiler.SetContext("live-rush-build", 0, "rush-level-concourse");
            yield return RunViewSetCoroutine(host, "level", concourseZ, "rush-level-concourse", views);
            HostCmd(host, "view.set", new JObject { ["key"] = "zones", ["value"] = false });

            for (int u = 0; u < 4; u++) {
                StationSessionProfiler.SetContext("live-rush-build", 0, "rush-undo-" + u);
                yield return SendCtrlShortcutAndWaitCommit(host, 0x5A, "z", "KeyZ", "rush-undo-" + u, commits, allCommits);
            }

            sOut["activePassengersEnd"] = ((StationSimulationHost)host.Simulation).Session?.PassengerFrames()?.Length ?? 0;
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        // =====================================================================
        // Scenario 5: soak-leak (N repeated build/zone/undo waves + drift & leak detection)
        // =====================================================================
        IEnumerator RunSoakLeakScenario(
            StationGameHost host, JObject sOut, List<JObject> allCommits, List<JObject> allBursts) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            int concourseZ = host.Index.Levels.Contains(-5) ? -5 : host.Document.OpeningLevel;
            var checkpoints = new List<JObject>();
            var wavesOut = new JArray();
            sOut["waves"] = wavesOut;

            var used = new HashSet<StationCellKey>();
            var anchorRow = FindOpenFloorRow(host, concourseZ, 10, 2, used);
            if (anchorRow.Count < 5) {
                sOut["skipped"] = true;
                sOut["reason"] = "insufficient-floor-cells";
                yield break;
            }
            var anchorMid = anchorRow[anchorRow.Count / 2];

            // Baseline idle & memory checkpoint (after a clean GC so baseline is deterministic):
            GC.Collect();
            GC.WaitForPendingFinalizers();
            GC.Collect();
            yield return new WaitForSecondsRealtime(0.25f);
            ProbeCoord(host, anchorMid, focus: true, distance: 32f, solidCenter: true, exactCell: true);
            for (int f = 0; f < 8; f++) yield return null;
            var baseIdle = new double[2];
            yield return MeasureIdleFramesCoroutine(1.2f, baseIdle);
            checkpoints.Add(StationSessionProfiler.TakeCheckpoint("baseline", host, 0, baseIdle[0], baseIdle[1]));

            string[] waveItems = { "bench-steel-1", "tvm", "gate-new", "bin", "light-circular", "vending" };

            for (int w = 1; w <= soakWaves; w++) {
                StationSessionProfiler.SetContext("soak-leak", w, "wave-" + w);
                var waveCommits = new JArray();
                var waveBursts = new JArray();
                int revAtWaveStart = host.CurrentRevision;

                // 1. Place a 10-object 10 Hz burst on the anchor row (NO forced GC!):
                string item = waveItems[(w - 1) % waveItems.Length];
                yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "module", new JObject { ["moduleType"] = item, ["rotation"] = w % 4 });
                ProbeCoord(host, anchorMid, focus: true, distance: 34f, solidCenter: true, exactCell: true);
                for (int f = 0; f < 5; f++) yield return null;
                var pts = new List<(double u, double v)>();
                foreach (var c in anchorRow) {
                    var p = ProbeCoord(host, c, focus: false, distance: 34f, solidCenter: true, exactCell: true);
                    if (p != null && p["u"] != null && p["v"] != null) {
                        double u = (double)p["u"], v = (double)p["v"];
                        if (u > 0.08 && u < 0.92 && v > 0.10 && v < 0.88) pts.Add((u, v));
                    }
                }
                if (pts.Count >= 4) {
                    yield return RunRapidPlacementBurstCoroutine(host, $"soak-w{w}-10hz-{item}", pts, 100.0, waveBursts, allBursts);
                }

                // 2. Undo everything placed in this wave so the anchor row is free for the next wave
                //    (keeping document size constant across waves so any latency/memory growth is a true leak/drift!):
                int undoCount = Math.Max(0, host.CurrentRevision - revAtWaveStart);
                for (int u = 0; u < undoCount; u++) {
                    yield return SendCtrlShortcutAndWaitCommit(host, 0x5A, "z", "KeyZ", $"soak-w{w}-undo-{u}", waveCommits, allCommits);
                }

                // Compute probe p50/p95 from this wave's burst + commits:
                var probeVals = new List<double>();
                foreach (JObject b in waveBursts) {
                    var p50 = (double?)b["hostPresentMs"]?["p50"];
                    if (p50.HasValue) probeVals.Add(p50.Value);
                }
                foreach (JObject c in waveCommits) {
                    if ((bool?)c["committed"] == true && c["releaseToFirstFrameMs"] != null) {
                        probeVals.Add((double)c["releaseToFirstFrameMs"]);
                    }
                }
                var probeSummary = StationSessionProfiler.SummarizeValues(probeVals);
                double? waveP50 = (double?)probeSummary["p50"];
                double? waveP95 = (double?)probeSummary["p95"];

                // Idle frame check at exact same camera pose:
                ProbeCoord(host, anchorMid, focus: true, distance: 32f, solidCenter: true, exactCell: true);
                for (int f = 0; f < 6; f++) yield return null;
                var idle = new double[2];
                yield return MeasureIdleFramesCoroutine(1.0f, idle);

                var cp = StationSessionProfiler.TakeCheckpoint("wave-" + w, host, w, idle[0], idle[1], waveP50, waveP95);
                checkpoints.Add(cp);
                wavesOut.Add(new JObject {
                    ["wave"] = w,
                    ["item"] = item,
                    ["bursts"] = waveBursts,
                    ["undoCount"] = undoCount,
                    ["probeSummaryMs"] = probeSummary,
                    ["checkpoint"] = cp,
                });
            }

            // Post-cleanup checkpoint (after GC + UnloadUnusedAssets to detect true retained leaks):
            GC.Collect();
            GC.WaitForPendingFinalizers();
            GC.Collect();
            yield return Resources.UnloadUnusedAssets();
            yield return new WaitForSecondsRealtime(0.25f);
            var endIdle = new double[2];
            yield return MeasureIdleFramesCoroutine(1.0f, endIdle);
            checkpoints.Add(StationSessionProfiler.TakeCheckpoint("post-cleanup", host, soakWaves + 1, endIdle[0], endIdle[1]));

            sOut["checkpoints"] = new JArray(checkpoints);
            sOut["leakAndDrift"] = StationSessionProfiler.BuildDriftAndLeakSummary(checkpoints);
        }

        // =====================================================================
        // Scenario 6: backdrop-orbit (Hide UI 3D CityBlocks, forest streaming,
        //             and post-edit StationFrontage rebuild timing)
        // =====================================================================
        IEnumerator RunBackdropOrbitScenario(StationGameHost host, JObject sOut, List<JObject> allCommits) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            HostCmd(host, "sim.seek", new JObject { ["simTimeSeconds"] = 4 * 86400 + 21 * 3600 + 30 * 60 }); // 21:30 night
            HostCmd(host, "view.set", new JObject { ["key"] = "level", ["value"] = 0 });
            HostCmd(host, "view.set", new JObject { ["key"] = "ground", ["value"] = false });
            HostCmd(host, "camera.frame", new JObject());
            HostCmd(host, "camera.zoom", new JObject { ["factor"] = 0.65 });
            for (int f = 0; f < 6; f++) yield return null;

            var views = new JArray();
            var backdrops = new JObject();
            var commits = new JArray();
            sOut["viewSwitches"] = views;
            sOut["backdrops"] = backdrops;
            sOut["commits"] = commits;

            string[] styles = { "cbd", "apartments", "trees" };
            foreach (string style in styles) {
                StationSessionProfiler.SetContext("backdrop-orbit", 0, "style-" + style);
                HostBrowserCmd(host, "edit.skyStyle", new JObject { ["skyStyle"] = style });
                HostCmd(host, "camera.preset", new JObject { ["preset"] = "iso" });
                HostCmd(host, "camera.frame", new JObject());
                HostCmd(host, "camera.zoom", new JObject { ["factor"] = 0.65 });
                yield return RunViewSetCoroutine(host, "hideUi", true, "hideUi-on-" + style, views);
                for (int f = 0; f < 6; f++) yield return null;

                var styleFrames = new List<double>(256);
                // 360-degree yaw orbit (36 steps x ~10 deg) exercising all 4 CityBlocks near-side rows & forest sectors:
                for (int step = 0; step < 36; step++) {
                    long t0 = Stopwatch.GetTimestamp();
                    HostCmd(host, "camera.orbit", new JObject { ["dx"] = 21.8166, ["dy"] = 0.0 });
                    yield return new WaitForEndOfFrame();
                    styleFrames.Add((Stopwatch.GetTimestamp() - t0) * TicksToMs);
                }
                // Shallow-angle pan sweep:
                for (int step = 0; step < 12; step++) {
                    long t0 = Stopwatch.GetTimestamp();
                    HostCmd(host, "camera.pan", new JObject { ["dx"] = 14.0, ["dy"] = 4.0 });
                    yield return new WaitForEndOfFrame();
                    styleFrames.Add((Stopwatch.GetTimestamp() - t0) * TicksToMs);
                }
                backdrops[style] = SummarizeFrames(styleFrames);
            }

            // Measure post-edit StationFrontage rebuild cost: edit with Hide UI off -> toggle Hide UI on,
            // then edit while Hide UI is already active (catches full 146k-cell / 77k-module frontage scans):
            HostBrowserCmd(host, "edit.skyStyle", new JObject { ["skyStyle"] = "cbd" });
            yield return RunViewSetCoroutine(host, "hideUi", false, "hideUi-off-before-edit", views);
            var used = new HashSet<StationCellKey>();
            var spot = FindOpenFloorRow(host, 0, 2, 1, used);
            if (spot.Count >= 1) {
                yield return SetToolAndLevelAndSyncCoroutine(host, 0, "module", new JObject { ["moduleType"] = "bench-steel-1", ["rotation"] = 0 });
                var p0 = ProbeCoord(host, spot[0], focus: true, distance: 32f, solidCenter: true, exactCell: true);
                if (p0 != null) {
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p0["u"], (double)p0["v"], "left", 1, 1, "frontage-pre-hideui-bench", commits, allCommits);
                    yield return RunViewSetCoroutine(host, "hideUi", true, "hideUi-on-after-edit-frontage", views);
                    if (spot.Count >= 2) {
                        var p1 = ProbeCoord(host, spot[1], focus: false, distance: 32f, solidCenter: true, exactCell: true);
                        if (p1 != null) {
                            yield return RunDragCommitCoroutine(host, (double)p1["u"], (double)p1["v"], (double)p1["u"], (double)p1["v"], "left", 1, 1, "frontage-live-hideui-bench", commits, allCommits);
                        }
                    }
                    yield return SendCtrlShortcutAndWaitCommit(host, 0x5A, "z", "KeyZ", "frontage-undo-1", commits, allCommits);
                }
            }
            yield return RunViewSetCoroutine(host, "hideUi", false, "hideUi-restore", views);
            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        // =====================================================================
        // Scenario 7: time-scrub (dusk-to-night & 24h TimeOfDaySlider sim.seek)
        // =====================================================================
        IEnumerator RunTimeScrubScenario(StationGameHost host, JObject sOut) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            HostCmd(host, "view.set", new JObject { ["key"] = "level", ["value"] = 0 });
            HostCmd(host, "view.set", new JObject { ["key"] = "ground", ["value"] = false });
            HostBrowserCmd(host, "edit.skyStyle", new JObject { ["skyStyle"] = "cbd" });
            HostCmd(host, "view.set", new JObject { ["key"] = "hideUi", ["value"] = true });
            HostCmd(host, "camera.frame", new JObject());
            HostCmd(host, "camera.zoom", new JObject { ["factor"] = 0.65 });
            for (int f = 0; f < 6; f++) yield return null;

            const int baseDay = 4 * 86400;
            var duskPausedMs = new List<double>(32);
            StationSessionProfiler.SetContext("time-scrub", 0, "dusk-paused");
            for (int i = 0; i <= 24; i++) {
                int sec = baseDay + (16 * 3600 + 30 * 60) + i * 600; // 16:30 -> 20:30 (10-min steps)
                long t0 = Stopwatch.GetTimestamp();
                HostCmd(host, "sim.seek", new JObject { ["simTimeSeconds"] = sec });
                host.PublishStateNow();
                yield return new WaitForEndOfFrame();
                duskPausedMs.Add((Stopwatch.GetTimestamp() - t0) * TicksToMs);
            }

            var fullDayPausedMs = new List<double>(32);
            StationSessionProfiler.SetContext("time-scrub", 0, "full24h-paused");
            for (int h = 0; h < 24; h++) {
                int sec = baseDay + h * 3600;
                long t0 = Stopwatch.GetTimestamp();
                HostCmd(host, "sim.seek", new JObject { ["simTimeSeconds"] = sec });
                host.PublishStateNow();
                yield return new WaitForEndOfFrame();
                fullDayPausedMs.Add((Stopwatch.GetTimestamp() - t0) * TicksToMs);
            }

            HostCmd(host, "sim.speed", new JObject { ["speed"] = 1 });
            HostCmd(host, "sim.play", new JObject { ["playing"] = true });
            var duskLiveMs = new List<double>(32);
            StationSessionProfiler.SetContext("time-scrub", 0, "dusk-live-1x");
            for (int i = 0; i <= 24; i++) {
                int sec = baseDay + (16 * 3600 + 30 * 60) + i * 600;
                long t0 = Stopwatch.GetTimestamp();
                HostCmd(host, "sim.seek", new JObject { ["simTimeSeconds"] = sec });
                host.PublishStateNow();
                yield return new WaitForEndOfFrame();
                duskLiveMs.Add((Stopwatch.GetTimestamp() - t0) * TicksToMs);
            }

            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            HostCmd(host, "view.set", new JObject { ["key"] = "hideUi", ["value"] = false });
            sOut["duskPausedMs"] = SummarizeFrames(duskPausedMs);
            sOut["full24hPausedMs"] = SummarizeFrames(fullDayPausedMs);
            sOut["duskLive1xMs"] = SummarizeFrames(duskLiveMs);
        }

        // =====================================================================
        // Scenario 8: night-rush-edit (21:30 live 1x rush + street-lamp lightmap rebuild)
        // =====================================================================
        IEnumerator RunNightRushEditScenario(
            StationGameHost host, JObject sOut, List<JObject> allCommits, List<JObject> allBursts) {
            HostBrowserCmd(host, "edit.skyStyle", new JObject { ["skyStyle"] = "cbd" });
            HostCmd(host, "view.set", new JObject { ["key"] = "hideUi", ["value"] = true });
            HostCmd(host, "sim.seek", new JObject { ["simTimeSeconds"] = 4 * 86400 + 21 * 3600 + 30 * 60 }); // 21:30
            HostCmd(host, "sim.speed", new JObject { ["speed"] = 4 });
            HostCmd(host, "sim.play", new JObject { ["playing"] = true });
            host.Coordinator.Tick(35.0);
            HostCmd(host, "sim.speed", new JObject { ["speed"] = 1 });
            for (int f = 0; f < 10; f++) yield return null;

            var commits = new JArray();
            var bursts = new JArray();
            sOut["commits"] = commits;
            sOut["bursts"] = bursts;

            var used = new HashSet<StationCellKey>();
            // 1. Place 10 Hz street-lamp burst on 0 m street level (exercises RebuildOutdoorLightField):
            StationSessionProfiler.SetContext("night-rush-edit", 0, "night-10hz-street-lamp");
            yield return SetToolAndLevelAndSyncCoroutine(host, 0, "module", new JObject { ["moduleType"] = "street-lamp", ["rotation"] = 0 });
            var lampRow = FindOpenFloorCluster(host, 0, 12, 3, used);
            if (lampRow.Count >= 4) {
                ProbeCoord(host, lampRow[lampRow.Count / 2], focus: true, distance: 36f, solidCenter: true, exactCell: true);
                for (int f = 0; f < 6; f++) yield return null;
                var pts = new List<(double u, double v)>();
                foreach (var c in lampRow) {
                    var p = ProbeCoord(host, c, focus: false, distance: 36f, solidCenter: true, exactCell: true);
                    if (p != null && p["u"] != null && p["v"] != null) {
                        double u = (double)p["u"], v = (double)p["v"];
                        if (u > 0.08 && u < 0.92 && v > 0.10 && v < 0.88) pts.Add((u, v));
                    }
                }
                if (pts.Count >= 3) {
                    yield return RunRapidPlacementBurstCoroutine(host, "night-10hz-street-lamp", pts, 100.0, bursts, allBursts);
                }
            }

            // 2. Undo 4 street-lamps (exercises outdoor lightmap teardown/rebuild):
            for (int u = 0; u < 4; u++) {
                StationSessionProfiler.SetContext("night-rush-edit", 0, "night-lamp-undo-" + u);
                yield return SendCtrlShortcutAndWaitCommit(host, 0x5A, "z", "KeyZ", "night-lamp-undo-" + u, commits, allCommits);
            }

            // 3. Concourse night bench burst under 16-plane indoor night light field:
            int concourseZ = host.Index.Levels.Contains(-5) ? -5 : host.Document.OpeningLevel;
            StationSessionProfiler.SetContext("night-rush-edit", 0, "night-10hz-concourse-bench");
            yield return SetToolAndLevelAndSyncCoroutine(host, concourseZ, "module", new JObject { ["moduleType"] = "bench-steel-1", ["rotation"] = 0 });
            var benchRow = FindOpenFloorCluster(host, concourseZ, 12, 2, used);
            if (benchRow.Count >= 4) {
                ProbeCoord(host, benchRow[benchRow.Count / 2], focus: true, distance: 34f, solidCenter: true, exactCell: true);
                for (int f = 0; f < 6; f++) yield return null;
                var pts = new List<(double u, double v)>();
                foreach (var c in benchRow) {
                    var p = ProbeCoord(host, c, focus: false, distance: 34f, solidCenter: true, exactCell: true);
                    if (p != null && p["u"] != null && p["v"] != null) {
                        double u = (double)p["u"], v = (double)p["v"];
                        if (u > 0.08 && u < 0.92 && v > 0.10 && v < 0.88) pts.Add((u, v));
                    }
                }
                if (pts.Count >= 3) {
                    yield return RunRapidPlacementBurstCoroutine(host, "night-10hz-concourse-bench", pts, 100.0, bursts, allBursts);
                }
            }

            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            HostCmd(host, "view.set", new JObject { ["key"] = "hideUi", ["value"] = false });
            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        // =====================================================================
        // Scenario 9: outdoor-brushes (tree-forest brush + spaced lawn-meadow & sidewalk)
        // =====================================================================
        IEnumerator RunOutdoorBrushesScenario(StationGameHost host, JObject sOut, List<JObject> allCommits) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            HostCmd(host, "view.set", new JObject { ["key"] = "level", ["value"] = 0 });
            HostCmd(host, "view.set", new JObject { ["key"] = "ground", ["value"] = false });
            for (int f = 0; f < 6; f++) yield return null;

            var commits = new JArray();
            sOut["commits"] = commits;
            var used = new HashSet<StationCellKey>();

            // 1. Dense tree-forest rectangular drag + right-drag erase:
            var forestOrigin = FindOpenFloorRectOrigin(host, 0, 8, 6, used);
            if (forestOrigin.HasValue) {
                var p0 = ProbeCoord(host, forestOrigin.Value, focus: true, distance: 36f, solidCenter: true, exactCell: true);
                var p1 = ProbeCoord(host, new StationCellKey(forestOrigin.Value.X + 7, forestOrigin.Value.Y + 5, 0), focus: false, distance: 36f, solidCenter: true, exactCell: true);
                if (p0 != null && p1 != null) {
                    StationSessionProfiler.SetContext("outdoor-brushes", 0, "tree-forest-drag");
                    yield return SetToolAndLevelAndSyncCoroutine(host, 0, "module", new JObject {
                        ["moduleType"] = "tree-forest",
                        ["forestDensity"] = "dense",
                    });
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 6, "tree-forest-dense-drag", commits, allCommits);
                    StationSessionProfiler.SetContext("outdoor-brushes", 0, "tree-forest-erase");
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "right", 2, 6, "tree-forest-right-erase", commits, allCommits);
                }
            }

            // 2. Spaced-line lawn-meadow (3D instanced grass) drag + right-drag erase:
            var lawnOrigin = FindOpenFloorRectOrigin(host, 0, 12, 2, used);
            if (lawnOrigin.HasValue) {
                var p0 = ProbeCoord(host, lawnOrigin.Value, focus: true, distance: 34f, solidCenter: true, exactCell: true);
                var p1 = ProbeCoord(host, new StationCellKey(lawnOrigin.Value.X + 11, lawnOrigin.Value.Y, 0), focus: false, distance: 34f, solidCenter: true, exactCell: true);
                if (p0 != null && p1 != null) {
                    StationSessionProfiler.SetContext("outdoor-brushes", 0, "lawn-meadow-line");
                    yield return SetToolAndLevelAndSyncCoroutine(host, 0, "module", new JObject {
                        ["moduleType"] = "lawn-meadow",
                        ["lineSpacing"] = 2,
                    });
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 6, "lawn-meadow-spaced-drag", commits, allCommits);
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "right", 2, 6, "lawn-meadow-right-erase", commits, allCommits);
                }
            }

            // 3. Spaced-line sidewalk drag + undo:
            var walkOrigin = FindOpenFloorRectOrigin(host, 0, 12, 2, used);
            if (walkOrigin.HasValue) {
                var p0 = ProbeCoord(host, walkOrigin.Value, focus: true, distance: 34f, solidCenter: true, exactCell: true);
                var p1 = ProbeCoord(host, new StationCellKey(walkOrigin.Value.X + 11, walkOrigin.Value.Y, 0), focus: false, distance: 34f, solidCenter: true, exactCell: true);
                if (p0 != null && p1 != null) {
                    StationSessionProfiler.SetContext("outdoor-brushes", 0, "sidewalk-line");
                    yield return SetToolAndLevelAndSyncCoroutine(host, 0, "module", new JObject {
                        ["moduleType"] = "sidewalk",
                        ["lineSpacing"] = 2,
                    });
                    yield return RunDragCommitCoroutine(host, (double)p0["u"], (double)p0["v"], (double)p1["u"], (double)p1["v"], "left", 1, 6, "sidewalk-spaced-drag", commits, allCommits);
                    yield return SendCtrlShortcutAndWaitCommit(host, 0x5A, "z", "KeyZ", "sidewalk-spaced-undo", commits, allCommits);
                }
            }

            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        // =====================================================================
        // Scenario 10: floors-commit (custom floor elevation Structural rebuild + undo)
        // =====================================================================
        IEnumerator RunFloorsCommitScenario(StationGameHost host, JObject sOut, List<JObject> allCommits) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            var commits = new JArray();
            sOut["commits"] = commits;

            var baseFloors = host.Document.Floors ?? StationFloors.Legacy(host.Document.LevelBase);
            var shifted = new JArray();
            foreach (var f in baseFloors) {
                int z = f.Z >= 5 ? f.Z + 1 : f.Z;
                shifted.Add(new JObject { ["label"] = f.Label, ["z"] = z });
            }

            StationSessionProfiler.SetContext("floors-commit", 0, "edit-floors");
            int revBefore = host.CurrentRevision;
            long t0 = Stopwatch.GetTimestamp();
            HostBrowserCmd(host, "edit.floors", new JObject { ["floors"] = shifted });
            yield return new WaitForEndOfFrame();
            double commitMs = (Stopwatch.GetTimestamp() - t0) * TicksToMs;
            for (int f = 0; f < 4; f++) yield return null;

            var rec = new JObject {
                ["op"] = "edit-floors-structural",
                ["committed"] = host.CurrentRevision > revBefore,
                ["releaseToCommitMs"] = Math.Round(commitMs, 3),
                ["releaseToFirstFrameMs"] = Math.Round(commitMs, 3),
                ["hostCommandToPresentMs"] = Math.Round(commitMs, 3),
            };
            commits.Add(rec);
            allCommits.Add(rec);

            StationSessionProfiler.SetContext("floors-commit", 0, "edit-floors-undo");
            yield return SendCtrlShortcutAndWaitCommit(host, 0x5A, "z", "KeyZ", "edit-floors-undo", commits, allCommits);
            sOut["commitSummary"] = SummarizeCommitRecords(commits);
        }

        // =====================================================================
        // Scenario 11: lod-switch (live Ultra -> High -> Balanced -> Low -> High round-trip + leak check)
        // =====================================================================
        IEnumerator RunLodSwitchScenario(StationGameHost host, JObject sOut) {
            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            var checkpoints = new List<JObject>();
            var switches = new JArray();
            sOut["switches"] = switches;

            string initialProfile = "high";
            try {
                var getResp = JObject.Parse(HostCmd(host, "graphics.get", new JObject()));
                var p = getResp?["payload"]?["profile"]?.ToString();
                if (!string.IsNullOrEmpty(p)) initialProfile = p;
            } catch { }

            GC.Collect();
            GC.WaitForPendingFinalizers();
            GC.Collect();
            yield return Resources.UnloadUnusedAssets();
            yield return new WaitForSecondsRealtime(0.25f);
            var baseIdle = new double[2];
            yield return MeasureIdleFramesCoroutine(0.8f, baseIdle);
            checkpoints.Add(StationSessionProfiler.TakeCheckpoint("baseline", host, 0, baseIdle[0], baseIdle[1]));

            string[] sequence = { "ultra", "high", "balanced", "low", "high" };
            for (int i = 0; i < sequence.Length; i++) {
                string tier = sequence[i];
                StationSessionProfiler.SetContext("lod-switch", i + 1, "tier-" + tier);
                long t0 = Stopwatch.GetTimestamp();
                HostCmd(host, "graphics.set", new JObject { ["profile"] = tier });
                // Wait for reload & settle:
                for (int f = 0; f < 10; f++) yield return new WaitForEndOfFrame();
                double switchMs = (Stopwatch.GetTimestamp() - t0) * TicksToMs;

                GC.Collect();
                GC.WaitForPendingFinalizers();
                GC.Collect();
                yield return Resources.UnloadUnusedAssets();
                yield return new WaitForSecondsRealtime(0.2f);
                var idle = new double[2];
                yield return MeasureIdleFramesCoroutine(0.6f, idle);
                var cp = StationSessionProfiler.TakeCheckpoint("tier-" + tier + "-" + (i + 1), host, i + 1, idle[0], idle[1]);
                checkpoints.Add(cp);
                switches.Add(new JObject {
                    ["step"] = i + 1,
                    ["profile"] = tier,
                    ["switchMs"] = Math.Round(switchMs, 1),
                    ["checkpoint"] = cp,
                });
            }

            if (initialProfile != "high") {
                HostCmd(host, "graphics.set", new JObject { ["profile"] = initialProfile });
                for (int f = 0; f < 6; f++) yield return null;
            }

            sOut["checkpoints"] = new JArray(checkpoints);
            sOut["leakAndDrift"] = StationSessionProfiler.BuildDriftAndLeakSummary(checkpoints);
        }

        // =====================================================================
        // Scenario 12: start-flythrough (cold boot metrics + multi-shot camera cuts)
        // =====================================================================
        IEnumerator RunStartFlythroughScenario(StationGameHost host, JObject sOut) {
            HostBrowserCmd(host, "edit.skyStyle", new JObject { ["skyStyle"] = "cbd" });
            HostCmd(host, "view.set", new JObject { ["key"] = "hideUi", ["value"] = true });
            HostCmd(host, "sim.speed", new JObject { ["speed"] = 1 });
            HostCmd(host, "sim.play", new JObject { ["playing"] = true });

            var shots = new JArray();
            sOut["startupWaitMs"] = Math.Round(startupWaitMs, 1);
            sOut["initialOpenDemoMs"] = Math.Round(initialOpenDemoMs, 1);
            sOut["shots"] = shots;

            int[] shotLevels = {
                0,
                host.Index.Levels.Contains(-5) ? -5 : host.Document.OpeningLevel,
                host.Index.Levels.Contains(-10) ? -10 : host.Document.OpeningLevel,
            };
            for (int s = 0; s < shotLevels.Length; s++) {
                StationSessionProfiler.SetContext("start-flythrough", s + 1, "shot-" + s);
                long cutT0 = Stopwatch.GetTimestamp();
                HostCmd(host, "view.set", new JObject { ["key"] = "level", ["value"] = shotLevels[s] });
                HostCmd(host, "camera.frame", new JObject());
                HostCmd(host, "camera.zoom", new JObject { ["factor"] = s == 0 ? 0.65 : 0.45 });
                yield return new WaitForEndOfFrame();
                double cutMs = (Stopwatch.GetTimestamp() - cutT0) * TicksToMs;

                var shotFrames = new List<double>(120);
                for (int f = 0; f < 60; f++) {
                    long ft0 = Stopwatch.GetTimestamp();
                    HostCmd(host, "camera.orbit", new JObject { ["dx"] = 3.0, ["dy"] = 0.0 });
                    yield return new WaitForEndOfFrame();
                    shotFrames.Add((Stopwatch.GetTimestamp() - ft0) * TicksToMs);
                }
                shots.Add(new JObject {
                    ["shot"] = s + 1,
                    ["level"] = shotLevels[s],
                    ["cutMs"] = Math.Round(cutMs, 2),
                    ["framePacingMs"] = SummarizeFrames(shotFrames),
                });
            }

            HostCmd(host, "sim.play", new JObject { ["playing"] = false });
            HostCmd(host, "view.set", new JObject { ["key"] = "hideUi", ["value"] = false });
        }

        // =====================================================================
        // Core input & profiling coroutines
        // =====================================================================

        IEnumerator RunRapidPlacementBurstCoroutine(
            StationGameHost host,
            string burstLabel,
            List<(double u, double v)> targets,
            double cadenceMs,
            JArray burstsOut,
            List<JObject> allBursts) {
            var ui = StationDesktopUiPresenter.Active;
            double sw = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width);
            double sh = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height);

            StationEditProfileCommandHandler.DrainSamplesJson(clear: true);
            StationSessionProfiler.DrainPointerDropsJson(clear: true);
            int revStart = host.CurrentRevision;
            int gc0Start = GC.CollectionCount(0);
            int gc2Start = GC.CollectionCount(2);
            long burstStartTick = Stopwatch.GetTimestamp();

            var dispatchTimesMs = new List<double>(targets.Count);
            var collectedSamples = new List<JObject>();

            for (int i = 0; i < targets.Count; i++) {
                double targetAtMs = i * cadenceMs;
                while ((Stopwatch.GetTimestamp() - burstStartTick) * TicksToMs < targetAtMs) {
                    DrainInto(collectedSamples);
                    yield return null;
                }
                double px = targets[i].u * sw;
                double py = targets[i].v * sh;
                double actualAtMs = (Stopwatch.GetTimestamp() - burstStartTick) * TicksToMs;
                dispatchTimesMs.Add(actualAtMs);

                ui.SendSyntheticMouse("move", px, py, "none", 0, 0, 0);
                ui.SendSyntheticMouse("down", px, py, "left", 1, 0, 1);
                yield return null;
                ui.SendSyntheticMouse("up", px, py, "left", 0, 0, 1);
                DrainInto(collectedSamples);
            }

            // Wait up to 2.0 s for queued commits & first-frame-presented markers to drain:
            float settle = 0f;
            int lastRev = host.CurrentRevision;
            float idleSinceChange = 0f;
            while (settle < 2.0f) {
                DrainInto(collectedSamples);
                if (host.CurrentRevision != lastRev) {
                    lastRev = host.CurrentRevision;
                    idleSinceChange = 0f;
                } else {
                    idleSinceChange += Time.unscaledDeltaTime;
                }
                if (host.CurrentRevision - revStart >= targets.Count && idleSinceChange >= 0.12f) break;
                if (idleSinceChange >= 0.45f) break;
                settle += Time.unscaledDeltaTime;
                yield return null;
            }
            yield return new WaitForEndOfFrame();
            DrainInto(collectedSamples);

            double burstWallMs = (Stopwatch.GetTimestamp() - burstStartTick) * TicksToMs;
            int committed = Math.Max(0, host.CurrentRevision - revStart);
            int dropped = Math.Max(0, targets.Count - committed);

            var commitMsList = new List<double>();
            var presentMsList = new List<double>();
            long totalAlloc = 0;
            int fallbacks = 0;
            foreach (var s in collectedSamples) {
                string st = (string)s["stage"];
                if (st == "authoritative-commit") {
                    commitMsList.Add((double)s["ms"]);
                    totalAlloc += (long?)s["allocatedBytes"] ?? 0;
                    var m = s["metrics"] as JObject;
                    if (m != null && !((bool?)m["usedLocalDocument"] == true && (bool?)m["usedRetainedView"] == true)) {
                        fallbacks++;
                    }
                } else if (st == "first-frame-presented") {
                    presentMsList.Add((double)s["ms"]);
                }
            }

            double maxQueueLagMs = 0;
            for (int i = 0; i < dispatchTimesMs.Count; i++) {
                double lag = dispatchTimesMs[i] - i * cadenceMs;
                if (lag > maxQueueLagMs) maxQueueLagMs = lag;
            }

            double effectiveOpsSec = burstWallMs > 1.0 ? (committed * 1000.0 / burstWallMs) : 0.0;
            var rec = new JObject {
                ["label"] = burstLabel,
                ["cadenceMs"] = cadenceMs,
                ["intendedClicks"] = targets.Count,
                ["committedClicks"] = committed,
                ["droppedClicks"] = dropped,
                ["burstWallMs"] = Math.Round(burstWallMs, 2),
                ["effectiveObjectsPerSec"] = Math.Round(effectiveOpsSec, 2),
                ["maxScheduleLagMs"] = Math.Round(maxQueueLagMs, 2),
                ["fallbacks"] = fallbacks,
                ["gc0Delta"] = GC.CollectionCount(0) - gc0Start,
                ["gc2Delta"] = GC.CollectionCount(2) - gc2Start,
                ["totalAllocatedBytes"] = totalAlloc,
                ["dropReasons"] = StationSessionProfiler.DrainPointerDropsJson(clear: true),
                ["hostCommitMs"] = StationSessionProfiler.SummarizeValues(commitMsList),
                ["hostPresentMs"] = StationSessionProfiler.SummarizeValues(presentMsList),
            };
            burstsOut.Add(rec);
            allBursts.Add(rec);
        }

        IEnumerator RunRapidUndoBurstCoroutine(
            StationGameHost host, string label, int count, double cadenceMs, JArray burstsOut, List<JObject> allBursts) {
            var ui = StationDesktopUiPresenter.Active;
            StationEditProfileCommandHandler.DrainSamplesJson(clear: true);
            StationSessionProfiler.DrainPointerDropsJson(clear: true);
            int revStart = host.CurrentRevision;
            int gc0Start = GC.CollectionCount(0);
            long burstStartTick = Stopwatch.GetTimestamp();
            var collected = new List<JObject>();

            for (int i = 0; i < count; i++) {
                double targetAtMs = i * cadenceMs;
                while ((Stopwatch.GetTimestamp() - burstStartTick) * TicksToMs < targetAtMs) {
                    DrainInto(collected);
                    yield return null;
                }
                const int ctrlMod = 2;
                StationEditProfiling.NoteNativePointerRelease(Stopwatch.GetTimestamp());
                ui.SendSyntheticKey("down", 0x11, "Control", "ControlLeft", ctrlMod);
                ui.SendSyntheticKey("down", 0x5A, "z", "KeyZ", ctrlMod);
                ui.SendSyntheticKey("up", 0x5A, "z", "KeyZ", ctrlMod);
                ui.SendSyntheticKey("up", 0x11, "Control", "ControlLeft", 0);
                yield return null;
                DrainInto(collected);
            }

            float settle = 0f;
            while (settle < 1.2f) {
                DrainInto(collected);
                if (host.CurrentRevision - revStart >= count) break;
                settle += Time.unscaledDeltaTime;
                yield return null;
            }
            yield return new WaitForEndOfFrame();
            DrainInto(collected);

            double wallMs = (Stopwatch.GetTimestamp() - burstStartTick) * TicksToMs;
            int committed = Math.Max(0, host.CurrentRevision - revStart);
            var commitMs = new List<double>();
            var presentMs = new List<double>();
            foreach (var s in collected) {
                string st = (string)s["stage"];
                if (st == "authoritative-commit") commitMs.Add((double)s["ms"]);
                else if (st == "first-frame-presented") presentMs.Add((double)s["ms"]);
            }
            var rec = new JObject {
                ["label"] = label,
                ["cadenceMs"] = cadenceMs,
                ["intendedClicks"] = count,
                ["committedClicks"] = committed,
                ["droppedClicks"] = Math.Max(0, count - committed),
                ["burstWallMs"] = Math.Round(wallMs, 2),
                ["effectiveObjectsPerSec"] = Math.Round(wallMs > 1.0 ? committed * 1000.0 / wallMs : 0.0, 2),
                ["gc0Delta"] = GC.CollectionCount(0) - gc0Start,
                ["hostCommitMs"] = StationSessionProfiler.SummarizeValues(commitMs),
                ["hostPresentMs"] = StationSessionProfiler.SummarizeValues(presentMs),
            };
            burstsOut.Add(rec);
            allBursts.Add(rec);
        }

        static void DrainInto(List<JObject> target) {
            var arr = StationEditProfileCommandHandler.DrainSamplesJson(clear: true);
            foreach (JObject item in arr) target.Add(item);
        }

        IEnumerator RunHoverSweepCoroutine(double u0, double v0, double u1, double v1, int steps) {
            var ui = StationDesktopUiPresenter.Active;
            double sw = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width);
            double sh = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height);
            for (int i = 0; i <= steps; i++) {
                double t = (double)i / Math.Max(1, steps);
                ui.SendSyntheticMouse("move", (u0 + (u1 - u0) * t) * sw, (v0 + (v1 - v0) * t) * sh, "none", 0, 0, 0);
                yield return new WaitForSecondsRealtime(0.018f);
            }
        }

        IEnumerator RunCameraOrbitPanCoroutine(StationGameHost host, string label) {
            StationSessionProfiler.SetContext("camera", 0, label);
            for (int i = 0; i < 12; i++) {
                HostCmd(host, "camera.orbit", new JObject { ["dx"] = 18.0, ["dy"] = 0.0 });
                yield return null;
            }
            for (int i = 0; i < 10; i++) {
                HostCmd(host, "camera.pan", new JObject { ["dx"] = 12.0, ["dy"] = 6.0 });
                yield return null;
            }
        }

        IEnumerator RunViewSetCoroutine(StationGameHost host, string key, object value, string opLabel, JArray viewsOut) {
            long t0 = Stopwatch.GetTimestamp();
            HostCmd(host, "view.set", new JObject { ["key"] = key, ["value"] = JToken.FromObject(value) });
            host.PublishStateNow();
            yield return new WaitForEndOfFrame();
            double presentMs = (Stopwatch.GetTimestamp() - t0) * TicksToMs;
            yield return null;
            viewsOut.Add(new JObject {
                ["op"] = opLabel,
                ["key"] = key,
                ["value"] = JToken.FromObject(value),
                ["presentMs"] = Math.Round(presentMs, 3),
            });
        }

        IEnumerator RunMoveFixtureCoroutine(
            StationGameHost host, int levelZ, StationCellKey from, StationCellKey to,
            string opLabel, JArray movesOut, List<JObject> allCommits) {
            var ui = StationDesktopUiPresenter.Active;
            double sw = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width);
            double sh = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height);

            SetToolAndLevel(host, levelZ, "move", new JObject());
            for (int f = 0; f < 4; f++) yield return null;
            var pFrom = ProbeCoord(host, from, focus: true, distance: 22f, solidCenter: true, exactCell: true);
            var pTo = ProbeCoord(host, to, focus: false, distance: 22f, solidCenter: true, exactCell: true);
            if (pFrom == null || pTo == null) yield break;
            for (int f = 0; f < 4; f++) yield return null;

            double fx = (double)pFrom["u"] * sw, fy = (double)pFrom["v"] * sh;
            double tx = (double)pTo["u"] * sw, ty = (double)pTo["v"] * sh;

            // Pickup click:
            ui.SendSyntheticMouse("move", fx, fy, "none", 0, 0, 0);
            yield return new WaitForSecondsRealtime(0.020f);
            long pickT0 = Stopwatch.GetTimestamp();
            ui.SendSyntheticMouse("down", fx, fy, "left", 1, 0, 1);
            yield return new WaitForSecondsRealtime(0.030f);
            ui.SendSyntheticMouse("up", fx, fy, "left", 0, 0, 1);
            float waited = 0f;
            while (!StationEditSession.HasCarried && waited < 0.6f) {
                waited += Time.unscaledDeltaTime;
                yield return null;
            }
            yield return new WaitForEndOfFrame();
            double pickupMs = (Stopwatch.GetTimestamp() - pickT0) * TicksToMs;
            bool pickedUp = StationEditSession.HasCarried;
            if (!pickedUp) {
                movesOut.Add(new JObject { ["op"] = opLabel, ["pickedUp"] = false });
                yield break;
            }

            // Hover sweep to destination:
            for (int s = 1; s <= 5; s++) {
                double t = s / 5.0;
                ui.SendSyntheticMouse("move", fx + (tx - fx) * t, fy + (ty - fy) * t, "none", 0, 0, 0);
                yield return new WaitForSecondsRealtime(0.018f);
            }

            // Drop click:
            var dropRecs = new JArray();
            yield return ClickPointerAndWaitCommit(host, (double)pTo["u"], (double)pTo["v"], "left", 1, opLabel + "-drop", dropRecs, allCommits);
            movesOut.Add(new JObject {
                ["op"] = opLabel,
                ["pickedUp"] = true,
                ["pickupToPresentMs"] = Math.Round(pickupMs, 3),
                ["drop"] = dropRecs.Count > 0 ? dropRecs[0] : JValue.CreateNull(),
            });
        }

        IEnumerator RunSignEditCoroutine(
            StationGameHost host, string signId, int variantIndex,
            string opLabel, JArray signsOut, List<JObject> allCommits) {
            StationEditProfileCommandHandler.DrainSamplesJson(clear: true);
            int revBefore = host.CurrentRevision;
            var faces = new JObject {
                ["front"] = new JArray {
                    new JObject { ["id"] = "c1", ["kind"] = "arrow", ["dir"] = variantIndex % 2 == 0 ? "left" : "right", ["x"] = 0.25 },
                    new JObject { ["id"] = "c2", ["kind"] = "text", ["text"] = variantIndex % 2 == 0 ? "11号线站台\nLine 11 Platform" : "天河公园出口\nTianhe Park Exit", ["x"] = 0.95 },
                },
            };
            long t0 = Stopwatch.GetTimestamp();
            StationEditProfiling.NoteNativePointerRelease(t0);
            host.BrowserCommand(new JObject {
                ["schemaVersion"] = 2,
                ["id"] = "sbench-sign-" + variantIndex,
                ["sessionId"] = host.ClientSessionId,
                ["expectedRevision"] = revBefore,
                ["type"] = "sign.commit",
                ["payload"] = new JObject {
                    ["signId"] = signId,
                    ["faces"] = faces,
                },
            }.ToString(Formatting.None));

            var tmp = new JArray();
            yield return CollectCommitRecord(host, revBefore, t0, opLabel, tmp, allCommits);

            // Wait for async React canvas sign repaint (`signRequest` -> `sign.faceReady`) to settle:
            float waited = 0f;
            while (waited < 3.0f) {
                var st = host.BuildStatePayload();
                int pending = (int?)st["sign"]?["pending"] ?? 0;
                if (pending == 0) break;
                waited += Time.unscaledDeltaTime;
                yield return null;
            }
            yield return new WaitForEndOfFrame();
            double totalWithArtworkMs = (Stopwatch.GetTimestamp() - t0) * TicksToMs;

            var rec = tmp.Count > 0 ? (JObject)tmp[0].DeepClone() : new JObject { ["op"] = opLabel, ["committed"] = false };
            rec["signId"] = signId;
            rec["commitToArtworkPresentedMs"] = Math.Round(totalWithArtworkMs, 3);
            signsOut.Add(rec);
        }

        IEnumerator ClickPointerAndWaitCommit(
            StationGameHost host, double u, double v, string button, int buttonBit,
            string opLabel, JArray recordsOut, List<JObject> allCommits) {
            var ui = StationDesktopUiPresenter.Active;
            double sw = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width);
            double sh = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height);
            double px = u * sw, py = v * sh;

            StationEditProfileCommandHandler.DrainSamplesJson(clear: true);
            StationSessionProfiler.DrainPointerDropsJson(clear: true);
            int revBefore = host.CurrentRevision;

            ui.SendSyntheticMouse("move", px, py, "none", 0, 0, 0);
            yield return null;
            ui.SendSyntheticMouse("down", px, py, button, buttonBit, 0, 1);
            yield return null;
            long releaseTick = Stopwatch.GetTimestamp();
            ui.SendSyntheticMouse("up", px, py, button, 0, 0, 1);

            yield return CollectCommitRecord(host, revBefore, releaseTick, opLabel, recordsOut, allCommits);
        }

        IEnumerator RunDragCommitCoroutine(
            StationGameHost host, double u0, double v0, double u1, double v1,
            string button, int buttonBit, int steps, string opLabel,
            JArray recordsOut, List<JObject> allCommits) {
            var ui = StationDesktopUiPresenter.Active;
            double sw = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width);
            double sh = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height);
            double x0 = u0 * sw, y0 = v0 * sh;
            double x1 = u1 * sw, y1 = v1 * sh;

            StationEditProfileCommandHandler.DrainSamplesJson(clear: true);
            int revBefore = host.CurrentRevision;

            ui.SendSyntheticMouse("move", x0, y0, "none", 0, 0, 0);
            yield return null;
            ui.SendSyntheticMouse("down", x0, y0, button, buttonBit, 0, 1);
            yield return new WaitForSecondsRealtime(0.175f);
            for (int s = 1; s <= steps; s++) {
                double t = (double)s / steps;
                ui.SendSyntheticMouse("move", x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, "none", buttonBit, 0, 0);
                yield return new WaitForSecondsRealtime(0.020f);
            }
            long releaseTick = Stopwatch.GetTimestamp();
            ui.SendSyntheticMouse("up", x1, y1, button, 0, 0, 1);

            yield return CollectCommitRecord(host, revBefore, releaseTick, opLabel, recordsOut, allCommits);
        }

        IEnumerator SendCtrlShortcutAndWaitCommit(
            StationGameHost host, int vk, string domKey, string domCode,
            string opLabel, JArray recordsOut, List<JObject> allCommits) {
            var ui = StationDesktopUiPresenter.Active;
            StationEditProfileCommandHandler.DrainSamplesJson(clear: true);
            int revBefore = host.CurrentRevision;

            const int ctrlMod = 2;
            long releaseTick = Stopwatch.GetTimestamp();
            StationEditProfiling.NoteNativePointerRelease(releaseTick);
            ui.SendSyntheticKey("down", 0x11, "Control", "ControlLeft", ctrlMod);
            ui.SendSyntheticKey("down", vk, domKey, domCode, ctrlMod);
            ui.SendSyntheticKey("up", vk, domKey, domCode, ctrlMod);
            ui.SendSyntheticKey("up", 0x11, "Control", "ControlLeft", 0);

            yield return CollectCommitRecord(host, revBefore, releaseTick, opLabel, recordsOut, allCommits);
        }

        IEnumerator CollectCommitRecord(
            StationGameHost host, int revBefore, long releaseTick,
            string opLabel, JArray recordsOut, List<JObject> allCommits) {
            float waited = 0f;
            bool committed = false;
            double wallCommitMs = -1;
            double wallPresentMs = -1;

            while (waited < 4.0f) {
                if (!committed && host.CurrentRevision > revBefore) {
                    committed = true;
                    wallCommitMs = (Stopwatch.GetTimestamp() - releaseTick) * TicksToMs;
                    yield return new WaitForEndOfFrame();
                    wallPresentMs = (Stopwatch.GetTimestamp() - releaseTick) * TicksToMs;
                    break;
                }
                waited += Time.unscaledDeltaTime;
                yield return null;
            }

            yield return null;
            var samples = StationEditProfileCommandHandler.DrainSamplesJson(clear: true);

            if (!committed) {
                var miss = new JObject {
                    ["op"] = opLabel,
                    ["committed"] = false,
                    ["revisionBefore"] = revBefore,
                    ["revisionAfter"] = host.CurrentRevision,
                    ["dropReasons"] = StationSessionProfiler.DrainPointerDropsJson(clear: true),
                };
                recordsOut.Add(miss);
                allCommits.Add(miss);
                yield break;
            }

            JObject authSample = null;
            JObject presentSample = null;
            foreach (JObject s in samples) {
                string st = (string)s["stage"];
                if (st == "authoritative-commit") authSample = s;
                else if (st == "first-frame-presented") presentSample = s;
            }

            double rCommit = authSample?["dispatchToStageMs"] != null && authSample["dispatchToStageMs"].Type != JTokenType.Null
                ? (double)authSample["dispatchToStageMs"] : wallCommitMs;
            double rPresent = presentSample?["dispatchToStageMs"] != null && presentSample["dispatchToStageMs"].Type != JTokenType.Null
                ? (double)presentSample["dispatchToStageMs"] : wallPresentMs;

            string topStage = "";
            double topStageMs = 0;
            var stagesArr = authSample?["metrics"]?["stages"] as JArray;
            if (stagesArr != null) {
                foreach (JObject st in stagesArr) {
                    double ms = (double?)st["ms"] ?? 0;
                    if (ms > topStageMs) { topStageMs = ms; topStage = (string)st["stage"] ?? ""; }
                }
            }

            var rec = new JObject {
                ["op"] = opLabel,
                ["committed"] = true,
                ["revision"] = host.CurrentRevision,
                ["releaseToCommitMs"] = Math.Round(rCommit, 3),
                ["releaseToFirstFrameMs"] = Math.Round(rPresent, 3),
                ["hostCommandToCommitMs"] = authSample != null ? authSample["ms"] : JValue.CreateNull(),
                ["hostCommandToPresentMs"] = presentSample != null ? presentSample["ms"] : JValue.CreateNull(),
                ["allocatedBytes"] = authSample != null ? authSample["allocatedBytes"] : 0,
                ["topStage"] = topStage,
                ["topStageMs"] = Math.Round(topStageMs, 3),
                ["metrics"] = authSample?["metrics"]?.DeepClone() ?? JValue.CreateNull(),
            };
            recordsOut.Add(rec);
            allCommits.Add(rec);
        }

        IEnumerator MeasureIdleFramesCoroutine(float durationSec, double[] outMedianAndOnePctLow) {
            var list = new List<double>(256);
            double start = Time.realtimeSinceStartupAsDouble;
            while (Time.realtimeSinceStartupAsDouble - start < durationSec) {
                yield return null;
                double dt = Time.unscaledDeltaTime * 1000.0;
                if (dt > 0.0 && dt < 5000.0) list.Add(dt);
            }
            if (list.Count == 0) { outMedianAndOnePctLow[0] = 0; outMedianAndOnePctLow[1] = 0; yield break; }
            list.Sort();
            outMedianAndOnePctLow[0] = list[list.Count / 2];
            int tailStart = Math.Min(list.Count - 1, (int)Math.Floor(list.Count * 0.99));
            double tailAvg = list.Skip(tailStart).Average();
            outMedianAndOnePctLow[1] = tailAvg > 0.001 ? 1000.0 / tailAvg : 0.0;
        }

        // =====================================================================
        // Deterministic spatial target discovery on Tianhe Park
        // =====================================================================

        static void SetToolAndLevel(StationGameHost host, int level, string tool, JObject settings = null, bool cutaway = false) {
            HostCmd(host, "view.set", new JObject { ["key"] = "cutaway", ["value"] = cutaway });
            HostCmd(host, "view.set", new JObject { ["key"] = "showLevels", ["value"] = false });
            HostCmd(host, "view.set", new JObject { ["key"] = "level", ["value"] = level });
            HostCmd(host, "tool.set", new JObject {
                ["tool"] = tool,
                ["settings"] = settings ?? new JObject(),
            });
            host.PublishStateNow();
        }

        /// <summary>
        /// Sets tool/level on the host and waits for WebView2's React shell to adopt the new
        /// <c>toolGeneration</c> and <c>documentRevision</c> before starting a timed burst or gesture.
        /// Never called mid-burst so 10 Hz backpressure remains completely unthrottled.
        /// </summary>
        static IEnumerator SetToolAndLevelAndSyncCoroutine(
            StationGameHost host, int level, string tool, JObject settings = null, bool cutaway = false) {
            SetToolAndLevel(host, level, tool, settings, cutaway);
            int targetGen = StationToolSelection.Generation;
            int targetRev = host.CurrentRevision;
            var ui = StationDesktopUiPresenter.Active;
            if (ui == null) {
                for (int f = 0; f < 6; f++) yield return null;
                yield break;
            }
            double midX = Math.Max(1, ui.TextureWidth > 0 ? ui.TextureWidth : Screen.width) * 0.5;
            double midY = Math.Max(1, ui.TextureHeight > 0 ? ui.TextureHeight : Screen.height) * 0.5;
            float waited = 0f;
            float nextPing = 0f;
            int toggle = 0;
            while (waited < 1.5f) {
                if (StationPointerEvent.LastClientToolGeneration == targetGen &&
                    StationPointerEvent.LastClientDocumentRevision >= targetRev) {
                    break;
                }
                if (waited >= nextPing) {
                    toggle ^= 1;
                    ui.SendSyntheticMouse("move", midX + toggle * 2.0, midY, "none", 0, 0, 0);
                    nextPing = waited + 0.04f;
                }
                waited += Time.unscaledDeltaTime;
                yield return null;
            }
            for (int f = 0; f < 3; f++) yield return null;
        }

        static JObject ProbeCoord(StationGameHost host, StationCellKey cell, bool focus = true, float distance = 26f, bool solidCenter = false, bool exactCell = false) {
            var raw = HostCmd(host, "edit.probe", new JObject {
                ["kind"] = "coord",
                ["cell"] = new JArray(cell.X, cell.Y, cell.Z),
                ["focus"] = focus,
                ["distance"] = distance,
                ["solidCenter"] = solidCenter,
                ["exactCell"] = exactCell,
            });
            return JObject.Parse(raw)["payload"]?["probe"] as JObject;
        }

        static HashSet<(int x, int y)> BuildOccupiedFloorMap(StationGameHost host, int z) {
            var occupied = new HashSet<(int x, int y)>();
            foreach (var m in host.Document.Modules) {
                if (m.Z != z) continue;
                if (m.Type == "lawn" || m.Type == "sidewalk") continue;
                int mw = Math.Max(1, m.Width);
                int md = Math.Max(1, m.Depth);
                for (int dx = -1; dx <= mw; dx++) {
                    for (int dy = -1; dy <= md; dy++) {
                        occupied.Add((m.X + dx, m.Y + dy));
                    }
                }
            }
            return occupied;
        }

        static bool IsOpenFloorCell(StationGameHost host, int x, int y, int z, HashSet<(int x, int y)> occupied) {
            var c = host.Index.GetCell(x, y, z);
            if (c == null || !c.IsSolid) return false;
            for (int zUp = z + 1; zUp <= z + 3; zUp++) {
                if (host.Index.GetCell(x, y, zUp)?.IsSolid == true) return false;
            }
            return !occupied.Contains((x, y));
        }

        static List<StationCellKey> FindOpenFloorRow(StationGameHost host, int z, int count, int spacing, HashSet<StationCellKey> used) {
            var b = host.Index.Bounds;
            var occupied = BuildOccupiedFloorMap(host, z);
            var best = new List<StationCellKey>();
            int midX = (b.MinX + b.MaxX) / 2;
            int midY = (b.MinY + b.MaxY) / 2;
            for (int r = 0; r <= 70; r += 2) {
                for (int dy = -r; dy <= r; dy += 2) {
                    int y = midY + dy;
                    var run = new List<StationCellKey>(count);
                    for (int x = midX - r; x <= midX + r; x += spacing) {
                        var k = new StationCellKey(x, y, z);
                        if (used.Contains(k) || !IsOpenFloorCell(host, x, y, z, occupied)) {
                            if (run.Count > best.Count) best = new List<StationCellKey>(run);
                            run.Clear();
                            continue;
                        }
                        run.Add(k);
                        if (run.Count >= count) {
                            foreach (var cell in run) used.Add(cell);
                            return run;
                        }
                    }
                    if (run.Count > best.Count) best = new List<StationCellKey>(run);
                }
            }
            foreach (var cell in best) used.Add(cell);
            return best;
        }

        static List<StationCellKey> FindOpenFloorCluster(StationGameHost host, int z, int count, int spacing, HashSet<StationCellKey> used) {
            var b = host.Index.Bounds;
            var occupied = BuildOccupiedFloorMap(host, z);
            var res = new List<StationCellKey>(count);
            int midX = (b.MinX + b.MaxX) / 2;
            int midY = (b.MinY + b.MaxY) / 2;
            int step = Math.Max(1, spacing);
            for (int r = 0; r <= 90 && res.Count < count; r += step) {
                for (int dy = -r; dy <= r && res.Count < count; dy += step) {
                    for (int dx = -r; dx <= r && res.Count < count; dx += step) {
                        if (r > 0 && Math.Abs(dx) != r && Math.Abs(dy) != r) continue;
                        int x = midX + dx, y = midY + dy;
                        var k = new StationCellKey(x, y, z);
                        if (used.Contains(k) || !IsOpenFloorCell(host, x, y, z, occupied)) continue;
                        used.Add(k);
                        res.Add(k);
                    }
                }
            }
            return res;
        }

        static List<StationCellKey> FindEmptyCellCluster(StationGameHost host, int z, int count, int spacing, HashSet<StationCellKey> used) {
            var b = host.Index.Bounds;
            int baseX = b.MaxX + 5;
            int baseY = (b.MinY + b.MaxY) / 2 - 4;
            int step = Math.Max(1, spacing);
            int cols = Math.Min(count, 5);
            var res = new List<StationCellKey>(count);
            for (int i = 0; i < count * 4 && res.Count < count; i++) {
                int gx = i % cols;
                int gy = i / cols;
                var k = new StationCellKey(baseX + gx * step, baseY + gy * step, z);
                if (!used.Contains(k) && host.Index.GetCell(k) == null) {
                    used.Add(k);
                    res.Add(k);
                }
            }
            return res;
        }

        static List<StationCellKey> FindEmptyCellRow(StationGameHost host, int z, int count, int spacing, HashSet<StationCellKey> used) {
            var b = host.Index.Bounds;
            int y = (b.MinY + b.MaxY) / 2;
            var res = new List<StationCellKey>(count);
            for (int i = 0; i < count; i++) {
                var k = new StationCellKey(b.MaxX + 5 + i * spacing, y, z);
                if (!used.Contains(k) && host.Index.GetCell(k) == null) {
                    used.Add(k);
                    res.Add(k);
                }
            }
            return res;
        }

        static StationCellKey? FindEmptyRectOrigin(StationGameHost host, int z, int w, int h, HashSet<StationCellKey> used) {
            var b = host.Index.Bounds;
            var origin = new StationCellKey(b.MaxX + 6, (b.MinY + b.MaxY) / 2 + 8, z);
            for (int dx = 0; dx < w; dx++)
                for (int dy = 0; dy < h; dy++)
                    used.Add(new StationCellKey(origin.X + dx, origin.Y + dy, z));
            return origin;
        }

        static StationCellKey? FindOpenFloorRectOrigin(StationGameHost host, int z, int w, int h, HashSet<StationCellKey> used) {
            var b = host.Index.Bounds;
            int midX = (b.MinX + b.MaxX) / 2;
            int midY = (b.MinY + b.MaxY) / 2;
            for (int r = 0; r <= 75; r += 3) {
                for (int dx = -r; dx <= r; dx += 3) {
                    for (int dy = -r; dy <= r; dy += 3) {
                        int ox = midX + dx, oy = midY + dy;
                        bool ok = true;
                        for (int x = ox; x < ox + w && ok; x++) {
                            for (int y = oy; y < oy + h && ok; y++) {
                                var k = new StationCellKey(x, y, z);
                                if (used.Contains(k) || host.Index.GetCell(k)?.IsSolid != true) ok = false;
                            }
                        }
                        if (ok) {
                            for (int x = ox; x < ox + w; x++)
                                for (int y = oy; y < oy + h; y++)
                                    used.Add(new StationCellKey(x, y, z));
                            return new StationCellKey(ox, oy, z);
                        }
                    }
                }
            }
            return null;
        }

        static StationCellKey? FindLawnRectOrigin(StationGameHost host, int w, int h) {
            var lawnSet = new HashSet<(int x, int y)>();
            foreach (var m in host.Document.Modules) {
                if (m.Z == 0 && m.Type == "lawn") lawnSet.Add((m.X, m.Y));
            }
            foreach (var (ox, oy) in lawnSet) {
                bool ok = true;
                for (int dx = 0; dx < w && ok; dx++)
                    for (int dy = 0; dy < h && ok; dy++)
                        if (!lawnSet.Contains((ox + dx, oy + dy))) ok = false;
                if (ok) return new StationCellKey(ox, oy, 0);
            }
            return null;
        }

        static List<string> FindEditableSigns(StationGameHost host, int z, int maxCount) {
            var list = new List<string>(maxCount);
            foreach (var m in host.Document.Modules) {
                if (m.Z == z && (m.Type == "sign-ceiling" || m.Type == "sign-wall")) {
                    list.Add(m.Id);
                    if (list.Count >= maxCount) break;
                }
            }
            return list;
        }

        // =====================================================================
        // Summary builders
        // =====================================================================

        static JObject SummarizeFrames(List<double> frames) {
            if (frames == null || frames.Count == 0) return new JObject { ["count"] = 0 };
            var sorted = new List<double>(frames);
            sorted.Sort();
            double avg = sorted.Average();
            int tailStart = Math.Min(sorted.Count - 1, (int)Math.Floor(sorted.Count * 0.99));
            double tailAvg = sorted.Skip(tailStart).Average();
            return new JObject {
                ["count"] = sorted.Count,
                ["averageFps"] = Math.Round(avg > 0.001 ? 1000.0 / avg : 0.0, 1),
                ["onePercentLowFps"] = Math.Round(tailAvg > 0.001 ? 1000.0 / tailAvg : 0.0, 1),
                ["p50Ms"] = Math.Round(sorted[sorted.Count / 2], 3),
                ["p95Ms"] = Math.Round(sorted[Math.Min(sorted.Count - 1, (int)(sorted.Count * 0.95))], 3),
                ["maxMs"] = Math.Round(sorted[sorted.Count - 1], 3),
            };
        }

        static JObject SummarizeCommitRecords(JArray records) {
            var commitVals = new List<double>();
            var presentVals = new List<double>();
            var hostPresentVals = new List<double>();
            int misses = 0, fallbacks = 0;
            foreach (JObject r in records) {
                if ((bool?)r["committed"] != true) { misses++; continue; }
                commitVals.Add((double?)r["releaseToCommitMs"] ?? 0.0);
                presentVals.Add((double?)r["releaseToFirstFrameMs"] ?? 0.0);
                if (r["hostCommandToPresentMs"] != null && r["hostCommandToPresentMs"].Type != JTokenType.Null) {
                    hostPresentVals.Add((double)r["hostCommandToPresentMs"]);
                }
                var m = r["metrics"] as JObject;
                if (m != null && !((bool?)m["usedLocalDocument"] == true && (bool?)m["usedRetainedView"] == true)) {
                    fallbacks++;
                }
            }
            return new JObject {
                ["committed"] = commitVals.Count,
                ["misses"] = misses,
                ["fallbacks"] = fallbacks,
                ["releaseToCommitMs"] = StationSessionProfiler.SummarizeValues(commitVals),
                ["releaseToFirstFrameMs"] = StationSessionProfiler.SummarizeValues(presentVals),
                ["hostCommandToPresentMs"] = StationSessionProfiler.SummarizeValues(hostPresentVals),
            };
        }

        static JObject BuildOverallSummary(List<JObject> allCommits, List<JObject> allBursts) {
            var commitVals = new List<double>();
            var presentVals = new List<double>();
            var hostPresentVals = new List<double>();
            int misses = 0, fallbacks = 0;
            var spikes = new List<(double e2eMs, double hostMs, string op, string topStage, double topStageMs)>();

            foreach (var r in allCommits) {
                if ((bool?)r["committed"] != true) { misses++; continue; }
                double pMs = (double?)r["releaseToFirstFrameMs"] ?? 0.0;
                double hMs = (double?)r["hostCommandToPresentMs"] ?? pMs;
                commitVals.Add((double?)r["releaseToCommitMs"] ?? pMs);
                presentVals.Add(pMs);
                if (r["hostCommandToPresentMs"] != null && r["hostCommandToPresentMs"].Type != JTokenType.Null) {
                    hostPresentVals.Add((double)r["hostCommandToPresentMs"]);
                }
                spikes.Add((pMs, hMs, (string)r["op"] ?? "", (string)r["topStage"] ?? "", (double?)r["topStageMs"] ?? 0));
                var m = r["metrics"] as JObject;
                if (m != null && !((bool?)m["usedLocalDocument"] == true && (bool?)m["usedRetainedView"] == true)) {
                    fallbacks++;
                }
            }
            spikes.Sort((a, b) => b.e2eMs.CompareTo(a.e2eMs));
            var topSpikes = new JArray();
            for (int i = 0; i < Math.Min(10, spikes.Count); i++) {
                topSpikes.Add(new JObject {
                    ["op"] = spikes[i].op,
                    ["presentMs"] = Math.Round(spikes[i].e2eMs, 2),
                    ["hostPresentMs"] = Math.Round(spikes[i].hostMs, 2),
                    ["topStage"] = spikes[i].topStage,
                    ["topStageMs"] = Math.Round(spikes[i].topStageMs, 2),
                });
            }

            int burstIntended = 0, burstCommitted = 0, burstDropped = 0;
            foreach (var b in allBursts) {
                burstIntended += (int?)b["intendedClicks"] ?? 0;
                burstCommitted += (int?)b["committedClicks"] ?? 0;
                burstDropped += (int?)b["droppedClicks"] ?? 0;
            }

            return new JObject {
                ["totalCommits"] = commitVals.Count,
                ["totalMisses"] = misses,
                ["totalFallbacks"] = fallbacks,
                ["commitMs"] = StationSessionProfiler.SummarizeValues(commitVals),
                ["presentMs"] = StationSessionProfiler.SummarizeValues(presentVals),
                ["hostPresentMs"] = StationSessionProfiler.SummarizeValues(hostPresentVals),
                ["burstTotals"] = new JObject {
                    ["burstCount"] = allBursts.Count,
                    ["intendedClicks"] = burstIntended,
                    ["committedClicks"] = burstCommitted,
                    ["droppedClicks"] = burstDropped,
                },
                ["topSpikes"] = topSpikes,
            };
        }
    }
}

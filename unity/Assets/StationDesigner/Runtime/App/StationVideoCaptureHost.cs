using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Metro.App.Views;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Unity.Collections;
using UnityEngine;
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;

namespace Metro.App {
    /// <summary>
    /// Opt-in deterministic offline demo-video capture server for the Windows standalone player
    /// (<c>MetroStation.exe -metroVideoPort &lt;port&gt; -metroSimSync</c>).
    /// Completely inert (zero hooks or allocations) unless <c>-metroVideoPort</c> is passed.
    ///
    /// Listens on loopback TCP for newline-delimited JSON RPC requests from
    /// <c>tools/demo-video/unity-capture.mjs</c>, steps simulation/camera/UI deterministically
    /// without wall-clock drift, renders into an offscreen sRGB <see cref="RenderTexture"/>
    /// (with optional straight-alpha WebView2 React UI compositing), and pipes raw RGBA frames
    /// directly into <c>ffmpeg</c> stdin for 100% locked 30/60 fps video output.
    /// </summary>
    public sealed class StationVideoCaptureHost : MonoBehaviour {
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
        sealed class PendingRequest {
            public string Id;
            public string Method;
            public JObject Params;
        }

        int listenPort;
        TcpListener listener;
        TcpClient activeClient;
        CancellationTokenSource serverCts;
        readonly ConcurrentQueue<PendingRequest> incoming = new ConcurrentQueue<PendingRequest>();
        readonly ConcurrentQueue<string> outgoing = new ConcurrentQueue<string>();
        readonly AutoResetEvent outgoingSignal = new AutoResetEvent(false);

        readonly List<string> capturedErrors = new List<string>();
        bool logHooked;

        // Offscreen render & FFmpeg pipe state
        RenderTexture sceneRt;
        RenderTexture resolveRt;
        Material compositeMat;
        int rtWidth;
        int rtHeight;
        byte[] readbackBuffer;

        FfmpegPipeProcess ffmpegProcess;
        StringBuilder ffmpegStderr;
        int recordingWidth;
        int recordingHeight;
        int recordingFps;
        int recordedFrames;
        bool recordingCompositeUi;
        bool recordingFlipY;
        Stopwatch recordingStopwatch;

        int evalSeq;
        bool quitRequested;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Bootstrap() {
            if (!Application.isPlaying) return;
            var args = Environment.GetCommandLineArgs();
            int idx = Array.IndexOf(args, "-metroVideoPort");
            if (idx < 0 || idx + 1 >= args.Length) return;
            if (!int.TryParse(args[idx + 1], NumberStyles.Integer, CultureInfo.InvariantCulture, out int port) || port <= 0) return;

            StationGameHost.PauseAutoTick = true;
            Application.runInBackground = true;
            QualitySettings.vSyncCount = 0;
            Application.targetFrameRate = -1;
            ForceCaptureRenderQuality();
            if (!Application.isEditor) {
                // Keep desktop window compact so capture never depends on monitor size/DPI.
                Screen.SetResolution(1280, 720, FullScreenMode.Windowed);
            }

            var go = new GameObject("StationVideoCaptureHost") { hideFlags = HideFlags.DontSave };
            DontDestroyOnLoad(go);
            var runner = go.AddComponent<StationVideoCaptureHost>();
            runner.listenPort = port;
        }

        void Awake() {
            Application.logMessageReceived += OnUnityLog;
            logHooked = true;
        }

        void OnDestroy() {
            if (logHooked) {
                Application.logMessageReceived -= OnUnityLog;
                logHooked = false;
            }
            StationGameHost.PauseAutoTick = false;
            AbortFfmpeg();
            ReleaseRenderTargets();
            StopServer();
        }

        void OnUnityLog(string condition, string stackTrace, LogType type) {
            if (type == LogType.Error || type == LogType.Exception || type == LogType.Assert) {
                lock (capturedErrors) {
                    if (capturedErrors.Count < 128) {
                        capturedErrors.Add(type + ": " + condition);
                    }
                }
            }
        }

        IEnumerator Start() {
            StartServer();
            while (!quitRequested) {
                if (incoming.TryDequeue(out var req)) {
                    yield return HandleRequestCoroutine(req);
                } else {
                    yield return null;
                }
            }

            AbortFfmpeg();
            ReleaseRenderTargets();
            StopServer();
            if (StationDesktopUiPresenter.Active != null) {
                try { Destroy(StationDesktopUiPresenter.Active.gameObject); } catch { }
            }
            yield return null;
            yield return null;
            Application.Quit(0);
            if (!Application.isEditor) {
                try { Process.GetCurrentProcess().Kill(); } catch { }
            }
        }

        void StartServer() {
            serverCts = new CancellationTokenSource();
            listener = new TcpListener(IPAddress.Loopback, listenPort);
            listener.Start();
            var token = serverCts.Token;
            _ = Task.Run(() => ServerLoopAsync(listener, token));
            UnityEngine.Debug.Log("[VideoCapture] Listening on 127.0.0.1:" + listenPort);
        }

        void StopServer() {
            var cts = serverCts;
            serverCts = null;
            try { cts?.Cancel(); } catch { }
            try { activeClient?.Close(); } catch { }
            activeClient = null;
            try { listener?.Stop(); } catch { }
            listener = null;
            try { outgoingSignal.Set(); } catch { }
            try { cts?.Dispose(); } catch { }
        }

        async Task ServerLoopAsync(TcpListener server, CancellationToken token) {
            try {
                while (!token.IsCancellationRequested) {
                    var client = await server.AcceptTcpClientAsync();
                    client.NoDelay = true;
                    activeClient = client;
                    try {
                        using var stream = client.GetStream();
                        using var reader = new StreamReader(stream, new UTF8Encoding(false));
                        using var writer = new StreamWriter(stream, new UTF8Encoding(false)) { AutoFlush = true };

                        using var connCts = CancellationTokenSource.CreateLinkedTokenSource(token);
                        var writerTask = Task.Run(async () => {
                            while (!connCts.Token.IsCancellationRequested) {
                                outgoingSignal.WaitOne(20);
                                while (outgoing.TryDequeue(out string line)) {
                                    await writer.WriteLineAsync(line);
                                }
                            }
                        }, connCts.Token);

                        while (!token.IsCancellationRequested) {
                            string line = await reader.ReadLineAsync();
                            if (line == null) break;
                            if (line.Length == 0) continue;
                            try {
                                var obj = JObject.Parse(line);
                                incoming.Enqueue(new PendingRequest {
                                    Id = (string)obj["id"] ?? "",
                                    Method = (string)obj["method"] ?? "",
                                    Params = obj["params"] as JObject ?? new JObject(),
                                });
                            } catch (Exception parseEx) {
                                SendReply("", false, null, "bad-json: " + parseEx.Message);
                            }
                        }

                        connCts.Cancel();
                        outgoingSignal.Set();
                        try { await writerTask; } catch { }
                    } finally {
                        try { client.Close(); } catch { }
                        if (ReferenceEquals(activeClient, client)) activeClient = null;
                    }
                }
            } catch {
                // Normal shutdown.
            }
        }

        void SendReply(string id, bool ok, JToken result, string error = null) {
            var envelope = new JObject {
                ["id"] = id ?? "",
                ["ok"] = ok,
            };
            if (ok) envelope["result"] = result ?? new JObject();
            else envelope["error"] = error ?? "unknown-error";
            outgoing.Enqueue(envelope.ToString(Formatting.None));
            outgoingSignal.Set();
        }

        // ------------------------------------------------------------------ RPC dispatch

        IEnumerator HandleRequestCoroutine(PendingRequest req) {
            JToken result = null;
            string error = null;
            bool ok = true;

            IEnumerator work = null;
            try {
                work = Dispatch(req.Method, req.Params, r => result = r);
            } catch (Exception ex) {
                ok = false;
                error = ex.Message + "\n" + ex.StackTrace;
                UnityEngine.Debug.LogException(ex);
            }

            if (ok && work != null) {
                var stack = new Stack<IEnumerator>();
                stack.Push(work);
                while (stack.Count > 0) {
                    var top = stack.Peek();
                    bool moved;
                    object yielded = null;
                    try {
                        moved = top.MoveNext();
                        if (moved) yielded = top.Current;
                    } catch (Exception ex) {
                        ok = false;
                        error = ex.Message + "\n" + ex.StackTrace;
                        UnityEngine.Debug.LogException(ex);
                        break;
                    }
                    if (!moved) {
                        stack.Pop();
                        continue;
                    }
                    if (yielded is IEnumerator child) stack.Push(child);
                    else yield return yielded;
                }
            }

            SendReply(req.Id, ok, result, error);
        }

        IEnumerator Dispatch(string method, JObject p, Action<JToken> setResult) {
            switch (method) {
                case "ping":
                    setResult(new JObject { ["pong"] = true });
                    yield break;
                case "waitReady":
                    yield return HandleWaitReady(p, setResult);
                    yield break;
                case "openDemo":
                    yield return HandleOpenDemo(p, setResult);
                    yield break;
                case "openDocument":
                    yield return HandleOpenDocument(p, setResult);
                    yield break;
                case "bridge":
                    yield return HandleBridge(p, setResult);
                    yield break;
                case "setPresentation":
                    yield return HandleSetPresentation(p, setResult);
                    yield break;
                case "setCamera":
                    HandleSetCamera(p, setResult);
                    yield break;
                case "setSection":
                    HandleSetSection(p, setResult);
                    yield break;
                case "setExploded":
                    HandleSetExploded(p, setResult);
                    yield break;
                case "simFastForward":
                    yield return HandleSimFastForward(p, setResult);
                    yield break;
                case "query":
                    HandleQuery(p, setResult);
                    yield break;
                case "setPreview":
                    HandleSetPreview(p, setResult);
                    yield break;
                case "clearErrors":
                    lock (capturedErrors) { capturedErrors.Clear(); }
                    setResult(new JObject { ["cleared"] = true });
                    yield break;
                case "ui.eval":
                    yield return HandleUiEval(p, setResult);
                    yield break;
                case "ui.mouse":
                    yield return HandleUiMouse(p, setResult);
                    yield break;
                case "ui.key":
                    yield return HandleUiKey(p, setResult);
                    yield break;
                case "ui.captureFrame":
                    yield return HandleUiCaptureFrame(p, setResult);
                    yield break;
                case "capture.still":
                    yield return HandleCaptureStill(p, setResult);
                    yield break;
                case "capture.start":
                    HandleCaptureStart(p, setResult);
                    yield break;
                case "capture.frame":
                    yield return HandleCaptureFrame(p, setResult);
                    yield break;
                case "capture.batch":
                    yield return HandleCaptureBatch(p, setResult);
                    yield break;
                case "capture.finish":
                    HandleCaptureFinish(setResult);
                    yield break;
                case "quit":
                    quitRequested = true;
                    setResult(new JObject { ["quitting"] = true });
                    yield break;
                default:
                    throw new InvalidOperationException("Unknown video capture method: " + method);
            }
        }

        // ------------------------------------------------------------------ Ready & loading

        IEnumerator HandleWaitReady(JObject p, Action<JToken> setResult) {
            float timeout = (float?)p["timeoutSeconds"] ?? 45f;
            float elapsed = 0f;
            StationGameHost host = null;
            while (elapsed < timeout) {
                host = StationGameHost.ResolveActive();
                var presenter = StationDesktopUiPresenter.Active;
                var rig = StationViewFeature.Active;
                if (host != null && host.IsLoaded && rig != null && presenter != null && presenter.IsWebReady) {
                    break;
                }
                elapsed += Time.unscaledDeltaTime;
                yield return null;
            }
            if (host == null || !host.IsLoaded || StationViewFeature.Active == null) {
                throw new TimeoutException("StationGameHost / StationViewRig did not initialize within timeout.");
            }
            var ui = StationDesktopUiPresenter.Active;
            if (ui == null || !ui.IsWebReady) {
                throw new TimeoutException("StationDesktopUiPresenter / WebView2 did not become ready within timeout.");
            }

            StationGameHost.PauseAutoTick = true;
            ui.SuppressPhysicalInput = true;
            ui.SuppressOverlayDisplay = true;
            int uiW = (int?)p["uiWidth"] ?? 2560;
            int uiH = (int?)p["uiHeight"] ?? 1440;
            ui.ViewportScaleOverride = 1.0;
            ui.ViewportSizeOverride = new Vector2Int(uiW, uiH);

            ForceCaptureRenderQuality();
            // Default video/art capture sessions to lossless Ultra before opening the first station.
            SendHostCommand(host, "graphics.set", new JObject { ["profile"] = "ultra" }, publishToUi: false);
            UncapCrowdView();
            for (int i = 0; i < 6; i++) yield return null;

            setResult(new JObject {
                ["gpu"] = SystemInfo.graphicsDeviceName,
                ["gpuApi"] = SystemInfo.graphicsDeviceType.ToString(),
                ["unityVersion"] = Application.unityVersion,
                ["graphicsUVStartsAtTop"] = SystemInfo.graphicsUVStartsAtTop,
                ["colorSpace"] = QualitySettings.activeColorSpace.ToString(),
                ["renderScale"] = ReadPipelineFloat("renderScale", 1f),
                ["msaa"] = ReadPipelineInt("msaaSampleCount", 1),
                ["modelDetail"] = ModelDetailTiers.ProfileName(ModelDetailTiers.Active),
                ["revision"] = host.CurrentRevision,
            });
        }

        IEnumerator HandleOpenDemo(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            string demoId = (string)p["id"] ?? "";
            bool waitArt = (bool?)p["waitArtwork"] ?? true;
            bool publishToUi = (bool?)p["publishToUi"] ?? false;
            CloseExplodedIfOpen();
            int beforeRev = host.CurrentRevision;
            SendHostCommand(host, "station.openDemo", new JObject { ["id"] = demoId }, publishToUi: publishToUi);
            if (!host.IsLoaded || host.CurrentRevision == beforeRev && !string.Equals(host.CurrentSourceId, demoId, StringComparison.OrdinalIgnoreCase)) {
                throw new InvalidOperationException("Failed to open demo: " + demoId);
            }
            UncapCrowdView();
            yield return null;
            if (waitArt) yield return WaitForArtworkCoroutine((float?)p["artworkTimeoutSeconds"] ?? 12f);
            setResult(new JObject {
                ["revision"] = host.CurrentRevision,
                ["station"] = host.Document?.Name ?? "",
                ["cells"] = host.Document?.Cells.Count ?? 0,
                ["modules"] = host.Document?.Modules.Count ?? 0,
            });
        }

        IEnumerator HandleOpenDocument(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            string docJson = (string)p["document"] ?? "";
            string sourceId = (string)p["sourceId"] ?? "video-stage";
            bool waitArt = (bool?)p["waitArtwork"] ?? true;
            bool publishToUi = (bool?)p["publishToUi"] ?? true;
            CloseExplodedIfOpen();
            int beforeRev = host.CurrentRevision;
            SendHostCommand(host, "station.open", new JObject {
                ["document"] = docJson,
                ["sourceId"] = sourceId,
            }, publishToUi: publishToUi);
            if (!host.IsLoaded || host.CurrentRevision == beforeRev) {
                throw new InvalidOperationException("Failed to open document: " + sourceId);
            }
            UncapCrowdView();
            yield return null;
            if (waitArt) yield return WaitForArtworkCoroutine((float?)p["artworkTimeoutSeconds"] ?? 10f);
            setResult(new JObject {
                ["revision"] = host.CurrentRevision,
                ["station"] = host.Document?.Name ?? "",
                ["cells"] = host.Document?.Cells.Count ?? 0,
                ["modules"] = host.Document?.Modules.Count ?? 0,
            });
        }

        IEnumerator WaitForArtworkCoroutine(float timeoutSeconds) {
            var host = RequireHost();
            host.TickFrameSinksNow();
            int settled = 0;
            float elapsed = 0f;
            while (elapsed < timeoutSeconds && settled < 4) {
                StationSignSignage.Pump();
                StationExitArtwork.Pump();
                PsdHeaderArtwork.Cache?.Pump();
                host.TickFrameSinksNow();

                int open =
                    (StationSignSignage.Provider?.OpenRequests ?? 0) +
                    (StationExitArtwork.Provider?.OpenRequests ?? 0) +
                    (PsdHeaderArtwork.Provider?.OpenRequests ?? 0) +
                    (StationCalligraphyArtwork.CurrentScope?.Provider?.OpenRequests ?? 0) +
                    TrainMarkTextureCache.InFlightCount +
                    StationFloorMarkArtwork.InFlightCount;

                if (open == 0) settled++;
                else settled = 0;

                elapsed += Time.unscaledDeltaTime;
                yield return null;
            }
        }

        IEnumerator HandleBridge(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            string type = (string)p["type"] ?? "";
            var payload = p["payload"] as JObject ?? new JObject();
            bool publishToUi = (bool?)p["publishToUi"] ?? false;
            string replyText = SendHostCommand(host, type, payload, publishToUi);
            if ((bool?)p["waitArtwork"] == true) {
                yield return WaitForArtworkCoroutine(8f);
            }
            setResult(string.IsNullOrEmpty(replyText) ? new JObject() : JToken.Parse(replyText));
        }

        string SendHostCommand(StationGameHost host, string type, JObject payload, bool publishToUi) {
            var env = new JObject {
                ["schemaVersion"] = 2,
                ["id"] = "vid-" + (++evalSeq),
                ["sessionId"] = host.ClientSessionId ?? "",
                ["type"] = type,
                ["payload"] = payload ?? new JObject(),
            };
            string json = env.ToString(Formatting.None);
            if (publishToUi) {
                host.BrowserCommand(json);
                return "";
            }
            string reply = host.SendForTest(json);
            return reply;
        }

        // ------------------------------------------------------------------ Presentation / camera / section / exploded

        IEnumerator HandleSetPresentation(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            var rig = RequireRig();
            var presenter = StationDesktopUiPresenter.Active;

            if (p["quality"] != null || p["upscaling"] != null) {
                var gPayload = new JObject();
                if (p["quality"] != null) gPayload["profile"] = (string)p["quality"];
                if (p["upscaling"] != null) gPayload["upscaling"] = (string)p["upscaling"];
                SendHostCommand(host, "graphics.set", gPayload, publishToUi: false);
            }

            if (p["theme"] != null) {
                string theme = (string)p["theme"];
                SendHostCommand(host, "view.set", new JObject { ["key"] = "theme", ["value"] = theme }, publishToUi: false);
                rig.SetTheme(theme);
            }

            ApplyViewBool(host, p, "hideWalls", "walls");
            ApplyViewBool(host, p, "hideRoof", "roof");
            ApplyViewBool(host, p, "hideGround", "ground");
            ApplyViewBool(host, p, "autoCeiling", "ceiling");
            ApplyViewBool(host, p, "showLevels", "showLevels");
            ApplyViewBool(host, p, "hideUi", "hideUi");
            ApplyViewBool(host, p, "cutaway", "cutaway");
            ApplyViewBool(host, p, "sectionSurface", "sectionSurface");

            if (p["activeLevel"] != null) {
                SendHostCommand(host, "view.set", new JObject {
                    ["key"] = "level",
                    ["value"] = (int)p["activeLevel"],
                }, publishToUi: false);
            }

            if (p["gridVisible"] != null && rig.Visibility != null) {
                rig.Visibility.State.HideGrid = !((bool)p["gridVisible"]);
                rig.Visibility.Apply();
            }

            if (p["voidColor"] != null) {
                string hex = (string)p["voidColor"];
                if (!string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out Color color)) {
                    rig.Sky?.SetVoidColor(color);
                    rig.SyncSky(force: true);
                    var exp = StationViewFeature.ActiveExploded;
                    if (exp != null && exp.IsOpen) exp.SetVoidColor(color);
                }
            }

            if (presenter != null) {
                if (p["hideUiCanvas"] != null) {
                    presenter.SuppressOverlayDisplay = (bool)p["hideUiCanvas"];
                }
                if (p["uiWidth"] != null && p["uiHeight"] != null) {
                    double scale = (double?)p["uiScale"] ?? 1.0;
                    presenter.ViewportScaleOverride = scale;
                    presenter.ViewportSizeOverride = new Vector2Int((int)p["uiWidth"], (int)p["uiHeight"]);
                }
            }

            ForceCaptureRenderQuality();
            UncapCrowdView();
            rig.Tick(0f);
            host.TickFrameSinksNow();
            if ((bool?)p["publishToUi"] == true) {
                host.PublishStateNow();
            }
            yield return null;
            setResult(new JObject { ["ok"] = true });
        }

        void ApplyViewBool(StationGameHost host, JObject p, string paramKey, string viewKey) {
            if (p[paramKey] == null) return;
            SendHostCommand(host, "view.set", new JObject {
                ["key"] = viewKey,
                ["value"] = (bool)p[paramKey],
            }, publishToUi: false);
        }

        void HandleSetCamera(JObject p, Action<JToken> setResult) {
            bool explodedMode = (bool?)p["exploded"] == true;
            var camCtrl = ResolveCameraController(explodedMode, out Camera liveCam);
            var pos = ReadVec3(p["position"], camCtrl.State.Position);
            var target = ReadVec3(p["target"], camCtrl.State.Target);
            float? fov = p["fov"] != null ? (float)p["fov"] : (float?)null;
            StationProjection? proj = p["ortho"] != null
                ? ((bool)p["ortho"] ? StationProjection.Orthographic : StationProjection.Perspective)
                : (StationProjection?)null;
            float? orthoZoom = p["orthoZoom"] != null ? (float)p["orthoZoom"] : (float?)null;
            if (p["aspect"] != null) camCtrl.SetAspect((float)p["aspect"]);

            camCtrl.SetPose(pos, target, fov, proj, orthoZoom);
            if (explodedMode) {
                StationViewFeature.ActiveExploded?.SyncCameraNow();
            } else {
                var rig = RequireRig();
                camCtrl.ApplyTo(liveCam);
                rig.Tick(0f);
                if ((bool?)p["publishToUi"] == true) {
                    RequireHost().PublishStateNow();
                }
            }
            setResult(CameraToJson(camCtrl, liveCam));
        }

        void HandleSetSection(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            var rig = RequireRig();
            if (p["cutaway"] != null) {
                SendHostCommand(host, "view.set", new JObject { ["key"] = "cutaway", ["value"] = (bool)p["cutaway"] }, false);
            }
            if (p["hideSurface"] != null) {
                SendHostCommand(host, "view.set", new JObject { ["key"] = "sectionSurface", ["value"] = !((bool)p["hideSurface"]) }, false);
            }
            if (p["anchor"] is JArray arr && arr.Count >= 3) {
                SendHostCommand(host, "view.set", new JObject {
                    ["key"] = "sectionAnchor",
                    ["value"] = new JArray((float)arr[0], (float)arr[1], (float)arr[2]),
                }, false);
            }
            if (p["azimuth"] != null) {
                SendHostCommand(host, "view.set", new JObject {
                    ["key"] = "sectionRotate",
                    ["value"] = (float)p["azimuth"],
                }, false);
            }
            if (p["offset"] != null) {
                SendHostCommand(host, "view.set", new JObject { ["key"] = "sectionOffset", ["value"] = (float)p["offset"] }, false);
            }
            rig.Tick(0f);
            setResult(new JObject {
                ["azimuth"] = rig.Section.Azimuth,
                ["offset"] = rig.Section.Offset,
                ["clipping"] = rig.Visibility?.SectionClipping ?? false,
            });
        }

        void HandleSetExploded(JObject p, Action<JToken> setResult) {
            var exploded = StationViewFeature.ActiveExploded;
            if (exploded == null) throw new InvalidOperationException("StationExplodedView not attached.");
            bool open = (bool?)p["open"] ?? true;
            if (!open) {
                exploded.Close();
                setResult(new JObject { ["open"] = false });
                return;
            }
            string theme = (string)p["theme"] ?? "studio";
            int width = (int?)p["width"] ?? 2560;
            int height = (int?)p["height"] ?? 1440;
            if (!exploded.Open(theme, width, height, out string err)) {
                throw new InvalidOperationException("Failed to open exploded view: " + err);
            }
            exploded.CompleteAllPropsNow();
            UncapCrowdView();
            exploded.SetViewportSize(width, height);

            var builder = exploded.Builder;
            var camCtrl = exploded.CameraController;
            var viewerCam = exploded.ViewerCamera;

            if (p["floors"] is JArray floors) {
                foreach (var item in floors) {
                    if (item is not JObject f) continue;
                    int level = (int)f["level"];
                    bool? vis = f["visible"] != null ? (bool)f["visible"] : (bool?)null;
                    bool? walls = f["walls"] != null ? (bool)f["walls"] : (bool?)null;
                    if (vis.HasValue || walls.HasValue) {
                        exploded.SetFloorAndWallVisibility(level, vis, walls, out _, out _);
                    }
                    float dxFrac = (float?)f["dxFrac"] ?? 0f;
                    float dyFrac = (float?)f["dyFrac"] ?? 0f;
                    if (Mathf.Abs(dxFrac) > 1e-6f || Mathf.Abs(dyFrac) > 1e-6f) {
                        int idx = builder.Plan.IndexOfLevel(level);
                        if (idx >= 0) {
                            var deltaDoc = camCtrl.TrayDragDelta(dxFrac * width, dyFrac * height, height, viewerCam);
                            builder.AddTrayManualDelta(idx, deltaDoc);
                        }
                    }
                }
            }

            exploded.SyncCameraNow();

            // Fit projected visible floor bounds exactly like capture.mjs:frameExploded.
            float fitXDiv = (float?)p["fitXDiv"] ?? 0f;
            float fitYDiv = (float?)p["fitYDiv"] ?? 0f;
            if (fitXDiv > 0f && fitYDiv > 0f && builder != null && viewerCam != null) {
                float minX = float.PositiveInfinity, maxX = float.NegativeInfinity;
                float minY = float.PositiveInfinity, maxY = float.NegativeInfinity;
                bool any = false;
                var trays = builder.Trays;
                for (int i = 0; i < trays.Count; i++) {
                    var tray = trays[i];
                    if (!tray.FloorVisible || !tray.HasSourceBounds) continue;
                    var b = tray.SourceDocumentBounds;
                    var shift = tray.TotalDocumentOffset;
                    for (int c = 0; c < 8; c++) {
                        var docPt = new Vector3(
                            (c & 1) == 0 ? b.min.x : b.max.x,
                            (c & 2) == 0 ? b.min.y : b.max.y,
                            (c & 4) == 0 ? b.min.z : b.max.z) + shift;
                        var vp = viewerCam.WorldToViewportPoint(StationCameraSpace.ToWorld(docPt));
                        float ndcX = vp.x * 2f - 1f;
                        float ndcY = vp.y * 2f - 1f;
                        minX = Mathf.Min(minX, ndcX);
                        maxX = Mathf.Max(maxX, ndcX);
                        minY = Mathf.Min(minY, ndcY);
                        maxY = Mathf.Max(maxY, ndcY);
                        any = true;
                    }
                }
                if (any) {
                    float cx = 0.5f * (minX + maxX);
                    float cy = 0.5f * (minY + maxY);
                    float sx = maxX - minX;
                    float sy = maxY - minY;
                    var snap = camCtrl.Snapshot(viewerCam);
                    float halfH = Mathf.Max(0.1f, snap.OrthoSize);
                    float halfW = halfH * Mathf.Max(0.01f, camCtrl.State.Aspect);
                    var panDoc = snap.Right * (cx * halfW) + snap.Up * (cy * halfH);
                    camCtrl.SetPose(camCtrl.State.Position + panDoc, camCtrl.State.Target + panDoc);
                    camCtrl.ZoomBy(Mathf.Max(sx / fitXDiv, sy / fitYDiv));
                    exploded.SyncCameraNow();
                }
            }

            if (p["voidColor"] != null) {
                string hex = (string)p["voidColor"];
                if (!string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out Color c)) {
                    exploded.SetVoidColor(c);
                }
            }

            // Spawn full crowd on every visible exploded tray immediately now that CrowdView is uncapped.
            RequireHost().TickFrameSinksNow();
            exploded.Builder?.RefreshPausedPoses();

            var layoutArr = new JArray();
            if (builder != null) {
                foreach (var tray in builder.Trays) {
                    layoutArr.Add(new JObject {
                        ["level"] = tray.Level,
                        ["visible"] = tray.FloorVisible,
                        ["walls"] = tray.WallsVisible,
                        ["shift"] = VecArray(tray.TotalDocumentOffset),
                    });
                }
            }
            setResult(new JObject {
                ["open"] = true,
                ["exploded"] = layoutArr,
                ["camera"] = CameraToJson(camCtrl, viewerCam),
            });
        }

        void CloseExplodedIfOpen() {
            var exp = StationViewFeature.ActiveExploded;
            if (exp != null && exp.IsOpen) exp.Close();
        }

        // ------------------------------------------------------------------ Deterministic sim fast-forward & queries

        IEnumerator HandleSimFastForward(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            var simHost = host.Simulation as StationSimulationHost;
            if (simHost == null) throw new InvalidOperationException("No StationSimulationHost active.");

            double maxSimSeconds = (double?)p["maxSimSeconds"] ?? 3600.0;
            double minSimSeconds = (double?)p["minSimSeconds"] ?? 0.0;
            double stepSimSeconds = (double?)p["stepSimSeconds"] ?? 1.0;
            double? minSimTime = p["minSimTime"] != null ? (double)p["minSimTime"] : (double?)null;
            int? minPopulation = p["minPopulation"] != null ? (int)p["minPopulation"] : (int?)null;

            double? openDoorZ = p["openDoorZ"] != null ? (double)p["openDoorZ"] : (double?)null;
            double openDoorMinDwell = (double?)p["openDoorMinDwell"] ?? 0.0;
            double? openDoorYCenter = p["openDoorYCenter"] != null ? (double)p["openDoorYCenter"] : (double?)null;
            double openDoorYTol = (double?)p["openDoorYTol"] ?? 1e6;
            double? openDoorXMin = p["openDoorXMin"] != null ? (double)p["openDoorXMin"] : (double?)null;
            double? openDoorXMax = p["openDoorXMax"] != null ? (double)p["openDoorXMax"] : (double?)null;

            bool waitBridgeDoorsOpen = (bool?)p["waitBridgeDoorsOpen"] == true;
            bool waitBridgeDoorsClosed = (bool?)p["waitBridgeDoorsClosed"] == true;
            double? bridgeNoseMinX = p["bridgeNoseMinX"] != null ? (double)p["bridgeNoseMinX"] : (double?)null;

            int? concourseMinVisible = p["tianheConcourseMinVisible"] != null ? (int)p["tianheConcourseMinVisible"] : (int?)null;
            int? boxMinPassengers = p["boxMinPassengers"] != null ? (int)p["boxMinPassengers"] : (int?)null;
            var boxFilter = p["passengerBox"] as JObject;

            bool pauseAfter = (bool?)p["pauseAfter"] ?? false;
            bool needVisualTicks = waitBridgeDoorsOpen || waitBridgeDoorsClosed || bridgeNoseMinX.HasValue;

            SendHostCommand(host, "sim.play", new JObject { ["playing"] = true }, false);
            host.TickFrameSinksNow();

            double advanced = 0.0;
            double? doorsOpenedAt = null;
            bool matched = false;
            int iter = 0;

            while (advanced <= maxSimSeconds + 1e-6) {
                if (advanced >= minSimSeconds - 1e-6) {
                    if (needVisualTicks) host.TickFrameSinksNow();
                    if (EvaluateSimCondition(
                        host, simHost, minSimTime, minPopulation,
                        openDoorZ, openDoorMinDwell, openDoorYCenter, openDoorYTol, openDoorXMin, openDoorXMax,
                        waitBridgeDoorsOpen, waitBridgeDoorsClosed, bridgeNoseMinX,
                        concourseMinVisible, boxMinPassengers, boxFilter,
                        ref doorsOpenedAt, out int lastVisible, out int lastBoxCount)) {
                        matched = true;
                        host.TickFrameSinksNow();
                        if (pauseAfter) {
                            SendHostCommand(host, "sim.play", new JObject { ["playing"] = false }, false);
                            host.TickFrameSinksNow();
                        }
                        setResult(new JObject {
                            ["matched"] = true,
                            ["advancedSimSeconds"] = advanced,
                            ["simTime"] = simHost.SimTimeSeconds,
                            ["population"] = GetPopulation(simHost),
                            ["visibleConcourse"] = lastVisible,
                            ["boxPassengers"] = lastBoxCount,
                            ["trains"] = BuildTrainsArray(),
                        });
                        yield break;
                    }
                }
                if (advanced >= maxSimSeconds - 1e-6) break;

                double chunk = Math.Min(stepSimSeconds, maxSimSeconds - advanced);
                simHost.AdvanceOffline(chunk);
                advanced += chunk;
                if (needVisualTicks) host.TickFrameSinksNow();
                if ((++iter & 31) == 0) yield return null;
            }

            host.TickFrameSinksNow();
            if (pauseAfter) {
                SendHostCommand(host, "sim.play", new JObject { ["playing"] = false }, false);
                host.TickFrameSinksNow();
            }
            setResult(new JObject {
                ["matched"] = matched,
                ["advancedSimSeconds"] = advanced,
                ["simTime"] = simHost.SimTimeSeconds,
                ["population"] = GetPopulation(simHost),
                ["trains"] = BuildTrainsArray(),
            });
        }

        bool EvaluateSimCondition(
            StationGameHost host,
            StationSimulationHost simHost,
            double? minSimTime,
            int? minPopulation,
            double? openDoorZ,
            double openDoorMinDwell,
            double? openDoorYCenter,
            double openDoorYTol,
            double? openDoorXMin,
            double? openDoorXMax,
            bool waitBridgeDoorsOpen,
            bool waitBridgeDoorsClosed,
            double? bridgeNoseMinX,
            int? concourseMinVisible,
            int? boxMinPassengers,
            JObject boxFilter,
            ref double? doorsOpenedAt,
            out int visibleConcourse,
            out int boxCount) {
            visibleConcourse = 0;
            boxCount = 0;
            double simTime = simHost.SimTimeSeconds;
            if (minSimTime.HasValue && simTime < minSimTime.Value) return false;
            if (minPopulation.HasValue && GetPopulation(simHost) < minPopulation.Value) return false;

            if (openDoorZ.HasValue) {
                host.TickFrameSinksNow();
                bool anyOpen = false;
                var consists = TrainConsistRenderer.Current?.Consists;
                if (consists != null) {
                    for (int i = 0; i < consists.Count; i++) {
                        var c = consists[i];
                        if (c == null || !c.Visible || c.DoorFraction <= 0.5f) continue;
                        var dp = c.DocumentPosition;
                        if (Math.Abs(dp.z - openDoorZ.Value) >= 1.5) continue;
                        if (openDoorXMin.HasValue && dp.x < openDoorXMin.Value) continue;
                        if (openDoorXMax.HasValue && dp.x > openDoorXMax.Value) continue;
                        if (openDoorYCenter.HasValue && Math.Abs(dp.y - openDoorYCenter.Value) >= openDoorYTol) continue;
                        anyOpen = true;
                        break;
                    }
                }
                if (!anyOpen) {
                    doorsOpenedAt = null;
                    return false;
                }
                if (!doorsOpenedAt.HasValue) doorsOpenedAt = simTime;
                if (simTime - doorsOpenedAt.Value < openDoorMinDwell) return false;
            }

            if (waitBridgeDoorsOpen || waitBridgeDoorsClosed || bridgeNoseMinX.HasValue) {
                var activeTrain = FindPrimaryVisibleTrain();
                if (activeTrain == null) return false;
                if (waitBridgeDoorsOpen && activeTrain.DoorFraction <= 0.5f) return false;
                if (waitBridgeDoorsClosed && activeTrain.DoorFraction > 0.05f) return false;
                if (bridgeNoseMinX.HasValue) {
                    if (!TryGetTrainNoseDocument(activeTrain, out var nose) || nose.x < bridgeNoseMinX.Value) return false;
                }
            }

            if (concourseMinVisible.HasValue) {
                visibleConcourse = CountProjectedPassengers(simHost, -4.0, 0.6, 0.85f, 0.8f);
                if (visibleConcourse < concourseMinVisible.Value) return false;
            }

            if (boxMinPassengers.HasValue && boxFilter != null) {
                boxCount = CountBoxPassengers(
                    simHost,
                    (double)boxFilter["minX"], (double)boxFilter["maxX"],
                    (double)boxFilter["minY"], (double)boxFilter["maxY"],
                    (double)boxFilter["z"], (double?)boxFilter["zTol"] ?? 1.2);
                if (boxCount < boxMinPassengers.Value) return false;
            }

            return true;
        }

        int GetPopulation(StationSimulationHost simHost) {
            var frame = simHost?.PublishedFrame;
            if (frame?.Motion.Passengers != null) return frame.Motion.Passengers.Length;
            return simHost?.WithSessionLock(s => s.Statistics.Population, 0) ?? 0;
        }

        int CountProjectedPassengers(StationSimulationHost simHost, double targetZ, double zTol, float ndcXMax, float ndcYMax) {
            var cam = RequireRig().viewCamera;
            var passengers = simHost?.PublishedFrame?.Motion.Passengers;
            if (cam == null || passengers == null) return 0;
            int count = 0;
            for (int i = 0; i < passengers.Length; i++) {
                var pax = passengers[i];
                if (Math.Abs(pax.Z - targetZ) > zTol) continue;
                var vp = cam.WorldToViewportPoint(StationCameraSpace.ToWorld(new Vector3((float)pax.X, (float)pax.Y, (float)pax.Z)));
                if (vp.z <= 0f) continue;
                float nx = vp.x * 2f - 1f;
                float ny = vp.y * 2f - 1f;
                if (Math.Abs(nx) < ndcXMax && Math.Abs(ny) < ndcYMax) count++;
            }
            return count;
        }

        int CountBoxPassengers(StationSimulationHost simHost, double minX, double maxX, double minY, double maxY, double targetZ, double zTol) {
            var passengers = simHost?.PublishedFrame?.Motion.Passengers;
            if (passengers == null) return 0;
            int count = 0;
            for (int i = 0; i < passengers.Length; i++) {
                var pax = passengers[i];
                if (pax.X > minX && pax.X < maxX && pax.Y > minY && pax.Y < maxY && Math.Abs(pax.Z - targetZ) < zTol) {
                    count++;
                }
            }
            return count;
        }

        TrainConsistView FindPrimaryVisibleTrain() {
            var consists = TrainConsistRenderer.Current?.Consists;
            if (consists == null) return null;
            for (int i = 0; i < consists.Count; i++) {
                var c = consists[i];
                if (c != null && c.Visible && c.Root != null && c.Root.activeInHierarchy) return c;
            }
            return null;
        }

        bool TryGetTrainNoseDocument(TrainConsistView consist, out Vector3 noseDoc) {
            noseDoc = Vector3.zero;
            if (consist == null || consist.Root == null || !consist.Visible) return false;
            var renderers = consist.Root.GetComponentsInChildren<MeshRenderer>(false);
            if (renderers == null || renderers.Length == 0) {
                noseDoc = consist.DocumentPosition;
                return true;
            }
            var lampRoot = consist.LampRig?.Root?.transform;
            float maxX = float.NegativeInfinity;
            float minZ = float.PositiveInfinity;
            float maxZ = float.NegativeInfinity;
            bool any = false;
            for (int i = 0; i < renderers.Length; i++) {
                var r = renderers[i];
                if (r == null || !r.enabled) continue;
                // Exclude volumetric headlight/taillight beam cones and optical flare quads
                // (TrainLampRig extends ~19 m ahead of the physical cab).
                if (lampRoot != null && r.transform.IsChildOf(lampRoot)) continue;
                if (r.transform.parent != null && string.Equals(r.transform.parent.name, "TrainLampRig", StringComparison.Ordinal)) continue;
                var wb = r.bounds;
                if (wb.size.sqrMagnitude < 1e-8f) continue;
                var dMin = StationCameraSpace.ToDocument(wb.min);
                var dMax = StationCameraSpace.ToDocument(wb.max);
                maxX = Mathf.Max(maxX, Mathf.Max(dMin.x, dMax.x));
                minZ = Mathf.Min(minZ, Mathf.Min(dMin.z, dMax.z));
                maxZ = Mathf.Max(maxZ, Mathf.Max(dMin.z, dMax.z));
                any = true;
            }
            if (!any) {
                noseDoc = consist.DocumentPosition;
                return true;
            }
            noseDoc = new Vector3(maxX, consist.DocumentPosition.y, minZ + (maxZ - minZ) * 0.52f);
            return true;
        }

        JArray BuildTrainsArray() {
            var arr = new JArray();
            var consists = TrainConsistRenderer.Current?.Consists;
            if (consists == null) return arr;
            for (int i = 0; i < consists.Count; i++) {
                var c = consists[i];
                if (c == null) continue;
                var item = new JObject {
                    ["trainId"] = c.TrainId,
                    ["lineId"] = c.LineId,
                    ["trackId"] = c.TrackId,
                    ["stock"] = c.Stock,
                    ["visible"] = c.Visible,
                    ["phase"] = c.Phase.ToString(),
                    ["doors"] = c.DoorFraction,
                    ["offset"] = c.OffsetMetres,
                    ["position"] = VecArray(c.DocumentPosition),
                };
                if (TryGetTrainNoseDocument(c, out var nose)) {
                    item["nose"] = VecArray(nose);
                }
                arr.Add(item);
            }
            return arr;
        }

        void HandleQuery(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            var rig = RequireRig();
            var simHost = host.Simulation as StationSimulationHost;
            var exploded = StationViewFeature.ActiveExploded;
            bool inExploded = exploded != null && exploded.IsOpen;
            var camCtrl = inExploded ? exploded.CameraController : rig.CameraController;
            var cam = inExploded ? exploded.ViewerCamera : rig.viewCamera;

            var stocks = new JArray();
            if (host.Document?.Lines != null) {
                foreach (var line in host.Document.Lines) stocks.Add(line.Stock ?? "");
            }

            List<string> errs;
            lock (capturedErrors) { errs = new List<string>(capturedErrors); }

            var res = new JObject {
                ["station"] = host.Document?.Name ?? "",
                ["activeZ"] = host.ActiveLevel,
                ["city"] = host.Document?.City ?? "",
                ["seed"] = host.Document?.Seed ?? 0,
                ["cells"] = host.Document?.Cells.Count ?? 0,
                ["modules"] = host.Document?.Modules.Count ?? 0,
                ["stock"] = stocks,
                ["simTime"] = simHost?.SimTimeSeconds ?? 0.0,
                ["population"] = GetPopulation(simHost),
                ["simSpeed"] = simHost?.Speed ?? 1,
                ["playing"] = simHost?.Playing ?? false,
                ["gpu"] = SystemInfo.graphicsDeviceName + " (" + SystemInfo.graphicsDeviceType + ")",
                ["unityVersion"] = Application.unityVersion,
                ["renderScale"] = ReadPipelineFloat("renderScale", 1f),
                ["msaa"] = sceneRt != null ? sceneRt.antiAliasing : ReadPipelineInt("msaaSampleCount", 1),
                ["camera"] = VecArray(camCtrl.State.Position),
                ["target"] = VecArray(camCtrl.State.Target),
                ["fov"] = camCtrl.State.Fov,
                ["ortho"] = camCtrl.State.IsOrthographic,
                ["hideWalls"] = rig.Visibility?.State.HideWalls ?? false,
                ["revision"] = host.CurrentRevision,
                ["trains"] = BuildTrainsArray(),
                ["errors"] = new JArray(errs),
            };

            if (p["concourseCheck"] == null || (bool)p["concourseCheck"]) {
                res["concoursePassengers"] = CountProjectedPassengers(simHost, -4.0, 0.6, 0.85f, 0.8f);
            }

            if (inExploded && exploded.Builder != null) {
                var expArr = new JArray();
                foreach (var tray in exploded.Builder.Trays) {
                    expArr.Add(new JObject {
                        ["level"] = tray.Level,
                        ["visible"] = tray.FloorVisible,
                        ["walls"] = tray.WallsVisible,
                        ["shift"] = VecArray(tray.TotalDocumentOffset),
                    });
                }
                res["exploded"] = expArr;
            }

            setResult(res);
        }

        // ------------------------------------------------------------------ Native placement preview ghosts

        void HandleSetPreview(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            var editHost = StationEditHost.Ensure();
            editHost.EnsureBound(host);
            var preview = editHost.Preview;
            if (preview == null) {
                setResult(new JObject { ["ok"] = false });
                return;
            }

            if ((bool?)p["clear"] == true) {
                preview.ClearAll();
                setResult(new JObject { ["cleared"] = true });
                return;
            }

            if (p["cells"] is JArray cellArr && cellArr.Count > 0) {
                var cellPreview = new StationCellPreview {
                    Kind = (string)p["kind"] ?? "wall",
                };
                foreach (var item in cellArr) {
                    if (item is JArray c && c.Count >= 3) {
                        var key = new StationCellKey((int)c[0], (int)c[1], (int)c[2]);
                        cellPreview.Check.Accepted.Add(key);
                        if (string.Equals(cellPreview.Kind, "erase", StringComparison.Ordinal) ||
                            string.Equals(cellPreview.Kind, "delete", StringComparison.Ordinal)) {
                            cellPreview.RemovedCells.Add(key);
                        }
                        cellPreview.Cursor = key;
                    }
                }
                preview.ShowCells(cellPreview);
                setResult(new JObject { ["cells"] = cellPreview.Check.Accepted.Count });
                return;
            }

            if (p["modules"] is JArray modArr && modArr.Count > 0) {
                var plans = new List<StationPlacementPlan>(modArr.Count);
                foreach (var item in modArr) {
                    if (item is not JObject mo) continue;
                    var draft = ParseDraft(mo);
                    plans.Add(new StationPlacementPlan {
                        Candidate = draft,
                        CellX = draft.X,
                        CellY = draft.Y,
                        CellZ = draft.Z,
                    });
                }
                if (plans.Count == 1) preview.Show(plans[0]);
                else if (plans.Count > 1) preview.ShowModules(plans, null);
                setResult(new JObject { ["modules"] = plans.Count });
                return;
            }

            preview.ClearAll();
            setResult(new JObject { ["cleared"] = true });
        }

        static StationEditDraft ParseDraft(JObject mo) {
            var draft = new StationEditDraft {
                Id = (string)mo["id"] ?? "video-preview",
                Type = (string)mo["type"] ?? "",
                X = (int?)mo["x"] ?? 0,
                Y = (int?)mo["y"] ?? 0,
                Z = (int?)mo["z"] ?? 0,
                Rotation = (int?)mo["rot"] ?? 0,
                Width = (int?)mo["w"] ?? 1,
                Depth = (int?)mo["d"] ?? 1,
                Height = (int?)mo["h"] ?? 1,
                CeilingAnchored = (bool?)mo["ceilingAnchored"] == true,
            };
            if (mo["exactZ"] != null) draft.ExactZ = (double)mo["exactZ"];
            if (mo["from"] is JObject fObj) {
                draft.From = new StationPoint((double)fObj["x"], (double)fObj["y"], (double)fObj["z"]);
            }
            if (mo["to"] is JObject tObj) {
                draft.To = new StationPoint((double)tObj["x"], (double)tObj["y"], (double)tObj["z"]);
            }
            if (mo["cfg"] is JObject cfg) {
                foreach (var prop in cfg.Properties()) {
                    var val = prop.Value;
                    if (val == null || val.Type == JTokenType.Null) continue;
                    if (val.Type == JTokenType.Array || val.Type == JTokenType.Object) {
                        draft.SetJson(prop.Name, val.ToString(Formatting.None));
                    } else if (val.Type == JTokenType.Boolean) {
                        draft.Set((bool)val, prop.Name);
                    } else {
                        draft.Set(val.ToString(), prop.Name);
                    }
                }
            }
            return draft;
        }

        // ------------------------------------------------------------------ WebView2 UI RPC

        IEnumerator HandleUiEval(JObject p, Action<JToken> setResult) {
            var ui = StationDesktopUiPresenter.Active ?? throw new InvalidOperationException("No StationDesktopUiPresenter.");
            string code = (string)p["code"] ?? "";
            float timeout = (float?)p["timeoutSeconds"] ?? 15f;
            string reqId = "eval-" + (++evalSeq);
            ui.RequestEvalJs(reqId, code);
            float elapsed = 0f;
            while (elapsed < timeout) {
                if (ui.TryTakeEvalResult(reqId, out bool ok, out string resultJson, out string err)) {
                    if (!ok) throw new InvalidOperationException("ui.eval failed: " + err);
                    setResult(string.IsNullOrEmpty(resultJson) ? JValue.CreateNull() : JToken.Parse(resultJson));
                    yield break;
                }
                elapsed += Time.unscaledDeltaTime;
                yield return null;
            }
            throw new TimeoutException("ui.eval timed out.");
        }

        IEnumerator HandleUiMouse(JObject p, Action<JToken> setResult) {
            var ui = StationDesktopUiPresenter.Active ?? throw new InvalidOperationException("No StationDesktopUiPresenter.");
            string ev = (string)p["ev"] ?? "move";
            double x = (double?)p["x"] ?? 0.0;
            double y = (double?)p["y"] ?? 0.0;
            string button = (string)p["button"] ?? "none";
            int buttons = (int?)p["buttons"] ?? 0;
            int modifiers = (int?)p["modifiers"] ?? 0;
            int clicks = (int?)p["clicks"] ?? (ev == "down" || ev == "up" ? 1 : 0);
            double dx = (double?)p["dx"] ?? 0.0;
            double dy = (double?)p["dy"] ?? 0.0;
            int waitFrames = (int?)p["waitFrames"] ?? 2;
            bool waitCamera = (bool?)p["waitCameraChange"] == true;
            float waitMs = (float?)p["waitMs"] ?? 0f;

            var rig = StationViewFeature.Active;
            long prevSeq = rig != null ? rig.CameraPoseSequence : 0;

            ui.SendSyntheticMouse(ev, x, y, button, buttons, modifiers, clicks, dx, dy);

            if (waitCamera && rig != null) {
                float waited = 0f;
                while (waited < 0.08f && rig.CameraPoseSequence == prevSeq) {
                    waited += Time.unscaledDeltaTime;
                    yield return null;
                }
            }
            if (waitMs > 0f) {
                float targetSec = waitMs / 1000f;
                float waited = 0f;
                while (waited < targetSec) {
                    waited += Time.unscaledDeltaTime;
                    yield return null;
                }
            }
            for (int i = 0; i < waitFrames; i++) yield return null;
            setResult(new JObject { ["ok"] = true, ["cameraSeq"] = rig != null ? rig.CameraPoseSequence : 0 });
        }

        IEnumerator HandleUiKey(JObject p, Action<JToken> setResult) {
            var ui = StationDesktopUiPresenter.Active ?? throw new InvalidOperationException("No StationDesktopUiPresenter.");
            string ev = (string)p["ev"] ?? "down";
            int vk = (int?)p["vk"] ?? 0;
            string key = (string)p["key"] ?? "";
            string code = (string)p["code"] ?? "";
            int modifiers = (int?)p["modifiers"] ?? 0;
            ui.SendSyntheticKey(ev, vk, key, code, modifiers);
            yield return null;
            setResult(new JObject { ["ok"] = true });
        }

        IEnumerator HandleUiCaptureFrame(JObject p, Action<JToken> setResult) {
            int rafs = (int?)p["rafs"] ?? 2;
            yield return SyncUiSurfaceCoroutine(rafs);
            var ui = StationDesktopUiPresenter.Active;
            setResult(new JObject {
                ["ok"] = true,
                ["seq"] = ui?.LastUploadedSequence ?? 0L,
                ["width"] = ui?.TextureWidth ?? 0,
                ["height"] = ui?.TextureHeight ?? 0,
            });
        }

        IEnumerator SyncUiSurfaceCoroutine(int rafs) {
            var ui = StationDesktopUiPresenter.Active;
            if (ui == null) yield break;
            var host = StationGameHost.ResolveActive();
            host?.PublishStateNow();
            yield return null;
            string reqId = "cap-" + (++evalSeq);
            ui.RequestCaptureFrame(reqId, rafs);
            float elapsed = 0f;
            while (elapsed < 10f) {
                if (ui.TryTakeFrameCaptured(reqId, out bool ok, out long seq, out _, out _, out string err)) {
                    if (!ok) throw new InvalidOperationException("ui.captureFrame failed: " + err);
                    ui.ForceUploadSharedFrameNow();
                    yield break;
                }
                elapsed += Time.unscaledDeltaTime;
                yield return null;
            }
            throw new TimeoutException("ui.captureFrame timed out.");
        }

        // ------------------------------------------------------------------ Offscreen RenderTexture + FFmpeg capture

        void EnsureRenderTargets(int width, int height) {
            ForceCaptureRenderQuality();
            if (sceneRt != null && resolveRt != null && rtWidth == width && rtHeight == height) return;
            ReleaseRenderTargets();

            var sceneDesc = new RenderTextureDescriptor(width, height, GraphicsFormat.R8G8B8A8_SRGB, 24) {
                msaaSamples = 4,
                useMipMap = false,
                autoGenerateMips = false,
            };
            int supportedMsaa = SystemInfo.GetRenderTextureSupportedMSAASampleCount(sceneDesc);
            sceneDesc.msaaSamples = supportedMsaa >= 4 ? 4 : (supportedMsaa >= 2 ? 2 : 1);
            sceneRt = new RenderTexture(sceneDesc) {
                name = "VideoCaptureSceneRT",
                filterMode = FilterMode.Bilinear,
                wrapMode = TextureWrapMode.Clamp,
            };
            sceneRt.Create();

            var resolveDesc = new RenderTextureDescriptor(width, height, GraphicsFormat.R8G8B8A8_SRGB, 0) {
                msaaSamples = 1,
                useMipMap = false,
                autoGenerateMips = false,
            };
            resolveRt = new RenderTexture(resolveDesc) {
                name = "VideoCaptureResolveRT",
                filterMode = FilterMode.Bilinear,
                wrapMode = TextureWrapMode.Clamp,
            };
            resolveRt.Create();

            if (compositeMat == null) {
                var shader = Resources.Load<Shader>("StationVideoUiComposite") ?? Shader.Find("Hidden/Metro/VideoUiComposite");
                if (shader == null) throw new InvalidOperationException("Missing shader Resources/StationVideoUiComposite.shader");
                compositeMat = new Material(shader) { name = "VideoUiCompositeMat" };
            }

            rtWidth = width;
            rtHeight = height;
            int byteLen = width * height * 4;
            if (readbackBuffer == null || readbackBuffer.Length != byteLen) {
                readbackBuffer = new byte[byteLen];
            }
        }

        void ReleaseRenderTargets() {
            if (sceneRt != null) { sceneRt.Release(); Destroy(sceneRt); sceneRt = null; }
            if (resolveRt != null) { resolveRt.Release(); Destroy(resolveRt); resolveRt = null; }
            if (compositeMat != null) { Destroy(compositeMat); compositeMat = null; }
            rtWidth = 0;
            rtHeight = 0;
        }

        static void ForceCaptureRenderQuality() {
            StationAntiAliasing.Apply("msaa4");
            ApplyPipelineCaptureQuality(QualitySettings.renderPipeline);
            var current = GraphicsSettings.currentRenderPipeline;
            if (current != null && current != QualitySettings.renderPipeline) {
                ApplyPipelineCaptureQuality(current);
            }
            QualitySettings.anisotropicFiltering = AnisotropicFiltering.ForceEnable;
            QualitySettings.globalTextureMipmapLimit = 0;
            QualitySettings.lodBias = 4f;
            QualitySettings.meshLodThreshold = 0.5f;
        }

        static void ApplyPipelineCaptureQuality(RenderPipelineAsset asset) {
            if (asset == null) return;
            var type = asset.GetType();
            var scaleProp = type.GetProperty("renderScale", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public);
            if (scaleProp != null && scaleProp.CanWrite && scaleProp.PropertyType == typeof(float)) {
                scaleProp.SetValue(asset, 1.0f);
            }
            var filterProp = type.GetProperty("upscalingFilter", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public);
            if (filterProp != null && filterProp.CanWrite && filterProp.PropertyType.IsEnum) {
                try { filterProp.SetValue(asset, Enum.ToObject(filterProp.PropertyType, 0)); } catch { }
            }
            var msaaProp = type.GetProperty("msaaSampleCount", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public);
            if (msaaProp != null && msaaProp.CanWrite && msaaProp.PropertyType == typeof(int)) {
                msaaProp.SetValue(asset, 4);
            }
        }

        static float ReadPipelineFloat(string propName, float fallback) {
            var rp = GraphicsSettings.currentRenderPipeline ?? QualitySettings.renderPipeline;
            if (rp == null) return fallback;
            var prop = rp.GetType().GetProperty(propName, System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public);
            return prop != null && prop.GetValue(rp) is float f ? f : fallback;
        }

        static int ReadPipelineInt(string propName, int fallback) {
            var rp = GraphicsSettings.currentRenderPipeline ?? QualitySettings.renderPipeline;
            if (rp == null) return fallback;
            var prop = rp.GetType().GetProperty(propName, System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public);
            return prop != null && prop.GetValue(rp) is int v ? v : fallback;
        }

        static void SubmitInstancedDrawers(Camera cam, bool inExploded) {
            // Coroutine execution resumes before LateUpdate(), so GPU-instanced surfaces,
            // foliage, ceiling fixtures, equipment, openings, contact shadows and escalator
            // steps must be explicitly submitted immediately prior to manual Camera.Render().
            var drawers = FindObjectsByType<StationInstancedSurfaceDrawer>(FindObjectsInactive.Exclude);
            if (drawers != null) {
                for (int i = 0; i < drawers.Length; i++) {
                    var d = drawers[i];
                    if (d == null || !d.isActiveAndEnabled) continue;
                    if (inExploded == d.PauseDuringExplodedView) continue;
                    d.SubmitNow(cam);
                }
            }
            if (!inExploded) {
                var escalators = FindObjectsByType<EscalatorStepInstancedDrawer>(FindObjectsInactive.Exclude);
                if (escalators != null) {
                    for (int i = 0; i < escalators.Length; i++) {
                        var e = escalators[i];
                        if (e != null && e.isActiveAndEnabled) e.SubmitNow(cam);
                    }
                }
                var crowds = FindObjectsByType<PassengerCrowdView>(FindObjectsInactive.Exclude);
                if (crowds != null) {
                    for (int i = 0; i < crowds.Length; i++) {
                        var c = crowds[i];
                        if (c != null && c.isActiveAndEnabled) c.DrawContactShadowsNow();
                    }
                }
                var staffViews = FindObjectsByType<StationStaffView>(FindObjectsInactive.Exclude);
                if (staffViews != null) {
                    for (int i = 0; i < staffViews.Length; i++) {
                        var sv = staffViews[i];
                        if (sv != null && sv.isActiveAndEnabled) sv.DrawContactShadowsNow();
                    }
                }
            }
        }

        void RenderFrameToBuffer(int width, int height, bool compositeUi) {
            EnsureRenderTargets(width, height);
            var exploded = StationViewFeature.ActiveExploded;
            bool inExploded = exploded != null && exploded.IsOpen && exploded.ViewerCamera != null;
            Camera cam = inExploded ? exploded.ViewerCamera : RequireRig().viewCamera;
            if (cam == null) throw new InvalidOperationException("No active camera to render.");

            var camCtrl = inExploded ? exploded.CameraController : RequireRig().CameraController;
            float aspect = (float)width / height;
            if (camCtrl != null) {
                camCtrl.SetAspect(aspect);
                camCtrl.ApplyTo(cam);
                if (inExploded) exploded.Builder?.UpdateGuides(cam);
            }

            var prevTarget = cam.targetTexture;
            float prevAspect = cam.aspect;
            bool prevAllowMsaa = cam.allowMSAA;
            bool prevAllowHdr = cam.allowHDR;
            try {
                cam.targetTexture = sceneRt;
                cam.aspect = aspect;
                cam.allowMSAA = sceneRt.antiAliasing > 1;
                cam.allowHDR = false;
                SubmitInstancedDrawers(cam, inExploded);
                cam.Render();
            } finally {
                cam.targetTexture = prevTarget;
                cam.aspect = prevAspect;
                cam.allowMSAA = prevAllowMsaa;
                cam.allowHDR = prevAllowHdr;
            }

            var uiTex = compositeUi ? StationDesktopUiPresenter.Active?.SurfaceTexture : null;
            compositeMat.SetFloat("_CompositeUi", (compositeUi && uiTex != null) ? 1f : 0f);
            compositeMat.SetTexture("_UiTex", uiTex != null ? uiTex : Texture2D.blackTexture);
            Graphics.Blit(sceneRt, resolveRt, compositeMat);

            var req = AsyncGPUReadback.Request(resolveRt, 0, TextureFormat.RGBA32);
            req.WaitForCompletion();
            if (req.hasError) throw new InvalidOperationException("AsyncGPUReadback failed.");
            NativeArray<byte> data = req.GetData<byte>();
            data.CopyTo(readbackBuffer);
        }

        IEnumerator HandleCaptureStill(JObject p, Action<JToken> setResult) {
            string path = (string)p["path"] ?? throw new InvalidOperationException("capture.still requires path");
            int width = (int?)p["width"] ?? 2560;
            int height = (int?)p["height"] ?? 1440;
            bool compositeUi = (bool?)p["compositeUi"] == true;
            bool syncUi = (bool?)p["syncUi"] ?? compositeUi;
            bool flipPngY = (bool?)p["flipY"] == true;

            if (syncUi && compositeUi) {
                yield return SyncUiSurfaceCoroutine((int?)p["rafs"] ?? 2);
            }

            RequireHost().TickFrameSinksNow();
            // Let Unity's frame lifecycle flush any SkinnedMeshRenderer LOD mesh swaps before cam.Render().
            yield return null;
            RenderFrameToBuffer(width, height, compositeUi);

            byte[] encodeSrc = readbackBuffer;
            if (flipPngY) {
                encodeSrc = FlipRowsCopy(readbackBuffer, width, height);
            }
            byte[] png = ImageConversion.EncodeArrayToPNG(encodeSrc, GraphicsFormat.R8G8B8A8_SRGB, (uint)width, (uint)height);
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllBytes(path, png);

            setResult(new JObject {
                ["path"] = path,
                ["width"] = width,
                ["height"] = height,
                ["bytes"] = png.Length,
            });
        }

        static byte[] FlipRowsCopy(byte[] src, int width, int height) {
            int stride = width * 4;
            byte[] dst = new byte[src.Length];
            for (int y = 0; y < height; y++) {
                Buffer.BlockCopy(src, y * stride, dst, (height - 1 - y) * stride, stride);
            }
            return dst;
        }

        static string ResolveFfmpegExecutable(string explicitPath) {
            if (!string.IsNullOrEmpty(explicitPath) && File.Exists(explicitPath)) return explicitPath;
            string envFfmpeg = Environment.GetEnvironmentVariable("FFMPEG_PATH");
            if (!string.IsNullOrEmpty(envFfmpeg) && File.Exists(envFfmpeg)) return envFfmpeg;
            // IL2CPP's Process.StartWithCreateProcess does not search PATH or append ".exe" reliably.
            string[] names = { "ffmpeg.exe", "ffmpeg" };
            string baseDir = Path.GetDirectoryName(Application.dataPath ?? "");
            if (!string.IsNullOrEmpty(baseDir)) {
                foreach (string name in names) {
                    string local = Path.Combine(baseDir, name);
                    if (File.Exists(local)) return local;
                }
            }
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string rawDir in pathEnv.Split(Path.PathSeparator)) {
                string dir = rawDir.Trim().Trim('"');
                if (string.IsNullOrEmpty(dir)) continue;
                try {
                    foreach (string name in names) {
                        string candidate = Path.Combine(dir, name);
                        if (File.Exists(candidate)) return candidate;
                    }
                } catch { }
            }
            return "ffmpeg.exe";
        }

        void HandleCaptureStart(JObject p, Action<JToken> setResult) {
            AbortFfmpeg();
            string outputMp4 = (string)p["outputMp4"] ?? throw new InvalidOperationException("capture.start requires outputMp4");
            recordingWidth = (int?)p["width"] ?? 2560;
            recordingHeight = (int?)p["height"] ?? 1440;
            recordingFps = (int?)p["fps"] ?? 60;
            int crf = (int?)p["crf"] ?? 16;
            recordingCompositeUi = (bool?)p["compositeUi"] == true;
            // AsyncGPUReadback returns bottom-up rows (OpenGL convention); FFmpeg rawvideo is top-down.
            recordingFlipY = (bool?)p["flipY"] ?? true;

            EnsureRenderTargets(recordingWidth, recordingHeight);
            string dir = Path.GetDirectoryName(outputMp4);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            string vf = recordingFlipY ? "-vf vflip " : "";
            string ffArgs =
                $"-hide_banner -loglevel error -y -f rawvideo -pix_fmt rgba -s {recordingWidth}x{recordingHeight} -r {recordingFps} -i pipe:0 " +
                $"{vf}-an -c:v libx264 -preset fast -crf {crf} -pix_fmt yuv420p " +
                $"-color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart \"{outputMp4}\"";

            string ffmpegExe = ResolveFfmpegExecutable((string)p["ffmpegPath"]);
            ffmpegStderr = new StringBuilder();
            ffmpegProcess = FfmpegPipeProcess.Start(ffmpegExe, ffArgs, ffmpegStderr);
            recordedFrames = 0;
            recordingStopwatch = Stopwatch.StartNew();

            setResult(new JObject {
                ["started"] = true,
                ["outputMp4"] = outputMp4,
                ["width"] = recordingWidth,
                ["height"] = recordingHeight,
                ["fps"] = recordingFps,
            });
        }

        void WriteCurrentFrameToPipe(bool compositeUi) {
            if (ffmpegProcess == null || ffmpegProcess.HasExited) {
                throw new InvalidOperationException("FFmpeg pipe is not active.");
            }
            RenderFrameToBuffer(recordingWidth, recordingHeight, compositeUi);
            ffmpegProcess.WriteStdin(readbackBuffer, readbackBuffer.Length);
            recordedFrames++;
        }

        IEnumerator HandleCaptureFrame(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            var simHost = host.Simulation as StationSimulationHost;
            double simDelta = (double?)p["simDeltaSeconds"] ?? 0.0;
            if (simDelta > 0.0 && simHost != null) {
                simHost.AdvanceOffline(simDelta, allowWhenPaused: (bool?)p["allowPausedSim"] == true);
            }
            if (p["camera"] is JObject camObj) {
                bool explodedMode = (bool?)camObj["exploded"] == true;
                var camCtrl = ResolveCameraController(explodedMode, out Camera liveCam);
                var pos = ReadVec3(camObj["position"], camCtrl.State.Position);
                var target = ReadVec3(camObj["target"], camCtrl.State.Target);
                float? fov = camObj["fov"] != null ? (float)camObj["fov"] : (float?)null;
                StationProjection? proj = camObj["ortho"] != null
                    ? ((bool)camObj["ortho"] ? StationProjection.Orthographic : StationProjection.Perspective)
                    : (StationProjection?)null;
                camCtrl.SetPose(pos, target, fov, proj);
                if (explodedMode) StationViewFeature.ActiveExploded?.SyncCameraNow();
                else { camCtrl.ApplyTo(liveCam); RequireRig().Tick(0f); }
            }
            if (p["sectionOffset"] != null) {
                SendHostCommand(host, "view.set", new JObject {
                    ["key"] = "sectionOffset",
                    ["value"] = (float)p["sectionOffset"],
                }, false);
                RequireRig().Tick(0f);
            }

            host.TickFrameSinksNow();
            bool compositeUi = (bool?)p["compositeUi"] ?? recordingCompositeUi;
            if ((bool?)p["syncUi"] == true && compositeUi) {
                yield return SyncUiSurfaceCoroutine((int?)p["rafs"] ?? 1);
            } else {
                // Flush SkinnedMeshRenderer LOD buffer updates before manual cam.Render().
                yield return null;
            }
            WriteCurrentFrameToPipe(compositeUi);
            setResult(new JObject { ["frame"] = recordedFrames });
        }

        IEnumerator HandleCaptureBatch(JObject p, Action<JToken> setResult) {
            var host = RequireHost();
            var rig = RequireRig();
            var simHost = host.Simulation as StationSimulationHost;
            int frames = (int)p["frames"];
            double simDeltaPerFrame = (double?)p["simDeltaPerFrame"] ?? 0.0;
            string mode = (string)p["mode"] ?? "static";
            bool compositeUi = (bool?)p["compositeUi"] ?? recordingCompositeUi;

            var motion = new JArray();

            // Precompute mode parameters
            bool isExploded = string.Equals(mode, "explodedOrbit", StringComparison.Ordinal);
            var camCtrl = ResolveCameraController(isExploded, out Camera liveCam);
            Vector3 basePos = camCtrl.State.Position;
            Vector3 baseTarget = camCtrl.State.Target;
            Vector3 baseOffset = basePos - baseTarget;
            float baseOrthoZoom = camCtrl.State.OrthoZoom;

            float orbitAngle = (float?)p["angle"] ?? 0f;
            float zoomEnd = (float?)p["zoomEnd"] ?? 0.975f;

            // Flythrough parameters
            float flyX = (float?)p["x"] ?? 0f;
            float flyFromY = (float?)p["fromY"] ?? 0f;
            float flyToY = (float?)p["toY"] ?? 0f;
            float flyZ = (float?)p["z"] ?? 0f;
            float flyLookX = (float?)p["lookX"] ?? 0f;
            float flyLookAhead = (float?)p["lookAhead"] ?? 18f;
            int flyLevel = (int?)p["level"] ?? -10;
            double flyMinX = (double?)p["minX"] ?? -15.0;
            double flyMaxX = (double?)p["maxX"] ?? 25.0;

            // Section sweep parameters
            float secFrom = (float?)p["fromOffset"] ?? 0f;
            float secTo = (float?)p["toOffset"] ?? 98f;
            float secOffsetSign = (float?)p["offsetSign"] ?? 1f;
            float secWest = (float?)p["westPan"] ?? 42f;
            float secCamYScale = (float?)p["camYScale"] ?? 0.82f;
            float secTargetYScale = (float?)p["targetYScale"] ?? 0.72f;
            float secCamZDrop = (float?)p["camZDrop"] ?? 7f;

            // Spin / bridgeFollow parameters
            Vector3 spinCenter = ReadVec3(p["center"], Vector3.zero);
            float spinRadius = (float?)p["radius"] ?? 14f;
            float spinHeight = (float?)p["height"] ?? 7f;
            float spinFromDeg = (float?)p["fromDeg"] ?? 0f;
            float spinToDeg = (float?)p["toDeg"] ?? 0f;
            bool bridgeFollow = string.Equals(mode, "bridgeFollow", StringComparison.Ordinal);

            // Flythrough movement tracking
            Dictionary<int, (double x, double y)> prevFlyPax = null;
            double firstSimTime = simHost?.SimTimeSeconds ?? 0.0;
            int maxMovingPassengers = 0;
            double minTrainY = double.PositiveInfinity;
            double maxTrainY = double.NegativeInfinity;

            for (int i = 0; i < frames; i++) {
                float t = frames > 1 ? (float)i / (frames - 1) : 1f;
                float ease = t * t * (3f - 2f * t);

                if (i > 0 && simDeltaPerFrame > 0.0 && simHost != null) {
                    simHost.AdvanceOffline(simDeltaPerFrame);
                }

                // Tick sinks before reading train nose so camera locks to this exact frame's train pose!
                host.TickFrameSinksNow();

                if (string.Equals(mode, "orbit", StringComparison.Ordinal)) {
                    var rot = StationCameraMath.RotateAbout(baseOffset, StationCameraMath.DocumentUp, orbitAngle * ease);
                    float scale = 1f + (zoomEnd - 1f) * ease;
                    camCtrl.SetPose(baseTarget + rot * scale, baseTarget);
                    camCtrl.ApplyTo(liveCam);
                } else if (isExploded) {
                    var rot = StationCameraMath.RotateAbout(baseOffset, StationCameraMath.DocumentUp, orbitAngle * ease);
                    float scale = 1f + (zoomEnd - 1f) * ease;
                    camCtrl.SetPose(baseTarget + rot, baseTarget, orthoZoom: baseOrthoZoom * scale);
                    StationViewFeature.ActiveExploded?.SyncCameraNow();
                } else if (string.Equals(mode, "flythrough", StringComparison.Ordinal)) {
                    float y = flyFromY + (flyToY - flyFromY) * t;
                    var pos = new Vector3(flyX, y, flyZ);
                    var tgt = new Vector3(flyLookX, y + flyLookAhead, flyZ - 0.5f);
                    camCtrl.SetPose(pos, tgt);
                    camCtrl.ApplyTo(liveCam);
                    if (i % 6 == 0 || i == frames - 1) {
                        var curPax = SampleFlyPassengers(simHost, flyMinX, flyMaxX, flyFromY, flyToY + flyLookAhead, flyLevel + 1.0);
                        int moving = 0;
                        if (prevFlyPax != null) {
                            foreach (var kv in curPax) {
                                if (prevFlyPax.TryGetValue(kv.Key, out var old)) {
                                    double dist = Math.Sqrt((kv.Value.x - old.x) * (kv.Value.x - old.x) + (kv.Value.y - old.y) * (kv.Value.y - old.y));
                                    if (dist > 0.25) moving++;
                                }
                            }
                        }
                        if (moving > maxMovingPassengers) maxMovingPassengers = moving;
                        prevFlyPax = curPax;
                        var trainsSample = new JArray();
                        var consists = TrainConsistRenderer.Current?.Consists;
                        if (consists != null) {
                            for (int k = 0; k < consists.Count; k++) {
                                var c = consists[k];
                                if (c == null || !c.Visible) continue;
                                var dp = c.DocumentPosition;
                                if (dp.x < -15f && dp.x > -22f && Math.Abs(dp.z + 10f) < 1.5f) {
                                    minTrainY = Math.Min(minTrainY, dp.y);
                                    maxTrainY = Math.Max(maxTrainY, dp.y);
                                    trainsSample.Add(new JObject { ["y"] = dp.y, ["doors"] = c.DoorFraction });
                                }
                            }
                        }
                        motion.Add(new JObject {
                            ["t"] = t,
                            ["simTime"] = simHost?.SimTimeSeconds ?? 0.0,
                            ["passengerCount"] = curPax.Count,
                            ["movingPassengers"] = moving,
                            ["trains"] = trainsSample,
                            ["camera"] = VecArray(pos),
                        });
                    }
                } else if (string.Equals(mode, "section", StringComparison.Ordinal)) {
                    float travel = secFrom + (secTo - secFrom) * ease;
                    float offset = travel * secOffsetSign;
                    SendHostCommand(host, "view.set", new JObject { ["key"] = "sectionOffset", ["value"] = offset }, false);
                    float west = secWest * ease * ease;
                    var pos = new Vector3(basePos.x - west, basePos.y + travel * secCamYScale, basePos.z - secCamZDrop * ease);
                    var tgt = new Vector3(baseTarget.x - west, baseTarget.y + travel * secTargetYScale, baseTarget.z);
                    camCtrl.SetPose(pos, tgt);
                    camCtrl.ApplyTo(liveCam);
                    rig.Tick(0f);
                    if (i % 4 == 0 || i == frames - 1) {
                        motion.Add(new JObject { ["t"] = t, ["offset"] = travel, ["camera"] = VecArray(pos) });
                    }
                } else if (string.Equals(mode, "spin", StringComparison.Ordinal) || bridgeFollow) {
                    float deg = spinFromDeg + (spinToDeg - spinFromDeg) * t;
                    float rad = deg * Mathf.Deg2Rad;
                    Vector3 target = spinCenter;
                    if (bridgeFollow) {
                        var train = FindPrimaryVisibleTrain();
                        if (train != null && TryGetTrainNoseDocument(train, out var nose)) {
                            target = nose;
                        }
                    }
                    var pos = target + new Vector3(Mathf.Sin(rad) * spinRadius, Mathf.Cos(rad) * spinRadius, spinHeight);
                    camCtrl.SetPose(pos, target);
                    camCtrl.ApplyTo(liveCam);
                    var sample = new JObject {
                        ["progress"] = t,
                        ["degrees"] = deg,
                        ["camera"] = VecArray(pos),
                        ["target"] = VecArray(target),
                    };
                    if (bridgeFollow) sample["noseDistance"] = Vector3.Distance(pos, target);
                    motion.Add(sample);
                }

                // Re-tick sinks after camera update so frustum culling & LODs match this frame's exact camera,
                // then yield one frame so Unity updates SkinnedMeshRenderer GPU skinning buffers cleanly.
                host.TickFrameSinksNow();
                yield return null;
                WriteCurrentFrameToPipe(compositeUi);
            }

            double lastSimTime = simHost?.SimTimeSeconds ?? 0.0;
            double trainTravel = (minTrainY < double.PositiveInfinity && maxTrainY > double.NegativeInfinity)
                ? (maxTrainY - minTrainY) : 0.0;

            setResult(new JObject {
                ["frames"] = frames,
                ["totalRecordedFrames"] = recordedFrames,
                ["motion"] = motion,
                ["evidence"] = new JObject {
                    ["simSeconds"] = lastSimTime - firstSimTime,
                    ["walkingPassengers"] = maxMovingPassengers,
                    ["trainTravel"] = trainTravel,
                },
            });
        }

        Dictionary<int, (double x, double y)> SampleFlyPassengers(
            StationSimulationHost simHost, double minX, double maxX, double minY, double maxY, double targetZ) {
            var map = new Dictionary<int, (double x, double y)>();
            var passengers = simHost?.PublishedFrame?.Motion.Passengers;
            if (passengers == null) return map;
            for (int i = 0; i < passengers.Length; i++) {
                var pax = passengers[i];
                if (pax.X > minX && pax.X < maxX && pax.Y > minY && pax.Y < maxY && Math.Abs(pax.Z - targetZ) < 1.2) {
                    map[pax.SimId] = (pax.X, pax.Y);
                }
            }
            return map;
        }

        void HandleCaptureFinish(Action<JToken> setResult) {
            var proc = ffmpegProcess;
            var stderr = ffmpegStderr;
            int frames = recordedFrames;
            int fps = recordingFps;
            long elapsedMs = recordingStopwatch != null ? recordingStopwatch.ElapsedMilliseconds : 0;

            ffmpegProcess = null;
            ffmpegStderr = null;
            recordingStopwatch = null;

            int exitCode = 0;
            if (proc != null) {
                proc.CloseStdin();
                if (!proc.WaitForExit(120000)) {
                    proc.Kill();
                    proc.Dispose();
                    throw new TimeoutException("ffmpeg did not exit within 120s.");
                }
                exitCode = proc.ExitCode;
                string pipeErr = proc.ReadCapturedStderr();
                proc.Dispose();
                if (!string.IsNullOrEmpty(pipeErr) && stderr != null) {
                    lock (stderr) { stderr.AppendLine(pipeErr); }
                }
            }
            string errText = stderr != null ? stderr.ToString() : "";
            if (exitCode != 0) {
                throw new InvalidOperationException($"ffmpeg exited with code {exitCode}: {errText}");
            }

            setResult(new JObject {
                ["frames"] = frames,
                ["capturedSeconds"] = fps > 0 ? (double)frames / fps : 0.0,
                ["medianFrameInterval"] = fps > 0 ? 1.0 / fps : 0.0,
                ["maxFrameInterval"] = fps > 0 ? 1.0 / fps : 0.0,
                ["elapsedMs"] = elapsedMs,
            });
        }

        void AbortFfmpeg() {
            var proc = ffmpegProcess;
            ffmpegProcess = null;
            ffmpegStderr = null;
            if (proc != null) {
                try { proc.CloseStdin(); } catch { }
                try { if (!proc.HasExited) proc.Kill(); } catch { }
                try { proc.Dispose(); } catch { }
            }
        }

        sealed class FfmpegPipeProcess : IDisposable {
#if UNITY_STANDALONE_WIN && ENABLE_IL2CPP
            const uint CREATE_NO_WINDOW = 0x08000000;
            const uint STARTF_USESTDHANDLES = 0x00000100;
            const uint HANDLE_FLAG_INHERIT = 0x00000001;
            const uint WAIT_OBJECT_0 = 0x00000000;
            const uint STILL_ACTIVE = 259;

            [StructLayout(LayoutKind.Sequential)]
            struct SECURITY_ATTRIBUTES {
                public int nLength;
                public IntPtr lpSecurityDescriptor;
                [MarshalAs(UnmanagedType.Bool)]
                public bool bInheritHandle;
            }

            [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
            struct STARTUPINFO {
                public uint cb;
                public string lpReserved;
                public string lpDesktop;
                public string lpTitle;
                public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
                public ushort wShowWindow, cbReserved2;
                public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
            }

            [StructLayout(LayoutKind.Sequential)]
            struct PROCESS_INFORMATION {
                public IntPtr hProcess, hThread;
                public uint dwProcessId, dwThreadId;
            }

            [DllImport("kernel32.dll", SetLastError = true)]
            static extern bool CreatePipe(out IntPtr hReadPipe, out IntPtr hWritePipe, ref SECURITY_ATTRIBUTES lpPipeAttributes, uint nSize);

            [DllImport("kernel32.dll", SetLastError = true)]
            static extern bool SetHandleInformation(IntPtr hObject, uint dwMask, uint dwFlags);

            [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
            static extern bool CreateProcessW(
                string lpApplicationName,
                StringBuilder lpCommandLine,
                IntPtr lpProcessAttributes,
                IntPtr lpThreadAttributes,
                bool bInheritHandles,
                uint dwCreationFlags,
                IntPtr lpEnvironment,
                string lpCurrentDirectory,
                ref STARTUPINFO lpStartupInfo,
                out PROCESS_INFORMATION lpProcessInformation);

            [DllImport("kernel32.dll", SetLastError = true)]
            static extern bool WriteFile(IntPtr hFile, byte[] lpBuffer, uint nNumberOfBytesToWrite, out uint lpNumberOfBytesWritten, IntPtr lpOverlapped);

            [DllImport("kernel32.dll", SetLastError = true)]
            static extern bool ReadFile(IntPtr hFile, byte[] lpBuffer, uint nNumberOfBytesToRead, out uint lpNumberOfBytesRead, IntPtr lpOverlapped);

            [DllImport("kernel32.dll", SetLastError = true)]
            static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

            [DllImport("kernel32.dll", SetLastError = true)]
            static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

            [DllImport("kernel32.dll", SetLastError = true)]
            static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

            [DllImport("kernel32.dll", SetLastError = true)]
            static extern bool CloseHandle(IntPtr hObject);

            IntPtr processHandle;
            IntPtr stdinWriteHandle;
            IntPtr stderrReadHandle;
            Thread stderrThread;
            readonly StringBuilder stderrBuffer = new StringBuilder();
            bool exited;
            int exitCode;

            FfmpegPipeProcess(IntPtr processHandle, IntPtr stdinWriteHandle, IntPtr stderrReadHandle) {
                this.processHandle = processHandle;
                this.stdinWriteHandle = stdinWriteHandle;
                this.stderrReadHandle = stderrReadHandle;
                stderrThread = new Thread(DrainStderr) { IsBackground = true, Name = "ffmpeg-stderr" };
                stderrThread.Start();
            }

            void DrainStderr() {
                var buf = new byte[4096];
                while (stderrReadHandle != IntPtr.Zero) {
                    if (!ReadFile(stderrReadHandle, buf, (uint)buf.Length, out uint read, IntPtr.Zero) || read == 0) break;
                    string text = Encoding.UTF8.GetString(buf, 0, (int)read);
                    lock (stderrBuffer) { stderrBuffer.Append(text); }
                }
            }

            public static FfmpegPipeProcess Start(string exePath, string arguments, StringBuilder _) {
                string winExe = exePath.Replace('/', '\\');
                var sa = new SECURITY_ATTRIBUTES {
                    nLength = Marshal.SizeOf<SECURITY_ATTRIBUTES>(),
                    lpSecurityDescriptor = IntPtr.Zero,
                    bInheritHandle = true,
                };
                IntPtr stdinRead = IntPtr.Zero, stdinWrite = IntPtr.Zero;
                IntPtr stderrRead = IntPtr.Zero, stderrWrite = IntPtr.Zero;
                try {
                    if (!CreatePipe(out stdinRead, out stdinWrite, ref sa, 1024 * 1024)) {
                        int err = Marshal.GetLastWin32Error();
                        throw new System.ComponentModel.Win32Exception(err, $"CreatePipe(stdin) failed ({err}).");
                    }
                    SetHandleInformation(stdinWrite, HANDLE_FLAG_INHERIT, 0);

                    if (!CreatePipe(out stderrRead, out stderrWrite, ref sa, 0)) {
                        int err = Marshal.GetLastWin32Error();
                        throw new System.ComponentModel.Win32Exception(err, $"CreatePipe(stderr) failed ({err}).");
                    }
                    SetHandleInformation(stderrRead, HANDLE_FLAG_INHERIT, 0);

                    var si = new STARTUPINFO {
                        cb = (uint)Marshal.SizeOf<STARTUPINFO>(),
                        dwFlags = STARTF_USESTDHANDLES,
                        hStdInput = stdinRead,
                        hStdOutput = stderrWrite,
                        hStdError = stderrWrite,
                    };
                    var cmdLine = new StringBuilder($"\"{winExe}\" {arguments}");
                    if (!CreateProcessW(winExe, cmdLine, IntPtr.Zero, IntPtr.Zero, true, CREATE_NO_WINDOW, IntPtr.Zero, null, ref si, out PROCESS_INFORMATION pi)) {
                        int err = Marshal.GetLastWin32Error();
                        throw new System.ComponentModel.Win32Exception(err, $"CreateProcessW failed for '{winExe}' (Win32 error {err}).");
                    }
                    if (pi.hThread != IntPtr.Zero) CloseHandle(pi.hThread);
                    CloseHandle(stdinRead); stdinRead = IntPtr.Zero;
                    CloseHandle(stderrWrite); stderrWrite = IntPtr.Zero;
                    return new FfmpegPipeProcess(pi.hProcess, stdinWrite, stderrRead);
                } catch {
                    if (stdinRead != IntPtr.Zero) CloseHandle(stdinRead);
                    if (stdinWrite != IntPtr.Zero) CloseHandle(stdinWrite);
                    if (stderrRead != IntPtr.Zero) CloseHandle(stderrRead);
                    if (stderrWrite != IntPtr.Zero) CloseHandle(stderrWrite);
                    throw;
                }
            }

            public bool HasExited {
                get {
                    if (exited) return true;
                    if (processHandle == IntPtr.Zero) return true;
                    if (GetExitCodeProcess(processHandle, out uint code) && code != STILL_ACTIVE) {
                        exitCode = unchecked((int)code);
                        exited = true;
                        return true;
                    }
                    return false;
                }
            }

            public int ExitCode => exitCode;

            public void WriteStdin(byte[] data, int length) {
                if (stdinWriteHandle == IntPtr.Zero) throw new InvalidOperationException("FFmpeg stdin pipe is closed.");
                int offset = 0;
                const int maxChunk = 1024 * 1024;
                while (offset < length) {
                    int chunk = Math.Min(maxChunk, length - offset);
                    byte[] slice;
                    if (offset == 0 && chunk == data.Length) {
                        slice = data;
                    } else {
                        slice = new byte[chunk];
                        Buffer.BlockCopy(data, offset, slice, 0, chunk);
                    }
                    if (!WriteFile(stdinWriteHandle, slice, (uint)chunk, out uint written, IntPtr.Zero) || written == 0) {
                        int err = Marshal.GetLastWin32Error();
                        throw new IOException($"WriteFile to ffmpeg stdin failed (Win32 error {err}).");
                    }
                    offset += (int)written;
                }
            }

            public void CloseStdin() {
                if (stdinWriteHandle != IntPtr.Zero) {
                    CloseHandle(stdinWriteHandle);
                    stdinWriteHandle = IntPtr.Zero;
                }
            }

            public bool WaitForExit(int timeoutMs) {
                if (exited) return true;
                if (processHandle == IntPtr.Zero) return true;
                uint wait = WaitForSingleObject(processHandle, (uint)timeoutMs);
                if (wait != WAIT_OBJECT_0) return false;
                if (GetExitCodeProcess(processHandle, out uint code)) exitCode = unchecked((int)code);
                exited = true;
                stderrThread?.Join(2000);
                return true;
            }

            public void Kill() {
                if (processHandle != IntPtr.Zero && !exited) {
                    TerminateProcess(processHandle, 1);
                    exited = true;
                }
            }

            public string ReadCapturedStderr() {
                lock (stderrBuffer) { return stderrBuffer.ToString(); }
            }

            public void Dispose() {
                CloseStdin();
                if (stderrReadHandle != IntPtr.Zero) {
                    CloseHandle(stderrReadHandle);
                    stderrReadHandle = IntPtr.Zero;
                }
                if (processHandle != IntPtr.Zero) {
                    CloseHandle(processHandle);
                    processHandle = IntPtr.Zero;
                }
            }
#else
            Process process;
            Stream stdin;

            FfmpegPipeProcess(Process process) {
                this.process = process;
                stdin = process.StandardInput.BaseStream;
            }

            public static FfmpegPipeProcess Start(string exePath, string arguments, StringBuilder stderr) {
                var psi = new ProcessStartInfo {
                    FileName = exePath,
                    Arguments = arguments,
                    UseShellExecute = false,
                    RedirectStandardInput = true,
                    RedirectStandardError = true,
                    CreateNoWindow = true,
                };
                var proc = new Process { StartInfo = psi };
                proc.ErrorDataReceived += (_, e) => {
                    if (!string.IsNullOrEmpty(e.Data)) {
                        lock (stderr) { stderr.AppendLine(e.Data); }
                    }
                };
                if (!proc.Start()) throw new InvalidOperationException("Failed to start ffmpeg.");
                proc.BeginErrorReadLine();
                return new FfmpegPipeProcess(proc);
            }

            public bool HasExited => process == null || process.HasExited;
            public int ExitCode => process != null ? process.ExitCode : 0;

            public void WriteStdin(byte[] data, int length) {
                if (stdin == null) throw new InvalidOperationException("FFmpeg stdin pipe is closed.");
                stdin.Write(data, 0, length);
            }

            public void CloseStdin() {
                if (stdin != null) {
                    try { stdin.Flush(); stdin.Close(); } catch { }
                    stdin = null;
                }
            }

            public bool WaitForExit(int timeoutMs) => process == null || process.WaitForExit(timeoutMs);
            public void Kill() { try { process?.Kill(); } catch { } }
            public string ReadCapturedStderr() => "";

            public void Dispose() {
                CloseStdin();
                if (process != null) {
                    try { process.Dispose(); } catch { }
                    process = null;
                }
            }
#endif
        }

        // ------------------------------------------------------------------ Helpers

        static StationGameHost RequireHost() =>
            StationGameHost.ResolveActive() ?? throw new InvalidOperationException("No active StationGameHost.");

        static StationViewRig RequireRig() =>
            StationViewFeature.Active ?? throw new InvalidOperationException("No active StationViewRig.");

        static StationCameraController ResolveCameraController(bool explodedMode, out Camera liveCam) {
            if (explodedMode) {
                var exp = StationViewFeature.ActiveExploded ?? throw new InvalidOperationException("No StationExplodedView.");
                if (!exp.IsOpen) throw new InvalidOperationException("Exploded view is not open.");
                liveCam = exp.ViewerCamera;
                return exp.CameraController;
            }
            var rig = RequireRig();
            liveCam = rig.viewCamera;
            return rig.CameraController;
        }

        static void UncapCrowdView() {
            var crowds = FindObjectsByType<PassengerCrowdView>(FindObjectsInactive.Include);
            if (crowds == null) return;
            for (int i = 0; i < crowds.Length; i++) {
                var c = crowds[i];
                if (c == null) continue;
                c.AnimationSampleBudgetOverride = int.MaxValue;
                c.LodSwapBudgetOverride = int.MaxValue;
                c.NewSpawnBudgetOverride = int.MaxValue;
            }
        }

        static Vector3 ReadVec3(JToken token, Vector3 fallback) {
            if (token is JArray arr && arr.Count >= 3) {
                return new Vector3((float)arr[0], (float)arr[1], (float)arr[2]);
            }
            return fallback;
        }

        static JArray VecArray(Vector3 v) => new JArray(v.x, v.y, v.z);

        static JObject CameraToJson(StationCameraController ctrl, Camera cam) {
            var snap = ctrl.Snapshot(cam);
            return new JObject {
                ["position"] = VecArray(snap.Position),
                ["target"] = VecArray(snap.Target),
                ["fov"] = snap.Fov,
                ["ortho"] = snap.IsOrthographic,
                ["orthoZoom"] = ctrl.State.OrthoZoom,
                ["orthoSize"] = snap.OrthoSize,
                ["distance"] = snap.Distance,
            };
        }
#endif
    }
}

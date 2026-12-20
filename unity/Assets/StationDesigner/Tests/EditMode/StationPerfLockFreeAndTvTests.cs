using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Metro.EditModeTests {
    /// <summary>
    /// Deterministic EditMode regressions for Workstream A:
    ///   1. Lock-free <see cref="StationCrowdStateContributor"/> and
    ///      <see cref="StationStatisticsStateContributor"/> reads from
    ///      <see cref="StationPublishedSimFrame"/> without acquiring <c>sessionLock</c>.
    ///   2. <see cref="StationDisplayTvArtwork.StateContributor"/> deferral under PlayMode
    ///      so <c>Advance()</c> owns budgeted, visible-only TV repaints, plus cache keying
    ///      on <see cref="StationDisplayTvArtwork.PublishVersion"/> instead of raw <c>simTick</c>.
    ///   3. Bounded <see cref="RenderTexture"/> pooling and clean disposal in
    ///      <see cref="StationTvPlatePainter"/>.
    ///   4. Duplicate-silent audio suppression in <see cref="StationGameHost"/>.
    /// </summary>
    public sealed class StationPerfLockFreeAndTvTests {
        const string ZooPath = "Assets/StationDesigner/Demos/zoo.metro.json";
        const string FontPath = "Assets/StationDesigner/Fonts/NotoSansSC.ttf";

        static readonly MethodInfo HostAwake =
            typeof(StationGameHost).GetMethod("Awake", BindingFlags.Instance | BindingFlags.NonPublic);
        static readonly MethodInfo HostLateUpdate =
            typeof(StationGameHost).GetMethod("LateUpdate", BindingFlags.Instance | BindingFlags.NonPublic);
        static readonly FieldInfo HostNextAudioFrame =
            typeof(StationGameHost).GetField("nextAudioFrame", BindingFlags.Instance | BindingFlags.NonPublic);

        [TearDown]
        public void TearDown() {
            StationDisplayTvArtwork.DeferStateContributorRepaintOverride = null;
            PassengerCatalogueAnchor.ClearInjection();
            PassengerPoseFeeds.Clear();
            StationTvPlatePainter.DisposePool();
            StationTvPlatePainter.ResetPoolStats();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        static StationReadResult ReadZoo() {
            var read = StationDocumentReader.ReadFile(ZooPath);
            Assert.IsNotNull(read?.Document, "Zoo fixture missing: " + ZooPath);
            return read;
        }

        [Test]
        public void CrowdAndStatisticsContributorsReadPublishedFrameLockFreeAndMatchSession() {
            var read = ReadZoo();
            var simHost = new StationSimulationHost();
            var lockEntered = new ManualResetEventSlim(false);
            var releaseLock = new ManualResetEventSlim(false);
            Thread blocker = null;
            try {
                simHost.StageInstall(read.Document, read.Index);
                simHost.CommitInstall();
                Assert.IsTrue(simHost.ApplySimCommand("sim.play", new JObject { ["playing"] = true }, out var code), code);

                var session = simHost.Session;
                Assert.IsNotNull(session);
                for (int i = 0; i < 600 && session.Services.Alighted == 0; i++) {
                    simHost.Tick(1.0);
                }
                Assert.Greater(session.Services.Spawned, 0, "Zoo simulation spawned passengers");
                Assert.Greater(session.Services.Alighted, 0, "Zoo simulation alighted passengers");

                // Unchanged statistics across a speed change should reuse the immutable snapshot reference.
                var statsBeforeSpeed = simHost.PublishedFrame.Statistics;
                Assert.IsNotNull(statsBeforeSpeed);
                Assert.IsTrue(simHost.ApplySimCommand("sim.speed", new JObject { ["speed"] = 4 }, out code), code);
                Assert.AreSame(statsBeforeSpeed, simHost.PublishedFrame.Statistics,
                    "unchanged statistics snapshot must reuse its immutable reference");

                var expectedCrowd = StationCrowdStateContributor.Build(session);
                var expectedStats = new StationStatisticsStateContributor(() => session)
                    .BuildPayload(read.Document, read.Index);

                // Hold sessionLock on a background thread and prove both contributors run lock-free.
                blocker = new Thread(() => {
                    simHost.WithSessionLock(_ => {
                        lockEntered.Set();
                        releaseLock.Wait(3000);
                    });
                }) { IsBackground = true };
                blocker.Start();
                Assert.IsTrue(lockEntered.Wait(2000), "background thread acquired sessionLock");

                var crowdContributor = new StationCrowdStateContributor(() => simHost);
                var statsContributor = new StationStatisticsStateContributor(() => simHost);

                var lockFreeCrowd = crowdContributor.BuildPayload(read.Document, read.Index);
                var lockFreeStats = statsContributor.BuildPayload(read.Document, read.Index);

                Assert.IsTrue(JToken.DeepEquals(expectedCrowd, lockFreeCrowd),
                    "lock-free crowd payload must match direct session payload");
                Assert.IsTrue(JToken.DeepEquals(expectedStats, lockFreeStats),
                    "lock-free statistics payload must match direct session payload");
                Assert.IsTrue(JToken.DeepEquals(expectedCrowd, StationCrowdStateContributor.Build(simHost.PublishedFrame)));
                Assert.IsTrue(JToken.DeepEquals(expectedStats, StationStatisticsStateContributor.BuildFromPublished(simHost.PublishedFrame.Statistics)));
            } finally {
                releaseLock.Set();
                blocker?.Join(2000);
                lockEntered.Dispose();
                releaseLock.Dispose();
                simHost.Release();
            }
        }

        [Test]
        public void PublishStateNowRunsLockFreeAndDefersTvRepaintsWhenPlayModeDeferred() {
            var cameraGo = new GameObject("PerfTestCamera");
            var camera = cameraGo.AddComponent<Camera>();
            var hostGo = new GameObject("PerfTestHost");
            var host = hostGo.AddComponent<StationGameHost>();
            var lockEntered = new ManualResetEventSlim(false);
            var releaseLock = new ManualResetEventSlim(false);
            Thread blocker = null;
            try {
                host.stationCamera = camera;
                host.frameCameraOnCommit = false;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
                host.stationShader = StationFinishLibrary.FindShader();
                host.font = AssetDatabase.LoadAssetAtPath<Font>(FontPath);

                HostAwake.Invoke(host, null);
                var displayRenderer = new StationDisplayModuleRenderer();
                host.RegisterRenderer(displayRenderer);
                host.RegisterStateContributor(new StationCrowdStateContributor(() => host.Simulation as StationSimulationHost));
                host.RegisterStateContributor(new StationDisplayTvArtwork.StateContributor());
                host.NoteClientSession("sess-perf-lockfree");

                var stateMessages = new List<JObject>();
                host.ReplyPublished += raw => {
                    if (string.IsNullOrEmpty(raw)) return;
                    var msg = JObject.Parse(raw);
                    if ((string)msg["kind"] == "state") stateMessages.Add(msg);
                };

                var zooJson = File.ReadAllText(ZooPath);
                var opened = host.OpenDocument(zooJson, "zoo");
                Assert.IsTrue(opened.Accepted, opened.ToString());

                var simHost = (StationSimulationHost)host.Simulation;
                Assert.IsTrue(simHost.ApplySimCommand("sim.play", new JObject { ["playing"] = true }, out var code), code);
                for (int i = 0; i < 5; i++) simHost.Tick(1.0);

                // Simulate PlayMode deferral for TV state contributor.
                StationDisplayTvArtwork.DeferStateContributorRepaintOverride = true;

                // Warm raw caches once.
                host.PublishStateNow();
                Assert.AreEqual(1, stateMessages.Count);

                // Hold sessionLock on a background thread and invoke PublishStateNow() on main thread.
                blocker = new Thread(() => {
                    simHost.WithSessionLock(_ => {
                        lockEntered.Set();
                        releaseLock.Wait(3000);
                    });
                }) { IsBackground = true };
                blocker.Start();
                Assert.IsTrue(lockEntered.Wait(2000), "background thread acquired sessionLock");

                host.PublishStateNow();
                Assert.AreEqual(2, stateMessages.Count, "PublishStateNow must succeed lock-free while worker holds sessionLock");
                var statePayload = (JObject)stateMessages[1]["payload"];
                Assert.IsNotNull(statePayload["crowd"]);
                Assert.IsNotNull(statePayload["statistics"]);
                Assert.IsNotNull(statePayload["displays"]);
                Assert.IsNotNull(statePayload["clock"]);

                releaseLock.Set();
                blocker.Join(2000);
                blocker = null;

                // Advance simulation > 60 s so TV minute rolls over, then verify StateContributor does NOT synchronously repaint.
                var scope = displayRenderer.Current?.Displays;
                Assert.IsNotNull(scope, "Zoo display scope bound");
                var faces = StationDisplayTvArtwork.EntriesFor(scope)
                    .SelectMany(e => e.Faces)
                    .Where(f => f.Plate != null)
                    .ToList();
                Assert.GreaterOrEqual(faces.Count, 2, "Zoo carries multiple TV faces");

                for (int i = 0; i < 65; i++) simHost.Tick(1.0);
                long versionBeforePublish = StationDisplayTvArtwork.PublishVersion;
                string plateKeyBefore = faces[0].PlateKey;

                host.PublishStateNow();
                Assert.AreEqual(versionBeforePublish, StationDisplayTvArtwork.PublishVersion,
                    "deferred StateContributor must not mutate/repaint TV plates on 10 Hz PublishStateNow");
                Assert.AreEqual(plateKeyBefore, faces[0].PlateKey,
                    "TV face plate must remain untouched until Advance() runs");

                // Now let Advance() paint with hidden-skip and explicit budget=1.
                faces[0].Plate.enabled = false;
                StationDisplayTvArtwork.Advance(
                    scope,
                    host.Coordinator.World,
                    1.0,
                    host.Document,
                    simHost.PublishedFrame.Motion,
                    true,
                    maxNewPaints: 1,
                    skipHidden: true);
                Assert.GreaterOrEqual(StationDisplayTvArtwork.LastSkippedHiddenPlates, 1, "hidden TV face skipped");
                Assert.LessOrEqual(StationDisplayTvArtwork.LastPaintedPlates, 1, "Advance respects paint budget");
                Assert.Greater(StationDisplayTvArtwork.PublishVersion, versionBeforePublish,
                    "repainting a visible TV plate increments PublishVersion for state.displays cache invalidation");
            } finally {
                releaseLock.Set();
                blocker?.Join(2000);
                lockEntered.Dispose();
                releaseLock.Dispose();
                StationDisplayTvArtwork.DeferStateContributorRepaintOverride = null;
                if (hostGo != null) Object.DestroyImmediate(hostGo);
                if (cameraGo != null) Object.DestroyImmediate(cameraGo);
            }
        }

        [Test]
        public void TvPlatePainterPoolsRenderTexturesBySizeRespectsCapAndDisposesCleanly() {
            StationTvPlatePainter.DisposePool();
            StationTvPlatePainter.ResetPoolStats();
            Assert.AreEqual(0, StationTvPlatePainter.PooledPlateTextureCount);

            var rtA = StationTvPlatePainter.AcquirePlateTarget(960, 540, "plate-a");
            Assert.IsNotNull(rtA);
            Assert.IsTrue(rtA.IsCreated());
            Assert.AreEqual(1, StationTvPlatePainter.TotalPlateRtAllocated);
            Assert.AreEqual(0, StationTvPlatePainter.TotalPlateRtReused);

            Assert.IsTrue(StationTvPlatePainter.ReleasePlateTarget(rtA), "first release enters RT pool");
            Assert.AreEqual(1, StationTvPlatePainter.PooledPlateTextureCount);
            // Releasing the same RT twice is idempotent and does not double-count.
            Assert.IsTrue(StationTvPlatePainter.ReleasePlateTarget(rtA), "duplicate release is idempotent");
            Assert.AreEqual(1, StationTvPlatePainter.PooledPlateTextureCount);

            var rtB = StationTvPlatePainter.AcquirePlateTarget(960, 540, "plate-b");
            Assert.AreSame(rtA, rtB, "re-acquiring same dimensions reuses pooled RenderTexture");
            Assert.AreEqual("plate-b", rtB.name);
            Assert.AreEqual(1, StationTvPlatePainter.TotalPlateRtAllocated);
            Assert.AreEqual(1, StationTvPlatePainter.TotalPlateRtReused);
            Assert.AreEqual(0, StationTvPlatePainter.PooledPlateTextureCount);

            // Different dimensions pool separately.
            var rtSmall = StationTvPlatePainter.AcquirePlateTarget(480, 270, "plate-small");
            Assert.AreNotSame(rtB, rtSmall);
            Assert.IsTrue(StationTvPlatePainter.ReleasePlateTarget(rtB));
            Assert.IsTrue(StationTvPlatePainter.ReleasePlateTarget(rtSmall));
            Assert.AreEqual(2, StationTvPlatePainter.PooledPlateTextureCount);

            var rtSmallReused = StationTvPlatePainter.AcquirePlateTarget(480, 270, "plate-small-2");
            Assert.AreSame(rtSmall, rtSmallReused, "size-keyed pool returns matching (width, height) RT");
            Assert.IsTrue(StationTvPlatePainter.ReleasePlateTarget(rtSmallReused));

            // Clear pool before testing cap.
            StationTvPlatePainter.ClearPlateTargetPool();
            Assert.AreEqual(0, StationTvPlatePainter.PooledPlateTextureCount);
            Assert.IsTrue(!rtB, "ClearPlateTargetPool destroys pooled RTs");
            Assert.IsTrue(!rtSmall, "ClearPlateTargetPool destroys all size buckets");

            // Pool enforces MaxPooledPlateTextures cap and destroys excess RTs.
            int total = StationTvPlatePainter.MaxPooledPlateTextures + 3;
            var batch = new List<RenderTexture>(total);
            for (int i = 0; i < total; i++) {
                batch.Add(StationTvPlatePainter.AcquirePlateTarget(960, 540, "cap-" + i));
            }
            int pooled = 0, destroyed = 0;
            for (int i = 0; i < batch.Count; i++) {
                if (StationTvPlatePainter.ReleasePlateTarget(batch[i])) {
                    pooled++;
                } else {
                    destroyed++;
                    Assert.IsTrue(!batch[i], "overflow RT beyond pool cap must be destroyed immediately");
                }
            }
            Assert.AreEqual(StationTvPlatePainter.MaxPooledPlateTextures, pooled);
            Assert.AreEqual(3, destroyed);
            Assert.AreEqual(StationTvPlatePainter.MaxPooledPlateTextures, StationTvPlatePainter.PooledPlateTextureCount);

            StationTvPlatePainter.DisposePool();
            Assert.AreEqual(0, StationTvPlatePainter.PooledPlateTextureCount);
            for (int i = 0; i < batch.Count; i++) {
                Assert.IsTrue(!batch[i], "DisposePool must destroy every pooled RenderTexture");
            }
        }

        [Test]
        public void SilentAudioGateSuppressesDuplicateSilentFramesAndRepublishesOnChange() {
            var cameraGo = new GameObject("AudioGateCamera");
            var camera = cameraGo.AddComponent<Camera>();
            var hostGo = new GameObject("AudioGateHost");
            var host = hostGo.AddComponent<StationGameHost>();
            try {
                host.stationCamera = camera;
                host.frameCameraOnCommit = false;
                HostAwake.Invoke(host, null);
                var opened = host.NewStation(new JObject());
                Assert.IsTrue(opened.Accepted, opened.ToString());

                var audioMessages = new List<JObject>();
                host.ReplyPublished += raw => {
                    if (string.IsNullOrEmpty(raw)) return;
                    var msg = JObject.Parse(raw);
                    if ((string)msg["kind"] == "audio") audioMessages.Add(msg);
                };

                host.NoteClientSession("sess-silent-1");

                // First silent frame publishes to establish silence.
                HostNextAudioFrame.SetValue(host, 0.0);
                HostLateUpdate.Invoke(host, null);
                Assert.AreEqual(1, audioMessages.Count, "first silent audio frame publishes");
                Assert.AreEqual(0, ((JArray)audioMessages[0]["payload"]["sources"]).Count);
                Assert.AreEqual(0, ((JArray)audioMessages[0]["payload"]["passengers"]).Count);

                // Repeated identical silent frame is suppressed.
                HostNextAudioFrame.SetValue(host, 0.0);
                HostLateUpdate.Invoke(host, null);
                Assert.AreEqual(1, audioMessages.Count, "duplicate silent audio frame is suppressed");

                // Transitioning speed republishes immediately.
                var simHost = (StationSimulationHost)host.Simulation;
                Assert.IsTrue(simHost.ApplySimCommand("sim.speed", new JObject { ["speed"] = 4 }, out var code), code);
                HostNextAudioFrame.SetValue(host, 0.0);
                HostLateUpdate.Invoke(host, null);
                Assert.AreEqual(2, audioMessages.Count, "speed change republishes audio state");
                Assert.AreEqual(4, (int)audioMessages[1]["payload"]["speed"]);

                // Subsequent identical silent frame at speed=4 is suppressed again.
                HostNextAudioFrame.SetValue(host, 0.0);
                HostLateUpdate.Invoke(host, null);
                Assert.AreEqual(2, audioMessages.Count);

                // Switching client session resets the silent gate and publishes for the new session.
                host.NoteClientSession("sess-silent-2");
                HostNextAudioFrame.SetValue(host, 0.0);
                HostLateUpdate.Invoke(host, null);
                Assert.AreEqual(3, audioMessages.Count, "new client session republishes audio state");
                Assert.AreEqual("sess-silent-2", (string)audioMessages[2]["sessionId"]);
            } finally {
                if (hostGo != null) Object.DestroyImmediate(hostGo);
                if (cameraGo != null) Object.DestroyImmediate(cameraGo);
            }
        }

        [Test]
        public void ChongqingTvPlateAndPsdHeaderPlanCarryDistinctCityStyleKeysAndArtwork() {
            var font = AssetDatabase.LoadAssetAtPath<Font>(FontPath);
            string SaveJson(string city) => new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "红土地",
                ["nameEn"] = "Hongtudi",
                ["city"] = city,
                ["seed"] = 1,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = new JArray {
                        new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 0, ["shape"] = "solid", ["fill"] = "solid", ["zone"] = "paid" },
                    },
                    ["modules"] = new JArray(),
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = "10", ["name"] = "10号线", ["nameEn"] = "Line 10",
                            ["colour"] = "#5f259f", ["stock"] = "B", ["cars"] = 6,
                            ["power"] = "overhead", ["psd"] = "full", ["direction"] = "up",
                            ["headwayProfile"] = new JObject { ["peak"] = 150, ["offpeak"] = 240, ["late"] = 480 },
                            ["alightPerTrain"] = 420, ["modelScale"] = 0.98,
                            ["upTerminus"] = "王家庄", ["downTerminus"] = "鲤鱼池",
                            ["stations"] = new JArray("鲤鱼池", "红土地"),
                        },
                    },
                },
            }.ToString(Formatting.None);
            var cqRead = StationDocumentReader.Read(SaveJson("chongqing"), new StationSource("test-cq", ""));
            var gzRead = StationDocumentReader.Read(SaveJson("guangzhou"), new StationSource("test-gz", ""));
            Assert.IsNotNull(cqRead?.Document);
            Assert.IsNotNull(gzRead?.Document);
            var cqDoc = cqRead.Document;
            var gzDoc = gzRead.Document;

            var status = new StationTvLineStatus {
                HasLine = true, LineId = "10", Name = "10号线", Colour = "#5f259f", Direction = "down", Terminus = "鲤鱼池",
                Arrivals = new[] {
                    new StationTvArrival { Present = true, Minutes = 6 },
                    new StationTvArrival { Present = true, Minutes = 15 },
                    default,
                },
            };
            var clock = new StationClockFrame { Clock = "11:26", DateKey = "2026-03-25", TimeOfDaySeconds = 11 * 3600 + 26 * 60 };
            var cqData = StationTvPlatePainter.Describe(cqDoc, status, clock, "zh-CN");
            var gzData = StationTvPlatePainter.Describe(gzDoc, status, clock, "zh-CN");

            Assert.AreEqual("chongqing", cqData.City);
            Assert.AreNotEqual(gzData.Key, cqData.Key, "Chongqing TV plate key must differ from Guangzhou");
            Assert.IsTrue(cqData.Key.Contains("|chongqing|"), cqData.Key);

            if (SystemInfo.graphicsDeviceType != UnityEngine.Rendering.GraphicsDeviceType.Null) {
                Texture2D cqTex = null;
                try {
                    cqTex = StationTvPlatePainter.Paint(cqData, font);
                    Assert.IsNotNull(cqTex);
                    Assert.AreEqual(StationTvPlatePainter.Width, cqTex.width);
                    Assert.AreEqual(StationTvPlatePainter.Height, cqTex.height);
                    // Sample bottom-left navy ticker (Unity ReadPixels has y=0 at bottom).
                    Color tickerSample = cqTex.GetPixel(360, 24);
                    Assert.Greater(tickerSample.b, tickerSample.r, "bottom-left Chongqing ticker must be navy blue");
                    // Sample left video aperture (dark black #080a0c).
                    Color apertureSample = cqTex.GetPixel(120, 320);
                    Assert.Less(apertureSample.r, .15f, "left video aperture must stay dark");
                    // Sample right dark charcoal sidebar margin (avoiding centered white text).
                    Color sideSample = cqTex.GetPixel(726, 280);
                    Assert.Less(sideSample.r, .35f, "right Chongqing sidebar must be dark charcoal, not cyan/white");
                    Assert.Greater(sideSample.b, .10f, "right Chongqing sidebar is dark slate-blue, not pure black");
                } finally {
                    if (cqTex != null) Object.DestroyImmediate(cqTex);
                }
            }

            // PSD header plan carries CityStyle, LineName and StationCode into ContentKey.
            var cqReq = new OpeningModuleViews.OpeningRequest {
                Type = "platform-edge", Dir = "down", Side = "right",
                LineId = "10", LineName = "10号线", LineColour = "#5f259f",
                StationName = "红土地", StationNameEn = "Hongtudi", StationCode = "02",
                CityStyle = "chongqing", DownTerminus = "鲤鱼池",
            };
            var gzReq = cqReq;
            gzReq.CityStyle = "guangzhou";
            var cqPlan = OpeningModuleViews.PsdHeaderFor(cqReq);
            var gzPlan = OpeningModuleViews.PsdHeaderFor(gzReq);
            Assert.AreEqual("chongqing", cqPlan.CityStyle);
            Assert.AreEqual("10号线", cqPlan.LineName);
            Assert.AreEqual("02", cqPlan.StationCode);
            Assert.AreNotEqual(gzPlan.ContentKey, cqPlan.ContentKey, "Chongqing PSD header key must differ from Guangzhou");
        }

        [Test]
        public void AllTwelveCitiesCarryDistinctTvPlatesWindowShiftsSignDefaultsAndPsdTrims() {
            var font = AssetDatabase.LoadAssetAtPath<Font>(FontPath);
            var cities = new[] {
                "guangzhou", "shenzhen", "shanghai", "beijing", "chengdu", "chongqing",
                "wuhan", "nanjing", "tianjin", "hangzhou", "xian", "zhengzhou",
            };
            string SaveJson(string city) => new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "人民广场",
                ["nameEn"] = "People's Square",
                ["city"] = city,
                ["seed"] = 1,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = new JArray {
                        new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 0, ["shape"] = "solid", ["fill"] = "solid", ["zone"] = "paid" },
                    },
                    ["modules"] = new JArray(),
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = "1", ["name"] = "1号线", ["nameEn"] = "Line 1",
                            ["colour"] = "#e3002b", ["stock"] = "B", ["cars"] = 6,
                            ["power"] = "overhead", ["psd"] = "full", ["direction"] = "up",
                            ["headwayProfile"] = new JObject { ["peak"] = 150, ["offpeak"] = 240, ["late"] = 480 },
                            ["alightPerTrain"] = 420, ["modelScale"] = 0.98,
                            ["upTerminus"] = "东站", ["downTerminus"] = "西站",
                            ["stations"] = new JArray("西站", "人民广场", "东站"),
                        },
                    },
                },
            }.ToString(Formatting.None);

            var status = new StationTvLineStatus {
                HasLine = true, LineId = "1", Name = "1号线", Colour = "#e3002b", Direction = "up", Terminus = "东站",
                Arrivals = new[] {
                    new StationTvArrival { Present = true, Minutes = 2 },
                    new StationTvArrival { Present = true, Minutes = 7 },
                    new StationTvArrival { Present = true, Minutes = 12 },
                },
            };
            var clock = new StationClockFrame { Clock = "09:15", DateKey = "2026-05-01", TimeOfDaySeconds = 9 * 3600 + 15 * 60 };

            // Verify all 4 window shift buckets.
            Assert.AreEqual(Vector2.zero, StationTvPlatePainter.WindowShiftFor("guangzhou"));
            Assert.AreEqual(Vector2.zero, StationTvPlatePainter.WindowShiftFor("shenzhen"));
            Assert.AreEqual(Vector2.zero, StationTvPlatePainter.WindowShiftFor("beijing"));
            Assert.AreEqual(Vector2.zero, StationTvPlatePainter.WindowShiftFor("nanjing"));
            Assert.AreEqual(Vector2.zero, StationTvPlatePainter.WindowShiftFor("tianjin"));
            Assert.AreEqual(Vector2.zero, StationTvPlatePainter.WindowShiftFor("xian"));
            Assert.AreEqual(new Vector2(0f, -0.09f), StationTvPlatePainter.WindowShiftFor("chengdu"));
            Assert.AreEqual(new Vector2(0f, -0.09f), StationTvPlatePainter.WindowShiftFor("wuhan"));
            Assert.AreEqual(new Vector2(0f, -0.09f), StationTvPlatePainter.WindowShiftFor("zhengzhou"));
            Assert.AreEqual(new Vector2(-0.25f, 0f), StationTvPlatePainter.WindowShiftFor("chongqing"));
            Assert.AreEqual(new Vector2(-0.25f, -0.09f), StationTvPlatePainter.WindowShiftFor("shanghai"));
            Assert.AreEqual(new Vector2(-0.25f, -0.09f), StationTvPlatePainter.WindowShiftFor("hangzhou"));

            // Verify TV suspension-rod city finish across all 12 cities (matches Web TvModel.ts).
            Assert.IsTrue(StationDisplayTvArtwork.UsesStainlessSuspensionRods(null));
            Assert.IsTrue(StationDisplayTvArtwork.UsesStainlessSuspensionRods("guangzhou"));
            Assert.IsTrue(StationDisplayTvArtwork.UsesStainlessSuspensionRods("nanjing"));
            foreach (var darkTvCity in new[] { "shenzhen", "beijing", "shanghai", "chengdu", "chongqing", "wuhan", "tianjin", "hangzhou", "xian", "zhengzhou" }) {
                Assert.IsFalse(StationDisplayTvArtwork.UsesStainlessSuspensionRods(darkTvCity),
                    "Expected matte darkSteel TV suspension rods for " + darkTvCity);
            }

            // Verify Sign defaults & rods across all 12 cities.
            Assert.IsFalse(StationSignView.UsesDarkRods("guangzhou"));
            Assert.IsFalse(StationSignView.UsesDarkRods("beijing"));
            Assert.IsFalse(StationSignView.UsesDarkRods("nanjing"));
            foreach (var darkCity in new[] { "shenzhen", "shanghai", "chengdu", "chongqing", "wuhan", "tianjin", "hangzhou", "xian", "zhengzhou" }) {
                Assert.IsTrue(StationSignView.UsesDarkRods(darkCity), "Expected dark rods for " + darkCity);
            }
            Assert.AreEqual("#0054b4", StationSignView.DefaultBgHexForCity("nanjing"));
            Assert.AreEqual("#132642", StationSignView.DefaultBgHexForCity("beijing"));
            Assert.AreEqual("#2b2e31", StationSignView.DefaultBgHexForCity("chengdu"));

            // Verify PSD bottom trim slots & distinct header plan keys across all 12 cities.
            var psdKeys = new System.Collections.Generic.HashSet<string>(System.StringComparer.Ordinal);
            var tvKeys = new System.Collections.Generic.HashSet<string>(System.StringComparer.Ordinal);
            Assert.AreEqual(OpeningColour.Steel, OpeningModuleViews.PsdBottomTrimSlot("chongqing", "#e3002b", null));
            Assert.AreEqual(OpeningColour.Steel, OpeningModuleViews.PsdBottomTrimSlot("shanghai", "#e3002b", null));
            Assert.AreEqual(OpeningColour.Steel, OpeningModuleViews.PsdBottomTrimSlot("chengdu", "#e3002b", null));
            Assert.AreEqual(OpeningColour.Black, OpeningModuleViews.PsdBottomTrimSlot("xian", "#e3002b", null));
            Assert.AreEqual(OpeningColour.Line, OpeningModuleViews.PsdBottomTrimSlot("shenzhen", "#e3002b", null));

            try {
                foreach (var city in cities) {
                    var read = StationDocumentReader.Read(SaveJson(city), new StationSource("test-" + city, ""));
                    Assert.IsNotNull(read?.Document, city);
                    var data = StationTvPlatePainter.Describe(read.Document, status, clock, "zh-CN");
                    Assert.IsTrue(tvKeys.Add(data.Key), "Duplicate TV plate key for " + city + ": " + data.Key);

                    var req = new OpeningModuleViews.OpeningRequest {
                        Type = "platform-edge", Dir = "up", Side = "right",
                        LineId = "1", LineName = "1号线", LineColour = "#e3002b",
                        StationName = "人民广场", StationNameEn = "People's Square", StationCode = "02",
                        CityStyle = city, UpTerminus = "东站",
                    };
                    var plan = OpeningModuleViews.PsdHeaderFor(req);
                    Assert.IsTrue(psdKeys.Add(plan.ContentKey), "Duplicate PSD header key for " + city);

                    if (SystemInfo.graphicsDeviceType != UnityEngine.Rendering.GraphicsDeviceType.Null) {
                        Texture2D tex = null;
                        try {
                            tex = StationTvPlatePainter.Paint(data, font);
                            Assert.IsNotNull(tex, city);
                            Assert.AreEqual(StationTvPlatePainter.Width, tex.width, city);
                            Assert.AreEqual(StationTvPlatePainter.Height, tex.height, city);
                            if (city == "nanjing") {
                                // Left sidebar crimson card margin (ReadPixels y=0 is bottom).
                                Color nj = tex.GetPixel(24, 300);
                                Assert.Greater(nj.r, nj.b + .25f, "Nanjing sidebar should be crimson red");
                            } else if (city == "shenzhen") {
                                // Left sidebar pale ice-blue fill.
                                Color sz = tex.GetPixel(30, 300);
                                Assert.Greater(sz.b, .75f, "Shenzhen sidebar should be pale ice-blue");
                            } else if (city == "shanghai") {
                                // Top bar cobalt blue (top of canvas is y ~ 515).
                                Color sh = tex.GetPixel(480, 515);
                                Assert.Greater(sh.b, sh.r + .3f, "Shanghai top bar should be cobalt blue");
                            } else if (city == "hangzhou") {
                                // Bottom ticker off-white strip (y ~ 12).
                                Color hz = tex.GetPixel(80, 12);
                                Assert.Greater(hz.r, .75f, "Hangzhou bottom ticker should be crisp off-white");
                            } else if (city == "chengdu") {
                                // Bottom-right golden-amber ticker (x=500, y=10).
                                Color cd = tex.GetPixel(500, 10);
                                Assert.Greater(cd.r, cd.b + .35f, "Chengdu bottom ticker should be golden amber");
                            } else if (city == "zhengzhou") {
                                // Top-left white brand margin (left of the gold #c99a45 emblem) vs top-right royal-blue bar.
                                Color zzLeft = tex.GetPixel(4, 515);
                                Color zzRight = tex.GetPixel(500, 515);
                                Assert.Greater(zzLeft.r, .85f, "Zhengzhou top-left brand block should be white");
                                Assert.Greater(zzRight.b, zzRight.r + .3f, "Zhengzhou top-right bar should be royal blue");
                            }
                        } finally {
                            if (tex != null) Object.DestroyImmediate(tex);
                        }
                    }
                }
            } finally {
                StationTvPlatePainter.DisposePool();
            }
        }

        [Test]
        public void DisplayFrameHardwareAndTwelveCityTvRodParityArePresentInPromotedPrefabs() {
            var expectedHardware = new (string prefab, string[] names)[] {
                ("Assets/StationDesigner/Generated/Prefabs/Tv.prefab",
                    new[] { "tv-rod-0", "tv-rod-1", "tv-rod-hardware", "tv-frame-darkSteel", "tv-frame-steel", "tv-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/TvDouble.prefab",
                    new[] { "tv-rod-0", "tv-rod-1", "tv-rod-hardware", "tv-frame-darkSteel", "tv-frame-steel", "tv-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/ClockDigital.prefab",
                    new[] { "clock-digital-frame-darkSteel", "clock-digital-frame-steel", "clock-digital-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/MonitorCeiling.prefab",
                    new[] { "monitor-ceiling-frame-darkSteel", "monitor-ceiling-frame-steel", "monitor-ceiling-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/MonitorWall.prefab",
                    new[] { "monitor-wall-frame-darkSteel", "monitor-wall-frame-steel", "monitor-wall-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/BillboardWide.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/BillboardStandard.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/BillboardLarge.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/BillboardPanorama.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/BillboardPortrait.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/BillboardSquare.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/Billboard16x9_2m.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/Billboard16x9_3m.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/Billboard16x9_4m.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/Billboard4x3_2m.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/Billboard4x3_3m.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/Billboard4x3_4m.prefab",
                    new[] { "billboard-frame-darkSteel", "billboard-frame-steel", "billboard-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/SignCeiling.prefab",
                    new[] { "sign-rod-0", "sign-rod-1", "sign-rod-hardware", "sign-rod-bolts-steel", "sign-frame-darkSteel", "sign-frame-steel", "sign-frame-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/Clock.prefab",
                    new[] { "clock-pole-hardware-steel", "clock-pole-hardware-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/Cctv.prefab",
                    new[] { "cctv-pole-hardware-darkSteel", "cctv-pole-hardware-steel", "cctv-pole-hardware-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/CctvPtz.prefab",
                    new[] { "cctv-ptz-pole-hardware-darkSteel", "cctv-ptz-pole-hardware-steel", "cctv-ptz-pole-hardware-black" }),
                ("Assets/StationDesigner/Generated/Prefabs/CctvPost.prefab",
                    new[] { "cctv-ptz-pole-hardware-darkSteel", "cctv-ptz-pole-hardware-steel", "cctv-post-hardware-darkSteel", "cctv-post-hardware-steel", "cctv-post-hardware-black" }),
            };

            foreach (var (prefabPath, names) in expectedHardware) {
                var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(prefabPath);
                Assert.IsNotNull(prefab, "Missing promoted prefab: " + prefabPath);
                var renderers = prefab.GetComponentsInChildren<MeshRenderer>(true);
                foreach (var expectedName in names) {
                    var match = renderers.FirstOrDefault(r => r != null && r.gameObject.name == expectedName);
                    Assert.IsNotNull(match, prefabPath + " missing detailed frame mesh " + expectedName);
                    var filter = match.GetComponent<MeshFilter>();
                    Assert.IsNotNull(filter?.sharedMesh, prefabPath + " " + expectedName + " has no mesh");
                    Assert.Greater(filter.sharedMesh.triangles.Length, 0, prefabPath + " " + expectedName + " has 0 triangles");
                }
            }

            // Live city switching on a bound TV instance toggles rods + rod collars between
            // brushed 304 stainless (Guangzhou, Nanjing) and matte darkSteel (all other 10 cities).
            var tvPrefab = AssetDatabase.LoadAssetAtPath<GameObject>("Assets/StationDesigner/Generated/Prefabs/Tv.prefab");
            var hostGo = new GameObject("TvCityRodParityHost");
            var instance = Object.Instantiate(tvPrefab, hostGo.transform);
            StationCommonMaterials.UpgradePrefabHierarchy(instance);
            var scope = StationDisplayArtwork.CreateScope(hostGo.transform);
            scope.Font = AssetDatabase.LoadAssetAtPath<Font>(FontPath);
            try {
                const string modJson = "[{\"id\":\"tv-city-parity\",\"type\":\"tv\",\"x\":0,\"y\":0,\"z\":0,\"rot\":0,\"cfg\":{\"poster\":\"landscape-1-jfif\"}}]";
                string DocJson(string city) => new JObject {
                    ["format"] = "metro-save",
                    ["formatVersion"] = 1,
                    ["gameVersion"] = "0.2.0",
                    ["savedAt"] = "2026-01-01T00:00:00.000Z",
                    ["name"] = "Test",
                    ["nameEn"] = "Test",
                    ["city"] = city,
                    ["seed"] = 1,
                    ["levelBase"] = 0,
                    ["storeyHeight"] = 5,
                    ["static"] = new JObject {
                        ["cells"] = new JArray {
                            new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 0, ["shape"] = "solid", ["fill"] = "solid", ["zone"] = "paid" },
                        },
                        ["modules"] = JArray.Parse(modJson),
                        ["lines"] = new JArray(),
                    },
                }.ToString(Formatting.None);

                var facts = ModuleFactsReader.Read(JArray.Parse(modJson), "guangzhou");
                var gzRead = StationDocumentReader.Read(DocJson("guangzhou"), new StationSource("test-gz", ""));
                Assert.IsTrue(StationDisplayTvArtwork.Bind(scope, null, gzRead.Document, default, false, instance, facts[0], facts, 0.0));
                var entry = StationDisplayTvArtwork.EntriesFor(scope).Single();
                Assert.AreEqual(3, entry.RodRenderers.Count, "Expected tv-rod-0, tv-rod-1, and tv-rod-hardware");

                var allCities = new[] {
                    "guangzhou", "shenzhen", "beijing", "shanghai", "chengdu", "chongqing",
                    "wuhan", "nanjing", "tianjin", "hangzhou", "xian", "zhengzhou",
                };
                foreach (var city in allCities) {
                    var doc = StationDocumentReader.Read(DocJson(city), new StationSource("test-" + city, "")).Document;
                    StationDisplayTvArtwork.RefreshPlates(scope, null, doc, default, false);
                    bool expectStainless = city == "guangzhou" || city == "nanjing";
                    foreach (var rod in entry.RodRenderers) {
                        Assert.IsNotNull(rod.sharedMaterial, city + " rod missing material");
                        bool isDark = rod.sharedMaterial.name.IndexOf("darkSteel", StringComparison.OrdinalIgnoreCase) >= 0;
                        Assert.AreEqual(!expectStainless, isDark,
                            city + " " + rod.gameObject.name + " wore unexpected material " + rod.sharedMaterial.name);
                    }
                }
            } finally {
                StationDisplayArtwork.ReleaseScope(scope);
                Object.DestroyImmediate(hostGo);
            }
        }
    }
}

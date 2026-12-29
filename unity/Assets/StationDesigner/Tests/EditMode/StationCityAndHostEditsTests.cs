using System;
using System.Collections.Generic;
using System.Linq;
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

namespace Metro.Tests {
    /// <summary>
    /// Plan 37 Track 3 parity suite: city-aware line defaults across all 8 palettes, custom
    /// colour preservation, cosmetic vs service vs structural classification, revision-checked
    /// host edits + 1-revision undo/redo + save/reopen, selective view retention, and live
    /// train livery + city mark binding.
    /// </summary>
    public sealed class StationCityAndHostEditsTests {
        readonly List<UnityEngine.Object> owned = new List<UnityEngine.Object>();

        [TearDown]
        public void TearDown() {
            StationEditSession.Reset();
            TrainMarkTextureCache.SetProviderForTests(null);
            for (int i = owned.Count - 1; i >= 0; i--) {
                if (owned[i] != null) UnityEngine.Object.DestroyImmediate(owned[i]);
            }
            owned.Clear();
        }

        [Test]
        public void CityLineDefaultsMatchAllEightPalettesAndFallback() {
            Assert.AreEqual("#f3d03e", StationLineDefaults.Default("1", "up", "third-rail", "guangzhou").Colour);
            Assert.AreEqual("#a4343a", StationLineDefaults.Default("1", "up", "third-rail", "beijing").Colour);
            Assert.AreEqual("#e4002b", StationLineDefaults.Default("1", "up", "third-rail", "shanghai").Colour);
            Assert.AreEqual("#00ab39", StationLineDefaults.Default("1", "up", "third-rail", "shenzhen").Colour);
            Assert.AreEqual("#10069f", StationLineDefaults.Default("1", "up", "third-rail", "chengdu").Colour);
            Assert.AreEqual("#e4002b", StationLineDefaults.Default("1", "up", "third-rail", "chongqing").Colour);
            Assert.AreEqual("#00a2df", StationLineDefaults.Default("1", "up", "third-rail", "nanjing").Colour);
            Assert.AreEqual("#3080b7", StationLineDefaults.Default("1", "up", "third-rail", "wuhan").Colour);
            Assert.AreEqual("guangzhou", StationCityStyles.Normalize("unknown-city"));
            Assert.IsFalse(StationCityStyles.IsValid("unknown-city"));
            Assert.IsTrue(StationCityStyles.IsValid("chongqing"));

            // Fallback colour for an unmapped line id uses the deterministic fallback palette.
            var fallback = StationLineDefaults.Default("999", "up", "third-rail", "guangzhou");
            Assert.IsTrue(fallback.Colour.StartsWith("#", StringComparison.Ordinal));
            Assert.AreEqual(7, fallback.Colour.Length);
        }

        [Test]
        public void EditClassifierSeparatesCosmeticServiceAndStructuralLineEdits() {
            var baseRead = MakeMinimalRead("guangzhou", "#ff00aa", "third-rail", 6, 150, 120);

            var cityLocal = StationHostEdits.TryPlanCity(baseRead, "beijing", "test", out var err);
            Assert.IsNotNull(cityLocal, err);
            Assert.AreEqual(StationDocumentEditKind.Cosmetic, StationEditClassifier.ClassifyLocal(baseRead, cityLocal));
            Assert.AreEqual("#ff00aa", cityLocal.Document.Lines[0].Colour, "City switch must preserve explicit custom line colour.");

            var renameLocal = StationHostEdits.TryPlanRename(baseRead, "体育西路", "Tiyu Xilu", true, "test", out err);
            Assert.IsNotNull(renameLocal, err);
            Assert.AreEqual(StationDocumentEditKind.Cosmetic, StationEditClassifier.ClassifyLocal(baseRead, renameLocal));

            Assert.IsTrue(StationHostEdits.TryPlanUpdateLine(baseRead, "1",
                new JObject { ["headwayProfile"] = new JObject { ["peak"] = 120, ["offpeak"] = 200, ["late"] = 420 } },
                "test", out var headwayLocal, out _, out err), err);
            Assert.AreEqual(StationDocumentEditKind.DayOnly, StationEditClassifier.ClassifyLocal(baseRead, headwayLocal));

            Assert.IsTrue(StationHostEdits.TryPlanUpdateLine(baseRead, "1",
                new JObject { ["colour"] = "#123456" },
                "test", out var colourLocal, out _, out err), err);
            Assert.AreEqual(StationDocumentEditKind.Cosmetic, StationEditClassifier.ClassifyLocal(baseRead, colourLocal));

            var addedLocal = StationHostEdits.TryPlanAddLine(baseRead, "up", "test", out var addedLine, out err);
            Assert.IsNotNull(addedLocal, err);
            Assert.AreEqual("2", addedLine.Id);
            Assert.AreEqual(StationCityStyles.LineColourFor("2", "guangzhou"), addedLine.Colour);
            Assert.AreEqual(StationDocumentEditKind.Cosmetic, StationEditClassifier.ClassifyLocal(baseRead, addedLocal));
        }

        [Test]
        public void HostCommandsRoundTripCityRenameLinesInfoCardAndRejectStaleRevision() {
            var go = new GameObject("HostTrack3Test");
            owned.Add(go);
            var host = go.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
            var handler = new StationEditCommandHandler();
            host.RegisterCommandHandler(handler);
            StationEditHost.Ensure().Bind(host);

            var baseRead = MakeMinimalRead("guangzhou", "#ff00aa", "third-rail", 6, 150, 120);
            var opened = host.OpenDocument(baseRead.Document.NormalizedJson, "test");
            Assert.IsTrue(opened.Accepted);
            int rev0 = host.CurrentRevision;

            // Stale expectedRevision is rejected cleanly without bumping revision.
            string staleReply = host.Router.Handle(Envelope("c-stale", "edit.city", new JObject { ["city"] = "shanghai" }, rev0 - 1));
            var staleObj = JObject.Parse(staleReply);
            Assert.AreEqual("reject", (string)staleObj["kind"]);
            Assert.AreEqual("revision-mismatch", (string)staleObj["code"]);
            Assert.AreEqual(rev0, host.CurrentRevision);

            // City switch commits in 1 revision, preserves custom line colour, and emits local delta.
            string cityReply = host.Router.Handle(Envelope("c-city", "edit.city", new JObject { ["city"] = "chengdu" }, rev0));
            var cityObj = JObject.Parse(cityReply);
            Assert.AreEqual("commit", (string)cityObj["kind"]);
            Assert.AreEqual(rev0 + 1, host.CurrentRevision);
            Assert.AreEqual("chengdu", host.Document.City);
            Assert.AreEqual("#ff00aa", host.Document.Lines[0].Colour);
            Assert.IsNotNull(cityObj["payload"]?["delta"]);

            // Bilingual rename commits in 1 revision.
            string renameReply = host.Router.Handle(Envelope("c-rename", "edit.rename",
                new JObject { ["name"] = "春熙路", ["nameEn"] = "Chunxi Rd" }, host.CurrentRevision));
            Assert.AreEqual("commit", (string)JObject.Parse(renameReply)["kind"]);
            Assert.AreEqual("春熙路", host.Document.Name);
            Assert.AreEqual("Chunxi Rd", host.Document.NameEn);

            // Add line picks Chengdu palette for line 2 and emits delta.linesJson.
            string addReply = host.Router.Handle(Envelope("c-add", "edit.line.add", new JObject { ["direction"] = "down" }, host.CurrentRevision));
            var addObj = JObject.Parse(addReply);
            Assert.AreEqual("commit", (string)addObj["kind"]);
            Assert.AreEqual(2, host.Document.Lines.Count);
            Assert.AreEqual(StationCityStyles.LineColourFor("2", "chengdu"), host.Document.Lines[1].Colour);
            Assert.IsNotNull(addObj["payload"]?["delta"]?["linesJson"]);

            // Update line 2 colour + headway.
            string updReply = host.Router.Handle(Envelope("c-upd", "edit.line.update",
                new JObject { ["lineId"] = "2", ["patch"] = new JObject { ["colour"] = "#22cc88", ["cars"] = 5 } },
                host.CurrentRevision));
            Assert.AreEqual("commit", (string)JObject.Parse(updReply)["kind"]);
            Assert.AreEqual("#22cc88", host.Document.Lines[1].Colour);
            Assert.AreEqual(4, host.Document.Lines[1].Cars, "5 cars snaps to 4 (ties round down).");

            // Lift door side (including "none"), escalator reverse, one-way road reverse all commit cleanly.
            string liftReply = host.Router.Handle(Envelope("c-lift", "edit.lift.doors",
                new JObject { ["moduleId"] = "lift-1", ["z"] = 0, ["side"] = "both" }, host.CurrentRevision));
            Assert.AreEqual("commit", (string)JObject.Parse(liftReply)["kind"], "liftReply=" + liftReply);
            string liftRaw = host.Index.GetModule("lift-1")?.RawJson ?? "<null>";
            Assert.IsTrue(liftRaw.Contains("\"both\""), "liftRaw=" + liftRaw + " rev=" + host.CurrentRevision + " reply=" + liftReply);

            string liftNoneReply = host.Router.Handle(Envelope("c-lift-none", "edit.lift.doors",
                new JObject { ["moduleId"] = "lift-1", ["z"] = -5, ["side"] = "none" }, host.CurrentRevision));
            Assert.AreEqual("commit", (string)JObject.Parse(liftNoneReply)["kind"], "liftNoneReply=" + liftNoneReply);
            string liftNoneRaw = host.Index.GetModule("lift-1")?.RawJson ?? "<null>";
            Assert.IsTrue(liftNoneRaw.Contains("\"-5\":\"none\""), "liftNoneRaw=" + liftNoneRaw);

            var liftBadObj = JObject.Parse(host.Router.Handle(Envelope("c-lift-bad", "edit.lift.doors",
                new JObject { ["moduleId"] = "lift-1", ["z"] = 0, ["side"] = "sideways" }, host.CurrentRevision)));
            Assert.AreEqual("reject", (string)liftBadObj["kind"]);
            Assert.AreEqual("bad-payload", (string)liftBadObj["code"]);

            Assert.AreEqual("commit", (string)JObject.Parse(host.Router.Handle(Envelope("c-esc", "edit.run.reverse",
                new JObject { ["moduleId"] = "esc-1" }, host.CurrentRevision)))["kind"]);
            Assert.AreEqual("down", host.Index.GetModule("esc-1").Config.Text("dir"));

            Assert.AreEqual("commit", (string)JObject.Parse(host.Router.Handle(Envelope("c-road", "edit.road.reverse",
                new JObject { ["moduleId"] = "road-1" }, host.CurrentRevision)))["kind"]);
            Assert.AreEqual(2, host.Index.GetModule("road-1").Rotation);

            // Save & reopen preserves every edit.
            string saved = host.SaveDocument();
            var reloaded = StationDocumentReader.Read(saved, new StationSource("reopen", ""));
            Assert.AreEqual("chengdu", reloaded.Document.City);
            Assert.AreEqual("春熙路", reloaded.Document.Name);
            Assert.AreEqual("Chunxi Rd", reloaded.Document.NameEn);
            Assert.AreEqual(2, reloaded.Document.Lines.Count);
            Assert.AreEqual("#22cc88", reloaded.Document.Lines[1].Colour);

            // Undo steps back one revision each, and redo restores.
            int revBeforeUndo = host.CurrentRevision;
            Assert.AreEqual("commit", (string)JObject.Parse(host.Router.Handle(Envelope("c-undo1", "edit.undo", new JObject(), null)))["kind"]);
            Assert.AreEqual(revBeforeUndo + 1, host.CurrentRevision);
            Assert.AreEqual(0, host.Index.GetModule("road-1").Rotation);

            Assert.AreEqual("commit", (string)JObject.Parse(host.Router.Handle(Envelope("c-redo1", "edit.redo", new JObject(), null)))["kind"]);
            Assert.AreEqual(2, host.Index.GetModule("road-1").Rotation);

            var skyReply = JObject.Parse(host.Router.Handle(Envelope("c-sky", "edit.skyStyle",
                new JObject { ["skyStyle"] = "apartments" }, host.CurrentRevision)));
            Assert.AreEqual("apartments", (string)skyReply["payload"]?["delta"]?["skyStyle"]);
            Assert.AreEqual("apartments", host.Document.SkyStyle);
            Assert.AreEqual("apartments", StationDocumentReader.Read(host.SaveDocument(), new StationSource("reopen", "")).Document.SkyStyle);
            var skyUndo = JObject.Parse(host.Router.Handle(Envelope("c-sky-undo", "edit.undo", new JObject(), null)));
            Assert.AreEqual(JTokenType.Null, skyUndo["payload"]?["delta"]?["skyStyle"]?.Type);
            Assert.AreEqual(StationSkyStyles.Clouds, host.Document.SkyStyle);
            var skyRedo = JObject.Parse(host.Router.Handle(Envelope("c-sky-redo", "edit.redo", new JObject(), null)));
            Assert.AreEqual("apartments", (string)skyRedo["payload"]?["delta"]?["skyStyle"]);
        }

        [Test]
        public void EditLineHeadwayUpdatesRunningUnityTrainScheduleAndUndo() {
            var go = new GameObject("HostHeadwayScheduleTest");
            owned.Add(go);
            var host = go.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
            var handler = new StationEditCommandHandler();
            host.RegisterCommandHandler(handler);
            StationEditHost.Ensure().Bind(host);

            var baseRead = MakeMinimalRead("guangzhou", "#ff00aa", "third-rail", 6, 150, 120);
            var opened = host.OpenDocument(baseRead.Document.NormalizedJson, "test");
            Assert.IsTrue(opened.Accepted);

            var sim = host.Simulation as StationSimulationHost;
            Assert.IsNotNull(sim?.Session);
            sim.Session.SetPlaying(true);
            sim.Tick(1.0);
            double simTimeBefore = sim.Session.Clock.SimTime;
            var period = sim.Session.Clock.Period;
            double oldHeadway = sim.Session.CommittedDocument.Lines[0].HeadwayFor(period);
            double beforeNextDispatch = sim.Session.Snapshot().Trains[0].NextDispatchSimTime;
            Assert.AreEqual(simTimeBefore + oldHeadway, beforeNextDispatch, 1e-12);

            // Edit all three headway legs to 90 s (1m30s) through the live Bridge command.
            string updReply = host.Router.Handle(Envelope("c-headway", "edit.line.update",
                new JObject {
                    ["lineId"] = "1",
                    ["patch"] = new JObject {
                        ["headwayProfile"] = new JObject { ["peak"] = 90, ["offpeak"] = 90, ["late"] = 90 },
                    },
                },
                host.CurrentRevision));
            Assert.AreEqual("commit", (string)JObject.Parse(updReply)["kind"], "updReply=" + updReply);

            var lineAfter = sim.Session.CommittedDocument.Lines[0];
            Assert.AreEqual(90.0, lineAfter.HeadwayPeak, 1e-12);
            Assert.AreEqual(90.0, lineAfter.HeadwayOffpeak, 1e-12);
            Assert.AreEqual(90.0, lineAfter.HeadwayLate, 1e-12);

            double expectedNext = Math.Max(simTimeBefore, beforeNextDispatch + (90.0 - oldHeadway));
            double actualNext = sim.Session.Snapshot().Trains[0].NextDispatchSimTime;
            Assert.AreEqual(expectedNext, actualNext, 1e-12,
                "edit.line.update headway change must immediately shift pending dispatch");

            // Advance to the next dispatch and confirm the following consist is also scheduled 90 s later.
            double waitSeconds = Math.Max(1.0, expectedNext - sim.Session.Clock.SimTime);
            for (int s = 0; s < (int)Math.Ceiling(waitSeconds); s++) sim.Tick(1.0);
            var afterDispatch = sim.Session.Snapshot().Trains[0];
            Assert.AreEqual(sim.Session.Clock.SimTime + 90.0, afterDispatch.NextDispatchSimTime, 1e-12,
                "trains must dispatch at the edited 90 s headway");

            // Undo must restore the original headway in the running simulation and shift pending dispatch back.
            double nextBeforeUndo = afterDispatch.NextDispatchSimTime;
            string undoReply = host.Router.Handle(Envelope("c-headway-undo", "edit.undo", new JObject(), null));
            Assert.AreEqual("commit", (string)JObject.Parse(undoReply)["kind"], "undoReply=" + undoReply);
            Assert.AreEqual(150.0, sim.Session.CommittedDocument.Lines[0].HeadwayPeak, 1e-12);
            Assert.AreEqual(240.0, sim.Session.CommittedDocument.Lines[0].HeadwayOffpeak, 1e-12);
            Assert.AreEqual(480.0, sim.Session.CommittedDocument.Lines[0].HeadwayLate, 1e-12);
            double restoredHeadway = sim.Session.CommittedDocument.Lines[0].HeadwayFor(sim.Session.Clock.Period);
            Assert.AreEqual(Math.Max(sim.Session.Clock.SimTime, nextBeforeUndo + (restoredHeadway - 90.0)),
                sim.Session.Snapshot().Trains[0].NextDispatchSimTime, 1e-12,
                "undoing headway edit must shift pending dispatch back");
        }

        [Test]
        public void LevelBaseEditRebuildsStoreyBandsVisibilityActiveLevelUndoAndSave() {
            var baseRead = MakeRaisedStationRead(levelBase: 0);

            // Planner validation, normalization, no-op check, and structural classification.
            Assert.IsNull(StationHostEdits.TryPlanLevelBase(baseRead, double.NaN, "test", out var err));
            Assert.AreEqual("bad-level-base", err);
            Assert.IsNull(StationHostEdits.TryPlanLevelBase(baseRead, 0, "test", out err));
            Assert.AreEqual("no-change", err);
            var planned = StationHostEdits.TryPlanLevelBase(baseRead, 1, "test", out err);
            Assert.IsNotNull(planned, err);
            Assert.AreEqual(1, planned.Document.LevelBase);
            Assert.AreEqual(StationDocumentEditKind.Structural, StationEditClassifier.ClassifyLocal(baseRead, planned),
                "Changing levelBase shifts storey bands and must not classify as Cosmetic.");

            var camGo = new GameObject("LevelBaseTestCamera");
            owned.Add(camGo);
            var cam = camGo.AddComponent<Camera>();
            cam.enabled = false;

            var go = new GameObject("HostLevelBaseTest");
            owned.Add(go);
            var host = go.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            host.stationCamera = cam;
            host.stationShader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
            var gridRenderer = new StationGridRenderer();
            host.RegisterRenderer(new StationCellRenderer());
            host.RegisterRenderer(gridRenderer);
            var rig = StationViewFeature.Attach(host);
            host.RegisterCommandHandler(new StationEditCommandHandler());
            StationEditHost.Ensure().Bind(host);

            var opened = host.OpenDocument(baseRead.Document.NormalizedJson, "xilang-shape");
            Assert.IsTrue(opened.Accepted, opened.ToString());
            int rev0 = host.CurrentRevision;
            Assert.AreEqual(0, host.Document.LevelBase);
            Assert.AreEqual(0, host.ActiveLevel);

            // Stale expectedRevision and malformed payload reject without bumping revision.
            var staleObj = JObject.Parse(host.Router.Handle(Envelope("lb-stale", "edit.levelBase", new JObject { ["levelBase"] = 1 }, rev0 - 1)));
            Assert.AreEqual("reject", (string)staleObj["kind"]);
            Assert.AreEqual("revision-mismatch", (string)staleObj["code"]);
            Assert.AreEqual(rev0, host.CurrentRevision);

            var badObj = JObject.Parse(host.Router.Handle(Envelope("lb-bad", "edit.levelBase", new JObject { ["levelBase"] = "1" }, rev0)));
            Assert.AreEqual("reject", (string)badObj["kind"]);
            Assert.AreEqual("bad-payload", (string)badObj["code"]);
            Assert.AreEqual(rev0, host.CurrentRevision);

            // No-op levelBase acks cleanly without bumping revision.
            var noopObj = JObject.Parse(host.Router.Handle(Envelope("lb-noop", "edit.levelBase", new JObject { ["levelBase"] = 0 }, rev0)));
            Assert.AreEqual("ack", (string)noopObj["kind"]);
            Assert.AreEqual(rev0, host.CurrentRevision);

            // Switch basis from 0m to 1m: rebuilds cell bands to -4 (z=0 ground), 1 (z=1..5), and 6 (z=6 roof),
            // shifts ActiveLevel to 1m, keeps band 1 opaque, ghosts band 6 above grade, ghosts band -4 ground, and moves grid.
            var commitObj = JObject.Parse(host.Router.Handle(Envelope("lb-1", "edit.levelBase", new JObject { ["levelBase"] = 1 }, rev0)));
            Assert.AreEqual("commit", (string)commitObj["kind"], commitObj.ToString());
            Assert.AreEqual(rev0 + 1, host.CurrentRevision);
            Assert.AreEqual(1, host.Document.LevelBase);
            Assert.AreEqual(1, (int)commitObj["payload"]?["delta"]?["levelBase"]);
            Assert.AreEqual(1, (int)commitObj["payload"]?["level"]);
            Assert.AreEqual(1, host.ActiveLevel);
            Assert.AreEqual(1, rig.Commands.Camera.ActiveLevel);
            Assert.AreEqual(1, rig.Visibility.State.LevelBase);
            Assert.AreEqual(1, rig.Visibility.State.ActiveLevel);
            Assert.IsTrue(rig.Visibility.ActiveBuilt, "Band 1 (z=1..5) must be recognized as occupied after shifting levelBase to 1.");

            int band1Base = 0, band6Ghost = 0, bandGroundGhost = 0;
            foreach (var target in rig.Visibility.Targets) {
                if (target?.LevelZs == null || target.LevelZs.Count != 1) continue;
                int band = target.LevelZs[0];
                if (band == 1 && target.Role != StationPartRole.Ground) {
                    Assert.AreEqual(StationDrawMode.Base, target.LastMode, "Active band 1 geometry must render opaque, not ghosted.");
                    band1Base++;
                } else if (band == 6 && target.Role != StationPartRole.Ground) {
                    Assert.AreEqual(StationDrawMode.Ghost, target.LastMode, "Band 6 above-grade geometry must ghost transparently above band 1.");
                    band6Ghost++;
                } else if (band == -4 && target.Role == StationPartRole.Ground) {
                    Assert.AreEqual(StationDrawMode.Ghost, target.LastMode, "Band -4 ground below active band 1 must ghost.");
                    bandGroundGhost++;
                }
            }
            Assert.Greater(band1Base, 0, "Expected opaque cell targets in band 1.");
            Assert.Greater(band6Ghost, 0, "Expected ghosted cell targets in band 6.");
            Assert.Greater(bandGroundGhost, 0, "Expected ghosted street targets in band -4.");
            Assert.IsNotNull(gridRenderer.Root);
            Assert.AreEqual(1f + StationGridRenderer.LevelLift, gridRenderer.Root.transform.position.y, 1e-3f,
                "Editing grid must move immediately to the shifted active level.");

            // Save & reopen preserves non-zero levelBase.
            string saved = host.SaveDocument();
            var reloaded = StationDocumentReader.Read(saved, new StationSource("reopen-lb", ""));
            Assert.AreEqual(1, reloaded.Document.LevelBase);

            // Undo restores levelBase=0 via local delta and shifts ActiveLevel & grid back to 0m.
            var undoObj = JObject.Parse(host.Router.Handle(Envelope("lb-undo", "edit.undo", new JObject(), null)));
            Assert.AreEqual("commit", (string)undoObj["kind"], undoObj.ToString());
            Assert.AreEqual(0, host.Document.LevelBase);
            Assert.AreEqual(0, (int)undoObj["payload"]?["delta"]?["levelBase"]);
            Assert.AreEqual(0, host.ActiveLevel);
            Assert.AreEqual(0, rig.Commands.Camera.ActiveLevel);
            Assert.AreEqual(0f + StationGridRenderer.LevelLift, gridRenderer.Root.transform.position.y, 1e-3f);

            // Redo restores levelBase=1 via local delta, band 1 opaque, band 6 hidden.
            var redoObj = JObject.Parse(host.Router.Handle(Envelope("lb-redo", "edit.redo", new JObject(), null)));
            Assert.AreEqual("commit", (string)redoObj["kind"], redoObj.ToString());
            Assert.AreEqual(1, host.Document.LevelBase);
            Assert.AreEqual(1, (int)redoObj["payload"]?["delta"]?["levelBase"]);
            Assert.AreEqual(1, host.ActiveLevel);
            Assert.IsTrue(rig.Visibility.ActiveBuilt);
            StationCellRenderer.ClearStates();
        }

        sealed class FakeMarkProvider : ITrainMarkProvider {
            readonly string targetKey;
            readonly Texture2D texture;
            public FakeMarkProvider(string targetKey, Texture2D texture) { this.targetKey = targetKey; this.texture = texture; }
            public bool TryProvide(TrainMarkRequestItem item, out Texture2D tex) {
                if (string.Equals(item.Key, targetKey, StringComparison.Ordinal)) {
                    tex = texture;
                    return true;
                }
                tex = null;
                return false;
            }
        }

        [Test]
        public void TrainLiveryBinderAppliesLiveLineColourAndCityMarks() {
            var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            Assert.IsNotNull(shader, "Expected a standard shader for material binding.");

            var root = new GameObject("TrainMock");
            owned.Add(root);
            var mr = root.AddComponent<MeshRenderer>();
            var mf = root.AddComponent<MeshFilter>();
            mf.sharedMesh = Resources.GetBuiltinResource<Mesh>("Cube.fbx");

            var liveryTemplate = new Material(shader) { name = "lineLivery" };
            var markTemplate = new Material(shader) { name = "trainMark" };
            var cqTemplate = new Material(shader) { name = "chongqingTrainMark" };
            var njTemplate = new Material(shader) { name = "nanjingTrainMark" };
            owned.Add(liveryTemplate);
            owned.Add(markTemplate);
            owned.Add(cqTemplate);
            owned.Add(njTemplate);
            mr.sharedMaterials = new[] { liveryTemplate, markTemplate, cqTemplate, njTemplate };

            var pool = new Dictionary<string, Material>(StringComparer.Ordinal);
            var created = new List<Material>();
            try {
                var binding = TrainLiveryBinder.Capture(root);
                Assert.AreEqual(1, binding.Livery.Count);
                Assert.AreEqual(1, binding.CityMark.Count);
                Assert.AreEqual(1, binding.ChongqingMark.Count);
                Assert.AreEqual(1, binding.NanjingMark.Count);

                var fakeTex = new Texture2D(4, 4, TextureFormat.RGBA32, false);
                owned.Add(fakeTex);
                TrainMarkTextureCache.SetProviderForTests(
                    new FakeMarkProvider(TrainMarkTextureCache.ChongqingMarkKey("2", "#00aa55"), fakeTex));

                TrainLiveryBinder.Apply(binding, "2", "#00aa55", "chongqing", pool, created, recaptureVisibility: false);

                var mats = mr.sharedMaterials;
                Assert.AreNotSame(liveryTemplate, mats[0]);
                ColorUtility.TryParseHtmlString("#00aa55", out var expectedColor);
                Color actualColor = mats[0].HasProperty("_BaseColor") ? mats[0].GetColor("_BaseColor") : mats[0].color;
                Assert.AreEqual(expectedColor.r, actualColor.r, 0.02f);
                Assert.AreEqual(expectedColor.g, actualColor.g, 0.02f);
                Assert.AreEqual(expectedColor.b, actualColor.b, 0.02f);

                // Chongqing clears the generic trainMark and binds the Chongqing cab badge texture.
                Texture cqApplied = mats[2].HasProperty("_BaseMap") ? mats[2].GetTexture("_BaseMap") : mats[2].mainTexture;
                Assert.AreSame(fakeTex, cqApplied);
            } finally {
                for (int i = 0; i < created.Count; i++) {
                    if (created[i] != null) UnityEngine.Object.DestroyImmediate(created[i]);
                }
            }
        }

        [Test]
        public void TrainLiveryBinderCapturesAndAppliesCityAdaptiveCabinScreens() {
            var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            Assert.IsNotNull(shader, "Expected a standard shader for cabin screen binding.");

            var root = new GameObject("TrainScreenMock");
            owned.Add(root);
            var mr = root.AddComponent<MeshRenderer>();
            var mf = root.AddComponent<MeshFilter>();
            mf.sharedMesh = Resources.GetBuiltinResource<Mesh>("Cube.fbx");

            var routeTpl = new Material(shader) { name = "cabinRouteArtwork" };
            var tvTpl = new Material(shader) { name = "cabinTvArtwork" };
            var gwTpl = new Material(shader) { name = "cabinGangwayArtwork" };
            var mapTpl = new Material(shader) { name = "cabinNetworkMap" };
            owned.Add(routeTpl);
            owned.Add(tvTpl);
            owned.Add(gwTpl);
            owned.Add(mapTpl);
            mr.sharedMaterials = new[] { routeTpl, tvTpl, gwTpl, mapTpl };

            var pool = new Dictionary<string, Material>(StringComparer.Ordinal);
            var created = new List<Material>();
            try {
                var binding = TrainLiveryBinder.Capture(root);
                Assert.AreEqual(1, binding.RouteScreen.Count);
                Assert.AreEqual(1, binding.TvScreen.Count);
                Assert.AreEqual(1, binding.GangwayScreen.Count);
                Assert.AreEqual(1, binding.NetworkMap.Count);

                Assert.IsTrue(TrainMarkTextureCache.IsUprightScreenKey(TrainMarkTextureCache.CabinRouteKey("guangzhou", "3", "#e89e47")));
                Assert.IsTrue(TrainMarkTextureCache.IsUprightScreenKey(TrainMarkTextureCache.CabinTvKey("guangzhou", "3", "#e89e47")));
                Assert.IsTrue(TrainMarkTextureCache.IsUprightScreenKey(TrainMarkTextureCache.CabinGangwayKey("guangzhou", "3", "#e89e47")));
                Assert.IsTrue(TrainMarkTextureCache.IsUprightScreenKey(TrainMarkTextureCache.CabinNetworkMapKey("guangzhou")));
                Assert.IsFalse(TrainMarkTextureCache.IsUprightScreenKey(TrainMarkTextureCache.CityMarkKey("guangzhou")));

                var routeTex = new Texture2D(4, 4, TextureFormat.RGBA32, false);
                owned.Add(routeTex);
                TrainMarkTextureCache.SetProviderForTests(
                    new FakeMarkProvider(TrainMarkTextureCache.CabinRouteKey("guangzhou", "3", "#e89e47"), routeTex));

                TrainLiveryBinder.Apply(binding, "3", "#e89e47", "guangzhou", pool, created, recaptureVisibility: false);

                var mats = mr.sharedMaterials;
                Assert.AreNotSame(routeTpl, mats[0]);
                Texture appliedBase = mats[0].HasProperty("_BaseMap") ? mats[0].GetTexture("_BaseMap") : mats[0].mainTexture;
                Assert.AreSame(routeTex, appliedBase);
                if (mats[0].HasProperty("_EmissionMap")) {
                    Assert.AreSame(routeTex, mats[0].GetTexture("_EmissionMap"));
                }
                // Pending TV and gangway screens retain their baked GLB template instead of blanking out.
                Assert.AreSame(tvTpl, mats[1]);
                Assert.AreSame(gwTpl, mats[2]);

                // Verify live directional station/endpoint/next-station extraction + fallback when empty.
                var line5 = new StationLineRecord(
                    "5", "5号线", "Line 5", "#c70541", "L", 6, "third-rail", "full", "up",
                    "文冲", "滘口",
                    "{\"upTerminusEn\":\"Wenchong\",\"downTerminusEn\":\"Jiaokou\",\"upNextStation\":\"杨箕\",\"upNextStationEn\":\"Yangji\",\"downNextStation\":\"区庄\",\"downNextStationEn\":\"Ouzhuang\"}");
                var doc = new StationDocument(
                    "动物园", "Zoo", "guangzhou", 1, 0, 5, default,
                    Array.Empty<StationCellRecord>(), Array.Empty<StationModuleRecord>(), new[] { line5 },
                    0, 0, default(StationSource), "", "{}");
                var upInfo = TrainScreenRouteInfo.FromDocument(doc, line5, +1);
                Assert.AreEqual("滘口", upInfo.FromZh);
                Assert.AreEqual("文冲", upInfo.ToZh);
                Assert.AreEqual("区庄", upInfo.PrevStationZh);
                Assert.AreEqual("动物园", upInfo.StationZh);
                Assert.AreEqual("杨箕", upInfo.NextStationZh);
                var downInfo = TrainScreenRouteInfo.FromDocument(doc, line5, -1);
                Assert.AreEqual("文冲", downInfo.FromZh);
                Assert.AreEqual("滘口", downInfo.ToZh);
                Assert.AreEqual("杨箕", downInfo.PrevStationZh);
                Assert.AreEqual("动物园", downInfo.StationZh);
                Assert.AreEqual("区庄", downInfo.NextStationZh);
                Assert.AreNotEqual(
                    TrainMarkTextureCache.CabinRouteKey("guangzhou", "5", "#c70541", upInfo),
                    TrainMarkTextureCache.CabinRouteKey("guangzhou", "5", "#c70541", downInfo));
                var emptyInfo = TrainScreenRouteInfo.FromDocument(null, null, +1);
                Assert.AreEqual("", emptyInfo.Signature());
            } finally {
                for (int i = 0; i < created.Count; i++) {
                    if (created[i] != null) UnityEngine.Object.DestroyImmediate(created[i]);
                }
            }
        }

        [Test]
        public void CityCabFrontSwitchesOpticsAndGlazingOnBothEnds() {
            var catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            var compact = typeof(TrainConsistViews).GetMethod("CompactConsistInstance",
                System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic);
            var cache = Activator.CreateInstance(compact.GetParameters()[2].ParameterType);
            var meshes = new List<Mesh>();
            var materials = new List<Material>();
            var pool = new Dictionary<string, Material>();
            var layoutMethod = typeof(TrainLiveryBinder).Assembly.GetType("Metro.App.Views.TrainCityFront")
                .GetMethod("Layout", System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic);
            try {
                foreach (var key in new[] { "A.4.overhead", "B.4.overhead", "C.4.overhead", "L.4.third-rail" }) {
                    Assert.IsTrue(catalogue.TryGet(key, out var entry));
                    var train = UnityEngine.Object.Instantiate(entry.prefab);
                    owned.Add(train);
                    var stock = key.Substring(0, 1);
                    StationCommonMaterials.UpgradePrefabHierarchy(train, entry.prefab.name);
                    var original = TrainLampRig.Measure(train, null);
                    compact.Invoke(null, new object[] { train, key, cache, meshes, null });
                    var binding = TrainLiveryBinder.Capture(train, stock);
                    var originalMeshes = train.GetComponentsInChildren<MeshFilter>(true)
                        .Where(f => f.sharedMesh != null).ToDictionary(f => f, f => f.sharedMesh);
                    var profiles = JObject.Parse(Resources.Load<TextAsset>("TrainCityLiveries").text);
                    foreach (var city in profiles.Properties().Select(p => p.Name).Where(c => c != "guangzhou")
                        .Concat(new[] { "guangzhou" })) {
                        TrainLiveryBinder.Apply(binding, "1", "#208cd5", city, pool, materials, false);
                        var shaped = originalMeshes.Where(pair => pair.Key.sharedMesh != pair.Value).ToArray();
                        if (stock == "L" || profiles[city][stock]?["section"] != null) {
                            Assert.IsTrue(shaped.Any(pair => pair.Key.name.StartsWith("StaticBody ")), city);
                            Assert.IsTrue(shaped.Any(pair => pair.Key.GetComponentsInParent<Transform>(true)
                                .Any(t => t.name.Contains("Door"))), city + " moving leaves");
                        } else Assert.IsEmpty(shaped, key + city);
                        var layout = (TrainLampLayout)layoutMethod.Invoke(null, new object[] { binding, train.transform, original });
                        var active = train.GetComponentsInChildren<MeshFilter>(true)
                            .Where(m => m.name == "City cab glass" && m.transform.parent.gameObject.activeSelf).ToArray();
                        var expected = city != "guangzhou" && profiles[city][stock] != null;
                        Assert.AreEqual(expected ? 2 : 0, active.Length, key + city);
                        foreach (var pane in active) {
                            var nose = pane.transform.parent;
                            var housing = nose.Find("City cab housing");
                            Assert.IsTrue(housing != null && housing.gameObject.activeSelf, key + city);
                            var seam = nose.Find("City cab seam");
                            var hasDoor = profiles[city][stock]["divider"] != null ||
                                (stock == "A" && new[] { "shenzhen", "shanghai", "wuhan", "beijing", "nanjing" }.Contains(city)) ||
                                stock == "C";
                            Assert.AreEqual(hasDoor, seam != null && seam.gameObject.activeSelf, key + city);
                            var accent = nose.Find("City cab accent");
                            var paint = (string)profiles[city][stock]["frontAccent"];
                            Assert.AreEqual(paint != null, accent != null && accent.gameObject.activeSelf, key + city);
                        }
                        if (!expected) {
                            Assert.AreSame(original, layout);
                            continue;
                        }
                        Assert.IsTrue(layout.HeadLowerLeft.Present && layout.HeadLowerRight.Present, key + city);
                        Assert.IsTrue(layout.TailLowerLeft.Present && layout.TailLowerRight.Present, key + city);
                        Assert.AreEqual(original.HeadDirX, layout.HeadDirX);
                        Assert.AreEqual(original.TailDirX, layout.TailDirX);
                        Assert.AreEqual(original.HeadLowerLeft.Center.x, layout.HeadLowerLeft.Center.x, .4f, key + city);
                        Assert.AreNotEqual(original.HeadLowerLeft.Center, layout.HeadLowerLeft.Center);
                        Assert.IsFalse(train.GetComponentsInChildren<MeshRenderer>(true)
                            .Any(m => m.name == "StaticBody city_front" && m.gameObject.activeSelf));
                    }
                }
            } finally {
                foreach (var mat in materials) TrainLiveryBinder.ReleaseMaterial(mat);
                foreach (var mesh in meshes) UnityEngine.Object.DestroyImmediate(mesh);
            }
        }

        [Test]
        public void TrainLiveryBinderRecoloursGltfastLiveryAccentAndMarksAcrossAllFiveStocks() {
            var catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "Expected promoted TrainCatalogue asset.");

            var cases = new[] {
                (key: "A.4.overhead", lineId: "1", hex: "#f3d03e", expectAccent: false),
                (key: "B.4.overhead", lineId: "2", hex: "#eca154", expectAccent: true),
                (key: "C.4.overhead", lineId: "3", hex: "#eca154", expectAccent: false),
                (key: "D.4.third-rail", lineId: "4", hex: "#00843d", expectAccent: false),
                (key: "L.4.third-rail", lineId: "5", hex: "#230b55", expectAccent: false),
            };

            var compact = typeof(TrainConsistViews).GetMethod("CompactConsistInstance",
                System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic);
            Assert.IsNotNull(compact, "Expected TrainConsistViews.CompactConsistInstance");
            var compactCache = Activator.CreateInstance(compact.GetParameters()[2].ParameterType);
            var ownedMeshes = new List<Mesh>();
            var pool = new Dictionary<string, Material>(StringComparer.Ordinal);
            var createdMats = new List<Material>();
            try {
                var cityTextures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
                foreach (string city in new[] { "tianjin", "hangzhou", "xian", "zhengzhou" }) {
                    var texture = Resources.Load<Texture2D>("CityTrainMarks/" + city);
                    Assert.IsNotNull(texture, city);
                    Assert.AreEqual(384, texture.width, city);
                    Assert.AreEqual(150, texture.height, city);
                    cityTextures.Add(city, texture);
                }
                foreach (var c in cases) {
                    Assert.IsTrue(catalogue.TryGet(c.key, out var entry) && entry != null && entry.prefab != null, c.key);
                    var instance = UnityEngine.Object.Instantiate(entry.prefab);
                    owned.Add(instance);
                    compact.Invoke(null, new object[] { instance, c.key, compactCache, ownedMeshes, null });

                    var binding = TrainLiveryBinder.Capture(instance, c.key.Substring(0, 1));
                    Assert.Greater(binding.Body.Count, 0, c.key + " compacted body paint");
                    Assert.Greater(binding.Doors.Count, 0, c.key + " moving doors");
                    var body = binding.Body[0];
                    var mesh = body.Renderer.GetComponent<MeshFilter>().sharedMesh;
                    var uv = mesh.uv;
                    Assert.AreEqual(mesh.vertexCount, uv.Length);
                    Assert.IsTrue(uv.Any(p => (p.y < .25f || p.y > .75f) && p.x > .35f && p.x < .72f),
                        c.key + " exterior mapping must reach the window band");
                    var paintCity = binding.Stock == "C" ? "shanghai" : "beijing";
                    TrainLiveryBinder.Apply(binding, c.lineId, c.hex, paintCity, pool, createdMats, false);
                    foreach (var role in new[] { "frame", "lamp", "seat", "floor" })
                        Assert.IsTrue(binding.Details.ContainsKey(role), c.key + " missing " + role);
                    var seat = binding.Details["seat"][0];
                    var finish = seat.Renderer.sharedMaterials[seat.MaterialIndex];
                    if (binding.Stock == "D") Assert.AreSame(seat.Template, finish, "no Beijing D bench reference");
                    else Assert.AreNotSame(seat.Template, finish);
                    if (binding.Stock == "B") {
                        var panes = instance.GetComponentsInChildren<MeshFilter>(true)
                            .Where(m => m.name == "City cab glass" && m.transform.parent.gameObject.activeSelf).ToArray();
                        Assert.AreEqual(2, panes.Length);
                        Assert.IsTrue(panes.All(m => m.sharedMesh.vertices.All(v => Mathf.Abs(v.z - .24f) > .04f)));
                        Assert.AreEqual("2561C7", ColorUtility.ToHtmlStringRGB(finish.GetColor("_BaseColor")));
                    }
                    var painted = body.Renderer.sharedMaterials[body.MaterialIndex];
                    var stripes = painted.GetTexture("baseColorTexture");
                    if (binding.Stock == "D") {
                        Assert.IsNull(stripes, "Type D uses sculpted livery stripes rather than projected side bands");
                    } else {
                        Assert.IsNotNull(stripes);
                        Assert.AreEqual(512, stripes.width);
                        Assert.AreEqual(16, stripes.height);
                    }
                    if (binding.Stock == "L") {
                        var sectionedMesh = body.Renderer.GetComponent<MeshFilter>().sharedMesh;
                        Assert.AreNotSame(mesh, sectionedMesh, c.key + " Type L applies tapered section");
                        Assert.IsTrue(sectionedMesh.name.EndsWith(" city section", StringComparison.Ordinal), c.key);
                    } else {
                        Assert.AreSame(mesh, body.Renderer.GetComponent<MeshFilter>().sharedMesh);
                    }
                    TrainLiveryBinder.Apply(binding, c.lineId, c.hex, binding.Stock == "B" ? "shanghai" : "chongqing",
                        pool, createdMats, false);
                    foreach (var slot in binding.Mask)
                        Assert.AreSame(slot.Template, slot.Renderer.sharedMaterials[slot.MaterialIndex], c.key + " restore stock mask");
                    if (binding.Stock == "D" || binding.Stock == "L") {
                        foreach (var slot in binding.Body.Concat(binding.Doors))
                            Assert.AreSame(slot.Template, slot.Renderer.sharedMaterials[slot.MaterialIndex], c.key + " no exterior photo");
                    } else {
                        foreach (var slot in binding.Body.Concat(binding.Doors))
                            Assert.IsNotNull(slot.Renderer.sharedMaterials[slot.MaterialIndex].GetTexture("baseColorTexture"),
                                c.key + " continuous stock line strip covers body and doors");
                    }
                    foreach (var slot in binding.Details.Values.SelectMany(parts => parts))
                        Assert.AreSame(slot.Template, slot.Renderer.sharedMaterials[slot.MaterialIndex], c.key + " restore stock fittings");
                    Assert.IsFalse(instance.GetComponentsInChildren<Transform>(true)
                        .Any(p => p.name == "City cab" && p.gameObject.activeSelf));
                    TrainLiveryBinder.Apply(binding, c.lineId, c.hex, paintCity, pool, createdMats, false);
                    Assert.AreSame(painted, body.Renderer.sharedMaterials[body.MaterialIndex], "reuse pooled city paint");
                    Assert.Greater(binding.Livery.Count, 0, c.key + " must expose lineLivery slots after compaction");
                    if (c.expectAccent) {
                        Assert.Greater(binding.CabAccent.Count, 0, c.key + " must expose bCabAccent slots after compaction");
                    }

                    var originalLiveryColors = binding.Livery
                        .Select(s => s.Template.HasProperty("baseColorFactor") ? s.Template.GetColor("baseColorFactor") : s.Template.color)
                        .ToArray();

                    var fakeCqTex = new Texture2D(4, 4, TextureFormat.RGBA32, false);
                    owned.Add(fakeCqTex);
                    TrainMarkTextureCache.SetProviderForTests(
                        new FakeMarkProvider(TrainMarkTextureCache.ChongqingMarkKey(c.lineId, c.hex), fakeCqTex));

                    TrainLiveryBinder.Apply(binding, c.lineId, c.hex, "chongqing", pool, createdMats, recaptureVisibility: false);

                    Assert.IsTrue(ColorUtility.TryParseHtmlString(c.hex, out var expected));
                    for (int i = 0; i < binding.Livery.Count; i++) {
                        var slot = binding.Livery[i];
                        var mat = slot.Renderer.sharedMaterials[slot.MaterialIndex];
                        Assert.AreNotSame(slot.Template, mat, c.key + " must clone lineLivery instead of mutating imported template");
                        Assert.IsTrue(mat.HasProperty("baseColorFactor"), c.key + " imported glTFast livery should carry baseColorFactor");
                        var actual = mat.GetColor("baseColorFactor");
                        Assert.AreEqual(expected.r, actual.r, 0.01f, c.key + " livery red");
                        Assert.AreEqual(expected.g, actual.g, 0.01f, c.key + " livery green");
                        Assert.AreEqual(expected.b, actual.b, 0.01f, c.key + " livery blue");
                        var templateNow = slot.Template.HasProperty("baseColorFactor")
                            ? slot.Template.GetColor("baseColorFactor") : slot.Template.color;
                        Assert.AreEqual(originalLiveryColors[i], templateNow, c.key + " imported template must remain immutable");
                    }

                    if (c.expectAccent) {
                        var expectedAccent = TrainLiveryBinder.DeriveCabAccent(expected);
                        for (int i = 0; i < binding.CabAccent.Count; i++) {
                            var slot = binding.CabAccent[i];
                            var mat = slot.Renderer.sharedMaterials[slot.MaterialIndex];
                            Assert.AreNotSame(slot.Template, mat, c.key + " must clone bCabAccent");
                            var actual = mat.GetColor("baseColorFactor");
                            Assert.AreEqual(expectedAccent.r, actual.r, 0.01f, c.key + " accent red");
                            Assert.AreEqual(expectedAccent.g, actual.g, 0.01f, c.key + " accent green");
                            Assert.AreEqual(expectedAccent.b, actual.b, 0.01f, c.key + " accent blue");
                        }
                    }

                    Assert.Greater(binding.ChongqingMark.Count, 0, c.key + " must expose chongqingTrainMark slots");
                    for (int i = 0; i < binding.ChongqingMark.Count; i++) {
                        var slot = binding.ChongqingMark[i];
                        var mat = slot.Renderer.sharedMaterials[slot.MaterialIndex];
                        Assert.IsTrue(mat.HasProperty("baseColorTexture"), c.key + " glTF-unlit mark should carry baseColorTexture");
                        Assert.AreSame(fakeCqTex, mat.GetTexture("baseColorTexture"), c.key + " Chongqing badge bound to baseColorTexture");
                        if (mat.HasProperty("baseColorTexture_ST")) {
                            Assert.AreEqual(new Vector4(1f, 1f, 0f, 0f), mat.GetVector("baseColorTexture_ST"),
                                c.key + " cloned runtime mark must use identity ST");
                        }
                    }
                    Assert.Greater(binding.CityMark.Count, 0, c.key + " must expose trainMark slots");
                    for (int i = 0; i < binding.CityMark.Count; i++) {
                        var slot = binding.CityMark[i];
                        var mat = slot.Renderer.sharedMaterials[slot.MaterialIndex];
                        Assert.AreSame(TrainMarkTextureCache.ClearTransparentTexture(), mat.GetTexture("baseColorTexture"),
                            c.key + " generic trainMark cleared on Chongqing");
                        if (mat.HasProperty("baseColorTexture_ST")) {
                            Assert.AreEqual(new Vector4(1f, 1f, 0f, 0f), mat.GetVector("baseColorTexture_ST"),
                                c.key + " cloned city trainMark must use identity ST");
                        }
                    }
                    TrainMarkTextureCache.SetProviderForTests(null);
                    foreach (var cityMark in cityTextures) {
                        string city = cityMark.Key;
                        TrainLiveryBinder.Apply(binding, c.lineId, c.hex, city, pool, createdMats, recaptureVisibility: false);
                        foreach (var slot in binding.CityMark) {
                            var mark = slot.Renderer.sharedMaterials[slot.MaterialIndex].GetTexture("baseColorTexture");
                            Assert.AreSame(cityMark.Value, mark, c.key + " city cab texture for " + city);
                        }
                    }
                }

                // Guangzhou Line 2 (#00629b) accent derives the exact baked #83b3ce tone.
                Assert.IsTrue(ColorUtility.TryParseHtmlString("#00629b", out var gz2));
                Assert.IsTrue(ColorUtility.TryParseHtmlString("#83b3ce", out var bakedAccent));
                var derivedGz2 = TrainLiveryBinder.DeriveCabAccent(gz2);
                Assert.AreEqual(bakedAccent.r, derivedGz2.r, 0.01f);
                Assert.AreEqual(bakedAccent.g, derivedGz2.g, 0.01f);
                Assert.AreEqual(bakedAccent.b, derivedGz2.b, 0.01f);
            } finally {
                for (int i = 0; i < createdMats.Count; i++) {
                    TrainLiveryBinder.ReleaseMaterial(createdMats[i]);
                }
                for (int i = 0; i < ownedMeshes.Count; i++) {
                    if (ownedMeshes[i] != null) UnityEngine.Object.DestroyImmediate(ownedMeshes[i]);
                }
            }
        }

        [Test]
        public void PackagedCityMarksRenderOnBothUnityCabEndsWithoutWebView() {
            if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null)
                Assert.Ignore("Requires metro-unity.ps1 test -Graphics.");
            var catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            Assert.IsNotNull(catalogue);
            Assert.IsTrue(catalogue.TryGet("B.4.overhead", out var entry) && entry?.prefab != null);
            var train = UnityEngine.Object.Instantiate(entry.prefab);
            owned.Add(train);
            const int layer = 30;
            foreach (var part in train.GetComponentsInChildren<Transform>(true)) part.gameObject.layer = layer;

            var cabMarks = train.GetComponentsInChildren<MeshRenderer>(true)
                .Where(renderer => renderer.name == "b-cab-mark").ToArray();
            Assert.AreEqual(2, cabMarks.Length);
            var midpoint = (cabMarks[0].bounds.center + cabMarks[1].bounds.center) / 2;

            var cameraRoot = new GameObject("Native train cab test camera");
            owned.Add(cameraRoot);
            var camera = cameraRoot.AddComponent<Camera>();
            camera.cullingMask = 1 << layer;
            camera.orthographic = true;
            camera.orthographicSize = .45f;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = Color.black;
            var target = new RenderTexture(192, 192, 24);
            var readback = new Texture2D(target.width, target.height, TextureFormat.RGB24, false);
            owned.Add(target);
            owned.Add(readback);
            camera.targetTexture = target;

            var binding = TrainLiveryBinder.Capture(train);
            var materialPool = new Dictionary<string, Material>(StringComparer.Ordinal);
            var materials = new List<Material>();
            var previous = RenderTexture.active;
            try {
                foreach (var reference in new[] {
                    (city: "tianjin", colour: "#cb333b"), (city: "hangzhou", colour: "#e60012"),
                    (city: "xian", colour: "#e5002b"), (city: "zhengzhou", colour: "#c99a45"),
                }) {
                    TrainLiveryBinder.Apply(binding, "1", "#505050", reference.city, materialPool, materials, recaptureVisibility: false);
                    Assert.IsTrue(ColorUtility.TryParseHtmlString(reference.colour, out var expected));
                    Color32 ink = expected;
                    foreach (var cab in cabMarks) {
                        var center = cab.bounds.center;
                        var forward = Vector3.ProjectOnPlane(center - midpoint, Vector3.up).normalized;
                        camera.transform.position = center + forward * 2f;
                        camera.transform.LookAt(center);
                        camera.Render();
                        RenderTexture.active = target;
                        readback.ReadPixels(new Rect(0, 0, target.width, target.height), 0, 0);
                        int matching = readback.GetPixels32().Count(pixel =>
                            Math.Abs(pixel.r - ink.r) < 20 && Math.Abs(pixel.g - ink.g) < 20 && Math.Abs(pixel.b - ink.b) < 20);
                        Assert.Greater(matching, 100, reference.city + " emblem must show on " + cab.transform.parent.name);
                    }
                }
            } finally {
                RenderTexture.active = previous;
                camera.targetTexture = null;
                target.Release();
                foreach (var material in materials) UnityEngine.Object.DestroyImmediate(material);
            }
        }

        [Test]
        public void TrainMarkTextureCacheFlipsDecodedPngVerticallyForGltfastUvs() {
            // Confirm promoted glTFast cab mark meshes map mesh top to Unity v = 0 and mesh bottom to Unity v = 1.
            var catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            Assert.IsNotNull(catalogue);
            Assert.IsTrue(catalogue.TryGet("A.4.overhead", out var entry) && entry != null && entry.prefab != null);
            var markFilter = entry.prefab.GetComponentsInChildren<MeshFilter>(true)
                .FirstOrDefault(mf => mf.name == "a-cab-mark" && mf.sharedMesh != null);
            Assert.IsNotNull(markFilter, "Expected a-cab-mark mesh on FormationA4Overhead");
            var mesh = markFilter.sharedMesh;
            // The Blender module is Z-up under a rotated parent. Measure the
            // top and bottom in the assembled train's Y-up frame.
            var toTrain = entry.prefab.transform.worldToLocalMatrix * markFilter.transform.localToWorldMatrix;
            var verts = mesh.vertices.Select(toTrain.MultiplyPoint3x4).ToArray();
            var uvs = mesh.uv;
            float maxY = verts.Max(v => v.y);
            float minY = verts.Min(v => v.y);
            float vAtTop = uvs[Array.FindIndex(verts, v => Mathf.Abs(v.y - maxY) < 1e-4f)].y;
            float vAtBot = uvs[Array.FindIndex(verts, v => Mathf.Abs(v.y - minY) < 1e-4f)].y;
            Assert.Less(vAtTop, vAtBot, "glTFast imports Three.js v=1-top cab marks with Unity v=0 at top");

            // Encode an upright PNG whose top half (Unity y=3, PNG row 0) is red and bottom half (Unity y=0, PNG row 3) is blue.
            var src = new Texture2D(2, 4, TextureFormat.RGBA32, false);
            owned.Add(src);
            for (int x = 0; x < 2; x++) {
                src.SetPixel(x, 0, Color.blue);
                src.SetPixel(x, 1, Color.blue);
                src.SetPixel(x, 2, Color.red);
                src.SetPixel(x, 3, Color.red);
            }
            src.Apply(false, false);
            string b64 = Convert.ToBase64String(src.EncodeToPNG());
            string key = TrainMarkTextureCache.CityMarkKey("guangzhou");

            Assert.IsTrue(TrainMarkTextureCache.HandleCommand("train.markChunk", new JObject {
                ["key"] = key, ["index"] = 0, ["data"] = b64,
            }));
            Assert.IsTrue(TrainMarkTextureCache.HandleCommand("train.markReady", new JObject {
                ["requestId"] = "tm-test-flip",
                ["marks"] = new JArray { new JObject { ["key"] = key, ["width"] = 2, ["height"] = 4 } },
            }));

            Assert.IsTrue(TrainMarkTextureCache.TryGet(key, out var decoded) && decoded != null);
            // Because mesh top samples v_unity = 0 (y = 0) and mesh bottom samples v_unity = 1 (y = 3),
            // y = 0 must hold the PNG's top color (red) and y = 3 must hold the PNG's bottom color (blue).
            var sampleAtMeshTop = decoded.GetPixel(0, 0);
            var sampleAtMeshBot = decoded.GetPixel(0, 3);
            Assert.Greater(sampleAtMeshTop.r, 0.9f, "mesh top (v=0) must sample top row of PNG (red)");
            Assert.Less(sampleAtMeshTop.b, 0.1f, "mesh top (v=0) must not sample bottom row of PNG (blue)");
            Assert.Greater(sampleAtMeshBot.b, 0.9f, "mesh bottom (v=1) must sample bottom row of PNG (blue)");
            Assert.Less(sampleAtMeshBot.r, 0.1f, "mesh bottom (v=1) must not sample top row of PNG (red)");
        }

        [Test]
        public void LiveLineUpdateUpdatesTrainLiveryColourAndSwitchesPowerWithPantographs() {
            var catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "Expected promoted TrainCatalogue asset.");

            var go = new GameObject("HostTrainLiveryPowerTest");
            owned.Add(go);
            var host = go.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            host.trainCatalogue = catalogue;

            var previousRenderers = StationRenderers.Snapshot();
            var trainRenderer = new TrainConsistRenderer();
            StationRenderers.Add(trainRenderer);
            try {
                typeof(StationGameHost).GetMethod("Awake",
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
                host.RegisterCommandHandler(new StationEditCommandHandler());
                StationEditHost.Ensure().Bind(host);

                var doc = new JObject {
                    ["format"] = "metro-save",
                    ["formatVersion"] = 1,
                    ["gameVersion"] = "0.2.0",
                    ["savedAt"] = "2026-01-01T00:00:00.000Z",
                    ["name"] = "测试站",
                    ["nameEn"] = "Test Station",
                    ["city"] = "guangzhou",
                    ["seed"] = 12345,
                    ["levelBase"] = 0,
                    ["storeyHeight"] = 5,
                    ["static"] = new JObject {
                        ["cells"] = new JArray {
                            new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" },
                        },
                        ["modules"] = new JArray {
                            new JObject {
                                ["id"] = "track-9", ["type"] = "track", ["x"] = -39, ["y"] = 15, ["z"] = 10,
                                ["rot"] = 0, ["w"] = 79, ["d"] = 4,
                                ["cfg"] = new JObject { ["line"] = 4.0, ["power"] = "third-rail", ["dir"] = "up" },
                            },
                        },
                        ["lines"] = new JArray {
                            new JObject {
                                ["id"] = "4", ["name"] = "4号线", ["nameEn"] = "Line 4",
                                ["colour"] = "#364c9c", ["stock"] = "D", ["cars"] = 4,
                                ["power"] = "third-rail", ["psd"] = "none", ["direction"] = "up",
                                ["headwayProfile"] = new JObject { ["peak"] = 150, ["offpeak"] = 240, ["late"] = 480 },
                                ["alightPerTrain"] = 133, ["modelScale"] = 0.98,
                                ["upTerminus"] = "", ["downTerminus"] = "",
                            },
                        },
                    },
                };

                var opened = host.OpenDocument(doc.ToString(Formatting.None), "train-livery-test");
                Assert.IsTrue(opened.Accepted);
                Assert.IsTrue(trainRenderer.TryGetConsist("4|track-9", out var before));
                Assert.AreEqual("D.4.third-rail", before.FormationKey);

                // The live host upgrades glTFast paint to Station Section Lit.
                Color LinePaint(TrainLiveryBinding.Slot slot) {
                    var mat = slot.Renderer.sharedMaterials[slot.MaterialIndex];
                    return mat.GetColor(mat.HasProperty("_BaseColor") ? "_BaseColor" : "baseColorFactor");
                }
                var beforePaint = before.LiveryBinding.Body.First();
                Assert.IsNull(beforePaint.Renderer.sharedMaterials[beforePaint.MaterialIndex].mainTexture,
                    "Type D uses sculpted livery stripes rather than projected side bands");
                // 1. Live colour edit recolours retained D-stock livery in place.
                string colReply = host.Router.Handle(Envelope("c-col", "edit.line.update",
                    new JObject { ["lineId"] = "4", ["patch"] = new JObject { ["colour"] = "#00843d" } },
                    host.CurrentRevision));
                Assert.AreEqual("commit", (string)JObject.Parse(colReply)["kind"], colReply);
                Assert.IsTrue(trainRenderer.TryGetConsist("4|track-9", out var recoloured));
                Assert.AreSame(before.Root, recoloured.Root);
                Assert.IsNull(beforePaint.Renderer.sharedMaterials[beforePaint.MaterialIndex].mainTexture);
                Assert.IsTrue(ColorUtility.TryParseHtmlString("#00843d", out var green));
                foreach (var slot in recoloured.LiveryBinding.Livery) {
                    var c = LinePaint(slot);
                    Assert.AreEqual(green.r, c.r, 0.01f);
                    Assert.AreEqual(green.g, c.g, 0.01f);
                    Assert.AreEqual(green.b, c.b, 0.01f);
                }

                // 2. Live power edit switches track & consist to catenary with active pantographs and 0.98 scale.
                string pwrReply = host.Router.Handle(Envelope("c-pwr", "edit.line.update",
                    new JObject { ["lineId"] = "4", ["patch"] = new JObject { ["power"] = "catenary" } },
                    host.CurrentRevision));
                Assert.AreEqual("commit", (string)JObject.Parse(pwrReply)["kind"], pwrReply);
                Assert.AreEqual("catenary", host.Index.GetModule("track-9").Config.Text("power"));
                Assert.IsTrue(trainRenderer.TryGetConsist("4|track-9", out var overhead));
                Assert.AreEqual("D.4.overhead", overhead.FormationKey);
                Assert.AreEqual(0.98f, overhead.Scale, 1e-4f);
                var consistNode = overhead.Root.transform.Find("Unity basis/Consist");
                Assert.IsNotNull(consistNode);
                Assert.AreEqual(0.98f, consistNode.localScale.x, 1e-4f);
                int panCount = overhead.Root.GetComponentsInChildren<Transform>(true)
                    .Count(t => t.name.StartsWith("Pan", StringComparison.Ordinal));
                Assert.AreEqual(2, panCount, "4-car overhead D-stock must mount 2 pantograph assemblies");
                foreach (var slot in overhead.LiveryBinding.Livery) {
                    var c = LinePaint(slot);
                    Assert.AreEqual(green.r, c.r, 0.01f);
                    Assert.AreEqual(green.g, c.g, 0.01f);
                    Assert.AreEqual(green.b, c.b, 0.01f);
                }
            } finally {
                StationRenderers.Clear();
                for (int i = 0; i < previousRenderers.Count; i++) {
                    if (previousRenderers[i] != null) StationRenderers.Add(previousRenderers[i]);
                }
            }
        }

        static string Envelope(string id, string type, JObject payload, int? expectedRevision) {
            var env = new JObject {
                ["schemaVersion"] = 2,
                ["id"] = id,
                ["sessionId"] = "s-test",
                ["type"] = type,
                ["payload"] = payload ?? new JObject(),
            };
            if (expectedRevision.HasValue) env["expectedRevision"] = expectedRevision.Value;
            return env.ToString(Formatting.None);
        }

        static StationReadResult MakeMinimalRead(string city, string lineColour, string power, int cars, int peakHeadway, int alight) {
            var doc = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "测试站",
                ["nameEn"] = "Test Station",
                ["city"] = city,
                ["seed"] = 12345,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = new JArray {
                        new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 0, ["shape"] = "solid", ["fill"] = "solid", ["zone"] = "unpaid" },
                    },
                    ["modules"] = new JArray {
                        new JObject {
                            ["id"] = "lift-1", ["type"] = "lift", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0,
                            ["cfg"] = new JObject { ["rises"] = new JArray(5) },
                        },
                        new JObject {
                            ["id"] = "esc-1", ["type"] = "escalator", ["x"] = 2, ["y"] = 0, ["z"] = 0, ["rot"] = 0,
                            ["from"] = new JObject { ["x"] = 2, ["y"] = 0, ["z"] = 0 },
                            ["to"] = new JObject { ["x"] = 10, ["y"] = 0, ["z"] = 5 },
                            ["cfg"] = new JObject { ["dir"] = "up" },
                        },
                        new JObject {
                            ["id"] = "road-1", ["type"] = "road", ["x"] = 0, ["y"] = 4, ["z"] = 0, ["rot"] = 0, ["w"] = 6,
                            ["cfg"] = new JObject { ["direction"] = "one-way", ["lanes"] = 2 },
                        },
                    },
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = "1", ["name"] = "1号线", ["nameEn"] = "Line 1",
                            ["colour"] = lineColour, ["stock"] = "B", ["cars"] = cars,
                            ["power"] = power, ["psd"] = "full", ["direction"] = "up",
                            ["headwayProfile"] = new JObject { ["peak"] = peakHeadway, ["offpeak"] = 240, ["late"] = 480 },
                            ["alightPerTrain"] = alight, ["modelScale"] = 0.98,
                            ["upTerminus"] = "", ["downTerminus"] = "",
                        },
                    },
                },
            };
            return StationDocumentReader.Read(doc.ToString(Formatting.None), new StationSource("test", ""));
        }

        static StationReadResult MakeRaisedStationRead(int levelBase) {
            var cells = new JArray();
            for (int x = 0; x <= 2; x++) {
                for (int y = 0; y <= 2; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 1, ["fill"] = "solid", ["zone"] = "paid" });
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 6, ["fill"] = "solid" });
                }
            }
            cells.Add(new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 2, ["fill"] = "solid", ["tags"] = new JArray("wall") });
            cells.Add(new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 3, ["fill"] = "solid", ["tags"] = new JArray("wall") });
            cells.Add(new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 4, ["fill"] = "solid", ["tags"] = new JArray("wall") });
            cells.Add(new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 5, ["fill"] = "solid" });
            var doc = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "西塱",
                ["nameEn"] = "Xilang",
                ["city"] = "guangzhou",
                ["seed"] = 12345,
                ["levelBase"] = levelBase,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = new JArray(),
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = "1", ["name"] = "1号线", ["nameEn"] = "Line 1",
                            ["colour"] = "#f3d03e", ["stock"] = "A", ["cars"] = 6,
                            ["power"] = "catenary", ["psd"] = "half", ["direction"] = "up",
                            ["headwayProfile"] = new JObject { ["peak"] = 150, ["offpeak"] = 240, ["late"] = 480 },
                            ["alightPerTrain"] = 120, ["modelScale"] = 0.98,
                            ["upTerminus"] = "西塱", ["downTerminus"] = "广州东站",
                        },
                    },
                },
            };
            return StationDocumentReader.Read(doc.ToString(Formatting.None), new StationSource("xilang-test", ""));
        }

        [Test]
        public void RailRegenRestoresRemovedPsdSidesIncrementallyWithoutFullReload() {
            var cells = new JArray();
            for (int x = 0; x < 30; x++) {
                // Platform floor along y = -1 (track's right side) at z = -5.
                cells.Add(new JObject { ["x"] = x, ["y"] = -1, ["z"] = -5, ["fill"] = "solid", ["zone"] = "paid" });
                // Extra floor along y = 4 (track's left side) at z = -5, where edge was missing.
                cells.Add(new JObject { ["x"] = x, ["y"] = 4, ["z"] = -5, ["fill"] = "solid", ["zone"] = "paid" });
            }
            var doc = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "测试站",
                ["nameEn"] = "Test Station",
                ["city"] = "guangzhou",
                ["seed"] = 12345,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = new JArray {
                        new JObject {
                            ["id"] = "track-1", ["type"] = "track",
                            ["x"] = 0, ["y"] = 0, ["z"] = -5, ["w"] = 30, ["d"] = 4, ["rot"] = 0,
                            ["cfg"] = new JObject {
                                ["line"] = "1",
                                ["dir"] = "up",
                                ["removedPsdSides"] = new JArray("right"),
                            },
                        },
                        new JObject {
                            ["id"] = "edge-track-1-right-0", ["type"] = "platform-edge",
                            ["x"] = 0, ["y"] = -1, ["z"] = -5, ["w"] = 30, ["rot"] = 0,
                            ["cfg"] = new JObject {
                                ["name"] = "站台门", ["line"] = "1", ["dir"] = "up",
                                ["side"] = "right", ["psd"] = "none", ["from"] = "track-1",
                            },
                        },
                        new JObject {
                            ["id"] = "edge-track-1-stale-99", ["type"] = "platform-edge",
                            ["x"] = 0, ["y"] = -1, ["z"] = -5, ["w"] = 2, ["rot"] = 0,
                            ["cfg"] = new JObject {
                                ["name"] = "站台门", ["line"] = "1", ["dir"] = "up",
                                ["side"] = "right", ["psd"] = "full", ["from"] = "track-1",
                            },
                        },
                    },
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = "1", ["name"] = "1号线", ["nameEn"] = "Line 1",
                            ["colour"] = "#f3d03e", ["stock"] = "B", ["cars"] = 2,
                            ["power"] = "third-rail", ["psd"] = "full", ["direction"] = "up",
                            ["headwayProfile"] = new JObject { ["peak"] = 180, ["offpeak"] = 240, ["late"] = 480 },
                            ["alightPerTrain"] = 80, ["modelScale"] = 0.98,
                            ["upTerminus"] = "", ["downTerminus"] = "",
                        },
                    },
                },
            };

            var previousRenderers = StationRenderers.Snapshot();
            StationRenderers.Clear();
            StationRenderers.Add(new StationCellRenderer());
            StationRenderers.Add(new StationStructureModuleRenderer());
            StationRenderers.Add(new OpeningModuleRenderer());
            try {
                var hostGo = new GameObject("psd-regen-test-host");
                owned.Add(hostGo);
                var host = hostGo.AddComponent<StationGameHost>();
                host.frameCameraOnCommit = false;
                host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                host.stationShader = StationFinishLibrary.FindShader();
                typeof(StationGameHost).GetMethod("Awake",
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);

                var opened = host.OpenDocument(doc.ToString(Formatting.None), "psd-regen-test");
                Assert.IsTrue(opened.Accepted, opened.Rejection?.Reason ?? "open failed");

                // Invalid track ID rejects cleanly with not-found.
                Assert.IsNull(StationHostEdits.PlanRegenRail(host.Index, "missing-track", out var missingCode));
                Assert.AreEqual("not-found", missingCode);

                int fullBefore = StationEditSession.FullEdits;
                int localBefore = StationEditSession.LocalEdits;
                var metrics = new StationEditMetrics();
                using (StationEditTrace.BeginMetrics(metrics)) {
                    var patch = StationHostEdits.PlanRegenRail(host.Index, "track-1", out var code);
                    Assert.IsNotNull(patch, code);
                    Assert.IsTrue(patch.HasWork);
                    Assert.IsTrue(StationEditSession.TryApplyCells(host, patch, "rail-regen", "cmd-regen-1", out var res, out code), code);
                    Assert.IsTrue(res.Accepted);
                }

                // Stayed 100% on the incremental local path (no full JSON reload, no full view/sim rebuild).
                Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "edit.rail.regen must not trigger FullEdits");
                Assert.AreEqual(localBefore + 1, StationEditSession.LocalEdits, "edit.rail.regen must commit via LocalEdits");
                Assert.IsTrue(metrics.UsedLocalDocument, "Expected UsedLocalDocument");
                Assert.IsTrue(metrics.UsedRetainedView, "Expected UsedRetainedView (OpeningModuleRenderer local delta)");
                Assert.IsTrue(metrics.UsedIncrementalGraph, "Expected UsedIncrementalGraph");
                Assert.AreEqual("", metrics.DocumentFallbackReason);
                Assert.AreEqual("", metrics.ViewFallbackReason);
                Assert.AreEqual("", metrics.SimFallbackReason);

                // Single reset clears removedPsdSides, restores full PSD on existing right edge, adds left edge, and drops stale edge.
                Assert.IsFalse(host.Index.GetModule("track-1").Config.Has("removedPsdSides"));
                Assert.IsFalse(host.Index.TryGetModule("edge-track-1-stale-99", out _));
                var edges = host.Index.Document.Modules.Where(m => m.Type == "platform-edge").ToList();
                Assert.AreEqual(2, edges.Count, "Expected both right and left derived platform-edge runs");
                Assert.IsTrue(edges.All(e => e.Config.Text("psd") == "full"),
                    "Single PSD reset must restore cfg.psd='full' immediately (not leave 'none')");

                // Undo and Redo also stay on the local path without full reloads.
                Assert.IsTrue(StationEditSession.TryUndo(host, out _, out var undoCode), undoCode);
                Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "Undo after PSD reset must stay local");
                Assert.IsTrue(host.Index.GetModule("track-1").Config.Has("removedPsdSides"));
                Assert.AreEqual("none", host.Index.GetModule("edge-track-1-right-0").Config.Text("psd"));
                Assert.IsTrue(host.Index.TryGetModule("edge-track-1-stale-99", out _));

                Assert.IsTrue(StationEditSession.TryRedo(host, out _, out var redoCode), redoCode);
                Assert.AreEqual(fullBefore, StationEditSession.FullEdits, "Redo after PSD reset must stay local");
                Assert.IsFalse(host.Index.GetModule("track-1").Config.Has("removedPsdSides"));
                Assert.AreEqual("full", host.Index.GetModule("edge-track-1-right-0").Config.Text("psd"));
            } finally {
                StationRenderers.Clear();
                for (int i = 0; i < previousRenderers.Count; i++) StationRenderers.Add(previousRenderers[i]);
            }
        }
    }
}

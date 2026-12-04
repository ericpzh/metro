using System;
using System.Collections.Generic;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Live rail-signal (信号机) aspect parity with Web's <c>RailSignalModel.ts:setRailSignal</c>
    /// and <c>PlateSystem.ts:updateRailSignals</c>:
    /// red when idle or approaching, green from berth through departure, tracking each signal's
    /// nearest 3D service track and respecting visibility ghosting and incremental local edits.
    /// </summary>
    public sealed class StationRailSignalTests {
        const string ZooPath = "Assets/StationDesigner/Demos/zoo.metro.json";

        static StationDocument zoo;
        static RuntimeCatalogue catalogue;
        static Shader shader;

        [OneTimeSetUp]
        public void Load() {
            var read = StationDocumentReader.ReadFile(ZooPath);
            Assert.IsNotNull(read?.Document, "the Zoo document must load");
            zoo = read.Document;
            catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "runtime catalogue asset missing");
            shader = StationFinishLibrary.FindShader();
            Assert.IsNotNull(shader, "the station finish shader is missing");
        }

        [SetUp]
        public void ResetCaches() => StationTvSchedule.Reset();

        sealed class Built {
            public GameObject Root;
            public StationStreetModuleRenderer Street;
            public StationWorldView World;
        }

        static Built Build(StationDocument document, string name) {
            var root = new GameObject(name);
            var street = new StationStreetModuleRenderer();
            var world = new StationWorldView(root.transform, name, new IStationViewRenderer[] { street },
                new StationViewAssets { Catalogue = catalogue, Shader = shader });
            world.Build(document, new StationIndex(document));
            world.Activate();
            return new Built { Root = root, Street = street, World = world };
        }

        static void Dispose(Built built) {
            built.World?.Dispose();
            built.Street?.Release();
            if (built.Root) UnityEngine.Object.DestroyImmediate(built.Root);
        }

        static Color ReadColor(Material material) {
            Assert.IsNotNull(material, "material must not be null");
            if (material.HasProperty("baseColorFactor")) return material.GetColor("baseColorFactor");
            if (material.HasProperty("_BaseColor")) return material.GetColor("_BaseColor");
            if (material.HasProperty("_Color")) return material.GetColor("_Color");
            return material.color;
        }

        static Renderer FindChildRenderer(Transform root, string name) {
            if (root == null) return null;
            if (string.Equals(root.name, name, StringComparison.OrdinalIgnoreCase)) {
                var r = root.GetComponent<Renderer>();
                if (r != null) return r;
            }
            for (int i = 0; i < root.childCount; i++) {
                var found = FindChildRenderer(root.GetChild(i), name);
                if (found != null) return found;
            }
            return null;
        }

        static StationMotionFrame Frame(params StationTrainFrame[] trains) => new StationMotionFrame {
            Trains = trains ?? Array.Empty<StationTrainFrame>(),
        };

        static string TwoTrackSave(JArray modules) => new JObject {
            ["format"] = "metro-save",
            ["formatVersion"] = 1,
            ["cityStyle"] = "guangzhou",
            ["name"] = "SignalTest",
            ["levelBase"] = 0,
            ["storeyHeight"] = 5,
            ["static"] = new JObject {
                ["cells"] = new JArray(),
                ["modules"] = modules,
                ["lines"] = new JArray {
                    new JObject {
                        ["id"] = "1",
                        ["name"] = "1号线",
                        ["colour"] = "#e3b505",
                        ["stock"] = "A",
                        ["cars"] = 6,
                        ["power"] = "catenary",
                        ["psd"] = "full",
                        ["direction"] = "up",
                        ["upTerminus"] = "东站",
                        ["downTerminus"] = "西站",
                    },
                },
            },
        }.ToString(Newtonsoft.Json.Formatting.None);

        static JObject Track(string id, int x, int y, int z, int w, string dir) => new JObject {
            ["id"] = id,
            ["type"] = "track",
            ["x"] = x,
            ["y"] = y,
            ["z"] = z,
            ["rot"] = 0,
            ["w"] = w,
            ["d"] = 4,
            ["cfg"] = new JObject { ["line"] = "1", ["dir"] = dir },
        };

        static JObject RailSignal(string id, int x, int y, int z, int rot = 0) => new JObject {
            ["id"] = id,
            ["type"] = "rail-signal",
            ["x"] = x,
            ["y"] = y,
            ["z"] = z,
            ["rot"] = rot,
            ["cfg"] = new JObject(),
        };

        [Test]
        public void IsGreenMatchesWebTrainStateRule() {
            Assert.IsFalse(StationRailSignalArtwork.IsGreen(TrainPhase.None), "idle track stays red");
            Assert.IsFalse(StationRailSignalArtwork.IsGreen(TrainPhase.Approach), "approaching train stays red");
            Assert.IsTrue(StationRailSignalArtwork.IsGreen(TrainPhase.Berth), "berthed train turns green");
            Assert.IsTrue(StationRailSignalArtwork.IsGreen(TrainPhase.Opening), "opening doors stay green");
            Assert.IsTrue(StationRailSignalArtwork.IsGreen(TrainPhase.Dwell), "dwelling train stays green");
            Assert.IsTrue(StationRailSignalArtwork.IsGreen(TrainPhase.Closing), "closing doors stay green");
            Assert.IsTrue(StationRailSignalArtwork.IsGreen(TrainPhase.Hold), "departure hold stays green");
            Assert.IsTrue(StationRailSignalArtwork.IsGreen(TrainPhase.Depart), "departing train stays green");
        }

        [Test]
        public void ZooRailSignalsBindAndSwapAspectsAcrossPhases() {
            var built = Build(zoo, "zoo-signals");
            try {
                var scope = built.Street.Current.RailSignals;
                Assert.IsNotNull(scope, "Zoo street state must hold a rail-signal scope");
                Assert.GreaterOrEqual(scope.Entries.Count, 2, "Zoo authors two rail signals");
                Assert.IsNotNull(scope.LedRed, "ledRed material captured from RailSignal prefab");
                Assert.IsNotNull(scope.LedGreen, "ledGreen material cloned for green aspect");
                Assert.IsNotNull(scope.DarkSteel, "darkSteel material captured from RailSignal prefab");

                var greenColor = ReadColor(scope.LedGreen);
                Assert.Greater(greenColor.g, greenColor.r, "ledGreen must be visibly green (G > R)");
                Assert.Greater(greenColor.g, greenColor.b, "ledGreen must be visibly green (G > B)");

                var anchors = StationTvSchedule.Anchors(zoo);
                Assert.Greater(anchors.Count, 0, "Zoo must expose service track anchors");

                var phases = new[] {
                    TrainPhase.None, TrainPhase.Approach, TrainPhase.Berth, TrainPhase.Opening,
                    TrainPhase.Dwell, TrainPhase.Closing, TrainPhase.Hold, TrainPhase.Depart, TrainPhase.None,
                };
                foreach (var phase in phases) {
                    var trains = anchors.Values.Select(a => new StationTrainFrame {
                        Id = a.LineId + "|" + a.TrackId,
                        LineId = a.LineId,
                        TrackId = a.TrackId,
                        Phase = phase,
                    }).ToArray();
                    var frame = Frame(trains);
                    StationRailSignalArtwork.Apply(scope, built.World, zoo, frame, true);

                    bool expectGreen = StationRailSignalArtwork.IsGreen(phase);
                    foreach (var entry in scope.Entries) {
                        Assert.AreEqual(expectGreen, entry.IsGreen,
                            $"{entry.ModuleId} green state during {phase}");
                        Assert.AreEqual(phase, entry.Phase, $"{entry.ModuleId} phase during {phase}");
                        Assert.AreSame(expectGreen ? scope.DarkSteel : scope.LedRed, entry.RedLamp.sharedMaterial,
                            $"{entry.ModuleId} signal-lamp-0 material during {phase}");
                        Assert.AreSame(expectGreen ? scope.LedGreen : scope.DarkSteel, entry.GreenLamp.sharedMaterial,
                            $"{entry.ModuleId} signal-lamp-1 material during {phase}");
                        var yellowLamp = FindChildRenderer(entry.Root.transform, "signal-lamp-2");
                        Assert.IsNotNull(yellowLamp, $"{entry.ModuleId} keeps signal-lamp-2");
                        Assert.AreSame(scope.DarkSteel, yellowLamp.sharedMaterial,
                            $"{entry.ModuleId} signal-lamp-2 stays unlit during {phase}");
                    }

                    // Identical cached frame reference is a zero-work no-op.
                    int repeated = StationRailSignalArtwork.Apply(scope, built.World, zoo, frame, true);
                    Assert.AreEqual(0, repeated, $"repeated frame during {phase} must not re-swap");
                }
            } finally {
                Dispose(built);
            }
        }

        [Test]
        public void TwoTracksEachSignalFollowsItsOwnNearestServiceTrack() {
            var save = TwoTrackSave(new JArray {
                Track("track-a", 0, 0, -5, 24, "up"),
                Track("track-b", 0, 20, -5, 24, "down"),
                RailSignal("sig-a", 24, 1, -5),
                RailSignal("sig-b", 24, 21, -5),
            });
            var doc = StationDocumentReader.Read(save, StationSource.None).Document;
            var built = Build(doc, "two-track-signals");
            try {
                var scope = built.Street.Current.RailSignals;
                Assert.AreEqual(2, scope.Entries.Count);
                var sigA = scope.Entries.Single(e => e.ModuleId == "sig-a");
                var sigB = scope.Entries.Single(e => e.ModuleId == "sig-b");

                var frame1 = Frame(
                    new StationTrainFrame { Id = "1|track-a", LineId = "1", TrackId = "track-a", Phase = TrainPhase.Dwell },
                    new StationTrainFrame { Id = "1|track-b", LineId = "1", TrackId = "track-b", Phase = TrainPhase.Approach });
                StationRailSignalArtwork.Apply(scope, built.World, doc, frame1, true);
                Assert.AreEqual("track-a", sigA.TrackId);
                Assert.AreEqual("track-b", sigB.TrackId);
                Assert.IsTrue(sigA.IsGreen, "signal next to dwelling track A turns green");
                Assert.IsFalse(sigB.IsGreen, "signal next to approaching track B stays red");
                Assert.AreSame(scope.LedGreen, sigA.GreenLamp.sharedMaterial);
                Assert.AreSame(scope.LedRed, sigB.RedLamp.sharedMaterial);

                var frame2 = Frame(
                    new StationTrainFrame { Id = "1|track-a", LineId = "1", TrackId = "track-a", Phase = TrainPhase.None },
                    new StationTrainFrame { Id = "1|track-b", LineId = "1", TrackId = "track-b", Phase = TrainPhase.Depart });
                StationRailSignalArtwork.Apply(scope, built.World, doc, frame2, true);
                Assert.IsFalse(sigA.IsGreen, "signal A turns red once track A clears");
                Assert.IsTrue(sigB.IsGreen, "signal B turns green during track B departure");
                Assert.AreSame(scope.LedRed, sigA.RedLamp.sharedMaterial);
                Assert.AreSame(scope.LedGreen, sigB.GreenLamp.sharedMaterial);
            } finally {
                Dispose(built);
            }
        }

        [Test]
        public void GhostedRailSignalStaysGhostedWhenAspectChanges() {
            var built = Build(zoo, "ghost-signals");
            var visibility = new StationVisibilityRegistry();
            try {
                var scope = built.Street.Current.RailSignals;
                Assert.Greater(scope.Entries.Count, 0);
                var signalMod = zoo.Modules.First(m => m.Type == "rail-signal");
                var grid = StationLevelGrid.FromDocument(zoo.LevelBase, zoo.StoreyHeight);
                int signalLevel = StationModuleLevels.Band(grid, signalMod.Z);

                foreach (var record in built.World.Records) {
                    if (record?.View == null || record.Role != StationModuleClaims.Street) continue;
                    var levels = record.LevelBands != null && record.LevelBands.Length > 0
                        ? record.LevelBands
                        : new[] { StationModuleLevels.Band(grid, record.LevelMin) };
                    visibility.Register(record.View.transform, StationPartRole.Prop, levels);
                }

                // Switch to a different storey so the rail-signals render in Ghost mode.
                visibility.State.ShowLevels = true;
                visibility.State.ActiveLevel = signalLevel + zoo.StoreyHeight;
                visibility.Apply();

                var entry = scope.Entries[0];
                var target = entry.Root.GetComponentInParent<StationVisibilityTarget>(true);
                Assert.IsNotNull(target);
                Assert.AreEqual(StationDrawMode.Ghost, target.LastMode, "signal must be ghosted on non-active storey");

                // Flip all Zoo tracks to Dwell while the signal is ghosted.
                var anchors = StationTvSchedule.Anchors(zoo);
                var dwellFrame = Frame(anchors.Values.Select(a => new StationTrainFrame {
                    Id = a.LineId + "|" + a.TrackId,
                    LineId = a.LineId,
                    TrackId = a.TrackId,
                    Phase = TrainPhase.Dwell,
                }).ToArray());
                StationRailSignalArtwork.Apply(scope, built.World, zoo, dwellFrame, true);

                Assert.IsTrue(entry.IsGreen);
                Assert.AreEqual(StationVisibilityPalette.GhostOpacity, ReadColor(entry.RedLamp.sharedMaterial).a, 1e-3f,
                    "red lamp must stay ghosted after aspect swap");
                Assert.AreEqual(StationVisibilityPalette.GhostOpacity, ReadColor(entry.GreenLamp.sharedMaterial).a, 1e-3f,
                    "green lamp must stay ghosted after aspect swap");

                // Return to the signal's storey: Base mode must restore the updated green aspect.
                visibility.State.ActiveLevel = signalLevel;
                visibility.Apply();
                Assert.AreEqual(StationDrawMode.Base, target.LastMode);
                Assert.AreSame(scope.DarkSteel, entry.RedLamp.sharedMaterial,
                    "returning to Base must restore darkSteel on red lamp");
                Assert.AreSame(scope.LedGreen, entry.GreenLamp.sharedMaterial,
                    "returning to Base must restore ledGreen on green lamp");
            } finally {
                visibility.Dispose();
                Dispose(built);
            }
        }

        [Test]
        public void LocalAddMoveRemoveRailSignalUpdatesBindingsAndAspect() {
            var initialSave = TwoTrackSave(new JArray {
                Track("track-a", 0, 0, -5, 24, "up"),
                Track("track-b", 0, 20, -5, 24, "down"),
            });
            var initialRead = StationDocumentReader.Read(initialSave, StationSource.None);
            var built = Build(initialRead.Document, "local-signal-edits");
            try {
                // 1. Add a rail-signal beside track-a via incremental local edit.
                var addSave = TwoTrackSave(new JArray {
                    Track("track-a", 0, 0, -5, 24, "up"),
                    Track("track-b", 0, 20, -5, 24, "down"),
                    RailSignal("sig-1", 24, 1, -5),
                });
                var addRead = StationDocumentReader.Read(addSave, StationSource.None);
                var addDelta = new StationIndexDelta();
                addDelta.ChangedModules.Add(addRead.Index.GetModule("sig-1"));
                var addStage = built.World.StageLocalWorld(addRead.Document, addRead.Index, addDelta);
                Assert.IsNotNull(addStage, "adding a rail-signal must stay local");
                built.World.CommitLocalWorld(addStage);

                var scope = built.Street.Current.RailSignals;
                Assert.IsNotNull(scope);
                Assert.AreEqual(1, scope.Entries.Count, "added signal must bind");

                var frame = Frame(
                    new StationTrainFrame { Id = "1|track-a", LineId = "1", TrackId = "track-a", Phase = TrainPhase.Dwell },
                    new StationTrainFrame { Id = "1|track-b", LineId = "1", TrackId = "track-b", Phase = TrainPhase.None });
                StationRailSignalArtwork.Apply(scope, built.World, addRead.Document, frame, true);
                Assert.IsTrue(scope.Entries[0].IsGreen, "newly added signal beside dwelling track A turns green");
                Assert.AreEqual("track-a", scope.Entries[0].TrackId);

                // 2. Move sig-1 beside track-b via incremental local edit.
                var moveSave = TwoTrackSave(new JArray {
                    Track("track-a", 0, 0, -5, 24, "up"),
                    Track("track-b", 0, 20, -5, 24, "down"),
                    RailSignal("sig-1", 24, 21, -5),
                });
                var moveRead = StationDocumentReader.Read(moveSave, StationSource.None);
                var moveDelta = new StationIndexDelta();
                moveDelta.ChangedModules.Add(moveRead.Index.GetModule("sig-1"));
                var moveStage = built.World.StageLocalWorld(moveRead.Document, moveRead.Index, moveDelta);
                Assert.IsNotNull(moveStage, "moving a rail-signal must stay local");
                built.World.CommitLocalWorld(moveStage);

                Assert.AreEqual(1, scope.Entries.Count, "moved signal replaces previous binding");
                StationRailSignalArtwork.Apply(scope, built.World, moveRead.Document, frame, true);
                Assert.AreEqual("track-b", scope.Entries[0].TrackId, "moved signal now tracks track-b");
                Assert.IsFalse(scope.Entries[0].IsGreen, "moved signal beside idle track B turns red");

                // 3. Remove sig-1 via incremental local edit.
                var removeDelta = new StationIndexDelta();
                removeDelta.RemovedModules.Add("sig-1");
                var removeStage = built.World.StageLocalWorld(initialRead.Document, initialRead.Index, removeDelta);
                Assert.IsNotNull(removeStage, "removing a rail-signal must stay local");
                built.World.CommitLocalWorld(removeStage);

                Assert.AreEqual(0, scope.Entries.Count, "removed signal must unbind");
            } finally {
                Dispose(built);
            }
        }

        [Test]
        public void RegisterSinkIsIdempotent() {
            StationRailSignalArtwork.RegisterSink();
            int countAfterFirst = StationFrameSinks.Snapshot().Count;
            StationRailSignalArtwork.RegisterSink();
            int countAfterSecond = StationFrameSinks.Snapshot().Count;
            Assert.AreEqual(countAfterFirst, countAfterSecond, "RegisterSink must not duplicate the frame sink");
        }
    }
}

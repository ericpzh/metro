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
using UnityEngine;

namespace Metro.Tests {
    /// <summary>
    /// Deterministic EditMode parity tests for Track 5 (plan 37 §5):
    /// both-bank train doors, 5 m catenary & PSD safety vinyl, contact-shadow blobs,
    /// and equipment <c>lineSpacing</c> run planning.
    /// </summary>
    public sealed class StationTrainAndPlatformVisualsTests {
        readonly List<GameObject> cleanup = new List<GameObject>();

        [TearDown]
        public void TearDown() {
            for (int i = cleanup.Count - 1; i >= 0; i--) {
                if (cleanup[i] != null) UnityEngine.Object.DestroyImmediate(cleanup[i]);
            }
            cleanup.Clear();
            StationEditHost.ResetForTests();
            StationEditSession.Reset();
            StationToolSelection.Reset();
            StationCellTool.Reset();
            StationScenePicker.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        /* --------------------------------------------- 5A: both-bank train doors */

        [Test]
        public void BothBankMaskCoversZeroOneAndTwoBanksForBothHeadings() {
            // Up heading (+1): left platform -> bit 0 (1), right platform -> bit 1 (2), both -> 3.
            Assert.AreEqual(0, StationTrainPose.ConsistDoorBankMask(0, +1));
            Assert.AreEqual(1, StationTrainPose.ConsistDoorBankMask(1, +1));
            Assert.AreEqual(2, StationTrainPose.ConsistDoorBankMask(2, +1));
            Assert.AreEqual(3, StationTrainPose.ConsistDoorBankMask(3, +1));

            // Down heading (-1): flips bit 0 <-> bit 1; zero and both stay symmetric.
            Assert.AreEqual(0, StationTrainPose.ConsistDoorBankMask(0, -1));
            Assert.AreEqual(2, StationTrainPose.ConsistDoorBankMask(1, -1));
            Assert.AreEqual(1, StationTrainPose.ConsistDoorBankMask(2, -1));
            Assert.AreEqual(3, StationTrainPose.ConsistDoorBankMask(3, -1));

            // Document-level TrackDoorSides with both left and right platform-edge modules.
            var bothDoc = BuildSessionTrackDoc(new[] { ("edge-l", "left", "track-1"), ("edge-r", "right", "track-1") });
            var track = bothDoc.ModulesOfType("track")[0];
            Assert.AreEqual(3, StationTrainPose.TrackDoorSides(bothDoc, track, "1", "up"),
                "left + right edges => both banks (mask 3)");

            // Legacy platform edge without cfg.from still binds via ResolveEdgeTrack.
            var legacyDoc = BuildSessionTrackDoc(new[] { ("edge-legacy", "left", "") });
            var legacyEdge = legacyDoc.ModulesOfType("platform-edge")[0];
            var legacyTrack = legacyDoc.ModulesOfType("track")[0];
            Assert.AreEqual("track-1", StationServiceDoors.ResolveEdgeTrack(legacyDoc, legacyEdge, legacyDoc.Lines[0], true));
            Assert.AreEqual(1, StationTrainPose.TrackDoorSides(legacyDoc, legacyTrack, "1", "up"));
        }

        [Test]
        public void DeletedPsdSideKeepsTrainDoorShutWhileNoPsdLineStillOpens() {
            // Helper to build a two-sided platform save with configurable line.psd, edge psds, and direction.
            string MakeSave(string linePsd, string leftPsd, string rightPsd, string dir = "up") {
                var cells = new JArray();
                for (int x = 0; x < 10; x++) {
                    for (int y = -2; y <= 5; y++) {
                        cells.Add(new JObject {
                            ["x"] = x, ["y"] = y, ["z"] = -5, ["fill"] = "solid",
                            ["zone"] = (y < 0 || y >= 3) ? "platform" : "none",
                        });
                    }
                }
                var modules = new JArray {
                    new JObject {
                        ["id"] = "track-1", ["type"] = "track", ["x"] = 0, ["y"] = 0, ["z"] = -5,
                        ["rot"] = 0, ["w"] = 10, ["h"] = 1, ["d"] = 3,
                        ["cfg"] = new JObject { ["line"] = "1", ["dir"] = dir },
                    },
                    new JObject {
                        ["id"] = "edge-left", ["type"] = "platform-edge", ["x"] = 0, ["y"] = 3, ["z"] = -5,
                        ["rot"] = 0, ["w"] = 10, ["h"] = 1, ["d"] = 1,
                        ["cfg"] = new JObject { ["line"] = "1", ["dir"] = dir, ["side"] = "left", ["psd"] = leftPsd, ["from"] = "track-1" },
                    },
                    new JObject {
                        ["id"] = "edge-right", ["type"] = "platform-edge", ["x"] = 0, ["y"] = -1, ["z"] = -5,
                        ["rot"] = 0, ["w"] = 10, ["h"] = 1, ["d"] = 1,
                        ["cfg"] = new JObject { ["line"] = "1", ["dir"] = dir, ["side"] = "right", ["psd"] = rightPsd, ["from"] = "track-1" },
                    },
                };
                var lines = new JArray {
                    new JObject {
                        ["id"] = "1", ["name"] = "Line 1", ["colour"] = "#e3002b",
                        ["stock"] = "A", ["cars"] = 6, ["direction"] = dir, ["psd"] = linePsd,
                    },
                };
                return new JObject {
                    ["format"] = "metro-save", ["formatVersion"] = 1, ["name"] = "DeletedPsdDoorTest",
                    ["city"] = "guangzhou", ["seed"] = 1, ["levelBase"] = 0, ["storeyHeight"] = 5,
                    ["static"] = new JObject { ["cells"] = cells, ["modules"] = modules, ["lines"] = lines },
                }.ToString(Newtonsoft.Json.Formatting.None);
            }

            void AssertCase(string label, string json, int expectedTrackSides, int expectedBankMask,
                bool expectedHasPlatform, int expectedPlatformPoints,
                bool expectLeftService, bool expectRightService) {
                var read = StationDocumentReader.Read(json, new StationSource(label, ""));
                Assert.IsNotNull(read.Document, label + " document");
                var simDoc = StationSessionProjection.Document(read.Document, read.Index);
                var lineFact = simDoc.Lines[0];

                Assert.IsTrue(StationTrainPose.TryBerth(simDoc, lineFact, true, "track-1",
                    StationTrainPose.DefaultScale, out var simBerth, out var fail), label + ": " + fail);
                Assert.AreEqual(expectedTrackSides, simBerth.TrackDoorSides, label + " sim TrackDoorSides");
                Assert.AreEqual(expectedBankMask, simBerth.DoorBankMask, label + " sim DoorBankMask");
                Assert.AreEqual(expectedHasPlatform, simBerth.HasPlatform, label + " sim HasPlatform");

                var trackRec = read.Index.GetModule("track-1");
                Assert.IsTrue(TrainConsistGeometry.TryBerth(read.Document, read.Index, read.Document.Lines[0],
                    trackRec, (float)StationTrainPose.DefaultScale, out var viewBerth, out var vFail), label + ": " + vFail);
                Assert.AreEqual(expectedTrackSides, viewBerth.TrackDoorSides, label + " view TrackDoorSides");
                Assert.AreEqual(expectedBankMask, viewBerth.DoorBankMask, label + " view DoorBankMask");
                Assert.AreEqual(expectedHasPlatform, viewBerth.HasPlatform, label + " view HasPlatform");
                Assert.AreEqual(expectedPlatformPoints, viewBerth.PlatformPoints.Count, label + " view PlatformPoints");

                var graph = StationWalkGraphBuilder.Build(simDoc);
                var slots = StationServiceDoors.ForService(simDoc, graph, "1", "track-1", out _);
                bool hasLeftSlot = false, hasRightSlot = false;
                for (int i = 0; i < slots.Count; i++) {
                    if (slots[i].PlatformId == "edge-left") hasLeftSlot = true;
                    if (slots[i].PlatformId == "edge-right") hasRightSlot = true;
                }
                Assert.AreEqual(expectLeftService, hasLeftSlot, label + " left service doors");
                Assert.AreEqual(expectRightService, hasRightSlot, label + " right service doors");
            }

            // 1. Full-PSD line with right PSD deleted -> only left train doors & service doors open.
            AssertCase("full-right-deleted-up", MakeSave("full", "full", "none", "up"),
                expectedTrackSides: 1, expectedBankMask: 1, expectedHasPlatform: true, expectedPlatformPoints: 1,
                expectLeftService: true, expectRightService: false);

            // 2. Half-PSD line with left PSD deleted -> only right train doors & service doors open.
            AssertCase("half-left-deleted-up", MakeSave("half", "none", "half", "up"),
                expectedTrackSides: 2, expectedBankMask: 2, expectedHasPlatform: true, expectedPlatformPoints: 1,
                expectLeftService: false, expectRightService: true);

            // 3. Down heading flips bank bits: full-PSD line with right PSD deleted -> left track side = bank 2.
            AssertCase("full-right-deleted-down", MakeSave("full", "full", "none", "down"),
                expectedTrackSides: 1, expectedBankMask: 2, expectedHasPlatform: true, expectedPlatformPoints: 1,
                expectLeftService: true, expectRightService: false);

            // 4. Full-PSD line with BOTH PSDs deleted -> neither side opens.
            AssertCase("full-both-deleted", MakeSave("full", "none", "none", "up"),
                expectedTrackSides: 0, expectedBankMask: 0, expectedHasPlatform: false, expectedPlatformPoints: 0,
                expectLeftService: false, expectRightService: false);

            // 5. No-PSD line ("none") -> bare edges ("none") are NOT deleted PSDs, so both sides open.
            AssertCase("no-psd-line-both-open", MakeSave("none", "none", "none", "up"),
                expectedTrackSides: 3, expectedBankMask: 3, expectedHasPlatform: true, expectedPlatformPoints: 2,
                expectLeftService: true, expectRightService: true);
        }

        [Test]
        public void TrainDoorRigMovesZeroOneOrBothBanksIndependently() {
            var root = new GameObject("both-bank-rig-test");
            cleanup.Add(root);

            var leafL0 = new GameObject("Door0");
            leafL0.transform.SetParent(root.transform, false);
            leafL0.transform.localPosition = new Vector3(-0.35f, 0f, -1.4f);
            var leafL1 = new GameObject("Door1");
            leafL1.transform.SetParent(root.transform, false);
            leafL1.transform.localPosition = new Vector3(+0.35f, 0f, -1.4f);

            var leafR0 = new GameObject("Door2");
            leafR0.transform.SetParent(root.transform, false);
            leafR0.transform.localPosition = new Vector3(-0.35f, 0f, +1.4f);
            var leafR1 = new GameObject("Door3");
            leafR1.transform.SetParent(root.transform, false);
            leafR1.transform.localPosition = new Vector3(+0.35f, 0f, +1.4f);

            var rig = new TrainDoorRig(root, TrainDoorRig.Anchors.FromScale(1f), platformBank: 1);
            Assert.AreEqual(2, rig.Banks, "two opposing banks detected");

            // Zero banks: neither side moves.
            rig.SetActiveBankMask(0);
            rig.ApplyMask(1f);
            Assert.AreEqual(0f, rig.Plus, 1e-4f);
            Assert.AreEqual(0f, rig.Minus, 1e-4f);

            // Single bank (bit 0 = plus): only plus bank moves.
            rig.SetActiveBankMask(1);
            rig.ApplyMask(1f);
            Assert.AreEqual(1f, rig.Plus, 1e-4f);
            Assert.AreEqual(0f, rig.Minus, 1e-4f);
            Assert.AreEqual(0f, rig.InactiveFraction, 1e-4f);

            // Both banks (mask 3): both sides move together and InactiveFraction stays 0.
            rig.SetActiveBankMask(3);
            rig.ApplyMask(1f);
            Assert.AreEqual(1f, rig.Plus, 1e-4f);
            Assert.AreEqual(1f, rig.Minus, 1e-4f);
            Assert.AreEqual(0f, rig.InactiveFraction, 1e-4f);
        }

        /* ---------------------------------------- 5B: 5 m catenary & PSD vinyl */

        [Test]
        public void FiveMetreCatenaryMatchesContactHeightRigidAndOpenGantryProfiles() {
            float contact = StationRailGeometry.TrainContactWireZ(StationRailGeometry.DefaultScale);
            Assert.AreEqual(3.903f, contact, 1e-3f, "5 m contact wire centre at scale 0.98");
            Assert.AreEqual(3.891f, contact - StationRailGeometry.ContactWireRadius, 1e-3f, "wire underside meets pantograph carbon");

            // Rigid overhead under cover / tunnel fits in <= 4.0 m recess and reaches both seams.
            foreach (bool tunnel in new[] { false, true }) {
                var rigid = RailRunGeometry.Build(16f, 4f, StationRailGeometry.DefaultScale, -1, catenary: true,
                    bridge: null, catenaryOptions: new RailCatenaryOptions { Tunnel = tunnel, CeilingZ = 4f });
                Assert.IsTrue(rigid.RigidCatenary);
                Assert.AreEqual(0, rigid.GantryMastCount);
                Assert.AreEqual(0, rigid.MessengerSpanCount);
                Assert.Greater(rigid.Copper.VertexCount, 0, "copper contact wire emitted");
                float minX = rigid.Copper.Vertices.Min(v => v.x);
                float maxX = rigid.Copper.Vertices.Max(v => v.x);
                float minY = rigid.Copper.Vertices.Min(v => v.y);
                Assert.AreEqual(-0.5f, minX, 1e-3f, "wire starts at -0.5 module seam");
                Assert.AreEqual(15.5f, maxX, 1e-3f, "wire ends at w - 0.5 module seam");
                Assert.AreEqual(3.891f, minY, 2e-3f, "copper underside at 3.891 m");
                Assert.LessOrEqual(rigid.Steel.Vertices.Max(v => v.y), 4.0f + 1e-3f, "rigid assembly stays below 4 m ceiling");
                Assert.IsFalse(rigid.Notes.Any(n => n.Contains("simplified gantry")), "no simplified gantry placeholder");
            }

            // Open gantry on bridge builds masts, sagging messenger spans, droppers, and seam joins.
            var gantry = RailRunGeometry.Build(24f, 3f, StationRailGeometry.DefaultScale, -1, catenary: true,
                bridge: new RailBridgeOptions { Railing = "railing", VehicleWidth = 2.8f },
                catenaryOptions: new RailCatenaryOptions { Style = "gantry", VehicleWidth = 2.8f, CeilingZ = 5f });
            Assert.IsFalse(gantry.RigidCatenary);
            Assert.GreaterOrEqual(gantry.GantryMastCount, 3, "24 m bridge gantry has >= 3 masts");
            Assert.GreaterOrEqual(gantry.MessengerSpanCount, 3, "sagging messenger spans emitted");
            Assert.GreaterOrEqual(gantry.DropperCount, 8, "droppers emitted across spans");
            Assert.Greater(gantry.Copper.VertexCount, 0);
            Assert.IsFalse(gantry.Notes.Any(n => n.Contains("simplified gantry")));
        }

        [Test]
        public void PsdEmitsYellowSafetyLineOnAllModesAndPrintedVinylOnBothDoorHeights() {
            var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            var palette = new OpeningPalette(shader);
            var root = new GameObject("psd-vinyl-test");
            cleanup.Add(root);

            foreach (string mode in new[] { "full", "half", "none" }) {
                var read = ReadTrackDocument(new[] { ("edge-" + mode, "left", "track-1") }, psdMode: mode);
                var set = new OpeningModuleSet();
                OpeningModuleViews.BuildAll(read.Document.Modules, read.Index, null, root.transform, palette, set, null, null);
                Assert.IsTrue(set.TryGet("edge-" + mode, out var view), "built " + mode);
                Assert.IsNotNull(view.Part("platform-yellow-line"), mode + " must draw platform-yellow-line");
                if (mode != "none") {
                    Assert.IsFalse((view.Diagnostic ?? "").Contains("decals-unported"),
                        mode + " PSD must not report decals-unported: " + view.Diagnostic);
                    Assert.IsTrue(view.Decals.Any(d => d.Kind == PsdHeaderKind.FixedBand && d.RepeatU > 0f), "fixed-band decal");
                    Assert.IsTrue(view.Decals.Any(d => d.Kind == PsdHeaderKind.DoorBand && d.Node != null), "door-band decal");
                    Assert.IsTrue(view.Decals.Any(d => d.Kind == PsdHeaderKind.DoorWarning && d.Transparent), "door-warning decal");
                    Assert.IsTrue(view.Decals.Any(d => d.Kind == PsdHeaderKind.DoorArrowLeft && d.Transparent), "door-arrow-left decal");
                    Assert.IsTrue(view.Decals.Any(d => d.Kind == PsdHeaderKind.DoorArrowRight && d.Transparent), "door-arrow-right decal");
                    var doorBand = view.Decals.First(d => d.Kind == PsdHeaderKind.DoorBand);
                    Assert.IsTrue(doorBand.Node.parent != null && doorBand.Node.parent.name.StartsWith("psd-leaf-", StringComparison.Ordinal),
                        "door-band must be parented to a moving leaf");
                    Assert.GreaterOrEqual(Mathf.Abs(doorBand.Node.localPosition.z), 0.0105f,
                        "leaf decal sits proud of the 0.02 m glass thickness");
                } else {
                    Assert.IsEmpty(view.Decals, "there is no glass on the bare platform edge");
                }
            }
            palette.Release();
        }

        /* ---------------------------------------- 5C: contact-shadow blobs */

        [Test]
        public void ContactShadowsRespectEligibilityVisibilityAndUnpickability() {
            var read = ReadContactShadowDocument();
            var index = read.Index;

            // Eligibility rules match SceneSystem.ts:blobRadius + ceiling/wall exclusion.
            Assert.IsTrue(StationContactShadowRules.IsEligible(index.GetModule("bench-1")));
            Assert.IsTrue(StationContactShadowRules.IsEligible(index.GetModule("gate-1")));
            Assert.IsTrue(StationContactShadowRules.IsEligible(index.GetModule("tree-1")));
            Assert.IsFalse(StationContactShadowRules.IsEligible(index.GetModule("fence-1")));
            Assert.IsFalse(StationContactShadowRules.IsEligible(index.GetModule("tactile-1")));
            Assert.IsFalse(StationContactShadowRules.IsEligible(index.GetModule("sign-1")));

            // Build world with ContactShadowRenderer and verify batching + visibility + unpickable.
            var worldRoot = new GameObject("contact-shadow-world");
            cleanup.Add(worldRoot);
            var renderer = new StationContactShadowRenderer();
            var world = new StationWorldView(worldRoot.transform, "shadows", new IStationViewRenderer[] { renderer });
            world.Build(read.Document, read.Index);

            var shadowRecords = world.Records.Where(r => r.Role == StationContactShadowRenderer.RoleName).ToList();
            Assert.AreEqual(2, shadowRecords.Count, "two storey/grade buckets (-5 and 0 grade)");
            var allSourceIds = shadowRecords.SelectMany(r => r.SourceIds).ToList();
            CollectionAssert.Contains(allSourceIds, "bench-1");
            CollectionAssert.Contains(allSourceIds, "gate-1");
            CollectionAssert.Contains(allSourceIds, "tree-1");
            CollectionAssert.DoesNotContain(allSourceIds, "fence-1");
            CollectionAssert.DoesNotContain(allSourceIds, "tactile-1");

            // Visibility uses target.LevelZs[0] (not rounded WorldBounds.center.z) and is unpickable.
            var visibility = new StationVisibilityRegistry();
            StationViewFeature.RegisterWorld(visibility, world);
            visibility.State.ActiveLevel = -5;
            visibility.State.Cutaway = false;
            visibility.State.HideUi = false;
            visibility.Apply();

            var subTarget = shadowRecords.First(r => r.LevelBands[0] == -5).View.GetComponent<StationVisibilityTarget>();
            var gradeTarget = shadowRecords.First(r => r.LevelBands[0] == 0).View.GetComponent<StationVisibilityTarget>();
            Assert.IsNotNull(subTarget);
            Assert.IsTrue(subTarget.ContactShadow);
            Assert.AreEqual(StationDrawMode.Base, visibility.Decide(subTarget), "active storey shadow is visible");
            Assert.AreEqual(StationDrawMode.Hidden, visibility.Decide(gradeTarget), "inactive storey shadow is hidden");
            Assert.IsFalse(visibility.IsTargetPickable(subTarget), "contact shadows are never pickable");

            // Cutaway shows shadows on all kept storeys.
            visibility.State.Cutaway = true;
            visibility.Apply();
            Assert.AreEqual(StationDrawMode.Base, visibility.Decide(gradeTarget), "cutaway reveals kept-storey shadow");

            world.Dispose();
            renderer.Release();
        }

        [Test]
        public void VirtualExitAndGuidepostContactShadowsFitPylonFootAcrossCitiesAndLocalEdits() {
            var catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "RuntimeCatalogue asset must load in EditMode");
            var shader = StationFinishLibrary.FindShader();

            StationBox FindShadowBox(StationWorldView world, string moduleId) {
                foreach (var rec in world.Records) {
                    if (rec == null || rec.Role != StationContactShadowRenderer.RoleName ||
                        rec.SourceIds == null || rec.SourceBounds == null) continue;
                    int idx = Array.IndexOf(rec.SourceIds, moduleId);
                    if (idx >= 0 && idx < rec.SourceBounds.Length) return rec.SourceBounds[idx];
                }
                Assert.Fail("missing contact shadow for " + moduleId);
                return default;
            }

            string MakeSave(string city, JArray modules) {
                var cells = new JArray();
                for (int x = 0; x < 10; x++) {
                    for (int y = 0; y < 10; y++) {
                        cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                    }
                }
                return new JObject {
                    ["format"] = "metro-save",
                    ["formatVersion"] = 1,
                    ["name"] = "Virtual Exit Shadow Test",
                    ["cityStyle"] = city,
                    ["levelBase"] = 0,
                    ["storeyHeight"] = 5,
                    ["static"] = new JObject { ["cells"] = cells, ["modules"] = modules, ["lines"] = new JArray() },
                }.ToString(Newtonsoft.Json.Formatting.None);
            }

            // Initial staged inactive Build across Guangzhou, Chongqing (1.58 m overhead banner), and Nanjing (asymmetric plinth).
            var expectations = new (string city, int rot, float w, float d)[] {
                ("guangzhou", 0, .509f, .646f),
                ("guangzhou", 1, .646f, .509f),
                ("chongqing", 0, .560f, .560f),
                ("nanjing", 0, 1.110f, .630f),
                ("nanjing", 1, .630f, 1.110f),
            };
            foreach (var (city, rot, expectedW, expectedD) in expectations) {
                var modules = new JArray {
                    new JObject {
                        ["id"] = "vexit-1", ["type"] = "exit", ["x"] = 3, ["y"] = 4, ["z"] = 0, ["rot"] = rot,
                        ["cfg"] = new JObject { ["name"] = "A", ["style"] = "virtual", ["open"] = true, ["inRate"] = 900 },
                    },
                    new JObject {
                        ["id"] = "guide-1", ["type"] = "guidepost", ["x"] = 6, ["y"] = 4, ["z"] = 0, ["rot"] = rot,
                        ["cfg"] = new JObject { ["exitId"] = "vexit-1" },
                    },
                };
                var read = StationDocumentReader.Read(MakeSave(city, modules), StationSource.None);
                var vMod = read.Index.GetModule("vexit-1");
                Assert.AreEqual(StationContactShadowRules.BlobRadius("guidepost"), StationContactShadowRules.BlobRadius(vMod),
                    "virtual exit uses guidepost fallback radius, not 1.5 head-house radius");

                var worldRoot = new GameObject("vexit-shadow-" + city + "-" + rot);
                cleanup.Add(worldRoot);
                var street = new StationStreetModuleRenderer();
                var shadows = new StationContactShadowRenderer();
                var world = new StationWorldView(worldRoot.transform, "vexit-shadow",
                    new IStationViewRenderer[] { street, shadows },
                    new StationViewAssets { Catalogue = catalogue, Shader = shader });
                world.Build(read.Document, read.Index);

                var vBox = FindShadowBox(world, "vexit-1");
                var gBox = FindShadowBox(world, "guide-1");
                float vw = (float)(vBox.X1 - vBox.X0);
                float vd = (float)(vBox.Y1 - vBox.Y0);
                float gw = (float)(gBox.X1 - gBox.X0);
                float gd = (float)(gBox.Y1 - gBox.Y0);
                Assert.AreEqual(expectedW, vw, .04f, $"{city} rot {rot}: virtual exit shadow width");
                Assert.AreEqual(expectedD, vd, .04f, $"{city} rot {rot}: virtual exit shadow depth");
                Assert.AreEqual(gw, vw, 1e-3f, $"{city} rot {rot}: virtual exit matches guidepost width");
                Assert.AreEqual(gd, vd, 1e-3f, $"{city} rot {rot}: virtual exit matches guidepost depth");

                world.Dispose();
                street.Release();
                shadows.Release();
            }

            // Local delta placement + city switch must also compute foot-fitted shadows from newly committed views.
            var initialRead = StationDocumentReader.Read(MakeSave("guangzhou", new JArray()), StationSource.None);
            var liveRoot = new GameObject("vexit-shadow-local");
            cleanup.Add(liveRoot);
            var liveStreet = new StationStreetModuleRenderer();
            var liveShadows = new StationContactShadowRenderer();
            var liveWorld = new StationWorldView(liveRoot.transform, "vexit-local",
                new IStationViewRenderer[] { liveStreet, liveShadows },
                new StationViewAssets { Catalogue = catalogue, Shader = shader });
            liveWorld.Build(initialRead.Document, initialRead.Index);
            liveWorld.Activate();

            var placedModules = new JArray {
                new JObject {
                    ["id"] = "vexit-new", ["type"] = "exit", ["x"] = 4, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["name"] = "B", ["style"] = "virtual", ["open"] = true, ["inRate"] = 900 },
                },
            };
            var placedRead = StationDocumentReader.Read(MakeSave("guangzhou", placedModules), StationSource.None);
            var addDelta = new StationIndexDelta();
            addDelta.ChangedModules.Add(placedRead.Index.GetModule("vexit-new"));
            var addStage = liveWorld.StageLocalWorld(placedRead.Document, placedRead.Index, addDelta);
            Assert.IsNotNull(addStage, "virtual exit placement stays local");
            liveWorld.CommitLocalWorld(addStage);
            var placedBox = FindShadowBox(liveWorld, "vexit-new");
            Assert.AreEqual(.509f, (float)(placedBox.X1 - placedBox.X0), .04f, "locally placed Guangzhou virtual exit width");
            Assert.AreEqual(.646f, (float)(placedBox.Y1 - placedBox.Y0), .04f, "locally placed Guangzhou virtual exit depth");

            var nanjingRead = StationDocumentReader.Read(MakeSave("nanjing", placedModules), StationSource.None);
            var cityStage = liveWorld.StageLocalWorld(nanjingRead.Document, nanjingRead.Index, new StationIndexDelta());
            Assert.IsNotNull(cityStage, "city switch stays local");
            liveWorld.CommitLocalWorld(cityStage);
            var nanjingBox = FindShadowBox(liveWorld, "vexit-new");
            Assert.AreEqual(1.110f, (float)(nanjingBox.X1 - nanjingBox.X0), .04f, "city switch updates shadow width to Nanjing plinth");
            Assert.AreEqual(.630f, (float)(nanjingBox.Y1 - nanjingBox.Y0), .04f, "city switch updates shadow depth to Nanjing plinth");

            liveWorld.Dispose();
            liveStreet.Release();
            liveShadows.Release();
        }

        [Test]
        public void PillarAndEquipmentShadowsUseExactBuildTimeTopDownProjection() {
            var catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "RuntimeCatalogue asset must load in EditMode");
            var shader = StationFinishLibrary.FindShader();

            StationBox FindShadowBox(StationWorldView world, string moduleId) {
                foreach (var rec in world.Records) {
                    if (rec == null || rec.Role != StationContactShadowRenderer.RoleName ||
                        rec.SourceIds == null || rec.SourceBounds == null) continue;
                    int idx = Array.IndexOf(rec.SourceIds, moduleId);
                    if (idx >= 0 && idx < rec.SourceBounds.Length) return rec.SourceBounds[idx];
                }
                Assert.Fail("missing contact shadow for " + moduleId);
                return default;
            }

            string MakeSave(JArray modules) {
                var cells = new JArray();
                for (int x = 0; x < 24; x++) {
                    for (int y = 0; y < 12; y++) {
                        cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                    }
                }
                return new JObject {
                    ["format"] = "metro-save",
                    ["formatVersion"] = 1,
                    ["name"] = "Centralized Shadow Projection Test",
                    ["cityStyle"] = "guangzhou",
                    ["levelBase"] = 0,
                    ["storeyHeight"] = 5,
                    ["static"] = new JObject { ["cells"] = cells, ["modules"] = modules, ["lines"] = new JArray() },
                }.ToString(Newtonsoft.Json.Formatting.None);
            }

            var modules = new JArray();
            // All 9 slim pillar in-cell positions + thick pillar.
            for (int rot = 0; rot < 9; rot++) {
                modules.Add(new JObject {
                    ["id"] = "slim-" + rot, ["type"] = "pillar", ["x"] = rot * 2, ["y"] = 2, ["z"] = 0, ["rot"] = rot,
                    ["cfg"] = new JObject { ["size"] = "slim", ["height"] = rot % 2 == 0 ? 5 : 3 },
                });
            }
            modules.Add(new JObject {
                ["id"] = "thick-0", ["type"] = "pillar", ["x"] = 20, ["y"] = 2, ["z"] = 0, ["rot"] = 0,
                ["cfg"] = new JObject { ["size"] = "thick", ["height"] = 5 },
            });
            // Post-mounted hanger (wide 5 m overhead bar, compact 0.36 m base centered on middle block).
            modules.Add(new JObject {
                ["id"] = "hanger-post", ["type"] = "hanger", ["x"] = 2, ["y"] = 6, ["z"] = 0, ["w"] = 5, ["rot"] = 0,
                ["cfg"] = new JObject { ["mount"] = "post" },
            });
            // Compacted fare gates across rotations.
            for (int rot = 0; rot < 4; rot++) {
                modules.Add(new JObject {
                    ["id"] = "gate-" + rot, ["type"] = "gate", ["x"] = 2 + rot * 2, ["y"] = 8, ["z"] = 0, ["rot"] = rot,
                    ["cfg"] = new JObject { ["dir"] = "in", ["door"] = "lane", ["variant"] = rot % 2 == 0 ? "old" : "new" },
                });
            }
            // Compact unbatched furniture (< 3 of each): office chair, bin, compact extinguisher, metal detector.
            modules.Add(new JObject {
                ["id"] = "office-chair", ["type"] = "bench", ["x"] = 12, ["y"] = 8, ["z"] = 0, ["w"] = 1, ["rot"] = 0,
                ["cfg"] = new JObject { ["variant"] = "office-1" },
            });
            modules.Add(new JObject {
                ["id"] = "ext-compact", ["type"] = "extinguisher", ["x"] = 14, ["y"] = 8, ["z"] = 0, ["rot"] = 0,
                ["cfg"] = new JObject { ["variant"] = "compact" },
            });
            // Batched (>= 3) cctv-post instances must use their 0.38 m base foot, not the overhanging camera arm.
            for (int i = 0; i < 4; i++) {
                modules.Add(new JObject {
                    ["id"] = "cctv-post-" + i, ["type"] = "cctv", ["x"] = 16 + i, ["y"] = 8, ["z"] = 0, ["rot"] = 0,
                    ["cfg"] = new JObject { ["variant"] = "post" },
                });
            }

            var read = StationDocumentReader.Read(MakeSave(modules), StationSource.None);
            var worldRoot = new GameObject("centralized-shadow-world");
            cleanup.Add(worldRoot);
            var openings = new OpeningModuleRenderer();
            var equip = new StationEquipmentModuleRenderer();
            var structures = new StationStructureModuleRenderer();
            var shadows = new StationContactShadowRenderer();
            var world = new StationWorldView(worldRoot.transform, "centralized-shadows",
                new IStationViewRenderer[] { openings, equip, structures, shadows },
                new StationViewAssets { Catalogue = catalogue, Shader = shader });
            world.Build(read.Document, read.Index);

            // Verify all 9 slim pillar spots project exact 0.30 + 0.12 = 0.42 m centered on pillarOffset.
            for (int rot = 0; rot < 9; rot++) {
                var mod = read.Index.GetModule("slim-" + rot);
                var offset = StationStructureGeometry.PillarOffset(mod.Facts);
                var box = FindShadowBox(world, "slim-" + rot);
                Assert.AreEqual(mod.X + .5f + offset.x, (float)(box.X0 + box.X1) * .5f, 1e-3f, $"slim-{rot} cx");
                Assert.AreEqual(mod.Y + .5f + offset.y, (float)(box.Y0 + box.Y1) * .5f, 1e-3f, $"slim-{rot} cy");
                Assert.AreEqual(.42f, (float)(box.X1 - box.X0), 1e-3f, $"slim-{rot} width");
                Assert.AreEqual(.42f, (float)(box.Y1 - box.Y0), 1e-3f, $"slim-{rot} depth");
            }

            // Thick pillar: 1.00 + 0.12 = 1.12 m centered in cell.
            var thickBox = FindShadowBox(world, "thick-0");
            Assert.AreEqual(20.5f, (float)(thickBox.X0 + thickBox.X1) * .5f, 1e-3f, "thick cx");
            Assert.AreEqual(2.5f, (float)(thickBox.Y0 + thickBox.Y1) * .5f, 1e-3f, "thick cy");
            Assert.AreEqual(1.12f, (float)(thickBox.X1 - thickBox.X0), .01f, "thick width");
            Assert.AreEqual(1.12f, (float)(thickBox.Y1 - thickBox.Y0), .01f, "thick depth");

            // Post-mounted hanger (5 m bar) uses compact 0.36 + 0.35 = 0.71 m post base on middle block (x=4), never 5 m bar.
            var hangerBox = FindShadowBox(world, "hanger-post");
            Assert.AreEqual(.71f, (float)(hangerBox.X1 - hangerBox.X0), .02f, "hanger-post base width");
            Assert.AreEqual(.71f, (float)(hangerBox.Y1 - hangerBox.Y0), .02f, "hanger-post base depth");
            Assert.AreEqual(2.5f + 2f, (float)(hangerBox.X0 + hangerBox.X1) * .5f, .02f, "hanger-post base cx");
            Assert.AreEqual(6.5f + StationStructureGeometry.HangerPostOffset, (float)(hangerBox.Y0 + hangerBox.Y1) * .5f, .02f, "hanger-post base cy");

            // Compacted gates retain their offset plinth projection across rotations.
            var gateOffsets = new (float dx, float dy, float w, float d)[] {
                (-.35f, 0f, .404f, 1.556f),
                (0f, -.35f, 1.556f, .404f),
                (.35f, 0f, .404f, 1.556f),
                (0f, .35f, 1.556f, .404f),
            };
            for (int rot = 0; rot < 4; rot++) {
                var mod = read.Index.GetModule("gate-" + rot);
                var box = FindShadowBox(world, "gate-" + rot);
                Assert.AreEqual(mod.X + .5f + gateOffsets[rot].dx, (float)(box.X0 + box.X1) * .5f, .03f, $"gate-{rot} cx");
                Assert.AreEqual(mod.Y + .5f + gateOffsets[rot].dy, (float)(box.Y0 + box.Y1) * .5f, .03f, $"gate-{rot} cy");
                Assert.AreEqual(gateOffsets[rot].w, (float)(box.X1 - box.X0), .04f, $"gate-{rot} width");
                Assert.AreEqual(gateOffsets[rot].d, (float)(box.Y1 - box.Y0), .04f, $"gate-{rot} depth");
            }

            // Compact unbatched chair & extinguisher use exact tight top-down projection (not 0.992 m fallback).
            var chairBox = FindShadowBox(world, "office-chair");
            Assert.Less((float)(chairBox.X1 - chairBox.X0), .65f, "office chair shadow fits ~0.42 m chair, not 1 m fallback");
            Assert.Less((float)(chairBox.Y1 - chairBox.Y0), .65f, "office chair shadow depth fits ~0.40 m chair");
            var extBox = FindShadowBox(world, "ext-compact");
            Assert.AreEqual(.62f, (float)(extBox.X1 - extBox.X0), .04f, "compact extinguisher width = 0.50 + 0.12");
            Assert.AreEqual(.46f, (float)(extBox.Y1 - extBox.Y0), .04f, "compact extinguisher depth = 0.34 + 0.12");

            // GPU-instanced cctv-post batch uses its 0.38 + 0.35 = 0.73 m post base foot.
            var cctvBox = FindShadowBox(world, "cctv-post-0");
            Assert.AreEqual(.73f, (float)(cctvBox.X1 - cctvBox.X0), .03f, "batched cctv-post base width");
            Assert.AreEqual(.73f, (float)(cctvBox.Y1 - cctvBox.Y0), .03f, "batched cctv-post base depth");

            world.Dispose();
            openings.Release();
            equip.Release();
            structures.Release();
            shadows.Release();
        }

        [Test]
        public void LightSourceAwareShadowsAlignWithSunAndCeilingFixturesAndReactToLocalEdits() {
            // 1. Boosted Linear-calibrated shadow textures & light-aware shader wiring.
            var eqTex = StationContactShadowAssets.EquipmentTexture();
            var eqPixels = eqTex.GetPixels32();
            byte eqPeak = 0;
            for (int i = 0; i < eqPixels.Length; i++) if (eqPixels[i].a > eqPeak) eqPeak = eqPixels[i].a;
            Assert.GreaterOrEqual(eqPeak, (byte)165, "contact shadow peak alpha boosted for Unity Linear blending");
            Assert.AreEqual((byte)0, eqPixels[0].a, "contact shadow quad corners stay fully transparent");

            var castTex = StationContactShadowAssets.DirectionalCastTexture();
            var castPixels = castTex.GetPixels32();
            byte castPeak = 0;
            for (int i = 0; i < castPixels.Length; i++) if (castPixels[i].a > castPeak) castPeak = castPixels[i].a;
            Assert.GreaterOrEqual(castPeak, (byte)115, "directional cast penumbra texture has visible base intensity");
            Assert.Less(castPixels[63 * 64 + 32].a, (byte)12, "directional cast fades smoothly to zero at its far tip");

            var shadowShader = StationContactShadowAssets.FindContactShadowShader();
            Assert.IsNotNull(shadowShader, "Metro/Station Contact Shadow shader must load from Resources");
            Assert.AreEqual(StationContactShadowAssets.ContactShadowShaderName, shadowShader.name);

            var contactMat = StationContactShadowAssets.CreateMaterial(eqTex, "test-contact", isCastPass: false);
            var castMat = StationContactShadowAssets.CreateMaterial(castTex, "test-cast", isCastPass: true);
            Assert.IsNotNull(contactMat);
            Assert.IsNotNull(castMat);
            Assert.AreEqual(shadowShader, contactMat.shader, "contact pass uses light-aware shader");
            Assert.AreEqual(shadowShader, castMat.shader, "cast pass uses light-aware shader");
            Assert.AreEqual(0f, contactMat.GetVector("_LightResponse").z, 1e-3f, "contact pass marks isCast=0");
            Assert.AreEqual(1f, castMat.GetVector("_LightResponse").z, 1e-3f, "cast pass marks isCast=1");
            Assert.GreaterOrEqual(contactMat.GetColor("_BaseColor").a, .92f, "contact opacity boosted");
            UnityEngine.Object.DestroyImmediate(contactMat);
            UnityEngine.Object.DestroyImmediate(castMat);

            // 2. Build test document with outdoor (z=0) and underground (z=-5) slim pillars + roof cover.
            string MakeLightSave(JArray modules) {
                var cells = new JArray();
                for (int x = 0; x < 24; x++) {
                    for (int y = 0; y < 12; y++) {
                        cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = -5, ["fill"] = "solid" });
                        cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                    }
                }
                return new JObject {
                    ["format"] = "metro-save",
                    ["formatVersion"] = 1,
                    ["name"] = "Light-Aware Shadow Test",
                    ["cityStyle"] = "guangzhou",
                    ["levelBase"] = 0,
                    ["storeyHeight"] = 5,
                    ["static"] = new JObject { ["cells"] = cells, ["modules"] = modules, ["lines"] = new JArray() },
                }.ToString(Newtonsoft.Json.Formatting.None);
            }

            JObject MakeSlimPillar(string id, int x, int y, int z) => new JObject {
                ["id"] = id, ["type"] = "pillar", ["x"] = x, ["y"] = y, ["z"] = z, ["rot"] = 0,
                ["cfg"] = new JObject { ["size"] = "slim", ["height"] = 5 },
            };
            JObject MakeLight(string id, int x, int y, int z) => new JObject {
                ["id"] = id, ["type"] = "light", ["x"] = x, ["y"] = y, ["z"] = z, ["rot"] = 0,
                ["cfg"] = new JObject { ["variant"] = "round" },
            };

            var catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "RuntimeCatalogue asset must load in EditMode");
            var shader = StationFinishLibrary.FindShader();

            var baseModules = new JArray {
                MakeSlimPillar("out-pillar", 4, 4, 0),
                MakeSlimPillar("ug-pillar", 10, 5, -5),
            };
            var baseRead = StationDocumentReader.Read(MakeLightSave(baseModules), StationSource.None);
            Assert.IsNotNull(baseRead.Document);

            var root = new GameObject("light-shadow-test-root");
            cleanup.Add(root);
            var structures = new StationStructureModuleRenderer();
            var shadows = new StationContactShadowRenderer();
            var world = new StationWorldView(root.transform, "light-shadow-test",
                new IStationViewRenderer[] { structures, shadows },
                new StationViewAssets { Catalogue = catalogue, Shader = shader });
            world.Build(baseRead.Document, baseRead.Index);
            world.Activate();

            // 2a. Explicit sun direction test: outdoor pillar aligns with KeyDirection, then rotates when sun moves.
            var keyField = StationContactShadowLightField.Build(
                baseRead.Index,
                sunWorldForwardOverride: StationRenderRig.KeyDirection,
                sunIntensityOverride: StationRenderRig.KeyIntensity);
            var outMod = baseRead.Index.GetModule("out-pillar");
            var keyRes = StationContactShadowManager.ComputeShadow(outMod, world, keyField);
            Assert.IsTrue(keyRes.HasCast, "open-sky outdoor pillar casts a directional sun shadow");
            Assert.IsFalse(keyRes.LightSample.Covered, "open-sky pillar is uncovered");
            var expectedKeyDocDir = new Vector2(StationRenderRig.KeyDirection.x, StationRenderRig.KeyDirection.z).normalized;
            Assert.Greater(Vector2.Dot(keyRes.LightSample.CastDirection, expectedKeyDocDir), .99f,
                "outdoor cast direction matches KeyDirection horizontal projection");

            var keyContactDoc = StationCoordinates.WorldToDocument(keyRes.ContactMatrix.MultiplyPoint3x4(Vector3.zero));
            var keyCastDoc = StationCoordinates.WorldToDocument(keyRes.CastMatrix.MultiplyPoint3x4(Vector3.zero));
            var keyOffsetDir = new Vector2(keyCastDoc.x - keyContactDoc.x, keyCastDoc.y - keyContactDoc.y).normalized;
            Assert.Greater(Vector2.Dot(keyOffsetDir, expectedKeyDocDir), .99f,
                "cast quad center shifts away from sun along CastDirection");

            var eastSunField = StationContactShadowLightField.Build(
                baseRead.Index,
                sunWorldForwardOverride: new Vector3(.6f, -.8f, 0f),
                sunIntensityOverride: StationRenderRig.KeyIntensity);
            var eastSunRes = StationContactShadowManager.ComputeShadow(outMod, world, eastSunField);
            Assert.IsTrue(eastSunRes.HasCast);
            Assert.Greater(Vector2.Dot(eastSunRes.LightSample.CastDirection, Vector2.right), .99f,
                "rotating directional sun rotates cast shadow immediately");

            // 2b. Underground unlit pillar has no directional cast and zero fixture illumination.
            var ugMod = baseRead.Index.GetModule("ug-pillar");
            var ugUnlitRes = StationContactShadowManager.ComputeShadow(ugMod, world, keyField);
            Assert.IsTrue(ugUnlitRes.LightSample.Covered, "underground pillar is covered");
            Assert.AreEqual(0f, ugUnlitRes.LightSample.Illumination, 1e-4f, "unlit underground pillar has 0 fixture light");
            Assert.IsFalse(ugUnlitRes.HasCast, "unlit underground pillar casts no fake outdoor sun shadow");

            // 2c. Live renderer initially emits dual contact+cast batches for outdoor bucket, single record per bucket.
            var shadowRecords = world.Records.Where(r => r.Role == StationContactShadowRenderer.RoleName).ToList();
            Assert.AreEqual(2, shadowRecords.Count, "1 StationViewRecord per (band, grade) bucket even with cast child batch");
            var outdoorBucket = shadowRecords.First(r => r.GradeOwned);
            var outdoorBatches = outdoorBucket.View.GetComponentsInChildren<StationInstancedSurfaceBatch>(true);
            Assert.AreEqual(2, outdoorBatches.Length, "outdoor bucket has both contact AO and directional cast batches");
            Assert.IsTrue(shadows.TryGetShadowEntry(world, "ug-pillar", out var ugContact0, out bool ugHasCast0, out _));
            Assert.IsFalse(ugHasCast0, "unlit underground pillar starts without directional cast");

            // 3. Local delta: adding a ceiling light to the east (+x) of the underground pillar immediately
            // updates its shadow to cast west (-x).
            var eastLightModules = (JArray)baseModules.DeepClone();
            eastLightModules.Add(MakeLight("ug-light-east", 13, 5, -5));
            var eastRead = StationDocumentReader.Read(MakeLightSave(eastLightModules), StationSource.None);
            Assert.IsNotNull(eastRead.Document);
            var addLightDelta = new StationIndexDelta();
            addLightDelta.ChangedModules.Add(eastRead.Index.GetModule("ug-light-east"));
            var addLightStage = world.StageLocalWorld(eastRead.Document, eastRead.Index, addLightDelta);
            Assert.IsNotNull(addLightStage, "adding a ceiling light updates shadows via local delta");
            world.CommitLocalWorld(addLightStage);

            Assert.IsTrue(shadows.TryGetShadowEntry(world, "ug-pillar", out var ugContactEast, out bool ugHasCastEast, out var ugCastEast));
            Assert.IsTrue(ugHasCastEast, "east ceiling light creates a directional cast on nearby underground pillar");
            var ugContactDoc = StationCoordinates.WorldToDocument(ugContactEast.MultiplyPoint3x4(Vector3.zero));
            var ugCastDoc = StationCoordinates.WorldToDocument(ugCastEast.MultiplyPoint3x4(Vector3.zero));
            Assert.Less(ugCastDoc.x, ugContactDoc.x - .08f, "east ceiling light casts shadow toward -X (west)");
            Assert.Less(Mathf.Abs(ugCastDoc.y - ugContactDoc.y), .05f, "aligned east lamp has zero Y skew");

            // 4. Adding a symmetric ceiling light to the west (-x) cancels horizontal directional bias while staying lit.
            var symModules = (JArray)eastLightModules.DeepClone();
            symModules.Add(MakeLight("ug-light-west", 7, 5, -5));
            var symRead = StationDocumentReader.Read(MakeLightSave(symModules), StationSource.None);
            Assert.IsNotNull(symRead.Document);
            var symField = StationContactShadowLightField.Build(symRead.Index);
            var symRes = StationContactShadowManager.ComputeShadow(symRead.Index.GetModule("ug-pillar"), world, symField);
            Assert.Greater(symRes.LightSample.Illumination, .5f, "pillar between symmetric lamps stays well-lit");
            Assert.IsFalse(symRes.HasCast, "symmetric east+west lamps cancel directional cast cleanly");

            // 5. Local delta: removing the east ceiling light clears the underground pillar's directional cast.
            var removeLightDelta = new StationIndexDelta();
            removeLightDelta.RemovedModules.Add("ug-light-east");
            var removeLightStage = world.StageLocalWorld(baseRead.Document, baseRead.Index, removeLightDelta);
            Assert.IsNotNull(removeLightStage, "removing a ceiling light updates shadows via local delta");
            world.CommitLocalWorld(removeLightStage);
            Assert.IsTrue(shadows.TryGetShadowEntry(world, "ug-pillar", out _, out bool ugHasCastRemoved, out _));
            Assert.IsFalse(ugHasCastRemoved, "removing the ceiling light clears the directional cast");

            world.Dispose();
            structures.Release();
            shadows.Release();
        }

        /* ---------------------------------------- 5D: equipment lineSpacing */

        [Test]
        public void LineSpacingMatchesPreviewPlacementAndSweepEraseInOneUndo() {
            Assert.AreEqual(0, StationModuleRuns.ClampSpacing(-3));
            Assert.AreEqual(6, StationModuleRuns.ClampSpacing(99));
            Assert.IsTrue(StationModuleRuns.SupportsLineSpacing("fence"));
            Assert.IsTrue(StationModuleRuns.SupportsLineSpacing("floor-mark-boarding"));
            Assert.IsTrue(StationModuleRuns.SupportsLineSpacing("court-divider"));
            Assert.IsTrue(StationModuleRuns.SupportsLineSpacing("bench-steel-1"));
            Assert.IsFalse(StationModuleRuns.SupportsLineSpacing("tactile-guide"));
            Assert.IsFalse(StationModuleRuns.SupportsLineSpacing("stair-straight"));
            Assert.IsFalse(StationModuleRuns.SupportsLineSpacing("lift"));

            var hostGo = new GameObject("line-spacing-host");
            cleanup.Add(hostGo);
            var host = hostGo.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
            var floorDoc = BuildFlatFloorJson(0, 12, 0, 4, z: 0);
            Assert.IsTrue(host.OpenDocument(floorDoc, "test").Accepted);

            StationToolSelection.TrySelect("module", out _, out _);
            StationToolSelection.ApplySettings(new JObject {
                ["moduleType"] = "fence",
                ["rotation"] = 0,
                ["lineSpacing"] = 2,
            });
            Assert.AreEqual("erase", StationToolSelection.RightClaim, "line palette owns secondary erase");

            // Drag fence from x=0 to x=6 with spacing=2 -> slots at x=0, 3, 6.
            var downHit = TopHit(0, 1, 0, true);
            var endHit = TopHit(6, 1, 0, true);
            Assert.IsTrue(StationCellTool.Begin(host, downHit, "module", 0,
                StationPointerEvent.Synthetic(100, 100, 800, 600, timeMs: 0), out var reason), reason);
            StationCellTool.Aim(host, endHit, StationPointerEvent.Synthetic(220, 100, 800, 600, timeMs: 220));
            var previewXs = StationCellTool.Preview.Check.Accepted.Select(c => c.X).ToArray();
            CollectionAssert.AreEqual(new[] { 0, 3, 6 }, previewXs, "preview uses gap=2 (pitch 3)");

            int revBefore = host.CurrentRevision;
            Assert.IsTrue(StationCellTool.Finish(host, endHit,
                StationPointerEvent.Synthetic(220, 100, 800, 600, timeMs: 260), out var code, out reason), code ?? reason);
            Assert.AreEqual(revBefore + 1, host.CurrentRevision, "gapped run commits in 1 revision");
            var placedXs = host.Index.Document.Modules.Where(m => m.Type == "fence").Select(m => m.X).OrderBy(x => x).ToArray();
            CollectionAssert.AreEqual(new[] { 0, 3, 6 }, placedXs, "placement matches preview cells exactly");

            // Matching right-drag erase with the same spacing=2 yields exact same cells and removes all 3 in 1 commit.
            Assert.IsTrue(StationCellTool.Begin(host, downHit, "module", 2,
                StationPointerEvent.Synthetic(100, 100, 800, 600, button: 2, timeMs: 0), out reason), reason);
            StationCellTool.Aim(host, endHit, StationPointerEvent.Synthetic(220, 100, 800, 600, button: 2, timeMs: 220));
            CollectionAssert.AreEqual(new[] { 0, 3, 6 },
                StationCellTool.Preview.Check.Accepted.Select(c => c.X).ToArray(),
                "matching erase preview uses exact same gapped cells with zero spurious blocks");
            Assert.AreEqual(0, StationCellTool.Preview.Check.Blocked.Count);
            Assert.IsTrue(StationCellTool.Finish(host, endHit,
                StationPointerEvent.Synthetic(220, 100, 800, 600, button: 2, timeMs: 260), out code, out reason), code ?? reason);
            Assert.AreEqual(0, host.Index.Document.Modules.Count(m => m.Type == "fence"), "all 3 fences removed");

            // Single undo restores all 3 fences.
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out code), code);
            CollectionAssert.AreEqual(new[] { 0, 3, 6 },
                host.Index.Document.Modules.Where(m => m.Type == "fence").Select(m => m.X).OrderBy(x => x).ToArray());

            // Multi-cell piece (floor-mark-boarding, width 3) at spacing=1 steps by 3 + 1 = 4 cells.
            var fmTemplate = new StationPlacementRequest { ToolType = "floor-mark-boarding", Rotation = 0, LineSpacing = 1 };
            var fmSlots = StationModuleRuns.RunSlots(host.Index, fmTemplate,
                new StationCellKey(0, 3, 1), new StationCellKey(8, 3, 1), dragging: true, remove: false,
                out _, out int fmStep);
            Assert.AreEqual(4, fmStep, "3 m floor-mark + gap 1 = step 4");
            CollectionAssert.AreEqual(new[] { 0, 4, 8 }, fmSlots.Select(c => c.X).ToArray());
        }

        /* ------------------------------------------------------------ fixtures */

        static StationSceneHit TopHit(int x, int y, int z, bool solid) {
            var point = new StationPoint(x + 0.5, y + 0.5, z + 1);
            return new StationSceneHit {
                CellKey = new StationCellKey(x, y, z),
                CellFace = StationFace.Top,
                CellNormal = new StationPoint(0, 0, 1),
                Level = z,
                Point = point,
                Cell = new StationPlacementHit(x, y, z, x, y, z + 1, solid, point, z + 1, new StationPoint(0, 0, 1)),
            };
        }

        static StationSessionDocument BuildSessionTrackDoc((string id, string side, string from)[] edges) {
            var doc = new StationSessionDocument { StationId = "both-bank-test", LevelBase = 0 };
            doc.Lines.Add(new StationLineFact { Id = "1", Direction = "up", Stock = "B", Cars = 6 });
            doc.Modules.Add(new StationModuleFact {
                Id = "track-1", Type = "track", X = 0, Y = 0, Z = -5, Rot = 0, Width = 36, Depth = 3,
                LineId = "1", Dir = "up",
            });
            foreach (var (id, side, from) in edges) {
                doc.Modules.Add(new StationModuleFact {
                    Id = id, Type = "platform-edge", X = 0, Y = side == "left" ? -1 : 3, Z = -5, Rot = 0, Width = 36, Depth = 1,
                    LineId = "1", Dir = "up", Side = side, RailId = from,
                });
            }
            return doc;
        }

        static StationReadResult ReadTrackDocument((string id, string side, string from)[] edges, string psdMode = "full") {
            var modules = new JArray {
                new JObject {
                    ["id"] = "track-1", ["type"] = "track", ["x"] = 0, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["w"] = 36, ["d"] = 3,
                    ["cfg"] = new JObject { ["line"] = "1", ["dir"] = "up", ["power"] = "catenary" },
                },
            };
            foreach (var (id, side, from) in edges) {
                var cfg = new JObject { ["line"] = "1", ["dir"] = "up", ["side"] = side, ["psd"] = psdMode };
                if (!string.IsNullOrEmpty(from)) cfg["from"] = from;
                modules.Add(new JObject {
                    ["id"] = id, ["type"] = "platform-edge", ["x"] = 0, ["y"] = side == "left" ? -1 : 3, ["z"] = -5, ["rot"] = 0, ["w"] = 36,
                    ["cfg"] = cfg,
                });
            }
            var json = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["name"] = "Visuals Test",
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = new JArray(),
                    ["modules"] = modules,
                    ["lines"] = new JArray {
                        new JObject {
                            ["id"] = "1", ["name"] = "Line 1", ["colour"] = "#e3002b", ["stock"] = "B",
                            ["cars"] = 6, ["power"] = "overhead", ["psd"] = psdMode,
                        },
                    },
                },
            };
            return StationDocumentReader.Read(json.ToString(Newtonsoft.Json.Formatting.None), StationSource.None);
        }

        static StationReadResult ReadContactShadowDocument() {
            var cells = new JArray();
            for (int x = 0; x < 10; x++) {
                cells.Add(new JObject { ["x"] = x, ["y"] = 0, ["z"] = -5, ["fill"] = "solid" });
                cells.Add(new JObject { ["x"] = x, ["y"] = 0, ["z"] = 0, ["fill"] = "solid" });
            }
            var modules = new JArray {
                new JObject { ["id"] = "bench-1", ["type"] = "bench", ["x"] = 1, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "gate-1", ["type"] = "gate", ["x"] = 3, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "fence-1", ["type"] = "fence", ["x"] = 5, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "tactile-1", ["type"] = "tactile", ["x"] = 6, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "guide" } },
                new JObject { ["id"] = "sign-1", ["type"] = "sign", ["x"] = 7, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject { ["mount"] = "ceiling" } },
                new JObject { ["id"] = "tree-1", ["type"] = "tree", ["x"] = 2, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject() },
            };
            var json = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["name"] = "Shadows Test",
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = cells, ["modules"] = modules, ["lines"] = new JArray() },
            };
            return StationDocumentReader.Read(json.ToString(Newtonsoft.Json.Formatting.None), StationSource.None);
        }

        static string BuildFlatFloorJson(int x0, int x1, int y0, int y1, int z) {
            var cells = new JArray();
            for (int x = x0; x <= x1; x++) {
                for (int y = y0; y <= y1; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["fill"] = "solid" });
                }
            }
            return new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["name"] = "Run Test",
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = cells, ["modules"] = new JArray(), ["lines"] = new JArray() },
            }.ToString(Newtonsoft.Json.Formatting.None);
        }
    }
}

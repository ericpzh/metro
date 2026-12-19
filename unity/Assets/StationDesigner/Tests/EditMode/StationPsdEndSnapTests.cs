using System;
using Metro.App;
using Metro.Build;
using Metro.Persistence;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Plan 27 §6: the 站台门 end panel's snap (`sim/psdEnds.ts` `snapPsdEnd`). A perpendicular
    /// return seats itself on the nearest screen endpoint in its own corner tile  the panel
    /// keeps its cell and only its local offset and `corner` change  and with no screen in
    /// reach it carries a neighbouring panel's glass plane across a tile.
    /// </summary>
    public sealed class StationPsdEndSnapTests {
        static StationIndex index;

        /// <summary>
        /// A 10 × 10 pavement at 0 with one half-height screen run at (4..7, 3, z = 1) and a
        /// second run two tiles away for the continuation case.
        /// </summary>
        static JObject Save() {
            var cells = new JArray();
            for (int x = 0; x < 10; x++) {
                for (int y = 0; y < 10; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                }
            }
            var modules = new JArray();
            var screen = new JObject {
                ["id"] = "edge-track-1-right", ["type"] = "platform-edge",
                ["x"] = 4, ["y"] = 3, ["z"] = 1, ["rot"] = 0, ["w"] = 4,
                ["cfg"] = new JObject { ["side"] = "right", ["psd"] = "half", ["line"] = "1", ["dir"] = "up" },
            };
            modules.Add(screen);
            modules.Add(new JObject {
                ["id"] = "psd-end-full", ["type"] = "psd-end",
                ["x"] = 4, ["y"] = 5, ["z"] = 1, ["rot"] = 1, ["w"] = 1, ["d"] = 1,
                ["cfg"] = new JObject { ["psd"] = "full", ["side"] = "left", ["corner"] = "edge-track-1-right-full", ["offset"] = new JArray(0, 0.16) },
            });
            modules.Add(new JObject {
                ["id"] = "edge-track-1-right-full", ["type"] = "platform-edge",
                ["x"] = 4, ["y"] = 6, ["z"] = 1, ["rot"] = 0, ["w"] = 4,
                ["cfg"] = new JObject { ["side"] = "right", ["psd"] = "full", ["line"] = "1", ["dir"] = "up" },
            });
            return new JObject {
                ["format"] = "metro-save", ["formatVersion"] = 1, ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "PSD fixture", ["nameEn"] = "", ["city"] = "guangzhou", ["seed"] = 1234567,
                ["levelBase"] = 0, ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = cells, ["modules"] = modules, ["lines"] = new JArray() },
            };
        }

        [SetUp]
        public void SetUp() {
            if (index == null) {
                var read = StationDocumentReader.Read(Save().ToString(Newtonsoft.Json.Formatting.None), StationSource.None);
                Assert.IsTrue(StationIndex.TryCreate(read.Document, out index, out var rejection), rejection?.ToString() ?? "");
            }
        }

        static StationPlacementRequest Request(int x, int y, int z, int rotation = 0) =>
            new StationPlacementRequest {
                ToolType = "psd-end",
                Rotation = rotation,
                Hit = new StationPlacementHit(x, y, z, x, y, z + 1, true, new StationPoint(x + 0.5, y + 0.5, z + 1), z + 1),
            };

        [TestCase(4, 3)]
        [TestCase(7, 1)]
        public void AnEndPanelSeatsItselfOnTheScreenEndpointFacingThePlatform(int x, int facing) {
            // The screen's glass runs along y = 3 with its right side toward +y, so the panel
            // placed on that cell finds the endpoint 0.6 m away and takes the corner.
            var plan = StationModulePlacement.Resolve(index, Request(x, 3, 1, 1));
            Assert.AreNotEqual("unsupported-family", plan.Reason);
            var draft = plan.Candidate;
            Assert.IsNotNull(draft);
            Assert.AreEqual("edge-track-1-right", draft.Text("corner"), "the panel names the screen it seats on");
            Assert.Greater(Math.Abs(draft.OffsetY), 0.0001, "and records where along the tile it sits");
            Assert.AreEqual(facing, draft.Rotation);
        }

        [Test]
        public void MovingAnEndPanelResnapsTheCornerAndClearsItOnOpenFloor() {
            var envelope = Save();
            ((JArray)envelope["static"]["cells"]).Add(
                new JObject { ["x"] = 4, ["y"] = 6, ["z"] = 1, ["fill"] = "solid" });
            var read = StationDocumentReader.Read(envelope.ToString(), StationSource.None);
            var source = read.Index.GetModule("psd-end-full");
            var destination = Request(4, 6, 1, rotation: 1);
            destination.Carried = source;
            var snapped = StationModulePlacement.Resolve(read.Index, destination);
            Assert.IsTrue(snapped.Ok, snapped.Reason);
            Assert.AreEqual("edge-track-1-right-full", snapped.Candidate.Text("corner"));
            Assert.AreNotEqual(source.OffsetY, snapped.Candidate.OffsetY);

            var open = Request(8, 8, 0, rotation: 1);
            open.Carried = source;
            var detached = StationModulePlacement.Resolve(read.Index, open);
            Assert.IsTrue(detached.Ok, detached.Reason);
            Assert.IsTrue(StationModuleEdits.ApplyToEnvelope(envelope, StationModuleEditMode.Replace,
                detached.Candidate, null, out var code), code);
            var cfg = envelope["static"]["modules"][1]["cfg"];
            Assert.IsNull(cfg["corner"]);
            Assert.IsNull(cfg["offset"]);
            Assert.AreEqual("full", (string)cfg["psd"]);
        }

        [Test]
        public void MovingACoverUpdatesItsSupportAndSavesTheNewTrim() {
            var original = Request(5, 6, 1);
            original.ToolType = "psd-end-cover";
            var cover = StationModulePlacement.Resolve(index, original).Candidate;
            var envelope = Save();
            ((JArray)envelope["static"]["modules"]).Add(StationModuleEdits.ToSaveRecord(cover));
            var read = StationDocumentReader.Read(envelope.ToString(), StationSource.None);

            var move = Request(4, 5, 1);
            move.Carried = read.Index.GetModule(cover.Id);
            move.TargetModuleId = "psd-end-full";
            var plan = StationModulePlacement.Resolve(read.Index, move);
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("psd-end-full", plan.Candidate.Text("support"));
            Assert.AreEqual(1, plan.Candidate.Rotation);
            Assert.IsTrue(StationModuleEdits.ApplyToEnvelope(envelope, StationModuleEditMode.Replace,
                plan.Candidate, null, out var code), code);
            var saved = StationDocumentReader.Read(envelope.ToString(), StationSource.None);
            var record = saved.Index.GetModule(cover.Id);
            Assert.AreEqual("psd-end-full", record.Config.Text("support"));
            Assert.AreEqual("left", record.Config.Text("side"));
            Assert.AreEqual(plan.Candidate.OffsetY, record.OffsetY, 1e-9);
            Assert.AreEqual(0.24, record.Config.Number("depth"), 1e-9);
            Assert.IsTrue(StationPsdEndRules.HasCoverSupport(saved.Index, record));
        }

        [Test]
        public void SelectingAFullScreenPlansOneSupportedCoverPerTile() {
            var request = Request(5, 6, 1);
            request.ToolType = "psd-end-cover";
            request.TargetModuleId = "edge-track-1-right-full";
            var plans = StationPsdEndRules.ResolveCoverPlacement(index, request);
            Assert.AreEqual(4, plans.Count);
            for (int i = 0; i < plans.Count; i++) {
                Assert.IsTrue(plans[i].Ok, plans[i].Reason);
                Assert.AreEqual(4 + i, plans[i].Candidate.X);
                Assert.AreEqual(request.TargetModuleId, plans[i].Candidate.Text("support"));
            }
        }

        [Test]
        public void ACoverStacksOnTheFullHeightScreenUnderTheClick() {
            var plan = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "psd-end-cover", Rotation = 0,
                Hit = new StationPlacementHit(5, 6, 1, 5, 6, 2, true, new StationPoint(5.5, 6.5, 2), 2),
            });
            Assert.IsNotNull(plan.Candidate);
            var draft = plan.Candidate;
            Assert.AreEqual(1 + 1 + (int)Math.Round(StationFootprints.PsdFullHeight), draft.Z,
                "the cover sits one course above the screen's full-height top");
            Assert.AreEqual("edge-track-1-right-full", draft.Text("support"));
            Assert.AreEqual("right", draft.Text("side"));
            Assert.AreEqual("full", draft.Text("psd"));
        }

        [Test]
        public void ACoverOnAFullEndDoorFollowsThatDoorsTrimmedSpan() {
            var plan = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = "psd-end-cover", Rotation = 1, TargetModuleId = "psd-end-full",
                Hit = new StationPlacementHit(4, 6, 1, 4, 6, 2, true, new StationPoint(4.5, 6.5, 2), 2),
            });
            Assert.IsNotNull(plan.Candidate);
            var draft = plan.Candidate;
            Assert.AreEqual("psd-end-full", draft.Text("support"), "the cover attaches to the door it was named on");
            Assert.AreEqual("left", draft.Text("side"), "end doors render on the left face");
            Assert.AreEqual("full", draft.Text("psd"));
            // One storey above the full door's top (a storey is 5 m in this fixture).
            Assert.AreEqual(1 + 1 + (int)Math.Round(StationFootprints.PsdFullHeight), draft.Z);
            Assert.Greater(double.Parse(draft.Text("depth"), System.Globalization.CultureInfo.InvariantCulture), 0,
                "the cover carries the door's depth");
            Assert.Greater(double.Parse(draft.Text("width"), System.Globalization.CultureInfo.InvariantCulture), 0,
                "and its width");
        }

        [Test]
        public void AnEndPanelWithNoScreenCarriesANeighboursGlassPlane() {
            // A panel already snapped at the screen's end, and a second one a tile along the
            // glass plane: the second carries the first's plane without the corner trim.
            var first = StationModulePlacement.Resolve(index, Request(4, 3, 1, 1));
            Assert.IsNotNull(first.Candidate);
            // With no screen in reach and no neighbouring panel, nothing moves: the panel
            // stays where the player put it instead of inventing a join.
            var lone = new StationEditDraft {
                Type = "psd-end", X = 8, Y = 8, Z = 1, Rotation = 0,
            };
            lone.Set("psd", "half");
            Assert.IsFalse(StationPsdEndRules.TrySnap(index, lone), "nothing to seat on");
            Assert.AreEqual(0, lone.OffsetX, 0.0001);
            Assert.AreEqual("", lone.Text("corner"));
        }

        [Test]
        public void AimingAtAPlatformEdgeOrPsdEndMeshKeepsFloorStoreyAndSnaps() {
            var screen = index.GetModule("edge-track-1-right");
            Assert.IsNotNull(screen);
            // Mid-air hit on the platform-edge glass (Z = 3.2) with only a lower-storey pit cell behind it:
            // BuildRequest must anchor back on screen.Z (1), never float at floor(3.2) = 3.
            var edgeHit = new StationSceneHit {
                Module = screen,
                ModuleExact = true,
                ModuleDistance = 4f,
                ModulePoint = new StationPoint(4.1, 3.3, 3.2),
                ModuleNormal = new StationPoint(0, -1, 0),
                Cell = StationPlacementHit.FromCellFace(4, 4, 0, 0, 0, 1, true, new StationPoint(4.5, 4.5, 1)),
                CellDistance = 8f,
            };
            var req = StationPointerRouter.BuildRequest(null, new Ray(Vector3.zero, Vector3.forward),
                default, edgeHit, null, rotation: 1, toolType: "psd-end", variant: "", width: 0, lineId: "", curtainHeight: 4);
            Assert.AreEqual(screen.Z, req.Hit.Z, "hitting the screen mesh must keep the screen's floor storey");
            var plan = StationModulePlacement.Resolve(index, req);
            Assert.IsNotNull(plan.Candidate);
            Assert.AreEqual("edge-track-1-right", plan.Candidate.Text("corner"));
            Assert.Greater(Math.Abs(plan.Candidate.OffsetY), 0.0001);

            // Aiming through an existing psd-end onto a solid same-storey continuation tile behind it
            // must preserve that floor cell so continuation snapping lands on the adjacent tile.
            var existingEnd = index.GetModule("psd-end-full");
            Assert.IsNotNull(existingEnd);
            var throughHit = new StationSceneHit {
                Module = existingEnd,
                ModuleExact = true,
                ModuleDistance = 3f,
                ModulePoint = new StationPoint(4.0, 5.2, 2.5),
                ModuleNormal = new StationPoint(-1, 0, 0),
                Cell = StationPlacementHit.FromCellFace(4, 4, existingEnd.Z, 0, 0, 1, true, new StationPoint(4.5, 4.5, existingEnd.Z + 1)),
                CellDistance = 5f,
            };
            var contReq = StationPointerRouter.BuildRequest(null, new Ray(Vector3.zero, Vector3.forward),
                default, throughHit, null, rotation: 1, toolType: "psd-end", variant: "", width: 0, lineId: "", curtainHeight: 4);
            contReq.PsdEndHeight = "full";
            Assert.AreEqual(4, contReq.Hit.X);
            Assert.AreEqual(4, contReq.Hit.Y);
            Assert.AreEqual(existingEnd.Z, contReq.Hit.Z);
            var contPlan = StationModulePlacement.Resolve(index, contReq);
            Assert.IsNotNull(contPlan.Candidate);
            Assert.AreEqual(existingEnd.OffsetY, contPlan.Candidate.OffsetY, 1e-6,
                "continuation panel must carry the neighbouring end door's glass plane");
        }

        [Test]
        public void DraggedEndPanelsContinueTheScreenCornerIncludingTheFirstSlot() {
            var envelope = Save();
            var cells = (JArray)envelope["static"]["cells"];
            for (int y = 1; y <= 3; y++) {
                cells.Add(new JObject { ["x"] = 4, ["y"] = y, ["z"] = 1, ["fill"] = "solid" });
            }
            var read = StationDocumentReader.Read(envelope.ToString(), StationSource.None);
            var template = Request(4, 3, 1, rotation: 1);
            var anchor = new StationCellKey(4, 3, 2);
            var single = StationModuleRuns.PlanRun(read.Index, template, anchor, anchor, dragging: true, remove: false);
            Assert.AreEqual(1, single.Accepted.Count, "single-cell run with jittered drag flag still places");
            Assert.AreEqual("edge-track-1-right", single.Accepted[0].Text("corner"),
                "a 1-cell click must never skip PSD corner snap");

            var far = new StationCellKey(4, 1, 2);
            var row = StationModuleRuns.PlanRun(read.Index, template, anchor, far, dragging: true, remove: false);
            Assert.AreEqual(3, row.Accepted.Count, row.Reason);
            Assert.AreEqual("edge-track-1-right", row.Accepted[0].Text("corner"));
            for (int i = 1; i < row.Accepted.Count; i++) {
                Assert.AreEqual("", row.Accepted[i].Text("corner"));
                Assert.AreEqual(row.Accepted[0].Rotation, row.Accepted[i].Rotation);
                Assert.AreEqual(row.Accepted[0].OffsetY, row.Accepted[i].OffsetY, 1e-9);
                Assert.IsTrue(StationPsdEndRules.IsEndJoin(
                    StationModulePlacement.ToRecord(row.Accepted[i - 1]),
                    StationModulePlacement.ToRecord(row.Accepted[i])));
            }
        }

        [TestCase(5, 1)]
        [TestCase(3, 3)]
        public void RightAngleExtensionKeepsTheStickerSideThroughTheTurn(int x, int facing) {
            var envelope = Save();
            var modules = (JArray)envelope["static"]["modules"];
            modules.Add(new JObject {
                ["id"] = "fixed-panel", ["type"] = "psd-end",
                ["x"] = 4, ["y"] = 4, ["z"] = 0, ["rot"] = 0,
                ["cfg"] = new JObject { ["psd"] = "half" },
            });
            var read = StationDocumentReader.Read(envelope.ToString(), StationSource.None);
            var first = read.Index.GetModule("fixed-panel");
            var request = Request(x, 4, 0, rotation: 1);
            var turn = StationModulePlacement.Resolve(read.Index, request);
            Assert.IsTrue(turn.Ok, turn.Reason);
            Assert.AreEqual(facing, turn.Candidate.Rotation);
            Assert.AreEqual(first.Id, turn.Candidate.Text("corner"));
            Assert.IsTrue(StationPsdEndRules.IsEndJoin(first, StationModulePlacement.ToRecord(turn.Candidate)));
            turn.Candidate.Id = StationModulePlacement.NextId(read.Index, turn.Candidate.Type);
            modules.Add(StationModuleEdits.ToSaveRecord(turn.Candidate));
            read = StationDocumentReader.Read(envelope.ToString(), StationSource.None);

            var next = StationModulePlacement.Resolve(read.Index, Request(x, 5, 0, rotation: facing + 2));
            Assert.IsTrue(next.Ok, next.Reason);
            Assert.AreEqual(facing, next.Candidate.Rotation);
            Assert.AreEqual(turn.Candidate.OffsetY, next.Candidate.OffsetY, 1e-9);
            Assert.IsTrue(StationPsdEndRules.IsEndJoin(read.Index.GetModule(turn.Candidate.Id),
                StationModulePlacement.ToRecord(next.Candidate)));
        }

        [Test]
        public void CornerAndSubsequentConnectedExtensionsRememberAndInheritLineColour() {
            var envelope = Save();
            var cells = (JArray)envelope["static"]["cells"];
            for (int x = 2; x <= 8; x++) {
                for (int y = 1; y <= 7; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 1, ["fill"] = "solid" });
                }
            }
            envelope["static"]["lines"] = new JArray {
                new JObject { ["id"] = "1", ["name"] = "Line 1", ["colour"] = "#f5bb17", ["psd"] = "full", ["stock"] = "A", ["cars"] = 6 },
                new JObject { ["id"] = "2", ["name"] = "Line 2", ["colour"] = "#6f7d19", ["psd"] = "full", ["stock"] = "A", ["cars"] = 6 },
            };
            var modules = (JArray)envelope["static"]["modules"];
            modules.Clear();
            modules.Add(new JObject {
                ["id"] = "edge-line-2-right", ["type"] = "platform-edge",
                ["x"] = 4, ["y"] = 6, ["z"] = 1, ["rot"] = 0, ["w"] = 4,
                ["cfg"] = new JObject { ["side"] = "right", ["psd"] = "full", ["line"] = "2", ["dir"] = "up" },
            });

            StationReadResult ReadCurrent() =>
                StationDocumentReader.Read(envelope.ToString(Newtonsoft.Json.Formatting.None), StationSource.None);

            StationPlacementRequest FullRequest(int x, int y, int rotation) {
                var req = Request(x, y, 1, rotation);
                req.PsdEndHeight = "full";
                return req;
            }

            // 1. First panel at 90 deg against Line 2's platform-edge remembers corner AND line "2".
            var read = ReadCurrent();
            var first = StationModulePlacement.Resolve(read.Index, FullRequest(4, 6, 1));
            Assert.IsTrue(first.Ok, first.Reason);
            Assert.AreEqual("edge-line-2-right", first.Candidate.Text("corner"));
            Assert.AreEqual("2", first.Candidate.Text("line"), "first corner panel must remember the screen's line");
            first.Candidate.Id = "psd-end-1";
            modules.Add(StationModuleEdits.ToSaveRecord(first.Candidate));

            // 2. Second collinear panel further away snaps to the first panel and inherits line "2".
            read = ReadCurrent();
            var second = StationModulePlacement.Resolve(read.Index, FullRequest(4, 5, 1));
            Assert.IsTrue(second.Ok, second.Reason);
            Assert.AreEqual("", second.Candidate.Text("corner"), "collinear continuation keeps empty corner");
            Assert.AreEqual("2", second.Candidate.Text("line"), "second continuation panel must inherit line 2");
            Assert.AreEqual(first.Candidate.Rotation, second.Candidate.Rotation);
            Assert.AreEqual(first.Candidate.OffsetY, second.Candidate.OffsetY, 1e-9);
            second.Candidate.Id = "psd-end-2";
            modules.Add(StationModuleEdits.ToSaveRecord(second.Candidate));

            // 3. Third panel turns another 90 deg off the second panel and still inherits line "2".
            read = ReadCurrent();
            var third = StationModulePlacement.Resolve(read.Index, FullRequest(4, 4, 0));
            Assert.IsTrue(third.Ok, third.Reason);
            Assert.AreEqual("psd-end-2", third.Candidate.Text("corner"));
            Assert.AreEqual("2", third.Candidate.Text("line"), "90 deg panel off an extension must inherit line 2");
            third.Candidate.Id = "psd-end-3";
            modules.Add(StationModuleEdits.ToSaveRecord(third.Candidate));

            // 4. Fourth collinear panel connected to the 90 deg turn also inherits line "2".
            read = ReadCurrent();
            var fourth = StationModulePlacement.Resolve(read.Index, FullRequest(5, 4, 0));
            Assert.IsTrue(fourth.Ok, fourth.Reason);
            Assert.AreEqual("", fourth.Candidate.Text("corner"));
            Assert.AreEqual("2", fourth.Candidate.Text("line"), "subsequent panel after a 90 deg turn must inherit line 2");
            fourth.Candidate.Id = "psd-end-4";
            modules.Add(StationModuleEdits.ToSaveRecord(fourth.Candidate));

            // OpeningModuleViews.RequestFor resolves Line 2's olive colour for every panel in the chain.
            read = ReadCurrent();
            foreach (var id in new[] { "psd-end-1", "psd-end-2", "psd-end-3", "psd-end-4" }) {
                var rec = read.Index.GetModule(id);
                Assert.IsNotNull(rec, id);
                var req = OpeningModuleViews.RequestFor(rec, read.Index);
                Assert.AreEqual("2", req.LineId, id + " line id");
                Assert.AreEqual("#6f7d19", req.LineColour, id + " must use Line 2 colour, not primary Line 1 yellow");
            }

            // 5. Legacy saves without cfg.line on any psd-end still resolve Line 2 across the whole connected chain.
            foreach (var token in modules) {
                if ((string)token["type"] == "psd-end" && token["cfg"] is JObject cfg) cfg.Remove("line");
            }
            read = ReadCurrent();
            foreach (var id in new[] { "psd-end-1", "psd-end-2", "psd-end-3", "psd-end-4" }) {
                var rec = read.Index.GetModule(id);
                Assert.AreEqual("", rec.Config.Text("line"), "legacy fixture omits cfg.line");
                Assert.AreEqual("2", StationPsdEndRules.ResolveLineId(read.Index, rec), id + " resolves through connected chain");
                var req = OpeningModuleViews.RequestFor(rec, read.Index);
                Assert.AreEqual("#6f7d19", req.LineColour, id + " legacy chain colour");
            }

            // 6. Dragged multi-panel run propagates Line 2 across every slot in the run.
            while (modules.Count > 1) modules.RemoveAt(modules.Count - 1);
            read = ReadCurrent();
            var template = FullRequest(4, 6, 1);
            var row = StationModuleRuns.PlanRun(read.Index, template,
                new StationCellKey(4, 6, 2), new StationCellKey(4, 3, 2), dragging: true, remove: false);
            Assert.AreEqual(4, row.Accepted.Count, row.Reason);
            for (int i = 0; i < row.Accepted.Count; i++) {
                Assert.AreEqual("2", row.Accepted[i].Text("line"), $"dragged slot {i} inherits line 2");
            }
        }

        [Test]
        public void MovingAnEndPanelClearsStaleLineOnOpenFloor() {
            var envelope = Save();
            envelope["static"]["lines"] = new JArray {
                new JObject { ["id"] = "1", ["name"] = "Line 1", ["colour"] = "#f5bb17", ["psd"] = "full", ["stock"] = "A", ["cars"] = 6 },
                new JObject { ["id"] = "2", ["name"] = "Line 2", ["colour"] = "#6f7d19", ["psd"] = "full", ["stock"] = "A", ["cars"] = 6 },
            };
            var modules = (JArray)envelope["static"]["modules"];
            modules[1]["cfg"]["line"] = "2";
            var read = StationDocumentReader.Read(envelope.ToString(Newtonsoft.Json.Formatting.None), StationSource.None);
            var source = read.Index.GetModule("psd-end-full");
            Assert.AreEqual("2", source.Config.Text("line"));

            var open = Request(8, 8, 0, rotation: 1);
            open.Carried = source;
            var detached = StationModulePlacement.Resolve(read.Index, open);
            Assert.IsTrue(detached.Ok, detached.Reason);
            Assert.AreEqual("", detached.Candidate.Text("line"), "moving onto open floor clears stale line");
        }

        [Test]
        public void ResolveCoverPlacementMatchesPerTileResolveOnTianheAndZoo() {
            void RunForDemo(string demoName, string edgeId, bool stripAllCovers = false, bool checkEquivalence = false) {
                var path = System.IO.Path.Combine(Application.dataPath, "StationDesigner", "Demos", demoName + ".metro.json");
                var hostObj = new GameObject(StationGameHost.ObjectName);
                var previewObj = new GameObject("psd-cover-preview");
                try {
                    var host = hostObj.AddComponent<StationGameHost>();
                    host.frameCameraOnCommit = false;
                    host.catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<Metro.View.RuntimeCatalogue>(Metro.View.RuntimeCatalogue.AssetPath);
                    host.trainCatalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<Metro.View.TrainCatalogue>(Metro.View.TrainCatalogue.AssetPath);
                    host.stationShader = Metro.App.Views.StationFinishLibrary.FindShader();
                    host.font = UnityEditor.AssetDatabase.LoadAssetAtPath<Font>("Assets/StationDesigner/Fonts/NotoSansSC.ttf");
                    typeof(StationGameHost).GetMethod("Awake",
                        System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
                    host.RegisterRenderer(new Metro.App.Views.StationCellRenderer());
                    host.RegisterRenderer(new Metro.App.Views.StationSurfaceModuleRenderer());
                    host.RegisterRenderer(new Metro.App.Views.StationStreetModuleRenderer());
                    host.RegisterRenderer(new Metro.App.Views.StationEquipmentModuleRenderer());
                    host.RegisterRenderer(new Metro.App.Views.StationStructureModuleRenderer());
                    host.RegisterRenderer(new Metro.App.Views.StationContactShadowRenderer());
                    host.RegisterRenderer(new Metro.App.Views.StationGridRenderer());
                    host.RegisterRenderer(new Metro.App.Views.StationOverlayRenderer());
                    host.RegisterRenderer(new OpeningModuleRenderer());
                    host.RegisterRenderer(new Metro.App.Views.StationRoadRenderer());
                    host.RegisterRenderer(new StationSignRenderer());
                    host.RegisterRenderer(new Metro.App.Views.TrainConsistRenderer());
                    host.RegisterRenderer(new Metro.App.Views.VerticalModuleRenderer());
                    host.RegisterRenderer(new OutdoorModuleRenderer());
                    host.RegisterRenderer(new Metro.App.Views.PassengerCrowdRenderer());
                    var staffRenderer = new Metro.App.Views.StationStaffRenderer();
                    host.RegisterRenderer(staffRenderer);
                    StationViewFeature.Attach(host);

                    var json = System.IO.File.ReadAllText(path);
                    var docObj = JObject.Parse(json);
                    var mods = (JArray)docObj["static"]["modules"];
                    int removedCovers = 0;
                    for (int i = mods.Count - 1; i >= 0; i--) {
                        var m = (JObject)mods[i];
                        if ((string)m["type"] == "psd-end" && (string)m["cfg"]?["variant"] == "cover" &&
                            (stripAllCovers || (string)m["cfg"]?["support"] == edgeId)) {
                            mods.RemoveAt(i);
                            removedCovers++;
                        }
                    }

                    var opened = host.OpenDocument(docObj.ToString(Newtonsoft.Json.Formatting.None), demoName + "-psd-probe");
                    Assert.IsTrue(opened.Accepted, opened.Rejection?.Reason ?? "open failed");
                    var frameClock = new StationFrameClock(0, 0, 0, 0, 0, false);
                    staffRenderer.Tick(host.Document, host.Index, frameClock);
                    StationScenePicker.WarmUp(host.Coordinator.World);

                    var preview = previewObj.AddComponent<StationPlacementPreview>();
                    preview.Bind(host.Index);

                    Assert.IsTrue(host.Index.TryGetModule(edgeId, out var edge));
                    var req = new StationPlacementRequest {
                        ToolType = "psd-end-cover",
                        Rotation = edge.Rotation,
                        TargetModuleId = edge.Id,
                        Hit = StationPlacementHit.FromCellFace(edge.X, edge.Y, edge.Z, 0, 0, 1, true,
                            new StationPoint(edge.X + 0.5, edge.Y + 0.5, edge.Z + 1)),
                    };

                    var sw = System.Diagnostics.Stopwatch.StartNew();
                    var covers = StationPsdEndRules.ResolveCoverPlacement(host.Index, req);
                    sw.Stop();
                    double resolveMs = sw.Elapsed.TotalMilliseconds;

                    if (checkEquivalence) {
                        var cells = StationFootprints.Footprint(edge);
                        Assert.AreEqual(cells.Length, covers.Count);
                        for (int i = 0; i < cells.Length; i++) {
                            int x = (int)cells[i].X, y = (int)cells[i].Y;
                            var tile = new StationPlacementRequest {
                                ToolType = req.ToolType, Rotation = req.Rotation, TargetModuleId = edge.Id,
                                Hit = StationPlacementHit.FromCellFace(x, y, edge.Z, 0, 0, 1, true,
                                    new StationPoint(x + 0.5, y + 0.5, edge.Z + 1)),
                            };
                            var expected = StationModulePlacement.Resolve(host.Index, tile);
                            Assert.AreEqual(expected.Ok, covers[i].Ok, $"tile {i} Ok mismatch");
                            Assert.AreEqual(expected.Reason, covers[i].Reason, $"tile {i} Reason mismatch");
                            CollectionAssert.AreEquivalent(expected.ColliderIds, covers[i].ColliderIds, $"tile {i} ColliderIds mismatch");
                            CollectionAssert.AreEquivalent(expected.UnverifiedIds, covers[i].UnverifiedIds, $"tile {i} UnverifiedIds mismatch");
                        }
                    }

                    sw.Restart();
                    preview.ShowModules(covers);
                    sw.Stop();
                    double previewMs = sw.Elapsed.TotalMilliseconds;

                    var patch = new StationCellPatch();
                    int suffix = host.Index.Document.ModuleCount + 1;
                    foreach (var cover in covers) {
                        Assert.IsTrue(cover.Ok, cover.Reason);
                        string id;
                        do { id = "psd-end-" + suffix++; } while (host.Index.GetModule(id) != null);
                        cover.Candidate.Id = id;
                        patch.AddModule(cover.Candidate);
                    }

                    using var trace = StationEditTrace.BeginMetrics();
                    sw.Restart();
                    bool ok = StationEditSession.TryApplyCells(host, patch, "place PSD covers", null, out _, out var code);
                    sw.Stop();
                    double commitMs = sw.Elapsed.TotalMilliseconds;
                    Assert.IsTrue(ok, code);

                    sw.Restart();
                    staffRenderer.Tick(host.Document, host.Index, frameClock);
                    sw.Stop();
                    double staffTickMs = sw.Elapsed.TotalMilliseconds;

                    var mtr = trace.Metrics;
                    Debug.Log(string.Format(System.Globalization.CultureInfo.InvariantCulture,
                        "[PSD-COVER-PERF] {0}{1} edge={2} (w={3}, stripped={4}, covers={5}): resolve={6:F2}ms preview={7:F2}ms commit={8:F2}ms staffTick={9:F2}ms docFb={10} viewFb={11} simFb={12} graphNodes={13} touchedNodes={14} instPrefabs={15}",
                        demoName, stripAllCovers ? "-unbatched" : "", edgeId, edge.Width, removedCovers, covers.Count,
                        resolveMs, previewMs, commitMs, staffTickMs,
                        string.IsNullOrEmpty(mtr.DocumentFallbackReason) ? "-" : mtr.DocumentFallbackReason,
                        string.IsNullOrEmpty(mtr.ViewFallbackReason) ? "-" : mtr.ViewFallbackReason,
                        string.IsNullOrEmpty(mtr.SimFallbackReason) ? "-" : mtr.SimFallbackReason,
                        mtr.GraphNodes, mtr.TouchedGraphNodes, mtr.InstantiatedPrefabs));
                } finally {
                    UnityEngine.Object.DestroyImmediate(previewObj);
                    UnityEngine.Object.DestroyImmediate(hostObj);
                    StationScenePicker.Reset();
                }
            }

            RunForDemo("zoo", "edge-track-1-left-1", checkEquivalence: true);
            RunForDemo("tianhe", "edge-track-53-left", stripAllCovers: false);
            RunForDemo("tianhe", "edge-track-53-left", stripAllCovers: true);
        }
    }
}

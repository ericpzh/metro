using System;
using System.Collections.Generic;
using System.Reflection;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Regression suite for the 删除 (B) tool reusing each tool's right-click deletion logic:
    ///
    /// - Loose equipment / decor (`IsLineDeletable`) reuses Equipment right-drag's straight-line
    ///   delete (<see cref="StationCellTool.BeginGenericLineRemove"/> /
    ///   <see cref="StationModuleRuns.PlanGenericRemove"/>), lifting mixed loose pieces, spaced
    ///   rows, pillars (with dependent calligraphy), trees, multi-cell pieces clicked on any
    ///   footprint cell, and ceiling-hung lights in one revision and one undo frame.
    /// - Returning to the pressed anchor shrinks back to deleting only the pressed piece, and a
    ///   single quick click removes only the clicked piece (hover/click parity).
    /// - Bare blocks dig a 2D rectangle (taking hosted equipment with the dug floor) and stay
    ///   alive across void gaps (<c>hit == null</c>).
    /// - Non-line-deletable structures keep their owning teardowns: tracks strip derived
    ///   <c>platform-edge</c> screens and tunnel shells, rooms strip auto-furniture and shop
    ///   walls, and escalator banks still sweep cleanly.
    /// </summary>
    public sealed class StationDeleteSweepTests {
        GameObject hostObject;
        GameObject cameraObject;
        StationGameHost host;
        StationViewRig rig;
        Camera camera;

        const int FloorZ = -5;

        [SetUp]
        public void SetUp() {
            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();
            StationCellTool.Reset();
            StationSurfaceTool.Reset();
            StationRoofTool.Reset();
            StationRoadTool.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
            StationEditHost.ResetForTests();
            hostObject = new GameObject(StationGameHost.ObjectName);
            cameraObject = new GameObject("delete sweep camera");
            camera = cameraObject.AddComponent<Camera>();
            camera.orthographic = true;
            camera.orthographicSize = 12f;
            camera.nearClipPlane = 0.5f;
            camera.farClipPlane = 400f;
            host = hostObject.AddComponent<StationGameHost>();
            host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            host.trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
            host.stationCamera = camera;
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake", BindingFlags.Instance | BindingFlags.NonPublic);
            awake.Invoke(host, null);
            host.Coordinator.RegisterRenderer(new StationCellRenderer());
            host.Coordinator.RegisterRenderer(new SweepModuleRenderer());
        }

        [TearDown]
        public void TearDown() {
            StationSectionDrag.Reset();
            StationEditHost.ResetForTests();
            if (cameraObject != null) UnityEngine.Object.DestroyImmediate(cameraObject);
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            cameraObject = null;
            hostObject = null;
            host = null;
            rig = null;
            camera = null;
            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();
            StationCellTool.Reset();
            StationSurfaceTool.Reset();
            StationRoofTool.Reset();
            StationRoadTool.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        // ------------------------------------------------------------------ fixture

        /// <summary>One drawn piece: a footprint-sized box standing on its floor/ceiling cell.</summary>
        sealed class SweepModuleRenderer : IStationViewRenderer {
            Material material;

            public string Role => "modules";

            public void Build(StationViewBuildContext context) {
                var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                material = new Material(shader) { name = "delete sweep test piece" };
                foreach (var module in context.Document.Modules) {
                    if (module == null) continue;
                    int w = Math.Max(1, module.Width), d = Math.Max(1, module.Depth);
                    const float height = 0.6f;
                    var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
                    go.name = module.Id;
                    var collider = go.GetComponent<Collider>();
                    if (collider != null) UnityEngine.Object.DestroyImmediate(collider);
                    go.transform.SetParent(context.RoleRoot(Role), false);
                    float zBase = module.Z + 1f;
                    go.transform.position = StationCoordinates.Point(new Vector3(
                        module.X + w * 0.5f, module.Y + d * 0.5f, zBase + height * 0.5f));
                    go.transform.localScale = new Vector3(w, height, d);
                    var renderer = go.GetComponent<MeshRenderer>();
                    if (renderer != null) renderer.sharedMaterial = material;
                    var bounds = new StationBox(module.X, module.Y, zBase,
                        module.X + w, module.Y + d, zBase + height);
                    int sh = Math.Max(1, context.Document.StoreyHeight);
                    int band = (int)Math.Floor((module.Z - context.Document.LevelBase) / (double)sh) * sh + context.Document.LevelBase;
                    context.World.RegisterModule(Role, module.Id, go, "", bounds,
                        band, band, new[] { band });
                }
            }

            public void Release() {
                if (material != null) UnityEngine.Object.DestroyImmediate(material);
                material = null;
            }
        }

        static JObject Module(string id, string type, int x, int y, int z, JObject cfg = null, int w = 1, int d = 1) {
            var record = new JObject {
                ["id"] = id, ["type"] = type, ["x"] = x, ["y"] = y, ["z"] = z, ["rot"] = 0,
            };
            if (w > 1) record["w"] = w;
            if (d > 1) record["d"] = d;
            record["cfg"] = cfg ?? new JObject();
            return record;
        }

        static JArray Floor(Func<int, int, bool> omit = null) {
            var cells = new JArray();
            for (int x = 0; x < 14; x++) {
                for (int y = 0; y < 14; y++) {
                    if (omit != null && omit(x, y)) continue;
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = FloorZ, ["fill"] = "solid" });
                }
            }
            return cells;
        }

        static string Envelope(JArray modules, JArray cells = null, JArray lines = null) => new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["savedAt"] = StationDocumentReader.FixedSavedAt,
            ["name"] = "delete sweep fixture",
            ["city"] = "guangzhou",
            ["seed"] = 7,
            ["levelBase"] = 0,
            ["storeyHeight"] = 5,
            ["static"] = new JObject {
                ["cells"] = cells ?? Floor(),
                ["modules"] = modules ?? new JArray(),
                ["lines"] = lines ?? new JArray(),
            },
        }.ToString(Newtonsoft.Json.Formatting.None);

        void Open(JArray modules, JArray cells = null, JArray lines = null) {
            var opened = host.OpenDocument(Envelope(modules, cells, lines), "file");
            Assert.IsTrue(opened.Accepted, opened.ToString());
            rig = StationViewFeature.Attach(host);
            StationEditFeature.Attach(host);
            Assert.IsTrue(rig.Execute(new JObject {
                ["type"] = "camera.snap",
                ["payload"] = new JObject { ["face"] = "top", ["ortho"] = true },
            }.ToString(Newtonsoft.Json.Formatting.None), out var snapCode), snapCode);
            Assert.IsTrue(rig.Execute(new JObject {
                ["type"] = "camera.zoom",
                ["payload"] = new JObject { ["factor"] = 3 },
            }.ToString(Newtonsoft.Json.Formatting.None), out var zoomCode), zoomCode);
            rig.Tick(0f);
            SetLevel(FloorZ);
            Assert.IsTrue(StationToolSelection.TrySelect("delete", out _, out var toolCode), toolCode);
        }

        void SetLevel(int level) {
            Assert.IsTrue(rig.Execute(new JObject {
                ["type"] = "view.set",
                ["payload"] = new JObject { ["key"] = "level", ["value"] = level },
            }.ToString(Newtonsoft.Json.Formatting.None), out var code), code);
            rig.Tick(0f);
            host.SetActiveLevel(rig.Visibility.State.ActiveLevel);
        }

        // ------------------------------------------------------------------ helpers

        /// <summary>The pixel of one document point (at floor top plane unless zOverride given).</summary>
        JObject Pointer(double docX, double docY, int button = 0, int buttons = 1, double? timeMs = null, double? zOverride = null) {
            var world = StationCoordinates.Point(new Vector3((float)docX, (float)docY, (float)(zOverride ?? (FloorZ + 1.0))));
            var viewport = camera.WorldToViewportPoint(world);
            Assert.IsTrue(viewport.x > 0.02f && viewport.x < 0.98f && viewport.y > 0.02f && viewport.y < 0.98f,
                "the fixture aims through the rendered view: " + docX + "," + docY);
            var screen = camera.WorldToScreenPoint(world);
            var payload = new JObject {
                ["x"] = screen.x,
                ["y"] = Mathf.Max(1f, Screen.height) - screen.y,
                ["w"] = Mathf.Max(1f, Screen.width),
                ["h"] = Mathf.Max(1f, Screen.height),
                ["pointerId"] = 1,
                ["button"] = button,
                ["buttons"] = buttons,
                ["toolGeneration"] = StationToolSelection.Generation,
                ["documentRevision"] = host.CurrentRevision,
            };
            if (timeMs.HasValue) payload["time"] = timeMs.Value;
            return payload;
        }

        JObject Handle(string type, JObject payload) {
            var reply = new JObject();
            Assert.IsTrue(StationPointerRouter.Handle(host, type, payload, reply, out var code, out var reason),
                type + " " + payload + " -> " + code + " " + reason);
            return reply;
        }

        /// <summary>Press a piece, drag through the given document points, release at the last one.</summary>
        void Drag(params (double x, double y)[] points) {
            Assert.IsTrue(points.Length >= 2, "a drag needs a press and a release");
            Handle("pointer.down", Pointer(points[0].x, points[0].y, timeMs: 1000));
            for (int i = 1; i < points.Length; i++) {
                Handle("pointer.move", Pointer(points[i].x, points[i].y, button: -1, buttons: 1,
                    timeMs: 1200 + 100 * i));
            }
            var last = points[points.Length - 1];
            Handle("pointer.up", Pointer(last.x, last.y, timeMs: 1400 + 100 * points.Length));
        }

        static void AssertGone(StationGameHost host, params string[] ids) {
            foreach (var id in ids) {
                Assert.IsFalse(host.Index.TryGetModule(id, out _), "module " + id + " must be removed");
            }
        }

        static void AssertAlive(StationGameHost host, params string[] ids) {
            foreach (var id in ids) {
                Assert.IsTrue(host.Index.TryGetModule(id, out _), "module " + id + " must survive");
            }
        }

        // -------------------------------------------------------------------- cases

        /// <summary>
        /// Delete tool (B) on loose equipment reuses Equipment right-drag's straight-line delete:
        /// dragging across a spaced row removes every piece along the line in one revision and
        /// one undo frame, leaving off-line pieces untouched.
        /// </summary>
        [Test]
        public void StraightLineDragRemovesSpacedRowInOneCommitAndLeavesOffLinePiecesAlive() {
            Open(new JArray(
                Module("bench-a", "bench", 1, 1, FloorZ, new JObject { ["variant"] = "steel-1" }),
                Module("bench-mid", "bench", 6, 1, FloorZ, new JObject { ["variant"] = "steel-1" }),
                Module("bench-end", "bench", 11, 1, FloorZ, new JObject { ["variant"] = "steel-1" }),
                Module("bench-out", "bench", 6, 6, FloorZ, new JObject { ["variant"] = "steel-1" })));
            int revision = host.CurrentRevision;
            Drag((1.5, 1.5), (11.5, 1.5));
            AssertGone(host, "bench-a", "bench-mid", "bench-end");
            AssertAlive(host, "bench-out");
            Assert.AreEqual(revision + 1, host.CurrentRevision, "the whole line is one revision");
            Assert.AreEqual(1, (int)StationEditSession.ToJson()["undoDepth"], "the whole line is one undo frame");
        }

        /// <summary>
        /// Reusing Equipment right-drag means a Delete tool drag across mixed loose equipment
        /// (benches, TVMs, bins) lifts every loose piece on the straight line in one commit,
        /// leaving off-line pieces intact.
        /// </summary>
        [Test]
        public void StraightLineDragDeletesMixedLooseEquipmentLikeRightClickDrag() {
            Open(new JArray(
                Module("bench-a", "bench", 1, 1, FloorZ, new JObject { ["variant"] = "steel-1" }),
                Module("tvm-1", "tvm", 5, 1, FloorZ),
                Module("bin-1", "bin", 7, 1, FloorZ),
                Module("bench-b", "bench", 9, 1, FloorZ, new JObject { ["variant"] = "steel-1" }),
                Module("tvm-off", "tvm", 5, 5, FloorZ)));
            Drag((1.5, 1.5), (9.5, 1.5));
            AssertGone(host, "bench-a", "tvm-1", "bin-1", "bench-b");
            AssertAlive(host, "tvm-off");
        }

        /// <summary>
        /// Matching Equipment right-drag: dragging back to the pressed anchor shrinks the pending
        /// line back to that single pressed piece, leaving pieces no longer on the line alive.
        /// </summary>
        [Test]
        public void DragReturningToAnchorShrinksLineBackToPressedPiece() {
            Open(new JArray(
                Module("bench-a", "bench", 1, 1, FloorZ, new JObject { ["variant"] = "steel-1" }),
                Module("bench-b", "bench", 5, 1, FloorZ, new JObject { ["variant"] = "steel-1" })));
            Drag((1.5, 1.5), (5.5, 1.5), (1.5, 1.5));
            AssertGone(host, "bench-a");
            AssertAlive(host, "bench-b");
        }

        /// <summary>
        /// Dragging a multi-cell piece (a 2 m bench) starting from its second footprint cell covers
        /// every cell up to the release cell in either direction without an off-by-one shift.
        /// </summary>
        [Test]
        public void MultiCellBenchDraggedFromSecondCellCoversAdjacentPiece() {
            Open(new JArray(
                Module("bench-wide", "bench", 4, 5, FloorZ, new JObject { ["variant"] = "steel-2" }, w: 2),
                Module("bench-next", "bench", 6, 5, FloorZ, new JObject { ["variant"] = "steel-1" })));
            // Click cell (5, 5) — the right half of bench-wide — and drag 1 cell right to bench-next at (6, 5).
            Drag((5.5, 5.5), (6.5, 5.5));
            AssertGone(host, "bench-wide", "bench-next");
        }

        /// <summary>
        /// Pillars (plus dependent calligraphy inscriptions) and trees are line-deletable just
        /// like Equipment right-drag: one Delete drag lifts the whole row and dependents together.
        /// </summary>
        [Test]
        public void StraightLineDragDeletesPillarsWithDependentsAndTrees() {
            Open(new JArray(
                Module("pillar-1", "pillar", 2, 2, FloorZ, new JObject { ["size"] = "slim", ["height"] = 4 }),
                Module("pillar-2", "pillar", 5, 2, FloorZ, new JObject { ["size"] = "slim", ["height"] = 4 }),
                Module("calli-1", "calligraphy", 5, 2, FloorZ, new JObject { ["pillarId"] = "pillar-2", ["style"] = "kai" }),
                Module("tree-1", "tree", 2, 6, FloorZ),
                Module("tree-2", "tree", 6, 6, FloorZ),
                Module("tree-off", "tree", 6, 10, FloorZ)));
            Drag((2.5, 2.5), (5.5, 2.5));
            AssertGone(host, "pillar-1", "pillar-2", "calli-1");
            AssertAlive(host, "tree-1", "tree-2", "tree-off");

            Drag((2.5, 6.5), (6.5, 6.5));
            AssertGone(host, "tree-1", "tree-2");
            AssertAlive(host, "tree-off");
        }

        /// <summary>
        /// Ceiling-hung lights at z = -1 above floor z = -5 can be drag-deleted by pressing the
        /// first light and dragging across the floor line beneath the remaining lights.
        /// </summary>
        [Test]
        public void StraightLineDragAcrossFloorDeletesCeilingLights() {
            Open(new JArray(
                Module("light-1", "light", 2, 2, -1, new JObject { ["variant"] = "circular" }),
                Module("light-2", "light", 5, 2, -1, new JObject { ["variant"] = "circular" }),
                Module("light-3", "light", 8, 2, -1, new JObject { ["variant"] = "circular" }),
                Module("light-off", "light", 5, 6, -1, new JObject { ["variant"] = "circular" })));
            Drag((2.5, 2.5), (8.5, 2.5));
            AssertGone(host, "light-1", "light-2", "light-3");
            AssertAlive(host, "light-off");
        }

        /// <summary>
        /// Crossing an empty void gap (<c>hit == null</c>) mid-drag keeps the Delete gesture alive
        /// and projects onto the anchor plane instead of dropping ownership or cancelling the drag.
        /// </summary>
        [Test]
        public void DragAcrossVoidGapKeepsGestureAliveAndDeletesAcrossTheGap() {
            var cellsWithGap = Floor((x, y) => x >= 4 && x <= 6);
            Open(new JArray(
                Module("gate-1", "gate", 2, 4, FloorZ),
                Module("gate-2", "gate", 8, 4, FloorZ)), cellsWithGap);
            // Move over the hole at x=5 (hit == null), then finish at x=8.
            Drag((2.5, 4.5), (5.5, 4.5), (8.5, 4.5));
            AssertGone(host, "gate-1", "gate-2");
        }

        /// <summary>
        /// Normalized sweep families stay accurate for direct sweep callers and non-line-deletable
        /// banks (escalators, walkways, lifts).
        /// </summary>
        [Test]
        public void ALegacyAndACurrentPieceAreOneNormalizedFamilyAndEscalatorBankSweeps() {
            Assert.AreEqual("bench:steel-1", StationSweep.FamilyOf(Record("bench", null)));
            Assert.AreEqual("bench:steel-1", StationSweep.FamilyOf(Record("bench", "steel-1")));
            Assert.AreEqual("bench:steel-1", StationSweep.FamilyOf(Record("bench", "no-such-bench")),
                "an unknown variant is the table's default piece");
            Assert.AreEqual("linemap:wall", StationSweep.FamilyOf(Record("linemap", null)));
            Assert.AreEqual("door:steel-1", StationSweep.FamilyOf(Record("door", null)));
            Assert.AreEqual("door:wood-2", StationSweep.FamilyOf(Record("door", "wood-2")));
            Assert.AreEqual("glass:1x1:", StationSweep.FamilyOf(Record("glass", null)));
            Assert.AreEqual("glass:2x2:", StationSweep.FamilyOf(Record("glass", "2x2")));
            Assert.AreEqual("sign:ceiling", StationSweep.FamilyOf(Record("sign", null)));
            Assert.AreEqual("shelf:dark-tall", StationSweep.FamilyOf(Record("shelf", null)));
            Assert.AreEqual("checkout:checkout:1", StationSweep.FamilyOf(Record("checkout", null, width: 9)));

            Open(new JArray(
                Module("esc-1", "escalator", 1, 2, FloorZ),
                Module("esc-2", "escalator", 4, 2, FloorZ),
                Module("esc-3", "escalator", 7, 2, FloorZ)));
            Drag((1.5, 2.5), (7.5, 2.5));
            AssertGone(host, "esc-1", "esc-2", "esc-3");
        }

        /// <summary>
        /// A block press is a rectangle dig for the whole gesture: crossing equipment on the
        /// rectangle takes it through the cell teardown, and a piece outside the rectangle
        /// survives untouched.
        /// </summary>
        [Test]
        public void ABlockRectangleCrossingEquipmentTakesTheEquipmentAndLeavesTheRest() {
            Open(new JArray(
                Module("bench-in", "bench", 3, 3, FloorZ, new JObject { ["variant"] = "steel-1" }),
                Module("tvm-in", "tvm", 4, 3, FloorZ),
                Module("bench-out", "bench", 8, 8, FloorZ, new JObject { ["variant"] = "steel-1" })));
            int revision = host.CurrentRevision;
            // Press a bare block at (1,1) and drag a deliberate rectangle to (5,3).
            Handle("pointer.down", Pointer(1.5, 1.5, timeMs: 1000));
            Assert.IsTrue(StationCellTool.HasGesture, "the block press armed the rectangle");
            Assert.IsFalse(StationCellTool.Gesture.Sweep, "a block press is a rectangle, not a module sweep");
            Handle("pointer.move", Pointer(5.5, 3.5, button: -1, buttons: 1, timeMs: 1400));
            Handle("pointer.up", Pointer(5.5, 3.5, timeMs: 1600));
            AssertGone(host, "bench-in", "tvm-in");
            AssertAlive(host, "bench-out");
            Assert.AreEqual(revision + 1, host.CurrentRevision);
            Assert.IsNull(host.Index.GetCell(3, 3, FloorZ), "the rectangle dug the floor under the bench");
            Assert.IsNotNull(host.Index.GetCell(8, 8, FloorZ), "the piece outside the rectangle is untouched");
        }

        /// <summary>
        /// Deleting a track or facility booth via Delete tool (B) reuses the rail/facility teardown,
        /// stripping derived platform-edge screens and auto-furnished benches in one commit.
        /// </summary>
        [Test]
        public void DeleteToolOnTrackAndBoothReusesOwningTeardowns() {
            var lines = new JArray {
                new JObject {
                    ["id"] = "1", ["name"] = "1号线", ["nameEn"] = "Line 1", ["colour"] = "#f5bb17",
                    ["stock"] = "A", ["cars"] = 6, ["power"] = "third-rail", ["psd"] = "full",
                    ["direction"] = "up", ["modelScale"] = 0.98,
                    ["headwayProfile"] = new JObject { ["peak"] = 180, ["offpeak"] = 240, ["late"] = 480 },
                },
            };
            Open(new JArray(
                Module("track-1", "track", 1, 2, FloorZ, new JObject { ["line"] = "1", ["power"] = "third-rail", ["dir"] = "up" }, w: 4, d: 2),
                Module("edge-1", "platform-edge", 1, 1, FloorZ, new JObject { ["line"] = "1", ["dir"] = "up", ["side"] = "right", ["psd"] = "full", ["from"] = "track-1" }, w: 4),
                Module("booth-1", "booth", 8, 6, FloorZ, new JObject { ["kind"] = "ticket" }, w: 3, d: 3),
                Module("booth-bench", "bench", 9, 7, FloorZ, new JObject { ["auto"] = true, ["variant"] = "office-1" })),
                lines: lines);

            Handle("pointer.down", Pointer(2.5, 2.5, timeMs: 1000));
            Handle("pointer.up", Pointer(2.5, 2.5, timeMs: 1030));
            AssertGone(host, "track-1", "edge-1");
            AssertAlive(host, "booth-1", "booth-bench");

            Handle("pointer.down", Pointer(8.5, 6.5, timeMs: 2000));
            Handle("pointer.up", Pointer(8.5, 6.5, timeMs: 2030));
            AssertGone(host, "booth-1", "booth-bench");
        }

        /// <summary>Undo puts every deleted piece back in one step, and the floor cells stay.</summary>
        [Test]
        public void UndoRestoresTheWholeDraggedDelete() {
            Open(new JArray(
                Module("bench-a", "bench", 1, 1, FloorZ, new JObject { ["variant"] = "steel-1" }),
                Module("bench-b", "bench", 5, 1, FloorZ, new JObject { ["variant"] = "steel-1" })));
            Drag((1.5, 1.5), (5.5, 1.5));
            AssertGone(host, "bench-a", "bench-b");
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out var code), code);
            AssertAlive(host, "bench-a", "bench-b");
            Assert.IsNotNull(host.Index.GetCell(1, 1, FloorZ));
            Assert.IsNotNull(host.Index.GetCell(5, 1, FloorZ));
        }

        /// <summary>
        /// Urinals and all loose equipment/decor (including snapped sign-bracket and psd-end-cover)
        /// support drag-delete identically via Delete tool (B) and Equipment right-click/drag, and
        /// every loose type is covered by <see cref="StationSweep.FamilyOf"/>.
        /// </summary>
        [Test]
        public void UrinalAndLooseEquipmentDragDeleteIdenticallyViaDeleteToolAndRightClick() {
            // Sweep family coverage for urinal, mirror, tunnel-fixture, tree, hanger, pillar, court,
            // electrical-cabinet variants, and psd-end-cover.
            Assert.AreEqual("urinal", StationSweep.FamilyOf(Record("urinal", null)));
            Assert.AreEqual("mirror:1x1", StationSweep.FamilyOf(Record("mirror", null)));
            Assert.AreEqual("tunnel-fixture:wall-light", StationSweep.FamilyOf(Record("tunnel-fixture", "wall-light")));
            Assert.AreEqual("tree:default", StationSweep.FamilyOf(Record("tree", null)));
            Assert.AreEqual("court:pickleball", StationSweep.FamilyOf(Record("court", "pickleball")));
            Assert.IsNull(StationSweep.FamilyOf(Record("court", "divider")));
            Assert.AreEqual("electrical-cabinet-regulated", StationSweep.FamilyOf(Record("electrical-cabinet", "regulated")));
            Assert.AreEqual("electrical-cabinet", StationSweep.FamilyOf(Record("electrical-cabinet", null)));

            // Both sign-bracket and psd-end-cover claim secondary button for right-drag delete.
            Assert.IsTrue(StationModuleRuns.SupportsRightDragDelete("urinal"));
            Assert.IsTrue(StationModuleRuns.SupportsRightDragDelete("sign-bracket"));
            Assert.IsTrue(StationModuleRuns.SupportsRightDragDelete("psd-end-cover"));

            // Delete tool (B) drag across urinals removes the row in one commit.
            Open(new JArray(
                Module("u-1", "urinal", 1, 2, FloorZ),
                Module("u-2", "urinal", 3, 2, FloorZ),
                Module("u-3", "urinal", 5, 2, FloorZ),
                Module("u-off", "urinal", 3, 7, FloorZ)));
            Drag((1.5, 2.5), (5.5, 2.5));
            AssertGone(host, "u-1", "u-2", "u-3");
            AssertAlive(host, "u-off");

            // Right-click drag with urinal armed removes the exact same row in one commit.
            Open(new JArray(
                Module("u-1", "urinal", 1, 2, FloorZ),
                Module("u-2", "urinal", 3, 2, FloorZ),
                Module("u-3", "urinal", 5, 2, FloorZ),
                Module("u-off", "urinal", 3, 7, FloorZ)));
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var selCode), selCode);
            StationToolSelection.ApplySettings(new JObject { ["moduleType"] = "urinal" });
            Assert.AreEqual("erase", StationToolSelection.RightClaim);
            Handle("pointer.down", Pointer(1.5, 2.5, button: 2, buttons: 2, timeMs: 1000));
            Handle("pointer.move", Pointer(5.5, 2.5, button: -1, buttons: 2, timeMs: 1300));
            Handle("pointer.up", Pointer(5.5, 2.5, button: 2, buttons: 0, timeMs: 1500));
            AssertGone(host, "u-1", "u-2", "u-3");
            AssertAlive(host, "u-off");
        }

        /// <summary>
        /// Fence right-drag matches Delete tool (B): locks to the clicked fence variant, ignores
        /// nonzero lineSpacing (step = 1), and starts dragging immediately on move without waiting
        /// for LongPressMs.
        /// </summary>
        [Test]
        public void FenceRightDragDeletesClickedVariantImmediatelyEvenWithSpacing() {
            Open(new JArray(
                Module("f-1", "fence", 1, 2, FloorZ, new JObject { ["variant"] = "street-picket" }),
                Module("f-2", "fence", 2, 2, FloorZ, new JObject { ["variant"] = "street-picket" }),
                Module("f-3", "fence", 3, 2, FloorZ, new JObject { ["variant"] = "street-picket" }),
                Module("f-off", "fence", 2, 6, FloorZ, new JObject { ["variant"] = "street-picket" })));
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var selCode), selCode);
            StationToolSelection.ApplySettings(new JObject {
                ["moduleType"] = "fence-road-hoop",
                ["lineSpacing"] = 2,
            });
            Assert.AreEqual("erase", StationToolSelection.RightClaim);
            // Quick drag (< LongPressMs) across all 3 street-picket panels while holding fence-road-hoop.
            Handle("pointer.down", Pointer(1.5, 2.5, button: 2, buttons: 2, timeMs: 1000));
            Handle("pointer.move", Pointer(3.5, 2.5, button: -1, buttons: 2, timeMs: 1040));
            Handle("pointer.up", Pointer(3.5, 2.5, button: 2, buttons: 0, timeMs: 1060));
            AssertGone(host, "f-1", "f-2", "f-3");
            AssertAlive(host, "f-off");
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out var undoCode), undoCode);
            AssertAlive(host, "f-1", "f-2", "f-3");
        }

        /// <summary>
        /// Escalator, walkway, and lift claim the secondary button (`RightClaim == "erase"`) and
        /// right-drag sweep same-family pieces in one undo step without digging bare blocks.
        /// </summary>
        [Test]
        public void EscalatorWalkwayAndLiftRightDragSweepSameFamily() {
            foreach (var palette in new[] { "escalator", "walkway", "lift" }) {
                Open(new JArray(
                    Module("p-1", palette, 1, 2, FloorZ),
                    Module("p-2", palette, 4, 2, FloorZ),
                    Module("keep-bench", "bench", 7, 2, FloorZ, new JObject { ["variant"] = "steel-1" })));
                Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var selCode), selCode);
                StationToolSelection.ApplySettings(new JObject { ["moduleType"] = palette });
                Assert.AreEqual("erase", StationToolSelection.RightClaim, palette + " must claim right button");
                Handle("pointer.down", Pointer(1.5, 2.5, button: 2, buttons: 2, timeMs: 1000));
                Handle("pointer.move", Pointer(4.5, 2.5, button: -1, buttons: 2, timeMs: 1250));
                Handle("pointer.move", Pointer(7.5, 2.5, button: -1, buttons: 2, timeMs: 1350));
                Handle("pointer.up", Pointer(7.5, 2.5, button: 2, buttons: 0, timeMs: 1450));
                AssertGone(host, "p-1", "p-2");
                AssertAlive(host, "keep-bench");
                Assert.IsTrue(StationEditSession.TryUndo(host, out _, out var undoCode), undoCode);
                AssertAlive(host, "p-1", "p-2");
            }
        }

        /// <summary>
        /// Regression guard: hovering or refreshing hover after switching from the picker tool to
        /// elevator, escalator, or walkway must never delete modules under the cursor or mutate
        /// the document revision.
        /// </summary>
        [Test]
        public void EscalatorWalkwayAndLiftHoverNeverDeletesModules() {
            foreach (var palette in new[] { "lift", "escalator", "walkway" }) {
                var sameKind = palette == "lift"
                    ? new JObject {
                        ["id"] = "p-1", ["type"] = "lift", ["x"] = 8, ["y"] = 2, ["z"] = FloorZ,
                        ["w"] = 2, ["d"] = 2, ["rot"] = 0,
                        ["from"] = new JObject { ["x"] = 8, ["y"] = 2, ["z"] = FloorZ },
                        ["to"] = new JObject { ["x"] = 8, ["y"] = 2, ["z"] = FloorZ + 5 },
                        ["cfg"] = new JObject { ["rises"] = new JArray(5) },
                    }
                    : Module("p-1", palette, 8, 2, FloorZ);
                Open(new JArray(
                    Module("lawn-1", "lawn", 2, 2, FloorZ),
                    Module("bench-1", "bench", 5, 2, FloorZ, new JObject { ["variant"] = "steel-1" }),
                    sameKind));
                Assert.IsTrue(StationToolSelection.TrySelect("pick", out _, out var pickCode), pickCode);
                Handle("pointer.move", Pointer(2.5, 2.5, button: -1, buttons: 0, timeMs: 1000));
                Handle("pointer.down", Pointer(2.5, 2.5, button: 0, buttons: 1, timeMs: 1010));
                Handle("pointer.up", Pointer(2.5, 2.5, button: 0, buttons: 0, timeMs: 1020));

                int revisionBefore = host.CurrentRevision;
                Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var modCode), modCode);
                StationToolSelection.ApplySettings(new JObject { ["moduleType"] = palette });
                StationPointerRouter.OnToolChanged(host, "pick");
                StationPointerRouter.RefreshHover(host);
                Handle("pointer.move", Pointer(2.5, 2.5, button: -1, buttons: 0, timeMs: 1100));
                Handle("pointer.move", Pointer(5.5, 2.5, button: -1, buttons: 0, timeMs: 1150));
                Handle("pointer.move", Pointer(8.5, 2.5, button: -1, buttons: 0, timeMs: 1200));

                Assert.AreEqual(revisionBefore, host.CurrentRevision, palette + " hover must not commit edits");
                AssertAlive(host, "lawn-1", "bench-1", "p-1");
            }
        }

        /// <summary>A bare piece for the pure family-key question, built without a document read.</summary>
        static StationModuleRecord Record(string type, string variant, int width = 1) {
            var config = new Dictionary<string, string>(StringComparer.Ordinal);
            if (variant != null) config["variant"] = variant;
            var facts = new ModuleFacts {
                Id = "probe", Type = type, X = 0, Y = 0, Z = FloorZ, Width = width, Depth = 1,
                Config = new ModuleConfig(config),
            };
            return new StationModuleRecord("probe", type, 0, 0, FloorZ, 0, width, 1, 1, false,
                null, null, Array.Empty<string>(), "", facts);
        }
    }
}

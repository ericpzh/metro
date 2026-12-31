using System;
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
    /// Plan 29 §1: the block brush places on the **active depth plane** exactly as the
    /// reference does. `CameraSystem.pick` intersects the plane at `activeZ + 1` after a
    /// geometry miss and returns a non-solid cell at `activeZ`; `BlockTool` anchors an add
    /// on that cell (`hit.solid ? hit.place : hit.cell`) and an erase on `hit.cell` only.
    ///
    /// These cases drive the production router (`pointer.down` / `pointer.move` /
    /// `pointer.up`) through a real camera, world, cell renderer and committed index, so they
    /// pin the whole chain: the pick policy, the ghost's anchor, the write, the drawn result
    /// and the undo. A visible surface still wins ahead of the plane, an occupied ground cell
    /// is a no-op and an erase in empty air never synthesizes a removal.
    /// </summary>
    public sealed class StationWorkPlanePlacementTests {
        GameObject hostObject;
        GameObject cameraObject;
        StationGameHost host;
        StationViewRig rig;
        Camera camera;

        [SetUp]
        public void SetUp() {
            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();
            StationCellTool.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
            StationEditHost.ResetForTests();
            hostObject = new GameObject(StationGameHost.ObjectName);
            cameraObject = new GameObject("work plane camera");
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
            host.Coordinator.RegisterRenderer(new StationSurfaceModuleRenderer());
            host.Coordinator.RegisterRenderer(new StationEquipmentModuleRenderer());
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
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        // ------------------------------------------------------------------ fixture

        static string Envelope(JArray cells, int levelBase) => new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["savedAt"] = StationDocumentReader.FixedSavedAt,
            ["name"] = "work plane fixture",
            ["city"] = "guangzhou",
            ["seed"] = 7,
            ["levelBase"] = levelBase,
            ["storeyHeight"] = 5,
            ["static"] = new JObject {
                ["cells"] = cells ?? new JArray(),
                ["modules"] = new JArray(),
                ["lines"] = new JArray(),
            },
        }.ToString(Newtonsoft.Json.Formatting.None);

        /// <summary>A station whose only geometry is a small 4 × 4 floor slab at one depth.</summary>
        static JArray Slab(int z) {
            var cells = new JArray();
            for (int x = 0; x < 4; x++) {
                for (int y = 0; y < 4; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["fill"] = "solid" });
                }
            }
            return cells;
        }

        void Open(JArray cells, int levelBase, int level) {
            var opened = host.OpenDocument(Envelope(cells, levelBase), "file");
            Assert.IsTrue(opened.Accepted, opened.ToString());
            rig = StationViewFeature.Attach(host);
            StationEditFeature.Attach(host);
            // A fixed top-down orthographic view: every case addresses the same document
            // cell through the same pixel, so hover, press and release cannot disagree.
            Assert.IsTrue(rig.Execute(new JObject {
                ["type"] = "camera.snap",
                ["payload"] = new JObject { ["face"] = "top", ["ortho"] = true },
            }.ToString(Newtonsoft.Json.Formatting.None), out var snapCode), snapCode);
            // A 4 m fixture frames at ~4 m half-height; the void target sits outside that, and
            // `StationPointerEvent.ToScreen` clamps to the viewport, so zoom out to keep every
            // aimed document point inside the rendered view.
            Assert.IsTrue(rig.Execute(new JObject {
                ["type"] = "camera.zoom",
                ["payload"] = new JObject { ["factor"] = 6 },
            }.ToString(Newtonsoft.Json.Formatting.None), out var zoomCode), zoomCode);
            rig.Tick(0f);
            SetLevel(level);
            // 隐藏地面: the case is the work-plane fallback, and the visible street slab would
            // otherwise answer every downward ray before the plane can (it is exactly the
            // reference's own "ground hidden" case for placing in the void).
            Assert.IsTrue(rig.Execute(new JObject {
                ["type"] = "view.set",
                ["payload"] = new JObject { ["key"] = "ground", ["value"] = true },
            }.ToString(Newtonsoft.Json.Formatting.None), out var groundCode), groundCode);
            rig.Tick(0f);
            Assert.IsTrue(StationToolSelection.TrySelect("block", out _, out var toolCode), toolCode);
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

        /// <summary>The pixel of one document point, in the shell's top-left origin payload space.</summary>
        JObject Pointer(double docX, double docY, double docZ, int button = 0, int buttons = 1,
            double? timeMs = null) {
            var world = StationCoordinates.Point(new Vector3((float)docX, (float)docY, (float)docZ));
            var viewport = camera.WorldToViewportPoint(world);
            Assert.IsTrue(viewport.x > 0.02f && viewport.x < 0.98f && viewport.y > 0.02f && viewport.y < 0.98f,
                "the fixture aims through the rendered view, not a point the payload clamps: " + docX + "," + docY);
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

        JObject Handle(string type, JObject payload) => Handle(type, payload, out _);

        JObject Handle(string type, JObject payload, out string reason) {
            var reply = new JObject();
            Assert.IsTrue(StationPointerRouter.Handle(host, type, payload, reply, out var code, out reason),
                type + " " + payload + " -> " + code + " " + reason);
            return reply;
        }

        static JObject CellsOf(JObject reply) => reply["cells"] as JObject;

        /// <summary>The drawn cell at one authored block, read back through the picker.</summary>
        void AssertDrawn(int x, int y, int z) {
            var screen = camera.WorldToScreenPoint(StationCoordinates.Point(
                new Vector3(x + .5f, y + .5f, z + 1f)));
            var hit = StationScenePicker.Pick(host.Coordinator.World, camera, screen,
                rig.Visibility.State.ActiveLevel, rig.Visibility, null, false);
            Assert.IsNotNull(hit, "the committed cell must be a pickable drawn surface");
            Assert.IsTrue(hit.HasCell, "the cell (" + x + "," + y + "," + z + ") is drawn");
            Assert.AreEqual(new StationCellKey(x, y, z), hit.CellKey,
                "the drawn block at the aimed cell is the one the release laid");
        }

        static void AssertSolid(StationGameHost host, int x, int y, int z) {
            var cell = host.Index.GetCell(x, y, z);
            Assert.IsNotNull(cell, "cell (" + x + "," + y + "," + z + ") must exist");
            Assert.IsTrue(cell.IsSolid, "cell (" + x + "," + y + "," + z + ") must be solid");
        }

        /// <summary>An empty plan point well outside the fixture's floor slab, inside the view.</summary>
        const double VoidX = 10.5, VoidY = 10.5;

        // -------------------------------------------------------------------- cases

        [Test]
        public void ABlockPlacesInTheVoidAtANegativeDepth() {
            Open(Slab(-5), 0, -5);
            int revision = host.CurrentRevision;

            var down = Handle("pointer.down", Pointer(VoidX, VoidY, -4f));
            Assert.IsNull(down["miss"], "the plane answered instead of a miss: " + down);
            var cells = CellsOf(down);
            Assert.IsNotNull(cells, "the press drew a plan: " + down);
            Assert.AreEqual("add", (string)cells["kind"]);
            Assert.IsTrue((bool)cells["ok"], "the ghost drew the floating cell: " + cells);
            Assert.AreEqual(-5, (int)cells["cursor"][2], "the ghost sits at the edited depth");

            Handle("pointer.up", Pointer(VoidX, VoidY, -4f));
            Assert.AreEqual(revision + 1, host.CurrentRevision, "the release is one revision");
            AssertSolid(host, 10, 10, -5);
            AssertDrawn(10, 10, -5);

            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out var code), code);
            Assert.IsNull(host.Index.GetCell(10, 10, -5), "undo removes the floating block");
            Assert.AreEqual(revision + 2, host.CurrentRevision, "undo is one more revision");
        }

        [Test]
        public void ABlockPlacesInTheVoidAtAPositiveDepth() {
            Open(Slab(-5), 0, 5);
            int revision = host.CurrentRevision;
            var down = Handle("pointer.down", Pointer(VoidX, VoidY, 6f));
            var cells = CellsOf(down);
            Assert.IsNotNull(cells, down.ToString());
            Assert.AreEqual("add", (string)cells["kind"], "the press drew the add ghost: " + cells);
            Assert.AreEqual(5, (int)cells["cursor"][2]);
            Handle("pointer.up", Pointer(VoidX, VoidY, 6f));
            Assert.AreEqual(revision + 1, host.CurrentRevision);
            AssertSolid(host, 10, 10, 5);
            AssertDrawn(10, 10, 5);
        }

        [Test]
        public void AShiftedOriginPlacesOnItsOwnDepthPlane() {
            // levelBase 2 shifts the ladder to 2, 7, 12, …: the plane is still the edited
            // depth, and the authored cell keeps that level rather than a band index.
            Open(Slab(7), 2, 7);
            int revision = host.CurrentRevision;
            var down = Handle("pointer.down", Pointer(VoidX, VoidY, 8f));
            var cells = CellsOf(down);
            Assert.IsNotNull(cells, down.ToString());
            Assert.AreEqual("add", (string)cells["kind"], down.ToString());
            Assert.AreEqual(7, (int)cells["cursor"][2]);
            Handle("pointer.up", Pointer(VoidX, VoidY, 8f));
            Assert.AreEqual(revision + 1, host.CurrentRevision);
            AssertSolid(host, 10, 10, 7);
            AssertDrawn(10, 10, 7);
        }

        [Test]
        public void AVisibleNearerFaceStillWinsOverThePlane() {
            Open(Slab(-5), 0, -5);
            // Nothing drawn at the void pixel yet: the first press lays the floater.
            Handle("pointer.down", Pointer(VoidX, VoidY, -4f));
            Handle("pointer.up", Pointer(VoidX, VoidY, -4f));
            AssertSolid(host, 10, 10, -5);
            int revision = host.CurrentRevision;

            // The same pixel now meets that block's **drawn top**: the anchor is the cell above
            // it, so the next block stacks rather than landing on the plane again.
            var down = Handle("pointer.down", Pointer(VoidX, VoidY, -4f));
            var cells = CellsOf(down);
            Assert.IsNotNull(cells, down.ToString());
            Assert.AreEqual(-4, (int)cells["cursor"][2],
                "a visible surface ahead of the plane anchors one cell above it: " + cells);
            Handle("pointer.up", Pointer(VoidX, VoidY, -4f));
            Assert.AreEqual(revision + 1, host.CurrentRevision);
            AssertSolid(host, 10, 10, -4);
            AssertDrawn(10, 10, -4);
        }

        [Test]
        public void ARectangleDragGrowsFromThePlane() {
            Open(Slab(-5), 0, -5);
            int revision = host.CurrentRevision;
            // A deliberate press: 200 ms held and more than 4 px of travel (`LONG_PRESS_MS`).
            Handle("pointer.down", Pointer(VoidX, VoidY, -4f, timeMs: 1000));
            var aim = Handle("pointer.move", Pointer(12.5f, 12.5f, -4f, button: 0, buttons: 1, timeMs: 1200));
            var cells = CellsOf(aim);
            Assert.IsNotNull(cells, aim.ToString());
            Assert.AreEqual("add", (string)cells["kind"], aim.ToString());
            Assert.AreEqual(3, (int)cells["measure"]["length"], "a 3-cell run along x");
            Assert.AreEqual(3, (int)cells["measure"]["width"], "and along y");
            Assert.AreEqual(9, ((JArray)cells["accepted"]).Count,
                "the whole 3 × 3 footprint is accepted from the plane");

            Handle("pointer.up", Pointer(12.5f, 12.5f, -4f, timeMs: 1400));
            Assert.AreEqual(revision + 1, host.CurrentRevision, "the whole rectangle is one revision");
            for (int x = 10; x <= 12; x++) {
                for (int y = 10; y <= 12; y++) AssertSolid(host, x, y, -5);
            }
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out var code), code);
            Assert.IsNull(host.Index.GetCell(12, 12, -5), "one undo frame takes the whole rectangle");
        }

        [Test]
        public void OccupiedGroundIsANoOpInsteadOfAHole() {
            Open(Slab(-5), 0, 0);
            int revision = host.CurrentRevision;
            // At grade the untouched street is already floor: the plane answers with the grade
            // cell, the planner ignores it, so the release changes nothing and no hole record
            // is invented (`addCells` drops a hole only where a void record really exists).
            var down = Handle("pointer.down", Pointer(VoidX, VoidY, 1f));
            var cells = CellsOf(down);
            Assert.IsNotNull(cells, down.ToString());
            Assert.AreEqual(0, (int)cells["cursor"][2], "the plane cell is the grade ground itself");
            Assert.AreEqual(0, ((JArray)cells["accepted"]).Count,
                "an occupied ground cell is no candidate: " + down);
            Handle("pointer.up", Pointer(VoidX, VoidY, 1f));
            Assert.AreEqual(revision, host.CurrentRevision, "an occupied ground cell is not a write");
            Assert.IsNull(host.Index.GetCell(10, 10, 0), "no hole record was invented");
        }

        [Test]
        public void ABlockPlacesAnywhereOnTheVisibleGradeGridOutsideTheStreetSlab() {
            // Empty new station on grade (0 m) with street visible (HideGround = false):
            // the materialized street slab covers [-16, 16]^2 while the editing grid reaches [-25, 25]^2.
            var opened = host.OpenDocument(Envelope(new JArray(), 0), "file");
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
            SetLevel(0);
            Assert.IsFalse(rig.Visibility.State.HideGround, "ground is visible in default grade view");
            Assert.IsTrue(StationToolSelection.TrySelect("block", out _, out var toolCode), toolCode);

            // Aim at (-20, 0), outside the [-16, 16] materialized slab but inside the [-25, 25] grid.
            const double outsideX = -19.5, outsideY = 0.5;
            int revision = host.CurrentRevision;

            var move = Handle("pointer.move", Pointer(outsideX, outsideY, 1f, button: 0, buttons: 0));
            var hoverCells = CellsOf(move);
            Assert.IsNotNull(hoverCells, "hover outside street slab previews a block: " + move);
            Assert.AreEqual("add", (string)hoverCells["kind"]);
            Assert.AreEqual(1, ((JArray)hoverCells["accepted"]).Count,
                "virtual ground outside the materialized slab accepts a block at z = 1: " + hoverCells);
            Assert.AreEqual(1, (int)hoverCells["cursor"][2], "block lands on top of the street at z = 1");

            Handle("pointer.down", Pointer(outsideX, outsideY, 1f));
            Handle("pointer.up", Pointer(outsideX, outsideY, 1f));
            Assert.AreEqual(revision + 1, host.CurrentRevision, "click commits the block outside the slab");
            AssertSolid(host, -20, 0, 1);
            AssertDrawn(-20, 0, 1);

            // A dug void hole at grade (0, 0, 0) still refills at z = 0 rather than stacking at z = 1.
            var holeOpened = host.OpenDocument(Envelope(new JArray {
                new JObject { ["x"] = 0, ["y"] = 0, ["z"] = 0, ["fill"] = "void" },
            }, 0), "file");
            Assert.IsTrue(holeOpened.Accepted, holeOpened.ToString());
            SetLevel(0);
            var holeMove = Handle("pointer.move", Pointer(0.5, 0.5, 1f, button: 0, buttons: 0));
            var holeCells = CellsOf(holeMove);
            Assert.IsNotNull(holeCells, holeMove.ToString());
            Assert.AreEqual(0, (int)holeCells["cursor"][2], "a dug hole at grade still targets z = 0 to refill");
            Assert.AreEqual(1, ((JArray)holeCells["accepted"]).Count, "dug hole is accepted for refill");
        }

        [Test]
        public void EraseInTheVoidNeverSynthesizesARemoval() {
            Open(Slab(-5), 0, -5);
            int revision = host.CurrentRevision;
            int picksBefore = StationScenePicker.PickCount;
            var reply = Handle("pointer.down", Pointer(VoidX, VoidY, -4f, button: 2, buttons: 2));
            Assert.AreEqual(1, StationScenePicker.PickCount - picksBefore, "one scene pick per event");
            var eraseHit = reply["hit"] as JObject;
            Assert.AreEqual("none", eraseHit?["targetKind"]?.ToString(),
                "the secondary button resolves no work-plane cell: " + reply);
            Assert.IsNull(CellsOf(reply), "no erase plan is drawn in empty air");
            Assert.IsFalse(StationCellTool.HasGesture, "no erase gesture was armed");
            Handle("pointer.up", Pointer(VoidX, VoidY, -4f, button: 2, buttons: 0));
            Assert.AreEqual(revision, host.CurrentRevision, "erase-in-void changes nothing");
            Assert.IsNull(host.Index.GetCell(10, 10, -5), "and writes no cell");
        }

        [Test]
        public void AStationaryRefreshKeepsThePlaneItWouldClick() {
            Open(Slab(-5), 0, -5);
            var aim = Handle("pointer.move", Pointer(VoidX, VoidY, -4f, button: 0, buttons: 0));
            var cells = CellsOf(aim);
            Assert.IsNotNull(cells, aim.ToString());
            Assert.AreEqual("add", (string)cells["kind"], aim.ToString());
            Assert.AreEqual(-5, (int)cells["cursor"][2]);
            // R / a settings change re-aims the cached pointer through the same policy.
            Assert.IsTrue(StationPointerRouter.RefreshHover(host), "the stationary refresh re-aimed");
            Assert.AreEqual(-5, StationCellTool.Preview.Cursor.Z,
                "the refreshed ghost still sits on the edited depth plane");
        }

        [Test]
        public void ACommitReAimsTheGhostOnTheNextFrameNotInsideTheRelease() {
            // Plan 29 §3: the release pays its own scene pick and nothing else; the ghost under
            // the still pointer is re-aimed by one coalesced refresh on the following frame.
            Open(Slab(-5), 0, -5);
            int picks = StationScenePicker.PickCount;
            Handle("pointer.down", Pointer(VoidX, VoidY, -4f));
            Assert.AreEqual(picks + 1, StationScenePicker.PickCount, "the press resolves one pick");
            Handle("pointer.up", Pointer(VoidX, VoidY, -4f));
            Assert.AreEqual(picks + 2, StationScenePicker.PickCount,
                "the release resolves its own pick only, never a second one inside the install");
            Assert.IsTrue(host.HoverRefreshPending, "the commit asked for the coalesced re-aim");

            var update = typeof(StationGameHost).GetMethod("Update", BindingFlags.Instance | BindingFlags.NonPublic);
            Assert.IsNotNull(update, "the host tick is the frame that owns the deferred refresh");
            update.Invoke(host, null);
            Assert.AreEqual(picks + 3, StationScenePicker.PickCount, "the next frame re-aims exactly once");
            Assert.IsFalse(host.HoverRefreshPending);
            update.Invoke(host, null);
            Assert.AreEqual(picks + 3, StationScenePicker.PickCount, "an idle frame picks nothing");
        }

        [Test]
        public void ElevatedLevelFollowsDisplayedGridOverVisibleGroundAndGhostedLowerStoreys() {
            // Reproduces the 6 m elevated concourse case (`levelBase = 1`, `ActiveLevel = 6`)
            // with street ground visible (`HideGround = false`) and lower storeys ghosted
            // (`ShowLevels = true`): empty grid cells over the 0 m ground slab, a 0 m sidewalk,
            // and a ghosted 1 m lower slab must place at z = 6, while aiming at the existing
            // 6 m slab's top or side face extends from that existing geometry.
            var cells = Slab(6);
            // Add a ghosted lower-storey 1 m platform slab well outside the 6 m slab.
            for (int x = 6; x < 10; x++) {
                for (int y = 0; y < 4; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 1, ["fill"] = "solid" });
                }
            }
            var doc = new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "elevated 6m fixture",
                ["city"] = "guangzhou",
                ["seed"] = 7,
                ["levelBase"] = 1,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = new JArray {
                        new JObject { ["id"] = "grade-walk", ["type"] = "sidewalk", ["x"] = 10, ["y"] = 2, ["z"] = 0, ["rot"] = 0 },
                    },
                    ["lines"] = new JArray(),
                },
            }.ToString(Newtonsoft.Json.Formatting.None);

            var opened = host.OpenDocument(doc, "file");
            Assert.IsTrue(opened.Accepted, opened.ToString());
            rig = StationViewFeature.Attach(host);
            StationEditFeature.Attach(host);

            // Oblique perspective view looking down at the 6 m concourse so the camera ray through
            // empty 6 m grid passes onward onto the visible 0 m street slab (at shifted XY).
            camera.orthographic = false;
            camera.fieldOfView = 45f;
            camera.transform.position = StationCoordinates.Point(new Vector3(8f, -14f, 24f));
            camera.transform.LookAt(StationCoordinates.Point(new Vector3(6f, 2f, 7f)));
            rig.Tick(0f);
            SetLevel(6);
            Assert.IsFalse(rig.Visibility.State.HideGround, "ground remains visible");
            Assert.IsTrue(rig.Visibility.State.ShowLevels, "other levels remain ghosted");
            Assert.IsTrue(StationToolSelection.TrySelect("block", out _, out var toolCode), toolCode);

            // 1. Hover & click on empty 6 m grid directly over visible 0 m street ground at (11.5, 6.5, 7):
            // must place at (11, 6, 6), NOT down on top of the 0 m ground slab at z = 1.
            int rev = host.CurrentRevision;
            var overGroundMove = Handle("pointer.move", Pointer(11.5, 6.5, 7.0, button: 0, buttons: 0));
            var overGroundCells = CellsOf(overGroundMove);
            Assert.IsNotNull(overGroundCells, overGroundMove.ToString());
            Assert.AreEqual(11, (int)overGroundCells["cursor"][0], "x follows the 6 m grid under cursor");
            Assert.AreEqual(6, (int)overGroundCells["cursor"][1], "y follows the 6 m grid under cursor");
            Assert.AreEqual(6, (int)overGroundCells["cursor"][2], "z follows the displayed 6 m grid level");

            Handle("pointer.down", Pointer(11.5, 6.5, 7.0));
            Handle("pointer.up", Pointer(11.5, 6.5, 7.0));
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            AssertSolid(host, 11, 6, 6);
            Assert.IsNull(host.Index.GetCell(11, 6, 1), "must not place on the lower ground plane");

            // 2. Hover & click over the ghosted 1 m lower platform slab (aim at 7.5, 1.5 on the 6 m grid):
            // must land on the 6 m grid (7, 1, 6), NOT stack on the ghosted 1 m slab at z = 2.
            rev = host.CurrentRevision;
            var overLowerMove = Handle("pointer.move", Pointer(7.5, 1.5, 7.0, button: 0, buttons: 0));
            var overLowerCells = CellsOf(overLowerMove);
            Assert.IsNotNull(overLowerCells, overLowerMove.ToString());
            Assert.AreEqual(7, (int)overLowerCells["cursor"][0]);
            Assert.AreEqual(1, (int)overLowerCells["cursor"][1]);
            Assert.AreEqual(6, (int)overLowerCells["cursor"][2], "ghosted 1 m slab below must not steal 6 m placement");
            Handle("pointer.down", Pointer(7.5, 1.5, 7.0));
            Handle("pointer.up", Pointer(7.5, 1.5, 7.0));
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            AssertSolid(host, 7, 1, 6);
            Assert.IsNull(host.Index.GetCell(7, 1, 2));

            // 3. Hover over the ghosted 0 m sidewalk tile column (aim at 10.5, 2.5 on the 6 m grid):
            // must also stay at z = 6 rather than dropping onto the 0 m sidewalk.
            var overSidewalkMove = Handle("pointer.move", Pointer(10.5, 2.5, 7.0, button: 0, buttons: 0));
            var overSidewalkCells = CellsOf(overSidewalkMove);
            Assert.IsNotNull(overSidewalkCells, overSidewalkMove.ToString());
            Assert.AreEqual(6, (int)overSidewalkCells["cursor"][2], "ghosted 0 m sidewalk must not steal 6 m placement");

            // 4. Extending from existing 6 m geometry: top face of the 6 m slab stacks at z = 7.
            rev = host.CurrentRevision;
            var topMove = Handle("pointer.move", Pointer(2.5, 2.5, 7.0, button: 0, buttons: 0));
            var topCells = CellsOf(topMove);
            Assert.IsNotNull(topCells, topMove.ToString());
            Assert.AreEqual(2, (int)topCells["cursor"][0]);
            Assert.AreEqual(2, (int)topCells["cursor"][1]);
            Assert.AreEqual(7, (int)topCells["cursor"][2], "existing 6 m slab top still stacks at z = 7");
            Handle("pointer.down", Pointer(2.5, 2.5, 7.0));
            Handle("pointer.up", Pointer(2.5, 2.5, 7.0));
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            AssertSolid(host, 2, 2, 7);

            // 5. Extending horizontally from the south (-Y) side face of the 6 m slab at (1, 0, 6) -> (1, -1, 6).
            rev = host.CurrentRevision;
            var sideMove = Handle("pointer.move", Pointer(1.5, 0.0, 6.5, button: 0, buttons: 0));
            var sideCells = CellsOf(sideMove);
            Assert.IsNotNull(sideCells, sideMove.ToString());
            Assert.AreEqual(1, (int)sideCells["cursor"][0]);
            Assert.AreEqual(-1, (int)sideCells["cursor"][1], "south side face extends to y = -1");
            Assert.AreEqual(6, (int)sideCells["cursor"][2], "side extension stays at z = 6");
            Handle("pointer.down", Pointer(1.5, 0.0, 6.5));
            Handle("pointer.up", Pointer(1.5, 0.0, 6.5));
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            AssertSolid(host, 1, -1, 6);

            // 6. Wall tool at 6 m over visible 0 m street ground also anchors at z = 6 (not z = 1).
            Assert.IsTrue(StationToolSelection.TrySelect("wall", out _, out var wallCode), wallCode);
            var wallMove = Handle("pointer.move", Pointer(12.5, 6.5, 7.0, button: 0, buttons: 0));
            var wallCells = CellsOf(wallMove);
            Assert.IsNotNull(wallCells, wallMove.ToString());
            Assert.AreEqual(6, (int)wallCells["cursor"][2], "wall tool over visible ground anchors at 6 m");
        }

        [Test]
        public void EmptyUndergroundLevelPlacesAtActiveDepthBeneathVisibleGhostedGround() {
            // Blank station switched to -5 m with street ground still visible (`HideGround = false`,
            // `ShowLevels = true`): because -5 m is empty, the 0 m ground slab ghosts above it.
            // Placing a block must pass through the ghosted 0 m ground and land at z = -5.
            var opened = host.OpenDocument(Envelope(new JArray(), 0), "file");
            Assert.IsTrue(opened.Accepted, opened.ToString());
            rig = StationViewFeature.Attach(host);
            StationEditFeature.Attach(host);
            Assert.IsTrue(rig.Execute(new JObject {
                ["type"] = "camera.snap",
                ["payload"] = new JObject { ["face"] = "top", ["ortho"] = true },
            }.ToString(Newtonsoft.Json.Formatting.None), out var snapCode), snapCode);
            Assert.IsTrue(rig.Execute(new JObject {
                ["type"] = "camera.zoom",
                ["payload"] = new JObject { ["factor"] = 4 },
            }.ToString(Newtonsoft.Json.Formatting.None), out var zoomCode), zoomCode);
            rig.Tick(0f);
            SetLevel(-5);
            Assert.IsFalse(rig.Visibility.State.HideGround, "ground remains visible");
            Assert.IsTrue(StationToolSelection.TrySelect("block", out _, out var toolCode), toolCode);

            int rev = host.CurrentRevision;
            var move = Handle("pointer.move", Pointer(2.5, 2.5, -4.0, button: 0, buttons: 0));
            var cells = CellsOf(move);
            Assert.IsNotNull(cells, move.ToString());
            Assert.AreEqual(-5, (int)cells["cursor"][2], "empty -5 m level places at -5 m despite ghosted 0 m ground above");
            Handle("pointer.down", Pointer(2.5, 2.5, -4.0));
            Handle("pointer.up", Pointer(2.5, 2.5, -4.0));
            Assert.AreEqual(rev + 1, host.CurrentRevision);
            AssertSolid(host, 2, 2, -5);
            Assert.IsNull(host.Index.GetCell(2, 2, 1), "must not place on top of the ghosted 0 m ground");
        }

        [Test]
        public void GroundOnlyModuleDoesNotFollowHiddenGroundVirtualGridAndPlacesOnActualFloor() {
            // Active level is grade (0 m) with street ground hidden (`HideGround = true`) and a real
            // floor slab visible below at z = -5. A ground-only non-structure element (`rail-signal`)
            // must not preview or place on the hidden-ground virtual grid, and must still place on the
            // actual visible floor below.
            Open(Slab(-5), 0, 0);
            Assert.IsTrue(rig.Visibility.State.HideGround, "ground is hidden so grade has only the virtual grid");
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var toolCode), toolCode);
            StationToolSelection.ApplySettings(new JObject { ["moduleType"] = "rail-signal" });

            int rev = host.CurrentRevision;
            Handle("pointer.move", Pointer(VoidX, VoidY, 1f, button: 0, buttons: 0));
            Assert.IsNull(StationEditSession.Plan?.Candidate,
                "ground-only module must not preview on the virtual grid when ground is hidden");

            var down = Handle("pointer.down", Pointer(VoidX, VoidY, 1f));
            Assert.AreEqual("floor", (string)down["reason"],
                "clicking a ground-only module on empty virtual grid refuses with floor: " + down);
            Handle("pointer.up", Pointer(VoidX, VoidY, 1f));
            Assert.AreEqual(rev, host.CurrentRevision, "no module is committed on the virtual grid");
            Assert.AreEqual(0, host.Index.ModulesOfType("rail-signal").Count);

            // Aiming at the actual visible floor slab at z = -5 previews and commits on that floor.
            Handle("pointer.move", Pointer(1.5, 1.5, -4f, button: 0, buttons: 0));
            Assert.IsNotNull(StationEditSession.Plan?.Candidate, "visible floor produces a valid candidate");
            Assert.IsTrue(StationEditSession.Plan.Ok, "actual floor is valid: " + StationEditSession.Plan.Reason);
            Assert.AreEqual(-5, StationEditSession.Plan.Candidate.Z, "candidate sits on the actual z = -5 floor");

            Handle("pointer.down", Pointer(1.5, 1.5, -4f));
            Handle("pointer.up", Pointer(1.5, 1.5, -4f));
            Assert.AreEqual(rev + 1, host.CurrentRevision, "click on actual floor commits the rail-signal");
            var placed = host.Index.ModulesOfType("rail-signal");
            Assert.AreEqual(1, placed.Count);
            Assert.AreEqual(1, placed[0].X);
            Assert.AreEqual(1, placed[0].Y);
            Assert.AreEqual(-5, placed[0].Z);
        }

        [Test]
        public void GroundOnlyModuleDoesNotFollowEmptyDepthVirtualGrid() {
            // At a non-grade level (-5 m), hovering or clicking a ground-only module over empty air
            // (virtual grid only) must not show a floating preview or commit.
            Open(Slab(-5), 0, -5);
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var toolCode), toolCode);
            StationToolSelection.ApplySettings(new JObject { ["moduleType"] = "rail-signal" });

            int rev = host.CurrentRevision;
            Handle("pointer.move", Pointer(VoidX, VoidY, -4f, button: 0, buttons: 0));
            Assert.IsNull(StationEditSession.Plan?.Candidate,
                "ground-only module must not preview on empty depth virtual grid");

            var down = Handle("pointer.down", Pointer(VoidX, VoidY, -4f));
            Assert.AreEqual("floor", (string)down["reason"]);
            Handle("pointer.up", Pointer(VoidX, VoidY, -4f));
            Assert.AreEqual(rev, host.CurrentRevision);

            // Same for a non-run ground-only module (single-click Place path).
            StationToolSelection.ApplySettings(new JObject { ["moduleType"] = "exit" });
            Handle("pointer.move", Pointer(VoidX, VoidY, -4f, button: 0, buttons: 0));
            Assert.IsNull(StationEditSession.Plan?.Candidate,
                "non-run ground-only module must not preview on empty depth virtual grid");
            var exitDown = Handle("pointer.down", Pointer(VoidX, VoidY, -4f), out var exitReason);
            Assert.AreEqual("floor", exitReason, "non-run ground-only module refuses with floor: " + exitDown);
            Assert.AreEqual(rev, host.CurrentRevision);
        }

        [Test]
        public void GroundOnlyModuleStillPlacesOnVisibleStreetGroundOutsideMeshWindow() {
            // When street ground IS visible (`HideGround = false`), untouched street outside the
            // materialized mesh window is actual visible ground (`WorkPlane.Solid == true`), so
            // ground-only equipment still previews and places on it.
            var opened = host.OpenDocument(Envelope(new JArray(), 0), "file");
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
            SetLevel(0);
            Assert.IsFalse(rig.Visibility.State.HideGround, "ground is visible");
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var toolCode), toolCode);
            StationToolSelection.ApplySettings(new JObject { ["moduleType"] = "rail-signal" });

            const double outsideX = -19.5, outsideY = 0.5;
            int rev = host.CurrentRevision;
            Handle("pointer.move", Pointer(outsideX, outsideY, 1f, button: 0, buttons: 0));
            Assert.IsNotNull(StationEditSession.Plan?.Candidate, "visible virtual street ground produces a candidate");
            Assert.IsTrue(StationEditSession.Plan.Ok, "visible street ground is valid: " + StationEditSession.Plan.Reason);
            Assert.AreEqual(0, StationEditSession.Plan.Candidate.Z);

            var down = Handle("pointer.down", Pointer(outsideX, outsideY, 1f));
            var up = Handle("pointer.up", Pointer(outsideX, outsideY, 1f));
            Assert.AreEqual(rev + 1, host.CurrentRevision, "down=" + down + " up=" + up);
            var placed = host.Index.ModulesOfType("rail-signal");
            Assert.AreEqual(1, placed.Count);
            Assert.AreEqual(-20, placed[0].X);
            Assert.AreEqual(0, placed[0].Y);
            Assert.AreEqual(0, placed[0].Z);
        }

        [TestCase("tall", 27, 25, 45)]
        [TestCase("village", 8, 11, 14)]
        [TestCase("apartments", 36, 14, 25)]
        [TestCase("residence", 24, 21, 68)]
        [TestCase("store", 9, 10, 5)]
        [TestCase("shopfront", 14, 12, 9)]
        [TestCase("qilou", 12, 16, 14)]
        [TestCase("mall", 44, 32, 23)]
        [TestCase("office", 30, 28, 96)]
        public void BuildingPlacesOnVirtualStreetOutsideMeshWindowFromAboveGroundLevelAndExpandsGroundWindow(
            string variant, int width, int depth, int height) {
            // On above-ground levels (e.g. Tanwei 1F = 1 m) with street ground visible, a backdrop
            // building aimed past the materialized ground edge still lands on virtual ground at z = 0
            // and expands the padded ground window to cover its entire rotated footprint.
            var opened = host.OpenDocument(Envelope(new JArray(), 1), "file");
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
            SetLevel(1);
            Assert.IsFalse(rig.Visibility.State.HideGround, "ground is visible at 1F = 1 m");
            Assert.IsTrue(StationToolSelection.TrySelect("module", out _, out var toolCode), toolCode);
            StationToolSelection.ApplySettings(new JObject {
                ["moduleType"] = "building-" + variant,
                ["rotation"] = 2,
            });

            const double outsideX = -19.5, outsideY = 0.5;
            int rev = host.CurrentRevision;
            Handle("pointer.move", Pointer(outsideX, outsideY, 1f, button: 0, buttons: 0));
            Assert.IsNotNull(StationEditSession.Plan?.Candidate, "virtual street fallback produces a building candidate");
            Assert.IsTrue(StationEditSession.Plan.Ok, "building on virtual street is valid: " + StationEditSession.Plan.Reason);
            Assert.AreEqual(0, StationEditSession.Plan.Candidate.Z);

            var down = Handle("pointer.down", Pointer(outsideX, outsideY, 1f));
            var up = Handle("pointer.up", Pointer(outsideX, outsideY, 1f));
            Assert.AreEqual(rev + 1, host.CurrentRevision, "down=" + down + " up=" + up);
            var placed = host.Index.ModulesOfType("building");
            Assert.AreEqual(1, placed.Count);
            Assert.AreEqual(-20, placed[0].X);
            Assert.AreEqual(0, placed[0].Y);
            Assert.AreEqual(0, placed[0].Z);

            host.Index.GetPaddedGroundWindow(StationIndex.DefaultGroundMargin, out int gx0, out int gy0, out int gx1, out int gy1);
            Assert.AreEqual(variant, placed[0].Config.Text("variant"));
            Assert.AreEqual((width, (double)depth, (double)height), StationFootprints.FloorDecorSpec(placed[0]));
            Assert.LessOrEqual(gx0, -20 - (width - 1) - StationIndex.DefaultGroundMargin);
            Assert.LessOrEqual(gy0, -(depth - 1) - StationIndex.DefaultGroundMargin);
        }
    }
}

using System;
using System.Collections.Generic;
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
    /// Plan 27 §6: the bore's own structure (`build/model/TunnelShell.ts`). Boring a 隧道 clears
    /// the rock above its bed and walls the cut with an owned shell, and lifting the bore strips
    /// exactly that shell  the tag is the bore's own, distinct from derived auto-walls.
    /// </summary>
    public sealed class StationTunnelShellTests {
        StationGameHost host;
        GameObject hostObject;

        [SetUp]
        public void SetUp() {
            StationEditSession.Reset();
            StationToolSelection.Reset();
            hostObject = new GameObject(StationGameHost.ObjectName);
            host = hostObject.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            awake.Invoke(host, null);
            var opened = host.OpenDocument(Save(), "file");
            Assert.IsTrue(opened.Accepted, opened.ToString());
        }

        [TearDown]
        public void TearDown() {
            StationEditHost.ResetForTests();
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            hostObject = null;
            host = null;
            StationEditSession.Reset();
            StationToolSelection.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        /// <summary>
        /// A 12 × 12 slab at 0 with a 3 m rock layer over a six-cell strip at y = 5, and one rail
        /// ending at (6, 5) so a bore can be hung off it.
        /// </summary>
        static string Save() {
            var cells = new JArray();
            for (int x = 0; x < 12; x++) {
                for (int y = 0; y < 12; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                }
            }
            for (int x = 0; x < 12; x++) {
                for (int y = 5; y < 6; y++) {
                    for (int z = 1; z <= 3; z++) {
                        cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["fill"] = "solid" });
                    }
                }
            }
            var modules = new JArray {
                new JObject {
                    ["id"] = "track-source", ["type"] = "track", ["x"] = 2, ["y"] = 5, ["z"] = 0,
                    ["rot"] = 0, ["w"] = 4, ["d"] = 1, ["cfg"] = new JObject { ["line"] = "1", ["power"] = "third-rail" },
                },
            };
            return new JObject {
                ["format"] = "metro-save", ["formatVersion"] = 1, ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "Tunnel fixture", ["nameEn"] = "", ["city"] = "guangzhou", ["seed"] = 1234567,
                ["levelBase"] = 0, ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = cells, ["modules"] = modules, ["lines"] = new JArray() },
            }.ToString(Newtonsoft.Json.Formatting.None);
        }

        StationModuleRecord Source() {
            foreach (var module in host.Index.Document.Modules) if (module.Id == "track-source") return module;
            return null;
        }

        bool HasTag(int x, int y, int z, string tag) {
            foreach (var cell in host.Index.Document.Cells) {
                if (cell.X != x || cell.Y != y || cell.Z != z) continue;
                foreach (var cellTag in cell.Tags) if (cellTag == tag) return true;
            }
            return false;
        }

        [Test]
        public void BoringClearsTheRockAndWallsTheCutInOneRevision() {
            StationToolSelection.TrySelect("tunnel", out _, out _);
            StationToolSelection.ApplySettings(new JObject { ["tunnelLength"] = 8, ["tunnelLining"] = "blocks" });
            int revision = host.CurrentRevision;
            Assert.IsTrue(StationTunnelTool.Begin(host, StationCellFixture.Hit(5, 5, 0, true),
                StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 0), 0, out var code, out var reason),
                code ?? reason);
            Assert.AreEqual(revision + 1, host.CurrentRevision, "the track and its shell are one gesture");
            // The rock over the bore is gone; the cut is walled and roofed with the owned tag.
            string trackId = null;
            foreach (var module in host.Index.Document.Modules) if (module.Type == "track" && module.Id != "track-source") trackId = module.Id;
            Assert.IsNotNull(trackId, "a bore was added");
            string tag = StationTunnelShell.Tag(trackId);
            bool anyShell = false, anyRockAbove = false;
            foreach (var cell in host.Index.Document.Cells) {
                foreach (var cellTag in cell.Tags) if (cellTag == tag) anyShell = true;
                if (cell.Z > 0 && cell.Z <= 3 && cell.X >= 6 && cell.Y == 5) anyRockAbove = true;
            }
            Assert.IsTrue(anyShell, "the bore is walled with its own shell tag");
            Assert.IsFalse(anyRockAbove, "the rock over the bore is cleared");
        }

        [Test]
        public void BoringThenLiftingTheBoreRestoresTheCells() {
            StationToolSelection.TrySelect("tunnel", out _, out _);
            StationToolSelection.ApplySettings(new JObject { ["tunnelLength"] = 8, ["tunnelLining"] = "blocks" });
            Assert.IsTrue(StationTunnelTool.Begin(host, StationCellFixture.Hit(5, 5, 0, true),
                StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 0), 0, out var code, out var reason),
                code ?? reason);
            int afterBore = host.Index.Document.Cells.Count;
            // The secondary press on the bored rail lifts it and strips its shell.
            Assert.IsTrue(StationTunnelTool.Begin(host, StationCellFixture.Hit(8, 5, 0, true),
                StationPointerEvent.Synthetic(100, 100, 800, 600, button: 2, timeMs: 100), 2, out code, out reason),
                code ?? reason);
            bool anyShell = false;
            foreach (var cell in host.Index.Document.Cells)
                foreach (var cellTag in cell.Tags)
                    if (cellTag.StartsWith(StationTunnelShell.TagRoot + ":", StringComparison.Ordinal)) anyShell = true;
            Assert.IsFalse(anyShell, "the shell is stripped with its bore");
            Assert.Less(host.Index.Document.Cells.Count, afterBore, "and the cut cells are gone");
        }

        [TestCase("round")]
        [TestCase("none")]
        public void MeshAndBareTunnelsCommitWithoutBlockShells(string lining) {
            StationToolSelection.TrySelect("tunnel", out _, out _);
            StationToolSelection.ApplySettings(new JObject { ["tunnelLength"] = 4, ["tunnelLining"] = lining });
            var hit = StationCellFixture.Hit(5, 5, 0, true);
            var plan = StationTunnelTool.Plan(host, hit, false);
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual(lining, plan.Track.Text("tunnelLining"));
            Assert.IsTrue(StationTunnelTool.Begin(host, hit,
                StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 0), 0,
                out var code, out var reason), code ?? reason);
            Assert.IsEmpty(StationTunnelShell.Strip(host.Index, plan.Track.Id));
            Assert.IsFalse(host.Index.GetCell(6, 5, 2)?.IsSolid == true);
            Assert.AreEqual(lining == "round", StationFootprints.IsGroundHole(host.Index, 6, 3));
            var world = StationCellEditWorld.Build(host.Index);
            Assert.AreEqual(lining == "round", world.IsTrackCell(6, 3, 2));
        }

        [Test]
        public void CircularMeshFitsBlockFacesAndIncludesLampsAndCables() {
            var lining = StationTunnelMeshes.Lining(4, 3);
            var bottomMesh = lining.Casing.ToMesh("tunnel test bottom");
            var topMesh = lining.CasingTop.ToMesh("tunnel test top");
            try {
                var combined = bottomMesh.bounds;
                combined.Encapsulate(topMesh.bounds);
                Assert.AreEqual(4, combined.size.x, 1e-5);
                Assert.AreEqual(6, combined.size.y, 1e-5);
                Assert.AreEqual(5, combined.size.z, 1e-5);
                Assert.AreEqual(lining.Concrete.VertexCount, lining.LiningColours.Count);
                Assert.AreEqual(lining.ConcreteTop.VertexCount, lining.LiningColoursTop.Count);
                Assert.Greater(lining.TopLamp.TriangleCount, 0);
                Assert.Greater(lining.Copper.TriangleCount, 0);
                Assert.Greater(lining.Walkway.TriangleCount, 0);
            } finally {
                UnityEngine.Object.DestroyImmediate(bottomMesh);
                UnityEngine.Object.DestroyImmediate(topMesh);
            }
        }

        [Test]
        public void ParallelTunnelsShareTheCasingFaceAtFourMetres() {
            var doc = JObject.Parse(Save());
            var modules = (JArray)doc["static"]["modules"];
            var first = (JObject)modules[0];
            first["d"] = 3;
            first["cfg"]["tunnel"] = true;
            first["cfg"]["tunnelLining"] = "round";
            var neighbor = (JObject)first.DeepClone();
            neighbor["id"] = "parallel";
            neighbor["y"] = 9;
            modules.Add(neighbor);
            Assert.IsTrue(host.OpenDocument(doc.ToString(), "file").Accepted);

            var firstRun = host.Index.GetModule("track-source");
            var otherRun = host.Index.GetModule("parallel");
            var tracks = new[] { firstRun.Facts, otherRun.Facts };
            var left = StationTunnelRules.Envelope(firstRun.Facts, tracks);
            var right = StationTunnelRules.Envelope(otherRun.Facts, tracks);
            Assert.AreEqual(left.Y1, right.Y0);
            var casing = StationTunnelRules.Casing(firstRun.Facts, tracks);
            Assert.AreEqual(2.5f, casing.Negative);
            Assert.AreEqual(2f, casing.Positive);
            var mesh = StationTunnelMeshes.Lining(4, 3, casing).Casing.ToMesh("paired bore test");
            try { Assert.AreEqual(4.5f, mesh.bounds.size.z, 1e-5); }
            finally { UnityEngine.Object.DestroyImmediate(mesh); }
        }

        [TestCase(-5, true)]
        [TestCase(5, true)]
        [TestCase(-4, false)]
        [TestCase(4, false)]
        public void RoundTunnelPlacementSharesTheCasingWithAnAdjacentStorey(int existingZ, bool fits) {
            var doc = JObject.Parse(Save());
            var modules = (JArray)doc["static"]["modules"];
            var source = (JObject)modules[0];
            source["d"] = 3;
            var existing = (JObject)source.DeepClone();
            existing["id"] = "stacked";
            existing["x"] = 6;
            existing["z"] = existingZ;
            existing["cfg"]["tunnel"] = true;
            existing["cfg"]["tunnelLining"] = "round";
            modules.Add(existing);
            Assert.IsTrue(host.OpenDocument(doc.ToString(), "file").Accepted);
            StationToolSelection.TrySelect("tunnel", out _, out _);
            StationToolSelection.ApplySettings(new JObject { ["tunnelLength"] = 4, ["tunnelLining"] = "round" });

            var hit = StationCellFixture.Hit(5, 5, 0, true);
            var plan = StationTunnelTool.Plan(host, hit, false);
            Assert.AreEqual(fits, plan.Ok, plan.Reason);
            int revision = host.CurrentRevision;
            bool placed = StationTunnelTool.Begin(host, hit,
                StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 0), 0,
                out var code, out var reason);
            Assert.AreEqual(fits, placed, code ?? reason);
            Assert.AreEqual(revision + (fits ? 1 : 0), host.CurrentRevision);
            if (!fits) {
                CollectionAssert.Contains(plan.ColliderIds, "stacked");
                return;
            }

            var tracks = new List<ModuleFacts>();
            foreach (var track in host.Index.ModulesOfType("track")) {
                if (StationTunnelRules.IsRound(track.Config)) tracks.Add(track.Facts);
            }
            tracks.Sort((a, b) => a.Z.CompareTo(b.Z));
            Assert.AreEqual(2, tracks.Count);
            Assert.AreEqual(5, tracks[1].Z - tracks[0].Z);
            double sharedFace = StationTunnelRules.Envelope(tracks[0], tracks).Z1;
            Assert.AreEqual(sharedFace, StationTunnelRules.Envelope(tracks[1], tracks).Z0);
            for (int i = 0; i < tracks.Count; i++) {
                var track = tracks[i];
                var casing = StationTunnelRules.Casing(track, tracks);
                var lined = StationTunnelMeshes.Lining(track.Width, track.Depth, casing);
                var mesh = (i == 0 ? lined.CasingTop : lined.Casing).ToMesh("stacked bore test");
                try { Assert.AreEqual(sharedFace, track.Z + (i == 0 ? mesh.bounds.max.y : mesh.bounds.min.y), 1e-5); }
                finally { UnityEngine.Object.DestroyImmediate(mesh); }
            }

            var parent = new GameObject("stacked tunnel preview");
            var material = new Material(Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color"));
            List<Mesh> previewMeshes = null;
            try {
                var upper = tracks[1];
                var palette = StationStreetModuleRenderer.TrackPreviewPalette.Uniform(material);
                Assert.IsTrue(StationStreetModuleRenderer.TryBuildTrackPreview(host.Index.Document, host.Index,
                    null, upper, parent.transform, palette, out var preview, out previewMeshes, out var bedTop));
                var bed = preview.transform.Find("track-bed").GetComponent<MeshFilter>().sharedMesh;
                Assert.Greater(upper.Z + bed.bounds.min.y, sharedFace, "the upper track bed stays above the lower casing");
                Assert.AreEqual(StationRailGeometry.BedTop(StationRailGeometry.DefaultScale), bedTop, 1e-5);
            } finally {
                if (previewMeshes != null) foreach (var mesh in previewMeshes) UnityEngine.Object.DestroyImmediate(mesh);
                UnityEngine.Object.DestroyImmediate(parent);
                UnityEngine.Object.DestroyImmediate(material);
            }
        }

        [Test]
        public void PaintBrushPicksTheTunnelCasingAndSavesItsFinish() {
            var doc = JObject.Parse(Save());
            var run = (JObject)doc["static"]["modules"][0];
            run["cfg"]["tunnel"] = true;
            run["cfg"]["tunnelLining"] = "round";
            run["cfg"]["tunnelFinish"] = "wall.stainless";
            Assert.IsTrue(host.OpenDocument(doc.ToString(), "file").Accepted);
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue);
            var root = new GameObject("tunnel paint probe");
            var world = new StationWorldView(root.transform, "tunnel paint probe",
                new IStationViewRenderer[] { new StationStreetModuleRenderer() }, new StationViewAssets {
                    Catalogue = catalogue,
                    Shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color"),
                });
            try {
                world.Build(host.Index.Document, host.Index);
                world.Activate();
                var renderers = root.GetComponentsInChildren<MeshRenderer>();
                var casing = Array.Find(renderers, renderer => renderer.name == StationTunnelMeshes.CasingPart);
                var liner = Array.Find(renderers, renderer => renderer.name == "tunnel-concrete-lining");
                Assert.IsNotNull(casing);
                Assert.IsNotNull(liner);
                Assert.AreEqual("finish wall.stainless", casing.sharedMaterial.name);
                Assert.AreEqual("tunnel concrete", liner.sharedMaterial.name);
                var ray = new Ray(StationCoordinates.Point(new Vector3(4.5f, 5.5f, 15)), Vector3.down);
                var hit = StationScenePicker.PickRay(world, ray, 0, (StationVisibilityRegistry)null);
                Assert.IsTrue(hit.ModuleWins && hit.TunnelCasing, "the casing must win the actual scene pick");
                hit.TunnelCasing = false; // A cutaway can expose lining while the casing is hidden.
                StationToolSelection.TrySelect("paint", out _, out _);
                StationToolSelection.ApplySettings(new JObject { ["paintMode"] = "single", ["paintFinish"] = "wall.enamel" });
                var pointer = StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 0);
                int revision = host.CurrentRevision;
                Assert.IsTrue(StationPaintTool.Begin(host, hit, pointer, 0, out var reason), reason);
                Assert.AreEqual(revision, host.CurrentRevision);
                Assert.IsTrue(StationPaintTool.Finish(host, hit, pointer, out var code, out reason), code ?? reason);
                var saved = StationDocumentReader.Read(host.SaveDocument(), StationSource.None);
                var savedFinishes = JObject.Parse(saved.Index.GetModule("track-source").Config.Json("surfaceFinishes"));
                Assert.AreEqual("wall.enamel", (string)savedFinishes["top"]);
                Assert.AreEqual("wall.stainless", saved.Index.GetModule("track-source").Config.Text("tunnelFinish"));
                Assert.AreEqual(revision + 1, host.CurrentRevision);

                hit.Module = host.Index.GetModule("track-source");
                StationToolSelection.ApplySettings(new JObject { ["paintMode"] = "pick" });
                Assert.IsTrue(StationPaintTool.Begin(host, hit, pointer, 0, out reason), reason);
                Assert.AreEqual("wall.enamel", (string)StationEditSession.PaintPick["finish"]);
                Assert.IsTrue(StationPaintTool.Begin(host, hit, pointer, 2, out reason), reason);
                Assert.IsTrue(StationPaintTool.Finish(host, hit, pointer, out code, out reason), code ?? reason);
                var afterErase = host.Index.GetModule("track-source").Config;
                Assert.IsFalse(afterErase.Has("tunnelFinish"));
                var remainingFinishes = JObject.Parse(afterErase.Json("surfaceFinishes"));
                Assert.IsNull(remainingFinishes["top"]);
                Assert.AreEqual("wall.stainless", (string)remainingFinishes["n"]);
                Assert.AreEqual(5, remainingFinishes.Count);
            } finally {
                StationPaintTool.Reset();
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void AllTunnelTypesSupportIndependentPerFaceExteriorMaterials() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue);
            var pointer = StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 0);
            var faceSpecs = new (string Key, StationPoint Normal, string Finish)[] {
                ("top", new StationPoint(0, 0, 1), "floor.tile"),
                ("bottom", new StationPoint(0, 0, -1), "floor.marble"),
                ("n", new StationPoint(0, 1, 0), "wall.enamel"),
                ("s", new StationPoint(0, -1, 0), "wall.ceramic"),
                ("e", new StationPoint(1, 0, 0), "wall.stainless"),
                ("w", new StationPoint(-1, 0, 0), "wall.plaster"),
            };

            foreach (var lining in new[] { "round", "blocks", "none" }) {
                var doc = JObject.Parse(Save());
                var run = (JObject)doc["static"]["modules"][0];
                run["cfg"]["tunnel"] = true;
                run["cfg"]["tunnelLining"] = lining;
                Assert.IsTrue(host.OpenDocument(doc.ToString(), "file").Accepted, lining);
                StationToolSelection.TrySelect("paint", out _, out _);
                foreach (var spec in faceSpecs) {
                    var mod = host.Index.GetModule("track-source");
                    var hit = new StationSceneHit {
                        Module = mod,
                        ModuleDistance = 1f,
                        ModuleNormal = spec.Normal,
                        TunnelCasing = lining == "round",
                    };
                    StationToolSelection.ApplySettings(new JObject { ["paintMode"] = "single", ["paintFinish"] = spec.Finish });
                    Assert.IsTrue(StationPaintTool.Begin(host, hit, pointer, 0, out var reason), $"{lining}:{spec.Key}: {reason}");
                    Assert.IsTrue(StationPaintTool.Finish(host, hit, pointer, out var code, out reason), $"{lining}:{spec.Key}: {code ?? reason}");
                }

                var painted = host.Index.GetModule("track-source");
                var finishes = JObject.Parse(painted.Config.Json("surfaceFinishes"));
                foreach (var spec in faceSpecs) {
                    Assert.AreEqual(spec.Finish, (string)finishes[spec.Key], $"{lining}:{spec.Key}");
                }

                var root = new GameObject($"tunnel-per-face-{lining}");
                var world = new StationWorldView(root.transform, $"tunnel-per-face-{lining}",
                    new IStationViewRenderer[] { new StationStreetModuleRenderer() }, new StationViewAssets {
                        Catalogue = catalogue,
                        Shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color"),
                    });
                try {
                    world.Build(host.Index.Document, host.Index);
                    world.Activate();
                    var renderers = root.GetComponentsInChildren<MeshRenderer>();
                    if (lining == "round") {
                        var lower = Array.Find(renderers, r => r.name == StationTunnelMeshes.CasingPart);
                        var upper = Array.Find(renderers, r => r.name == StationTunnelMeshes.CasingTopPart);
                        Assert.IsNotNull(lower, "round missing tunnel-casing");
                        Assert.IsNotNull(upper, "round missing tunnel-casing-top");
                        var distinct = new HashSet<Material>(lower.sharedMaterials);
                        distinct.UnionWith(upper.sharedMaterials);
                        Assert.AreEqual(6, distinct.Count, "round tunnel-casing halves should together render 6 distinct face materials");
                    } else {
                        var target = Array.Find(renderers, r => r.name == "track-bed");
                        Assert.IsNotNull(target, $"{lining} missing track-bed");
                        Assert.AreEqual(6, target.sharedMaterials.Length, $"{lining} track-bed should render 6 distinct face materials");
                    }
                } finally {
                    StationPaintTool.Reset();
                    world.Dispose();
                    UnityEngine.Object.DestroyImmediate(root);
                }
            }
        }

        [TestCase("wall-light")]
        [TestCase("cable-rack")]
        [TestCase("junction-box")]
        [TestCase("floor-conduit")]
        public void StandaloneFixturesCommitOnOrdinaryBlocksAndKeepTheirSavedAnchor(string variant) {
            bool floor = variant == "floor-conduit";
            var hit = floor ? StationCellFixture.Hit(8, 6, 0, true).Cell :
                new StationPlacementHit(8, 5, 2, 8, 6, 2, true, new StationPoint(8.5, 6, 2.5), 2.5);
            var plan = StationModulePlacement.Resolve(host.Index,
                new StationPlacementRequest { ToolType = "tunnel-" + variant, Hit = hit });
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual("tunnel-fixture", plan.Candidate.Type);
            Assert.AreEqual(variant, plan.Candidate.Text("variant"));
            plan.Candidate.Id = StationModulePlacement.NextId(host.Index, plan.Candidate.Type);
            int revision = host.CurrentRevision;
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, plan.Candidate,
                null, "place", null, out _, out var code), code);
            Assert.AreEqual(revision + 1, host.CurrentRevision);
            Assert.IsNotNull(host.Index.GetModule(plan.Candidate.Id));

            var reopened = StationDocumentReader.Read(host.SaveDocument(), StationSource.None);
            var record = reopened.Index.GetModule(plan.Candidate.Id);
            Assert.IsNotNull(record);
            Assert.AreEqual(variant, record.Config.Text("variant"));
            Assert.AreEqual(!floor, StationFootprints.IsWallMounted(record));
            Assert.IsTrue(StationFootprints.TryClearance(record, out var box, out _));
            if (floor) Assert.AreEqual(1, box.Z0, 1e-6);
            else Assert.AreEqual(2.5, (box.Z0 + box.Z1) / 2, 1e-6);
        }

        [Test]
        public void PerpendicularWiringFixturesConnectWhileParallelOverlapsStayBlocked() {
            // Corner cell (9, 6, 2) has backing rock on south (9, 5, 2); add an east wall at (10, 6, 2) for a 90° corner.
            var wallPatch = new StationCellPatch();
            wallPatch.Writes.Add(StationCellWrite.Set(new StationCellKey(10, 6, 2), false));
            var addWall = StationEditSession.TryApplyCells(host, wallPatch,
                "add-corner-wall", null, out _, out var cellCode);
            Assert.IsTrue(addWall, cellCode);

            var hitSouth = new StationPlacementHit(9, 5, 2, 9, 6, 2, true, new StationPoint(9.5, 6, 2.5), 2.5);
            var hitEast = new StationPlacementHit(10, 6, 2, 9, 6, 2, true, new StationPoint(10, 6.5, 2.5), 2.5);
            var planSouth = StationModulePlacement.Resolve(host.Index,
                new StationPlacementRequest { ToolType = "tunnel-cable-rack", Hit = hitSouth });
            Assert.IsTrue(planSouth.Ok, planSouth.Reason);
            planSouth.Candidate.Id = StationModulePlacement.NextId(host.Index, planSouth.Candidate.Type);
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, planSouth.Candidate,
                null, "place", null, out _, out var code), code);

            var planEast = StationModulePlacement.Resolve(host.Index,
                new StationPlacementRequest { ToolType = "tunnel-cable-rack", Hit = hitEast });
            Assert.IsTrue(planEast.Ok, "perpendicular wall cable racks connect at corners: " + planEast.Reason);

            var planDup = StationModulePlacement.Resolve(host.Index,
                new StationPlacementRequest { ToolType = "tunnel-cable-rack", Hit = hitSouth });
            Assert.IsFalse(planDup.Ok, "same-wall cable rack still collides");

            var hitFloor = StationCellFixture.Hit(8, 6, 0, true).Cell;
            var planCondX = StationModulePlacement.Resolve(host.Index,
                new StationPlacementRequest { ToolType = "tunnel-floor-conduit", Hit = hitFloor, Rotation = 0 });
            Assert.IsTrue(planCondX.Ok, planCondX.Reason);
            planCondX.Candidate.Id = StationModulePlacement.NextId(host.Index, planCondX.Candidate.Type);
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, planCondX.Candidate,
                null, "place", null, out _, out code), code);

            var planCondY = StationModulePlacement.Resolve(host.Index,
                new StationPlacementRequest { ToolType = "tunnel-floor-conduit", Hit = hitFloor, Rotation = 1 });
            Assert.IsTrue(planCondY.Ok, "perpendicular floor conduits connect: " + planCondY.Reason);

            var planCondParallel = StationModulePlacement.Resolve(host.Index,
                new StationPlacementRequest { ToolType = "tunnel-floor-conduit", Hit = hitFloor, Rotation = 2 });
            Assert.IsFalse(planCondParallel.Ok, "parallel floor conduit in same cell still collides");

            // Ray clipping the existing south cable rack while aiming at the east corner wall passes through to the wall cell.
            var existingRack = host.Index.GetModule(planSouth.Candidate.Id);
            var clippedHit = new StationSceneHit {
                Module = existingRack,
                ModuleDistance = 1f,
                ModuleExact = true,
                ModulePoint = new StationPoint(9.9, 6.08, 2.5),
                ModuleNormal = new StationPoint(0, 1, 0),
                Cell = hitEast,
                CellDistance = 2f,
            };
            var passReq = StationPointerRouter.BuildRequest(null, new Ray(Vector3.zero, Vector3.forward),
                default, clippedHit, null, 0, "tunnel-cable-rack", "", 0, "", 4);
            Assert.AreEqual(hitEast.X, passReq.Hit.X);
            Assert.AreEqual(hitEast.Y, passReq.Hit.Y);
            Assert.AreEqual("", passReq.TargetModuleId);
            var passPlan = StationModulePlacement.Resolve(host.Index, passReq);
            Assert.IsTrue(passPlan.Ok, "passing through existing cable rack resolves the 90° corner wall cleanly: " + passPlan.Reason);
            Assert.AreEqual(1, passPlan.Candidate.Rotation);
        }

        [Test]
        public void RoundTunnelCableRacksAlignWithBlockCourseHeight() {
            var lining = StationTunnelMeshes.Lining(6f, 3);
            Assert.Greater(lining.Copper.VertexCount, 0);
            float minY = float.PositiveInfinity, maxY = float.NegativeInfinity;
            foreach (var v in lining.Copper.Vertices) {
                // Sample the cable ring at the start portal (excludes junction-box earthing studs).
                if (Mathf.Abs(v.x - (-0.5f)) > 0.01f) continue;
                if (v.y < minY) minY = v.y;
                if (v.y > maxY) maxY = v.y;
            }
            float centreY = (minY + maxY) * 0.5f;
            // Left and right bore copper cables mirror around local z = 1.50 m.
            Assert.That(centreY, Is.InRange(1.47f, 1.53f), "tunnel cable rack should align with the 1.50 m block course centre");
        }

        [Test]
        public void HideCeilingAndHideRoofHideTopHalfOfRoundTunnel() {
            var doc = JObject.Parse(Save());
            var run = (JObject)doc["static"]["modules"][0];
            run["cfg"]["tunnel"] = true;
            run["cfg"]["tunnelLining"] = "round";
            Assert.IsTrue(host.OpenDocument(doc.ToString(), "file").Accepted);
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue);
            var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
            var root = new GameObject("tunnel top visibility probe");
            var world = new StationWorldView(root.transform, "tunnel top visibility probe",
                new IStationViewRenderer[] { new StationStreetModuleRenderer() }, new StationViewAssets {
                    Catalogue = catalogue,
                    Shader = shader,
                });
            var registry = new StationVisibilityRegistry(shader);
            try {
                world.Build(host.Index.Document, host.Index);
                world.Activate();
                foreach (var record in world.Records) {
                    registry.Register(record.View.transform, StationPartRole.Prop, record.LevelBands);
                }
                var renderers = root.GetComponentsInChildren<MeshRenderer>(true);
                var casingBottom = Array.Find(renderers, r => r.name == StationTunnelMeshes.CasingPart);
                var casingTop = Array.Find(renderers, r => r.name == StationTunnelMeshes.CasingTopPart);
                var liningBottom = Array.Find(renderers, r => r.name == "tunnel-concrete-lining");
                var liningTop = Array.Find(renderers, r => r.name == "tunnel-concrete-lining-top");
                var walkway = Array.Find(renderers, r => r.name == "tunnel-service-walkway");
                var lamp = Array.Find(renderers, r => r.name == "tunnel-light-diffuser");
                Assert.IsNotNull(casingBottom);
                Assert.IsNotNull(casingTop);
                Assert.IsNotNull(liningBottom);
                Assert.IsNotNull(liningTop);
                Assert.IsNotNull(walkway);
                Assert.IsNotNull(lamp);

                registry.State.ActiveLevel = 0;
                registry.State.AutoCeiling = false;
                registry.State.HideRoof = false;
                registry.Apply();
                Assert.IsTrue(casingBottom.enabled && casingTop.enabled);
                Assert.IsTrue(liningBottom.enabled && liningTop.enabled);
                Assert.IsTrue(walkway.enabled && lamp.enabled);

                // 隐藏天花板 hides top half + upper fixtures, keeps lower cradle
                registry.State.AutoCeiling = true;
                registry.Apply();
                Assert.IsTrue(casingBottom.enabled && liningBottom.enabled && walkway.enabled);
                Assert.IsFalse(casingTop.enabled);
                Assert.IsFalse(liningTop.enabled);
                Assert.IsFalse(lamp.enabled);

                // 隐藏屋顶 alone also hides top half + upper fixtures
                registry.State.AutoCeiling = false;
                registry.State.HideRoof = true;
                registry.Apply();
                Assert.IsTrue(casingBottom.enabled && liningBottom.enabled && walkway.enabled);
                Assert.IsFalse(casingTop.enabled);
                Assert.IsFalse(liningTop.enabled);
                Assert.IsFalse(lamp.enabled);

                // Turning both off restores the top half
                registry.State.HideRoof = false;
                registry.Apply();
                Assert.IsTrue(casingTop.enabled && liningTop.enabled && lamp.enabled);
            } finally {
                registry.Dispose();
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }
    }
}

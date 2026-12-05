using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.Tests {
    public sealed class StationCctvMonitorTests {
        static JObject Module(string id, string type, int x, int y, int z, int w = 1, int rot = 0,
            JObject cfg = null, bool ceilingAnchored = false) {
            var obj = new JObject {
                ["id"] = id,
                ["type"] = type,
                ["x"] = x,
                ["y"] = y,
                ["z"] = z,
                ["w"] = w,
                ["rot"] = rot,
                ["cfg"] = cfg ?? new JObject(),
            };
            if (ceilingAnchored) obj["ceilingAnchored"] = true;
            return obj;
        }

        static JObject Save(JArray modules, JArray cells = null) => new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["savedAt"] = StationDocumentReader.FixedSavedAt,
            ["name"] = "cctv monitor probe",
            ["city"] = "guangzhou",
            ["seed"] = 7,
            ["levelBase"] = 0,
            ["storeyHeight"] = 5,
            ["static"] = new JObject {
                ["cells"] = cells ?? new JArray(),
                ["modules"] = modules,
                ["lines"] = new JArray(),
            },
        };

        static StationReadResult Read(JObject save) =>
            StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("cctv probe", ""));

        static RuntimeCatalogue Catalogue() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "runtime catalogue missing: " + RuntimeCatalogue.AssetPath);
            return catalogue;
        }

        static Shader FindShader() =>
            Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Sprites/Default");

        [Test]
        public void CctvPoseMatchesAllFourVariantsAndRotations() {
            var expectedDirs = new[] {
                new Vector2(0f, -1f),
                new Vector2(1f, 0f),
                new Vector2(0f, 1f),
                new Vector2(-1f, 0f),
            };
            var grid = StationLevelGrid.FromDocument(0, 5);
            foreach (var variant in new[] { "bullet", "ptz", "dome", "post" }) {
                float expectedPitch = variant == "bullet" ? -0.21f : -0.28f;
                for (int rot = 0; rot < 4; rot++) {
                    var facts = new ModuleFacts {
                        Id = $"cam-{variant}-{rot}",
                        Type = "cctv",
                        X = 10,
                        Y = 20,
                        Z = variant == "post" ? 0 : -1,
                        Rotation = rot,
                        CeilingAnchored = variant != "post",
                        Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = variant }),
                    };
                    var pose = StationCctvCatalog.ComputePose(facts, null, null, grid);
                    var dir = expectedDirs[rot];
                    Assert.That(pose.Pitch, Is.EqualTo(expectedPitch).Within(1e-5f), $"{variant} pitch");
                    Assert.That(pose.WorldForward.x, Is.EqualTo(dir.x * Mathf.Cos(-expectedPitch)).Within(1e-4f));
                    Assert.That(pose.WorldForward.z, Is.EqualTo(dir.y * Mathf.Cos(-expectedPitch)).Within(1e-4f));
                    Assert.That(pose.WorldForward.y, Is.EqualTo(Mathf.Sin(expectedPitch)).Within(1e-4f));
                    Assert.That(pose.Yaw, Is.EqualTo(Mathf.Atan2(dir.y, dir.x)).Within(1e-5f));
                    Assert.AreEqual(variant == "post" ? 0 : -5, pose.StoreyBandZ);
                    Assert.AreEqual(variant == "post" ? "G" : "B1", pose.FloorCode);
                }
            }
        }

        [Test]
        public void ZooStationMaps35DistinctCamerasAcrossAdjacentMonitorWalls() {
            string path = Path.Combine(Application.dataPath, "StationDesigner", "Zoo", "ZooSave.json");
            Assert.IsTrue(File.Exists(path), "missing ZooSave.json at " + path);
            var read = StationDocumentReader.Read(File.ReadAllText(path), new StationSource("zoo", path));
            Assert.IsNotNull(read.Document);

            var catalog = StationCctvCatalog.Build(read.Document, read.Index);
            Assert.AreEqual(35, catalog.Catalog.Count);

            var wallIds = new[] { "monitor-wall-732", "monitor-wall-733", "monitor-wall-739" };
            var seen = new HashSet<string>(StringComparer.Ordinal);
            int standby = 0;
            foreach (var id in wallIds) {
                Assert.IsTrue(catalog.ByMonitorId.TryGetValue(id, out var assignment), "missing " + id);
                Assert.IsTrue(assignment.IsWall);
                Assert.AreEqual(StationCctvCatalog.WallPanes, assignment.Slots.Length);
                Assert.AreEqual(3, assignment.PageCount);
                foreach (var slot in assignment.Slots) {
                    if (slot == null) standby++;
                    else Assert.IsTrue(seen.Add(slot.ModuleId), "duplicate camera " + slot.ModuleId);
                }
            }
            Assert.AreEqual(35, seen.Count);
            Assert.AreEqual(1, standby);

            Assert.IsTrue(catalog.ByMonitorId.TryGetValue("monitor-ceiling-730", out var ceil));
            Assert.IsFalse(ceil.IsWall);
            Assert.IsNotNull(ceil.Slots[0]);
            Assert.AreEqual(-20, ceil.Slots[0].StoreyBandZ);
        }

        [Test]
        public void MonitorBindingReplacesDecorativeVectorMeshesWithUprightCctvQuadAndSupportsPaging() {
            var modules = new JArray {
                Module("mon-wall", "monitor", 4, 4, 0, w: 3, rot: 0, cfg: new JObject { ["mount"] = "wall" }),
                Module("mon-ceil", "monitor", 2, 2, 0, w: 1, rot: 0, cfg: new JObject { ["mount"] = "ceiling" }),
            };
            for (int i = 0; i < 15; i++) {
                modules.Add(Module($"cam-{i:D2}", "cctv", i * 2, 1, 0, rot: 0,
                    cfg: new JObject { ["variant"] = "bullet" }));
            }

            var read = Read(Save(modules));
            Assert.IsNotNull(read.Document);

            var root = new GameObject("cctv monitor view probe");
            var displays = new StationDisplayModuleRenderer();
            var world = new StationWorldView(root.transform, "cctv probe",
                new IStationViewRenderer[] { displays },
                new StationViewAssets { Catalogue = Catalogue(), Shader = FindShader() });
            try {
                world.Build(read.Document, read.Index);
                world.Activate();

                var scopeData = StationMonitorCctvArtwork.GetScopeData(displays.Current?.Displays, create: false);
                Assert.IsNotNull(scopeData);
                Assert.AreEqual(2, scopeData.Monitors.Count);
                Assert.IsTrue(scopeData.ByMonitorId.TryGetValue("mon-wall", out var wall));
                Assert.IsTrue(scopeData.ByMonitorId.TryGetValue("mon-ceil", out var ceil));

                Assert.IsTrue(wall.ActiveCctvMode);
                Assert.IsNotNull(wall.ScreenRenderer);
                Assert.IsNotNull(wall.ScreenMaterial);
                Assert.IsNotNull(wall.HudOverlay);
                Assert.AreEqual(12, wall.DecorativeViews.Count);
                Assert.IsTrue(wall.DecorativeViews.All(v => !v.activeSelf), "baked monitor-view-* meshes must be hidden to avoid Z-fighting");
                Assert.Greater(wall.ScreenMesh.normals[0].z, 0.99f, "wall screen quad must face +Z");

                Assert.IsTrue(ceil.ActiveCctvMode);
                Assert.IsNotNull(ceil.ScreenRenderer);
                Assert.Less(ceil.ScreenMesh.normals[0].z, -0.99f, "ceiling screen quad must face -Z");

                // Marking a captured slot updates the shader tile mask bit.
                StationMonitorCctvArtwork.MarkSlotCaptured(wall, 0, wall.Assignment.Slots[0].ModuleId);
                Assert.AreEqual(1, wall.PopulatedMask & 1);
                Assert.IsFalse(wall.Dirty[0]);

                // Paging advances wall feeds to page 1 and marks slots dirty.
                string firstBefore = wall.Assignment.Slots[0].ModuleId;
                bool cycled = StationMonitorCctvArtwork.CyclePage(displays.Current.Displays, world, read.Document, read.Index, "mon-wall", 1);
                Assert.IsTrue(cycled);
                Assert.AreEqual(1, wall.Assignment.Page);
                Assert.AreNotEqual(firstBefore, wall.Assignment.Slots[0].ModuleId);
                Assert.IsTrue(wall.Dirty[0]);

                // RefreshAll marks all slots dirty.
                StationMonitorCctvArtwork.MarkSlotCaptured(wall, 0, wall.Assignment.Slots[0].ModuleId);
                StationMonitorCctvArtwork.RefreshAll(displays.Current.Displays);
                Assert.IsTrue(wall.Dirty[0]);
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void MonitorWithoutStationCctvsKeepsDecorativeVectorScreen() {
            var read = Read(Save(new JArray {
                Module("mon-wall", "monitor", 4, 4, 0, w: 3, rot: 0, cfg: new JObject { ["mount"] = "wall" }),
            }));
            Assert.IsNotNull(read.Document);

            var root = new GameObject("cctv empty probe");
            var displays = new StationDisplayModuleRenderer();
            var world = new StationWorldView(root.transform, "cctv empty probe",
                new IStationViewRenderer[] { displays },
                new StationViewAssets { Catalogue = Catalogue(), Shader = FindShader() });
            try {
                world.Build(read.Document, read.Index);
                world.Activate();
                var scopeData = StationMonitorCctvArtwork.GetScopeData(displays.Current?.Displays, create: false);
                Assert.IsNotNull(scopeData);
                Assert.IsTrue(scopeData.ByMonitorId.TryGetValue("mon-wall", out var wall));
                Assert.IsFalse(wall.ActiveCctvMode);
                Assert.IsTrue(wall.DecorativeViews.All(v => v.activeSelf));
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void ViewCommandsSupportCctvViewMonitorCycleAndRefresh() {
            var grid = StationLevelGrid.FromDocument(0, 5);
            var camera = new StationCameraController();
            var visibility = new StationVisibilityRegistry(FindShader());
            var applier = new StationViewCommandApplier(camera, visibility, grid);

            string cycledId = null;
            int cycledDelta = 0;
            int refreshes = 0;
            applier.MonitorCycleRequested += (id, delta) => { cycledId = id; cycledDelta = delta; };
            applier.MonitorRefreshRequested += () => refreshes++;

            Assert.IsTrue(StationViewCommandParser.TryParse("{\"type\":\"view.set\",\"payload\":{\"key\":\"cctvView\",\"value\":\"cctv-335\"}}", out var cctvCmd, out _));
            Assert.IsTrue(applier.TryApply(cctvCmd, out _));
            Assert.AreEqual("cctv-335", visibility.State.CctvView);
            Assert.AreEqual(-1, visibility.State.FollowPassenger);
            StringAssert.Contains("\"cctvView\":\"cctv-335\"", applier.SnapshotJson());

            // Following a passenger clears CctvView cleanly.
            Assert.IsTrue(StationViewCommandParser.TryParse("{\"type\":\"view.set\",\"payload\":{\"key\":\"followPassenger\",\"value\":42}}", out var followCmd, out _));
            Assert.IsTrue(applier.TryApply(followCmd, out _));
            Assert.AreEqual(42, visibility.State.FollowPassenger);
            Assert.AreEqual("", visibility.State.CctvView);

            // Monitor cycle and refresh events dispatch cleanly.
            Assert.IsTrue(StationViewCommandParser.TryParse("{\"type\":\"view.set\",\"payload\":{\"key\":\"monitorCycle\",\"value\":\"monitor-wall-732:1\"}}", out var cycleCmd, out _));
            Assert.IsTrue(applier.TryApply(cycleCmd, out _));
            Assert.AreEqual("monitor-wall-732", cycledId);
            Assert.AreEqual(1, cycledDelta);

            Assert.IsTrue(StationViewCommandParser.TryParse("{\"type\":\"view.set\",\"payload\":{\"key\":\"monitorRefresh\",\"value\":true}}", out var refreshCmd, out _));
            Assert.IsTrue(applier.TryApply(refreshCmd, out _));
            Assert.AreEqual(1, refreshes);
        }

        [Test]
        public void ReconcileWhileGhostedOnAnotherStoreyPreservesOpaqueBaseMaterial() {
            var read = Read(Save(new JArray {
                Module("mon-wall-b3", "monitor", 4, 4, -15, w: 3, rot: 1, cfg: new JObject { ["mount"] = "wall" }),
                Module("cam-01", "cctv", 2, 2, -15, rot: 0, cfg: new JObject { ["variant"] = "bullet" }),
            }));
            Assert.IsNotNull(read.Document);

            var root = new GameObject("cctv ghost reconcile probe");
            var displays = new StationDisplayModuleRenderer();
            var world = new StationWorldView(root.transform, "cctv ghost reconcile probe",
                new IStationViewRenderer[] { displays },
                new StationViewAssets { Catalogue = Catalogue(), Shader = FindShader() });
            var visibility = new StationVisibilityRegistry(FindShader());
            try {
                world.Build(read.Document, read.Index);
                world.Activate();
                StationViewFeature.RegisterWorld(visibility, world);

                var scopeData = StationMonitorCctvArtwork.GetScopeData(displays.Current?.Displays, create: false);
                Assert.IsNotNull(scopeData);
                Assert.IsTrue(scopeData.ByMonitorId.TryGetValue("mon-wall-b3", out var wall));
                Assert.IsNotNull(wall.ScreenRenderer);
                Assert.IsNotNull(wall.ScreenMaterial);

                // View Ground level (z=0) so the B3 (z=-15) monitor wall wears its 35% Ghost clone.
                visibility.State.ActiveLevel = 0;
                visibility.State.ShowLevels = true;
                visibility.Apply();
                Assert.AreNotSame(wall.ScreenMaterial, wall.ScreenRenderer.sharedMaterial,
                    "monitor on non-active storey should wear its translucent Ghost clone while on Ground");

                // Simulate repeated document edits on Ground level triggering Reconcile.
                for (int edit = 1; edit <= 3; edit++) {
                    StationMonitorCctvArtwork.Reconcile(displays.Current.Displays, world, read.Document, read.Index, edit);
                }

                // Return to B3 (z=-15): the screen must restore its original opaque base material, not a Ghost clone.
                visibility.State.ActiveLevel = -15;
                visibility.Apply();
                Assert.AreSame(wall.ScreenMaterial, wall.ScreenRenderer.sharedMaterial,
                    "returning to the monitor's storey must restore the original opaque ScreenMaterial");
                Assert.That(wall.ScreenRenderer.sharedMaterial.GetFloat("_Surface"), Is.LessThan(0.5f),
                    "restored monitor screen must remain opaque (_Surface == 0)");
                Assert.That(wall.ScreenRenderer.sharedMaterial.GetColor("_BaseColor").a, Is.EqualTo(1f).Within(1e-4f),
                    "restored monitor screen must retain full alpha");
            } finally {
                visibility.Dispose();
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }
    }
}

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;
using Debug = UnityEngine.Debug;
using Object = UnityEngine.Object;

public class StationTreeVariantTests {
    const string CataloguePath = "Assets/StationDesigner/Generated/RuntimeCatalogue.asset";

    static readonly (string PaletteId, string Variant, string PrefabName, float Height)[] Variants = {
        ("tree", "", "Tree.prefab", 4.5f),
        ("tree-ash-tall", "ash-tall", "TreeAshTall.prefab", 6.0f),
        ("tree-oak", "oak", "TreeOak.prefab", 5.2f),
        ("tree-camphor", "camphor", "TreeCamphor.prefab", 4.2f),
        ("tree-aspen", "aspen", "TreeAspen.prefab", 5.4f),
        ("tree-pine", "pine", "TreePine.prefab", 5.5f),
        ("tree-blossom", "blossom", "TreeBlossom.prefab", 4.3f),
        ("tree-maple", "maple", "TreeMaple.prefab", 4.8f),
        ("tree-bush", "bush", "TreeBush.prefab", 1.8f),
    };

    [Test]
    public void AllNineTreeVariantsResolveWithEmbeddedLeafTexturesAndExactPaletteRoundTrip() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(CataloguePath);
        Assert.IsNotNull(catalogue, "Missing RuntimeCatalogue.asset");
        var root = new GameObject("tree-variant-test");
        try {
            foreach (var item in Variants) {
                Assert.IsTrue(StationModuleFamilies.TryParse(item.PaletteId, "", 1, out var parsed), item.PaletteId);
                Assert.AreEqual("tree", parsed.Type, item.PaletteId);
                Assert.AreEqual(item.Variant, parsed.Variant, item.PaletteId);

                var draft = new StationEditDraft { Id = "m-" + item.PaletteId, Type = "tree" };
                if (item.Variant.Length > 0) draft.Set("variant", item.Variant);
                var record = StationModulePlacement.ToRecord(draft);
                Assert.AreEqual(item.PaletteId, StationModulePick.PaletteIdFor(record), "pick round-trip for " + item.PaletteId);
                Assert.IsTrue(StationFootprints.TryClearance(record, out var envelope, out _), item.PaletteId);
                Assert.AreEqual(item.Height, envelope.Z1 - envelope.Z0, 0.01, "envelope height for " + item.PaletteId);

                var visual = ModuleViews.Resolve(record.Facts, new[] { record.Facts }, catalogue);
                Assert.IsTrue(visual.HasModel, item.PaletteId);
                Assert.AreEqual(item.PaletteId, visual.Key, item.PaletteId);
                Assert.IsTrue(catalogue.TryGet(visual.Key, out var entry) && entry.prefab != null, item.PaletteId);

                var holder = new GameObject("holder-" + item.PaletteId).transform;
                holder.SetParent(root.transform, false);
                var req = new OutdoorModuleRequest {
                    ModuleId = record.Id,
                    Type = "tree",
                    ViewKey = visual.Key,
                    Variant = item.Variant,
                    Prefab = entry.prefab,
                    Catalogue = catalogue,
                    Placement = OutdoorPlacement.ParentPlaced,
                };
                Assert.IsTrue(OutdoorModuleViews.TryBuild(req, holder, out var view), item.PaletteId + ": " + view.Diagnostic);
                Assert.IsEmpty(view.Diagnostic, item.PaletteId);
                StringAssert.EndsWith(item.PrefabName, view.PrefabPath, item.PaletteId);
                Assert.AreEqual(2, view.Renderers.Length, item.PaletteId + " should have trunk + crown renderers");
                Assert.AreEqual(item.Height, view.Bounds.size.y, 0.05f, item.PaletteId + " rendered height");

                var materials = view.Renderers.SelectMany(r => r.sharedMaterials).Where(m => m != null).Distinct().ToArray();
                var textures = materials
                    .SelectMany(m => m.GetTexturePropertyNames().Select(m.GetTexture))
                    .Where(t => t != null).Distinct().ToArray();
                Assert.AreEqual(1, textures.Length, item.PaletteId + " must embed its alpha-cutout leaf texture");
            }
        } finally {
            Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void GhostingAlphaCutoutTreeFoliageScalesAlphaCutoffWithGhostOpacity() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(CataloguePath);
        Assert.IsNotNull(catalogue);
        Assert.IsTrue(catalogue.TryGet("tree", out var entry) && entry.prefab != null);
        var foliage = entry.prefab.GetComponentsInChildren<MeshRenderer>(true)
            .SelectMany(r => r.sharedMaterials)
            .FirstOrDefault(m => m != null && m.name.StartsWith("treeLeaves"));
        Assert.IsNotNull(foliage, "Tree.prefab missing treeLeaves material");
        Assert.IsTrue(foliage.IsKeywordEnabled("_ALPHATEST_ON"), "treeLeaves must keep alpha cutout");
        Assert.IsTrue(foliage.HasProperty("alphaCutoff"), "glTF treeLeaves must expose alphaCutoff");
        float baseCutoff = foliage.GetFloat("alphaCutoff");

        using var palette = new StationVisibilityPalette();
        var ghost = palette.Ghost(foliage);
        Assert.IsTrue(ghost.IsKeywordEnabled("_ALPHATEST_ON"), "ghosted foliage must retain alpha cutout");
        Assert.AreEqual(baseCutoff * StationVisibilityPalette.GhostOpacity, ghost.GetFloat("alphaCutoff"), 0.005f,
            "ghosted foliage must scale alphaCutoff by ghost opacity so leaves are not clipped away");
    }

    [Test]
    public void MeasureTreePlaceOnTianhePark() {
        string path = @"C:\Users\ericp\Downloads\天河公园.metro.json";
        if (!File.Exists(path)) {
            path = Path.Combine(Application.dataPath, "StationDesigner", "Demos", "tianhe.metro.json");
        }
        Assert.IsTrue(File.Exists(path), "Missing save: " + path);

        var hostObj = new GameObject(StationGameHost.ObjectName);
        var previewObj = new GameObject("tree-perf-preview");
        try {
            var host = hostObj.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            host.trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            host.stationShader = StationFinishLibrary.FindShader();
            host.font = AssetDatabase.LoadAssetAtPath<Font>("Assets/StationDesigner/Fonts/NotoSansSC.ttf");
            typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
            host.RegisterRenderer(new StationCellRenderer());
            host.RegisterRenderer(new StationSurfaceModuleRenderer());
            host.RegisterRenderer(new StationStreetModuleRenderer());
            host.RegisterRenderer(new StationEquipmentModuleRenderer());
            host.RegisterRenderer(new StationStructureModuleRenderer());
            host.RegisterRenderer(new StationContactShadowRenderer());
            host.RegisterRenderer(new StationGridRenderer());
            host.RegisterRenderer(new StationOverlayRenderer());
            host.RegisterRenderer(new OpeningModuleRenderer());
            host.RegisterRenderer(new StationRoadRenderer());
            host.RegisterRenderer(new StationSignRenderer());
            host.RegisterRenderer(new TrainConsistRenderer());
            host.RegisterRenderer(new VerticalModuleRenderer());
            host.RegisterRenderer(new OutdoorModuleRenderer());
            host.RegisterRenderer(new PassengerCrowdRenderer());
            var staffRenderer = new StationStaffRenderer();
            host.RegisterRenderer(staffRenderer);
            var rig = StationViewFeature.Attach(host);

            var swOpen = Stopwatch.StartNew();
            var opened = host.OpenDocument(File.ReadAllText(path), "tianhe-user");
            swOpen.Stop();
            Assert.IsTrue(opened.Accepted, opened.Rejection?.Reason ?? "open failed");
            Debug.Log(string.Format(CultureInfo.InvariantCulture,
                "[TREE-PERF] Opened {0} in {1:F1}ms (cells={2}, modules={3})",
                Path.GetFileName(path), swOpen.Elapsed.TotalMilliseconds,
                host.Document.Cells.Count, host.Document.Modules.Count));

            var index = host.Index;
            var sw = new Stopwatch();

            // 1. Measure StationStaffPlanner.Build directly on 天河公园.metro.json
            var walkGraph = (PassengerPoseFeeds.Source as SessionPassengerFeed)?.Session?.WalkGraph;
            Assert.IsNotNull(walkGraph, "Expected WalkGraph");
            sw.Restart();
            var staffPosts = StationStaffPlanner.Build(host.Document, host.Index, walkGraph);
            sw.Stop();
            Debug.Log(string.Format(CultureInfo.InvariantCulture,
                "[TREE-PERF] StationStaffPlanner.Build (direct): {0:F2}ms (posts={1})",
                sw.Elapsed.TotalMilliseconds, staffPosts.Count));

            // Prime StationStaffRenderer.Tick once so CachedDocument/CachedGraph/CachedPosts are populated
            var frameClock = new StationFrameClock(0, 0, 0, 0, 0, false);
            sw.Restart();
            staffRenderer.Tick(host.Document, host.Index, frameClock);
            sw.Stop();
            Debug.Log(string.Format(CultureInfo.InvariantCulture,
                "[TREE-PERF] StationStaffRenderer.Tick (initial): {0:F2}ms",
                sw.Elapsed.TotalMilliseconds));

            // 2. Warm StationScenePicker so ApplyLocalCommit is active during commit!
            var camObj = new GameObject("tree-perf-camera");
            try {
                var cam = camObj.AddComponent<Camera>();
                cam.orthographic = false;
                cam.fieldOfView = 45f;
                cam.nearClipPlane = 0.2f;
                cam.farClipPlane = 400f;
                var targetWorld = new Vector3(41.5f, 1.0f, 2.5f);
                cam.transform.position = targetWorld + new Vector3(0f, 30f, -20f);
                cam.transform.LookAt(targetWorld);

                sw.Restart();
                StationScenePicker.WarmUp(host.Coordinator.World);
                sw.Stop();
                Debug.Log(string.Format(CultureInfo.InvariantCulture,
                    "[TREE-PERF] StationScenePicker.Warm: {0:F2}ms", sw.Elapsed.TotalMilliseconds));

                // Find an open cell at z=0 near (41, 2)
                int tx = 41, ty = 2;
                for (int dx = 0; dx < 20; dx++) {
                    var probe = new StationPlacementRequest {
                        ToolType = "tree-ash-tall", Rotation = 1,
                        Hit = new StationPlacementHit(41 + dx, 2, 0, 41 + dx, 2, 0, true,
                            new StationPoint(41 + dx + 0.5, 2.5, 1.0), 1.0, new StationPoint(0, 0, 1)),
                    };
                    if (StationModulePlacement.Resolve(host.Index, probe).Ok) {
                        tx = 41 + dx;
                        ty = 2;
                        break;
                    }
                }

                // Place 3 trees and measure EVERY post-commit step!
                for (int k = 0; k < 3; k++) {
                    int x = tx + k * 2, y = ty;
                    var hit = new StationSceneHit {
                        Cell = new StationPlacementHit(x, y, 0, x, y, 0, true,
                            new StationPoint(x + 0.5, y + 0.5, 1.0), 1.0, new StationPoint(0, 0, 1)),
                        CellDistance = 10f,
                        Level = 0,
                    };
                    var req = new StationPlacementRequest { ToolType = "tree-ash-tall", Rotation = 1, Hit = hit.Cell };
                    var singlePlan = StationModulePlacement.Resolve(host.Index, req);
                    Assert.IsTrue(singlePlan.Ok, "plan refused: " + singlePlan.Reason);

                    var downPtr = StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 1000 + k * 1000);
                    var upPtr = StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 1050 + k * 1000);

                    sw.Restart();
                    Assert.IsTrue(StationCellTool.BeginModuleRun(host, hit, downPtr, 0, req, singlePlan, out var br), br);
                    sw.Stop();
                    double beginMs = sw.Elapsed.TotalMilliseconds;

                    using var trace = StationEditTrace.BeginMetrics();
                    sw.Restart();
                    Assert.IsTrue(StationCellTool.Finish(host, hit, upPtr, out var code, out var reason), code ?? reason);
                    sw.Stop();
                    double finishMs = sw.Elapsed.TotalMilliseconds;

                    sw.Restart();
                    var payload = host.BuildCommitPayload();
                    sw.Stop();
                    double payloadMs = sw.Elapsed.TotalMilliseconds;

                    // Post-commit frame work: StaffRenderer.Tick (must NOT rebuild roster for tree!)
                    sw.Restart();
                    staffRenderer.Tick(host.Document, host.Index, frameClock);
                    sw.Stop();
                    double staffTickMs = sw.Elapsed.TotalMilliseconds;

                    var m = trace.Metrics;
                    Debug.Log(string.Format(CultureInfo.InvariantCulture,
                        "[TREE-PERF] place-{0}: begin={1:F2}ms finish={2:F2}ms payload={3:F2}ms(delta={4}) staffTick={5:F2}ms docFb={6} viewFb={7} simFb={8}",
                        k + 1, beginMs, finishMs, payloadMs, payload?["delta"] != null, staffTickMs,
                        string.IsNullOrEmpty(m.DocumentFallbackReason) ? "-" : m.DocumentFallbackReason,
                        string.IsNullOrEmpty(m.ViewFallbackReason) ? "-" : m.ViewFallbackReason,
                        string.IsNullOrEmpty(m.SimFallbackReason) ? "-" : m.SimFallbackReason));
                    foreach (var st in m.Stages.OrderByDescending(s => s.Milliseconds).Take(12)) {
                        Debug.Log(string.Format(CultureInfo.InvariantCulture,
                            "  [TREE-STAGE] {0}: {1:F2}ms", st.Stage, st.Milliseconds));
                    }
                    if (k > 0) {
                        Assert.Less(staffTickMs, 20.0, "Placing a tree away from staff posts must not rebuild the staff roster");
                    }
                }
            } finally {
                Object.DestroyImmediate(camObj);
            }
        } finally {
            StationCellTool.Cancel();
            StationEditSession.Reset();
            Object.DestroyImmediate(previewObj);
            Object.DestroyImmediate(hostObj);
        }
    }

    [Test]
    public void MeasureRapid20TreePlacementsOnTianhePark() {
        string path = @"C:\Users\ericp\Downloads\天河公园.metro.json";
        if (!File.Exists(path)) {
            path = Path.Combine(Application.dataPath, "StationDesigner", "Demos", "tianhe.metro.json");
        }
        Assert.IsTrue(File.Exists(path), "Missing save: " + path);

        var hostObj = new GameObject(StationGameHost.ObjectName);
        var previewObj = new GameObject("rapid-tree-preview");
        var camObj = new GameObject("rapid-tree-camera");
        try {
            var host = hostObj.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            host.catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            host.trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            host.stationShader = StationFinishLibrary.FindShader();
            host.font = AssetDatabase.LoadAssetAtPath<Font>("Assets/StationDesigner/Fonts/NotoSansSC.ttf");
            typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
            host.RegisterRenderer(new StationCellRenderer());
            host.RegisterRenderer(new StationSurfaceModuleRenderer());
            host.RegisterRenderer(new StationStreetModuleRenderer());
            host.RegisterRenderer(new StationEquipmentModuleRenderer());
            host.RegisterRenderer(new StationStructureModuleRenderer());
            host.RegisterRenderer(new StationContactShadowRenderer());
            host.RegisterRenderer(new StationGridRenderer());
            host.RegisterRenderer(new StationOverlayRenderer());
            host.RegisterRenderer(new OpeningModuleRenderer());
            host.RegisterRenderer(new StationRoadRenderer());
            host.RegisterRenderer(new StationSignRenderer());
            host.RegisterRenderer(new TrainConsistRenderer());
            host.RegisterRenderer(new VerticalModuleRenderer());
            host.RegisterRenderer(new OutdoorModuleRenderer());
            host.RegisterRenderer(new PassengerCrowdRenderer());
            var staffRenderer = new StationStaffRenderer();
            host.RegisterRenderer(staffRenderer);
            StationViewFeature.Attach(host);

            var opened = host.OpenDocument(File.ReadAllText(path), "tianhe-rapid20");
            Assert.IsTrue(opened.Accepted, opened.Rejection?.Reason ?? "open failed");

            var cam = camObj.AddComponent<Camera>();
            cam.orthographic = false;
            cam.fieldOfView = 45f;
            cam.nearClipPlane = 0.2f;
            cam.farClipPlane = 400f;
            var targetWorld = new Vector3(41.5f, 1.0f, 2.5f);
            cam.transform.position = targetWorld + new Vector3(0f, 30f, -20f);
            cam.transform.LookAt(targetWorld);

            StationScenePicker.WarmUp(host.Coordinator.World);
            var preview = previewObj.AddComponent<StationPlacementPreview>();
            preview.Bind(host.Index);
            var frameClock = new StationFrameClock(0, 0, 0, 0, 0, false);
            staffRenderer.Tick(host.Document, host.Index, frameClock);

            // Collect 20 valid open cells at z=0 near (41, 2)
            var spots = new List<(int X, int Y)>(20);
            for (int dy = 2; dy < 40 && spots.Count < 20; dy += 2) {
                for (int dx = 0; dx < 40 && spots.Count < 20; dx += 2) {
                    int x = 41 + dx, y = dy;
                    var probe = new StationPlacementRequest {
                        ToolType = "tree-ash-tall", Rotation = 1,
                        Hit = new StationPlacementHit(x, y, 0, x, y, 0, true,
                            new StationPoint(x + 0.5, y + 0.5, 1.0), 1.0, new StationPoint(0, 0, 1)),
                    };
                    if (StationModulePlacement.Resolve(host.Index, probe).Ok) {
                        spots.Add((x, y));
                    }
                }
            }
            Assert.AreEqual(20, spots.Count, "Need 20 valid open spots for trees");

            var sw = new Stopwatch();
            var totals = new List<double>(20);
            var stageTotals = new Dictionary<string, double>(StringComparer.Ordinal);
            double sumResolve = 0, sumPreview = 0, sumBegin = 0, sumFinish = 0, sumPayload = 0, sumStaff = 0, sumPickerBind = 0;

            for (int i = 0; i < spots.Count; i++) {
                var (x, y) = spots[i];
                var hit = new StationSceneHit {
                    Cell = new StationPlacementHit(x, y, 0, x, y, 0, true,
                        new StationPoint(x + 0.5, y + 0.5, 1.0), 1.0, new StationPoint(0, 0, 1)),
                    CellDistance = 10f,
                    Level = 0,
                };
                var req = new StationPlacementRequest { ToolType = "tree-ash-tall", Rotation = 1, Hit = hit.Cell };

                sw.Restart();
                var plan = StationModulePlacement.Resolve(host.Index, req);
                sw.Stop();
                double resolveMs = sw.Elapsed.TotalMilliseconds;
                Assert.IsTrue(plan.Ok, $"spot {i} ({x},{y}) refused: {plan.Reason}");

                sw.Restart();
                preview.Show(plan);
                sw.Stop();
                double previewMs = sw.Elapsed.TotalMilliseconds;

                var downPtr = StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 1000 + i * 200);
                var upPtr = StationPointerEvent.Synthetic(100, 100, 800, 600, button: 0, timeMs: 1040 + i * 200);

                sw.Restart();
                Assert.IsTrue(StationCellTool.BeginModuleRun(host, hit, downPtr, 0, req, plan, out var br), br);
                sw.Stop();
                double beginMs = sw.Elapsed.TotalMilliseconds;

                using var trace = StationEditTrace.BeginMetrics();
                sw.Restart();
                Assert.IsTrue(StationCellTool.Finish(host, hit, upPtr, out var code, out var reason), code ?? reason);
                sw.Stop();
                double finishMs = sw.Elapsed.TotalMilliseconds;

                sw.Restart();
                preview.Bind(host.Index);
                sw.Stop();
                double bindMs = sw.Elapsed.TotalMilliseconds;

                sw.Restart();
                var payload = host.BuildCommitPayload();
                sw.Stop();
                double payloadMs = sw.Elapsed.TotalMilliseconds;

                sw.Restart();
                staffRenderer.Tick(host.Document, host.Index, frameClock);
                sw.Stop();
                double staffMs = sw.Elapsed.TotalMilliseconds;

                double treeTotal = resolveMs + previewMs + beginMs + finishMs + bindMs + payloadMs + staffMs;
                totals.Add(treeTotal);
                sumResolve += resolveMs;
                sumPreview += previewMs;
                sumBegin += beginMs;
                sumFinish += finishMs;
                sumPickerBind += bindMs;
                sumPayload += payloadMs;
                sumStaff += staffMs;

                foreach (var st in trace.Metrics.Stages) {
                    stageTotals.TryGetValue(st.Stage, out double prev);
                    stageTotals[st.Stage] = prev + st.Milliseconds;
                }

                Debug.Log(string.Format(CultureInfo.InvariantCulture,
                    "[RAPID20] #{0:D2} ({1},{2}): total={3:F1}ms [res={4:F1} prev={5:F1} beg={6:F1} fin={7:F1} bind={8:F1} pay={9:F1} staff={10:F1}]",
                    i + 1, x, y, treeTotal, resolveMs, previewMs, beginMs, finishMs, bindMs, payloadMs, staffMs));
            }

            var sorted = totals.OrderBy(v => v).ToArray();
            double sum20 = totals.Sum();
            Debug.Log(string.Format(CultureInfo.InvariantCulture,
                "[RAPID20-SUMMARY] 20 trees: sum={0:F1}ms avg={1:F1}ms p50={2:F1}ms p90={3:F1}ms max={4:F1}ms | breakdown avg: res={5:F1} prev={6:F1} beg={7:F1} fin={8:F1} bind={9:F1} pay={10:F1} staff={11:F1}",
                sum20, sum20 / 20.0, sorted[10], sorted[18], sorted[19],
                sumResolve / 20.0, sumPreview / 20.0, sumBegin / 20.0, sumFinish / 20.0, sumPickerBind / 20.0, sumPayload / 20.0, sumStaff / 20.0));
            foreach (var kv in stageTotals.OrderByDescending(p => p.Value).Take(15)) {
                Debug.Log(string.Format(CultureInfo.InvariantCulture,
                    "  [RAPID20-STAGE] {0}: total={1:F1}ms avg={2:F2}ms", kv.Key, kv.Value, kv.Value / 20.0));
            }
        } finally {
            StationCellTool.Cancel();
            StationEditSession.Reset();
            Object.DestroyImmediate(camObj);
            Object.DestroyImmediate(previewObj);
            Object.DestroyImmediate(hostObj);
        }
    }

    [Test]
    public void OutdoorSurfaceLiftReusesTileSetAcrossTreeEditsAndInvalidatesOnLawnEdit() {
        var hostObj = new GameObject(StationGameHost.ObjectName);
        try {
            var host = hostObj.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
            const string emptySave = "{\"format\":\"metro-save\",\"formatVersion\":1,\"gameVersion\":\"0.2.0\",\"name\":\"Test\",\"city\":\"guangzhou\",\"seed\":1,\"levelBase\":0,\"storeyHeight\":5,\"static\":{\"cells\":[],\"modules\":[],\"lines\":[]}}";
            var opened = host.OpenDocument(emptySave, "lift-cache-test");
            Assert.IsTrue(opened.Accepted, opened.Rejection?.Reason ?? "open failed");

            // Add a raised lawn tile at (2, 2, 0).
            var lawnDraft = new StationEditDraft { Id = "lawn-1", Type = "lawn", X = 2, Y = 2, Z = 0, Width = 1, Depth = 1 };
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, lawnDraft, null, "place", null, out _, out var c1), c1);
            var lift1 = StationOutdoorSurfaceLift.ForIndex(host.Index);
            var treeFacts = StationModulePlacement.ToRecord(new StationEditDraft { Id = "tree-probe", Type = "tree", X = 2, Y = 2, Z = 0, Width = 1, Depth = 1 }).Facts;
            Assert.AreEqual(StationOutdoorSurfaceLift.Height, lift1.LiftOf(treeFacts), 1e-4f, "tree on lawn must lift by 0.10 m");

            // Add a tree elsewhere — StationIndex changes, but sidewalk/lawn arrays are unchanged and lift stays exact.
            var treeDraft = new StationEditDraft { Id = "tree-1", Type = "tree", X = 5, Y = 5, Z = 0, Width = 1, Depth = 1 };
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, treeDraft, null, "place", null, out _, out var c2), c2);
            var lift2 = StationOutdoorSurfaceLift.ForIndex(host.Index);
            Assert.AreEqual(StationOutdoorSurfaceLift.Height, lift2.LiftOf(treeFacts), 1e-4f, "tree lift on existing lawn must remain 0.10 m");
            var bareFacts = StationModulePlacement.ToRecord(new StationEditDraft { Id = "tree-bare", Type = "tree", X = 6, Y = 6, Z = 0, Width = 1, Depth = 1 }).Facts;
            Assert.AreEqual(0f, lift2.LiftOf(bareFacts), 1e-4f, "tree on bare street must have 0 lift");

            // Add a second lawn at (6, 6, 0) — cache must invalidate immediately.
            var lawn2 = new StationEditDraft { Id = "lawn-2", Type = "lawn", X = 6, Y = 6, Z = 0, Width = 1, Depth = 1 };
            Assert.IsTrue(StationEditSession.TryApply(host, StationModuleEditMode.Add, lawn2, null, "place", null, out _, out var c3), c3);
            var lift3 = StationOutdoorSurfaceLift.ForIndex(host.Index);
            Assert.AreEqual(StationOutdoorSurfaceLift.Height, lift3.LiftOf(bareFacts), 1e-4f, "newly added lawn must invalidate lift cache");
        } finally {
            StationEditSession.Reset();
            Object.DestroyImmediate(hostObj);
        }
    }
}

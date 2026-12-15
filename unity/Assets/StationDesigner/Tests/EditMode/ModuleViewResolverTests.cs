using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.EditModeTests;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

/// <summary>
/// The resolver turns a saved module into one stable visual key. These cases pin the
/// config normalizers the TypeScript builders own, including legacy records that
/// predate a config field.
/// </summary>
public class ModuleViewResolverTests {
    static readonly IModuleViewSet Views = new SetViewSet(new[] {
        "taxi-stand",
        "bench-steel-1", "bench-steel-2", "bench-seat-1", "bench-seat-2", "bench-wood-1", "bench-wood-2", "bench-office-1",
        "bin", "gate", "gate-new", "tvm", "tvm-recharge", "tvm-recharge-wall", "vending", "extinguisher", "extinguisher-compact", "extinguisher-glass",
        "electrical-cabinet", "cctv", "cctv-ptz", "cctv-dome", "cctv-post", "tv", "tv-double",
        "electrical-cabinet-regulated", "electrical-cabinet-automation", "electrical-cabinet-distribution",
        "clock", "clock-digital", "monitor-ceiling", "monitor-wall", "linemap-wall", "linemap-stand",
        "sign-ceiling", "sign-wall", "hanger-roof", "hanger-post", "glass-1x1", "glass-3x2", "curtain-wall",
        "door-steel-1", "door-steel-2", "door-wood-1", "door-wood-1-h3", "fence", "fence-gate", "fence-iron", "fence-steel-blue",
        "noise-barrier", "billboard-wide", "billboard-large", "shelf-dark-tall", "shelf-cooler-dark", "checkout",
        "shelf-cooler-open", "shelf-oden-counter", "shelf-oven-counter",
        "checkout-cafe", "exit", "exit-covered-1", "exit-covered-3", "exit-uncovered-1", "exit-uncovered-2",
        "exit-uncovered-3", "exit-doorway-1", "exit-doorway-2", "exit-doorway-3", "exit-doorway-4", "exit-virtual",
        "guidepost", "calligraphy-kai-h", "calligraphy-wei-h", "tactile-guide", "tactile-warning", "floor-mark-boarding",
        "board-mark-waiting", "light-rectangular", "light-circular", "pillar-slim", "pillar-thick", "roof", "roof-truss",
        "court-pickleball", "busstop-short", "busstop-long", "cubicle", "cubicle-toilet", "psd-end", "psd-end-cover",
        "stair-straight", "stair-right180", "escalator", "walkway", "lift", "track-run", "platform-edge",
        "sidewalk", "lawn", "tree", "road", "ac-unit", "vent", "desk", "urinal", "sink", "rail-signal", "pillar-run",
        "traffic-light", "booth", "shop", "retail",
    });

    static ModuleFacts Module(string type, params (string key, string value)[] cfg) {
        var values = new System.Collections.Generic.Dictionary<string, string>();
        foreach (var pair in cfg) values[pair.key] = pair.value;
        return new ModuleFacts { Id = type + "-1", Type = type, Config = new ModuleConfig(values) };
    }

    static string Key(ModuleFacts module, params ModuleFacts[] station) {
        var list = station.Length == 0 ? new[] { module } : station;
        return ModuleViews.Resolve(module, list, Views).Key;
    }

    [Test] public void BenchUsesItsVariantAndFallsBackToTheStainlessOne() {
        Assert.AreEqual("bench-steel-2", Key(Module("bench", ("variant", "steel-2"))));
        Assert.AreEqual("bench-seat-2", Key(Module("bench", ("variant", "seat-2"))));
        Assert.AreEqual("bench-steel-1", Key(Module("bench", ("variant", "galactic"))));
        Assert.AreEqual("bench-steel-1", Key(Module("bench")));
    }

    [Test] public void TicketMachinesResolveBothRechargeVariantsAcrossCities() {
        Assert.AreEqual("tvm", Key(Module("tvm")));
        foreach (var city in new[] { "guangzhou", "shenzhen", "beijing" }) {
            foreach (var variant in new[] { "recharge", "recharge-wall" }) {
                var mod = Module("tvm", ("variant", variant));
                Assert.AreEqual("tvm-" + variant, ModuleViews.Resolve(mod, new[] { mod }, Views, city).Key);
            }
        }
    }

    [Test] public void AutoBenchUsesTheStaffSwivelChair() {
        var bench = Module("bench", ("auto", "true"));
        Assert.AreEqual("bench-office-1", Key(bench));
    }

    [Test] public void GateDefaultsToTheClassicLaneAndKeepsFenceMachines() {
        Assert.AreEqual("gate", Key(Module("gate", ("dir", "both"), ("door", "lane"))));
        Assert.AreEqual("gate-new", Key(Module("gate", ("variant", "new"), ("door", "lane"))));
        // A fence machine still draws the housing; only the lane is closed.
        var fence = ModuleViews.Resolve(Module("gate", ("door", "fence")), new[] { Module("gate", ("door", "fence")) }, Views);
        Assert.AreEqual("gate", fence.Key);
        Assert.AreEqual("fence-door", fence.Detail);
        // A record written before the door choice existed is a lane gate.
        Assert.AreEqual("gate", Key(Module("gate")));
    }

    [Test] public void CctvVariantsAndTheBulletDefault() {
        Assert.AreEqual("cctv", Key(Module("cctv")));
        Assert.AreEqual("cctv", Key(Module("cctv", ("variant", "bullet"))));
        Assert.AreEqual("cctv-post", Key(Module("cctv", ("variant", "post"))));
        Assert.AreEqual("cctv-ptz", Key(Module("cctv", ("variant", "ptz"))));
        Assert.AreEqual("cctv-dome", Key(Module("cctv", ("variant", "dome"))));
    }

    [Test] public void CabinetsUseTheirSavedStyleAndDefaultToSwitchgear() {
        Assert.AreEqual("electrical-cabinet", Key(Module("electrical-cabinet")));
        Assert.AreEqual("electrical-cabinet", Key(Module("electrical-cabinet", ("variant", "unknown"))));
        foreach (var variant in new[] { "regulated", "automation", "distribution" })
            Assert.AreEqual("electrical-cabinet-" + variant, Key(Module("electrical-cabinet", ("variant", variant))));
    }

    [Test] public void SingleTvAndBackToBackPair() {
        Assert.AreEqual("tv", Key(Module("tv", ("poster", "landscape-1-jpg"))));
        var first = Module("tv");
        var second = Module("tv");
        second.Id = "tv-2"; second.Rotation = 2;
        var station = new[] { first, second };
        Assert.AreEqual("tv-double", ModuleViews.Resolve(first, station, Views).Key);
        var panel = ModuleViews.Resolve(second, station, Views);
        Assert.AreEqual("", panel.Key);
        Assert.AreEqual(ModuleViewKind.None, panel.Kind, "the housing draws both panes; the second half must not draw a second model");
    }

    [Test] public void QuarterTurnTvsAreNotAPair() {
        var first = Module("tv");
        var second = Module("tv");
        second.Id = "tv-2"; second.Rotation = 1;
        var station = new[] { first, second };
        Assert.AreEqual("tv", ModuleViews.Resolve(first, station, Views).Key);
        Assert.AreEqual("tv", ModuleViews.Resolve(second, station, Views).Key);
    }

    [Test] public void ExitChoosesItsAssembledCanopy() {
        Assert.AreEqual("exit-uncovered-2", Key(Module("exit", ("covered", "false"), ("bays", "2"))));
        Assert.AreEqual("exit-covered-3", Key(Module("exit", ("covered", "true"), ("bays", "3"))));
        Assert.AreEqual("exit", Key(Module("exit", ("bays", "2"))));
        Assert.AreEqual("exit-doorway-3", Key(Module("exit", ("style", "doorway"), ("bays", "3"))));
        Assert.AreEqual("exit-virtual", Key(Module("exit", ("style", "virtual"))));
    }

    [Test] public void MountsSelectTheMountedVariant() {
        Assert.AreEqual("monitor-wall", Key(Module("monitor", ("mount", "wall"))));
        Assert.AreEqual("monitor-ceiling", Key(Module("monitor")));
        Assert.AreEqual("linemap-stand", Key(Module("linemap", ("mount", "stand"))));
        Assert.AreEqual("sign-wall", Key(Module("sign", ("mount", "wall"))));
        Assert.AreEqual("hanger-post", Key(Module("hanger", ("mount", "post"))));
        Assert.AreEqual("hanger-roof", Key(Module("hanger", ("mount", "roof"))));
    }

    [Test] public void DimensionDrivenFamiliesUseTheirGeneratorKeys() {
        Assert.AreEqual("escalator", Key(Module("escalator", ("incline", "30"), ("dir", "up"))));
        Assert.AreEqual("walkway", Key(Module("walkway")));
        Assert.AreEqual("lift", Key(Module("lift", ("rises", "[5,4]"))));
        Assert.AreEqual("stair-right180", Key(Module("stair", ("style", "right180"))));
        Assert.AreEqual("track-run", Key(Module("track", ("line", "5"))));
        Assert.AreEqual("platform-edge", Key(Module("platform-edge", ("psd", "full"))));
        Assert.AreEqual(ModuleViewKind.Generated, ModuleViews.Resolve(Module("escalator"), new[] { Module("escalator") }, Views).Kind);
    }

    [Test] public void UnknownTypesStayUnresolvedAndGroupByConfig() {
        var result = ModuleViews.Resolve(Module("teleporter", ("variant", "warp")), new[] { Module("teleporter") }, Views);
        Assert.AreEqual("", result.Key);
        Assert.AreEqual(ModuleViewKind.Unresolved, result.Kind);
        Assert.AreEqual("unmapped-type:teleporter", result.Detail);
        var missing = ModuleViews.Resolve(Module("bench", ("variant", "steel-9")), new[] { Module("bench") }, Views);
        Assert.AreEqual("bench-steel-1", missing.Key, "an unknown bench variant falls back to the stainless piece");
        Assert.AreEqual("teleporter|variant=warp", ModuleViews.Signature(Module("teleporter", ("variant", "warp"))));
    }

    [Test] public void FenceAndShelfVariantsMapToTheirPaletteRows() {
        Assert.AreEqual("fence", Key(Module("fence")));
        Assert.AreEqual("fence", Key(Module("fence", ("variant", "glass"))));
        Assert.AreEqual("fence-gate", Key(Module("fence", ("variant", "gate"))));
        Assert.AreEqual("fence-iron", Key(Module("fence", ("variant", "iron"))));
        Assert.AreEqual("fence-steel-blue", Key(Module("fence", ("variant", "steel-blue"))));
        Assert.AreEqual("noise-barrier", Key(Module("fence", ("variant", "noise-barrier"))));
        Assert.AreEqual("shelf-cooler-dark", Key(Module("shelf", ("variant", "cooler-dark"))));
        Assert.AreEqual("shelf-dark-tall", Key(Module("shelf")));
        Assert.AreEqual("checkout-cafe", Key(Module("checkout", ("variant", "cafe"))));
        Assert.AreEqual("glass-3x2", Key(Module("glass", ("variant", "3x2"))));
        Assert.AreEqual("door-wood-1", Key(Module("door", ("variant", "wood-1"))));
        Assert.AreEqual("door-wood-1-h3", Key(Module("door", ("variant", "wood-1"), ("height", "3"))));
        Assert.AreEqual("door-steel-2", Key(Module("door", ("variant", "steel-2"), ("height", "4"))));
        Assert.AreEqual("calligraphy-wei-h", Key(Module("calligraphy", ("style", "wei"), ("axis", "h"))));
        Assert.AreEqual("tactile-warning", Key(Module("tactile", ("variant", "warning"))));
        Assert.AreEqual("floor-mark-boarding", Key(Module("floor-mark", ("variant", "boarding"))));
        Assert.AreEqual("light-circular", Key(Module("light", ("variant", "circular"))));
        Assert.AreEqual("light-rectangular", Key(Module("light", ("variant", "rectangular"))));
        Assert.AreEqual("light-circular", Key(Module("light")));
        // Saved pillar heights vary; the 5 m palette section cannot represent them.
        Assert.AreEqual("pillar-run", Key(Module("pillar", ("variant", "thick"), ("height", "4"))));
        Assert.AreEqual("pillar-run", Key(Module("pillar", ("variant", "slim"), ("height", "9"))));
    }

    [Test]
    public void SavedCountersAndBusSheltersDrawTheirWholeRunFromTheFirstCell() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);
        var save = JObject.Parse(StationCellFixture.Save);
        var modules = new JArray();
        save["static"]["modules"] = modules;
        void Add(string type, string variant, int length, int depth, int rotation) {
            modules.Add(new JObject {
                ["id"] = "decor-" + modules.Count, ["type"] = type,
                ["x"] = modules.Count * 12, ["y"] = 10, ["z"] = 0, ["rot"] = rotation,
                ["w"] = length, ["d"] = depth, ["cfg"] = new JObject { ["variant"] = variant },
            });
        }
        foreach (var style in new[] { "checkout", "generic", "cafe", "cafe-pastry" }) {
            for (int length = 1; length <= 4; length++) Add("checkout", style, length, 1, length - 1);
        }
        Add("checkout", "legacy-unknown", 9, 1, 0);
        Add("busstop", "short", 4, 2, 0);
        Add("busstop", "long", 8, 2, 1);

        var read = StationDocumentReader.Read(save.ToString(), new StationSource("decor-variants", ""));
        var root = new GameObject("saved decor");
        try {
            using var world = new StationWorldView(root.transform, "decor-variants",
                new IStationViewRenderer[] { new StationEquipmentModuleRenderer(), new StationStreetModuleRenderer() },
                new StationViewAssets { Catalogue = catalogue, Shader = Shader.Find("Universal Render Pipeline/Lit") });
            world.Build(read.Document, read.Index);
            Assert.IsEmpty(world.Unresolved);

            foreach (var module in read.Document.Modules) {
                var record = world.Records.Single(r => r.ModuleId == module.Id);
                Assert.IsNotNull(record.View, module.Id);
                var view = record.View.transform;
                Assert.AreEqual(new Vector3(module.X + .5f, 1, module.Y + .5f), view.position, module.Id);
                var renderers = view.GetComponentsInChildren<MeshRenderer>();
                Assert.IsNotEmpty(renderers, module.Id);
                var bounds = renderers[0].bounds;
                foreach (var renderer in renderers) bounds.Encapsulate(renderer.bounds);
                var axis = view.right;
                var length = module.Type == "checkout" ? StationFootprints.CounterLength(module.Width) : module.Width;
                Assert.AreEqual(length, Mathf.Abs(Vector3.Dot(bounds.size, axis)), .3f, module.Id + " rendered length");
                Assert.AreEqual((length - 1) / 2f, Vector3.Dot(bounds.center - view.position, axis), .08f,
                    module.Id + " rendered centre");
                if (module.Config.Text("variant") == "cafe") {
                    var nodes = view.GetComponentsInChildren<Transform>();
                    Assert.AreEqual(length > 1, nodes.Any(n => n.name == "coffee-grinder-base"), module.Id);
                }
            }
        } finally {
            Object.DestroyImmediate(root);
        }
    }

    [TestCase("cooler-open")]
    [TestCase("oden-counter")]
    [TestCase("oven-counter")]
    public void ConvenienceFixtureUsesItsOwnPrefab(string variant) {
        Assert.AreEqual("shelf-" + variant, Key(Module("shelf", ("variant", variant))));
    }

    [Test] public void ConfigFactsReadLegacyAndMissingValues() {
        var empty = ModuleConfig.Empty;
        Assert.AreEqual("", empty.Text("variant"));
        Assert.IsFalse(empty.Bool("auto"));
        Assert.AreEqual(2, empty.Int("bays", 2));
        var values = new System.Collections.Generic.Dictionary<string, string> {
            ["variant"] = "pos", ["auto"] = "true", ["width"] = "1.79", ["flights"] = "[{\"from\":{}}]",
        };
        var cfg = new ModuleConfig(values);
        Assert.AreEqual("pos", cfg.Text("variant"));
        Assert.IsTrue(cfg.Bool("auto"));
        Assert.AreEqual(1.79, cfg.Number("width"), 1e-9);
        Assert.AreEqual("[{\"from\":{}}]", cfg.Json("flights"));
    }

    [Test]
    public void CityBusStopsResolveAcrossAllTwelveCities() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);
        var shortStop = Module("busstop", ("variant", "short"));
        var longStop = Module("busstop", ("variant", "long"));
        var legacyLong = new ModuleFacts { Id = "busstop-legacy", Type = "busstop", Width = 8, Depth = 2, Config = ModuleConfig.Empty };

        Assert.AreEqual("busstop-short", ModuleViews.Resolve(shortStop, System.Array.Empty<ModuleFacts>(), catalogue, "guangzhou").Key);
        Assert.AreEqual("busstop-long", ModuleViews.Resolve(longStop, System.Array.Empty<ModuleFacts>(), catalogue, "guangzhou").Key);
        Assert.AreEqual("busstop-long", ModuleViews.Resolve(legacyLong, System.Array.Empty<ModuleFacts>(), catalogue, "guangzhou").Key);
        Assert.AreEqual("busstop-short", ModuleViews.Resolve(shortStop, System.Array.Empty<ModuleFacts>(), catalogue, null).Key);
        Assert.AreEqual("busstop-short", ModuleViews.Resolve(shortStop, System.Array.Empty<ModuleFacts>(), catalogue, "unknown-city").Key);

        foreach (var city in StationCityStyles.CityIds) {
            if (city == "guangzhou") continue;
            string expectedShort = "city:" + city + ":busstop-short";
            string expectedLong = "city:" + city + ":busstop-long";
            Assert.AreEqual(expectedShort, ModuleViews.Resolve(shortStop, System.Array.Empty<ModuleFacts>(), catalogue, city).Key, city);
            Assert.AreEqual(expectedLong, ModuleViews.Resolve(longStop, System.Array.Empty<ModuleFacts>(), catalogue, city).Key, city);
            Assert.AreEqual(expectedLong, ModuleViews.Resolve(legacyLong, System.Array.Empty<ModuleFacts>(), catalogue, city).Key, city);

            Assert.IsTrue(catalogue.TryGet(expectedShort, out var shortEntry) && shortEntry.prefab != null, expectedShort);
            Assert.IsTrue(catalogue.TryGet(expectedLong, out var longEntry) && longEntry.prefab != null, expectedLong);
            Assert.AreEqual(4, shortEntry.cells, expectedShort);
            Assert.AreEqual(8, longEntry.cells, expectedLong);

            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(shortEntry.resourceName, ModelDetailTier.High)), "missing High tier prefab for " + shortEntry.resourceName);
            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(shortEntry.resourceName, ModelDetailTier.Balanced)), "missing Balanced tier prefab for " + shortEntry.resourceName);
            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(shortEntry.resourceName, ModelDetailTier.Low)), "missing Low tier prefab for " + shortEntry.resourceName);
            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(longEntry.resourceName, ModelDetailTier.High)), "missing High tier prefab for " + longEntry.resourceName);
            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(longEntry.resourceName, ModelDetailTier.Balanced)), "missing Balanced tier prefab for " + longEntry.resourceName);
            Assert.IsNotNull(Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(longEntry.resourceName, ModelDetailTier.Low)), "missing Low tier prefab for " + longEntry.resourceName);
        }
    }

    [Test]
    public void CityBusStopsInstantiateAndSwitchLiveAcrossAllTwelveCities() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue);
        var save = JObject.Parse(StationCellFixture.Save);
        save["city"] = "guangzhou";
        save["static"]["modules"] = new JArray {
            new JObject {
                ["id"] = "stop-short", ["type"] = "busstop",
                ["x"] = 4, ["y"] = 10, ["z"] = 0, ["rot"] = 0, ["w"] = 4, ["d"] = 2,
                ["cfg"] = new JObject { ["variant"] = "short" },
            },
            new JObject {
                ["id"] = "stop-long", ["type"] = "busstop",
                ["x"] = 16, ["y"] = 10, ["z"] = 0, ["rot"] = 1, ["w"] = 8, ["d"] = 2,
                ["cfg"] = new JObject { ["variant"] = "long" },
            },
        };

        var current = StationDocumentReader.Read(save.ToString(), new StationSource("city-busstops", ""));
        var root = new GameObject("city busstop live switch");
        try {
            var street = new StationStreetModuleRenderer();
            using var world = new StationWorldView(root.transform, "city-busstops",
                new IStationViewRenderer[] { street },
                new StationViewAssets { Catalogue = catalogue, Shader = Shader.Find("Universal Render Pipeline/Lit") });
            world.Build(current.Document, current.Index);

            void AssertCityBusStops(string city) {
                Assert.IsEmpty(world.Unresolved, "unresolved views for " + city);
                string title = char.ToUpperInvariant(city[0]) + city.Substring(1);
                foreach (var module in current.Document.Modules) {
                    var record = world.Records.Single(r => r.ModuleId == module.Id);
                    Assert.IsNotNull(record.View, city + ":" + module.Id);
                    var view = record.View.transform;
                    Assert.AreEqual(new Vector3(module.X + .5f, 1, module.Y + .5f), view.position, city + ":" + module.Id);
                    var renderers = view.GetComponentsInChildren<MeshRenderer>();
                    Assert.IsNotEmpty(renderers, city + ":" + module.Id);
                    var bounds = renderers[0].bounds;
                    foreach (var renderer in renderers) bounds.Encapsulate(renderer.bounds);
                    var axis = view.right;
                    Assert.AreEqual(module.Width, Mathf.Abs(Vector3.Dot(bounds.size, axis)), .3f, city + ":" + module.Id + " length");
                    Assert.AreEqual((module.Width - 1) / 2f, Vector3.Dot(bounds.center - view.position, axis), .08f,
                        city + ":" + module.Id + " centre");
                    bool isLong = module.Config.Text("variant") == "long";
                    string expectedNode = city == "guangzhou"
                        ? (isLong ? "busstop-long" : "busstop-short")
                        : "CityBusstop" + title + (isLong ? "Long" : "Short");
                    var names = view.GetComponentsInChildren<Transform>(true).Select(t => t.name).ToArray();
                    Assert.IsTrue(names.Any(n => n.StartsWith(expectedNode, System.StringComparison.Ordinal)),
                        $"{city}:{module.Id} expected node prefix {expectedNode}, found [{string.Join(", ", names.Take(6))}]");
                }
            }

            AssertCityBusStops("guangzhou");
            var sequence = StationCityStyles.CityIds.Where(c => c != "guangzhou").Concat(new[] { "guangzhou" }).ToArray();
            foreach (var nextCity in sequence) {
                var next = StationHostEdits.TryPlanCity(current, nextCity, "test", out var err);
                Assert.IsNotNull(next, $"TryPlanCity({nextCity}) failed: {err}");
                using var stage = world.StageLocalWorld(next.Document, next.Index, next.LocalDelta);
                Assert.IsNotNull(stage, $"StageLocalWorld({nextCity}) fell back instead of staging local city switch");
                world.CommitLocalWorld(stage);
                current = next;
                AssertCityBusStops(nextCity);
            }
        } finally {
            Object.DestroyImmediate(root);
        }
    }
}

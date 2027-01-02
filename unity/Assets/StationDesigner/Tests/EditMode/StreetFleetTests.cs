using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using NUnit.Framework;
using UnityEngine;
using Metro.App.Views;
using Metro.Build;
using Metro.View;

namespace Metro.Tests {
    public class StreetFleetTests {
        [Test]
        public void ParkedFleetLoadAtEveryTier() {
            var catalog = ScriptableObject.CreateInstance<RuntimeCatalogue>();
            try {
                foreach (ModelDetailTier tier in Enum.GetValues(typeof(ModelDetailTier))) {
                    foreach (var variant in new[] {
                        "sedan", "sedan-red", "suv", "suv-blue", "taxi",
                        "taxi-yellow", "mpv", "mpv-black", "offroad", "offroad-green",
                        "minivan", "minivan-blue", "bus-orange", "bus-mosaic", "bus-red",
                        "box-truck", "box-truck-orange", "flatbed", "flatbed-blue", "mixer",
                        "moped", "moped-yellow", "moped-rider", "moped-yellow-rider", "moped-mint-rider",
                        "bicycle", "bicycle-red", "bicycle-rider", "bicycle-red-rider", "bicycle-yellow-rider"
                    }) {
                        var key = "parked-" + variant;
                        Assert.IsTrue(ParkedVehicleSpec.TryGet(key, out int w, out int d, out double h));
                        Assert.IsTrue(StationModuleFamilies.TryCreate(new StationPlacementRequest {
                            ToolType = key, Rotation = 1, Id = "vehicle",
                            Hit = new StationPlacementHit(0, 0, 0, 0, 0, 0, true, default, 0),
                        }, out var draft, out var reason), reason);
                        Assert.AreEqual(w, draft.Width);
                        Assert.AreEqual(d, draft.Depth);
                        Assert.AreEqual(variant, draft.Text("variant"));
                        var model = catalog.Prefab(key, tier);
                        Assert.IsNotNull(model, key);
                        var renderers = model.GetComponentsInChildren<MeshRenderer>();
                        Assert.IsNotEmpty(renderers);
                        var bounds = renderers[0].bounds;
                        foreach (var renderer in renderers) bounds.Encapsulate(renderer.bounds);
                        Assert.AreEqual(0, bounds.min.y, .002, key);
                        Assert.LessOrEqual(bounds.size.y, h + .01, key);
                        Assert.LessOrEqual(bounds.size.x, w + .001f, key);
                        Assert.LessOrEqual(bounds.size.z, d + .25f, key);
                        foreach (var renderer in renderers) {
                            Assert.IsFalse(renderer.sharedMaterial.IsKeywordEnabled("_EMISSION"), key);
                            Assert.AreEqual("shell", renderer.gameObject.name, key);
                        }
                        if (variant.EndsWith("-rider")) {
                            var rider = Array.Find(renderers, r => r.sharedMaterial.GetTexture("_BaseMap")?.name == "Rider");
                            Assert.IsNotNull(rider, key);
                            var mesh = rider.GetComponent<MeshFilter>().sharedMesh;
                            Assert.AreEqual(mesh.vertexCount, mesh.uv.Length, key);
                        }
                        if (StreetVehicleCitySpec.PlateStyleForVariant(variant) != LicensePlateStyle.None) {
                            var plate = Array.Find(renderers, r => StreetVehicleStyling.MaterialSlotName(r.sharedMaterial) == "plate");
                            Assert.IsNotNull(plate, $"Missing UV-mapped plate slot on {key} ({tier})");
                            var plateMesh = plate.GetComponent<MeshFilter>().sharedMesh;
                            Assert.AreEqual(plateMesh.vertexCount, plateMesh.uv.Length, $"Plate UVs missing on {key}");
                            Assert.IsNotNull(plate.sharedMaterial.GetTexture("_BaseMap"), $"Plate texture missing on {key}");
                        }
                        if (tier != ModelDetailTier.Low && variant == "suv") {
                            Assert.AreEqual(4.99, bounds.size.x, .02, "Blender crossover");
                            Assert.AreEqual(1.625, bounds.size.y, .02);
                        }
                        if (variant == "sedan") {
                            Assert.AreEqual(4.997, bounds.size.x, .02);
                            Assert.AreEqual(1.44, bounds.size.y, .01);
                        }
                    }
                }
            } finally { UnityEngine.Object.DestroyImmediate(catalog); }
        }

        [Test]
        public void AllTwelveCitiesLicensePlateRules() {
            Assert.AreEqual(12, StreetVehicleCitySpec.AllCities.Length);
            var expectedProvince = new Dictionary<string, string> {
                ["guangzhou"] = "粤", ["shenzhen"] = "粤", ["shanghai"] = "沪", ["beijing"] = "京",
                ["chengdu"] = "川", ["chongqing"] = "渝", ["wuhan"] = "鄂", ["nanjing"] = "苏",
                ["tianjin"] = "津", ["hangzhou"] = "浙", ["xian"] = "陕", ["zhengzhou"] = "豫",
            };
            var variants = new[] {
                ("sedan", LicensePlateStyle.EvSmall),
                ("taxi", LicensePlateStyle.EvSmall),
                ("taxi-yellow", LicensePlateStyle.EvSmall),
                ("suv", LicensePlateStyle.PhevSmall),
                ("sedan-red", LicensePlateStyle.GasSmall),
                ("minivan", LicensePlateStyle.GasSmall),
                ("bus-orange", LicensePlateStyle.EvLarge),
                ("bus-red", LicensePlateStyle.EvLarge),
                ("bus-mosaic", LicensePlateStyle.EvLarge),
                ("mixer", LicensePlateStyle.EvLarge),
                ("flatbed", LicensePlateStyle.GasLarge),
                ("box-truck-orange", LicensePlateStyle.GasLarge),
            };

            foreach (var city in StreetVehicleCitySpec.AllCities) {
                Assert.IsTrue(StreetVehicleCitySpec.TryGetCityPlateRule(city, out var rule), city);
                Assert.AreEqual(expectedProvince[city], rule.Province, city);
                foreach (var (variant, expectedStyle) in variants) {
                    for (int s = 0; s < 16; s++) {
                        var plate = StreetVehicleCitySpec.GeneratePlate(city, variant, "inst-" + s);
                        Assert.IsTrue(plate.IsValid, $"{city}/{variant}");
                        Assert.AreEqual(expectedStyle, plate.Style, $"{city}/{variant}");
                        Assert.AreEqual(expectedProvince[city], plate.Province, $"{city}/{variant}");
                        Assert.IsFalse(plate.Code.Contains("I") || plate.Code.Contains("O"),
                            $"GA 36-2018 forbids I/O in serial: {plate.FullText}");

                        switch (expectedStyle) {
                            case LicensePlateStyle.EvSmall:
                                Assert.IsTrue(Regex.IsMatch(plate.Code, "^D[A-HJ-NP-Z0-9][0-9]{4}$"), plate.FullText);
                                break;
                            case LicensePlateStyle.PhevSmall:
                                Assert.IsTrue(Regex.IsMatch(plate.Code, "^F[A-HJ-NP-Z0-9][0-9]{4}$"), plate.FullText);
                                break;
                            case LicensePlateStyle.EvLarge:
                                Assert.IsTrue(Regex.IsMatch(plate.Code, "^[0-9]{5}D$"), plate.FullText);
                                break;
                            default:
                                Assert.IsTrue(Regex.IsMatch(plate.Code, "^[A-HJ-NP-Z0-9]{5}$"), plate.FullText);
                                break;
                        }

                        // Authentic city-specific taxi/bus/urban prefix guards.
                        if (city == "beijing" && (variant == "taxi" || variant == "taxi-yellow"))
                            Assert.AreEqual("B", plate.CityLetter, "Beijing taxis use 京B");
                        if (city == "beijing" && variant.StartsWith("bus-"))
                            Assert.AreEqual("A", plate.CityLetter, "Beijing buses use 京A");
                        if (city == "tianjin" && (variant == "taxi" || variant == "taxi-yellow"))
                            Assert.AreEqual("E", plate.CityLetter, "Tianjin taxis use 津E");
                        if (city == "shanghai") {
                            Assert.AreNotEqual("C", plate.CityLetter, "Shanghai excludes suburban 沪C");
                            Assert.AreNotEqual("R", plate.CityLetter, "Shanghai excludes 沪R");
                        }
                        if (city == "shenzhen")
                            Assert.AreEqual("B", plate.CityLetter, "Shenzhen uses 粤B");
                    }
                }
            }

            // Two-wheelers do not get car/bus plates.
            foreach (var twoWheeler in new[] { "moped", "moped-rider", "bicycle", "bicycle-rider" }) {
                Assert.AreEqual(LicensePlateStyle.None, StreetVehicleCitySpec.PlateStyleForVariant(twoWheeler), twoWheeler);
                Assert.IsFalse(StreetVehicleCitySpec.GeneratePlate("guangzhou", twoWheeler, "x").IsValid);
            }
        }

        [Test]
        public void LicensePlatePainterPixelsAndAllProvinceGlyphs() {
            Assert.IsTrue(StreetVehicleStyling.HasGlyphAtlas, "PlateGlyphAtlas.bytes must be baked into Resources/StreetFleet/");
            foreach (char ch in StreetVehicleCitySpec.ProvinceGlyphs) {
                Assert.IsTrue(StreetVehicleStyling.HasGlyph(ch), $"Missing Chinese province glyph '{ch}' in PlateGlyphAtlas");
            }
            foreach (char ch in "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ") {
                Assert.IsTrue(StreetVehicleStyling.HasGlyph(ch), $"Missing ASCII glyph '{ch}' in PlateGlyphAtlas");
            }

            // Verify all 5 GA 36-2018 visual color schemes and top-vs-bottom orientation.
            Texture2D texEv = null, texGas = null, texLargeEv = null, texLargeGas = null;
            try {
                texEv = StreetVehicleStyling.PaintPlateTexture(
                    new LicensePlateSpec(LicensePlateStyle.EvSmall, "guangzhou", "粤", "A", "DX3395"));
                Assert.AreEqual(StreetVehicleStyling.PlateWidth, texEv.width);
                Assert.AreEqual(StreetVehicleStyling.PlateHeight, texEv.height);
                // Unity row y = height - 1 is top of plate (white on small EV); y = 0 is bottom (emerald green).
                Color32 evTop = texEv.GetPixel(256, texEv.height - 18);
                Color32 evBot = texEv.GetPixel(256, 18);
                Assert.Greater(evTop.r, 220, "Small EV top should be crisp white");
                Assert.Greater(evTop.g, 225, "Small EV top should be crisp white");
                Assert.Greater(evBot.g - evBot.r, 70, "Small EV bottom should be vivid emerald green");

                texGas = StreetVehicleStyling.PaintPlateTexture(
                    new LicensePlateSpec(LicensePlateStyle.GasSmall, "beijing", "京", "A", "K582M"));
                Color32 gasBg = texGas.GetPixel(256, texGas.height - 18);
                Assert.Greater(gasBg.b, 140, "Small gas plate should be royal blue");
                Assert.Greater(gasBg.b - gasBg.r, 90, "Small gas plate should be royal blue");

                texLargeEv = StreetVehicleStyling.PaintPlateTexture(
                    new LicensePlateSpec(LicensePlateStyle.EvLarge, "shanghai", "沪", "A", "07218D"));
                Color32 largeLeft = texLargeEv.GetPixel(18, texLargeEv.height - 18);
                Color32 largeRight = texLargeEv.GetPixel(360, texLargeEv.height - 18);
                Assert.Greater(largeLeft.r, 200, "Large EV left band should be golden yellow");
                Assert.Greater(largeLeft.g, 175, "Large EV left band should be golden yellow");
                Assert.Less(largeLeft.b, 70, "Large EV left band should be golden yellow");
                Assert.Greater(largeRight.g - largeRight.r, 60, "Large EV right band should be emerald green");

                texLargeGas = StreetVehicleStyling.PaintPlateTexture(
                    new LicensePlateSpec(LicensePlateStyle.GasLarge, "xian", "陕", "A", "G3947"));
                Color32 dieselBg = texLargeGas.GetPixel(256, texLargeGas.height - 18);
                Assert.Greater(dieselBg.r, 200, "Large gas/diesel plate should be golden yellow");
                Assert.Greater(dieselBg.g, 170, "Large gas/diesel plate should be golden yellow");
                Assert.Less(dieselBg.b, 60, "Large gas/diesel plate should be golden yellow");
            } finally {
                if (texEv) UnityEngine.Object.DestroyImmediate(texEv);
                if (texGas) UnityEngine.Object.DestroyImmediate(texGas);
                if (texLargeEv) UnityEngine.Object.DestroyImmediate(texLargeEv);
                if (texLargeGas) UnityEngine.Object.DestroyImmediate(texLargeGas);
            }
        }

        [Test]
        public void AllTwelveCitiesBusLiveriesAndLiveSwitch() {
            // Every non-Guangzhou city must differ from Guangzhou's orange bus on bus-orange paint!
            Assert.IsTrue(StreetVehicleCitySpec.TryGetBusLivery("guangzhou", "bus-orange", out var gzOrange));
            var uniqueOrangePaints = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var city in StreetVehicleCitySpec.AllCities) {
                foreach (var busVar in new[] { "bus-orange", "bus-red", "bus-mosaic" }) {
                    Assert.IsTrue(StreetVehicleCitySpec.TryGetBusLivery(city, busVar, out var pal), $"{city}/{busVar}");
                    Assert.IsNotEmpty(pal.Paint, $"{city}/{busVar} paint");
                    Assert.IsNotEmpty(pal.Pale, $"{city}/{busVar} pale");
                    Assert.IsTrue(ColorUtility.TryParseHtmlString(pal.Paint, out _), $"{city}/{busVar} invalid hex {pal.Paint}");
                    Assert.IsTrue(ColorUtility.TryParseHtmlString(pal.Pale, out _), $"{city}/{busVar} invalid hex {pal.Pale}");
                }
                StreetVehicleCitySpec.TryGetBusLivery(city, "bus-orange", out var cityOrange);
                uniqueOrangePaints.Add(cityOrange.Paint);
                if (city != "guangzhou") {
                    Assert.AreNotEqual(gzOrange.Paint, cityOrange.Paint, $"{city} bus-orange should not remain Guangzhou orange");
                }
            }
            Assert.GreaterOrEqual(uniqueOrangePaints.Count, 10, "Cities should have distinct researched primary bus liveries");

            // Verify live material recoloring & plate swapping on real imported parked and traffic bus prefabs.
            var catalog = ScriptableObject.CreateInstance<RuntimeCatalogue>();
            var scope = new StreetVehicleStyling.Scope();
            GameObject parkedBus = null;
            GameObject trafficHostGo = null;
            try {
                var prefab = catalog.Prefab("parked-bus-orange", ModelDetailTier.High);
                Assert.IsNotNull(prefab);
                parkedBus = UnityEngine.Object.Instantiate(prefab);

                Color FindSlotColor(GameObject go, string slot) {
                    foreach (var mr in go.GetComponentsInChildren<MeshRenderer>(true)) {
                        var mat = mr.sharedMaterial;
                        if (StreetVehicleStyling.MaterialSlotName(mat) == slot) return mat.GetColor("_BaseColor");
                    }
                    Assert.Fail($"Slot '{slot}' not found on {go.name}");
                    return default;
                }
                string FindPlateTexName(GameObject go) {
                    foreach (var mr in go.GetComponentsInChildren<MeshRenderer>(true)) {
                        var mat = mr.sharedMaterial;
                        if (mat != null && (StreetVehicleStyling.MaterialSlotName(mat) == "plate" ||
                            mat.name.StartsWith("plate:", StringComparison.Ordinal))) {
                            return mat.GetTexture("_BaseMap")?.name ?? "";
                        }
                    }
                    return "";
                }

                Color originalGzPaint = FindSlotColor(parkedBus, "paint");

                // Switch to Beijing -> Sky Blue (#1d7ed4) + 京A bus plate.
                var bjPlate = StreetVehicleStyling.Apply(parkedBus, "bus-orange", "beijing", "bus-1", scope, recapture: false);
                Assert.AreEqual("京", bjPlate.Province);
                Assert.AreEqual("A", bjPlate.CityLetter);
                ColorUtility.TryParseHtmlString("#1d7ed4", out var expectedBj);
                Color actualBj = FindSlotColor(parkedBus, "paint");
                Assert.AreEqual(expectedBj.r, actualBj.r, 0.02f, "Beijing bus-orange R");
                Assert.AreEqual(expectedBj.g, actualBj.g, 0.02f, "Beijing bus-orange G");
                Assert.AreEqual(expectedBj.b, actualBj.b, 0.02f, "Beijing bus-orange B");
                Assert.IsTrue(FindPlateTexName(parkedBus).StartsWith("Plate:京A·", StringComparison.Ordinal));

                // Switch to Tianjin -> Jujube Maroon (#8f2438) + 津 bus plate.
                var tjPlate = StreetVehicleStyling.Apply(parkedBus, "bus-orange", "tianjin", "bus-1", scope, recapture: false);
                Assert.AreEqual("津", tjPlate.Province);
                ColorUtility.TryParseHtmlString("#8f2438", out var expectedTj);
                Color actualTj = FindSlotColor(parkedBus, "paint");
                Assert.AreEqual(expectedTj.r, actualTj.r, 0.02f, "Tianjin bus-orange R");
                Assert.AreEqual(expectedTj.g, actualTj.g, 0.02f, "Tianjin bus-orange G");
                Assert.AreEqual(expectedTj.b, actualTj.b, 0.02f, "Tianjin bus-orange B");

                // Switch back to Guangzhou -> restores exact original Guangzhou orange + 粤A plate!
                var gzPlate = StreetVehicleStyling.Apply(parkedBus, "bus-orange", "guangzhou", "bus-1", scope, recapture: false);
                Assert.AreEqual("粤", gzPlate.Province);
                Assert.AreEqual("A", gzPlate.CityLetter);
                Color restoredGz = FindSlotColor(parkedBus, "paint");
                Assert.AreEqual(originalGzPaint.r, restoredGz.r, 0.005f, "Restored Guangzhou R");
                Assert.AreEqual(originalGzPaint.g, restoredGz.g, 0.005f, "Restored Guangzhou G");
                Assert.AreEqual(originalGzPaint.b, restoredGz.b, 0.005f, "Restored Guangzhou B");

                // Verify moving traffic bus livery updates via RoadVehicleViews.SetCityStyle
                // (using the real checked-in RuntimeCatalogue.asset so vehicle.bus-orange/bus-mosaic resolve from StreetFleet!).
                var realCatalog = UnityEditor.AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                Assert.IsNotNull(realCatalog, "Checked-in RuntimeCatalogue.asset must exist");
                trafficHostGo = new GameObject("traffic-test");
                var trafficViews = RoadVehicleViews.BuildMultiComponent(trafficHostGo.transform,
                    Shader.Find("Metro/Station Section Lit"), false, realCatalog, null);
                Assert.AreEqual(0, trafficViews.MissingPrefabCount,
                    "All 6 road traffic prefabs should resolve from StreetFleet");
                trafficViews.SetCityStyle("hangzhou");
                var movingBus = trafficViews.InstantiateVehicle("bus-orange", trafficHostGo.transform);
                Assert.IsNotNull(movingBus);
                ColorUtility.TryParseHtmlString("#1c9c78", out var expectedHz);
                Color actualHz = FindSlotColor(movingBus.gameObject, "paint");
                Assert.AreEqual(expectedHz.r, actualHz.r, 0.02f, "Hangzhou moving bus-orange R");
                Assert.AreEqual(expectedHz.g, actualHz.g, 0.02f, "Hangzhou moving bus-orange G");
                Assert.AreEqual(expectedHz.b, actualHz.b, 0.02f, "Hangzhou moving bus-orange B");

                // Also verify live city switch on pooled moving traffic vehicles via RoadVehicleViews.SetCityStyle!
                trafficViews.SetCityStyle("shenzhen");
                Assert.AreEqual("shenzhen", trafficViews.CityStyle);
                var szBus = trafficViews.InstantiateVehicle("bus-mosaic", trafficHostGo.transform);
                ColorUtility.TryParseHtmlString("#1b9e56", out var expectedSzAccent);
                Color actualSzAccent = FindSlotColor(szBus.gameObject, "accent");
                Assert.AreEqual(expectedSzAccent.r, actualSzAccent.r, 0.02f, "Shenzhen moving bus-mosaic accent R");
                Assert.AreEqual(expectedSzAccent.g, actualSzAccent.g, 0.02f, "Shenzhen moving bus-mosaic accent G");
                Assert.AreEqual(expectedSzAccent.b, actualSzAccent.b, 0.02f, "Shenzhen moving bus-mosaic accent B");
            } finally {
                scope.Dispose();
                if (parkedBus) UnityEngine.Object.DestroyImmediate(parkedBus);
                if (trafficHostGo) UnityEngine.Object.DestroyImmediate(trafficHostGo);
                UnityEngine.Object.DestroyImmediate(catalog);
            }
        }

        [Test]
        public void AllTwentySixMovingBlenderPrefabsLoadWithWheelPivotsAtEveryTier() {
            var realCatalog = UnityEditor.AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(realCatalog, "Checked-in RuntimeCatalogue.asset must exist");
            Assert.AreEqual(26, RoadVehicleViewKeys.MovingVariants.Length);
            foreach (ModelDetailTier tier in Enum.GetValues(typeof(ModelDetailTier))) {
                foreach (var variant in RoadVehicleViewKeys.MovingVariants) {
                    Assert.IsTrue(RoadVehicleViewKeys.TryForVariant(variant, out var key), variant);
                    var prefab = realCatalog.Prefab(key, tier);
                    Assert.IsNotNull(prefab, $"Missing moving Blender prefab {key} at {tier}");
                    var wheels = Array.FindAll(prefab.GetComponentsInChildren<Transform>(true),
                        t => t.name == "wheel" && t.localPosition.y > 0);
                    Assert.GreaterOrEqual(wheels.Length, 2, $"Moving vehicle {variant} ({tier}) must carry rolling wheel pivots");
                    var renderers = prefab.GetComponentsInChildren<MeshRenderer>(true);
                    Assert.IsNotEmpty(renderers, key);
                    var bounds = renderers[0].bounds;
                    for (int i = 1; i < renderers.Length; i++) bounds.Encapsulate(renderers[i].bounds);
                    Assert.AreEqual(0f, bounds.min.y, 0.005f, $"{variant} ({tier}) tyres must sit on y=0");
                    if (StreetVehicleCitySpec.PlateStyleForVariant(variant) != LicensePlateStyle.None) {
                        var plate = Array.Find(renderers, r => StreetVehicleStyling.MaterialSlotName(r.sharedMaterial) == "plate");
                        Assert.IsNotNull(plate, $"Moving vehicle {variant} ({tier}) missing UV plate slot");
                    }
                    if (variant.EndsWith("-rider", StringComparison.Ordinal)) {
                        var rider = Array.Find(renderers, r => r.sharedMaterial.GetTexture("_BaseMap")?.name == "Rider");
                        Assert.IsNotNull(rider, $"Moving rider {variant} ({tier}) missing Rider atlas");
                    }
                }
            }
        }
    }
}

using System;
using System.Collections.Generic;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    public sealed class StationFloorMarkArtworkTests {
        [TearDown]
        public void TearDown() {
            StationFloorMarkArtwork.SetProviderForTests(null);
            StationFloorMarkArtwork.ClearCacheForTests();
        }

        static StationLineRecord Line(string id, string name, string colour) =>
            new StationLineRecord(id, name, "", colour, "B", 6, "overhead", "full", "up", "", "", "{}");

        static StationDocument DocWithLines(params StationLineRecord[] lines) =>
            new StationDocument("Test", "Test", "guangzhou", 1, 0, 5, null,
                Array.Empty<StationCellRecord>(), Array.Empty<StationModuleRecord>(),
                lines ?? Array.Empty<StationLineRecord>(), 0, 0, new StationSource("test:fm", ""), "", "{}");

        static ModuleFacts DirectionMark(string id, string lineId) {
            var cfg = new Dictionary<string, string>(StringComparer.Ordinal) {
                ["variant"] = "direction",
            };
            if (lineId != null) cfg["line"] = lineId;
            return new ModuleFacts {
                Id = id, Type = "floor-mark", X = 0, Y = 0, Z = 0,
                Width = 1, Depth = 2, Rotation = 0,
                Config = new ModuleConfig(cfg),
            };
        }

        [Test]
        public void ResolveLineFollowsSelectedLineAndMatchesWebFallbackOrder() {
            var lines = new List<StationLineRecord> {
                Line("1", "1号线", "#f3cf19"),
                Line("10", "10号线", "#7d9bc1"),
                Line("5", "5号线", "#c8102e"),
            };

            var line1 = StationFloorMarkArtwork.ResolveLine("1", lines);
            Assert.AreEqual("1", line1.LineId);
            Assert.AreEqual("1号线", line1.LineName);
            Assert.AreEqual("#f3cf19", line1.Colour);

            var line10 = StationFloorMarkArtwork.ResolveLine("10", lines);
            Assert.AreEqual("10", line10.LineId);
            Assert.AreEqual("10号线", line10.LineName);
            Assert.AreEqual("#7d9bc1", line10.Colour);

            // Unbound defaults to Line 5 when present.
            var unbound = StationFloorMarkArtwork.ResolveLine("", lines);
            Assert.AreEqual("5", unbound.LineId);
            Assert.AreEqual("#c8102e", unbound.Colour);

            // Unknown bound line falls back to Line 5, or first line when Line 5 is absent.
            var noLine5 = new List<StationLineRecord> { Line("22", "22号线", "#cd5228") };
            var missingBound = StationFloorMarkArtwork.ResolveLine("99", noLine5);
            Assert.AreEqual("22", missingBound.LineId);
            Assert.AreEqual("22号线", missingBound.LineName);
            Assert.AreEqual("#cd5228", missingBound.Colour);
        }

        [Test]
        public void MaterialForProducesDistinctMaterialsPerLineWithSelectedLineFallbackColour() {
            var doc = DocWithLines(
                Line("1", "1号线", "#f3cf19"),
                Line("5", "5号线", "#c8102e"));
            var shader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Texture") ?? Shader.Find("Standard");
            Assert.IsNotNull(shader);
            var sourceMat = new Material(shader) { name = "FloorMarkSource" };
            try {
                var mark1 = DirectionMark("fm-1", "1");
                var mark5 = DirectionMark("fm-5", "5");

                var mat1 = StationFloorMarkArtwork.MaterialFor(sourceMat, mark1, doc);
                var mat5 = StationFloorMarkArtwork.MaterialFor(sourceMat, mark5, doc);
                Assert.IsNotNull(mat1);
                Assert.IsNotNull(mat5);
                Assert.AreNotSame(mat1, mat5);
                Assert.AreNotEqual(mat1.name, mat5.name, "Distinct lines must get distinct material names for chunk batching");

                var tex1 = mat1.mainTexture as Texture2D;
                Assert.IsNotNull(tex1);
                // Center of the arrow shaft must be filled with Line 1's yellow (#f3cf19).
                var center = tex1.GetPixel(tex1.width / 2, tex1.height * 2 / 3);
                Assert.Greater(center.a, 0.9f);
                Assert.Greater(center.r, 0.85f);
                Assert.Greater(center.g, 0.70f);
                Assert.Less(center.b, 0.20f);

                // Top-left corner outside the arrow polygon must stay transparent.
                var corner = tex1.GetPixel(1, 1);
                Assert.Less(corner.a, 0.05f);
            } finally {
                UnityEngine.Object.DestroyImmediate(sourceMat);
            }
        }

        [Test]
        public void HandleCommandUpgradesCachedTextureInPlaceWithVerticalFlip() {
            var doc = DocWithLines(Line("1", "1号线", "#f3cf19"));
            var shader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Texture") ?? Shader.Find("Standard");
            Assert.IsNotNull(shader);
            var sourceMat = new Material(shader) { name = "FloorMarkSource" };
            var pngSource = new Texture2D(4, 4, TextureFormat.RGBA32, false);
            try {
                var mark1 = DirectionMark("fm-1", "1");
                var info = StationFloorMarkArtwork.ResolveLine(mark1, doc);
                var mat = StationFloorMarkArtwork.MaterialFor(sourceMat, mark1, doc);
                var cachedTex = mat.mainTexture as Texture2D;
                Assert.IsNotNull(cachedTex);
                Assert.IsFalse(StationFloorMarkArtwork.IsPainted(info.ContentKey));

                // Paint top rows (y = 2..3 in Unity Texture2D before EncodeToPNG -> top of PNG) green,
                // bottom rows (y = 0..1 -> bottom of PNG) blue.
                var pixels = new Color32[16];
                for (int y = 0; y < 4; y++) {
                    var c = y >= 2 ? new Color32(0, 255, 0, 255) : new Color32(0, 0, 255, 255);
                    for (int x = 0; x < 4; x++) pixels[y * 4 + x] = c;
                }
                pngSource.SetPixels32(pixels);
                pngSource.Apply(false, false);
                string b64 = Convert.ToBase64String(pngSource.EncodeToPNG());

                int notified = 0;
                Action listener = () => notified++;
                StationFloorMarkArtwork.TextureUpdated += listener;
                try {
                    Assert.IsTrue(StationFloorMarkArtwork.HandleCommand("floorMark.chunk", new JObject {
                        ["key"] = info.ContentKey,
                        ["index"] = 0,
                        ["data"] = b64,
                    }));
                    Assert.IsTrue(StationFloorMarkArtwork.HandleCommand("floorMark.ready", new JObject {
                        ["requestId"] = "fm-test-1",
                        ["marks"] = new JArray { new JObject { ["key"] = info.ContentKey, ["width"] = 4, ["height"] = 4 } },
                    }));
                } finally {
                    StationFloorMarkArtwork.TextureUpdated -= listener;
                }

                Assert.IsTrue(StationFloorMarkArtwork.IsPainted(info.ContentKey));
                Assert.AreEqual(1, notified);
                Assert.AreSame(cachedTex, mat.mainTexture, "Texture must upgrade in-place so existing materials & ghosts update automatically");
                Assert.AreEqual(4, cachedTex.width);
                Assert.AreEqual(4, cachedTex.height);
                // After vertical flip for glTFast UVs, PNG top (green) sits at row 0 (v_unity = 0).
                var row0 = cachedTex.GetPixel(0, 0);
                var row3 = cachedTex.GetPixel(0, 3);
                Assert.Greater(row0.g, 0.9f);
                Assert.Less(row0.b, 0.1f);
                Assert.Greater(row3.b, 0.9f);
                Assert.Less(row3.g, 0.1f);
            } finally {
                UnityEngine.Object.DestroyImmediate(pngSource);
                UnityEngine.Object.DestroyImmediate(sourceMat);
            }
        }
    }
}

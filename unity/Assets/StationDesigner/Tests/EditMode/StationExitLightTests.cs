using System;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    public class StationExitLightTests {
        static StationModuleRecord ExitLight(string variant) =>
            StationModulePlacement.ToRecord(new StationEditDraft {
                Id = "el-" + variant, Type = "exit-light", Config = { { "variant", variant } }
            });

        static readonly string[] Variants = {
            "wall-left", "wall-right", "wall-both",
            "floor-left", "floor-right", "floor-both",
        };

        [Test]
        public void PaletteParsingAndWallRulesMatchWeb() {
            Assert.IsTrue(StationFootprints.TryParseExitLightPaletteId("exit-light-wall", out var wallMount));
            Assert.AreEqual("wall", wallMount);
            Assert.IsTrue(StationModuleFamilies.IsWallPalette("exit-light-wall"));
            Assert.IsTrue(StationModuleRuns.SupportsDragPlacement("exit-light-wall"));

            Assert.IsTrue(StationFootprints.TryParseExitLightPaletteId("exit-light-floor", out var floorMount));
            Assert.AreEqual("floor", floorMount);
            Assert.IsFalse(StationModuleFamilies.IsWallPalette("exit-light-floor"));
            Assert.IsTrue(StationModuleRuns.SupportsDragPlacement("exit-light-floor"));

            foreach (var variant in Variants) {
                var id = "exit-light-" + variant;
                Assert.IsTrue(StationFootprints.TryParseExitLightPaletteId(id, out var parsed), id);
                Assert.AreEqual(variant, parsed);

                bool wall = variant.StartsWith("wall-", StringComparison.Ordinal);
                Assert.AreEqual(wall, StationModuleFamilies.IsWallPalette(id));
                Assert.IsTrue(StationModuleRuns.SupportsDragPlacement(id), id + " must support line placement");

                var rec = ExitLight(variant);
                Assert.AreEqual(wall, StationFootprints.IsWallMounted(rec));
                Assert.AreEqual(wall, StationFootprints.AllowsNarrowWallFace(rec));
                Assert.IsTrue(StationModulePlacement.IsMovableModule(rec));
                Assert.IsTrue(StationEditClassifier.IsSimInertDecorModule(rec));
                Assert.AreEqual(wall ? "exit-light-wall" : "exit-light-floor", StationModulePick.PaletteIdFor(rec));

                Assert.IsTrue(StationFootprints.TryClearance(rec, out var box, out _));
                if (wall) {
                    Assert.AreEqual(StationFootprints.ExitLightWallDepth, box.Y1 - box.Y0, 1e-6);
                    Assert.AreEqual(StationFootprints.ExitLightWallWidth, box.X1 - box.X0, 1e-6);
                    Assert.AreEqual(StationFootprints.ExitLightWallHeight, box.Z1 - box.Z0, 1e-6);
                } else {
                    Assert.AreEqual(StationFootprints.ExitLightFloorHeight, box.Z1 - box.Z0, 1e-6);
                    Assert.AreEqual(StationFootprints.ExitLightFloorRadius * 2.0, box.X1 - box.X0, 1e-6);
                }
            }
        }

        [Test]
        public void ProceduralArtworkAndPreviewBuildForAllVariants() {
            var parent = new GameObject("exit-light-test-parent");
            var ghostMat = new Material(Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color"));
            try {
                foreach (var variant in Variants) {
                    var mat = StationExitLightArtwork.MaterialFor(variant);
                    Assert.IsNotNull(mat, "material missing for " + variant);
                    var tex = StationExitLightArtwork.TextureFor(variant);
                    Assert.IsNotNull(tex, "texture missing for " + variant);
                    Assert.Greater(tex.width, 64);

                    var rec = ExitLight(variant);
                    bool ok = StationEquipmentModuleRenderer.TryBuildWallFixturePreview(
                        rec, parent.transform, ghostMat, out var root, out var meshes);
                    Assert.IsTrue(ok, "preview build failed for " + variant);
                    Assert.IsNotNull(root);
                    Assert.Greater(meshes.Count, 0);
                    foreach (var m in meshes) UnityEngine.Object.DestroyImmediate(m);
                    UnityEngine.Object.DestroyImmediate(root);
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(ghostMat);
                UnityEngine.Object.DestroyImmediate(parent);
            }
        }
    }
}

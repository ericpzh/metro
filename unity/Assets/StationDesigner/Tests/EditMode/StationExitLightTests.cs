using System;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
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

        [Test]
        public void WallAndFloorExitLightsCommitThroughDocumentReader() {
            const string baseJson = "{\"format\":\"metro-save\",\"formatVersion\":1,\"gameVersion\":\"0.2.0\",\"savedAt\":\"2026-01-01T00:00:00.000Z\",\"name\":\"ExitLight\",\"nameEn\":\"\",\"city\":\"guangzhou\",\"seed\":1234567,\"levelBase\":0,\"storeyHeight\":5,\"static\":{\"cells\":[{\"x\":0,\"y\":0,\"z\":0,\"fill\":\"solid\"},{\"x\":0,\"y\":-1,\"z\":0,\"fill\":\"solid\"},{\"x\":0,\"y\":-1,\"z\":1,\"fill\":\"solid\",\"tags\":[\"wall\"]}],\"modules\":[],\"lines\":[]}}";
            var loaded = StationDocumentReader.Read(baseJson, StationSource.None);
            Assert.IsTrue(StationIndex.TryCreate(loaded.Document, out var index, out var rej), rej?.ToString() ?? "");

            var floorReq = new StationPlacementRequest {
                Id = "el-floor",
                ToolType = "exit-light-floor",
                ExitLightArrow = "right",
                Hit = new StationPlacementHit(0, 0, 0, 0, 0, 1, true, new StationPoint(0.5, 0.5, 1.0), 1),
            };
            var floorPlan = StationModulePlacement.Resolve(index, floorReq);
            Assert.IsTrue(floorPlan.Ok, floorPlan.Reason);
            Assert.AreEqual("floor-right", floorPlan.Candidate.Text("variant"));

            var afterFloorJson = StationModuleEdits.Apply(baseJson, StationModuleEditMode.Add, floorPlan.Candidate, null, out var floorCode);
            Assert.IsNull(floorCode, floorCode);
            var afterFloor = StationDocumentReader.Read(afterFloorJson, StationSource.None);
            Assert.AreEqual(1, afterFloor.Document.Modules.Count);
            Assert.AreEqual("exit-light", afterFloor.Document.Modules[0].Type);
            Assert.AreEqual("floor-right", afterFloor.Document.Modules[0].Config.Text("variant"));

            Assert.IsTrue(StationIndex.TryCreate(afterFloor.Document, out var index2, out rej), rej?.ToString() ?? "");
            var wallReq = new StationPlacementRequest {
                Id = "el-wall",
                ToolType = "exit-light-wall",
                ExitLightArrow = "both",
                Hit = new StationPlacementHit(0, -1, 1, 0, 0, 1, true, new StationPoint(0.5, 0.0, 1.5), 2),
            };
            var wallPlan = StationModulePlacement.Resolve(index2, wallReq);
            Assert.IsTrue(wallPlan.Ok, wallPlan.Reason);
            Assert.AreEqual("wall-both", wallPlan.Candidate.Text("variant"));

            var afterWallJson = StationModuleEdits.Apply(afterFloorJson, StationModuleEditMode.Add, wallPlan.Candidate, null, out var wallCode);
            Assert.IsNull(wallCode, wallCode);
            var afterWall = StationDocumentReader.Read(afterWallJson, StationSource.None);
            Assert.AreEqual(2, afterWall.Document.Modules.Count);
            Assert.AreEqual("wall-both", afterWall.Document.Modules[1].Config.Text("variant"));
        }
    }
}

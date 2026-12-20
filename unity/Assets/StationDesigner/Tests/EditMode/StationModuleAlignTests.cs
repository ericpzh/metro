using System.Collections.Generic;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    public class StationModuleAlignTests {
        static ModuleFacts MakeFacts(string type, int rot = 0, params (string Key, string Value)[] pairs) {
            var dict = new Dictionary<string, string>();
            if (pairs != null) {
                for (int i = 0; i < pairs.Length; i++) dict[pairs[i].Key] = pairs[i].Value;
            }
            return new ModuleFacts {
                Id = "m1",
                Type = type,
                X = 2,
                Y = 3,
                Z = 0,
                Rotation = rot,
                Width = 1,
                Depth = 1,
                Config = new ModuleConfig(dict),
            };
        }

        [Test]
        public void DefaultAlignMatchesWebAndProducesZeroDelta() {
            Assert.AreEqual(StationModuleAlign.Edge, StationModuleAlign.DefaultAlign("door", "steel-1", "", "", false));
            Assert.AreEqual(StationModuleAlign.Edge, StationModuleAlign.DefaultAlign("glass", "2x4", "", "", true));
            Assert.AreEqual(StationModuleAlign.Edge, StationModuleAlign.DefaultAlign("tvm", "", "", "", false));
            Assert.AreEqual(StationModuleAlign.Edge, StationModuleAlign.DefaultAlign("bin", "", "", "", false));
            Assert.AreEqual(StationModuleAlign.Edge, StationModuleAlign.DefaultAlign("sink", "", "", "", false));

            Assert.AreEqual(StationModuleAlign.Center, StationModuleAlign.DefaultAlign("bench", "steel-1", "", "", false));
            Assert.AreEqual(StationModuleAlign.Center, StationModuleAlign.DefaultAlign("fence", "glass", "", "", false));
            Assert.AreEqual(StationModuleAlign.Center, StationModuleAlign.DefaultAlign("sign", "", "ceiling", "", false));
            Assert.AreEqual(StationModuleAlign.Center, StationModuleAlign.DefaultAlign("clock", "", "", "", false));

            Assert.AreEqual(0.0, StationModuleAlign.DeltaY("door", "steel-1", "", "", false, ""), 1e-6);
            Assert.AreEqual(0.0, StationModuleAlign.DeltaY("door", "steel-1", "", "", false, "edge"), 1e-6);
            Assert.AreEqual(0.0, StationModuleAlign.DeltaY("bench", "steel-1", "", "", false, ""), 1e-6);
            Assert.AreEqual(0.0, StationModuleAlign.DeltaY("bench", "steel-1", "", "", false, "center"), 1e-6);

            Assert.IsFalse(StationModuleAlign.TrySpec("billboard", "wide", "", "", false, out _));
            Assert.IsFalse(StationModuleAlign.TrySpec("sign", "", "wall", "", false, out _));
            Assert.IsFalse(StationModuleAlign.TrySpec("glass", "1x1", "", "", false, out _));
            Assert.IsFalse(StationModuleAlign.TrySpec("pillar", "", "", "", false, out _));
        }

        [Test]
        public void ModulePlacementShiftsBetweenCenterAndEdgeAcrossRotations() {
            var offset = new Vector3(0.5f, 0.7f, 1f); // TVM default edge offset (+0.2 in Y)
            for (int rot = 0; rot < 4; rot++) {
                var atEdge = MakeFacts("tvm", rot);
                var atCenter = MakeFacts("tvm", rot, ("align", "center"));
                var atFront = MakeFacts("tvm", rot, ("align", "front"));
                var edgePos = ModulePlacement.Position(atEdge, offset);
                var centerPos = ModulePlacement.Position(atCenter, offset);
                var frontPos = ModulePlacement.Position(atFront, offset);
                Assert.AreEqual(2.5f, centerPos.x, 1e-4f, "rot=" + rot);
                Assert.AreEqual(3.5f, centerPos.z, 1e-4f, "rot=" + rot);
                Assert.Greater(Vector3.Distance(edgePos, centerPos), 0.19f, "rot=" + rot);
                Assert.AreEqual(centerPos.x, (edgePos.x + frontPos.x) * 0.5f, 1e-4f, "front/edge X symmetry rot=" + rot);
                Assert.AreEqual(centerPos.z, (edgePos.z + frontPos.z) * 0.5f, 1e-4f, "front/edge Z symmetry rot=" + rot);
            }

            var benchCenter = MakeFacts("bench", 0, ("variant", "steel-1"));
            var benchEdge = MakeFacts("bench", 0, ("variant", "steel-1"), ("align", "edge"));
            var benchFront = MakeFacts("bench", 0, ("variant", "steel-1"), ("align", "front"));
            var bcPos = ModulePlacement.Position(benchCenter, new Vector3(0.5f, 0.575f, 1f));
            var bePos = ModulePlacement.Position(benchEdge, new Vector3(0.5f, 0.575f, 1f));
            var bfPos = ModulePlacement.Position(benchFront, new Vector3(0.5f, 0.575f, 1f));
            Assert.AreEqual(0.18f, bePos.z - bcPos.z, 1e-4f);
            Assert.AreEqual(-0.18f, bfPos.z - bcPos.z, 1e-4f);
        }

        [Test]
        public void SaveRecordSerializesAlignAsString() {
            var draft = new StationEditDraft { Id = "d1", Type = "door", X = 0, Y = 0, Z = 0, Rotation = 0 };
            draft.Set("variant", "steel-1");
            draft.Set("align", "center");
            var json = StationModuleEdits.ToSaveRecord(draft);
            Assert.AreEqual("center", (string)json["cfg"]["align"]);
        }

        [Test]
        public void TactileAlignSnapsStrictlyWithinSameMode() {
            Assert.AreEqual(StationModuleAlign.Center, StationModuleAlign.DefaultAlign("tactile", "guide", "", "", false));
            Assert.AreEqual(0.275, StationModuleAlign.DeltaY("tactile", "guide", "", "", false, "edge"), 1e-6);
            Assert.AreEqual(-0.275, StationModuleAlign.DeltaY("tactile", "guide", "", "", false, "front"), 1e-6);

            var centerWarn = new ModuleFacts { Id = "cw", Type = "tactile", X = 0, Y = 0, Z = 0, Rotation = 0, Width = 1, Depth = 1, Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "warning" }) };
            var centerGuide = new ModuleFacts { Id = "cg", Type = "tactile", X = 1, Y = 0, Z = 0, Rotation = 0, Width = 1, Depth = 1, Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "guide" }) };
            var edgeWarn = new ModuleFacts { Id = "ew", Type = "tactile", X = 0, Y = 0, Z = 0, Rotation = 0, Width = 1, Depth = 1, Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "warning", ["align"] = "edge" }) };
            var edgeGuide = new ModuleFacts { Id = "eg", Type = "tactile", X = 1, Y = 0, Z = 0, Rotation = 0, Width = 1, Depth = 1, Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "guide", ["align"] = "edge" }) };
            var edgeOpp = new ModuleFacts { Id = "eo", Type = "tactile", X = 1, Y = 0, Z = 0, Rotation = 2, Width = 1, Depth = 1, Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "guide", ["align"] = "edge" }) };
            var frontWarn = new ModuleFacts { Id = "fw", Type = "tactile", X = 0, Y = 0, Z = 0, Rotation = 0, Width = 1, Depth = 1, Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "warning", ["align"] = "front" }) };
            var frontGuide = new ModuleFacts { Id = "fg", Type = "tactile", X = 1, Y = 0, Z = 0, Rotation = 0, Width = 1, Depth = 1, Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "guide", ["align"] = "front" }) };

            Assert.AreEqual(1, StationTactileArms.Arms(centerWarn, new[] { centerWarn, centerGuide }).Count);
            Assert.AreEqual(0, StationTactileArms.Arms(centerWarn, new[] { centerWarn, edgeGuide }).Count);
            Assert.AreEqual(0, StationTactileArms.Arms(centerWarn, new[] { centerWarn, frontGuide }).Count);
            Assert.AreEqual(0, StationTactileArms.Arms(edgeWarn, new[] { edgeWarn, centerGuide }).Count);
            Assert.AreEqual(0, StationTactileArms.Arms(edgeWarn, new[] { edgeWarn, edgeOpp }).Count);
            Assert.AreEqual(0, StationTactileArms.Arms(edgeWarn, new[] { edgeWarn, frontGuide }).Count);
            Assert.AreEqual(1, StationTactileArms.Arms(edgeWarn, new[] { edgeWarn, edgeGuide }).Count);
            Assert.AreEqual(1, StationTactileArms.Arms(frontWarn, new[] { frontWarn, frontGuide }).Count);
            Assert.AreEqual(1, StationTactileArms.Arms(frontWarn, new[] { frontWarn, edgeOpp }).Count);
            Assert.AreEqual(0, StationTactileArms.Arms(frontWarn, new[] { frontWarn, edgeGuide }).Count);

            var saveJson = new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "TactileRot",
                ["nameEn"] = "TactileRot",
                ["city"] = "guangzhou",
                ["seed"] = 1,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = new JArray { new JObject { ["x"] = 2, ["y"] = 3, ["z"] = 0, ["s"] = 1 } },
                    ["modules"] = new JArray(),
                    ["lines"] = new JArray(),
                },
            }.ToString();
            var index = StationDocumentReader.Read(saveJson, StationSource.None).Index;
            var hit = new StationPlacementHit(2, 3, 0, 2, 3, 1, true, new StationPoint(2.5, 3.5, 1), 1, new StationPoint(0, 0, 1));
            var expectedEdgeOffsets = new[] {
                new Vector3(0f, 0f, 0.275f),
                new Vector3(-0.275f, 0f, 0f),
                new Vector3(0f, 0f, -0.275f),
                new Vector3(0.275f, 0f, 0f),
            };
            for (int rot = 0; rot < 4; rot++) {
                var plan = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                    ToolType = "tactile-guide",
                    Rotation = rot,
                    ModuleAlign = "edge",
                    Hit = hit,
                });
                Assert.IsTrue(plan.Ok, "rot=" + rot);
                Assert.AreEqual(rot, plan.Candidate.Rotation, "rot=" + rot);
                Assert.AreEqual("edge", plan.Candidate.Text("align"), "rot=" + rot);
                var facts = StationModulePlacement.ToRecord(plan.Candidate).Facts;
                var pos = ModulePlacement.Position(facts, new Vector3(0.5f, 0.5f, 1f));
                Assert.AreEqual(2.5f + expectedEdgeOffsets[rot].x, pos.x, 1e-4f, "rot=" + rot);
                Assert.AreEqual(3.5f + expectedEdgeOffsets[rot].z, pos.z, 1e-4f, "rot=" + rot);
            }
        }

        [Test]
        public void SignSpanAlignShiftsHalfBlockAlongLocalXAndCombinesWithEdgeAlign() {
            Assert.IsTrue(StationModuleAlign.SupportsSpan("sign", "ceiling"));
            Assert.IsTrue(StationModuleAlign.SupportsSpan("sign", "wall"));
            Assert.IsFalse(StationModuleAlign.SupportsSpan("sign", "bracket"));
            Assert.IsFalse(StationModuleAlign.SupportsSpan("bench", ""));

            Assert.AreEqual(0.0, StationModuleAlign.DeltaX("sign", "ceiling", false, false, ""), 1e-6);
            Assert.AreEqual(0.0, StationModuleAlign.DeltaX("sign", "ceiling", false, false, "cell"), 1e-6);
            Assert.AreEqual(0.5, StationModuleAlign.DeltaX("sign", "ceiling", false, false, "seam"), 1e-6);
            Assert.AreEqual(0.0, StationModuleAlign.DeltaX("sign", "wall", true, false, "seam"), 1e-6);

            var expected = new[] {
                new Vector3(0.5f, 0f, 0.42f),
                new Vector3(-0.42f, 0f, 0.5f),
                new Vector3(-0.5f, 0f, -0.42f),
                new Vector3(0.42f, 0f, -0.5f),
            };
            for (int rot = 0; rot < 4; rot++) {
                var baseFacts = MakeFacts("sign", rot, ("mount", "ceiling"));
                var shiftedFacts = MakeFacts("sign", rot, ("mount", "ceiling"), ("align", "edge"), ("spanAlign", "seam"));
                var basePos = ModulePlacement.Position(baseFacts, new Vector3(0.5f, 0.5f, 1f));
                var shiftedPos = ModulePlacement.Position(shiftedFacts, new Vector3(0.5f, 0.5f, 1f));
                var delta = shiftedPos - basePos;
                Assert.AreEqual(expected[rot].x, delta.x, 1e-4f, "rot=" + rot);
                Assert.AreEqual(expected[rot].z, delta.z, 1e-4f, "rot=" + rot);
            }

            var signDraft = new StationEditDraft { Id = "s1", Type = "sign", X = 0, Y = 0, Z = 0, Rotation = 0 };
            signDraft.Set("mount", "ceiling");
            signDraft.Set("align", "edge");
            signDraft.Set("spanAlign", "seam");
            var signJson = StationModuleEdits.ToSaveRecord(signDraft);
            Assert.AreEqual("edge", (string)signJson["cfg"]["align"]);
            Assert.AreEqual("seam", (string)signJson["cfg"]["spanAlign"]);
        }
    }
}

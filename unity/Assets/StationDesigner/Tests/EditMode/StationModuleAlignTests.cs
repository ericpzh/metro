using System.Collections.Generic;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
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
                var edgePos = ModulePlacement.Position(atEdge, offset);
                var centerPos = ModulePlacement.Position(atCenter, offset);
                Assert.AreEqual(2.5f, centerPos.x, 1e-4f, "rot=" + rot);
                Assert.AreEqual(3.5f, centerPos.z, 1e-4f, "rot=" + rot);
                Assert.Greater(Vector3.Distance(edgePos, centerPos), 0.19f, "rot=" + rot);
            }

            var benchCenter = MakeFacts("bench", 0, ("variant", "steel-1"));
            var benchEdge = MakeFacts("bench", 0, ("variant", "steel-1"), ("align", "edge"));
            var bcPos = ModulePlacement.Position(benchCenter, new Vector3(0.5f, 0.575f, 1f));
            var bePos = ModulePlacement.Position(benchEdge, new Vector3(0.5f, 0.575f, 1f));
            Assert.AreEqual(0.18f, bePos.z - bcPos.z, 1e-4f);
        }

        [Test]
        public void SaveRecordSerializesAlignAsString() {
            var draft = new StationEditDraft { Id = "d1", Type = "door", X = 0, Y = 0, Z = 0, Rotation = 0 };
            draft.Set("variant", "steel-1");
            draft.Set("align", "center");
            var json = StationModuleEdits.ToSaveRecord(draft);
            Assert.AreEqual("center", (string)json["cfg"]["align"]);
        }
    }
}

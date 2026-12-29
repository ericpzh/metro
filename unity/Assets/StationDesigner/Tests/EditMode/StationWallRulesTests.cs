using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>隐藏墙壁 wall definition (port of <c>sim/wallDef.ts</c>): the full-height column rule.</summary>
    public sealed class StationWallRulesTests {
        [Test]
        public void ColumnIsWallOnlyWhenEveryCellAboveTheSlabIsSolid() {
            var solid = new HashSet<StationCellKey>();
            for (int dz = 1; dz < StationCoordinates.StoreyHeight; dz++) solid.Add(new StationCellKey(3, 4, 10 + dz));
            Assert.IsTrue(StationWallRules.IsFullStoreyColumn(solid, 3, 4, 10));
            solid.Remove(new StationCellKey(3, 4, 12));
            Assert.IsFalse(StationWallRules.IsFullStoreyColumn(solid, 3, 4, 10));
            Assert.IsFalse(StationWallRules.IsFullStoreyColumn(solid, 5, 4, 10));
        }

        [Test]
        public void DictionaryOverloadMatchesTheSetOverload() {
            var map = new Dictionary<StationCellKey, int>();
            for (int dz = 1; dz < 5; dz++) map[new StationCellKey(0, 0, dz)] = dz;
            Assert.IsTrue(StationWallRules.IsFullStoreyColumn(map, 0, 0, 0));
            map.Remove(new StationCellKey(0, 0, 4));
            Assert.IsFalse(StationWallRules.IsFullStoreyColumn(map, 0, 0, 0));
        }

        [Test]
        public void TunnelCasingAndLiningAreWallParts() {
            Assert.IsTrue(StationWallRules.IsTunnelWallPart("tunnel-casing"));
            Assert.IsTrue(StationWallRules.IsTunnelWallPart("tunnel-casing-top"));
            Assert.IsTrue(StationWallRules.IsTunnelWallPart("tunnel-concrete-lining"));
            Assert.IsTrue(StationWallRules.IsTunnelWallPart("tunnel-concrete-lining-top"));
            Assert.IsFalse(StationWallRules.IsTunnelWallPart("tunnel-service-walkway"));
        }
    }
}

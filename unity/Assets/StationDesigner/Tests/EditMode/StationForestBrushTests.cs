using System.Collections.Generic;
using Metro.Build;
using NUnit.Framework;

namespace Metro.EditModeTests {
    public class StationForestBrushTests {
        [Test]
        public void PaletteAndSpacingExclusionMatchWebContract() {
            Assert.IsTrue(StationForestBrush.IsForestPalette("tree-forest"));
            Assert.IsFalse(StationForestBrush.IsForestPalette("tree"));
            Assert.IsFalse(StationModuleRuns.SupportsLineSpacing("tree-forest"));
            Assert.IsFalse(StationModuleRuns.SupportsDragPlacement("tree-forest"));
            Assert.AreEqual(StationForestDensity.Sparse, StationForestBrush.ParseDensity("sparse"));
            Assert.AreEqual(StationForestDensity.Medium, StationForestBrush.ParseDensity("medium"));
            Assert.AreEqual(StationForestDensity.Dense, StationForestBrush.ParseDensity("dense"));
            Assert.AreEqual(StationForestDensity.Medium, StationForestBrush.ParseDensity("invalid"));
        }

        [Test]
        public void SingleCellAlwaysPlacesOneTreeAndRectFollowsDensityOrder() {
            var anchor = new StationCellKey(5, 7, 0);
            var single = StationForestBrush.Plan(anchor, anchor, StationForestDensity.Sparse, 42);
            Assert.AreEqual(1, single.Count);
            Assert.AreEqual(5, single[0].X);
            Assert.AreEqual(7, single[0].Y);
            Assert.AreEqual(0, single[0].Z);

            var a = new StationCellKey(0, 0, 0);
            var b = new StationCellKey(19, 19, 0);
            var sparse = StationForestBrush.Plan(a, b, StationForestDensity.Sparse, 12345);
            var medium = StationForestBrush.Plan(a, b, StationForestDensity.Medium, 12345);
            var dense = StationForestBrush.Plan(a, b, StationForestDensity.Dense, 12345);
            var mediumRepeat = StationForestBrush.Plan(a, b, StationForestDensity.Medium, 12345);

            Assert.Greater(sparse.Count, 0);
            Assert.Less(sparse.Count, medium.Count);
            Assert.Less(medium.Count, dense.Count);
            Assert.AreEqual(medium.Count, mediumRepeat.Count);
            for (int i = 0; i < medium.Count; i++) {
                Assert.AreEqual(medium[i].X, mediumRepeat[i].X);
                Assert.AreEqual(medium[i].Y, mediumRepeat[i].Y);
                Assert.AreEqual(medium[i].Variant, mediumRepeat[i].Variant);
                Assert.AreEqual(medium[i].Rotation, mediumRepeat[i].Rotation);
            }

            var species = new HashSet<string>();
            for (int i = 0; i < dense.Count; i++) species.Add(dense[i].Variant);
            Assert.GreaterOrEqual(species.Count, 5);
        }
    }
}

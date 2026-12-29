using System.Linq;
using Metro.View;
using NUnit.Framework;

/// <summary>
/// The consist cadence the platform screen doors repeat. Zoo Line 5 is a six-car L
/// set at 0.98 scale, so its 18 door centres must land on the recorded values.
/// </summary>
public class TrainConsistTests {
    static readonly float[] ZooLineFive = {
        -47.432f, -41.552f, -35.672f, -30.184f, -24.696f, -19.208f, -13.72f, -8.232f, -2.744f,
        2.744f, 8.232f, 13.72f, 19.208f, 24.696f, 30.184f, 35.672f, 41.552f, 47.432f,
    };

    [Test] public void LineFiveHasEighteenDoorsOnTheRecordedCadence() {
        var centres = TrainConsist.DoorCentres("L", 6, .98f).OrderBy(value => value).ToArray();
        Assert.AreEqual(18, centres.Length, "six L cars carry three doors per side");
        for (int i = 0; i < ZooLineFive.Length; i++)
            Assert.AreEqual(ZooLineFive[i], centres[i], 1e-3f, $"door {i}");
        // End cars carry a 6.0 m (5.88 m scaled) pitch while middle cars keep 5.6 m (5.488 m scaled).
        for (int i = 1; i < centres.Length; i++) {
            float expected = (i <= 2 || i >= 16) ? 5.88f : 5.488f;
            Assert.AreEqual(expected, centres[i] - centres[i - 1], 1e-3f, $"pitch {i}");
        }
    }

    [Test] public void RunOffsetsMeasureFromTheRailsFirstCell() {
        var offsets = TrainConsist.DoorRunOffsets("L", 6, .98f, 101).OrderBy(value => value).ToArray();
        Assert.AreEqual(3.068f, offsets[0], 1e-3f);
        Assert.AreEqual(97.932f, offsets[offsets.Length - 1], 1e-3f);
        // Re-bed on a 101-cell run at x 17: the openings span world x 20.068 … 114.932.
        Assert.AreEqual(20.068f, 17f + offsets[0], 1e-3f);
        Assert.AreEqual(114.932f, 17f + offsets[offsets.Length - 1], 1e-3f);
    }

    [Test] public void FullScreenOpeningsWidenByThePlatformFactor() {
        foreach (var offset in TrainConsist.DoorCentres("L", 6, .98f))
            Assert.AreEqual(2.058f, TrainConsist.DoorWidthAt("L", 6, .98f, offset) * 1.5f, 1e-3f);
    }

    [Test] public void TheDStockEndDoorStaysNarrow() {
        var centres = TrainConsist.DoorCentres("D", 8, 1f).OrderBy(value => value).ToArray();
        var widths = centres.Select(offset => TrainConsist.DoorWidthAt("D", 8, 1f, offset)).ToArray();
        Assert.AreEqual(4.10f, centres[0] + 80.4f, .001f);
        Assert.AreEqual(9.30f, centres[1] + 80.4f, .001f);
        Assert.Contains(.8f, widths, "the D cab's single end door is 0.8 m");
        Assert.Contains(1.4f, widths, "the other D doors are 1.4 m");
    }

    [Test] public void OtherStockClassesKeepTheirOwnDoorCount() {
        Assert.AreEqual(10, TrainConsist.DoorCentres("A", 2, 1f).Length, "two A cars, five doors each");
        Assert.AreEqual(8, TrainConsist.DoorCentres("B", 2, 1f).Length);
        Assert.AreEqual(22f * 2f + 2f * TrainConsist.CabEndExtension, TrainConsist.Length("A", 2, 1f), 1e-3f);
        Assert.AreEqual((16.8f * 6f + 2f * TrainConsist.CabEndExtension) * .98f, TrainConsist.Length("L", 6, .98f), .02f);
        Assert.AreEqual(20.1f * 8f * .98f, TrainConsist.Length("D", 8, .98f), .02f, "D keeps its built-in streamlined cab");
        // Rounding the distance from the centre keeps the front/back symmetry on a tie.
        var asymmetric = TrainConsist.DoorCentres("C", 3, 1f);
        foreach (var offset in asymmetric)
            Assert.IsTrue(asymmetric.Any(other => System.Math.Abs(other + offset) < 1e-3f), "door centres must be symmetric");
    }
}

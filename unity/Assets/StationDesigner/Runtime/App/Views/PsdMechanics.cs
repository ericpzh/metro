using Metro.View;
using UnityEngine;

namespace Metro.App {
    // PsdMechanics.ts coordinates: along the run, depth toward the train, height above the sill.
    // Emit only externally visible track-side and sill hardware; internal drive machinery
    // sealed behind opaque transom/pocket covers is omitted. Exposed sheet-metal, cast,
    // and extruded edges are chamfered on High & Balanced tiers while flush mounting faces stay flat.
    internal readonly struct PsdMechanics {
        const int steel = OpeningColour.Steel, black = OpeningColour.Black, darkSteel = OpeningColour.DarkSteel;
        const int red = OpeningColour.Red, glass = OpeningColour.PsdGlass;
        static readonly float[] Signs = { -1, 1 };
        readonly OpeningBuilder builder;
        readonly float toward, origin, wall, floor;
        readonly bool moving, high;

        PsdMechanics(OpeningBuilder builder, float toward, float origin, float wall, float floor, bool moving) {
            this.builder = builder;
            this.toward = toward;
            this.origin = origin;
            this.wall = wall;
            this.floor = floor;
            this.moving = moving;
            high = ModelDetailTiers.IsHigh();
        }

        Vector3 Centre(float x, float d, float z) => new Vector3(origin + x, floor + z, wall + toward * d);

        void Box(string name, int colour, float x, float d, float z, float w, float depth, float height) {
            if (!moving) builder.RepeatedPart("psd-" + name);
            builder.Box(colour, Centre(x, d, z), new Vector3(w, height, depth));
        }

        void ChamferedBox(string name, int colour, float x, float d, float z, float w, float depth, float height, int capMode = 0) {
            if (!moving) builder.RepeatedPart("psd-" + name);
            var c = Centre(x, d, z);
            var sz = new Vector3(w, height, depth);
            if (ModelDetailTiers.IsLow()) builder.Box(colour, c, sz);
            else if (capMode > 0) builder.ChamferedBox(colour, c, sz, name == "sill-guide" || name == "pocket-lid");
            else if (capMode < 0) builder.ChamferedBottomBox(colour, c, sz);
            else {
                // Only the release housing on this same leaf can cover its moving frame.
                bool backed = name == "transom-door" || name == "inspection-cover" ||
                    name == "release-rim" || name == "release-end";
                builder.BeveledBox(colour, c, sz, backed ? toward : 0);
            }
        }

        void Disc(string name, int colour, float x, float d, float z, float r, float depth) {
            if (!moving) builder.RepeatedPart("psd-" + name);
            builder.Disc(colour, Centre(x, d, z), new Vector3(2 * r, 2 * r, depth));
        }

        public static void Fixed(OpeningBuilder builder, PsdRunLayout layout, bool half, float toward) {
            var fittings = new PsdMechanics(builder, toward, 0, layout.WallOffset, 1, false);
            fittings.BuildRun(layout, half);
        }

        void BuildRun(PsdRunLayout layout, bool half) {
            bool low = ModelDetailTiers.IsLow();
            var start = layout.RunStart;
            var end = start + layout.Length;
            var openings = layout.Openings;
            var h = layout.DoorHeight;
            if (!half) {
                var mid = (start + end) / 2;
                var span = end - start - .04f;
                // Continuous backing behind the panel seams, with a slot for the hangers.
                Box("transom-housing", black, mid, .124f, h + .30f, end - start, .008f, .60f);
                if (low) {
                    Box("transom-soffit", black, mid, .05f, h + .009f, span, .14f, .018f);
                    return;
                }
                Box("transom-soffit", black, mid, .025f, h + .009f, span, .09f, .018f);
                Box("transom-seal", black, mid, .116f, h + .009f, span, .008f, .018f);
                // Extruded sill guide track lips: flat on the sill with chamfered top shoulders.
                foreach (float s in Signs) ChamferedBox("sill-guide", black, mid, .121f + s * .006f, .002f, span, .004f, .004f, 1);
            }

            for (int i = 0; i < openings.Count; i++) {
                var x = openings[i].Centre;
                var t = openings[i].Travel;
                // Limit the fixed equipment to its own bay, including partial platform edges.
                var left = i > 0 ? (x - openings[i - 1].Centre) / 2 : x - start;
                var right = i + 1 < openings.Count ? (openings[i + 1].Centre - x) / 2 : end - x;
                if (!half) {
                    var panel = left + right;
                    ChamferedBox("transom-door", black, x + (right - left) / 2, .131f, h + .30f, panel - .012f, .006f, .58f, 0);
                    if (high) foreach (float k in Signs) {
                        Box("cover-catch", darkSteel, x + k * t, .136f, h + .065f, .095f, .004f, .024f);
                    }
                    // Escape panel beside the right jamb, recessed into the fixed glazing
                    // so the train-side push bar clears the sliding door even when parked.
                    var width = right - t - (i + 1 < openings.Count ? .12f : .20f);
                    if (width >= .75f && width <= 1.85f) {
                        var mid = x + t + .04f + width / 2;
                        ChamferedBox("panic-bar", black, mid, .051f, .935f, width - .14f, .026f, .056f, 0);
                        foreach (float k in Signs) {
                            ChamferedBox("panic-bracket", black, mid + k * (width / 2 - .092f), .022f, .935f, .072f, .032f, .119f, 0);
                            ChamferedBox("escape-hinge", black, mid + width / 2 - .042f, .035f, h / 2 + k * .84f, .084f, .054f, .134f, 0);
                        }
                    }
                }
                foreach (float s in Signs) {
                    var jamb = x + s * t;
                    if (half) {
                        var width = Mathf.Min(t + .18f, (s < 0 ? left : right) - t - .14f);
                        if (width > .16f) {
                            var mid = jamb + s * (.05f + width / 2);
                            // Split the cabinet at the sliding lane: solid black pocket mask
                            // behind the fixed glass and removable train-side service covers.
                            // Lower housings seat flat on sill/bottom rail; upper masks seat flat under top rail.
                            foreach (float k in Signs) {
                                var bottom = k < 0 ? 0 : 1.16f;
                                var height = k < 0 ? .30f : .29f;
                                var centre = bottom + height / 2;
                                ChamferedBox("pocket-lid", black, mid, .122f, centre, width, .014f, height, k < 0 ? 1 : 0);
                                var maskBottom = k < 0 ? .06f : 1.16f;
                                var maskHeight = k < 0 ? .24f : .17f;
                                ChamferedBox("pocket-mask", black, mid, .028f, maskBottom + maskHeight / 2, width, .042f, maskHeight, k < 0 ? 1 : -1);
                                if (high) {
                                    ChamferedBox("inspection-cover", black, mid, .1305f, centre, width - .028f, .003f, height - .028f, 0);
                                    Box("cover-catch", darkSteel, mid, .133f, centre, .074f, .002f, .018f);
                                }
                            }
                        }
                    }
                }
            }
        }

        public static void Leaf(OpeningBuilder builder, PsdRunLayout layout, PsdOpening opening, bool half, float toward, float sign) {
            // Emit in the existing leaf's local frame to share its travel and material batches.
            var fittings = new PsdMechanics(builder, toward, -sign * opening.LeafWidth / 2,
                layout.WallOffset - layout.LeafY, 1 - layout.LeafMid, true);
            fittings.BuildLeaf(half, sign, opening.Travel, layout.DoorHeight);
        }

        void BuildLeaf(bool half, float s, float t, float h) {
            var jamb = s * t;
            var nose = s * .046f;
            var lane = half ? .05f : .07f;
            // Keep track-side nose trim and emergency release strictly behind the recessed
            // moving glass (lane + 0.016..0.028), clear of each other along X, and within
            // 60 mm for Type A plug clearance. Inset the transparent glass lid inside the
            // black rim/end frame so transparent & opaque faces never Z-fight.
            ChamferedBox("nose-trim", black, nose, lane + .035f, h / 2, .032f, .012f, h - .12f, 0);
            var releaseZ = half ? .55f : .92f;
            var releaseX = s * .18f;
            Box("release-housing", black, releaseX, lane + .0305f, releaseZ, .218f, .004f, .104f);
            Box("release-lid", glass, releaseX, lane + .053f, releaseZ, .200f, .004f, .086f);
            foreach (float k in Signs) {
                ChamferedBox("release-rim", black, releaseX, lane + .04425f, releaseZ + k * .048f, .218f, .0235f, .008f, 0);
                ChamferedBox("release-end", black, releaseX + k * .105f, lane + .04425f, releaseZ, .008f, .0235f, .088f, 0);
            }
            ChamferedBox("release-lever", red, releaseX, lane + .040f, releaseZ, .186f, .012f, .042f, 0);
            if (high) Disc("release-pivot", steel, releaseX - s * .065f, lane + .0475f, releaseZ, .014f, .005f);

            if (!half) {
                ChamferedBox("guide-shoe", black, jamb + s * .071f, .116f, .03f, .128f, .014f, .048f, 1);
            }
        }
    }
}

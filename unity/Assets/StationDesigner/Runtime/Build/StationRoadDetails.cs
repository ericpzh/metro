using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    public enum RoadCurbKind { Granite, Ramp, NoParkingYellow, NoParkingBlack }
    public enum RoadPatchKind { Concrete, Asphalt }
    public enum RoadManholeKind { Round, Rect }

    public readonly struct RoadStrip {
        public readonly double Across;
        public readonly double Lo;
        public readonly double Hi;
        public readonly double Width;

        public RoadStrip(double across, double lo, double hi, double width) {
            Across = across; Lo = lo; Hi = hi; Width = width;
        }
    }

    public readonly struct RoadCurbStrip {
        public readonly double Across;
        public readonly double Lo;
        public readonly double Hi;
        public readonly double Width;
        public readonly RoadCurbKind Kind;

        public RoadCurbStrip(double across, double lo, double hi, double width, RoadCurbKind kind) {
            Across = across; Lo = lo; Hi = hi; Width = width; Kind = kind;
        }
    }

    public readonly struct RoadArrowPlan {
        public readonly int Lane;
        public readonly int Sign;
        public readonly bool Axis;
        public readonly List<RoadTurn> Turns;
        public readonly double X;
        public readonly double Y;
        public readonly double Scale;
        public readonly bool Primary;
        public readonly double? AngleRad;

        public RoadArrowPlan(int lane, int sign, bool axis, List<RoadTurn> turns, double x, double y, double scale, bool primary, double? angleRad = null) {
            Lane = lane; Sign = sign; Axis = axis; Turns = turns; X = x; Y = y; Scale = scale; Primary = primary; AngleRad = angleRad;
        }
    }

    public readonly struct RoadDiamondPlan {
        public readonly int Lane;
        public readonly int Sign;
        public readonly bool Axis;
        public readonly double X;
        public readonly double Y;
        public readonly double Scale;
        public readonly double? AngleRad;

        public RoadDiamondPlan(int lane, int sign, bool axis, double x, double y, double scale, double? angleRad = null) {
            Lane = lane; Sign = sign; Axis = axis; X = x; Y = y; Scale = scale; AngleRad = angleRad;
        }
    }

    public readonly struct RoadCrosswalkStripePlan {
        public readonly double Across;
        public readonly double AlongLocal;
        public readonly double Width;
        public readonly double Depth;

        public RoadCrosswalkStripePlan(double across, double alongLocal, double width, double depth) {
            Across = across; AlongLocal = alongLocal; Width = width; Depth = depth;
        }
    }

    public readonly struct RoadStopLinePlan {
        public readonly bool Axis;
        public readonly int Sign;
        public readonly double Across;
        public readonly double Width;
        public readonly double Along;
        public readonly double DrawAcrossLocal;
        public readonly double DrawAlongLocal;
        public readonly double DrawWidth;
        public readonly double DrawDepth;

        public RoadStopLinePlan(bool axis, int sign, double across, double width, double along,
            double drawAcrossLocal, double drawAlongLocal, double drawWidth, double drawDepth) {
            Axis = axis; Sign = sign; Across = across; Width = width; Along = along;
            DrawAcrossLocal = drawAcrossLocal; DrawAlongLocal = drawAlongLocal;
            DrawWidth = drawWidth; DrawDepth = drawDepth;
        }
    }

    public readonly struct RoadSignalPlan {
        public readonly int JunctionIndex;
        public readonly bool Axis;
        public readonly string Key;
        /// <summary>World-coordinate stable key persisted in <c>cfg.removedFixtures</c>.</summary>
        public readonly string FixtureKey;
        public readonly string Variant;
        public readonly double X;
        public readonly double Y;
        public readonly double Rot;

        public RoadSignalPlan(int junctionIndex, bool axis, string key, double x, double y, double rot, string variant = "pole", string fixtureKey = null) {
            JunctionIndex = junctionIndex; Axis = axis; Key = key; FixtureKey = fixtureKey ?? key; Variant = variant ?? "pole"; X = x; Y = y; Rot = rot;
        }
    }

    public readonly struct RoadPedestrianSignalPlan {
        public readonly int JunctionIndex;
        public readonly bool Axis;
        public readonly string Key;
        /// <summary>World-coordinate stable key persisted in <c>cfg.removedFixtures</c>.</summary>
        public readonly string FixtureKey;
        public readonly double X;
        public readonly double Y;
        public readonly double Rot;

        public RoadPedestrianSignalPlan(int junctionIndex, bool axis, string key, double x, double y, double rot, string fixtureKey = null) {
            JunctionIndex = junctionIndex; Axis = axis; Key = key; FixtureKey = fixtureKey ?? key; X = x; Y = y; Rot = rot;
        }
    }

    public readonly struct RoadStreetLampPlan {
        public readonly string Key;
        public readonly double X;
        public readonly double Y;
        public readonly double Rot;

        public RoadStreetLampPlan(string key, double x, double y, double rot) {
            Key = key; X = x; Y = y; Rot = rot;
        }
    }

    public readonly struct RoadPatchPlan {
        public readonly double Across;
        public readonly double Along;
        public readonly double AcrossSize;
        public readonly double AlongSize;
        public readonly RoadPatchKind Kind;
        public readonly double Tone;

        public RoadPatchPlan(double across, double along, double acrossSize, double alongSize, RoadPatchKind kind, double tone) {
            Across = across; Along = along; AcrossSize = acrossSize; AlongSize = alongSize; Kind = kind; Tone = tone;
        }
    }

    public readonly struct RoadSegmentRibbon {
        public readonly double X0;
        public readonly double Y0;
        public readonly double X1;
        public readonly double Y1;
        public readonly double Width;

        public RoadSegmentRibbon(double x0, double y0, double x1, double y1, double width) {
            X0 = x0; Y0 = y0; X1 = x1; Y1 = y1; Width = width;
        }
    }

    public readonly struct RoadManholePlan {
        public readonly double Across;
        public readonly double Along;
        public readonly double X;
        public readonly double Y;
        public readonly RoadManholeKind Kind;
        public readonly bool HasConcreteCollar;
        public readonly double CollarAcross;
        public readonly double CollarAlong;
        public readonly double CoverAcross;
        public readonly double CoverAlong;
        public readonly double Rot;

        public RoadManholePlan(double across, double along, double x, double y, RoadManholeKind kind,
            bool hasConcreteCollar, double collarAcross, double collarAlong, double coverAcross, double coverAlong, double rot) {
            Across = across; Along = along; X = x; Y = y; Kind = kind; HasConcreteCollar = hasConcreteCollar;
            CollarAcross = collarAcross; CollarAlong = collarAlong; CoverAcross = coverAcross; CoverAlong = coverAlong; Rot = rot;
        }
    }

    public readonly struct RoadDrainGratePlan {
        public readonly double Across;
        public readonly double Along;
        public readonly double AcrossSize;
        public readonly double AlongSize;

        public RoadDrainGratePlan(double across, double along, double acrossSize, double alongSize) {
            Across = across; Along = along; AcrossSize = acrossSize; AlongSize = alongSize;
        }
    }

    public readonly struct RoadWearStrip {
        public readonly double Across;
        public readonly double Lo;
        public readonly double Hi;
        public readonly double Width;

        public RoadWearStrip(double across, double lo, double hi, double width) {
            Across = across; Lo = lo; Hi = hi; Width = width;
        }
    }

    public readonly struct RoadParkingBayPlan {
        public readonly double X, Y, AngleDeg;
        public readonly int SideIdx;
        public RoadParkingBayPlan(double x, double y, double angleDeg, int sideIdx) {
            X = x; Y = y; AngleDeg = angleDeg; SideIdx = sideIdx;
        }
    }

    public readonly struct RoadCurbPolyline {
        public readonly RoadPosition[] Outer;
        public readonly RoadPosition[] Inner;
        public RoadCurbPolyline(RoadPosition[] outer, RoadPosition[] inner) {
            Outer = outer; Inner = inner;
        }
    }

    public readonly struct RoadBendJointPlan {
        public readonly double Cx, Cy;
        public readonly double StartAngle, SweepAngle;
        public readonly double RadiusA, RadiusB;
        public readonly double EdgeInsetA, EdgeInsetB;
        public readonly bool DoubleYellow;
        public readonly bool HasCurve;
        public readonly double AnchorX, AnchorY;
        public readonly bool HasBaseTri;
        public readonly RoadPosition BaseA, BaseB, BaseC;
        public readonly RoadPosition[] OuterPoints;
        public readonly RoadPosition[] InnerPoints;
        public readonly RoadPosition[] EdgePoints;
        public readonly RoadCurbPolyline[] CurbSegments;
        public readonly RoadPosition[][] EdgeSegments;

        public RoadBendJointPlan(double cx, double cy, double startAngle, double sweepAngle,
            double radiusA, double radiusB, double edgeInsetA, double edgeInsetB, bool doubleYellow,
            bool hasCurve = false, double anchorX = 0, double anchorY = 0,
            bool hasBaseTri = false, RoadPosition baseA = default, RoadPosition baseB = default, RoadPosition baseC = default,
            RoadPosition[] outerPoints = null, RoadPosition[] innerPoints = null, RoadPosition[] edgePoints = null,
            RoadCurbPolyline[] curbSegments = null, RoadPosition[][] edgeSegments = null) {
            Cx = cx; Cy = cy; StartAngle = startAngle; SweepAngle = sweepAngle;
            RadiusA = radiusA; RadiusB = radiusB; EdgeInsetA = edgeInsetA; EdgeInsetB = edgeInsetB;
            DoubleYellow = doubleYellow;
            HasCurve = hasCurve; AnchorX = anchorX; AnchorY = anchorY;
            HasBaseTri = hasBaseTri; BaseA = baseA; BaseB = baseB; BaseC = baseC;
            OuterPoints = outerPoints; InnerPoints = innerPoints; EdgePoints = edgePoints;
            CurbSegments = curbSegments; EdgeSegments = edgeSegments;
        }
    }

    public readonly struct RoadTaperJointPlan {
        public readonly double AnchorX, AnchorY;
        public readonly RoadPosition[] OuterPoints;
        public readonly RoadPosition[] InnerPoints;
        public readonly RoadPosition[] EdgePoints;
        public readonly RoadCurbPolyline[] CurbSegments;
        public readonly RoadPosition[][] EdgeSegments;

        public RoadTaperJointPlan(double anchorX, double anchorY,
            RoadPosition[] outerPoints, RoadPosition[] innerPoints, RoadPosition[] edgePoints,
            RoadCurbPolyline[] curbSegments = null, RoadPosition[][] edgeSegments = null) {
            AnchorX = anchorX; AnchorY = anchorY;
            OuterPoints = outerPoints; InnerPoints = innerPoints; EdgePoints = edgePoints;
            CurbSegments = curbSegments; EdgeSegments = edgeSegments;
        }
    }

    public sealed class RoadDetailPlan {
        public double DeckLo;
        public double DeckHi;
        public readonly List<RoadBendJointPlan> BendJoints = new List<RoadBendJointPlan>();
        public readonly List<RoadTaperJointPlan> TaperJoints = new List<RoadTaperJointPlan>();
        public readonly List<RoadStrip> WhiteStrips = new List<RoadStrip>();
        public readonly List<RoadStrip> YellowStrips = new List<RoadStrip>();
        public readonly List<RoadStrip> BikeLanes = new List<RoadStrip>();
        public readonly List<RoadParkingBayPlan> RoadsideParkingBays = new List<RoadParkingBayPlan>();
        public readonly List<RoadSegmentRibbon> GuideArcs = new List<RoadSegmentRibbon>();
        public readonly List<RoadCurbStrip> Curbs = new List<RoadCurbStrip>();
        public readonly List<RoadCrosswalkStripePlan> CrosswalkStripes = new List<RoadCrosswalkStripePlan>();
        public readonly List<RoadStopLinePlan> StopLines = new List<RoadStopLinePlan>();
        public readonly List<RoadArrowPlan> Arrows = new List<RoadArrowPlan>();
        public readonly List<RoadDiamondPlan> Diamonds = new List<RoadDiamondPlan>();
        public readonly List<RoadSignalPlan> Signals = new List<RoadSignalPlan>();
        public readonly List<RoadPedestrianSignalPlan> PedestrianSignals = new List<RoadPedestrianSignalPlan>();
        public readonly List<RoadStreetLampPlan> StreetLamps = new List<RoadStreetLampPlan>();
        public readonly List<RoadWearStrip> WheelTracks = new List<RoadWearStrip>();
        public readonly List<RoadWearStrip> BrakingPads = new List<RoadWearStrip>();
        public readonly List<RoadPatchPlan> Patches = new List<RoadPatchPlan>();
        public readonly List<RoadSegmentRibbon> Cracks = new List<RoadSegmentRibbon>();
        public readonly List<RoadManholePlan> Manholes = new List<RoadManholePlan>();
        public readonly List<RoadDrainGratePlan> DrainGrates = new List<RoadDrainGratePlan>();
    }

    /// <summary>
    /// Engine-free 1:1 port of <c>game/src/sim/roadDetails.ts</c>: GB 5768.3 Chinese urban
    /// traffic markings (2 m/4 m white dashes, solid 导向车道线 approach channelization, double/single
    /// yellow centrelines, wide-junction 路口导向线 guide arcs, bold stop lines, zebra crossings,
    /// repeat directional arrows and ◇ crosswalk warning diamonds) plus CJJ 36 / GB/T 23858 street
    /// details (granite curbs, crosswalk ramps, yellow-black approach curbs, wheel-track &amp; braking
    /// wear, concrete/asphalt patches, tar-sealed cracks, utility covers and gutter drain grates).
    /// </summary>
    public static class StationRoadDetails {
        public const double CurbWidth = 0.14;
        public const double CurbHeight = 0.07;
        public const double EdgeInset = 0.26;
        public const double LineWidth = 0.15;
        public const double DoubleYellowWidth = 0.14;
        public const double DoubleYellowOffset = 0.14;
        public const double DashLen = 2.0;
        public const double DashGap = 4.0;
        public const double DashPitch = DashLen + DashGap;
        public const double ApproachSolidMin = 6.0;
        public const double ApproachSolidMax = 18.0;
        public const double SingleYellowDashMinSpan = 24.0;
        public const double CrosswalkBarWidth = 0.42;
        public const double CrosswalkBarDepth = 2.10;
        public const double StopLineWidth = 0.36;
        public const double StopLineOffset = StationRoadLayout.CrosswalkDepth / 2.0 + 0.62;
        public const double JunctionMargin = StationRoadLayout.CrosswalkDepth + 1.5;
        public const double StreetLampPitch = 18.0;
        public const double StreetLampSetback = 0.75;

        static List<(double Lo, double Hi)> MergeIntervals(List<(double Lo, double Hi)> raw) {
            var filtered = new List<(double Lo, double Hi)>();
            for (int i = 0; i < raw.Count; i++) {
                if (raw[i].Hi > raw[i].Lo + 1e-4) filtered.Add(raw[i]);
            }
            if (filtered.Count <= 1) return filtered;
            filtered.Sort((a, b) => a.Lo.CompareTo(b.Lo));
            var merged = new List<(double Lo, double Hi)> { filtered[0] };
            for (int i = 1; i < filtered.Count; i++) {
                var prev = merged[merged.Count - 1];
                if (filtered[i].Lo <= prev.Hi + 1e-4) {
                    merged[merged.Count - 1] = (prev.Lo, Math.Max(prev.Hi, filtered[i].Hi));
                } else {
                    merged.Add(filtered[i]);
                }
            }
            return merged;
        }

        static List<(double Lo, double Hi)> IntersectIntervals(List<(double Lo, double Hi)> aList, List<(double Lo, double Hi)> bList) {
            var result = new List<(double Lo, double Hi)>();
            for (int i = 0; i < aList.Count; i++) {
                for (int j = 0; j < bList.Count; j++) {
                    double lo = Math.Max(aList[i].Lo, bList[j].Lo);
                    double hi = Math.Min(aList[i].Hi, bList[j].Hi);
                    if (hi > lo + 1e-4) result.Add((lo, hi));
                }
            }
            return result;
        }

        static List<(double Lo, double Hi)> SubtractIntervals(List<(double Lo, double Hi)> source, List<(double Lo, double Hi)> cuts) {
            var spans = new List<(double Lo, double Hi)>(source);
            for (int c = 0; c < cuts.Count; c++) {
                double c0 = cuts[c].Lo, c1 = cuts[c].Hi;
                if (c1 <= c0 + 1e-4) continue;
                var next = new List<(double Lo, double Hi)>(spans.Count);
                for (int i = 0; i < spans.Count; i++) {
                    double a = spans[i].Lo, b = spans[i].Hi;
                    if (c1 <= a || c0 >= b) { next.Add((a, b)); continue; }
                    if (a < c0 - 1e-4) next.Add((a, c0));
                    if (c1 < b - 1e-4) next.Add((c1, b));
                }
                spans = next;
            }
            return spans;
        }

        static void EmitDashed(List<RoadStrip> sink, double across, double width, List<(double Lo, double Hi)> spans, double worldOrigin) {
            for (int i = 0; i < spans.Count; i++) {
                double a = spans[i].Lo, b = spans[i].Hi;
                double startWorld = Math.Floor((worldOrigin + a) / DashPitch) * DashPitch;
                for (double w = startWorld; w < worldOrigin + b; w += DashPitch) {
                    double lo = Math.Max(a, w - worldOrigin);
                    double hi = Math.Min(b, w + DashLen - worldOrigin);
                    if (hi - lo > 0.12) sink.Add(new RoadStrip(across, lo, hi, width));
                }
            }
        }

        static double HashFloat(string key) => (StationRoadLayout.Hash(key) & 0xffffffu) / 16777216.0;

        static bool ContainsInIntervals(List<(double Lo, double Hi)> spans, double lo, double hi) {
            for (int i = 0; i < spans.Count; i++) {
                if (lo >= spans[i].Lo && hi <= spans[i].Hi) return true;
            }
            return false;
        }

        static double RotFromFacing(double vx, double vy) {
            double theta = Math.Atan2(vx, -vy);
            double turns = ((theta / (Math.PI * 0.5)) % 4.0 + 4.0) % 4.0;
            double rounded = Math.Round(turns);
            return Math.Abs(turns - rounded) < 1e-4 ? ((int)rounded % 4 + 4) % 4 : turns;
        }

        struct BendArmInfo {
            public StationRoadRecord Road;
            public double Theta;
            public double Dx, Dy;
            public double Width;
            public double EdgeInset;
            public int Lanes;
            public bool TwoWay;
        }

        static (RoadPosition[] Outer, RoadPosition[] Inner, RoadPosition[] Edge) SampleCubicTransition(
            RoadPosition p0, RoadPosition p1, RoadPosition p2, RoadPosition p3,
            double t0x, double t0y, double t1x, double t1y,
            double edgeInset0, double edgeInset1, int segments = 12) {
            var outer = new RoadPosition[segments + 1];
            var inner = new RoadPosition[segments + 1];
            var edge = new RoadPosition[segments + 1];
            for (int s = 0; s <= segments; s++) {
                double t = (double)s / segments;
                double u = 1.0 - t;
                double px = u * u * u * p0.X + 3 * u * u * t * p1.X + 3 * u * t * t * p2.X + t * t * t * p3.X;
                double py = u * u * u * p0.Y + 3 * u * u * t * p1.Y + 3 * u * t * t * p2.Y + t * t * t * p3.Y;
                double tx, ty;
                if (s == 0) { tx = t0x; ty = t0y; }
                else if (s == segments) { tx = t1x; ty = t1y; }
                else {
                    tx = 3 * u * u * (p1.X - p0.X) + 6 * u * t * (p2.X - p1.X) + 3 * t * t * (p3.X - p2.X);
                    ty = 3 * u * u * (p1.Y - p0.Y) + 6 * u * t * (p2.Y - p1.Y) + 3 * t * t * (p3.Y - p2.Y);
                    double tl = Math.Sqrt(tx * tx + ty * ty);
                    if (tl > 1e-6) { tx /= tl; ty /= tl; } else { tx = t0x; ty = t0y; }
                }
                double inX = -ty, inY = tx;
                double sm = t * t * (3.0 - 2.0 * t);
                double eInset = edgeInset0 + (edgeInset1 - edgeInset0) * sm;
                outer[s] = new RoadPosition(px, py);
                inner[s] = new RoadPosition(px + inX * CurbWidth, py + inY * CurbWidth);
                edge[s] = new RoadPosition(px + inX * eInset, py + inY * eInset);
            }
            return (outer, inner, edge);
        }

        public static RoadDetailPlan Plan(
            StationRoadRecord r,
            IReadOnlyList<StationRoadRecord> neighbours,
            RoadNetwork network,
            IReadOnlyList<RoadJunctionSide> junctionSides = null,
            bool preview = false,
            IReadOnlyList<StationModuleRecord> allModules = null) {
            var plan = new RoadDetailPlan();
            var frame = StationRoadLayout.Frame(r);
            var layout = StationRoadLayout.Layout(r);
            bool aligned = layout.Aligned;
            bool acrossX = layout.AcrossX;
            double width = layout.Width;
            double length = layout.Length;
            int lanes = layout.Lanes;
            double laneWidth = layout.LaneWidth;
            string roadside = layout.Roadside;
            double shoulder = layout.Shoulder;
            double carriageStart = layout.CarriageStart;
            double carriageEnd = layout.CarriageEnd;
            var trim = StationRoadLayout.TrimBounds(r, neighbours);
            double deckLo = trim.Lo;
            double deckHi = trim.Hi;
            plan.DeckLo = deckLo;
            plan.DeckHi = deckHi;
            double worldOrigin = aligned ? (acrossX ? r.Y : r.X) : (frame.OriginX * frame.AlongX + frame.OriginY * frame.AlongY);
            double worldCross = aligned ? (acrossX ? r.X : r.Y) : (frame.OriginX * frame.AcrossVecX + frame.OriginY * frame.AcrossVecY);
            double? inkTrimLo = (!aligned || trim.Lo > 1e-6 || trim.Hi < length - 1e-6) ? (double?)deckLo : null;
            double? inkTrimHi = inkTrimLo.HasValue ? (double?)deckHi : null;
            string zStr = StationRoadLayout.Number(r.Z);

            List<(double Lo, double Hi)> Ink(double across, double margin = 0) =>
                StationRoadLayout.InkIntervals(r, neighbours, across, margin, inkTrimLo, inkTrimHi);

            // Precompute trimmed slabs of all roads on this elevation for exact curb/edge clipping.
            var sameLevelSlabs = new List<(StationRoadRecord Road, RoadFrame Frame, RoadTrimResult Trim)>();
            var seenSlabIds = new HashSet<string>(StringComparer.Ordinal) { r.Id };
            sameLevelSlabs.Add((r, frame, trim));
            bool hasAnyAngledSlab = !frame.Aligned;
            if (neighbours != null) {
                for (int ni = 0; ni < neighbours.Count; ni++) {
                    var m = neighbours[ni];
                    if (m == null || m.Type != "road" || m.Z != r.Z || !seenSlabIds.Add(m.Id)) continue;
                    var mf = StationRoadLayout.Frame(m);
                    if (!mf.Aligned) hasAnyAngledSlab = true;
                    sameLevelSlabs.Add((m, mf, StationRoadLayout.TrimBounds(m, neighbours)));
                }
            }

            static bool ClipSegToSlab(double ax, double ay, double bx, double by,
                RoadFrame sf, RoadTrimResult sTrim, double inset, out double t0, out double t1) {
                t0 = 0; t1 = 1;
                double uMin = inset, uMax = sf.Width - inset;
                double vMin = sTrim.Lo + inset, vMax = sTrim.Hi - inset;
                if (uMax <= uMin || vMax <= vMin) return false;
                StationRoadLayout.LocalCoords(sf, ax, ay, out double u0, out double v0);
                StationRoadLayout.LocalCoords(sf, bx, by, out double u1, out double v1);
                for (int axisIdx = 0; axisIdx < 2; axisIdx++) {
                    double s = axisIdx == 0 ? u0 : v0;
                    double e = axisIdx == 0 ? u1 : v1;
                    double lo = axisIdx == 0 ? uMin : vMin;
                    double hi = axisIdx == 0 ? uMax : vMax;
                    double d = e - s;
                    if (Math.Abs(d) < 1e-12) {
                        if (s < lo || s > hi) return false;
                    } else {
                        double a = (lo - s) / d, b = (hi - s) / d;
                        t0 = Math.Max(t0, Math.Min(a, b));
                        t1 = Math.Min(t1, Math.Max(a, b));
                    }
                }
                return t1 > t0 + 1e-5;
            }

            RoadCurbPolyline[] ClipPairedOutsideRoads(RoadPosition[] outer, RoadPosition[] inner, double inset = 0.05) {
                var segs = new List<(List<RoadPosition> Out, List<RoadPosition> In)>();
                int n = Math.Min(outer.Length, inner.Length);
                for (int i = 0; i + 1 < n; i++) {
                    var oa = outer[i]; var ob = outer[i + 1];
                    var ia = inner[i]; var ib = inner[i + 1];
                    var spans = new List<(double Lo, double Hi)> { (0.0, 1.0) };
                    for (int si = 0; si < sameLevelSlabs.Count; si++) {
                        var sl = sameLevelSlabs[si];
                        if (!ClipSegToSlab(oa.X, oa.Y, ob.X, ob.Y, sl.Frame, sl.Trim, inset, out double c0, out double c1)) continue;
                        spans = SubtractIntervals(spans, new List<(double, double)> { (c0, c1) });
                        if (spans.Count == 0) break;
                    }
                    for (int sp = 0; sp < spans.Count; sp++) {
                        double t0 = spans[sp].Lo, t1 = spans[sp].Hi;
                        if (t1 - t0 < 1e-4) continue;
                        var po0 = new RoadPosition(oa.X + (ob.X - oa.X) * t0, oa.Y + (ob.Y - oa.Y) * t0);
                        var po1 = new RoadPosition(oa.X + (ob.X - oa.X) * t1, oa.Y + (ob.Y - oa.Y) * t1);
                        var pi0 = new RoadPosition(ia.X + (ib.X - ia.X) * t0, ia.Y + (ib.Y - ia.Y) * t0);
                        var pi1 = new RoadPosition(ia.X + (ib.X - ia.X) * t1, ia.Y + (ib.Y - ia.Y) * t1);
                        if (segs.Count > 0) {
                            var last = segs[segs.Count - 1];
                            var prev = last.Out[last.Out.Count - 1];
                            double dx = prev.X - po0.X, dy = prev.Y - po0.Y;
                            if (dx * dx + dy * dy < 1e-6) {
                                last.Out.Add(po1);
                                last.In.Add(pi1);
                                continue;
                            }
                        }
                        segs.Add((new List<RoadPosition> { po0, po1 }, new List<RoadPosition> { pi0, pi1 }));
                    }
                }
                var result = new RoadCurbPolyline[segs.Count];
                for (int i = 0; i < segs.Count; i++) result[i] = new RoadCurbPolyline(segs[i].Out.ToArray(), segs[i].In.ToArray());
                return result;
            }

            RoadPosition[][] ClipLineOutsideRoads(RoadPosition[] pts, double inset = 0.03) {
                var segs = new List<List<RoadPosition>>();
                for (int i = 0; i + 1 < pts.Length; i++) {
                    var a = pts[i]; var b = pts[i + 1];
                    var spans = new List<(double Lo, double Hi)> { (0.0, 1.0) };
                    for (int si = 0; si < sameLevelSlabs.Count; si++) {
                        var sl = sameLevelSlabs[si];
                        if (!ClipSegToSlab(a.X, a.Y, b.X, b.Y, sl.Frame, sl.Trim, inset, out double c0, out double c1)) continue;
                        spans = SubtractIntervals(spans, new List<(double, double)> { (c0, c1) });
                        if (spans.Count == 0) break;
                    }
                    for (int sp = 0; sp < spans.Count; sp++) {
                        double t0 = spans[sp].Lo, t1 = spans[sp].Hi;
                        if (t1 - t0 < 1e-4) continue;
                        var p0 = new RoadPosition(a.X + (b.X - a.X) * t0, a.Y + (b.Y - a.Y) * t0);
                        var p1 = new RoadPosition(a.X + (b.X - a.X) * t1, a.Y + (b.Y - a.Y) * t1);
                        if (segs.Count > 0) {
                            var last = segs[segs.Count - 1];
                            var prev = last[last.Count - 1];
                            double dx = prev.X - p0.X, dy = prev.Y - p0.Y;
                            if (dx * dx + dy * dy < 1e-6) {
                                last.Add(p1);
                                continue;
                            }
                        }
                        segs.Add(new List<RoadPosition> { p0, p1 });
                    }
                }
                var result = new RoadPosition[segs.Count][];
                for (int i = 0; i < segs.Count; i++) result[i] = segs[i].ToArray();
                return result;
            }

            static (RoadPosition[] Outer, RoadPosition[] Inner, RoadPosition[] Edge) SampleSmoothstepArc(
                double cx, double cy, double startAngle, double sweepAngle,
                double rA, double rB, double edgeInsetA, double edgeInsetB) {
                int steps = Math.Max(12, Math.Min(28, (int)Math.Ceiling(Math.Abs(sweepAngle) / 0.1)));
                var outer = new RoadPosition[steps + 1];
                var inner = new RoadPosition[steps + 1];
                var edge = new RoadPosition[steps + 1];
                for (int s = 0; s <= steps; s++) {
                    double t = (double)s / steps;
                    double sm = t * t * (3.0 - 2.0 * t);
                    double a = startAngle + sweepAngle * t;
                    double ca = Math.Cos(a), sa = Math.Sin(a);
                    double rad = rA + (rB - rA) * sm;
                    double eInset = edgeInsetA + (edgeInsetB - edgeInsetA) * sm;
                    outer[s] = new RoadPosition(cx + ca * rad, cy + sa * rad);
                    double rIn = Math.Max(0.05, rad - CurbWidth);
                    inner[s] = new RoadPosition(cx + ca * rIn, cy + sa * rIn);
                    double rEd = Math.Max(0.05, rad - eInset);
                    edge[s] = new RoadPosition(cx + ca * rEd, cy + sa * rEd);
                }
                return (outer, inner, edge);
            }

            var nearbyJointFans = new List<(double AnchorX, double AnchorY, RoadPosition[] Outer, bool HasBaseTri, RoadPosition BaseA, RoadPosition BaseB, RoadPosition BaseC)>();

            // Emit smooth outer corner wedges (reflex delta > pi) and C1 inner/collinear width tapers
            // at any trimmed node — covers 2-arm bends, 3-arm curved T/Y junctions, N-arm oblique
            // intersections, and unequal-width higher-lane transitions (12 m <-> 18 m / 24 m).
            var taperCutLow = new List<(double Lo, double Hi)>();
            var taperCutHigh = new List<(double Lo, double Hi)>();
            if (hasAnyAngledSlab && neighbours != null) {
                static bool NearNode(RoadPosition a, RoadPosition b) {
                    double dx = a.X - b.X, dy = a.Y - b.Y;
                    return dx * dx + dy * dy < 0.05 * 0.05;
                }
                bool isPlaced = false;
                for (int ni = 0; ni < neighbours.Count; ni++) {
                    var nm = neighbours[ni];
                    if (nm != null && nm.Type == "road" && string.Equals(nm.Id, r.Id, StringComparison.Ordinal)) { isPlaced = true; break; }
                }
                void RecordArmCut(StationRoadRecord armRoad, RoadPosition pt, double dx, double dy, double nx, double ny, double dist) {
                    if (!string.Equals(armRoad.Id, r.Id, StringComparison.Ordinal) || dist <= 0.02) return;
                    StationRoadLayout.LocalCoords(frame, pt.X, pt.Y, out _, out double a0);
                    StationRoadLayout.LocalCoords(frame, pt.X + dx * dist, pt.Y + dy * dist, out _, out double a1);
                    double cLo = Math.Min(a0, a1), cHi = Math.Max(a0, a1);
                    double dot = nx * frame.AcrossVecX + ny * frame.AcrossVecY;
                    if (dot >= 0) taperCutHigh.Add((cLo, cHi));
                    else taperCutLow.Add((cLo, cHi));
                }
                double ArmAvailLen(StationRoadRecord armRoad, RoadPosition pt, double dx, double dy) {
                    var af = StationRoadLayout.Frame(armRoad);
                    var aTrim = StationRoadLayout.TrimBounds(armRoad, neighbours);
                    StationRoadLayout.LocalCoords(af, pt.X, pt.Y, out _, out double ptAlong);
                    int dirSign = dx * af.AlongX + dy * af.AlongY >= 0 ? 1 : -1;
                    double endAlong = dirSign > 0 ? aTrim.Hi : aTrim.Lo;
                    double avail = Math.Max(0, (endAlong - ptAlong) * dirSign) * 0.65;
                    if (network != null) {
                        var p0 = StationRoadLayout.Point(armRoad, af.Width * 0.5, 0);
                        var p1 = StationRoadLayout.Point(armRoad, af.Width * 0.5, af.Length);
                        for (int ji = 0; ji < network.Junctions.Count; ji++) {
                            var j = network.Junctions[ji];
                            if (j.Uncontrolled || j.Z != armRoad.Z) continue;
                            var jPoly = j.Poly ?? new[] {
                                new RoadPosition(j.X0, j.Y0), new RoadPosition(j.X1, j.Y0),
                                new RoadPosition(j.X1, j.Y1), new RoadPosition(j.X0, j.Y1),
                            };
                            if (!StationRoadLayout.ClipSegmentToPolygon(p0.X, p0.Y, p1.X, p1.Y, jPoly, out double t0, out double t1)) continue;
                            double jLo = t0 * af.Length, jHi = t1 * af.Length;
                            double distToJ = dirSign > 0 ? jLo - ptAlong : ptAlong - jHi;
                            if (distToJ > 0.5) avail = Math.Min(avail, Math.Max(0, distToJ - (JunctionMargin + 1.8)));
                        }
                    }
                    return Math.Max(0, avail);
                }
                var candidateEnds = new List<RoadPosition>(4);
                var seenEndKeys = new HashSet<long>();
                void AddCandidateEnd(RoadPosition pt) {
                    long kx = (long)Math.Round(pt.X * 20.0), ky = (long)Math.Round(pt.Y * 20.0);
                    long key = (kx << 32) ^ (ky & 0xffffffffL);
                    if (seenEndKeys.Add(key)) candidateEnds.Add(pt);
                }
                if (trim.TrimFrom) AddCandidateEnd(frame.From);
                if (trim.TrimTo) AddCandidateEnd(frame.To);
                double pad = Math.Max(frame.Width, 24.0) + 4.0;
                for (int si = 0; si < sameLevelSlabs.Count; si++) {
                    var sl = sameLevelSlabs[si];
                    if (string.Equals(sl.Road.Id, r.Id, StringComparison.Ordinal)) continue;
                    var sr = sl.Road;
                    if (sr.X > r.X + r.W + pad || sr.X + sr.W < r.X - pad || sr.Y > r.Y + r.D + pad || sr.Y + sr.D < r.Y - pad) continue;
                    if (sl.Trim.TrimFrom) AddCandidateEnd(sl.Frame.From);
                    if (sl.Trim.TrimTo) AddCandidateEnd(sl.Frame.To);
                }
                for (int ce = 0; ce < candidateEnds.Count; ce++) {
                    var pt = candidateEnds[ce];
                    bool isNodeOnR = (trim.TrimFrom && NearNode(pt, frame.From)) || (trim.TrimTo && NearNode(pt, frame.To));
                    var arms = new List<BendArmInfo>(4);
                    void PushArm(StationRoadRecord road, double dx, double dy) {
                        double len = Math.Sqrt(dx * dx + dy * dy);
                        if (len < 1e-6) return;
                        var l = StationRoadLayout.Layout(road);
                        double ux = dx / len, uy = dy / len;
                        arms.Add(new BendArmInfo {
                            Road = road,
                            Theta = Math.Atan2(uy, ux),
                            Dx = ux, Dy = uy,
                            Width = l.Width,
                            EdgeInset = l.Shoulder > 0 ? l.CarriageStart : EdgeInset,
                            Lanes = l.Lanes,
                            TwoWay = road.TwoWay,
                        });
                    }
                    void AddRoadArms(StationRoadRecord road) {
                        var rf = StationRoadLayout.Frame(road);
                        bool atFrom = NearNode(pt, rf.From);
                        bool atTo = NearNode(pt, rf.To);
                        if (atFrom && atTo) return;
                        if (atFrom) { PushArm(road, rf.To.X - rf.From.X, rf.To.Y - rf.From.Y); return; }
                        if (atTo) { PushArm(road, rf.From.X - rf.To.X, rf.From.Y - rf.To.Y); return; }
                        StationRoadLayout.LocalCoords(rf, pt.X, pt.Y, out double u, out double v);
                        double rMin = Math.Min(rf.FromAlong, rf.ToAlong);
                        double rMax = Math.Max(rf.FromAlong, rf.ToAlong);
                        if (Math.Abs(u - rf.Width * 0.5) < 0.15 && v > rMin + 0.05 && v < rMax - 0.05) {
                            PushArm(road, rf.AlongX, rf.AlongY);
                            PushArm(road, -rf.AlongX, -rf.AlongY);
                        }
                    }
                    AddRoadArms(r);
                    for (int ni = 0; ni < neighbours.Count; ni++) {
                        var m = neighbours[ni];
                        if (m == null || m.Type != "road" || m.Id == r.Id || m.Z != r.Z) continue;
                        AddRoadArms(m);
                    }
                    if (arms.Count < 2) continue;
                    arms.Sort((a, b) => a.Theta.CompareTo(b.Theta));
                    for (int i = 0; i < arms.Count; i++) {
                        var armA = arms[i];
                        var armB = arms[(i + 1) % arms.Count];
                        double delta = armB.Theta - armA.Theta;
                        if (delta <= 0) delta += Math.PI * 2.0;
                        if (StationRoadLayout.Frame(armA.Road).Aligned && StationRoadLayout.Frame(armB.Road).Aligned) continue;
                        double rA = armA.Width * 0.5, rB = armB.Width * 0.5;
                        double nAx = -armA.Dy, nAy = armA.Dx;
                        double nBx = armB.Dy, nBy = -armB.Dx;
                        double a0x = pt.X + nAx * rA, a0y = pt.Y + nAy * rA;
                        double b0x = pt.X + nBx * rB, b0y = pt.Y + nBy * rB;
                        bool owns = isPlaced
                            ? string.Equals(armA.Road.Id, r.Id, StringComparison.Ordinal)
                            : (string.Equals(armA.Road.Id, r.Id, StringComparison.Ordinal) ||
                               string.Equals(armB.Road.Id, r.Id, StringComparison.Ordinal));

                        if (delta > Math.PI + 0.03) {
                            double sweep = delta - Math.PI;
                            double widthDiff = Math.Abs(rA - rB);
                            double midArc = (rA + rB) * 0.5 * sweep;
                            double sBackA = 0, sBackB = 0;
                            if (widthDiff > 0.05) {
                                double wantBack = Math.Max(0, widthDiff * 1.6 - midArc * 0.5);
                                if (wantBack > 0.25) {
                                    if (rA < rB) {
                                        sBackA = Math.Min(ArmAvailLen(armA.Road, pt, armA.Dx, armA.Dy), wantBack);
                                        if (sBackA > 0.25) RecordArmCut(armA.Road, pt, armA.Dx, armA.Dy, nAx, nAy, sBackA);
                                        else sBackA = 0;
                                    } else {
                                        sBackB = Math.Min(ArmAvailLen(armB.Road, pt, armB.Dx, armB.Dy), wantBack);
                                        if (sBackB > 0.25) RecordArmCut(armB.Road, pt, armB.Dx, armB.Dy, nBx, nBy, sBackB);
                                        else sBackB = 0;
                                    }
                                }
                            }
                            bool pulledBack = sBackA > 0 || sBackB > 0;
                            (RoadPosition[] Outer, RoadPosition[] Inner, RoadPosition[] Edge) sampledArc;
                            if (pulledBack) {
                                var p0 = new RoadPosition(a0x + armA.Dx * sBackA, a0y + armA.Dy * sBackA);
                                var p3 = new RoadPosition(b0x + armB.Dx * sBackB, b0y + armB.Dy * sBackB);
                                double chord = Math.Sqrt((p3.X - p0.X) * (p3.X - p0.X) + (p3.Y - p0.Y) * (p3.Y - p0.Y));
                                double lA = sBackA > 0 ? Math.Min(sBackA * 0.9, chord * 0.36) : Math.Min(rA * (4.0 / 3.0) * Math.Tan(sweep * 0.25), chord * 0.36);
                                double lB = sBackB > 0 ? Math.Min(sBackB * 0.9, chord * 0.36) : Math.Min(rB * (4.0 / 3.0) * Math.Tan(sweep * 0.25), chord * 0.36);
                                var p1 = new RoadPosition(p0.X - armA.Dx * lA, p0.Y - armA.Dy * lA);
                                var p2 = new RoadPosition(p3.X - armB.Dx * lB, p3.Y - armB.Dy * lB);
                                sampledArc = SampleCubicTransition(p0, p1, p2, p3, -armA.Dx, -armA.Dy, armB.Dx, armB.Dy, armA.EdgeInset, armB.EdgeInset, 14);
                            } else {
                                sampledArc = SampleSmoothstepArc(pt.X, pt.Y, armA.Theta + Math.PI * 0.5, sweep, rA, rB, armA.EdgeInset, armB.EdgeInset);
                            }
                            double fanAnchorX = pulledBack ? (sBackA > 0 ? a0x : b0x) : pt.X;
                            double fanAnchorY = pulledBack ? (sBackA > 0 ? a0y : b0y) : pt.Y;
                            nearbyJointFans.Add((fanAnchorX, fanAnchorY, sampledArc.Outer, pulledBack,
                                pt, new RoadPosition(a0x, a0y), new RoadPosition(b0x, b0y)));
                            if (!isNodeOnR || !owns) continue;
                            bool ptInControlled = false;
                            if (network != null) {
                                for (int ji = 0; ji < network.Junctions.Count; ji++) {
                                    var j = network.Junctions[ji];
                                    if (j.Uncontrolled || j.Z != r.Z) continue;
                                    var jPoly = j.Poly ?? new[] {
                                        new RoadPosition(j.X0, j.Y0), new RoadPosition(j.X1, j.Y0),
                                        new RoadPosition(j.X1, j.Y1), new RoadPosition(j.X0, j.Y1),
                                    };
                                    bool inside = true;
                                    for (int pi = 0; pi < jPoly.Length; pi++) {
                                        var pa = jPoly[pi]; var pb = jPoly[(pi + 1) % jPoly.Length];
                                        if ((pb.X - pa.X) * (pt.Y - pa.Y) - (pb.Y - pa.Y) * (pt.X - pa.X) < -0.1) { inside = false; break; }
                                    }
                                    if (inside) { ptInControlled = true; break; }
                                }
                            }
                            bool dblYellow = !ptInControlled && arms.Count == 2 && armA.TwoWay && armA.Lanes >= 4 && armB.TwoWay && armB.Lanes >= 4;
                            var curbSegs = ClipPairedOutsideRoads(sampledArc.Outer, sampledArc.Inner, 0.05);
                            var edgeSegs = ClipLineOutsideRoads(sampledArc.Edge, 0.03);
                            plan.BendJoints.Add(new RoadBendJointPlan(
                                pt.X, pt.Y, armA.Theta + Math.PI * 0.5, sweep, rA, rB, armA.EdgeInset, armB.EdgeInset, dblYellow,
                                hasCurve: pulledBack,
                                anchorX: fanAnchorX, anchorY: fanAnchorY,
                                hasBaseTri: pulledBack,
                                baseA: pt, baseB: new RoadPosition(a0x, a0y), baseC: new RoadPosition(b0x, b0y),
                                outerPoints: pulledBack ? sampledArc.Outer : null,
                                innerPoints: pulledBack ? sampledArc.Inner : null,
                                edgePoints: pulledBack ? sampledArc.Edge : null,
                                curbSegments: curbSegs, edgeSegments: edgeSegs));
                            continue;
                        }

                        if (Math.Abs(rA - rB) <= 0.05) continue;
                        void EmitTaper(double ax, double ay, (RoadPosition[] Outer, RoadPosition[] Inner, RoadPosition[] Edge) sampled) {
                            nearbyJointFans.Add((ax, ay, sampled.Outer, false, default, default, default));
                            if (!isNodeOnR || !owns) return;
                            plan.TaperJoints.Add(new RoadTaperJointPlan(
                                ax, ay, sampled.Outer, sampled.Inner, sampled.Edge,
                                ClipPairedOutsideRoads(sampled.Outer, sampled.Inner, 0.05),
                                ClipLineOutsideRoads(sampled.Edge, 0.03)));
                        }
                        double sinD = Math.Sin(delta), cosD = Math.Cos(delta);
                        if (Math.Abs(Math.PI - delta) <= 0.05) {
                            if (rA > rB) {
                                double avail = ArmAvailLen(armB.Road, pt, armB.Dx, armB.Dy);
                                double tTap = Math.Min(avail, Math.Max(2.0, (rA - rB) * 2.2));
                                if (tTap < 0.8) continue;
                                RecordArmCut(armB.Road, pt, armB.Dx, armB.Dy, nBx, nBy, tTap);
                                var p0 = new RoadPosition(a0x, a0y);
                                var p3 = new RoadPosition(b0x + armB.Dx * tTap, b0y + armB.Dy * tTap);
                                double l = tTap * 0.45;
                                var p1 = new RoadPosition(p0.X - armA.Dx * l, p0.Y - armA.Dy * l);
                                var p2 = new RoadPosition(p3.X - armB.Dx * l, p3.Y - armB.Dy * l);
                                EmitTaper(b0x, b0y, SampleCubicTransition(p0, p1, p2, p3, -armA.Dx, -armA.Dy, armB.Dx, armB.Dy, armA.EdgeInset, armB.EdgeInset, 12));
                            } else {
                                double avail = ArmAvailLen(armA.Road, pt, armA.Dx, armA.Dy);
                                double sTap = Math.Min(avail, Math.Max(2.0, (rB - rA) * 2.2));
                                if (sTap < 0.8) continue;
                                RecordArmCut(armA.Road, pt, armA.Dx, armA.Dy, nAx, nAy, sTap);
                                var p0 = new RoadPosition(a0x + armA.Dx * sTap, a0y + armA.Dy * sTap);
                                var p3 = new RoadPosition(b0x, b0y);
                                double l = sTap * 0.45;
                                var p1 = new RoadPosition(p0.X - armA.Dx * l, p0.Y - armA.Dy * l);
                                var p2 = new RoadPosition(p3.X - armB.Dx * l, p3.Y - armB.Dy * l);
                                EmitTaper(a0x, a0y, SampleCubicTransition(p0, p1, p2, p3, -armA.Dx, -armA.Dy, armB.Dx, armB.Dy, armA.EdgeInset, armB.EdgeInset, 12));
                            }
                            continue;
                        }
                        if (sinD <= 0.05) continue;
                        double sStar = (rB + rA * cosD) / sinD;
                        double tStar = (rA + rB * cosD) / sinD;
                        if (sStar >= -0.02 && tStar >= -0.02) continue;
                        if (sStar < -0.02) {
                            double avail = ArmAvailLen(armB.Road, pt, armB.Dx, armB.Dy);
                            double tCut = cosD < -1e-4 ? Math.Min(avail * 0.8, -rB * sinD / cosD) : 0;
                            double targetT = Math.Min(tStar, Math.Max(tCut + 2.5, (rA - rB) * 2.8));
                            double tTap = Math.Min(avail, Math.Max(tCut + 1.2, targetT));
                            if (tTap <= tCut + 0.15) continue;
                            RecordArmCut(armB.Road, pt, armB.Dx, armB.Dy, nBx, nBy, tTap);
                            double qx = b0x + armB.Dx * tCut, qy = b0y + armB.Dy * tCut;
                            var p0 = new RoadPosition(a0x, a0y);
                            var p3 = new RoadPosition(b0x + armB.Dx * tTap, b0y + armB.Dy * tTap);
                            double vx = p3.X - p0.X, vy = p3.Y - p0.Y;
                            double chord = Math.Sqrt(vx * vx + vy * vy);
                            double d0 = vx * (-armA.Dx) + vy * (-armA.Dy);
                            double d1 = vx * armB.Dx + vy * armB.Dy;
                            RoadPosition p1, p2;
                            if (d0 > 0.2 && d1 > 0.2) {
                                double l0 = Math.Min(chord * 0.40, d0 * 0.65);
                                double l1 = Math.Min(chord * 0.40, d1 * 0.65);
                                p1 = new RoadPosition(p0.X - armA.Dx * l0, p0.Y - armA.Dy * l0);
                                p2 = new RoadPosition(p3.X - armB.Dx * l1, p3.Y - armB.Dy * l1);
                            } else {
                                p1 = new RoadPosition(p0.X + vx / 3.0, p0.Y + vy / 3.0);
                                p2 = new RoadPosition(p0.X + (vx * 2.0) / 3.0, p0.Y + (vy * 2.0) / 3.0);
                            }
                            EmitTaper(qx, qy, SampleCubicTransition(p0, p1, p2, p3, -armA.Dx, -armA.Dy, armB.Dx, armB.Dy, armA.EdgeInset, armB.EdgeInset, 12));
                        } else if (tStar < -0.02) {
                            double avail = ArmAvailLen(armA.Road, pt, armA.Dx, armA.Dy);
                            double sCut = cosD < -1e-4 ? Math.Min(avail * 0.8, -rA * sinD / cosD) : 0;
                            double targetS = Math.Min(sStar, Math.Max(sCut + 2.5, (rB - rA) * 2.8));
                            double sTap = Math.Min(avail, Math.Max(sCut + 1.2, targetS));
                            if (sTap <= sCut + 0.15) continue;
                            RecordArmCut(armA.Road, pt, armA.Dx, armA.Dy, nAx, nAy, sTap);
                            double qx = a0x + armA.Dx * sCut, qy = a0y + armA.Dy * sCut;
                            var p0 = new RoadPosition(a0x + armA.Dx * sTap, a0y + armA.Dy * sTap);
                            var p3 = new RoadPosition(b0x, b0y);
                            double vx = p3.X - p0.X, vy = p3.Y - p0.Y;
                            double chord = Math.Sqrt(vx * vx + vy * vy);
                            double d0 = vx * (-armA.Dx) + vy * (-armA.Dy);
                            double d1 = vx * armB.Dx + vy * armB.Dy;
                            RoadPosition p1, p2;
                            if (d0 > 0.2 && d1 > 0.2) {
                                double l0 = Math.Min(chord * 0.40, d0 * 0.65);
                                double l1 = Math.Min(chord * 0.40, d1 * 0.65);
                                p1 = new RoadPosition(p0.X - armA.Dx * l0, p0.Y - armA.Dy * l0);
                                p2 = new RoadPosition(p3.X - armB.Dx * l1, p3.Y - armB.Dy * l1);
                            } else {
                                p1 = new RoadPosition(p0.X + vx / 3.0, p0.Y + vy / 3.0);
                                p2 = new RoadPosition(p0.X + (vx * 2.0) / 3.0, p0.Y + (vy * 2.0) / 3.0);
                            }
                            EmitTaper(qx, qy, SampleCubicTransition(p0, p1, p2, p3, -armA.Dx, -armA.Dy, armB.Dx, armB.Dy, armA.EdgeInset, armB.EdgeInset, 12));
                        }
                    }
                }
            }
            var mergedTaperCutLow = MergeIntervals(taperCutLow);
            var mergedTaperCutHigh = MergeIntervals(taperCutHigh);

            List<(double Lo, double Hi)> JointDeckCuts(double across, double shrink = 0.05) {
                var cuts = new List<(double Lo, double Hi)>();
                if (nearbyJointFans.Count == 0) return cuts;
                var p0 = StationRoadLayout.Point(r, across, 0);
                var p1 = StationRoadLayout.Point(r, across, length);
                var triBuf = new RoadPosition[3];
                void ClipTri(double ax, double ay, double bx, double by, double cx, double cy) {
                    double cr = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
                    if (Math.Abs(cr) < 1e-6) return;
                    double mx = (ax + bx + cx) / 3.0, my = (ay + by + cy) / 3.0;
                    RoadPosition ShrinkPt(double vx, double vy) {
                        double dx = mx - vx, dy = my - vy;
                        double d = Math.Sqrt(dx * dx + dy * dy);
                        if (d < 1e-6) return new RoadPosition(vx, vy);
                        double f = Math.Min(0.25, shrink / d);
                        return new RoadPosition(vx + dx * f, vy + dy * f);
                    }
                    triBuf[0] = ShrinkPt(ax, ay);
                    if (cr > 0) { triBuf[1] = ShrinkPt(bx, by); triBuf[2] = ShrinkPt(cx, cy); }
                    else { triBuf[1] = ShrinkPt(cx, cy); triBuf[2] = ShrinkPt(bx, by); }
                    if (StationRoadLayout.ClipSegmentToPolygon(p0.X, p0.Y, p1.X, p1.Y, triBuf, out double t0, out double t1)) {
                        cuts.Add((t0 * length, t1 * length));
                    }
                }
                for (int fi = 0; fi < nearbyJointFans.Count; fi++) {
                    var fan = nearbyJointFans[fi];
                    if (fan.HasBaseTri) ClipTri(fan.BaseA.X, fan.BaseA.Y, fan.BaseB.X, fan.BaseB.Y, fan.BaseC.X, fan.BaseC.Y);
                    for (int i = 0; i + 1 < fan.Outer.Length; i++) {
                        ClipTri(fan.AnchorX, fan.AnchorY, fan.Outer[i].X, fan.Outer[i].Y, fan.Outer[i + 1].X, fan.Outer[i + 1].Y);
                    }
                }
                return MergeIntervals(cuts);
            }

            List<(double Lo, double Hi)> ControlledJunctionCuts(double margin) {
                var cuts = new List<(double Lo, double Hi)>();
                if (network == null) return cuts;
                var p0 = StationRoadLayout.Point(r, width * 0.5, 0);
                var p1 = StationRoadLayout.Point(r, width * 0.5, length);
                for (int i = 0; i < network.Junctions.Count; i++) {
                    var j = network.Junctions[i];
                    if (j.Uncontrolled || j.Z != r.Z) continue;
                    if (aligned && j.Poly == null) {
                        double c0 = acrossX ? j.X0 : j.Y0;
                        double c1 = acrossX ? j.X1 : j.Y1;
                        if (c1 <= worldCross + 0.01 || c0 >= worldCross + width - 0.01) continue;
                        double a0 = (acrossX ? j.Y0 : j.X0) - worldOrigin - margin;
                        double a1 = (acrossX ? j.Y1 : j.X1) - worldOrigin + margin;
                        if (a1 > 0 && a0 < length) cuts.Add((Math.Max(0, a0), Math.Min(length, a1)));
                    } else {
                        var poly = j.Poly ?? new[] {
                            new RoadPosition(j.X0, j.Y0), new RoadPosition(j.X1, j.Y0),
                            new RoadPosition(j.X1, j.Y1), new RoadPosition(j.X0, j.Y1),
                        };
                        if (!StationRoadLayout.ClipSegmentToPolygon(p0.X, p0.Y, p1.X, p1.Y, poly, out double t0, out double t1)) continue;
                        double a0 = t0 * length - margin;
                        double a1 = t1 * length + margin;
                        if (a1 > 0 && a0 < length) cuts.Add((Math.Max(0, a0), Math.Min(length, a1)));
                    }
                }
                return MergeIntervals(cuts);
            }

            var interiorJunctionCuts = ControlledJunctionCuts(JunctionMargin);
            var interiorJunctionTightCuts = ControlledJunctionCuts(0.25);
            var interiorDetailCuts = ControlledJunctionCuts(JunctionMargin + 1.2);

            var solidApproachLow = new List<(double Lo, double Hi)>();
            var solidApproachHigh = new List<(double Lo, double Hi)>();
            var solidApproachAll = new List<(double Lo, double Hi)>();
            var noParkingLowCurb = new List<(double Lo, double Hi)>();
            var noParkingHighCurb = new List<(double Lo, double Hi)>();
            var crosswalkMouths = new List<(double Lo, double Hi)>();
            var arrowKeepouts = new List<(int Lane, double Lo, double Hi)>();

            var allSides = !preview && network != null ? (junctionSides ?? StationRoadLayout.JunctionSides(network)) : null;
            var sideByJunctionOut = new Dictionary<string, RoadJunctionSide>(StringComparer.Ordinal);

            if (!preview && network != null && allSides != null) {
                for (int sIdx = 0; sIdx < allSides.Count; sIdx++) {
                    var side = allSides[sIdx];
                    var junction = network.Junctions[side.Junction];
                    if (junction.Uncontrolled || junction.Z != r.Z || side.Road != r.Id) continue;
                    sideByJunctionOut[side.Junction + ":" + side.Out] = side;
                    bool useLocal = !aligned || junction.Poly != null;
                    double localAlong = useLocal && side.HasBoundaryLocal
                        ? side.BoundaryLocal + side.Out * (StationRoadLayout.CrosswalkDepth / 2.0 + 0.8)
                        : side.Boundary + side.Out * (StationRoadLayout.CrosswalkDepth / 2.0 + 0.8) - worldOrigin;
                    double along = aligned ? localAlong + worldOrigin : localAlong;
                    crosswalkMouths.Add((localAlong - 1.25, localAlong + 1.25));
                    double roadAcross = aligned ? (acrossX ? r.X : r.Y) : 0;
                    double roadWidth = width;
                    for (double across = 0.4; across < roadWidth - 0.3; across += 1.0) {
                        plan.CrosswalkStripes.Add(new RoadCrosswalkStripePlan(across, localAlong, CrosswalkBarWidth, CrosswalkBarDepth));
                    }
                    for (int end = 0; end < 2; end++) {
                        double pedX, pedY, pedRot;
                        if (aligned) {
                            double pedSide = end == 0 ? roadAcross - 0.5 : roadAcross + roadWidth + 0.5;
                            pedRot = acrossX ? (end == 0 ? 1 : 3) : (end == 0 ? 2 : 0);
                            pedX = acrossX ? pedSide : along;
                            pedY = acrossX ? along : pedSide;
                        } else {
                            double acrossPos = end == 0 ? -0.5 : roadWidth + 0.5;
                            var pedPt = StationRoadLayout.Point(r, acrossPos, localAlong);
                            pedX = pedPt.X;
                            pedY = pedPt.Y;
                            pedRot = end == 0
                                ? RotFromFacing(frame.AcrossVecX, frame.AcrossVecY)
                                : RotFromFacing(-frame.AcrossVecX, -frame.AcrossVecY);
                        }
                        string pedFixtureKey = "ped:" + (side.Axis ? 1 : 0) + ":" + side.Out + ":" + end + ":" +
                            Round100(pedX) + ":" + Round100(pedY);
                        plan.PedestrianSignals.Add(new RoadPedestrianSignalPlan(
                            side.Junction,
                            !side.Axis,
                            "ped-" + side.Junction + ":" + (side.Axis ? 1 : 0) + ":" + side.Out + ":" + end,
                            pedX,
                            pedY,
                            pedRot,
                            pedFixtureKey));
                    }
                }

                var approaches = new HashSet<string>(StringComparer.Ordinal);
                for (int eIdx = 0; eIdx < network.Edges.Count; eIdx++) {
                    var edge = network.Edges[eIdx];
                    if (edge.Road.Id != r.Id || edge.Junction >= 0) continue;
                    RoadEdge connector = null;
                    for (int nIdx = 0; nIdx < edge.Next.Count; nIdx++) {
                        var candidate = network.Edges[edge.Next[nIdx]];
                        if (candidate.Junction >= 0) { connector = candidate; break; }
                    }
                    if (connector == null) continue;
                    var junction = network.Junctions[connector.Junction];
                    if (junction.Uncontrolled) continue;

                    double dirX = edge.HasDir ? edge.DirX : (acrossX ? 0 : edge.Sign);
                    double dirY = edge.HasDir ? edge.DirY : (acrossX ? edge.Sign : 0);
                    double? headingRad = aligned ? (double?)null : Math.Atan2(-dirX, dirY);
                    sideByJunctionOut.TryGetValue(connector.Junction + ":" + (-edge.Sign), out var matchedSide);
                    bool useLocal = !aligned || junction.Poly != null;
                    double rawEndLocal;
                    if (aligned) rawEndLocal = (acrossX ? edge.End.Y : edge.End.X) - worldOrigin;
                    else StationRoadLayout.LocalCoords(frame, edge.End.X, edge.End.Y, out _, out rawEndLocal);
                    double junctionAlong = useLocal && matchedSide != null && matchedSide.HasBoundaryLocal
                        ? matchedSide.BoundaryLocal
                        : rawEndLocal;
                    double startLocal;
                    if (aligned) startLocal = (acrossX ? edge.Start.Y : edge.Start.X) - worldOrigin;
                    else StationRoadLayout.LocalCoords(frame, edge.Start.X, edge.Start.Y, out _, out startLocal);
                    double approachLen = useLocal
                        ? Math.Max(0, (junctionAlong - startLocal) * edge.Sign)
                        : edge.Length;
                    double stopEdgeAlong = junctionAlong - edge.Sign * JunctionMargin;
                    double usableLen = approachLen - JunctionMargin;

                    if (usableLen > 3.0) {
                        double solidLen = Math.Min(
                            ApproachSolidMax,
                            Math.Min(Math.Max(ApproachSolidMin, usableLen * 0.45), Math.Max(0, usableLen - 0.8)));
                        if (solidLen > 1.0) {
                            double a = stopEdgeAlong;
                            double b = stopEdgeAlong - edge.Sign * solidLen;
                            var iv = (Math.Min(a, b), Math.Max(a, b));
                            solidApproachAll.Add(iv);
                            if (r.TwoWay) {
                                if (edge.Lane < lanes / 2) solidApproachLow.Add(iv);
                                else solidApproachHigh.Add(iv);
                            } else {
                                solidApproachLow.Add(iv);
                                solidApproachHigh.Add(iv);
                            }
                        }
                        double brakeLen = Math.Min(4.5, Math.Max(1.8, usableLen - 0.8));
                        double b0 = stopEdgeAlong - edge.Sign * 0.35;
                        double b1 = b0 - edge.Sign * brakeLen;
                        plan.BrakingPads.Add(new RoadWearStrip(
                            carriageStart + (edge.Lane + 0.5) * laneWidth,
                            Math.Min(b0, b1),
                            Math.Max(b0, b1),
                            Math.Min(1.75, laneWidth * 0.58)));
                    }

                    var turns = StationRoadLayout.EdgeMovements(network, edge);
                    double laneAcross = carriageStart + (edge.Lane + 0.5) * laneWidth;
                    if (approachLen > StationRoadLayout.CrosswalkDepth + 3.0) {
                        double setback = Math.Min(7.2, approachLen - 1.5);
                        double distance = Math.Min(setback, (approachLen + StationRoadLayout.CrosswalkDepth + 1.5) / 2.0);
                        double arrowLocal = junctionAlong - edge.Sign * distance;
                        var aPt = useLocal
                            ? StationRoadLayout.Point(r, laneAcross, arrowLocal)
                            : new RoadPosition(edge.End.X - dirX * distance, edge.End.Y - dirY * distance);
                        double scale = Math.Min(1.0, Math.Min(laneWidth / 3.0, (approachLen - StationRoadLayout.CrosswalkDepth - 1.5) / 3.2));
                        plan.Arrows.Add(new RoadArrowPlan(edge.Lane, edge.Sign, acrossX, turns, aPt.X, aPt.Y, scale, true, headingRad));
                        arrowKeepouts.Add((edge.Lane, arrowLocal - 2.4, arrowLocal + 2.4));

                        double lastArrowDist = distance;
                        if (approachLen > 26.0 && distance + 10.5 <= approachLen - 6.0) {
                            double repeatDist = distance + 10.5;
                            double rLocal = junctionAlong - edge.Sign * repeatDist;
                            var rPt = useLocal
                                ? StationRoadLayout.Point(r, laneAcross, rLocal)
                                : new RoadPosition(edge.End.X - dirX * repeatDist, edge.End.Y - dirY * repeatDist);
                            double rScale = Math.Min(1.0, laneWidth / 3.0);
                            plan.Arrows.Add(new RoadArrowPlan(edge.Lane, edge.Sign, acrossX, turns, rPt.X, rPt.Y, rScale, false, headingRad));
                            arrowKeepouts.Add((edge.Lane, rLocal - 2.4, rLocal + 2.4));
                            lastArrowDist = repeatDist;
                        }

                        if (approachLen > 20.0) {
                            double diamondDist = Math.Min(approachLen - 4.8, Math.Max(15.5, lastArrowDist + 6.8));
                            if (diamondDist >= lastArrowDist + 5.2 && diamondDist <= approachLen - 4.2) {
                                double dLocal = junctionAlong - edge.Sign * diamondDist;
                                var dPt = useLocal
                                    ? StationRoadLayout.Point(r, laneAcross, dLocal)
                                    : new RoadPosition(edge.End.X - dirX * diamondDist, edge.End.Y - dirY * diamondDist);
                                double dScale = Math.Min(1.0, laneWidth / 3.0);
                                plan.Diamonds.Add(new RoadDiamondPlan(edge.Lane, edge.Sign, acrossX, dPt.X, dPt.Y, dScale, headingRad));
                                arrowKeepouts.Add((edge.Lane, dLocal - 2.2, dLocal + 2.2));
                            }
                        }
                    }

                    string key = connector.Junction + ":" + (acrossX ? 1 : 0) + ":" + edge.Sign;
                    if (!approaches.Add(key)) continue;

                    double stopLocal = junctionAlong - edge.Sign * (StationRoadLayout.CrosswalkDepth / 2.0 + 0.8 + StopLineOffset);
                    double roadAcross = aligned ? (acrossX ? r.X : r.Y) : 0;
                    double roadWidth = width;
                    double stop = aligned ? stopLocal + worldOrigin : stopLocal;
                    double stopWidth = r.TwoWay ? roadWidth / 2.0 : roadWidth;
                    bool isHighHalf = r.TwoWay && edge.Lane >= lanes / 2;
                    double stopAcross = roadAcross + (isHighHalf ? roadWidth / 2.0 : 0) + stopWidth / 2.0;
                    double curbTrim = (shoulder > 0 ? carriageStart : EdgeInset) - LineWidth / 2.0;
                    double centreTrim = r.TwoWay
                        ? (lanes >= 4 ? DoubleYellowOffset + DoubleYellowWidth / 2.0 : LineWidth / 2.0)
                        : curbTrim;
                    double barLo = isHighHalf ? roadWidth / 2.0 + centreTrim : curbTrim;
                    double barHi = r.TwoWay && !isHighHalf ? roadWidth / 2.0 - centreTrim : roadWidth - curbTrim;
                    plan.StopLines.Add(new RoadStopLinePlan(
                        acrossX, edge.Sign, stopAcross, stopWidth, stop,
                        (barLo + barHi) / 2.0, stopLocal, Math.Max(0.5, barHi - barLo), StopLineWidth));

                    bool rightSideIsHigh = edge.Sign * frame.RightSign > 0;
                    if (usableLen > 3.0) {
                        double curbLen = Math.Min(9.0, Math.Max(3.0, usableLen * 0.35));
                        double c0 = junctionAlong - edge.Sign * 3.05;
                        double c1 = c0 - edge.Sign * curbLen;
                        var iv = (Math.Min(c0, c1), Math.Max(c0, c1));
                        if (rightSideIsHigh) noParkingHighCurb.Add(iv);
                        else noParkingLowCurb.Add(iv);
                    }

                    double sigX, sigY, sigRot;
                    if (aligned) {
                        double sigSide = roadAcross + (rightSideIsHigh ? roadWidth + 0.5 : -0.5);
                        sigRot = acrossX ? (edge.Sign > 0 ? 0 : 2) : (edge.Sign > 0 ? 3 : 1);
                        sigX = acrossX ? sigSide : stop;
                        sigY = acrossX ? stop : sigSide;
                    } else {
                        double sideAcross = rightSideIsHigh ? roadWidth + 0.5 : -0.5;
                        var sigPt = StationRoadLayout.Point(r, sideAcross, stopLocal);
                        sigX = sigPt.X;
                        sigY = sigPt.Y;
                        sigRot = RotFromFacing(-dirX, -dirY);
                    }
                    string sigFixtureKey = "sig:" + (acrossX ? 1 : 0) + ":" + edge.Sign + ":" +
                        Round100(sigX) + ":" + Round100(sigY);
                    plan.Signals.Add(new RoadSignalPlan(
                        connector.Junction, edge.Axis, connector.Junction + ":" + edge.Axis + ":" + edge.Sign,
                        sigX,
                        sigY,
                        sigRot,
                        RoadTrafficSignals.ApproachVariant(stopWidth),
                        sigFixtureKey));
                }

                // GB 5768.3 路口导向线 (intersection curved dashed left-turn guide arcs) on wide
                // controlled boulevards (>= 12 m x 12 m), emitted once per junction by a canonical road.
                var ownedJunctions = new HashSet<int>();
                for (int sIdx = 0; sIdx < allSides.Count; sIdx++) {
                    var side = allSides[sIdx];
                    if (side.Road != r.Id) continue;
                    var j = network.Junctions[side.Junction];
                    if (j.Uncontrolled || j.Z != r.Z || (j.X1 - j.X0) < 11.9 || (j.Y1 - j.Y0) < 11.9) continue;
                    if (j.Poly == null) {
                        if (acrossX) ownedJunctions.Add(side.Junction);
                    } else {
                        string minId = r.Id;
                        for (int s2 = 0; s2 < allSides.Count; s2++) {
                            if (allSides[s2].Junction == side.Junction &&
                                string.CompareOrdinal(allSides[s2].Road, minId) < 0) {
                                minId = allSides[s2].Road;
                            }
                        }
                        if (string.Equals(minId, r.Id, StringComparison.Ordinal)) ownedJunctions.Add(side.Junction);
                    }
                }
                foreach (int jIdx in ownedJunctions) {
                    var seenConnectors = new HashSet<string>(StringComparer.Ordinal);
                    for (int eIdx = 0; eIdx < network.Edges.Count; eIdx++) {
                        var edge = network.Edges[eIdx];
                        if (edge.Junction != jIdx || !edge.HasControl) continue;
                        var exit = edge.Next.Count > 0 ? network.Edges[edge.Next[0]] : null;
                        if (exit == null) continue;
                        bool isLeft;
                        if (edge.HasDir || exit.HasDir) {
                            double inDx = edge.HasDir ? edge.DirX : (edge.Axis ? 0 : edge.Sign);
                            double inDy = edge.HasDir ? edge.DirY : (edge.Axis ? edge.Sign : 0);
                            double outDx = exit.HasDir ? exit.DirX : (exit.Axis ? 0 : exit.Sign);
                            double outDy = exit.HasDir ? exit.DirY : (exit.Axis ? exit.Sign : 0);
                            isLeft = StationRoadLayout.Turn2D(inDx, inDy, outDx, outDy) == RoadTurn.Left &&
                                (inDx * outDx + inDy * outDy) < 0.7;
                        } else {
                            isLeft = edge.Axis != exit.Axis && ((edge.Axis ? -1 : 1) * edge.Sign * exit.Sign > 0);
                        }
                        if (!isLeft) continue;
                        double cdx = edge.End.X - edge.Start.X, cdy = edge.End.Y - edge.Start.Y;
                        if (cdx * cdx + cdy * cdy > 42.0 * 42.0) continue;
                        string cKey = $"{edge.Start.X:F2},{edge.Start.Y:F2}->{edge.End.X:F2},{edge.End.Y:F2}";
                        if (!seenConnectors.Add(cKey)) continue;

                        double shiftRight = laneWidth * 0.5;
                        const int samples = 32;
                        var pxArr = new double[samples + 1];
                        var pyArr = new double[samples + 1];
                        var cum = new double[samples + 1];
                        for (int s = 0; s <= samples; s++) {
                            double t = (double)s / samples;
                            double u = 1.0 - t;
                            double px = u * u * edge.Start.X + 2 * u * t * edge.Control.X + t * t * edge.End.X;
                            double py = u * u * edge.Start.Y + 2 * u * t * edge.Control.Y + t * t * edge.End.Y;
                            double tx = 2 * (u * (edge.Control.X - edge.Start.X) + t * (edge.End.X - edge.Control.X));
                            double ty = 2 * (u * (edge.Control.Y - edge.Start.Y) + t * (edge.End.Y - edge.Control.Y));
                            double tLen = Math.Sqrt(tx * tx + ty * ty);
                            if (tLen < 1e-6) tLen = 1.0;
                            double gx = px + (ty / tLen) * shiftRight;
                            double gy = py + (-tx / tLen) * shiftRight;
                            pxArr[s] = gx;
                            pyArr[s] = gy;
                            if (s > 0) {
                                double dx = gx - pxArr[s - 1], dy = gy - pyArr[s - 1];
                                cum[s] = cum[s - 1] + Math.Sqrt(dx * dx + dy * dy);
                            }
                        }
                        double total = cum[samples];
                        const double dash = 0.90, gap = 0.90, pitch = dash + gap;
                        (double X, double Y) SampleAt(double dist) {
                            for (int s = 1; s <= samples; s++) {
                                if (cum[s] >= dist) {
                                    double seg = cum[s] - cum[s - 1];
                                    double f = seg > 1e-5 ? (dist - cum[s - 1]) / seg : 0;
                                    return (
                                        pxArr[s - 1] + (pxArr[s] - pxArr[s - 1]) * f,
                                        pyArr[s - 1] + (pyArr[s] - pyArr[s - 1]) * f);
                                }
                            }
                            return (pxArr[samples], pyArr[samples]);
                        }
                        for (double d = 1.0; d < total - 1.0; d += pitch) {
                            double d0 = d, d1 = Math.Min(total - 1.0, d + dash);
                            if (d1 - d0 < 0.35) continue;
                            double dm = (d0 + d1) * 0.5;
                            var p0 = SampleAt(d0);
                            var pm = SampleAt(dm);
                            var p1 = SampleAt(d1);
                            plan.GuideArcs.Add(new RoadSegmentRibbon(p0.X, p0.Y, pm.X, pm.Y, 0.13));
                            plan.GuideArcs.Add(new RoadSegmentRibbon(pm.X, pm.Y, p1.X, p1.Y, 0.13));
                        }
                    }
                }
            }

            var mergedSolidLow = MergeIntervals(solidApproachLow);
            var mergedSolidHigh = MergeIntervals(solidApproachHigh);
            var mergedSolidAll = MergeIntervals(solidApproachAll);
            var mergedMouths = MergeIntervals(crosswalkMouths);
            var mergedNoParkLow = MergeIntervals(noParkingLowCurb);
            var mergedNoParkHigh = MergeIntervals(noParkingHighCurb);

            var parkingMouthsLow = MergeIntervals(StationParkingLot.RoadEdgeIntervals(r, allModules, 0));
            var parkingMouthsHigh = MergeIntervals(StationParkingLot.RoadEdgeIntervals(r, allModules, 1));
            var parkingLampCutsLow = new List<(double Lo, double Hi)>();
            for (int i = 0; i < parkingMouthsLow.Count; i++)
                parkingLampCutsLow.Add((Math.Max(0, parkingMouthsLow[i].Lo - 1.25), Math.Min(length, parkingMouthsLow[i].Hi + 1.25)));
            var parkingLampCutsHigh = new List<(double Lo, double Hi)>();
            for (int i = 0; i < parkingMouthsHigh.Count; i++)
                parkingLampCutsHigh.Add((Math.Max(0, parkingMouthsHigh[i].Lo - 1.25), Math.Min(length, parkingMouthsHigh[i].Hi + 1.25)));

            List<(double Lo, double Hi)> EdgeIntervals(double across) => Ink(across, JunctionMargin);
            List<(double Lo, double Hi)> InteriorIntervals(double across) =>
                SubtractIntervals(EdgeIntervals(across), interiorJunctionCuts);

            // 1. Longitudinal road markings (GB 5768.3).
            double edgeLow = shoulder > 0 ? carriageStart : EdgeInset;
            double edgeHigh = shoulder > 0 ? carriageEnd : width - EdgeInset;
            var edgePairs = new[] {
                (Across: edgeLow, Mouths: parkingMouthsLow, Tapers: mergedTaperCutLow),
                (Across: edgeHigh, Mouths: parkingMouthsHigh, Tapers: mergedTaperCutHigh),
            };
            for (int ep = 0; ep < edgePairs.Length; ep++) {
                double edgeAcross = edgePairs[ep].Across;
                var mouths = edgePairs[ep].Mouths;
                var baseSpans = SubtractIntervals(
                    SubtractIntervals(EdgeIntervals(edgeAcross), edgePairs[ep].Tapers),
                    JointDeckCuts(edgeAcross, 0.04));
                foreach (var sp in SubtractIntervals(baseSpans, mouths)) {
                    if (sp.Hi - sp.Lo > 0.05) plan.WhiteStrips.Add(new RoadStrip(edgeAcross, sp.Lo, sp.Hi, LineWidth));
                }
                foreach (var sp in IntersectIntervals(baseSpans, mouths)) {
                    for (double t = sp.Lo + 0.2; t < sp.Hi - 0.2; t += 1.6) {
                        double t1 = Math.Min(sp.Hi - 0.2, t + 0.8);
                        if (t1 - t > 0.15) plan.WhiteStrips.Add(new RoadStrip(edgeAcross, t, t1, LineWidth));
                    }
                }
            }

            for (int lane = 1; lane < lanes; lane++) {
                if (r.TwoWay && lane == lanes / 2) {
                    if (lanes >= 4) {
                        foreach (double offset in new[] { -DoubleYellowOffset, DoubleYellowOffset }) {
                            double across = width / 2.0 + offset;
                            foreach (var sp in InteriorIntervals(across)) {
                                if (sp.Hi - sp.Lo > 0.05) plan.YellowStrips.Add(new RoadStrip(across, sp.Lo, sp.Hi, DoubleYellowWidth));
                            }
                        }
                    } else {
                        double across = width / 2.0;
                        var baseSpans = InteriorIntervals(across);
                        foreach (var sp in IntersectIntervals(baseSpans, mergedSolidAll)) {
                            plan.YellowStrips.Add(new RoadStrip(across, sp.Lo, sp.Hi, LineWidth));
                        }
                        var dashedSpans = new List<(double Lo, double Hi)>();
                        foreach (var sp in SubtractIntervals(baseSpans, mergedSolidAll)) {
                            if (sp.Hi - sp.Lo < SingleYellowDashMinSpan) {
                                plan.YellowStrips.Add(new RoadStrip(across, sp.Lo, sp.Hi, LineWidth));
                            } else {
                                dashedSpans.Add(sp);
                            }
                        }
                        EmitDashed(plan.YellowStrips, across, LineWidth, dashedSpans, worldOrigin);
                    }
                } else {
                    double across = carriageStart + lane * laneWidth;
                    var baseSpans = InteriorIntervals(across);
                    var solidMask = r.TwoWay ? (lane < lanes / 2 ? mergedSolidLow : mergedSolidHigh) : mergedSolidAll;
                    foreach (var sp in IntersectIntervals(baseSpans, solidMask)) {
                        plan.WhiteStrips.Add(new RoadStrip(across, sp.Lo, sp.Hi, LineWidth));
                    }
                    var dashedSpans = SubtractIntervals(baseSpans, solidMask);
                    EmitDashed(plan.WhiteStrips, across, LineWidth, dashedSpans, worldOrigin);
                }
            }

            // 2. Granite curbstones, barrier-free crosswalk ramps, and approach no-parking stripes.
            for (int s = 0; s < 2; s++) {
                double across = s == 0 ? CurbWidth / 2.0 : width - CurbWidth / 2.0;
                var noPark = s == 0 ? mergedNoParkLow : mergedNoParkHigh;
                var mouths = s == 0 ? parkingMouthsLow : parkingMouthsHigh;
                var tapers = s == 0 ? mergedTaperCutLow : mergedTaperCutHigh;
                var rawSpans = SubtractIntervals(
                    SubtractIntervals(SubtractIntervals(Ink(across, 0), mouths), tapers),
                    JointDeckCuts(across, 0.05));
                foreach (var sp in IntersectIntervals(rawSpans, mergedMouths)) {
                    plan.Curbs.Add(new RoadCurbStrip(across, sp.Lo, sp.Hi, CurbWidth, RoadCurbKind.Ramp));
                }
                var raisedSpans = SubtractIntervals(rawSpans, mergedMouths);
                foreach (var sp in IntersectIntervals(raisedSpans, noPark)) {
                    const double step = 0.75;
                    double cursor = sp.Lo;
                    int index = (int)Math.Floor((worldOrigin + sp.Lo) / step);
                    while (cursor < sp.Hi - 0.02) {
                        double next = Math.Min(sp.Hi, cursor + step);
                        plan.Curbs.Add(new RoadCurbStrip(
                            across, cursor, next, CurbWidth,
                            (index & 1) == 0 ? RoadCurbKind.NoParkingYellow : RoadCurbKind.NoParkingBlack));
                        cursor = next;
                        index++;
                    }
                }
                foreach (var sp in SubtractIntervals(raisedSpans, noPark)) {
                    plan.Curbs.Add(new RoadCurbStrip(across, sp.Lo, sp.Hi, CurbWidth, RoadCurbKind.Granite));
                }
            }

            // 2b. Optional curbside non-motorized lane (非机动车道) or parallel roadside parking bays (路边停车).
            if (shoulder > 0) {
                double innerPad = CurbWidth + 0.04;
                double outerPad = LineWidth * 0.5 + 0.04;
                double bandW = Math.Max(0.8, shoulder - innerPad - outerPad);
                for (int sideIdx = 0; sideIdx < 2; sideIdx++) {
                    double centreAcross = sideIdx == 0 ? innerPad + bandW * 0.5 : width - innerPad - bandW * 0.5;
                    double curbAcross = sideIdx == 0 ? CurbWidth + 0.06 : width - CurbWidth - 0.06;
                    double innerAcross = sideIdx == 0 ? carriageStart - 0.08 : carriageEnd + 0.08;
                    var mouths = sideIdx == 0 ? parkingMouthsLow : parkingMouthsHigh;
                    var noPark = sideIdx == 0 ? mergedNoParkLow : mergedNoParkHigh;
                    var baseSpans = SubtractIntervals(
                        SubtractIntervals(Ink(centreAcross, JunctionMargin + 0.5), mergedMouths),
                        mouths);
                    if (roadside == "bike-lane") {
                        for (int i = 0; i < baseSpans.Count; i++) {
                            var sp = baseSpans[i];
                            if (sp.Hi - sp.Lo < 0.8) continue;
                            plan.BikeLanes.Add(new RoadStrip(centreAcross, sp.Lo, sp.Hi, bandW));
                            for (double t = sp.Lo + 1.5; t < sp.Hi - 1.5; t += 7.0) {
                                double t1 = Math.Min(sp.Hi - 1.0, t + 1.4);
                                if (t1 - t > 0.4) plan.WhiteStrips.Add(new RoadStrip(centreAcross, t, t1, 0.14));
                            }
                        }
                    } else if (roadside == "parking") {
                        var parkSpans = SubtractIntervals(baseSpans, noPark);
                        const double bayLen = 6.0;
                        for (int i = 0; i < parkSpans.Count; i++) {
                            var sp = parkSpans[i];
                            double spanLen = sp.Hi - sp.Lo;
                            if (spanLen < bayLen) continue;
                            int count = (int)Math.Floor(spanLen / bayLen);
                            double start = sp.Lo + (spanLen - count * bayLen) * 0.5;
                            double barAcross = (curbAcross + innerAcross) * 0.5;
                            double barWidth = Math.Abs(innerAcross - curbAcross);
                            for (int b = 0; b <= count; b++) {
                                double along = start + b * bayLen;
                                plan.WhiteStrips.Add(new RoadStrip(barAcross, along - 0.065, along + 0.065, barWidth));
                                if (b < count) plan.WhiteStrips.Add(new RoadStrip(innerAcross, along, along + 0.85, 0.12));
                                if (b > 0) plan.WhiteStrips.Add(new RoadStrip(innerAcross, along - 0.85, along, 0.12));
                            }
                            for (int b = 0; b < count; b++) {
                                double alongMid = start + (b + 0.5) * bayLen;
                                var pt = StationRoadLayout.Point(r, centreAcross, alongMid);
                                int flowSign = r.TwoWay
                                    ? (sideIdx == 0 ? -1 : 1) * frame.RightSign
                                    : (StationRoadLayout.Turn(r.Rotation) >= 2 ? -1 : 1);
                                double angleDeg = aligned
                                    ? (acrossX ? (flowSign > 0 ? 90 : 270) : (flowSign > 0 ? 0 : 180))
                                    : ((Math.Atan2(frame.AlongY * flowSign, frame.AlongX * flowSign) * 180.0 / Math.PI) + 360.0) % 360.0;
                                plan.RoadsideParkingBays.Add(new RoadParkingBayPlan(pt.X, pt.Y, angleDeg, sideIdx));
                            }
                        }
                    }
                }
            }

            if (preview) return plan;

            // 3. Lane-aligned tire wheel tracks (车辙轮迹).
            for (int lane = 0; lane < lanes; lane++) {
                double centre = carriageStart + (lane + 0.5) * laneWidth;
                double trackOffset = Math.Min(0.74, laneWidth * 0.25);
                double trackWidth = Math.Min(0.50, laneWidth * 0.17);
                var spans = SubtractIntervals(Ink(centre, 0.25), interiorJunctionTightCuts);
                for (int i = 0; i < spans.Count; i++) {
                    if (spans[i].Hi - spans[i].Lo < 1.5) continue;
                    plan.WheelTracks.Add(new RoadWearStrip(centre - trackOffset, spans[i].Lo, spans[i].Hi, trackWidth));
                    plan.WheelTracks.Add(new RoadWearStrip(centre + trackOffset, spans[i].Lo, spans[i].Hi, trackWidth));
                }
            }

            // 4. Roadside gutter stormwater drain grates (路边雨水篦子).
            const int grateSpacing = 16;
            for (int sideIdx = 0; sideIdx < 2; sideIdx++) {
                double across = sideIdx == 0 ? CurbWidth + 0.22 : width - CurbWidth - 0.22;
                var spans = SubtractIntervals(
                    SubtractIntervals(Ink(across, JunctionMargin + 0.8),
                        sideIdx == 0 ? parkingMouthsLow : parkingMouthsHigh),
                    sideIdx == 0 ? mergedTaperCutLow : mergedTaperCutHigh);
                int firstBucket = (int)Math.Floor((worldOrigin - 4) / grateSpacing);
                int lastBucket = (int)Math.Ceiling((worldOrigin + length + 4) / grateSpacing);
                for (int b = firstBucket; b <= lastBucket; b++) {
                    double along = b * grateSpacing + (sideIdx == 0 ? 4.5 : 8.5) - worldOrigin;
                    if (along < 1.2 || along > length - 1.2) continue;
                    if (!ContainsInIntervals(spans, along - 0.5, along + 0.5)) continue;
                    plan.DrainGrates.Add(new RoadDrainGratePlan(across, along, 0.36, 0.68));
                }
            }

            var openMidSpans = SubtractIntervals(
                Ink(width / 2.0, JunctionMargin + 1.2),
                interiorDetailCuts);
            int crossBucket = (int)Math.Round((worldCross + width / 2.0) / 4.0, MidpointRounding.AwayFromZero);
            string orientStr = acrossX ? "1" : "0";

            // 5. Concrete utility patches & dark fresh-asphalt mill-and-fill patches (CJJ 36 方补).
            const int patchStep = 15;
            int firstPatch = (int)Math.Floor((worldOrigin - 6) / patchStep);
            int lastPatch = (int)Math.Ceiling((worldOrigin + length + 6) / patchStep);
            for (int b = firstPatch; b <= lastPatch; b++) {
                string key = $"patch:{zStr}:{orientStr}:{crossBucket}:{b}";
                double roll = HashFloat(key);
                if (roll > 0.66) continue;
                bool isConcrete = roll < 0.34;
                bool isTrench = isConcrete && roll < 0.14 && width >= 6;
                int laneIdx = (int)Math.Floor(HashFloat(key + ":lane") * Math.Max(1, lanes));
                double laneCentre = carriageStart + (laneIdx + 0.5) * laneWidth;
                double alongWorld = b * patchStep + 3.0 + HashFloat(key + ":al") * (patchStep - 6.0);
                double along = alongWorld - worldOrigin;
                double acrossSize = isTrench
                    ? Math.Min(width - 1.2, Math.Max(2.6, laneWidth * (lanes >= 4 ? 1.8 : 1.35)))
                    : isConcrete
                        ? Math.Min(width - 1.4, 1.25 + HashFloat(key + ":aw") * 1.05)
                        : Math.Min(laneWidth - 0.35, 1.45 + HashFloat(key + ":aw") * 1.15);
                double alongSize = isTrench
                    ? 0.95 + HashFloat(key + ":ah") * 0.45
                    : isConcrete
                        ? 1.35 + HashFloat(key + ":ah") * 1.65
                        : 2.0 + HashFloat(key + ":ah") * 2.1;
                double jitter = (HashFloat(key + ":ac") - 0.5) * Math.Max(0, laneWidth - acrossSize - 0.2);
                double across = Math.Max(0.55 + acrossSize / 2.0, Math.Min(width - 0.55 - acrossSize / 2.0, laneCentre + jitter));
                if (along - alongSize / 2.0 < 1.0 || along + alongSize / 2.0 > length - 1.0) continue;
                var laneSpans = SubtractIntervals(
                    Ink(across, JunctionMargin + 1.4),
                    interiorDetailCuts);
                if (!ContainsInIntervals(laneSpans, along - alongSize / 2.0, along + alongSize / 2.0)) continue;
                plan.Patches.Add(new RoadPatchPlan(
                    across, along, acrossSize, alongSize,
                    isConcrete ? RoadPatchKind.Concrete : RoadPatchKind.Asphalt,
                    HashFloat(key + ":tone")));
            }

            // 6. Tar-sealed asphalt cracks (沥青灌缝).
            const int crackStep = 14;
            int firstCrack = (int)Math.Floor((worldOrigin - 4) / crackStep);
            int lastCrack = (int)Math.Ceiling((worldOrigin + length + 4) / crackStep);
            for (int b = firstCrack; b <= lastCrack; b++) {
                string key = $"crack:{zStr}:{orientStr}:{crossBucket}:{b}";
                if (HashFloat(key) > 0.56) continue;
                double startAlong = b * crackStep + 2.5 + HashFloat(key + ":y") * (crackStep - 5.0) - worldOrigin;
                if (!ContainsInIntervals(openMidSpans, startAlong - 1.2, startAlong + 2.8)) continue;
                double startAcross = 0.75 + HashFloat(key + ":x") * Math.Max(0.5, width - 1.5);
                bool insideAsphaltPatch = false;
                for (int p = 0; p < plan.Patches.Count; p++) {
                    var patch = plan.Patches[p];
                    if (patch.Kind == RoadPatchKind.Asphalt &&
                        Math.Abs(patch.Across - startAcross) < patch.AcrossSize / 2.0 + 0.3 &&
                        Math.Abs(patch.Along - startAlong) < patch.AlongSize / 2.0 + 0.3) {
                        insideAsphaltPatch = true;
                        break;
                    }
                }
                if (insideAsphaltPatch) continue;
                double dirAcross = HashFloat(key + ":dir") < 0.5 ? 1.0 : -1.0;
                int segs = 3 + (int)(StationRoadLayout.Hash(key + ":n") % 3u);
                double curA = startAcross;
                double curL = startAlong;
                for (int s = 0; s < segs; s++) {
                    double nextA = Math.Max(0.45, Math.Min(width - 0.45, curA + dirAcross * (0.45 + HashFloat($"{key}:da:{s}") * 0.75)));
                    double nextL = curL + (HashFloat($"{key}:dl:{s}") - 0.35) * 0.95;
                    if (!ContainsInIntervals(openMidSpans, Math.Min(curL, nextL), Math.Max(curL, nextL))) break;
                    double dA = nextA - curA, dL = nextL - curL;
                    if (Math.Sqrt(dA * dA + dL * dL) > 0.15) {
                        var p0 = StationRoadLayout.Point(r, curA, curL);
                        var p1 = StationRoadLayout.Point(r, nextA, nextL);
                        plan.Cracks.Add(new RoadSegmentRibbon(p0.X, p0.Y, p1.X, p1.Y, 0.042));
                    }
                    curA = nextA;
                    curL = nextL;
                }
            }

            bool HitsArrowKeepout(double across, double along, double pad) {
                int lane = Math.Min(lanes - 1, Math.Max(0, (int)Math.Floor(across / laneWidth)));
                for (int i = 0; i < arrowKeepouts.Count; i++) {
                    var k = arrowKeepouts[i];
                    if (k.Lane == lane && along + pad >= k.Lo && along - pad <= k.Hi) return true;
                }
                return false;
            }

            // 7. Circular cast-iron manhole covers (市政井盖) and rectangular telecom/power handholes.
            const int manholeStep = 20;
            int firstManhole = (int)Math.Floor((worldOrigin - 4) / manholeStep);
            int lastManhole = (int)Math.Ceiling((worldOrigin + length + 4) / manholeStep);
            for (int b = firstManhole; b <= lastManhole; b++) {
                string key = $"manhole:{zStr}:{orientStr}:{crossBucket}:{b}";
                if (HashFloat(key) > 0.72) continue;
                double along = b * manholeStep + 5.5 + HashFloat(key + ":al") * (manholeStep - 11.0) - worldOrigin;
                if (along < 2.0 || along > length - 2.0) continue;
                int laneIdx = (int)(StationRoadLayout.Hash(key + ":lane") % (uint)Math.Max(1, lanes));
                double sideOffset = (StationRoadLayout.Hash(key + ":side") & 1u) == 0u ? -0.55 : 0.55;
                double across = (laneIdx + 0.5) * laneWidth + sideOffset;
                across = Math.Max(1.05, Math.Min(width - 1.05, across));
                if (r.TwoWay && Math.Abs(across - width / 2.0) < 0.78) {
                    across = across < width / 2.0 ? width / 2.0 - 0.85 : width / 2.0 + 0.85;
                }
                if (across < 0.9 || across > width - 0.9) continue;
                if (HitsArrowKeepout(across, along, 0.85)) continue;
                bool hitsPatch = false;
                for (int p = 0; p < plan.Patches.Count; p++) {
                    var patch = plan.Patches[p];
                    if (Math.Abs(patch.Across - across) < patch.AcrossSize / 2.0 + 0.65 &&
                        Math.Abs(patch.Along - along) < patch.AlongSize / 2.0 + 0.65) {
                        hitsPatch = true;
                        break;
                    }
                }
                if (hitsPatch) continue;
                var spans = SubtractIntervals(
                    Ink(across, JunctionMargin + 1.4),
                    interiorDetailCuts);
                if (!ContainsInIntervals(spans, along - 0.8, along + 0.8)) continue;
                var pt = StationRoadLayout.Point(r, across, along);
                bool hasCollar = HashFloat(key + ":collar") < 0.58;
                plan.Manholes.Add(new RoadManholePlan(
                    across, along, pt.X, pt.Y, RoadManholeKind.Round,
                    hasCollar, 1.12, 1.12, 0.74, 0.74, HashFloat(key + ":rot") * Math.PI * 2.0));
            }

            const int rectStep = 34;
            int firstRect = (int)Math.Floor((worldOrigin - 6) / rectStep);
            int lastRect = (int)Math.Ceiling((worldOrigin + length + 6) / rectStep);
            for (int b = firstRect; b <= lastRect; b++) {
                string key = $"handhole:{zStr}:{orientStr}:{crossBucket}:{b}";
                if (HashFloat(key) > 0.50) continue;
                double along = b * rectStep + 14.0 + HashFloat(key + ":al") * (rectStep - 20.0) - worldOrigin;
                if (along < 2.2 || along > length - 2.2) continue;
                bool side = (StationRoadLayout.Hash(key + ":s") & 1u) == 0u;
                double across = side ? 0.96 : width - 0.96;
                if (across < 0.75 || across > width - 0.75) continue;
                if (HitsArrowKeepout(across, along, 0.9)) continue;
                bool nearManhole = false;
                for (int m = 0; m < plan.Manholes.Count; m++) {
                    double da = plan.Manholes[m].Across - across;
                    double dl = plan.Manholes[m].Along - along;
                    if (Math.Sqrt(da * da + dl * dl) < 1.9) { nearManhole = true; break; }
                }
                if (nearManhole) continue;
                var spans = SubtractIntervals(
                    Ink(across, JunctionMargin + 1.4),
                    interiorDetailCuts);
                if (!ContainsInIntervals(spans, along - 0.9, along + 0.9)) continue;
                var pt = StationRoadLayout.Point(r, across, along);
                plan.Manholes.Add(new RoadManholePlan(
                    across, along, pt.X, pt.Y, RoadManholeKind.Rect,
                    true, 0.88, 1.24, 0.64, 0.98, 0));
            }

            // 8. Roadside municipal street lamps (市政单臂路灯, CJJ 45).
            bool NearSignal(double x, double y) {
                for (int s = 0; s < plan.Signals.Count; s++) {
                    double dx = x - plan.Signals[s].X, dy = y - plan.Signals[s].Y;
                    if (Math.Sqrt(dx * dx + dy * dy) < 3.5) return true;
                }
                for (int p = 0; p < plan.PedestrianSignals.Count; p++) {
                    double dx = x - plan.PedestrianSignals[p].X, dy = y - plan.PedestrianSignals[p].Y;
                    if (Math.Sqrt(dx * dx + dy * dy) < 3.5) return true;
                }
                return false;
            }
            bool LampBlockedByAsphalt(double x, double y) {
                if (neighbours != null) {
                    for (int ni = 0; ni < neighbours.Count; ni++) {
                        var m = neighbours[ni];
                        if (m == null || m.Type != "road" || m.Id == r.Id || m.Z != r.Z) continue;
                        var of = StationRoadLayout.Frame(m);
                        var oTrim = StationRoadLayout.TrimBounds(m, neighbours);
                        StationRoadLayout.LocalCoords(of, x, y, out double u, out double v);
                        if (u >= -0.45 && u <= of.Width + 0.45 && v >= oTrim.Lo - 0.45 && v <= oTrim.Hi + 0.45) return true;
                    }
                }
                if (network != null) {
                    for (int ji = 0; ji < network.Junctions.Count; ji++) {
                        var j = network.Junctions[ji];
                        if (j.Uncontrolled || j.Z != r.Z) continue;
                        var poly = j.Poly ?? new[] {
                            new RoadPosition(j.X0, j.Y0), new RoadPosition(j.X1, j.Y0),
                            new RoadPosition(j.X1, j.Y1), new RoadPosition(j.X0, j.Y1),
                        };
                        bool inside = true;
                        for (int pi = 0; pi < poly.Length; pi++) {
                            var a = poly[pi];
                            var b = poly[(pi + 1) % poly.Length];
                            double ex = b.X - a.X, ey = b.Y - a.Y;
                            double len = Math.Sqrt(ex * ex + ey * ey);
                            if (len > 1e-9 && ex * (y - a.Y) - ey * (x - a.X) < -0.5 * len) { inside = false; break; }
                        }
                        if (inside) return true;
                    }
                }
                return false;
            }
            int firstLamp = (int)Math.Floor((worldOrigin - 4.0) / StreetLampPitch);
            int lastLamp = (int)Math.Ceiling((worldOrigin + length + 4.0) / StreetLampPitch);
            for (int sideIdx = 0; sideIdx < 2; sideIdx++) {
                double curbAcross = sideIdx == 0 ? CurbWidth / 2.0 : width - CurbWidth / 2.0;
                var sideTapers = sideIdx == 0 ? mergedTaperCutLow : mergedTaperCutHigh;
                var taperLampCuts = new List<(double Lo, double Hi)>(sideTapers.Count);
                for (int ti = 0; ti < sideTapers.Count; ti++) {
                    taperLampCuts.Add((Math.Max(0, sideTapers[ti].Lo - 0.8), Math.Min(length, sideTapers[ti].Hi + 0.8)));
                }
                var curbSpans = SubtractIntervals(
                    SubtractIntervals(
                        SubtractIntervals(
                            SubtractIntervals(Ink(curbAcross, JunctionMargin + 0.8), mergedMouths),
                            sideIdx == 0 ? parkingLampCutsLow : parkingLampCutsHigh),
                        taperLampCuts),
                    interiorJunctionCuts);
                double poleAcross = sideIdx == 0 ? -StreetLampSetback : width + StreetLampSetback;
                double lampRot = aligned
                    ? (acrossX ? (sideIdx == 0 ? 1 : 3) : (sideIdx == 0 ? 2 : 0))
                    : (sideIdx == 0
                        ? RotFromFacing(frame.AcrossVecX, frame.AcrossVecY)
                        : RotFromFacing(-frame.AcrossVecX, -frame.AcrossVecY));
                double phase = lanes <= 2 ? (sideIdx == 0 ? StreetLampPitch * 0.5 : 0.0) : StreetLampPitch * 0.5;
                for (int b = firstLamp; b <= lastLamp; b++) {
                    double along = b * StreetLampPitch + phase - worldOrigin;
                    if (along < deckLo + 2.0 || along > deckHi - 2.0) continue;
                    if (!ContainsInIntervals(curbSpans, along - 1.2, along + 1.2)) continue;
                    var pt = StationRoadLayout.Point(r, poleAcross, along);
                    if (NearSignal(pt.X, pt.Y) || LampBlockedByAsphalt(pt.X, pt.Y)) continue;
                    plan.StreetLamps.Add(new RoadStreetLampPlan($"lamp:{sideIdx}:{b}", pt.X, pt.Y, lampRot));
                }
            }

            // Filter out player-deleted auto-generated fixtures after lamp keepout checks so
            // removing a traffic signal never causes a street lamp to spawn in its place.
            // When auto-generated fixtures are disabled on this road, suppress all signals and lamps.
            if (!r.AutoFixtures) {
                plan.Signals.Clear();
                plan.PedestrianSignals.Clear();
                plan.StreetLamps.Clear();
            } else if (r.RemovedFixtures != null && r.RemovedFixtures.Length > 0) {
                var removed = new HashSet<string>(r.RemovedFixtures, StringComparer.Ordinal);
                plan.Signals.RemoveAll(s => removed.Contains(s.FixtureKey));
                plan.PedestrianSignals.RemoveAll(p => removed.Contains(p.FixtureKey));
                plan.StreetLamps.RemoveAll(l => removed.Contains(l.Key));
            }

            return plan;
        }

        static long Round100(double value) => (long)Math.Round(value * 100.0, MidpointRounding.AwayFromZero);
    }
}
